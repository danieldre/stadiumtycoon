// Placement snapping (ENGINE): where a tap on tile (tx,ty) really puts a piece, and which way it faces.
//  • Seats/stands near the pitch turn to face it (N side → rot 0 … see FACE) and snap to the touchline module grid:
//    x (or y) = pitch edge + k·length, so blocks of one family tile a touchline seamlessly (pitch 16×8, modules 4/8).
//    Within one block depth of the touchline they sit flush against it ("snap to touchline").
//  • Corner pieces (def.corner) in a corner region turn to that corner and sit flush in it.
//  • Upper tiers (stack.on) align to the block under the pointer: same rotation, a module slot inside its footprint.
//  • Anything else that would overlap a neighbour slides (keeping the tapped tile inside the footprint) to the nearest
//    free spot, so two pieces end up right next to each other instead of "Platz belegt".
//  • Stands (tribuenen) tapped further out slide towards the pitch across free ground until something is in front
//    (pitch, another stand, a path): goal-line stands line up with the touchline stands, no grass strip in between.
//  • cornerPlan(): the hole at a pitch corner between two flush stands (any families/depths) → a corner piece of the
//    smaller depth + short modules of the deeper side for the rest, so mixed families still close cleanly.
//  • upperCornerPlan(): on top of a corner piece, the next tier's corner (Oberrang-Ecke, Zweiter-Oberrang-Ecke, …) once
//    the stands on both sides reached that tier.
//  • A manual rotation (opts.manual: the player pressed R/Drehen) overrides the auto-facing; snapping still applies
//    when the chosen rotation already faces the pitch.
// Pure: needs only the grid (occupancy, pitch, check) and kindOf.
import { kindOf, canStackOn } from './kinds.js';
import { footprintFor } from '../render/core/iso.js';

export const SNAP_BAND = 12;                       // tiles from the pitch within which seats auto-face it
const FACE = { N: 0, E: 1, S: 2, W: 3 };          // piece rot whose front (+y local) points at the pitch from that side
const CORNER = { NW: 0, NE: 1, SE: 2, SW: 3 };     // corner art: inner corner local (W,D) → pitch corner
const BLOCKED = /belegt|Spielfeld|stapelbar/;

const centred = (def, tx, ty, rot) => { const [w, h] = footprintFor(def, rot); return [tx - Math.floor((w - 1) / 2), ty - Math.floor((h - 1) / 2)]; };
const fl = (v, m) => Math.floor(v / m) * m;

