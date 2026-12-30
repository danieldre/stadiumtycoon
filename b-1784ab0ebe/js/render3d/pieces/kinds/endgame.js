// Endgame pieces (250k arc, docs/ENDGAME.md): own art by catalog id, whatever look.kind they borrow for 2D/logic.
// index.js wrap() calls ENDGAME[def.id](o, def, piece, ctx) before the look.kind builder.
// Local frame as everywhere: origin = footprint centre on the piece base, +x = footprint[0], front (path/pitch side) = +z.
// Animated light uses material 'pulse' (materials.js: sprite mode = twinkling dots, strip mode = running light), the
// rocket 'rocket' (lifts at kickoff) and 'steamK' (kickoff steam), all driven by ANIM_U in core/anim.js.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { CLUB, CLUB_ALT } from '../club.js';
import { T, ZU, hash01, rng } from '../units.js';
import { atlasRect } from './stands.js';
import { bowlTop, domeLift } from './spectacle.js';
import { piecesAt } from '../nb.js';

const WHITE = C('#f2f1ed'), DARK = C('#23272d'), STEEL = C('#c9ced4'), GLASS = C('#ffffff'), CYAN = C('#5fe3ff');
const R = (x, y, z, yaw = 0) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));
const sign = (o, name, x, y, z, w, h, n = V(0, 0, 1)) => o.b('atlas').panel(x, y, z, w, h, C('#ffffff'), atlasRect(name), n);
const lit = (c, k = 1.6) => (typeof c === 'string' ? C(c) : c.clone()).multiplyScalar(k);

