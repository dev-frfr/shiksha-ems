// Auth, session metadata, BS date conversion and school settings.
import { get, run } from '../db.js';
import { verifyPassword, randomToken } from '../auth.js';
import {
  todayAD, bsString, bsShort, adToBs, dayOfWeekAD, isValidAD, isValidBS, BS_DAYS_NP,
  BS_MONTHS_EN, bsDateStrToAd
} from '../bs.js';
import { GRADE_BANDS } from '../grades.js';
import {
  HttpError, parseCookies, requireStr, optionalStr, numberIn, oneOf
} from '../http-utils.js';
import {
  addRoute, requireRole, audit, currentSchool, hydrateUser, publicUser,
  PAYMENT_METHODS, ATTENDANCE_STATUSES, CHANNELS, FEE_CATEGORIES, FEE_FREQUENCIES,
  EXPENSE_CATEGORIES, DEPARTMENTS, STAFF_STATUSES, NOTICE_CATEGORIES, NOTICE_AUDIENCES,
  WEEKDAYS_EN, LIBRARY_FINE_PER_DAY
} from '../app-core.js';

const SESSION_COOKIE = 'sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isValidDateAD(s) {
  if (!isValidAD(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function buildMeta() {
  const today = todayAD();
  return {
    today_ad: today,
    today_bs: bsString(today),
    today_bs_np: bsString(today, { nepali: true }),
    today_bs_short: bsShort(today),
    today_bs_iso: bsShort(today),
    weekday_np: BS_DAYS_NP[dayOfWeekAD(today)],
    weekday_en: WEEKDAYS_EN[dayOfWeekAD(today)],
    bs_year: adToBs(today).y,
    grade_bands: GRADE_BANDS,
    payment_methods: PAYMENT_METHODS,
    attendance_statuses: ATTENDANCE_STATUSES,
    channels: CHANNELS,
    fee_categories: FEE_CATEGORIES,
    fee_frequencies: FEE_FREQUENCIES,
    expense_categories: EXPENSE_CATEGORIES,
    departments: DEPARTMENTS,
    staff_statuses: STAFF_STATUSES,
    notice_categories: NOTICE_CATEGORIES,
    notice_audiences: NOTICE_AUDIENCES,
    library_fine_per_day: LIBRARY_FINE_PER_DAY,
    bs_months_en: BS_MONTHS_EN,
    weekdays_en: WEEKDAYS_EN
  };
}

// ---------- login rate limiting (in-memory, demo-level) ----------
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
const loginFailures = new Map();
const loginKey = (req, email) => `${req.socket.remoteAddress || 'unknown'}|${email}`;
function assertLoginAllowed(req, email) {
  const key = loginKey(req, email);
  const entry = loginFailures.get(key);
  if (!entry) return;
  if (Date.now() - entry.first > LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return;
  }
  if (entry.count >= LOGIN_MAX_FAILURES) {
    const mins = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (Date.now() - entry.first)) / 60000));
    throw new HttpError(429, `Too many failed sign-in attempts. Please try again in about ${mins} minute(s).`);
  }
}
function recordLoginFailure(req, email) {
  const key = loginKey(req, email);
  const entry = loginFailures.get(key);
  if (!entry || Date.now() - entry.first > LOGIN_WINDOW_MS) loginFailures.set(key, { first: Date.now(), count: 1 });
  else entry.count += 1;
  if (loginFailures.size > 2000) {
    for (const [k, v] of loginFailures) {
      if (Date.now() - v.first > LOGIN_WINDOW_MS) loginFailures.delete(k);
    }
  }
}

function cookieHeader(token, maxAgeSeconds, req) {
  const parts = [
    `${SESSION_COOKIE}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`
  ];
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (req.socket.encrypted || proto === 'https') parts.push('Secure');
  return parts.join('; ');
}

addRoute('POST', '/api/auth/login', async (ctx) => {
  const email = requireStr(ctx.body.email, 'Email', { max: 200 }).toLowerCase();
  const password = typeof ctx.body.password === 'string' ? ctx.body.password : '';
  if (!password) throw new HttpError(400, 'Password is required');
  assertLoginAllowed(ctx.req, email);
  const row = get('SELECT * FROM users WHERE lower(email) = ?', email);
  if (!row || !verifyPassword(password, row.password_hash)) {
    recordLoginFailure(ctx.req, email);
    throw new HttpError(401, 'Invalid email or password');
  }
  // Optional student_id override — allowed if the user owns the student or has admin role
  let student_id = row.student_id;
  if (ctx.body.student_id !== undefined && ctx.body.student_id !== null) {
    const requestedId = Number(ctx.body.student_id);
    // Admin can set any student; parent can only set their own linked student
    if (row.role === 'admin' || requestedId === row.student_id) {
      student_id = requestedId;
    }
  }
  loginFailures.delete(loginKey(ctx.req, email));
  run('DELETE FROM sessions WHERE expires_at <= ?', new Date().toISOString());
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, row.id, expiresAt);
  const user = hydrateUser({
    id: row.id, name: row.name, email: row.email, phone: row.phone, role: row.role,
    staff_id: row.staff_id, student_id: student_id, token
  });
  audit(user, 'auth.login', 'user', user.id, 'Signed in');
  ctx.res.setHeader('Set-Cookie', cookieHeader(token, SESSION_TTL_MS / 1000, ctx.req));
  return { user: publicUser(user) };
}, { public: true });

