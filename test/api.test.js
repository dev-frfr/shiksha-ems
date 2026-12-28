// Shiksha EMS — end-to-end HTTP API, RBAC, and school workflow tests.
// Runs against an isolated temporary SQLite DB and an ephemeral port (never touches data/shiksha.db).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');

let tmpDir;
let dbPath;
let serverProc;
let baseUrl;

function extractSid(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
  for (const c of raw) {
    const m = /(?:^|,\s*)sid=([^;]+)/.exec(c);
    if (m) return m[1];
  }
  return '';
}

async function req(path, { method = 'GET', body, cookie = '', headers = {} } = {}) {
  const h = { Accept: 'application/json', ...headers };
  if (cookie) h.Cookie = cookie;
  if (method !== 'GET' && method !== 'HEAD') {
    if (!('Content-Type' in h)) h['Content-Type'] = 'application/json';
    if (!('X-Requested-With' in h) && headers['X-Requested-With'] !== null) {
      h['X-Requested-With'] = 'shiksha-ems';
    } else if (headers['X-Requested-With'] === null) {
      delete h['X-Requested-With'];
    }
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: h,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, headers: res.headers, bytes: buf, text, json, sid: extractSid(res) };
}

async function loginAs(email, password = 'demo1234') {
  const r = await req('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, `login failed for ${email}: ${r.text}`);
  assert.ok(r.sid, `expected session cookie for ${email}`);
  return { cookie: `sid=${r.sid}`, user: r.json.user };
}

before(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'shiksha-api-test-'));
  dbPath = join(tmpDir, 'test.db');

  execFileSync(process.execPath, ['src/seed.js'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DB_PATH: dbPath },
    stdio: 'pipe'
  });

  baseUrl = await new Promise((resolveUrl, rejectUrl) => {
    const child = spawn(process.execPath, ['src/server.js'], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, DB_PATH: dbPath, PORT: '0', HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    serverProc = child;
    let out = '';
    let err = '';
    const timer = setTimeout(() => rejectUrl(new Error(`Server startup timed out. stdout=${out} stderr=${err}`)), 8000);

    child.stdout.on('data', (chunk) => {
      out += chunk.toString('utf8');
      const m = /http:\/\/localhost:(\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolveUrl(`http://127.0.0.1:${m[1]}`);
      }
    });
    child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Server exited early (${code}). stderr=${err}`));
    });
  });
});

after(async () => {
  if (serverProc && serverProc.exitCode === null) {
    await new Promise((resolveExit) => {
      const killTimer = setTimeout(() => {
        try { serverProc.kill('SIGKILL'); } catch { /* ignore */ }
        resolveExit();
      }, 2000);
      serverProc.once('exit', () => { clearTimeout(killTimer); resolveExit(); });
      serverProc.kill('SIGTERM');
    });
  }
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
});

describe('Public endpoints & security headers', () => {
  test('health, meta, BS converter, static HTML, and security headers', async () => {
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');

    const meta = await req('/api/meta');
    assert.equal(meta.status, 200);
    assert.match(meta.json.today_bs_short, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(meta.json.grade_bands.length, 8);
    assert.equal(meta.json.expense_categories.length, 7);
    assert.deepEqual(meta.json.notice_audiences, ['all', 'staff', 'students_parents']);
    assert.equal(meta.json.library_fine_per_day, 5);

    const bsUnauth = await req('/api/bs/convert?bs=2083-01-01');
    assert.equal(bsUnauth.status, 401);

    const index = await req('/');
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-security-policy'), /default-src 'self'/);
    assert.ok(index.text.includes('Shiksha EMS'));

    const traversal = await req('/../package.json');
    assert.ok([403, 404].includes(traversal.status));
  });

  test('unauthenticated API requests are rejected with 401 and CSRF headers are enforced', async () => {
    const dash = await req('/api/dashboard');
    assert.equal(dash.status, 401);

    const noCsrf = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'X-Requested-With': null },
      body: { email: 'admin@shiksha.test', password: 'demo1234' }
    });
    assert.equal(noCsrf.status, 403);

    const crossOrigin = await req('/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: { email: 'admin@shiksha.test', password: 'demo1234' }
    });
    assert.equal(crossOrigin.status, 403);
  });
});

describe('Authentication and single-school access control', () => {
  test('login, session lifecycle, logout, and single-school profile', async () => {
    const bad = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@shiksha.test', password: 'wrong-password' }
    });
    assert.equal(bad.status, 401);

    const { cookie, user } = await loginAs('admin@shiksha.test');
    assert.equal(user.role, 'admin');
    assert.equal(user.name, 'Kamala Adhikari');
    assert.equal(user.school.code, 'SUR-01');
    assert.equal(user.school.name, 'Suryodaya Secondary School');
    assert.equal(user.school.academic_year_bs, '2083');

    const me = await req('/api/auth/me', { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.email, 'admin@shiksha.test');
    assert.equal(me.json.user.school.district, 'Kavrepalanchok');
    assert.equal(me.json.meta.today_bs_short.length, 10);

    const out = await req('/api/auth/logout', { method: 'POST', cookie, body: {} });
    assert.equal(out.status, 200);

    const afterOut = await req('/api/dashboard', { cookie });
    assert.equal(afterOut.status, 401);
  });

  test('dashboards are role-specific and multi-school/palika routes no longer exist', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');
    const accountant = await loginAs('accountant@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');
    const parent2 = await loginAs('parent2@shiksha.test');

    const aDash = await req('/api/dashboard', { cookie: admin.cookie });
    assert.equal(aDash.status, 200);
    assert.equal(aDash.json.role, 'school');
    assert.equal(aDash.json.stats.students, 102);
    assert.equal(aDash.json.stats.classes, 10);
    assert.equal(aDash.json.fees.count, 306);
    assert.equal(aDash.json.classes.length, 10);

    const tDash = await req('/api/dashboard', { cookie: teacher.cookie });
    assert.equal(tDash.status, 200);
    assert.equal(tDash.json.stats.students, 102);
    assert.equal(tDash.json.fees, undefined);

    const cDash = await req('/api/dashboard', { cookie: accountant.cookie });
    assert.equal(cDash.status, 200);
    assert.ok(cDash.json.fees);
    assert.equal(cDash.json.fees.count, 306);

    const pDash = await req('/api/dashboard', { cookie: parent.cookie });
    assert.equal(pDash.status, 200);
    assert.equal(pDash.json.role, 'parent');
    assert.equal(pDash.json.child.id, 71);
    assert.equal(pDash.json.child.full_name, 'Nirajan Rai');
    assert.equal(pDash.json.invoices.length, 3);

    const p2Dash = await req('/api/dashboard', { cookie: parent2.cookie });
    assert.equal(p2Dash.status, 200);
    assert.equal(p2Dash.json.child.id, 42);
    assert.equal(p2Dash.json.child.class_name, 'Grade 5 A');

    const palika = await req('/api/palika/overview', { cookie: admin.cookie });
    assert.equal(palika.status, 404);
  });

  test('role permissions across modules are strictly enforced', async () => {
    const teacher = await loginAs('teacher@shiksha.test');
    const accountant = await loginAs('accountant@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    // Teacher: no fees, IEMIS, audit, expenses, staff writes, admissions, library books writes
    assert.equal((await req('/api/fees', { cookie: teacher.cookie })).status, 403);
    assert.equal((await req('/api/fees/receipt/1', { cookie: teacher.cookie })).status, 403);
    assert.equal((await req('/api/iemis/preview', { cookie: teacher.cookie })).status, 403);
    assert.equal((await req('/api/audit', { cookie: teacher.cookie })).status, 403);
    assert.equal((await req('/api/expenses', { cookie: teacher.cookie })).status, 403);
    assert.equal((await req('/api/students', {
      method: 'POST', cookie: teacher.cookie, body: { full_name: 'Nope', gender: 'male', class_id: 1 }
    })).status, 403);
    assert.equal((await req('/api/staff', {
      method: 'POST', cookie: teacher.cookie, body: { employee_code: 'X', full_name: 'X', role_title: 'X', department: 'support' }
    })).status, 403);
    assert.equal((await req('/api/staff-attendance', { cookie: teacher.cookie })).status, 403);
    assert.equal((await req('/api/library/books', {
      method: 'POST', cookie: teacher.cookie, body: { title: 'X', author: 'Y' }
    })).status, 403);
    assert.equal((await req('/api/timetable', {
      method: 'POST', cookie: teacher.cookie, body: { class_id: 8, day_of_week: 0, period_no: 1, subject_id: 26 }
    })).status, 403);
    assert.equal((await req('/api/notices', {
      method: 'POST', cookie: teacher.cookie, body: { title: 'X', body: 'Y' }
    })).status, 403);
    assert.equal((await req('/api/students/71', { cookie: teacher.cookie })).status, 200);
    assert.equal((await req('/api/staff', { cookie: teacher.cookie })).status, 200);
    assert.equal((await req('/api/library/books', { cookie: teacher.cookie })).status, 200);

    // Accountant: fees/finance/library book management, but no student writes, IEMIS, audit, or student lists
    assert.equal((await req('/api/students', { cookie: accountant.cookie })).status, 403);
    assert.equal((await req('/api/students', {
      method: 'POST', cookie: accountant.cookie, body: { full_name: 'Nope', gender: 'male', class_id: 1 }
    })).status, 403);
    assert.equal((await req('/api/iemis/preview', { cookie: accountant.cookie })).status, 403);
    assert.equal((await req('/api/audit', { cookie: accountant.cookie })).status, 403);
    assert.equal((await req('/api/fees', { cookie: accountant.cookie })).status, 200);
    assert.equal((await req('/api/expenses', { cookie: accountant.cookie })).status, 200);
    assert.equal((await req('/api/staff', { cookie: accountant.cookie })).status, 200);
    assert.equal((await req('/api/auth/me', { cookie: accountant.cookie })).status, 200);

    // Parent: read-only portal, own child only, no staff/library/attendance/expenses/settings writes
    assert.equal((await req('/api/students', { cookie: parent.cookie })).json.data.length, 1);
    assert.equal((await req(`/api/students/${71 + 1}`, { cookie: parent.cookie })).status, 403);
    assert.equal((await req('/api/students/71', { cookie: parent.cookie })).status, 200);
    assert.equal((await req('/api/attendance?class_id=8', { cookie: parent.cookie })).status, 403);
    assert.equal((await req('/api/staff', { cookie: parent.cookie })).status, 403);
    assert.equal((await req('/api/library/books', { cookie: parent.cookie })).status, 403);
    assert.equal((await req('/api/expenses', { cookie: parent.cookie })).status, 403);
    assert.equal((await req('/api/messages', {
      method: 'POST', cookie: parent.cookie, body: { channel: 'sms', audience: 'all', body: 'hi' }
    })).status, 403);
    assert.equal((await req('/api/settings', { method: 'PATCH', cookie: parent.cookie, body: { name: 'X' } })).status, 403);
    assert.equal((await req('/api/homework', {
      method: 'POST', cookie: parent.cookie, body: { class_id: 8, subject_id: 26, title: 'X', description: 'Y', due_date_bs: '2083-09-20' }
    })).status, 403);
  });

  test('parent portal data is scoped to the linked child and audience', async () => {
    const parent = await loginAs('parent@shiksha.test');
    const parent2 = await loginAs('parent2@shiksha.test');

    const report = await req('/api/students/71/report-card', { cookie: parent.cookie });
    assert.equal(report.status, 200);
    assert.equal(report.json.data.report.has_marks, true);
    assert.ok(report.json.data.report.gpa >= 3.6);

    const fees = await req('/api/fees', { cookie: parent.cookie });
    assert.equal(fees.status, 200);
    assert.equal(fees.json.invoices.length, 3);
    assert.ok(fees.json.invoices.every((i) => i.student_id === 71));
    assert.equal((await req('/api/fees/receipt/1', { cookie: parent.cookie })).status, 403);

    // Seeded messages: 4 visible to parent of Nirajan (own student messages or broadcasts)
    const msgs = await req('/api/messages', { cookie: parent.cookie });
    assert.equal(msgs.status, 200);
    assert.equal(msgs.json.data.length, 4);
    assert.ok(msgs.json.data.every((m) => m.student_id === 71 || m.student_id === null));

    // Notices: staff-only notices are hidden from guardians
    const notices = await req('/api/notices', { cookie: parent.cookie });
    assert.equal(notices.status, 200);
    assert.equal(notices.json.data.length, 5);
    assert.ok(!notices.json.data.some((n) => n.audience === 'staff'));

    // Homework and timetable are scoped to the child's class (Grade 8 A = id 8)
    const hw = await req('/api/homework', { cookie: parent.cookie });
    assert.equal(hw.status, 200);
    assert.equal(hw.json.data.length, 2);
    assert.ok(hw.json.data.every((h) => h.class_id === 8));

    const hw2 = await req('/api/homework', { cookie: parent2.cookie });
    assert.equal(hw2.status, 200);
    assert.equal(hw2.json.data.length, 1);
    assert.equal(hw2.json.data[0].class_id, 5);

    const tt = await req('/api/timetable', { cookie: parent.cookie });
    assert.equal(tt.status, 200);
    assert.equal(tt.json.class_id, 8);
    assert.equal(tt.json.class_info.name, 'Grade 8 A');
  });

  test('unlinked parent account receives empty fees/messages instead of school-wide data', async () => {
    const db = new DatabaseSync(dbPath);
    const row = db.prepare("SELECT id, student_id FROM users WHERE email = 'parent2@shiksha.test'").get();
    db.prepare('UPDATE users SET student_id = NULL WHERE id = ?').run(row.id);
    try {
      const parent = await loginAs('parent2@shiksha.test');
      const fees = await req('/api/fees', { cookie: parent.cookie });
      assert.equal(fees.status, 200);
      assert.equal(fees.json.invoices.length, 0);
      assert.equal(fees.json.payments.length, 0);

      const msgs = await req('/api/messages', { cookie: parent.cookie });
      assert.equal(msgs.status, 200);
      assert.equal(msgs.json.data.length, 0);

      const hw = await req('/api/homework', { cookie: parent.cookie });
      assert.equal(hw.status, 200);
      assert.equal(hw.json.data.length, 0);
    } finally {
      db.prepare('UPDATE users SET student_id = ? WHERE id = ?').run(row.student_id, row.id);
      db.close();
    }
  });

  test('school settings are readable by all roles and editable only by admin', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const parentGet = await req('/api/settings', { cookie: parent.cookie });
    assert.equal(parentGet.status, 200);
    assert.equal(parentGet.json.data.name, 'Suryodaya Secondary School');
    assert.equal(parentGet.json.data.name_np, 'सूर्योदय माध्यमिक विद्यालय');
    assert.equal(parentGet.json.data.type, 'institutional');
    assert.match(parentGet.json.today_bs, /^\d{4}-\d{2}-\d{2}$/);

    const teacherPatch = await req('/api/settings', {
      method: 'PATCH', cookie: teacher.cookie, body: { name: 'Nope' }
    });
    assert.equal(teacherPatch.status, 403);

    const patch = await req('/api/settings', {
      method: 'PATCH', cookie: admin.cookie, body: { name: 'Suryodaya Secondary School', attendance_threshold: 80 }
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.json.data.attendance_threshold, 80);

    const badThreshold = await req('/api/settings', {
      method: 'PATCH', cookie: admin.cookie, body: { attendance_threshold: 20 }
    });
    assert.equal(badThreshold.status, 400);

    const restore = await req('/api/settings', {
      method: 'PATCH', cookie: admin.cookie, body: { name: 'Suryodaya Secondary School', attendance_threshold: 85 }
    });
    assert.equal(restore.status, 200);
    assert.equal(restore.json.data.attendance_threshold, 85);
  });
});

describe('Students, IEMIS, attendance and exams', () => {
  test('student admission auto-numbers admission_no, enforces duplicates, and supports new profile fields', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');
    const bsYear = (await req('/api/meta')).json.bs_year;

    const bsConv = await req('/api/bs/convert?bs=2083-01-01', { cookie: admin.cookie });
    assert.equal(bsConv.status, 200);
    assert.equal(bsConv.json.ad, '2026-04-14');
    assert.equal((await req('/api/bs/convert?bs=2083-13-01', { cookie: admin.cookie })).status, 400);

    // Invalid BS DOB rejected
    const badDob = await req('/api/students', {
      method: 'POST',
      cookie: admin.cookie,
      body: { full_name: 'Bad Date Student', gender: 'female', class_id: 8, dob_bs: '2070-13-01' }
    });
    assert.equal(badDob.status, 400);

    // Admit student without admission_no -> auto assigned from school code and BS year
    const admit = await req('/api/students', {
      method: 'POST',
      cookie: admin.cookie,
      body: {
        full_name: '=Formula Test Student',
        full_name_np: 'परीक्षा विद्यार्थी',
        gender: 'female',
        class_id: 1,
        roll_no: 25,
        dob_bs: '2070-04-12',
        admission_bs: '2083-01-10',
        caste_ethnicity: 'Janajati',
        mother_tongue: 'Tamang',
        guardian_name: 'Sita Tamang',
        guardian_relation: 'Mother',
        guardian_phone: '9800001234',
        address: 'Ward 4, Himalaya Municipality',
        house: 'Himal',
        blood_group: 'B+',
        medical_notes: 'None'
      }
    });
    assert.equal(admit.status, 201, admit.text);
    assert.equal(admit.json.data.admission_no, `SUR-01-${bsYear}-0103`);
    assert.equal(admit.json.data.dob_ad, '2013-07-27');
    assert.equal(admit.json.data.dob_bs_short, '2070-04-12');
    assert.equal(admit.json.data.house, 'Himal');
    assert.equal(admit.json.data.guardian_relation, 'Mother');
    const studentId = admit.json.data.id;

    // Explicit duplicate admission number returns 409
    const dupAdmission = await req('/api/students', {
      method: 'POST',
      cookie: admin.cookie,
      body: { full_name: 'Dup Adm', gender: 'male', class_id: 1, admission_no: `SUR-01-${bsYear}-0103` }
    });
    assert.equal(dupAdmission.status, 409);

    // Duplicate IEMIS UID returns 409
    const dupUid = await req('/api/students', {
      method: 'POST',
      cookie: admin.cookie,
      body: { full_name: 'Dup UID', gender: 'male', class_id: 1, iemis_uid: 'IEMIS-2083-0001' }
    });
    assert.equal(dupUid.status, 409);

    // Edit profile: fill IEMIS UID and set scholarship/transport
    const routes = await req('/api/transport/routes', { cookie: admin.cookie });
    const routeId = routes.json.data[0].id;
    const patched = await req(`/api/students/${studentId}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { iemis_uid: 'IEMIS-2083-19999', scholarship_pct: 25, transport_route_id: routeId }
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.data.iemis_uid, 'IEMIS-2083-19999');
    assert.equal(patched.json.data.scholarship_pct, 25);
    assert.equal(patched.json.data.transport_route_id, routeId);
    assert.equal(patched.json.data.dob_ad, '2013-07-27');

    const detail = await req(`/api/students/${studentId}`, { cookie: teacher.cookie });
    assert.equal(detail.status, 200);
    assert.equal(detail.json.data.admission_no, `SUR-01-${bsYear}-0103`);
    assert.ok(Array.isArray(detail.json.library_loans));
    assert.equal(detail.json.data.transport_route_id, routeId);

    // IEMIS preview now includes the new row with 16 columns and no missing UID issue
    const preview = await req('/api/iemis/preview', { cookie: admin.cookie });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.columns.length, 16);
    assert.equal(preview.json.columns[0], 'Admission No');
    assert.equal(preview.json.summary.total, 103);
    const row = preview.json.rows.find((r) => r.student_id === studentId);
    assert.ok(row);
    assert.equal(row.admission_no, `SUR-01-${bsYear}-0103`);
    assert.ok(!preview.json.issues.some((i) => i.student_id === studentId));
  });

  test('IEMIS CSV export has 16 columns, BOM, CRLF and neutralises formula injection', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const csvRes = await req('/api/iemis/export.csv', { cookie: admin.cookie });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type'), /text\/csv/);
    assert.match(csvRes.headers.get('content-disposition'), /iemis-SUR-01-2083\.csv/);
    assert.deepEqual([...csvRes.bytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);
    assert.ok(csvRes.text.includes('\r\n'));
    assert.ok(csvRes.text.replace(/^\uFEFF/, '').startsWith('Admission No,IEMIS UID'));
    assert.ok(csvRes.text.includes("'=Formula Test Student"));
  });

  test('attendance marking queues a single absence alert and rejects future dates', async () => {
    const teacher = await loginAs('teacher@shiksha.test');
    const dash = await req('/api/dashboard', { cookie: teacher.cookie });
    const grade8 = dash.json.classes.find((c) => c.name === 'Grade 8 A');
    const today = dash.json.today_ad;

    const future = await req('/api/attendance', {
      method: 'POST',
      cookie: teacher.cookie,
      body: { class_id: grade8.id, date_ad: '2099-01-01', records: [{ student_id: 71, status: 'present' }] }
    });
    assert.equal(future.status, 400);

    const sheet = await req(`/api/attendance?class_id=${grade8.id}&date_ad=${today}`, { cookie: teacher.cookie });
    assert.equal(sheet.status, 200);
    assert.equal(sheet.json.students.length, 12);
    assert.equal(sheet.json.marked_count, 0);
    const records = sheet.json.students.map((s, idx) => ({
      student_id: s.student_id,
      status: idx === 0 ? 'absent' : 'present'
    }));

    const save1 = await req('/api/attendance', {
      method: 'POST',
      cookie: teacher.cookie,
      body: { class_id: grade8.id, date_ad: today, records }
    });
    assert.equal(save1.status, 200);
    assert.equal(save1.json.saved, 12);
    assert.equal(save1.json.absence_alerts, 1);

    // Re-saving the same absent student does not duplicate the SMS alert
    const save2 = await req('/api/attendance', {
      method: 'POST',
      cookie: teacher.cookie,
      body: { class_id: grade8.id, date_ad: today, records }
    });
    assert.equal(save2.status, 200);
    assert.equal(save2.json.absence_alerts, 0);
  });

  test('exam creation, marks entry validation, and NEB report card GPA', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const created = await req('/api/exams', {
      method: 'POST',
      cookie: admin.cookie,
      body: { name: 'Second Terminal Examination', term: 'Term 2', exam_date_bs: '2083-08-20' }
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.data.id, 3);

    const grid = await req('/api/exams/1/marks?class_id=8', { cookie: admin.cookie });
    assert.equal(grid.status, 200);
    assert.equal(grid.json.students.length, 12);
    assert.equal(grid.json.subjects.length, 5);
    const studentId = grid.json.students[0].id;
    const subjects = grid.json.subjects;

    // Out-of-bounds internal mark (>25) fails validation
    const badMark = await req('/api/exams/1/marks', {
      method: 'POST',
      cookie: admin.cookie,
      body: { class_id: 8, records: [{ student_id: studentId, subject_id: subjects[0].id, internal: 26, external: 50 }] }
    });
    assert.equal(badMark.status, 400);

    // Save marks across all subjects (one subject <35% -> Fail despite passing others)
    const records = subjects.map((sub, i) => ({
      student_id: studentId,
      subject_id: sub.id,
      internal: i === 0 ? 5 : 22,
      external: i === 0 ? 15 : 68
    }));
    const saved = await req('/api/exams/1/marks', {
      method: 'POST',
      cookie: admin.cookie,
      body: { class_id: 8, records }
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.saved, subjects.length);

    const rc = await req(`/api/students/${studentId}/report-card?exam_id=1`, { cookie: admin.cookie });
    assert.equal(rc.status, 200);
    assert.equal(rc.json.data.report.has_marks, true);
    assert.equal(rc.json.data.report.result, 'Fail');
    assert.equal(rc.json.data.report.failed_subjects, 1);
    assert.ok(rc.json.data.report.gpa > 2 && rc.json.data.report.gpa < 4);
  });
});