/** running light strip (pulse, strip mode) on quad a-b-c-d; u0/u1 = waves at the a/b ends, speed in waves/s */
function strip(o, a, b, c, d, n, col, u0, u1, speed) { o.b('pulse').quad(a, b, c, d, n, col, [[u0, -speed], [u1, -speed], [u1, -speed], [u0, -speed]]); }
/** twinkling dot (pulse, sprite mode): horizontal (n = up) or vertical quad of size s at p; phase/rate integers */
function dot(o, p, s, col, phase, rate, n = V(0, 1, 0)) {
  const h = s / 2, uv = [[phase, rate], [phase + 1, rate], [phase + 1, rate + 1], [phase, rate + 1]];
  if (Math.abs(n.y) > 0.5) o.b('pulse').quad(V(p.x - h, p.y, p.z - h), V(p.x + h, p.y, p.z - h), V(p.x + h, p.y, p.z + h), V(p.x - h, p.y, p.z + h), n, col, uv);
  else if (Math.abs(n.z) > 0.5) o.b('pulse').quad(V(p.x - h, p.y - h, p.z), V(p.x + h, p.y - h, p.z), V(p.x + h, p.y + h, p.z), V(p.x - h, p.y + h, p.z), n, col, uv);
  else o.b('pulse').quad(V(p.x, p.y - h, p.z - h), V(p.x, p.y - h, p.z + h), V(p.x, p.y + h, p.z + h), V(p.x, p.y + h, p.z - h), n, col, uv);
}
/** tube along x (n-gon) from x0 to x1 at (y, z), radius r */
const tubeX = (o, mat, x0, x1, y, z, r, n, col) => o.b(mat).tube(V(x0, y, z), V(x1, y, z), r, n, col);
/** ring (n segments) in the y/z plane at x, centre (y, z), radius r */
function hoopX(o, mat, x, y, z, r, n, rad, col) { for (let i = 0; i < n; i++) { const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2; o.b(mat).tube(V(x, y + Math.sin(a0) * r, z + Math.cos(a0) * r), V(x, y + Math.sin(a1) * r, z + Math.cos(a1) * r), rad, 4, col); } }
/** puffs of the always-on steam (material 'smoke', vertex colour = (t, seed, 1)) */
function steamPuffs(o, x, y, z, top, k = 4, r0 = 0.3) {
  o.anim({ kind: 'smoke', pos: o.w(V(x, y, z)) });
  for (let i = 0; i < k; i++) {
    const t = i / (k - 1), pc = new THREE.Color(t, hash01(i, o.seed & 4095, x * 7.1 + z), 1), yy = y + (top - y) * t, r = r0 + r0 * 1.2 * t;
    o.b('smoke').quad(V(x - r, yy - r, z), V(x + r, yy - r, z), V(x + r, yy + r, z), V(x - r, yy + r, z), V(0, 0, 1), pc, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    o.b('smoke').quad(V(x, yy - r, z - r), V(x, yy - r, z + r), V(x, yy + r, z + r), V(x, yy + r, z - r), V(1, 0, 0), pc, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
}
/** simple waving flag on a pole (material 'flag', uv.x 0 at the pole) */
function flag(o, x, z, h, col, col2) {
  o.b('metal').cyl(x, z, 0, h, 0.07, 6, STEEL);
  const w = 2.4, fh = 1.5, y1 = h - 0.2, n = 6;
  for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n; o.b('flag').quad(V(x + a * w, y1 - fh, z), V(x + b * w, y1 - fh, z), V(x + b * w, y1, z), V(x + a * w, y1, z), V(0, 0, 1), i % 2 && col2 ? col2 : col, [[a, 0], [b, 0], [b, 1], [a, 1]]); }
  o.anim({ kind: 'flag', pos: o.w(V(x, h, z)) });
}

// ================================================================== Hyperloop-Portal (12×4, 36 × 12 m, 11.25 m)
function hyperloop(o) {
  const L = o.L, D = o.D, yT = 7.0, zt = -1.6, Rt = 2.0;
  o.b('stone').box(0, 0.04, 0, L - 0.2, 0.08, D - 0.2, C('#ffffff'), { faces: 't' });
  // station hall: glass box the tube passes through, white vaulted shell roof
  const hx0 = -L / 2 + 0.8, hx1 = -L / 2 + 17, hz0 = -D / 2 + 0.6, hz1 = D / 2 - 1.4, hh = 9.6, cx = (hx0 + hx1) / 2, hl = hx1 - hx0;
  o.b('concrete').box(cx, 0.25, (hz0 + hz1) / 2, hl, 0.5, hz1 - hz0, C('#dcd9d3'));
  o.b('glass').box(cx, hh / 2, hz1, hl, hh, 0.06, GLASS, { faces: 's' }); o.b('glass').box(hx0, hh / 2, (hz0 + hz1) / 2, 0.06, hh, hz1 - hz0, GLASS, { faces: 'w' });
  o.b('glass').box(cx, hh / 2, hz0, hl, hh, 0.06, GLASS, { faces: 'n' });
  for (let x = hx0; x <= hx1 + 0.01; x += hl / 6) o.b('paint').box(x, hh / 2, hz1 + 0.08, 0.22, hh, 0.22, WHITE);
  const nArc = 8, span = hz1 - hz0;
  for (let i = 0; i < nArc; i++) {
    const a0 = i / nArc, a1 = (i + 1) / nArc, z0 = hz0 - 0.6 + a0 * (span + 1.2), z1 = hz0 - 0.6 + a1 * (span + 1.2), y = (t) => hh + Math.sin(Math.PI * t) * 1.5;
    o.b('paint').quad(V(hx0 - 0.6, y(a0), z0), V(hx1 + 0.6, y(a0), z0), V(hx1 + 0.6, y(a1), z1), V(hx0 - 0.6, y(a1), z1), V(0, 1, 0), C('#f1f3f5'));
    o.b('paint').quad(V(hx0 - 0.6, y(a0) - 0.2, z0), V(hx1 + 0.6, y(a0) - 0.2, z0), V(hx1 + 0.6, y(a1) - 0.2, z1), V(hx0 - 0.6, y(a1) - 0.2, z1), V(0, -1, 0), C('#9aa3ab'));
  }
  o.b('neon').box(cx, hh - 0.1, hz1 + 0.25, hl + 1, 0.12, 0.12, CYAN);
  sign(o, 'hyperloop', cx, hh - 1.4, hz1 + 0.2, 10, 1.25);
  for (const x of [cx - 3, cx + 3]) { o.b('glass').box(x, 1.35, hz1 + 0.05, 2.4, 2.7, 0.06, GLASS, { faces: 's' }); o.b('metal').box(x, 2.75, hz1 + 0.1, 2.6, 0.12, 0.2, DARK); }
  // platform (boarding level beside the tube) + escalator inside
  o.b('concrete').box(cx, yT - Rt - 0.15, zt + Rt + 1.9, hl - 1, 0.3, 3.2, C('#e4e1db'));
  o.b('paint').beam(V(cx - 5, 0.5, zt + Rt + 2.6), V(cx + 1, yT - Rt, zt + Rt + 2.6), 1.2, 0.4, C('#c9ccd0'));
  o.b('glassT').box(cx, yT - Rt + 0.55, zt + Rt + 0.35, hl - 1, 1.1, 0.04, C('#d8e6ee'), { faces: 'sn' });
  // the tube: glass on Y-piers, steel hoops every 3 m, running light strips inside (strip mode, fast)
  tubeX(o, 'glassT', -L / 2, L / 2, yT, zt, Rt, 14, C('#d9f2fa'));
  for (let x = -L / 2 + 0.3; x <= L / 2; x += 3) hoopX(o, 'metal', x, yT, zt, Rt + 0.08, 10, 0.09, STEEL);
  for (const [dy, dz] of [[-Rt + 0.25, 0], [Rt - 0.3, 0], [0, Rt - 0.25], [0, -Rt + 0.25]]) {
    const y = yT + dy, z = zt + dz, n = dz ? V(0, 0, -Math.sign(dz)) : V(0, -Math.sign(dy), 0), w = 0.22;
    const a = V(-L / 2, y, z), b = V(L / 2, y, z), off = dz ? V(0, w, 0) : V(0, 0, w);
    strip(o, a.clone().sub(off), b.clone().sub(off), b.clone().add(off), a.clone().add(off), n, lit(CYAN, dz ? 1.1 : 1.7), -L / 2 / 7, L / 2 / 7, dz ? 1.6 : 2.4);
  }
  for (let x = hx1 + 4; x < L / 2; x += 9) {
    o.b('concrete').cyl(x, zt, 0, yT - Rt - 1.4, [0.75, 0.55], 10, C('#dedbd5'));
    for (const s of [-1, 1]) o.b('concrete').tube(V(x, yT - Rt - 1.5, zt), V(x, yT - Rt * 0.55, zt + s * Rt * 0.95), 0.28, 6, C('#dedbd5'));
  }
  // portal: white rounded frame where the tube leaves the hall + club ring at the far end
  const px = hx1 + 0.6, pr = Rt + 1.1;
  for (let i = 0; i < 20; i++) { const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2; o.b('paint').beam(V(px, yT + Math.sin(a0) * pr, zt + Math.cos(a0) * pr), V(px, yT + Math.sin(a1) * pr, zt + Math.cos(a1) * pr), 1.0, 1.1, WHITE); }
  hoopX(o, 'neon', px - 0.6, yT, zt, Rt + 0.5, 20, 0.1, CYAN); hoopX(o, 'neon', px + 0.6, yT, zt, Rt + 0.5, 20, 0.1, CYAN);
  hoopX(o, 'paint', L / 2 - 0.4, yT, zt, Rt + 0.35, 16, 0.3, CLUB);
  // capsule docked in the station: white pill, dark window band, club stripe
  const c0 = cx - 1, cl = 10;
  o.b('paint').push(R(0, 0, 0)).tube(V(c0 - cl / 2, yT - 0.2, zt), V(c0 + cl / 2, yT - 0.2, zt), 1.45, 12, WHITE).pop();
  o.b('paint').blob(V(c0 + cl / 2, yT - 0.2, zt), 2.6, 1.45, 1.45, WHITE, 1); o.b('paint').blob(V(c0 - cl / 2, yT - 0.2, zt), 1.6, 1.45, 1.45, WHITE, 1);
  for (const s of [-1, 1]) { o.b('paint').box(c0, yT + 0.25, zt + s * 1.38, cl - 0.6, 0.55, 0.12, C('#1b2230')); o.b('paint').box(c0, yT - 0.75, zt + s * 1.4, cl + 2, 0.22, 0.1, CLUB); }
  o.b('neon').box(c0, yT - 1.62, zt, cl, 0.06, 0.6, CYAN);
  o.light({ kind: 'accent', pos: V(cx, 0.4, D / 2 - 0.4), target: V(cx, hh, hz1), power: 0.5, angle: 0.7 });
  o.anim({ kind: 'hyperloop', pos: o.w(V(0, yT, zt)) });
}

// ================================================================== Flughafen-Express (12×4): viaduct station + airport train
function flughafen(o) {
  const L = o.L, D = o.D, yd = 6.0, zg = -1.4, gw = 7.4, blue = C('#1f3a6e');
  o.b('stone').box(0, 0.04, 0, L - 0.2, 0.08, D - 0.2, C('#ffffff'), { faces: 't' });
  // viaduct: box girder on hammerhead piers
  o.b('concrete').box(0, yd - 0.7, zg, L, 1.4, gw, C('#e2dfd9'));
  o.b('concrete').box(0, yd - 1.5, zg, L, 0.2, gw - 2.2, C('#cfcbc3'));
  for (let x = -L / 2 + 3; x < L / 2; x += 10) { o.b('concrete').box(x, (yd - 1.4) / 2, zg, 1.6, yd - 1.4, 2.2, C('#d9d6cf')); o.b('concrete').box(x, yd - 1.7, zg, 2.0, 0.6, gw - 0.6, C('#d9d6cf')); }
  for (const tz of [zg - 1.8, zg + 1.8]) for (const s of [-0.72, 0.72]) o.b('metal').box(0, yd + 0.08, tz + s, L, 0.16, 0.08, C('#8b8f94'));
  o.b('gravel').box(0, yd + 0.01, zg, L, 0.02, gw - 0.6, C('#bdb6a8'), { faces: 't' });
  // platform on the path side + V-columns carrying a wave roof (4 shallow vaults) with skylight strips
  const pz0 = zg + gw / 2, pz1 = D / 2 - 0.6, pl = L - 6;
  o.b('concrete').box(0, yd - 0.4, (pz0 + pz1) / 2, pl, 0.8, pz1 - pz0, C('#d8d5cf'));
  o.b('marking').box(0, yd + 0.01, pz0 + 0.4, pl, 0.01, 0.2, C('#ffffff'), { faces: 't' });
  const ry = 10.4, rz0 = zg - gw / 2 - 0.4, rz1 = pz1 + 0.4, nv = 4, vw = pl / nv;
  for (let v = 0; v < nv; v++) {
    const x0 = -pl / 2 + v * vw, seg = 6;
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg, a1 = (i + 1) / seg, y = (t) => ry + Math.sin(Math.PI * t) * 0.75, X = (t) => x0 + t * vw;
      o.b('paint').quad(V(X(a0), y(a0), rz0), V(X(a1), y(a1), rz0), V(X(a1), y(a1), rz1), V(X(a0), y(a0), rz1), V(0, 1, 0), i % 2 ? C('#eef0f2') : C('#e2e6ea'));
      o.b('paint').quad(V(X(a0), y(a0) - 0.15, rz0), V(X(a1), y(a1) - 0.15, rz0), V(X(a1), y(a1) - 0.15, rz1), V(X(a0), y(a0) - 0.15, rz1), V(0, -1, 0), C('#aab2ba'));
    }
    o.b('glassT').box(x0 + vw / 2, ry + 0.8, (rz0 + rz1) / 2, 1.2, 0.05, rz1 - rz0 - 1, C('#e4eef4'));
    o.b('lamp').box(x0 + vw / 2, ry - 0.2, pz0 + 1.6, vw - 2, 0.04, 0.25, WHITE, { faces: 'b', bottom: true });
    const cxv = x0 + vw, cz = pz0 + 1.8;
    if (v < nv - 1) { o.b('metal').cyl(cxv, cz, yd, yd + 2.0, 0.22, 8, WHITE); for (const s of [-1, 1]) o.b('metal').tube(V(cxv, yd + 2.0, cz), V(cxv + s * 2.6, ry - 0.15, cz + (s > 0 ? -1.2 : 1.2)), 0.12, 6, WHITE); }
  }
  o.b('paint').box(0, ry - 0.3, rz1, pl + 0.2, 0.55, 0.12, blue, { faces: 'sn' }); o.b('neon').box(0, ry - 0.62, rz1 + 0.04, pl, 0.06, 0.06, C('#8fd0ff'));
  sign(o, 'airport', 0, yd + 1.05, pz1 + 0.02, 11, 1.4);
  o.b('atlas').panel(-pl / 4, yd + 2.6, pz0 + 2.6, 3.6, 0.9, C('#ffffff'), atlasRect('departure'));
  o.b('atlas').panel(pl / 4, yd + 2.6, pz0 + 2.6, 3.6, 0.9, C('#ffffff'), atlasRect('departure'));
  // ground hall (check-in) under the platform + glass escalator boxes at both ends
  o.b('glass').box(0, (yd - 0.8) / 2, pz1 - 0.3, pl - 4, yd - 0.8, 0.06, GLASS, { faces: 's' });
  for (let x = -pl / 2 + 2; x <= pl / 2 - 2 + 0.01; x += (pl - 4) / 6) o.b('metal').box(x, (yd - 0.8) / 2, pz1 - 0.2, 0.18, yd - 0.8, 0.18, DARK);
  for (const s of [-1, 1]) o.b('glassT').push(R(s * (L / 2 - 2.0), 0, pz1 - 1.5).multiply(new THREE.Matrix4().makeRotationZ(s * 0.55))).box(0, 3.2, 0, 1.6, 6.4, 1.8, C('#d8e6ee')).pop();
  // airport express: 3 cars, white + navy band + club nose stripe, rounded ends
  const tz = zg + 1.8, cl = 9.4, ty = yd + 0.4;
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * (cl + 0.4);
    o.b('paint').box(x, ty + 1.75, tz, cl, 3.1, 2.9, WHITE);
    o.b('paint').box(x, ty + 0.55, tz, cl, 0.7, 2.92, blue);
    o.b('glass').box(x, ty + 2.2, tz, cl - 1.0, 0.85, 2.94, GLASS, { faces: 'sn' });
    o.b('paint').box(x, ty + 1.15, tz, cl, 0.16, 2.94, CLUB);
    o.b('paint').box(x, ty + 3.4, tz, cl - 2, 0.2, 1.6, C('#9aa3ab'));
  }
  for (const s of [-1, 1]) { o.b('paint').blob(V(s * (1.5 * cl + 0.4), ty + 1.7, tz), 2.2, 1.55, 1.45, WHITE, 1); o.b('glass').box(s * (1.5 * cl + 1.7), ty + 2.3, tz, 0.9, 0.7, 2.0, GLASS, { faces: s > 0 ? 'e' : 'w' }); }
  // landmark: tail fin in club colours by the entrance
  const fx = L / 2 - 1.8, fz = D / 2 - 1.6;
  o.b('paint').tri(V(fx - 1.6, 0.1, fz), V(fx + 1.2, 0.1, fz), V(fx + 1.4, 10.6, fz), V(0, 0, 1), CLUB);
  o.b('paint').tri(V(fx - 1.6, 0.1, fz - 0.3), V(fx + 1.2, 0.1, fz - 0.3), V(fx + 1.4, 10.6, fz - 0.3), V(0, 0, -1), CLUB);
  o.b('paint').quad(V(fx - 1.6, 0.1, fz), V(fx + 1.4, 10.6, fz), V(fx + 1.4, 10.6, fz - 0.3), V(fx - 1.6, 0.1, fz - 0.3), V(-1, 0.3, 0), shade(CLUB, 0.8));
  o.b('paint').tri(V(fx - 0.6, 3.4, fz + 0.01), V(fx + 0.9, 3.4, fz + 0.01), V(fx + 1.1, 9.2, fz + 0.01), V(0, 0, 1), CLUB_ALT);
  o.b('lamp').cyl(fx + 1.4, fz - 0.15, 10.55, 10.75, 0.15, 6, C('#ff3030'));
  o.anim({ kind: 'train', pos: o.w(V(0, ty + 2, tz)) });
}

