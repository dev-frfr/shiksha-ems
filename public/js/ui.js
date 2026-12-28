// Shiksha EMS — shared UI helpers: icons, toasts, modals, charts, badges.
import { esc, fmtPct, rateColor, rateTone } from './api.js';

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  clipboard: '<rect x="8" y="2.5" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  book: '<path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2Z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7Z"/>',
  wallet: '<path d="M20 12V8a2 2 0 0 0-2-2H5a2 2 0 0 1 0-4h13"/><path d="M3 6v12a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-4"/><path d="M21 12h-5a2 2 0 0 0 0 4h5v-4Z"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h8"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  landmark: '<path d="M3 22h18"/><path d="M6 18v-7"/><path d="M10 18v-7"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M12 2 3 7h18Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  print: '<path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  receipt: '<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2Z"/><path d="M9 7h6"/><path d="M9 11h6"/><path d="M9 15h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m4.9 19.1 1.4-1.4"/><path d="m17.7 6.3 1.4-1.4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2.1Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  home: '<path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  fileCheck: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
  bus: '<path d="M4 17h16"/><path d="M6 17v2"/><path d="M18 17v2"/><rect x="4" y="4" width="16" height="13" rx="2"/><path d="M4 11h16"/><path d="M8 7h8"/><circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/>',
  library: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h8"/><path d="M8 11h6"/>',
  megaphone: '<path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  staff: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M17 8h5"/><path d="M17 12h5"/>',
  notebook: '<path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><rect x="6" y="3" width="16" height="18" rx="2"/><path d="M10 8h8"/><path d="M10 12h8"/><path d="M10 16h5"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>'
};

export function icon(name, size = 18) {
  const body = ICONS[name] || ICONS.info;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function brandMark(size = 36) {
  return `<span class="brand-mark" aria-hidden="true"><svg width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#1d342c"/><circle cx="32" cy="25" r="11" fill="#e8a317"/><path d="M10 46c7-8 14-11 22-11s15 3 22 11" fill="#b42318"/><path d="M22 49h20" stroke="#fffaf0" stroke-width="3" stroke-linecap="round" opacity="0.7"/></svg></span>`;
}

export function loginOrnament() {
  return `<svg class="login__ornament" viewBox="0 0 440 440" aria-hidden="true">
    <circle cx="220" cy="220" r="196" fill="none" stroke="rgba(232,163,23,0.35)" stroke-width="1.5" stroke-dasharray="3 9"/>
    <circle cx="220" cy="220" r="150" fill="none" stroke="rgba(232,163,23,0.3)" stroke-width="1.5"/>
    <circle cx="220" cy="220" r="96" fill="rgba(232,163,23,0.16)"/>
    <circle cx="220" cy="220" r="52" fill="rgba(232,163,23,0.45)"/>
    <g stroke="rgba(232,163,23,0.4)" stroke-width="2" stroke-linecap="round">
      <path d="M220 66v30"/><path d="M220 344v30"/><path d="M66 220h30"/><path d="M344 220h30"/>
      <path d="m111 111 21 21"/><path d="m308 308 21 21"/><path d="m329 111-21 21"/><path d="m132 308-21 21"/>
    </g>
    <path d="M0 390c70-34 130-44 220-44s150 10 220 44v50H0Z" fill="rgba(180,35,24,0.55)"/>
    <path d="M0 414c80-28 150-34 220-34s140 6 220 34v26H0Z" fill="rgba(19,36,30,0.85)"/>
  </svg>`;
}

// ---------- toasts ----------
const TOAST_ICONS = { success: 'check', error: 'alert', warn: 'alert', info: 'info' };

export function toast(message, type = 'success', timeout = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  while (root.children.length >= 3) root.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${icon(TOAST_ICONS[type] || 'check', 17)}<span>${esc(message)}</span><button class="toast__close" type="button" aria-label="Dismiss notification">×</button>`;
  const remove = () => {
    if (!el.isConnected) return;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  };
  el.querySelector('.toast__close').addEventListener('click', remove);
  root.appendChild(el);
  setTimeout(remove, timeout);
}

// ---------- modal ----------
let activeModal = null;

export function closeModal() {
  if (!activeModal) return;
  activeModal.overlay.remove();
  document.removeEventListener('keydown', activeModal.onKey);
  document.body.classList.remove('modal-open', 'printing-area');
  activeModal = null;
}

export function openModal({ title, eyebrow = '', size = 'md', content = '', footer = '', onMount = null, dismissible = true }) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="modal modal--${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal__head">
      <div>
        ${eyebrow ? `<div class="modal__eyebrow">${esc(eyebrow)}</div>` : ''}
        <h2 class="modal__title">${esc(title)}</h2>
      </div>
      <button class="icon-btn" type="button" data-close aria-label="Close dialog">${icon('close', 20)}</button>
    </div>
    <div class="modal__body">${content}</div>
    ${footer ? `<div class="modal__foot">${footer}</div>` : ''}
  </div>`;
  const onKey = (e) => { if (e.key === 'Escape' && dismissible) closeModal(); };
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay && dismissible) closeModal();
  });
  overlay.querySelector('[data-close]').addEventListener('click', closeModal);
  document.addEventListener('keydown', onKey);
  document.getElementById('modal-root').appendChild(overlay);
  document.body.classList.add('modal-open');
  activeModal = { overlay, onKey };
  const el = overlay.querySelector('.modal');
  if (onMount) onMount(el, closeModal);
  if (!el.contains(document.activeElement)) {
    const focusable = el.querySelector('input:not([type="hidden"]), select, textarea, button:not([data-close])');
    if (focusable) focusable.focus({ preventScroll: true });
  }
  return { el, close: closeModal };
}