addRoute('POST', '/api/auth/logout', async (ctx) => {
  const token = parseCookies(ctx.req)[SESSION_COOKIE];
  if (token) run('DELETE FROM sessions WHERE token = ?', token);
  ctx.res.setHeader('Set-Cookie', cookieHeader('', 0, ctx.req));
  return { ok: true };
}, { public: true });

addRoute('GET', '/api/auth/me', async (ctx) => ({
  user: publicUser(ctx.user),
  meta: buildMeta()
}), { public: true });

addRoute('GET', '/api/meta', async () => buildMeta(), { public: true });
addRoute('GET', '/api/health', async () => ({ ok: true, time: new Date().toISOString() }), { public: true });

// Bikram Sambat <-> AD date converter used by admission, exam and fee forms.
addRoute('GET', '/api/bs/convert', async (ctx) => {
  const bs = (ctx.query.get('bs') || '').trim();
  const ad = (ctx.query.get('ad') || '').trim();
  if (bs) {
    const adStr = bsDateStrToAd(bs);
    if (!adStr) throw new HttpError(400, 'BS date must be a real date written like 2083-09-08');
    return { bs, ad: adStr, bs_long: bsString(adStr), weekday: WEEKDAYS_EN[dayOfWeekAD(adStr)] };
  }
  if (ad) {
    if (!isValidDateAD(ad)) throw new HttpError(400, 'AD date must be a valid date written like 2026-12-23');
    return { ad, bs: bsShort(ad), bs_long: bsString(ad), bs_np: bsString(ad, { nepali: true }) };
  }
  throw new HttpError(400, 'Provide ?bs=YYYY-MM-DD or ?ad=YYYY-MM-DD');
});

// ---------- school settings ----------
addRoute('GET', '/api/settings', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant', 'parent');
  return { data: currentSchool(), today_bs: bsShort(todayAD()) };
});

addRoute('PATCH', '/api/settings', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = currentSchool();
  const b = ctx.body;
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const name = requireStr(raw('name', existing.name), 'School name', { max: 160 });
  const nameNp = optionalStr(raw('name_np', existing.name_np), 'Nepali name', { max: 160 });
  const motto = optionalStr(raw('motto', existing.motto), 'Motto', { max: 160 });
  const type = oneOf(raw('type', existing.type), 'School type', ['community', 'institutional']);
  const address = optionalStr(raw('address', existing.address), 'Address', { max: 200 });
  const wardRaw = raw('ward', existing.ward);
  const ward = wardRaw === null || wardRaw === undefined || wardRaw === ''
    ? null
    : numberIn(wardRaw, 'Ward', { min: 1, max: 99, integer: true });
  const palika = optionalStr(raw('palika', existing.palika), 'Municipality', { max: 120 });
  const district = optionalStr(raw('district', existing.district), 'District', { max: 80 });
  const province = optionalStr(raw('province', existing.province), 'Province', { max: 80 });
  const phone = optionalStr(raw('phone', existing.phone), 'Phone', { max: 40 });
  const email = optionalStr(raw('email', existing.email), 'Email', { max: 120 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Email must be a valid email address');
  }
  const website = optionalStr(raw('website', existing.website), 'Website', { max: 200 });
  const principalName = optionalStr(raw('principal_name', existing.principal_name), 'Principal name', { max: 120 });
  const establishedBs = optionalStr(raw('established_bs', existing.established_bs), 'Established date (BS)', { max: 10 });
  if (establishedBs && !isValidBS(establishedBs)) {
    throw new HttpError(400, 'Established date (BS) must be a real BS date written like 2052-01-15');
  }
  const threshold = numberIn(
    raw('attendance_threshold', existing.attendance_threshold),
    'Attendance threshold', { min: 50, max: 100, integer: true }
  );
  run(
    `UPDATE school_settings
     SET name = ?, name_np = ?, motto = ?, type = ?, address = ?, ward = ?, palika = ?,
         district = ?, province = ?, phone = ?, email = ?, website = ?, principal_name = ?,
         established_bs = ?, attendance_threshold = ?
     WHERE id = 1`,
    name, nameNp, motto, type, address, ward, palika, district, province, phone, email,
    website, principalName, establishedBs, threshold
  );
  audit(ctx.user, 'settings.update', 'school_settings', 1, `Updated school profile for ${name}`);
  return { data: currentSchool() };
});