// ================================================================== Anstoß-Raketenrampe (4×4): pad, tower, rocket, steam
function raketenrampe(o) {
  const L = o.L, D = o.D, hz = C('#e2b22e');
  o.b('concrete').box(0, 0.3, 0, L - 0.6, 0.6, D - 0.6, C('#b9b5ad'));
  o.b('paint').box(0, 0.61, 0, 2.6, 0.02, D - 0.8, C('#1b1d21'), { faces: 't' });                 // flame trench
  for (let i = 0; i < 12; i++) { const x = -L / 2 + 0.5 + i * (L - 1) / 12; for (const s of [-1, 1]) o.b('paint').box(x + 0.25, 0.62, s * (D / 2 - 0.55), 0.45, 0.02, 0.4, i % 2 ? hz : DARK, { faces: 't' }); }
  // launch mount over the trench
  for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]]) o.b('metal').box(x, 1.3, z, 0.5, 1.4, 0.5, C('#7d838c'));
  o.b('metal').box(0, 2.1, 0, 4.0, 0.3, 4.0, C('#6c737b'));
  // rocket (material 'rocket' lifts at kickoff): white body, club bands, fins, engine bell, football in the nose
  const rb = o.b('rocket'), y0 = 2.25, rr = 0.95, top = 13.4;
  rb.cyl(0, 0, y0 - 0.9, y0, [0.55, 0.85], 10, C('#3a3e45'));
  rb.cyl(0, 0, y0, top, rr, 14, WHITE);
  for (const y of [y0 + 1.6, top - 2.6]) rb.cyl(0, 0, y, y + 0.7, rr + 0.02, 14, CLUB);
  rb.cyl(0, 0, top, top + 1.4, [rr, 0.55], 14, WHITE);
  rb.blob(V(0, top + 1.9, 0), 0.75, 0.75, 0.75, WHITE, 1);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, b = (i % 2) * 0.6; rb.blob(V(Math.cos(a) * 0.62, top + 1.9 + (b - 0.3) * 0.7, Math.sin(a) * 0.62), 0.24, 0.24, 0.24, DARK, 0); }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, cx = Math.cos(a), cz = Math.sin(a);
    rb.tri(V(cx * rr, y0, cz * rr), V(cx * (rr + 1.4), y0 - 0.3, cz * (rr + 1.4)), V(cx * rr, y0 + 2.6, cz * rr), V(-cz, 0, cx), CLUB);
    rb.tri(V(cx * rr, y0, cz * rr), V(cx * (rr + 1.4), y0 - 0.3, cz * (rr + 1.4)), V(cx * rr, y0 + 2.6, cz * rr), V(cz, 0, -cx), shade(CLUB, 0.8));
  }
  o.b('atlas').panel(0, y0 + 5.5, rr + 0.03, 1.5, 1.5, C('#ffffff'), atlasRect('crest'));
  // service tower: 4-leg lattice, platforms, two swing arms, red top light
  const tx = L / 2 - 2.2, tw = 1.6, th = 16;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.b('metal').box(tx + sx * tw / 2, th / 2 + 0.6, sz * tw / 2, 0.22, th, 0.22, C('#b84a3a'));
  for (let y = 1.6; y < th; y += 2.0) {
    for (const s of [-1, 1]) { o.b('metal').box(tx, y, s * tw / 2, tw, 0.12, 0.12, C('#d9d6d0')); o.b('metal').box(tx + s * tw / 2, y, 0, 0.12, 0.12, tw, C('#d9d6d0')); }
    for (const s of [-1, 1]) o.b('metal').tube(V(tx - tw / 2, y, s * tw / 2), V(tx + tw / 2, y + 2.0, s * tw / 2), 0.05, 4, C('#d9d6d0'));
  }
  for (const y of [8.5, 12.4]) { o.b('metal').box((tx - tw / 2 + rr) / 2, y, 0, tx - tw / 2 - rr, 0.35, 0.6, C('#9aa3ab')); o.b('metal').box(tx, y + 0.1, 0, tw + 0.8, 0.12, tw + 0.8, C('#8b8f94')); }
  o.b('lamp').cyl(tx, 0, th + 0.6, th + 0.95, 0.2, 8, C('#ff3030'));
  o.b('led').box(tx, 1.6, tw / 2 + 0.6, 2.4, 1.6, 0.15, C('#ffffff'));
  // water tank + steam: always a little venting, big clouds at kickoff (steamK, uKick)
  o.b('metal').cyl(-L / 2 + 1.6, -D / 2 + 1.6, 0.6, 4.2, 1.0, 12, C('#e4e6e8'));
  steamPuffs(o, 0, 1.2, D / 2 - 0.9, 3.8, 4, 0.35); steamPuffs(o, 0, 1.2, -D / 2 + 0.9, 3.4, 4, 0.3);
  const rnd = rng(o.seed + 7);
  for (let i = 0; i < 14; i++) {
    const s = i % 2 ? 1 : -1, r = 1.4 + rnd() * 1.2, x = (rnd() - 0.5) * 3.5, z = s * (D / 2 - r - rnd() * 1.2), y = 0.8 + rnd() * 2, pc = new THREE.Color(rnd(), rnd(), 1);
    o.b('steamK').quad(V(x - r, y - r, z), V(x + r, y - r, z), V(x + r, y + r, z), V(x - r, y + r, z), V(0, 0, 1), pc, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    o.b('steamK').quad(V(x, y - r, z - r), V(x, y - r, z + r), V(x, y + r, z + r), V(x, y + r, z - r), V(1, 0, 0), pc, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  o.light({ kind: 'accent', pos: V(-L / 2 + 0.8, 0.7, D / 2 - 0.8), target: V(0, 9, 0), power: 0.6, angle: 0.45 });
  o.anim({ kind: 'rocket', pos: o.w(V(0, 6, 0)) });
}

// ================================================================== Goldene Thermoskanne (3×3, 22.5 m): monument
function goldthermos(o) {
  const L = o.L, gr = C('#8f8b84'), gold = C('#e8b830'), goldD = C('#c9951c');
  // stepped granite plinth with the plaque, crest panels and uplights
  o.b('stone').box(0, 0.06, 0, L - 0.2, 0.12, L - 0.2, C('#ffffff'));
  o.b('concrete').box(0, 0.35, 0, L - 0.6, 0.5, L - 0.6, shade(gr, 0.95));
  o.b('concrete').box(0, 0.85, 0, L - 1.6, 0.5, L - 1.6, gr);
  const pb = L - 3.0, ph = 3.0, py = 1.1;
  o.b('concrete').box(0, py + ph / 2, 0, pb, ph, pb, shade(gr, 1.1));
  o.b('concrete').box(0, py + ph + 0.15, 0, pb + 0.5, 0.3, pb + 0.5, gr);
  o.b('gold').box(0, py + 1.55, pb / 2 + 0.03, pb * 0.86, 1.25, 0.06, goldD, { faces: 's' });
  sign(o, 'opa', 0, py + 1.55, pb / 2 + 0.08, pb * 0.8, 1.05);
  for (const [n, x, z] of [[V(1, 0, 0), pb / 2 + 0.02, 0], [V(-1, 0, 0), -pb / 2 - 0.02, 0], [V(0, 0, -1), 0, -pb / 2 - 0.02]]) o.b('atlas').panel(x, py + 1.6, z, 1.6, 1.6, C('#ffffff'), atlasRect('crest'), n);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { o.b('lamp').box(x * (L / 2 - 0.9), 0.62, z * (L / 2 - 0.9), 0.5, 0.06, 0.5, C('#ffe2a0'), { faces: 't' }); o.b('metal').cyl(x * (L / 2 - 0.35), z * (L / 2 - 0.35), 0.12, 1.0, 0.08, 6, DARK); }
  // the thermos: foot, ribbed body, shoulder, neck, cup-lid, knob, handle (gold leaf)
  const g = o.b('gold'), y0 = py + ph + 0.3, rb = 2.05, n = 28;
  g.cyl(0, 0, y0, y0 + 0.45, [rb + 0.25, rb + 0.15], n, goldD);
  for (let i = 0; i < 8; i++) { const a = i / 8, b = (i + 1) / 8; g.cyl(0, 0, y0 + 0.45 + a * 10.75, y0 + 0.45 + b * 10.75, [rb + 0.05 * a, rb + 0.05 * b], n, gold.clone().multiplyScalar(1.12 - 0.32 * a), { top: false, ao: 1 }); }   // brighter low (uplit), sun highlight up top
  // glow pools of the uplights on the plinth top
  for (const [x, z] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) o.b('glow').quad(V(x * 2.2 - 1.6, py + ph + 0.31, z * 2.2 - 1.6), V(x * 2.2 + 1.6, py + ph + 0.31, z * 2.2 - 1.6), V(x * 2.2 + 1.6, py + ph + 0.31, z * 2.2 + 1.6), V(x * 2.2 - 1.6, py + ph + 0.31, z * 2.2 + 1.6), V(0, 1, 0), C('#ffd27a'), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.b('lamp').box(x * (pb / 2 - 0.1), py + ph + 0.4, z * (pb / 2 - 0.1), 0.4, 0.2, 0.4, C('#ffe2a0'), { faces: 'tnsew' });
  for (const y of [1.2, 5.6, 10.2]) g.cyl(0, 0, y0 + y, y0 + y + 0.32, rb + 0.14, n, goldD);
  g.cyl(0, 0, y0 + 11.2, y0 + 12.6, [rb + 0.05, 1.25], n, gold);
  g.cyl(0, 0, y0 + 12.6, y0 + 13.3, 1.25, n, goldD);
  g.cyl(0, 0, y0 + 13.3, y0 + 15.5, [1.42, 1.6], n, gold);
  g.cyl(0, 0, y0 + 15.5, y0 + 15.7, 1.66, n, goldD);
  g.cyl(0, 0, y0 + 15.7, y0 + 16.2, [0.7, 0.55], 14, goldD);
  const hx = rb + 0.95;
  g.tube(V(hx, y0 + 3.0, 0), V(hx, y0 + 9.0, 0), 0.3, 10, gold);
  for (const y of [3.0, 9.0]) g.tube(V(rb - 0.1, y0 + y + (y > 5 ? 0.3 : -0.3), 0), V(hx, y0 + y, 0), 0.28, 10, gold);
  // a little coffee steam from under the lid (always on)
  steamPuffs(o, 0.4, y0 + 15.0, 1.35, Math.min(y0 + 17.8, o.H - 0.8), 4, 0.35);
  o.light({ kind: 'accent', pos: V(0, 0.7, L / 2 - 0.4), target: V(0, y0 + 7, 0), power: 0.8, angle: 0.4 });
  o.light({ kind: 'accent', pos: V(-L / 2 + 0.4, 0.7, -L / 2 + 0.4), target: V(0, y0 + 9, 0), power: 0.5, angle: 0.4 });
}

// ================================================================== Fan-Terminal (8×3): airport-style entrance, 50k/day
function fanterminal(o) {
  const L = o.L, D = o.D, hz0 = -D / 2 + 0.5, hz1 = 0.6, hh = 7.2;
  o.b('stone').box(0, 0.04, 0, L - 0.2, 0.08, D - 0.2, C('#ffffff'), { faces: 't' });
  // glass hall
  o.b('concrete').box(0, hh / 2, hz0 + 0.15, L - 1, hh, 0.3, C('#d9d6cf'));
  o.b('glass').box(0, hh - 1.6, hz0 - 0.01, L - 2, 1.6, 0.04, GLASS, { faces: 'n' }); o.b('paint').box(0, 2.0, hz0 - 0.02, L - 1, 0.6, 0.04, CLUB, { faces: 'n' });
  for (let x = -L / 2 + 2; x < L / 2 - 1; x += 4) o.b('concrete').box(x, hh / 2, hz0 - 0.15, 0.5, hh, 0.3, C('#cfcbc3'));
  o.b('glass').box(0, hh / 2, hz1, L - 1, hh, 0.06, GLASS, { faces: 's' });
  for (const s of [-1, 1]) o.b('glass').box(s * (L / 2 - 0.5), hh / 2, (hz0 + hz1) / 2, 0.06, hh, hz1 - hz0, GLASS, { faces: s > 0 ? 'e' : 'w' });
  for (let x = -L / 2 + 0.5; x <= L / 2 - 0.49; x += (L - 1) / 8) o.b('metal').box(x, hh / 2, hz1 + 0.06, 0.12, hh, 0.16, C('#e6e9ed'));
  o.b('metal').box(0, 3.4, hz1 + 0.06, L - 1, 0.14, 0.16, C('#e6e9ed'));
  o.b('atlas').panel(-L / 4, 5.0, hz1 - 0.4, 4.2, 1.0, C('#ffffff'), atlasRect('departure'));
  o.b('atlas').panel(L / 4, 5.0, hz1 - 0.4, 4.2, 1.0, C('#ffffff'), atlasRect('departure'));
  // wing roof: thin shell rising to the front, cambered across, cantilevered over the forecourt; lit club edge
  const nx = 12, nz = 4, zb = hz0 - 0.2, zf = D / 2 - 0.15, Y = (x, z) => hh + 0.6 + 2.6 * ((z - zb) / (zf - zb)) ** 1.3 + 0.7 * Math.cos((x / (L / 2)) * Math.PI / 2);
  const P = (i, j) => { const x = -L / 2 + 0.1 + (i / nx) * (L - 0.2), z = zb + (j / nz) * (zf - zb); return V(x, Y(x, z), z); };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    o.b('paint').quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), V(0, 1, 0), j === nz - 1 ? C('#f4f5f6') : C('#e6e9ec'));
    const dn = V(0, -0.25, 0);
    o.b('paint').quad(P(i, j).add(dn), P(i + 1, j).add(dn), P(i + 1, j + 1).add(dn), P(i, j + 1).add(dn), V(0, -1, 0), C('#f4f3ef'));
  }
  for (let i = 0; i < nx; i++) { const a = P(i, nz), b = P(i + 1, nz); o.b('neon').beam(a.clone().setY(a.y - 0.12), b.clone().setY(b.y - 0.12), 0.12, 0.26, CLUB); }
  for (let i = 1; i < nx; i += 2) { const a = P(i, 1); o.b('lamp').box(a.x, a.y - 0.27, a.z + 1.2, 0.6, 0.03, 0.6, WHITE, { faces: 'b', bottom: true }); }
  // tree columns under the cantilever
  for (const x of [-L / 3, 0, L / 3]) {
    const z = 2.4, yb = 3.6; o.b('metal').cyl(x, z, 0, yb, [0.32, 0.24], 10, WHITE);
    for (const [dx, dz] of [[-2.2, -1.2], [2.2, -1.2], [-2.2, 1.4], [2.2, 1.4]]) { const t = P(Math.round((x + dx + L / 2) / L * nx), 0), y = Y(x + dx, z + dz) - 0.3; void t; o.b('metal').tube(V(x, yb, z), V(x + dx, y, z + dz), 0.12, 6, WHITE); }
  }
  // check-in gates (face scanners, green lights) + sign + club flags
  for (let x = -L / 2 + 2.2; x < L / 2 - 1.5; x += 1.9) {
    o.b('paint').box(x, 0.6, hz1 + 1.6, 0.3, 1.2, 1.3, C('#f4f3ef'));
    o.b('neon').box(x, 1.22, hz1 + 1.6, 0.31, 0.04, 1.3, C('#58e07a'));
    o.b('paint').box(x, 1.45, hz1 + 2.2, 0.22, 0.36, 0.05, C('#15171c'));
  }
  sign(o, 'terminal', 0, hh - 1.1, hz1 + 0.08, 9.5, 1.2);
  flag(o, -L / 2 + 0.6, D / 2 - 0.5, 8, CLUB, CLUB_ALT); flag(o, L / 2 - 3.2, D / 2 - 0.5, 8, CLUB, CLUB_ALT);
}

