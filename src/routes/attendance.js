// Daily student attendance marking and absence alerts.
import { all, run, tx } from '../db.js';
import { HttpError, requireStr, oneOf, idParam } from '../http-utils.js';
import { todayAD, bsString, bsShort, dayOfWeekAD, isValidAD } from '../bs.js';
import {
  addRoute, requireRole, audit, loadClass, currentSchool, ATTENDANCE_STATUSES, WEEKDAYS_EN
} from '../app-core.js';

function isValidDateAD(s) {
  if (!isValidAD(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

addRoute('GET', '/api/attendance', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher');
  const classId = idParam(ctx.query.get('class_id'), 'class_id');
  const cls = loadClass(classId);
  const dateAd = ctx.query.get('date_ad') || todayAD();
  if (!isValidDateAD(dateAd)) throw new HttpError(400, 'Date must be a valid YYYY-MM-DD date');
  const students = all(
    "SELECT id, full_name, roll_no, iemis_uid FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no, full_name",
    cls.id
  );
  const marked = new Map(
    all(
      `SELECT a.student_id, a.status FROM attendance a JOIN students s ON s.id = a.student_id
       WHERE s.class_id = ? AND a.date_ad = ?`,
      cls.id, dateAd
    ).map((r) => [r.student_id, r.status])
  );
  const today = todayAD();
  return {
    class_info: { id: cls.id, name: cls.name, grade: cls.grade, section: cls.section, shift: cls.shift },
    date_ad: dateAd,
    date_bs: bsString(dateAd),
    date_bs_short: bsShort(dateAd),
    weekday: WEEKDAYS_EN[dayOfWeekAD(dateAd)],
    is_saturday: dayOfWeekAD(dateAd) === 6,
    is_today: dateAd === today,
    students: students.map((s) => ({
      student_id: s.id, full_name: s.full_name, roll_no: s.roll_no, iemis_uid: s.iemis_uid,
      status: marked.get(s.id) || null
    })),
    marked_count: students.filter((s) => marked.has(s.id)).length,
    total: students.length
  };
});

addRoute('POST', '/api/attendance', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher');
  const b = ctx.body;
  const classId = idParam(b.class_id, 'class_id');
  const cls = loadClass(classId);
  const dateAd = requireStr(b.date_ad, 'Date', { max: 10 });
  if (!isValidDateAD(dateAd)) throw new HttpError(400, 'Date must be a valid YYYY-MM-DD date');
  const today = todayAD();
  if (dateAd > today) throw new HttpError(400, 'Attendance cannot be marked for a future date');
  if (!Array.isArray(b.records) || b.records.length === 0) {
    throw new HttpError(400, 'At least one attendance record is required');
  }
  if (b.records.length > 300) throw new HttpError(400, 'Too many attendance records in one request');
  const students = all(
    "SELECT id, full_name, guardian_phone FROM students WHERE class_id = ? AND status = 'active'",
    cls.id
  );
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const seen = new Set();
  const clean = b.records.map((rec, i) => {
    if (!rec || typeof rec !== 'object') throw new HttpError(400, `Record ${i + 1} is invalid`);
    const sid = idParam(rec.student_id, `records[${i}].student_id`);
    if (!studentMap.has(sid)) throw new HttpError(400, 'One or more students do not belong to the selected class');
    if (seen.has(sid)) throw new HttpError(400, 'A student appears more than once in the attendance records');
    seen.add(sid);
    const status = oneOf(rec.status, `records[${i}].status`, ATTENDANCE_STATUSES);
    return { student_id: sid, status };
  });

  const { saved, alerts } = tx(() => {
    const existing = new Map(
      all('SELECT student_id, status FROM attendance WHERE date_ad = ?', dateAd)
        .map((r) => [r.student_id, r.status])
    );
    let savedCount = 0;
    let alertCount = 0;
    for (const rec of clean) {
      run(
        `INSERT INTO attendance (student_id, date_ad, status, marked_by, created_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(student_id, date_ad) DO UPDATE SET
           status = excluded.status, marked_by = excluded.marked_by, created_at = datetime('now')`,
        rec.student_id, dateAd, rec.status, ctx.user.id
      );
      savedCount += 1;
      if (rec.status === 'absent' && existing.get(rec.student_id) !== 'absent') {
        const st = studentMap.get(rec.student_id);
        if (st.guardian_phone) {
          const body = `Absence alert: ${st.full_name} was marked absent on ${bsShort(dateAd)} BS (${dateAd}) in ${cls.name}. Please contact the school if this was unexpected. – ${currentSchool().name}`;
          run(
            `INSERT INTO messages (student_id, channel, recipient, body, status, created_by)
             VALUES (?, 'sms', ?, ?, 'sent', ?)`,
            st.id, st.guardian_phone, body, ctx.user.id
          );
          alertCount += 1;
        }
      }
    }
    return { saved: savedCount, alerts: alertCount };
  });

  audit(
    ctx.user, 'attendance.mark', 'class', cls.id,
    `${cls.name} on ${dateAd}: ${saved} records saved, ${alerts} absence alert(s) queued`
  );
  return {
    ok: true, saved, absence_alerts: alerts,
    date_ad: dateAd, date_bs: bsShort(dateAd)
  };
});
