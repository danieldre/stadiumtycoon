// Grid occupancy index over state.world. LOGIC owns state.world.pieces; the grid re-syncs from it (diff by uid).
import { footprintFor } from '../render/core/iso.js';
import { kindOf, canStackOn } from './kinds.js';

export const DEFAULT_PLOT = 8;

export function plotKeyList(owned) {
  const out = new Set();
  if (!owned) return out;
  if (owned instanceof Set) owned = [...owned];
  if (Array.isArray(owned)) {
    for (const o of owned) {
      if (typeof o === 'string') out.add(o.replace(/\s/g, ''));
      else if (Array.isArray(o)) out.add(o[0] + ',' + o[1]);
      else if (o && typeof o === 'object' && 'px' in o) out.add(o.px + ',' + o.py);
      else if (o && typeof o === 'object' && 'x' in o) out.add(o.x + ',' + o.y);
    }
  } else if (typeof owned === 'object') {
    for (const k of Object.keys(owned)) if (owned[k]) out.add(k.replace(/\s/g, ''));
  }
  return out;
}

export function createGrid(catalogLookup) {
  const g = {
    W: 0, H: 0, plot: DEFAULT_PLOT, version: 0, pitch: null, building: 0,
    owned: new Set(),
    pieces: new Map(),        // uid -> rec
    tiles: [],                // index -> array of uids (bottom..top) | null
    defOf: catalogLookup,
  };

  function rec(p) {
    const def = g.defOf(p.id);
    const rot = (p.rot | 0) & 3;
    const k = kindOf(def);
    const [w, h] = k.overPitch && g.pitch ? [g.pitch.w, g.pitch.h] : footprintFor(def, rot);   // over-pitch: the live pitch
    return { uid: p.uid, id: p.id, x: p.x | 0, y: p.y | 0, rot, z: +p.z || (k.overPitch ? k.zFixed : 0), w, h, def, kind: k, height: k.height, src: p, building: +p.build > 0 };
  }

  function addRec(r) {
    g.pieces.set(r.uid, r);
    if (r.kind.overPitch) return;          // roofs/halos over the pitch don't occupy tiles
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x < 0 || y < 0 || x >= g.W || y >= g.H) continue;
      const i = y * g.W + x; (g.tiles[i] || (g.tiles[i] = [])).push(r.uid);
    }
  }
  function delRec(r) {
    g.pieces.delete(r.uid);
    if (r.kind.overPitch) return;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x < 0 || y < 0 || x >= g.W || y >= g.H) continue;
      const i = y * g.W + x, a = g.tiles[i]; if (!a) continue;
      const j = a.indexOf(r.uid); if (j >= 0) a.splice(j, 1);
      if (!a.length) g.tiles[i] = null;
    }
  }
  function sortTile(i) { const a = g.tiles[i]; if (a && a.length > 1) a.sort((u, v) => g.pieces.get(u).z - g.pieces.get(v).z); }

  /** Sync from state.world. Returns {added:[recs], removed:[recs], resized:bool}. */
  g.sync = function sync(world) {
    const res = { added: [], removed: [], changed: [], resized: false, landChanged: false };
    if (!world) return res;
    const W = Math.max(1, world.w | 0 || 32), H = Math.max(1, world.h | 0 || 32);
    if (W !== g.W || H !== g.H) {
      g.W = W; g.H = H; g.tiles = new Array(W * H).fill(null);
      const old = [...g.pieces.values()]; g.pieces.clear();
      res.resized = true; res.removed.push(...old);
    }
    g.plot = Math.max(1, world.plot | 0 || world.plotSize | 0 || DEFAULT_PLOT);
    const pt = world.pitch;
    const pk = pt ? `${pt.x},${pt.y},${pt.w},${pt.h}` : '';
    if (pk !== (g.pitch ? g.pitch.key : '')) { g.pitch = pt ? { x: pt.x | 0, y: pt.y | 0, w: pt.w | 0, h: pt.h | 0, key: pk } : null; res.landChanged = true; }
    const owned = plotKeyList(world.owned || world.plots || world.land);
    if (owned.size !== g.owned.size || [...owned].some((k) => !g.owned.has(k))) { g.owned = owned; res.landChanged = true; }
    const list = Array.isArray(world.pieces) ? world.pieces : [];
    const seen = new Set();
    let autoUid = 0;
    for (const p of list) {
      if (!p) continue;
      if (p.uid == null) p.uid = 'a' + (++autoUid) + '_' + p.id + '_' + p.x + '_' + p.y;
      seen.add(p.uid);
      const cur = g.pieces.get(p.uid);
      if (cur && cur.src === p && cur.x === (p.x | 0) && cur.y === (p.y | 0) && cur.rot === ((p.rot | 0) & 3) && cur.id === p.id && (p.z == null || cur.z === +p.z) && cur.building === (+p.build > 0)) continue;
      if (cur) { delRec(cur); res.changed.push(cur); }
      const r = rec(p);
      if (p.z == null && !r.kind.overPitch) { r.z = g.stackBase(r.x, r.y, r.w, r.h, r.kind).z || 0; }
      addRec(r); res.added.push(r);
    }
    for (const [uid, r] of [...g.pieces]) if (!seen.has(uid)) { delRec(r); res.removed.push(r); }
    g.building = 0; for (const r of g.pieces.values()) if (r.building) g.building++;
    for (const r of res.added) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (g.inBounds(x, y)) sortTile(y * g.W + x);
    if (res.added.length || res.removed.length || res.resized || res.landChanged) g.version++;
    return res;
  };

  g.inBounds = (x, y) => x >= 0 && y >= 0 && x < g.W && y < g.H;
  g.plotOf = (x, y) => [Math.floor(x / g.plot), Math.floor(y / g.plot)];
  // per-tile owned mask, rebuilt when sync swaps in a new owned Set / the map or plot size changes (the valid-spot scan
  // and every check() call this per footprint tile; the string key + Set lookup was ~25 % of a big spot scan)
  let ownM = null, ownS = null, ownW = 0, ownH = 0, ownP = 0;
  const ownMask = () => {
    if (ownS === g.owned && ownW === g.W && ownH === g.H && ownP === g.plot) return ownM;
    ownS = g.owned; ownW = g.W; ownH = g.H; ownP = g.plot; ownM = new Uint8Array(g.W * g.H);
    for (const k of g.owned) { const [px, py] = k.split(',').map(Number); for (let y = py * g.plot; y < Math.min(g.H, (py + 1) * g.plot); y++) for (let x = px * g.plot; x < Math.min(g.W, (px + 1) * g.plot); x++) ownM[y * g.W + x] = 1; }
    return ownM;
  };
  g.owns = (x, y) => g.inBounds(x, y) && ownMask()[y * g.W + x] === 1;
  g.at = (x, y) => (g.inBounds(x, y) ? g.tiles[y * g.W + x] : null);
  g.occupants = (x, y) => { const a = g.at(x, y); return a ? a.map((u) => g.pieces.get(u)) : []; };
  g.top = (x, y) => { const a = g.at(x, y); return a && a.length ? g.pieces.get(a[a.length - 1]) : null; };
  g.walkableAt = (x, y) => { const a = g.at(x, y); if (!a) return false; for (const u of a) { const r = g.pieces.get(u); if (r.kind.walkable && r.z === 0 && !r.building) return true; } return false; };
  g.inPitch = (x, y) => { const p = g.pitch; return !!p && x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h; };

  /** Where a def would sit on (x,y,w,h): {z, any (something below), ok (allowed to stack there)}. */
  g.stackBase = function stackBase(x, y, w, h, kind) {
    let z = 0, any = false, empty = false, ok = true;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      const a = g.at(xx, yy);
      if (!a || !a.length) { empty = true; continue; }
      any = true;
      const t = g.pieces.get(a[a.length - 1]);
      if (!kind || !canStackOn(kind, t) || t.building) ok = false;
      z = Math.max(z, t.z + t.height);
    }
    if (kind && kind.stackOn && (empty || !any)) ok = false;      // tag-stackers need support on every tile
    else if (any && empty) ok = false;                             // generic stackers: all or nothing
    return { z: any ? z : 0, any, empty, ok: any ? ok : !(kind && kind.stackOn) };
  };
  /** Move preview: run fn with the given pieces lifted out of the index (their old cells count as free). Inside fn,
   *  put(rec) drops a temporary rec at a new spot (so an upper tier can be checked on its moved base). Nothing
   *  observable changes: no version bump, everything is restored afterwards. */
  g.without = function without(uids, fn) {
    const lifted = [];
    for (const u of uids) { const r = g.pieces.get(u); if (r) { delRec(r); lifted.push(r); } }
    const temp = [];
    const put = (r) => { addRec(r); temp.push(r); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (g.inBounds(x, y)) sortTile(y * g.W + x); };
    try { return fn(put); }
    finally {
      for (const r of temp.reverse()) delRec(r);
      lifted.sort((a, b) => a.z - b.z);
      for (const r of lifted) { addRec(r); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (g.inBounds(x, y)) sortTile(y * g.W + x); }
    }
  };
  /** A rec for piece-like data at another spot (preview only; not indexed). */
  g.recAt = (p) => rec(p);
  g.topZ = (x, y, w = 1, h = 1) => { let m = 0; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) { const t = g.top(xx, yy); if (t) m = Math.max(m, t.z + t.height); } return m; };

  /** Geometry-only placement check. Returns {ok, reason, z, w, h}. */
  g.check = function check(def, x, y, rot) {
    if (!def) return { ok: false, reason: 'Unbekanntes Bauteil' };
    const [w, h] = footprintFor(def, rot);
    const k = kindOf(def);
    if (k.overPitch) {
      const p = g.pitch;
      if (!p) return { ok: false, reason: 'Kein Spielfeld', w, h };
      if (x !== p.x || y !== p.y) return { ok: false, reason: 'Muss genau über das Spielfeld', w: p.w, h: p.h };   // footprint = the live pitch
      for (const r of g.pieces.values()) if (r.kind.overPitch && r.id === def.id) return { ok: false, reason: 'Gibt es schon', w, h };
      return { ok: true, z: k.zFixed, w: p.w, h: p.h };
    }
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (!g.inBounds(xx, yy)) return { ok: false, reason: 'Außerhalb der Karte', w, h };
      if (!g.owns(xx, yy)) return { ok: false, reason: 'Grundstück nicht gekauft', w, h };
      if (g.inPitch(xx, yy)) return { ok: false, reason: 'Nicht aufs Spielfeld!', w, h };
    }
    const sb = g.stackBase(x, y, w, h, k);
    if (k.stackOn && !sb.ok) return { ok: false, reason: def.stack && def.stack.label ? `Braucht ${def.stack.label} darunter` : 'Braucht etwas darunter', w, h };
    if (sb.any) {
      if (!k.stacks) return { ok: false, reason: 'Platz belegt', w, h };
      if (!sb.ok) return { ok: false, reason: 'Hier nicht stapelbar', w, h };
      const max = +def.maxStack || +def.maxZ || 40;
      if (sb.z + k.height > max + 1e-6) return { ok: false, reason: 'Zu hoch', w, h };
    }
    return { ok: true, z: sb.z, w, h };
  };

  /** Plot info for tile (x,y). Adjacent unowned plots are buyable. */
  g.plotInfo = function plotInfo(x, y) {
    if (!g.inBounds(x, y)) return null;
    const [px, py] = g.plotOf(x, y);
    const owned = g.owned.has(px + ',' + py);
    const adj = !owned && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g.owned.has((px + dx) + ',' + (py + dy)));
    return { px, py, owned, buyable: adj, x0: px * g.plot, y0: py * g.plot, size: g.plot };
  };
  g.plotsX = () => Math.ceil(g.W / g.plot);
  g.plotsY = () => Math.ceil(g.H / g.plot);
  return g;
}
