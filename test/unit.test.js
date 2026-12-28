// Shiksha EMS — unit tests for pure backend modules (no server, no DB).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  adToBs, bsToAd, bsString, bsShort, bsFull, bsDateStrToAd, isValidAD, isValidBS,
  addDaysAD, dayOfWeekAD, todayAD, nepalYMD, toNepaliDigits, BS_MONTHS_EN, BS_MONTHS_NP, BS_DAYS_NP
} from '../src/bs.js';
import { GRADE_BANDS, gradeForPercent, gpaToGrade, round2, summariseReport } from '../src/grades.js';
import {
  HttpError, parseCookies, requireStr, optionalStr, numberIn, oneOf, idParam,
  BS_DATE_RE, BS_PERIOD_RE, csvCell, csvRow
} from '../src/http-utils.js';
import { hashPassword, verifyPassword, randomToken } from '../src/auth.js';

describe('Bikram Sambat calendar helpers', () => {
  test('known AD <-> BS anchors match the national calendar', () => {
    assert.deepEqual(adToBs('2026-12-23'), { y: 2083, m: 9, d: 8 });
    assert.equal(bsToAd(2083, 1, 1), '2026-04-14');
    assert.equal(bsDateStrToAd('2083-01-01'), '2026-04-14');
    assert.equal(bsDateStrToAd('2083-09-08'), '2026-12-23');
    assert.equal(Boolean(isValidBS('2083-01-01')), true);
    assert.equal(Boolean(isValidBS('2083-09-08')), true);
  });

  test('formats AD dates as readable BS strings', () => {
    assert.equal(bsShort('2026-12-23'), '2083-09-08');
    assert.equal(bsString('2026-12-23'), '2083 Poush 8');
    assert.equal(bsString('2026-12-23', { nepali: true }), '२०८३ पुष ८');
    assert.equal(bsString('2026-12-23', { short: true }), '2083 Pou 8');
    assert.equal(bsFull('2026-12-23'), '2083 Poush 8, 2083 BS');
    assert.equal(bsString('not-a-date'), '');
    assert.equal(bsShort('not-a-date'), '');
    assert.equal(bsFull('not-a-date'), '');
    assert.equal(bsString(''), '');
  });

  test('rejects impossible BS dates and malformed input', () => {
    for (const bad of ['2083-13-01', '2083-00-10', '2083-09-32', '2083-9-8', '', '2083/09/08', null, undefined, 20830908]) {
      assert.equal(isValidBS(bad), false, `expected invalid: ${String(bad)}`);
      assert.equal(bsDateStrToAd(bad), null);
    }
    assert.equal(isValidBS('1974-01-01'), false);
    assert.equal(isValidBS('2101-01-01'), false);
  });

  test('date arithmetic and weekday lookup are UTC-safe', () => {
    assert.equal(addDaysAD('2026-12-30', 5), '2027-01-04');
    assert.equal(addDaysAD('2026-12-23', -23), '2026-11-30');
    assert.equal(addDaysAD('2028-02-28', 1), '2028-02-29');
    assert.equal(addDaysAD('2027-02-28', 1), '2027-03-01');
    assert.equal(dayOfWeekAD('2026-12-23'), 3); // Wednesday
    assert.equal(dayOfWeekAD('2026-12-27'), 0); // Sunday
  });

  test('Nepal-time calendar date handles the UTC+5:45 boundary', () => {
    assert.deepEqual(nepalYMD(new Date('2026-12-23T17:00:00Z')), { y: 2026, m: 12, d: 23 });
    assert.equal(todayAD(new Date('2026-12-23T18:30:00Z')), '2026-12-24');
    assert.equal(todayAD(new Date('2026-12-23T18:14:59Z')), '2026-12-23');
    assert.match(todayAD(), /^\d{4}-\d{2}-\d{2}$/);
  });

  test('Nepali digits and month/day vocabularies', () => {
    assert.equal(toNepaliDigits('2083-09-08'), '२०८३-०९-०८');
    assert.equal(toNepaliDigits(''), '');
    assert.equal(BS_MONTHS_EN.length, 12);
    assert.equal(BS_MONTHS_NP.length, 12);
    assert.equal(BS_DAYS_NP.length, 7);
    assert.equal(BS_MONTHS_EN[8], 'Poush');
    assert.equal(BS_DAYS_NP[3], 'बुधबार');
  });

  test('isValidAD only accepts YYYY-MM-DD shaped strings', () => {
    assert.equal(isValidAD('2026-12-23'), true);
    for (const bad of ['2026-12-3', '23-12-2026', '', null, 20261223]) {
      assert.equal(isValidAD(bad), false);
    }
  });

  test('BS <-> AD conversions are independent of host OS timezone', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    for (const tz of ['Asia/Kathmandu', 'UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
      const out = execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          'import { bsDateStrToAd, bsShort, isValidBS } from "./src/bs.js"; console.log(JSON.stringify({ ad: bsDateStrToAd("2083-01-01"), bs: bsShort("2026-04-14"), valid: isValidBS("2083-01-01") }));'
        ],
        { cwd: root, env: { ...process.env, TZ: tz }, encoding: 'utf8' }
      ).trim();
      assert.deepEqual(JSON.parse(out), { ad: '2026-04-14', bs: '2083-01-01', valid: true }, `timezone ${tz}`);
    }
  });
});