// ================================================================== Parkturm (4×4, 36 m): automated car tower
function parkturm(o) {
  const L = o.L, H = o.H, s = L - 1.0, top = H - 1.6, lv = 1.8, conc = C('#cfcbc3');
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.b('concrete').box(x * (s / 2 - 0.6), top / 2, z * (s / 2 - 0.6), 1.2, top, 1.2, conc);
  o.b('concrete').box(0, 2.2, 0, s, 4.4, s, C('#bdb9b1'));
  for (const zz of [-1, 1]) { o.b('paint').box(zz * 2.4, 1.5, s / 2 + 0.02, 3.4, 2.9, 0.06, C('#15171c'), { faces: 's' }); o.b('paint').box(zz * 2.4, 1.0, s / 2 + 0.3, 2.8, 0.12, 0.12, C('#e04848')); }
  sign(o, 'parkhaus', 0, 3.8, s / 2 + 0.05, 1.1, 1.1);
  // decks + racked cars visible through vertical fins; central glass lift shaft with a light running up
  const rnd = rng(o.seed + 3), pal = ['#e9e9e7', '#2b2f36', '#9aa1a9', '#2f5a9a', '#c62828', '#3a3f47', '#d7d2c8', '#1f4d3a'];
  let k = 0;
  for (let y = 4.6; y < top - 0.5; y += lv) {
    o.b('metal').box(0, y, 0, s - 0.2, 0.12, s - 0.2, C('#8b9097'), { faces: 'tb' });
    for (let side = 0; side < 4; side++) for (let j = 0; j < 2; j++) {
      if (rnd() < 0.3) continue;
      const along = (j - 0.5) * 5.0, inn = s / 2 - 1.6, m = [[along, inn, 0], [inn, -along, -Math.PI / 2], [-along, -inn, Math.PI], [-inn, along, Math.PI / 2]][side];
      o.inst(rnd() < 0.2 ? 'carSmall' : 'car', [m[0], y + 0.06, m[1], m[2], 1], C(pal[k++ % pal.length]));
    }
  }
  for (const [n, f] of [[V(0, 0, 1), 's'], [V(0, 0, -1), 'n'], [V(1, 0, 0), 'e'], [V(-1, 0, 0), 'w']]) {
    for (let t = -s / 2 + 1.4; t <= s / 2 - 1.3; t += 0.9) {
      const x = n.x ? n.x * s / 2 : t, z = n.z ? n.z * s / 2 : t;
      o.b('metal').box(x, (top + 4.4) / 2, z, n.x ? 0.3 : 0.08, top - 4.4, n.z ? 0.3 : 0.08, Math.round(t / 0.9) % 6 === 0 ? CLUB : C('#d6dade'));
    }
    void f;
  }
  o.b('glass').box(0, (top + 4.4) / 2, 0, 2.4, top - 4.4, 2.4, GLASS, { faces: 'snew' });
  for (const sx of [-1, 1]) strip(o, V(sx * 1.25, 4.4, 1.25), V(sx * 1.25, top, 1.25), V(sx * 1.25, top, 0.95), V(sx * 1.25, 4.4, 0.95), V(sx, 0, 0), lit(C('#ffd27a'), 1.2), 4.4 / 6, top / 6, 0.8);
  // roof: slab, plant, red light, P sign boards
  o.b('concrete').box(0, top + 0.2, 0, s + 0.4, 0.4, s + 0.4, conc);
  o.b('paint').box(0, top + 1.0, 0, 3.0, 1.2, 3.0, C('#3f454c'));
  for (const [n, x, z] of [[V(0, 0, 1), 0, s / 2 + 0.25], [V(1, 0, 0), s / 2 + 0.25, 0]]) { o.b('paint').box(x, top + 0.95, z, n.x ? 0.1 : 2.6, 1.3, n.z ? 0.1 : 2.6, C('#1f5fa8')); sign(o, 'parkhaus', x + n.x * 0.06, top + 0.95, z + n.z * 0.06, 1.2, 1.2, n); }
  o.b('lamp').cyl(s / 2 - 0.4, -s / 2 + 0.4, top + 0.4, top + 0.7, 0.18, 8, C('#ff3030'));
  o.b('neon').box(0, top + 0.45, s / 2 + 0.22, s + 0.4, 0.08, 0.06, CLUB);
  o.anim({ kind: 'lift', pos: o.w(V(0, top / 2, 0)) });
}

