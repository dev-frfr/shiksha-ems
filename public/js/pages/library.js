// Shiksha EMS — library catalogue, book issues, returns and overdue fines.
import {
  get, post, patch, esc, npr, num, plural, fmtWhen
} from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, options
} from '../ui.js';

const FALLBACK_CATEGORIES = ['Textbook', 'Reference', 'Fiction', 'Children', 'Magazine', 'General'];
const FINE_PER_DAY = 5;

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function statCard({ label, value, iconName, tone = '', sub = '' }) {
  return `<div class="stat">
    <div class="stat__top"><span class="stat__label">${esc(label)}</span>
      <span class="stat__icon${tone ? ` stat__icon--${tone}` : ''}">${icon(iconName, 17)}</span></div>
    <div class="stat__value">${value}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

function openBookModal(book, categories, onDone) {
  const isEdit = Boolean(book);
  const content = `<div class="form-error" id="bk-error" role="alert" hidden></div>
    <form id="bk-form" novalidate>
      <div class="form-grid">
        <div class="field span-2"><label for="bk-title">Title <span class="req">*</span></label>
          <input id="bk-title" name="title" maxlength="160" autocomplete="off" required value="${esc(book?.title || '')}" placeholder="e.g. Mathematics Grade 8"></div>
        <div class="field"><label for="bk-author">Author <span class="req">*</span></label>
          <input id="bk-author" name="author" maxlength="120" autocomplete="off" required value="${esc(book?.author || '')}" placeholder="Author or publisher"></div>
        <div class="field"><label for="bk-category">Category <span class="req">*</span></label>
          <input id="bk-category" name="category" maxlength="60" list="bk-cat-list" required value="${esc(book?.category || 'Textbook')}" placeholder="Textbook">
            <datalist id="bk-cat-list">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist></div>
        <div class="field"><label for="bk-isbn">ISBN</label>
          <input id="bk-isbn" name="isbn" maxlength="30" autocomplete="off" value="${esc(book?.isbn || '')}" placeholder="978-… (optional)"></div>
        <div class="field"><label for="bk-shelf">Shelf</label>
          <input id="bk-shelf" name="shelf" maxlength="30" autocomplete="off" value="${esc(book?.shelf || '')}" placeholder="e.g. A-3"></div>
        <div class="field"><label for="bk-copies">Total copies <span class="req">*</span></label>
          <input id="bk-copies" name="total_copies" type="number" min="1" max="500" step="1" inputmode="numeric" required value="${esc(book?.total_copies ?? 1)}"></div>
      </div>
      ${isEdit ? `<div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>${num(book.borrowed_copies || 0)} ${plural(book.borrowed_copies || 0, 'copy', 'copies')} currently on loan. Total copies cannot drop below that number.</span></div>` : ''}
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="bk-form" id="bk-submit">${icon(isEdit ? 'check' : 'plus', 16)} ${isEdit ? 'Save changes' : 'Add book'}</button>`;

  openModal({
    title: isEdit ? 'Edit book' : 'Add a book to the library',
    eyebrow: isEdit ? book.title : 'Library catalogue',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#bk-form');
      const errorBox = el.querySelector('#bk-error');
      const submitBtn = el.querySelector('#bk-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        if (!val('title')) { showFormError(errorBox, 'Please enter the book title.'); el.querySelector('#bk-title').focus(); return; }
        if (!val('author')) { showFormError(errorBox, 'Please enter the author.'); el.querySelector('#bk-author').focus(); return; }
        const copies = Number(val('total_copies'));
        if (!Number.isInteger(copies) || copies < 1) { showFormError(errorBox, 'Total copies must be at least 1.'); el.querySelector('#bk-copies').focus(); return; }
        const payload = {
          title: val('title'), author: val('author'), category: val('category') || 'General',
          isbn: val('isbn'), shelf: val('shelf'), total_copies: copies
        };
        setBusy(submitBtn, true, 'Saving…');
        try {
          if (isEdit) {
            await patch(`/api/library/books/${book.id}`, payload);
            close();
            toast(`Updated “${payload.title}”.`);
          } else {
            await post('/api/library/books', payload);
            close();
            toast(`“${payload.title}” added to the catalogue.`);
          }
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not save the book.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

async function loadBorrowers(ctx) {
  try {
    const res = await get('/api/students');
    return { students: res.data || [], staff: await ctx.staffList() };
  } catch (err) {
    // The accountant role cannot read /api/students; derive names from fee invoices instead.
    const [fees, staff] = await Promise.all([
      get('/api/fees').catch(() => ({ invoices: [] })),
      ctx.staffList().catch(() => [])
    ]);
    const map = new Map();
    for (const inv of fees.invoices || []) {
      if (!map.has(inv.student_id)) {
        map.set(inv.student_id, {
          id: inv.student_id, full_name: inv.student_name,
          class_name: inv.class_name || '', roll_no: inv.roll_no
        });
      }
    }
    return { students: [...map.values()].sort((a, b) => String(a.class_name).localeCompare(String(b.class_name)) || (a.full_name || '').localeCompare(b.full_name || '')), staff };
  }
}

async function openIssueModal(ctx, books, onDone) {
  const borrowers = await loadBorrowers(ctx);
  const today = (ctx.meta && ctx.meta.today_ad) || new Date().toISOString().slice(0, 10);
  const defaultDue = addDays(today, 14);
  const available = books.filter((b) => Number(b.available_copies) > 0);
  const content = `<div class="form-error" id="loan-error" role="alert" hidden></div>
    <form id="loan-form" novalidate>
      <div class="form-grid">
        <div class="field span-2"><label for="loan-book">Book <span class="req">*</span></label>
          <select id="loan-book" name="book_id" required>${options(
            available.map((b) => ({ value: b.id, label: `${b.title} — ${b.author} (${b.available_copies} available)` })),
            '', { placeholder: available.length ? 'Select a book…' : 'No copies available right now' }
          )}</select></div>
        <div class="field"><label for="loan-type">Borrower type <span class="req">*</span></label>
          <select id="loan-type" name="borrower_type">
            <option value="student">Student</option>
            <option value="staff">Staff member</option>
          </select></div>
        <div class="field" id="loan-student-field"><label for="loan-student">Student <span class="req">*</span></label>
          <select id="loan-student" name="student_id">${options(
            borrowers.students.map((s) => ({ value: s.id, label: `${s.full_name}${s.class_name ? ` · ${s.class_name}` : ''}${s.roll_no ? ` (Roll ${s.roll_no})` : ''}` })),
            '', { placeholder: borrowers.students.length ? 'Select a student…' : 'No students found' }
          )}</select></div>
        <div class="field" id="loan-staff-field" hidden><label for="loan-staff">Staff member <span class="req">*</span></label>
          <select id="loan-staff" name="staff_id">${options(
            borrowers.staff.map((s) => ({ value: s.id, label: `${s.full_name} · ${s.role_title || s.department}` })),
            '', { placeholder: 'Select a staff member…' }
          )}</select></div>
        <div class="field"><label for="loan-issued">Issued date (AD) <span class="req">*</span></label>
          <input id="loan-issued" name="issued_date_ad" type="date" max="${today}" required value="${today}"></div>
        <div class="field"><label for="loan-due">Due date (AD) <span class="req">*</span></label>
          <input id="loan-due" name="due_date_ad" type="date" min="${today}" required value="${defaultDue}"></div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Loans are due 14 days after issue by default. Overdue books accrue a fine of NPR ${FINE_PER_DAY} per day when returned.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="loan-form" id="loan-submit" ${available.length ? '' : 'disabled'}>${icon('book', 16)} Issue book</button>`;

  openModal({
    title: 'Issue a book',
    eyebrow: 'Library loans',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#loan-form');
      const errorBox = el.querySelector('#loan-error');
      const submitBtn = el.querySelector('#loan-submit');
      const typeSel = el.querySelector('#loan-type');
      const studentField = el.querySelector('#loan-student-field');
      const staffField = el.querySelector('#loan-staff-field');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      const syncType = () => {
        const isStudent = typeSel.value === 'student';
        studentField.hidden = !isStudent;
        staffField.hidden = isStudent;
      };
      typeSel.addEventListener('change', syncType);
      syncType();
      el.querySelector('#loan-issued').addEventListener('change', (e) => {
        if (e.target.value) el.querySelector('#loan-due').value = addDays(e.target.value, 14);
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        if (!val('book_id')) { showFormError(errorBox, 'Please choose a book with an available copy.'); el.querySelector('#loan-book').focus(); return; }
        const type = val('borrower_type');
        if (type === 'student' && !val('student_id')) { showFormError(errorBox, 'Please select the student borrowing the book.'); el.querySelector('#loan-student').focus(); return; }
        if (type === 'staff' && !val('staff_id')) { showFormError(errorBox, 'Please select the staff member borrowing the book.'); el.querySelector('#loan-staff').focus(); return; }
        if (!val('issued_date_ad')) { showFormError(errorBox, 'Please enter the issued date.'); el.querySelector('#loan-issued').focus(); return; }
        if (!val('due_date_ad')) { showFormError(errorBox, 'Please enter the due date.'); el.querySelector('#loan-due').focus(); return; }
        const payload = {
          book_id: Number(val('book_id')), borrower_type: type,
          issued_date_ad: val('issued_date_ad'), due_date_ad: val('due_date_ad')
        };
        if (type === 'student') payload.student_id = Number(val('student_id'));
        else payload.staff_id = Number(val('staff_id'));
        setBusy(submitBtn, true, 'Issuing…');
        try {
          await post('/api/library/loans', payload);
          close();
          toast('Book issued. Due date recorded.');
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not issue the book.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

function openReturnModal(loan, onDone) {
  const today = new Date().toISOString().slice(0, 10);
  const loanToday = new Date().toISOString().slice(0, 10);
  const content = `<div class="form-error" id="ret-error" role="alert" hidden></div>
    <form id="ret-form" novalidate>
      <div class="form-note form-note--info" style="margin-bottom:14px">${icon('book', 16)}<span><strong>${esc(loan.book_title)}</strong> issued to ${esc(loan.borrower_name)} · due ${esc(loan.due_date_ad)}</span></div>
      <div class="field"><label for="ret-date">Returned date (AD) <span class="req">*</span></label>
        <input id="ret-date" name="returned_date_ad" type="date" max="${loanToday}" required value="${today}"></div>
      <div class="hint" style="margin-top:10px">${loan.overdue
        ? `<strong style="color:var(--crimson)">Overdue by ${loan.days_overdue} ${plural(loan.days_overdue, 'day')}</strong> — the fine is NPR ${FINE_PER_DAY} per day and is calculated from the returned date.`
        : `Not overdue yet — a fine of NPR ${FINE_PER_DAY} per day applies only if returned after ${esc(loan.due_date_ad)}.`}</div>
      ${loan.due_date_ad ? `<div class="hint" data-fine-preview style="margin-top:6px"></div>` : ''}
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="ret-form" id="ret-submit">${icon('check', 16)} Confirm return</button>`;

  openModal({
    title: 'Return a book',
    eyebrow: 'Library loans',
    size: 'md',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#ret-form');
      const errorBox = el.querySelector('#ret-error');
      const submitBtn = el.querySelector('#ret-submit');
      const dateInput = el.querySelector('#ret-date');
      const preview = el.querySelector('[data-fine-preview]');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      const syncPreview = () => {
        if (!preview) return;
        const d = dateInput.value;
        if (!d) { preview.textContent = ''; return; }
        const due = new Date(`${loan.due_date_ad}T00:00:00Z`);
        const ret = new Date(`${d}T00:00:00Z`);
        const days = Math.max(0, Math.round((ret - due) / 86400000));
        const fine = Math.min(100000, days * FINE_PER_DAY);
        preview.innerHTML = days > 0
          ? `Fine on return: <strong style="color:var(--crimson)">${npr(fine)}</strong> (${days} ${plural(days, 'day')} overdue)`
          : 'No fine — returned on time.';
      };
      dateInput.addEventListener('input', syncPreview);
      dateInput.addEventListener('change', syncPreview);
      syncPreview();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        if (!dateInput.value) { showFormError(errorBox, 'Please enter the returned date.'); dateInput.focus(); return; }
        setBusy(submitBtn, true, 'Returning…');
        try {
          const res = await post(`/api/library/loans/${loan.id}/return`, { returned_date_ad: dateInput.value });
          close();
          toast(res.fine_amount > 0
            ? `Book returned. Fine collected: ${npr(res.fine_amount)} (${res.days_overdue} ${plural(res.days_overdue, 'day')} overdue).`
            : 'Book returned on time. No fine.');
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not return the book.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  const role = ctx.user.role;
  const canManageBooks = role === 'admin' || role === 'accountant';
  const tab = query.get('tab') === 'loans' ? 'loans' : 'books';
  const qStatus = query.get('status');
  const statusFilter = ['borrowed', 'returned', 'all'].includes(qStatus) ? qStatus : 'borrowed';

  const [booksRes, loansRes] = await Promise.all([
    get('/api/library/books'),
    get('/api/library/loans?status=all')
  ]);
  const books = booksRes.data || [];
  const allLoans = loansRes.data || [];
  const borrowedCount = allLoans.filter((l) => l.status === 'borrowed').length;
  const overdueLoans = allLoans.filter((l) => l.overdue);
  const totalCopies = books.reduce((s, b) => s + Number(b.total_copies || 0), 0);
  const availableCopies = books.reduce((s, b) => s + Number(b.available_copies || 0), 0);
  const finePerDay = (ctx.meta && ctx.meta.library_fine_per_day) || FINE_PER_DAY;
  const loans = statusFilter === 'all' ? allLoans : allLoans.filter((l) => l.status === statusFilter);

  const tabHtml = `<div class="tabs" role="tablist">
    <a class="tab${tab === 'books' ? ' is-active' : ''}" href="#/library?tab=books" role="tab" aria-selected="${tab === 'books'}">${icon('book', 15)} Books <span class="muted small">${books.length}</span></a>
    <a class="tab${tab === 'loans' ? ' is-active' : ''}" href="#/library?tab=loans" role="tab" aria-selected="${tab === 'loans'}">${icon('calendar', 15)} Loans <span class="muted small">${borrowedCount} out</span></a>
  </div>`;

  const booksTable = books.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Title</th><th>Author</th><th>Category</th><th>Shelf</th><th class="num">Copies</th><th class="num">Available</th><th class="num">On loan</th>${canManageBooks ? '<th class="num">Action</th>' : ''}</tr></thead>
        <tbody id="lib-books-body">${books.map((b) => `<tr>
          <td><span class="cell-main">${esc(b.title)}</span><div class="cell-user__sub">${b.isbn ? `ISBN ${esc(b.isbn)}` : '—'}</div></td>
          <td>${esc(b.author)}</td>
          <td><span class="tag">${esc(b.category || 'General')}</span></td>
          <td>${b.shelf ? `<span class="tag tag--mono">${esc(b.shelf)}</span>` : '—'}</td>
          <td class="num">${num(b.total_copies)}</td>
          <td class="num"><strong>${num(b.available_copies)}</strong></td>
          <td class="num">${Number(b.borrowed_copies) > 0 ? `<span class="badge badge--partial">${num(b.borrowed_copies)} out</span>` : '<span class="muted small">0</span>'}</td>
          ${canManageBooks ? `<td class="num"><button class="btn btn--soft btn--sm" type="button" data-edit-book="${b.id}">${icon('book', 14)} Edit</button></td>` : ''}
        </tr>`).join('')}</tbody>
      </table></div>`
    : emptyState('book', 'No books in the catalogue', canManageBooks ? 'Add the first title to start lending books to students and staff.' : 'Books added by the library or accounts team will appear here.');

  const loansTable = loans.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Borrower</th><th>Book</th><th>Issued</th><th>Due</th><th>Returned</th><th>Status</th><th class="num">Fine</th><th class="num">Action</th></tr></thead>
        <tbody id="lib-loans-body">${loans.map((l) => {
          const fine = l.status === 'returned' ? Number(l.fine_amount || 0) : Number(l.accrued_fine || 0);
          const badge = l.status === 'returned'
            ? `<span class="badge badge--present">Returned</span>`
            : l.overdue
              ? `<span class="badge badge--overdue">Overdue · ${num(l.days_overdue)}d</span>`
              : `<span class="badge badge--partial">Borrowed</span>`;
          return `<tr>
            <td><div class="cell-main">${esc(l.borrower_name || '—')}</div><div class="cell-user__sub">${esc(l.borrower_detail || (l.borrower_type === 'staff' ? 'Staff' : 'Student'))}</div></td>
            <td><div class="cell-main">${esc(l.book_title)}</div><div class="cell-user__sub">${esc(l.book_author || '')}${l.book_category ? ` · ${esc(l.book_category)}` : ''}</div></td>
            <td><span class="tag tag--mono">${esc(l.issued_date_ad || '—')}</span></td>
            <td><span class="tag tag--mono">${esc(l.due_date_ad || '—')}</span></td>
            <td>${l.returned_date_ad ? `<span class="tag tag--mono">${esc(l.returned_date_ad)}</span>` : '<span class="muted small">—</span>'}</td>
            <td>${badge}</td>
            <td class="num">${fine > 0 ? `<strong style="color:var(--crimson)">${npr(fine)}</strong>` : '—'}</td>
            <td class="num">${l.status === 'borrowed'
              ? `<button class="btn btn--soft btn--sm" type="button" data-return="${l.id}">${icon('check', 14)} Return</button>`
              : '<span class="muted small">—</span>'}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>`
    : emptyState('calendar', 'No loans found', statusFilter === 'borrowed' ? 'No books are currently on loan. Issue a book from the Loans tab.' : statusFilter === 'returned' ? 'Returned loans will be listed here.' : 'Issue a book to a student or staff member to see it here.');

  const headerAction = tab === 'books'
    ? (canManageBooks ? `<button class="btn btn--primary" type="button" id="lib-add-book">${icon('plus', 16)} Add book</button>` : '')
    : `<button class="btn btn--primary" type="button" id="lib-issue">${icon('book', 16)} Issue book</button>`;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Library</div>
        <h1>Library</h1>
        <p class="page-head__sub">Catalogue of books, copies issued to students and staff, and overdue fines at NPR ${num(finePerDay)} per day.${canManageBooks ? ' Add or update titles and keep copy counts accurate.' : ' Issue and return books at the counter.'}</p>
      </div>
      <div class="page-head__actions">${headerAction}</div>
    </div>

    <div class="stat-grid" style="margin-bottom:16px">
      ${statCard({ label: 'Titles', value: num(books.length), iconName: 'book', tone: 'green', sub: `${num(totalCopies)} total ${plural(totalCopies, 'copy', 'copies')} · ${num(availableCopies)} on shelf` })}
      ${statCard({ label: 'On loan', value: num(borrowedCount), iconName: 'calendar', tone: 'gold', sub: `${num(allLoans.filter((l) => l.status === 'returned').length)} returned so far` })}
      ${statCard({ label: 'Overdue', value: num(overdueLoans.length), iconName: 'alert', tone: 'crimson', sub: overdueLoans.length ? `${npr(overdueLoans.reduce((s, l) => s + Number(l.accrued_fine || 0), 0))} accrued fine` : 'Nothing overdue' })}
      ${statCard({ label: 'Fine rate', value: `${npr(finePerDay)}/day`, iconName: 'wallet', sub: 'Charged on return after due date' })}
    </div>

    <div style="margin-bottom:16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">
      ${tabHtml}
      ${tab === 'loans' ? `<div class="field" style="min-width:160px;margin:0">
        <select id="lib-status" aria-label="Filter loans by status">${options([
          { value: 'borrowed', label: 'Borrowed (on loan)' }, { value: 'returned', label: 'Returned' }, { value: 'all', label: 'All loans' }
        ], statusFilter)}</select></div>` : ''}
    </div>

    <section class="card card--pad">
      <div class="card__head">
        <div>
          <h2 class="card__title">${tab === 'books' ? 'Book catalogue' : 'Loan register'}</h2>
          <div class="card__sub">${tab === 'books'
            ? `${books.length} ${plural(books.length, 'title')} · copies sync automatically as books are issued and returned`
            : `${loans.length} ${plural(loans.length, tab === 'loans' ? 'loan' : 'loan')} shown · fines calculated at NPR ${num(finePerDay)} per day overdue`}</div>
        </div>
      </div>
      ${tab === 'books' ? booksTable : loansTable}
    </section>
  </div>`;

  root.querySelector('#lib-status')?.addEventListener('change', (e) => {
    location.hash = `#/library?tab=loans&status=${encodeURIComponent(e.target.value)}`;
  });

  root.querySelector('#lib-add-book')?.addEventListener('click', () => {
    const categories = [...new Set([...FALLBACK_CATEGORIES, ...books.map((b) => b.category).filter(Boolean)])];
    openBookModal(null, categories, () => ctx.refresh());
  });

  root.querySelector('#lib-issue')?.addEventListener('click', () => {
    openIssueModal(ctx, books, () => ctx.refresh());
  });

  root.querySelector('#lib-books-body')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-edit-book]');
    if (!btn) return;
    const book = books.find((b) => b.id === Number(btn.dataset.editBook));
    if (!book) return;
    const categories = [...new Set([...FALLBACK_CATEGORIES, ...books.map((b) => b.category).filter(Boolean)])];
    openBookModal(book, categories, () => ctx.refresh());
  });

  root.querySelector('#lib-loans-body')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-return]');
    if (!btn) return;
    const loan = allLoans.find((l) => l.id === Number(btn.dataset.return));
    if (loan) openReturnModal(loan, () => ctx.refresh());
  });
}
