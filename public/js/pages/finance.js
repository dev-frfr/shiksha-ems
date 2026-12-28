// Shiksha EMS — school expenses ledger (finance alongside fees).
import {
  get, post, del, esc, npr, npr2, num, plural, METHOD_LABELS, titleCase
} from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, options, confirmModal, feeBadge
} from '../ui.js';

const FALLBACK_CATEGORIES = ['salary', 'utilities', 'maintenance', 'supplies', 'events', 'transport', 'other'];
const FALLBACK_METHODS = ['cash', 'esewa', 'khalti', 'fonepay', 'bank'];
const CATEGORY_LABELS = {
  salary: 'Salary', utilities: 'Utilities', maintenance: 'Maintenance', supplies: 'Supplies',
  events: 'Events', transport: 'Transport', other: 'Other'
};
const CATEGORY_LABELS_EXTRA = {
  ...CATEGORY_LABELS,
  exam: 'Examination', lab: 'Laboratory', library: 'Library', tuition: 'Tuition'
};

function statCard({ label, value, iconName, tone = '', sub = '', money = false }) {
  return `<div class="stat">
    <div class="stat__top"><span class="stat__label">${esc(label)}</span>
      <span class="stat__icon${tone ? ` stat__icon--${tone}` : ''}">${icon(iconName, 17)}</span></div>
    <div class="stat__value${money ? ' stat__value--money' : ''}">${value}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

function openExpenseModal(ctx, onDone) {
  const categories = (ctx.meta && ctx.meta.expense_categories) || FALLBACK_CATEGORIES;
  const methods = (ctx.meta && ctx.meta.payment_methods) || FALLBACK_METHODS;
  const todayBs = (ctx.meta && ctx.meta.today_bs_iso) || '';
  const content = `<div class="form-error" id="exp-error" role="alert" hidden></div>
    <form id="exp-form" novalidate>
      <div class="form-grid">
        <div class="field span-2"><label for="exp-title">Expense title <span class="req">*</span></label>
          <input id="exp-title" name="title" maxlength="120" autocomplete="off" required placeholder="e.g. Monthly electricity bill"></div>
        <div class="field"><label for="exp-category">Category <span class="req">*</span></label>
          <select id="exp-category" name="category" required>${options(categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] || titleCase(c) })), 'supplies')}</select></div>
        <div class="field"><label for="exp-amount">Amount (NPR) <span class="req">*</span></label>
          <input id="exp-amount" name="amount" type="number" min="0.01" max="10000000" step="0.01" inputmode="decimal" required placeholder="e.g. 4500"></div>
        <div class="field"><label for="exp-method">Paid by</label>
          <select id="exp-method" name="method">${options(methods.map((m) => ({ value: m, label: METHOD_LABELS[m] || m })), 'bank')}</select></div>
        <div class="field"><label for="exp-date">Expense date (BS) <span class="req">*</span></label>
          <input id="exp-date" name="expense_date_bs" maxlength="10" inputmode="numeric" required value="${esc(todayBs)}" placeholder="2083-09-13"></div>
        <div class="field"><label for="exp-vendor">Vendor / payee</label>
          <input id="exp-vendor" name="vendor" maxlength="120" autocomplete="off" placeholder="e.g. Nepal Electricity Authority"></div>
        <div class="field span-2"><label for="exp-notes">Notes</label>
          <textarea id="exp-notes" name="notes" maxlength="400" placeholder="Bill number, purpose or approval reference"></textarea></div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Expenses are recorded in Bikram Sambat and kept in the school ledger with the staff member who entered them. Fees collected are tracked separately under Fees &amp; receipts.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="exp-form" id="exp-submit">${icon('plus', 16)} Record expense</button>`;

  openModal({
    title: 'Record an expense',
    eyebrow: 'Finance ledger',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#exp-form');
      const errorBox = el.querySelector('#exp-error');
      const submitBtn = el.querySelector('#exp-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        const title = val('title');
        const amount = Number(val('amount'));
        const dateBs = val('expense_date_bs');
        if (!title) { showFormError(errorBox, 'Please enter an expense title.'); el.querySelector('#exp-title').focus(); return; }
        if (!Number.isFinite(amount) || amount <= 0) { showFormError(errorBox, 'Amount must be a positive number.'); el.querySelector('#exp-amount').focus(); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateBs)) { showFormError(errorBox, 'Expense date (BS) must look like 2083-09-13.'); el.querySelector('#exp-date').focus(); return; }
        setBusy(submitBtn, true, 'Recording…');
        try {
          await post('/api/expenses', {
            title,
            category: val('category'),
            amount,
            method: val('method') || 'bank',
            vendor: val('vendor'),
            expense_date_bs: dateBs,
            notes: val('notes')
          });
          close();
          toast(`Expense “${title}” of ${npr(amount)} recorded.`);
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not record the expense.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  const categories = (ctx.meta && ctx.meta.expense_categories) || FALLBACK_CATEGORIES;
  const qCategory = query.get('category');
  const category = categories.includes(qCategory) ? qCategory : '';

  const res = await get(`/api/expenses${category ? `?category=${encodeURIComponent(category)}` : ''}`);
  const rows = res.data || [];
  const summary = res.summary || { count: 0, total: 0, by_category: {} };
  const todayBs = res.today_bs || (ctx.meta && ctx.meta.today_bs_short) || '';

  const categoryEntries = Object.entries(summary.by_category || {}).sort((a, b) => b[1] - a[1]);
  const maxCat = categoryEntries.length ? Math.max(...categoryEntries.map(([, v]) => Number(v || 0))) : 0;
  const largest = categoryEntries[0];
  const avg = summary.count ? summary.total / summary.count : 0;

  const breakdown = categoryEntries.length
    ? `<div class="hbar">${categoryEntries.map(([cat, val]) => {
        const width = maxCat ? Math.max(3, Math.round((Number(val) / maxCat) * 100)) : 0;
        return `<div class="hbar__row">
          <span class="hbar__label">${esc(CATEGORY_LABELS[cat] || categoryLabels(cat))}</span>
          <span class="hbar__track"><span class="hbar__fill${cat === 'salary' ? '' : ' hbar__fill--gold'}" style="width:${width}%"></span></span>
          <span class="hbar__value">${Math.round(Number(val))}</span>
        </div>
        <div class="muted small" style="margin-top:-6px;padding-left:122px">${npr(val)}</div>`;
      }).join('')}</div>`
    : emptyState('wallet', 'No expenses recorded', 'Recorded expenses will be grouped by category here.');

  const tableRows = rows.length
    ? rows.map((row) => `<tr>
        <td><span class="tag tag--mono">${esc(row.expense_date_bs || '—')}</span></td>
        <td><span class="cell-main">${esc(row.title)}</span>
          <div class="cell-user__sub">${esc(row.vendor || '—')}${row.notes ? ` · ${esc(row.notes)}` : ''}</div></td>
        <td><span class="tag">${esc(CATEGORY_LABELS[row.category] || categoryLabel(row.category))}</span></td>
        <td>${esc(METHOD_LABELS[row.method] || row.method || '—')}</td>
        <td>${esc(row.recorded_by_name || '—')}</td>
        <td class="num"><strong>${npr(row.amount)}</strong></td>
        <td class="num"><button class="btn btn--ghost btn--sm" type="button" data-del="${row.id}" aria-label="Delete expense ${esc(row.title)}">${icon('close', 14)}</button></td>
      </tr>`).join('')
    : `<tr><td colspan="7">${emptyState('receipt', 'No expenses found', category ? 'No expenses have been recorded in this category yet.' : 'Record the first school expense to see it here.')}</td></tr>`;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Finance</div>
        <h1>Expenses ledger</h1>
        <p class="page-head__sub">Track school spending by category — salaries, utilities, maintenance, supplies, events and transport. Every entry is dated in Bikram Sambat and attributed to the staff member who recorded it.</p>
      </div>
      <div class="page-head__actions">
        <button class="btn btn--primary" type="button" id="exp-new-btn">${icon('plus', 16)} Add expense</button>
      </div>
    </div>

    <div class="stat-grid" style="margin-bottom:16px">
      ${statCard({ label: 'Total expenses', iconName: 'wallet', tone: 'crimson', money: true, value: npr(summary.total), sub: `${summary.count} ${plural(summary.count, 'entry', 'entries')}${category ? ` · ${CATEGORY_LABELS[category] || category}` : ' · all categories'}` })}
      ${statCard({ label: 'Average entry', iconName: 'receipt', tone: 'gold', money: true, value: npr(avg), sub: 'Per recorded expense' })}
      ${statCard({ label: 'Largest category', iconName: 'activity', tone: 'green', value: largest ? esc(CATEGORY_LABELS[largest[0]] || categoryLabel(largest[0])) : '—', sub: largest ? `${npr(largest[1])} across the ledger` : 'No expenses yet' })}
      ${statCard({ label: 'Today (BS)', iconName: 'calendar', value: esc(todayBs || '—'), sub: 'Nepal standard time' })}
    </div>

    <div class="grid-2--wide grid-2">
      <section class="card card--pad">
        <div class="card__head">
          <div><h2 class="card__title">Expense records</h2><div class="card__sub">${rows.length} ${plural(rows.length, 'expense')} shown · newest first</div></div>
        </div>
        <div class="filters">
          <div class="field">
            <label for="fin-category">Category</label>
            <select id="fin-category">${options(categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] || titleCase(c) })), category, { placeholder: 'All categories' })}</select>
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Date (BS)</th><th>Expense</th><th>Category</th><th>Method</th><th>Recorded by</th><th class="num">Amount</th><th class="num"></th></tr></thead>
            <tbody id="exp-body">${tableRows}</tbody>
          </table>
        </div>
      </section>

      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Spending by category</h2><div class="card__sub">${category ? `Filtered to ${CATEGORY_LABELS[category] || category}` : 'Share of total expenses'}</div></div>
          </div>
          ${breakdown}
        </section>
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Budget note</h2><div class="card__sub">How the ledger fits together</div></div>
          </div>
          <p class="muted" style="font-size:13.5px;line-height:1.6">Fee income is invoiced and collected under <a class="cell-main" href="#/fees">Fees &amp; receipts</a>. This ledger records what the school spends. Both use the Nepali payment methods — cash at the counter, eSewa, Khalti, Fonepay or bank transfer — so receipts and vouchers reconcile.</p>
          <div class="form-note form-note--info" style="margin-top:12px">${icon('info', 16)}<span>Expense entries can be deleted if recorded by mistake. Deletions are written to the activity log with the amount and title.</span></div>
        </section>
      </div>
    </div>
  </div>`;

  function categoryLabel(cat) { return CATEGORY_LABELS_EXTRA[cat] || titleCase(cat || ''); }

  root.querySelector('#fin-category').addEventListener('change', (e) => {
    const value = e.target.value;
    location.hash = value ? `#/finance?category=${encodeURIComponent(value)}` : '#/finance';
  });

  root.querySelector('#exp-new-btn').addEventListener('click', () => {
    openExpenseModal(ctx, () => ctx.refresh());
  });

  root.querySelector('#exp-body').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del]');
    if (!btn) return;
    const row = rows.find((r) => r.id === Number(btn.dataset.del));
    if (!row) return;
    confirmModal({
      title: 'Delete this expense?',
      message: `“${row.title}” (${npr(row.amount)}, ${row.expense_date_bs} BS) will be removed from the ledger. This cannot be undone.`,
      confirmLabel: 'Delete expense',
      busyLabel: 'Deleting…',
      onConfirm: async () => {
        await del(`/api/expenses/${row.id}`);
        toast(`Deleted expense “${row.title}”.`);
        await ctx.refresh();
      }
    });
  });
}

function categoryLabels(cat) {
  return CATEGORY_LABELS_EXTRA[cat] || titleCase(cat || '');
}
