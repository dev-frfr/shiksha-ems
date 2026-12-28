// Staff directory, records and staff attendance.
import { all, get, run, tx } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, oneOf, idParam
} from '../http-utils.js';
import { todayAD, bsShort, bsString, dayOfWeekAD, isValidAD, isValidBS } from '../bs.js';
import {
  addRoute, requireRole, audit, loadStaff, respond,
  DEPARTMENTS, STAFF_STATUSES, ATTENDANCE_STATUSES, WEEKDAYS_EN
} from '../app-core.js';

function isValidDateAD(s) {
  if (!isValidAD(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

addRoute('GET', '/api/staff', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  const params = [];
  const where = ['1 = 1'];
  const q = (ctx.query.get('q') || '').trim();
  if (q) {
    const like = `%${q.slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    where.push("(st.full_name LIKE ? ESCAPE '\\' OR st.full_name_np LIKE ? ESCAPE '\\' OR st.employee_code LIKE ? ESCAPE '\\' OR st.role_title LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  const department = ctx.query.get('department');
  if (department) {
    oneOf(department, 'department', DEPARTMENTS);
    where.push('st.department = ?');
    params.push(department);
  }
  const status = ctx.query.get('status');
  if (status) {
    oneOf(status, 'status', STAFF_STATUSES);
    where.push('st.status = ?');
    params.push(status);
  }
  const data = all(
    `SELECT st.*, u.id AS user_id, u.role AS user_role, u.email AS user_email,
            (SELECT group_concat(c.name, ', ') FROM classes c WHERE c.class_teacher_id = st.id) AS class_teacher_of
     FROM staff st LEFT JOIN users u ON u.staff_id = st.id
     WHERE ${where.join(' AND ')}
     ORDER BY st.id`,
    ...params
  );
  return { data, total: data.length };
});

function parseStaffPayload(b, existing = null) {
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const employeeCode = requireStr(raw('employee_code', existing?.employee_code), 'Employee code', { max: 20 });
  const fullName = requireStr(raw('full_name', existing?.full_name), 'Full name', { max: 120 });
  const fullNameNp = optionalStr(raw('full_name_np', existing?.full_name_np), 'Nepali name', { max: 120 });
  const roleTitle = requireStr(raw('role_title', existing?.role_title), 'Role / title', { max: 80 });
  const department = oneOf(raw('department', existing?.department), 'Department', DEPARTMENTS);
  const phone = optionalStr(raw('phone', existing?.phone), 'Phone', { max: 20 });
  const email = optionalStr(raw('email', existing?.email), 'Email', { max: 120 });
  const qualification = optionalStr(raw('qualification', existing?.qualification), 'Qualification', { max: 120 });
  const joinedBs = optionalStr(raw('joined_bs', existing?.joined_bs), 'Joined date (BS)', { max: 10 });
  if (joinedBs && !isValidBS(joinedBs)) {
    throw new HttpError(400, 'Joined date (BS) must be a real BS date written like 2075-04-15');
  }
  const salaryRaw = raw('monthly_salary', existing?.monthly_salary ?? 0);
  const salary = numberIn(
    salaryRaw === '' || salaryRaw === null ? 0 : salaryRaw,
    'Monthly salary', { min: 0, max: 10_000_000 }
  );
  const status = oneOf(raw('status', existing?.status ?? 'active'), 'Status', STAFF_STATUSES);
  const dup = existing
    ? get('SELECT id FROM staff WHERE employee_code = ? AND id != ?', employeeCode, existing.id)
    : get('SELECT id FROM staff WHERE employee_code = ?', employeeCode);
  if (dup) throw new HttpError(409, 'That employee code is already in use');
  return {
    employeeCode, fullName, fullNameNp, roleTitle, department, phone, email,
    qualification, joinedBs, salary: Math.round(salary * 100) / 100, status
  };
}

addRoute('POST', '/api/staff', async (ctx) => {
  requireRole(ctx, 'admin');
  const p = parseStaffPayload(ctx.body);
  const res = run(
    `INSERT INTO staff (employee_code, full_name, full_name_np, role_title, department, phone, email,
       qualification, joined_bs, monthly_salary, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.employeeCode, p.fullName, p.fullNameNp, p.roleTitle, p.department, p.phone, p.email,
    p.qualification, p.joinedBs, p.salary, p.status
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'staff.create', 'staff', id, `Added ${p.fullName} (${p.employeeCode}) as ${p.roleTitle}`);
  return respond(201, { data: loadStaff(id) });
});

addRoute('PATCH', '/api/staff/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = loadStaff(idParam(ctx.params.id));
  const p = parseStaffPayload(ctx.body, existing);
  run(
    `UPDATE staff SET employee_code = ?, full_name = ?, full_name_np = ?, role_title = ?,
       department = ?, phone = ?, email = ?, qualification = ?, joined_bs = ?, monthly_salary = ?,
       status = ? WHERE id = ?`,
    p.employeeCode, p.fullName, p.fullNameNp, p.roleTitle, p.department, p.phone, p.email,
    p.qualification, p.joinedBs, p.salary, p.status, existing.id
  );
  audit(ctx.user, 'staff.update', 'staff', existing.id, `Updated ${p.fullName} (${p.employeeCode})`);
  return { data: loadStaff(existing.id) };
});

// ---------- staff attendance ----------
addRoute('GET', '/api/staff-attendance', async (ctx) => {
  requireRole(ctx, 'admin');
  const dateAd = ctx.query.get('date_ad') || todayAD();
  if (!isValidDateAD(dateAd)) throw new HttpError(400, 'Date must be a valid YYYY-MM-DD date');
  const staff = all(
    "SELECT id, employee_code, full_name, role_title, department FROM staff WHERE status != 'inactive' ORDER BY id"
  );
  const marked = new Map(
    all('SELECT staff_id, status FROM staff_attendance WHERE date_ad = ?', dateAd)
      .map((r) => [r.staff_id, r.status])
  );
  const today = todayAD();
  return {
    date_ad: dateAd,
    date_bs: bsString(dateAd),
    date_bs_short: bsShort(dateAd),
    weekday: WEEKDAYS_EN[dayOfWeekAD(dateAd)],
    is_saturday: dayOfWeekAD(dateAd) === 6,
    is_today: dateAd === today,
    staff: staff.map((s) => ({
      staff_id: s.id, employee_code: s.employee_code, full_name: s.full_name,
      role_title: s.role_title, department: s.department, status: marked.get(s.id) || null
    })),
    marked_count: staff.filter((s) => marked.has(s.id)).length,
    total: staff.length
  };
});

addRoute('POST', '/api/staff-attendance', async (ctx) => {
  requireRole(ctx, 'admin');
  const b = ctx.body;
  const dateAd = requireStr(b.date_ad, 'Date', { max: 10 });
  if (!isValidDateAD(dateAd)) throw new HttpError(400, 'Date must be a valid YYYY-MM-DD date');
  if (dateAd > todayAD()) throw new HttpError(400, 'Attendance cannot be marked for a future date');
  if (!Array.isArray(b.records) || b.records.length === 0) {
    throw new HttpError(400, 'At least one attendance record is required');
  }
  if (b.records.length > 500) throw new HttpError(400, 'Too many attendance records in one request');
  const staffRows = all("SELECT id FROM staff WHERE status != 'inactive'");
  const staffIds = new Set(staffRows.map((s) => s.id));
  const seen = new Set();
  const clean = b.records.map((rec, i) => {
    if (!rec || typeof rec !== 'object') throw new HttpError(400, `Record ${i + 1} is invalid`);
    const sid = idParam(rec.staff_id, `records[${i}].staff_id`);
    if (!staffIds.has(sid)) throw new HttpError(400, 'One or more staff members are invalid or inactive');
    if (seen.has(sid)) throw new HttpError(400, 'A staff member appears more than once in the records');
    seen.add(sid);
    const status = oneOf(rec.status, `records[${i}].status`, ATTENDANCE_STATUSES);
    return { staff_id: sid, status };
  });
  tx(() => {
    for (const rec of clean) {
      run(
        `INSERT INTO staff_attendance (staff_id, date_ad, status, marked_by, created_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(staff_id, date_ad) DO UPDATE SET
           status = excluded.status, marked_by = excluded.marked_by, created_at = datetime('now')`,
        rec.staff_id, dateAd, rec.status, ctx.user.id
      );
    }
  });
  audit(ctx.user, 'staff_attendance.mark', 'staff', null, `Staff attendance on ${dateAd}: ${clean.length} records saved`);
  return { ok: true, saved: clean.length, date_ad: dateAd, date_bs: bsShort(dateAd) };
});
