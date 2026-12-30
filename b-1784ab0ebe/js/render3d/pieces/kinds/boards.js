// Seat pieces (chairs, beer benches, garden benches, bench rows, plastic/shell/padded rows on low steps, wheelchair
// bays, family block, business seats, the golden chair) + boards (Klapptafel, LED-Bande, Anzeigetafel) + video wall.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { atlasRect } from './stands.js';

const STEEL = C('#8b95a3'), DARK = C('#2b2f35');
const R = (x, y, z, yaw = 0) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));

export function buildSeatPiece(o, def, piece, ctx) {
  const id = def.id, L = o.L, D = o.D, home = ctx.theme?.team?.home?.seatReal || ['#b8423f', '#a83b38'];
  const club = C(home[0]), club2 = C(home[1] || home[0]);
  const seat = (proto, x, y, z, yaw, col, kind = 'seat') => { if (proto) o.inst(proto, [x, y, z, yaw, 1], col); o.seat(V(x, y, z), yaw, { kind }); };
  if (id === 'klappstuhl' || id === 'goldstuhl') {
    const gold = id === 'goldstuhl';
    if (gold) { // plinth with red carpet, velvet ropes, spotlight
      o.b('concrete').box(0, 0.15, 0, 2.8, 0.3, 2.8, C('#efebe3')); o.b('fabric').box(0, 0.31, 0.5, 1.2, 0.02, 1.8, C('#9e1b2a'), { faces: 't' });
      for (const [x, z] of [[-1.25, -1.25], [1.25, -1.25], [1.25, 1.25], [-1.25, 1.25]]) { o.b('metal').cyl(x, z, 0.3, 1.25, 0.05, 8, C('#c9a13a')); o.b('metal').blob(V(x, 1.3, z), 0.08, 0.08, 0.08, C('#c9a13a'), 0); }
      for (const [a, b] of [[[-1.25, -1.25], [1.25, -1.25]], [[1.25, -1.25], [1.25, 1.25]], [[-1.25, 1.25], [-1.25, -1.25]]]) o.b('fabric').tube(V(a[0], 1.1, a[1]), V(b[0], 1.1, b[1]), 0.035, 5, C('#9e1b2a'));
      seat('chairFold', 0, 0.3, 0, 0, C('#e2c26a'), 'vip');
      o.light({ kind: 'accent', pos: V(0, 0.4, 1.3), target: V(0, 0.8, 0), power: 0.5, angle: 0.4 });
      return;
    }
    // Opa's corner: two folding chairs, a crate as side table, thermos
    seat('chairFold', -0.4, 0, 0.2, 0.15, C('#a37a52')); o.inst('chairFold', [0.5, 0, 0.1, -0.2, 1], C('#8a6644'));
    o.b('wood').box(0.05, 0.25, 0.9, 0.5, 0.5, 0.4, C('#c9a77c')); o.b('metal').cyl(0.05, 0.9, 0.5, 0.82, 0.07, 8, C('#2f5a3a'));
    return;
  }
  if (id === 'bierbank') { // two full beer-table sets
    for (const x of [-L / 4, L / 4]) beerTable(o, x, 0, 0, 2.2, seat);
    return;
  }
  if (id === 'gartenbank') { // two wooden garden benches with cushions in club colour on a gravel strip
    o.b('gravel').box(0, 0.03, 0, L - 1, 0.06, 2.6, C('#ffffff'), { faces: 't' });
    for (const x of [-L / 4, L / 4]) {
      o.b('wood').push(R(x, 0, 0));
      const w = C('#9b7550');
      for (let i = 0; i < 4; i++) o.b('wood').box(0, 0.45, -0.18 + i * 0.13, 1.8, 0.04, 0.1, w);
      for (let i = 0; i < 3; i++) o.b('wood').box(0, 0.62 + i * 0.14, -0.33, 1.8, 0.1, 0.03, w);
      for (const s of [-1, 1]) { o.b('wood').box(s * 0.85, 0.32, 0, 0.07, 0.64, 0.5, shade(w, 0.85)); o.b('wood').box(s * 0.85, 0.62, 0.05, 0.07, 0.04, 0.55, w); }
      o.b('wood').pop();
      for (const s of [-0.45, 0.45]) { o.b('fabric').box(x + s, 0.51, 0, 0.8, 0.08, 0.42, club); seat(null, x + s, 0.45, 0.05, 0); }
    }
    return;
  }
  // rows on low steps: front row 0.55 m behind the front edge, step i at z0 - i·pitch; the steps fill the depth
  const rowsOn = (n0, pitch, rise, fn, mat = 'concrete', col = C('#c9c5bc')) => {
    const n = Math.max(1, Math.min(n0, Math.floor((D - 0.5) / pitch))), z0 = D / 2 - 0.55;
    for (let i = 0; i < n; i++) {
      const z = z0 - i * pitch, y = i * rise, zb = Math.max(-D / 2 + 0.05, z - pitch + 0.35), zf = z + 0.35;
      if (y > 0) o.b(mat).box(0, y / 2, (zb + zf) / 2, L - 0.4, y, zf - zb, col);
      fn(i, z, y);
    }
    return n;
  };
  if (id === 'holzbank') { // wooden benches on timber steps (Sportplatz)
    rowsOn(3, 0.9, 0.3, (i, z, y) => {
      o.b('wood').box(0, y + 0.45, z, L - 1.0, 0.06, 0.3, C('#c9a77c'));
      for (let x = -L / 2 + 1.4; x < L / 2 - 1; x += 2.5) o.b('wood').box(x, y + 0.22, z, 0.08, 0.44, 0.3, C('#7a5534'));
      for (let x = -L / 2 + 1.2; x < L / 2 - 1; x += 0.55) seat(null, x, y + 0.45, z, 0, null, 'bench');
    }, 'wood', C('#8a6644'));
    return;
  }
  if (id === 'rollstuhlplaetze') {
    o.b('concrete').box(0, 0.4, -0.3, L - 0.4, 0.8, D - 1.0, C('#cfcbc3'));
    o.b('concrete').push(new THREE.Matrix4().makeTranslation(L / 2 - 0.8, 0, D / 2 - 0.5).multiply(new THREE.Matrix4().makeRotationX(-0.6))).box(0, 0.05, 0, 1.2, 0.1, 1.3, C('#bdb9b1')).pop(); // ramp
    const nb = Math.max(1, Math.floor((L - 1.6) / 2.2));
    for (let i = 0; i < nb; i++) { const x = -L / 2 + 0.9 + i * 2.2; o.b('marking').box(x, 0.81, -0.1, 0.9, 0.01, 1.3, C('#2f6fb3'), { faces: 't' }); o.b('marking').box(x, 0.815, -0.1, 0.45, 0.01, 0.45, C('#f4f3ef'), { faces: 't' }); seat(null, x, 0.8, -0.1, 0, null, 'wheelchair'); o.inst('seat', [x + 0.85, 0.8, -0.1, 0, 1], club); }
    const zr = D / 2 - 1.15;
    o.b('metal').tube(V(-L / 2 + 0.3, 1.8, zr), V(L / 2 - 1.5, 1.8, zr), 0.035, 5, C('#c3c7cc'));
    for (let x = -L / 2 + 0.3; x < L / 2 - 1.4; x += 1.8) o.b('metal').cyl(x, zr, 0.8, 1.8, 0.03, 5, C('#c3c7cc'));
    o.b('glassT').box((-L / 2 + 0.3 + L / 2 - 1.5) / 2, 1.3, zr, L - 1.8, 0.9, 0.02, C('#d8e6ee'), { faces: 'sn' });
    return;
  }
  // plastic / shell / padded / family / business rows on low concrete steps
  const proto = id === 'polsterreihe' || id === 'business' ? 'seatPad' : 'seat';
  const nRows = 9, pitchR = id === 'business' ? 1.2 : 0.82;
  const rise = Math.min(0.32, Math.max(0.12, (o.H - 1.2) / Math.max(1, Math.floor((D - 0.5) / pitchR)))), sp = id === 'business' ? 0.68 : 0.52;
  const famCols = [C('#e2b22e'), C('#4fa88a'), C('#4f8cc0'), C('#cf7d9b')];
  rowsOn(nRows, pitchR, rise, (i, z, y) => {
    for (let x = -L / 2 + 0.6, k = 0; x < L / 2 - 0.5; x += sp, k++) {
      if (Math.abs(x) < sp * 0.6 && L > 20) continue; // aisle
      const col = id === 'familienblock' ? famCols[(Math.floor(k / 6) + i) % 4] : id === 'business' ? C('#2f3338') : id === 'schalensitze' ? (i & 1 ? club2 : club) : club;
      seat(proto, x, y, z, 0, col, id === 'business' ? 'vip' : 'seat');
    }
    if (id === 'business') { o.b('paint').box(0, y + 0.72, z + 0.42, L - 1.2, 0.04, 0.22, C('#e9e6df')); }
  });
  o.b('metal').tube(V(-L / 2 + 0.3, 1.0, D / 2 - 0.3), V(L / 2 - 0.3, 1.0, D / 2 - 0.3), 0.035, 5, C('#c3c7cc'));
  for (let x = -L / 2 + 0.3; x <= L / 2 - 0.29; x += 2.5) o.b('metal').cyl(x, D / 2 - 0.3, 0, 1.0, 0.03, 5, C('#c3c7cc'));
  if (id === 'business') o.b('glassT').box(0, 0.75, D / 2 - 0.3, L - 0.6, 0.6, 0.02, C('#d8e6ee'), { faces: 'sn' });
  if (id === 'familienblock') { // play corner: slide + sandpit
    o.b('paint').box(-L / 2 + 0.9, 0.5, D / 2 - 0.25, 1.4, 0.06, 0.4, C('#e2b22e'));
  }
}

