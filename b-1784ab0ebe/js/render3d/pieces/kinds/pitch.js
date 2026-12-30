// The pitch (logic rect 16×8 tiles = 120 × 60 m): striped turf with every line (texture), goals with nets,
// corner flags, dugouts + technical area on the north touchline, fourth-official desk, painted board ring.
// buildPitch(rect{x,y,w,h} in tiles, ctx) → BuildResult (same shape as piece builders; assemble() it with the rest).
import * as THREE from '../../core/three.js';
import { Out } from '../out.js';
import { V, C, shade } from '../geo.js';
import { CLUB, AWAY } from '../club.js';
import { T, fieldOf } from '../units.js';
import { getMaterials } from '../materials.js';
import { pitchTexture } from '../textures.js';

export function buildPitch(rect, ctx = {}) {
  const def = { id: '__pitch', footprint: [rect.w, rect.h], height: 0, look: { kind: 'pitch' } };
  const o = new Out(def, { x: rect.x, y: rect.y, rot: 0, z: 0, uid: -1 }, ctx);
  const W = rect.w * T, Hm = rect.h * T, F = fieldOf(W, Hm), hl = F.l / 2, hw = F.w / 2;
  const mats = ctx.mats || getMaterials();
  if (!mats.pitch.map || mats.pitch.userData.key !== `${W}x${Hm}`) {
    mats.pitch.map = pitchTexture(W, Hm); mats.pitch.userData.key = `${W}x${Hm}`; mats.pitch.needsUpdate = true;
    mats.pitch.polygonOffset = true; mats.pitch.polygonOffsetFactor = -1; mats.pitch.polygonOffsetUnits = -1;
  }
  o.b('pitch').quad(V(-W / 2, 0.02, -Hm / 2), V(W / 2, 0.02, -Hm / 2), V(W / 2, 0.02, Hm / 2), V(-W / 2, 0.02, Hm / 2), V(0, 1, 0), C('#ffffff'), [[0, 1], [1, 1], [1, 0], [0, 0]]);
  const white = C('#f6f6f2');
  // goals: posts/crossbar (0.12 m), net frame, nets (roof, back, sides) – 7.32 × 2.44, 2 m deep
  for (const s of [-1, 1]) {
    const gx = s * hl, gw = 3.66, gh = 2.44, d1 = 0.9, d2 = 2.0, P = (d, y, z) => V(gx + s * d, y, z);
    const m = o.b('paint');
    for (const z of [-gw, gw]) m.cyl(gx, z, 0, gh, 0.06, 8, white);
    m.tube(P(0, gh, -gw - 0.06), P(0, gh, gw + 0.06), 0.06, 8, white);
    const st = o.b('metal'), sc = C('#d0d3d6');
    for (const z of [-gw, gw]) { st.tube(P(0, gh, z), P(d1, gh - 0.1, z), 0.025, 5, sc); st.tube(P(d1, gh - 0.1, z), P(d2, 0.02, z), 0.025, 5, sc); st.tube(P(0, 0.02, z), P(d2, 0.02, z), 0.02, 4, sc); }
    st.tube(P(d1, gh - 0.1, -gw), P(d1, gh - 0.1, gw), 0.025, 5, sc); st.tube(P(d2, 0.02, -gw), P(d2, 0.02, gw), 0.025, 5, sc);
    const u = (mm) => mm / 1.5, n = o.b('net'), nw = C('#ffffff');
    n.quad(P(0, gh, -gw), P(0, gh, gw), P(d1, gh - 0.1, gw), P(d1, gh - 0.1, -gw), V(0, 1, 0), nw, [[0, 0], [u(7.32), 0], [u(7.32), u(d1)], [0, u(d1)]]);
    n.quad(P(d1, gh - 0.1, -gw), P(d1, gh - 0.1, gw), P(d2, 0.02, gw), P(d2, 0.02, -gw), V(s, 0.4, 0), nw, [[0, 0], [u(7.32), 0], [u(7.32), u(2.6)], [0, u(2.6)]]);
    for (const z of [-gw, gw]) n.quad(P(0, 0.02, z), P(0, gh, z), P(d1, gh - 0.1, z), P(d2, 0.02, z), V(0, 0, Math.sign(z)), nw, [[0, 0], [0, u(gh)], [u(d1), u(gh)], [u(d2), 0]]);
  }
  // corner flags
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const fx = sx * hl, fz = sz * hw;
    o.b('paint').cyl(fx, fz, 0, 1.6, 0.022, 5, C('#f2f2ee'));
    o.b('fabric').quad(V(fx, 1.6, fz), V(fx + 0.45 * -sx, 1.52, fz + 0.05), V(fx + 0.45 * -sx, 1.24, fz + 0.05), V(fx, 1.3, fz), V(0, 0, 1), C('#f2c12e'));
  }
  // board ring (painted ads; the LED-Bande piece upgrades it). Sides at hw + 2.4 m, ends at hl + 4.5 m, corner gaps.
  const side = Hm / 2 - hw, end = W / 2 - hl, zb = hw + Math.max(1.6, Math.min(6, side - 1.2)), xb = hl + Math.max(2, Math.min(5, end - 1.5)), hb = 0.9;
  const hasDug = side >= 4.5, dx = Math.min(14, hl * 0.28);
  const board = (a, b, inward) => {
    const len = a.distanceTo(b), mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a).normalize();
    const yaw = Math.atan2(dir.x, dir.z) + Math.PI / 2;
    o.b('paint').push(new THREE.Matrix4().makeTranslation(mid.x, 0, mid.z).multiply(new THREE.Matrix4().makeRotationY(yaw)));
    o.b('paint').box(0, hb / 2, 0, len, hb, 0.1, C('#6a7078'));
    o.b('paint').box(0, hb / 2, -0.25, len, 0.05, 0.05, C('#8b9198'));
    o.b('paint').box(0, 0.05, 0.35 * Math.sign(1), len, 0.02, 0.6, C('#256b2f'), { faces: 't' });
    o.b('paint').pop();
    const off = inward.clone().multiplyScalar(0.07), p0 = a.clone().add(off), p1 = b.clone().add(off);
    const right = V(inward.z, 0, -inward.x), flip = b.clone().sub(a).dot(right) < 0;
    const u0 = (Math.abs(a.x) + Math.abs(a.z)) / 48 * (flip ? -1 : 1), u1 = u0 + (flip ? -len : len) / 48;
    o.b('led').quad(p0.clone().setY(0.05), p1.clone().setY(0.05), p1.clone().setY(hb), p0.clone().setY(hb), inward, C('#d8d8d8'), [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
  };
  for (const s of [-1, 1]) {
    board(V(-hl + 3, 0, s * zb), V(hl - 3, 0, s * zb), V(0, 0, -s));
    board(V(s * xb, 0, -zb + 3), V(s * xb, 0, -4.5), V(-s, 0, 0)); board(V(s * xb, 0, 4.5), V(s * xb, 0, zb - 3), V(-s, 0, 0));
    // camera/photographer strip behind the goal: low boards angled
    board(V(s * xb, 0, -4.5), V(s * (xb + 0.8), 0, 4.5), V(-s, 0, 0));
  }
  // dugouts (north = −z): curved acrylic shells over padded benches, home + away
  if (hasDug) for (const s of [-1, 1]) {
    const cx = s * dx, z0 = -hw - 2.2, len = 8, dep = 1.9;
    o.b('concrete').box(cx, 0.08, z0 - dep / 2, len + 0.4, 0.16, dep + 0.2, C('#9e9a92'));
    const sh = o.b('glassT'), segs = 6;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 0.62, a1 = ((i + 1) / segs) * Math.PI * 0.62, r = dep, P = (a) => [z0 - dep + Math.sin(a) * r * 0.95, 0.16 + Math.cos(a) * 2.1];
      const [za, ya] = P(a0), [zb2, yb] = P(a1);
      sh.quad(V(cx - len / 2, ya, za), V(cx + len / 2, ya, za), V(cx + len / 2, yb, zb2), V(cx - len / 2, yb, zb2), V(0, 1, 1), C('#d7e4ec'));
    }
    o.b('paint').box(cx, 1.15, z0 - dep + 0.05, len, 2.1, 0.1, C('#2b2f35'));
    for (const e of [-1, 1]) o.b('paint').box(cx + e * len / 2, 1.1, z0 - dep / 2, 0.08, 2.0, dep, C('#2b2f35'));
    for (let i = 0; i < 12; i++) o.inst('seatPad', [cx - len / 2 + 0.4 + i * 0.65, 0.16, z0 - dep + 0.55, 0, 1], s < 0 ? CLUB : AWAY);
  }
  // fourth official desk + halfway TV camera position
  if (hasDug) { o.b('paint').box(0, 0.45, -hw - 3.0, 1.6, 0.9, 0.7, C('#2b2f35')); o.b('metal').box(0, 1.2, -hw - 3.6, 0.5, 0.4, 0.8, C('#1c1f24')); }
  void shade;
  return o.finish();
}
