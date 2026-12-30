// Chunk manager (CORE3D): merged geometry per material per CHUNK×CHUNK-tile chunk, rebuilt only for chunks whose pieces
// (or their direct neighbours, for seamless art) changed. Piece outputs are cached by a signature, so a rebuild only calls
// the builders of changed pieces and re-merges. Terrain per chunk ('terrain' builder or the vertex-coloured fallback).
// Seats from builders' ctx.seatSink are collected per chunk (world metres) and handed to the crowd via onSeats(key, seats).
import * as THREE from './three.js';
import { T, ZU, ROT_Y, CHUNK } from './scale.js';
import { builderFor, getBuilder, genericBuilder, genericMaterial, kindOfDef } from './registry.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _Y = new THREE.Vector3(0, 1, 0);
const ROOF_KINDS = new Set(['roof', 'pitch-roof', 'dome']);
/** roofs (stand roofs, pitch roof, dome): faded in top-down while a tool is active (renderer.js roofFade) */
export const isRoofDef = (d) => !!d && (ROOF_KINDS.has(d.look && d.look.kind) || (Array.isArray(d.tags) && d.tags.includes('roof')));
const hashStr = (s) => { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Normalise any builder output to {meshes:[{geometry, material, castShadow, receiveShadow, matrix?}], objects:[Object3D], pickBox, lights, space}. */
export function normalize(out) {
  const res = { meshes: [], objects: [], pickBox: null, lights: [], space: 'local', castShadow: true, receiveShadow: true };
  if (!out) return res;
  if (out.isObject3D) out = { group: out };
  res.space = out.space || 'local';
  if (out.castShadow === false) res.castShadow = false;
  if (out.receiveShadow === false) res.receiveShadow = false;
  if (out.pickBox) res.pickBox = out.pickBox;
  if (Array.isArray(out.lights)) res.lights = out.lights;
  const add = (geometry, material, o = {}) => { if (geometry && geometry.attributes && geometry.attributes.position) res.meshes.push({ geometry, material: material || genericMaterial, castShadow: o.castShadow ?? res.castShadow, receiveShadow: o.receiveShadow ?? res.receiveShadow, matrix: o.matrix || null }); };
  if (Array.isArray(out.parts)) for (const p of out.parts) if (p) add(p.geometry, p.material, p);
  if (out.geometries) {
    const it = out.geometries instanceof Map ? out.geometries.entries() : Array.isArray(out.geometries) ? out.geometries : Object.entries(out.geometries);
    for (const [mat, g] of it) for (const gg of Array.isArray(g) ? g : [g]) add(gg, typeof mat === 'string' ? (out.materials && out.materials[mat]) : mat);
  }
  if (out.group) {
    out.group.updateMatrixWorld(true);
    out.group.traverse((o) => {
      if (o.isInstancedMesh || o.isPoints || o.isLine || o.isSprite || (o.isMesh && Array.isArray(o.material))) { res.objects.push({ obj: o, M: o.matrixWorld.clone() }); return; }
      if (o.isMesh) add(o.geometry, o.material, { castShadow: o.castShadow || res.castShadow, receiveShadow: o.receiveShadow !== false, matrix: o.matrixWorld.clone() });
    });
  }
  if (Array.isArray(out.objects)) for (const o of out.objects) { o.updateMatrix(); res.objects.push({ obj: o, M: o.matrix.clone() }); }
  return res;
}

const attrSig = (g) => Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize).join(',') + (g.index ? '|i' : '|n');

const isArtResult = (o) => !!(o && !o.isObject3D && (o.geos || o.inst) && o.matrix);

