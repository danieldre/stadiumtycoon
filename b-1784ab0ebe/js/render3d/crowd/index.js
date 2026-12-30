// CROWD3D: seated/terrace crowd, walkers + queues (js/world/agents.js), players/ref/ball, crowd reactions.
// Contract (docs/3D-CONTRACT.md): crowd.attach({scene, camera, world, game, ctx}); crowd.update(dt, t) every frame;
// crowd.onChunk(chunkId, seats[]) when a chunk rebuilds. See README.md in this folder for the seat record + ctx fields.
import * as THREE from './three.js';
import { createSeated } from './seated.js';
import { createWalkers } from './walkers.js';
import { createMatch } from './match.js';
import { U, setSlotFill, slotFill, MAX_SLOTS } from './rig.js';
import { makePalette } from './palette.js';

export const LOD_PPM = { hi: 12, lo: 4, hyst: 0.12 };
const QUALITY = { high: { hi: 12, lo: 4 }, low: { hi: 16, lo: 5.5 } };
const SUB = 24;   // metres: sub-chunk cell so frustum culling + per-chunk LOD stay fine-grained inside CORE3D's chunks   // CSS px per metre at the chunk: ≥ hi → LOD 0, ≥ lo → LOD 1, else crowd cards

export function createCrowd(opts = {}) {
  let scene = null, camera = null, world = null, game = null, ctx = {}, bus = null;
  let seated = null, walkers = null, match = null, palette = null, root = null;
  const slots = new Map(); const slotUid = []; const slotRefs = new Map();
  const chunkUids = new Map(); const subIds = new Map();
  const pending = [];
  let pxPerM = 0, quality = null;
  let fillT = 0, fillOverride = null, timeOff = 0, now = 0;
  const offs = [];
  const timers = [];   // [t, fn]
  const stats = { cpuMs: 0, seats: 0, visibleSeated: 0, walkers: 0, players: 0, lod: [0, 0, 0], ppm: 0, chunks: 0 };
  let nextWave = Infinity, nextBounce = Infinity, bounceTarget = 0, excite = 0, exciteTarget = 0, lastPhase = null;

  // ---------------------------------------------------------------- mapping (tiles ↔ metres)
  let inv = null;
  const map = {
    get W() { return (ctx.W ?? game?.state?.world?.w ?? world?.grid?.W ?? 72) | 0; },
    get H() { return (ctx.H ?? game?.state?.world?.h ?? world?.grid?.H ?? 72) | 0; },
    get T() { return ctx.T ?? 3; }, get ZU() { return ctx.ZU ?? 2.25; },
    /** tile (x, y[, z height units]) → [X, Y, Z] metres */
    tile(x, y, z = 0) {
      if (ctx.tileToWorld) { const v = ctx.tileToWorld(x, y, z); return Array.isArray(v) ? v : [v.x, v.y, v.z]; }
      return [(x - map.W / 2) * map.T, z * map.ZU, (y - map.H / 2) * map.T];
    },
    /** metres → tile coords [x, y, z] (for toScreenPx). With ctx.tileToWorld the inverse comes from its (linear) basis;
     *  CORE3D's ctx.worldToTile floors to ints, so it is not used here. */
    toTile(X, Y, Z) {
      if (ctx.tileToWorld) {
        if (!inv) { const o = map.tile(0, 0, 0), a = map.tile(1, 0, 0), b = map.tile(0, 1, 0), c = map.tile(0, 0, 1); inv = { o, sx: a[0] - o[0], sz: b[2] - o[2], sy: c[1] - o[1] }; }
        return [(X - inv.o[0]) / inv.sx, (Z - inv.o[2]) / inv.sz, (Y - inv.o[1]) / inv.sy];
      }
      return [X / map.T + map.W / 2, Z / map.T + map.H / 2, Y / map.ZU];
    },
  };

  function slotOf(uid) {
    const k = uid ?? '?';
    let s = slots.get(k);
    if (s == null) { s = slotUid.length < MAX_SLOTS ? slotUid.length : (hashStr(String(k)) % MAX_SLOTS); slots.set(k, s); slotUid[s] = k; }
    return s;
  }
  const hashStr = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };

  // away block: seat record `away` wins; else the pieces in the SE sector of the bowl (like the spike)
  function teamOf(s, seed) {
    const c = U.uCenter.value;
    const a = Math.atan2(s.z - c.y, s.x - c.x);
    const inAway = a > 0.35 && a < 0.95;
    if (inAway) return seed < 0.86 ? 1 : 2;
    return seed < 0.83 ? 0 : 2;
  }

  // ---------------------------------------------------------------- pitch / field
  function pitchRect() {
    if (ctx.pitchRect) return ctx.pitchRect();
    const p = game?.state?.world?.pitch || ctx.pitch || { x: 28, y: 32, w: 16, h: 8 };
    const a = map.tile(p.x, p.y), b = map.tile(p.x + p.w, p.y + p.h);
    // the playing area inside the pitch rect: FIFA 105 × 68 when it fits (40×28 tiles = 120×84 m), else ~88 % of it
    const lx = Math.abs(b[0] - a[0]), lz = Math.abs(b[2] - a[2]), alongX = lx >= lz;
    const L = Math.min(105, (alongX ? lx : lz) * 0.875), Wd = Math.min(68, (alongX ? lz : lx) * 0.81);
    const cx = (a[0] + b[0]) / 2, cz = (a[2] + b[2]) / 2, hx = (alongX ? L : Wd) / 2, hz = (alongX ? Wd : L) / 2;
    return { x0: cx - hx, z0: cz - hz, x1: cx + hx, z1: cz + hz };
  }
  let pitchKey = '';
  function syncPitch() {
    const r = pitchRect(); const k = [r.x0, r.z0, r.x1, r.z1].map((v) => v.toFixed(2)).join(',');
    if (k === pitchKey) return;
    pitchKey = k; match.setField(r);
    U.uCenter.value.set((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
  }

  // ---------------------------------------------------------------- reactions timeline
  const T = () => now;
  const at = (dtS, fn) => timers.push([now + dtS, fn]);
  const R = Math.random;
  const react = {
    goal(team = 'home') {
      const away = team === 'away' || team === 1;
      U.uGoal.value.set(now, away ? 1 : 0, 1, 0);
      if (match) match.goal(away ? 1 : 0);
      bounceTarget = 1; at(10, () => (bounceTarget = 0));
      if (!away && R() < 0.6) at(6.5, () => react.wave());
      at(2.5, () => { if (!away) react.scarves(); });
    },
    wave(angle) {
      // two laps; start at a random angle (or the given one)
      const sp = U.uWave.value.z;
      U.uWave.value.set(now, angle ?? (R() * Math.PI * 2 - Math.PI), sp, now + (Math.PI * 4) / sp + 1);
    },
    jump() { U.uGoal.value.set(now, 0, 0.8, 0); },
    kickoff() { U.uKick.value.x = now; at(1.6, () => react.scarves()); },
    scarves() { U.uKick.value.y = now; },
    bounce(on = true, sec = 8) { bounceTarget = on ? 1 : 0; if (on) at(sec, () => (bounceTarget = 0)); },
    applause() { U.uKick.value.x = now; },
  };

  // ---------------------------------------------------------------- LOD
  const tmpV = new THREE.Vector3();
  function viewportH() { const el = ctx.renderer?.domElement || ctx.canvas; return (el && el.clientHeight) || (typeof innerHeight !== 'undefined' ? innerHeight : 800); }
  function ppmAt(p) {
    if (ctx.ppm) return ctx.ppm(p);
    const cam = camera; if (!cam) return 5;
    if (cam.isOrthographicCamera && pxPerM) return pxPerM;
    if (cam.isOrthographicCamera && ctx.pxPerM) return ctx.pxPerM();
    const H = viewportH();
    if (cam.isOrthographicCamera) return H / ((cam.top - cam.bottom) / cam.zoom);
    const d = Math.max(1, tmpV.copy(p).sub(cam.position).length());
    return H / (2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
  }
  const lodFor = (ppm, prev) => {
    const h = 1 + LOD_PPM.hyst;
    if (prev === 0 && ppm > LOD_PPM.hi / h) return 0;
    if (ppm >= LOD_PPM.hi * (prev === 1 ? h : 1)) return 0;
    if (prev === 2 && ppm < LOD_PPM.lo * h) return 2;
    if (ppm >= LOD_PPM.lo / (prev === 1 ? h : 1)) return 1;
    return 2;
  };

  // ---------------------------------------------------------------- public
  const api = {
    LOD_PPM, U, react, map,
    attach(o) {
      ({ scene, world, game } = o); camera = o.camera; ctx = o.ctx || {}; inv = null;
      if (ctx.quality) { quality = ctx.quality; api.setQuality(quality); }
      bus = o.bus || game?.bus || null;
      palette = makePalette(ctx.theme || o.theme);
      U.uTeamA.value[0].set(palette.home.scarfA); U.uTeamB.value[0].set(palette.home.scarfB);
      U.uTeamA.value[1].set(palette.away.scarfA); U.uTeamB.value[1].set(palette.away.scarfB);
      root = new THREE.Group(); root.name = 'crowd3d'; scene.add(root);
      seated = createSeated({ scene: root, palette, slotOf, teamOf });
      walkers = createWalkers({ scene: root, palette, map, svcRect: (uid) => pieceRect(uid), maxBodies: opts.maxWalkers || 4000 });
      match = createMatch({ scene: root, palette, theme: ctx.theme || o.theme });
      if (bus && bus.on) {
        const on = (n, f) => { const off = bus.on(n, f); offs.push(typeof off === 'function' ? off : () => bus.off && bus.off(n, f)); };
        on('tick', () => walkers.onTick());
        on('goal', (p) => react.goal(p && p.team));
        on('matchday:start', () => { react.kickoff(); syncPitch(); match.start(0); exciteTarget = 1; nextWave = now + 40 + R() * 50; nextBounce = now + 15 + R() * 25; });
        on('matchday:end', () => { react.applause(); match.end(); exciteTarget = 0; nextWave = nextBounce = Infinity; });
        on('crowd:wave', (p) => react.wave(p && p.angle));
        on('crowd:jump', () => react.jump());
        on('crowd:scarves', () => react.scarves());
        on('world:changed', () => { pitchKey = ''; rectCache = null; });
      }
      syncPitch();
      for (const [id, s] of pending.splice(0)) api.onChunk(id, s);
      return api;
    },
    setCamera(c) { camera = c; },
    /** 'high' (desktop) | 'low' (phones / Low Power): LOD thresholds in px per metre */
    setQuality(q) { Object.assign(LOD_PPM, QUALITY[q] || QUALITY.high); },
    /** ART3D seats for one chunk (replaces what the chunk had). [] or null removes it. */
    onChunk(chunkId, seats) {
      if (!seated) { pending.push([chunkId, seats]); return; }
      const before = chunkUids.get(chunkId);
      if (before) for (const u of before) slotRefs.set(u, (slotRefs.get(u) || 1) - 1);
      for (const sid of subIds.get(chunkId) || []) seated.drop(sid);
      subIds.delete(chunkId);
      if (!seats || !seats.length) { chunkUids.delete(chunkId); return; }
      syncPitch();
      const cells = new Map();
      for (const s of seats) { const x = Array.isArray(s) ? s[0] : s.x, z = Array.isArray(s) ? s[2] : s.z; const k = Math.floor(x / SUB) + ':' + Math.floor(z / SUB); (cells.get(k) || cells.set(k, []).get(k)).push(s); }
      const ids = []; for (const [k, list] of cells) { const sid = chunkId + '#' + k; seated.build(sid, list); ids.push(sid); }
      subIds.set(chunkId, ids);
      const c = ids.length;
      const uids = new Set(); for (const s of seats) uids.add(Array.isArray(s) ? s[4] : s.uid);
      chunkUids.set(chunkId, uids); for (const u of uids) slotRefs.set(u, (slotRefs.get(u) || 0) + 1);
      fillT = 0;   // refresh fill + counts next frame
      return c;
    },
    removeChunk(chunkId) { api.onChunk(chunkId, null); },
    /** debug/harness: force a fill for every piece (null → live fill from world.fill(uid)) */
    setFillOverride(f) { fillOverride = f; fillT = 0; },
    update(dt, t, o) {
      if (!seated) return false;
      const t0 = performance.now();
      if (o) { if (o.camera) camera = o.camera; pxPerM = +o.pxPerM || 0; if (o.quality && o.quality !== quality) { quality = o.quality; api.setQuality(quality); } }
      now = t ?? now + dt;
      U.uTime.value = now;
      for (let i = timers.length - 1; i >= 0; i--) if (timers[i][0] <= now) { const f = timers[i][1]; timers.splice(i, 1); f(); }
      // match phase (LOGIC) drives players + excitement; random waves / terrace bounces during play
      const phase = game?.state?.match?.phase ?? (opts.phase ? opts.phase() : null);
      if (phase !== lastPhase) { if (phase === 'play' && lastPhase === 'pause') exciteTarget = 1; if (phase === 'pause') exciteTarget = 0; lastPhase = phase; }
      if (exciteTarget > 0 && now > nextWave) { if (avgFill() > 0.3) react.wave(); nextWave = now + 70 + R() * 90; }
      if (exciteTarget > 0 && now > nextBounce) { react.bounce(true, 6 + R() * 6); nextBounce = now + 30 + R() * 40; }
      excite += (exciteTarget - excite) * Math.min(1, dt * 0.5);
      const bw = U.uKick.value.w; U.uKick.value.z = excite; U.uKick.value.w = bw + (bounceTarget - bw) * Math.min(1, dt * 1.5);
      // fill (4 Hz)
      fillT -= dt;
      if (fillT <= 0) {
        fillT = 0.25;
        for (let s = 0; s < slotUid.length; s++) {
          const uid = slotUid[s]; if (!(slotRefs.get(uid) > 0)) { setSlotFill(s, 0); continue; }
          const f = fillOverride != null ? (typeof fillOverride === 'function' ? fillOverride(uid) : fillOverride) : (world && world.fill ? world.fill(uid) : 0);
          // fill rises at once (fans sat down), drains over ~5 s when the sim empties a stand (agents.end() clears all seats in one tick)
          const cur = slotFill(s), tgt = f || 0;
          setSlotFill(s, tgt >= cur || fillOverride != null ? tgt : Math.max(tgt, cur - 0.05));
        }
        seated.refreshCounts(slotFill);
      }
      // LOD
      let ppm0 = 0;
      stats.lod = seated.applyLOD((sphere, prev) => { const p = ppmAt(sphere.center); ppm0 = p; return lodFor(p, prev); });
      const ppm = ppmAt(camera ? tmpV.set(U.uCenter.value.x, 0, U.uCenter.value.y) : tmpV.set(0, 0, 0));
      const dynLod = ppm >= LOD_PPM.hi ? 0 : 1;
      stats.walkers = walkers.update(world && (world.agents || world), dt, now, dynLod);
      syncPitch();
      stats.players = match.update(dt, now, dynLod, phase);
      stats.ppm = +ppm.toFixed(2);
      const tot = seated.totals(); stats.seats = tot.seats; stats.chunks = tot.chunks; stats.visibleSeated = estVisible();
      stats.cpuMs = +(performance.now() - t0).toFixed(3);
      return api.animating;
    },
    /** CORE3D: pieces whose world.fill(uid) changed → refresh next frame */
    onFill() { fillT = 0; },
    /** WebGL context restored: forget GPU objects of the dead context (no dispose), chunks come back via onChunk */
    onContextRestored() { if (!seated) return; seated.forget(); subIds.clear(); chunkUids.clear(); slotRefs.clear(); fillT = 0; },
    dispose() { api.detach(); },
    /** head anchor of an agent for thought bubbles, in tile coords [x, y, z(height units)] → world.toScreenPx(...) */
    headOf(id) {
      const s = walkers && walkers.stateOf(id);
      if (s) return map.toTile(s.x, s.y + 1.95, s.z);
      const a = world && (world.agents?.agents || world.agents || []).find?.((q) => q.id === id);
      if (a && a.seat) return [a.seat[0], a.seat[1], a.seat[2] + 1.5 / map.ZU];
      if (a) return [a.x, a.y, 1.95 / map.ZU];
      return null;
    },
    /** screen px of an agent's head via CORE3D's toScreenPx (or the camera directly) */
    screenOf(id) {
      const h = api.headOf(id); if (!h) return null;
      const f = ctx.toScreenPx || world?.toScreenPx; if (f) return f(h[0], h[1], h[2]);
      if (!camera) return null;
      const [X, Y, Z] = map.tile(h[0], h[1], h[2]); tmpV.set(X, Y, Z).project(camera);
      const el = ctx.renderer?.domElement; const w = el ? el.clientWidth : innerWidth, hh = el ? el.clientHeight : innerHeight;
      return [(tmpV.x + 1) / 2 * w, (1 - tmpV.y) / 2 * hh];
    },
    stats() { return { ...stats }; },
    get match() { return match; }, get seated() { return seated; }, get walkers() { return walkers; },
    get animating() { return excite > 0.01 || stats.walkers > 0 || stats.players > 0 || now < U.uWave.value.w || now - U.uGoal.value.x < 9 || now - U.uKick.value.x < 7 || now - U.uKick.value.y < 14 || U.uKick.value.w > 0.01; },
    detach() { for (const f of offs.splice(0)) try { f(); } catch {} if (root && scene) scene.remove(root); seated && seated.clear(); seated = null; },
  };
  function avgFill() { let n = 0, s = 0; for (let i = 0; i < slotUid.length; i++) if (slotRefs.get(slotUid[i]) > 0) { s += slotFill(i); n++; } return n ? s / n : 0; }
  function estVisible() { let v = 0; for (const c of seated.chunks.values()) { let f = 0, k = 0; for (const s of c.slots) { f += slotFill(s); k++; } v += Math.round(c.n * (k ? f / k : 0)); } return v; }
  let rectCache = null;
  function pieceRect(uid) {
    if (ctx.pieceRect) return ctx.pieceRect(uid);
    if (!rectCache) { rectCache = new Map(); try { const list = world && world.pieces ? world.pieces() : game?.state?.world?.pieces || []; for (const p of list) { const r = world?.grid?.pieces?.get?.(p.uid); rectCache.set(p.uid, r ? { x: r.x, y: r.y, w: r.w, h: r.h } : { x: p.x, y: p.y, w: p.w || 1, h: p.h || 1 }); } } catch {} }
    return rectCache.get(uid) || null;
  }
  return api;
}

export default createCrowd;