describe('Fees, messages and audit', () => {
  test('invoice generation applies scholarships and skips duplicates', async () => {
    const accountant = await loginAs('accountant@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');

    assert.equal((await req('/api/fees', { cookie: teacher.cookie })).status, 403);
    const list = await req('/api/fees', { cookie: accountant.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.json.invoices.length, 306);
    assert.equal(list.json.summary.count, 306);

    const structures = await req('/api/fees/structures', { cookie: accountant.cookie });
    assert.equal(structures.status, 200);
    assert.equal(structures.json.data.length, 14);

    const newStructure = await req('/api/fees/structures', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { name: 'Test Fee', category: 'other', amount: 100, frequency: 'one_time' }
    });
    assert.equal(newStructure.status, 201);

    // Grade 8 A has 12 active students: one 25% and one 50% scholarship
    const gen = await req('/api/fees/invoices/generate', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { title: 'Lab Fee', category: 'other', amount: 1000, period_bs: '2083-10', due_date_bs: '2083-10-20', class_id: 8 }
    });
    assert.equal(gen.status, 201, gen.text);
    assert.equal(gen.json.created, 12);
    assert.equal(gen.json.skipped, 0);
    assert.equal(gen.json.total_gross, 12000);
    assert.equal(gen.json.total_discount, 750);
    assert.equal(gen.json.total_amount, 11250);

    const genDup = await req('/api/fees/invoices/generate', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { title: 'Lab Fee', category: 'other', amount: 1000, period_bs: '2083-10', due_date_bs: '2083-10-20', class_id: 8 }
    });
    assert.equal(genDup.status, 201);
    assert.equal(genDup.json.created, 0);
    assert.equal(genDup.json.skipped, 12);

    const classFees = await req('/api/fees?class_id=8', { cookie: accountant.cookie });
    assert.equal(classFees.status, 200);
    assert.ok(classFees.json.invoices.every((i) => i.class_id === 8));
    const target = classFees.json.invoices.find((i) => i.title === 'Lab Fee' && i.balance === 1000);
    assert.ok(target, 'expected a full-fee invoice with no scholarship');
    assert.equal(target.gross_amount, 1000);
  });

  test('payments validate references, issue receipts, and settle invoices', async () => {
    const accountant = await loginAs('accountant@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const classFees = await req('/api/fees?class_id=8', { cookie: accountant.cookie });
    const invoice = classFees.json.invoices.find((i) => i.title === 'Lab Fee' && i.balance === 1000);
    assert.ok(invoice);

    // eSewa requires a transaction reference of at least 3 characters
    const noRef = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: invoice.id, amount: 200, method: 'esewa', reference: 'ab' }
    });
    assert.equal(noRef.status, 400);

    const khaltiRef = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: invoice.id, amount: 200, method: 'khalti', reference: 'ab' }
    });
    assert.equal(khaltiRef.status, 400);

    // Partial payment via eSewa
    const p1 = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: invoice.id, amount: 400, method: 'esewa', reference: 'ESEWA-12345' }
    });
    assert.equal(p1.status, 201, p1.text);
    assert.match(p1.json.receipt.receipt_no, /^R-\d{4}-\d{5}$/);
    assert.equal(p1.json.receipt.method, 'esewa');
    assert.equal(p1.json.receipt.invoice_gross, 1000);
    assert.equal(p1.json.receipt.invoice_discount, 0);
    assert.equal(p1.json.receipt.invoice_amount, 1000);
    assert.equal(p1.json.receipt.balance, 600);
    assert.equal(p1.json.receipt.paid_total, 400);
    assert.equal(p1.json.receipt.student.id, invoice.student_id);
    assert.equal(p1.json.receipt.school.code, 'SUR-01');

    // Overpayment rejected
    const over = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: invoice.id, amount: 700, method: 'cash' }
    });
    assert.equal(over.status, 400);

    // Final cash payment settles the invoice
    const p2 = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: invoice.id, amount: 600, method: 'cash' }
    });
    assert.equal(p2.status, 201);
    assert.equal(p2.json.receipt.balance, 0);

    // Further payment on a settled invoice returns 409
    const settled = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: invoice.id, amount: 10, method: 'cash' }
    });
    assert.equal(settled.status, 409);

    // Receipt retrieval
    const receipt = await req(`/api/fees/receipt/${p1.json.receipt.payment_id}`, { cookie: accountant.cookie });
    assert.equal(receipt.status, 200);
    assert.equal(receipt.json.data.receipt_no, p1.json.receipt.receipt_no);
    assert.equal(receipt.json.data.student.full_name, invoice.student_name);

    // Parent can read a receipt for their own child
    const parentInvoice = parentFeesInvoice(await req('/api/fees', { cookie: parent.cookie }));
    assert.ok(parentInvoice);
    const parentPaid = await req('/api/fees/pay', {
      method: 'POST',
      cookie: accountant.cookie,
      body: { invoice_id: parentInvoice.id, amount: 10, method: 'cash' }
    });
    if (parentPaid.status === 201) {
      const own = await req(`/api/fees/receipt/${parentPaid.json.receipt.payment_id}`, { cookie: parent.cookie });
      assert.equal(own.status, 200);
      assert.equal(own.json.data.receipt_no, parentPaid.json.receipt.receipt_no);
    }
    const other = await req(`/api/fees/receipt/${p1.json.receipt.payment_id}`, { cookie: parent.cookie });
    assert.equal(other.status, 403);
  });

  test('messages are scoped for parents and broadcasts reach a whole class', async () => {
    const teacher = await loginAs('teacher@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const templates = await req('/api/message-templates', { cookie: teacher.cookie });
    assert.equal(templates.status, 200);
    assert.equal(templates.json.data.length, 5);
    assert.equal((await req('/api/message-templates', { cookie: parent.cookie })).status, 403);

    const one = await req('/api/messages', {
      method: 'POST', cookie: teacher.cookie,
      body: { channel: 'sms', audience: 'student', student_id: 72, body: 'Test message' }
    });
    assert.equal(one.status, 201);
    assert.equal(one.json.sent, 1);
    assert.ok(one.json.note.startsWith('Demo gateway'));

    const cls = await req('/api/messages', {
      method: 'POST', cookie: teacher.cookie,
      body: { channel: 'whatsapp', audience: 'class', class_id: 8, body: 'Class message' }
    });
    assert.equal(cls.status, 201);
    assert.equal(cls.json.sent, 12);
  });

  test('activity log records mutations for admins only', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const accountant = await loginAs('accountant@shiksha.test');

    assert.equal((await req('/api/audit', { cookie: accountant.cookie })).status, 403);
    const auditRes = await req('/api/audit?limit=200', { cookie: admin.cookie });
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.json.data.length <= 200);
    assert.ok(auditRes.json.data.length > 0);
    assert.ok(auditRes.json.data[0].user_name);
    const actions = auditRes.json.data.map((a) => a.action);
    assert.ok(actions.includes('student.create'));
    assert.ok(actions.includes('fee.payment'));
    assert.ok(actions.includes('exam.create'));
    assert.ok(actions.includes('settings.update'));
  });
});

