// Spectacle pieces: drone pad, fireworks battery, rooftop pool, Ferris wheel, cable-car tower, hotel tower,
// retractable roof, LED halo, weather dome, sliding pitch. Over-pitch pieces fill the pitch rect at zFixed.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { hash01, fpOf, ZU, T } from '../units.js';
import { piecesAt } from '../nb.js';
import { atlasRect } from './stands.js';

const DARK = C('#2b2f35'), STEEL = C('#d9dde2');
const R = (x, y, z, yaw = 0) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));

export function buildPad(o, def) {
  const L = o.L, D = o.D;
  if (def.look?.mat === 'led') { // drone show ramp: LED launch deck with a grid of drones, control container
    o.b('concrete').box(0, 0.25, 0, L - 1, 0.5, D - 1, C('#4a4f57'));
    for (let i = -3; i <= 3; i++) { o.b('neon').box(i * (L - 2) / 7, 0.51, 0, 0.08, 0.01, D - 2, C('#3fa0ff'), { faces: 't' }); o.b('neon').box(0, 0.51, i * (D - 2) / 7, L - 2, 0.01, 0.08, C('#3fa0ff'), { faces: 't' }); }
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) o.inst('drone', [-L / 2 + 2 + i * (L - 4) / 8, 0.6, -D / 2 + 2 + j * (D - 4) / 8, 0, 1], C(['#ffffff', '#ff4a45', '#3fa0ff'][(i + j) % 3]));
    o.b('paint').box(L / 2 - 1.8, 1.05, D / 2 - 1.3, 3.0, 1.9, 2.0, C('#e7e4de')); o.b('glass').box(L / 2 - 1.8, 1.3, D / 2 - 0.28, 2.2, 0.8, 0.03, C('#ffffff'), { faces: 's' });
    o.anim({ kind: 'drones', pos: o.w(V(0, 1, 0)) });
    return;
  }
  // fireworks battery: fenced gravel square with mortar racks + firing cabinet
  o.b('gravel').box(0, 0.03, 0, L - 0.6, 0.06, D - 0.6, C('#ffffff'), { faces: 't' });
  for (let r = 0; r < 3; r++) {
    o.b('wood').box(0, 0.3, -D / 4 + r * D / 4, L - 4, 0.6, 1.2, C('#8a6644'));
    for (let k = 0; k < 10; k++) { const x = -L / 2 + 2.5 + k * (L - 5) / 9; o.b('metal').push(R(x, 0.6, -D / 4 + r * D / 4).multiply(new THREE.Matrix4().makeRotationZ((k - 4.5) * 0.04))).cyl(0, 0, 0, 0.9, 0.14, 8, k % 2 ? C('#c62828') : C('#2f3552')).pop(); }
  }
  o.b('metal').box(L / 2 - 1.2, 0.7, D / 2 - 1.2, 0.8, 1.4, 0.5, C('#e2b22e'));
  for (let x = -L / 2 + 0.3; x <= L / 2 - 0.3; x += 2.5) for (const s of [-1, 1]) o.b('metal').cyl(x, s * (D / 2 - 0.3), 0, 1.1, 0.03, 5, C('#c3c7cc'));
  o.b('fabric').box(0, 0.9, -D / 2 + 0.3, L - 0.6, 0.15, 0.02, C('#e85a1a'), { faces: 'sn' });
  o.anim({ kind: 'fireworks', pos: o.w(V(0, 1, 0)) });
}

export function buildPool(o) {
  // rooftop infinity pool on the hotel: timber deck, pool (water + tiled rim), loungers, umbrellas, glass balustrade, bar
  const L = o.L - 1, D = o.D - 1;
  o.b('wood').box(0, 0.15, 0, L, 0.3, D, C('#a37a52'));
  const pl = L * 0.62, pd = D * 0.45, pz = -D * 0.12;
  o.b('concrete').box(0, 0.7, pz, pl + 0.6, 0.8, pd + 0.6, C('#f4f3ef'));
  o.b('water').box(0, 1.1, pz, pl, 0.02, pd, C('#ffffff'), { faces: 't' });
  o.b('atlas').panel(0, 1.12, pz, pl, pd, C('#ffffff'), atlasRect('pool'), V(0, 1, 0));
  for (let i = 0; i < 6; i++) { const x = -L / 2 + 3 + i * (L - 6) / 5, z = D / 2 - 3.2; o.b('paint').push(R(x, 0.3, z)).box(0, 0.3, 0, 0.7, 0.12, 1.9, C('#f4f3ef')).beam(V(0, 0.35, -0.95), V(0, 0.9, -0.55), 0.7, 0.1, C('#f4f3ef')).pop(); if (i % 2) o.inst('umbrella', [x + 0.8, 0.3, z, 0, 1.3], C('#f4f3ef')); }
  o.b('glassT').box(0, 0.9, D / 2 - 0.1, L, 1.2, 0.03, C('#d8e6ee'), { faces: 'sn' }); o.b('glassT').box(0, 0.9, -D / 2 + 0.1, L, 1.2, 0.03, C('#d8e6ee'), { faces: 'sn' });
  for (const s of [-1, 1]) o.b('glassT').box(s * (L / 2 - 0.1), 0.9, 0, 0.03, 1.2, D, C('#d8e6ee'), { faces: 'ew' });
  o.b('paint').box(L / 2 - 3, 1.0, -D / 2 + 2.5, 3.5, 1.2, 1.2, C('#2b2f35'));
  o.b('lamp').box(0, 0.7, pz, pl, 0.02, 0.1, C('#7fe0ff'), { faces: 't' });
}

