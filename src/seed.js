// Seeds a deterministic, clearly fictional demo dataset for Shiksha EMS.
// Single-school Nepal demo: Suryodaya Secondary School.
// Run: npm run seed
import { db, get, run, tx } from './db.js';
import { hashPassword } from './auth.js';
import { addDaysAD, dayOfWeekAD, todayAD, bsShort } from './bs.js';

// ---------- deterministic PRNG (mulberry32) ----------
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng(20831228);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const int = (min, max) => min + Math.floor(rng() * (max - min + 1));
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const round2 = (v) => Math.round(v * 100) / 100;

// ---------- reference data ----------
const SURNAMES = [
  { en: 'Sharma', np: 'शर्मा', caste: 'Brahmin/Chhetri', tongue: 'Nepali' },
  { en: 'Adhikari', np: 'अधिकारी', caste: 'Brahmin/Chhetri', tongue: 'Nepali' },
  { en: 'Thapa', np: 'थापा', caste: 'Brahmin/Chhetri', tongue: 'Nepali' },
  { en: 'Ghimire', np: 'घिमिरे', caste: 'Brahmin/Chhetri', tongue: 'Nepali' },
  { en: 'Tamang', np: 'तामाङ', caste: 'Janajati', tongue: 'Tamang' },
  { en: 'Magar', np: 'मगर', caste: 'Janajati', tongue: 'Magar' },
  { en: 'Gurung', np: 'गुरुङ', caste: 'Janajati', tongue: 'Gurung' },
  { en: 'Rai', np: 'राई', caste: 'Janajati', tongue: 'Rai' },
  { en: 'Shrestha', np: 'श्रेष्ठ', caste: 'Newar', tongue: 'Newari' },
  { en: 'Maharjan', np: 'महर्जन', caste: 'Newar', tongue: 'Newar' },
  { en: 'Yadav', np: 'यादव', caste: 'Madhesi', tongue: 'Maithili' },
  { en: 'Sah', np: 'साह', caste: 'Madhesi', tongue: 'Bhojpuri' },
  { en: 'Bishwakarma', np: 'विश्वकर्मा', caste: 'Dalit', tongue: 'Nepali' },
  { en: 'Nepali', np: 'नेपाली', caste: 'Dalit', tongue: 'Nepali' },
  { en: 'Chaudhary', np: 'चौधरी', caste: 'Tharu', tongue: 'Tharu' },
  { en: 'Ansari', np: 'अन्सारी', caste: 'Muslim', tongue: 'Urdu' }
];

const MALE_NAMES = [
  ['Aarav', 'आरव'], ['Suman', 'सुमन'], ['Bikash', 'विकास'], ['Prakash', 'प्रकाश'],
  ['Rohan', 'रोहन'], ['Dipesh', 'दिपेश'], ['Sandesh', 'सन्देश'],
  ['Kushal', 'कुशल'], ['Prabin', 'प्रबिन'], ['Sujan', 'सुजन'], ['Anish', 'अनिश'],
  ['Rajesh', 'राजेश'], ['Milan', 'मिलन'], ['Sagar', 'सागर'], ['Nabin', 'नविन'],
  ['Kiran', 'किरण'], ['Ashok', 'अशोक'], ['Ramesh', 'रमेश']
];
const FEMALE_NAMES = [
  ['Aayusha', 'आयुषा'], ['Sita', 'सीता'], ['Gita', 'गीता'], ['Puja', 'पूजा'],
  ['Anjali', 'अञ्जली'], ['Sunita', 'सुनिता'], ['Sangita', 'संगीता'], ['Asmita', 'अस्मिता'],
  ['Ritika', 'रितिका'], ['Samjhana', 'सम्झना'], ['Laxmi', 'लक्ष्मी'], ['Bina', 'बिना'],
  ['Shristi', 'श्रेष्ठ'], ['Nirmala', 'निर्मला'], ['Sabina', 'सबिना'], ['Karishma', 'करिश्मा'],
  ['Menuka', 'मेनुका'], ['Deepa', 'दीपा']
];
const GUARDIAN_FIRST = [
  ['Ram Bahadur', 'राम बहादुर'], ['Hari Prasad', 'हरि प्रसाद'], ['Shyam Lal', 'श्याम लाल'],
  ['Krishna', 'कृष्ण'], ['Gopal', 'गोपाल'], ['Mohan', 'मोहन'],
  ['Dhan Bahadur', 'धन बहादुर'], ['Tek Bahadur', 'टेक बहादुर'], ['Bishnu', 'विष्णु'], ['Surya', 'सूर्य']
];

const SCHOOL = {
  code: 'SUR-01',
  name: 'Suryodaya Secondary School',
  name_np: 'सूर्योदय माध्यमिक विद्यालय',
  motto: 'Learning, Character, Service',
  type: 'institutional',
  address: 'Ward 4, Himalaya Municipality, Kavrepalanchok',
  ward: 4,
  palika: 'Himalaya Municipality',
  district: 'Kavrepalanchok',
  province: 'Bagmati',
  phone: '011-400101',
  email: 'info@suryodaya.example',
  website: 'https://suryodaya.example',
  principal_name: 'Kamala Adhikari',
  established_bs: '2052-01-15',
  academic_year_bs: '2083',
  ay_start_ad: '2026-04-14',
  ay_end_ad: '2027-04-13',
  attendance_threshold: 85
};

const AY_START = SCHOOL.ay_start_ad;
const TODAY = todayAD();

