// Student admissions, directory, profile and report card.
import { all, get, run } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, oneOf, idParam
} from '../http-utils.js';
import {
  todayAD, bsString, bsShort, adToBs, isValidAD, isValidBS, bsDateStrToAd
} from '../bs.js';
import {
  attendanceSummaryForStudent, recentAttendanceForStudent, listInvoices, summariseInvoices,
  listExams, buildReport
} from '../dashboard.js';
import {
  addRoute, requireRole, audit, loadStudentForUser, loadClass,
  GENDERS, STUDENT_STATUSES, respond, currentSchool
} from '../app-core.js';

function isValidDateAD(s) {
  if (!isValidAD(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function nextAdmissionNo(admissionBs) {
  const school = currentSchool();
  const year = admissionBs ? admissionBs.slice(0, 4) : String(adToBs(todayAD()).y);
  const prefix = `${school.code}-${year}-`;
  const rows = all('SELECT admission_no FROM students WHERE admission_no LIKE ?', `${prefix}%`);
  let max = 0;
  for (const r of rows) {
    const tail = String(r.admission_no).slice(prefix.length);
    const parsed = parseInt(tail, 10);
    if (Number.isFinite(parsed) && parsed > max) max = parsed;
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

addRoute('GET', '/api/students', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'parent');
  if (ctx.user.role === 'parent') {
    if (!ctx.user.student_id) return { data: [], total: 0 };
    const student = loadStudentForUser(ctx.user, ctx.user.student_id);
    return {
      data: [{ ...student, dob_bs: student.dob_ad ? bsString(student.dob_ad) : null }],
      total: 1
    };
  }
  const params = [];
  const where = ['1 = 1'];
  if (ctx.query.get('class_id')) {
    const cid = idParam(ctx.query.get('class_id'), 'class_id');
    loadClass(cid);
    where.push('s.class_id = ?');
    params.push(cid);
  }
  const q = (ctx.query.get('q') || '').trim();
  if (q) {
    const like = `%${q.slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    where.push("(s.full_name LIKE ? ESCAPE '\\' OR s.full_name_np LIKE ? ESCAPE '\\' OR s.iemis_uid LIKE ? ESCAPE '\\' OR s.admission_no LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  const status = ctx.query.get('status');
  if (status) {
    oneOf(status, 'status', STUDENT_STATUSES);
    where.push('s.status = ?');
    params.push(status);
  }
  const rows = all(
    `SELECT s.id, s.admission_no, s.iemis_uid, s.full_name, s.full_name_np, s.gender, s.dob_ad,
            s.class_id, s.roll_no, s.house, s.caste_ethnicity, s.mother_tongue, s.disability,
            s.guardian_name, s.guardian_relation, s.guardian_phone, s.address, s.admission_bs,
            s.scholarship_pct, s.transport_route_id, s.status, c.name AS class_name,
            c.grade AS class_grade, c.section AS class_section, tr.route_name AS transport_route_name
     FROM students s
     LEFT JOIN classes c ON c.id = s.class_id
     LEFT JOIN transport_routes tr ON tr.id = s.transport_route_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.grade, c.section, s.roll_no, s.full_name`,
    ...params
  );
  const data = rows.map((r) => ({ ...r, dob_bs: r.dob_ad ? bsString(r.dob_ad) : null }));
  return { data, total: data.length };
});

function parseStudentPayload(b, existing = null) {
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const fullName = requireStr(raw('full_name', existing?.full_name), 'Full name', { max: 120 });
  const fullNameNp = optionalStr(raw('full_name_np', existing?.full_name_np), 'Nepali name', { max: 120 });
  const gender = oneOf(raw('gender', existing?.gender), 'Gender', GENDERS);
  const classId = idParam(raw('class_id', existing?.class_id), 'class_id');
  const cls = loadClass(classId);

  let admissionBs = optionalStr(raw('admission_bs', existing?.admission_bs), 'Admission date (BS)', { max: 10 });
  if (admissionBs && !isValidBS(admissionBs)) {
    throw new HttpError(400, 'Admission date (BS) must be a real BS date written like 2083-01-15');
  }
  let admissionNo = optionalStr(raw('admission_no', existing?.admission_no), 'Admission number', { max: 40 });
  if (!admissionNo && !existing) {
    if (!admissionBs) admissionBs = bsShort(todayAD());
    admissionNo = nextAdmissionNo(admissionBs);
  }
  if (admissionNo) {
    const dup = existing
      ? get('SELECT id FROM students WHERE admission_no = ? AND id != ?', admissionNo, existing.id)
      : get('SELECT id FROM students WHERE admission_no = ?', admissionNo);
    if (dup) throw new HttpError(409, 'That admission number is already assigned to another student');
  }

  const iemisUid = optionalStr(raw('iemis_uid', existing?.iemis_uid), 'IEMIS unique ID', { max: 40 });
  if (iemisUid) {
    const dup = existing
      ? get('SELECT id FROM students WHERE iemis_uid = ? AND id != ?', iemisUid, existing.id)
      : get('SELECT id FROM students WHERE iemis_uid = ?', iemisUid);
    if (dup) throw new HttpError(409, 'That IEMIS unique ID is already assigned to another student');
  }

  let dobAd = existing ? existing.dob_ad : null;
  if ('dob_ad' in b || 'dob_bs' in b) {
    dobAd = optionalStr(b.dob_ad, 'Date of birth', { max: 10 });
    const dobBs = optionalStr(b.dob_bs, 'Date of birth (BS)', { max: 10 });
    if (dobBs) {
      const converted = bsDateStrToAd(dobBs);
      if (!converted) throw new HttpError(400, 'Date of birth (BS) must be a real date written like 2070-04-12');
      if (dobAd && dobAd !== converted) {
        throw new HttpError(400, 'Date of birth (AD) does not match Date of birth (BS)');
      }
      dobAd = converted;
    }
    if (dobAd) {
      if (!isValidDateAD(dobAd)) throw new HttpError(400, 'Date of birth must be a valid YYYY-MM-DD date');
      if (dobAd >= todayAD()) throw new HttpError(400, 'Date of birth must be in the past');
    }
  }

  const rawRoll = raw('roll_no', existing?.roll_no);
  const rollNo = rawRoll === undefined || rawRoll === null || rawRoll === ''
    ? null
    : numberIn(rawRoll, 'Roll number', { min: 1, max: 300, integer: true });
  const rawStatus = raw('status', existing?.status);
  const status = rawStatus === undefined || rawStatus === null || rawStatus === ''
    ? 'active'
    : oneOf(rawStatus, 'Status', STUDENT_STATUSES);
  const disability = optionalStr(raw('disability', existing?.disability), 'Disability', { max: 60 }) || 'none';
  const scholarshipPct = numberIn(
    raw('scholarship_pct', existing?.scholarship_pct ?? 0),
    'Scholarship', { min: 0, max: 100 }
  );
  const routeRaw = raw('transport_route_id', existing?.transport_route_id);
  let transportRouteId = null;
  if (routeRaw !== undefined && routeRaw !== null && routeRaw !== '') {
    transportRouteId = idParam(routeRaw, 'transport_route_id');
    const route = get('SELECT id FROM transport_routes WHERE id = ?', transportRouteId);
    if (!route) throw new HttpError(404, 'Transport route not found');
  }

  return {
    cls,
    admissionNo: admissionNo || null,
    iemisUid,
    fullName,
    fullNameNp,
    gender,
    dobAd,
    rollNo,
    house: optionalStr(raw('house', existing?.house), 'House', { max: 40 }) || null,
    casteEthnicity: optionalStr(raw('caste_ethnicity', existing?.caste_ethnicity), 'Caste/ethnicity', { max: 60 }) || null,
    motherTongue: optionalStr(raw('mother_tongue', existing?.mother_tongue), 'Mother tongue', { max: 60 }) || null,
    disability,
    guardianName: optionalStr(raw('guardian_name', existing?.guardian_name), 'Guardian name', { max: 120 }) || null,
    guardianRelation: optionalStr(raw('guardian_relation', existing?.guardian_relation), 'Guardian relation', { max: 40 }) || null,
    guardianPhone: optionalStr(raw('guardian_phone', existing?.guardian_phone), 'Guardian phone', { max: 20 }) || null,
    address: optionalStr(raw('address', existing?.address), 'Address', { max: 200 }) || null,
    bloodGroup: optionalStr(raw('blood_group', existing?.blood_group), 'Blood group', { max: 8 }) || null,
    medicalNotes: optionalStr(raw('medical_notes', existing?.medical_notes), 'Medical notes', { max: 400 }) || null,
    admissionBs,
    scholarshipPct,
    transportRouteId,
    status
  };
}

function studentDetailRow(id) {
  const row = get(
    `SELECT s.*, c.name AS class_name, c.grade AS class_grade, c.section AS class_section,
            tr.route_name AS transport_route_name
     FROM students s LEFT JOIN classes c ON c.id = s.class_id
     LEFT JOIN transport_routes tr ON tr.id = s.transport_route_id
     WHERE s.id = ?`,
    id
  );
  return {
    ...row,
    dob_bs: row.dob_ad ? bsString(row.dob_ad) : null,
    dob_bs_short: row.dob_ad ? bsShort(row.dob_ad) : null
  };
}

addRoute('POST', '/api/students', async (ctx) => {
  requireRole(ctx, 'admin');
  const p = parseStudentPayload(ctx.body);
  const res = run(
    `INSERT INTO students (admission_no, iemis_uid, full_name, full_name_np, gender, dob_ad, class_id,
       roll_no, house, caste_ethnicity, mother_tongue, disability, guardian_name, guardian_relation,
       guardian_phone, address, blood_group, medical_notes, admission_bs, scholarship_pct,
       transport_route_id, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.admissionNo, p.iemisUid, p.fullName, p.fullNameNp, p.gender, p.dobAd, p.cls.id, p.rollNo,
    p.house, p.casteEthnicity, p.motherTongue, p.disability, p.guardianName, p.guardianRelation,
    p.guardianPhone, p.address, p.bloodGroup, p.medicalNotes, p.admissionBs, p.scholarshipPct,
    p.transportRouteId, p.status
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'student.create', 'student', id, `Admitted ${p.fullName} to ${p.cls.name}`);
  return respond(201, { data: studentDetailRow(id) });
});

addRoute('PATCH', '/api/students/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = loadStudentForUser(ctx.user, idParam(ctx.params.id));
  const p = parseStudentPayload(ctx.body, existing);
  run(
    `UPDATE students
     SET admission_no = ?, iemis_uid = ?, full_name = ?, full_name_np = ?, gender = ?, dob_ad = ?,
         class_id = ?, roll_no = ?, house = ?, caste_ethnicity = ?, mother_tongue = ?, disability = ?,
         guardian_name = ?, guardian_relation = ?, guardian_phone = ?, address = ?, blood_group = ?,
         medical_notes = ?, admission_bs = ?, scholarship_pct = ?, transport_route_id = ?, status = ?
     WHERE id = ?`,
    p.admissionNo, p.iemisUid, p.fullName, p.fullNameNp, p.gender, p.dobAd, p.cls.id, p.rollNo,
    p.house, p.casteEthnicity, p.motherTongue, p.disability, p.guardianName, p.guardianRelation,
    p.guardianPhone, p.address, p.bloodGroup, p.medicalNotes, p.admissionBs, p.scholarshipPct,
    p.transportRouteId, p.status, existing.id
  );
  audit(ctx.user, 'student.update', 'student', existing.id, `Updated ${p.fullName} (${p.cls.name})`);
  return { data: studentDetailRow(existing.id) };
});

addRoute('GET', '/api/students/:id/report-card', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'parent');
  const student = loadStudentForUser(ctx.user, idParam(ctx.params.id));
  const school = currentSchool();
  const exams = listExams();
  let exam = null;
  const examIdRaw = ctx.query.get('exam_id');
  if (examIdRaw) {
    const examId = idParam(examIdRaw, 'exam_id');
    exam = exams.find((e) => e.id === examId) || null;
    if (!exam) throw new HttpError(404, 'Exam not found');
  } else {
    exam = exams[0] || null;
  }
  if (!exam) throw new HttpError(404, 'No examinations have been created for this school yet');
  const today = todayAD();
  return {
    data: {
      student: {
        id: student.id, full_name: student.full_name, full_name_np: student.full_name_np,
        gender: student.gender, roll_no: student.roll_no, iemis_uid: student.iemis_uid,
        admission_no: student.admission_no, class_name: student.class_name,
        class_grade: student.class_grade, section: student.class_section, school_name: school.name,
        guardian_name: student.guardian_name, dob_ad: student.dob_ad,
        dob_bs: student.dob_ad ? bsString(student.dob_ad) : null
      },
      school,
      exam,
      exams,
      report: buildReport(student, exam),
      attendance: attendanceSummaryForStudent(student.id),
      today_bs: bsString(today),
      today_bs_short: bsShort(today)
    }
  };
});

addRoute('GET', '/api/students/:id', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'parent', 'student');
  const student = loadStudentForUser(ctx.user, idParam(ctx.params.id));
  const exams = listExams();
  const reports = exams.map((ex) => {
    const r = buildReport(student, ex);
    return {
      exam_id: ex.id, exam_name: ex.name, term: ex.term, exam_date_bs: ex.exam_date_bs,
      gpa: r.gpa, grade: r.grade, result: r.result, failed_subjects: r.failed_subjects, has_marks: r.has_marks
    };
  });
  const invoices = listInvoices({ studentId: student.id });
  const libraryLoans = all(
    `SELECT l.id, l.issued_date_ad, l.due_date_ad, l.returned_date_ad, l.fine_amount, l.status,
            b.title AS book_title
     FROM library_loans l JOIN library_books b ON b.id = l.book_id
     WHERE l.student_id = ? ORDER BY l.id DESC LIMIT 20`,
    student.id
  );
  return {
    data: {
      ...student,
      dob_bs: student.dob_ad ? bsString(student.dob_ad) : null,
      dob_bs_short: student.dob_ad ? bsShort(student.dob_ad) : null
    },
    attendance: attendanceSummaryForStudent(student.id),
    recent_attendance: recentAttendanceForStudent(student.id, 10),
    reports,
    invoices,
    fees: summariseInvoices(invoices),
    library_loans: libraryLoans
  };
});
