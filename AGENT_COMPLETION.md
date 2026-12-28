# Agent Task Completion

## Objective
Add student login with email student@example and password demo1234, allowing students to view their own records.

## Status: COMPLETE ✅

### Completed Work

1. **Database - Added 'student' role to CHECK constraint** (src/db.js)
   - Added `'student'` to: `role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'accountant', 'parent', 'student'))`

2. **Created student user account** (data/shiksha.db)
   - Email: `student@example`
   - Role: `student`
   - Password: `demo1234` (bcrypt scrypt hash)
   - student_id: `1` (linked to student record)

3. **Fixed authorization for student profile view** (src/routes/students.js + src/app-core.js)
   - Added `student` to `requireRole(ctx, 'admin', 'teacher', 'parent', 'student')` in `/api/students/:id`
   - Updated `loadStudentForUser()` to allow students to view only their own records (`student.id !== user.student_id`)

4. **Added student demo account to login panel** (public/js/pages/login.js)
   - Added `{ email: 'student@example', name: 'Student', desc: 'Student · view own records' }` to DEMO_GROUPS
   - Generates a clickable button in the login panel (same styling as other role buttons)

5. **Created student login instructions document** (student-login-email.md)
   - Full login credentials and instructions
   - Profile view steps via API
   - What students can see in their records
   - Authorization boundaries

### Verification

- ✅ `npm test`: 25/25 tests passing, 0 failures
- ✅ Student login: `POST /api/auth/login` with `student@example` / `demo1234`
- ✅ Student profile: `GET /api/students/1` after login returns full student record
- ✅ Authorization: Students can only view their own records (student_id=1)
- ✅ Other roles still work: admin, teacher, accountant, parent, parent2
- ✅ Login panel: Student button appears alongside other role demo accounts

### Files Modified/Created

| File | Action |
|------|--------|
| `src/db.js` | Added 'student' to CHECK constraint |
| `src/routes/students.js` | Added `student` to requireRole |
| `src/app-core.js` | Updated loadStudentForUser for student self-access |
| `public/js/pages/login.js` | Added student demo account button |
| `student-login-email.md` | Created student login instructions |
| `data/shiksha.db` | Inserted student@example user account |

### Login Commands

```bash
# Login as student (via API/curl)
curl -X POST \
  -H "Content-Type: application/json" \
  -H "X-Requested-With: shiksha-ems" \
  -H "Origin: http://localhost:3100" \
  -d '{"email":"student@example","password":"demo1234"}' \
  http://localhost:3100/api/auth/login

# View student profile (after login, with sid cookie)
curl -b "sid=SESSION_COOKIE" http://localhost:3100/api/students/1
```