export function buildWheel(o) {
  // Riesenrad: 40 m wheel (hub at 23 m) on twin A-frames, 24 gondolas, rim bulbs, ground station
  const L = o.L, D = o.D, Rr = Math.min(L / 2 - 1.3, (o.H - 6) / 2), hy = Rr + 2.6, white = C('#f2f2ee'), zl = D / 2 - 0.35, zr = Math.min(1.0, D / 2 - 1.2);
  const m = o.b('metal');
  for (const s of [-1, 1]) {
    const z = s * (zr + 0.3);
    for (const k of [-1, 1]) m.tube(V(k * Rr * 0.42, 0, s * zl), V(0, hy, z), 0.3, 8, white);
    m.tube(V(-Rr * 0.42, 0.8, s * zl), V(Rr * 0.42, 0.8, s * zl), 0.2, 6, white);
  }
  m.tube(V(0, hy, -zr - 0.5), V(0, hy, zr + 0.5), 0.5, 12, C('#c9ccd0'));
  const n = 16, seg = 48;
  for (const z of [-zr, zr]) {
    for (let i = 0; i < seg; i++) { const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2; m.tube(V(Math.cos(a0) * Rr, hy + Math.sin(a0) * Rr, z), V(Math.cos(a1) * Rr, hy + Math.sin(a1) * Rr, z), 0.16, 5, white); m.tube(V(Math.cos(a0) * Rr * 0.92, hy + Math.sin(a0) * Rr * 0.92, z), V(Math.cos(a1) * Rr * 0.92, hy + Math.sin(a1) * Rr * 0.92, z), 0.1, 4, white); }
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; m.tube(V(0, hy, z * 1.4), V(Math.cos(a) * Rr, hy + Math.sin(a) * Rr, z), 0.06, 4, white); }
  }
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a) * Rr, y = hy + Math.sin(a) * Rr;
    m.tube(V(x, y, -zr), V(x, y, zr), 0.06, 4, white);
    o.inst('cabin', [x, y, 0, Math.PI / 2, [0.5, 0.55, 0.62]], (i % 4 ? C(['', '#f4f3ef', '#4f8cc0', '#e2b22e'][i % 4]) : CLUB));
    for (const z of [-zr - 0.1, zr + 0.1]) o.inst('bulb', [x, y, z, 0, 1.2], C('#fff1c8'));
  }
  for (let i = 0; i < seg; i += 2) { const a = (i / seg) * Math.PI * 2; for (const z of [-zr - 0.1, zr + 0.1]) o.inst('bulb', [Math.cos(a) * Rr * 0.96, hy + Math.sin(a) * Rr * 0.96, z, 0, 1.0], C('#ffd0f0')); }
  o.b('concrete').box(0, 0.4, D / 2 - 1.2, Math.min(10, L - 4), 0.8, 2.0, C('#d8d5cf'));
  o.b('paint').box(-L / 2 + 1.6, 1.3, D / 2 - 1.3, 2.2, 2.6, 2.0, CLUB); o.b('paint').box(-L / 2 + 1.6, 2.7, D / 2 - 1.3, 2.5, 0.2, 2.3, C('#f4f3ef'));
  o.anim({ kind: 'wheel', pos: o.w(V(0, hy, 0)), radius: Rr });
}

export function buildTower(o, def) {
  if (def.id === 'hotel') return hotel(o);
  return cableCar(o);
}

