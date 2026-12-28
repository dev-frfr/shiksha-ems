// Read-only reporting / dashboard queries shared by the single-school API handlers.
import { all, get } from './db.js';
import {
  addDaysAD, todayAD, bsShort, bsString, adToBs, dayOfWeekAD, daysBetweenAD, BS_MONTHS_EN
} from './bs.js';
import { summariseReport, round2 } from './grades.js';

export const AT_RISK_THRESHOLD = 0.85;
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const n = (v) => Number(v || 0);
const pct = (part, total) => (total ? Math.round((part / total) * 1000) / 10 : null);

// ---------- attendance ----------
export function attendanceTotals() {
  const r = get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present,
            COALESCE(SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END), 0) AS late,
            COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent,
            COALESCE(SUM(CASE WHEN status = 'leave' THEN 1 ELSE 0 END), 0) AS leave
     FROM attendance`
  );
  const total = n(r.total);
  const present = n(r.present);
  const late = n(r.late);
  const attended = present + late;
  return {
    total, present, late, absent: n(r.absent), leave: n(r.leave), attended,
    rate: pct(attended, total)
  };
}

function attendanceForDate(dateAd) {
  const r = get(
    `SELECT COUNT(*) AS marked,
            COALESCE(SUM(CASE WHEN status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended,
            COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent
     FROM attendance WHERE date_ad = ?`,
    dateAd
  );
  const marked = n(r.marked);
  const attended = n(r.attended);
  return { marked, attended, absent: n(r.absent), rate: pct(attended, marked) };
}

export function attendanceSummaryForStudent(studentId) {
  const r = get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present,
            COALESCE(SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END), 0) AS late,
            COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent,
            COALESCE(SUM(CASE WHEN status = 'leave' THEN 1 ELSE 0 END), 0) AS leave
     FROM attendance WHERE student_id = ?`,
    studentId
  );
  const total = n(r.total);
  const present = n(r.present);
  const late = n(r.late);
  const attended = present + late;
  return {
    total, present, late, absent: n(r.absent), leave: n(r.leave), attended,
    rate: pct(attended, total)
  };
}

export function recentAttendanceForStudent(studentId, limit = 8) {
  return all(
    'SELECT date_ad, status FROM attendance WHERE student_id = ? ORDER BY date_ad DESC LIMIT ?',
    studentId, limit
  ).map((r) => ({
    date_ad: r.date_ad, date_bs: bsShort(r.date_ad), date_bs_long: bsString(r.date_ad),
    status: r.status
  }));
}

export function attendanceTrend(days = 14) {
  const end = todayAD();
  const start = addDaysAD(end, -(days - 1));
  const rows = all(
    `SELECT date_ad,
            COUNT(*) AS marked,
            COALESCE(SUM(CASE WHEN status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended,
            COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent,
            COALESCE(SUM(CASE WHEN status = 'leave' THEN 1 ELSE 0 END), 0) AS leave
     FROM attendance
     WHERE date_ad BETWEEN ? AND ?
     GROUP BY date_ad`,
    start, end
  );
  const map = new Map(rows.map((r) => [r.date_ad, r]));
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const date = addDaysAD(start, i);
    const r = map.get(date);
    const marked = n(r?.marked);
    const attended = n(r?.attended);
    const { m, d } = adToBs(date);
    out.push({
      date_ad: date,
      date_bs: bsShort(date),
      label: `${BS_MONTHS_EN[m - 1].slice(0, 3)} ${d}`,
      weekday: WEEKDAYS_EN[dayOfWeekAD(date)],
      marked,
      attended,
      absent: n(r?.absent),
      leave: n(r?.leave),
      rate: pct(attended, marked)
    });
  }
  return out;
}

