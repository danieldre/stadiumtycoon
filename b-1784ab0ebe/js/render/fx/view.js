// View = how grid space (tiles x,y + height z) maps to FX-canvas CSS px.
//
// We don't need to know ENGINE's camera internals: any world→screen function is affine for an iso camera
// (pan, zoom, 90° rotation), so 4 probe calls per frame give us the full map:
//   screen = O + gx·EX + gy·EY + gz·EZ
// FX particles live in camera-free "world px" (screen px / zoom s, origin O), so dust and debris stay glued to
// the ground while the player pans or pinches. Draw transform for world space = (s, 0, 0, s, O.x, O.y).
//
// Projection sources, first hit wins (re-checked every 1 s, cheap):
//   1. opts.project(x,y,z)                        → [sx,sy] | {x,y}, CSS px of the stage canvas
//   2. game.camera / game.view / game.world.camera / game.renderer / game.world
//      with worldToScreen | gridToScreen | toScreen | project   (same signature)
//   3. bus 'camera:changed' payload: {project|toScreen} fn, or {zoom|scale, x|ox|offsetX, y|oy|offsetY}
//      (then: screen = offset + core iso.toScreen(x,y,z)·zoom)
//   4. fallback: core iso.toScreen (or the local mirror) fitted to the lot (state.world.w/h) inside the safe area.
import * as mirror from './iso.js';

let iso = mirror;
let isoSource = 'mirror';
import('../core/iso.js').then((m) => { if (typeof m.toScreen === 'function') { iso = m; isoSource = 'core'; } }).catch(() => {});
export const isoInfo = () => ({ source: isoSource, TILE_W: iso.TILE_W ?? mirror.TILE_W, TILE_H: iso.TILE_H ?? mirror.TILE_H });

const METHODS = ['toScreenPx', 'worldToScreen', 'gridToScreen', 'tileToCss', 'toScreen', 'project'];
const pt = (r) => (r == null ? null : Array.isArray(r) ? [+r[0], +r[1]] : [+(r.x ?? r.sx), +(r.y ?? r.sy)]);
const isoPt = (x, y, z) => pt(iso.toScreen(x, y, z));

