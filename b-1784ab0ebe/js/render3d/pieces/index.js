// ART3D entry point. CORE3D: `registerAll(registerBuilder)` (or use BUILDERS directly), `assemble(results)` per chunk,
// `getMaterials()` + `setLighting(mats, {night})`, `buildPitch()`, `buildTerrain()`. See README.md in this folder.
import * as THREE from '../core/three.js';
import { Out } from './out.js';
import { syncClub } from './club.js';
import { getMaterials, setLighting, NO_SHADOW } from './materials.js';
import { getProtos } from './protos.js';
import { mergeGeos, C } from './geo.js';
import { T, ZU, fpOf } from './units.js';
import { buildStraight, buildCorner, buildBoxes, buildAufstock, aufstockRows, topOpen, aufstockable } from './kinds/stands.js';
import { buildRoof } from './kinds/roofs.js';
import { buildMast } from './kinds/masts.js';
import { buildLot, buildPath } from './kinds/ground.js';
import { buildTree, buildDeco, buildFlag, buildStatue, buildPlaza } from './kinds/nature.js';
import { buildBuilding, buildStall, buildBooth, buildTent, buildTransit, buildGate } from './kinds/buildings.js';
import { buildSeatPiece, buildBoard, buildScreen } from './kinds/boards.js';
import { buildPad, buildPool, buildWheel, buildTower, buildPitchRoof, buildHalo, buildDome, buildPitchSkin } from './kinds/spectacle.js';
export { buildPitch } from './kinds/pitch.js';
import { ENDGAME } from './kinds/endgame.js';
import { buildTerrain as terrainImpl } from './kinds/terrain.js';
/** Terrain per chunk rect (CORE3D: {x0,y0,x1,y1,tileKind,W,H,pitch}) → {group, space:'world'}. */
export const buildTerrain = (rect, ctx = {}) => terrainImpl(rect, ctx, (list) => assemble(list, { mats: ctx.mats }));
export { T, ZU, ROT_Y, pieceMatrix, pickBoxOf, fpOf, tileToWorld, fieldOf } from './units.js';
export { getMaterials, setLighting, getProtos };
export { ANIM_U } from './materials.js';
export { domeLift } from './kinds/spectacle.js';

// endgame pieces (250k arc) have their own art by id, whatever look.kind the catalog gives them
const wrap = (fn) => (def, piece, ctx) => { syncClub(ctx); const o = new Out(def, piece, ctx); (ENDGAME[def.id] || fn)(o, def, piece, ctx || {}); return o.finish(); };

export const BUILDERS = {
  stand: wrap((o, def, p, ctx) => withAufstock(o, def, p, ctx, buildStraight(o, def, p, ctx))),
  terrace: wrap((o, def, p, ctx) => withAufstock(o, def, p, ctx, buildStraight(o, def, p, ctx))),
  corner: wrap((o, def, p, ctx) => buildCorner(o, def, p, ctx)),
  box: wrap((o, def, p, ctx) => buildBoxes(o, def, p, ctx)),
  roof: wrap(buildRoof), mast: wrap(buildMast), lot: wrap(buildLot), path: wrap(buildPath),
  tree: wrap(buildTree), deco: wrap(buildDeco), flag: wrap(buildFlag), statue: wrap(buildStatue), plaza: wrap(buildPlaza),
  building: wrap(buildBuilding), stall: wrap(buildStall), booth: wrap(buildBooth), tent: wrap(buildTent), transit: wrap(buildTransit), gate: wrap(buildGate),
  seat: wrap(buildSeatPiece), board: wrap(buildBoard), screen: wrap(buildScreen),
  pad: wrap(buildPad), pool: wrap(buildPool), wheel: wrap(buildWheel), tower: wrap(buildTower),
  'pitch-roof': wrap(buildPitchRoof), halo: wrap(buildHalo), dome: wrap(buildDome), 'pitch-skin': wrap(buildPitchSkin),
  generic: wrap(genericBlock),
};
/** Laden „Aufstockung“: extra rows on topmost straight stands without a roof (ctx.state.shop; chunk sig: sigExtra). */
function withAufstock(o, def, p, ctx, sec) {
  const n = aufstockRows(ctx && ctx.state);
  if (n > 0 && aufstockable(def) && topOpen(ctx, def, p)) buildAufstock(o, def, p, ctx, sec, n);
}
export { aufstockRows, aufstockable };
/** look.kind that a def resolves to (corner flag wins over 'stand'). */
export function kindOf(def) {
  const k = def.look?.kind || 'generic';
  if (def.corner && (k === 'stand' || k === 'corner' || k === 'terrace')) return 'corner';
  return BUILDERS[k] ? k : 'generic';
}
/** CORE3D hook: registerAll(registerBuilder) registers every kind. */
export function registerAll(registerBuilder) { for (const [k, fn] of Object.entries(BUILDERS)) registerBuilder(k, fn); }
/** Convenience: build one piece by its def. */
export function buildPiece(def, piece, ctx) { return BUILDERS[kindOf(def)](def, piece, ctx || {}); }

