// School expenses (finance ledger alongside fees).
import { all, get, run } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, oneOf, idParam
} from '../http-utils.js';
import { isValidBS, todayAD, bsShort } from '../bs.js';
import { round2 } from '../grades.js';
import {
  addRoute, requireRole, audit, respond, EXPENSE_CATEGORIES, PAYMENT_METHODS
} from '../app-core.js';

function summariseExpenses(rows) {
  const byCategory = {};
  let total = 0;
  for (const r of rows) {
    const amount = round2(r.amount);
    total += amount;
    byCategory[r.category] = round2((byCategory[r.category] || 0) + amount);
  }
  return { count: rows.length, total: round2(total), by_category: byCategory };
}

addRoute('GET', '/api/expenses', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const params = [];
  const where = ['1 = 1'];
  const category = ctx.query.get('category');
  if (category) {
    oneOf(category, 'category', EXPENSE_CATEGORIES);
    where.push('e.category = ?');
    params.push(category);
  }
  const data = all(
    `SELECT e.*, u.name AS recorded_by_name
     FROM expenses e LEFT JOIN users u ON u.id = e.recorded_by
     WHERE ${where.join(' AND ')}
     ORDER BY e.expense_date_bs DESC, e.id DESC`,
    ...params
  );
  return { data, summary: summariseExpenses(data), today_bs: bsShort(todayAD()) };
});

addRoute('POST', '/api/expenses', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const b = ctx.body;
  const title = requireStr(b.title, 'Expense title', { max: 120 });
  const category = oneOf(b.category, 'Category', EXPENSE_CATEGORIES);
  const amount = round2(numberIn(b.amount, 'Amount', { min: 0.01, max: 10_000_000 }));
  const method = b.method === undefined || b.method === null || b.method === ''
    ? 'bank'
    : oneOf(b.method, 'Payment method', PAYMENT_METHODS);
  const vendor = optionalStr(b.vendor, 'Vendor', { max: 120 });
  const expenseDateBs = requireStr(b.expense_date_bs, 'Expense date (BS)', { max: 10 });
  if (!isValidBS(expenseDateBs)) {
    throw new HttpError(400, 'Expense date (BS) must be a real BS date written like 2083-09-15');
  }
  const notes = optionalStr(b.notes, 'Notes', { max: 400 });
  const res = run(
    `INSERT INTO expenses (title, category, amount, method, vendor, expense_date_bs, notes, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    title, category, amount, method, vendor, expenseDateBs, notes, ctx.user.id
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'expense.create', 'expense', id, `${title} – NPR ${amount} (${category}) on ${expenseDateBs} BS`);
  return respond(201, {
    data: get(
      `SELECT e.*, u.name AS recorded_by_name FROM expenses e
       LEFT JOIN users u ON u.id = e.recorded_by WHERE e.id = ?`,
      id
    )
  });
});

addRoute('DELETE', '/api/expenses/:id', async (ctx) => {
  requireRole(ctx, 'admin', 'accountant');
  const id = idParam(ctx.params.id);
  const existing = get('SELECT * FROM expenses WHERE id = ?', id);
  if (!existing) throw new HttpError(404, 'Expense not found');
  run('DELETE FROM expenses WHERE id = ?', id);
  audit(ctx.user, 'expense.delete', 'expense', id, `Deleted ${existing.title} – NPR ${round2(existing.amount)}`);
  return { ok: true };
});
