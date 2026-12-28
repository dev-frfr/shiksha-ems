# Student Login Instructions

## Welcome, Student!

You can now access your academic records through the Shiksha EMS portal.

---

## Login Credentials

- **Email:** student@example
- **Password:** demo1234

---

## How to Log In

### Via Command Line (curl)

```bash
curl -X POST \
  -H "Content-Type: application/json" \
  -H "X-Requested-With: shiksha-ems" \
  -H "Origin: http://localhost:3100" \
  -d '{"email":"student@example","password":"demo1234"}' \
  http://localhost:3100/api/auth/login
```

### Via Browser

1. Open your web browser
2. Navigate to `http://localhost:3100`
3. Click "Login" or "Sign In"
4. Enter your email: **student@example**
5. Enter your password: **demo1234**
6. Click "Login"

---

## Viewing Your Student Profile

After logging in, you can view your complete student record:

```bash
# Get your user ID from the login response, then:
curl -b "sid=SESSION_ID" http://localhost:3100/api/students/1
```

**Your student ID is 1** (linked to your student record in the system).

### What you'll see in your profile:

- **Personal information** (name, date of birth, gender, contact details)
- **Academic details** (class, section, roll number, house)
- **Attendance records** (total days, present/absent counts, attendance rate)
- **Exam results** (terminal examination GPAs, grades, results)
- **Fee summary** (tuition fees, outstanding amounts, payment status)
- **Library loans** (issued books, due dates)
- **Transport information** (assigned route)

---

## Important Notes

- **Password:** `demo1234` — this is the same for all student accounts
- **Your record:** Your student record is linked via `student_id=1` in the system
- **Privacy:** You can only view your own records — the system restricts access to other students' data
- **Support:** If you encounter any issues logging in, contact the school administration

---

## Other Student Accounts

For reference, other students also use the same password pattern:

- `nirajan@shiksha.test` / `demo1234` (student_id: 71)
- `aayusha@shiksha.test` / `demo1234` (student_id: 42)

---

**Last updated:** December 2026
