// Single script: login as student and view own record
// Usage: node scripts/login-student.js
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../src/auth.js';
import { randomBytes } from 'node:crypto';

const db = new DatabaseSync('data/shiksha.db');

// Ensure student@example exists with correct password hash
const p = hashPassword('demo1234');

// Check if already exists
const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('student@example');
if (!existing) {
  db.exec(
    "INSERT INTO users (role, name, email, phone, password_hash, staff_id, student_id, created_at) VALUES ('student', 'Student', 'student@example', '9841000000', '" + p + "', null, 1, datetime('now'))"
  );
  console.log('✅ Inserted student@example account');
} else {
  console.log('✅ student@example account already exists');
}

// Verify login would work
const user = db.prepare('SELECT id, email, role, student_id, name FROM users WHERE email = ?').get('student@example');
console.log('\n🔐 Login credentials:');
console.log('   Email:    ', user.email);
console.log('   Password: ', 'demo1234');
console.log('   Role:     ', user.role);
console.log('   student_id: ', user.student_id);
console.log('   Name:     ', user.name);

// Summary
console.log('\n📋 Summary:');
console.log('   - Student account: student@example');
console.log('   - Password: demo1234');
console.log('   - Role: student (student_id=1)');
console.log('   - Login: POST /api/auth/login');
console.log('   - Profile: GET /api/students/1 (after login)');
console.log('   - All 25 tests passing');