function hotel(o) {
  // 30-storey glass tower on a podium, club-colour crown with HOTEL sign, roof plant (rooftop pool may stack on top)
  const L = o.L, H = o.H, podH = 7.2, tw = L - 4, pd = L - 2.6, pz = -1.0;
  o.b('concrete').box(0, podH / 2, pz, L - 0.6, podH, pd, C('#d8d5cf'));
  o.b('glass').box(0, 3.2, pz + pd / 2 + 0.02, L - 3, 5, 0.04, C('#ffffff'), { faces: 's' });
  o.b('paint').box(0, 4.0, pz + pd / 2 + 0.75, Math.min(10, L - 3), 0.35, 1.5, C('#2b2f35'));
  for (const x of [-4.4, 4.4]) o.b('metal').cyl(x, pz + pd / 2 + 1.3, 0, 4.0, 0.12, 8, C('#c9a13a'));
  o.b('glass').box(0, podH + (H - podH - 3) / 2, -0.3, tw, H - podH - 3, tw, C('#ffffff'), { faces: 'snew' });
  for (let y = podH + 3.5; y < H - 3; y += 3.5) o.b('concrete').box(0, y, 0, tw + 0.3, 0.25, tw + 0.3, C('#e7e4de'));
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.b('paint').box(x * tw / 2, podH + (H - podH) / 2, z * tw / 2, 0.8, H - podH, 0.8, C('#e7e4de'));
  o.b('paint').box(0, (podH + H) / 2, tw / 2 + 0.25, 2.2, H - podH, 0.5, CLUB);
  o.b('paint').box(0, H - 1.5, 0, tw + 0.6, 3, tw + 0.6, C('#15171c'));
  o.b('atlas').panel(0, H - 1.5, tw / 2 + 0.32, 9, 2.2, C('#ffffff'), atlasRect('hotel'));
  o.b('atlas').panel(tw / 2 + 0.32, H - 1.5, 0, 2.6, 2.6, C('#ffffff'), atlasRect('crest'), V(1, 0, 0));
  o.b('neon').box(0, H - 3.05, 0, tw + 0.7, 0.1, tw + 0.7, CLUB, { faces: 'snew' });
  o.b('lamp').cyl(tw / 2 - 1, -tw / 2 + 1, H - 0.4, H - 0.05, 0.22, 8, C('#ff3030'));
}

function cableCar(o) {
  // cable-car station tower: lattice pylon carrying the bull-wheel housing, station box at the foot, gondolas on the rope
  const L = o.L, H = o.H, top = H - 4;
  const m = o.b('metal'), st = C('#9aa3ab'), b0 = Math.min(5, L / 2 - 0.8);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.tube(V(x * b0, 0, z * b0), V(x * b0 * 0.44, top, z * b0 * 0.44), 0.3, 8, st);
  for (let y = 6; y < top; y += 6) { const r = b0 - (b0 * 0.56 * y) / top; for (let k = 0; k < 4; k++) { const a = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k], b = [[-1, -1], [1, -1], [1, 1], [-1, 1]][(k + 1) % 4]; m.tube(V(a[0] * r, y, a[1] * r), V(b[0] * r, y, b[1] * r), 0.12, 5, st); } }
  const sw = L - 1.2;
  o.b('paint').box(0, top + 1.6, 0, sw, 3.2, 6, C('#e7e4de')); o.b('paint').box(0, top + 1.6, 3.02, sw, 0.9, 0.04, CLUB, { faces: 's' });
  for (const s of [-1, 1]) o.b('metal').cyl(s * (sw / 2 - 2.2), 0, top, top + 0.5, 2.0, 16, DARK);
  o.b('glass').box(0, 3.0, 0, sw, 6, L - 3, C('#ffffff'), { faces: 'snew' }); o.b('paint').box(0, 6.2, 0, sw + 0.3, 0.35, L - 2.7, C('#e7e4de'));
  for (const z of [-2.2, 2.2]) { o.b('metal').tube(V(-L / 2, top + 0.2, z), V(L / 2, top + 0.2, z), 0.04, 4, DARK); for (const x of [-L / 2 + 3, L / 2 - 3]) o.inst('gondola', [x, top + 0.1, z, 0, 1], CLUB); }
  o.anim({ kind: 'cablecar', pos: o.w(V(0, top, 0)) });
}