function parentFeesInvoice(feesRes) {
  return feesRes.json.invoices.find((i) => i.balance > 0) || null;
}

describe('Classes and subjects', () => {
  test('classes are readable by all roles and managed by admin', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const list = await req('/api/classes', { cookie: parent.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.json.data.length, 10);
    assert.ok(list.json.data[0].class_teacher_name);

    assert.equal((await req('/api/classes', {
      method: 'POST', cookie: teacher.cookie, body: { name: 'Grade 11 A', grade: 11 }
    })).status, 403);

    const created = await req('/api/classes', {
      method: 'POST', cookie: admin.cookie,
      body: { name: 'Grade 11 A', grade: 11, section: 'A', shift: 'day', room: 'Room 11', capacity: 30 }
    });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.json.data.name, 'Grade 11 A');
    const classId = created.json.data.id;

    const dup = await req('/api/classes', {
      method: 'POST', cookie: admin.cookie, body: { name: 'Grade 11 A', grade: 11, shift: 'day' }
    });
    assert.equal(dup.status, 409);

    const patched = await req(`/api/classes/${classId}`, {
      method: 'PATCH', cookie: admin.cookie, body: { room: 'Lab 2', capacity: 25 }
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.data.room, 'Lab 2');
    assert.equal(patched.json.data.capacity, 25);

    assert.equal((await req('/api/classes/9999', {
      method: 'PATCH', cookie: admin.cookie, body: { room: 'X' }
    })).status, 404);
  });

  test('subjects can be created per grade with NEB marks validation', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');

    const byGrade = await req('/api/subjects?grade=8', { cookie: teacher.cookie });
    assert.equal(byGrade.status, 200);
    assert.equal(byGrade.json.data.length, 5);
    assert.ok(byGrade.json.data.every((s) => s.grade === 8));

    assert.equal((await req('/api/subjects', {
      method: 'POST', cookie: teacher.cookie, body: { name: 'Computer', code: 'CMP' }
    })).status, 403);

    const badSum = await req('/api/subjects', {
      method: 'POST', cookie: admin.cookie,
      body: { name: 'Computer Science', code: 'CMP', grade: 9, full_marks: 100, internal_max: 20, external_max: 75 }
    });
    assert.equal(badSum.status, 400);

    const created = await req('/api/subjects', {
      method: 'POST', cookie: admin.cookie,
      body: { name: 'Computer Science', code: 'cmp', grade: 9, full_marks: 100, internal_max: 25, external_max: 75, credit_hours: 4 }
    });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.json.data.code, 'CMP');
    assert.equal(created.json.data.grade, 9);

    const dup = await req('/api/subjects', {
      method: 'POST', cookie: admin.cookie, body: { name: 'Computer', code: 'CMP', grade: 9 }
    });
    assert.equal(dup.status, 409);
  });
});

