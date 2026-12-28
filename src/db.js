import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH || resolve(__dirname, '..', 'data', 'shiksha.db');

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
export function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}
export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function initSchema() {
  // If an older multi-school DB file exists on disk, reset cleanly for the single-school schema.
  const hasLegacy = get("SELECT name FROM sqlite_master WHERE type='table' AND name='schools'");
  const hasSingle = get("SELECT name FROM sqlite_master WHERE type='table' AND name='school_settings'");
  if (hasLegacy && !hasSingle) {
    db.exec('PRAGMA foreign_keys = OFF;');
    const tables = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    for (const t of tables) db.exec(`DROP TABLE IF EXISTS "${t.name}"`);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS school_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      name_np TEXT,
      motto TEXT,
      type TEXT NOT NULL DEFAULT 'institutional' CHECK (type IN ('community', 'institutional')),
      address TEXT,
      ward INTEGER,
      palika TEXT,
      district TEXT,
      province TEXT,
      phone TEXT,
      email TEXT,
      website TEXT,
      principal_name TEXT,
      established_bs TEXT,
      academic_year_bs TEXT NOT NULL,
      ay_start_ad TEXT NOT NULL,
      ay_end_ad TEXT NOT NULL,
      attendance_threshold INTEGER NOT NULL DEFAULT 85
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      full_name_np TEXT,
      role_title TEXT NOT NULL,
      department TEXT NOT NULL CHECK (department IN ('teaching', 'administration', 'accounts', 'library', 'transport', 'support')),
      phone TEXT,
      email TEXT,
      qualification TEXT,
      joined_bs TEXT,
      monthly_salary REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      grade INTEGER NOT NULL,
      section TEXT NOT NULL DEFAULT 'A',
      shift TEXT NOT NULL DEFAULT 'day' CHECK (shift IN ('morning', 'day')),
      room TEXT,
      capacity INTEGER NOT NULL DEFAULT 40,
      class_teacher_id INTEGER REFERENCES staff(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transport_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      route_name TEXT NOT NULL UNIQUE,
      bus_number TEXT NOT NULL,
      driver_name TEXT NOT NULL,
      driver_phone TEXT,
      helper_name TEXT,
      stops TEXT NOT NULL,
      departure_time TEXT,
      monthly_fee REAL NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admission_no TEXT UNIQUE,
      iemis_uid TEXT UNIQUE,
      full_name TEXT NOT NULL,
      full_name_np TEXT,
      gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other')),
      dob_ad TEXT,
      blood_group TEXT,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      roll_no INTEGER,
      house TEXT,
      caste_ethnicity TEXT,
      mother_tongue TEXT,
      disability TEXT NOT NULL DEFAULT 'none',
      guardian_name TEXT,
      guardian_relation TEXT,
      guardian_phone TEXT,
      address TEXT,
      admission_bs TEXT,
      scholarship_pct REAL NOT NULL DEFAULT 0 CHECK (scholarship_pct >= 0 AND scholarship_pct <= 100),
      transport_route_id INTEGER REFERENCES transport_routes(id) ON DELETE SET NULL,
      medical_notes TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'transferred', 'graduated', 'dropped')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'accountant', 'parent', 'student')),
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      grade INTEGER,
      full_marks INTEGER NOT NULL DEFAULT 100,
      internal_max INTEGER NOT NULL DEFAULT 25,
      external_max INTEGER NOT NULL DEFAULT 75,
      pass_marks INTEGER NOT NULL DEFAULT 35,
      credit_hours REAL NOT NULL DEFAULT 3,
      UNIQUE (code, grade)
    );

    CREATE TABLE IF NOT EXISTS timetable_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 5),
      period_no INTEGER NOT NULL CHECK (period_no BETWEEN 1 AND 8),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      room TEXT,
      UNIQUE (class_id, day_of_week, period_no)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      date_ad TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late', 'leave')),
      remarks TEXT,
      marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (student_id, date_ad)
    );

    CREATE TABLE IF NOT EXISTS staff_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      date_ad TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late', 'leave')),
      remarks TEXT,
      marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (staff_id, date_ad)
    );

    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      assigned_date_bs TEXT NOT NULL,
      due_date_bs TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      term TEXT,
      exam_date_bs TEXT,
      published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      internal REAL NOT NULL DEFAULT 0,
      external REAL NOT NULL DEFAULT 0,
      remarks TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (exam_id, student_id, subject_id)
    );

    CREATE TABLE IF NOT EXISTS fee_structures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'tuition' CHECK (category IN ('tuition', 'exam', 'lab', 'transport', 'library', 'other')),
      grade INTEGER,
      amount REAL NOT NULL CHECK (amount > 0),
      frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'term', 'annual', 'one_time')),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'tuition',
      period_bs TEXT,
      gross_amount REAL NOT NULL CHECK (gross_amount > 0),
      discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      amount REAL NOT NULL CHECK (amount >= 0),
      due_date_bs TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      amount REAL NOT NULL CHECK (amount > 0),
      method TEXT NOT NULL CHECK (method IN ('cash', 'esewa', 'khalti', 'fonepay', 'bank')),
      reference TEXT,
      receipt_no TEXT NOT NULL UNIQUE,
      paid_at TEXT NOT NULL DEFAULT (datetime('now')),
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('salary', 'utilities', 'maintenance', 'supplies', 'events', 'transport', 'other')),
      amount REAL NOT NULL CHECK (amount > 0),
      method TEXT NOT NULL DEFAULT 'bank' CHECK (method IN ('cash', 'esewa', 'khalti', 'fonepay', 'bank')),
      vendor TEXT,
      expense_date_bs TEXT NOT NULL,
      notes TEXT,
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS library_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      isbn TEXT,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      category TEXT NOT NULL,
      shelf TEXT,
      total_copies INTEGER NOT NULL DEFAULT 1 CHECK (total_copies >= 1),
      available_copies INTEGER NOT NULL DEFAULT 1 CHECK (available_copies >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS library_loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
      borrower_type TEXT NOT NULL CHECK (borrower_type IN ('student', 'staff')),
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE,
      issued_date_ad TEXT NOT NULL,
      due_date_ad TEXT NOT NULL,
      returned_date_ad TEXT,
      fine_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'borrowed' CHECK (status IN ('borrowed', 'returned')),
      issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'exam', 'holiday', 'event', 'ptm')),
      audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'staff', 'students_parents')),
      event_date_bs TEXT,
      body TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
      channel TEXT NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'push')),
      recipient TEXT,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      entity TEXT,
      entity_id INTEGER,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date_ad);
    CREATE INDEX IF NOT EXISTS idx_staff_att_date ON staff_attendance(date_ad);
    CREATE INDEX IF NOT EXISTS idx_timetable_class ON timetable_slots(class_id, day_of_week);
    CREATE INDEX IF NOT EXISTS idx_homework_class ON homework(class_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_student ON invoices(student_id);
    CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_loans_status ON library_loans(status);
    CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
  `);
}

initSchema();
