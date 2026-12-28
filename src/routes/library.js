// Library catalogue, book issues and returns with overdue fines.
import { all, get, run, tx } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, oneOf, idParam
} from '../http-utils.js';
import { todayAD, addDaysAD, isValidAD, daysBetweenAD } from '../bs.js';
import { round2 } from '../grades.js';
import {
  addRoute, requireRole, audit, loadStaff, loadStudentForUser, respond,
  syncBookAvailability, LIBRARY_FINE_PER_DAY
} from '../app-core.js';
import { listLibraryLoans } from '../dashboard.js';

function isValidDateAD(s) {
  if (!isValidAD(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function loadBook(id) {
  const book = get('SELECT * FROM library_books WHERE id = ?', id);
  if (!book) throw new HttpError(404, 'Book not found');
  return book;
}

function parseBookPayload(b, existing = null) {
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const title = requireStr(raw('title', existing?.title), 'Book title', { max: 160 });
  const author = requireStr(raw('author', existing?.author), 'Author', { max: 120 });
  const category = requireStr(raw('category', existing?.category ?? 'General'), 'Category', { max: 60 });
  const isbn = optionalStr(raw('isbn', existing?.isbn), 'ISBN', { max: 30 });
  const shelf = optionalStr(raw('shelf', existing?.shelf), 'Shelf', { max: 30 });
  const totalCopies = numberIn(
    raw('total_copies', existing?.total_copies ?? 1),
    'Total copies', { min: 1, max: 500, integer: true }
  );
  if (existing) {
    const active = Number(get(
      "SELECT COUNT(*) AS c FROM library_loans WHERE book_id = ? AND status = 'borrowed'",
      existing.id
    ).c || 0);
    if (totalCopies < active) {
      throw new HttpError(400, `Total copies cannot be less than the ${active} currently borrowed cop${active === 1 ? 'y' : 'ies'}`);
    }
  }
  return { title, author, category, isbn, shelf, totalCopies };
}

function listBooks() {
  return all(
    `SELECT b.*,
            (SELECT COUNT(*) FROM library_loans l WHERE l.book_id = b.id AND l.status = 'borrowed') AS borrowed_copies
     FROM library_books b ORDER BY b.title, b.id`
  );
}

addRoute('GET', '/api/library/books', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  return { data: listBooks() };
});

addRoute('POST', '/api/library/books', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const p = parseBookPayload(ctx.body);
  const res = run(
    `INSERT INTO library_books (isbn, title, author, category, shelf, total_copies, available_copies)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    p.isbn, p.title, p.author, p.category, p.shelf, p.totalCopies, p.totalCopies
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'book.create', 'library_book', id, `Added “${p.title}” by ${p.author} (${p.totalCopies} copies)`);
  return respond(201, { data: loadBook(id) });
});

addRoute('PATCH', '/api/library/books/:id', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const existing = loadBook(idParam(ctx.params.id));
  const p = parseBookPayload(ctx.body, existing);
  run(
    `UPDATE library_books SET isbn = ?, title = ?, author = ?, category = ?, shelf = ?, total_copies = ?
     WHERE id = ?`,
    p.isbn, p.title, p.author, p.category, p.shelf, p.totalCopies, existing.id
  );
  const book = syncBookAvailability(existing.id);
  audit(ctx.user, 'book.update', 'library_book', existing.id, `Updated “${p.title}” (${p.totalCopies} copies)`);
  return { data: book };
});

addRoute('GET', '/api/library/loans', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  const status = ctx.query.get('status');
  if (status && status !== 'all') oneOf(status, 'status', ['borrowed', 'returned']);
  const data = listLibraryLoans({ status: status && status !== 'all' ? status : null });
  return {
    data,
    summary: {
      borrowed: data.filter((l) => l.status === 'borrowed').length,
      overdue: data.filter((l) => l.overdue).length,
      returned: data.filter((l) => l.status === 'returned').length,
      accrued_fine: round2(data.reduce((sum, l) => sum + Number(l.accrued_fine || 0), 0))
    }
  };
});

addRoute('POST', '/api/library/loans', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  const b = ctx.body;
  const book = loadBook(idParam(b.book_id, 'book_id'));
  const borrowerType = oneOf(b.borrower_type, 'Borrower type', ['student', 'staff']);
  let studentId = null;
  let staffId = null;
  let borrowerName;
  if (borrowerType === 'student') {
    const student = loadStudentForUser(ctx.user, idParam(b.student_id, 'student_id'));
    if (student.status !== 'active') throw new HttpError(400, 'Only active students can borrow library books');
    studentId = student.id;
    borrowerName = student.full_name;
  } else {
    const staff = loadStaff(idParam(b.staff_id, 'staff_id'));
    if (staff.status === 'inactive') throw new HttpError(400, 'Inactive staff cannot borrow library books');
    staffId = staff.id;
    borrowerName = staff.full_name;
  }
  const today = todayAD();
  let issuedDate = optionalStr(b.issued_date_ad, 'Issued date', { max: 10 }) || today;
  if (!isValidDateAD(issuedDate)) throw new HttpError(400, 'Issued date must be a valid YYYY-MM-DD date');
  if (issuedDate > today) throw new HttpError(400, 'Issued date cannot be in the future');
  let dueDate = optionalStr(b.due_date_ad, 'Due date', { max: 10 }) || addDaysAD(issuedDate, 14);
  if (!isValidDateAD(dueDate)) throw new HttpError(400, 'Due date must be a valid YYYY-MM-DD date');
  if (dueDate < issuedDate) throw new HttpError(400, 'Due date cannot be before the issued date');

  const loanId = tx(() => {
    const current = loadBook(book.id);
    if (current.available_copies <= 0) {
      throw new HttpError(409, `No copies of “${current.title}” are available right now`);
    }
    const res = run(
      `INSERT INTO library_loans (book_id, borrower_type, student_id, staff_id, issued_date_ad,
         due_date_ad, status, issued_by)
       VALUES (?, ?, ?, ?, ?, ?, 'borrowed', ?)`,
      book.id, borrowerType, studentId, staffId, issuedDate, dueDate, ctx.user.id
    );
    const id = Number(res.lastInsertRowid);
    syncBookAvailability(book.id);
    return id;
  });
  audit(
    ctx.user, 'library.issue', 'library_loan', loanId,
    `Issued “${book.title}” to ${borrowerName}, due ${dueDate}`
  );
  return respond(201, {
    data: get('SELECT * FROM library_loans WHERE id = ?', loanId),
    book: loadBook(book.id)
  });
});

addRoute('POST', '/api/library/loans/:id/return', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  const loanId = idParam(ctx.params.id);
  const loan = get('SELECT * FROM library_loans WHERE id = ?', loanId);
  if (!loan) throw new HttpError(404, 'Loan not found');
  if (loan.status === 'returned') throw new HttpError(409, 'This book has already been returned');
  const today = todayAD();
  const returnedDate = optionalStr(ctx.body.returned_date_ad, 'Returned date', { max: 10 }) || today;
  if (!isValidDateAD(returnedDate)) throw new HttpError(400, 'Returned date must be a valid YYYY-MM-DD date');
  if (returnedDate < loan.issued_date_ad) {
    throw new HttpError(400, 'Returned date cannot be before the issued date');
  }
  if (returnedDate > today) throw new HttpError(400, 'Returned date cannot be in the future');
  const daysOverdue = Math.max(0, daysBetweenAD(loan.due_date_ad, returnedDate));
  const fine = round2(daysOverdue * LIBRARY_FINE_PER_DAY);
  tx(() => {
    run(
      `UPDATE library_loans SET status = 'returned', returned_date_ad = ?, fine_amount = ? WHERE id = ?`,
      returnedDate, fine, loan.id
    );
    syncBookAvailability(loan.book_id);
  });
  audit(
    ctx.user, 'library.return', 'library_loan', loan.id,
    `Returned loan #${loan.id}${fine ? ` with NPR ${fine} fine (${daysOverdue} day(s) overdue)` : ' on time'}`
  );
  return {
    ok: true, fine_amount: fine, days_overdue: daysOverdue,
    data: get('SELECT * FROM library_loans WHERE id = ?', loan.id),
    book: loadBook(loan.book_id)
  };
});
