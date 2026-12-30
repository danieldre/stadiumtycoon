// Buildings, stalls, booths, tents, transit and gates – each catalog id gets its own real-world art.
// Local frame: front (+z) faces the path/pitch; everything stays inside footprint × height.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { T, ZU, hash01 } from '../units.js';
import { atlasRect } from './stands.js';

const WHITE = C('#f4f3ef'), DARK = C('#2b2f35'), STEEL = C('#8b95a3'), ROOFTILE = C('#7a3b2e'), SLATE = C('#4a4f57');
const R = (x, y, z, yaw = 0) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));

// ------------------------------------------------------------------ helpers
function sign(o, name, x, y, z, w, h, n = V(0, 0, 1)) { o.b('atlas').panel(x, y, z, w, h, C('#ffffff'), atlasRect(name), n); }
/** punched windows (atlas 'window', lit at night) along a face: face 's' (+z) or 'n'/'e'/'w'. */
function windows(o, face, cx, cz, span, y0, rows, wh, ww, gap, depth) {
  const n = Math.max(1, Math.floor(span / (ww + gap)));
  const start = -((n - 1) * (ww + gap)) / 2;
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
    const t = start + i * (ww + gap), y = y0 + r * (wh + 1.2) + wh / 2;
    if (face === 's') o.b('atlas').panel(cx + t, y, cz + depth / 2 + 0.02, ww, wh, C('#ffffff'), atlasRect('window'));
    else if (face === 'n') o.b('atlas').panel(cx + t, y, cz - depth / 2 - 0.02, ww, wh, C('#ffffff'), atlasRect('window'), V(0, 0, -1));
    else if (face === 'e') o.b('atlas').panel(cx + depth / 2 + 0.02, y, cz + t, ww, wh, C('#ffffff'), atlasRect('window'), V(1, 0, 0));
    else o.b('atlas').panel(cx - depth / 2 - 0.02, y, cz + t, ww, wh, C('#ffffff'), atlasRect('window'), V(-1, 0, 0));
  }
}
function door(o, x, z, w = 1.1, h = 2.2, col = DARK) { o.b('paint').box(x, h / 2, z + 0.03, w, h, 0.08, col, { faces: 'stew' }); o.b('paint').box(x, h + 0.08, z + 0.05, w + 0.2, 0.12, 0.12, shade(col, 0.8)); }
function glassDoor(o, x, z, w = 2.0, h = 2.4) { o.b('glass').box(x, h / 2, z + 0.04, w, h, 0.06, C('#ffffff'), { faces: 's' }); o.b('metal').box(x, h + 0.05, z + 0.06, w + 0.1, 0.1, 0.1, DARK); o.b('metal').box(x, h / 2, z + 0.08, 0.06, h, 0.06, DARK); }
/** striped awning sloping out from the wall (+z) */
function awning(o, x0, x1, z, y, depth, a = CLUB, b = WHITE, n = 0) {
  const w = x1 - x0, k = n || Math.max(4, Math.round(w / 0.6));
  for (let i = 0; i < k; i++) {
    const u0 = x0 + (i / k) * w, u1 = x0 + ((i + 1) / k) * w;
    o.b('fabric').quad(V(u0, y, z), V(u1, y, z), V(u1, y - depth * 0.45, z + depth), V(u0, y - depth * 0.45, z + depth), V(0, 1, 0.5), i & 1 ? b : a);
    o.b('fabric').quad(V(u0, y - depth * 0.45, z + depth), V(u1, y - depth * 0.45, z + depth), V(u1, y - depth * 0.45 - 0.3, z + depth), V(u0, y - depth * 0.45 - 0.3, z + depth), V(0, 0, 1), i & 1 ? b : a);
  }
  o.b('lamp').box((x0 + x1) / 2, y - 0.06, z + 0.12, (x1 - x0) * 0.8, 0.03, 0.08, C('#ffd9a0'), { faces: 'b', bottom: true });
}
function flatRoof(o, x, z, L, D, y, col = C('#6b7079'), parapet = 0.35, pc) {
  o.b('paint').box(x, y + 0.1, z, L, 0.2, D, col);
  if (parapet) for (const [px, pz, sx, sz] of [[0, D / 2, L, 0.25], [0, -D / 2, L, 0.25], [L / 2, 0, 0.25, D], [-L / 2, 0, 0.25, D]]) o.b('concrete').box(x + px, y + parapet / 2 + 0.1, z + pz, sx, parapet, sz, pc || C('#cfcbc3'));
}
function hvac(o, x, z, y) { o.b('metal').box(x, y + 0.5, z, 1.6, 1.0, 1.1, C('#b9bec4')); o.b('metal').cyl(x + 0.3, z, y + 1.0, y + 1.08, 0.35, 10, DARK); }
function counter(o, x, z, w, y = 1.05) { o.b('paint').box(x, y, z, w, 0.06, 0.55, C('#d8d5cf')); }
function standTable(o, x, z) { o.b('metal').cyl(x, z, 0, 1.05, 0.04, 6, STEEL); o.b('paint').cyl(x, z, 1.05, 1.1, 0.35, 10, WHITE); o.b('metal').cyl(x, z, 0, 0.03, 0.25, 8, STEEL); }
function beerSet(o, x, z, yaw = 0, L = 2.2) {
  o.b('wood').push(R(x, 0, z, yaw));
  const w = C('#c9a77c'), lg = C('#59616b');
  o.b('wood').box(0, 0.76, 0, L, 0.04, 0.5, w); for (const s of [-1, 1]) o.b('wood').box(0, 0.46, s * 0.62, L, 0.04, 0.25, w);
  o.b('wood').pop();
  o.b('metal').push(R(x, 0, z, yaw)); for (const e of [-1, 1]) { o.b('metal').box(e * (L / 2 - 0.25), 0.38, 0, 0.04, 0.76, 0.45, lg); for (const s of [-1, 1]) o.b('metal').box(e * (L / 2 - 0.25), 0.22, s * 0.62, 0.04, 0.44, 0.2, lg); } o.b('metal').pop();
  return [[-L / 4, 0.46, -0.62, 0], [L / 4, 0.46, -0.62, 0], [-L / 4, 0.46, 0.62, Math.PI], [L / 4, 0.46, 0.62, Math.PI]].map(([a, y, b, yy]) => { const p = V(a, y, b).applyMatrix4(R(x, 0, z, yaw)); return [p, yy + yaw]; });
}
function steam(o, x, y, z, maxY = y + 2, k = 1) { o.anim({ kind: 'smoke', pos: o.w(V(x, y, z)), rate: k }); const top = Math.max(y + 0.3, maxY); for (let i = 0; i < 4; i++) { const t = i / 3, pc = new THREE.Color(t, hash01(i, (o.seed & 4095) + x * 7.1, z * 3.3 + y), 1), yy = y + 0.15 + (top - y - 0.45) * t, r = 0.18 + 0.22 * t; o.b('smoke').quad(V(x - r + t * 0.15, yy - r, z), V(x + r + t * 0.15, yy - r, z), V(x + r + t * 0.15, yy + r, z), V(x - r + t * 0.15, yy + r, z), V(0, 0, 1), pc, [[0, 0], [1, 0], [1, 1], [0, 1]]); o.b('smoke').quad(V(x + t * 0.15, yy - r, z - r), V(x + t * 0.15, yy - r, z + r), V(x + t * 0.15, yy + r, z + r), V(x + t * 0.15, yy + r, z - r), V(1, 0, 0), pc, [[0, 0], [1, 0], [1, 1], [0, 1]]); } }
function bulbString(o, a, b, n) { for (let i = 0; i <= n; i++) { const t = i / n, p = a.clone().lerp(b, t); p.y -= Math.sin(Math.PI * t) * 0.35; o.inst('bulb', [p.x, p.y, p.z, 0, 1], C('#fff1c8')); } o.b('metal').tube(a, b, 0.01, 3, DARK); }

// ------------------------------------------------------------------ building
export function buildBuilding(o, def) {
  const f = B[def.id]; if (f) return f(o, def);
  return box(o, def, { wall: 'plaster', col: C('#e4ded2') });
}
function box(o, def, { wall = 'plaster', col = C('#e4ded2'), h = Math.min(o.H, Math.max(3.2, o.H * 0.85)) } = {}) {
  const L = o.L - 1.2, D = o.D - 1.2;
  o.b(wall).box(0, h / 2, 0, L, h, D, col);
  flatRoof(o, 0, 0, L, D, h);
  windows(o, 's', 0, 0, L - 2, 1.2, Math.max(1, Math.floor((h - 1) / 3.2)), 1.4, 1.2, 1.4, D);
  door(o, 0, D / 2);
}

