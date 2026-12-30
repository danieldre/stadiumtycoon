// Trees (instanced trunk + crown, varied), deco (gnome, planter, fountain), flags, the Opa statue, fan zone plaza.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { hash01 } from '../units.js';
import { atlasRect } from './stands.js';

const LEAF = ['#4f7a35', '#5b8a3d', '#466f31', '#628f43', '#55813a'];

export function buildTree(o, def, piece) {
  // horse chestnut: 12–16 m, crown radius ≤ 3.6 m (stays in the 7.5 m tile)
  // horse chestnut inside its 3 m tile: crown ≤ tile/2 wide (city-avenue habit), 8–11 m tall, varied
  const r = o.rnd, h = Math.min(o.H, 8 + r() * 3.2), hs = Math.min(o.L, o.D) / 2 - 0.05, cr = hs / 1.48, trunkH = h * (0.3 + r() * 0.08);
  const ry = (h - trunkH) / 2 / 1.25;
  o.inst('trunk', [0, 0, 0, r() * 6, [1.5, trunkH + ry * 0.6, 1.5]], C('#6b5240'));
  o.inst('crown', [0, trunkH + ry * 1.05, 0, r() * 6, [cr * (0.92 + r() * 0.08), ry, cr * (0.92 + r() * 0.08)]], mix(LEAF[Math.floor(r() * LEAF.length)], '#000000', r() * 0.12));
  o.b('dirt').cyl(0, 0, 0.0, 0.04, 0.9, 10, C('#9a8a70'));
  void def; void piece;
}

export function buildDeco(o, def) {
  const id = def.id;
  if (id === 'gartenzwerg') {
    o.b('paint').box(0, 0.05, 0, 0.9, 0.1, 0.9, C('#7a6a52'));
    const b = o.b('paint');
    b.cyl(0, 0, 0.1, 0.55, [0.22, 0.18], 10, C('#2f5a9a')); // body
    b.cyl(0, 0, 0.55, 0.62, 0.17, 10, C('#6b4a2e'));       // belt
    b.blob(V(0, 0.78, 0), 0.15, 0.15, 0.15, C('#f1c7a5'), 1); // head
    b.blob(V(0, 0.7, 0.08), 0.13, 0.12, 0.08, C('#f4f3ef'), 1); // beard
    b.cyl(0, 0, 0.86, 1.2, [0.16, 0.0], 10, C('#c62828'));  // hat
    b.box(0, 0.58, 0.12, 0.32, 0.06, 0.03, C('#ffffff'));    // scarf (club white)
    b.box(0, 0.6, 0.13, 0.12, 0.06, 0.04, CLUB);
    return;
  }
  if (id === 'blumenkuebel') {
    o.b('concrete').cyl(0, 0, 0, 0.7, [0.55, 0.7], 12, C('#9e8f7c'));
    o.b('dirt').cyl(0, 0, 0.62, 0.66, 0.64, 12, C('#5a4636'));
    for (let i = 0; i < 9; i++) { const a = i * 2.4, rr = 0.15 + (i % 3) * 0.17; o.b('paint').blob(V(Math.cos(a) * rr, 0.85, Math.sin(a) * rr), 0.14, 0.12, 0.14, i % 2 ? C('#c62828') : C('#f4f3ef'), 0); }
    o.b('foliage' === 'x' ? 'paint' : 'paint').blob(V(0, 0.78, 0), 0.55, 0.18, 0.55, C('#4d7c32'), 1);
    return;
  }
  if (id === 'brunnen') return fountain(o);
  // generic deco: stone bollard
  o.b('concrete').cyl(0, 0, 0, 0.9, 0.3, 10, C('#c8c2b5'));
}

function fountain(o) {
  const R = Math.min(o.L, o.D) / 2 - 0.4, st = C('#cfc8b8');
  const b = o.b('concrete'), n = 16;
  b.cyl(0, 0, 0, 0.55, R, n, st);
  o.b('water').cyl(0, 0, 0.55, 0.5, R - 0.35, n, C('#ffffff'));
  b.cyl(0, 0, 0.55, 0.75, [R, R - 0.3], n, shade(st, 1.05), { top: false });
  b.cyl(0, 0, 0.5, 1.9, [0.55, 0.35], 10, st);              // column
  b.cyl(0, 0, 1.9, 2.2, [1.6, 1.4], 14, st);                // upper bowl
  o.b('water').cyl(0, 0, 2.18, 2.2, 1.3, 14, C('#ffffff'));
  b.cyl(0, 0, 2.2, 2.7, [0.25, 0.12], 8, st);
  // water jets (glassT streams) + splash rings
  const w = o.b('glassT'), wc = C('#dff2fb');
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; w.tube(V(Math.cos(a) * 1.3, 2.15, Math.sin(a) * 1.3), V(Math.cos(a) * (R - 0.8), 0.55, Math.sin(a) * (R - 0.8)), 0.05, 4, wc); }
  w.tube(V(0, 2.7, 0), V(0, 3.0 + Math.max(0, o.H - 4.5) * 0.3, 0), 0.08, 6, wc);
  o.anim({ kind: 'fountain', pos: o.w(V(0, 2.7, 0)) });
}

