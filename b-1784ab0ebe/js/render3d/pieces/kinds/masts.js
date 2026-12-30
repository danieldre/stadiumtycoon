// Floodlights (look.kind 'mast'): wood pole with bulbs (Funzel), classic 4-leg lattice mast with a tilted lamp
// frame (Flutlichtmast), tapered tube with a big LED panel (LED-Flutlichtturm). Heads aim at the pitch centre.
// Emits lights[] = {kind:'flood', pos, target, power, angle} (world) – CORE3D decides how many become SpotLights.
import * as THREE from '../../core/three.js';
import { V, C, shade } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { T } from '../units.js';

function aimLocal(o, ctx) {
  // pitch centre (world) → local direction; fallback: local front (+z)
  const pr = ctx.pitchRect || ctx.pitch || ctx.world?.pitch;
  if (!pr) return { yaw: 0, dist: 60, target: V(0, 0, 60) };
  const wc = V((pr.x + pr.w / 2) * T, 0, (pr.y + pr.h / 2) * T);
  const inv = o.M.clone().invert(), lc = wc.clone().applyMatrix4(inv);
  const dist = Math.hypot(lc.x, lc.z);
  // aim at a point 35 % of the way from the pitch centre toward the mast (covers the near half)
  const t = lc.clone().multiplyScalar(dist > 1 ? 1 - Math.min(0.45, 30 / dist) : 1); t.y = 0;
  return { yaw: Math.atan2(lc.x, lc.z), dist, target: t };
}

/** Largest head width w (depth d, offset forward f) whose rotated box stays inside the square footprint (half size hs). */
function fitW(yaw, hs, d, f, want) {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  // corners at (±w/2, f ± d/2) rotated: |x| = w/2·c + |f±d/2|·s ≤ hs, |z| = w/2·s + |f±d/2|·c ≤ hs
  const zf = Math.abs(f) + d / 2, w1 = c > 1e-3 ? 2 * (hs - zf * s) / c : 1e9, w2 = s > 1e-3 ? 2 * (hs - zf * c) / s : 1e9;
  return Math.max(0.8, Math.min(want, w1, w2));
}

export function buildMast(o, def, piece, ctx) {
  const H = o.H, mat = def.look?.mat, aim = aimLocal(o, ctx);
  aim.hs = Math.min(o.L, o.D) / 2 - 0.08;
  const head = new THREE.Matrix4().makeTranslation(0, 0, 0).multiply(new THREE.Matrix4().makeRotationY(aim.yaw));
  if (mat === 'wood') return funzel(o, H, aim, head, def);
  if (mat === 'modern') return ledTower(o, H, aim, head, def);
  return lattice(o, H, aim, head, def);
}

function lampGrid(o, hm, cx, cy, cz, cols, rows, sx, sy, tilt) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0));
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const lp = V((i - (cols - 1) / 2) * sx, (j - (rows - 1) / 2) * sy, 0.1).applyQuaternion(q).add(V(cx, cy, cz));
    const m = hm.clone().multiply(new THREE.Matrix4().compose(lp, q, V(1, 1, 1)));
    o.inst('floodLamp', m, C('#ffffff'));
  }
}

function funzel(o, H, aim, hm, def) {
  const wood = C('#6e5238'), arm = Math.min(3.2, fitW(aim.yaw, aim.hs, 0.7, 0.4, 3.2)), xs = [-0.45, -0.15, 0.15, 0.45].map((k) => k * (arm - 0.5) * 2 / 0.9 * 0.5);
  o.b('wood').cyl(0, 0, 0, H - 0.4, [0.22, 0.13], 8, wood);
  o.b('wood').push(hm).box(0, H - 1.2, 0.15, arm, 0.16, 0.16, wood).pop();
  for (const x of xs) {
    o.b('metal').push(hm).box(x, H - 0.95, 0.3, 0.42, 0.34, 0.26, C('#3f454c')).pop();
    o.inst('floodLamp', hm.clone().multiply(new THREE.Matrix4().compose(V(x, H - 0.95, 0.45), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0, 0)), V(0.4, 0.5, 1))), C('#ffffff'));
  }
  o.b('metal').cyl(0.0, 0.0, 2.5, 3.3, 0.2, 6, C('#59616b')); // junction box
  o.light({ kind: 'flood', pos: V(0, H - 0.8, 0).applyMatrix4(hm), target: aim.target, power: def.light || 1, angle: 0.7 });
}

