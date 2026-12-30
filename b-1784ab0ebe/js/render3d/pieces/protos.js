// Instanced prototypes (anything repeated: seats, cars, trees, lamps, bikes, flood lamps, people-free props).
// PROTOS[key] = { mat: material key, lods: [geo0 (close), geo1 (mid), geo2|null (far)], cast }.
// Geometry is white/neutral with baked shading; the instance colour tints it.
import * as THREE from '../core/three.js';
import { GeoBuilder, V, C, shade } from './geo.js';

const W1 = C('#ffffff');
const g = (fn) => { const b = new GeoBuilder(); fn(b); return b.geometry(); };
let P = null;

export function getProtos() {
  if (P) return P;
  P = {};
  // ---------------------------------------------------------------- seats (origin = floor under the seat, front = +z)
  const legs = C('#8a8f96');
  P.seat = { mat: 'seat', cast: false, lods: [
    g((b) => { // moulded shell seat: pan + curved back (2 facets) + pedestal
      b.box(0, 0.42, 0.04, 0.44, 0.06, 0.38, W1);
      b.quad(V(-0.22, 0.45, -0.15), V(0.22, 0.45, -0.15), V(0.21, 0.72, -0.2), V(-0.21, 0.72, -0.2), V(0, 0.2, 1), W1);
      b.quad(V(-0.21, 0.72, -0.2), V(0.21, 0.72, -0.2), V(0.19, 0.86, -0.18), V(-0.19, 0.86, -0.18), V(0, 0, 1), W1);
      b.quad(V(-0.22, 0.45, -0.19), V(0.22, 0.45, -0.19), V(0.21, 0.72, -0.24), V(-0.21, 0.72, -0.24), V(0, -0.2, -1), shade(W1, 0.7));
      b.box(0, 0.2, -0.04, 0.06, 0.4, 0.06, legs);
    }),
    g((b) => { b.box(0, 0.44, 0.02, 0.44, 0.08, 0.4, W1); b.box(0, 0.66, -0.18, 0.42, 0.42, 0.05, W1); }),
    null,
  ] };
  P.seatPad = { mat: 'seat', cast: false, lods: [
    g((b) => { b.box(0, 0.38, 0.03, 0.52, 0.16, 0.46, W1); b.box(0, 0.72, -0.2, 0.5, 0.58, 0.12, W1); b.box(-0.27, 0.55, 0, 0.05, 0.12, 0.42, shade(W1, 0.5)); b.box(0.27, 0.55, 0, 0.05, 0.12, 0.42, shade(W1, 0.5)); }),
    g((b) => { b.box(0, 0.4, 0.03, 0.52, 0.2, 0.46, W1); b.box(0, 0.72, -0.2, 0.5, 0.58, 0.12, W1); }),
    null,
  ] };
  P.chairFold = { mat: 'seat', cast: true, lods: [ // wooden folding chair (Klappstuhl)
    g((b) => { b.box(0, 0.45, 0, 0.42, 0.04, 0.4, W1); b.box(0, 0.75, -0.19, 0.42, 0.22, 0.03, W1);
      b.beam(V(-0.19, 0, 0.18), V(-0.19, 0.9, -0.2), 0.03, 0.03, shade(W1, 0.8)); b.beam(V(0.19, 0, 0.18), V(0.19, 0.9, -0.2), 0.03, 0.03, shade(W1, 0.8));
      b.beam(V(-0.19, 0, -0.18), V(-0.19, 0.45, 0.16), 0.03, 0.03, shade(W1, 0.8)); b.beam(V(0.19, 0, -0.18), V(0.19, 0.45, 0.16), 0.03, 0.03, shade(W1, 0.8)); }),
    g((b) => { b.box(0, 0.45, 0, 0.42, 0.05, 0.4, W1); b.box(0, 0.7, -0.19, 0.42, 0.4, 0.04, W1); b.box(0, 0.22, 0, 0.36, 0.44, 0.03, shade(W1, 0.8)); }),
    null,
  ] };
  // ---------------------------------------------------------------- cars (origin = ground centre, front = +x, 4.4 m)
  const glassC = C('#1d2630'), tyre = C('#111214'), lightC = C('#ffe6b0'), tail = C('#9a1b1b');
  const carHi = (style) => g((b) => {
    const L = style === 'van' ? 4.8 : style === 'small' ? 3.8 : 4.4, Wd = style === 'van' ? 1.9 : 1.78, hb = style === 'van' ? 1.35 : 0.62;
    b.box(0, 0.32 + hb / 2, 0, L, hb, Wd, W1, { ao: 0.9 });
    // cabin with sloped screens
    const cy = 0.32 + hb, ch = style === 'van' ? 0.6 : 0.55, cf = style === 'van' ? L / 2 - 0.5 : L * 0.2, cb = style === 'van' ? -L / 2 + 0.1 : -L * 0.32, hw = Wd / 2 - 0.08;
    const top = [V(cf - 0.55, cy + ch, -hw + 0.1), V(cf - 0.55, cy + ch, hw - 0.1), V(cb + 0.35, cy + ch, hw - 0.1), V(cb + 0.35, cy + ch, -hw + 0.1)];
    b.quad(top[0], top[1], top[2], top[3], V(0, 1, 0), W1);
    b.quad(V(cf, cy, -hw), V(cf, cy, hw), top[1], top[0], V(1, 1, 0), glassC);
    b.quad(V(cb, cy, -hw), V(cb, cy, hw), top[2], top[3], V(-1, 1, 0), glassC);
    b.quad(V(cf, cy, hw), V(cb, cy, hw), top[2], top[1], V(0, 0.2, 1), glassC);
    b.quad(V(cf, cy, -hw), V(cb, cy, -hw), top[3], top[0], V(0, 0.2, -1), glassC);
    for (const x of [L / 2 - 0.85, -L / 2 + 0.8]) for (const z of [-Wd / 2 + 0.12, Wd / 2 - 0.12]) b.cyl(x, z, -0.12, 0.12, 0.33, 8, tyre, { phase: 0 }).p;
    b.box(L / 2 + 0.01, 0.62, 0.6, 0.04, 0.14, 0.32, lightC); b.box(L / 2 + 0.01, 0.62, -0.6, 0.04, 0.14, 0.32, lightC);
    b.box(-L / 2 - 0.01, 0.68, 0.62, 0.04, 0.12, 0.28, tail); b.box(-L / 2 - 0.01, 0.68, -0.62, 0.04, 0.12, 0.28, tail);
  });
  // tyres are drawn as vertical cylinders → rotate: make wheels as boxes instead (cheaper, reads right from above)
  const carHi2 = (style) => g((b) => {
    const L = style === 'van' ? 4.8 : style === 'small' ? 3.8 : 4.4, Wd = style === 'van' ? 1.9 : 1.78, hb = style === 'van' ? 1.3 : 0.6;
    for (const x of [L / 2 - 0.85, -L / 2 + 0.8]) for (const z of [-Wd / 2 + 0.11, Wd / 2 - 0.11]) b.box(x, 0.33, z, 0.66, 0.66, 0.22, tyre, { ao: 1 });
    b.box(0, 0.3 + hb / 2, 0, L, hb, Wd, W1, { ao: 0.75 });
    const cy = 0.3 + hb, ch = style === 'van' ? 0.55 : 0.52, cf = style === 'van' ? L / 2 - 0.45 : L * 0.18, cb = style === 'van' ? -L / 2 + 0.05 : -L * 0.34, hw = Wd / 2 - 0.06;
    const t0 = V(cf - 0.6, cy + ch, -hw + 0.12), t1 = V(cf - 0.6, cy + ch, hw - 0.12), t2 = V(cb + 0.3, cy + ch, hw - 0.12), t3 = V(cb + 0.3, cy + ch, -hw + 0.12);
    b.quad(t0, t1, t2, t3, V(0, 1, 0), W1);
    b.quad(V(cf, cy, -hw), V(cf, cy, hw), t1, t0, V(1, 0.8, 0), glassC);
    b.quad(V(cb, cy, -hw), V(cb, cy, hw), t2, t3, V(-1, 0.8, 0), glassC);
    b.quad(V(cf, cy, hw), V(cb, cy, hw), t2, t1, V(0, 0.15, 1), glassC);
    b.quad(V(cf, cy, -hw), V(cb, cy, -hw), t3, t0, V(0, 0.15, -1), glassC);
    b.box(L / 2 + 0.01, 0.62, 0.6, 0.03, 0.13, 0.3, lightC); b.box(L / 2 + 0.01, 0.62, -0.6, 0.03, 0.13, 0.3, lightC);
    b.box(-L / 2 - 0.01, 0.7, 0.62, 0.03, 0.12, 0.26, tail); b.box(-L / 2 - 0.01, 0.7, -0.62, 0.03, 0.12, 0.26, tail);
  });
  void carHi;
  const carLo = (L, Wd, h) => g((b) => { b.box(0, 0.5, 0, L, 0.6, Wd, W1, { faces: 'tnsew' }); b.box(-0.2, 1.1, 0, L * 0.5, 0.5, Wd - 0.15, shade(W1, 0.55), { faces: 'tnsew' }); void h; });
  P.car = { mat: 'car', cast: true, lods: [carHi2('sedan'), carLo(4.4, 1.78), carLo(4.4, 1.78)] };
  P.carSmall = { mat: 'car', cast: true, lods: [carHi2('small'), carLo(3.8, 1.7), carLo(3.8, 1.7)] };
  P.van = { mat: 'car', cast: true, lods: [carHi2('van'), carLo(4.8, 1.9), carLo(4.8, 1.9)] };
  // ---------------------------------------------------------------- trees (origin = ground; unit size: crown radius ~1)
  // crowns: overlapping smooth lobes, sunlit top / shaded underside baked in (instance colour tints the leaf tone)
  const lobes = [[0, 0.05, 0, 1, 0.92], [0.46, -0.22, 0.18, 0.68, 0.6], [-0.42, -0.2, 0.3, 0.66, 0.6], [0.08, -0.25, -0.5, 0.64, 0.58], [-0.25, 0.42, -0.12, 0.58, 0.52], [0.3, 0.38, 0.22, 0.55, 0.5], [-0.05, -0.55, 0.05, 0.55, 0.42]];
  const leafShade = (v) => shade(W1, 0.55 + 0.45 * Math.max(0, Math.min(1, v.y * 0.55 + 0.55)));
  const crown = (detail, n) => g((b) => { lobes.slice(0, n).forEach(([x, y, z, r, ry], i) => b.blobSmooth(V(x, y, z), r, ry, r, (v) => shade(leafShade(v), 1 - 0.18 * Math.abs(y)), detail, 0.22, i + 1)); });
  P.crown = { mat: 'foliage', cast: true, lods: [crown(1, 7), crown(1, 3), crown(0, 2)] };
  P.trunk = { mat: 'bark', cast: true, lods: [
    g((b) => { b.cyl(0, 0, 0, 1, [0.16, 0.1], 7, W1, { top: false }); b.tube(V(0, 0.7, 0), V(0.35, 1.05, 0.1), 0.05, 5, W1); b.tube(V(0, 0.75, 0), V(-0.3, 1.05, -0.15), 0.05, 5, W1); }),
    g((b) => b.cyl(0, 0, 0, 1, [0.16, 0.1], 5, W1, { top: false })), null] };
  P.conifer = { mat: 'foliage', cast: true, lods: [g((b) => { for (let i = 0; i < 4; i++) b.cyl(0, 0, 0.25 + i * 0.2, 0.55 + i * 0.2, [0.5 - i * 0.1, 0.06], 8, shade(W1, 0.8 + i * 0.06)); }), g((b) => b.cyl(0, 0, 0.2, 1, [0.45, 0.02], 6, W1)), null] };
  P.shrub = { mat: 'foliage', cast: true, lods: [g((b) => { b.blobSmooth(V(0, 0.5, 0), 1, 0.6, 1, leafShade, 1, 0.25); b.blobSmooth(V(0.45, 0.4, 0.1), 0.6, 0.45, 0.6, leafShade, 1, 0.25, 3); }), g((b) => b.blobSmooth(V(0, 0.5, 0), 1, 0.6, 1, leafShade, 1, 0.2)), null] };
  // ---------------------------------------------------------------- street furniture
  const steel = C('#59616b');
  P.lampPost = { mat: 'metal', cast: true, lods: [
    g((b) => { b.cyl(0, 0, 0, 0.5, 0.12, 8, steel); b.cyl(0, 0, 0.5, 6.2, [0.08, 0.055], 8, steel); b.tube(V(0, 6.1, 0), V(0.75, 6.35, 0), 0.04, 5, steel); b.box(0.85, 6.33, 0, 0.62, 0.1, 0.28, steel); }),
    g((b) => { b.cyl(0, 0, 0, 6.2, 0.08, 4, steel); b.box(0.45, 6.33, 0, 1, 0.1, 0.25, steel); }), null] };
  P.lampHead = { mat: 'lamp', cast: false, lods: [g((b) => b.box(0.85, 6.26, 0, 0.5, 0.04, 0.22, W1, { faces: 'b', bottom: true })), g((b) => b.box(0.85, 6.26, 0, 0.5, 0.04, 0.22, W1, { faces: 'b', bottom: true })), null] };
  P.lampGlow = { mat: 'glow', cast: false, lods: [g((b) => b.quad(V(-1, 0.06, -1), V(1, 0.06, -1), V(1, 0.06, 1), V(-1, 0.06, 1), V(0, 1, 0), W1, [[0, 0], [1, 0], [1, 1], [0, 1]])), g((b) => b.quad(V(-1, 0.06, -1), V(1, 0.06, -1), V(1, 0.06, 1), V(-1, 0.06, 1), V(0, 1, 0), W1, [[0, 0], [1, 0], [1, 1], [0, 1]])), null] };
  P.bike = { mat: 'metal', cast: true, lods: [g((b) => {
    const k = C('#2b2f36');
    for (const x of [-0.55, 0.55]) { for (let i = 0; i < 10; i++) { const a0 = i / 10 * Math.PI * 2, a1 = (i + 1) / 10 * Math.PI * 2; b.beam(V(x + Math.cos(a0) * 0.33, 0.35 + Math.sin(a0) * 0.33, 0), V(x + Math.cos(a1) * 0.33, 0.35 + Math.sin(a1) * 0.33, 0), 0.04, 0.04, k); } }
    b.beam(V(-0.55, 0.35, 0), V(0, 0.4, 0), 0.04, 0.04, W1); b.beam(V(0, 0.4, 0), V(0.45, 0.85, 0), 0.04, 0.04, W1); b.beam(V(-0.55, 0.35, 0), V(-0.2, 0.85, 0), 0.04, 0.04, W1); b.beam(V(-0.2, 0.85, 0), V(0.45, 0.85, 0), 0.04, 0.04, W1); b.beam(V(0.55, 0.35, 0), V(0.45, 0.95, 0), 0.04, 0.04, W1);
    b.box(-0.2, 0.9, 0, 0.22, 0.05, 0.1, k); b.box(0.45, 0.98, 0, 0.05, 0.04, 0.5, k);
  }), g((b) => { b.box(0, 0.5, 0, 1.6, 0.6, 0.06, W1); }), null] };
  P.floodLamp = { mat: 'lamp', cast: false, lods: [g((b) => { b.box(0, 0, 0, 0.9, 0.6, 0.12, W1, { faces: 'stnew' }); }), g((b) => b.box(0, 0, 0, 0.9, 0.6, 0.12, W1, { faces: 's' })), g((b) => b.box(0, 0, 0, 0.9, 0.6, 0.12, W1, { faces: 's' }))] };
  P.bulb = { mat: 'lamp', cast: false, lods: [g((b) => b.blob(V(0, 0, 0), 0.12, 0.12, 0.12, W1, 0)), g((b) => b.blob(V(0, 0, 0), 0.12, 0.12, 0.12, W1, 0)), null] };
  P.umbrella = { mat: 'fabric', cast: true, lods: [g((b) => { b.cyl(0, 0, 0, 2.3, 0.03, 5, shade(W1, 0.6)); for (let i = 0; i < 8; i++) { const a0 = i / 8 * Math.PI * 2, a1 = (i + 1) / 8 * Math.PI * 2; b.tri(V(0, 2.55, 0), V(Math.cos(a0) * 1.4, 2.1, Math.sin(a0) * 1.4), V(Math.cos(a1) * 1.4, 2.1, Math.sin(a1) * 1.4), V(0, 1, 0), i & 1 ? W1 : shade(W1, 0.92)); } }), g((b) => b.cyl(0, 0, 2.1, 2.55, [1.4, 0], 6, W1)), null] };
  P.drone = { mat: 'neon', cast: false, lods: [g((b) => { b.box(0, 0, 0, 0.5, 0.12, 0.5, W1); for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]]) b.cyl(x, z, 0.06, 0.08, 0.16, 6, W1); }), g((b) => b.box(0, 0, 0, 0.6, 0.12, 0.6, W1)), null] };
  P.gondola = { mat: 'paint', cast: true, lods: [g((b) => { b.box(0, -2.2, 0, 2.2, 2.1, 2.4, W1); b.box(0, -2, 1.21, 1.9, 1.0, 0.02, C('#2a3440'), { faces: 's' }); b.box(0, -2, -1.21, 1.9, 1.0, 0.02, C('#2a3440'), { faces: 'n' }); b.box(0, -1.05, 0, 0.12, 2.1, 0.12, C('#59616b')); b.box(0, 0, 0, 0.7, 0.3, 0.4, C('#59616b')); }), g((b) => b.box(0, -2.2, 0, 2.2, 2.1, 2.4, W1)), null] };
  P.cabin = { mat: 'paint', cast: true, lods: [g((b) => { b.box(0, -1.6, 0, 2.4, 2.2, 1.8, W1); b.box(0, -1.4, 0.91, 2.0, 1.0, 0.02, C('#2a3440'), { faces: 's' }); b.box(0, -1.4, -0.91, 2.0, 1.0, 0.02, C('#2a3440'), { faces: 'n' }); b.box(0, -0.2, 0, 0.15, 0.6, 0.15, C('#59616b')); }), g((b) => b.box(0, -1.6, 0, 2.4, 2.2, 1.8, W1)), null] };
  return P;
}
