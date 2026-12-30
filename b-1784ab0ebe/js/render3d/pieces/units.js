// ART3D view of the world units. The scale itself lives in js/render3d/units.js (CORE3D, per the contract):
// T = 3 m/tile, ZU = 2.25 m/height unit (Dan, 23 Dec). This file only re-exports it and adds art helpers.
// Never hard-code the pitch size: read ctx.pitchRect (40×28 tiles = 120×84 m now, older saves may still be 16×8).
export { T, ZU, ROT_Y, tileToWorld, worldToTile, fpOf, pieceMatrix, pickBoxOf } from '../units.js';
import { T } from '../units.js';

/** Playing field (metres) inside a pitch rect of wm × hm metres: FIFA 105 × 68 when it fits, else scaled down with
 *  at least ~7 m run-off at the goals and ~5 m along the touchlines (boards + dugouts). */
export function fieldOf(wm, hm) {
  const l = Math.max(30, Math.min(105, wm - 15)), w = Math.max(18, Math.min(68, hm - 10, l * 0.68));
  return { l, w };
}
/** Field for a pitch rect in tiles. */
export const fieldOfRect = (r) => fieldOf(r.w * T, r.h * T);

/** Deterministic hash → [0,1) (for variation; builders must be pure). */
export function hash01(...n) {
  let h = 2166136261 >>> 0;
  for (const v of n) { h ^= (Math.round(v * 1000) * 374761393 + 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); }
  h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
/** Seeded PRNG (mulberry32) for per-piece variation. */
export function rng(seed) {
  let a = (seed | 0) || 1;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
