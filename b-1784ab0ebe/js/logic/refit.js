// Stadion-Tycoon – save refit after geometry changes (pure, owned by LOGIC).
// v2.1 moved the pitch to 16×8 and put every stand on a 4-tile module (some footprints shrank, a few grew).
// v2.2 (23 Dec) grew the pitch to 40×28 on a 96×96 map: stretchToPitch() moves an old layout onto the new pitch.
// Old saves keep their pieces where they still fit. A piece that now overlaps the pitch or another piece, leaves the
// map, or has lost the support it was stacked on is taken down and refunded at its full purchase price.
import { PITCH, MAP, START_PLOTS, STAND_MODULE } from './config.js';
import { PIECES } from './catalog.js';
import { fpOf, invalidate, analyze } from './layout.js';

const E = 1e-6;
/** Version of the one-time stand alignment (world.aligned). New games start aligned; older saves get one pass. */
export const ALIGN_V = 1;
const FACE_ODD = { N: 0, S: 0, W: 1, E: 1 };   // footprint along the side: rot even for N/S, odd for W/E

/** One-time pass for saves from before the 16×8 pitch / 4-tile modules (and saves refitted before this pass existed):
 *  front-row stands within 2 tiles of the pitch slide flush against it, then gaps of 1–2 tiles between neighbouring
 *  stands along each side close (and the first stand moves to the pitch corner when it's 1–2 tiles off). Tiers stacked
 *  on a stand move with it. Nothing moves onto another piece, a path, unowned land or the pitch. Returns moves done. */
function compactStands(world) {
  const pt = world.pitch, W = world.w, H = world.h, P = world.plot || 8, plots = new Set(world.plots || []);
  const occ = new Map(), K = (x, y) => y * W + x;
  const rect = (p) => { const [w, h] = fpOf(PIECES[p.id], p.rot || 0); return { x: p.x, y: p.y, w, h }; };
  const mark = (p, on) => { const r = rect(p); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const k = K(x, y); let a = occ.get(k); if (on) { if (!a) occ.set(k, (a = [])); a.push(p); } else if (a) { const i = a.indexOf(p); if (i >= 0) a.splice(i, 1); } } };
  for (const p of world.pieces) if (PIECES[p.id] && !PIECES[p.id].overPitch) mark(p, true);
  const inPitch = (x, y) => x >= pt.x && x < pt.x + pt.w && y >= pt.y && y < pt.y + pt.h;
  const owned = (x, y) => plots.has(`${Math.floor(x / P)},${Math.floor(y / P)}`);
  const groupOf = (b) => { const r = rect(b); return [b, ...world.pieces.filter((q) => q !== b && (q.z || 0) > 0 && PIECES[q.id] && (() => { const s2 = rect(q); return s2.x >= r.x && s2.y >= r.y && s2.x + s2.w <= r.x + r.w && s2.y + s2.h <= r.y + r.h; })())]; };
  const tryMove = (b, dx, dy) => {
    if (!dx && !dy) return false;
    const g = groupOf(b), inG = new Set(g);
    for (const q of g) { const r = rect(q); for (let y = r.y + dy; y < r.y + dy + r.h; y++) for (let x = r.x + dx; x < r.x + dx + r.w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H || inPitch(x, y) || !owned(x, y)) return false;
      if ((occ.get(K(x, y)) || []).some((o) => !inG.has(o))) return false;
    } }
    for (const q of g) mark(q, false);
    for (const q of g) { q.x += dx; q.y += dy; }
    for (const q of g) mark(q, true);
    return true;
  };
  const isStand = (d) => d && d.cat === 'tribuenen' && d.seats > 0 && !d.corner && !d.stack;
  let moves = 0;
  for (const side of ['N', 'S', 'W', 'E']) {
    const ns = side === 'N' || side === 'S';
    const gapOf = (r) => (side === 'N' ? pt.y - (r.y + r.h) : side === 'S' ? r.y - (pt.y + pt.h) : side === 'W' ? pt.x - (r.x + r.w) : r.x - (pt.x + pt.w));
    const onSide = (p) => { const d = PIECES[p.id]; if (!isStand(d) || (p.z || 0) > 0 || ((p.rot || 0) & 1) !== FACE_ODD[side]) return false;
      const r = rect(p), g = gapOf(r); if (g < 0 || g > 2) return false;
      return ns ? r.x < pt.x + pt.w && r.x + r.w > pt.x : r.y < pt.y + pt.h && r.y + r.h > pt.y; };
    // 1) flush against the pitch
    for (const p of world.pieces.filter(onSide)) { const g = gapOf(rect(p)); if (g > 0 && tryMove(p, ns ? 0 : (side === 'W' ? g : -g), ns ? (side === 'N' ? g : -g) : 0)) moves++; }
    // 2) close 1–2 tile gaps along the side (towards the previous stand / the pitch corner)
    const row = world.pieces.filter((p) => onSide(p) && gapOf(rect(p)) === 0).sort((a, b) => (ns ? a.x - b.x : a.y - b.y));
    let end = ns ? pt.x : pt.y, shift = 0;          // shift: how far the previous stand moved (chains close up together)
    for (const p of row) {
      const r = rect(p), s0 = ns ? r.x : r.y, gap = s0 - end;
      let moved = 0;
      if (gap >= 1 && gap <= 2 + shift && tryMove(p, ns ? -gap : 0, ns ? 0 : -gap)) { moves++; moved = gap; }
      shift = moved;
      const r2 = rect(p); end = Math.max(end, ns ? r2.x + r2.w : r2.y + r2.h);
    }
  }
  return moves;
}

