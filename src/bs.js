// Bikram Sambat <-> Gregorian helpers, timezone-safe for Asia/Kathmandu (UTC+5:45).
import NepaliDate from 'nepali-date-converter';

export const NPT_TZ = 'Asia/Kathmandu';

export const BS_MONTHS_EN = [
  'Baishakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin',
  'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'
];
export const BS_MONTHS_NP = [
  'बैशाख', 'जेठ', 'असार', 'श्रावण', 'भदौ', 'असोज',
  'कार्तिक', 'मंसिर', 'पुष', 'माघ', 'फाल्गुन', 'चैत'
];
export const BS_DAYS_NP = ['आइतबार', 'सोमबार', 'मंगलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार'];

const NP_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

export function toNepaliDigits(value) {
  return String(value).replace(/[0-9]/g, (d) => NP_DIGITS[Number(d)]);
}

/** Calendar date (Y-M-D) in Nepal time for an instant. */
export function nepalYMD(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: NPT_TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

export function todayAD(date = new Date()) {
  const { y, m, d } = nepalYMD(date);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function isValidAD(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function addDaysAD(adStr, days) {
  const [y, m, d] = adStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Day of week for an AD date string, 0 = Sunday … 6 = Saturday. */
export function dayOfWeekAD(adStr) {
  const [y, m, d] = adStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Whole days between two AD date strings (b - a). */
export function daysBetweenAD(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round(
    (Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000
  );
}

export function adToBs(adStr) {
  const [y, m, d] = adStr.split('-').map(Number);
  // Construct at local noon so midnight DST transitions cannot shift the calendar day.
  const n = new NepaliDate(new Date(y, m - 1, d, 12, 0, 0));
  return { y: n.getYear(), m: n.getMonth() + 1, d: n.getDate() };
}

export function bsToAd(y, m, d) {
  const ad = new NepaliDate(y, m - 1, d).getAD();
  return `${ad.year}-${String(ad.month + 1).padStart(2, '0')}-${String(ad.date).padStart(2, '0')}`;
}

export function bsString(adStr, { nepali = false, short = false } = {}) {
  if (!isValidAD(adStr)) return '';
  const { y, m, d } = adToBs(adStr);
  const month = nepali ? BS_MONTHS_NP[m - 1] : (short ? BS_MONTHS_EN[m - 1].slice(0, 3) : BS_MONTHS_EN[m - 1]);
  const nums = (v) => (nepali ? toNepaliDigits(v) : String(v));
  return `${nums(y)} ${month} ${nums(d)}`;
}

export function bsShort(adStr) {
  if (!isValidAD(adStr)) return '';
  const { y, m, d } = adToBs(adStr);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function bsFull(adStr) {
  if (!isValidAD(adStr)) return '';
  return `${bsString(adStr)}, ${adToBs(adStr).y} BS`;
}

/** True when `s` is a real Bikram Sambat calendar date written as YYYY-MM-DD. */
export function isValidBS(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 1975 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 32) return false;
  try {
    const ad = bsToAd(y, m, d);
    const back = adToBs(ad);
    return back.y === y && back.m === m && back.d === d;
  } catch {
    return false;
  }
}

/** Convert a BS date string YYYY-MM-DD to an AD date string, or null if invalid. */
export function bsDateStrToAd(s) {
  if (!isValidBS(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return bsToAd(y, m, d);
}
