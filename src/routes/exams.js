// Examinations and subject marks.
import { all, get, run, tx } from '../db.js';
import { HttpError, requireStr, optionalStr, numberIn, idParam } from '../http-utils.js';
import { isValidBS } from '../bs.js';
import { round2, summariseReport } from '../grades.js';
import { listExams } from '../dashboard.js';
import {
  addRoute, requireRole, audit, loadClass, respond
} from '../app-core.js';

function loadExam(examId) {
  const exam = get('SELECT * FROM exams WHERE id = ?', examId);
  if (!exam) throw new HttpError(404, 'Exam not found');
  return exam;
}

function subjectsForGrade(grade) {
  return all('SELECT * FROM subjects WHERE grade = ? OR grade IS NULL ORDER BY id', grade);
}

addRoute('GET', '/api/exams', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'parent');
  return { data: listExams() };
});

addRoute('POST', '/api/exams', async (ctx) => {
  requireRole(ctx, 'admin');
  const b = ctx.body;
  const name = requireStr(b.name, 'Exam name', { max: 120 });
  const term = optionalStr(b.term, 'Term', { max: 60 });
  const examDateBs = optionalStr(b.exam_date_bs, 'Exam date (BS)', { max: 10 });
  if (examDateBs && !isValidBS(examDateBs)) {
    throw new HttpError(400, 'Exam date (BS) must be a real BS date written like 2083-05-12');
  }
  const res = run(
    'INSERT INTO exams (name, term, exam_date_bs, published) VALUES (?, ?, ?, 1)',
    name, term, examDateBs
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'exam.create', 'exam', id, `${name}${examDateBs ? ` (${examDateBs} BS)` : ''}`);
  return respond(201, { data: loadExam(id) });
});

addRoute('GET', '/api/exams/:id/marks', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher');
  const exam = loadExam(idParam(ctx.params.id));
  const classId = idParam(ctx.query.get('class_id'), 'class_id');
  const cls = loadClass(classId);
  const subjects = subjectsForGrade(cls.grade).map((s) => ({
    id: s.id, name: s.name, code: s.code, full_marks: s.full_marks,
    internal_max: s.internal_max, external_max: s.external_max, credit_hours: s.credit_hours
  }));
  const students = all(
    "SELECT id, full_name, roll_no FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no, full_name",
    cls.id
  );
  const marks = all('SELECT student_id, subject_id, internal, external FROM marks WHERE exam_id = ?', exam.id);
  const markMap = new Map(marks.map((m) => [`${m.student_id}:${m.subject_id}`, m]));
  return {
    exam,
    class_info: { id: cls.id, name: cls.name, grade: cls.grade, section: cls.section },
    subjects,
    students: students.map((st) => {
      const subjectMarks = {};
      const rows = [];
      let any = false;
      for (const sub of subjects) {
        const m = markMap.get(`${st.id}:${sub.id}`);
        subjectMarks[sub.id] = m ? { internal: m.internal, external: m.external } : null;
        if (m) any = true;
        rows.push({
          subject_id: sub.id, name: sub.name, code: sub.code, full_marks: sub.full_marks,
          credit_hours: sub.credit_hours, internal: m?.internal || 0, external: m?.external || 0
        });
      }
      const summary = any ? summariseReport(rows) : null;
      return {
        id: st.id, full_name: st.full_name, roll_no: st.roll_no, marks: subjectMarks,
        summary: summary ? {
          gpa: summary.gpa, grade: summary.grade, result: summary.result,
          failed_subjects: summary.failed_subjects
        } : null
      };
    })
  };
});

addRoute('POST', '/api/exams/:id/marks', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher');
  const exam = loadExam(idParam(ctx.params.id));
  const b = ctx.body;
  const classId = idParam(b.class_id, 'class_id');
  const cls = loadClass(classId);
  if (!Array.isArray(b.records) || b.records.length === 0) {
    throw new HttpError(400, 'At least one mark record is required');
  }
  if (b.records.length > 5000) throw new HttpError(400, 'Too many mark records in one request');
  const subjects = subjectsForGrade(cls.grade);
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const students = all('SELECT id, full_name FROM students WHERE class_id = ?', cls.id);
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const seen = new Set();
  const clean = b.records.map((rec, i) => {
    if (!rec || typeof rec !== 'object') throw new HttpError(400, `Record ${i + 1} is invalid`);
    const sid = idParam(rec.student_id, `records[${i}].student_id`);
    const subId = idParam(rec.subject_id, `records[${i}].subject_id`);
    const student = studentMap.get(sid);
    if (!student) throw new HttpError(400, 'One or more students do not belong to the selected class');
    const subject = subjectMap.get(subId);
    if (!subject) throw new HttpError(400, 'One or more subjects do not belong to this class grade');
    const key = `${sid}:${subId}`;
    if (seen.has(key)) throw new HttpError(400, 'A student/subject pair appears more than once');
    seen.add(key);
    const internal = numberIn(rec.internal, `${subject.name} internal for ${student.full_name}`, { min: 0, max: subject.internal_max });
    const external = numberIn(rec.external, `${subject.name} external for ${student.full_name}`, { min: 0, max: subject.external_max });
    return { student_id: sid, subject_id: subId, internal: round2(internal), external: round2(external) };
  });

  tx(() => {
    for (const rec of clean) {
      run(
        `INSERT INTO marks (exam_id, student_id, subject_id, internal, external, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(exam_id, student_id, subject_id) DO UPDATE SET
           internal = excluded.internal, external = excluded.external, updated_at = datetime('now')`,
        exam.id, rec.student_id, rec.subject_id, rec.internal, rec.external
      );
    }
  });
  audit(ctx.user, 'marks.save', 'exam', exam.id, `${cls.name} – ${clean.length} subject marks saved for “${exam.name}”`);
  return { ok: true, saved: clean.length };
});