export function staffAttendanceToday(dateAd = todayAD()) {
  const r = get(
    `SELECT COUNT(*) AS marked,
            COALESCE(SUM(CASE WHEN sa.status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended,
            COALESCE(SUM(CASE WHEN sa.status = 'absent' THEN 1 ELSE 0 END), 0) AS absent
     FROM staff_attendance sa JOIN staff st ON st.id = sa.staff_id
     WHERE sa.date_ad = ? AND st.status != 'inactive'`,
    dateAd
  );
  return { marked: n(r.marked), attended: n(r.attended), absent: n(r.absent) };
}

// ---------- fees ----------
export function listInvoices({ studentId = null } = {}) {
  const params = [];
  let where = '1 = 1';
  if (studentId) {
    where += ' AND i.student_id = ?';
    params.push(studentId);
  }
  const todayBs = bsShort(todayAD());
  const rows = all(
    `SELECT i.id, i.student_id, i.title, i.category, i.period_bs, i.gross_amount,
            i.discount_amount, i.amount, i.due_date_bs, i.created_at,
            s.full_name AS student_name, s.guardian_phone, s.class_id, s.roll_no,
            s.scholarship_pct, c.name AS class_name, c.grade AS class_grade,
            COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id), 0) AS paid
     FROM invoices i
     JOIN students s ON s.id = i.student_id
     LEFT JOIN classes c ON c.id = s.class_id
     WHERE ${where}
     ORDER BY c.grade, s.roll_no, i.id`,
    ...params
  );
  return rows.map((r) => {
    const amount = round2(r.amount);
    const paid = round2(r.paid);
    const balance = round2(Math.max(0, amount - paid));
    const status = balance <= 0.005 ? 'paid' : paid > 0.005 ? 'partial' : 'unpaid';
    const overdue = balance > 0.005 && Boolean(r.due_date_bs) && r.due_date_bs < todayBs;
    return {
      id: r.id, student_id: r.student_id, student_name: r.student_name, class_id: r.class_id,
      class_name: r.class_name, roll_no: r.roll_no, guardian_phone: r.guardian_phone,
      title: r.title, category: r.category, period_bs: r.period_bs,
      gross_amount: round2(r.gross_amount), discount_amount: round2(r.discount_amount),
      amount, paid, balance, due_date_bs: r.due_date_bs, status, overdue,
      scholarship_pct: r.scholarship_pct, created_at: r.created_at
    };
  });
}

export function summariseInvoices(invoices) {
  const summary = {
    count: invoices.length, gross: 0, discount: 0, invoiced: 0, collected: 0,
    outstanding: 0, overdue: 0, paid_count: 0, partial_count: 0, unpaid_count: 0
  };
  for (const inv of invoices) {
    summary.gross += inv.gross_amount ?? inv.amount;
    summary.discount += inv.discount_amount ?? 0;
    summary.invoiced += inv.amount;
    summary.collected += inv.paid;
    summary.outstanding += inv.balance;
    if (inv.overdue) summary.overdue += inv.balance;
    if (inv.status === 'paid') summary.paid_count += 1;
    else if (inv.status === 'partial') summary.partial_count += 1;
    else summary.unpaid_count += 1;
  }
  for (const key of ['gross', 'discount', 'invoiced', 'collected', 'outstanding', 'overdue']) {
    summary[key] = round2(summary[key]);
  }
  return summary;
}

export function paymentMethodBreakdown() {
  return all(
    `SELECT method, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
     FROM payments GROUP BY method ORDER BY total DESC`
  ).map((r) => ({ method: r.method, count: n(r.count), total: round2(r.total) }));
}

// ---------- exams ----------
export function listExams() {
  return all('SELECT id, name, term, exam_date_bs, published, created_at FROM exams ORDER BY id DESC');
}

function subjectsForGrade(grade) {
  return all(
    'SELECT * FROM subjects WHERE grade = ? OR grade IS NULL ORDER BY id',
    grade ?? null
  );
}

