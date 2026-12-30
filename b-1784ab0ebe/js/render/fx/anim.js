// Renderer hooks: lets the stadium renderer (ENGINE core + DESIGN pieces) apply MOTION's per-piece animation
// to the real art instead of motion drawing over it. Module singleton – import it from anywhere:
//
//   import { pieceFx } from '../fx/anim.js';
//   const a = pieceFx.get(piece.uid);          // null when the piece is at rest (fast path: one Map lookup)
//   if (a) { ctx.globalAlpha *= a.alpha;       // 0..1 (fade-in for the first frames)
//            // squash & stretch around the footprint's ground centre, then lift:
//            ctx.translate(cx, cy - a.lift); ctx.scale(a.sx, a.sy); ctx.translate(-cx, -cy);
//            clipHeight = a.build;               // 0..1 construction progress (draw bottom-up), 1 = done
//            a.flash                             // 0..1 white overlay strength (impact flash)
//          }
//   const g = pieceFx.ghost();                 // {dx, dy, tint} – invalid-placement shake for the ghost preview
//   const w = pieceFx.wind(t, x, y);           // -1..1 gentle gusting wind for flags / trees / banners
//   pieceFx.busy()                             // true while any piece animates (renderer: keep redrawing)
//
// Motion writes into it; the renderer only reads. If the renderer never calls get(), motion notices and
// draws a fallback silhouette pop on the FX canvas instead (see consumed()).
import { ease } from '../../../ui/motion/tokens.js';

const anims = new Map(); // uid -> {t0, kind:'drop'|'build'|'bump', dur, build, delay}
let lastGet = 0;          // performance.now() of the last renderer get() → renderer consumes hooks
let ghostShake = null;    // {t0, dur, amp}
let gust = { t0: 0, dur: 0, amp: 0 };
const OUT = { sx: 1, sy: 1, lift: 0, alpha: 1, build: 1, flash: 0 };

function sample(a, now) {
  const t = (now - a.t0) / 1000 - (a.delay || 0);
  if (t < 0) { OUT.sx = 1; OUT.sy = 1; OUT.lift = a.kind === 'drop' ? a.height : 0; OUT.alpha = a.kind === 'drop' ? 0 : 1; OUT.build = a.kind === 'build' ? 0 : 1; OUT.flash = 0; return OUT; }
  OUT.alpha = 1; OUT.flash = 0; OUT.build = 1; OUT.sx = 1; OUT.sy = 1; OUT.lift = 0;
  if (a.kind === 'drop') {
    // fall (0..0.16 s) → squash on impact → stretch overshoot → settle (spring)
    const fall = 0.16;
    if (t < fall) { const k = t / fall; OUT.lift = (1 - k * k) * a.height; OUT.sy = 1.12; OUT.sx = 0.92; OUT.alpha = Math.min(1, k * 3); }
    else {
      const u = t - fall; const damp = Math.exp(-u * 9); const osc = Math.cos(u * 26);
      const sq = 0.28 * damp * osc; // + = squash
      OUT.sy = 1 - sq; OUT.sx = 1 + sq * 0.7; OUT.flash = Math.max(0, 0.55 - u * 3);
    }
  } else if (a.kind === 'build') {
    const k = Math.min(1, t / a.dur);
    OUT.build = ease.inOut(k);
    if (k >= 1) { const u = t - a.dur; const d = Math.exp(-u * 8); const s = 0.12 * d * Math.cos(u * 22); OUT.sy = 1 + s; OUT.sx = 1 - s * 0.6; OUT.flash = Math.max(0, 0.6 - u * 2.5); }
  } else if (a.kind === 'bump') {
    const d = Math.exp(-t * 10); const s = 0.12 * d * Math.cos(t * 24); OUT.sy = 1 - s; OUT.sx = 1 + s * 0.7;
  }
  return OUT;
}

export const pieceFx = {
  /** Renderer: per-piece animation state or null. Returned object is reused – read it immediately. */
  get(uid, now = performance.now()) {
    lastGet = now;
    if (!anims.size) return null;
    const a = anims.get(uid); if (!a) return null;
    if (now - a.t0 > a.total * 1000) { anims.delete(uid); return null; }
    return sample(a, now);
  },
  ghost(now = performance.now()) {
    if (!ghostShake) return null;
    const t = (now - ghostShake.t0) / 1000; if (t > ghostShake.dur) { ghostShake = null; return null; }
    const d = 1 - t / ghostShake.dur;
    return { dx: Math.sin(t * 70) * ghostShake.amp * d, dy: 0, tint: d };
  },
  wind(t = performance.now() / 1000, x = 0, y = 0) {
    const base = Math.sin(t * 2.1 + x * 0.35 + y * 0.2) * 0.55 + Math.sin(t * 5.3 + x * 0.9) * 0.2;
    const g = gust.dur ? Math.max(0, 1 - Math.abs(((performance.now() - gust.t0) / 1000) / gust.dur * 2 - 1)) * gust.amp : 0;
    return Math.max(-1, Math.min(1, base * (0.6 + g) + g * 0.4));
  },
  busy() { return anims.size > 0 || !!ghostShake; },
  /** true if a renderer called get() within the last 1.5 s (motion then skips its fallback silhouette) */
  consumed(now = performance.now()) { return now - lastGet < 1500; },

  // ---- motion side ----
  drop(uid, { delay = 0, height = 26 } = {}) { anims.set(uid, { t0: performance.now(), kind: 'drop', delay, height, total: delay + 0.9 }); },
  build(uid, dur, { delay = 0 } = {}) { anims.set(uid, { t0: performance.now(), kind: 'build', dur, delay, total: delay + dur + 0.7 }); },
  bump(uid) { anims.set(uid, { t0: performance.now(), kind: 'bump', delay: 0, total: 0.6 }); },
  /** sample without marking consumption (motion's own fallback drawing) */
  peek(uid, now = performance.now()) { const a = anims.get(uid); if (!a) return null; if (now - a.t0 > a.total * 1000) { anims.delete(uid); return null; } return { ...sample(a, now) }; },
  cancel(uid) { anims.delete(uid); },
  shakeGhost(amp = 6, dur = 0.36) { ghostShake = { t0: performance.now(), dur, amp }; },
  gust(amp = 0.8, dur = 2.5) { gust = { t0: performance.now(), dur, amp }; },
  clear() { anims.clear(); ghostShake = null; },
  get size() { return anims.size; },
};

export default pieceFx;