function lattice(o, H, aim, hm, def) {
  const m = o.b('metal'), st = C('#9ca4ad'), b0 = Math.min(2.3, aim.hs - 0.2), b1 = Math.min(0.6, b0 * 0.4), hTop = H - 3.6;
  const leg = (t) => b0 + (b1 - b0) * t;
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const P = (k, y) => { const t = y / hTop, r = leg(t); return V(corners[k][0] * r, y, corners[k][1] * r); };
  for (let k = 0; k < 4; k++) m.tube(P(k, 0), P(k, hTop), 0.11, 5, st);
  const step = 3.2;
  for (let y = 0; y < hTop - 0.1; y += step) {
    const y1 = Math.min(hTop, y + step);
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      m.tube(P(k, y1), P(k2, y1), 0.04, 4, st);
      m.tube(P(k, y), P(k2, y1), 0.035, 4, st); m.tube(P(k2, y), P(k, y1), 0.035, 4, st);
    }
  }
  // concrete footings
  for (let k = 0; k < 4; k++) o.b('concrete').box(corners[k][0] * b0, 0.3, corners[k][1] * b0, 0.4, 0.6, 0.4, C('#b7b3ab'));
  // ladder cage up one face
  m.tube(V(0.25, 0.5, b0), V(0.25 * 0.4, hTop, b1 + 0.05), 0.02, 3, st); m.tube(V(-0.25, 0.5, b0), V(-0.25 * 0.4, hTop, b1 + 0.05), 0.02, 3, st);
  // head: platform + tilted frame with 6×4 lamps facing the pitch
  o.b('metal').push(hm);
  const hw = fitW(aim.yaw, aim.hs, 1.6, 0.2, 4.2), cols = Math.max(2, Math.round(hw / 0.75)), hh = 2.4, hy = hTop + 1.9, tilt = 0.42;
  o.b('metal').box(0, hTop, 0.2, hw, 0.14, 1.2, shade(st, 0.8));
  for (const x of [-hw / 2, hw / 2]) o.b('metal').tube(V(x, hTop, -0.35), V(x, hTop + 1.0, -0.35), 0.025, 4, st);
  o.b('metal').tube(V(-hw / 2, hTop + 1.0, -0.35), V(hw / 2, hTop + 1.0, -0.35), 0.025, 4, st);
  o.b('metal').tube(V(0, hTop - 0.1, 0), V(0, hy, 0.25), 0.12, 6, st);
  o.b('metal').push(new THREE.Matrix4().makeTranslation(0, hy, 0.35).multiply(new THREE.Matrix4().makeRotationX(tilt)));
  o.b('metal').box(0, 0, -0.14, hw, hh, 0.18, C('#7b838c'));
  for (let i = 0; i <= cols; i++) o.b('metal').box(-hw / 2 + (i * hw) / cols, 0, -0.03, 0.05, hh, 0.08, C('#5f666e'));
  o.b('metal').pop();
  o.b('metal').pop();
  lampGrid(o, hm, 0, hy, 0.35, cols, 3, (hw - 0.2) / cols, hh / 3.2, tilt);
  o.light({ kind: 'flood', pos: V(0, hy, 0.6).applyMatrix4(hm), target: aim.target, power: def.light || 4, angle: 0.62 });
}

function ledTower(o, H, aim, hm, def) {
  const st = C('#d9dde2'), top = H - 6.2, r0 = Math.min(1.1, aim.hs * 0.42);
  o.b('metal').cyl(0, 0, 0, top, [r0, r0 * 0.48], 14, st);
  o.b('concrete').cyl(0, 0, 0, 0.8, r0 + 0.7, 12, C('#b7b3ab'));
  for (let y = 8; y < top; y += 10) o.b('metal').cyl(0, 0, y, y + 0.2, r0 - ((r0 * 0.52) * y) / top + 0.08, 14, shade(st, 0.85));
  const hw = fitW(aim.yaw, aim.hs, 2.4, 0.9, 8.5), hh = Math.min(4.2, hw * 0.5);
  o.b('metal').push(hm);
  o.b('metal').tube(V(0, top - 0.5, 0), V(0, top + 2.4, 0.8), r0 * 0.5, 10, st);
  o.b('metal').box(0, top + 1.6, 0.2, hw * 0.8, 0.2, 1.6, C('#9aa3ab'));
  const hy = top + 3.6, tilt = 0.5;
  o.b('metal').push(new THREE.Matrix4().makeTranslation(0, hy, 0.9).multiply(new THREE.Matrix4().makeRotationX(tilt)));
  o.b('metal').box(0, 0, -0.25, hw, hh, 0.4, C('#3f454c'));
  o.b('metal').box(0, hh / 2 + 0.14, -0.25, hw + 0.1, 0.25, 0.5, CLUB);
  o.b('metal').pop();
  o.b('metal').pop();
  lampGrid(o, hm, 0, hy, 0.9, Math.max(3, Math.round(hw / 0.95)), Math.max(2, Math.round(hh / 0.95)), (hw - 0.3) / Math.max(3, Math.round(hw / 0.95)), (hh - 0.2) / Math.max(2, Math.round(hh / 0.95)), tilt);
  o.light({ kind: 'flood', pos: V(0, hy, 1.2).applyMatrix4(hm), target: aim.target, power: def.light || 16, angle: 0.55 });
}
