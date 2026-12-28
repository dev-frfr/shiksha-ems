// Shiksha EMS — browser API client, escaping and formatting helpers.

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const opts = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json' }
  };
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.headers['X-Requested-With'] = 'shiksha-ems';
    opts.body = JSON.stringify(body ?? {});
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError('Network error — please check the connection and try again.', 0);
  }
  let data = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `Request failed (${res.status})`;
    if (res.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/me')) {
      window.dispatchEvent(new CustomEvent('shiksha:unauthorized'));
    }
    throw new ApiError(message, res.status);
  }
  return data;
}

export const get = (path) => api(path);
export const post = (path, body) => api(path, { method: 'POST', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const del = (path, body) => api(path, { method: 'DELETE', body });

// ---------- escaping ----------
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// ---------- numbers & currency ----------
const nf0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function npr(value) {
  return `NPR ${nf0.format(Number(value || 0))}`;
}

export function npr2(value) {
  return `NPR ${nf2.format(Number(value || 0))}`;
}

export function num(value) {
  return nf0.format(Number(value || 0));
}

export function fmtPct(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(digits)}%`;
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

const AVATAR_TONES = ['avatar--green', 'avatar--crimson', 'avatar--gold', 'avatar--slate'];
export function avatarTone(seed) {
  let h = 0;
  for (const ch of String(seed || '')) h = (h * 31 + ch.codePointAt(0)) % 9973;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

export function titleCase(value) {
  return String(value || '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function plural(count, one, many) {
  return Number(count) === 1 ? one : (many || `${one}s`);
}

// ---------- dates ----------
const whenFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true
});

/** Format a SQLite UTC timestamp ("YYYY-MM-DD HH:MM:SS") in Nepal time. */
export function fmtWhen(ts) {
  if (!ts) return '—';
  const iso = String(ts).includes('T') ? ts : `${String(ts).replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(ts);
  return whenFmt.format(d).replace(',', ' ·');
}

// ---------- grading ----------
export const FALLBACK_BANDS = [
  { min: 90, grade: 'A+', gp: 4.0 },
  { min: 80, grade: 'A', gp: 3.6 },
  { min: 70, grade: 'B+', gp: 3.2 },
  { min: 60, grade: 'B', gp: 2.8 },
  { min: 50, grade: 'C+', gp: 2.4 },
  { min: 40, grade: 'C', gp: 2.0 },
  { min: 35, grade: 'D', gp: 1.6 },
  { min: 0, grade: 'E', gp: 0.8 }
];

export function gradeFor(percent, bands = FALLBACK_BANDS) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  return bands.find((b) => p >= b.min) || bands[bands.length - 1];
}

export function gradeClass(grade) {
  if (grade === 'A+' || grade === 'A') return 'grade--top';
  if (grade === 'B+' || grade === 'B') return 'grade--good';
  return 'grade--low';
}

export function rateTone(rate) {
  if (rate === null || rate === undefined) return 'none';
  if (rate >= 90) return 'good';
  if (rate >= 85) return 'warn';
  return 'low';
}

export function rateColor(rate) {
  const tone = rateTone(rate);
  if (tone === 'good') return '#2f6f62';
  if (tone === 'warn') return '#e8a317';
  if (tone === 'low') return '#b42318';
  return '#d4c8b1';
}

export function rateBarHtml(rate) {
  if (rate === null || rate === undefined) {
    return '<div class="rate-line"><div class="rate-bar"><span style="width:0%"></span></div><span class="rate-num">—</span></div>';
  }
  const tone = rateTone(rate);
  const cls = tone === 'good' ? '' : tone === 'warn' ? ' is-warn' : ' is-low';
  const width = Math.max(0, Math.min(100, Number(rate)));
  return `<div class="rate-line"><div class="rate-bar"><span class="${cls.trim()}" style="width:${width}%"></span></div><span class="rate-num">${fmtPct(rate)}</span></div>`;
}

// ---------- labels ----------
export const METHOD_LABELS = {
  cash: 'Cash', esewa: 'eSewa', khalti: 'Khalti', fonepay: 'Fonepay', bank: 'Bank transfer'
};

export const ROLE_LABELS = {
  admin: 'School admin', teacher: 'Teacher', accountant: 'Accountant', parent: 'Parent'
};

export const STATUS_LABELS = {
  present: 'Present', late: 'Late', absent: 'Absent', leave: 'Leave'
};

export const CHANNEL_LABELS = { sms: 'SMS', whatsapp: 'WhatsApp', push: 'App push' };

export const GENDER_LABELS = { male: 'Male', female: 'Female', other: 'Other' };

// ---------- downloads ----------
export async function downloadFile(url, fallbackName) {
  let res;
  try {
    res = await fetch(url, { credentials: 'same-origin' });
  } catch {
    throw new ApiError('Network error while downloading the file.', 0);
  }
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const data = await res.json();
      if (data && data.error) message = data.error;
    } catch { /* not JSON */ }
    throw new ApiError(message, res.status);
  }
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match ? match[1] : fallbackName;
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
  return filename;
}
