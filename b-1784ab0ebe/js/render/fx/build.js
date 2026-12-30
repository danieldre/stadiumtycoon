// Builder FX in world space (grid tiles → world px through fx.view). All functions take grid footprints
// {x, y, w, h, z?, height?} where (x,y) is the min corner in tiles, z the base height, height the piece height.
import { T } from './particles.js';
import { glowSprite, bubbleSprite, fanSprite, puffSprite } from './sprites.js';
import { pieceFx } from './anim.js';
import { ease, COLORS, BUDGET } from '../../../ui/motion/tokens.js';
import { rnd, pick, clamp01, FONT } from './index.js';

export function createBuildFx(fx) {
  const v = fx.view;
  const full = () => fx.full(), on = () => fx.on();
  const ring4 = (f, z = f.z || 0) => [v.w(f.x, f.y, z), v.w(f.x + f.w, f.y, z), v.w(f.x + f.w, f.y + f.h, z), v.w(f.x, f.y + f.h, z)];
  const centre = (f, z = f.z || 0) => v.w(f.x + f.w / 2, f.y + f.h / 2, z);
  const tilePx = () => Math.hypot(v.ex[0], v.ex[1]); // world px per tile edge (~36 for 64×32 iso)
  const path = (c, pts) => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); };
  const lerp2 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const scaleAbout = (pts, c, k) => pts.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]);

  // ---------- placement impact: dust puff ring + ground shock ring (+ fallback silhouette) ----------
  function impact(f, { delay = 0, uid = null, height = 1, small = false, color = null } = {}) {
    if (!on()) return;
    const tp = tilePx(); const size = Math.sqrt(f.w * f.h);
    const go = () => {
      const cs = ring4(f), cc = centre(f);
      if (full()) {
        const n = Math.round((small ? 5 : 8 + size * 3) * fx.q);
        for (let k = 0; k < n; k++) {
          // points along the footprint edge, pushed outward
          const e = k % 4, u = Math.random(); const a = cs[e], b = cs[(e + 1) % 4]; const p = lerp2(a, b, u);
          const dx = p[0] - cc[0], dy = p[1] - cc[1], l = Math.hypot(dx, dy) || 1, sp = rnd(28, 60) * (0.7 + size * 0.15);
          fx.wspawn(T.DUST, p[0], p[1] - 2, (dx / l) * sp, (dy / l) * sp * 0.55 - rnd(4, 14), rnd(0.45, 0.8), tp * rnd(0.45, 0.7) * (small ? 0.7 : 1), pick(COLORS.dust), { drag: 4.2, g: -10 });
        }
        if (!small) for (let k = 0; k < 4; k++) fx.wspawn(T.SPARK, cc[0] + rnd(-tp, tp) * 0.4 * f.w, cc[1] - rnd(0, height * tp * 0.5), rnd(-50, 50), rnd(-90, -40), 0.45, 9, COLORS.white, { drag: 3, g: 120 });
      }
      // ground shock ring (diamond grows out & fades) – also in reduced, as a static fade
      fx.add({ dur: 0.45, space: 'world', under: true, draw(c) {
        const k = this.t / 0.45, kk = full() ? ease.out(k) : 1;
        c.globalAlpha = (1 - k) * 0.7; c.strokeStyle = color || '#ffffff'; c.lineWidth = 2.2 / Math.max(0.5, v.s);
        path(c, scaleAbout(ring4(f), centre(f), 1 + kk * 0.35)); c.stroke();
        c.globalAlpha = (1 - k) * 0.25; c.fillStyle = color || '#ffffff'; path(c, ring4(f)); c.fill();
      } });
      // Fallback: renderer doesn't consume pieceFx → draw a squash/stretch silhouette pop ourselves.
      if (uid != null && !pieceFx.consumed()) silhouette(f, uid, height);
    };
    delay > 0 ? fx.add({ dur: delay, ambient: false, draw() {}, done: go }) : go();
  }
  // Optional real art (DESIGN drawPiece + ENGINE world.iso): the fallback pop then shows the actual piece squashing.
  let art = null; // {drawPiece, iso, getDef(id), state()}
  function setArt(a) { art = a && typeof a.drawPiece === 'function' && a.iso?.toScreen ? a : null; }
  function silhouette(f, uid, height) {
    if (art && f.def) return artPop(f, uid);
    fx.add({ dur: 0.75, space: 'world', draw(c) {
      const a = pieceFx.peek(uid); if (!a) { this.t = this.dur; return; }
      const base = ring4(f), cc = centre(f); const hpx = height * Math.abs(v.ez[1]);
      const pts = base.map((p) => [cc[0] + (p[0] - cc[0]) * a.sx, cc[1] + (p[1] - cc[1]) * a.sx - a.lift]);
      const H = hpx * a.sy;
      c.globalAlpha = 0.55 * Math.max(a.flash, 0.25) * (1 - this.t / 0.75) * a.alpha;
      c.fillStyle = '#ffffff';
      // top face
      c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1] - H) : c.moveTo(p[0], p[1] - H))); c.closePath(); c.fill();
      // two visible side faces
      c.globalAlpha *= 0.7;
      for (const [i, j] of [[1, 2], [2, 3]]) { c.beginPath(); c.moveTo(pts[i][0], pts[i][1]); c.lineTo(pts[j][0], pts[j][1]); c.lineTo(pts[j][0], pts[j][1] - H); c.lineTo(pts[i][0], pts[i][1] - H); c.closePath(); c.fill(); }
    } });
  }

  function artPop(f, uid) {
    fx.add({ dur: 0.75, space: 'world', draw(c) {
      const a = pieceFx.peek(uid); if (!a) { this.t = this.dur; return; }
      const O = toXY(art.iso.toScreen(0, 0, 0)); const C = toXY(art.iso.toScreen(f.x + f.w / 2, f.y + f.h / 2, f.z || 0));
      const d = fx.dpr, s = v.s;
      // engine world px = our world px + O
      c.setTransform(d * s, 0, 0, d * s, d * (v.ox - s * O[0]), d * (v.oy - s * O[1]));
      c.translate(C[0], C[1] - a.lift); c.scale(a.sx, a.sy); c.translate(-C[0], -C[1]);
      c.globalAlpha = a.alpha;
      try { art.drawPiece(c, f.def, { x: f.x, y: f.y, z: f.z || 0, w: f.w, h: f.h, rot: f.rot | 0, viewRot: art.viewRot ? art.viewRot() : 0, iso: art.iso, t: this.t, lod: 0, state: art.state?.(), piece: f.piece, fill: 0 }); } catch (e) { art = null; }
      if (a.flash > 0.02) { c.globalCompositeOperation = 'source-atop'; c.globalAlpha = a.flash * 0.8; c.fillStyle = '#ffffff'; c.fillRect(C[0] - 400, C[1] - 600, 800, 800); }
    } });
  }
  const toXY = (r) => (Array.isArray(r) ? r : [r.x, r.y]);

  // ---------- selection ring (tap on a piece with no tool) ----------
  function select(f) {
    if (!on()) return;
    fx.add({ dur: 0.5, space: 'world', under: true, draw(c) { const k = this.t / 0.5; c.globalAlpha = 1 - k; c.strokeStyle = '#4dabf7'; c.lineWidth = 2.5 / Math.max(0.5, v.s); path(c, scaleAbout(ring4(f), centre(f), 1 + (full() ? 0.25 * k : 0))); c.stroke(); } });
  }

  // ---------- bulldoze poof: grey cloud + debris chunks bouncing on the ground ----------
  function poof(f, { height = 1 } = {}) {
    if (!on()) return;
    const cc = centre(f), tp = tilePx(), size = Math.sqrt(f.w * f.h), hp = height * Math.abs(v.ez[1]);
    if (full()) {
      const nP = Math.round((10 + size * 5) * fx.q), nD = Math.round((8 + size * 6) * fx.q);
      for (let k = 0; k < nP; k++) {
        const a = Math.random() * 6.283, r = Math.random() * tp * 0.45 * f.w;
        fx.wspawn(T.DUST, cc[0] + Math.cos(a) * r, cc[1] + Math.sin(a) * r * 0.5 - rnd(0, hp), Math.cos(a) * rnd(20, 70), Math.sin(a) * rnd(10, 35) - rnd(10, 40), rnd(0.6, 1.1), tp * rnd(0.6, 1.0) * (0.8 + size * 0.15), pick([COLORS.smoke, COLORS.steam, COLORS.dust[0]]), { drag: 3.2, g: -18 });
      }
      for (let k = 0; k < nD; k++) {
        const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), sp = rnd(60, 170);
        const fl = cc[1] + rnd(-0.3, 0.45) * tp * f.h * 0.5;
        fx.wspawn(T.DEBRIS, cc[0] + rnd(-0.3, 0.3) * tp * f.w, cc[1] - rnd(0, hp * 0.8), Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.9, 1.4), rnd(3, 6.5), pick(COLORS.debris), { g: 520, vr: rnd(-14, 14), floor: fl });
      }
    } else {
      fx.wspawn(T.DUST, cc[0], cc[1] - 6, 0, -6, 0.6, tp * 1.2, COLORS.smoke, { drag: 2 });
    }
    // dark scorch diamond that fades (where the piece stood)
    fx.add({ dur: 0.9, space: 'world', under: true, draw(c) { c.globalAlpha = 0.28 * (1 - this.t / 0.9); c.fillStyle = '#3b2f22'; path(c, ring4(f)); c.fill(); } });
  }

  // ---------- invalid: red pulsing footprint + X, ghost shake (via pieceFx), returns screen anchor ----------
  function invalid(f) {
    if (!on()) return;
    pieceFx.shakeGhost(full() ? 6 : 0, 0.36);
    fx.add({ dur: 0.7, space: 'world', draw(c) {
      const k = this.t / 0.7; const pul = full() ? 0.5 + 0.5 * Math.cos(this.t * 26) : 1;
      const dx = full() ? Math.sin(this.t * 70) * 3 * (1 - k) : 0;
      const pts = ring4(f).map((p) => [p[0] + dx, p[1]]);
      c.globalAlpha = (1 - k) * (0.25 + 0.3 * pul); c.fillStyle = COLORS.invalid; path(c, pts); c.fill();
      c.globalAlpha = (1 - k) * 0.95; c.strokeStyle = COLORS.invalid; c.lineWidth = 2.5 / Math.max(0.5, v.s); path(c, pts); c.stroke();
      const cc = centre(f); const r = Math.min(10, tilePx() * 0.28 * Math.sqrt(f.w * f.h)) ;
      c.lineWidth = 3.2 / Math.max(0.5, v.s); c.lineCap = 'round'; c.strokeStyle = '#ffffff';
      c.beginPath(); c.moveTo(cc[0] - r + dx, cc[1] - r * 0.55); c.lineTo(cc[0] + r + dx, cc[1] + r * 0.55); c.moveTo(cc[0] + r + dx, cc[1] - r * 0.55); c.lineTo(cc[0] - r + dx, cc[1] + r * 0.55); c.stroke();
    } });
  }

  // ---------- construction: scaffolding + timelapse (renderer reads pieceFx.build for the rising art) ----------
  let scaffolds = 0; const byUid = new Map();
  // dur = seconds of (remaining) construction; from = progress already done (0..1, e.g. resumed after reload).
  // Long real builds (> 6 s) run as ambient effects (30 fps, fewer sparks). Returns {finish()} or null.
  function scaffold(f, { height = 3, dur = 2.5, uid = null, label = '', from = 0 } = {}) {
    if (!on()) return null;
    if (uid != null && byUid.has(uid)) return byUid.get(uid);
    if (uid != null && full() && dur <= 8) pieceFx.build(uid, dur); // reduced/off: the real piece is simply there
    if (scaffolds >= (BUDGET[fx.full() ? 'full' : 'reduced'].scaffolds || 4)) return null;
    scaffolds++;
    const reduced = !full(); let nextPuff = 0, nextSpark = 0.2; const long = dur > 6; const rate = long ? 3 : 1;
    const levels = Math.max(2, Math.min(8, Math.round(height)));
    const prog = (t) => clamp01(from + (1 - from) * (t / dur));
    let finished = false;
    const finishFx = () => { if (finished) return; finished = true; impact(f, { height }); const top = v.toScreen(...v.w(f.x + f.w / 2, f.y + f.h / 2, height)); fx.sparkle(top[0], top[1], 16, COLORS.gold, { speed: 160 }); fx.wake(); };
    const e = fx.add({ dur: dur + 0.9, space: 'world', ambient: long, done() { scaffolds--; if (uid != null) byUid.delete(uid); }, update(dt) {
      if (this.t >= dur) { finishFx(); return; }
      if (reduced) return;
      const k = prog(this.t); const cs = ring4(f); const zH = height * ease.inOut(k);
      if ((nextPuff -= dt) <= 0) { nextPuff = rnd(0.18, 0.35) * rate; const e = (Math.random() * 4) | 0; const p = lerp2(cs[e], cs[(e + 1) % 4], Math.random()); fx.wspawn(T.DUST, p[0], p[1], rnd(-14, 14), rnd(-14, -4), rnd(0.5, 0.8), tilePx() * 0.5, pick(COLORS.dust), { drag: 3 }); }
      if ((nextSpark -= dt) <= 0) { nextSpark = rnd(0.08, 0.22) * rate; const e = (Math.random() * 4) | 0; const p = lerp2(cs[e], cs[(e + 1) % 4], Math.random()); const top = v.w(0, 0, zH); for (let j = 0; j < 3; j++) fx.wspawn(T.SPARK, p[0], p[1] + top[1], rnd(-60, 60), rnd(-80, -10), rnd(0.25, 0.45), 7, pick(['#ffd84d', '#ffffff', '#ffb020']), { g: 380, drag: 1 }); }
    }, draw(c) {
      const t = this.t, k = t >= dur ? 1 : prog(t); const out = t > dur ? 1 - (t - dur) / 0.9 : 1;
      const zTop = height * (reduced ? 1 : ease.inOut(k)) + 0.35; const cs = ring4(f);
      const up = (p, z) => { const o = v.w(0, 0, z); return [p[0] + o[0], p[1] + o[1]]; };
      // Fallback "blueprint" block rising when no renderer consumes the build hook.
      if (uid != null && !pieceFx.consumed()) {
        const zb = height * ease.inOut(k); c.globalAlpha = 0.35 * out; c.fillStyle = '#9fdcff';
        for (const [i, j] of [[1, 2], [2, 3]]) { const a = cs[i], b = cs[j]; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); const B = up(b, zb), A = up(a, zb); c.lineTo(B[0], B[1]); c.lineTo(A[0], A[1]); c.closePath(); c.fill(); }
        c.globalAlpha = 0.5 * out; path(c, cs.map((p) => up(p, zb))); c.fill();
      }
      c.globalAlpha = 0.95 * out; c.lineCap = 'round';
      const lw = 1.6 / Math.max(0.6, v.s);
      // poles: corners + midpoints on long edges
      const poles = []; for (let e = 0; e < 4; e++) { const a = cs[e], b = cs[(e + 1) % 4]; const len = e % 2 ? f.h : f.w; const n = Math.max(1, Math.round(len / 2)); for (let i = 0; i < n; i++) poles.push(lerp2(a, b, i / n)); }
      c.strokeStyle = '#c7a25a'; c.lineWidth = lw;
      c.beginPath(); for (const p of poles) { const q = up(p, zTop); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); } c.stroke();
      // planks per level (only up to current height)
      c.strokeStyle = '#8a6a48'; c.lineWidth = lw * 1.5;
      for (let l = 1; l <= levels; l++) { const z = (l / levels) * height; if (z > zTop) break; c.beginPath(); cs.forEach((p, i) => { const q = up(p, z); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.stroke(); }
      // diagonal braces on the two visible faces
      c.strokeStyle = 'rgba(199,162,90,.7)'; c.lineWidth = lw * 0.8; c.beginPath();
      for (const [i, j] of [[1, 2], [2, 3]]) for (let l = 0; l < levels; l++) { const z0 = (l / levels) * height, z1 = ((l + 1) / levels) * height; if (z1 > zTop) break; const a = up(cs[i], z0), b = up(cs[j], z1); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }
      c.stroke();
      // crane hook bobbing above + progress ring (timelapse dial)
      const cc = centre(f); const top = up(cc, zTop + 1.2);
      if (!reduced && k < 1) { c.strokeStyle = '#4a5560'; c.lineWidth = lw * 0.7; c.beginPath(); c.moveTo(top[0], top[1] - 40); c.lineTo(top[0], top[1] + Math.sin(t * 3) * 3); c.stroke(); c.fillStyle = '#ffcf3f'; c.fillRect(top[0] - 3, top[1] + Math.sin(t * 3) * 3, 6, 4); }
      const [sx, sy] = v.toScreen(top[0], top[1] - 10);
      c.setTransform(fx.dpr, 0, 0, fx.dpr, sx * fx.dpr, sy * fx.dpr);
      const R = 13; c.globalAlpha = 0.9 * out;
      c.fillStyle = 'rgba(11,15,20,.78)'; c.beginPath(); c.arc(0, 0, R + 3, 0, 7); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, R - 1, 0, 7); c.stroke();
      c.strokeStyle = k >= 1 ? COLORS.green : '#ffcf3f'; c.beginPath(); c.arc(0, 0, R - 1, -Math.PI / 2, -Math.PI / 2 + 6.283 * k); c.stroke();
      c.fillStyle = '#fff'; c.font = `900 9px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(k >= 1 ? '✓' : Math.round(k * 100) + '%', 0, 0.5);
      if (label && t < dur) { c.font = `800 10px ${FONT}`; c.fillStyle = '#ffe27a'; c.fillText(label, 0, -R - 9); }
      c.textAlign = 'start';
    } });
    // cancel(): the piece went away under its scaffold (undo of a placement / Ausbauen, bulldozed while building) – no "done" fx
    const h = { finish() { if (e.t < dur) { e.t = dur; } finishFx(); }, cancel() { finished = true; e.t = dur + 1; } };
    if (uid != null) byUid.set(uid, h);
    return h;
  }
  const scaffoldOf = (uid) => byUid.get(uid) || null;

  // ---------- land bought: fence/border sweep around the new plot + grass shimmer ----------
  function fenceSweep(f, { dur = 1.1 } = {}) {
    if (!on()) return;
    const reduced = !full();
    const per = 2 * (f.w + f.h); const posts = []; // positions along perimeter in tile units
    for (let d = 0; d <= per; d += 1) posts.push(d);
    const at = (d) => { // perimeter param → grid point, clockwise from (x,y)
      if (d <= f.w) return [f.x + d, f.y]; d -= f.w; if (d <= f.h) return [f.x + f.w, f.y + d]; d -= f.h; if (d <= f.w) return [f.x + f.w - d, f.y + f.h]; d -= f.w; return [f.x, f.y + f.h - d];
    };
    fx.add({ dur: dur + 1.0, space: 'world', draw(c) {
      const t = this.t, k = reduced ? 1 : clamp01(t / dur), out = t > dur + 0.4 ? 1 - (t - dur - 0.4) / 0.6 : 1;
      // shimmer fill
      c.globalAlpha = 0.22 * out * (reduced ? 1 : Math.sin(clamp01(t / (dur + 0.4)) * Math.PI)); c.fillStyle = COLORS.grass; path(c, ring4(f)); c.fill();
      // traced border
      const head = per * ease.inOut(k);
      c.globalAlpha = out; c.strokeStyle = '#ffe27a'; c.lineWidth = 2.4 / Math.max(0.5, v.s); c.lineJoin = 'round';
      c.beginPath(); let p = v.w(...at(0)); c.moveTo(p[0], p[1]);
      for (const d of [f.w, f.w + f.h, 2 * f.w + f.h, per]) { if (d > head) break; p = v.w(...at(d)); c.lineTo(p[0], p[1]); }
      p = v.w(...at(head)); c.lineTo(p[0], p[1]); c.stroke();
      // fence posts pop up as the head passes
      c.fillStyle = '#fff6e0'; const ph = Math.abs(v.ez[1]) * 0.45;
      for (const d of posts) { if (d > head) break; const e = reduced ? 1 : ease.back(clamp01((head - d) / 1.2)); const q = v.w(...at(d)); c.fillRect(q[0] - 1.2, q[1] - ph * e, 2.4, ph * e); }
      // glowing head
      if (k < 1) { c.globalCompositeOperation = 'lighter'; const img = glowSprite('#ffe27a'); c.drawImage(img, p[0] - 12, p[1] - 12, 24, 24); }
    } });
    if (full()) fx.add({ dur, draw() {}, done: () => { const cc = v.toScreen(...centre(f)); fx.sparkle(cc[0], cc[1], 18, COLORS.green, { speed: 180 }); } });
  }

  // ---------- thought bubbles (RCT style) ----------
  const bubbles = []; const recent = new Map();
  function bubble(text, gx, gy, gz = 1.2) {
    if (!on() || !text) return false;
    const now = performance.now(); if (now - (recent.get(text) || 0) < 2500) return false; recent.set(text, now);
    if (recent.size > 40) recent.delete(recent.keys().next().value);
    const cap = BUDGET[fx.full() ? 'full' : 'reduced'].bubbles; if (bubbles.length >= cap) { const o = bubbles.shift(); o.t = Math.max(o.t, o.dur - 0.25); }
    const spr = bubbleSprite(text); const reduced = !full(); const wob = Math.random() * 6;
    const e = fx.add({ dur: 2.4, draw(c) {
      const t = this.t, k = t / this.dur; const [x, y] = v.screen(gx, gy, gz);
      const sc = reduced ? 1 : t < 0.3 ? ease.back(t / 0.3) : 1; const a = k > 0.8 ? (1 - k) / 0.2 : reduced ? clamp01(t / 0.15) : 1;
      const dy = reduced ? 0 : -t * 6 + Math.sin(t * 3 + wob) * 1.5;
      c.globalAlpha = a; c.setTransform(sc * fx.dpr, 0, 0, sc * fx.dpr, x * fx.dpr, (y + dy) * fx.dpr);
      c.drawImage(spr.canvas, -10, -spr.h, spr.w, spr.h); // tail dots point down-left to the fan
    }, done() { const i = bubbles.indexOf(e); if (i >= 0) bubbles.splice(i, 1); } });
    bubbles.push(e); return true;
  }

  // ---------- ambient steam / smoke emitters (kiosks, grills) ----------
  let emitters = []; // [{x,y,z,kind}] grid
  let ambient = null;
  function setEmitters(list) { emitters = list || []; ensureAmbient(); }
  function ensureAmbient() {
    if (!full() || !emitters.length) { if (ambient) { ambient.dur = 0; ambient = null; } return; }
    if (ambient) return;
    let acc = 0;
    ambient = fx.add({ dur: 1e9, ambient: true, draw() {}, update(dt) {
      if (!emitters.length || !full()) { this.dur = 0; ambient = null; return; }
      acc += dt; if (acc < 0.16) return; acc = 0;
      // nearest N emitters to view centre (on screen)
      const sz = fx.size; const max = BUDGET.full.emitters; let n = 0;
      for (const e of emitters) {
        if (n >= max) break;
        const [x, y] = v.w(e.x, e.y, e.z ?? 1.1); const [sx, sy] = v.toScreen(x, y);
        if (sx < -20 || sy < -20 || sx > sz.w + 20 || sy > sz.h + 20) continue;
        n++; if (Math.random() > 0.55) continue;
        const smoke = e.kind === 'smoke';
        fx.wspawn(T.STEAM, x + rnd(-3, 3), y, rnd(-4, 6), rnd(-26, -16), rnd(1.1, 1.7), rnd(7, 11), smoke ? COLORS.smoke : COLORS.steam, { drag: 0.6, g: -6 });
      }
    } });
  }

  // ---------- fallback fan stream (until ENGINE emits fan:* events) ----------
  function fanStream(from, to, { n = 24, dur = 4 } = {}) {
    if (!full() || !from.length || !to.length) return;
    const shirts = ['#e5483b', '#ffffff', '#ffcf3f', '#4dabf7'];
    const fans = Array.from({ length: n }, (_, i) => { const a = pick(from), b = pick(to); return { a, b, d: (i / n) * dur * 0.6 + rnd(0, 0.3), sp: rnd(0.9, 1.25), shirt: pick(shirts), ph: Math.random() * 6 }; });
    fx.add({ dur: dur + 1, space: 'world', draw(c) {
      const t = this.t;
      for (const f of fans) {
        const k = clamp01(((t - f.d) * f.sp) / (dur * 0.5)); if (t < f.d || k >= 1) continue;
        // walk L-shaped (x first, then y) like on a path grid
        const mx = Math.abs(f.b[0] - f.a[0]), my = Math.abs(f.b[1] - f.a[1]), tot = mx + my || 1, s = k * tot;
        const gx = s < mx ? f.a[0] + Math.sign(f.b[0] - f.a[0]) * s : f.b[0], gy = s < mx ? f.a[1] : f.a[1] + Math.sign(f.b[1] - f.a[1]) * (s - mx);
        const [x, y] = v.w(gx, gy, 0); const bob = Math.abs(Math.sin(t * 12 + f.ph)) * 1.2;
        c.globalAlpha = Math.min(1, k * 8, (1 - k) * 8);
        c.drawImage(fanSprite(f.shirt), x - 4, y - 14 - bob, 8, 14);
      }
    } });
  }

  // ---------- wind gust (flags wave harder via pieceFx.wind) + drifting leaves ----------
  function gust(area) {
    pieceFx.gust(0.9, 2.6);
    if (!full() || !area) return;
    const n = Math.round(10 * fx.q);
    for (let k = 0; k < n; k++) { const [x, y] = v.w(area.x + Math.random() * area.w, area.y + Math.random() * area.h, rnd(0.5, 2.5)); fx.wspawn(T.DEBRIS, x - 40, y, rnd(60, 110), rnd(-10, 10), rnd(1.6, 2.4), rnd(2, 3.4), pick(['#6f7a3d', '#c9b08a']), { vr: rnd(-8, 8), delay: Math.random() * 0.8 }); }
    fx.wake(false); // ambient: 30 fps is plenty for drifting leaves
  }

  return { setArt, select, impact, poof, invalid, scaffold, scaffoldOf, fenceSweep, bubble, setEmitters, ensureAmbient, fanStream, gust, centre, ring4, tilePx, get scaffolds() { return scaffolds; } };
}
void puffSprite;