export function buildReport(student, exam) {
  const grade = student.class_grade ?? get('SELECT grade FROM classes WHERE id = ?', student.class_id)?.grade ?? null;
  const rows = all(
    `SELECT s.id AS subject_id, s.name, s.code, s.full_marks, s.credit_hours,
            COALESCE(m.internal, 0) AS internal, COALESCE(m.external, 0) AS external
     FROM subjects s
     LEFT JOIN marks m ON m.subject_id = s.id AND m.exam_id = ? AND m.student_id = ?
     WHERE s.grade = ? OR s.grade IS NULL
     ORDER BY s.id`,
    exam.id, student.id, grade
  );
  const markCount = get(
    `SELECT COUNT(*) AS c FROM marks m JOIN subjects s ON s.id = m.subject_id
     WHERE m.exam_id = ? AND m.student_id = ? AND (s.grade = ? OR s.grade IS NULL)`,
    exam.id, student.id, grade
  );
  return { ...summariseReport(rows), has_marks: n(markCount.c) > 0 };
}

// ---------- messages ----------
export function listMessages({ studentId = null, limit = 50 } = {}) {
  const params = [];
  let where = '1 = 1';
  if (studentId) {
    where += ' AND (m.student_id = ? OR m.student_id IS NULL)';
    params.push(studentId);
  }
  return all(
    `SELECT m.id, m.student_id, m.channel, m.recipient, m.body, m.status, m.created_at,
            m.created_by, u.name AS created_by_name, s.full_name AS student_name
     FROM messages m
     LEFT JOIN users u ON u.id = m.created_by
     LEFT JOIN students s ON s.id = m.student_id
     WHERE ${where}
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ?`,
    ...params, limit
  );
}

// ---------- notices ----------
export function listNotices({ audience = null, limit = 50 } = {}) {
  const params = [];
  let where = '1 = 1';
  if (audience === 'parent') where += " AND n.audience != 'staff'";
  return all(
    `SELECT n.id, n.title, n.category, n.audience, n.event_date_bs, n.body, n.pinned,
            n.created_by, n.created_at, u.name AS created_by_name
     FROM notices n LEFT JOIN users u ON u.id = n.created_by
     WHERE ${where}
     ORDER BY n.pinned DESC, n.created_at DESC, n.id DESC LIMIT ?`,
    ...params, limit
  );
}

// ---------- homework ----------
export function listHomework({ classId = null, status = null, limit = 100 } = {}) {
  const params = [];
  const where = ['1 = 1'];
  if (classId) { where.push('hw.class_id = ?'); params.push(classId); }
  if (status) { where.push('hw.status = ?'); params.push(status); }
  return all(
    `SELECT hw.id, hw.class_id, hw.subject_id, hw.teacher_id, hw.title, hw.description,
            hw.assigned_date_bs, hw.due_date_bs, hw.status, hw.created_at,
            c.name AS class_name, c.grade AS class_grade, sub.name AS subject_name,
            sub.code AS subject_code, st.full_name AS teacher_name
     FROM homework hw
     JOIN classes c ON c.id = hw.class_id
     JOIN subjects sub ON sub.id = hw.subject_id
     LEFT JOIN staff st ON st.id = hw.teacher_id
     WHERE ${where.join(' AND ')}
     ORDER BY (hw.status = 'open') DESC, hw.due_date_bs DESC, hw.id DESC
     LIMIT ?`,
    ...params, limit
  ).map((r) => ({ ...r, is_overdue: r.status === 'open' && r.due_date_bs < bsShort(todayAD()) }));
}