const PERIODS = [
  { period_no: 1, start_time: '10:00', end_time: '10:45' },
  { period_no: 2, start_time: '10:45', end_time: '11:30' },
  { period_no: 3, start_time: '11:30', end_time: '12:15' },
  { period_no: 4, start_time: '12:45', end_time: '13:30' },
  { period_no: 5, start_time: '13:30', end_time: '14:15' },
  { period_no: 6, start_time: '14:15', end_time: '15:00' }
];

const SUBJECT_DEFS = [
  { code: 'NEP', name: 'Nepali' },
  { code: 'ENG', name: 'English' },
  { code: 'MAT', name: 'Mathematics' },
  { code: 'SCI', name: 'Science' },
  { code: 'SOC', name: 'Social Studies' }
];

const STAFF_DEFS = [
  {
    code: 'EMP-001', name: 'Kamala Adhikari', np: 'कमला अधिकारी', title: 'Principal',
    dept: 'administration', phone: '9841000101', email: 'principal@suryodaya.example',
    qualification: 'M.Ed. (Educational Leadership)', joined: '2058-04-01', salary: 62000
  },
  {
    code: 'EMP-002', name: 'Prakash Bhattarai', np: 'प्रकाश भट्टराई', title: 'Mathematics Teacher',
    dept: 'teaching', phone: '9841000102', email: 'prakash@suryodaya.example',
    qualification: 'M.Sc. Mathematics, B.Ed.', joined: '2068-05-10', salary: 44000
  },
  {
    code: 'EMP-003', name: 'Anita Gurung', np: 'अनिता गुरुङ', title: 'English Teacher',
    dept: 'teaching', phone: '9841000103', email: 'anita@suryodaya.example',
    qualification: 'M.A. English, B.Ed.', joined: '2069-04-15', salary: 42000
  },
  {
    code: 'EMP-004', name: 'Deepak Shrestha', np: 'दीपक श्रेष्ठ', title: 'Science Teacher',
    dept: 'teaching', phone: '9841000104', email: 'deepak@suryodaya.example',
    qualification: 'M.Sc. Physics, B.Ed.', joined: '2070-04-20', salary: 43000
  },
  {
    code: 'EMP-005', name: 'Sunita Tamang', np: 'सुनिता तामाङ', title: 'Nepali Teacher',
    dept: 'teaching', phone: '9841000105', email: 'sunita@suryodaya.example',
    qualification: 'M.A. Nepali, B.Ed.', joined: '2071-04-12', salary: 41000
  },
  {
    code: 'EMP-006', name: 'Bikash Magar', np: 'विकास मगर', title: 'Social Studies Teacher',
    dept: 'teaching', phone: '9841000106', email: 'bikash@suryodaya.example',
    qualification: 'M.A. Sociology, B.Ed.', joined: '2072-04-18', salary: 40000
  },
  {
    code: 'EMP-007', name: 'Sita Karki', np: 'सीता कार्की', title: 'Accountant',
    dept: 'accounts', phone: '9841000107', email: 'sita@suryodaya.example',
    qualification: 'BBS, Diploma in Accounting', joined: '2073-04-10', salary: 36000
  },
  {
    code: 'EMP-008', name: 'Gita Bhandari', np: 'गीता भण्डारी', title: 'Librarian',
    dept: 'library', phone: '9841000108', email: 'gita@suryodaya.example',
    qualification: 'B.Lib.Sc.', joined: '2074-04-14', salary: 28000
  },
  {
    code: 'EMP-009', name: 'Ramesh Chaudhary', np: 'रमेश चौधरी', title: 'Transport Supervisor',
    dept: 'transport', phone: '9841000109', email: 'ramesh@suryodaya.example',
    qualification: 'Driving Licence (Heavy), First Aid', joined: '2075-04-16', salary: 24000
  }
];
const TEACHER_BY_CODE = { NEP: 'EMP-005', ENG: 'EMP-003', MAT: 'EMP-002', SCI: 'EMP-004', SOC: 'EMP-006' };
const CLASS_TEACHER_CODES = ['EMP-005', 'EMP-003', 'EMP-002', 'EMP-004', 'EMP-006',
  'EMP-005', 'EMP-003', 'EMP-002', 'EMP-004', 'EMP-006'];
const SCHOLARSHIPS = { 12: 50, 30: 25, 45: 100, 71: 25, 82: 50 };
const HOUSES = ['Himalaya', 'Gandaki', 'Koshi', 'Karnali'];

// ---------- wipe ----------
function wipe() {
  const tables = [
    'sessions', 'audit_logs', 'messages', 'payments', 'invoices', 'marks', 'exams',
    'timetable_slots', 'homework', 'attendance', 'staff_attendance', 'library_loans',
    'library_books', 'notices', 'expenses', 'fee_structures', 'users', 'subjects',
    'students', 'classes', 'transport_routes', 'staff', 'school_settings'
  ];
  for (const t of tables) run(`DELETE FROM ${t}`);
  try {
    run('DELETE FROM sqlite_sequence');
  } catch {
    // sqlite_sequence is created lazily; nothing to reset
  }
}