const B = {
  treppenhaus(o) {
    const s = Math.min(o.L, o.D) - 1.6, h = o.H - 0.4, cx = 0.6, conc = C('#d3cfc7');
    o.b('concrete').box(cx, h / 2, 0, s, h, s, conc);
    for (const x of [-1.1, 0, 1.1]) o.b('glass').box(cx + x, h / 2 + 0.8, s / 2 + 0.02, 0.45, h - 3.2, 0.04, C('#ffffff'), { faces: 's' });
    o.b('paint').box(cx, h - 1.0, s / 2 + 0.03, s, 0.7, 0.06, CLUB, { faces: 's' });
    o.b('glass').panel(cx + s / 2 + 0.02, h / 2, 0, 0.9, h - 3, C('#ffffff'), [0, 0, 0.9 / 12, (h - 3) / 12], V(1, 0, 0));
    flatRoof(o, cx, 0, s, s, h - 0.2, C('#6b7079'), 0.2);
    glassDoor(o, cx, s / 2, 1.8, 2.4);
    o.b('concrete').box(cx, 2.9, s / 2 + 0.45, 2.6, 0.18, 0.9, C('#bdb9b1'));
    // external steel stair flights on the west face (zig-zag) + stringers
    const m = o.b('metal'), x0 = cx - s / 2 - 0.6;
    for (let k = 0; k < Math.floor(h / 3.2); k++) { const y = k * 3.2, up = k & 1; m.beam(V(x0, y + 0.1, up ? s / 2 - 0.6 : -s / 2 + 0.6), V(x0, y + 3.2, up ? -s / 2 + 0.6 : s / 2 - 0.6), 0.9, 0.16, C('#9aa1a9')); m.box(x0, y + 3.25, 0, 1.0, 0.1, s, C('#8a9199')); }
    for (const z of [-s / 2 + 0.2, s / 2 - 0.2]) m.beam(V(x0 - 0.5, 0, z), V(x0 - 0.5, h - 0.4, z), 0.1, 0.1, STEEL);
    m.beam(V(x0 - 0.5, h - 0.4, -s / 2 + 0.2), V(x0 - 0.5, h - 0.4, s / 2 - 0.2), 0.05, 0.05, STEEL);
  },
  rolltreppe(o) {
    const s = Math.min(o.L, o.D) - 0.6, h = o.H - 0.8;
    o.b('glass').box(0, h / 2, 0, s, h, s, C('#ffffff'), { faces: 'snew' });
    for (const x of [-s / 2, s / 2]) for (const z of [-s / 2, s / 2]) o.b('metal').box(x, h / 2, z, 0.3, h, 0.3, DARK);
    for (let y = 3.6; y < h; y += 3.6) o.b('metal').box(0, y, s / 2, s, 0.22, 0.22, DARK);
    for (let k = 0; k < Math.floor(h / 3.6); k++) { const y = k * 3.6, d = k & 1 ? 1 : -1; o.b('metal').beam(V(-1.8 * d, y + 0.4, 1.0), V(1.8 * d, y + 3.8, 1.0), 1.0, 0.45, C('#c9ccd0')); o.b('metal').beam(V(-1.8 * d, y + 0.4, -1.0), V(1.8 * d, y + 3.8, -1.0), 1.0, 0.45, C('#c9ccd0')); }
    o.b('paint').box(0, h + 0.35, 0, s + 0.3, 0.7, s + 0.3, CLUB);
    glassDoor(o, 0, s / 2, 2.2, 2.6);
  },
  foodhall(o) {
    const L = o.L - 1, Dh = Math.min(o.D - 4, 8.5), h = Math.max(4, o.H - 3.4), z0 = -o.D / 2 + 0.4 + Dh / 2, ft = z0 + Dh / 2;
    o.b('brick').box(0, 1.1, z0, L, 2.2, Dh, C('#b5694c'));
    o.b('glass').box(0, 2.2 + (h - 2.2) / 2, z0, L, h - 2.2, Dh, C('#ffffff'), { faces: 'snew' });
    for (let x = -L / 2; x <= L / 2 + 0.01; x += L / Math.round(L / 4.5)) o.b('metal').box(x, h / 2, ft + 0.05, 0.2, h, 0.2, DARK);
    const teeth = Math.max(2, Math.round(L / 4.5)), tw = L / teeth, th = Math.min(2.6, o.H - h - 0.2);
    for (let i = 0; i < teeth; i++) {
      const x0 = -L / 2 + i * tw, x1 = x0 + tw;
      o.b('corrugated').quad(V(x0, h, z0 - Dh / 2), V(x0, h, ft), V(x1, h + th, ft), V(x1, h + th, z0 - Dh / 2), V(-1, 2, 0), C('#9aa3ad'));
      o.b('glass').quad(V(x1, h, z0 - Dh / 2), V(x1, h, ft), V(x1, h + th, ft), V(x1, h + th, z0 - Dh / 2), V(1, 0, 0), C('#ffffff'), [[0, 0], [Dh, 0], [Dh, th], [0, th]]);
      o.b('brick').tri(V(x0, h, ft), V(x1, h, ft), V(x1, h + th, ft), V(0, 0, 1), C('#b5694c')); o.b('brick').tri(V(x0, h, z0 - Dh / 2), V(x1, h, z0 - Dh / 2), V(x1, h + th, z0 - Dh / 2), V(0, 0, -1), C('#b5694c'));
    }
    sign(o, 'foodhall', 0, h - 0.7, ft + 0.08, Math.min(9, L * 0.5), 1.1);
    glassDoor(o, 0, ft, 3, 2.6);
    const tz = (ft + o.D / 2) / 2;
    if (o.D / 2 - ft > 2.4) for (let i = 0; i < 3; i++) { const x = -L / 3 + i * L / 3; for (const [p, y] of beerSet(o, x, tz, 0, 2.0)) o.seat(p, y, { kind: 'bench' }); if (i !== 1) o.inst('umbrella', [x, 0, tz, 0, 0.95], i ? WHITE : CLUB); }
    for (let x = -L / 2 + 2; x < L / 2 - 1; x += 6) hvac(o, x, z0 - Dh / 2 + 1.4, h);
  },
  toilettenhaus(o) {
    const L = o.L - 1.0, D = o.D - 2.4, h = 2.6, z0 = -o.D / 2 + 0.5 + D / 2, ridge = Math.min(o.H - 0.3, h + 1.5);
    o.b('brick').box(0, h / 2, z0, L, h, D, C('#b5694c'));
    o.b('corrugated').gable(0, z0, L, D, h, ridge, ROOFTILE, 0.25);
    o.b('brick').gableEnds(0, z0, L, D, h, ridge, C('#b5694c'));
    door(o, -1.3, z0 + D / 2, 0.9, 2.05, C('#2f5a7a')); door(o, 1.3, z0 + D / 2, 0.9, 2.05, C('#7a2f3a'));
    sign(o, 'wc', 0, 2.25, z0 + D / 2 + 0.03, 0.9, 0.45);
    windows(o, 'e', 0, z0, D - 1, 1.8, 1, 0.45, 0.9, 0.5, L);
    o.b('concrete').box(0, 0.06, z0 + D / 2 + 0.6, L, 0.12, 1.2, C('#c8c4bb'));
  },
  sanitaerblock(o) {
    const L = o.L - 1, D = Math.min(4.2, o.D - 1.8), h = Math.min(3.4, o.H - 0.6), z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2;
    o.b('concrete').box(0, h / 2, z0, L, h, D, C('#dcd8d0'));
    o.b('paint').box(0, h - 0.45, ft + 0.03, L, 0.9, 0.06, C('#1f5fa8'), { faces: 's' });
    flatRoof(o, 0, z0, L + 0.6, D + 0.6, h, C('#5b6068'), 0);
    const nd = Math.max(2, Math.floor((L - 1) / 1.7));
    for (let i = 0; i < nd; i++) { const x = -L / 2 + 0.9 + i * (L - 1.8) / (nd - 1); door(o, x, ft, 0.85, 2.1, i < nd / 2 ? C('#2f5a7a') : C('#7a2f3a')); }
    for (const x of [-L / 4, L / 4]) sign(o, 'wc', x, h - 0.45, ft + 0.07, 1.0, 0.5);
    for (const x of [-L / 2 + 0.5, L / 2 - 0.5]) { o.b('metal').box(x, 0.88, ft + 0.75, 0.5, 0.08, 1.2, C('#c9ccd0')); o.b('metal').box(x, 0.44, ft + 0.75, 0.08, 0.88, 1.1, STEEL); }
    windows(o, 'n', 0, z0, L - 2, 2.3, 1, 0.5, 1.6, 1.0, D);
    hvac(o, -L / 4, z0 - 0.5, h); hvac(o, L / 4, z0 - 0.5, h);
  },
  goldwc(o) {
    const L = o.L - 2, h = o.H - 1, gold = C('#c9a13a'), marble = C('#efebe3');
    o.b('stone').box(0, 0.3, 0, L, 0.6, L, C('#ffffff')); o.b('concrete').box(0, 0.9, 0, L - 1.4, 0.6, L - 1.4, marble);
    const r = (L - 3.2) / 2, n = 12;
    o.b('plaster').cyl(0, 0, 1.2, h - 4.4, r - 1.0, 16, marble);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; o.b('metal').cyl(Math.cos(a) * r, Math.sin(a) * r, 1.2, h - 4.4, 0.28, 10, gold); }
    o.b('metal').cyl(0, 0, h - 4.4, h - 3.9, r + 0.45, 24, gold);
    o.b('metal').blob(V(0, h - 3.9, 0), r * 0.85, 3.0, r * 0.85, gold, 2, (m) => (m.y < 0 ? shade(gold, 0.5) : shade(gold, 0.85 + 0.15 * m.y)));
    o.b('metal').cyl(0, 0, h - 1.0, h, [0.25, 0.04], 8, gold);
    glassDoor(o, 0, r - 0.95, 1.8, 2.6); sign(o, 'wcgold', 0, 3.6, r - 0.85, 1.4, 0.7);
    for (const s of [-1, 1]) o.inst('shrub', [s * (L / 2 - 1.0), 0.6, L / 2 - 1.0, 0, [0.6, 1.2, 0.6]], C('#3f6b2c'));
  },
  sanistation(o) {
    const L = o.L - 1, D = Math.min(5, o.D - 4), h = Math.min(3.6, o.H - 0.5), z0 = -o.D / 2 + 0.4 + D / 2, ft = z0 + D / 2;
    o.b('plaster').box(0, h / 2, z0, L, h, D, C('#f4f3ef'));
    o.b('paint').box(0, h - 0.8, ft + 0.03, L, 0.45, 0.06, C('#d32f2f'), { faces: 's' });
    flatRoof(o, 0, z0, L, D, h, C('#6b7079'));
    sign(o, 'redcross', -L / 4, 1.9, ft + 0.04, 1.4, 1.4);
    o.b('glass').box(L / 6, 1.5, ft + 0.02, L / 2.6, 1.4, 0.04, C('#ffffff'), { faces: 's' });
    const cz = (ft + o.D / 2) / 2;
    o.b('paint').box(0, 3.1, cz, L, 0.2, o.D / 2 - ft - 0.1, C('#e7e4de'));
    for (const x of [-L / 2 + 0.25, L / 2 - 0.25]) o.b('metal').cyl(x, o.D / 2 - 0.3, 0, 3.1, 0.1, 8, STEEL);
    o.inst('van', [L / 8, 0, cz, 0, 1], C('#f7f6f2'));
    o.b('paint').box(L / 8, 1.35, cz + 0.96, 4.6, 0.22, 0.02, C('#f2c12e'), { faces: 's' });
    o.b('lamp').box(L / 8 + 1.6, 2.55, cz, 0.45, 0.14, 1.0, C('#3f7fff'));
  },
  fanshop(o) {
    const L = o.L - 1.2, D = o.D - 2.2, h = Math.min(5.6, o.H - 0.6), z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2;
    o.b('plaster').box(0, h / 2, z0, L, h, D, C('#ece8df'));
    o.b('paint').box(0, h - 0.8, z0, L + 0.2, 1.6, D + 0.2, CLUB);
    flatRoof(o, 0, z0, L + 0.2, D + 0.2, h, C('#5b6068'), 0);
    sign(o, 'fanshop', 0, h - 0.8, ft + 0.12, Math.min(6.5, L * 0.8), 1.2);
    for (const x of [-L / 2 + L * 0.22, L / 2 - L * 0.22]) o.b('atlas').panel(x, 1.65, ft + 0.03, L * 0.32, 2.5, C('#ffffff'), atlasRect('shopwindow'));
    glassDoor(o, 0, ft, 1.8, 2.5);
    o.b('paint').box(0, 3.1, ft + 0.6, L - 0.6, 0.1, 1.2, DARK);
    for (const s of [-1, 1]) { const x = s * (L / 2 - 0.3); o.b('metal').cyl(x, ft + 0.9, 0, Math.min(5, o.H - 0.4), 0.05, 6, STEEL); o.b('fabric').box(x - s * 0.45, 3.6, ft + 0.9, 0.8, 2.0, 0.03, CLUB); o.b('atlas').panel(x - s * 0.45, 3.7, ft + 0.93, 0.6, 0.6, C('#ffffff'), atlasRect('crest')); }
    windows(o, 'e', 0, z0, D - 1.5, 2.1, 1, 1.3, 1.2, 1.0, L);
  },
  megastore(o) {
    const L = o.L - 1.2, D = o.D - 2.4, h = o.H - 1.4, z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2;
    o.b('glass').box(0, h / 2, z0, L, h, D, C('#ffffff'), { faces: 'snew' });
    for (let y = 4.2; y < h - 0.5; y += 4.2) o.b('concrete').box(0, y, z0, L + 0.3, 0.45, D + 0.3, C('#e7e4de'));
    o.b('paint').box(-L / 2 + 2.2, h / 2, ft + 0.15, 4.4, h, 0.3, CLUB);
    o.b('paint').box(0, h + 0.55, z0, L + 0.4, 1.1, D + 0.4, C('#15171c'));
    sign(o, 'megastore', 2, h + 0.55, ft + 0.23, Math.min(13, L * 0.7), 0.9);
    o.b('atlas').panel(-L / 2 + 2.2, h - 2.4, ft + 0.32, 3.4, 3.4, C('#ffffff'), atlasRect('crest'));
    const nw = Math.max(1, Math.floor((L - 9) / 4)); for (let i = 0; i < nw; i++) o.b('atlas').panel(-L / 2 + 6.5 + i * 4, 1.6, ft + 0.03, 3.6, 2.6, C('#ffffff'), atlasRect('shopwindow'));
    glassDoor(o, L / 2 - 2.6, ft, 3, 2.8);
    o.b('neon').box(0, 4.2, ft + 0.24, L, 0.12, 0.05, CLUB);
  },
  vereinsheim(o) {
    // red-brick clubhouse, steep tiled roof with dormers, terrace with beer tables + umbrella, flag, trophy window
    const L = o.L - 1.4, D = Math.min(5.2, o.D - 3.6), h = 2.9, z0 = -o.D / 2 + 0.5 + D / 2, ft = z0 + D / 2, ridge = Math.min(o.H - 0.9, h + 2.7), brick = C('#a85a40');
    o.b('brick').box(0, h / 2, z0, L, h, D, brick);
    o.b('concrete').box(0, 0.22, z0, L + 0.2, 0.44, D + 0.2, C('#8f8b84'));
    o.b('corrugated').gable(0, z0, L, D, h, ridge, shade(ROOFTILE, 0.9), 0.4);
    o.b('brick').gableEnds(0, z0, L, D, h, ridge, brick);
    for (const x of [-L / 4, L / 4]) { const dz = z0 + D / 4 + 0.25; o.b('plaster').box(x, h + 0.85, dz, 1.4, 1.2, 1.3, C('#efe8da')); o.b('corrugated').gable(x, dz, 1.4, 1.3, h + 1.45, h + 2.0, ROOFTILE, 0.15); o.b('atlas').panel(x, h + 0.8, dz + 0.67, 0.85, 0.75, C('#ffffff'), atlasRect('window')); }
    windows(o, 's', -L / 4, z0, L / 2 - 1, 0.95, 1, 1.3, 1.1, 0.9, D);
    o.b('atlas').panel(L * 0.3, 1.55, ft + 0.03, 2.2, 1.2, C('#ffffff'), atlasRect('trophies'));
    door(o, L * 0.06, ft, 1.1, 2.2, C('#5a3a28'));
    sign(o, 'vereinsheim', 0, h - 0.15, ft + 0.05, Math.min(5.5, L * 0.55), 0.95);
    o.b('brick').box(-L / 2 + 1.2, (ridge + 0.6 + h) / 2, z0 - 0.9, 0.6, ridge + 0.6 - h, 0.6, brick);
    // terrace: paving + beer tables + umbrella, hedge, flag
    const tz0 = ft + 0.3, tz1 = o.D / 2 - 0.2, tz = (tz0 + tz1) / 2;
    o.b('stone').box(0, 0.05, tz, L, 0.1, tz1 - tz0, C('#ffffff'));
    const n = Math.max(1, Math.floor((L - 2) / 3.2));
    for (let i = 0; i < n; i++) { const x = -L / 2 + 1.8 + i * 3.2; for (const [p, y] of beerSet(o, x, tz - 0.2, 0, 2.0)) o.seat(p, y, { kind: 'bench' }); if (i % 2 === 0) o.inst('umbrella', [x + 1.5, 0, tz - 0.2, 0, 0.95], C('#f4f3ef')); }
    for (let x = -L / 2 + 0.5; x <= L / 2 - 0.4; x += 1.0) o.inst('shrub', [x, 0, tz1 - 0.15, 0, [0.55, 0.8, 0.3]], C('#4a7230'));
    o.b('metal').cyl(L / 2 + 0.3, tz1 - 0.6, 0, Math.min(o.H - 0.2, 6.2), 0.06, 6, C('#e7e9ec'));
    o.b('fabric').box(L / 2 + 0.3 - 0.7, Math.min(o.H - 0.2, 6.2) - 0.6, tz1 - 0.6, 1.3, 0.85, 0.03, CLUB);
  },
  tvstudio(o) {
    const L = o.L - 1.6, D = Math.min(5, o.D - 4), h = Math.min(4.6, o.H - 2.2), z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2;
    o.b('glass').box(0, h / 2, z0, L, h, D, C('#ffffff'), { faces: 'snew' });
    o.b('paint').box(0, h + 0.3, z0, L + 0.4, 0.6, D + 0.4, C('#15171c'));
    sign(o, 'tv', -L / 4, h + 0.3, ft + 0.21, 4, 0.5); sign(o, 'studio', L / 4, h + 0.3, ft + 0.21, 4, 0.5);
    o.b('paint').box(0, 0.9, z0, 4, 0.9, 1.2, C('#e9e6df')); o.b('neon').box(0, 2.4, z0 - D / 2 + 0.4, L - 2, 3, 0.1, C('#ff5252'));
    for (const x of [-L / 3, L / 3]) { o.b('metal').cyl(x, z0 - 1, h + 0.6, h + 1.2, 0.08, 6, STEEL); o.b('paint').push(R(x, h + 1.5, z0 - 1, 0.6).multiply(new THREE.Matrix4().makeRotationX(-0.9))).cyl(0, 0, 0, 0.25, [0.8, 0.15], 14, C('#eceff1')).pop(); }
    o.b('metal').cyl(0, z0 - D / 2 + 0.8, h + 0.6, o.H - 0.2, 0.06, 6, C('#c3c7cc'));
    const tz = (ft + o.D / 2) / 2, tl = Math.min(9, L - 2);
    o.b('paint').box(0.6, 1.75, tz, tl, 2.9, 2.4, C('#eceff1')); o.b('paint').box(0.6 - tl / 2 - 0.85, 1.5, tz, 1.6, 2.4, 2.3, C('#2f3552'));
    for (const x of [-tl / 2 + 0.6, -tl / 2 + 2.4, tl / 2 - 1.2]) o.b('paint').box(x + 0.6, 0.42, tz, 0.84, 0.84, 2.5, C('#15171b'));
    o.b('paint').box(0.6, 2.2, tz + 1.21, tl * 0.6, 0.5, 0.02, CLUB, { faces: 's' });
  },
  parkhaus(o) {
    const L = o.L - 0.6, D = o.D - 0.6, lh = 3.1, levels = Math.max(2, Math.floor((o.H - 1.4) / lh)), conc = C('#cfcbc3');
    for (let l = 0; l <= levels; l++) {
      const y = l * lh;
      o.b('concrete').box(0, y + 0.15, 0, L, 0.3, D, shade(conc, l === levels ? 1 : 0.92));
      if (l > 0) for (const [px, pz, sx, sz] of [[0, D / 2, L, 0.22], [0, -D / 2, L, 0.22], [L / 2, 0, 0.22, D], [-L / 2, 0, 0.22, D]]) o.b('concrete').box(px, y + 0.75, pz, sx, 0.9, sz, conc);
      if (l < levels) for (let x = -L / 2 + 0.6; x <= L / 2 - 0.5; x += (L - 1.2) / 3) for (const z of [-D / 2 + 5.2, D / 2 - 5.2]) o.b('concrete').box(x, y + lh / 2 + 0.15, z, 0.45, lh - 0.3, 0.45, shade(conc, 0.85));
      if (l > 0) for (const zr of [-D / 2 + 2.6, D / 2 - 2.6]) for (let x = -L / 2 + 1.6; x < L / 2 - 6.5; x += 2.55) {
        if (hash01(o.seed, l, Math.round(x * 10), Math.round(zr)) > 0.62) continue;
        o.inst(hash01(l, x, zr) < 0.2 ? 'carSmall' : 'car', [x, y + 0.3, zr, Math.PI / 2 * (zr < 0 ? 1 : -1), 1], C(['#e9e9e7', '#1b1c1f', '#9aa0a6', '#20407a', '#5c6268', '#8f1d1d'][Math.floor(hash01(l, x, zr, 1) * 6)]));
      }
      if (l > 0) o.b('marking').box(-2, y + 0.31, 0, L - 7, 0.01, 0.12, C('#f2f2ee'), { faces: 't' });
    }
    const top = levels * lh;
    o.b('concrete').box(L / 2 - 3, top / 2 + 0.2, 0, 5.4, top + 0.4, 6, C('#bdb9b1'));
    o.b('paint').box(-L / 2 + 1.8, Math.min(o.H - 0.2, top + 2.6) / 2, D / 2 - 1.8, 3.4, Math.min(o.H - 0.2, top + 2.6), 3.4, CLUB);
    sign(o, 'parkhaus', -L / 2 + 1.8, Math.min(o.H - 0.2, top + 2.6) - 1.4, D / 2 - 0.08, 2.2, 2.2);
    o.b('glass').box(-L / 2 + 1.8, top / 2, D / 2 - 0.09, 0.9, top - 2, 0.04, C('#ffffff'), { faces: 's' });
    o.b('paint').box(0, 1.5, D / 2 + 0.03, 5, 0.35, 0.06, C('#f2c12e'));
    for (let x = -L / 2 + 3; x < L / 2 - 1; x += 5) o.b('lamp').box(x, top + 1.25, D / 2 - 0.12, 0.5, 0.08, 0.05, C('#ffffff'), { faces: 's' });
  },
  museum(o) {
    const L = o.L - 2, D = o.D - 4.5, h = o.H - 1.5, z0 = -o.D / 2 + 0.6 + D / 2, ft = z0 + D / 2, ew = Math.min(10, L * 0.55);
    o.b('brick').box(0, h / 2, z0, L, h, D, C('#8f5a40'));
    for (let x = -L / 2 + 1.2; x < L / 2 - 0.6; x += 2.4) o.b('concrete').box(x, h / 2, ft + 0.1, 0.4, h, 0.2, C('#d8d2c6'));
    flatRoof(o, 0, z0, L, D, h, C('#6b7079'), 0.5);
    o.b('glass').box(0, 2.6, ft + 1.6, ew, 5.2, 3.0, C('#ffffff'), { faces: 'snewt' });
    o.b('metal').box(0, 5.3, ft + 1.6, ew + 0.3, 0.22, 3.3, DARK);
    sign(o, 'museum', 0, h - 1.2, ft + 0.22, Math.min(10, L * 0.8), 1.0);
    glassDoor(o, 0, ft + 3.1, 2.2, 2.6);
    for (const x of [-L / 2 + 1.0, L / 2 - 1.0]) { o.b('fabric').box(x, h * 0.55, ft + 0.35, 1.3, h * 0.6, 0.04, CLUB); o.b('atlas').panel(x, h * 0.62, ft + 0.38, 1.1, 1.1, C('#ffffff'), atlasRect('crest')); }
  },
};