// ---------- library ----------
export function listLibraryLoans({ status = null } = {}) {
  const params = [];
  let where = '1 = 1';
  if (status) { where += ' AND l.status = ?'; params.push(status); }
  const today = todayAD();
  const rows = all(
    `SELECT l.id, l.book_id, l.borrower_type, l.student_id, l.staff_id, l.issued_date_ad,
            l.due_date_ad, l.returned_date_ad, l.fine_amount, l.status,
            b.title AS book_title, b.author AS book_author, b.category AS book_category,
            s.full_name AS student_name, c.name AS class_name, st.full_name AS staff_name,
            iu.name AS issued_by_name
     FROM library_loans l
     JOIN library_books b ON b.id = l.book_id
     LEFT JOIN students s ON s.id = l.student_id
     LEFT JOIN classes c ON c.id = s.class_id
     LEFT JOIN staff st ON st.id = l.staff_id
     LEFT JOIN users iu ON iu.id = l.issued_by
     WHERE ${where}
     ORDER BY (l.status = 'borrowed') DESC, l.due_date_ad ASC, l.id DESC`,
    ...params
  );
  return rows.map((r) => {
    const overdue = r.status === 'borrowed' && r.due_date_ad < today;
    const daysOverdue = overdue ? Math.max(0, daysBetweenAD(r.due_date_ad, today)) : 0;
    return {
      ...r,
      borrower_name: r.borrower_type === 'student' ? (r.student_name || '—') : (r.staff_name || '—'),
      borrower_detail: r.borrower_type === 'student' ? (r.class_name || '') : 'Staff',
      overdue,
      days_overdue: daysOverdue,
      accrued_fine: overdue ? daysOverdue * 5 : 0
    };
  });
}

// ---------- dashboards ----------
function atRiskStudents() {
  const rows = all(
    `SELECT * FROM (
       SELECT s.id, s.full_name, s.roll_no, s.guardian_phone, s.guardian_name,
              c.name AS class_name, c.grade AS class_grade,
              COUNT(a.id) AS total,
              COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) AS absences,
              COALESCE(SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended
       FROM students s
       LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN attendance a ON a.student_id = s.id
       WHERE s.status = 'active'
       GROUP BY s.id
     )
     WHERE total > 0 AND (attended * 1.0 / total) < ?
     ORDER BY (attended * 1.0 / total) ASC, absences DESC
     LIMIT 8`,
    AT_RISK_THRESHOLD
  );
  return rows.map((r) => ({
    id: r.id, full_name: r.full_name, class_name: r.class_name, class_grade: r.class_grade,
    roll_no: r.roll_no, guardian_name: r.guardian_name, guardian_phone: r.guardian_phone,
    total_days: n(r.total), absences: n(r.absences), attended: n(r.attended),
    rate: pct(n(r.attended), n(r.total))
  }));
}

