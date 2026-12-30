// Zahlen-/Zeitformat: nutzt js/engine/format.js (ENGINE), sonst lokale Fallbacks mit gleichem Verhalten.
const SUFFIX = ['', 'Tsd.', 'Mio.', 'Mrd.', 'Bio.', 'Brd.'];

function fallbackFmt(n) {
  if (n == null || Number.isNaN(n)) return '0';
  if (!Number.isFinite(n)) return '∞';
  const neg = n < 0; n = Math.abs(n);
  let s;
  if (n < 10000) s = n < 100 && n % 1 ? n.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : Math.floor(n).toLocaleString('de-DE');
  else {
    const e = Math.floor(Math.log10(n) / 3);
    const v = n / 10 ** (e * 3);
    const d = v < 10 ? 2 : v < 100 ? 1 : 0;
    const num = (Math.floor(v * 10 ** d) / 10 ** d).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
    let suf;
    if (e < SUFFIX.length) suf = SUFFIX[e];
    else { const k = e - SUFFIX.length; suf = String.fromCharCode(97 + Math.floor(k / 26) % 26) + String.fromCharCode(97 + k % 26); }
    s = num + ' ' + suf;
  }
  return (neg ? '−' : '') + s;
}

function fallbackTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '∞';
  sec = Math.max(0, Math.ceil(sec));
  if (sec < 60) return sec + ' s';
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return s ? `${m} Min. ${s} s` : `${m} Min.`;
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? `${h} Std. ${mm} Min.` : `${h} Std.`;
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? `${d} T. ${hh} Std.` : `${d} T.`;
}

let mod = null;
try { mod = await import('../js/engine/format.js'); } catch { mod = null; }

export const fmt = typeof mod?.fmt === 'function' ? mod.fmt : fallbackFmt;
export const fmtTime = typeof mod?.fmtTime === 'function' ? mod.fmtTime : fallbackTime;
export const usingEngineFormat = !!(mod && mod.fmt);

/** Geld: „4,56 Mio. €“ */
export const money = (n) => fmt(n) + ' €';
/** Rate: „+38.420 € / Sek.“ */
export const perSec = (n) => (n >= 0 ? '+' : '') + fmt(n) + ' € / Sek.';
/** Ganze Zahl mit Tausenderpunkten bis 10 Tsd., danach kompakt. */
export const count = (n) => fmt(Math.floor(n || 0));
/** Grobe Zeit für knappe Stellen: „3 Min.“, „2 Std.“ */
export function fmtShort(sec) { sec = Math.max(0, sec || 0); if (sec < 60) return Math.ceil(sec) + ' Sek.'; if (sec < 3600) return Math.round(sec / 60) + ' Min.'; if (sec < 86400) return Math.round(sec / 3600) + ' Std.'; return fmt(Math.round(sec / 86400)) + ' Tg.'; }
/** Zählwerte voll ausgeschrieben bis 1 Mrd.: 16.312 */
export const full = (n) => (Math.abs(n) < 1e9 ? Math.floor(n || 0).toLocaleString('de-DE') : fmt(n));
/** Prozent: 1.24 -> „+124 %“ */
export const pct = (mult) => '+' + fmt(Math.round((mult || 0) * 100)) + ' %';
/** Zeit bis leistbar, ehrlich bei 0 Einnahmen. */
export function eta(cost, have, rate) {
  if (have >= cost) return '';
  if (!rate || rate <= 0) return 'braucht Einnahmen';
  const s = (cost - have) / rate;
  if (s < 1) return 'gleich';
  if (s > 86400 * 365) return 'in Ewigkeiten';
  return 'in ' + fmtTime(s);
}
