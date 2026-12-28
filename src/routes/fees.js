// Fee structures, invoices (with scholarship discounts), payments and receipts.
import { all, get, run, tx } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, oneOf, idParam, BS_PERIOD_RE
} from '../http-utils.js';
import { todayAD, bsString, bsShort, adToBs, isValidAD, isValidBS } from '../bs.js';
import { round2 } from '../grades.js';
import {
  listInvoices, summariseInvoices, paymentMethodBreakdown
} from '../dashboard.js';
import {
  addRoute, requireRole, audit, loadClass, currentSchool, respond,
  PAYMENT_METHODS, FEE_CATEGORIES, FEE_FREQUENCIES
} from '../app-core.js';

function loadStructure(id) {
  const row = get('SELECT * FROM fee_structures WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Fee structure not found');
  return row;
}

function boolFlag(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false') return 0;
  throw new HttpError(400, 'is_active must be true or false');
}

function parseStructurePayload(b, existing = null) {
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const name = requireStr(raw('name', existing?.name), 'Fee name', { max: 120 });
  const category = oneOf(raw('category', existing?.category ?? 'tuition'), 'Category', FEE_CATEGORIES);
  const gradeRaw = raw('grade', existing?.grade);
  const grade = gradeRaw === undefined || gradeRaw === null || gradeRaw === ''
    ? null
    : numberIn(gradeRaw, 'Grade', { min: 1, max: 12, integer: true });
  const amount = round2(numberIn(raw('amount', existing?.amount), 'Amount', { min: 0.01, max: 1_000_000 }));
  const frequency = oneOf(raw('frequency', existing?.frequency ?? 'monthly'), 'Frequency', FEE_FREQUENCIES);
  const isActive = boolFlag(raw('is_active', existing?.is_active), existing ? existing.is_active : 1);
  return { name, category, grade, amount, frequency, isActive };
}

addRoute('GET', '/api/fees/structures', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const data = all(
    `SELECT * FROM fee_structures
     ORDER BY CASE category WHEN 'tuition' THEN 1 WHEN 'exam' THEN 2 WHEN 'lab' THEN 3
              WHEN 'transport' THEN 4 WHEN 'library' THEN 5 ELSE 6 END, COALESCE(grade, 0), id`
  );
  return { data };
});

addRoute('POST', '/api/fees/structures', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const p = parseStructurePayload(ctx.body);
  const res = run(
    `INSERT INTO fee_structures (name, category, grade, amount, frequency, is_active)
     VALUES (?, ?, ?, ?, ?, ?)`,
    p.name, p.category, p.grade, p.amount, p.frequency, p.isActive
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'fee_structure.create', 'fee_structure', id,
    `${p.name} – NPR ${p.amount} (${p.frequency}${p.grade ? `, Grade ${p.grade}` : ''})`);
  return respond(201, { data: loadStructure(id) });
});

addRoute('PATCH', '/api/fees/structures/:id', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const existing = loadStructure(idParam(ctx.params.id));
  const p = parseStructurePayload(ctx.body, existing);
  run(
    `UPDATE fee_structures SET name = ?, category = ?, grade = ?, amount = ?, frequency = ?, is_active = ?
     WHERE id = ?`,
    p.name, p.category, p.grade, p.amount, p.frequency, p.isActive, existing.id
  );
  audit(ctx.user, 'fee_structure.update', 'fee_structure', existing.id, `Updated ${p.name} – NPR ${p.amount}`);
  return { data: loadStructure(existing.id) };
});

addRoute('DELETE', '/api/fees/structures/:id', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const existing = loadStructure(idParam(ctx.params.id));
  run('DELETE FROM fee_structures WHERE id = ?', existing.id);
  audit(ctx.user, 'fee_structure.delete', 'fee_structure', existing.id, `Deleted ${existing.name}`);
  return { ok: true };
});

// ---------- invoices / payments ----------
function listPayments(studentId = null, limit = 50) {
  const params = [];
  let where = '1 = 1';
  if (studentId) {
    where += ' AND p.student_id = ?';
    params.push(studentId);
  }
  return all(
    `SELECT p.id, p.receipt_no, p.invoice_id, p.amount, p.method, p.reference, p.paid_at,
            s.full_name AS student_name, c.name AS class_name
     FROM payments p
     JOIN invoices i ON i.id = p.invoice_id
     JOIN students s ON s.id = p.student_id
     LEFT JOIN classes c ON c.id = s.class_id
     WHERE ${where}
     ORDER BY p.paid_at DESC, p.id DESC
     LIMIT ?`,
    ...params, limit
  );
}

