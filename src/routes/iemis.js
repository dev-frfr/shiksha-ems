// IEMIS (student information) preview and CSV export.
import { all, get } from '../db.js';
import { csvRow } from '../http-utils.js';
import { todayAD, bsShort, bsString, adToBs } from '../bs.js';
import { addRoute, requireRole, audit, currentSchool } from '../app-core.js';

export const IEMIS_COLUMNS = [
  'Admission No', 'IEMIS UID', 'Full Name', 'Gender', 'Grade', 'Section', 'DOB (BS)',
  'Caste/Ethnicity', 'Mother Tongue', 'Disability', 'Guardian Name', 'Guardian Phone',
  'Ward', 'Address', 'Status', 'Admission (BS)'
];

function buildIemisRows(school) {
  const rows = all(
    `SELECT s.id, s.admission_no, s.iemis_uid, s.full_name, s.gender, s.dob_ad, s.caste_ethnicity,
            s.mother_tongue, s.disability, s.guardian_name, s.guardian_phone, s.address,
            s.admission_bs, s.status, c.name AS class_name, c.grade, c.section
     FROM students s LEFT JOIN classes c ON c.id = s.class_id
     WHERE s.status = 'active'
     ORDER BY c.grade, c.section, s.roll_no, s.full_name`
  );
  return rows.map((r) => {
    const missing = [];
    if (!r.admission_no || !r.admission_no.trim()) missing.push('Admission number');
    if (!r.iemis_uid || !r.iemis_uid.trim()) missing.push('IEMIS unique ID');
    if (!r.dob_ad) missing.push('Date of birth');
    if (!r.caste_ethnicity) missing.push('Caste/ethnicity');
    if (!r.mother_tongue) missing.push('Mother tongue');
    if (!r.guardian_name) missing.push('Guardian name');
    if (!r.guardian_phone) missing.push('Guardian phone');
    if (!r.address) missing.push('Address');
    if (!r.admission_bs) missing.push('Admission date (BS)');
    return {
      student_id: r.id, admission_no: r.admission_no || '', iemis_uid: r.iemis_uid || '',
      full_name: r.full_name, gender: r.gender, grade: r.grade ?? '', section: r.section || '',
      class_name: r.class_name || '', dob_bs: r.dob_ad ? bsString(r.dob_ad) : '',
      caste_ethnicity: r.caste_ethnicity || '', mother_tongue: r.mother_tongue || '',
      disability: r.disability || 'none', guardian_name: r.guardian_name || '',
      guardian_phone: r.guardian_phone || '', ward: school.ward ?? '', address: r.address || '',
      status: r.status, admission_bs: r.admission_bs || '', missing
    };
  });
}

function previewPayload() {
  const school = currentSchool();
  const rows = buildIemisRows(school);
  const issues = rows
    .filter((r) => r.missing.length > 0)
    .map((r) => ({
      student_id: r.student_id, admission_no: r.admission_no, iemis_uid: r.iemis_uid,
      full_name: r.full_name, class_name: r.class_name, missing: r.missing
    }));
  return {
    school: {
      code: school.code, name: school.name, palika: school.palika,
      ward: school.ward, district: school.district
    },
    today_bs: bsShort(todayAD()),
    columns: IEMIS_COLUMNS,
    rows,
    issues,
    summary: { total: rows.length, ready: rows.length - issues.length, with_issues: issues.length }
  };
}

addRoute('GET', '/api/iemis/preview', async (ctx) => {
  requireRole(ctx, 'admin');
  return previewPayload();
});

addRoute('GET', '/api/iemis/export.csv', async (ctx) => {
  requireRole(ctx, 'admin');
  const school = currentSchool();
  const rows = buildIemisRows(school);
  const lines = [csvRow(IEMIS_COLUMNS)];
  for (const r of rows) {
    lines.push(csvRow([
      r.admission_no, r.iemis_uid, r.full_name, r.gender, r.grade, r.section, r.dob_bs,
      r.caste_ethnicity, r.mother_tongue, r.disability, r.guardian_name, r.guardian_phone,
      r.ward, r.address, r.status, r.admission_bs
    ]));
  }
  const csv = `\uFEFF${lines.join('\r\n')}\r\n`;
  const safeCode = String(school.code).replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `iemis-${safeCode}-${adToBs(todayAD()).y}.csv`;
  audit(
    ctx.user, 'iemis.export', 'iemis', null,
    `Exported IEMIS CSV for ${rows.length} active students (${rows.filter((r) => r.missing.length).length} with validation issues)`
  );
  ctx.res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(csv)
  });
  ctx.res.end(csv);
  return null;
});