export function printArea() {
  document.body.classList.add('printing-area');
  const cleanup = () => document.body.classList.remove('printing-area');
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  setTimeout(cleanup, 800);
}

export function setBusy(button, busy, busyLabel = 'Working…') {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.textContent = busyLabel;
  } else {
    button.disabled = false;
    if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
  }
}

export function showFormError(el, message) {
  if (!el) return;
  if (!message) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = `${icon('alert', 17)}<span>${esc(message)}</span>`;
}

// ---------- badges ----------
export function attendanceBadge(status) {
  if (!status) return '<span class="badge badge--unmarked">Not marked</span>';
  const labels = { present: 'Present', late: 'Late', absent: 'Absent', leave: 'Leave' };
  return `<span class="badge badge--${esc(status)}">${labels[status] || esc(status)}</span>`;
}

export function feeBadge(inv) {
  const labels = { paid: 'Paid', partial: 'Partial', unpaid: 'Unpaid' };
  const main = `<span class="badge badge--${esc(inv.status)}">${labels[inv.status] || esc(inv.status)}</span>`;
  return inv.overdue ? `${main} <span class="badge badge--overdue">Overdue</span>` : main;
}

export function channelTag(channel) {
  const labels = { sms: 'SMS', whatsapp: 'WhatsApp', push: 'App push' };
  const cls = channel === 'sms' ? 'tag--gold' : channel === 'whatsapp' ? 'tag--green' : 'tag--crimson';
  return `<span class="tag ${cls}">${labels[channel] || esc(channel)}</span>`;
}

// ---------- charts ----------
export function ringSvg(rate, { size = 126, stroke = 11, label = 'Attendance', onDark = false } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const has = rate !== null && rate !== undefined && !Number.isNaN(Number(rate));
  const pct = has ? Math.max(0, Math.min(100, Number(rate))) : 0;
  const color = has ? (onDark ? '#e8a317' : rateColor(pct)) : (onDark ? 'rgba(255,255,255,0.24)' : 'var(--line-2)');
  const track = onDark ? 'rgba(255,255,255,0.14)' : 'var(--paper-deep)';
  const text = has ? fmtPct(rate).replace(/\.0%$/, '%') : '—';
  return `<div class="ring ${onDark ? '' : 'ring--light'}" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
        stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - pct / 100)).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    </svg>
    <div class="ring__center"><span class="ring__value">${text}</span><span class="ring__label">${esc(label)}</span></div>
  </div>`;
}