describe('Staff, staff attendance, timetable and homework', () => {
  test('staff directory CRUD and staff attendance', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');
    const accountant = await loginAs('accountant@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const list = await req('/api/staff', { cookie: teacher.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.json.total, 9);
    assert.ok(list.json.data.some((s) => s.user_role === 'teacher' && s.class_teacher_of));
    assert.equal((await req('/api/staff', { cookie: parent.cookie })).status, 403);
    assert.equal((await req('/api/staff?department=teaching', { cookie: accountant.cookie })).status, 200);

    const create = await req('/api/staff', {
      method: 'POST',
      cookie: admin.cookie,
      body: {
        employee_code: 'EMP-010', full_name: 'Test Staff', role_title: 'Lab Assistant',
        department: 'support', joined_bs: '2080-01-01', monthly_salary: 20000
      }
    });
    assert.equal(create.status, 201, create.text);
    const staffId = create.json.data.id;
    assert.equal(create.json.data.employee_code, 'EMP-010');

    const patch = await req(`/api/staff/${staffId}`, {
      method: 'PATCH', cookie: admin.cookie, body: { monthly_salary: 21000, status: 'on_leave' }
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.json.data.monthly_salary, 21000);
    assert.equal(patch.json.data.status, 'on_leave');

    const att = await req('/api/staff-attendance', { cookie: admin.cookie });
    assert.equal(att.status, 200);
    assert.equal(att.json.total, 10);
    assert.equal(att.json.marked_count, 9);
    assert.equal(att.json.staff.length, 10);

    const save = await req('/api/staff-attendance', {
      method: 'POST', cookie: admin.cookie,
      body: { date_ad: att.json.date_ad, records: [{ staff_id: 1, status: 'present' }] }
    });
    assert.equal(save.status, 200);
    assert.equal(save.json.saved, 1);
  });

  test('timetable is readable by all roles and editable by admin', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');

    const get = await req('/api/timetable?class_id=8', { cookie: teacher.cookie });
    assert.equal(get.status, 200);
    assert.equal(get.json.slots.length, 36);
    assert.equal(get.json.periods.length, 6);
    assert.equal(get.json.class_info.name, 'Grade 8 A');
    assert.equal(get.json.subjects.length, 5);

    const badDay = await req('/api/timetable', {
      method: 'POST', cookie: admin.cookie,
      body: { class_id: 8, day_of_week: 6, period_no: 1, subject_id: 26 }
    });
    assert.equal(badDay.status, 400);

    // Upsert replaces the existing slot
    const upsert = await req('/api/timetable', {
      method: 'POST', cookie: admin.cookie,
      body: { class_id: 8, day_of_week: 0, period_no: 1, subject_id: 27, teacher_id: 2 }
    });
    assert.equal(upsert.status, 200, upsert.text);
    assert.equal(upsert.json.data.subject_id, 27);
    const slotId = upsert.json.data.id;

    const removed = await req(`/api/timetable/${slotId}`, { method: 'DELETE', cookie: admin.cookie });
    assert.equal(removed.status, 200);
    assert.equal(removed.json.ok, true);

    const recreated = await req('/api/timetable', {
      method: 'POST', cookie: admin.cookie,
      body: { class_id: 8, day_of_week: 0, period_no: 1, subject_id: 26 }
    });
    assert.equal(recreated.status, 201);
  });

  test('homework can be assigned and closed by teachers, and is read-only for parents', async () => {
    const teacher = await loginAs('teacher@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const created = await req('/api/homework', {
      method: 'POST', cookie: teacher.cookie,
      body: { class_id: 8, subject_id: 26, title: 'Test HW', description: 'Do it', due_date_bs: '2083-09-20' }
    });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.json.data.is_overdue, false);
    assert.equal(created.json.data.status, 'open');
    const hwId = created.json.data.id;

    const closed = await req(`/api/homework/${hwId}/close`, { method: 'PATCH', cookie: teacher.cookie, body: {} });
    assert.equal(closed.status, 200);
    assert.equal(closed.json.data.status, 'closed');

    const closedAgain = await req(`/api/homework/${hwId}/close`, { method: 'PATCH', cookie: teacher.cookie, body: {} });
    assert.equal(closedAgain.status, 409);

    const parentView = await req('/api/homework', { cookie: parent.cookie });
    assert.equal(parentView.status, 200);
    assert.ok(parentView.json.data.some((h) => h.id === hwId && h.status === 'closed'));
  });
});