export function createView({ game, world, project, getSize, getSafe } = {}) {
  let fn = null, fnName = 'fit', lastResolve = -1e9;
  let camData = null; // from camera:changed without a function
  const v = {
    s: 1, ox: 0, oy: 0,                 // world px → screen px
    ex: [32, 16], ey: [-32, 16], ez: [0, -32], // grid unit vectors in WORLD px (zoom-free)
    source: 'fit', version: 0,
  };
  function resolve(now) {
    if (now - lastResolve < 1000 && (fn || fnName === 'fit')) return;
    lastResolve = now;
    if (typeof project === 'function') { fn = project; fnName = 'opts.project'; return; }
    const cands = [['world', world], ['world', game?.world], ['camera', game?.camera], ['world.camera', game?.world?.camera], ['view', game?.view], ['renderer', game?.renderer]];
    for (const [nm, o] of cands) {
      if (!o) continue;
      for (const m of METHODS) if (typeof o[m] === 'function') { fn = (x, y, z) => o[m](x, y, z); fnName = `game.${nm}.${m}`; return; }
    }
    if (camData?.fn) { fn = camData.fn; fnName = 'camera:changed fn'; return; }
    fn = null; fnName = camData ? 'camera:changed data' : 'fit';
  }
  function lot() {
    const w = game?.state?.world; const W = +(w?.w ?? w?.width) || 16, H = +(w?.h ?? w?.height) || 16; return [W, H];
  }
  function fitProbe() {
    const [W, H] = lot(); const sz = getSize(); const sf = getSafe ? getSafe() : { x: 0, y: 0, w: sz.w, h: sz.h };
    const c = [isoPt(0, 0, 0), isoPt(W, 0, 0), isoPt(W, H, 0), isoPt(0, H, 0), isoPt(0, 0, 3)];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of c) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const z = Math.min((sf.w * 0.9) / (x1 - x0 || 1), (sf.h * 0.86) / (y1 - y0 || 1));
    const ox = sf.x + sf.w / 2 - ((x0 + x1) / 2) * z, oy = sf.y + sf.h / 2 - ((y0 + y1) / 2) * z;
    return (x, y, zz) => { const p = isoPt(x, y, zz); return [ox + p[0] * z, oy + p[1] * z]; };
  }
  function dataProbe() {
    const d = camData; const z = +(d.zoom ?? d.scale ?? 1) || 1; const ox = +(d.ox ?? d.offsetX ?? d.x ?? 0), oy = +(d.oy ?? d.offsetY ?? d.y ?? 0);
    return (x, y, zz) => { const p = isoPt(x, y, zz); return [ox + p[0] * z, oy + p[1] * z]; };
  }
  const isoDet = () => { const o = isoPt(0, 0, 0), a = isoPt(1, 0, 0), b = isoPt(0, 1, 0); return Math.abs((a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])) || 1; };
  let key = '';
  /** Recompute from the current projection. Returns true if the map changed (camera moved). */
  v.update = function update(now = performance.now()) {
    resolve(now);
    let P = fn;
    if (!P) P = camData ? dataProbe() : fitProbe();
    let o, a, b, c;
    try { o = pt(P(0, 0, 0)); a = pt(P(1, 0, 0)); b = pt(P(0, 1, 0)); c = pt(P(0, 0, 1)); } catch { o = null; }
    if (!o || !a || !b || !c || ![...o, ...a, ...b, ...c].every(Number.isFinite)) { fn = null; P = fitProbe(); o = P(0, 0, 0); a = P(1, 0, 0); b = P(0, 1, 0); c = P(0, 0, 1); }
    const EX = [a[0] - o[0], a[1] - o[1]], EY = [b[0] - o[0], b[1] - o[1]], EZ = [c[0] - o[0], c[1] - o[1]];
    const det = Math.abs(EX[0] * EY[1] - EX[1] * EY[0]);
    const s = Math.sqrt(det / isoDet()) || 1;
    const k = [o[0], o[1], EX[0], EX[1], EY[0], EY[1], EZ[1]].map((n) => n.toFixed(2)).join();
    if (k === key) return false;
    // rotation (basis direction flipped) ⇒ world-px positions of live particles are stale
    const rotated = Math.sign(EX[0]) !== Math.sign(v.ex[0] * v.s) || Math.sign(EY[0]) !== Math.sign(v.ey[0] * v.s);
    key = k; v.s = s; v.ox = o[0]; v.oy = o[1];
    v.ex = [EX[0] / s, EX[1] / s]; v.ey = [EY[0] / s, EY[1] / s]; v.ez = [EZ[0] / s, EZ[1] / s];
    v.source = fn ? fnName : camData ? 'camera:changed data' : 'fit';
    v.version++; v.rotated = rotated && v.version > 1;
    return true;
  };
  /** grid → world px (zoom-free) */
  v.w = (gx, gy, gz = 0) => [gx * v.ex[0] + gy * v.ey[0] + gz * v.ez[0], gx * v.ex[1] + gy * v.ey[1] + gz * v.ez[1]];
  /** grid → screen CSS px */
  v.screen = (gx, gy, gz = 0) => { const [x, y] = v.w(gx, gy, gz); return [v.ox + x * v.s, v.oy + y * v.s]; };
  /** world px → screen */
  v.toScreen = (wx, wy) => [v.ox + wx * v.s, v.oy + wy * v.s];
  v.setCamera = (p) => {
    if (!p) return;
    const f = typeof p.project === 'function' ? p.project : typeof p.toScreen === 'function' ? p.toScreen : typeof p.worldToScreen === 'function' ? p.worldToScreen : null;
    // ENGINE's camera:changed {zoom, rot} carries no offsets → only useful with a function; otherwise keep polling
    if (f) camData = { fn: (x, y, z) => f.call(p, x, y, z) };
    else if (p.ox != null || p.offsetX != null || p.x != null) camData = p;
    lastResolve = -1e9;
  };
  v.info = () => ({ source: v.source, zoom: +v.s.toFixed(3), iso: isoSource });
  return v;
}