/** One axis of the stretch from an old pitch span [o0, o0+oL) to the new one [n0, n0+nL). Three classes:
 *  0 = before the pitch (shifts with the near edge), 1 = alongside it (shifts so the old run sits centred on the new
 *  touchline, rounded to the stand module), 2 = past it (shifts with the far edge). The two gaps that open between the
 *  classes are "inserted" bands. */
function axisMap(o0, oL, n0, nL) {
  const mid = Math.round((nL - oL) / 2 / STAND_MODULE) * STAND_MODULE;
  const d = [n0 - o0, n0 - o0 + mid, n0 + nL - (o0 + oL)];
  const cls = (a, len) => {
    if (a + len <= o0) return 0;
    if (a >= o0 + oL) return 2;
    if (a >= o0 && a + len <= o0 + oL) return 1;
    const c = a + len / 2; return c < o0 ? 0 : c > o0 + oL ? 2 : 1;   // straddles an edge: by its centre
  };
  // old coordinate(s) a new tile came from (inserted bands: both tiles at the seam)
  const inv = (n) => {
    if (n < o0 + d[0]) return [n - d[0]];
    if (n >= o0 + oL + d[2]) return [n - d[2]];
    if (n >= o0 + d[1] && n < o0 + oL + d[1]) return [n - d[1]];
    return n < o0 + d[1] ? [o0 - 1, o0] : [o0 + oL - 1, o0 + oL];
  };
  return { d, cls, inv };
}

/** Move an old layout onto the new pitch (only when world.pitch differs from PITCH). The plane is stretched around
 *  the pitch: stands along the old touchlines move to the new touchlines (centred on them, still flush), goal-line
 *  stands to the new goal lines, corner pieces to the new corners, everything else keeps its position relative to the
 *  nearest pitch edge. Stacked pieces move with the block under them. Paths that ran across a seam are extended across
 *  the gap that opened (free), so rings stay connected. Land: every new plot whose land mostly came from owned land,
 *  or that holds a moved piece, is owned (the extra plots are free: world.plotsFree keeps land prices where they were).
 *  The map grows to MAP. Returns {from, moved, paths, plots} or null. */
