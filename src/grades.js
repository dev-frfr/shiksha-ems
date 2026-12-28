// NEB-style letter grading (percentage bands -> grade / grade point).
// The bands below follow Nepal's school letter-grading convention and are
// deliberately kept in one place so schools can adapt them if NEB revises them.

export const GRADE_BANDS = [
  { min: 90, grade: 'A+', gp: 4.0, desc: 'Outstanding' },
  { min: 80, grade: 'A', gp: 3.6, desc: 'Excellent' },
  { min: 70, grade: 'B+', gp: 3.2, desc: 'Very good' },
  { min: 60, grade: 'B', gp: 2.8, desc: 'Good' },
  { min: 50, grade: 'C+', gp: 2.4, desc: 'Satisfactory' },
  { min: 40, grade: 'C', gp: 2.0, desc: 'Acceptable' },
  { min: 35, grade: 'D', gp: 1.6, desc: 'Partially proficient' },
  { min: 0, grade: 'E', gp: 0.8, desc: 'Not graded' }
];

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function gradeForPercent(percent) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  const band = GRADE_BANDS.find((b) => p >= b.min) || GRADE_BANDS[GRADE_BANDS.length - 1];
  return { grade: band.grade, gradePoint: band.gp, description: band.desc, passed: band.grade !== 'E' };
}

export function gpaToGrade(gpa) {
  const g = round2(gpa);
  if (g >= 3.6) return 'A+';
  if (g >= 3.2) return 'A';
  if (g >= 2.8) return 'B+';
  if (g >= 2.4) return 'B';
  if (g >= 2.0) return 'C+';
  if (g >= 1.6) return 'C';
  if (g >= 1.2) return 'D';
  return 'E';
}

/**
 * Summarise marks for one student.
 * @param {Array<{name,code,credit_hours,full_marks,internal,external}>} rows
 */
export function summariseReport(rows) {
  let weighted = 0;
  let credits = 0;
  let failed = 0;
  const subjects = rows.map((r) => {
    const full = Number(r.full_marks) || 100;
    const obtained = Number(r.internal || 0) + Number(r.external || 0);
    const percent = full > 0 ? (obtained / full) * 100 : 0;
    const g = gradeForPercent(percent);
    const credit = Number(r.credit_hours) || 1;
    weighted += g.gradePoint * credit;
    credits += credit;
    if (!g.passed) failed += 1;
    return {
      subject_id: r.subject_id,
      name: r.name,
      code: r.code,
      credit_hours: credit,
      full_marks: full,
      internal: round2(r.internal || 0),
      external: round2(r.external || 0),
      obtained: round2(obtained),
      percent: round2(percent),
      grade: g.grade,
      grade_point: g.gradePoint,
      description: g.description,
      passed: g.passed
    };
  });
  const gpa = credits > 0 ? round2(weighted / credits) : 0;
  return {
    subjects,
    gpa,
    grade: gpaToGrade(gpa),
    result: failed > 0 ? 'Fail' : 'Pass',
    failed_subjects: failed
  };
}