// ---------- student builder ----------
function buildStudent(cls, seq, rollNo) {
  const forced = seq === 71 || seq === 42;
  const male = seq === 71 ? true : seq === 42 ? false : rollNo % 2 === 1;
  const surname = seq === 71
    ? { en: 'Rai', np: 'राई', caste: 'Janajati', tongue: 'Rai' }
    : seq === 42
      ? { en: 'Magar', np: 'मगर', caste: 'Janajati', tongue: 'Magar' }
      : pick(SURNAMES);
  const [firstEn, firstNp] = seq === 71
    ? ['Nirajan', 'निरजन']
    : seq === 42
      ? ['Aayusha', 'आयुषा']
      : forced ? ['Nirajan', 'निरजन'] : (male ? pick(MALE_NAMES) : pick(FEMALE_NAMES));
  const [guardianEn] = pick(GUARDIAN_FIRST);
  const fullName = `${firstEn} ${surname.en}`;
  const fullNameNp = `${firstNp} ${surname.np}`;
  let guardianName = `${seq === 71 ? 'Hari Prasad' : seq === 42 ? 'Ram Bahadur' : guardianEn} ${surname.en}`;
  guardianName = guardianName.replace(/\s+/g, ' ').trim();
  if (seq === 71) guardianName = 'Hari Prasad Rai';
  if (seq === 42) guardianName = 'Ram Bahadur Magar';
  const age = cls.grade + 5 + (rng() < 0.35 ? 1 : 0);
  const daysOld = age * 365 + int(10, 360);
  const dobAd = seq === 76 ? null : addDaysAD(AY_START, -daysOld);
  const phone = `98${String(41000000 + seq)}`;
  const iemisUid = (seq === 5 || seq === 48) ? null : `IEMIS-2083-${String(seq).padStart(4, '0')}`;
  let disability = 'none';
  if (seq === 11) disability = 'low vision';
  if (seq === 60) disability = 'hearing impairment';
  const admissionYear = 2083 - (cls.grade - 1) - (rng() < 0.3 ? 1 : 0);
  const admissionBs = `${admissionYear}-01-${String(int(2, 15)).padStart(2, '0')}`;
  const motherTongue = seq === 48 ? null : surname.tongue;
  const transportRouteId = seq % 7 === 1 ? 1 : seq % 7 === 2 ? 2 : seq % 7 === 3 ? 3 : null;
  return {
    seq, classId: cls.id, className: cls.name, grade: cls.grade,
    admissionNo: `${SCHOOL.code}-2083-${String(seq).padStart(4, '0')}`,
    iemisUid, fullName, fullNameNp, gender: male ? 'male' : 'female', dobAd,
    rollNo, house: HOUSES[(seq - 1) % HOUSES.length], casteEthnicity: surname.caste,
    motherTongue, disability, guardianName, guardianRelation: male ? 'Father' : (rng() < 0.7 ? 'Father' : 'Mother'),
    guardianPhone: phone, address: `Ward 4, ${SCHOOL.palika}, ${SCHOOL.district}`,
    bloodGroup: pick(['A+', 'B+', 'O+', 'AB+', 'O-']), admissionBs,
    scholarshipPct: SCHOLARSHIPS[seq] || 0, transportRouteId, status: 'active'
  };
}