/** Where a tap at (tx,ty) places `def`: {x, y, rot, snap: 'stack'|'corner'|'touchline'|'side'|'nudge'|null, side?}. */
export function snapPlace(grid, def, tx, ty, userRot = 0, { nudge = true, manual = false, valid = null } = {}) {
  const k = kindOf(def);
  let rot = def.rotatable === false ? 0 : userRot & 3;
  let [x, y] = centred(def, tx, ty, rot);
  if (k.overPitch) return { x, y, rot, snap: null };

  // 1) upper tiers: line up with the block below
  if (k.stackOn) {
    const below = grid.top(tx, ty);
    if (below && canStackOn(k, below)) {
      const rots = manual ? [rot, below.rot & 3] : [below.rot & 3, rot, (below.rot + 1) & 3, (below.rot + 3) & 3];
      for (const r of def.rotatable === false ? [0] : rots) {
        const [w, h] = footprintFor(def, r);
        if (w > below.w || h > below.h) continue;
        const sx = below.x + Math.min(below.w - w, Math.max(0, fl(tx - below.x, w)));
        const sy = below.y + Math.min(below.h - h, Math.max(0, fl(ty - below.y, h)));
        return { x: sx, y: sy, rot: r, snap: 'stack' };
      }
    }
    return { x, y, rot, snap: null };
  }

  // 2) seats near the pitch: face it, module grid along the touchline, flush in the first row
  const p = grid.pitch;
  if (k.seats > 0 && p && def.rotatable !== false) {
    const dxo = tx < p.x ? p.x - tx : tx >= p.x + p.w ? tx - (p.x + p.w - 1) : 0;
    const dyo = ty < p.y ? p.y - ty : ty >= p.y + p.h ? ty - (p.y + p.h - 1) : 0;
    if ((dxo || dyo) && Math.max(dxo, dyo) <= SNAP_BAND) {
      if (def.corner && dxo > 0 && dyo > 0) {
        const c = (ty < p.y ? 'N' : 'S') + (tx < p.x ? 'W' : 'E');
        if (manual && rot !== CORNER[c]) return finish(grid, def, tx, ty, x, y, rot, null, c, nudge);   // player turned it
        rot = CORNER[c];
        const [w, h] = footprintFor(def, rot);
        if (dxo <= w && dyo <= h) return finish(grid, def, tx, ty, tx < p.x ? p.x - w : p.x + p.w, ty < p.y ? p.y - h : p.y + p.h, rot, 'corner', c, false);
        [x, y] = centred(def, tx, ty, rot);
        return finish(grid, def, tx, ty, x, y, rot, null, c, nudge);
      }
      const side = dyo >= dxo ? (ty < p.y ? 'N' : 'S') : (tx < p.x ? 'W' : 'E');
      if (manual && rot !== FACE[side]) return finish(grid, def, tx, ty, x, y, rot, null, side, nudge);  // manual rotation wins
      rot = FACE[side];
      const [w, h] = footprintFor(def, rot);
      [x, y] = centred(def, tx, ty, rot);
      let flush = false;
      // tapped just past the end of the pitch (≤ 2 tiles into the corner): stay inside the touchline span, the corner
      // is for corner pieces; further out is deliberate
      const inSpan = (v, L, lo, hi) => (v < lo && v > lo - 3 - (L - 1) && lo + L <= hi ? lo : v + L > hi && v + L < hi + 3 + (L - 1) && hi - L >= lo ? hi - L : v);
      if (side === 'N' || side === 'S') {
        x = p.x + fl(tx - p.x, w);
        if (tx < p.x ? p.x - tx <= 2 : tx >= p.x + p.w ? tx - (p.x + p.w) < 2 : true) x = inSpan(x, w, p.x, p.x + p.w);
        if (dyo <= h) { y = side === 'N' ? p.y - h : p.y + p.h; flush = true; }
      } else {
        y = p.y + fl(ty - p.y, h);
        if (ty < p.y ? p.y - ty <= 2 : ty >= p.y + p.h ? ty - (p.y + p.h) < 2 : true) y = inSpan(y, h, p.y, p.y + p.h);
        if (dxo <= w) { x = side === 'W' ? p.x - w : p.x + p.w; flush = true; }
      }
      // stands further out: slide towards the pitch over free ground (stop at the first piece/path in front)
      let flushWhy = null;
      if (!flush && grid.check && (def.cat === 'tribuenen' || def.variants || def.variantOf)) {
        const ns = side === 'N' || side === 'S', target = side === 'N' ? p.y - h : side === 'S' ? p.y + p.h : side === 'W' ? p.x - w : p.x + p.w;
        // opts.valid: the full placement rules (access to a path/seats) – sliding never turns a good spot into a bad one
        const at = (c) => [ns ? x : c, ns ? c : y], geo = (c) => grid.check(def, ...at(c), rot).ok, fits = (c) => geo(c) && (!valid || valid(def, ...at(c), rot));
        let c = ns ? y : x; const st = Math.sign(target - c);
        // tapped onto something (a path behind): first free spot towards the pitch within one block depth
        for (let i = 0; !fits(c) && c !== target && i < (ns ? h : w); i++) c += st;
        if (fits(c)) {
          while (c !== target && fits(c + st)) c += st;
          if (ns) y = c; else x = c;
          if (c === target) flush = true;
          else if (geo(target) && [...Array(Math.abs(target - c))].every((_, i) => geo(c + st * (i + 1)))) flushWhy = 'access';   // free ground up to the pitch, only the rules say no
        }
      }
      // flush: butt against the end of a neighbouring stand in this row if the module slot would leave a 1–2 tile gap
      // (or overlap it): adjacency by default; a block tapped more than 2 tiles away stays where it was put
      if (flush && grid.occupants) {
        const ns = side === 'N' || side === 'S', L = ns ? w : h, a0 = ns ? x : y, tc = (ns ? tx : ty) - Math.floor((L - 1) / 2);
        const row = ns ? (side === 'N' ? p.y - 1 : p.y + p.h) : (side === 'W' ? p.x - 1 : p.x + p.w);
        const segs = [], seen = new Set();
        for (let i = Math.min(a0, tc) - 3; i < Math.max(a0, tc) + L + 3; i++) for (const q of grid.occupants(ns ? i : row, ns ? row : i) || []) {
          if (seen.has(q.uid) || q.z !== 0 || !(q.kind.seats > 0)) continue; seen.add(q.uid);
          segs.push(ns ? [q.x, q.x + q.w] : [q.y, q.y + q.h]);
        }
        if (segs.length) {
          const free = (c) => !segs.some(([s0, e0]) => c < e0 && s0 < c + L) && grid.check(def, ns ? c : x, ns ? y : c, rot).ok && (!valid || valid(def, ns ? c : x, ns ? y : c, rot));
          const abuts = (c) => segs.some(([s0, e0]) => e0 === c || s0 === c + L);
          const gapTo = (c) => Math.min(...segs.map(([s0, e0]) => (e0 <= c ? c - e0 : s0 >= c + L ? s0 - c - L : 0)));
          const cands = [a0, ...segs.map(([, e0]) => e0), ...segs.map(([s0]) => s0 - L)].filter((c, i, A) => A.indexOf(c) === i && Math.abs(c - tc) <= Math.ceil(L / 2) + 2 && free(c));
          let best = null, bs = Infinity;
          for (const c of cands) { const sc = Math.abs(c - tc) - (abuts(c) ? 3 : 0) + (c === a0 ? -0.5 : 0); if (sc < bs) { bs = sc; best = c; } }
          // the module slot only loses if it leaves a small gap (1–2) that an abutting spot closes
          if (best != null && best !== a0 && !(free(a0) && (abuts(a0) || gapTo(a0) > 2))) { if (ns) x = best; else y = best; }
          else if (best != null && !free(a0)) { if (ns) x = best; else y = best; }
        }
      }
      // flush/module slots stay put (a taken slot is shown as taken); further out only slide in depth
      const fo = finish(grid, def, tx, ty, x, y, rot, flush ? 'touchline' : 'side', side, !flush && nudge, side === 'N' || side === 'S' ? 'y' : 'x');
      if (flushWhy) fo.flushWhy = flushWhy;
      return fo;
    }
  }
  return finish(grid, def, tx, ty, x, y, rot, null, null, nudge && !k.walkable);
}