// ================================================================== Fan-Markthalle (8×4): brick hall, glazed steel roof
function markthalle(o) {
  const L = o.L - 1.0, D = o.D - 1.0, wh = 6.0, ridge = 9.4, brick = C('#b86a4a'), stone = C('#e7e1d3');
  o.b('stone').box(0, 0.04, 0, o.L - 0.2, 0.08, o.D - 0.2, C('#ffffff'), { faces: 't' });
  // walls: brick with pilasters, arched glazed openings (front), cornice
  for (const s of [-1, 1]) { o.b('brick').box(0, wh / 2, s * (D / 2 - 0.2), L, wh, 0.4, brick, { faces: s > 0 ? 'stnew' : 'ntew' }); o.b('brick').box(s * (L / 2 - 0.2), wh / 2, 0, 0.4, wh, D, brick, { faces: s > 0 ? 'etns' : 'wtns' }); }
  const nb = 6, bw = L / nb;
  for (let i = 0; i <= nb; i++) { const x = -L / 2 + i * bw; for (const s of [-1, 1]) o.b('brick').box(x, wh / 2, s * (D / 2 + 0.05), 0.8, wh, 0.3, shade(brick, 0.9)); }
  for (let i = 0; i < nb; i++) {
    const x = -L / 2 + (i + 0.5) * bw, ww = bw - 1.6, front = i === 2 || i === 3;
    for (const s of [-1, 1]) {
      const z = s * (D / 2 + 0.01), n = V(0, 0, s), h0 = front && s > 0 ? 0.08 : 1.2, h1 = 4.6;
      o.b(front && s > 0 ? 'paint' : 'glass').panel(x, (h0 + h1) / 2, z, ww, h1 - h0, front && s > 0 ? C('#2a2420') : GLASS, front && s > 0 ? undefined : [0, 0, ww / 6, (h1 - h0) / 6], n);
      for (let k = 0; k <= 8; k++) { const a0 = (k / 8) * Math.PI, a1 = ((k + 1) / 8) * Math.PI; if (k === 8) break; o.b('brick').push(R(x, h1, z + s * 0.05)).quad(V(-Math.cos(a0) * ww / 2, Math.sin(a0) * 1.2, 0), V(-Math.cos(a1) * ww / 2, Math.sin(a1) * 1.2, 0), V(-Math.cos(a1) * (ww / 2 + 0.35), Math.sin(a1) * 1.5, 0), V(-Math.cos(a0) * (ww / 2 + 0.35), Math.sin(a0) * 1.5, 0), n, stone).pop(); }
    }
  }
  o.b('concrete').box(0, wh + 0.15, 0, L + 0.4, 0.3, D + 0.4, stone);
  // roof: steel rafters + glazing (translucent → the stalls inside read from above), raised clerestory lantern
  const rz = D / 2 + 0.2, Y = (z) => wh + 0.3 + (ridge - wh - 0.3) * (1 - Math.abs(z) / rz);
  for (const s of [-1, 1]) o.b('glassT').quad(V(-L / 2 - 0.2, Y(s * rz), s * rz), V(L / 2 + 0.2, Y(s * rz), s * rz), V(L / 2 + 0.2, Y(0) - 0.05, 0), V(-L / 2 - 0.2, Y(0) - 0.05, 0), V(0, 1, s * 0.5), C('#dfe9ee'));
  for (let x = -L / 2; x <= L / 2 + 0.01; x += 1.5) for (const s of [-1, 1]) o.b('metal').tube(V(x, Y(s * rz) + 0.05, s * rz), V(x, Y(0), 0), 0.08, 4, C('#3f5a52'));
  for (const s of [-1, 1]) o.b('metal').box(0, Y(s * rz) + 0.05, s * rz, L + 0.4, 0.2, 0.25, C('#3f5a52'));
  o.b('glass').box(0, ridge + 0.35, 0, L * 0.7, 0.7, 1.6, GLASS, { faces: 'snew' });
  o.b('metal').gable(0, 0, L * 0.7, 1.6, ridge + 0.7, ridge + 1.1, C('#3f5a52'), 0.25);
  for (const s of [-1, 1]) o.b('brick').gableEnds(s * 0.0, 0, L, D + 0.4, wh + 0.3, ridge, brick);
  // stalls inside (coloured canopies) + Opa's soup chimney steam
  const cols = ['#c62828', '#f2c12e', '#2e7d32', '#1f5fa8', '#e85a1a', '#7b3fa0'];
  for (let i = 0; i < 5; i++) for (const zr of [-2.2, 2.0]) { const x = -L / 2 + 2.4 + i * (L - 4.8) / 4; o.b('wood').box(x, 0.6, zr, 3.0, 1.1, 1.6, C('#8a6644')); o.b('fabric').box(x, 2.3, zr, 3.3, 0.12, 2.0, C(cols[(i + (zr > 0 ? 2 : 0)) % cols.length])); }
  o.b('metal').cyl(L / 2 - 2.5, -1.5, wh, ridge + 0.6, 0.25, 8, DARK);
  steamPuffs(o, L / 2 - 2.5, ridge + 0.8, -1.5, o.H - 0.6, 3, 0.25);
  // front: sign over the doors, striped awnings to the sides, string lights
  sign(o, 'markthalle', 0, wh - 0.75, D / 2 + 0.22, 9, 1.1);
  for (const s of [-1, 1]) { const x0 = s > 0 ? bw * 1.1 : -L / 2 + 0.4, x1 = s > 0 ? L / 2 - 0.4 : -bw * 1.1; for (let k = 0; k < 8; k++) { const u0 = x0 + (k / 8) * (x1 - x0), u1 = x0 + ((k + 1) / 8) * (x1 - x0); o.b('fabric').quad(V(u0, 3.2, D / 2 + 0.2), V(u1, 3.2, D / 2 + 0.2), V(u1, 2.85, D / 2 + 0.48), V(u0, 2.85, D / 2 + 0.48), V(0, 1, 0.5), k & 1 ? WHITE : CLUB); } }
  for (let i = 0; i <= 14; i++) { const t = i / 14, x = -L / 2 + 0.6 + t * (L - 1.2); o.inst('bulb', [x, 4.7 - Math.sin(Math.PI * ((t * 3) % 1)) * 0.3, D / 2 + 0.45, 0, 1], C('#fff1c8')); }
}