export function buildFlag(o, def) {
  const h = Math.min(o.H, 10), pole = C('#e7e9ec');
  const px0 = -o.L / 2 + 0.25;
  o.b('concrete').cyl(px0, 0, 0, 0.3, 0.22, 10, C('#b7b3ab'));
  o.b('metal').cyl(px0, 0, 0.3, h - 0.12, [0.07, 0.045], 8, pole);
  o.b('metal').blob(V(px0, h - 0.06, 0), 0.08, 0.08, 0.08, C('#e2c26a'), 0);
  // waving flag (club colours, crest): 5 strips with a sine wave; anim lets CORE3D animate the wave
  const fw = Math.min(2.6, o.L - 0.4 - 0.08), fh = fw * 0.62, n = 8, y0 = h - 0.2 - fh, club = CLUB, wht = C('#f4f3ef'), px = -o.L / 2 + 0.25;
  for (let i = 0; i < n; i++) {
    const x0 = px + 0.08 + (i / n) * fw, x1 = px + 0.08 + ((i + 1) / n) * fw, z0 = Math.sin(i * 0.9) * 0.25 * (i / n), z1 = Math.sin((i + 1) * 0.9) * 0.25 * ((i + 1) / n);
    const top = [V(x0, y0 + fh, z0), V(x1, y0 + fh, z1)], mid = [V(x0, y0 + fh * 0.5, z0), V(x1, y0 + fh * 0.5, z1)], bot = [V(x0, y0, z0), V(x1, y0, z1)];
    const u0 = i / n, u1 = (i + 1) / n; // uv.x = distance from the pole (0..1): CORE3D waves the 'flag' material by it
    o.b('flag').quad(mid[0], mid[1], top[1], top[0], V(0, 0, 1), club, [[u0, 0.5], [u1, 0.5], [u1, 1], [u0, 1]]);
    o.b('flag').quad(bot[0], bot[1], mid[1], mid[0], V(0, 0, 1), wht, [[u0, 0], [u1, 0], [u1, 0.5], [u0, 0.5]]);
  }
  o.b('atlas').panel(px + 0.08 + fw * 0.3, y0 + fh * 0.5, Math.sin(2.7) * 0.25 * 0.375 + 0.11, 1.1, 1.1, C('#ffffff'), atlasRect('crest'));
  o.anim({ kind: 'flag', pos: o.w(V(0, h, 0)) });
}

export function buildStatue(o, def) {
  // Opa Heinz in bronze on a granite plinth: flat cap, coat, thermos raised in his right hand, scarf.
  const L = o.L, H = o.H, br = C('#8c6239'), brD = shade(br, 0.75), gr = C('#8f8b84');
  o.b('stone').box(0, 0.06, 0, L - 0.4, 0.12, L - 0.4, C('#ffffff'));
  o.b('concrete').box(0, 0.5, 0, L * 0.62, 0.8, L * 0.62, gr);
  o.b('concrete').box(0, 2.1, 0, L * 0.46, 2.4, L * 0.46, shade(gr, 1.1));
  o.b('concrete').box(0, 3.35, 0, L * 0.52, 0.2, L * 0.52, gr);
  o.b('metal').box(0, 2.4, L * 0.23 + 0.01, L * 0.3, 0.5, 0.03, C('#c9a13a'), { faces: 's' }); // plaque
  const s = Math.min(1.9, (H - 3.6) / 4.2), y0 = 3.45, b = o.b('metal');
  b.push(new THREE.Matrix4().makeTranslation(0, y0, 0).multiply(new THREE.Matrix4().makeScale(s, s, s)));
  for (const x of [-0.18, 0.18]) { b.cyl(x, 0.02, 0, 0.95, [0.14, 0.12], 8, brD); b.box(x, 0.06, 0.08, 0.22, 0.12, 0.34, brD); }
  b.cyl(0, 0, 0.9, 1.95, [0.36, 0.3], 10, br);            // coat
  b.cyl(0, 0, 0.75, 1.1, [0.42, 0.36], 10, br);
  b.cyl(0, 0, 1.92, 2.08, 0.16, 8, brD);                  // neck + scarf
  b.box(0.12, 1.75, 0.27, 0.12, 0.45, 0.04, brD);
  b.blob(V(0, 2.28, 0), 0.2, 0.24, 0.21, br, 1);
  b.cyl(0, 0.02, 2.42, 2.5, [0.27, 0.25], 10, brD); b.box(0, 2.47, 0.16, 0.34, 0.04, 0.18, brD); // flat cap + peak
  b.tube(V(-0.32, 1.85, 0), V(-0.42, 1.2, 0.08), 0.08, 6, br);           // left arm down
  b.tube(V(0.32, 1.85, 0), V(0.55, 2.35, 0.25), 0.08, 6, br); b.tube(V(0.55, 2.35, 0.25), V(0.5, 2.9, 0.3), 0.075, 6, br); // right arm up
  b.cyl(0.5, 0.3, 2.85, 3.35, 0.09, 8, C('#a77a46'));                    // thermos
  b.pop();
  // flower wreaths + four bollards with chains
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.b('metal').cyl(x * (L / 2 - 0.6), z * (L / 2 - 0.6), 0, 0.9, 0.09, 8, C('#3f454c'));
  for (let i = 0; i < 5; i++) o.b('paint').blob(V(-0.8 + i * 0.4, 0.95, L * 0.32), 0.22, 0.14, 0.12, i % 2 ? C('#c62828') : C('#f4f3ef'), 0);
  o.light({ kind: 'accent', pos: V(0, 0.2, L * 0.45), target: V(0, 5, 0), power: 0.4, angle: 0.5 });
}

