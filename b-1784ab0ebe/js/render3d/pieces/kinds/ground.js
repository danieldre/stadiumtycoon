// Ground pieces: paths (dirt/gravel/cobble/stone promenade with kerbs, edging, lamps, crest inlays) and lots
// (grass car park, asphalt car park with bays/islands/lamps, helipad). Cars are instanced.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { T, hash01 } from '../units.js';
import { kindAt } from '../nb.js';
import { atlasRect } from './stands.js';

const PATH_MAT = { dirt: 'dirt', gravel: 'gravel', cobble: 'cobble', stone: 'stone', asphalt: 'asphalt' };
const SIDES = [[0, -1, 'n'], [1, 0, 'e'], [0, 1, 's'], [-1, 0, 'w']];

export function buildPath(o, def, piece, ctx) {
  const mat = def.look?.mat || 'stone', mk = PATH_MAT[mat] || 'stone', h = T / 2, y = 0.04;
  const x0 = piece.x, y0 = piece.y;
  const nb = {}; for (const [dx, dy, s] of SIDES) nb[s] = kindAt(ctx, x0 + dx, y0 + dy, 0);
  const sameMat = (s) => { const k = nb[s]; return k === 'path'; };
  const open = (s) => !nb[s] || nb[s] === 'soft';
  // world uv (metres) so textures run continuously across tiles
  const wx = x0 * T, wz = y0 * T;
  const uvOf = (lx, lz) => [wx + lx + h, wz + lz + h];
  if (mat === 'dirt') {
    // irregular outline where the path meets grass; corners fixed so neighbours stay watertight
    const pts = [], N = 6;
    const corner = [[-h, -h], [h, -h], [h, h], [-h, h]];
    SIDES.forEach(([, , s], k) => {
      const [ax, az] = corner[k], [bx, bz] = corner[(k + 1) % 4];
      for (let i = 0; i < N; i++) {
        const t = i / N; let px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        if (i > 0 && open(s)) { const j = 0.12 + 0.45 * hash01(Math.round((wx + px + h) * 10), Math.round((wz + pz + h) * 10), 7); px -= Math.sign(px) * (Math.abs(px) > h - 0.01 ? j : 0); pz -= Math.sign(pz) * (Math.abs(pz) > h - 0.01 ? j : 0); }
        pts.push([px, pz]);
      }
    });
    const b = o.b('dirt'), col = C('#ffffff');
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; b.tri(V(0, y, 0), V(p[0], y, p[1]), V(q[0], y, q[1]), V(0, 1, 0), col, [uvOf(0, 0), uvOf(p[0], p[1]), uvOf(q[0], q[1])]); }
    // a few tufts / stones
    for (let i = 0; i < 3; i++) { const a = hash01(x0, y0, i), c2 = hash01(y0, x0, i + 9); o.b('paint').box((a - 0.5) * 1.6, 0.06, (c2 - 0.5) * 1.6, 0.14, 0.08, 0.12, C('#9a948a')); }
    return;
  }
  o.b(mk).quad(V(-h, y, -h), V(h, y, -h), V(h, y, h), V(-h, y, h), V(0, 1, 0), C('#ffffff'), [uvOf(-h, -h), uvOf(h, -h), uvOf(h, h), uvOf(-h, h)]);
  // edges: kerbs (stone/cobble) or timber/steel edging (gravel) toward grass; raised kerb toward roads/lots
  for (const [dx, dy, s] of SIDES) {
    const k = nb[s]; if (sameMat(s) || k === 'pitch' || k === 'solid' || k === 'seat') continue;
    const along = dx === 0, ex = dx * (h - 0.09), ez = dy * (h - 0.09);
    if (mat === 'gravel') { o.b('wood').box(ex, 0.06, ez, along ? T : 0.08, 0.12, along ? 0.08 : T, C('#6e5238')); continue; }
    const kc = mat === 'stone' ? C('#cfcbc2') : C('#b9b4aa'), kh = k === 'road' || k === 'lot' ? 0.16 : 0.1;
    o.b('concrete').box(ex, kh / 2, ez, along ? T : 0.18, kh, along ? 0.18 : T, kc);
  }
  // promenade: inlaid club crest on a 4-tile rhythm, drainage channel; street lamps + benches + bins on open edges
  const openSides = SIDES.filter(([, , s]) => open(s));
  if (mat === 'stone' && ((x0 % 4) + 4) % 4 === 1 && ((y0 % 4) + 4) % 4 === 1) o.b('atlas').panel(0, y + 0.01, 0, 2.2, 2.2, C('#e8e4da'), atlasRect('crest'), V(0, 1, 0));
  const every = mat === 'stone' ? 4 : 0;
  if (every && openSides.length && ((x0 + y0 * 7) % every + every) % every === 0) {
    const [dx, dy] = openSides[0], lx = dx * (h - 0.55), lz = dy * (h - 0.55), yaw = Math.atan2(dy, -dx);
    o.inst('lampPost', [lx, 0, lz, yaw, 1], C('#ffffff')); o.inst('lampHead', [lx, 0, lz, yaw, 1], C('#ffffff'));
    o.inst('lampGlow', [lx - dx * 0.85, 0, lz - dy * 0.85, 0, [7, 1, 7]], C('#ffffff'));
    o.light({ kind: 'lamp', pos: V(lx, 6.2, lz), power: 1 });
    if (mat === 'stone' && hash01(x0, y0, 3) < 0.6) { // bench + bin next to the lamp
      const bx = dx === 0 ? 0.6 : lx * 0.95, bz = dx === 0 ? lz * 0.95 : 0.6, by = Math.atan2(-dx, -dy);
      o.b('wood').push(new THREE.Matrix4().makeTranslation(bx, 0, bz).multiply(new THREE.Matrix4().makeRotationY(by)));
      o.b('wood').box(0, 0.45, 0, 1.6, 0.06, 0.42, C('#8a5a3a')); o.b('wood').box(0, 0.75, 0.19, 1.6, 0.38, 0.05, C('#8a5a3a'));
      o.b('wood').pop();
      o.b('metal').push(new THREE.Matrix4().makeTranslation(bx, 0, bz).multiply(new THREE.Matrix4().makeRotationY(by)));
      for (const s of [-0.7, 0.7]) o.b('metal').box(s, 0.22, 0.03, 0.06, 0.44, 0.42, C('#3f454c'));
      o.b('metal').cyl(-1.15, 0, 0, 0.85, 0.22, 8, C('#2f5a3a'));
      o.b('metal').pop();
    }
  }
}

