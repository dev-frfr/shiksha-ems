// Weekly class timetable grid.
import { all, get, run } from '../db.js';
import {
  HttpError, optionalStr, numberIn, idParam
} from '../http-utils.js';
import {
  addRoute, requireRole, audit, loadClass, loadSubject, loadStaff, respond
} from '../app-core.js';

export const PERIODS = [
  { period_no: 1, start_time: '10:00', end_time: '10:45' },
  { period_no: 2, start_time: '10:45', end_time: '11:30' },
  { period_no: 3, start_time: '11:30', end_time: '12:15' },
  { period_no: 4, start_time: '12:45', end_time: '13:30' },
  { period_no: 5, start_time: '13:30', end_time: '14:15' },
  { period_no: 6, start_time: '14:15', end_time: '15:00' }
];
const PERIOD_MAP = new Map(PERIODS.map((p) => [p.period_no, p]));

function listSlots(classId) {
  return all(
    `SELECT t.id, t.class_id, t.day_of_week, t.period_no, t.start_time, t.end_time,
            t.subject_id, t.teacher_id, t.room, sub.name AS subject_name, sub.code AS subject_code,
            st.full_name AS teacher_name
     FROM timetable_slots t
     JOIN subjects sub ON sub.id = t.subject_id
     LEFT JOIN staff st ON st.id = t.teacher_id
     WHERE t.class_id = ?
     ORDER BY t.day_of_week, t.period_no`,
    classId
  );
}

addRoute('GET', '/api/timetable', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant', 'parent');
  let classId;
  if (ctx.user.role === 'parent') {
    if (!ctx.user.student_id) throw new HttpError(404, 'No child is linked to this account');
    const child = get(
      `SELECT s.class_id, c.id AS cid FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`,
      ctx.user.student_id
    );
    if (!child || !child.cid) throw new HttpError(404, 'Your child is not assigned to a class yet');
    classId = child.cid;
  } else {
    classId = idParam(ctx.query.get('class_id'), 'class_id');
  }
  const cls = loadClass(classId);
  const subjects = all(
    'SELECT id, name, code, grade, credit_hours FROM subjects WHERE grade = ? OR grade IS NULL ORDER BY id',
    cls.grade
  );
  return {
    class_id: cls.id,
    class_info: {
      id: cls.id, name: cls.name, grade: cls.grade, section: cls.section,
      shift: cls.shift, room: cls.room
    },
    slots: listSlots(cls.id),
    subjects,
    periods: PERIODS
  };
});

addRoute('POST', '/api/timetable', async (ctx) => {
  requireRole(ctx, 'admin');
  const b = ctx.body;
  const cls = loadClass(idParam(b.class_id, 'class_id'));
  const dayOfWeek = numberIn(b.day_of_week, 'Day of week', { min: 0, max: 5, integer: true });
  const periodNo = numberIn(b.period_no, 'Period', { min: 1, max: 6, integer: true });
  const subject = loadSubject(idParam(b.subject_id, 'subject_id'));
  if (subject.grade !== null && subject.grade !== cls.grade) {
    throw new HttpError(400, `“${subject.name}” is not a subject for ${cls.name}`);
  }
  let teacherId = null;
  if (b.teacher_id !== undefined && b.teacher_id !== null && b.teacher_id !== '') {
    teacherId = idParam(b.teacher_id, 'teacher_id');
    loadStaff(teacherId);
  }
  const room = optionalStr(b.room, 'Room', { max: 40 }) || cls.room || null;
  const period = PERIOD_MAP.get(periodNo);
  const existing = get(
    'SELECT * FROM timetable_slots WHERE class_id = ? AND day_of_week = ? AND period_no = ?',
    cls.id, dayOfWeek, periodNo
  );
  if (existing) {
    run(
      `UPDATE timetable_slots
       SET subject_id = ?, teacher_id = ?, room = ?, start_time = ?, end_time = ?
       WHERE id = ?`,
      subject.id, teacherId, room, period.start_time, period.end_time, existing.id
    );
    audit(ctx.user, 'timetable.update', 'timetable_slot', existing.id,
      `${cls.name}: day ${dayOfWeek}, period ${periodNo} → ${subject.name}`);
    return { data: listSlots(cls.id).find((s) => s.id === existing.id) };
  }
  const res = run(
    `INSERT INTO timetable_slots (class_id, day_of_week, period_no, start_time, end_time, subject_id,
       teacher_id, room)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    cls.id, dayOfWeek, periodNo, period.start_time, period.end_time, subject.id, teacherId, room
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'timetable.create', 'timetable_slot', id,
    `${cls.name}: day ${dayOfWeek}, period ${periodNo} → ${subject.name}`);
  return respond(201, { data: listSlots(cls.id).find((s) => s.id === id) });
});

addRoute('DELETE', '/api/timetable/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const id = idParam(ctx.params.id);
  const slot = get(
    `SELECT t.*, c.name AS class_name, s.name AS subject_name
     FROM timetable_slots t JOIN classes c ON c.id = t.class_id
     JOIN subjects s ON s.id = t.subject_id WHERE t.id = ?`,
    id
  );
  if (!slot) throw new HttpError(404, 'Timetable slot not found');
  run('DELETE FROM timetable_slots WHERE id = ?', id);
  audit(ctx.user, 'timetable.delete', 'timetable_slot', id,
    `Removed ${slot.subject_name} from ${slot.class_name} (day ${slot.day_of_week}, period ${slot.period_no})`);
  return { ok: true };
});