function beerTable(o, x, z, yaw, L, seat) {
  const w = C('#c9a77c'), lg = C('#59616b');
  o.b('wood').push(R(x, 0, z, yaw));
  o.b('wood').box(0, 0.76, 0, L, 0.04, 0.5, w); for (const s of [-1, 1]) o.b('wood').box(0, 0.46, s * 0.62, L, 0.04, 0.25, w);
  o.b('wood').pop();
  o.b('metal').push(R(x, 0, z, yaw)); for (const e of [-1, 1]) { o.b('metal').box(e * (L / 2 - 0.25), 0.38, 0, 0.04, 0.76, 0.45, lg); for (const s of [-1, 1]) o.b('metal').box(e * (L / 2 - 0.25), 0.22, s * 0.62, 0.04, 0.44, 0.2, lg); } o.b('metal').pop();
  for (const [a, b, yy] of [[-L / 4, -0.62, Math.PI], [L / 4, -0.62, Math.PI], [-L / 4, 0.62, 0], [L / 4, 0.62, 0]]) { const p = V(a, 0.46, b).applyMatrix4(R(x, 0, z, yaw)); seat(null, p.x, p.y, p.z, yy + yaw, null, 'bench'); }
  // beer mugs
  for (const a of [-0.5, 0.3]) o.b('glassT').cyl(x + a, z, 0.78, 0.95, 0.05, 6, C('#f2c12e'));
}

