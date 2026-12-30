// Camera: centre (world px at zoom 1), zoom, view rotation. CSS px ↔ world px. Insets keep the lot clear of HUD panels.
// Tilt (3D only, Vogelperspektive): t 0 = the classic dimetric view (elevation 30°, azimuth 45° + r·90°), t 1 = top-down
// (elevation 90°, azimuth r·90°: north up at r 0). Both angles follow t linearly. enableTilt() (called by the 3D renderer)
// generalises the shared iso instance's toScreen/toWorld (orthographic at any elevation, see projOf); at t 0 they are the
// untouched 2D maths, so the 2D fallback (?r=2d, never enables tilt) is byte-for-byte unchanged.
import { iso, rotXY, unrotXY, HALF_W, HALF_H, Z_H, TILE_W } from '../render/core/iso.js';

const EL0 = Math.PI / 6, EL1 = Math.PI / 2, S_TILE = HALF_W * Math.SQRT2;   // S_TILE: px per tile edge at zoom 1 (ground)
/** projection for tilt t: el (elevation), phi (azimuth offset from screen axes), sin/cos + zk (height px factor vs 30°) */
export function projOf(t) {
  t = Math.max(0, Math.min(1, +t || 0));
  const el = EL0 + (EL1 - EL0) * t, phi = (Math.PI / 4) * (1 - t);
  return { t, el, phi, c: Math.cos(phi), s: Math.sin(phi), se: Math.sin(el), zk: Math.max(0, Math.cos(el)) / Math.cos(EL0) };
}
const P = projOf(0);
let tiltInstalled = false;
/** Swap the shared iso's projection for the elevation-aware one (idempotent). Fast path t 0 = original code. */
function installTilt() {
  if (tiltInstalled) return; tiltInstalled = true;
  const ts = iso.toScreen, tw = iso.toWorld, sx0 = iso.sx, sy0 = iso.sy;
  iso.toScreen = (x, y, z = 0) => {
    if (!P.t) return ts(x, y, z);
    const v = rotXY(x, y, iso.rot, iso.w, iso.h);
    return [S_TILE * (v[0] * P.c - v[1] * P.s), S_TILE * P.se * (v[0] * P.s + v[1] * P.c) - z * Z_H * P.zk];
  };
  iso.sx = (x, y) => (P.t ? iso.toScreen(x, y, 0)[0] : sx0(x, y));
  iso.sy = (x, y, z = 0) => (P.t ? iso.toScreen(x, y, z)[1] : sy0(x, y, z));
  iso.toWorld = (sx, sy, z = 0) => {
    if (!P.t) return tw(sx, sy, z);
    const u = sx / S_TILE, w = (sy + z * Z_H * P.zk) / (S_TILE * P.se);
    return unrotXY(u * P.c + w * P.s, -u * P.s + w * P.c, iso.rot, iso.w, iso.h);
  };
}

// Zoom range: fully out = the whole lot fits the stage (minZoom), fully in = ~6 tiles across the viewport, at least
// ZOOM_MAX (close enough for single fans + seats on a phone), at most ZOOM_CAP (renderer bakes chunks up to 2·ZOOM_CAP).
export const ZOOM_MIN = 0.12, ZOOM_MAX = 3, ZOOM_CAP = 5, TILES_ACROSS = 6;

/** Defensive: keep insets finite and leave at least 35 % of each axis for the stage. */
function sanitizeAxis(a, b, size) {
  a = Math.max(0, +a || 0); b = Math.max(0, +b || 0);
  if (a > size * 0.6) a = 0;            // implausible (e.g. a rect's bottom edge passed as an inset) → ignore
  if (b > size * 0.6) b = 0;
  const max = size * 0.65;
  if (a + b > max && a + b > 0) { const k = max / (a + b); a *= k; b *= k; }
  return [a, b];
}
let sanitize = (i) => i;

