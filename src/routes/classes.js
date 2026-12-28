// Classes and subjects for the single school.
import { all, get, run } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, oneOf, idParam
} from '../http-utils.js';
import { addRoute, requireRole, audit, loadClass, loadStaff, respond } from '../app-core.js';

const SHIFTS = ['morning', 'day'];

addRoute('GET', '/api/classes', async () => {
  const data = all(
    `SELECT c.id, c.name, c.grade, c.section, c.shift, c.room, c.capacity, c.class_teacher_id,
            st.full_name AS class_teacher_name,
            (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS students
     FROM classes c LEFT JOIN staff st ON st.id = c.class_teacher_id
     ORDER BY c.grade, c.section, c.id`
  );
  return { data };
});

function parseClassPayload(b, existing = null) {
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const name = requireStr(raw('name', existing?.name), 'Class name', { max: 60 });
  const grade = numberIn(raw('grade', existing?.grade), 'Grade', { min: 1, max: 12, integer: true });
  const section = optionalStr(raw('section', existing?.section), 'Section', { max: 8 }) || 'A';
  const shift = oneOf(raw('shift', existing?.shift), 'Shift', SHIFTS);
  const room = optionalStr(raw('room', existing?.room), 'Room', { max: 40 });
  const capacity = numberIn(raw('capacity', existing?.capacity ?? 40), 'Capacity', { min: 1, max: 200, integer: true });
  const teacherRaw = raw('class_teacher_id', existing?.class_teacher_id);
  let classTeacherId = null;
  if (teacherRaw !== undefined && teacherRaw !== null && teacherRaw !== '') {
    classTeacherId = idParam(teacherRaw, 'class_teacher_id');
    loadStaff(classTeacherId);
  }
  const dup = existing
    ? get('SELECT id FROM classes WHERE name = ? AND id != ?', name, existing.id)
    : get('SELECT id FROM classes WHERE name = ?', name);
  if (dup) throw new HttpError(409, 'A class with this name already exists');
  return { name, grade, section, shift, room, capacity, classTeacherId };
}

addRoute('POST', '/api/classes', async (ctx) => {
  requireRole(ctx, 'admin');
  const p = parseClassPayload(ctx.body);
  const res = run(
    `INSERT INTO classes (name, grade, section, shift, room, capacity, class_teacher_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    p.name, p.grade, p.section, p.shift, p.room, p.capacity, p.classTeacherId
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'class.create', 'class', id, `Created ${p.name} (Grade ${p.grade} ${p.section})`);
  return respond(201, { data: loadClass(id) });
});

addRoute('PATCH', '/api/classes/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = loadClass(idParam(ctx.params.id));
  const p = parseClassPayload(ctx.body, existing);
  run(
    `UPDATE classes SET name = ?, grade = ?, section = ?, shift = ?, room = ?, capacity = ?,
            class_teacher_id = ? WHERE id = ?`,
    p.name, p.grade, p.section, p.shift, p.room, p.capacity, p.classTeacherId, existing.id
  );
  audit(ctx.user, 'class.update', 'class', existing.id, `Updated ${p.name}`);
  return { data: loadClass(existing.id) };
});

// ---------- subjects ----------
addRoute('GET', '/api/subjects', async (ctx) => {
  const gradeRaw = ctx.query.get('grade');
  if (gradeRaw !== null && gradeRaw !== '') {
    const grade = numberIn(gradeRaw, 'grade', { min: 1, max: 12, integer: true });
    return {
      data: all('SELECT * FROM subjects WHERE grade = ? OR grade IS NULL ORDER BY id', grade)
    };
  }
  return { data: all('SELECT * FROM subjects ORDER BY COALESCE(grade, 0), id') };
});

function parseSubjectPayload(b) {
  const name = requireStr(b.name, 'Subject name', { max: 80 });
  const code = requireStr(b.code, 'Subject code', { max: 10 }).toUpperCase();
  if (!/^[A-Z0-9_-]{2,10}$/.test(code)) {
    throw new HttpError(400, 'Subject code must be 2–10 letters or digits');
  }
  const gradeRaw = b.grade;
  const grade = gradeRaw === undefined || gradeRaw === null || gradeRaw === ''
    ? null
    : numberIn(gradeRaw, 'Grade', { min: 1, max: 12, integer: true });
  const fullMarks = numberIn(b.full_marks ?? 100, 'Full marks', { min: 1, max: 500, integer: true });
  const internalMax = numberIn(b.internal_max ?? 25, 'Internal max', { min: 0, max: fullMarks, integer: true });
  const externalMax = numberIn(b.external_max ?? 75, 'External max', { min: 0, max: fullMarks, integer: true });
  if (internalMax + externalMax !== fullMarks) {
    throw new HttpError(400, 'Internal and external marks must add up to the full marks');
  }
  const passMarks = numberIn(b.pass_marks ?? 35, 'Pass marks', { min: 0, max: fullMarks, integer: true });
  const creditHours = numberIn(b.credit_hours ?? 3, 'Credit hours', { min: 0.5, max: 10 });
  const dup = get(
    'SELECT id FROM subjects WHERE code = ? AND COALESCE(grade, -1) = COALESCE(?, -1)',
    code, grade
  );
  if (dup) throw new HttpError(409, 'That subject code is already used for this grade');
  return { name, code, grade, fullMarks, internalMax, externalMax, passMarks, creditHours };
}

addRoute('POST', '/api/subjects', async (ctx) => {
  requireRole(ctx, 'admin');
  const p = parseSubjectPayload(ctx.body);
  const res = run(
    `INSERT INTO subjects (name, code, grade, full_marks, internal_max, external_max, pass_marks, credit_hours)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    p.name, p.code, p.grade, p.fullMarks, p.internalMax, p.externalMax, p.passMarks, p.creditHours
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'subject.create', 'subject', id, `Created ${p.name} (${p.code}${p.grade ? `, Grade ${p.grade}` : ''})`);
  return respond(201, { data: get('SELECT * FROM subjects WHERE id = ?', id) });
});