export function buildPlaza(o, def) {
  // Fanzone: artificial turf, goal wall (Torwand) with two holes, bouncy football, face-painting tent, flags
  const L = o.L, D = o.D, turf = C('#5aa04a');
  o.b('paint').box(0, 0.03, 0, L - 0.4, 0.06, D - 0.4, turf, { faces: 'tnsew' });
  for (let x = -L / 2 + 2; x < L / 2 - 1; x += 3) o.b('paint').box(x, 0.065, 0, 1.5, 0.005, D - 0.6, shade(turf, 1.08), { faces: 't' });
  // Torwand: board with holes (holes = dark discs), frame
  const tw = o.b('paint'), tz = -D / 2 + 2.2;
  tw.box(-L * 0.18, 1.6, tz, 4.5, 3.0, 0.2, C('#f4f3ef'));
  for (const [x, y] of [[-1.2, 0.8], [1.2, 2.3]]) o.b('paint').cyl(-L * 0.18 + x, tz + 0.11, y - 0.27, y + 0.27, 0.0, 3, C('#000'));
  for (const [x, y] of [[-1.2, 0.8], [1.2, 2.3]]) o.b('paint').push(new THREE.Matrix4().makeTranslation(-L * 0.18 + x, y, tz + 0.11).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))).cyl(0, 0, 0, 0.02, 0.28, 12, C('#15171b')).pop();
  o.b('paint').box(-L * 0.18, 1.6, tz - 0.12, 4.6, 0.1, 0.04, CLUB);
  // bouncy castle in ball form
  const br = Math.min(2.2, (o.H - 0.2) / 2), bc = V(L * 0.2, br, 0.5);
  o.b('fabric').blob(bc, br, br, br, C('#ffffff'), 2, (m) => (Math.abs(m.y) < 0.12 || Math.abs(m.x) < 0.1 ? C('#15171b') : C('#f4f3ef')));
  o.b('fabric').box(bc.x, 0.25, bc.z + br + 0.4, 2.6, 0.5, 1.0, CLUB);
  // face-painting pop-up tent
  const tx = -L * 0.3, tz2 = D / 2 - 3;
  o.b('fabric').push(new THREE.Matrix4().makeTranslation(tx, 0, tz2));
  o.b('fabric').tri(V(-1.5, 2.2, -1.5), V(1.5, 2.2, -1.5), V(0, 3.1, 0), V(0, 1, -1), C('#f4f3ef')); o.b('fabric').tri(V(1.5, 2.2, -1.5), V(1.5, 2.2, 1.5), V(0, 3.1, 0), V(1, 1, 0), CLUB);
  o.b('fabric').tri(V(1.5, 2.2, 1.5), V(-1.5, 2.2, 1.5), V(0, 3.1, 0), V(0, 1, 1), C('#f4f3ef')); o.b('fabric').tri(V(-1.5, 2.2, 1.5), V(-1.5, 2.2, -1.5), V(0, 3.1, 0), V(-1, 1, 0), CLUB);
  o.b('fabric').pop();
  for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]) o.b('metal').cyl(tx + x, tz2 + z, 0, 2.2, 0.035, 5, C('#c3c7cc'));
  o.b('paint').box(tx, 0.4, tz2 - 0.6, 1.6, 0.8, 0.6, C('#e9e6df'));
  // flag line + small goals
  for (let x = -L / 2 + 1; x < L / 2; x += 1.2) o.b('fabric').tri(V(x, 3.2, D / 2 - 0.4), V(x + 0.8, 3.2, D / 2 - 0.4), V(x + 0.4, 2.7, D / 2 - 0.4), V(0, 0, 1), (Math.round(x) & 1) ? CLUB : C('#f4f3ef'));
  o.b('metal').tube(V(-L / 2 + 0.5, 3.25, D / 2 - 0.4), V(L / 2 - 0.5, 3.25, D / 2 - 0.4), 0.02, 3, C('#c3c7cc'));
  for (const x of [-L / 2 + 0.5, L / 2 - 0.5]) o.b('metal').cyl(x, D / 2 - 0.4, 0, 3.3, 0.05, 5, C('#c3c7cc'));
  o.b('paint').box(L * 0.25, 0.6, -D / 2 + 1.5, 2.0, 0.05, 0.05, C('#f4f3ef'));
  void hash01; void atlasRect;
}
