// Terrain (CORE3D calls it per chunk): buildTerrain({x0, y0, x1, y1, tileKind(x,y), W, H, pitch}, ctx) → {group, space:'world'}.
// Grass is seamless (the grass shader varies colour/detail by WORLD position, so no tile grid is visible).
// owned → full colour · forSale → slightly desaturated · grass/locked → more desaturated + darker.
// A post-and-rail fence runs along the owned boundary. Chunks on the map edge add countryside outside the map
// (patchwork fields, hedgerows, tree clumps) so the stadium sits in a landscape instead of on a slab.
import { Out } from '../out.js';
import { V, C } from '../geo.js';
import { T, hash01 } from '../units.js';

const MAT = { owned: 'grass', forSale: 'grassBuy', grass: 'grassOff', locked: 'grassOff' };

export function buildTerrain(rect, ctx = {}, assembleFn) {
  const { x0, y0, x1, y1 } = rect, tk = rect.tileKind || ctx.tileKind || (() => 'owned'), W = rect.W || x1, H = rect.H || y1;
  const o = new Out({ id: '__terrain', footprint: [0, 0], height: 0, look: { kind: 'terrain' } }, { x: 0, y: 0, rot: 0, z: 0, uid: '__terrain' }, ctx);
  const quad = (key, X0, Z0, X1, Z1, col) => o.b(key).quad(V(X0, 0, Z0), V(X1, 0, Z0), V(X1, 0, Z1), V(X0, 0, Z1), V(0, 1, 0), col || C('#ffffff'), [[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]]);
  // merge horizontal runs of the same kind (fewer triangles)
  for (let y = y0; y < y1; y++) {
    let run = null, rx = x0;
    for (let x = x0; x <= x1; x++) {
      const k = x < x1 ? tk(x, y) : null, m = k === 'pitch' ? null : MAT[k] || 'grassOff';
      if (x < x1 && m === run) continue;
      if (run) quad(run, rx * T, y * T, x * T, (y + 1) * T);
      run = x < x1 ? m : null; rx = x;
    }
  }
  // owned-land fence (posts at tile corners, two rails), on the owned side
  const own = (x, y) => tk(x, y) === 'owned', soft = (x, y) => { const k = tk(x, y); return k === 'pitch'; };
  const m = o.b('wood'), post = C('#7a5c40'), rail = C('#9a7a58');
  const seg = (ax, az, bx, bz, nx, nz) => {
    m.box(ax + nx * 0.25, 0.55, az + nz * 0.25, 0.12, 1.1, 0.12, post);
    for (const yy of [0.45, 0.95]) m.box((ax + bx) / 2 + nx * 0.25, yy, (az + bz) / 2 + nz * 0.25, Math.abs(bx - ax) + 0.06, 0.07, Math.abs(bz - az) + 0.06, rail);
  };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (!own(x, y)) continue;
    const X = x * T, Z = y * T;
    if (!own(x, y - 1) && !soft(x, y - 1)) seg(X, Z, X + T, Z, 0, 1);
    if (!own(x, y + 1) && !soft(x, y + 1)) seg(X, Z + T, X + T, Z + T, 0, -1);
    if (!own(x - 1, y) && !soft(x - 1, y)) seg(X, Z, X, Z + T, 1, 0);
    if (!own(x + 1, y) && !soft(x + 1, y)) seg(X + T, Z, X + T, Z + T, -1, 0);
  }
  // countryside beyond the map edge (only chunks on the edge), in 24 m cells, 8 cells deep
  const S = 48, depth = 5, cols = ['#ffffff', '#f7f9f2', '#f1f4ea', '#ffffff', '#f5f3e4', '#eef1e4'];
  const cell = (i, j) => {
    const r = hash01(i, j, 77), col = C(cols[Math.floor(r * cols.length)]), X0 = i * S, Z0 = j * S;
    const ploughed = false;
    quad(ploughed ? 'dirt' : 'grassOff', X0, Z0, X0 + S, Z0 + S, ploughed ? C('#d9c7a4') : col);
    if (hash01(i, j, 5) < 0.3) for (let k = 0; k < 8; k++) o.inst('shrub', [X0 + (k + 0.5) * S / 8, 0, Z0, k, [3.2, 1.6, 1.3]], C('#557a3c'));
    if (hash01(i, j, 6) < 0.45) {
      const n = 4 + Math.floor(hash01(i, j, 8) * 8);
      for (let k = 0; k < n; k++) {
        const x = X0 + hash01(i, j, k, 1) * S, z = Z0 + hash01(i, j, k, 2) * S, s = 2.2 + hash01(i, j, k, 3) * 2.2;
        o.inst('trunk', [x, 0, z, 0, [2.4, s * 1.1, 2.4]], C('#6b5240'));
        o.inst('crown', [x, s * 1.6, z, hash01(i, j, k, 4) * 6, [s, s * 0.9, s]], C(['#4f7a3a', '#5b8a43', '#45703a', '#638f46'][k % 4]));
      }
    }
  };
  if (ctx.scenery === false) { const res = o.finish(); return assembleFn ? { group: assembleFn([res]), space: 'world', castShadow: false } : res; }
  const mx0 = 0, mz0 = 0, mx1 = W * T, mz1 = H * T, X0 = x0 * T, X1 = x1 * T, Z0 = y0 * T, Z1 = y1 * T;
  const ci = (v) => Math.floor(v / S);
  if (x0 === 0) for (let j = ci(Z0); j < Math.ceil(Z1 / S); j++) for (let i = -depth; i < 0; i++) cell(i, j);
  if (x1 >= W) for (let j = ci(Z0); j < Math.ceil(Z1 / S); j++) for (let i = Math.ceil(mx1 / S); i < Math.ceil(mx1 / S) + depth; i++) cell(i, j);
  if (y0 === 0) for (let i = ci(X0); i < Math.ceil(X1 / S); i++) for (let j = -depth; j < 0; j++) cell(i, j);
  if (y1 >= H) for (let i = ci(X0); i < Math.ceil(X1 / S); i++) for (let j = Math.ceil(mz1 / S); j < Math.ceil(mz1 / S) + depth; j++) cell(i, j);
  if (x0 === 0 && y0 === 0) for (let i = -depth; i < 0; i++) for (let j = -depth; j < 0; j++) cell(i, j);
  if (x1 >= W && y0 === 0) for (let i = Math.ceil(mx1 / S); i < Math.ceil(mx1 / S) + depth; i++) for (let j = -depth; j < 0; j++) cell(i, j);
  if (x0 === 0 && y1 >= H) for (let i = -depth; i < 0; i++) for (let j = Math.ceil(mz1 / S); j < Math.ceil(mz1 / S) + depth; j++) cell(i, j);
  if (x1 >= W && y1 >= H) for (let i = Math.ceil(mx1 / S); i < Math.ceil(mx1 / S) + depth; i++) for (let j = Math.ceil(mz1 / S); j < Math.ceil(mz1 / S) + depth; j++) cell(i, j);
  void mx0; void mz0;
  const res = o.finish();
  if (assembleFn) return { group: assembleFn([res]), space: 'world', castShadow: false };
  return res;
}
