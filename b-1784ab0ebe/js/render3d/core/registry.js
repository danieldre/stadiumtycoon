// Builder registry (CORE3D ↔ ART3D) + the tidy generic fallback art.
//
// registerBuilder(kind, fn): kind = a catalog look.kind ('stand', 'roof', …), 'id:<pieceId>' for a per-piece override,
// or the special kinds 'pitch' (the fixed pitch rect, def.footprint = [w,h]) and 'terrain' (see chunks.js).
// fn(def, piece, ctx) → output (any of):
//   { group: THREE.Object3D }                       meshes/instanced meshes in PIECE-LOCAL metres (see below)
//   { parts: [{ geometry, material, castShadow? }] }  or  { geometries: Map(material → geometry | geometry[]) | [[material, geometry]…] }
//   + optional: pickBox: THREE.Box3 (local), castShadow (default true), receiveShadow (default true),
//               lights: [{ position:[x,y,z], target:[x,y,z], kind:'flood' }] (local), space: 'world' (already in world metres)
// Local space: origin at the centre of the UNROTATED footprint (def.footprint [fw, fh] tiles → X ∈ ±fw·T/2, Z ∈ ±fh·T/2),
// Y = 0 at the piece's base (z·ZU), the piece's front (rot 0 = south) faces +Z. CORE applies rotation + placement.
// ctx = { T, ZU, THREE, theme, state, neighbors(x,y) → recs, seatSink(x,y,z,yaw,info?) (local metres), lod (0 hi / 1 low),
//         night (0..1), quality ('high'|'low'), rec (grid record: uid,x,y,w,h,rot,z,height,kind,building), variant (int) }
// Builders must be pure + deterministic (same input → same output); chunks rebuild by calling them again.
// Geometry is cloned before transform/merge, so builders may return cached/shared geometries and materials.
import * as THREE from './three.js';
import { T, ZU } from './scale.js';

const builders = new Map();
export function registerBuilder(kind, fn) { if (typeof fn === 'function') builders.set(kind, fn); return () => builders.delete(kind); }
export function builderFor(def) {
  if (!def) return null;
  return builders.get('id:' + def.id) || (def.variantOf && builders.get('id:' + def.variantOf)) || builders.get(kindOfDef(def)) || null;
}
export const getBuilder = (k) => builders.get(k) || null;
export const builderKinds = () => [...builders.keys()];
export function kindOfDef(def) {
  if (!def) return 'building';
  if (def.look && def.look.kind) return def.look.kind;
  if (def.id === '__pitch') return 'pitch';
  if (def.cat === 'path' || def.walk || def.walkable) return 'path';
  return 'building';
}

// ------------------------------------------------------------------ generic fallback (vertex colours, one material)
export const genericMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 });
genericMaterial.name = 'core:generic';
const MAT_COL = { glass: '#9fb4c4', brick: '#a65a3f', concrete: '#bcb7ab', wood: '#a37a52', metal: '#9aa3ab', plastic: '#4c86c6', gold: '#d4af37',
  fabric: '#e9e4da', modern: '#cfd4da', led: '#30343a', stone: '#c8c2b5', bronze: '#8c6239', steel: '#8f98a3', grass: '#6f9a55' };
const PATH_COL = { trampelpfad: '#b59a72', kiesweg: '#c9bda5', pflaster: '#a9a39a', promenade: '#d8d1c3' };
const tmpC = new THREE.Color();
function shade(hex, k) { tmpC.set(hex); return tmpC.clone().multiplyScalar(k); }