// ------------------------------------------------------------------ stalls
export function buildStall(o, def) { (S[def.id] || S.generic)(o, def); }
const S = {
  kaffeestand(o) { // Opa's thermos: folding table, thermos jugs, cups, garden chair, parasol
    o.b('wood').box(0, 0.75, 0.45, 1.4, 0.05, 0.7, C('#c9a77c'));
    for (const [x, z] of [[-0.62, 0.15], [0.62, 0.15], [-0.62, 0.75], [0.62, 0.75]]) o.b('metal').box(x, 0.37, z, 0.04, 0.74, 0.04, STEEL);
    for (const x of [-0.35, 0.0]) { o.b('metal').cyl(x, 0.45, 0.78, 1.12, 0.085, 8, x < 0 ? C('#2f5a3a') : CLUB); o.b('metal').cyl(x, 0.45, 1.12, 1.19, 0.045, 8, DARK); }
    for (let i = 0; i < 4; i++) o.b('paint').cyl(0.3 + i * 0.1, 0.55, 0.78, 0.86, 0.032, 6, WHITE);
    o.inst('chairFold', [-0.3, 0, -0.55, 0, 1], C('#a37a52'));
    o.inst('umbrella', [0.35, 0, -0.25, 0, 0.75], C('#2f6b4f'));
    o.b('paint').box(0, 0.4, 0.81, 1.2, 0.45, 0.02, C('#efe4cf'), { faces: 's' });
  },
  grill(o) {
    const k = C('#1c1d20'), gx = -0.6;
    o.b('metal').blob(V(gx, 0.95, 0), 0.45, 0.3, 0.45, k, 1, (m) => (m.y > 0 ? shade(k, 1.4) : k));
    o.b('metal').box(gx, 0.95, 0, 0.8, 0.03, 0.8, C('#3f454c'));
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; o.b('metal').tube(V(gx + Math.cos(a) * 0.28, 0.72, Math.sin(a) * 0.28), V(gx + Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42), 0.025, 4, k); }
    for (let i = 0; i < 5; i++) o.b('paint').box(gx - 0.24 + i * 0.12, 0.99, 0.05, 0.05, 0.05, 0.36, C('#9a4a2a'));
    o.b('wood').box(0.75, 0.75, 0, 1.0, 0.05, 0.6, C('#c9a77c')); for (const [x, z] of [[0.32, -0.25], [1.18, -0.25], [0.32, 0.25], [1.18, 0.25]]) o.b('metal').box(x, 0.37, z, 0.04, 0.74, 0.04, STEEL);
    o.b('paint').cyl(0.6, 0, 0.78, 0.95, 0.055, 6, C('#f2c12e')); o.b('paint').cyl(0.78, 0, 0.78, 0.95, 0.055, 6, C('#c62828'));
    steam(o, gx, 1.15, 0, o.H - 0.1, 0.6);
  },
  brezel(o) {
    const w = C('#9b7550'), L = Math.min(2.4, o.L - 0.5), D = 1.8, z0 = -0.35, h = 2.3;
    o.b('wood').box(0, h / 2, z0, L, h, D, w);
    o.b('paint').box(0, 1.55, z0 + D / 2 + 0.01, L - 0.5, 0.85, 0.04, C('#2a2116'), { faces: 's' });
    o.b('wood').box(0, 1.05, z0 + D / 2 + 0.2, L - 0.2, 0.06, 0.4, C('#c9a77c'));
    o.b('corrugated').gable(0, z0, L, D, h, h + 0.7, C('#6b3a2a'), 0.15);
    o.b('wood').gableEnds(0, z0, L, D, h, h + 0.7, w);
    sign(o, 'brezel', 0, h - 0.18, z0 + D / 2 + 0.03, 1.6, 0.4);
    o.b('paint').push(R(0, h + 1.05, z0)).blob(V(0, 0, 0), 0.34, 0.26, 0.07, C('#8a5a2b'), 1).pop();
    for (let i = 0; i < 6; i++) o.b('paint').blob(V(-0.8 + i * 0.32, 1.13, z0 + D / 2 + 0.22), 0.11, 0.045, 0.09, C('#9a5f2b'), 0);
  },
  bierwagen(o) {
    const L = Math.min(4.8, o.L - 1.4), D = 2.1, h = 2.4, z0 = -o.D / 2 + 0.25 + D / 2, ft = z0 + D / 2, body = C('#f1efe9'), green = C('#1f5d3a'), x0 = -0.4;
    o.b('paint').box(x0, 0.7 + h / 2, z0, L, h, D, body);
    o.b('paint').box(x0, 0.7 + h * 0.2, ft + 0.02, L, h * 0.4, 0.04, green, { faces: 's' });
    o.b('paint').box(x0, 0.7 + h * 0.66, ft + 0.01, L - 0.5, h * 0.5, 0.02, C('#1d1f22'), { faces: 's' });
    o.b('paint').push(R(x0, 0.7 + h, ft)).quad(V(-L / 2 + 0.25, 0, 0), V(L / 2 - 0.25, 0, 0), V(L / 2 - 0.25, 0.5, 0.75), V(-L / 2 + 0.25, 0.5, 0.75), V(0, -1, 1), green).pop();
    o.b('paint').box(x0, 0.7 + h + 0.07, z0, L + 0.15, 0.14, D + 0.15, C('#d8d5cf'));
    o.b('metal').box(x0, 1.8, ft + 0.2, L - 0.6, 0.06, 0.4, C('#c9ccd0'));
    for (let x = -1.5; x <= 1.5; x += 1) { o.b('metal').cyl(x0 + x, ft + 0.12, 1.83, 2.15, 0.03, 6, C('#d0d3d6')); o.b('paint').box(x0 + x, 2.18, ft + 0.12, 0.06, 0.1, 0.06, C('#e2b22e')); }
    sign(o, 'bier', x0, 0.7 + h * 0.2, ft + 0.05, 2.0, 0.6);
    for (const x of [-1.0, 1.0]) o.b('paint').push(R(x0 + x, 0.4, z0, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))).cyl(0, 0, -D / 2 - 0.1, D / 2 + 0.1, 0.4, 10, C('#16171a')).pop();
    o.b('metal').beam(V(x0 + L / 2, 0.55, z0), V(x0 + L / 2 + 0.9, 0.35, z0), 0.1, 0.1, DARK);
    standTable(o, o.L / 2 - 0.5, o.D / 2 - 0.5);
  },
  eiswagen(o) {
    const L = 2.1, D = Math.min(5.4, o.D - 0.4), body = C('#f6dfe7'), mint = C('#bfe6d8'), x0 = -0.3;
    o.b('paint').box(x0, 1.4, 0, L, 2.0, D, body);
    o.b('paint').box(x0, 0.6, 0, L + 0.02, 0.45, D, mint, { faces: 'ew' });
    o.b('paint').box(x0, 2.45, -0.2, L - 0.1, 0.1, D - 0.6, WHITE);
    o.b('paint').box(x0 + L / 2 + 0.01, 1.7, 0.4, 0.02, 0.85, 2.4, C('#1d1f22'), { faces: 'e' });
    o.b('paint').push(R(x0 + L / 2, 2.2, 0.4)).quad(V(0, 0, -1.3), V(0, 0, 1.3), V(0.55, 0.3, 1.3), V(0.55, 0.3, -1.3), V(1, -1, 0), C('#f3b6c8')).pop();
    o.b('glass').box(x0, 1.85, D / 2 + 0.01, L - 0.3, 0.75, 0.02, C('#ffffff'), { faces: 's' });
    sign(o, 'eis', x0 + L / 2 + 0.03, 1.15, -1.5, 1.3, 0.65, V(1, 0, 0));
    o.b('paint').cyl(x0, -1.5, 2.5, 3.4, [0.05, 0.34], 10, C('#d9a35b')); o.b('paint').blob(V(x0, 3.55, -1.5), 0.38, 0.34, 0.38, C('#f3b6c8'), 1);
    for (const z of [-D / 2 + 0.9, D / 2 - 0.9]) for (const x of [x0 - L / 2 - 0.02, x0 + L / 2 + 0.02]) o.b('paint').push(R(x, 0.36, z, Math.PI / 2).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))).cyl(0, 0, -0.11, 0.11, 0.36, 10, C('#16171a')).pop();
  },
  bratwurstbude(o) {
    // timber hut with striped awning, serving hatch, menu board, chimney with steam, standing tables
    const L = o.L - 1.0, D = Math.min(2.9, o.D - 3), h = 2.45, z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2, wood = C('#8a6644');
    o.b('wood').box(0, h / 2, z0, L, h, D, wood);
    o.b('wood').box(0, 0.5, ft + 0.02, L, 1.0, 0.05, shade(wood, 0.8), { faces: 's' });
    o.b('paint').box(0, 1.65, ft + 0.01, L - 1.0, 1.0, 0.03, C('#2a2116'), { faces: 's' });
    o.b('metal').box(0, 1.5, ft - 0.6, L - 1.4, 0.22, 0.6, C('#c9ccd0'));
    counter(o, 0, ft + 0.26, L - 0.8, 1.1);
    awning(o, -L / 2 + 0.15, L / 2 - 0.15, ft + 0.05, h - 0.05, 1.1);
    o.b('corrugated').quad(V(-L / 2 - 0.2, h + 0.45, z0 - D / 2 - 0.2), V(L / 2 + 0.2, h + 0.45, z0 - D / 2 - 0.2), V(L / 2 + 0.2, h, ft + 0.08), V(-L / 2 - 0.2, h, ft + 0.08), V(0, 1, 0.2), C('#5a6068'));
    for (const s of [-1, 1]) o.b('wood').tri(V(s * L / 2, h, ft), V(s * L / 2, h + 0.45, z0 - D / 2), V(s * L / 2, h, z0 - D / 2), V(s, 0, 0), wood);
    sign(o, 'bratwurst', 0, h - 0.4, ft + 0.85, 2.8, 0.5, V(0, 0.4, 1));
    o.b('atlas').panel(L / 2 - 0.75, 1.65, ft + 0.05, 1.0, 0.6, C('#ffffff'), atlasRect('menu'));
    const cx = L / 2 - 0.9, cz = z0 - 0.4, top = Math.min(o.H - 0.9, h + 1.3);
    o.b('metal').cyl(cx, cz, h + 0.2, top, 0.14, 8, C('#3f454c'));
    o.b('metal').cyl(cx, cz, top, top + 0.15, [0.24, 0.16], 8, C('#3f454c'));
    steam(o, cx, top + 0.2, cz, o.H - 0.05, 1);
    for (const x of [-L / 3, L / 3]) standTable(o, x, o.D / 2 - 0.5);
    o.b('metal').cyl(-L / 2 + 0.4, o.D / 2 - 0.4, 0, 0.85, 0.22, 8, C('#2f5a3a'));
  },
  currywurst(o) {
    const L = o.L - 1.4, D = Math.min(3.4, o.D - 2.8), h = Math.min(3.0, o.H - 1.2), z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2;
    o.b('glass').box(0, h / 2, z0, L, h, D, C('#ffffff'), { faces: 'snew' });
    for (let x = -L / 2; x <= L / 2 + 0.01; x += L / 4) o.b('metal').box(x, h / 2, ft, 0.12, h, 0.12, DARK);
    o.b('paint').box(0, h + 0.35, z0, L + 0.5, 0.7, D + 0.5, C('#d9853a'));
    sign(o, 'currywurst', 0, h + 0.35, ft + 0.27, Math.min(5.5, L * 0.7), 0.55);
    awning(o, -L / 2, L / 2, ft + 0.25, h, 1.1, C('#d9853a'), C('#f4f3ef'));
    counter(o, 0, ft + 0.3, L - 0.8);
    for (const x of [-L / 3, 0, L / 3]) standTable(o, x, o.D / 2 - 0.5);
    o.b('metal').cyl(L / 2 - 1.2, z0 - 0.6, h + 0.7, h + 1.0, 0.2, 8, DARK); steam(o, L / 2 - 1.2, h + 1.05, z0 - 0.6, o.H - 0.05, 0.7);
  },
  biergarten(o) {
    const L = o.L - 0.6, D = o.D - 0.6;
    o.b('gravel').box(0, 0.03, 0, L, 0.06, D, C('#ffffff'), { faces: 't' });
    const hz = -D / 2 + 1.4, hl = Math.min(6, L * 0.5);
    o.b('wood').box(0, 1.35, hz, hl, 2.7, 2.4, C('#8a6644'));
    o.b('corrugated').gable(0, hz, hl, 2.4, 2.7, Math.min(o.H - 0.3, 3.7), C('#6b3a2a'), 0.25); o.b('wood').gableEnds(0, hz, hl, 2.4, 2.7, Math.min(o.H - 0.3, 3.7), C('#8a6644'));
    o.b('paint').box(0, 1.6, hz + 1.21, hl - 1, 0.9, 0.03, C('#2a2116'), { faces: 's' }); counter(o, 0, hz + 1.45, hl - 0.6, 1.05);
    sign(o, 'biergarten', 0, 2.45, hz + 1.22, Math.min(3.6, hl - 1), 0.55);
    const cols = Math.max(2, Math.floor(L / 4)), rows = Math.max(1, Math.floor((D - 3.2) / 2.7));
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = -L / 2 + (i + 0.5) * (L / cols), z = hz + 2.4 + j * 2.7;
      for (const [p, y] of beerSet(o, x, z, 0, 2.1)) o.seat(p, y, { kind: 'bench' });
      if ((i + j) % 2 === 0) o.inst('umbrella', [x, 0, z, 0, 1.0], C('#f4f3ef'));
    }
    for (const z of [hz + 1.5, D / 2 - 0.4]) bulbString(o, V(-L / 2 + 0.3, 3.3, z), V(L / 2 - 0.3, 3.3, z), Math.round(L / 0.8));
    for (const x of [-L / 2 + 0.3, L / 2 - 0.3]) for (const z of [hz + 1.5, D / 2 - 0.4]) o.b('metal').cyl(x, z, 0, 3.4, 0.05, 6, DARK);
  },
  craftbeer(o) {
    const L = o.L - 1.4, D = Math.min(4.0, o.D - 2.2), h = Math.min(4.4, o.H - 0.8), z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2, brick = C('#6e3b2e');
    o.b('brick').box(0, h / 2, z0, L, h, D, brick);
    const nw = Math.max(1, Math.floor(L / 3)); for (let i = 0; i < nw; i++) { const x = -L / 2 + (i + 0.5) * L / nw; o.b('glass').box(x, 2.1, ft + 0.02, L / nw - 0.8, 2.5, 0.04, C('#ffffff'), { faces: 's' }); for (let k = -1; k <= 1; k++) o.b('metal').box(x + k * (L / nw - 0.8) / 3, 2.1, ft + 0.05, 0.05, 2.5, 0.05, C('#15171b')); o.b('metal').box(x, 2.1, ft + 0.05, L / nw - 0.8, 0.05, 0.05, C('#15171b')); }
    flatRoof(o, 0, z0, L, D, h, C('#3a3e45'), 0.4, C('#5a3328'));
    sign(o, 'craftbeer', 0, h - 0.5, ft + 0.04, Math.min(5, L * 0.7), 0.75);
    o.b('neon').box(0, h - 0.95, ft + 0.06, Math.min(5, L * 0.7), 0.05, 0.04, C('#e2b22e'));
    for (const x of [-L / 3, 0, L / 3]) { const zb = o.D / 2 - 0.6; o.b('wood').cyl(x, zb, 0, 1.05, [0.36, 0.4], 10, C('#7a5534')); for (const y of [0.24, 0.8]) o.b('metal').cyl(x, zb, y, y + 0.05, 0.41, 10, DARK); }
    o.b('metal').cyl(L / 2 - 1.0, z0 - 0.8, h, Math.min(o.H - 0.1, h + 1.4), 0.2, 8, C('#c9ccd0'));
  },
  gastromeile(o) {
    const L = o.L - 0.6, D = Math.min(3.4, o.D - 2.6), h = 2.9, z0 = -o.D / 2 + 0.3 + D / 2, ft = z0 + D / 2, n = Math.max(2, Math.round(L / 4)), w = L / n;
    const kinds = [['bratwurst', CLUB], ['currywurst', C('#d9853a')], ['bier', C('#1f5d3a')], ['kaffee', C('#5a3a28')], ['brezel', C('#8a5a2b')]];
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + (i + 0.5) * w, [nm, col] = kinds[i % kinds.length];
      o.b('plaster').box(x, h / 2, z0, w - 0.25, h, D, mix(col, '#ffffff', 0.75));
      o.b('paint').box(x, 1.7, ft + 0.01, w - 1.1, 1.0, 0.03, C('#1d1f22'), { faces: 's' });
      counter(o, x, ft + 0.26, w - 0.9);
      awning(o, x - w / 2 + 0.2, x + w / 2 - 0.2, ft + 0.05, h - 0.2, 1.0, col, C('#f4f3ef'));
      sign(o, nm, x, h + 0.45, ft + 0.12, Math.min(w - 0.6, nm.length > 6 ? 3.4 : 2.2), 0.55);
    }
    o.b('paint').box(0, h + 0.45, z0, L, 0.9, D + 0.2, C('#2b2f35'));
    o.b('neon').box(0, h + 0.92, ft + 0.1, L, 0.07, 0.05, C('#ffcf70'));
    for (let x = -L / 2 + 2; x < L / 2 - 1; x += 4.5) standTable(o, x, o.D / 2 - 0.45);
    steam(o, -L / 2 + w / 2, h + 1.0, z0 - 0.6, o.H - 0.05, 0.8);
  },
  fantisch(o) {
    o.b('wood').box(0, 0.75, 0.35, 1.6, 0.05, 0.75, C('#c9a77c'));
    for (const [x, z] of [[-0.72, 0.05], [0.72, 0.05], [-0.72, 0.65], [0.72, 0.65]]) o.b('metal').box(x, 0.37, z, 0.04, 0.74, 0.04, STEEL);
    for (let i = 0; i < 6; i++) { const x = -0.62 + i * 0.25; o.b('fabric').box(x, 0.8, 0.35, 0.18, 0.06, 0.6, i % 2 ? CLUB : WHITE); }
    o.b('metal').box(0, 1.55, -0.2, 1.6, 0.04, 0.04, STEEL); for (const x of [-0.78, 0.78]) o.b('metal').box(x, 0.78, -0.2, 0.04, 1.55, 0.04, STEEL);
    for (let i = 0; i < 4; i++) o.b('fabric').box(-0.55 + i * 0.36, 1.12, -0.2, 0.16, 0.85, 0.02, i % 2 ? CLUB : WHITE);
    o.inst('chairFold', [0.35, 0, -0.85, Math.PI, 1], C('#a37a52'));
    o.inst('umbrella', [-0.45, 0, -0.5, 0, 0.7], CLUB);
  },
  generic(o) { awning(o, -o.L / 2 + 0.5, o.L / 2 - 0.5, 0, 2.4, 1.2); },
};