function genericBlock(o, def) {
  const L = o.L - 0.6, D = o.D - 0.6, H = Math.max(2.5, o.H * 0.8);
  o.b('plaster').box(0, H / 2, 0, L, H, D, C('#d8d3c8'));
  o.b('paint').box(0, H + 0.15, 0, L + 0.3, 0.3, D + 0.3, C('#5b6068'));
  o.b('glass').box(0, H * 0.55, D / 2 + 0.02, L * 0.8, Math.min(1.6, H * 0.4), 0.04, C('#ffffff'), { faces: 's' });
}

// ------------------------------------------------------------------ assembly (gallery + CORE3D chunk helper)
/**
 * assemble(results, {mats, protos, lod}) → THREE.Group with ONE mesh per material key (merged, world space) and
 * InstancedMeshes per proto × LOD. group.userData: {setLOD(l), lights[], anim[], stats{calls, tris, instances}}.
 */
export function assemble(results, opts = {}) {
  const mats = opts.mats || getMaterials(), protos = opts.protos || getProtos();
  const group = new THREE.Group(); group.name = 'art3d-chunk';
  const byMat = new Map(), byProto = new Map(), lights = [], anim = [];
  for (const r of results) {
    if (!r) continue;
    for (const [k, g] of Object.entries(r.geos || {})) { if (!byMat.has(k)) byMat.set(k, []); byMat.get(k).push({ geo: g, m: r.matrix }); }
    for (const it of r.inst || []) { if (!byProto.has(it.proto)) byProto.set(it.proto, []); byProto.get(it.proto).push(it); }
    lights.push(...(r.lights || [])); anim.push(...(r.anim || []));
  }
  let tris = 0, instances = 0;
  for (const [k, list] of byMat) {
    const g = mergeGeos(list); if (!g) continue;
    const mat = mats[k] || mats.paint;
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'm:' + k;
    mesh.castShadow = !NO_SHADOW.has(k); mesh.receiveShadow = k !== 'flag';   // waving cloth vs the static shadow map = stripes
    if (k === 'glassT' || k === 'water' || k === 'smoke' || k === 'steamK') mesh.renderOrder = 2;
    if (k === 'glow' || k === 'pulse') { mesh.renderOrder = 3; mesh.castShadow = false; mesh.receiveShadow = false; }
    group.add(mesh); tris += g.attributes.position.count / 3;
  }
  const lodSets = [];
  for (const [key, list] of byProto) {
    const P = protos[key]; if (!P) continue;
    const set = [];
    P.lods.forEach((geo, l) => {
      if (!geo) { set.push(null); return; }
      const im = new THREE.InstancedMesh(geo, mats[P.mat] || mats.paint, list.length);
      list.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c || C('#ffffff')); });
      if (!im.instanceColor) im.setColorAt(0, C('#ffffff'));
      im.castShadow = !!P.cast && l < 2; im.receiveShadow = true; im.name = `i:${key}:${l}`;
      im.computeBoundingSphere(); im.computeBoundingBox?.();
      if (P.mat === 'glow') im.renderOrder = 3;
      group.add(im); set.push(im);
    });
    instances += list.length;
    lodSets.push({ key, set, n: list.length, tris: P.lods.map((g) => (g ? g.attributes.position.count / 3 : 0)) });
  }
  let lod = -1;
  const setLOD = (l) => {
    if (l === lod) return; lod = l;
    for (const s of lodSets) s.set.forEach((m, i) => { if (m) m.visible = i === Math.min(l, s.set.length - 1); });
  };
  setLOD(opts.lod ?? 0);
  const stats = () => {
    let calls = 0, t = tris;
    group.traverse((o) => { if ((o.isMesh) && o.visible) calls++; });
    for (const s of lodSets) { const g = s.tris[Math.min(lod, s.set.length - 1)]; t += g * s.n; }
    return { calls, tris: Math.round(t), instances, materials: byMat.size, protos: byProto.size };
  };
  group.userData = { setLOD, lights, anim, stats, get lod() { return lod; } };
  return group;
}

export const _units = { T, ZU, fpOf };
