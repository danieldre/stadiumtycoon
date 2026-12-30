// Shared isometric projection (ENGINE). Pure, no DOM. Used by the renderer, picking, DESIGN's piece art and MOTION.
//
// Coordinates
//   world  (x, y): continuous tile units on the lot grid. Tile (tx,ty) covers [tx,tx+1)×[ty,ty+1). x → "east", y → "south".
//   z            : height units (1 = one storey ≈ one tile edge). Ground = 0.
//   view (vx, vy): world rotated by the camera view rotation (0..3, 90° steps). The screen always shows view space the same way.
//   screen px    : "world px" at zoom 1, before the camera transform: sx = (vx - vy)·TILE_W/2, sy = (vx + vy)·TILE_H/2 − z·Z_H.
//                  The renderer sets ctx.setTransform(zoom·dpr, 0, 0, zoom·dpr, offX, offY) before calling draw functions,
//                  so piece/tile/fan art just draws in world px via iso.toScreen().
//
// Faces: in view space the visible vertical faces are +vx ("right" on screen, darker) and +vy ("left" on screen, lighter).
// Which WORLD side that is depends on the view rotation: see iso.visibleSides().
//
// Piece rotation (piece.rot 0..3) is a world facing: FACING[rot] ∈ 'S','W','N','E' (rot 0 = front faces +y / south).
// Footprints rotate with it: odd rot swaps [w,h]. Use footprintFor(def, rot).

export const TILE_W = 64;           // diamond width in px at zoom 1
export const TILE_H = 32;           // diamond height in px at zoom 1
export const Z_H = 24;              // px per height unit at zoom 1
export const HALF_W = TILE_W / 2;
export const HALF_H = TILE_H / 2;

export const SIDES = ['N', 'E', 'S', 'W'];
export const SIDE_VEC = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export const FACING = ['S', 'W', 'N', 'E'];

/** world → view (continuous). W,H = lot size in tiles. */
export function rotXY(x, y, rot, W, H) {
  switch (rot & 3) {
    case 1: return [H - y, x];
    case 2: return [W - x, H - y];
    case 3: return [y, W - x];
    default: return [x, y];
  }
}
/** view → world (continuous). */
export function unrotXY(vx, vy, rot, W, H) {
  switch (rot & 3) {
    case 1: return [vy, H - vx];
    case 2: return [W - vx, H - vy];
    case 3: return [W - vy, vx];
    default: return [vx, vy];
  }
}

/** Footprint [w,h] of a catalog def for a piece rotation. */
export function footprintFor(def, rot = 0) {
  const f = (def && def.footprint) || [1, 1];
  const w = Math.max(1, f[0] | 0 || 1), h = Math.max(1, f[1] | 0 || 1);
  return (rot & 1) ? [h, w] : [w, h];
}

/** Rotate a world side name by k quarter turns clockwise (N→E→S→W). */
export function turnSide(side, k) { return SIDES[(SIDES.indexOf(side) + (k & 3) + 4) % 4]; }