// ------------------------------------------------------------------ booth (Dixi) + tent (Sanitäter)
export function buildBooth(o) {
  const blue = C('#2a6fd0');
  for (const x of [-0.7, 0.7]) {
    o.b('paint').box(x, 1.15, 0, 1.2, 2.3, 1.2, blue);
    o.b('paint').box(x, 2.36, 0, 1.25, 0.12, 1.25, WHITE);
    o.b('paint').box(x, 1.05, 0.61, 0.95, 2.0, 0.03, shade(blue, 0.85), { faces: 's' });
    o.b('paint').box(x + 0.3, 1.1, 0.63, 0.12, 0.06, 0.03, C('#c62828'), { faces: 's' });
    o.b('paint').box(x, 2.0, 0.63, 0.5, 0.18, 0.02, WHITE, { faces: 's' });
  }
  o.b('concrete').box(0, 0.04, 0.2, 3.0, 0.08, 1.8, C('#a9a59d'));
}
export function buildTent(o) {
  // white peaked first-aid tent with red cross panels, open front, cot + supplies inside
  const s = Math.min(o.L, o.D) - 1.6, h = 2.2, peak = 3.6, w = C('#f6f6f3');
  const c = [[-s / 2, -s / 2], [s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2]];
  for (let i = 0; i < 4; i++) { const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4]; o.b('fabric').tri(V(ax, h, az), V(bx, h, bz), V(0, peak, 0), V((ax + bx) / 2, 1, (az + bz) / 2), w); }
  for (const [x, z, sx, sz, f] of [[0, -s / 2, s, 0.02, 'n'], [s / 2, 0, 0.02, s, 'e'], [-s / 2, 0, 0.02, s, 'w']]) o.b('fabric').box(x, h / 2, z, sx, h, sz, shade(w, 0.94), { faces: f + 'snew'.replace(f, '') });
  for (const [x, z] of c) o.b('metal').cyl(x, z, 0, h, 0.04, 5, C('#c3c7cc'));
  sign(o, 'redcross', 0, (h + peak) / 2 - 0.2, s / 4 + 0.05, 1.1, 1.1, V(0, 0.9, 1));
  sign(o, 'redcross', s / 2 + 0.03, h / 2 + 0.3, 0, 1.0, 1.0, V(1, 0, 0));
  o.b('paint').box(0, 0.32, -s / 2 + 0.8, 2.0, 0.08, 0.8, C('#2f6fb3')); for (const x of [-0.9, 0.9]) o.b('metal').box(x, 0.16, -s / 2 + 0.8, 0.05, 0.32, 0.7, STEEL);
  o.b('paint').box(-s / 2 + 0.6, 0.45, 0, 0.6, 0.9, 1.0, C('#d32f2f'));
  o.b('paint').box(0, 0.03, 0, s, 0.06, s, C('#9aa3ab'), { faces: 't' });
}