// ================================================================== Express-Aufzugsturm (3×3, 58.5 m): 12 lifts to ring 4
function aufzug(o, def, piece, ctx) {
  const L = o.L, H = o.H, s = L - 2.4, top = H - 4.0, lob = 5.2;
  o.b('stone').box(0, 0.04, 0, L - 0.2, 0.08, L - 0.2, C('#ffffff'), { faces: 't' });
  o.b('glass').box(0, lob / 2, 0.3, L - 1.0, lob, L - 1.6, GLASS, { faces: 'snew' });
  o.b('paint').box(0, lob + 0.2, 0.3, L - 0.4, 0.4, L - 0.8, C('#e7e4de')); o.b('neon').box(0, lob, L / 2 - 0.3, L - 0.6, 0.08, 0.08, CLUB);
  sign(o, 'aufzug', 0, lob - 0.9, L / 2 - 0.48, 4.2, 0.85);
  // shaft: glass on all faces between concrete corner fins, lift cars at varied heights, running light per shaft
  o.b('glass').box(0, (lob + top) / 2, 0, s, top - lob, s, GLASS, { faces: 'snew' });
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.b('concrete').box(x * s / 2, (lob + top) / 2, z * s / 2, 0.9, top - lob, 0.9, C('#d8d5cf'));
  for (let y = lob + 6; y < top; y += 6) o.b('metal').box(0, y, 0, s + 0.2, 0.25, s + 0.2, DARK, { faces: 'tnsew' });
  const rnd = rng(o.seed + 11);
  for (const [n, f] of [[V(0, 0, 1), 0], [V(0, 0, -1), 1], [V(1, 0, 0), 2], [V(-1, 0, 0), 3]]) {
    for (let k = 0; k < 3; k++) {
      const t = (k - 1) * (s / 3.2), px = n.x ? n.x * (s / 2 + 0.06) : t, pz = n.z ? n.z * (s / 2 + 0.06) : t;
      const cy = lob + 2 + rnd() * (top - lob - 6), w = 0.32;
      o.b('paint').box(n.x ? px - n.x * 0.5 : px, cy, n.z ? pz - n.z * 0.5 : pz, n.x ? 0.8 : 1.6, 2.6, n.z ? 0.8 : 1.6, C('#f4f3ef'));
      o.b('lamp').box(n.x ? px - n.x * 0.5 : px, cy + 1.32, n.z ? pz - n.z * 0.5 : pz, n.x ? 0.7 : 1.4, 0.05, n.z ? 0.7 : 1.4, C('#fff1d6'), { faces: 't' });
      const a = n.x ? V(px, lob, pz - w / 2) : V(px - w / 2, lob, pz), b = n.x ? V(px, lob, pz + w / 2) : V(px + w / 2, lob, pz);
      strip(o, a, b, b.clone().setY(top), a.clone().setY(top), n, lit(k === 1 ? CLUB : C('#9fe6ff'), 1.3), lob / 9, lob / 9, 0.9 + f * 0.13);
      // uv runs along y here: patch the two top vertices' u (quad uv order a, b, c, d)
    }
  }
  fixStripV(o, lob, top, 9);
  // crown: machine room with signs, club neon ring, aviation light
  o.b('paint').box(0, top + 1.8, 0, s + 0.8, 3.6, s + 0.8, C('#1b1e23'));
  o.b('neon').box(0, top + 0.1, 0, s + 0.9, 0.12, s + 0.9, CLUB, { faces: 'snew' });
  sign(o, 'aufzug', 0, top + 2.0, s / 2 + 0.42, s - 0.4, (s - 0.4) * 0.19);
  sign(o, 'aufzug', s / 2 + 0.42, top + 2.0, 0, s - 0.4, (s - 0.4) * 0.19, V(1, 0, 0));
  o.b('lamp').cyl(0, 0, top + 3.6, top + 4.0, 0.25, 8, C('#ff3030'));
  // sky bridge to a Wolkenrang within reach (art only): glass gangway at ring-4 level toward the nearest tier-4 stand
  const bz = skyBridge(o, def, piece, ctx);
  if (bz) {
    const { dir, len, y } = bz, w = 3.2, hgt = 3.4, a0 = s / 2 + 0.4, a1 = a0 + len;
    const P = (along, side, yy) => (dir === 0 ? V(side, yy, a0 + along) : dir === 1 ? V(a0 + along, yy, side) : dir === 2 ? V(side, yy, -a0 - along) : V(-a0 - along, yy, side));
    const q = (mat, a, b, c, d, n, col) => o.b(mat).quad(a, b, c, d, n, col);
    const nAx = dir === 0 ? V(0, 0, 1) : dir === 1 ? V(1, 0, 0) : dir === 2 ? V(0, 0, -1) : V(-1, 0, 0), sideN = V(nAx.z, 0, -nAx.x);
    q('concrete', P(0, -w / 2, y), P(len, -w / 2, y), P(len, w / 2, y), P(0, w / 2, y), V(0, -1, 0), C('#cfcbc3'));
    q('paint', P(0, -w / 2, y + hgt), P(len, -w / 2, y + hgt), P(len, w / 2, y + hgt), P(0, w / 2, y + hgt), V(0, 1, 0), C('#e7e4de'));
    for (const sd of [-1, 1]) q('glassT', P(0, sd * w / 2, y), P(len, sd * w / 2, y), P(len, sd * w / 2, y + hgt), P(0, sd * w / 2, y + hgt), sideN.clone().multiplyScalar(sd), C('#d8e6ee'));
    for (let t = 0; t <= len; t += 3) for (const sd of [-1, 1]) o.b('metal').tube(P(t, sd * w / 2, y), P(t, sd * w / 2, y + hgt), 0.08, 4, STEEL);
    o.b('neon').beam(P(0, 0, y + 0.05), P(len, 0, y + 0.05), w - 0.2, 0.04, CLUB);
  }
  o.anim({ kind: 'lift', pos: o.w(V(0, top / 2, 0)) });
}
/** strips on vertical shafts: the generic strip() gives u by x; rewrite u = y / wave for the last strips added */
function fixStripV(o, y0, y1, wave) {
  const b = o.B.pulse; if (!b) return;
  for (let i = 0; i < b.p.length / 3; i++) { const y = b.p[i * 3 + 1]; if (b.uv[i * 2 + 1] < 0) b.uv[i * 2] = y / wave; }
  void y0; void y1;
}
/** nearest Wolkenrang (tier4) within 7 tiles along the four axes → {dir 0..3 (local +z, +x, -z, -x), len m, y (local)} */
function skyBridge(o, def, piece, ctx) {
  if (!ctx || !ctx.neighbors) return null;
  const c = o.w(V(0, 0, 0)), base = (piece.z || 0) * ZU, dirs = [V(0, 0, 1), V(1, 0, 0), V(0, 0, -1), V(-1, 0, 0)];
  let best = null;
  dirs.forEach((d, i) => {
    const wd = o.w(d).sub(c);
    for (let k = 1; k <= 8; k++) {
      const p = c.clone().addScaledVector(wd, (o.L / 2) + (k - 0.5) * T), hit = piecesAt(ctx, Math.floor(p.x / T), Math.floor(p.z / T)).find((e) => (e.def.tags || []).includes('tier4'));
      if (hit) { const len = (k - 1) * T + 1.2 + 2.4; if (!best || len < best.len) best = { dir: i, len, y: (hit.piece.z || 0) * ZU - base + 0.1 }; break; }
    }
  });
  return best;
}