/** Box with a colour attribute (+uv), positioned by its min corner in local metres. */
function box(x0, y0, z0, w, h, d, col) {
  const g = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
  return paint(g, col);
}
function paint(g, col) {
  const c = col instanceof THREE.Color ? col : new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const merged = (list) => {
  const mixed = list.some((g) => g.index) && list.some((g) => !g.index);
  const src = mixed ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list;
  return { parts: [{ geometry: src.length === 1 ? src[0] : THREE.mergeGeometries(src, false), material: genericMaterial }] };
};

function seatRake(def, ctx, fw, fh, H, col) {
  // stepped rake: rows rise towards the back (−Z), front (+Z) low; seats emitted on every tread for the crowd
  const W = fw * T, D = fh * T, list = [];
  const upper = !!(def.stack || (def.tags || []).includes('tier2'));
  const rows = Math.max(2, Math.min(28, Math.round(D / 0.8)));
  const rd = D / rows, riser = (H * 0.9) / rows;
  const conc = new THREE.Color(MAT_COL[def.look && def.look.mat] || MAT_COL.concrete);
  const seat = new THREE.Color(col);
  for (let i = 0; i < rows; i++) {
    const z1 = D / 2 - i * rd, h = (i + 1) * riser + (upper ? H * 0.1 : 0.15);
    list.push(box(-W / 2, 0, z1 - rd, W, h, rd, shade(conc, 0.82 + 0.18 * (i % 2))));
    list.push(box(-W / 2 + 0.2, h, z1 - rd + 0.15, W - 0.4, 0.22, rd * 0.42, seat));
    if (ctx.seatSink && def.seats) {
      const n = Math.max(1, Math.round(W / 0.55));
      for (let k = 0; k < n; k++) ctx.seatSink(-W / 2 + (k + 0.5) * (W / n), h + 0.2, z1 - rd * 0.55, 0, { row: i });
    }
  }
  list.push(box(-W / 2, 0, -D / 2 - 0.3, W, H + 0.8, 0.3, shade(conc, 0.7)));   // back wall
  if (upper) list.push(box(-W / 2, 0, -D / 2, 0.6, H * 0.12, 0.6, shade(conc, 0.6)), box(W / 2 - 0.6, 0, -D / 2, 0.6, H * 0.12, 0.6, shade(conc, 0.6)));
  return merged(list);
}

function generic(def, piece, ctx) {
  const kind = kindOfDef(def), fp = def.footprint || [1, 1], fw = fp[0] || 1, fh = fp[1] || 1;
  const W = fw * T, D = fh * T, H = Math.max(0.05, (+def.height || 0) * ZU);
  const mat = (def.look && def.look.mat) || 'concrete';
  const team = (ctx.theme && ctx.theme.team) || {};
  const club = team.seatReal || team.primary || team.home || '#c8414b';
  const base = MAT_COL[mat] || MAT_COL.concrete;
  if (kind === 'pitch') {
    // striped grass + white lines, slightly raised
    const list = [], n = 12, sw = W / n;
    for (let i = 0; i < n; i++) list.push(box(-W / 2 + i * sw, 0, -D / 2, sw, 0.08, D, i % 2 ? '#5f9a47' : '#6aa851'));
    const L = (x, z, w, d) => list.push(box(x, 0.08, z, w, 0.02, d, '#f4f6f0'));
    const m = 3, lw = 0.15;
    L(-W / 2 + m, -D / 2 + m, W - 2 * m, lw); L(-W / 2 + m, D / 2 - m - lw, W - 2 * m, lw);
    L(-W / 2 + m, -D / 2 + m, lw, D - 2 * m); L(W / 2 - m - lw, -D / 2 + m, lw, D - 2 * m); L(-lw / 2, -D / 2 + m, lw, D - 2 * m);
    return { ...merged(list), castShadow: false };
  }
  if (kind === 'path' || def.flat || !(+def.height)) {
    const col = PATH_COL[def.id] || (kind === 'lot' ? '#55585c' : base);
    const list = [box(-W / 2, 0, -D / 2, W, 0.06, D, col)];
    if (kind === 'lot') for (let i = 1; i < fw * 2; i++) list.push(box(-W / 2 + i * T / 2 - 0.06, 0.06, -D / 2 + 0.5, 0.12, 0.01, D * 0.42, '#e8e8e0'));
    return { ...merged(list), castShadow: false };
  }
  switch (kind) {
    case 'stand': case 'terrace': case 'corner': case 'seat': case 'box':
      return seatRake(def, ctx, fw, fh, H, kind === 'terrace' ? '#8a8f96' : club);
    case 'tree': {
      const v = ((ctx.variant || 0) % 7) / 7;
      return merged([box(-0.3, 0, -0.3, 0.6, H * 0.4, 0.6, '#6b4a2e'), paint(new THREE.IcosahedronGeometry(Math.min(W, D) * 0.42 * (0.85 + v * 0.3), 0).translate(0, H * 0.62, 0), shade('#4f7d3a', 0.85 + v * 0.3))]);
    }
    case 'mast': {
      const out = merged([box(-0.35, 0, -0.35, 0.7, H, 0.7, '#9aa3ab'), box(-1.6, H - 1.2, -0.4, 3.2, 1.6, 0.8, '#d8dde3')]);
      out.lights = [{ position: [0, H, 0.5], target: [0, 0, 30], kind: 'flood' }];
      return out;
    }
    case 'roof': {
      const y = H, list = [box(-W / 2, y - 0.4, -D / 2, W, 0.4, D, shade(base, 0.9))];
      for (let x = -W / 2 + 0.3; x < W / 2; x += Math.max(4, W / 4)) list.push(box(x, 0, -D / 2, 0.4, y, 0.4, '#8f98a3'));
      return merged(list);
    }
    case 'stall': case 'booth': case 'tent': case 'gate': case 'transit': case 'building': default: {
      const list = [box(-W / 2 + 0.3, 0, -D / 2 + 0.3, W - 0.6, H, D - 0.6, base), box(-W / 2 + 0.1, H, -D / 2 + 0.1, W - 0.2, Math.min(0.5, H * 0.15), D - 0.2, shade(base, 0.7))];
      if (H > 2.5) list.push(box(-W / 2 + 0.6, H * 0.55, D / 2 - 0.31, W - 1.2, Math.min(1.2, H * 0.2), 0.04, '#33404e'));
      if (kind === 'stall') list.push(box(-W / 2 + 0.2, H * 0.7, D / 2 - 0.3, W - 0.4, 0.15, 1.2, club));
      return merged(list);
    }
  }
}
export const genericBuilder = generic;