// ------------------------------------------------------------------ lots
const CAR_COLS = ['#e9e9e7', '#1b1c1f', '#9aa0a6', '#5c6268', '#20407a', '#8f1d1d', '#c9ccd0', '#2e4d3a', '#c4b89e', '#3a3f4a', '#2b2f36', '#7d838c', '#f2f2f0', '#4a5a6e'];
const carAt = (o, lx, lz, yaw, k) => {
  const r = hash01(o.seed, k, 1), proto = r < 0.12 ? 'van' : r < 0.32 ? 'carSmall' : 'car';
  const c = C(CAR_COLS[Math.floor(hash01(o.seed, k, 2) * CAR_COLS.length)]);
  o.inst(proto, [lx, 0.02, lz, yaw + (hash01(o.seed, k, 3) - 0.5) * 0.08, 1], c);
};

export function buildLot(o, def, piece, ctx) {
  const L = o.L, D = o.D, mat = def.look?.mat;
  if (def.id === 'helipad' || (mat === 'asphalt' && def.height >= 1 && def.footprint[0] === def.footprint[1])) return helipad(o, L, D);
  if (mat === 'grass') return grassLot(o, L, D);
  // asphalt car park: rows 4.5 m deep, aisles 5.5 m: [row][aisle][row|row][aisle][row]
  const asp = o.b('asphalt'), y = 0.035;
  const wx = o.w(V(0, 0, 0));
  asp.quad(V(-L / 2, y, -D / 2), V(L / 2, y, -D / 2), V(L / 2, y, D / 2), V(-L / 2, y, D / 2), V(0, 1, 0), C('#ffffff'), [[wx.x - L / 2, wx.z - D / 2], [wx.x + L / 2, wx.z - D / 2], [wx.x + L / 2, wx.z + D / 2], [wx.x - L / 2, wx.z + D / 2]]);
  const mk = o.b('marking'), wl = C('#ecebe6'), bw = 2.5;
  const big = D >= 24, sd = big ? 4.5 : Math.min(4.6, (D - 0.6 - 3.0) / 2), ai = big ? 5.5 : D - 0.6 - 2 * sd;
  const z0 = -D / 2 + 0.3, rows = big ? [[z0, 1], [z0 + sd + ai, -1], [z0 + 2 * sd + ai, 1], [z0 + 3 * sd + 2 * ai, -1]] : [[z0, 1], [z0 + sd + ai, -1]];
  let k = 0; const nb = Math.floor((L - 1) / bw);
  for (const [zs, dir] of rows) {
    const zc = zs + sd / 2;
    for (let i = 0; i <= nb; i++) { const x = -L / 2 + 0.5 + i * bw; mk.box(x, y + 0.004, zc, 0.12, 0.01, sd, wl, { faces: 't' }); }
    mk.box(0, y + 0.004, dir > 0 ? zs + sd : zs, L - 1, 0.01, 0.12, wl, { faces: 't' });
    for (let i = 0; i < nb; i++) {
      const x = -L / 2 + 0.5 + (i + 0.5) * bw;
      const accessible = i === 0 && zs === z0;
      if (accessible) mk.box(x, y + 0.004, zc, 1.6, 0.01, 1.6, C('#2f6fb3'), { faces: 't' });
      if (hash01(o.seed, k++, 9) < 0.74) carAt(o, x, zc + dir * 0.15, dir > 0 ? Math.PI / 2 : -Math.PI / 2, k);
    }
  }
  // aisle arrows (dashes) + kerbed island with lamps between the back-to-back rows
  for (const za of big ? [z0 + sd + ai / 2, z0 + 3 * sd + ai * 1.5] : [z0 + sd + ai / 2]) for (let x = -L / 2 + 3; x < L / 2 - 2; x += 6) mk.box(x, y + 0.004, za, 2.0, 0.01, 0.12, wl, { faces: 't' });
  const zi = big ? z0 + 2 * sd + ai : z0 + sd + ai / 2;
  for (let x = -L / 2 + 7.5; x < L / 2 - 1; x += 15) {
    if (!big) { o.inst('lampPost', [x, 0, D / 2 - 0.25, Math.PI / 2, 1], C('#ffffff')); o.inst('lampHead', [x, 0, D / 2 - 0.25, Math.PI / 2, 1], C('#ffffff')); o.inst('lampGlow', [x, 0, D / 2 - 1.1, 0, [8, 1, 8]], C('#ffffff')); o.light({ kind: 'lamp', pos: V(x, 6.3, D / 2 - 1.1), power: 1 }); continue; }
    o.b('concrete').box(x, 0.08, zi, 2.4, 0.16, 0.9, C('#c9c5bc'));
    o.inst('lampPost', [x, 0.1, zi, 0, 1], C('#ffffff')); o.inst('lampHead', [x, 0.1, zi, 0, 1], C('#ffffff'));
    o.inst('lampPost', [x, 0.1, zi, Math.PI, 1], C('#ffffff')); o.inst('lampHead', [x, 0.1, zi, Math.PI, 1], C('#ffffff'));
    for (const s of [-1, 1]) o.inst('lampGlow', [x + s * 0.85, 0, zi, 0, [8, 1, 8]], C('#ffffff'));
    o.light({ kind: 'lamp', pos: V(x, 6.3, zi), power: 1 });
  }
  // low kerb around the lot
  const kc = C('#bdb9b0');
  for (const s of [-1, 1]) { o.b('concrete').box(0, 0.07, s * (D / 2 - 0.08), L, 0.14, 0.16, kc); o.b('concrete').box(s * (L / 2 - 0.08), 0.07, 0, 0.16, 0.14, D, kc); }
  // pay station + P sign
  o.b('metal').box(L / 2 - 0.5, 0.8, 0, 0.4, 1.6, 0.5, C('#2f3552'));
  o.b('metal').cyl(L / 2 - 0.3, -0.9, 0, 2.6, 0.05, 6, C('#59616b'));
  o.b('atlas').panel(L / 2 - 0.24, 2.6, -0.9, 0.6, 0.6, C('#ffffff'), atlasRect('parkhaus'), V(1, 0, 0));
}