describe('NEB letter grading and GPA', () => {
  test('percentage band boundaries map to the expected grade and grade point', () => {
    const cases = [
      [100, 'A+', 4.0, true], [90, 'A+', 4.0, true], [89.99, 'A', 3.6, true],
      [80, 'A', 3.6, true], [79.99, 'B+', 3.2, true], [70, 'B+', 3.2, true],
      [69.99, 'B', 2.8, true], [60, 'B', 2.8, true], [59.99, 'C+', 2.4, true],
      [50, 'C+', 2.4, true], [49.99, 'C', 2.0, true], [40, 'C', 2.0, true],
      [39.99, 'D', 1.6, true], [35, 'D', 1.6, true], [34.99, 'E', 0.8, false],
      [0, 'E', 0.8, false], [-5, 'E', 0.8, false], [110, 'A+', 4.0, true]
    ];
    for (const [percent, grade, gp, passed] of cases) {
      const g = gradeForPercent(percent);
      assert.equal(g.grade, grade, `grade for ${percent}%`);
      assert.equal(g.gradePoint, gp, `grade point for ${percent}%`);
      assert.equal(g.passed, passed, `passed for ${percent}%`);
      assert.ok(g.description.length > 0);
    }
    assert.equal(GRADE_BANDS.length, 8);
    assert.equal(gradeForPercent(undefined).grade, 'E');
  });

  test('GPA to letter grade thresholds', () => {
    const cases = [
      [4.0, 'A+'], [3.6, 'A+'], [3.59, 'A'], [3.2, 'A'], [3.19, 'B+'], [2.8, 'B+'],
      [2.79, 'B'], [2.4, 'B'], [2.39, 'C+'], [2.0, 'C+'], [1.99, 'C'], [1.6, 'C'],
      [1.59, 'D'], [1.2, 'D'], [1.19, 'E'], [0, 'E']
    ];
    for (const [gpa, grade] of cases) assert.equal(gpaToGrade(gpa), grade, `GPA ${gpa}`);
  });

  test('round2 rounds to two decimals', () => {
    assert.equal(round2(1.005), 1.01);
    assert.equal(round2(1.234), 1.23);
    assert.equal(round2(1.235), 1.24);
    assert.equal(round2(0), 0);
    assert.equal(round2('3.456'), 3.46);
  });

  test('summariseReport weights by credit hours and fails on any E', () => {
    const report = summariseReport([
      { subject_id: 11, name: 'Nepali', code: 'NEP', credit_hours: 4, full_marks: 50, internal: 10, external: 30 },
      { subject_id: 12, name: 'Maths', code: 'MAT', credit_hours: 1, full_marks: 100, internal: 10, external: 0 }
    ]);
    assert.equal(report.subjects.length, 2);
    assert.deepEqual(report.subjects[0], {
      subject_id: 11, name: 'Nepali', code: 'NEP', credit_hours: 4, full_marks: 50,
      internal: 10, external: 30, obtained: 40, percent: 80, grade: 'A', grade_point: 3.6,
      description: 'Excellent', passed: true
    });
    assert.equal(report.subjects[1].grade, 'E');
    assert.equal(report.subjects[1].passed, false);
    // (3.6 * 4 + 0.8 * 1) / 5 = 3.04 -> B+ band, but the subject fail still fails the result.
    assert.equal(report.gpa, 3.04);
    assert.equal(report.grade, 'B+');
    assert.equal(report.result, 'Fail');
    assert.equal(report.failed_subjects, 1);
  });

  test('summariseReport passes when every subject passes and handles empty input', () => {
    const report = summariseReport([
      { subject_id: 1, name: 'English', code: 'ENG', credit_hours: 3, full_marks: 100, internal: 25, external: 75 },
      { subject_id: 2, name: 'Science', code: 'SCI', credit_hours: 3, full_marks: 100, internal: 20, external: 50 }
    ]);
    assert.equal(report.result, 'Pass');
    assert.equal(report.failed_subjects, 0);
    // (4.0 + 3.2) / 2 = 3.6 -> A+
    assert.equal(report.gpa, 3.6);
    assert.equal(report.grade, 'A+');
    assert.equal(report.subjects[0].obtained, 100);
    assert.equal(report.subjects[1].percent, 70);

    const empty = summariseReport([]);
    assert.deepEqual(empty, { subjects: [], gpa: 0, grade: 'E', result: 'Pass', failed_subjects: 0 });
  });

  test('summariseReport applies defaults for missing credits/full marks', () => {
    const report = summariseReport([
      { subject_id: 3, name: 'Health', code: 'HLT' }
    ]);
    assert.equal(report.subjects[0].credit_hours, 1);
    assert.equal(report.subjects[0].full_marks, 100);
    assert.equal(report.subjects[0].obtained, 0);
    assert.equal(report.subjects[0].percent, 0);
    assert.equal(report.subjects[0].grade, 'E');
    assert.equal(report.result, 'Fail');
  });
});

