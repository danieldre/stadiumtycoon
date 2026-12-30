// German big-number and time formatting (de-DE): 1.234 · 12,3 Tsd. · 4,56 Mio. · 7,8 Mrd. · Bio. · Brd. · aa, ab …
const NAMED = ['', 'Tsd.', 'Mio.', 'Mrd.', 'Bio.', 'Brd.'];
const ALPHA = 'abcdefghijklmnopqrstuvwxyz';

function suffix(group) {
  if (group < NAMED.length) return NAMED[group];
  const k = group - NAMED.length; // 0 -> aa, 1 -> ab, …, 25 -> az, 26 -> ba …
  const a = Math.floor(k / 26), b = k % 26;
  if (a < 26) return ALPHA[a] + ALPHA[b];
  return 'e' + group * 3; // absurd ranges: give up nicely
}

function groupInt(s) { // "1234567" -> "1.234.567"
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Format with up to `dec` decimals, German separators, trailing zeros trimmed if `trim`. */
export function fmtNum(n, dec = 0, trim = true) {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : n < 0 ? '−∞' : '–';
  const neg = n < 0; n = Math.abs(n);
  let [i, f = ''] = n.toFixed(dec).split('.');
  if (trim) f = f.replace(/0+$/, '');
  return (neg ? '−' : '') + groupInt(i) + (f ? ',' + f : '');
}

/** fmt(n): compact German number. 3 significant digits above 10.000. */
export function fmt(n, opts = {}) {
  if (n == null || Number.isNaN(n)) return '0';
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '−∞';
  const neg = n < 0; let a = Math.abs(n);
  let out;
  if (a < 10000) {
    if (a < 100 && a % 1 !== 0) out = fmtNum(a, a < 10 ? (opts.dec ?? 2) : 1);
    else out = fmtNum(Math.floor(a + 1e-9), 0);
  } else {
    let g = Math.floor(Math.log10(a) / 3);
    let m = a / Math.pow(10, g * 3);
    if (m >= 1000 - 1e-9) { g += 1; m /= 1000; } // float log10 edge
    if (m < 1) { g -= 1; m *= 1000; }
    const dec = m >= 100 ? 0 : m >= 10 ? 1 : 2;
    const p = Math.pow(10, dec);
    const r = Math.floor(m * p + 1e-7) / p; // truncate: never show more money than you have
    out = r.toFixed(dec).replace('.', ',') + ' ' + suffix(g);
  }
  return (neg ? '−' : '') + out;
}

/** Money: fmt + " €" */
export const fmtMoney = (n) => fmt(n) + ' €';
/** Rate: "+1,2 Tsd. € / Sek." */
export const fmtRate = (n) => (n >= 0 ? '+' : '') + fmt(n) + ' € / Sek.';
/** Percent from factor or raw: fmtPct(0.124) -> "12,4 %" */
export const fmtPct = (f, dec = 1) => fmtNum(f * 100, dec) + ' %';

/** fmtTime(sec): "42 Sek.", "12 Min. 5 Sek.", "7 Std. 42 Min.", "3 Tg. 4 Std." */
export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  if (d) return `${d} Tg.${h ? ` ${h} Std.` : ''}`;
  if (h) return `${h} Std.${m ? ` ${m} Min.` : ''}`;
  if (m) return `${m} Min.${s ? ` ${s} Sek.` : ''}`;
  return `${s} Sek.`;
}

/** fmtClock(sec): "04:12" or "1:02:03" */
export function fmtClock(sec) {
  sec = Math.max(0, Math.ceil(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const p = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

export default { fmt, fmtNum, fmtMoney, fmtRate, fmtPct, fmtTime, fmtClock };