export function buildSchoolDashboard({ includeFees = true } = {}) {
  const today = todayAD();
  const school = get('SELECT * FROM school_settings WHERE id = 1');
  const totalStudents = n(get("SELECT COUNT(*) AS c FROM students WHERE status = 'active'").c);
  const staffCount = n(get("SELECT COUNT(*) AS c FROM staff WHERE status != 'inactive'").c);
  const teacherCount = n(get("SELECT COUNT(*) AS c FROM staff WHERE department = 'teaching' AND status != 'inactive'").c);

  const classRows = all(
    `SELECT c.id, c.name, c.grade, c.section, c.shift, c.room,
            (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS students
     FROM classes c ORDER BY c.grade, c.section`
  );
  const overallMap = new Map(
    all(
      `SELECT s.class_id,
              COUNT(a.id) AS total,
              COALESCE(SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended,
              COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) AS absent
       FROM attendance a JOIN students s ON s.id = a.student_id
       GROUP BY s.class_id`
    ).map((r) => [r.class_id, r])
  );
  const todayMap = new Map(
    all(
      `SELECT s.class_id,
              COUNT(a.id) AS marked,
              COALESCE(SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended,
              COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) AS absent
       FROM attendance a JOIN students s ON s.id = a.student_id
       WHERE a.date_ad = ? GROUP BY s.class_id`,
      today
    ).map((r) => [r.class_id, r])
  );
  const classes = classRows.map((c) => {
    const o = overallMap.get(c.id);
    const t = todayMap.get(c.id);
    const studentCount = n(c.students);
    return {
      id: c.id, name: c.name, grade: c.grade, section: c.section, shift: c.shift, room: c.room,
      students: studentCount,
      attendance_rate: o ? pct(n(o.attended), n(o.total)) : null,
      today: {
        marked: n(t?.marked), attended: n(t?.attended), absent: n(t?.absent),
        pending: Math.max(0, studentCount - n(t?.marked)),
        rate: t ? pct(n(t.attended), n(t.marked)) : null
      }
    };
  });

  const todayTotals = attendanceForDate(today);
  const attendance = attendanceTotals();
  const dashboard = {
    role: 'school',
    today_ad: today,
    today_bs: bsString(today),
    today_bs_short: bsShort(today),
    school,
    stats: {
      students: totalStudents,
      staff: staffCount,
      teachers: teacherCount,
      classes: classes.length,
      today_marked: todayTotals.marked,
      today_attended: todayTotals.attended,
      today_absent: todayTotals.absent,
      today_rate: todayTotals.rate,
      attendance_rate: attendance.rate,
      attendance_days: attendance.total,
      staff_today: staffAttendanceToday(today),
      homework_open: n(get("SELECT COUNT(*) AS c FROM homework WHERE status = 'open'").c),
      library_borrowed: n(get("SELECT COUNT(*) AS c FROM library_loans WHERE status = 'borrowed'").c),
      library_overdue: n(get("SELECT COUNT(*) AS c FROM library_loans WHERE status = 'borrowed' AND due_date_ad < ?", today).c),
      transport_routes: n(get('SELECT COUNT(*) AS c FROM transport_routes').c)
    },
    trend: attendanceTrend(14),
    classes,
    at_risk: atRiskStudents(),
    notices: listNotices({ limit: 4 }),
    recent_messages: listMessages({ limit: 5 })
  };

  if (includeFees) {
    const invoices = listInvoices();
    dashboard.fees = summariseInvoices(invoices);
    dashboard.fee_methods = paymentMethodBreakdown();
    dashboard.recent_payments = all(
      `SELECT p.id, p.receipt_no, p.amount, p.method, p.paid_at, s.full_name AS student_name, c.name AS class_name
       FROM payments p
       JOIN invoices i ON i.id = p.invoice_id
       JOIN students s ON s.id = p.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       ORDER BY p.paid_at DESC, p.id DESC LIMIT 5`
    );
  }
  return dashboard;
}

export function buildParentDashboard(user) {
  const today = todayAD();
  const school = get('SELECT * FROM school_settings WHERE id = 1');
  const child = user.student_id
    ? get(
        `SELECT s.*, c.name AS class_name, c.grade AS class_grade, c.section AS class_section,
                c.shift AS class_shift, c.room AS class_room, tr.route_name AS transport_route_name
         FROM students s LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN transport_routes tr ON tr.id = s.transport_route_id
         WHERE s.id = ?`,
        user.student_id
      )
    : null;
  if (!child) {
    return {
      role: 'parent', today_ad: today, today_bs: bsString(today),
      today_bs_short: bsShort(today), school, child: null
    };
  }
  const exams = listExams();
  const exam = exams[0] || null;
  const report = exam ? buildReport(child, exam) : null;
  const invoices = listInvoices({ studentId: child.id });
  return {
    role: 'parent',
    today_ad: today,
    today_bs: bsString(today),
    today_bs_short: bsShort(today),
    school,
    child: { ...child, dob_bs: child.dob_ad ? bsString(child.dob_ad) : null },
    attendance: attendanceSummaryForStudent(child.id),
    recent_attendance: recentAttendanceForStudent(child.id, 8),
    exam,
    report,
    invoices,
    fees: summariseInvoices(invoices),
    messages: listMessages({ studentId: child.id, limit: 6 }),
    homework: child.class_id ? listHomework({ classId: child.class_id, limit: 6 }) : [],
    notices: listNotices({ audience: 'parent', limit: 5 })
  };
}