/** More stands flush against the old 16×8 rect than against the new pitch: the pieces are still in the old layout. */
const flushCount = (world, pt, noCorners = false) => world.pieces.filter((q) => {
  const d = PIECES[q.id]; if (!d || d.cat !== 'tribuenen' || (q.z | 0) > 0 || noCorners && d.corner) return false;
  const [w, h] = fpOf(d, q.rot || 0), inX = q.x < pt.x + pt.w && q.x + w > pt.x, inY = q.y < pt.y + pt.h && q.y + h > pt.y;
  return inX && (q.y + h === pt.y || q.y === pt.y + pt.h) || inY && (q.x + w === pt.x || q.x === pt.x + pt.w);
}).length;
/** Ground pieces (not over-pitch) that overlap a pitch rect: a layout never has any inside its own pitch. */
const insideCount = (world, pt) => world.pieces.filter((q) => {
  const d = PIECES[q.id]; if (!d || d.overPitch || (q.z | 0) > 0) return false;
  const [w, h] = fpOf(d, q.rot || 0); return q.x < pt.x + pt.w && q.x + w > pt.x && q.y < pt.y + pt.h && q.y + h > pt.y;
}).length;
/** How well a pitch rect explains the layout: straight stands flush on its lines, minus pieces standing on it. */
const fitScore = (world, pt) => flushCount(world, pt, true) - 2 * insideCount(world, pt);
/** The old pitch whose touchlines the stands fit best (better than the new pitch), or null. */
function oldLayout(world) {
  const b = fitScore(world, PITCH); let best = null, bn = -Infinity;
  for (const o of OLD_PITCHES) { const a = fitScore(world, o); if (a > bn) { best = o; bn = a; } }
  return best && bn > 0 && bn > b ? best : null;
}
/** Layout version of state.world (world.layoutV): 3 = 40×28 pitch on 96×96. Saves below it get stretched once.
 *  LAYOUT_GEOM is the geometry of that version, kept here on purpose (not imported from config.js): a browser that runs
 *  a stale config.js next to a fresh refit.js (Safari, 23 Dec: a 14×8 config from 17:10 with the 22:35 refit) must not
 *  "migrate" a save onto the wrong pitch – mixedModules() makes the refit leave the world untouched instead. Bump all
 *  three (config PITCH/MAP, LAYOUT_V, LAYOUT_GEOM) together. */