export function trendChartSvg(trend, { label = 'Daily attendance rate' } = {}) {
  const W = 640, H = 214, left = 34, right = 8, top = 14, bottom = 36;
  const innerW = W - left - right;
  const innerH = H - top - bottom;
  const base = top + innerH;
  const n = Math.max(trend.length, 1);
  const step = innerW / n;
  const barW = Math.max(8, Math.min(24, step * 0.54));
  const parts = [];
  for (const v of [0, 50, 100]) {
    const y = base - (v / 100) * innerH;
    parts.push(`<line x1="${left}" x2="${W - right}" y1="${y}" y2="${y}" stroke="#e3dac8" stroke-width="1"${v === 0 ? '' : ' stroke-dasharray="3 4"'}/>`);
    parts.push(`<text x="${left - 8}" y="${y + 3.5}" text-anchor="end" font-size="9.5" font-family="JetBrains Mono, monospace" fill="#6f6558">${v}</text>`);
  }
  const lastIdx = n - 1;
  trend.forEach((d, i) => {
    const x = left + i * step + (step - barW) / 2;
    const has = d.marked > 0 && d.rate !== null && d.rate !== undefined;
    const h = has ? Math.max(3, (Number(d.rate) / 100) * innerH) : 4;
    const y = base - h;
    const color = has ? rateColor(d.rate) : '#d4c8b1';
    const tip = has
      ? `${d.date_bs} (${d.weekday}) · ${fmtPct(d.rate)} attendance · ${d.attended}/${d.marked} present`
      : `${d.date_bs} (${d.weekday}) · no attendance marked`;
    parts.push(`<g><title>${esc(tip)}</title><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, barW / 2).toFixed(1)}" fill="${color}"/></g>`);
    if ((lastIdx - i) % 2 === 0) {
      const cx = x + barW / 2;
      parts.push(`<text x="${cx.toFixed(1)}" y="${base + 15}" text-anchor="middle" font-size="9.5" font-family="JetBrains Mono, monospace" fill="#6f6558">${esc(d.label)}</text>`);
      parts.push(`<text x="${cx.toFixed(1)}" y="${base + 27}" text-anchor="middle" font-size="9" font-family="Mukta, sans-serif" fill="#8b8172">${esc(d.weekday)}</text>`);
    }
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} for the last ${n} days">${parts.join('')}</svg>
    <div class="chart-legend">
      <span><i class="legend-dot legend-dot--good"></i>90% and above</span>
      <span><i class="legend-dot legend-dot--warn"></i>85–89.9%</span>
      <span><i class="legend-dot legend-dot--low"></i>Below 85%</span>
      <span><i class="legend-dot legend-dot--none"></i>Not marked</span>
    </div>`;
}

// ---------- skeletons & empty states ----------
export function pageLoading() {
  return `<div class="page"><div class="page-loading" role="status" aria-label="Loading">
    <div class="skeleton page-loading__bar"></div>
    <div class="skeleton page-loading__hero"></div>
    <div class="page-loading__row">
      <div class="skeleton page-loading__card"></div><div class="skeleton page-loading__card"></div>
      <div class="skeleton page-loading__card"></div><div class="skeleton page-loading__card"></div>
    </div>
    <div class="skeleton" style="height:220px"></div>
  </div></div>`;
}

export function emptyState(iconName, title, text, actionHtml = '') {
  return `<div class="empty">
    <div class="empty__icon">${icon(iconName, 22)}</div>
    <strong>${esc(title)}</strong>
    <p>${esc(text)}</p>
    ${actionHtml}
  </div>`;
}

export function errorState(message) {
  return `<div class="error-state">
    <div class="empty__icon">${icon('alert', 22)}</div>
    <h2>Something went wrong</h2>
    <p>${esc(message || 'The page could not be loaded.')}</p>
    <button class="btn btn--primary" type="button" data-reload>Reload page</button>
  </div>`;
}

// Confirmation dialog for destructive actions
export function confirmModal({ title, message, confirmLabel = 'Delete', busyLabel = 'Working…', onConfirm }) {
  openModal({
    title,
    size: 'sm',
    content: `<p class="confirm-text">${esc(message)}</p>`,
    footer: `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
      <button class="btn btn--danger" type="button" data-confirm>${esc(confirmLabel)}</button>`,
    onMount: (el, close) => {
      el.querySelector('[data-cancel]').addEventListener('click', close);
      const btn = el.querySelector('[data-confirm]');
      btn.addEventListener('click', async () => {
        setBusy(btn, true, busyLabel);
        try {
          await onConfirm();
          close();
        } catch (err) {
          toast(err.message || 'Something went wrong.', 'error');
          setBusy(btn, false);
        }
      });
    }
  });
}

// Small reusable <select> options builder
export function options(items, selected, { placeholder = null } = {}) {
  const head = placeholder !== null ? `<option value="">${esc(placeholder)}</option>` : '';
  return head + items.map((it) => {
    const value = typeof it === 'object' ? it.value : it;
    const label = typeof it === 'object' ? it.label : it;
    const sel = String(value) === String(selected) ? ' selected' : '';
    return `<option value="${esc(value)}"${sel}>${esc(label)}</option>`;
  }).join('');
}

export { rateTone };