/** If (x,y) collides, slide to the nearest free anchor that still covers the tapped tile (optionally on one axis). */
function finish(grid, def, tx, ty, x, y, rot, snap, side, nudge, axis = null) {
  const out = { x, y, rot, snap, side };
  if (!nudge || !grid.check) return out;
  const [w, h] = footprintFor(def, rot);
  if (w * h <= 1) return out;
  const g = grid.check(def, x, y, rot);
  if (g.ok || !BLOCKED.test(g.reason || '')) return out;
  let best = null, bd = Infinity;
  for (let ay = ty - h + 1; ay <= ty; ay++) for (let ax = tx - w + 1; ax <= tx; ax++) {
    if (axis === 'y' && ax !== x) continue;
    if (axis === 'x' && ay !== y) continue;
    const d = Math.abs(ax - x) + Math.abs(ay - y); if (d >= bd || d === 0) continue;
    if (grid.check(def, ax, ay, rot).ok) { best = [ax, ay]; bd = d; }
  }
  if (best) { out.x = best[0]; out.y = best[1]; out.snap = snap || 'nudge'; out.nudged = true; }
  return out;
}

/** The stand flush against the pitch at tile (x,y) on `side` that doesn't reach into the corner, or null. */
function flushStand(grid, p, side, x, y) {
  const r = (grid.occupants(x, y) || []).find((q) => q.z === 0 && q.kind.seats > 0 && !q.def.corner);
  if (!r) return null;
  if (side === 'N' && r.y + r.h !== p.y || side === 'S' && r.y !== p.y + p.h || side === 'W' && r.x + r.w !== p.x || side === 'E' && r.x !== p.x + p.w) return null;
  if ((side === 'N' || side === 'S') && (r.x < p.x || r.x + r.w > p.x + p.w)) return null;
  if ((side === 'W' || side === 'E') && (r.y < p.y || r.y + r.h > p.y + p.h)) return null;
  return r;
}
/** Modules of a stand family (largest first) for filling a strip: [{n, def}]. */
function famSizes(defOf, def) {
  const b = defOf(def.variantOf || def.id) || def;
  return [b, ...(b.variants || []).map(defOf).filter(Boolean)].map((q) => ({ n: q.module || q.footprint[0], def: q }));
}
/** Close the hole at a pitch corner between the touchline stand (depth dY) and the goal-line stand (depth dX):
 *  a square corner of size min(dX, dY) against the pitch corner, the rest of the hole filled with short modules of the
 *  deeper side's family. Mixed families/depths work (Holz 2-deep vs Beton 3-deep → Holz-Eck 2×2 + Beton 1er … ).
 *  Returns null unless (tx,ty) is in such a hole; else {corner, k, dX, dY, cells:[{id, x, y, rot}], label}.
 *  opts.corners: ground corner defs [{id, footprint, corner}] usable now (unlocked), opts.prefer: corner id to prefer,
 *  opts.need: 2 = both neighbours must exist (straight-stand tools), 1 = one is enough (corner tools). */
