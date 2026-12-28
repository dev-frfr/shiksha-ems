// Shared API plumbing for the single-school Shiksha EMS server.
import { all, get, run } from './db.js';
import { HttpError } from './http-utils.js';

export const PAYMENT_METHODS = ['cash', 'esewa', 'khalti', 'fonepay', 'bank'];
export const ATTENDANCE_STATUSES = ['present', 'late', 'absent', 'leave'];
export const CHANNELS = ['sms', 'whatsapp', 'push'];
export const GENDERS = ['male', 'female', 'other'];
export const STUDENT_STATUSES = ['active', 'transferred', 'graduated', 'dropped'];
export const FEE_CATEGORIES = ['tuition', 'exam', 'lab', 'transport', 'library', 'other'];
export const FEE_FREQUENCIES = ['monthly', 'term', 'annual', 'one_time'];
export const EXPENSE_CATEGORIES = ['salary', 'utilities', 'maintenance', 'supplies', 'events', 'transport', 'other'];
export const DEPARTMENTS = ['teaching', 'administration', 'accounts', 'library', 'transport', 'support'];
export const STAFF_STATUSES = ['active', 'on_leave', 'inactive'];
export const NOTICE_CATEGORIES = ['general', 'exam', 'holiday', 'event', 'ptm'];
export const NOTICE_AUDIENCES = ['all', 'staff', 'students_parents'];
export const HOMEWORK_STATUSES = ['open', 'closed'];
export const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const LIBRARY_FINE_PER_DAY = 5;

// ---------- route registry ----------
export const routes = [];

export function addRoute(method, pattern, handler, opts = {}) {
  const keys = [];
  const regex = new RegExp(
    '^' + pattern.replace(/:([A-Za-z]+)/g, (_, key) => { keys.push(key); return '([^/]+)'; }) + '$'
  );
  routes.push({ method, regex, keys, handler, public: Boolean(opts.public) });
}

export function respond(status, body) {
  return { __status: status, body };
}

// ---------- auth / context helpers ----------
export function requireRole(ctx, ...roles) {
  if (!roles.includes(ctx.user.role)) {
    throw new HttpError(403, 'You do not have permission to perform this action');
  }
  return ctx.user;
}

export function audit(user, action, entity, entityId, detail) {
  run(
    'INSERT INTO audit_logs (user_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)',
    user?.id ?? null, action, entity ?? null, entityId ?? null, detail ?? null
  );
}

export function currentSchool() {
  const school = get('SELECT * FROM school_settings WHERE id = 1');
  if (!school) throw new HttpError(500, 'School settings are not configured. Run npm run seed.');
  return school;
}

export function hydrateUser(row) {
  if (!row) return null;
  return {
    id: row.id, name: row.name, email: row.email, phone: row.phone, role: row.role,
    staff_id: row.staff_id ?? null, student_id: row.student_id ?? null,
    school: currentSchool(), token: row.token
  };
}

export function publicUser(user) {
  if (!user) return null;
  const { token, ...rest } = user;
  return rest;
}

export function loadStudentForUser(user, id) {
  const student = get(
    `SELECT s.*, c.name AS class_name, c.grade AS class_grade, c.section AS class_section,
            c.shift AS class_shift, c.room AS class_room, tr.route_name AS transport_route_name
     FROM students s
     LEFT JOIN classes c ON c.id = s.class_id
     LEFT JOIN transport_routes tr ON tr.id = s.transport_route_id
     WHERE s.id = ?`,
    id
  );
  if (!student) throw new HttpError(404, 'Student not found');
  if (user.role === 'parent' && student.id !== user.student_id) {
    throw new HttpError(403, 'You can only view your own child’s records');
  }
  if (user.role === 'student' && student.id !== user.student_id) {
    throw new HttpError(403, 'You can only view your own records');
  }
  return student;
}

export function loadClass(classId) {
  const cls = get('SELECT * FROM classes WHERE id = ?', classId);
  if (!cls) throw new HttpError(404, 'Class not found');
  return cls;
}

export function loadStaff(staffId) {
  const staff = get('SELECT * FROM staff WHERE id = ?', staffId);
  if (!staff) throw new HttpError(404, 'Staff member not found');
  return staff;
}

export function loadSubject(subjectId) {
  const subject = get('SELECT * FROM subjects WHERE id = ?', subjectId);
  if (!subject) throw new HttpError(404, 'Subject not found');
  return subject;
}

export function schoolPublic(school = currentSchool()) {
  return {
    id: school.id, code: school.code, name: school.name, name_np: school.name_np,
    motto: school.motto, type: school.type, address: school.address, ward: school.ward,
    palika: school.palika, district: school.district, province: school.province,
    phone: school.phone, email: school.email, website: school.website,
    principal_name: school.principal_name, established_bs: school.established_bs,
    academic_year_bs: school.academic_year_bs, ay_start_ad: school.ay_start_ad,
    ay_end_ad: school.ay_end_ad, attendance_threshold: school.attendance_threshold
  };
}

/** Recompute available_copies for a book from active loans (defensive helper). */
export function syncBookAvailability(bookId) {
  run(
    `UPDATE library_books
     SET available_copies = MAX(0, total_copies - (
       SELECT COUNT(*) FROM library_loans WHERE book_id = library_books.id AND status = 'borrowed'
     ))
     WHERE id = ?`,
    bookId
  );
  return get('SELECT * FROM library_books WHERE id = ?', bookId);
}

/** Students taught by a teacher (used to scope homework/timetable if needed). */
export function activeStudentCount() {
  return Number(get("SELECT COUNT(*) AS c FROM students WHERE status = 'active'").c || 0);
}

export function allClasses() {
  return all('SELECT * FROM classes ORDER BY grade, section, id');
}