function grassLot(o, L, D) {
  // worn meadow: dirt tyre tracks along the aisles, rope + stakes, loose rows of cars
  const b = o.b('dirt'), w = o.w(V(0, 0, 0)), y = 0.03;
  for (const zc of [0]) {
    for (const off of [-0.9, 0.9]) {
      const z = zc + off;
      for (let x = -L / 2 + 0.5; x < L / 2 - 0.5; x += 3) {
        const j = (hash01(o.seed, Math.round(x), Math.round(z * 10)) - 0.5) * 0.3;
        b.quad(V(x, y, z - 0.3 + j), V(x + 3, y, z - 0.3), V(x + 3, y, z + 0.3), V(x, y, z + 0.3 + j), V(0, 1, 0), C('#ffffff'), [[w.x + x, w.z + z], [w.x + x + 3, w.z + z], [w.x + x + 3, w.z + z + 0.6], [w.x + x, w.z + z + 0.6]]);
      }
    }
  }
  let k = 0;
  for (const [zs, dir] of [[-D / 2 + 2.6, 1], [D / 2 - 2.6, -1]]) {
    for (let x = -L / 2 + 2.0; x < L / 2 - 1.9; x += 2.7) {
      if (hash01(o.seed, k++, 4) > 0.72) continue;
      carAt(o, x + (hash01(o.seed, k, 5) - 0.5) * 0.4, zs + (hash01(o.seed, k, 6) - 0.5) * 0.4, (dir > 0 ? Math.PI / 2 : -Math.PI / 2) + (hash01(o.seed, k, 7) - 0.5) * 0.18, k);
    }
  }
  // stakes + rope around the meadow, entrance gap with a hand-painted sign
  const m = o.b('wood'), st = C('#8a6644');
  for (let x = -L / 2 + 0.3; x <= L / 2 - 0.29; x += 3.6) for (const s of [-1, 1]) m.box(x, 0.45, s * (D / 2 - 0.3), 0.08, 0.9, 0.08, st);
  for (let z = -D / 2 + 0.3; z <= D / 2 - 0.29; z += 3.6) m.box(L / 2 - 0.3, 0.45, z, 0.08, 0.9, 0.08, st);
  for (const s of [-1, 1]) o.b('paint').box(0, 0.8, s * (D / 2 - 0.3), L - 0.6, 0.03, 0.03, C('#e6d9b8'));
  o.b('paint').box(L / 2 - 0.3, 0.8, 0, 0.03, 0.03, D - 0.6, C('#e6d9b8'));
  o.b('wood').box(-L / 2 + 0.3, 0.8, 0, 0.1, 1.6, 0.1, st); o.b('wood').box(-L / 2 + 0.3, 1.45, 0, 0.06, 0.5, 0.9, C('#efe4cf'));
  o.b('paint').box(-L / 2 + 0.34, 1.45, 0, 0.02, 0.32, 0.32, C('#1f5fa8'), { faces: 'e' });
}