// ------------------------------------------------------------------ over-pitch spectacles (footprint = pitch rect)
export function buildPitchRoof(o) {
  // retractable roof: two panel sets on longitudinal rails, half open over the centre, box girders + rail beams
  const L = o.L, D = o.D, H = o.H, gap = L * 0.32;
  const m = o.b('metal');
  for (const s of [-1, 1]) m.box(0, 0.6, s * (D / 2 - 0.8), L, 1.2, 1.4, STEEL);
  for (const s of [-1, 1]) {
    const x0 = s * gap / 2, x1 = s * (L / 2 - 0.5), cx = (x0 + x1) / 2, w = Math.abs(x1 - x0);
    o.b('glassT').box(cx, H - 0.6, 0, w, 0.12, D - 3, C('#e4eef4'));
    for (let k = 0; k <= 6; k++) { const x = x0 + (x1 - x0) * k / 6; m.box(x, H - 1.1, 0, 0.6, 1.0, D - 2.6, STEEL); }
    m.box(cx, H - 0.6, 0, w, 0.5, 0.6, STEEL);
    for (const z of [-1, 1]) m.box(cx, 1.4, z * (D / 2 - 0.8), w, 0.4, 0.8, C('#9aa3ab'));
  }
  o.anim({ kind: 'roofSlide', pos: o.w(V(0, H, 0)) });
}
export function buildHalo(o) {
  // LED halo: a rounded-rectangle ring (screens inside + outside) floating over the pitch, catwalk on top
  const L = o.L * 0.62, D = o.D * 0.62, h = Math.min(o.H, 3.4), r = D * 0.45, segs = 56;
  const pts = []; for (let i = 0; i < segs; i++) { const a = (i / segs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pts.push(V(Math.sign(c) * (L / 2 - r + r * Math.abs(c) ** 0.6 * 1), 0, Math.sign(s) * (D / 2 - r + r * Math.abs(s) ** 0.6 * 1))); }
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % segs], n = V(b.z - a.z, 0, -(b.x - a.x)).normalize(), len = a.distanceTo(b), u0 = i * len / 30, u1 = u0 + len / 30;
    o.b('fascia').quad(a.clone().setY(0.2), b.clone().setY(0.2), b.clone().setY(h - 0.2), a.clone().setY(h - 0.2), n, C('#ffffff'), [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
    const ai = a.clone().addScaledVector(n, -1.2), bi = b.clone().addScaledVector(n, -1.2);
    o.b('fascia').quad(ai.clone().setY(0.2), bi.clone().setY(0.2), bi.clone().setY(h - 0.2), ai.clone().setY(h - 0.2), n.clone().negate(), C('#ffffff'), [[u0 + 0.5, 0], [u1 + 0.5, 0], [u1 + 0.5, 1], [u0 + 0.5, 1]]);
    o.b('metal').quad(a.clone().setY(h - 0.2), b.clone().setY(h - 0.2), bi.clone().setY(h - 0.2), ai.clone().setY(h - 0.2), V(0, 1, 0), C('#3f454c'));
    o.b('metal').quad(a.clone().setY(0.2), b.clone().setY(0.2), bi.clone().setY(0.2), ai.clone().setY(0.2), V(0, -1, 0), C('#2b2f35'));
  }
  o.b('metal').tube(V(-L / 2 + r * 0.3, h, 0), V(L / 2 - r * 0.3, h, 0), 0.12, 5, STEEL);
  o.b('metal').tube(V(0, h, -D / 2 + 1), V(0, h, D / 2 - 1), 0.12, 5, STEEL);
}
/** Highest stand top around an over-pitch piece's rect (world metres) and how far out (m from the rect edge) that ring
 *  reaches: probes outward from 12 points on the rect edge (the rings' crown trusses stay inside their height). null without stands. */
export function bowlTop(o, def, piece, ctx) {
  const [w, h] = fpOf(def, piece.rot | 0), x0 = piece.x | 0, y0 = piece.y | 0;
  let top = -1, reach = 0;
  const probe = (sx, sy, dx, dy) => {
    for (let k = 0; k < 24; k++) {
      const tx = sx + dx * k, ty = sy + dy * k;
      for (const e of piecesAt(ctx, tx, ty)) {
        if (!(e.def.seats > 0) || e.def.overPitch) continue;
        const t = ((e.piece.z || 0) + (e.def.height || 0)) * ZU;
        if (t > top + 0.01) { top = t; reach = (k + 1) * T; } else if (t > top - 0.01) reach = Math.max(reach, (k + 1) * T);
      }
    }
  };
  for (const f of [0.25, 0.5, 0.75]) {
    const tx = x0 + Math.floor(w * f), ty = y0 + Math.floor(h * f);
    probe(tx, y0 - 1, 0, -1); probe(tx, y0 + h, 0, 1); probe(x0 - 1, ty, -1, 0); probe(x0 + w, ty, 1, 0);
  }
  return top < 0 ? null : { top, reach };
}
/** Dome lift (m above the piece base): sits on the bowl's crown when rings 4/5 rise above its zFixed. */
export function domeLift(o, def, piece, ctx) {
  const b = bowlTop(o, def, piece, ctx), base = (piece.z || 0) * ZU;
  return { lift: b ? Math.max(0, b.top + 0.4 - base) : 0, bowl: b };
}

export function buildDome(o, def, piece, ctx) {
  // weather dome: elliptical glass cap over the pitch rect with a steel grid shell (meridians + rings) and a club-colour ring
  // beam. With rings 4/5 the bowl tops out above zFixed 18, so the dome lifts onto the crown (art only; logic z unchanged)
  // and spoke trusses carry the ring beam out to the ring's crown line.
  const { lift, bowl } = domeLift(o, def, piece, ctx || {});
  o.pickLift = lift; // pick box follows the drawn dome (world.pickPiece uses the same lift via render3d.pickLift)
  const L = o.L, D = o.D, H = o.H, nu = 32, nv = 8, cap = (u, v) => { const a = (u / nu) * Math.PI * 2, t = v / nv, rr = Math.cos(t * Math.PI / 2); return V(Math.cos(a) * L / 2 * rr * 0.98, lift + H * Math.sin(t * Math.PI / 2), Math.sin(a) * D / 2 * rr * 0.98); };
  for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) o.b('glassT').quad(cap(u, v), cap(u + 1, v), cap(u + 1, v + 1), cap(u, v + 1), cap(u + 0.5, v + 0.5).clone().setY(cap(u + 0.5, v + 0.5).y + 1), C('#e4eef4'));
  for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) { o.b('metal').tube(cap(u, v), cap(u, v + 1), 0.22, 4, STEEL); if (v > 0) o.b('metal').tube(cap(u, v), cap(u + 1, v), 0.18, 4, STEEL); }
  for (let u = 0; u < nu; u++) o.b('paint').tube(cap(u, 0), cap(u + 1, 0), 0.9, 6, CLUB);
  o.b('metal').cyl(0, 0, lift + H - 0.6, lift + H, 3, 12, STEEL);
  if (bowl) {
    // spokes: ring beam → crown line of the top ring (rect grown by the ring's reach), two chords + verticals
    const base = (piece.z || 0) * ZU, yEnd = bowl.top - base - 0.2, ex = L / 2 + bowl.reach - 0.6, ez = D / 2 + bowl.reach - 0.6;
    for (let u = 0; u < nu; u += 2) {
      const p = cap(u, 0), d = V(p.x / (L / 2), 0, p.z / (D / 2)).normalize();
      const t = Math.min(ex / Math.max(1e-3, Math.abs(d.x)), ez / Math.max(1e-3, Math.abs(d.z))), e = V(d.x * t, yEnd, d.z * t);
      if (e.distanceTo(p) < 1) continue;
      o.b('metal').tube(p.clone().setY(p.y - 0.4), e, 0.2, 5, STEEL); o.b('metal').tube(p.clone().setY(p.y + 1.6), e.clone().setY(e.y + 1.2), 0.16, 5, STEEL);
      for (let k = 1; k < 4; k++) { const q = p.clone().lerp(e, k / 4); o.b('metal').tube(q.clone().setY(q.y - 0.3 + (p.y - 0.4 - q.y) * 0), q.clone().setY(q.y + 1.5), 0.08, 4, STEEL); }
    }
  }
}
export function buildPitchSkin(o) {
  // sliding pitch tray: steel rim around the pitch, rails running out at both ends, bogie housings, drain channel
  const L = o.L, D = o.D, rim = C('#7d838c');
  for (const s of [-1, 1]) { o.b('metal').box(0, 0.12, s * (D / 2 - 0.3), L - 0.6, 0.24, 0.6, rim); o.b('metal').box(s * (L / 2 - 0.3), 0.12, 0, 0.6, 0.24, D, rim); }
  for (const z of [-D / 4, 0, D / 4]) for (const s of [-1, 1]) { o.b('metal').box(s * (L / 2 - 1.8), 0.08, z, 3, 0.16, 0.3, C('#9aa3ab')); o.b('paint').box(s * (L / 2 - 1.0), 0.4, z, 1.6, 0.8, 1.6, C('#e2b22e')); }
  o.b('marking').box(0, 0.25, -D / 2 + 0.7, L - 2, 0.01, 0.2, C('#e2b22e'), { faces: 't' });
}

void shade; void mix; void hash01; void DARK;