export function cornerPlan(grid, defOf, tx, ty, { corners = [], prefer = null, need = 2 } = {}) {
  const p = grid.pitch; if (!p) return null;
  const sx = tx < p.x ? -1 : tx >= p.x + p.w ? 1 : 0, sy = ty < p.y ? -1 : ty >= p.y + p.h ? 1 : 0;
  if (!sx || !sy) return null;
  const c = (sy < 0 ? 'N' : 'S') + (sx < 0 ? 'W' : 'E'), sideY = c[0], sideX = c[1];
  const rY = flushStand(grid, p, sideY, sx < 0 ? p.x : p.x + p.w - 1, sy < 0 ? p.y - 1 : p.y + p.h);
  const rX = flushStand(grid, p, sideX, sx < 0 ? p.x - 1 : p.x + p.w, sy < 0 ? p.y : p.y + p.h - 1);
  if ((rY ? 1 : 0) + (rX ? 1 : 0) < need || (!rY && !rX)) return null;
  const dY = rY ? rY.h : rX.w, dX = rX ? rX.w : rY.h;
  const x0 = sx < 0 ? p.x - dX : p.x + p.w, y0 = sy < 0 ? p.y - dY : p.y + p.h;
  if (tx < x0 || tx >= x0 + dX || ty < y0 || ty >= y0 + dY) return null;   // only inside the hole itself
  const k = Math.min(dX, dY);
  const sq = corners.filter((d) => d.footprint[0] === k && d.footprint[1] === k);
  const cdef = sq.find((d) => d.id === prefer) || sq[0] || null;
  const cells = [];
  // fill a strip along one axis with modules of `fam` (depth = the strip's other size), outward from the corner
  const strip = (fam, alongY, from, len, rot, fixed) => {
    const zs = famSizes(defOf, fam); let a = 0;
    while (a < len) {
      const z = zs.find((q) => q.n <= len - a); if (!z) break;
      const pos = sy < 0 && alongY || sx < 0 && !alongY ? from - a - z.n + 1 : from + a;
      cells.push(alongY ? { id: z.def.id, x: fixed, y: pos, rot } : { id: z.def.id, x: pos, y: fixed, rot });
      a += z.n;
    }
    return a === len;
  };
  let ok = true;
  if (cdef) {
    cells.push({ id: cdef.id, x: sx < 0 ? p.x - k : p.x + p.w, y: sy < 0 ? p.y - k : p.y + p.h, rot: CORNER[c] });
    if (dY > dX && rX) ok = strip(rX.def, true, sy < 0 ? p.y - k - 1 : p.y + p.h + k, dY - k, FACE[sideX], x0);
    else if (dX > dY && rY) ok = strip(rY.def, false, sx < 0 ? p.x - k - 1 : p.x + p.w + k, dX - k, FACE[sideY], y0);
  } else {
    // no corner of that size: extend the deeper stand across the hole
    const deepY = rY && (dY >= dX || !rX);
    if (deepY) ok = strip(rY.def, false, sx < 0 ? p.x - 1 : p.x + p.w, dX, FACE[sideY], y0);
    else ok = strip(rX.def, true, sy < 0 ? p.y - 1 : p.y + p.h, dY, FACE[sideX], x0);
  }
  if (!ok || !cells.length) return null;
  const fill = cells.filter((q) => !cdef || q.id !== cdef.id), n = fill.reduce((a, q) => a + (defOf(q.id).module || 1), 0);
  const fname = fill.length ? (defOf(fill[0].id).name || '').replace(/ · \d+er$/, '') : '';
  const label = cdef ? `${cdef.name} ${k}×${k}${fill.length ? ` + ${n}er ${fname}` : ''}` : `${n}er ${fname}`;
  return { corner: c, k, dX, dY, cdef, cells, label };
}