// ---------- main seed ----------
function main() {
  const passwordHash = hashPassword('demo1234');

  const summary = tx(() => {
    wipe();

    // 1. School profile
    run(
      `INSERT INTO school_settings (id, code, name, name_np, motto, type, address, ward, palika,
         district, province, phone, email, website, principal_name, established_bs,
         academic_year_bs, ay_start_ad, ay_end_ad, attendance_threshold)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      SCHOOL.code, SCHOOL.name, SCHOOL.name_np, SCHOOL.motto, SCHOOL.type, SCHOOL.address,
      SCHOOL.ward, SCHOOL.palika, SCHOOL.district, SCHOOL.province, SCHOOL.phone, SCHOOL.email,
      SCHOOL.website, SCHOOL.principal_name, SCHOOL.established_bs, SCHOOL.academic_year_bs,
      SCHOOL.ay_start_ad, SCHOOL.ay_end_ad, SCHOOL.attendance_threshold
    );

    // 2. Staff
    const staffByCode = new Map();
    for (const s of STAFF_DEFS) {
      const res = run(
        `INSERT INTO staff (employee_code, full_name, full_name_np, role_title, department, phone,
           email, qualification, joined_bs, monthly_salary, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        s.code, s.name, s.np, s.title, s.dept, s.phone, s.email, s.qualification, s.joined, s.salary
      );
      staffByCode.set(s.code, { id: Number(res.lastInsertRowid), ...s });
    }
    const adminStaff = staffByCode.get('EMP-001');
    const teacherStaff = staffByCode.get('EMP-002');
    const accountantStaff = staffByCode.get('EMP-007');

    // 3. Classes (10)
    const classes = [];
    for (let grade = 1; grade <= 10; grade += 1) {
      const name = `Grade ${grade} A`;
      const room = `Room ${100 + grade}`;
      const shift = grade === 8 ? 'morning' : 'day';
      const teacher = staffByCode.get(CLASS_TEACHER_CODES[grade - 1]);
      const res = run(
        `INSERT INTO classes (name, grade, section, shift, room, capacity, class_teacher_id)
         VALUES (?, ?, 'A', ?, ?, 40, ?)`,
        name, grade, shift, room, teacher.id
      );
      classes.push({ id: Number(res.lastInsertRowid), name, grade, section: 'A', shift, room, teacherId: teacher.id });
    }

    // 4. Subjects per grade
    const subjectsByGrade = new Map();
    for (const cls of classes) {
      const codes = cls.grade <= 5 ? ['NEP', 'ENG', 'MAT'] : ['NEP', 'ENG', 'MAT', 'SCI', 'SOC'];
      const list = [];
      for (const code of codes) {
        const def = SUBJECT_DEFS.find((d) => d.code === code);
        const teacher = staffByCode.get(TEACHER_BY_CODE[code]);
        const res = run(
          `INSERT INTO subjects (name, code, grade, full_marks, internal_max, external_max, pass_marks, credit_hours)
           VALUES (?, ?, ?, 100, 25, 75, 35, 3)`,
          def.name, code, cls.grade
        );
        list.push({ id: Number(res.lastInsertRowid), code, name: def.name, teacherId: teacher.id });
      }
      subjectsByGrade.set(cls.grade, list);
    }

    // 5. Transport routes
    const routes = [
      {
        name: 'Route 1 – Banepa Bazaar', bus: 'BA 2 PA 4101', driver: 'Dhan Bahadur Tamang',
        phone: '9841000201', helper: 'Mina Lama', stops: 'Banepa Chowk, Shanti Tole, Sanga Gate',
        time: '07:00', fee: 800
      },
      {
        name: 'Route 2 – Dhulikhel Road', bus: 'BA 2 PA 4102', driver: 'Krishna Bahadur Rai',
        phone: '9841000202', helper: 'Sita Gurung', stops: 'Dhulikhel Bus Park, Opi, Kaushaltar',
        time: '07:15', fee: 800
      },
      {
        name: 'Route 3 – Nala Village', bus: 'BA 2 PA 4103', driver: 'Gopal Shrestha',
        phone: '9841000203', helper: 'Ram Maya Magar', stops: 'Nala Gate, Tusal, Chhatre Deurali',
        time: '07:30', fee: 800
      }
    ];
    for (const r of routes) {
      run(
        `INSERT INTO transport_routes (route_name, bus_number, driver_name, driver_phone, helper_name,
           stops, departure_time, monthly_fee)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        r.name, r.bus, r.driver, r.phone, r.helper, r.stops, r.time, r.fee
      );
    }

    // 6. Students (102 total; Grade 8 A has 12, others 10)
    const students = [];
    let seq = 0;
    for (const cls of classes) {
      const count = cls.grade === 8 ? 12 : 10;
      for (let roll = 1; roll <= count; roll += 1) {
        seq += 1;
        const st = buildStudent(cls, seq, roll);
        const res = run(
          `INSERT INTO students (admission_no, iemis_uid, full_name, full_name_np, gender, dob_ad,
             blood_group, class_id, roll_no, house, caste_ethnicity, mother_tongue, disability,
             guardian_name, guardian_relation, guardian_phone, address, admission_bs,
             scholarship_pct, transport_route_id, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          st.admissionNo, st.iemisUid, st.fullName, st.fullNameNp, st.gender, st.dobAd,
          st.bloodGroup, st.classId, st.rollNo, st.house, st.casteEthnicity, st.motherTongue,
          st.disability, st.guardianName, st.guardianRelation, st.guardianPhone, st.address,
          st.admissionBs, st.scholarshipPct, st.transportRouteId, st.status
        );
        st.id = Number(res.lastInsertRowid);
        students.push(st);
      }
    }
    const nirajan = students.find((s) => s.seq === 71);
    const parent2Child = students.find((s) => s.seq === 42);
    if (!nirajan || !parent2Child || nirajan.id !== 71 || parent2Child.id !== 42) {
      throw new Error('Seed invariant failed: expected Nirajan Rai id 71 and parent2 child id 42');
    }

    // 7. User accounts
    const mkUser = (role, name, email, phone, staffId, studentId) => {
      const res = run(
        `INSERT INTO users (role, name, email, phone, password_hash, staff_id, student_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        role, name, email, phone, passwordHash, staffId, studentId
      );
      return Number(res.lastInsertRowid);
    };
    const adminId = mkUser('admin', adminStaff.name, 'admin@shiksha.test', adminStaff.phone, adminStaff.id, null);
    const teacherId = mkUser('teacher', teacherStaff.name, 'teacher@shiksha.test', teacherStaff.phone, teacherStaff.id, null);
    const accountantId = mkUser('accountant', accountantStaff.name, 'accountant@shiksha.test', accountantStaff.phone, accountantStaff.id, null);
    const parentId = mkUser('parent', nirajan.guardianName, 'parent@shiksha.test', nirajan.guardianPhone, null, nirajan.id);
    const parent2Id = mkUser('parent', parent2Child.guardianName, 'parent2@shiksha.test', parent2Child.guardianPhone, null, parent2Child.id);

    // 8. Timetable: 6 periods x 6 days (Sun–Fri) x 10 classes
    const insSlot = db.prepare(
      `INSERT INTO timetable_slots (class_id, day_of_week, period_no, start_time, end_time,
         subject_id, teacher_id, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const cls of classes) {
      const subs = subjectsByGrade.get(cls.grade);
      for (let day = 0; day <= 5; day += 1) {
        for (const period of PERIODS) {
          const sub = subs[(day + period.period_no - 1) % subs.length];
          insSlot.run(cls.id, day, period.period_no, period.start_time, period.end_time,
            sub.id, sub.teacherId, cls.room);
        }
      }
    }

    // 9. Attendance: last 24 non-Saturday days including today; Grade 8 A skips today
    const dates = [];
    let cursor = TODAY;
    while (dates.length < 24) {
      if (dayOfWeekAD(cursor) !== 6) dates.push(cursor);
      cursor = addDaysAD(cursor, -1);
    }
    const insAtt = db.prepare(
      `INSERT OR IGNORE INTO attendance (student_id, date_ad, status, marked_by, created_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const cls of classes) {
      const list = students.filter((s) => s.classId === cls.id);
      list.forEach((st, idx) => {
        const bias = idx === 3 ? 0.68 : idx === 6 ? 0.78 : idx === 0 ? 0.96 : 0.9 + rng() * 0.08;
        for (const date of dates) {
          if (cls.grade === 8 && date === TODAY) continue;
          let status = 'present';
          if (st.seq !== 71 && rng() > bias) {
            const roll = rng();
            status = roll < 0.55 ? 'absent' : roll < 0.8 ? 'late' : 'leave';
          }
          insAtt.run(st.id, date, status, teacherId, `${date} 04:30:00`);
        }
      });
    }

    // 10. Staff attendance (all active staff, same dates)
    const insStaffAtt = db.prepare(
      `INSERT OR IGNORE INTO staff_attendance (staff_id, date_ad, status, marked_by, created_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    const staffRows = [...staffByCode.values()];
    for (const member of staffRows) {
      for (const date of dates) {
        let status = 'present';
        if (rng() > 0.94) {
          const roll = rng();
          status = roll < 0.5 ? 'leave' : roll < 0.85 ? 'late' : 'absent';
        }
        insStaffAtt.run(member.id, date, status, adminId, `${date} 04:00:00`);
      }
    }

    // 11. Exams + marks (two terminal examinations)
    const examDefs = [
      { name: 'First Terminal Examination', term: 'Term 1', date: '2083-05-12' },
      { name: 'Second Terminal Examination', term: 'Term 2', date: '2083-09-05' }
    ];
    const exams = [];
    for (const e of examDefs) {
      const res = run(
        `INSERT INTO exams (name, term, exam_date_bs, published, created_at) VALUES (?, ?, ?, 1, ?)`,
        e.name, e.term, e.date, `${TODAY} 03:00:00`
      );
      exams.push({ id: Number(res.lastInsertRowid), ...e });
    }
    const insMark = db.prepare(
      `INSERT INTO marks (exam_id, student_id, subject_id, internal, external, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const abilityPattern = [0.86, 0.62, 0.74, 0.91, 0.55, 0.79, 0.68, 0.83, 0.72, 0.8, 0.7, 0.88];
    classes.forEach((cls, classIndex) => {
      const subs = subjectsByGrade.get(cls.grade);
      const list = students.filter((s) => s.classId === cls.id);
      list.forEach((st, i) => {
        let ability = abilityPattern[(i + classIndex * 4) % abilityPattern.length];
        if (st.seq === 97) ability = 0.3; // clear fail in Grade 10 A
        if (st.seq === 71) ability = 0.92; // Nirajan — strong student
        for (const exam of exams) {
          for (const sub of subs) {
            const internal = clamp(Math.round(25 * (ability + (rng() - 0.5) * 0.14 + 0.04)), 4, 25);
            const external = clamp(Math.round(75 * (ability + (rng() - 0.5) * 0.18)), 6, 75);
            insMark.run(exam.id, st.id, sub.id, internal, external, `${TODAY} 03:05:00`);
          }
        }
      });
    });

    // 12. Fee structures
    const fs = (name, category, grade, amount, frequency) => run(
      `INSERT INTO fee_structures (name, category, grade, amount, frequency, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      name, category, grade, amount, frequency
    );
    for (let grade = 1; grade <= 10; grade += 1) {
      const amount = grade <= 5 ? 1500 : grade <= 8 ? 2000 : 2500;
      fs(`Tuition – Grade ${grade}`, 'tuition', grade, amount, 'monthly');
    }
    fs('Examination Fee – Terminal', 'exam', null, 500, 'term');
    fs('Laboratory Fee', 'lab', null, 300, 'monthly');
    fs('Library Fee', 'library', null, 200, 'annual');
    fs('Transport Fee', 'transport', null, 800, 'monthly');

    // 13. Invoices + payments (Kartik & Mangsir tuition and exam fee)
    const tuitionFor = (grade) => (grade <= 5 ? 1500 : grade <= 8 ? 2000 : 2500);
    const insInvoice = db.prepare(
      `INSERT INTO invoices (student_id, title, category, period_bs, gross_amount, discount_amount,
         amount, due_date_bs, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insPayment = db.prepare(
      `INSERT INTO payments (invoice_id, student_id, amount, method, reference, receipt_no, paid_at, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    let receiptSeq = 0;
    const methodFor = (roll) => {
      if (roll < 0.42) return 'cash';
      if (roll < 0.62) return 'esewa';
      if (roll < 0.78) return 'khalti';
      if (roll < 0.9) return 'fonepay';
      return 'bank';
    };
    const refFor = (method) => {
      if (method === 'cash') return null;
      const token = String(Math.floor(rng() * 0xffffffff).toString(16).toUpperCase()).padStart(8, '0');
      return `${method.toUpperCase()}-${token}`;
    };
    const makePayment = (invoiceId, st, amount) => {
      if (amount <= 0.005) return;
      const method = methodFor(rng());
      receiptSeq += 1;
      const paidDate = addDaysAD(TODAY, -int(1, 24));
      const hh = String(int(8, 16)).padStart(2, '0');
      const mm = String(int(0, 59)).padStart(2, '0');
      insPayment.run(
        invoiceId, st.id, round2(amount), method, refFor(method),
        `R-2083-${String(receiptSeq).padStart(5, '0')}`, `${paidDate} ${hh}:${mm}:00`, accountantId
      );
    };
    const invoiceIds = [];
    const addInvoice = (st, title, category, periodBs, gross, dueDateBs) => {
      const discount = round2((gross * st.scholarshipPct) / 100);
      const net = round2(Math.max(0, gross - discount));
      const res = insInvoice.run(
        st.id, title, category, periodBs, round2(gross), discount, net, dueDateBs, `${TODAY} 02:00:00`
      );
      const id = Number(res.lastInsertRowid);
      invoiceIds.push(id);
      return { id, net };
    };
    for (const st of students) {
      const monthly = tuitionFor(st.grade);
      const kartik = addInvoice(st, 'Tuition fee – Kartik 2083', 'tuition', '2083-07', monthly, '2083-08-05');
      if (rng() < 0.8) makePayment(kartik.id, st, kartik.net);

      const mangsir = addInvoice(st, 'Tuition fee – Mangsir 2083', 'tuition', '2083-08', monthly, '2083-09-25');
      const roll = rng();
      if (roll < 0.55) makePayment(mangsir.id, st, mangsir.net);
      else if (roll < 0.72) makePayment(mangsir.id, st, Math.min(mangsir.net, Math.round(mangsir.net * 0.5)));

      const exam = addInvoice(st, 'First Terminal Examination fee – 2083', 'exam', '2083-06', 500, '2083-06-05');
      if (rng() < 0.7) makePayment(exam.id, st, exam.net);
    }

    // 14. Expenses (~10)
    const expenseDefs = [
      ['Teacher and staff salary – Mangsir 2083', 'salary', 486000, 'bank', 'Staff payroll', -15, 'Monthly payroll for 9 staff members'],
      ['Electricity bill – NEA', 'utilities', 18450, 'bank', 'Nepal Electricity Authority', -12, 'Mangsir 2083 meter reading'],
      ['Drinking water – jar supply', 'utilities', 4200, 'cash', 'Himalaya Water Supply', -10, '40 jars for staff room and classrooms'],
      ['Classroom furniture repair', 'maintenance', 12600, 'cash', 'Local carpenter – Ward 4', -9, 'Repaired benches in Grades 4 and 6'],
      ['Science lab supplies', 'supplies', 9800, 'cash', 'Shrestha Scientific Store', -7, 'Chemicals, gloves and glassware'],
      ['Annual sports day expenses', 'events', 23500, 'cash', 'Sports Committee', -5, 'Medals, banners and refreshments'],
      ['School bus diesel', 'transport', 16000, 'cash', 'Banepa Fuel Station', -4, 'Fuel for three routes'],
      ['Stationery and exam paper printing', 'supplies', 15750, 'bank', 'Sagarmatha Press', -3, 'Second terminal exam question papers'],
      ['Library book purchase', 'supplies', 22400, 'bank', 'Book Mandir Kathmandu', -2, 'Nepali and English readers'],
      ['Internet and telephone bill', 'utilities', 6400, 'esewa', 'WorldLink Communications', -1, 'Monthly fibre internet and landline']
    ];
    for (const [title, category, amount, method, vendor, dayOffset, notes] of expenseDefs) {
      run(
        `INSERT INTO expenses (title, category, amount, method, vendor, expense_date_bs, notes, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
        title, category, amount, method, vendor, bsShort(addDaysAD(TODAY, dayOffset)), notes, accountantId
      );
    }

    // 15. Library books (12) + loans (7)
    const bookDefs = [
      ['978-9937-1-0001', 'Muna Madan', 'Laxmi Prasad Devkota', 'Nepali Literature', 'A-1', 6],
      ['978-9937-1-0002', 'Shirish ko Phool', 'Parijat', 'Nepali Literature', 'A-2', 4],
      ['978-9937-1-0003', 'Palpasa Cafe', 'Narayan Wagle', 'Nepali Literature', 'A-3', 5],
      ['978-9937-1-0004', 'Seto Dharti', 'Amar Neupane', 'Nepali Literature', 'A-4', 3],
      ['978-019-4-42001', 'Oxford Secondary Mathematics 8', 'Oxford University Press', 'Mathematics', 'B-1', 10],
      ['978-9937-2-0011', 'Science and Technology – Grade 8', 'CDC Nepal', 'Science', 'B-2', 8],
      ['978-9937-2-0012', 'Science and Technology – Grade 10', 'CDC Nepal', 'Science', 'B-3', 8],
      ['978-9937-2-0013', 'Hamro Serofero – Grade 6', 'CDC Nepal', 'Social Studies', 'C-1', 6],
      ['978-9937-3-0021', 'English Grammar in Use', 'Raymond Murphy', 'English', 'C-2', 5],
      ['978-9937-3-0022', 'Nepali Byakaran – Grade 9', 'CDC Nepal', 'Nepali', 'C-3', 7],
      ['978-9937-4-0031', 'The Panchatantra', 'Vishnu Sharma', 'Story Books', 'D-1', 4],
      ['978-9937-4-0032', 'Children’s Encyclopedia of Nepal', 'Pustak Prakashan', 'Reference', 'D-2', 2]
    ];
    const insBook = db.prepare(
      `INSERT INTO library_books (isbn, title, author, category, shelf, total_copies, available_copies)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const [isbn, title, author, category, shelf, copies] of bookDefs) {
      insBook.run(isbn, title, author, category, shelf, copies, copies);
    }
    const insLoan = db.prepare(
      `INSERT INTO library_loans (book_id, borrower_type, student_id, staff_id, issued_date_ad,
         due_date_ad, returned_date_ad, fine_amount, status, issued_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const rel = (offset) => addDaysAD(TODAY, offset);
    // Borrowed: on time
    insLoan.run(5, 'student', nirajan.id, null, rel(-10), rel(4), null, 0, 'borrowed', adminId);
    // Borrowed: overdue by 6 days (accrued fine shown on dashboard)
    insLoan.run(2, 'student', parent2Child.id, null, rel(-20), rel(-6), null, 0, 'borrowed', adminId);
    // Borrowed: due soon
    insLoan.run(3, 'student', 88, null, rel(-9), rel(5), null, 0, 'borrowed', adminId);
    // Returned: 6 days late → NPR 30 fine
    insLoan.run(4, 'student', 15, null, rel(-30), rel(-16), rel(-10), 30, 'returned', adminId);
    // Returned: on time
    insLoan.run(1, 'student', 60, null, rel(-25), rel(-11), rel(-12), 0, 'returned', adminId);
    // Returned: 6 days late → NPR 30 fine (staff borrower)
    insLoan.run(6, 'staff', null, staffByCode.get('EMP-005').id, rel(-35), rel(-21), rel(-15), 30, 'returned', adminId);
    // Borrowed: due in 9 days
    insLoan.run(7, 'student', 97, null, rel(-5), rel(9), null, 0, 'borrowed', adminId);
    run(
      `UPDATE library_books SET available_copies = MAX(0, total_copies - (
         SELECT COUNT(*) FROM library_loans l
         WHERE l.book_id = library_books.id AND l.status = 'borrowed'
       ))`
    );

    // 16. Notices (~6)
    const noticeDefs = [
      ['Second Terminal Examination routine published', 'exam', 'all', rel(7), 1,
        'The routine for the Second Terminal Examination (2083-09-05 onwards) is now available on the notice board and the parent portal. Students must bring their admit cards.'],
      ['Parent–Teacher Meeting for Grades 6–10', 'ptm', 'all', rel(3), 1,
        'A Parent–Teacher Meeting is scheduled for Sunday at 10:00 AM in the school hall. Please meet the class teacher to discuss your child’s progress.'],
      ['Annual Sports Day', 'event', 'all', rel(10), 0,
        'The Annual Sports Day will be held on the school ground. Students should report at 8:00 AM in their house T-shirts. Parents are welcome.'],
      ['Library book return reminder', 'general', 'students_parents', null, 0,
        'All borrowed library books must be returned before the terminal examination. Overdue books carry a fine of NPR 5 per day.'],
      ['Staff meeting on Sunday', 'general', 'staff', rel(1), 0,
        'All teaching and non-teaching staff are requested to attend a short staff meeting in the staff room at 9:30 AM on Sunday.'],
      ['Winter vacation notice', 'holiday', 'all', rel(14), 0,
        'The school will remain closed for winter vacation from the date mentioned above. Classes will resume on the first Sunday after vacation.']
    ];
    for (const [title, category, audience, eventDate, pinned, body] of noticeDefs) {
      run(
        `INSERT INTO notices (title, category, audience, event_date_bs, body, pinned, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        title, category, audience, eventDate ? bsShort(eventDate) : null, body, pinned, adminId,
        `${TODAY} 01:30:00`
      );
    }

    // 17. Homework (~6)
    const hwDefs = [
      [8, 'MAT', 'Algebra practice set 4', 'Solve exercises 4.1 to 4.3 from the textbook. Show all steps clearly in your exercise book.', rel(-1), rel(2), 'open', adminId],
      [8, 'SCI', 'Chapter 9 questions', 'Answer the short questions at the end of Chapter 9 (Force and Motion) in full sentences.', rel(-2), rel(4), 'open', adminId],
      [10, 'SCI', 'Chemical equations worksheet', 'Balance the 10 chemical equations on the worksheet and write the type of each reaction.', rel(-1), rel(1), 'open', adminId],
      [5, 'ENG', 'Write a short essay on My Village', 'Write about 150 words describing your village, its people and surroundings.', rel(-4), rel(-2), 'open', adminId],
      [9, 'NEP', 'Poem recitation preparation', 'Memorise the poem “Gaun” and be ready to recite it in class on Sunday.', rel(0), rel(3), 'open', adminId],
      [6, 'MAT', 'Fractions revision', 'Complete the fractions worksheet distributed in class. This assignment is now closed.', rel(-10), rel(-4), 'closed', adminId]
    ];
    for (const [grade, code, title, description, assigned, due, status] of hwDefs) {
      const cls = classes.find((c) => c.grade === grade);
      const sub = subjectsByGrade.get(grade).find((s) => s.code === code);
      run(
        `INSERT INTO homework (class_id, subject_id, teacher_id, title, description, assigned_date_bs,
           due_date_bs, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cls.id, sub.id, sub.teacherId, title, description, bsShort(assigned), bsShort(due), status,
        `${TODAY} 03:10:00`
      );
    }

    // 18. Messages (~6)
    const insMessage = db.prepare(
      `INSERT INTO messages (student_id, channel, recipient, body, status, created_by, created_at)
       VALUES (?, ?, ?, ?, 'sent', ?, ?)`
    );
    const globalLabel = `All parents – ${SCHOOL.name}`;
    insMessage.run(null, 'sms', globalLabel,
      'Dear parents, the Second Terminal Examination routine has been published. Please check the notice board or the parent portal for the full routine.',
      adminId, `${addDaysAD(TODAY, -5)} 01:00:00`);
    insMessage.run(null, 'whatsapp', globalLabel,
      'A Parent–Teacher Meeting is scheduled for Sunday at 10:00 AM in the school hall. Your presence is requested.',
      adminId, `${addDaysAD(TODAY, -4)} 01:15:00`);
    insMessage.run(null, 'push', globalLabel,
      'The school will remain closed for winter vacation as per the notice. Classes resume on the first Sunday after vacation.',
      adminId, `${addDaysAD(TODAY, -3)} 01:30:00`);
    insMessage.run(nirajan.id, 'sms', nirajan.guardianPhone,
      `Fee reminder: the Mangsir 2083 tuition fee for ${nirajan.fullName} (NPR 1500 after 25% scholarship) is due on 2083-09-25. Please pay at the school counter or via eSewa/Khalti/Fonepay.`,
      adminId, `${addDaysAD(TODAY, -2)} 02:00:00`);
    insMessage.run(parent2Child.id, 'sms', parent2Child.guardianPhone,
      `Fee reminder: the Mangsir 2083 tuition fee for ${parent2Child.fullName} is due on 2083-09-25. Please visit the school office for details.`,
      adminId, `${addDaysAD(TODAY, -2)} 02:10:00`);
    insMessage.run(88, 'whatsapp', `98${String(41000000 + 88)}`,
      'Absence alert: your child was marked absent yesterday. Please contact the class teacher if this was unexpected.',
      teacherId, `${addDaysAD(TODAY, -1)} 04:00:00`);

    // 19. Audit log samples
    const auditRows = [
      [adminId, 'exam.create', 'exam', exams[0].id, `First Terminal Examination (Term 1, ${exams[0].date})`, -7, '03:00:00'],
      [adminId, 'exam.create', 'exam', exams[1].id, `Second Terminal Examination (Term 2, ${exams[1].date})`, -6, '03:10:00'],
      [accountantId, 'invoice.generate', 'invoices', null, `Generated ${invoiceIds.length} fee invoices for BS 2083 (Kartik, Mangsir and exam fee)`, -5, '02:00:00'],
      [adminId, 'iemis.export', 'iemis', null, 'Exported IEMIS CSV for 102 active students (3 with validation issues)', -4, '03:30:00'],
      [accountantId, 'expense.create', 'expense', null, 'Recorded staff salary for Mangsir 2083 – NPR 486000', -15, '05:00:00'],
      [adminId, 'library.issue', 'library_loan', 1, 'Issued “Science and Technology – Grade 8” to Nirajan Rai, due in 14 days', -10, '04:00:00'],
      [adminId, 'notice.create', 'notice', 1, 'Published notice “Second Terminal Examination routine published”', -5, '01:30:00'],
      [adminId, 'auth.login', 'user', adminId, 'Signed in', 0, '01:00:00']
    ];
    for (const [userId, action, entity, entityId, detail, dayOffset, time] of auditRows) {
      run(
        `INSERT INTO audit_logs (user_id, action, entity, entity_id, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        userId, action, entity, entityId, detail, `${addDaysAD(TODAY, dayOffset)} ${time}`
      );
    }

    return {
      adminId, teacherId, accountantId, parentId, parent2Id, nirajan, parent2Child,
      invoiceCount: invoiceIds.length, paymentCount: receiptSeq
    };
  });

  const counts = {
    classes: get('SELECT COUNT(*) AS n FROM classes').n,
    students: get('SELECT COUNT(*) AS n FROM students').n,
    staff: get('SELECT COUNT(*) AS n FROM staff').n,
    users: get('SELECT COUNT(*) AS n FROM users').n,
    subjects: get('SELECT COUNT(*) AS n FROM subjects').n,
    timetable_slots: get('SELECT COUNT(*) AS n FROM timetable_slots').n,
    attendance: get('SELECT COUNT(*) AS n FROM attendance').n,
    staff_attendance: get('SELECT COUNT(*) AS n FROM staff_attendance').n,
    exams: get('SELECT COUNT(*) AS n FROM exams').n,
    marks: get('SELECT COUNT(*) AS n FROM marks').n,
    fee_structures: get('SELECT COUNT(*) AS n FROM fee_structures').n,
    invoices: get('SELECT COUNT(*) AS n FROM invoices').n,
    payments: get('SELECT COUNT(*) AS n FROM payments').n,
    expenses: get('SELECT COUNT(*) AS n FROM expenses').n,
    library_books: get('SELECT COUNT(*) AS n FROM library_books').n,
    library_loans: get('SELECT COUNT(*) AS n FROM library_loans').n,
    notices: get('SELECT COUNT(*) AS n FROM notices').n,
    homework: get('SELECT COUNT(*) AS n FROM homework').n,
    messages: get('SELECT COUNT(*) AS n FROM messages').n
  };
  console.log('Shiksha EMS seed complete:', counts);
  console.log(`Today (NPT): ${TODAY} (BS ${bsShort(TODAY)})`);
  console.log(`- ${SCHOOL.name} (${SCHOOL.code}) — ${counts.students} students, ${counts.classes} classes, ${counts.staff} staff`);
  console.log(`- Parent portal demo child: ${summary.nirajan.fullName} (${summary.nirajan.className}, roll ${summary.nirajan.rollNo}, id ${summary.nirajan.id})`);
  console.log(`- Second parent demo child: ${summary.parent2Child.fullName} (${summary.parent2Child.className}, roll ${summary.parent2Child.rollNo}, id ${summary.parent2Child.id})`);
  console.log('Demo accounts (password: demo1234):');
  console.log('  admin@shiksha.test       Kamala Adhikari — Principal (admin)');
  console.log('  teacher@shiksha.test     Prakash Bhattarai — Mathematics teacher');
  console.log('  accountant@shiksha.test  Sita Karki — Accountant');
  console.log('  parent@shiksha.test      Hari Prasad Rai — parent of Nirajan Rai, Grade 8 A');
  console.log('  parent2@shiksha.test     Ram Bahadur Magar — parent of Aayusha Magar, Grade 5 A');
}

main();
db.close();