// ------------------------------------------------------------------ boards
export function buildBoard(o, def) {
  const L = o.L, H = o.H, mat = def.look?.mat;
  if (mat === 'led') { // LED-Bande: 1 m high LED board along the front edge with a black frame + support legs, angled back
    const z = o.D / 2 - 0.6, h = 0.95;
    o.b('paint').box(0, h / 2 + 0.05, z - 0.12, L, h, 0.18, C('#1d2026'));
    const w = o.w(V(-L / 2, 0, 0)), u0 = (w.x + w.z) / 48;
    o.b('led').quad(V(-L / 2, 0.08, z), V(L / 2, 0.08, z), V(L / 2, h, z), V(-L / 2, h, z), V(0, 0, 1), C('#ffffff'), [[u0, 0], [u0 + L / 48, 0], [u0 + L / 48, 1], [u0, 1]]);
    for (let x = -L / 2 + 1; x < L / 2; x += 3) o.b('metal').beam(V(x, h, z - 0.2), V(x, 0, z - 0.8), 0.06, 0.06, DARK);
    o.b('paint').box(0, 0.02, z - 0.5, L, 0.04, 0.8, C('#2a2d33'), { faces: 't' });
    return;
  }
  if (mat === 'wood') { // Klapptafel: hand-flipped number board on two posts with a little roof
    const w = Math.min(4.4, L - 0.4), h = Math.min(2.0, w * 0.5), y0 = Math.max(0.6, Math.min(H - h - 0.4, 2.0));
    for (const s of [-1, 1]) o.b('wood').box(s * (w / 2 - 0.1), (y0 + h) / 2, 0, 0.18, y0 + h, 0.18, C('#6e5238'));
    o.b('wood').box(0, y0 + h / 2, -0.05, w, h, 0.12, C('#2f4f3a'));
    o.b('atlas').panel(0, y0 + h / 2, 0.02, w - 0.2, h - 0.2, C('#ffffff'), atlasRect('klapptafel'));
    o.b('corrugated').quad(V(-w / 2 - 0.2, y0 + h + 0.15, -0.5), V(w / 2 + 0.2, y0 + h + 0.15, -0.5), V(w / 2 + 0.2, y0 + h + 0.05, 0.5), V(-w / 2 - 0.2, y0 + h + 0.05, 0.5), V(0, 1, 0), C('#5a3a2e'));
    o.b('wood').box(0, 0.9, -0.6, 1.4, 0.05, 0.4, C('#c9a77c'));
    return;
  }
  // Anzeigetafel: electric scoreboard on a steel frame with a catwalk
  const w = Math.min(L - 0.6, 16), h = Math.min(4.2, w * 0.36), y0 = H - h - 0.6;
  for (const s of [-1, 1]) { o.b('metal').box(s * (w / 2 - 1), y0 / 2, -0.4, 0.5, y0, 0.5, C('#59616b')); o.b('concrete').box(s * (w / 2 - 1), 0.25, -0.4, 1.2, 0.5, 1.2, C('#b7b3ab')); }
  o.b('metal').box(0, y0 + h / 2, -0.4, w + 0.4, h + 0.4, 0.6, C('#24272d'));
  o.b('atlas').panel(0, y0 + h / 2, -0.08, w - 0.4, h - 0.6, C('#ffffff'), atlasRect('scoreboard'));
  o.b('metal').box(0, y0 - 0.1, -1.0, w, 0.08, 0.8, C('#7d838c'));
  o.b('metal').tube(V(-w / 2, y0 + 1.0, -1.4), V(w / 2, y0 + 1.0, -1.4), 0.03, 4, C('#7d838c'));
  o.b('paint').box(0, y0 + h + 0.4, -0.4, w + 0.4, 0.4, 0.6, mix(CLUB, '#000000', 0.2));
}