addRoute('GET', '/api/fees', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant', 'parent');
  const today = todayAD();
  if (ctx.user.role === 'parent') {
    if (!ctx.user.student_id) {
      return {
        invoices: [], summary: summariseInvoices([]), payments: [], today_bs: bsShort(today)
      };
    }
    const invoices = listInvoices({ studentId: ctx.user.student_id });
    return {
      invoices,
      summary: summariseInvoices(invoices),
      payments: listPayments(ctx.user.student_id, 50),
      today_bs: bsShort(today)
    };
  }
  let invoices = listInvoices();
  const classIdRaw = ctx.query.get('class_id');
  if (classIdRaw) {
    const classId = idParam(classIdRaw, 'class_id');
    loadClass(classId);
    invoices = invoices.filter((inv) => inv.class_id === classId);
  }
  return {
    invoices,
    summary: summariseInvoices(invoices),
    methods: paymentMethodBreakdown(),
    payments: listPayments(null, 50),
    today_bs: bsShort(today)
  };
});

addRoute('POST', '/api/fees/invoices/generate', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const b = ctx.body;
  const title = requireStr(b.title, 'Fee title', { max: 120 });
  const category = oneOf(b.category ?? 'tuition', 'Category', FEE_CATEGORIES);
  const amount = round2(numberIn(b.amount, 'Amount', { min: 0.01, max: 1_000_000 }));
  const dueDateBs = optionalStr(b.due_date_bs, 'Due date (BS)', { max: 10 });
  if (dueDateBs && !isValidBS(dueDateBs)) {
    throw new HttpError(400, 'Due date (BS) must be a real BS date written like 2083-09-15');
  }
  const periodBs = optionalStr(b.period_bs, 'Period', { max: 10 });
  if (periodBs && !BS_PERIOD_RE.test(periodBs)) throw new HttpError(400, 'Period must look like 2083 or 2083-09');
  if (periodBs && periodBs.length === 7) {
    const month = Number(periodBs.slice(5, 7));
    if (month < 1 || month > 12) throw new HttpError(400, 'Period month must be between 01 and 12');
  }
  const applyScholarship = !(b.apply_scholarship === false || b.apply_scholarship === 0
    || b.apply_scholarship === '0' || b.apply_scholarship === 'false');
  let cls = null;
  if (b.class_id !== undefined && b.class_id !== null && b.class_id !== '' && b.class_id !== 'all') {
    cls = loadClass(idParam(b.class_id, 'class_id'));
  }
  const students = cls
    ? all("SELECT id, full_name, scholarship_pct FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no, id", cls.id)
    : all("SELECT id, full_name, scholarship_pct FROM students WHERE status = 'active' ORDER BY id");
  if (!students.length) throw new HttpError(400, 'There are no active students to invoice');

  const result = tx(() => {
    let created = 0;
    let skipped = 0;
    let grossTotal = 0;
    let discountTotal = 0;
    let netTotal = 0;
    for (const st of students) {
      const dup = get(
        "SELECT id FROM invoices WHERE student_id = ? AND title = ? AND COALESCE(period_bs, '') = ?",
        st.id, title, periodBs || ''
      );
      if (dup) {
        skipped += 1;
        continue;
      }
      const pct = applyScholarship ? Number(st.scholarship_pct || 0) : 0;
      const discount = round2((amount * pct) / 100);
      const net = round2(Math.max(0, amount - discount));
      run(
        `INSERT INTO invoices (student_id, title, category, period_bs, gross_amount, discount_amount, amount, due_date_bs)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        st.id, title, category, periodBs, amount, discount, net, dueDateBs
      );
      created += 1;
      grossTotal += amount;
      discountTotal += discount;
      netTotal += net;
    }
    return {
      created, skipped, total_gross: round2(grossTotal),
      total_discount: round2(discountTotal), total_amount: round2(netTotal)
    };
  });
  audit(
    ctx.user, 'invoice.generate', 'invoices', null,
    `${title}: ${result.created} invoice(s) of NPR ${amount} created${cls ? ` for ${cls.name}` : ''}${result.total_discount ? `, NPR ${result.total_discount} scholarship discount` : ''}${result.skipped ? `, ${result.skipped} duplicate(s) skipped` : ''}`
  );
  return respond(201, { ok: true, ...result });
});

function buildReceipt(user, paymentId) {
  if (user.role === 'teacher') throw new HttpError(403, 'You do not have permission to view fee receipts');
  const p = get(
    `SELECT p.*, i.title AS invoice_title, i.category AS invoice_category, i.period_bs,
            i.gross_amount AS invoice_gross, i.discount_amount AS invoice_discount,
            i.amount AS invoice_amount, i.due_date_bs, i.student_id,
            s.full_name AS student_name, s.roll_no, s.guardian_name,
            c.name AS class_name, u.name AS recorded_by_name
     FROM payments p
     JOIN invoices i ON i.id = p.invoice_id
     JOIN students s ON s.id = p.student_id
     LEFT JOIN classes c ON c.id = s.class_id
     LEFT JOIN users u ON u.id = p.recorded_by
     WHERE p.id = ?`,
    paymentId
  );
  if (!p) throw new HttpError(404, 'Receipt not found');
  if (user.role === 'parent' && p.student_id !== user.student_id) {
    throw new HttpError(403, 'You can only view receipts for your own child');
  }
  const paidTotal = round2(get('SELECT COALESCE(SUM(amount), 0) AS t FROM payments WHERE invoice_id = ?', p.invoice_id).t);
  const school = currentSchool();
  const paidDateAd = String(p.paid_at).slice(0, 10);
  return {
    payment_id: p.id, receipt_no: p.receipt_no, paid_at: p.paid_at,
    paid_date_ad: paidDateAd, paid_date_bs: isValidAD(paidDateAd) ? bsString(paidDateAd) : '',
    amount: round2(p.amount), method: p.method, reference: p.reference,
    invoice_id: p.invoice_id, invoice_title: p.invoice_title, invoice_category: p.invoice_category,
    period_bs: p.period_bs, invoice_gross: round2(p.invoice_gross),
    invoice_discount: round2(p.invoice_discount), invoice_amount: round2(p.invoice_amount),
    paid_total: paidTotal, balance: round2(Math.max(0, p.invoice_amount - paidTotal)),
    student: {
      id: p.student_id, full_name: p.student_name, class_name: p.class_name,
      roll_no: p.roll_no, guardian_name: p.guardian_name
    },
    recorded_by: p.recorded_by_name,
    school
  };
}

addRoute('POST', '/api/fees/pay', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const b = ctx.body;
  const invoiceId = idParam(b.invoice_id, 'invoice_id');
  const invoice = get(
    `SELECT i.*, s.full_name AS student_name, s.class_id
     FROM invoices i JOIN students s ON s.id = i.student_id WHERE i.id = ?`,
    invoiceId
  );
  if (!invoice) throw new HttpError(404, 'Invoice not found');
  const method = oneOf(b.method, 'Payment method', PAYMENT_METHODS);
  const amount = round2(numberIn(b.amount, 'Amount', { min: 0.01, max: 1_000_000 }));
  let reference = optionalStr(b.reference, 'Reference', { max: 60 });
  if (method !== 'cash') {
    if (!reference || reference.length < 3) {
      throw new HttpError(400, 'A transaction reference (at least 3 characters) is required for eSewa, Khalti, Fonepay and bank payments');
    }
  } else if (reference && reference.length < 2) {
    reference = null;
  }
  const paymentId = tx(() => {
    const paidBefore = round2(get('SELECT COALESCE(SUM(amount), 0) AS t FROM payments WHERE invoice_id = ?', invoice.id).t);
    const balance = round2(invoice.amount - paidBefore);
    if (balance <= 0.005) throw new HttpError(409, 'This invoice is already fully paid');
    if (amount > balance + 0.005) {
      throw new HttpError(400, `Amount exceeds the outstanding balance of NPR ${balance.toFixed(2)}`);
    }
    const seqRow = get(
      "SELECT receipt_no FROM payments WHERE receipt_no LIKE 'R-%-%' ORDER BY CAST(SUBSTR(receipt_no, 8) AS INTEGER) DESC, id DESC LIMIT 1"
    );
    let seq = 0;
    if (seqRow) {
      const parts = seqRow.receipt_no.split('-');
      const parsed = parseInt(parts[parts.length - 1], 10);
      if (Number.isFinite(parsed)) seq = parsed;
    }
    const bsYear = adToBs(todayAD()).y;
    const receiptNo = `R-${bsYear}-${String(seq + 1).padStart(5, '0')}`;
    const res = run(
      `INSERT INTO payments (invoice_id, student_id, amount, method, reference, receipt_no, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      invoice.id, invoice.student_id, amount, method, reference || null, receiptNo, ctx.user.id
    );
    return { id: Number(res.lastInsertRowid), receiptNo };
  });

  audit(
    ctx.user, 'fee.payment', 'payment', paymentId.id,
    `Receipt ${paymentId.receiptNo}: NPR ${amount} via ${method} for ${invoice.student_name} (${invoice.title})`
  );
  return respond(201, { ok: true, receipt: buildReceipt(ctx.user, paymentId.id) });
});

addRoute('GET', '/api/fees/receipt/:id', async (ctx) => {
  if (ctx.user.role === 'teacher') {
    throw new HttpError(403, 'You do not have permission to view fee receipts');
  }
  requireRole(ctx, 'admin', 'accountant', 'parent');
  return { data: buildReceipt(ctx.user, idParam(ctx.params.id)) };
});