// ================================================================== Hologramm-Himmel (pitch rect, z 30): light sky
function holohimmel(o, def, piece, ctx) {
  const L = o.L, D = o.D, base = (piece.z || 0) * ZU, bowl = bowlTop(o, def, piece, ctx || {});
  // above the top ring's crown, and above a Wetterkuppel if there is one
  let yMin = bowl ? bowl.top + 7 : 0;
  const cx = (piece.x | 0) + Math.floor(def.footprint[0] / 2), cy = (piece.y | 0) + Math.floor(def.footprint[1] / 2);
  const dome = piecesAt(ctx || {}, cx, cy).find((e) => e.def.id === 'wetterkuppel');
  if (dome) { const dl = domeLift(o, dome.def, dome.piece, ctx || {}); yMin = Math.max(yMin, (dome.piece.z || 0) * ZU + dl.lift + (dome.def.height || 0) * ZU + 5); }
  const y = Math.max(0, yMin - base), reach = bowl ? bowl.reach : 6, ex = L / 2 + reach, ez = D / 2 + reach;
  const rnd = rng(o.seed + 5), club = lit(mix(CLUB, '#ffffff', 0.2), 1.5), ice = lit(C('#bfe3ff'), 1.4), gold = lit(C('#ffd27a'), 1.3);
  // star field on a shallow cap above the whole bowl (sprite mode, twinkling); a few bright "planets"
  for (let i = 0; i < 520; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()), x = Math.cos(a) * r * ex, z = Math.sin(a) * r * ez, h = y + 6 * (1 - r * r) + rnd() * 3;
    const k = rnd(), col = k < 0.75 ? ice : k < 0.9 ? club : gold, big = rnd() < 0.025, sz = big ? 3.2 + rnd() * 1.5 : 0.7 + rnd() * rnd() * 1.8;
    dot(o, V(x, h, z), sz, col.clone().multiplyScalar((big ? 1.8 : 1.2) + rnd() * 0.6), Math.floor(rnd() * 60), Math.floor(rnd() * 4));
  }
  // aurora: three wavy ribbons tilted outward (they show area from the game's high camera), bright at the inner edge,
  // fading out, light running around them slowly (strip mode); they hang over the stands so the pitch stays clear
  for (let ring = 0; ring < 3; ring++) {
    const k0 = 0.78 + ring * 0.2, rx = (L / 2) * k0 + reach * 0.3 * ring, rz = (D / 2) * k0 + reach * 0.3 * ring, segs = 56, wid = 9 - ring * 1.5;
    const col = ring === 1 ? club : lit(C(ring ? '#7cf2c8' : '#9cc0ff'), 1.25), yr = y + 2 + ring * 2.5, sp = -0.18 - ring * 0.07;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const P = (a, t) => { const w = Math.sin(a * 4 + ring * 1.7) * 2.2, rr = 1 + (t * wid) / Math.max(rx, rz); return V(Math.cos(a) * (rx + w) * rr, yr + Math.sin(a * 6 + ring * 2) * 1.4 + t * wid * 0.55, Math.sin(a) * (rz + w) * rr); };
      const u0 = (i / segs) * 12, u1 = ((i + 1) / segs) * 12, dark = C('#000000');
      o.b('pulse').quad(P(a0, 0), P(a1, 0), P(a1, 1), P(a0, 1), V(0, 1, 0), [col, col, dark, dark], [[u0, sp], [u1, sp], [u1, sp], [u0, sp]]);
    }
  }
  // crest constellation over the centre circle: a ring of bright dots + a five-point star (club colour), slow twinkle
  const cr = Math.min(L, D) * 0.16, yc = y + 8;
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; dot(o, V(Math.cos(a) * cr, yc, Math.sin(a) * cr), 2.2, i % 3 ? ice : gold, i * 3, 1); }
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / 10) * Math.PI * 2 - Math.PI / 2, r0 = i % 2 ? cr * 0.32 : cr * 0.78, r1 = i % 2 ? cr * 0.78 : cr * 0.32;
    for (let k = 0; k < 4; k++) { const t = k / 4, a = a0 + (a1 - a0) * t, rr = r0 + (r1 - r0) * t; dot(o, V(Math.cos(a) * rr, yc, Math.sin(a) * rr), 1.8, club, i * 7 + k, 2); }
  }
  // comets: long streaks crossing the sky, fast running light, bright head → dark tail
  for (let i = 0; i < 6; i++) {
    const a = rnd() * Math.PI * 2, len = 30 + rnd() * 30, h = y + 9 + rnd() * 4, sx = (rnd() - 0.5) * ex, sz = (rnd() - 0.5) * ez, d = V(Math.cos(a), -0.12, Math.sin(a)), side = V(-d.z, 0, d.x).multiplyScalar(0.35);
    const p0 = V(sx, h, sz), p1 = p0.clone().addScaledVector(d, len), hc = lit(C('#ffffff'), 1.6), tail = C('#000000');
    o.b('pulse').quad(p0.clone().sub(side), p1.clone().sub(side), p1.clone().add(side), p0.clone().add(side), V(0, 1, 0), [tail, hc, hc, tail], [[0, -0.9], [2, -0.9], [2, -0.9], [0, -0.9]]);
  }
  // emitter ring: slim cable ring with projector pods, guyed down to the top ring's crown
  const segs = 40, rx = L / 2 * 0.8, rz = D / 2 * 0.8, yr = y - 0.5;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    o.b('metal').tube(V(Math.cos(a0) * rx, yr, Math.sin(a0) * rz), V(Math.cos(a1) * rx, yr, Math.sin(a1) * rz), 0.12, 4, C('#8b9097'));
    if (i % 4 === 0) { const px = Math.cos(a0) * rx, pz = Math.sin(a0) * rz; o.b('paint').box(px, yr - 0.4, pz, 0.9, 0.6, 0.9, DARK); o.b('neon').box(px, yr - 0.08, pz, 0.6, 0.04, 0.6, C('#9fe6ff'), { faces: 't' }); }
  }
  if (bowl) for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8, p = V(Math.cos(a) * rx, yr, Math.sin(a) * rz), d = V(Math.cos(a), 0, Math.sin(a));
    const t = Math.min((L / 2 + bowl.reach - 1) / Math.max(1e-3, Math.abs(d.x)), (D / 2 + bowl.reach - 1) / Math.max(1e-3, Math.abs(d.z)));
    o.b('metal').tube(p, V(d.x * t, bowl.top - base, d.z * t), 0.06, 3, C('#8b9097'));
  }
  o.anim({ kind: 'holo', pos: o.w(V(0, y + 4, 0)) });
}

export const ENDGAME = { hyperloop, flughafen, raketenrampe, goldthermos, fanterminal, parkturm, markthalle, aufzug, holohimmel };
void T; void THREE;