export function buildScreen(o) {
  // Video wall: 4×1 tiles → 28 m × 12 m LED screen on a lattice tower, lit at night, with a club fascia
  const L = o.L, H = o.H, w = L - 0.8, h = Math.min(H * 0.6, w * 9 / 16), y0 = H - h - 0.7;
  const m = o.b('metal'), st = C('#7d838c');
  const zb = -o.D / 2 + 0.35;
  for (const x of [-w / 2 + 1, -w / 6, w / 6, w / 2 - 1]) { m.box(x, y0 / 2, zb + 0.4, 0.45, y0, 0.45, st); m.beam(V(x, 0, zb), V(x, y0, zb + 0.4), 0.2, 0.2, st); o.b('concrete').box(x, 0.25, zb + 0.4, 1.0, 0.5, 0.9, C('#b7b3ab')); }
  for (let y = 3; y < y0; y += 3) m.box(0, y, zb + 0.4, w - 1.5, 0.15, 0.15, st);
  o.b('metal').box(0, y0 + h / 2, zb + 1.2, w + 0.4, h + 0.4, 0.8, C('#1d2026'));
  o.b('atlas').panel(0, y0 + h / 2, zb + 1.62, w, h, C('#ffffff'), atlasRect('videowall'));
  o.b('paint').box(0, y0 + h + 0.4, zb + 1.2, w + 0.4, 0.4, 0.8, mix(CLUB, '#000000', 0.2));
  o.b('metal').box(0, y0 - 0.2, zb + 0.9, w, 0.08, 0.9, C('#59616b'));
}