export function createChunks({ scene, world, getCtx, onSeats, warn, getArt = () => null }) {
  const grid = world.grid;
  const root = new THREE.Group(); root.name = 'chunks'; scene.add(root);
  const chunks = new Map();            // key → {key, cx, cy, group, dirty, seats, boxes, lights}
  const cache = new Map();             // uid → {sig, out (normalized, local), seats(local), lights}
  const info = { builds: 0, ms: 0, chunks: 0, meshes: 0, pieces: 0, unknown: new Set() };
  let allDirty = true;
  let pickList = [];                   // [{uid, box (world Box3), z}]
  let lights = [];                     // [{position:Vector3, target:Vector3, kind, uid}]
  let changed = false;

  const keyOf = (cx, cy) => cx + ',' + cy;
  const chunkOfRec = (r) => (r.uid === '__pitch' ? 'pitch' : keyOf(Math.floor((r.x + r.w / 2) / CHUNK), Math.floor((r.y + r.h / 2) / CHUNK)));
  function chunk(key) {
    let c = chunks.get(key);
    if (!c) { const [cx, cy] = key === 'pitch' ? [NaN, NaN] : key.split(',').map(Number); c = { key, cx, cy, group: null, dirty: true, seats: [], boxes: [], lights: [] }; chunks.set(key, c); }
    return c;
  }
  function ensureChunks() {
    const nx = Math.ceil(grid.W / CHUNK), ny = Math.ceil(grid.H / CHUNK);
    for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) chunk(keyOf(cx, cy));
    chunk('pitch');
  }
  function dirtyRect(x0, y0, x1, y1, pad = 1) {
    for (const r of grid.pieces.values()) if (r.x < x1 + pad && r.x + r.w > x0 - pad && r.y < y1 + pad && r.y + r.h > y0 - pad) { cache.delete(r.uid); chunk(chunkOfRec(r)).dirty = true; }
  }
  function markAll(terrain = true) { allDirty = true; if (terrain) cache.clear(); for (const c of chunks.values()) c.dirty = true; }

  /** World change notifications (same events the 2D renderer subscribes to). */
  // night_ux – optimistic placement: an edit that only ADDS a few pieces to chunks that are already built shows each new
  // piece at once as its own small mesh (a "patch", ~1 ms) and defers the merged re-bake of that chunk + neighbours until
  // editing has been quiet for PATCH_QUIET_MS (a click no longer pays 10–40 ms of chunk merge in the next frame; rapid
  // building re-bakes once). Removals, moves, land changes rebuild immediately (they also drop the patches).
  const PATCH_MAX = 12, PATCH_QUIET_MS = 700, PATCH_CAP = 32;
  const Q_PATCH = typeof location === 'undefined' || new URLSearchParams(location.search).get('patch') !== '0';
  let patched = false;
  function patchAdd(list) {
    for (const r of list) { const c = chunks.get(chunkOfRec(r)); if (!c || !c.group || c.dirty || allDirty || (c.patches && c.patches.length >= PATCH_CAP)) return false; }
    const now = performance.now(), ctx = getCtx(), art = getArt();
    for (const r of list) {
      const c = chunk(chunkOfRec(r));
      cache.delete(r.uid);
      let g = null;
      try {
        const ent = buildPiece(r);
        if (ent.art) { if (art && art.assemble) g = art.assemble([ent.art], { lod }); }
        else {
          g = new THREE.Group();
          for (const m of ent.out.meshes) { const ms = new THREE.Mesh(m.geometry, m.material); ms.castShadow = m.castShadow; ms.receiveShadow = m.receiveShadow; ms.matrixAutoUpdate = false; ms.matrix.copy(ent.out.space === 'world' ? (m.matrix || _m.identity()) : (m.matrix ? new THREE.Matrix4().multiplyMatrices(ent.M, m.matrix) : ent.M)); ms.userData.sharedGeo = true; g.add(ms); }
        }
      } catch (e) { warn('patch', e); g = null; }
      if (!g) return false;
      g.name = 'patch:' + r.uid; g.matrixAutoUpdate = false; g.updateMatrixWorld(true);
      if (g.userData && g.userData.setLOD) g.userData.setLOD(lod);
      root.add(g); (c.patches || (c.patches = [])).push(g);
      c.deferUntil = now + PATCH_QUIET_MS;
      // neighbours (end caps, seams) re-bake with the deferred pass too
      for (const q of grid.pieces.values()) if (q.x < r.x + r.w + 1 && q.x + q.w > r.x - 1 && q.y < r.y + r.h + 1 && q.y + q.h > r.y - 1 && q.uid !== r.uid) { cache.delete(q.uid); const qc = chunk(chunkOfRec(q)); qc.deferUntil = now + PATCH_QUIET_MS; }
    }
    // any pending deferral restarts with the latest edit
    for (const c of chunks.values()) if (c.deferUntil) c.deferUntil = Math.max(c.deferUntil, now + PATCH_QUIET_MS);
    patched = true; info.patches = (info.patches || 0) + list.length;
    return true;
  }
  function dropPatches(c) {
    if (!c.patches) return;
    for (const g of c.patches) { root.remove(g); if (!noDispose) g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh && o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); }); }
    c.patches = null;
  }
  function onWorld(ev) {
    if (ev.type === 'edit') {
      if (ev.resized || ev.landChanged) { markAll(); return; }
      if (ev.added && ev.added.length && ev.added.length <= PATCH_MAX && !(ev.removed && ev.removed.length) && !(ev.changed && ev.changed.length) && Q_PATCH && patchAdd(ev.added)) return;
      for (const r of [...(ev.added || []), ...(ev.removed || []), ...(ev.changed || [])]) {
        cache.delete(r.uid); chunk(chunkOfRec(r)).dirty = true;
        dirtyRect(r.x, r.y, r.x + r.w, r.y + r.h, 1);
      }
    } else if (ev.type === 'hide') {
      for (const u of ev.uids || []) { const r = grid.pieces.get(u); if (r) chunk(chunkOfRec(r)).dirty = true; else markAll(false); }
    }
  }

  // ---------------------------------------------------------------- pieces
  function pitchRec() {
    const pt = grid.pitch; if (!pt) return null;
    if ([...grid.pieces.values()].some((r) => !r.kind.overPitch && r.x === pt.x && r.y === pt.y && /pitch|feld|rasen/.test(r.id))) return null;
    return { uid: '__pitch', id: '__pitch', x: pt.x, y: pt.y, w: pt.w, h: pt.h, rot: 0, z: 0, height: 0, building: false, kind: { flat: true, seats: 0 },
      def: { id: '__pitch', name: 'Spielfeld', cat: 'pitch', footprint: [pt.w, pt.h], height: 0, flat: true, look: { kind: 'pitch' } }, src: null };
  }
  function sigOf(r, ctx) { return [r.id, r.rot, r.x, r.y, r.z, r.building ? 1 : 0, r.src && r.src.build > 0 ? 1 : 0, ctx.quality, ctx.lod, ctx.sigExtra ? ctx.sigExtra(r) : ''].join('|'); }
  function pieceMatrix(r) {
    const fp = (r.def && r.def.footprint) || [r.w, r.h];
    _v.set((r.x + r.w / 2) * T, r.z * ZU, (r.y + r.h / 2) * T);
    _q.setFromAxisAngle(_Y, ROT_Y[r.rot & 3]);
    return new THREE.Matrix4().compose(_v, _q, _s);
  }
  function buildPiece(r) {
    const ctx = getCtx();
    const sig = sigOf(r, ctx);
    const hit = cache.get(r.uid); if (hit && hit.sig === sig) return hit;
    if (hit) disposeOut(hit);
    const def = r.def || { id: r.id };
    const fn = builderFor(def);
    if (!fn) info.unknown.add(kindOfDef(def));
    const seats = [];
    // seatSink: (x,y,z,yaw,info) in local metres, or one world-space record {x,y,z,yaw,uid,…} (ART3D's Out.seat)
    const c = { ...ctx, rec: r, variant: typeof r.uid === 'number' ? r.uid : hashStr(r.uid), neighbors: (x, y) => grid.occupants(x, y), pitchRect: grid.pitch, world,
      seatSink: (x, y, z, yaw = 0, o) => seats.push(typeof x === 'object' && x ? { world: x } : [x, y, z, yaw, o || null]) };
    const piece = { ...(r.src || {}), uid: r.uid, id: r.id, x: r.x, y: r.y, rot: r.rot, z: r.z };
    let out;
    try { out = (fn || genericBuilder)(def, piece, c); }
    catch (e) { warn('build:' + kindOfDef(def), e); seats.length = 0; out = genericBuilder(def, piece, c); }
    if (isArtResult(out) && getArt() && getArt().assemble) {
      const ent = { sig, art: out, out: { meshes: [], objects: [], lights: [], space: 'world' }, seats, M: new THREE.Matrix4(), r };
      cache.set(r.uid, ent); info.pieces++; return ent;
    }
    const n = normalize(out);
    const ent = { sig, out: n, seats, M: n.space === 'world' ? new THREE.Matrix4() : pieceMatrix(r), r };
    cache.set(r.uid, ent); info.pieces++;
    return ent;
  }
  function disposeOut(ent) {
    if (noDispose) return;
    /* builder geometries may be shared; GPU buffers re-upload if reused, so freeing is safe */
    for (const m of ent.out.meshes) if (!m.geometry.userData.shared) m.geometry.dispose();
    if (ent.art) for (const g of Object.values(ent.art.geos || {})) g.dispose();
  }
  let noDispose = false;

  // ---------------------------------------------------------------- terrain
  const COLS = { owned: '#7fae62', forSale: '#9cbf7c', grass: '#8fa874', locked: '#76905f', pitch: '#6aa851' };
  function tileKind(x, y) {
    if (grid.inPitch(x, y)) return 'pitch';
    const p = grid.plotInfo(x, y);
    if (!p) return 'locked';
    if (p.owned) return 'owned';
    return p.buyable ? 'forSale' : 'grass';
  }
  function terrain(c, ctx) {
    const x0 = c.cx * CHUNK, y0 = c.cy * CHUNK, x1 = Math.min(grid.W, x0 + CHUNK), y1 = Math.min(grid.H, y0 + CHUNK);
    const tb = getBuilder('terrain');
    if (tb) {
      try { const n = normalize(tb({ x0, y0, x1, y1, tileKind, plotInfo: grid.plotInfo, W: grid.W, H: grid.H, pitch: grid.pitch }, null, { ...ctx, tileKind })); n.space = 'world'; return n; }
      catch (e) { warn('terrain', e); }
    }
    const pf = ctx.plotFill;
    const pos = [], col = [], nrm = [], uv = [], cc = new THREE.Color();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = tileKind(x, y);
      let hex = COLS[k]; if (pf && k !== 'pitch') { try { hex = pf(k) || hex; } catch {} }
      cc.setStyle(hex); const v = 0.96 + ((hashStr(x + ':' + y) & 15) / 15) * 0.07; cc.multiplyScalar(v);
      const X0 = x * T, X1 = X0 + T, Z0 = y * T, Z1 = Z0 + T;
      pos.push(X0, 0, Z0, X0, 0, Z1, X1, 0, Z1, X0, 0, Z0, X1, 0, Z1, X1, 0, Z0);
      for (let i = 0; i < 6; i++) { col.push(cc.r, cc.g, cc.b); nrm.push(0, 1, 0); uv.push(0, 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return { meshes: [{ geometry: g, material: genericMaterial, castShadow: false, receiveShadow: true, matrix: null, own: true }], objects: [], lights: [], space: 'world' };
  }

  // ---------------------------------------------------------------- chunk build
  function recsOf(c) {
    const hid = world.hidden && world.hidden.size ? world.hidden : null;
    const out = [];
    if (c.key === 'pitch') { const p = pitchRec(); if (p) out.push(p); return out; }
    for (const r of grid.pieces.values()) if (chunkOfRec(r) === c.key && !(hid && hid.has(r.uid))) out.push(r);
    return out;
  }
  function buildChunk(c) {
    const ctx = getCtx();
    const buckets = new Map();      // material.uuid|sig|shadow → {material, list:[geometry], cast, recv}
    const group = new THREE.Group(); group.name = 'chunk:' + c.key;
    const seats = [], boxes = [], lts = [];
    const temp = [], arts = [], roofArts = [];
    const push = (m, M) => {
      let g = m.geometry.clone(); temp.push(g);
      if (m.matrix) g.applyMatrix4(m.matrix);
      if (M) g.applyMatrix4(M);
      for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k];
      const key = m.material.uuid + '|' + attrSig(g) + '|' + (m.castShadow ? 1 : 0) + (m.receiveShadow ? 1 : 0);
      let b = buckets.get(key); if (!b) buckets.set(key, (b = { material: m.material, list: [], cast: m.castShadow, recv: m.receiveShadow }));
      b.list.push(g);
    };
    if (c.key !== 'pitch') { const tr = terrain(c, ctx); for (const m of tr.meshes) { push(m, null); if (m.own) m.geometry.dispose(); } for (const { obj, M: L } of tr.objects) { obj.matrixAutoUpdate = false; obj.matrix.copy(L); group.add(obj); } }
    for (const r of recsOf(c)) {
      const ent = buildPiece(r), M = ent.M;
      if (ent.art) {
        (isRoofDef(r.def) ? roofArts : arts).push(ent.art);
        for (const s of ent.seats) seats.push(s.world ? s.world : { x: s[0], y: s[1], z: s[2], yaw: s[3], uid: r.uid, id: r.id });
        for (const L of ent.art.lights || []) if (L.pos) lts.push({ position: L.pos.clone(), target: (L.target || L.pos).clone(), kind: L.kind === 'spot' || L.kind === 'flood' || L.kind === 'mast' ? 'flood' : L.kind, power: L.power, uid: r.uid });
        if (r.uid !== '__pitch') boxes.push({ uid: r.uid, box: ent.art.pickBox ? ent.art.pickBox.clone() : new THREE.Box3(new THREE.Vector3(r.x * T, r.z * ZU, r.y * T), new THREE.Vector3((r.x + r.w) * T, (r.z + Math.max(0.05, r.height)) * ZU, (r.y + r.h) * T)), z: r.z });
        continue;
      }
      for (const m of ent.out.meshes) push(m, ent.out.space === 'world' ? null : M);
      for (const { obj, M: L } of ent.out.objects) { obj.matrixAutoUpdate = false; if (ent.out.space !== 'world') obj.matrix.copy(M).multiply(L); else obj.matrix.copy(L); obj.castShadow = obj.castShadow || false; group.add(obj); }
      for (const [x, y, z, yaw, o] of ent.seats) { _v.set(x, y, z).applyMatrix4(M); seats.push({ x: _v.x, y: _v.y, z: _v.z, yaw: yaw + (ent.out.space === 'world' ? 0 : ROT_Y[r.rot & 3]), uid: r.uid, id: r.id, ...(o || {}) }); }
      for (const L of ent.out.lights) { const p = new THREE.Vector3(...L.position).applyMatrix4(M), t = new THREE.Vector3(...(L.target || [0, 0, 0])).applyMatrix4(M); lts.push({ position: p, target: t, kind: L.kind || 'flood', uid: r.uid }); }
      if (r.uid !== '__pitch') {
        let bx;
        if (ent.out.pickBox) bx = ent.out.pickBox.clone().applyMatrix4(M);
        else bx = new THREE.Box3(new THREE.Vector3(r.x * T, r.z * ZU, r.y * T), new THREE.Vector3((r.x + r.w) * T, (r.z + Math.max(0.05, r.height)) * ZU, (r.y + r.h) * T));
        boxes.push({ uid: r.uid, box: bx, z: r.z });
      }
    }
    let meshes = 0;
    for (const b of buckets.values()) {
      let g;
      try { g = b.list.length === 1 ? b.list[0] : THREE.mergeGeometries(b.list, false); } catch (e) { warn('merge', e); g = null; }
      if (!g) { for (const gg of b.list) { const ms = new THREE.Mesh(gg, b.material); ms.castShadow = b.cast; ms.receiveShadow = b.recv; ms.matrixAutoUpdate = false; group.add(ms); meshes++; } continue; }
      if (g !== b.list[0]) for (const gg of b.list) gg.dispose();
      g.computeBoundingSphere(); g.computeBoundingBox();
      const ms = new THREE.Mesh(g, b.material); ms.castShadow = b.cast; ms.receiveShadow = b.recv; ms.matrixAutoUpdate = false;
      group.add(ms); meshes++;
    }
    c.setLOD = null;
    // roofs are assembled into their own sub-group (userData.roof) so the renderer can fade them in top-down while building
    const lodFns = [], anims = [];
    for (const [list, roof] of [[arts, false], [roofArts, true]]) {
      if (!list.length) continue;
      try {
        const ag = getArt().assemble(list, { lod }); if (roof) { ag.userData.roof = true; ag.name += ':roofs'; }
        group.add(ag); if (ag.userData && ag.userData.setLOD) lodFns.push(ag.userData.setLOD); anims.push(...((ag.userData && ag.userData.anim) || [])); meshes += ag.children.length;
      } catch (e) { warn('assemble', e); }
    }
    if (lodFns.length) c.setLOD = lodFns.length === 1 ? lodFns[0] : (l) => { for (const f of lodFns) f(l); };
    if (arts.length || roofArts.length) c.anim = anims;
    group.matrixAutoUpdate = false; group.updateMatrixWorld(true);
    if (c.group) { root.remove(c.group); disposeGroup(c.group); }
    dropPatches(c); c.deferUntil = 0;
    c.group = group; root.add(group);
    c.seats = seats; c.boxes = boxes; c.lights = lts; c.dirty = false; c.meshes = meshes;
    // night_ux: a rebuild whose seats are unchanged (path/kiosk/tree edit in a stand chunk, LOD/light rebuilds) skips the
    // crowd's per-chunk strip rebuild (6–12 ms per chunk on the late arena); rebuildAll() clears the signatures
    const ss = seatSig(seats);
    if (onSeats && seatSigs.get(c.key) !== ss) { seatSigs.set(c.key, ss); try { onSeats(c.key, seats); } catch (e) { warn('onSeats', e); } }
  }
  const seatSigs = new Map();
  function seatSig(seats) {
    let h = 2166136261 ^ seats.length;
    const mix = (v) => { h ^= v | 0; h = Math.imul(h, 16777619); };
    const hs = (v) => (v == null ? 7 : typeof v === 'number' ? v * 64 : hashStr(v));
    for (const s of seats) {
      if (Array.isArray(s)) { for (let i = 0; i < s.length; i++) mix(hs(s[i])); continue; }   // compact [x,y,z,yaw,uid,kind]
      mix(s.x * 64); mix(s.y * 64); mix(s.z * 64); mix(s.yaw * 1024); mix(hs(s.uid)); mix(hs(s.id)); mix(hs(s.kind)); mix(hs(s.team)); mix(s.away === true ? 3 : s.away === false ? 5 : 1);
    }
    return seats.length + ':' + (h >>> 0);
  }
  // merged meshes own their geometry; instanced meshes share prototype geometry (only their instance buffers are freed)
  function disposeGroup(g) { if (noDispose) return; g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh && o.geometry) o.geometry.dispose(); }); }
  let lod = 0;
  function setLOD(l) { if (l === lod) return false; lod = l; for (const c of chunks.values()) { if (c.setLOD) c.setLOD(l); if (c.patches) for (const g of c.patches) if (g.userData && g.userData.setLOD) g.userData.setLOD(l); } return true; }

  /** Rebuild dirty chunks within a time budget (ms). Returns true if anything was rebuilt. */
  function update(budget = 8) {
    if (allDirty) { ensureChunks(); allDirty = false; }
    // drop pieces' cache entries that no longer exist
    if (cache.size > grid.pieces.size + 4) for (const u of [...cache.keys()]) if (u !== '__pitch' && !grid.pieces.has(u)) { disposeOut(cache.get(u)); cache.delete(u); }
    const t0 = performance.now(); let n = 0;
    // deferred re-bakes (optimistic placement patches) once editing has been quiet
    for (const c of chunks.values()) if (c.deferUntil && t0 >= c.deferUntil) { c.deferUntil = 0; c.dirty = true; }
    const wasPatched = patched;
    if (patched) { patched = false; changed = true; if (!chunksDirty()) return true; }
    for (const c of chunks.values()) {
      if (!c.dirty) continue;
      if (n && performance.now() - t0 > budget) break;
      buildChunk(c); n++;
    }
    if (n) {
      info.builds += n; info.ms = +(performance.now() - t0).toFixed(1); changed = true;
      pickList = []; lights = []; let m = 0;
      for (const c of chunks.values()) { pickList.push(...c.boxes); lights.push(...c.lights); m += c.meshes || 0; }
      info.chunks = chunks.size; info.meshes = m;
    }
    return n > 0 || wasPatched;
  }
  const chunksDirty = () => { for (const c of chunks.values()) if (c.dirty) return true; return false; };
  const pending = () => { for (const c of chunks.values()) if (c.dirty) return true; return allDirty; };
  /** a deferred re-bake is waiting (patches on screen) */
  const deferred = () => { for (const c of chunks.values()) if (c.deferUntil) return true; return false; };
  function takeChanged() { const c = changed; changed = false; return c; }

  /** Ray (THREE.Ray) vs per-piece pick boxes; topmost (highest z, then nearest) wins → uid | null. */
  function pick(ray) {
    let best = null, bz = -Infinity, bd = Infinity; const hit = new THREE.Vector3();
    for (const p of pickList) if (ray.intersectBox(p.box, hit)) { const d = hit.distanceTo(ray.origin); if (p.z > bz || (p.z === bz && d < bd)) { bz = p.z; bd = d; best = p.uid; } }
    return best;
  }
  function boxOf(uid) { for (const p of pickList) if (p.uid === uid) return p.box; return null; }
  function rebuildAll(dispose = true) { noDispose = !dispose; try { rebuildAll0(); } finally { noDispose = false; } }
  function rebuildAll0() { seatSigs.clear(); for (const c of chunks.values()) { dropPatches(c); c.deferUntil = 0; } for (const c of chunks.values()) { if (c.group) { root.remove(c.group); disposeGroup(c.group); c.group = null; } } for (const e of cache.values()) disposeOut(e); cache.clear(); markAll(); }

  /** drop a cache entry that isn't a grid piece (renderer's shader pre-compile builds one off-screen) */
  function forget(uid) { const e = cache.get(uid); if (e) { disposeOut(e); cache.delete(uid); } }
  return { root, onWorld, update, pending, deferred, forget, takeChanged, pick, boxOf, info, markAll, rebuildAll, buildPiece, pieceMatrix, tileKind, setLOD, get lod() { return lod; },
    get lights() { return lights; }, get chunks() { return chunks; }, seatsOf: (key) => (chunks.get(key) || {}).seats || [] };
}