// ------------------------------------------------------------------ transit
export function buildTransit(o, def) { (TR[def.id] || TR.generic)(o, def); }
const TR = {
  fahrrad(o) {
    const L = o.L - 0.6;
    o.b('stone').box(0, 0.03, 0, L, 0.06, Math.min(3, o.D - 0.2), C('#ffffff'), { faces: 't' });
    let k = 0;
    for (let x = -L / 2 + 0.5; x < L / 2 - 0.3; x += 0.8) {
      o.b('metal').tube(V(x, 0, -0.35), V(x, 0.8, -0.35), 0.03, 5, STEEL); o.b('metal').tube(V(x, 0.8, -0.35), V(x, 0.8, 0.35), 0.03, 5, STEEL); o.b('metal').tube(V(x, 0, 0.35), V(x, 0.8, 0.35), 0.03, 5, STEEL);
      if (hash01(o.seed, k++) < 0.8) o.inst('bike', [x + 0.2, 0, 0, Math.PI / 2 + (hash01(k, 2) - 0.5) * 0.15, 1], C(['#2f5a9a', '#c62828', '#2b2f36', '#e9e9e7', '#2e7d32', '#f2c12e'][k % 6]));
    }
  },
  bushalte(o) {
    const L = Math.min(4.6, o.L - 1.4), d = 1.4, h = 2.6, z0 = -o.D / 2 + 0.3 + d / 2 + 0.2;
    o.b('concrete').box(0, 0.08, 0, o.L - 0.2, 0.16, o.D - 0.2, C('#c8c4bb'));
    o.b('glassT').box(0, h / 2 + 0.1, z0 - d / 2, L, h - 0.2, 0.03, C('#dce8ee'), { faces: 'sn' });
    for (const x of [-L / 2, L / 2]) o.b('glassT').box(x, h / 2 + 0.1, z0, 0.03, h - 0.2, d, C('#dce8ee'), { faces: 'ew' });
    for (const x of [-L / 2, L / 2]) for (const z of [z0 - d / 2, z0 + d / 2]) o.b('metal').cyl(x, z, 0.16, h, 0.05, 6, DARK);
    o.b('paint').box(0, h + 0.08, z0, L + 0.3, 0.16, d + 0.4, C('#3f454c'));
    o.b('wood').box(0, 0.55, z0 - 0.4, L - 1.2, 0.06, 0.38, C('#8a5a3a'));
    o.b('atlas').panel(L / 2 - 0.7, 1.4, z0 - d / 2 + 0.03, 0.8, 1.2, C('#ffffff'), atlasRect('timetable'));
    o.b('atlas').panel(-L / 2 + 1.0, 1.5, z0 - d / 2 + 0.03, 1.0, 1.5, C('#ffffff'), atlasRect('poster'));
    o.b('metal').cyl(o.L / 2 - 0.4, z0 + 0.4, 0.16, 3.0, 0.05, 6, STEEL); sign(o, 'bus', o.L / 2 - 0.4, 2.85, z0 + 0.46, 0.55, 0.55);
    o.b('marking').box(0, 0.17, o.D / 2 - 0.3, o.L - 0.6, 0.01, 0.14, C('#f2c12e'), { faces: 't' });
    o.b('lamp').box(0, h - 0.05, z0, L - 0.6, 0.04, 0.2, WHITE, { faces: 'b', bottom: true });
  },
  tram(o) {
    const L = o.L, D = o.D, pw = 2.4, pz = D / 2 - 0.2 - pw / 2, tz = pz - pw / 2 - 1.55, ch = Math.min(o.H - 0.15, 4.3);
    o.b('concrete').box(0, 0.15, pz, L - 0.4, 0.3, pw, C('#c8c4bb'));
    o.b('marking').box(0, 0.31, pz - pw / 2 + 0.25, L - 0.6, 0.01, 0.2, WHITE, { faces: 't' });
    track(o, -L / 2, L / 2, tz, 2.8);
    for (const x of [-L / 4, L / 4]) shelter(o, x, pz + 0.3, Math.min(6, L / 2 - 2), 1.2);
    sign(o, 'tram', 0, 3.1, pz + 0.95, 3.0, 0.75);
    o.b('metal').cyl(0, pz + 0.9, 0.3, 2.8, 0.05, 6, DARK);
    const tc = C('#f4f3ef'), tr = CLUB, sl = Math.min(8, (L - 2) / 2);
    for (let i = 0; i < 2; i++) {
      const x = (i - 0.5) * (sl + 0.3);
      o.b('paint').box(x, 1.85, tz, sl, 2.9, 2.4, tc);
      o.b('paint').box(x, 0.72, tz, sl, 0.65, 2.42, tr);
      o.b('glass').box(x, 2.15, tz, sl - 0.8, 1.05, 2.44, C('#ffffff'), { faces: 'sn' });
      o.b('paint').box(x, 3.45, tz, sl * 0.5, 0.3, 1.4, C('#5b6068'));
    }
    o.b('metal').tube(V(-1.5, 3.6, tz), V(-0.6, ch - 0.05, tz), 0.035, 4, DARK);
    catenary(o, -L / 2, L / 2, tz, ch, false, 1.5);
  },
  sbahn(o) {
    const L = o.L, D = o.D, pw = 3.6, pz = D / 2 - 0.3 - pw / 2, tz = pz - pw / 2 - 1.6, ch = Math.min(o.H - 0.15, 6.2);
    o.b('concrete').box(0, 0.45, pz, L - 1, 0.9, pw, C('#c8c4bb'));
    o.b('marking').box(0, 0.91, pz - pw / 2 + 0.4, L - 1.4, 0.01, 0.2, WHITE, { faces: 't' });
    track(o, -L / 2, L / 2, tz, 2.8);
    const cl = L * 0.7;
    o.b('paint').box(0, 4.2, pz, cl, 0.3, pw + 0.4, C('#e7e4de'));
    o.b('glass').box(0, 4.4, pz, cl * 0.9, 0.1, 1.4, C('#ffffff'), { faces: 't' });
    for (let x = -cl / 2 + 2.5; x < cl / 2; x += 7) { o.b('metal').cyl(x, pz + 0.6, 0.9, 4.1, 0.14, 8, STEEL); o.b('wood').box(x + 3, 1.35, pz + 0.6, 2.0, 0.07, 0.45, C('#8a5a3a')); }
    o.b('lamp').box(0, 4.03, pz, cl - 2, 0.03, 0.3, WHITE, { faces: 'b', bottom: true });
    for (const x of [-cl / 3, cl / 3]) { o.b('paint').box(x, 3.4, pz, 3.2, 0.7, 0.1, C('#2e7d32')); sign(o, 'sbahn', x, 3.4, pz + 0.06, 3.0, 0.6); o.b('atlas').panel(x, 3.4, pz - 0.06, 3.0, 0.6, C('#ffffff'), atlasRect('sbahn'), V(0, 0, -1)); }
    o.b('concrete').box(L / 2 - 2.5, 0.5, pz, 3.6, 1.0, 2.2, C('#9e9a92'));
    o.b('metal').cyl(-L / 2 + 1.5, pz, 0.9, 4.0, 0.07, 6, DARK); sign(o, 'sLogo', -L / 2 + 1.5, 3.95, pz + 0.09, 0.9, 0.9);
    const cars = 2, cl2 = Math.min(14, (L - 2) / cars);
    for (let i = 0; i < cars; i++) { const x = (i - (cars - 1) / 2) * (cl2 + 0.3); o.b('paint').box(x, 2.05, tz, cl2, 3.2, 2.8, C('#f4f3ef')); o.b('paint').box(x, 0.95, tz, cl2, 0.95, 2.82, C('#c62828')); o.b('glass').box(x, 2.45, tz, cl2 - 0.8, 0.95, 2.84, C('#ffffff'), { faces: 'sn' }); o.b('paint').box(x, 3.72, tz, cl2 - 1, 0.18, 2.0, C('#9aa3ab')); }
    catenary(o, -L / 2, L / 2, tz, ch, false, 1.5);
  },
  monorail(o) {
    const L = o.L, D = o.D, H = o.H, yb = Math.min(9, H * 0.45), hall = Math.min(5.5, H - yb - 2.6);
    for (let x = -L / 2 + 2.5; x < L / 2; x += 9.5) { o.b('concrete').cyl(x, 0, 0, yb - 1.0, 0.7, 12, C('#d8d5cf')); o.b('concrete').box(x, yb - 0.75, 0, 2.4, 1.0, 1.6, C('#cfcbc3')); }
    o.b('concrete').box(0, yb, 0, L - 0.2, 1.4, 0.9, C('#eceae5'));
    const hd = D - 4.5;
    o.b('concrete').box(0, yb - 1.4, 0, L * 0.7, 0.4, hd, C('#cfcbc3'));
    o.b('glass').box(0, yb - 1.2 + hall / 2, 0, L * 0.7, hall, hd, C('#ffffff'), { faces: 'snew' });
    { const rw = L * 0.72, y0 = yb - 1.2 + hall, rise = Math.min(1.6, H - y0 - 0.2), n = 8; for (let i = 0; i < n; i++) { const a0 = i / n, a1 = (i + 1) / n, z0 = -hd / 2 - 0.4 + a0 * (hd + 0.8), z1 = -hd / 2 - 0.4 + a1 * (hd + 0.8), y = (t) => y0 + Math.sin(Math.PI * t) * rise; o.b('metal').quad(V(-rw / 2, y(a0), z0), V(rw / 2, y(a0), z0), V(rw / 2, y(a1), z1), V(-rw / 2, y(a1), z1), V(0, 1, 0), C('#eef1f4')); o.b('paint').quad(V(-rw / 2, y(a0) - 0.15, z0), V(rw / 2, y(a0) - 0.15, z0), V(rw / 2, y(a1) - 0.15, z1), V(-rw / 2, y(a1) - 0.15, z1), V(0, -1, 0), C('#9aa3ab')); } }
    o.b('neon').box(0, yb - 1.05, hd / 2 + 0.02, L * 0.7, 0.18, 0.05, C('#7fd3ff'));
    sign(o, 'monorail', 0, yb + 0.6, hd / 2 + 0.06, Math.min(8, L * 0.35), 1.1);
    for (const s of [-1, 1]) { o.b('glass').box(s * L * 0.28, (yb - 1.4) / 2, hd / 2 + 1.0, 3, yb - 1.4, 2, C('#ffffff'), { faces: 'snew' }); o.b('paint').box(s * L * 0.28, yb - 1.25, hd / 2 + 1.0, 3.2, 0.25, 2.2, CLUB); }
    const tc = C('#f4f3ef'), cl = Math.min(10, (L - 5) / 2);
    for (let i = 0; i < 2; i++) { const x = (i - 0.5) * (cl + 0.3); o.b('paint').box(x, yb + 2.2, 0, cl, 3.0, 2.8, tc); o.b('paint').box(x, yb + 0.95, 0, cl, 0.55, 2.82, C('#15171c')); o.b('glass').box(x, yb + 2.55, 0, cl - 0.8, 1.0, 2.84, C('#ffffff'), { faces: 'sn' }); }
    for (const s of [-1, 1]) o.b('paint').blob(V(s * (cl + 0.15 + 1.0), yb + 2.1, 0), 1.2, 1.5, 1.4, tc, 1);
    o.b('neon').box(0, yb + 1.5, 1.42, 2 * cl, 0.1, 0.02, C('#7fd3ff'), { faces: 's' });
  },
  icebahnhof(o) {
    const L = o.L, D = o.D, H = o.H, vault = H - 1.2, ts = 3.6;
    o.b('concrete').box(0, 0.45, 0, L - 1, 0.9, 3.0, C('#c8c4bb'));
    for (const s of [-1, 1]) { track(o, -L / 2 + 5, L / 2, s * ts, 2.8); o.b('marking').box(0, 0.91, s * 1.2, L - 1.4, 0.01, 0.18, WHITE, { faces: 't' }); }
    const arcs = 12, R0 = D / 2 - 0.5;
    for (let i = 0; i < arcs; i++) {
      const a0 = (i / arcs) * Math.PI, a1 = ((i + 1) / arcs) * Math.PI, P = (a, x) => V(x, 1.6 + Math.sin(a) * (vault - 1.6), -Math.cos(a) * R0);
      o.b('glass').quad(P(a0, -L / 2 + 5), P(a0, L / 2 - 0.5), P(a1, L / 2 - 0.5), P(a1, -L / 2 + 5), V(0, Math.sin((a0 + a1) / 2), -Math.cos((a0 + a1) / 2)), C('#ffffff'), [[0, 0], [L, 0], [L, 3], [0, 3]]);
    }
    for (let x = -L / 2 + 5; x <= L / 2 - 0.5; x += 6) { let prev = null; for (let i = 0; i <= arcs; i++) { const a = (i / arcs) * Math.PI, p = V(x, 1.6 + Math.sin(a) * (vault - 1.6), -Math.cos(a) * R0); if (prev) o.b('metal').tube(prev, p, 0.1, 5, C('#d9dde2')); prev = p; } for (const s of [-1, 1]) o.b('metal').cyl(x, s * R0, 0, 1.6, 0.18, 8, C('#d9dde2')); }
    o.b('plaster').box(-L / 2 + 2.5, H / 2 - 0.3, 0, 5, H - 0.6, D - 0.6, C('#e7e1d3'));
    o.b('glass').box(-L / 2 + 5.02, 3.2, 0, 0.04, 4.8, D - 4, C('#ffffff'), { faces: 'e' });
    o.b('atlas').panel(-L / 2 - 0.0 + 0.0, H - 2.4, 0, Math.min(10, D - 1), 1.6, C('#ffffff'), atlasRect('ice'), V(-1, 0, 0));
    o.b('atlas').panel(-L / 2, H - 1.0, -D / 2 + 1.6, 1.1, 0.8, C('#ffffff'), atlasRect('db'), V(-1, 0, 0));
    o.b('atlas').panel(-L / 2 + 7, 3.0, 1.52, 4, 1.0, C('#ffffff'), atlasRect('departure'));
    const tz = ts, cl = Math.min(16, L - 14);
    o.b('paint').box(-2, 2.3, tz, cl, 3.4, 2.85, C('#f6f6f4')); o.b('paint').box(-2, 1.35, tz, cl, 0.22, 2.87, C('#c62828')); o.b('glass').box(-2, 2.6, tz, cl - 0.6, 0.85, 2.89, C('#ffffff'), { faces: 'sn' });
    o.b('paint').push(R(-2 + cl / 2 + 2.2, 0, tz)).blob(V(0, 2.2, 0), 2.6, 1.6, 1.42, C('#f6f6f4'), 1).pop();
    catenary(o, -L / 2 + 5, L / 2, tz, Math.min(H - 0.3, 6.0), false, 1.5); catenary(o, -L / 2 + 5, L / 2, -tz, Math.min(H - 0.3, 6.0), true, 1.5);
  },
  generic(o) { shelter(o, 0, 0, o.L - 1, 2); },
};
function track(o, x0, x1, z, w = 3.4) {
  o.b('gravel').box((x0 + x1) / 2, 0.15, z, x1 - x0, 0.3, w, C('#b8b0a0'));
  for (let x = x0 + 0.3; x < x1; x += 0.65) o.b('concrete').box(x, 0.36, z, 0.25, 0.14, w * 0.75, C('#9e9a92'), { faces: 'tsnew' });
  for (const s of [-0.72, 0.72]) o.b('metal').box((x0 + x1) / 2, 0.5, z + s, x1 - x0, 0.14, 0.08, C('#8b8f94'));
}
function shelter(o, x, z, L, d) {
  o.b('glassT').box(x, 1.4, z - d / 2, L, 2.4, 0.03, C('#dce8ee'), { faces: 'sn' });
  for (const s of [-1, 1]) o.b('metal').cyl(x + s * L / 2, z - d / 2, 0.3, 2.9, 0.06, 6, DARK);
  o.b('paint').box(x, 3.0, z, L + 0.3, 0.15, d + 0.3, C('#3f454c'));
  o.b('wood').box(x, 0.75, z - d / 2 + 0.3, L - 1, 0.06, 0.38, C('#8a5a3a'));
}
function catenary(o, x0, x1, z, h, noWire, arm = 2.2) {
  for (let x = x0 + 1.5; x < x1; x += 20) { o.b('metal').cyl(x, z - arm, 0, h + 0.1, 0.1, 6, C('#7d838c')); o.b('metal').tube(V(x, h - 0.05, z - arm), V(x, h - 0.05, z + 0.2), 0.04, 4, C('#7d838c')); }
  if (!noWire) o.b('metal').tube(V(x0, h - 0.2, z), V(x1, h - 0.2, z), 0.015, 3, C('#3f454c'));
}

