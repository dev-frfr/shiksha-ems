// Homework assignments per class and subject.
import { get, run } from '../db.js';
import {
  HttpError, requireStr, optionalStr, oneOf, idParam
} from '../http-utils.js';
import { todayAD, bsShort, isValidBS } from '../bs.js';
import { addRoute, requireRole, audit, loadClass, loadSubject, respond } from '../app-core.js';
import { listHomework } from '../dashboard.js';

function loadHomework(id) {
  const row = get('SELECT * FROM homework WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Homework not found');
  return row;
}

function homeworkById(id) {
  return listHomework({ limit: 1000 }).find((hw) => hw.id === id) || null;
}

addRoute('GET', '/api/homework', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant', 'parent');
  const filters = { limit: 200 };
  if (ctx.user.role === 'parent') {
    if (!ctx.user.student_id) return { data: [] };
    const child = get('SELECT class_id FROM students WHERE id = ?', ctx.user.student_id);
    if (!child || !child.class_id) return { data: [] };
    filters.classId = child.class_id;
  } else if (ctx.query.get('class_id')) {
    const cls = loadClass(idParam(ctx.query.get('class_id'), 'class_id'));
    filters.classId = cls.id;
  }
  const status = ctx.query.get('status');
  if (status && status !== 'all') {
    oneOf(status, 'status', ['open', 'closed']);
    filters.status = status;
  }
  return { data: listHomework(filters) };
});

addRoute('POST', '/api/homework', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher');
  const b = ctx.body;
  const cls = loadClass(idParam(b.class_id, 'class_id'));
  const subject = loadSubject(idParam(b.subject_id, 'subject_id'));
  if (subject.grade !== null && subject.grade !== cls.grade) {
    throw new HttpError(400, `“${subject.name}” is not a subject for ${cls.name}`);
  }
  const title = requireStr(b.title, 'Homework title', { max: 140 });
  const description = requireStr(b.description, 'Description', { max: 1500 });
  const todayBs = bsShort(todayAD());
  const assignedDateBs = optionalStr(b.assigned_date_bs, 'Assigned date (BS)', { max: 10 }) || todayBs;
  if (!isValidBS(assignedDateBs)) {
    throw new HttpError(400, 'Assigned date (BS) must be a real BS date written like 2083-09-12');
  }
  const dueDateBs = requireStr(b.due_date_bs, 'Due date (BS)', { max: 10 });
  if (!isValidBS(dueDateBs)) {
    throw new HttpError(400, 'Due date (BS) must be a real BS date written like 2083-09-18');
  }
  if (dueDateBs < assignedDateBs) {
    throw new HttpError(400, 'Due date cannot be before the assigned date');
  }
  const teacherId = ctx.user.staff_id || null;
  if (teacherId) {
    const staff = get('SELECT id FROM staff WHERE id = ?', teacherId);
    if (!staff) throw new HttpError(400, 'Your account is not linked to a staff record');
  }
  const res = run(
    `INSERT INTO homework (class_id, subject_id, teacher_id, title, description, assigned_date_bs,
       due_date_bs, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`,
    cls.id, subject.id, teacherId, title, description, assignedDateBs, dueDateBs
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'homework.create', 'homework', id, `${cls.name} – ${subject.name}: “${title}”, due ${dueDateBs} BS`);
  return respond(201, { data: homeworkById(id) });
});

addRoute('PATCH', '/api/homework/:id/close', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher');
  const existing = loadHomework(idParam(ctx.params.id));
  if (existing.status === 'closed') throw new HttpError(409, 'This homework is already closed');
  run("UPDATE homework SET status = 'closed' WHERE id = ?", existing.id);
  audit(ctx.user, 'homework.close', 'homework', existing.id, `Closed homework “${existing.title}”`);
  return { ok: true, data: homeworkById(existing.id) };
});
