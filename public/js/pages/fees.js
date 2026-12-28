// Shiksha EMS — fees, receipts and payment recording (Nepali payment methods).
import {
  get, post, esc, npr, npr2, num, fmtWhen, plural, METHOD_LABELS
} from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, feeBadge, options, printArea
} from '../ui.js';

function statCard({ label, value, iconName, tone = '', sub = '', alert = false, money = false }) {
  return `<div class="stat${alert ? ' stat--alert' : ''}">
    <div class="stat__top"><span class="stat__label">${esc(label)}</span>
      <span class="stat__icon${tone ? ` stat__icon--${tone}` : ''}">${icon(iconName, 17)}</span></div>
    <div class="stat__value${money ? ' stat__value--money' : ''}">${value}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

// ======================================================================
// Receipt (shared by admin + parent)
// ======================================================================
export function receiptHtml(r) {
  const school = r.school || {};
  const student = r.student || {};
  const kv = (k, v) => `<div class="report__kv"><div class="report__kv-k">${esc(k)}</div><div class="report__kv-v">${v}</div></div>`;
  const methodLabel = METHOD_LABELS[r.method] || r.method;

  return `<div class="receipt print-area">
    <div class="receipt__head">
      <div>
        <div class="receipt__school">${esc(school.name || '')}</div>
        ${school.name_np ? `<div class="receipt__school-np np">${esc(school.name_np)}</div>` : ''}
        <div class="receipt__meta">${esc(school.palika || '')} · Ward ${esc(school.ward ?? '')} · ${esc(school.district || '')}${school.code ? ` · School code ${esc(school.code)}` : ''}</div>
      </div>
      <div class="receipt__no">
        <small>Receipt no.</small>
        <strong>${esc(r.receipt_no)}</strong>
        <div class="receipt__meta">${esc(r.paid_date_bs || '')} BS${r.paid_date_ad ? ` · ${esc(r.paid_date_ad)} AD` : ''}</div>
      </div>
    </div>

    <div class="receipt__rows">
      ${kv('Student', esc(student.full_name || '—'))}
      ${kv('Class & roll', `${esc(student.class_name || '—')} · Roll ${esc(student.roll_no ?? '—')}`)}
      ${kv('Guardian', esc(student.guardian_name || '—'))}
      ${kv('Received by', esc(r.recorded_by || 'School office'))}
      ${kv('Payment method', esc(methodLabel))}
      ${kv('Reference', esc(r.reference || '—'))}
      ${Number(r.invoice_discount) > 0 ? `${kv('Invoice gross', npr2(r.invoice_gross))}${kv('Scholarship discount', `− ${npr2(r.invoice_discount)}`)}` : ''}
    </div>

    <table class="table">
      <thead><tr><th>Fee invoice</th><th>Period (BS)</th><th class="num">Invoice amount</th><th class="num">Paid to date</th><th class="num">Balance</th></tr></thead>
      <tbody><tr>
        <td><span class="cell-main">${esc(r.invoice_title)}</span></td>
        <td>${esc(r.period_bs || '—')}</td>
        <td class="num">${npr2(r.invoice_amount)}</td>
        <td class="num">${npr2(r.paid_total)}</td>
        <td class="num"><strong>${npr2(r.balance)}</strong></td>
      </tr></tbody>
    </table>

    <div class="receipt__amount">
      <strong>${npr2(r.amount)}</strong>
      <span>Received with thanks · ${esc(methodLabel)}${r.reference ? ` · Ref ${esc(r.reference)}` : ''}${r.balance <= 0.005 ? ' · Invoice fully settled' : ` · ${npr2(r.balance)} still outstanding`}</span>
    </div>

    <div class="receipt__foot">
      <div class="receipt__note">Demo receipt — all names, amounts and transactions are fictional. Digital payments (eSewa, Khalti, Fonepay) are recorded manually by the school office from the transaction reference shown above; this document is not proof of a live gateway settlement.</div>
      <div class="receipt__sign">Authorised signatory</div>
    </div>
  </div>`;
}

export function openReceiptModal(receipt) {
  openModal({
    title: 'Payment receipt',
    eyebrow: `Receipt ${receipt.receipt_no}`,
    size: 'lg',
    content: receiptHtml(receipt),
    footer: `<button class="btn btn--ghost" type="button" data-close-receipt>Close</button>
      <button class="btn btn--primary" type="button" data-print-receipt>${icon('print', 16)} Print receipt</button>`,
    onMount: (el, close) => {
      el.querySelector('[data-close-receipt]').addEventListener('click', close);
      el.querySelector('[data-print-receipt]').addEventListener('click', printArea);
    }
  });
}

// ======================================================================
// Payment modal (admin)
// ======================================================================
function openPayModal(ctx, invoice, onPaid) {
  const balance = Number(invoice.balance);
  const methods = (ctx.meta && ctx.meta.payment_methods) || ['cash', 'esewa', 'khalti', 'fonepay', 'bank'];
  const methodOptions = methods.map((m, i) => `<label class="seg-option seg-option--method">
      <input type="radio" name="method" value="${esc(m)}"${i === 0 ? ' checked' : ''}>
      <span>${esc(METHOD_LABELS[m] || m)}</span>
    </label>`).join('');

  const content = `<div class="pay-summary">
      <div class="pay-summary__row"><span>Student</span><span>${esc(invoice.student_name)} <span class="muted small">· ${esc(invoice.class_name || '—')}</span></span></div>
      <div class="pay-summary__row"><span>Invoice</span><span>${esc(invoice.title)}${invoice.period_bs ? ` · ${esc(invoice.period_bs)}` : ''}</span></div>
      <div class="pay-summary__row"><span>Invoice total</span><strong>${npr2(invoice.amount)}</strong></div>
      <div class="pay-summary__row"><span>Already paid</span><strong>${npr2(invoice.paid)}</strong></div>
      <div class="pay-summary__row pay-summary__row--total"><span>Outstanding balance</span><strong>${npr2(balance)}</strong></div>
    </div>
    <div class="form-error" id="pay-error" role="alert" hidden></div>
    <form id="pay-form" novalidate>
      <div class="form-grid">
        <div class="field">
          <label for="pay-amount">Amount received (NPR) <span class="req">*</span></label>
          <input id="pay-amount" name="amount" type="number" min="0.01" max="${balance.toFixed(2)}" step="0.01" inputmode="decimal" value="${balance.toFixed(2)}">
          <div class="hint">Part payments are allowed — the invoice stays open until the balance is cleared.</div>
        </div>
        <div class="field">
          <label for="pay-reference" id="pay-ref-label">Reference</label>
          <input id="pay-reference" name="reference" maxlength="60" autocomplete="off" placeholder="Transaction ID / voucher number">
          <div class="hint" id="pay-ref-hint">Optional for cash payments.</div>
        </div>
        <div class="field span-2">
          <label>Payment method <span class="req">*</span></label>
          <div class="seg-options" role="radiogroup" aria-label="Payment method">${methodOptions}</div>
        </div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Demo mode: eSewa, Khalti, Fonepay and bank payments are recorded against the reference you enter — no live gateway is contacted. Cash is recorded at the counter.</span></div>
    </form>`;

  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="pay-form" id="pay-submit">${icon('wallet', 16)} Record payment</button>`;

  openModal({
    title: 'Record a payment',
    eyebrow: `${invoice.student_name} · ${invoice.title}`,
    size: 'md',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#pay-form');
      const errorBox = el.querySelector('#pay-error');
      const submitBtn = el.querySelector('#pay-submit');
      const amountInput = el.querySelector('#pay-amount');
      const refInput = el.querySelector('#pay-reference');
      const refLabel = el.querySelector('#pay-ref-label');
      const refHint = el.querySelector('#pay-ref-hint');
      el.querySelector('[data-cancel]').addEventListener('click', close);

      const selectedMethod = () => (form.querySelector('input[name="method"]:checked') || {}).value || 'cash';
      const syncRef = () => {
        const cash = selectedMethod() === 'cash';
        refLabel.textContent = cash ? 'Reference (optional)' : 'Transaction reference *';
        refInput.placeholder = cash ? 'Optional voucher number' : 'e.g. eSewa txn ID, Khalti PRN';
        refHint.textContent = cash ? 'Optional for cash payments.' : 'Required — at least 3 characters from the gateway receipt.';
      };
      form.querySelectorAll('input[name="method"]').forEach((r) => r.addEventListener('change', syncRef));
      syncRef();

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const method = selectedMethod();
        const amountRaw = amountInput.value.trim();
        const amount = Number(amountRaw);
        const reference = refInput.value.trim();
        if (amountRaw === '' || !Number.isFinite(amount) || amount <= 0) {
          showFormError(errorBox, 'Enter a payment amount greater than zero.');
          amountInput.focus();
          return;
        }
        if (amount > balance + 0.005) {
          showFormError(errorBox, `Amount exceeds the outstanding balance of ${npr2(balance)}.`);
          amountInput.focus();
          return;
        }
        if (method !== 'cash' && reference.length < 3) {
          showFormError(errorBox, 'Enter the transaction reference (at least 3 characters) for eSewa, Khalti, Fonepay and bank payments.');
          refInput.focus();
          return;
        }
        setBusy(submitBtn, true, 'Recording payment…');
        try {
          const res = await post('/api/fees/pay', {
            invoice_id: invoice.id, amount: Math.round(amount * 100) / 100, method, reference
          });
          close();
          onPaid(res.receipt);
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not record the payment.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

// ======================================================================
// New invoices modal (admin)
// ======================================================================
const FEE_CATEGORY_LABELS = {
  tuition: 'Tuition', exam: 'Examination', lab: 'Laboratory', transport: 'Transport', library: 'Library', other: 'Other'
};

function openInvoiceModal(ctx, classes, onDone) {
  const categories = ((ctx.meta && ctx.meta.fee_categories) || Object.keys(FEE_CATEGORY_LABELS))
    .map((c) => ({ value: c, label: FEE_CATEGORY_LABELS[c] || c }));
  const content = `<div class="form-error" id="inv-error" role="alert" hidden></div>
    <form id="inv-form" novalidate>
      <div class="form-grid">
        <div class="field span-2">
          <label for="inv-title">Fee title <span class="req">*</span></label>
          <input id="inv-title" name="title" maxlength="120" autocomplete="off" placeholder="e.g. Second Term Tuition Fee">
        </div>
        <div class="field">
          <label for="inv-amount">Amount per student (NPR) <span class="req">*</span></label>
          <input id="inv-amount" name="amount" type="number" min="1" max="1000000" step="0.01" inputmode="decimal" placeholder="e.g. 3500">
        </div>
        <div class="field">
          <label for="inv-category">Category</label>
          <select id="inv-category" name="category">${options(categories, 'tuition')}</select>
        </div>
        <div class="field">
          <label for="inv-class">Apply to</label>
          <select id="inv-class" name="class_id">
            <option value="all">All classes</option>${options(classes.map((c) => ({ value: c.id, label: c.name })), 'all')}
          </select>
        </div>
        <div class="field">
          <label for="inv-period">Period (BS)</label>
          <input id="inv-period" name="period_bs" maxlength="7" inputmode="numeric" placeholder="2083-09">
          <div class="hint">Year or year-month, e.g. 2083 or 2083-09.</div>
        </div>
        <div class="field">
          <label for="inv-due">Due date (BS)</label>
          <input id="inv-due" name="due_date_bs" maxlength="10" inputmode="numeric" placeholder="2083-09-15">
        </div>
        <div class="field span-2">
          <label class="check-row" for="inv-scholarship">
            <input id="inv-scholarship" name="apply_scholarship" type="checkbox">
            <span>Apply each student's scholarship percentage to this invoice</span>
          </label>
          <div class="hint">The gross amount is invoiced with the scholarship shown as a discount on the invoice and receipt.</div>
        </div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>An invoice is created for every active student in scope. Students who already have an invoice with the same title and period are skipped automatically.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="inv-form" id="inv-submit">${icon('receipt', 16)} Generate invoices</button>`;

  openModal({
    title: 'Generate fee invoices',
    eyebrow: 'New invoices',
    size: 'md',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#inv-form');
      const errorBox = el.querySelector('#inv-error');
      const submitBtn = el.querySelector('#inv-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        const title = val('title');
        const amount = Number(val('amount'));
        const periodBs = val('period_bs');
        const dueDateBs = val('due_date_bs');
        if (!title) { showFormError(errorBox, 'Please enter a fee title.'); el.querySelector('#inv-title').focus(); return; }
        if (!Number.isFinite(amount) || amount <= 0) { showFormError(errorBox, 'Enter a valid amount greater than zero.'); el.querySelector('#inv-amount').focus(); return; }
        if (periodBs && !/^\d{4}(-\d{2})?$/.test(periodBs)) { showFormError(errorBox, 'Period must look like 2083 or 2083-09.'); el.querySelector('#inv-period').focus(); return; }
        if (dueDateBs && !/^\d{4}-\d{2}-\d{2}$/.test(dueDateBs)) { showFormError(errorBox, 'Due date (BS) must look like 2083-09-15.'); el.querySelector('#inv-due').focus(); return; }
        setBusy(submitBtn, true, 'Generating…');
        try {
          const res = await post('/api/fees/invoices/generate', {
            title,
            category: val('category') || undefined,
            amount,
            period_bs: periodBs,
            due_date_bs: dueDateBs,
            class_id: val('class_id') || 'all',
            apply_scholarship: Boolean(fd.get('apply_scholarship'))
          });
          close();
          const discountNote = res.total_discount > 0 ? ` · ${npr(res.total_discount)} scholarship discount` : '';
          toast(`${res.created} ${plural(res.created, 'invoice')} created${res.skipped ? ` · ${res.skipped} duplicate ${plural(res.skipped, 'invoice')} skipped` : ''} · ${npr(res.total_amount)} invoiced${discountNote}.`);
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not generate invoices.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

// ======================================================================
// Parent fees view
// ======================================================================
function renderParent(root, ctx, d) {
  const invoices = d.invoices || [];
  const summary = d.summary || {};
  const payments = d.payments || [];
  const childName = invoices[0] ? invoices[0].student_name : 'your child';

  const invoiceCards = invoices.length
    ? `<div class="inv-cards">${invoices.map((inv) => `
        <div class="inv-card">
          <div class="inv-card__main">
            <div class="inv-card__title">${esc(inv.title)}</div>
            <div class="inv-card__meta">${inv.period_bs ? `${esc(inv.period_bs)} · ` : ''}${inv.due_date_bs ? `Due ${esc(inv.due_date_bs)} BS · ` : ''}Paid ${npr2(inv.paid)} of ${npr2(inv.amount)}</div>
          </div>
          <div class="inv-card__side">
            <span class="inv-card__amt">${inv.balance > 0.005 ? npr(inv.balance) : 'Settled'}</span>
            <div>${feeBadge(inv)}</div>
          </div>
        </div>`).join('')}</div>`
    : emptyState('receipt', 'No fee invoices yet', 'Invoices raised by the school will appear here.');

  const payRows = payments.length
    ? payments.map((p) => `<tr>
        <td><span class="tag tag--mono">${esc(p.receipt_no)}</span></td>
        <td>${esc(fmtWhen(p.paid_at))}</td>
        <td class="num"><strong>${npr(p.amount)}</strong></td>
        <td>${esc(METHOD_LABELS[p.method] || p.method)}${p.reference ? `<div class="cell-user__sub">${esc(p.reference)}</div>` : ''}</td>
        <td class="num"><button class="btn btn--soft btn--sm" type="button" data-receipt-id="${p.id}">${icon('receipt', 14)} View receipt</button></td>
      </tr>`).join('')
    : `<tr><td colspan="5">${emptyState('receipt', 'No payments yet', 'Receipts appear here once the school records a payment.')}</td></tr>`;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Family portal</div>
        <h1>Fees &amp; receipts</h1>
        <p class="page-head__sub">Fee invoices and payment receipts for ${esc(childName)}. Pay at the school counter in cash or through eSewa, Khalti or Fonepay — the school office records each payment and issues a numbered receipt.</p>
      </div>
    </div>

    <div class="stat-grid stat-grid--3" style="margin-bottom:18px">
      ${statCard({ label: 'Total invoiced', iconName: 'receipt', tone: 'gold', money: true, value: npr(summary.invoiced), sub: `${num(summary.count || 0)} ${plural(summary.count || 0, 'invoice')} this year` })}
      ${statCard({ label: 'Paid so far', iconName: 'wallet', tone: 'green', money: true, value: npr(summary.collected), sub: `${num(summary.paid_count || 0)} of ${num(summary.count || 0)} fully settled` })}
      ${statCard({ label: 'Outstanding', iconName: 'alert', tone: 'crimson', money: true, alert: (summary.outstanding || 0) > 0.005, value: npr(summary.outstanding), sub: (summary.overdue || 0) > 0.005 ? `<strong style="color:var(--crimson)">${npr(summary.overdue)} overdue</strong>` : ((summary.outstanding || 0) > 0.005 ? 'Due by the dates shown below' : 'All invoices are settled') })}
    </div>

    <div class="grid-2--wide grid-2">
      <section class="card card--pad">
        <div class="card__head">
          <div><h2 class="card__title">Fee invoices</h2><div class="card__sub">Raised for the current academic year · amounts in NPR</div></div>
        </div>
        ${invoiceCards}
        <div class="form-note form-note--info" style="margin-top:16px">${icon('info', 16)}<span><strong>How to pay:</strong> at the school counter (cash) or via <strong>eSewa, Khalti or Fonepay</strong>. Bring or share the transaction reference — the school office records it and prints a receipt like the ones listed here. This demo does not process live digital payments.</span></div>
      </section>

      <section class="card card--pad">
        <div class="card__head">
          <div><h2 class="card__title">Payment history</h2><div class="card__sub">Receipts recorded by the school office</div></div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Receipt</th><th>Paid</th><th class="num">Amount</th><th>Method</th><th class="num">Receipt</th></tr></thead>
            <tbody>${payRows}</tbody>
          </table>
        </div>
      </section>
    </div>
  </div>`;

  root.querySelectorAll('[data-receipt-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await get(`/api/fees/receipt/${btn.dataset.receiptId}`);
        openReceiptModal(res.data);
      } catch (err) {
        toast(err.message || 'Could not load the receipt.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
  void ctx;
}

// ======================================================================
// Admin fees view
// ======================================================================
export async function renderPage(root, ctx, params, query) {
  if (ctx.user.role === 'parent') {
    const d = await get('/api/fees');
    renderParent(root, ctx, d);
    return;
  }

  const [fees, classes] = await Promise.all([get('/api/fees'), ctx.classes()]);
  const invoices = fees.invoices || [];
  const summary = fees.summary || {};
  const payments = fees.payments || [];
  const methods = fees.methods || [];
  const isAccountant = ctx.user.role === 'accountant';
  const canManage = ctx.user.role === 'admin' || isAccountant;
  const canOpenStudent = ctx.user.role === 'admin';

  const methodBars = methods.length
    ? `<div class="method-bars">${methods.map((m) => {
        const share = summary.collected > 0 ? Math.max(2, Math.round((m.total / summary.collected) * 100)) : 0;
        return `<div class="method-bar">
          <span>${esc(METHOD_LABELS[m.method] || m.method)}</span>
          <span class="method-bar__track"><span class="method-bar__fill method-bar__fill--${esc(m.method)}" style="width:${share}%"></span></span>
          <span class="method-bar__val">${npr(m.total)} · ${num(m.count)}</span>
        </div>`;
      }).join('')}</div>`
    : emptyState('wallet', 'No payments yet', 'The payment method breakdown appears once the first payment is recorded.');

  const paymentList = payments.length
    ? `<div class="list">${payments.map((p) => `
        <div class="list__row">
          <div class="list__body">
            <div class="list__title">${esc(p.student_name)}</div>
            <div class="list__sub">${esc(p.receipt_no)} · ${esc(METHOD_LABELS[p.method] || p.method)}${p.reference ? ` · ${esc(p.reference)}` : ''} · ${esc(fmtWhen(p.paid_at))}</div>
          </div>
          <div class="list__meta">
            <span class="pay-row__amt">${npr(p.amount)}</span>
            <div><button class="btn btn--soft btn--sm" type="button" data-receipt-id="${p.id}" style="margin-top:5px">${icon('eye', 14)} Receipt</button></div>
          </div>
        </div>`).join('')}</div>`
    : emptyState('receipt', 'No payments yet', 'Record a payment against an invoice and the receipt will appear here.');

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Fees &amp; receipts</div>
        <h1>Fees &amp; receipts</h1>
        <p class="page-head__sub">Invoice students, record payments made by cash, eSewa, Khalti, Fonepay or bank transfer, and print numbered receipts. Overdue invoices are flagged against today's Bikram Sambat date (${esc(fees.today_bs)} BS).</p>
      </div>
      <div class="page-head__actions">
        ${canManage ? `<button class="btn btn--primary" type="button" id="new-invoices-btn">${icon('plus', 16)} New invoices</button>` : ''}
      </div>
    </div>

    <div class="stat-grid" style="margin-bottom:18px">
      ${statCard({ label: 'Invoiced', iconName: 'receipt', tone: 'gold', money: true, value: npr(summary.invoiced), sub: `<strong>${num(summary.count || 0)}</strong> ${plural(summary.count || 0, 'invoice')} · ${num(summary.paid_count || 0)} paid · ${num((summary.partial_count || 0) + (summary.unpaid_count || 0))} open` })}
      ${statCard({ label: 'Collected', iconName: 'wallet', tone: 'green', money: true, value: npr(summary.collected), sub: summary.invoiced > 0 ? `${Math.round((summary.collected / summary.invoiced) * 100)}% of invoiced amount` : 'No invoices raised yet' })}
      ${statCard({ label: 'Outstanding', iconName: 'alert', tone: 'crimson', money: true, alert: (summary.outstanding || 0) > 0.005, value: npr(summary.outstanding), sub: (summary.overdue || 0) > 0.005 ? `<strong style="color:var(--crimson)">${npr(summary.overdue)} overdue</strong> · ${num((summary.partial_count || 0) + (summary.unpaid_count || 0))} open` : ((summary.outstanding || 0) > 0.005 ? 'Not yet overdue' : 'All invoices settled') })}
      ${statCard({ label: 'Fully paid', iconName: 'check', tone: 'green', value: `${num(summary.paid_count || 0)}<small> / ${num(summary.count || 0)}</small>`, sub: `${num(summary.partial_count || 0)} partial · ${num(summary.unpaid_count || 0)} unpaid` })}
    </div>

    <div class="grid-2--wide grid-2">
      <section class="card card--pad">
        <div class="card__head">
          <div><h2 class="card__title">Student invoices</h2><div class="card__sub">Filter by student, class or status · click Record payment to collect</div></div>
        </div>
        <div class="filters">
          <div class="field field--grow">
            <label for="fee-search">Search</label>
            <div class="search-wrap">${icon('search', 16)}<input id="fee-search" type="search" placeholder="Student, invoice or class…" autocomplete="off"></div>
          </div>
          <div class="field">
            <label for="fee-class">Class</label>
            <select id="fee-class">${options(classes.map((c) => ({ value: c.id, label: c.name })), '', { placeholder: 'All classes' })}</select>
          </div>
          <div class="field">
            <label for="fee-status">Status</label>
            <select id="fee-status">${options([
              { value: 'unpaid', label: 'Unpaid' }, { value: 'partial', label: 'Partial' },
              { value: 'paid', label: 'Paid' }, { value: 'overdue', label: 'Overdue' }
            ], '', { placeholder: 'All statuses' })}</select>
          </div>
        </div>
        <div class="muted small" id="inv-count" style="margin-bottom:10px" role="status"></div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Student</th><th>Invoice</th><th class="num">Amount / Paid / Balance</th><th>Status</th><th class="num">Action</th></tr></thead>
            <tbody id="inv-body"></tbody>
          </table>
        </div>
      </section>

      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Payment methods</h2><div class="card__sub">${npr(summary.collected)} collected across ${num(methods.reduce((s, m) => s + m.count, 0))} ${plural(methods.reduce((s, m) => s + m.count, 0), 'payment')}</div></div>
          </div>
          ${methodBars}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Recent payments</h2><div class="card__sub">Latest ${Math.min(payments.length, 50)} receipts · open any receipt to print</div></div>
          </div>
          ${paymentList}
        </section>
      </div>
    </div>
  </div>`;

  const body = root.querySelector('#inv-body');
  const countEl = root.querySelector('#inv-count');
  const searchInput = root.querySelector('#fee-search');
  const classSelect = root.querySelector('#fee-class');
  const statusSelect = root.querySelector('#fee-status');

  const applyFilters = () => {
    const q = searchInput.value.trim().toLowerCase();
    const cls = classSelect.value;
    const status = statusSelect.value;
    const rows = invoices.filter((inv) => {
      if (cls && String(inv.class_id) !== cls) return false;
      if (status === 'overdue' && !inv.overdue) return false;
      if (status && status !== 'overdue' && inv.status !== status) return false;
      if (!q) return true;
      return [inv.student_name, inv.title, inv.period_bs, inv.class_name]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    countEl.textContent = `Showing ${rows.length} of ${invoices.length} ${plural(invoices.length, 'invoice')}`;
    body.innerHTML = rows.length
      ? rows.map((inv) => `<tr>
          <td>${canOpenStudent ? `<a class="cell-main" href="#/students/${inv.student_id}">${esc(inv.student_name)}</a>` : `<span class="cell-main">${esc(inv.student_name)}</span>`}
            <div class="cell-user__sub">${esc(inv.class_name || '—')} · Roll ${esc(inv.roll_no ?? '—')}${inv.guardian_phone ? ` · ${esc(inv.guardian_phone)}` : ''}</div></td>
          <td><span class="cell-main">${esc(inv.title)}</span>
            <div class="cell-user__sub">${inv.period_bs ? `${esc(inv.period_bs)} · ` : ''}${inv.due_date_bs ? `Due ${esc(inv.due_date_bs)} BS` : 'No due date'}</div></td>
          <td class="num"><div>${npr(inv.amount)}</div>
            <div class="cell-user__sub">Paid ${npr(inv.paid)}</div>
            <div class="cell-user__sub"${inv.balance > 0.005 ? ' style="color:var(--crimson);font-weight:600"' : ''}>Balance ${npr(inv.balance)}</div></td>
          <td>${feeBadge(inv)}</td>
          <td class="num">${inv.balance > 0.005
            ? `<button class="btn btn--primary btn--sm" type="button" data-pay="${inv.id}">${icon('wallet', 14)} Record payment</button>`
            : '<span class="tag tag--green">Settled</span>'}</td>
        </tr>`).join('')
      : `<tr><td colspan="5">${emptyState('search', 'No invoices match these filters', 'Try a different search term or reset the class and status filters.')}</td></tr>`;
  };

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pay]');
    if (!btn) return;
    const inv = invoices.find((i) => i.id === Number(btn.dataset.pay));
    if (!inv) return;
    openPayModal(ctx, inv, async (receipt) => {
      toast(`Payment recorded · receipt ${receipt.receipt_no}.`);
      await ctx.refresh();
      openReceiptModal(receipt);
    });
  });

  searchInput.addEventListener('input', applyFilters);
  classSelect.addEventListener('change', applyFilters);
  statusSelect.addEventListener('change', applyFilters);
  applyFilters();

  root.querySelector('#new-invoices-btn')?.addEventListener('click', () => {
    openInvoiceModal(ctx, classes, () => ctx.refresh());
  });

  root.querySelectorAll('[data-receipt-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await get(`/api/fees/receipt/${btn.dataset.receiptId}`);
        openReceiptModal(res.data);
      } catch (err) {
        toast(err.message || 'Could not load the receipt.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
}