const TIER_TAGS = ['tier1', 'tier2', 'tier3'];
const tierOf = (tags) => TIER_TAGS.find((t) => (tags || []).includes(t)) || null;
/** Next tier up on a corner: (tx,ty) on the top of a corner piece flush in its pitch corner (Eckblock, Oberrang-Ecke, …)
 *  → the corner of the next tier that stacks on it, has the same square size and whose tier the stands on both sides
 *  already reached (Oberrang ⇒ Oberrang-Ecke, Zweiter Oberrang ⇒ Zweiter-Oberrang-Ecke). Faces the pitch corner.
 *  opts.corners: unlocked stacking corner defs, opts.prefer: id (or tier tag) to prefer, opts.need: neighbours required.
 *  Returns null or {corner, k, cdef, cells:[{id, x, y, rot}], label, upper:true}. */
export function upperCornerPlan(grid, defOf, tx, ty, { corners = [], prefer = null, need = 2 } = {}) {
  const p = grid.pitch; if (!p || !grid.top) return null;
  const sx = tx < p.x ? -1 : tx >= p.x + p.w ? 1 : 0, sy = ty < p.y ? -1 : ty >= p.y + p.h ? 1 : 0;
  if (!sx || !sy) return null;
  const below = grid.top(tx, ty);
  if (!below || !below.def || !below.def.corner || below.w !== below.h) return null;
  const k = below.w;
  if (below.x !== (sx < 0 ? p.x - k : p.x + p.w) || below.y !== (sy < 0 ? p.y - k : p.y + p.h)) return null;   // not in the pitch corner
  const c = (sy < 0 ? 'N' : 'S') + (sx < 0 ? 'W' : 'E');
  const zTop = below.z + below.height;
  // the top of the stand on each side, next to the corner, at the level the new corner starts
  const side = (x, y) => (grid.occupants(x, y) || []).find((q) => Math.abs(q.z - zTop) < 1e-3 && !q.def.corner && q.kind.seats > 0) || null;
  const nbs = [side(sx < 0 ? p.x : p.x + p.w - 1, sy < 0 ? p.y - 1 : p.y + p.h), side(sx < 0 ? p.x - 1 : p.x + p.w, sy < 0 ? p.y : p.y + p.h - 1)];
  let best = null, bs = -1;
  for (const d of corners) {
    if (!d.corner || !d.stack || d.footprint[0] !== k || d.footprint[1] !== k || !canStackOn(kindOf(d), below)) continue;
    const t = tierOf(d.tags), n = nbs.filter((q) => q && tierOf(q.def.tags) === t).length;
    if (n < need) continue;
    const sc = n * 2 + (prefer && (d.id === prefer || t === prefer) ? 5 : 0);
    if (sc > bs) { bs = sc; best = d; }
  }
  if (!best) return null;
  return { corner: c, k, cdef: best, cells: [{ id: best.id, x: below.x, y: below.y, rot: CORNER[c] }], label: `${best.name} ${k}×${k}`, upper: true };
}