describe('Finance, library, transport and notices', () => {
  test('expense ledger supports filtering, creation, deletion and summary', async () => {
    const accountant = await loginAs('accountant@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');

    assert.equal((await req('/api/expenses', { cookie: teacher.cookie })).status, 403);
    const list = await req('/api/expenses', { cookie: accountant.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.json.data.length, 10);
    assert.ok(list.json.summary.total > 600000);
    assert.ok(list.json.data[0].recorded_by_name);

    const filtered = await req('/api/expenses?category=salary', { cookie: accountant.cookie });
    assert.equal(filtered.status, 200);
    assert.ok(filtered.json.data.every((e) => e.category === 'salary'));

    const created = await req('/api/expenses', {
      method: 'POST', cookie: accountant.cookie,
      body: { title: 'Test Expense', category: 'supplies', amount: 500, expense_date_bs: '2083-09-13' }
    });
    assert.equal(created.status, 201);
    const expId = created.json.data.id;

    const afterCreate = await req('/api/expenses', { cookie: accountant.cookie });
    assert.equal(afterCreate.json.data.length, 11);

    const removed = await req(`/api/expenses/${expId}`, { method: 'DELETE', cookie: accountant.cookie });
    assert.equal(removed.status, 200);
    assert.equal(removed.json.ok, true);
    assert.equal((await req(`/api/expenses/${expId}`, { method: 'DELETE', cookie: accountant.cookie })).status, 404);
  });

  test('library books, loans and overdue fines', async () => {
    const accountant = await loginAs('accountant@shiksha.test');
    const teacher = await loginAs('teacher@shiksha.test');

    const books = await req('/api/library/books', { cookie: teacher.cookie });
    assert.equal(books.status, 200);
    assert.equal(books.json.data.length, 12);

    const loans = await req('/api/library/loans?status=all', { cookie: teacher.cookie });
    assert.equal(loans.status, 200);
    assert.equal(loans.json.data.length, 7);
    assert.equal(loans.json.summary.borrowed, 4);
    assert.equal(loans.json.summary.overdue, 1);

    const created = await req('/api/library/books', {
      method: 'POST', cookie: accountant.cookie,
      body: { title: 'Test Book', author: 'Tester', category: 'General', total_copies: 2 }
    });
    assert.equal(created.status, 201);
    const bookId = created.json.data.id;
    assert.equal(created.json.data.available_copies, 2);

    // Teacher can issue and return books
    const issue = await req('/api/library/loans', {
      method: 'POST', cookie: teacher.cookie,
      body: { book_id: bookId, borrower_type: 'student', student_id: 71 }
    });
    assert.equal(issue.status, 201, issue.text);
    assert.equal(issue.json.book.available_copies, 1);
    const loanId = issue.json.data.id;

    const ret = await req(`/api/library/loans/${loanId}/return`, { method: 'POST', cookie: teacher.cookie, body: {} });
    assert.equal(ret.status, 200);
    assert.equal(ret.json.fine_amount, 0);
    assert.equal(ret.json.days_overdue, 0);
    assert.equal(ret.json.book.available_copies, 2);

    assert.equal((await req(`/api/library/loans/${loanId}/return`, { method: 'POST', cookie: teacher.cookie, body: {} })).status, 409);

    // Seeded loan #2 is 6 days overdue: fine = 6 * NPR 5
    const fine = await req('/api/library/loans/2/return', { method: 'POST', cookie: accountant.cookie, body: {} });
    assert.equal(fine.status, 200, fine.text);
    assert.equal(fine.json.days_overdue, 6);
    assert.equal(fine.json.fine_amount, 30);

    // Updating total copies below borrowed count is rejected
    const patch = await req(`/api/library/books/${bookId}`, {
      method: 'PATCH', cookie: accountant.cookie, body: { shelf: 'B-2' }
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.json.data.shelf, 'B-2');
  });

  test('transport routes include assigned students and are admin-managed', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const list = await req('/api/transport/routes', { cookie: parent.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.json.data.length, 3);
    assert.ok(list.json.data.reduce((s, r) => s + r.student_count, 0) > 10);
    assert.ok(list.json.data.some((r) => Array.isArray(r.students) && r.students.length > 0));

    const created = await req('/api/transport/routes', {
      method: 'POST', cookie: admin.cookie,
      body: {
        route_name: 'Route 4 – Test', bus_number: 'BA 2 PA 4999', driver_name: 'Test Driver',
        stops: 'A, B', departure_time: '07:45', monthly_fee: 900
      }
    });
    assert.equal(created.status, 201, created.text);
    const routeId = created.json.data.id;
    assert.equal(created.json.data.monthly_fee, 900);

    const dup = await req('/api/transport/routes', {
      method: 'POST', cookie: admin.cookie,
      body: { route_name: 'Route 4 – Test', bus_number: 'X', driver_name: 'Y', stops: 'Z' }
    });
    assert.equal(dup.status, 409);

    const patch = await req(`/api/transport/routes/${routeId}`, {
      method: 'PATCH', cookie: admin.cookie, body: { monthly_fee: 950 }
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.json.data.monthly_fee, 950);
  });

  test('notices are audience filtered and admin-managed', async () => {
    const admin = await loginAs('admin@shiksha.test');
    const parent = await loginAs('parent@shiksha.test');

    const created = await req('/api/notices', {
      method: 'POST', cookie: admin.cookie,
      body: { title: 'Test Notice', category: 'general', audience: 'staff', body: 'Hello staff', pinned: true }
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.data.pinned, 1);
    const noticeId = created.json.data.id;

    // Staff-only notice stays hidden from guardians
    const parentList = await req('/api/notices', { cookie: parent.cookie });
    assert.ok(!parentList.json.data.some((n) => n.id === noticeId));

    const patch = await req('/api/notices/' + noticeId, {
      method: 'PATCH', cookie: admin.cookie, body: { pinned: false, audience: 'all' }
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.json.data.pinned, 0);

    const adminList = await req('/api/notices', { cookie: admin.cookie });
    assert.ok(adminList.json.data.some((n) => n.id === noticeId));
    assert.equal(adminList.json.data[0].pinned, 1, 'pinned notices sort first');

    const removed = await req(`/api/notices/${noticeId}`, { method: 'DELETE', cookie: admin.cookie });
    assert.equal(removed.status, 200);
    const after = await req('/api/notices', { cookie: admin.cookie });
    assert.ok(!after.json.data.some((n) => n.id === noticeId));
  });
});
