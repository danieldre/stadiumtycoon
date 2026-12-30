// Neighbour queries. ctx.neighbors(x, y) (CORE3D) may return a piece, an array of pieces, a grid cell {piece|pieces|id}, or null.
// Pieces: {id, x, y, rot, z, uid}. Defs come from the catalog (read-only).
import { PIECES } from '../../logic/catalog.js';
import { fpOf } from './units.js';

export const defOf = (id) => PIECES[id] || null;

export function piecesAt(ctx, x, y) {
  const f = ctx && ctx.neighbors; if (!f) return [];
  let r; try { r = f(x, y); } catch { return []; }
  if (!r) return [];
  if (Array.isArray(r)) return r.filter(Boolean).map(norm).filter(Boolean);
  if (r.pieces) return r.pieces.map(norm).filter(Boolean);
  if (r.piece) return [norm(r.piece)].filter(Boolean);
  return [norm(r)].filter(Boolean);
}
function norm(p) { if (!p) return null; if (p.def && p.piece) return p; const id = p.id || p.pieceId; const def = p.def || defOf(id); return def ? { piece: p, def } : null; }

/** Top-of-stack piece kind at a tile: 'path' | 'road' | 'seat' | 'solid' | 'pitch' | null (grass). z: only pieces on that level. */
export function kindAt(ctx, x, y, z = null) {
  if (ctx.pitchRect) { const p = ctx.pitchRect; if (x >= p.x && y >= p.y && x < p.x + p.w && y < p.y + p.h) return 'pitch'; }
  const list = piecesAt(ctx, x, y).filter((e) => z === null || (e.piece.z || 0) === z);
  if (!list.length) return null;
  let best = null;
  for (const e of list) {
    const k = e.def.look?.kind;
    if (k === 'path') best = best || (e.def.look.mat === 'asphalt' ? 'road' : 'path');
    else if (k === 'lot') best = 'lot';
    else if (e.def.seats > 0) best = 'seat';
    else if (k === 'tree' || k === 'deco' || k === 'flag') best = best || 'soft';
    else if (!e.def.overPitch) best = 'solid';
  }
  return best;
}
/** Seat piece (stand family) at tile on level z with the same facing? returns {piece, def} or null. */
export function standAt(ctx, x, y, z) {
  for (const e of piecesAt(ctx, x, y)) if ((e.piece.z || 0) === z && (e.def.seats > 0 || e.def.look?.kind === 'box')) return e;
  return null;
}
/** Is the tile (x,y) inside piece p's footprint? */
export const covers = (p, def, x, y) => { const [w, h] = fpOf(def, p.rot | 0); return x >= p.x && y >= p.y && x < p.x + w && y < p.y + h; };
