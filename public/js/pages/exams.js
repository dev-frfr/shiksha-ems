// Shiksha EMS — examinations and marks entry with live NEB letter grading.
import {
  get, post, esc, num, fmtPct, gradeFor, gradeClass, FALLBACK_BANDS, plural
} from '../api.js';
import { icon, openModal, setBusy, showFormError, toast, emptyState, options } from '../ui.js';

const MARK_RE = /^\d+(\.\d+)?$/;

function validateMark(raw, max) {
  if (raw === '') return { ok: true, value: 0 };
  if (!MARK_RE.test(raw)) return { ok: false };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > max) return { ok: false };
  return { ok: true, value: Math.round(n * 100) / 100 };
}

function fmtMark(n) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function openExamModal(ctx, classId, onCreated) {
  const content = `<div class="form-error" id="exam-error" role="alert" hidden></div>
    <form id="exam-form" novalidate>
      <div class="form-grid">
        <div class="field span-2">
          <label for="ex-name">Exam name <span class="req">*</span></label>
          <input id="ex-name" name="name" maxlength="120" autocomplete="off" placeholder="e.g. Second Term Examination">
        </div>
        <div class="field">
          <label for="ex-term">Term</label>
          <input id="ex-term" name="term" maxlength="60" autocomplete="off" placeholder="e.g. Term 2">
        </div>
        <div class="field">
          <label for="ex-date">Exam date (BS)</label>
          <input id="ex-date" name="exam_date_bs" maxlength="10" inputmode="numeric" placeholder="2083-05-12">
        </div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>A new exam starts with blank marks for every class. You can enter and correct marks at any time, and guardians see the result immediately.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="exam-form" id="exam-submit">${icon('plus', 16)} Create exam</button>`;

  openModal({
    title: 'Create an examination',
    eyebrow: 'Exams & results',
    size: 'md',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#exam-form');
      const errorBox = el.querySelector('#exam-error');
      const submitBtn = el.querySelector('#exam-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        const name = val('name');
        if (!name) {
          showFormError(errorBox, 'Please enter an exam name.');
          el.querySelector('#ex-name').focus();
          return;
        }
        const dateBs = val('exam_date_bs');
        if (dateBs && !/^\d{4}-\d{2}-\d{2}$/.test(dateBs)) {
          showFormError(errorBox, 'Exam date (BS) must look like 2083-05-12.');
          el.querySelector('#ex-date').focus();
          return;
        }
        setBusy(submitBtn, true, 'Creating…');
        try {
          const res = await post('/api/exams', {
            name, term: val('term'), exam_date_bs: dateBs
          });
          close();
          toast(`${res.data.name} created. Enter marks for each class.`);
          onCreated(res.data, classId);
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not create the exam.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  const [examsRes, classes] = await Promise.all([get('/api/exams'), ctx.classes()]);
  const exams = examsRes.data || [];
  const isAdmin = ctx.user.role === 'admin';

  if (!classes.length) {
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="eyebrow">Exams &amp; results</div><h1>Marks &amp; report cards</h1></div></div>
      <section class="card card--pad">${emptyState('book', 'No classes found', 'This school has no classes configured yet.')}</section>
    </div>`;
    return;
  }

  const qClass = Number(query.get('class'));
  let classId = classes.some((c) => c.id === qClass) ? qClass : classes[0].id;
  const qExam = Number(query.get('exam'));
  let examId = exams.some((e) => e.id === qExam) ? qExam : (exams[0] ? exams[0].id : null);

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Exams &amp; results</div>
        <h1>Marks &amp; report cards</h1>
        <p class="page-head__sub">Enter internal (25) and external (75) marks for each subject. Report cards use NEB letter grading, weighted by credit hours, and are published to guardians as soon as marks are saved.</p>
      </div>
      <div class="page-head__actions">
        ${isAdmin ? `<button class="btn btn--primary" type="button" id="new-exam-btn">${icon('plus', 16)} New exam</button>` : ''}
      </div>
    </div>

    <section class="card card--pad" style="margin-bottom:16px">
      <div class="att-toolbar">
        <div class="field">
          <label for="ex-class">Class</label>
          <select id="ex-class">${options(classes.map((c) => ({ value: c.id, label: c.name })), classId)}</select>
        </div>
        <div class="field">
          <label for="ex-exam">Examination</label>
          <select id="ex-exam"${exams.length ? '' : ' disabled'}>${exams.length
            ? options(exams.map((e) => ({ value: e.id, label: e.name })), examId)
            : '<option value="">No exams yet</option>'}</select>
        </div>
        <div class="field" style="max-width:none;flex:1 1 220px">
          <label>Grading</label>
          <div class="muted" style="padding:9px 0;font-size:13.5px">Internal 25 + external 75 → NEB grade &amp; GPA (credit-hour weighted)</div>
        </div>
      </div>
    </section>

    <div id="ex-area"></div>
  </div>`;

  const classSelect = root.querySelector('#ex-class');
  const examSelect = root.querySelector('#ex-exam');
  const area = root.querySelector('#ex-area');
  const bands = (ctx.meta && ctx.meta.grade_bands && ctx.meta.grade_bands.length) ? ctx.meta.grade_bands : FALLBACK_BANDS;

  const syncUrl = () => {
    const hash = `#/exams?class=${classId}${examId ? `&exam=${examId}` : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
  };

  const bindNewExam = (btn) => {
    if (!btn) return;
    btn.addEventListener('click', () => openExamModal(ctx, classId, (newExam, clsId) => {
      ctx.navigate(`#/exams?class=${clsId}&exam=${newExam.id}`);
    }));
  };
  bindNewExam(root.querySelector('#new-exam-btn'));

  const renderEmptyExams = () => {
    examSelect.disabled = true;
    examSelect.innerHTML = '<option value="">No exams yet</option>';
    area.innerHTML = `<section class="card card--pad">${emptyState(
      'book',
      'No examinations yet',
      isAdmin
        ? 'Create the first examination — such as First Term or Terminal Exam — then enter marks for each class.'
        : 'The school admin has not created any examination yet. Marks entry will open here once an exam is scheduled.',
      isAdmin ? `<button class="btn btn--primary btn--sm" type="button" id="new-exam-empty" style="margin-top:10px">${icon('plus', 15)} New exam</button>` : ''
    )}</section>`;
    bindNewExam(area.querySelector('#new-exam-empty'));
    syncUrl();
  };

  const updateRow = (row) => {
    let obtained = 0;
    let full = 0;
    let touched = false;
    for (const sub of activeSubjects) {
      const intInput = row.querySelector(`.mark-input[data-subject="${sub.id}"][data-kind="internal"]`);
      const extInput = row.querySelector(`.mark-input[data-subject="${sub.id}"][data-kind="external"]`);
      if (!intInput || !extInput) continue;
      const intRaw = intInput.value.trim();
      const extRaw = extInput.value.trim();
      const intCheck = validateMark(intRaw, sub.internal_max);
      const extCheck = validateMark(extRaw, sub.external_max);
      intInput.classList.toggle('is-invalid', intRaw !== '' && !intCheck.ok);
      extInput.classList.toggle('is-invalid', extRaw !== '' && !extCheck.ok);
      if ((intRaw !== '' || extRaw !== '') && intCheck.ok && extCheck.ok) {
        obtained += intCheck.value + extCheck.value;
        full += sub.full_marks;
        touched = true;
      }
    }
    const totalEl = row.querySelector('[data-total]');
    const pctEl = row.querySelector('[data-pct]');
    const gradeEl = row.querySelector('[data-grade]');
    if (!touched || full <= 0) {
      totalEl.textContent = '—';
      pctEl.textContent = '—';
      gradeEl.textContent = '—';
      gradeEl.className = 'grade row-grade';
      return;
    }
    const percent = Math.max(0, Math.min(100, (obtained / full) * 100));
    const band = gradeFor(percent, bands);
    totalEl.textContent = `${fmtMark(obtained)} / ${fmtMark(full)}`;
    pctEl.textContent = fmtPct(percent);
    gradeEl.textContent = band.grade;
    gradeEl.className = `grade row-grade ${gradeClass(band.grade)}`;
  };

  let activeSubjects = [];

  const renderMarks = (data) => {
    const { exam, class_info: cls, subjects, students } = data;
    activeSubjects = subjects;

    if (!subjects.length) {
      area.innerHTML = `<section class="card card--pad">${emptyState('book', 'No subjects configured', 'This school has no subjects set up yet, so marks cannot be entered.')}</section>`;
      return;
    }
    if (!students.length) {
      area.innerHTML = `<section class="card card--pad">${emptyState('users', `No active students in ${cls.name}`, 'Admit students to this class from the Students page, then come back to enter marks.')}</section>`;
      return;
    }

    const headCells = subjects.map((sub) => `<th class="subj-head"><strong>${esc(sub.name)}</strong><span>${esc(sub.code)}</span><small>Int /${esc(String(sub.internal_max))} · Ext /${esc(String(sub.external_max))} · ${esc(String(sub.credit_hours))} cr</small></th>`).join('');

    const rows = students.map((st) => {
      const cells = subjects.map((sub) => {
        const m = st.marks[sub.id];
        const intVal = m ? String(m.internal) : '';
        const extVal = m ? String(m.external) : '';
        return `<td><div class="mark-pair">
          <input class="mark-input mark-input--int" type="text" inputmode="decimal" autocomplete="off" data-student="${st.id}" data-subject="${sub.id}" data-kind="internal" value="${esc(intVal)}" aria-label="${esc(`${st.full_name} ${sub.name} internal marks out of ${sub.internal_max}`)}" title="Internal / ${esc(String(sub.internal_max))}">
          <input class="mark-input" type="text" inputmode="decimal" autocomplete="off" data-student="${st.id}" data-subject="${sub.id}" data-kind="external" value="${esc(extVal)}" aria-label="${esc(`${st.full_name} ${sub.name} external marks out of ${sub.external_max}`)}" title="External / ${esc(String(sub.external_max))}">
        </div></td>`;
      }).join('');
      return `<tr data-row="${st.id}">
        <td class="sticky-col"><div class="cell-user"><span class="cell-user__sub" style="min-width:20px">${esc(st.roll_no ?? '—')}</span><div><a class="cell-main" href="#/students/${st.id}">${esc(st.full_name)}</a></div></div></td>
        ${cells}
        <td class="num"><span class="mark-total" data-total>—</span></td>
        <td class="num"><span class="mark-total" data-pct>—</span></td>
        <td class="num"><span class="grade row-grade" data-grade>—</span></td>
      </tr>`;
    }).join('');

    area.innerHTML = `<section class="card card--pad">
      <div class="card__head">
        <div>
          <h2 class="card__title">${esc(exam.name)} · ${esc(cls.name)}</h2>
          <div class="card__sub">${exam.term ? `${esc(exam.term)} · ` : ''}${exam.exam_date_bs ? `Exam date ${esc(exam.exam_date_bs)} BS · ` : ''}${num(subjects.length)} ${plural(subjects.length, 'subject')} · ${num(students.length)} ${plural(students.length, 'student')} · internal 25 + external 75</div>
        </div>
        <span class="tag">${icon('book', 13)} ${num(subjects.length)} ${plural(subjects.length, 'subject')}</span>
      </div>
      <div class="table-wrap">
        <table class="table marks-table">
          <thead><tr><th class="sticky-col">Student</th>${headCells}<th class="num">Total</th><th class="num">Percent</th><th class="num">Grade</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="marks-actions">
        <div class="muted small" id="marks-status" role="status"></div>
        <button class="btn btn--primary" type="button" id="save-marks">${icon('check', 16)} Save marks</button>
      </div>
    </section>`;

    const table = area.querySelector('.marks-table');
    const statusEl = area.querySelector('#marks-status');
    const saveBtn = area.querySelector('#save-marks');

    const updateStatus = () => {
      const filled = students.filter((st) => {
        const row = table.querySelector(`tr[data-row="${st.id}"]`);
        return [...row.querySelectorAll('.mark-input')].some((i) => i.value.trim() !== '');
      }).length;
      statusEl.textContent = `${num(filled)} of ${num(students.length)} ${plural(students.length, 'student')} have marks entered · blank subjects are ignored`;
    };

    students.forEach((st) => updateRow(table.querySelector(`tr[data-row="${st.id}"]`)));
    updateStatus();

    table.addEventListener('input', (e) => {
      const input = e.target.closest('.mark-input');
      if (!input) return;
      updateRow(input.closest('tr'));
      updateStatus();
    });

    saveBtn.addEventListener('click', async () => {
      const records = [];
      let firstInvalid = null;
      for (const st of students) {
        const row = table.querySelector(`tr[data-row="${st.id}"]`);
        for (const sub of subjects) {
          const intInput = row.querySelector(`.mark-input[data-subject="${sub.id}"][data-kind="internal"]`);
          const extInput = row.querySelector(`.mark-input[data-subject="${sub.id}"][data-kind="external"]`);
          const intRaw = intInput.value.trim();
          const extRaw = extInput.value.trim();
          if (intRaw === '' && extRaw === '') continue;
          const intCheck = validateMark(intRaw, sub.internal_max);
          const extCheck = validateMark(extRaw, sub.external_max);
          intInput.classList.toggle('is-invalid', intRaw !== '' && !intCheck.ok);
          extInput.classList.toggle('is-invalid', extRaw !== '' && !extCheck.ok);
          if (!intCheck.ok) { if (!firstInvalid) firstInvalid = intInput; continue; }
          if (!extCheck.ok) { if (!firstInvalid) firstInvalid = extInput; continue; }
          records.push({ student_id: st.id, subject_id: sub.id, internal: intCheck.value, external: extCheck.value });
        }
      }
      if (firstInvalid) {
        firstInvalid.focus();
        firstInvalid.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const subj = activeSubjects.find((s) => String(s.id) === firstInvalid.dataset.subject);
        const kind = firstInvalid.dataset.kind;
        const max = kind === 'internal' ? (subj?.internal_max ?? 25) : (subj?.external_max ?? 75);
        toast(`Check the highlighted fields: ${kind} marks must be 0–${max} with no letters.`, 'error');
        return;
      }
      if (!records.length) {
        toast('Enter marks for at least one subject before saving.', 'warn');
        return;
      }
      setBusy(saveBtn, true, 'Saving marks…');
      try {
        const res = await post(`/api/exams/${examId}/marks`, { class_id: classId, records });
        toast(`Saved ${res.saved} ${plural(res.saved, 'mark entry', 'mark entries')} for ${cls.name}.`);
        await loadMarks();
      } catch (err) {
        toast(err.message || 'Could not save marks.', 'error');
        setBusy(saveBtn, false);
      }
    });
  };

  let loadSeq = 0;
  const loadMarks = async () => {
    if (!examId) { renderEmptyExams(); return; }
    syncUrl();
    const seq = ++loadSeq;
    area.innerHTML = `<div class="card card--pad"><div class="skeleton" style="height:260px"></div></div>`;
    try {
      const data = await get(`/api/exams/${examId}/marks?class_id=${classId}`);
      if (seq !== loadSeq) return;
      renderMarks(data);
    } catch (err) {
      if (seq !== loadSeq) return;
      area.innerHTML = `<section class="card card--pad">${emptyState('alert', 'Could not load marks', err.message || 'Please try again.')}</section>`;
    }
  };

  classSelect.addEventListener('change', () => {
    classId = Number(classSelect.value);
    loadMarks();
  });
  examSelect.addEventListener('change', () => {
    examId = Number(examSelect.value);
    loadMarks();
  });

  await loadMarks();
}