export const LAYOUT_V = 3;
export const LAYOUT_GEOM = { pitch: { x: 28, y: 36, w: 40, h: 28 }, map: { w: 96, h: 96, plot: 8 } };
export function mixedModules() {
  const g = LAYOUT_GEOM; return PITCH.x !== g.pitch.x || PITCH.y !== g.pitch.y || PITCH.w !== g.pitch.w || PITCH.h !== g.pitch.h || MAP.w !== g.map.w || MAP.h !== g.map.h || MAP.plot !== g.map.plot;
}
/** Geometry signature of a world ("40x28@28,36/96x96"): the save's own record of the layout it was built for. */
export const geomSig = (w) => w && w.pitch ? `${w.pitch.w}x${w.pitch.h}@${w.pitch.x},${w.pitch.y}/${w.w | 0}x${w.h | 0}` : '?';
export const CURRENT_SIG = geomSig({ pitch: LAYOUT_GEOM.pitch, w: LAYOUT_GEOM.map.w, h: LAYOUT_GEOM.map.h });
/** Does this saved world need the layout migration (any old geometry, any half-done state, or no marker)? */
export function needsLayoutMigration(world) {
  if (!world || !world.pitch) return false;
  return (world.layoutV | 0) < LAYOUT_V || geomSig(world) !== CURRENT_SIG;
}
// every pitch an old save can have been built around (all on the 72×72 map)
const OLD_PITCHES = [
  { x: 28, y: 32, w: 16, h: 8 },   // v2.1 (05cdca0, 20:04): 16×8
  { x: 29, y: 32, w: 14, h: 8 },   // v2.0 (f38b546, 17:10): 14×8
];
export function stretchToPitch(state) {
  const world = state.world, n = PITCH;
  let o = world.pitch;
  const same = (a) => a && a.x === n.x && a.y === n.y && a.w === n.w && a.h === n.h;
  // half-migrated save (23 Dec, a reload while the 40×28 config was live but the stretch wasn't): the pitch rect is
  // already the new one but the map and the pieces are still the old 72×72 layout → stretch from the old 16×8 pitch
  // (also when the marker claims v3 but the map is still small: the marker can have been written by a mixed-version client)
  if (same(o) && ((world.layoutV | 0) < LAYOUT_V || (world.w | 0) > 0 && world.w < MAP.w)) {
    const ol = oldLayout(world);
    if (ol || ((world.w | 0) > 0 && world.w < MAP.w)) o = { ...(ol || OLD_PITCHES[0]) };
  }
  if (!o || same(o)) { if (world.pitch && (world.layoutV | 0) < LAYOUT_V) world.layoutV = LAYOUT_V; world.geom = geomSig(world); return null; }
  const oldPlot = world.plot || 8, oldOwned = new Set(world.plots || []), oldBought = Math.max(0, (world.plots || []).length - 9 - (world.plotsFree | 0));
  const ownedOld = (x, y) => x >= 0 && y >= 0 && x < (world.w || 72) && y < (world.h || 72) && oldOwned.has(`${Math.floor(x / oldPlot)},${Math.floor(y / oldPlot)}`);
  const ax = axisMap(o.x, o.w, n.x, n.w), ay = axisMap(o.y, o.h, n.y, n.h);
  let L0 = null; try { invalidate(state); L0 = analyze(state); } catch {}
  const wasReached = new Set(); if (L0) for (const p of world.pieces) { const i = L0.info.get(p.uid); if (i && i.connected && PIECES[p.id] && PIECES[p.id].seats > 0 && !(p.z > 0)) wasReached.add(p.uid); }
  const rect = (p) => { const d = PIECES[p.id]; const [w, h] = d ? fpOf(d, p.rot || 0) : [1, 1]; return { x: p.x, y: p.y, w, h }; };
  // shift per piece: ground pieces by their own footprint, stacked ones by the ground piece under them. Ground pieces that
  // a stacked piece spans (an Oberrang offset by a tile over two blocks, a Membrandach over a row) form one cluster and
  // move together – by the class of the cluster's bounding box – so a stand row wider than the old pitch isn't torn
  // apart (Dan's 14×8 save: 6 Oberrang-2 + 7 Membrandächer lost their support). A cluster that would land on the new
  // pitch (e.g. a whole ring) falls back to per-piece shifts. Every shift is clamped to the new map.
  const ovl = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const clampS = (r, s) => [Math.max(-r.x, Math.min(MAP.w - r.w - r.x, s[0])), Math.max(-r.y, Math.min(MAP.h - r.h - r.y, s[1]))];
  const own = (r) => [ax.d[ax.cls(r.x, r.w)], ay.d[ay.cls(r.y, r.h)]];
  const shift = new Map(), ground = [];
  for (const p of world.pieces) { const d = PIECES[p.id]; if (!d || d.overPitch || (p.z || 0) > 0) continue; ground.push([p, rect(p), null]); }
  const par = ground.map((_, i) => i), root = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (const q of world.pieces) {
    const d = PIECES[q.id]; if (!d || d.overPitch || !((q.z || 0) > 0)) continue;
    const r = rect(q); let first = -1;
    for (let i = 0; i < ground.length; i++) if (ovl(ground[i][1], r)) { if (first < 0) first = i; else par[root(i)] = root(first); }
  }
  const clusters = new Map(); ground.forEach((g, i) => { const k = root(i); if (!clusters.has(k)) clusters.set(k, []); clusters.get(k).push(g); });
  for (const members of clusters.values()) {
    let U = null;
    if (members.length > 1) {
      const x0 = Math.min(...members.map((g) => g[1].x)), y0 = Math.min(...members.map((g) => g[1].y));
      U = { x: x0, y: y0, w: Math.max(...members.map((g) => g[1].x + g[1].w)) - x0, h: Math.max(...members.map((g) => g[1].y + g[1].h)) - y0 };
      const s = clampS(U, own(U)), moved = { x: U.x + s[0], y: U.y + s[1], w: U.w, h: U.h };
      if (ovl(U, o) || ovl(moved, n)) U = null; else for (const g of members) g[2] = s;
    }
    if (!U) for (const g of members) g[2] = clampS(g[1], own(g[1]));
    for (const g of members) shift.set(g[0], g[2]);
  }
  for (const p of world.pieces) {
    const d = PIECES[p.id]; if (!d || d.overPitch || shift.has(p)) continue;
    const r = rect(p), cx = r.x + (r.w >> 1), cy = r.y + (r.h >> 1);
    const base = ground.find(([, b]) => cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.h);
    shift.set(p, base ? base[2] : clampS(r, own(r)));
  }
  // paths across a seam: remember neighbouring path tiles whose shifts differ
  const isPath = (p) => { const d = PIECES[p.id]; return d && d.walk && !d.entry && d.footprint[0] === 1 && d.footprint[1] === 1 && (p.z || 0) === 0; };
  const pathAt = new Map(); for (const p of world.pieces) if (isPath(p)) pathAt.set(p.x + ',' + p.y, p);
  const bridges = [];
  for (const p of pathAt.values()) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const q = pathAt.get((p.x + dx) + ',' + (p.y + dy)); if (!q) continue;
    const a = shift.get(p), b = shift.get(q); if (a[0] !== b[0] || a[1] !== b[1]) bridges.push([p, q]);
  }
  let moved = 0;
  for (const p of world.pieces) { const s = shift.get(p); if (!s) continue; if (s[0] || s[1]) moved++; p.x += s[0]; p.y += s[1]; }
  world.pitch = { ...PITCH };
  world.w = MAP.w; world.h = MAP.h; world.plot = MAP.plot;
  // fill the gaps along bridged paths (same path type, paid 0) where the ground is free
  const occ = new Set();
  for (const p of world.pieces) { const d = PIECES[p.id]; if (!d || d.overPitch) continue; const r = rect(p); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) occ.add(x + ',' + y); }
  const inPitch = (x, y) => x >= n.x && x < n.x + n.w && y >= n.y && y < n.y + n.h;
  let uid = Math.max(world.nextUid | 0, ...world.pieces.map((p) => +p.uid || 0)) + 1, paths = 0;
  for (const [p, q] of bridges) {
    const sx = Math.sign(q.x - p.x), sy = Math.sign(q.y - p.y);
    for (let x = p.x + sx, y = p.y + sy, i = 0; (x !== q.x || y !== q.y) && i < 200; x += sx, y += sy, i++) {
      const k = x + ',' + y; if (occ.has(k) || inPitch(x, y) || x < 0 || y < 0 || x >= MAP.w || y >= MAP.h) continue;
      world.pieces.push({ uid: uid++, id: p.id, x, y, rot: 0, z: 0, paid: 0, placedAt: -1e9 }); occ.add(k); paths++;
    }
  }
  world.nextUid = uid;
  // land
  const P = MAP.plot, owned = new Set(START_PLOTS);
  for (let py = 0; py < MAP.h / P; py++) for (let px = 0; px < MAP.w / P; px++) {
    let land = 0, own = 0;
    for (let y = py * P; y < py * P + P; y++) for (let x = px * P; x < px * P + P; x++) {
      if (inPitch(x, y)) continue; land++;
      const xs = ax.inv(x), ys = ay.inv(y);
      if (xs.every((ox) => ys.every((oy) => ownedOld(ox, oy)))) own++;
    }
    if (land && own * 2 >= land) owned.add(`${px},${py}`);
  }
  for (const p of world.pieces) { const d = PIECES[p.id]; if (!d || d.overPitch) continue; const r = rect(p); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (x >= 0 && y >= 0 && x < MAP.w && y < MAP.h && !inPitch(x, y)) owned.add(`${Math.floor(x / P)},${Math.floor(y / P)}`); }
  world.plots = [...owned];
  world.plotsFree = Math.max(0, world.plots.length - START_PLOTS.length - oldBought);   // land price keeps counting what you bought
  // seats that reached the paths only through a neighbour across a seam (goal-line stands via the corner block): the
  // shortest free Trampelpfad over free owned ground to the path network
  let links = 0;
  if (wasReached.size) {
    const W = MAP.w, H = MAP.h, own = new Set(world.plots), free = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !inPitch(x, y) && !occ.has(x + ',' + y) && own.has(`${Math.floor(x / P)},${Math.floor(y / P)}`);
    for (let pass = 0; pass < 40; pass++) {
      invalidate(state); const L = analyze(state);
      const lost = world.pieces.find((p) => wasReached.has(p.uid) && !(L.info.get(p.uid) || {}).connected && !p._noLink);
      if (!lost) break;
      const r = rect(lost), prev = new Map(), q = [];
      for (let x = r.x - 1; x <= r.x + r.w; x++) for (let y = r.y - 1; y <= r.y + r.h; y++) {
        const edge = (x === r.x - 1 || x === r.x + r.w) !== (y === r.y - 1 || y === r.y + r.h);
        if (edge && free(x, y)) { prev.set(x + ',' + y, null); q.push([x, y, 0]); }
      }
      let hit = null;
      for (let i = 0; i < q.length && !hit; i++) {
        const [x, y, dd] = q[i];
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => L.walkReached[(y + dy) * W + x + dx])) { hit = [x, y]; break; }
        if (dd >= 16) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (x + dx) + ',' + (y + dy); if (!prev.has(k) && free(x + dx, y + dy)) { prev.set(k, x + ',' + y); q.push([x + dx, y + dy, dd + 1]); } }
      }
      if (!hit) { lost._noLink = true; continue; }
      for (let k = hit[0] + ',' + hit[1]; k; k = prev.get(k)) { const [x, y] = k.split(',').map(Number); world.pieces.push({ uid: uid++, id: 'trampelpfad', x, y, rot: 0, z: 0, paid: 0, placedAt: -1e9 }); occ.add(k); links++; }
      world.rev = (world.rev | 0) + 1;
    }
    for (const p of world.pieces) delete p._noLink;
    world.nextUid = uid;
  }
  world.layoutV = LAYOUT_V; world.geom = geomSig(world);
  return { from: { ...o }, moved, paths, links, plots: world.plots.length };
}

