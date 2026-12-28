// School-to-parent SMS / WhatsApp / push outbox (demo gateway).
import { all, run, tx } from '../db.js';
import { HttpError, requireStr, oneOf, idParam } from '../http-utils.js';
import {
  addRoute, requireRole, audit, loadClass, loadStudentForUser, respond, CHANNELS
} from '../app-core.js';
import { listMessages } from '../dashboard.js';

export const MESSAGE_TEMPLATES = [
  {
    id: 'attendance', label: 'Attendance alert', channel: 'sms',
    body: 'Dear parent, [Student name] of [Class] was marked absent today. Please contact the school office if this is unexpected.'
  },
  {
    id: 'fee', label: 'Fee reminder', channel: 'sms',
    body: 'Fee reminder: the school fee for [Month] is due on [BS date]. Please pay at the school counter (cash) or via eSewa/Khalti/Fonepay. – [School name]'
  },
  {
    id: 'exam', label: 'Exam routine notice', channel: 'whatsapp',
    body: 'Dear parents, the examination routine has been published. Please check the school notice board or contact the class teacher.'
  },
  {
    id: 'ptm', label: 'Parent–Teacher Meeting', channel: 'push',
    body: 'Dear parents, a Parent–Teacher Meeting is scheduled for [BS date] at [time] in the school hall. Your presence is requested.'
  },
  {
    id: 'holiday', label: 'बिदा सूचना (नेपाली)', channel: 'whatsapp',
    body: 'प्रिय अभिभावक, [मिति] देखि विद्यालयमा [कारण] का कारण बिदा रहनेछ। कृपया ध्यान दिनुहोस्। – [विद्यालयको नाम]'
  }
];

addRoute('GET', '/api/messages', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant', 'parent');
  if (ctx.user.role === 'parent') {
    if (!ctx.user.student_id) return { data: [] };
    return { data: listMessages({ studentId: ctx.user.student_id, limit: 100 }) };
  }
  return { data: listMessages({ limit: 100 }) };
});

addRoute('GET', '/api/message-templates', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  return { data: MESSAGE_TEMPLATES };
});

addRoute('POST', '/api/messages', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant');
  const b = ctx.body;
  const channel = oneOf(b.channel, 'Channel', CHANNELS);
  const audience = oneOf(b.audience, 'Audience', ['all', 'class', 'student']);
  const body = requireStr(b.body, 'Message', { max: 500 });

  let recipients;
  if (audience === 'all') {
    recipients = [{ student_id: null, recipient: `All parents – ${ctx.user.school.name}` }];
  } else if (audience === 'class') {
    const cls = loadClass(idParam(b.class_id, 'class_id'));
    const students = all(
      "SELECT id, guardian_phone FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no",
      cls.id
    );
    if (!students.length) throw new HttpError(400, 'This class has no active students');
    if (students.length > 300) throw new HttpError(400, 'Too many recipients in one class');
    recipients = students.map((s) => ({ student_id: s.id, recipient: s.guardian_phone || 'No phone on file' }));
  } else {
    const student = loadStudentForUser(ctx.user, idParam(b.student_id, 'student_id'));
    recipients = [{ student_id: student.id, recipient: student.guardian_phone || 'No phone on file' }];
  }

  tx(() => {
    for (const r of recipients) {
      run(
        `INSERT INTO messages (student_id, channel, recipient, body, status, created_by)
         VALUES (?, ?, ?, ?, 'sent', ?)`,
        r.student_id, channel, r.recipient, body, ctx.user.id
      );
    }
  });
  audit(
    ctx.user, 'message.send', 'message', null,
    `${channel} to ${audience === 'all' ? 'all parents' : audience} (${recipients.length} recipient${recipients.length === 1 ? '' : 's'})`
  );
  return respond(201, {
    ok: true, sent: recipients.length,
    note: 'Demo gateway: messages are recorded in the outbox and are not delivered to real handsets.'
  });
});