describe('HTTP validation and CSV helpers', () => {
  test('HttpError carries status and message', () => {
    const err = new HttpError(409, 'Conflict');
    assert.ok(err instanceof Error);
    assert.equal(err.status, 409);
    assert.equal(err.message, 'Conflict');
    assert.equal(err.name, 'HttpError');
  });

  test('parseCookies decodes a cookie header safely', () => {
    assert.deepEqual(parseCookies({ headers: {} }), {});
    assert.deepEqual(parseCookies({ headers: { cookie: 'sid=abc123; theme=paper' } }), { sid: 'abc123', theme: 'paper' });
    assert.deepEqual(parseCookies({ headers: { cookie: 'name=Hari%20Rai; broken' } }), { name: 'Hari Rai' });
    assert.deepEqual(parseCookies({ headers: { cookie: 'bad=%E0%A4%A' } }), { bad: '%E0%A4%A' });
  });

  test('requireStr trims, enforces presence and bounds', () => {
    assert.equal(requireStr('  Kamala  ', 'Name'), 'Kamala');
    assert.equal(requireStr('  Kamala  ', 'Name', { max: 6 }), 'Kamala');
    assert.throws(() => requireStr('', 'Name'), (e) => e.status === 400 && /Name is required/.test(e.message));
    assert.throws(() => requireStr(42, 'Name'), (e) => e.status === 400 && /Name is required/.test(e.message));
    assert.throws(() => requireStr('abcdef', 'Name', { max: 5 }), (e) => e.status === 400 && /at most 5/.test(e.message));
  });

  test('optionalStr returns null for blanks and validates type/length', () => {
    assert.equal(optionalStr(undefined, 'X'), null);
    assert.equal(optionalStr(null, 'X'), null);
    assert.equal(optionalStr('   ', 'X'), null);
    assert.equal(optionalStr(' ok ', 'X'), 'ok');
    assert.throws(() => optionalStr(12, 'X'), (e) => e.status === 400 && /must be text/.test(e.message));
    assert.throws(() => optionalStr('abcdef', 'X', { max: 3 }), (e) => e.status === 400 && /at most 3/.test(e.message));
  });

  test('numberIn validates numeric ranges and integers', () => {
    assert.equal(numberIn('12.5', 'Amount', { min: 0, max: 20 }), 12.5);
    assert.equal(numberIn(3, 'Roll', { min: 1, max: 5, integer: true }), 3);
    assert.throws(() => numberIn('', 'Amount'), (e) => e.status === 400 && /required/.test(e.message));
    assert.throws(() => numberIn(true, 'Amount'), (e) => e.status === 400 && /required/.test(e.message));
    assert.throws(() => numberIn('abc', 'Amount'), (e) => e.status === 400 && /must be a number/.test(e.message));
    assert.throws(() => numberIn(1.5, 'Roll', { integer: true }), (e) => e.status === 400 && /whole number/.test(e.message));
    assert.throws(() => numberIn(-1, 'Amount', { min: 0 }), (e) => e.status === 400 && /at least 0/.test(e.message));
    assert.throws(() => numberIn(11, 'Amount', { max: 10 }), (e) => e.status === 400 && /at most 10/.test(e.message));
  });

  test('oneOf and idParam reject bad values', () => {
    assert.equal(oneOf('sms', 'Channel', ['sms', 'push']), 'sms');
    assert.throws(() => oneOf('fax', 'Channel', ['sms', 'push']), (e) => e.status === 400 && /must be one of/.test(e.message));
    assert.throws(() => oneOf(1, 'Channel', ['sms']), (e) => e.status === 400);
    assert.equal(idParam('19'), 19);
    assert.equal(idParam(7), 7);
    for (const bad of ['0', '-2', '1.5', 'abc', '', null, undefined]) {
      assert.throws(() => idParam(bad), (e) => e.status === 400 && /is invalid/.test(e.message));
    }
  });

  test('BS date/period regexes', () => {
    assert.equal(BS_DATE_RE.test('2083-09-08'), true);
    assert.equal(BS_DATE_RE.test('2083-9-8'), false);
    assert.equal(BS_PERIOD_RE.test('2083'), true);
    assert.equal(BS_PERIOD_RE.test('2083-09'), true);
    assert.equal(BS_PERIOD_RE.test('2083-9'), false);
  });

  test('csvCell escapes quotes/commas/newlines and neutralises formula injection', () => {
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
    assert.equal(csvCell('Nirajan Rai'), 'Nirajan Rai');
    assert.equal(csvCell('Rai, Nirajan'), '"Rai, Nirajan"');
    assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
    assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
    assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(csvCell('+1'), "'+1");
    assert.equal(csvCell('-1'), "'-1");
    assert.equal(csvCell('@cmd'), "'@cmd");
    assert.equal(csvCell('\tcmd'), "'\tcmd");
    assert.equal(csvCell('=1,2'), '"\'=1,2"');
    assert.equal(csvRow(['a', 'b,c', '=1']), "a,\"b,c\",'=1");
  });
});

describe('password hashing and tokens', () => {
  test('hashPassword produces a salted scrypt hash that verifies only the right password', () => {
    const h1 = hashPassword('demo1234');
    const h2 = hashPassword('demo1234');
    assert.match(h1, /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('demo1234', h1), true);
    assert.equal(verifyPassword('wrong', h1), false);
    assert.equal(verifyPassword('demo1234', h2), true);
  });

  test('verifyPassword rejects malformed stored hashes instead of throwing', () => {
    for (const stored of ['', 'plain', 'scrypt::', 'bcrypt:aa:bb', 'scrypt:zz:zz', null, undefined]) {
      assert.equal(verifyPassword('demo1234', stored), false);
    }
  });

  test('randomToken returns hex strings of the requested byte length', () => {
    const a = randomToken();
    const b = randomToken();
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.notEqual(a, b);
    assert.match(randomToken(8), /^[0-9a-f]{16}$/);
  });
});