function helipad(o, L, D) {
  const s = Math.min(L, D) - 0.8, hp = 0.3;
  o.b('concrete').box(0, hp / 2, 0, s, hp, s, C('#a9a59d'));
  o.b('asphalt').box(0, hp + 0.005, 0, s - 0.4, 0.01, s - 0.4, C('#7a7e84'), { faces: 't' });
  o.b('atlas').panel(0, hp + 0.02, 0, s * 0.7, s * 0.7, C('#ffffff'), atlasRect('heli'), V(0, 1, 0));
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = s / 2 - 0.4; o.b('lamp').box(Math.cos(a) * r, hp + 0.08, Math.sin(a) * r, 0.25, 0.14, 0.25, C('#7fffa0')); }
  // access stairs + railing
  // windsock
  o.b('metal').cyl(-s / 2 + 0.2, -s / 2 + 0.2, 0, 2.1, 0.04, 6, C('#d7dade'));
  o.b('fabric').push(new THREE.Matrix4().makeTranslation(-s / 2 + 0.2, 1.95, -s / 2 + 0.2).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2 + 0.3)));
  o.b('fabric').cyl(0, 0, 0, 1.0, [0.18, 0.08], 8, C('#ff7a1a')); o.b('fabric').pop();
  // parked helicopter
  const hc = C('#1f2833');
  o.b('paint').push(new THREE.Matrix4().makeTranslation(0, hp, 0).multiply(new THREE.Matrix4().makeRotationY(0.6)).multiply(new THREE.Matrix4().makeScale(0.62, 0.62, 0.62)));
  const b = o.b('paint');
  b.blob(V(0, 1.4, 0), 2.1, 1.15, 1.05, hc, 1);
  b.blob(V(1.3, 1.6, 0), 0.9, 0.7, 0.85, C('#2c3e50'), 1);
  b.beam(V(-1.6, 1.6, 0), V(-6.0, 1.9, 0), 0.32, 0.38, hc);
  b.box(-6.0, 2.4, 0, 0.6, 1.2, 0.08, CLUB);
  for (const zz of [-0.95, 0.95]) b.box(0, 0.1, zz, 3.4, 0.08, 0.1, C('#3f454c'));
  b.box(0, 2.65, 0, 0.3, 0.25, 0.3, C('#3f454c'));
  for (const a of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) { b.push(new THREE.Matrix4().makeRotationY(a + 0.4)); b.box(2.6, 2.8, 0, 5.2, 0.05, 0.32, C('#2a2d33')); b.pop(); }
  o.b('paint').pop();
  void shade; void mix;
}