// ------------------------------------------------------------------ gates
export function buildGate(o, def) { (G[def.id] || G.generic)(o, def); }
const G = {
  gartentor(o) {
    const w = C('#f0ece2'), h = 1.1, half = o.L / 2 - 0.1;
    for (const s of [-1, 1]) {
      for (let x = 0.85; x < half; x += 0.2) o.b('wood').box(s * x, h / 2, 0, 0.08, h + (Math.round(x / 0.2) % 2 ? 0 : 0.07), 0.03, w);
      for (const y of [0.3, 0.85]) o.b('wood').box(s * (0.85 + half) / 2, y, -0.04, half - 0.85, 0.07, 0.04, w);
    }
    for (const s of [-1, 1]) o.b('wood').box(s * 0.8, 0.72, 0, 0.13, 1.44, 0.13, shade(w, 0.9));
    o.b('wood').push(R(-0.75, 0, 0, -0.7));
    for (let x = 0.12; x < 1.45; x += 0.19) o.b('wood').box(x, 0.55, 0, 0.07, 0.95, 0.03, w);
    o.b('wood').box(0.78, 0.82, -0.03, 1.45, 0.07, 0.03, w); o.b('wood').box(0.78, 0.3, -0.03, 1.45, 0.07, 0.03, w); o.b('wood').beam(V(0.1, 0.3, -0.04), V(1.45, 0.82, -0.04), 0.05, 0.03, w);
    o.b('wood').pop();
    o.b('gravel').box(0, 0.03, 0.65, 1.5, 0.06, 1.6, C('#ffffff'), { faces: 't' });
  },
  kassenhaeuschen(o) {
    const L = Math.min(3.6, o.L - 1.6), D = 1.8, h = 2.5, z0 = -o.D / 2 + 0.25 + D / 2, ft = z0 + D / 2;
    o.b('wood').box(0, h / 2, z0, L, h, D, C('#3f6b52'));
    o.b('corrugated').gable(0, z0, L, D, h, h + 0.7, C('#5a3a2e'), 0.2); o.b('wood').gableEnds(0, z0, L, D, h, h + 0.7, C('#3f6b52'));
    for (const x of [-L / 4, L / 4]) { o.b('atlas').panel(x, 1.45, ft + 0.02, 0.8, 0.75, C('#ffffff'), atlasRect('window')); o.b('wood').box(x, 1.0, ft + 0.15, 1.0, 0.05, 0.28, C('#c9a77c')); }
    sign(o, 'kasse', 0, h - 0.25, ft + 0.03, 1.8, 0.4);
    for (const x of [-L / 2 - 0.4, 0, L / 2 + 0.4]) o.b('metal').cyl(x, ft + 0.85, 0, 1.0, 0.04, 6, STEEL);
    for (const s of [-1, 1]) o.b('metal').tube(V(s * (L / 2 + 0.4), 1.0, ft + 0.85), V(0, 1.0, ft + 0.85), 0.03, 4, STEEL);
    o.b('atlas').panel(-L / 2 - 0.02, 1.5, z0, 0.7, 1.05, C('#ffffff'), atlasRect('poster'), V(-1, 0, 0));
  },
  drehkreuz(o) {
    const st = C('#b9bec4');
    o.b('metal').box(0, 0.5, 0, 0.4, 1.0, 0.9, st);
    o.b('metal').box(0, 1.02, 0, 0.42, 0.04, 0.92, C('#2b2f35'));
    o.b('lamp').box(0.21, 0.92, -0.3, 0.02, 0.08, 0.12, C('#58e07a'), { faces: 'e' });
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; o.b('metal').tube(V(0.25, 0.85, 0), V(0.55 + Math.cos(a) * 0.18, 0.85 + Math.sin(a) * 0.38, Math.cos(a) * 0.3), 0.025, 5, C('#d0d3d6')); }
    for (const s of [-1, 1]) { o.b('metal').tube(V(-0.2, 1.0, s * 0.5), V(-0.2, 1.0, s * (o.D / 2 - 0.15)), 0.03, 4, st); o.b('mesh').box(-0.2, 0.55, s * (o.D / 4 + 0.15), 0.02, 1.0, o.D / 2 - 0.7, C('#9aa1a9'), { faces: 'ew', uvs: 1 }); }
    o.b('metal').box(0.85, 0.5, 0, 0.5, 1.0, 0.1, st);
  },
  drehkreuzanlage(o) {
    const L = o.L - 0.8, h = Math.min(o.H, 6.5) - 0.4, n = Math.max(3, Math.round(L / 1.5)), w = L / n, cd = Math.min(1.6, o.D - 0.6);
    o.b('paint').box(0, h, 0, L + 0.6, 0.3, o.D - 0.4, C('#3f454c'));
    o.b('paint').box(0, h - 0.45, o.D / 2 - 0.25, L + 0.6, 0.7, 0.08, CLUB, { faces: 's' });
    sign(o, 'eingang', 0, h - 0.45, o.D / 2 - 0.2, Math.min(4.5, L * 0.6), 0.55);
    for (let i = 0; i <= n; i++) { const x = -L / 2 + i * w; o.b('metal').box(x, 1.2, 0, 0.1, 2.4, cd, C('#9aa1a9')); o.b('mesh').box(x, 1.2, 0, 0.02, 2.3, cd - 0.1, C('#7e868f'), { faces: 'ew', uvs: 1 }); }
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + (i + 0.5) * w;
      o.b('metal').cyl(x, 0, 0, 2.3, 0.05, 8, C('#c9ccd0'));
      for (let k = 0; k < 3; k++) for (const y of [0.5, 1.2, 1.9]) { const a = (k / 3) * Math.PI * 2 + y; o.b('metal').tube(V(x, y, 0), V(x + Math.cos(a) * w * 0.42, y, Math.sin(a) * cd * 0.4), 0.022, 4, C('#d0d3d6')); }
      o.b('metal').cyl(x, 0, 2.3, 2.42, w * 0.45, 8, C('#9aa1a9'));
      o.b('lamp').box(x + w * 0.35, 1.6, cd / 2, 0.12, 0.12, 0.04, i % 3 === 2 ? C('#e04848') : C('#58e07a'), { faces: 's' });
    }
    for (const x of [-L / 2 - 0.15, L / 2 + 0.15]) for (const z of [-1, 1]) o.b('metal').cyl(x, z * (o.D / 2 - 0.4), 0, h, 0.08, 8, DARK);
    for (let x = -L / 2 + 0.75; x < L / 2; x += 1.5) o.b('lamp').box(x, h - 0.16, 0, 0.4, 0.02, 0.4, WHITE, { faces: 'b', bottom: true });
  },
  stadiontor(o) {
    const L = o.L, D = o.D, H = o.H - 0.6, pw = 2.4, conc = C('#d8d5cf'), gw = (L - 2 * pw - 0.6) / 2, xp = L / 2 - 0.3 - pw / 2;
    for (const s of [-1, 1]) { o.b('concrete').box(s * xp, H / 2, 0, pw, H, Math.min(3.6, D - 0.8), conc); o.b('paint').box(s * xp, H * 0.5, Math.min(3.6, D - 0.8) / 2 + 0.02, pw - 0.6, H * 0.62, 0.06, CLUB, { faces: 's' }); }
    o.b('concrete').box(0, H - 1.2, 0, L - 0.6, 2.4, Math.min(3.8, D - 0.6), conc);
    const fz = Math.min(3.8, D - 0.6) / 2;
    o.b('paint').box(0, H - 1.2, fz + 0.03, L - 1.2, 1.7, 0.06, C('#15171c'), { faces: 's' });
    o.b('atlas').panel(0, H - 1.2, fz + 0.08, 2.4, 2.4, C('#ffffff'), atlasRect('crest'));
    sign(o, 'eingang', -L / 4 - 0.3, H - 1.2, fz + 0.07, Math.min(4.2, L * 0.3), 0.75); sign(o, 'eingang', L / 4 + 0.3, H - 1.2, fz + 0.07, Math.min(4.2, L * 0.3), 0.75);
    // steel gates swung open inward + a turnstile row behind
    for (const s of [-1, 1]) {
      o.b('metal').push(R(s * gw, 0, fz - 0.2, -s * 1.15));
      for (let x = 0.15; x < gw; x += 0.28) o.b('metal').box(-s * x, (H - 2.6) / 2, 0, 0.05, H - 2.7, 0.05, C('#3f454c'));
      for (const y of [0.35, (H - 2.6) * 0.5, H - 2.9]) o.b('metal').box(-s * gw / 2, y, 0, gw, 0.1, 0.07, C('#3f454c'));
      o.b('metal').pop();
    }
    for (let x = -gw + 0.6; x < gw - 0.3; x += 1.4) { o.b('metal').box(x, 0.5, -fz + 0.6, 0.32, 1.0, 0.8, C('#b9bec4')); o.b('lamp').box(x + 0.17, 0.92, -fz + 0.9, 0.02, 0.08, 0.12, C('#58e07a'), { faces: 'e' }); }
    for (let x = -L / 2 + 1.5; x < L / 2 - 1; x += 2.5) o.b('lamp').box(x, H - 2.42, 0.4, 0.35, 0.02, 0.35, WHITE, { faces: 'b', bottom: true });
  },
  einlassplaza(o) {
    const L = o.L - 0.6, D = o.D - 0.6, h = Math.min(o.H - 1.4, 7);
    o.b('stone').box(0, 0.04, 0, L, 0.08, D, C('#ffffff'), { faces: 't' });
    o.b('glassT').box(0, h, 0, L - 1, 0.12, D - 1.6, C('#e4eef4'));
    o.b('metal').box(0, h - 0.16, 0, L - 0.8, 0.2, 0.25, C('#e6e9ed')); for (const s of [-1, 1]) o.b('metal').box(0, h - 0.16, s * (D / 2 - 0.9), L - 0.8, 0.2, 0.18, C('#e6e9ed'));
    for (let x = -L / 2 + 3; x < L / 2 - 1.5; x += 6) for (const s of [-1, 1]) { const zc = s * Math.min(2.2, D / 2 - 1.8); o.b('metal').tube(V(x, 0, zc), V(x, h * 0.55, zc), 0.16, 8, C('#e6e9ed')); for (const [dx, dz] of [[-1.6, -1.0], [1.6, -1.0], [-1.6, 1.0], [1.6, 1.0]]) o.b('metal').tube(V(x, h * 0.55, zc), V(x + dx, h - 0.22, zc + dz), 0.07, 6, C('#e6e9ed')); }
    for (let x = -L / 2 + 2.5; x < L / 2 - 2; x += 2.0) {
      o.b('paint').box(x, 0.6, -0.3, 0.32, 1.2, 1.4, C('#f4f3ef'));
      o.b('neon').box(x, 1.22, -0.3, 0.33, 0.04, 1.4, C('#58e07a'));
      o.b('paint').box(x, 1.45, 0.3, 0.22, 0.36, 0.05, C('#15171c'));
    }
    for (const x of [-L / 2 + 0.9, L / 2 - 0.9]) o.b('led').box(x, 2.0, D / 2 - 1.1, 0.7, 4, 0.7, C('#ffffff'));
    for (const x of [-L / 4, L / 4]) o.b('metal').push(R(x, 0, D / 2 - 1.4).multiply(new THREE.Matrix4().makeRotationX(-0.4))).cyl(0, 0, 0, 1.2, 0.22, 8, C('#c62828')).pop();
    sign(o, 'eingang', 0, h + 0.55, D / 2 - 1.0, Math.min(7, L * 0.5), 0.9);
  },
  generic(o) { o.b('metal').box(0, 0.5, 0, 0.4, 1, 0.9, C('#b9bec4')); },
};

void ZU; void T;