export function createIso(opts = {}) {
  const iso = {
    TILE_W, TILE_H, Z_H, HALF_W, HALF_H,
    rot: 0, w: 1, h: 1,
    setView(rot = 0, w = iso.w, h = iso.h) { iso.rot = rot & 3; iso.w = w; iso.h = h; return iso; },
    /** world → view */
    toView(x, y) { return rotXY(x, y, iso.rot, iso.w, iso.h); },
    /** view → world */
    fromView(vx, vy) { return unrotXY(vx, vy, iso.rot, iso.w, iso.h); },
    /** world (x,y,z) → screen px [sx, sy] (zoom 1, before camera transform). */
    toScreen(x, y, z = 0) {
      const v = rotXY(x, y, iso.rot, iso.w, iso.h);
      return [(v[0] - v[1]) * HALF_W, (v[0] + v[1]) * HALF_H - z * Z_H];
    },
    sx(x, y) { const v = rotXY(x, y, iso.rot, iso.w, iso.h); return (v[0] - v[1]) * HALF_W; },
    sy(x, y, z = 0) { const v = rotXY(x, y, iso.rot, iso.w, iso.h); return (v[0] + v[1]) * HALF_H - z * Z_H; },
    /** screen px → world (x,y) on plane z (continuous). */
    toWorld(sx, sy, z = 0) {
      const a = sx / HALF_W, b = (sy + z * Z_H) / HALF_H;
      return unrotXY((a + b) / 2, (b - a) / 2, iso.rot, iso.w, iso.h);
    },
    /** screen px → tile [tx, ty] on plane z. */
    toTile(sx, sy, z = 0) { const p = iso.toWorld(sx, sy, z); return [Math.floor(p[0]), Math.floor(p[1])]; },
    /** View-space rectangle of a world rect (x,y,w,d): {vx0,vy0,vx1,vy1}. */
    viewRect(x, y, w, d) {
      const a = rotXY(x, y, iso.rot, iso.w, iso.h), b = rotXY(x + w, y + d, iso.rot, iso.w, iso.h);
      return { vx0: Math.min(a[0], b[0]), vy0: Math.min(a[1], b[1]), vx1: Math.max(a[0], b[0]), vy1: Math.max(a[1], b[1]) };
    },
    /** World sides currently visible: {right, left} (right = +vx face, darker; left = +vy face, lighter). */
    visibleSides() { return VIS[iso.rot]; },
    /** Is the vertical face on world side `side` ('N','E','S','W') facing the camera? */
    sideVisible(side) { const v = VIS[iso.rot]; return side === v.right || side === v.left; },
    /** Screen-facing of a piece with world rot: which world side its front is on, and whether that front is visible. */
    facing(rot = 0) { const side = FACING[rot & 3]; return { side, visible: iso.sideVisible(side), screen: iso.sideScreen(side) }; },
    /** 'right' | 'left' | 'back-right' | 'back-left' – where a world side appears on screen. */
    sideScreen(side) {
      const v = VIS[iso.rot];
      if (side === v.right) return 'right';
      if (side === v.left) return 'left';
      if (side === turnSide(v.right, 2)) return 'back-left';
      return 'back-right';
    },
    /** Screen-space unit vectors for world +x and +y (px per tile), handy for drawing along world axes. */
    axes() {
      const o = iso.toScreen(0, 0), ex = iso.toScreen(1, 0), ey = iso.toScreen(0, 1);
      return { ex: [ex[0] - o[0], ex[1] - o[1]], ey: [ey[0] - o[0], ey[1] - o[1]], ez: [0, -Z_H] };
    },

    // ---- drawing primitives (world coordinates, rotation-aware) ----------------------------------------
    /** Path through world points [[x,y,z], …] (no fill). */
    path(ctx, pts) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) { const p = pts[i], s = iso.toScreen(p[0], p[1], p[2] || 0); if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); }
      ctx.closePath();
    },
    /** Filled polygon through world points. */
    poly(ctx, fill, pts, stroke, lw = 1) {
      iso.path(ctx, pts);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    },
    /** Flat rectangle on plane z. */
    rect(ctx, fill, x, y, w, d, z = 0, stroke, lw) { iso.poly(ctx, fill, [[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], stroke, lw); },
    /** Vertical face of the world box (x,y,w,d) on world side `side`, from z0 to z1. */
    face(ctx, fill, x, y, w, d, z0, z1, side) {
      let pts;
      if (side === 'N') pts = [[x, y, z0], [x + w, y, z0], [x + w, y, z1], [x, y, z1]];
      else if (side === 'S') pts = [[x, y + d, z0], [x + w, y + d, z0], [x + w, y + d, z1], [x, y + d, z1]];
      else if (side === 'W') pts = [[x, y, z0], [x, y + d, z0], [x, y + d, z1], [x, y, z1]];
      else pts = [[x + w, y, z0], [x + w, y + d, z0], [x + w, y + d, z1], [x + w, y, z1]];
      iso.poly(ctx, fill, pts);
    },
    /**
     * Box with only the camera-facing faces. c = '#hex' (auto-shaded) or {top, left, right} (screen faces) or
     * {top, N, E, S, W} (world faces). Returns the visible sides for decals.
     */
    box(ctx, x, y, w, d, z0, h, c) {
      const v = VIS[iso.rot], z1 = z0 + h;
      let top, cl, cr;
      if (typeof c === 'string') { top = c; cl = shade(c, -0.12); cr = shade(c, -0.26); }
      else { top = c.top; cl = c[v.left] || c.left || shade(top, -0.12); cr = c[v.right] || c.right || shade(top, -0.26); }
      if (h > 0) { iso.face(ctx, cr, x, y, w, d, z0, z1, v.right); iso.face(ctx, cl, x, y, w, d, z0, z1, v.left); }
      if (top) iso.rect(ctx, top, x, y, w, d, z1);
      return v;
    },
    /** Tile diamond outline/fill for tile (tx,ty). */
    tile(ctx, fill, tx, ty, z = 0, stroke, lw) { iso.rect(ctx, fill, tx, ty, 1, 1, z, stroke, lw); },
  };
  if (opts.rot != null || opts.w != null) iso.setView(opts.rot || 0, opts.w || 1, opts.h || opts.w || 1);
  return iso;
}

const VIS = [
  { right: 'E', left: 'S' },
  { right: 'N', left: 'E' },
  { right: 'W', left: 'N' },
  { right: 'S', left: 'W' },
];

/** Default shared instance (the renderer keeps it in sync with the camera). */
export const iso = createIso();
export const toScreen = (x, y, z = 0) => iso.toScreen(x, y, z);
export const toWorld = (sx, sy, z = 0) => iso.toWorld(sx, sy, z);

// ---- small colour helpers (cached) ---------------------------------------------------------------------
const shadeCache = new Map();
/** Lighten (f>0) or darken (f<0) a #hex colour. */
export function shade(c, f) {
  if (!c || c[0] !== '#' || !f) return c;
  const key = c + f; const hit = shadeCache.get(key); if (hit) return hit;
  let hx = c.slice(1); if (hx.length === 3) hx = hx.replace(/./g, (m) => m + m);
  const n = parseInt(hx.slice(0, 6), 16); const t = f < 0 ? 0 : 255, p = Math.abs(f);
  const m = (v) => Math.round((t - v) * p + v);
  const out = `rgb(${m(n >> 16 & 255)},${m(n >> 8 & 255)},${m(n & 255)})`;
  if (shadeCache.size > 4000) shadeCache.clear();
  shadeCache.set(key, out); return out;
}
export function withAlpha(c, a) {
  if (!c || c[0] !== '#') return c;
  let hx = c.slice(1); if (hx.length === 3) hx = hx.replace(/./g, (m) => m + m);
  const n = parseInt(hx.slice(0, 6), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
/** Deterministic PRNG + string hash (for stable per-piece variation). */
export function rng(seed) {
  let s = (seed | 0) % 2147483647; if (s <= 0) s += 2147483646;
  return () => (s = s * 16807 % 2147483647) / 2147483647;
}
export function hashStr(str) { let h = 2166136261; str = String(str); for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