export function createCamera() {
  sanitize = (i) => { const [t, b] = sanitizeAxis(i.top, i.bottom, cam.vh); const [l, r] = sanitizeAxis(i.left, i.right, cam.vw); return { top: t, bottom: b, left: l, right: r, raw: { ...i } }; };
  const cam = {
    cx: 0, cy: 0, zoom: 1, rot: 0,
    tiltable: false,                               // true once the 3D renderer called enableTilt()
    get tilt() { return P.t; },
    /** current projection {t, el, phi, …} (read-only; the 3D camera mirrors it) */
    get proj() { return P; },
    enableTilt() { installTilt(); cam.tiltable = true; },
    /** Set the tilt (0 iso … 1 top-down), keeping the tile at the stage centre in place. No-op unless enableTilt(). */
    setTilt(t) {
      if (!cam.tiltable) return false;
      const n = projOf(t); if (n.t === P.t) return false;
      const [px, py] = cam.centre(), [tx, ty] = cam.cssToTile(px, py, 0);
      Object.assign(P, n);
      const [wx, wy] = iso.toScreen(tx, ty, 0); cam.cx = wx; cam.cy = wy; cam.clamp(); cam.version++;
      return true;
    },
    vw: 1, vh: 1,                                  // CSS px of the canvas
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    W: 1, H: 1,                                    // lot size in tiles
    version: 0,
    // re-sanitise the insets for the new size (compensated by setInsets: the world must not jump on a resize; the old code
    // zeroed them first without compensation, which shifted the view by half the HUD inset on every resize)
    setViewport(w, h) { cam.vw = Math.max(1, w); cam.vh = Math.max(1, h); if (cam.insets.raw) cam.setInsets(cam.insets.raw); cam.version++; },
    /** Insets only affect centring/fitting – the world must not jump under the finger when a panel opens. */
    setInsets(ins) {
      const n = sanitize({ top: 0, right: 0, bottom: 0, left: 0, ...(ins || {}) }), o = cam.insets;
      if (n.top === o.top && n.right === o.right && n.bottom === o.bottom && n.left === o.left) return;
      const [ox, oy] = cam.centre(); cam.insets = n; const [nx, ny] = cam.centre();
      cam.cx += (nx - ox) / cam.zoom; cam.cy += (ny - oy) / cam.zoom; cam.version++;
    },
    setLot(W, H) { if (W === cam.W && H === cam.H) return; cam.W = W; cam.H = H; iso.setView(cam.rot, W, H); cam.version++; },
    /** CSS px of the visible stage centre (between insets). */
    centre() { const i = cam.insets; return [i.left + (cam.vw - i.left - i.right) / 2, i.top + (cam.vh - i.top - i.bottom) / 2]; },
    worldToCss(wx, wy) { const [ox, oy] = cam.centre(); return [(wx - cam.cx) * cam.zoom + ox, (wy - cam.cy) * cam.zoom + oy]; },
    cssToWorld(px, py) { const [ox, oy] = cam.centre(); return [(px - ox) / cam.zoom + cam.cx, (py - oy) / cam.zoom + cam.cy]; },
    /** Tile coordinates (continuous) under a CSS point on plane z. */
    cssToTile(px, py, z = 0) { const [wx, wy] = cam.cssToWorld(px, py); return iso.toWorld(wx, wy, z); },
    tileToCss(x, y, z = 0) { const [wx, wy] = iso.toScreen(x, y, z); return cam.worldToCss(wx, wy); },
    pan(dx, dy) { cam.cx -= dx / cam.zoom; cam.cy -= dy / cam.zoom; cam.clamp(); cam.version++; },
    zoomAt(f, px, py) {
      const z = cam.clampZoom(cam.zoom * f);
      if (px == null) [px, py] = cam.centre();
      const [wx, wy] = cam.cssToWorld(px, py);
      cam.zoom = z;
      const [ox, oy] = cam.centre();
      cam.cx = wx - (px - ox) / z; cam.cy = wy - (py - oy) / z;
      cam.clamp(); cam.version++;
    },
    minZoom() {
      // fully zoomed out: the whole lot (map diamond) fits the stage with a small margin, never further
      let mapW = (cam.W + cam.H) * HALF_W, mapH = (cam.W + cam.H) * HALF_H + 8 * Z_H;
      if (P.t) {   // any elevation: the projected lot corners' extent
        const xs = [iso.toScreen(0, 0), iso.toScreen(cam.W, 0), iso.toScreen(cam.W, cam.H), iso.toScreen(0, cam.H)];
        mapW = Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0]));
        mapH = Math.max(...xs.map((p) => p[1])) - Math.min(...xs.map((p) => p[1])) + 8 * Z_H * P.zk;
      }
      const i = cam.insets, aw = Math.max(80, cam.vw - i.left - i.right), ah = Math.max(80, cam.vh - i.top - i.bottom);
      return Math.max(ZOOM_MIN * 0.5, Math.min(0.5, Math.min(aw / mapW, ah / mapH) * 0.92));
    },
    /** fully zoomed in: ~TILES_ACROSS tiles across the viewport (desktop 1728 px → 4.5), never below ZOOM_MAX. */
    maxZoom() { return Math.min(ZOOM_CAP, Math.max(ZOOM_MAX, cam.vw / (TILES_ACROSS * TILE_W))); },
    clampZoom(z) { return Math.min(cam.maxZoom(), Math.max(cam.minZoom(), z)); },
    /** Set zoom + centre directly so that world px (wx,wy) sits at CSS (px,py). Used by animations (not wrapped). */
    place(z, wx, wy, px, py) {
      const [ox, oy] = cam.centre();
      cam.zoom = z; cam.cx = wx - (px - ox) / z; cam.cy = wy - (py - oy) / z; cam.clamp(); cam.version++;
    },
    clamp() {
      // keep the centre within the map diamond's bounding box (+ margin)
      const W = cam.W, H = cam.H;
      const xs = [iso.toScreen(0, 0), iso.toScreen(W, 0), iso.toScreen(W, H), iso.toScreen(0, H)];
      const minX = Math.min(...xs.map((p) => p[0])), maxX = Math.max(...xs.map((p) => p[0]));
      const minY = Math.min(...xs.map((p) => p[1])) - 6 * Z_H * (P.t ? P.zk : 1), maxY = Math.max(...xs.map((p) => p[1]));
      cam.cx = Math.min(maxX, Math.max(minX, cam.cx)); cam.cy = Math.min(maxY, Math.max(minY, cam.cy));
    },
    /** Centre on tile (x,y) (continuous). */
    centreOn(x, y, z = 0) { const [wx, wy] = iso.toScreen(x, y, z); cam.cx = wx; cam.cy = wy; cam.clamp(); cam.version++; },
    /** Fit a world rect (tiles) into the visible stage. */
    fitRect(x0, y0, x1, y1, pad = 1.15) {
      const pts = [iso.toScreen(x0, y0), iso.toScreen(x1, y0), iso.toScreen(x1, y1), iso.toScreen(x0, y1), iso.toScreen(x0, y0, 2), iso.toScreen(x1, y1, 2)];
      const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]));
      const minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
      const i = cam.insets, aw = Math.max(80, cam.vw - i.left - i.right), ah = Math.max(80, cam.vh - i.top - i.bottom);
      cam.zoom = cam.clampZoom(Math.min(aw / ((maxX - minX) * pad), ah / ((maxY - minY) * pad)));
      cam.cx = (minX + maxX) / 2; cam.cy = (minY + maxY) / 2; cam.version++;
    },
    /** Rotate the view by k quarter turns, keeping the tile at the stage centre in place. */
    rotate(k = 1) {
      const [px, py] = cam.centre();
      const [tx, ty] = cam.cssToTile(px, py);
      cam.rot = (cam.rot + k + 4) & 3; iso.setView(cam.rot, cam.W, cam.H);
      cam.centreOn(tx, ty);
    },
    /** World-px rect visible on screen (for culling), with a margin in CSS px. */
    visibleRect(margin = 0) {
      const [x0, y0] = cam.cssToWorld(-margin, -margin), [x1, y1] = cam.cssToWorld(cam.vw + margin, cam.vh + margin);
      return { x0, y0, x1, y1 };
    },
  };
  return cam;
}