/** Refit state.world in place. Returns {removed:[ids], refund}. Idempotent: a valid world is left untouched. */
export function refitWorld(state) {
  const world = state && state.world; const out = { removed: [], refund: 0 };
  if (!world || !Array.isArray(world.pieces)) return out;
  // stale config.js next to this file (mixed module versions): don't touch the layout at all – no stretch, no pitch
  // rewrite, no drops. The engine loads every module under a per-load URL now, so this only guards odd caches.
  if (mixedModules()) { out.skipped = 'mixed-modules'; return out; }
  const st = stretchToPitch(state); if (st) out.stretched = st;
  const p0 = world.pitch;
  if (!p0 || p0.x !== PITCH.x || p0.y !== PITCH.y || p0.w !== PITCH.w || p0.h !== PITCH.h) world.pitch = { ...PITCH };
  if (world.w !== MAP.w || world.h !== MAP.h || world.plot !== MAP.plot) { world.w = MAP.w; world.h = MAP.h; world.plot = MAP.plot; }
  const pt = world.pitch, W = world.w, H = world.h;
  const inPitch = (x, y) => x >= pt.x && x < pt.x + pt.w && y >= pt.y && y < pt.y + pt.h;
  const cols = new Map();                       // "x,y" → [{z0, z1, def}] of kept pieces
  const keep = [], drop = [];
  // bases first, so stacked pieces can find their support
  const order = world.pieces.map((p, i) => [p, i]).sort((a, b) => (a[0].z || 0) - (b[0].z || 0) || a[1] - b[1]);
  for (const [p] of order) {
    const def = PIECES[p.id];
    if (!def) { keep.push(p); continue; }
    if (def.overPitch) { p.x = pt.x; p.y = pt.y; p.rot = 0; keep.push(p); continue; }
    const [w, h] = fpOf(def, p.rot || 0), z0 = p.z || 0, z1 = z0 + Math.max(def.height || 0, 0.01);
    // stacked pieces: the same rule as placement (layout.geomCheck) – on every tile the top piece below carries a fitting
    // tag, and the piece rests on the highest of them (uneven support is fine: a Membrandach over Oberrang + front row)
    const fitsAt = (px, py, own) => {
      let rests = !def.stack;
      for (let yy = py; yy < py + h; yy++) for (let xx = px; xx < px + w; xx++) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || inPitch(xx, yy)) return false;
        if (own && !own.has(`${Math.floor(xx / (world.plot || 8))},${Math.floor(yy / (world.plot || 8))}`)) return false;
        const c = cols.get(xx + ',' + yy) || [];
        if (c.some((q) => z0 < q.z1 - E && q.z0 < z1 - E)) return false;
        if (def.stack) {
          let top = null; for (const q of c) if (q.z1 <= z0 + 1e-3 && (!top || q.z1 > top.z1)) top = q;
          if (!top || !def.stack.on.some((t) => (top.def.tags || []).includes(t))) return false;
          if (Math.abs(top.z1 - z0) < 1e-3) rests = true;
        }
      }
      return rests;
    };
    let ok = fitsAt(p.x, p.y, null);
    // never wipe what can stay: a piece that doesn't fit any more moves to the nearest valid spot on owned land
    // (ground pieces within 8 tiles, stacked ones within 4 at the same height on a fitting support) before it's refunded
    if (!ok) {
      const own = new Set(world.plots || []), R = z0 > 0 ? 4 : 8;
      for (let d = 1; d <= R && !ok; d++) for (let dy = -d; dy <= d && !ok; dy++) for (let dx = -d; dx <= d && !ok; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        if (fitsAt(p.x + dx, p.y + dy, own)) { p.x += dx; p.y += dy; ok = true; out.relocated = (out.relocated || 0) + 1; }
      }
    }
    if (!ok) { drop.push(p); continue; }
    keep.push(p);
    for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
      const k = xx + ',' + yy; let c = cols.get(k); if (!c) cols.set(k, (c = []));
      c.push({ z0, z1: z0 + (def.height || 0), def });
    }
  }
  const needAlign = (world.aligned | 0) < ALIGN_V;
  if (!drop.length) {
    if (needAlign) { world.aligned = ALIGN_V; out.aligned = compactStands(world); }
    if (out.aligned || st || out.relocated) { if ((st || out.relocated) && state.undo) state.undo = null; world.rev = (world.rev | 0) + 1; try { invalidate(state); } catch {} }
    return out;
  }
  const gone = new Set(drop);
  world.pieces = world.pieces.filter((p) => !gone.has(p));
  for (const p of drop) { out.removed.push(p.id); out.refund += p.paid || 0; }
  state.money = (state.money || 0) + out.refund;
  if (needAlign) { world.aligned = ALIGN_V; out.aligned = compactStands(world); }
  if (state.undo) state.undo = null;
  world.rev = (world.rev | 0) + 1;
  try { invalidate(state); } catch {}
  return out;
}
