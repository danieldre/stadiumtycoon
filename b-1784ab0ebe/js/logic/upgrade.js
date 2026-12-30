// Stadion-Tycoon – in-place stand upgrades ("Ausbauen", 24 Dec, Dan: "scaling of the stadium should still happen with
// the size of the stands – otherwise you always have to move the stands"). Pure, owned by LOGIC.
//
// A stand is replaced by the best unlocked family further up its chain, with the SAME module length and the same
// facing, so it keeps its place along the touchline. A deeper family grows outward (away from the pitch); a corner
// grows along both axes. What stands behind it can be pushed outward by the growth (opts.push): everything in the way
// moves as a block (a stand with its tiers, a roof spanning two blocks with both), pushed pieces push what is behind
// them, paths that land on another path merge into it, and paths that lost a neighbour get a free bridge (like the
// refit's seam bridges). Upper tiers on an upgraded block are rebuilt to match when their counterpart is unlocked
// (Oberrang → Mega-Oberrang …), otherwise they stay on top at the new height. One plan, one undo step.
import { PIECES } from './catalog.js';
import { fpOf, buildGrid, stackedAbove, pitchDist, analyze } from './layout.js';
import { plan as econPlan } from './econ.js';

/** Upgrade chains of ground stands: family ids, weakest first. A stand goes to the best unlocked family after it. */
export const UP_CHAINS = [
  ['holzbank', 'sitzreihe', 'schalensitze', 'holztribuene', 'stahlrohr', 'betonblock', 'steilwand', 'megablock'],
  ['haupttribuene', 'steilwand', 'megablock'],
  ['stehwall', 'stehstufen', 'stehkurve', 'gelbewand'],
  ['eckholz', 'kurvenblock', 'steilwandecke', 'megaecke'],
];
/** Upper tiers: rebuilt to match a deeper block (same depth), else kept on top. */
export const UP_UPPER = [
  ['oberrang', 'megaoberrang'], ['oberrang2', 'ultraoberrang'],
  ['oberrangecke', 'megaoberrangecke'], ['oberrang2ecke', 'ultraoberrangecke'],
];
const CHAIN_OF = new Map(), UPPER_OF = new Map();
for (const c of UP_CHAINS) c.forEach((id, i) => { if (!CHAIN_OF.has(id)) CHAIN_OF.set(id, []); CHAIN_OF.get(id).push({ chain: c, i }); });
for (const c of UP_UPPER) c.forEach((id, i) => UPPER_OF.set(id, { chain: c, i }));

export const famOf = (d) => (d ? d.variantOf || d.id : null);
const lenOf = (d) => d.module || d.footprint[0];
const depthOf = (d) => (d.corner ? d.footprint[0] : d.footprint[1]);
/** The module of family `fam` with length n (corners: the family itself). */
export function moduleOf(fam, n, corner = false) {
  const b = PIECES[fam]; if (!b) return null;
  if (corner || b.corner) return b;
  if ((b.module || b.footprint[0]) === n) return b;
  const v = PIECES[`${fam}_${n}`];
  return v && v.footprint[0] === n ? v : null;
}
/** Is this piece part of an upgrade chain (ground stand or upper tier)? */
export const upgradable = (d) => !!d && (CHAIN_OF.has(famOf(d)) || UPPER_OF.has(famOf(d)));

/** Best unlocked target def for a ground stand def (null: top of its chain / nothing unlocked). H.isUnlocked(state, id). */
export function targetFor(state, d, H, opts = {}) {
  const list = CHAIN_OF.get(famOf(d)); if (!list) return null;
  let best = null, bestRank = -1;
  for (const { chain, i } of list) {
    const order = [];
    for (let j = i + 1; j < chain.length; j++) order.push(j);
    if (!opts.step) order.reverse();
    for (const j of order) {
      if (opts.to && chain[j] !== opts.to) continue;
      const t = moduleOf(chain[j], lenOf(d), !!d.corner);
      if (!t || !H.isUnlocked(state, t.id) || depthOf(t) < depthOf(d)) continue;
      const rank = opts.step ? 1e3 - j : j;
      if (rank > bestRank) { best = t; bestRank = rank; }
      break;
    }
  }
  return best;
}
/** Next family in the chain that is still locked: {name, tier} (for "Nächste Stufe ab Stufe N"). */
export function nextLocked(state, d, H) {
  const list = CHAIN_OF.get(famOf(d)); if (!list) return null;
  for (const { chain, i } of list) for (let j = i + 1; j < chain.length; j++) {
    const t = moduleOf(chain[j], lenOf(d), !!d.corner);
    if (t && !H.isUnlocked(state, t.id)) return { id: t.id, name: PIECES[chain[j]].name, tier: t.unlock?.tier ?? null };
  }
  return null;
}
function upperTarget(state, qd, depth, H) {
  const u = UPPER_OF.get(famOf(qd)); if (!u) return null;
  for (let j = u.chain.length - 1; j > u.i; j--) {
    const t = moduleOf(u.chain[j], lenOf(qd), !!qd.corner);
    if (t && H.isUnlocked(state, t.id) && depthOf(t) === depth) return t;
  }
  return null;
}

const rectOf = (p, d = PIECES[p.id]) => { const [w, h] = fpOf(d, p.rot || 0); return { x: p.x, y: p.y, w, h }; };
const ovl = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Rect of piece p as `to`: the pitch-facing edge stays, the block grows away from the pitch centre. */
function growRect(p, from, to, pt) {
  const r = rectOf(p, from), [w2, h2] = fpOf(to, p.rot || 0);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, pcx = pt.x + pt.w / 2, pcy = pt.y + pt.h / 2;
  let x = r.x, y = r.y, vx = 0, vy = 0;
  if (w2 !== r.w) { if (cx < pcx) { x = r.x + r.w - w2; vx = -(w2 - r.w); } else vx = w2 - r.w; }
  if (h2 !== r.h) { if (cy < pcy) { y = r.y + r.h - h2; vy = -(h2 - r.h); } else vy = h2 - r.h; }
  return { x, y, w: w2, h: h2, v: [vx, vy] };
}
/** Side of the pitch a rect is on: N/E/S/W, a corner NW/NE/SE/SW, or null (overlaps the pitch span on both axes). */
export function sideOf(r, pt) {
  const n = r.y + r.h <= pt.y, s = r.y >= pt.y + pt.h, w = r.x + r.w <= pt.x, e = r.x >= pt.x + pt.w;
  if (n && w) return 'NW'; if (n && e) return 'NE'; if (s && e) return 'SE'; if (s && w) return 'SW';
  return n ? 'N' : s ? 'S' : w ? 'W' : e ? 'E' : null;
}
const ringDist = (world, r) => { let d = 1e9; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const q = pitchDist(world, x, y); if (q < d) d = q; } return d; };
const isGroundStand = (d) => !!d && d.seats > 0 && !d.stack && !d.overPitch && (d.cat === 'tribuenen' || d.cat === 'sitze');

/** Ground piece index under piece index i (itself when it's on the ground). */
function rootIndex(world, G, i) {
  const p = world.pieces[i]; if (!((p.z || 0) > 0)) return i;
  const c = G[p.y * world.w + p.x]; return c && c.length ? c[0] : -1;
}

/** The stands an "Ausbauen" of uid covers: 'one' (its block), 'side' (every ground stand on that side of the pitch at
 *  the same distance, plus the corners at both ends), 'ring' (all four sides + corners at that distance). → [uid] */
export function upgradeScope(state, uid, scope = 'one') {
  const world = state.world, pcs = world.pieces, pt = world.pitch;
  const G = buildGrid(world);
  const i0 = pcs.findIndex((p) => p.uid === uid); if (i0 < 0) return [];
  const ri = rootIndex(world, G, i0); if (ri < 0) return [];
  const root = pcs[ri], rd = PIECES[root.id]; if (!isGroundStand(rd)) return [];
  if (scope === 'one') return [root.uid];
  const r0 = rectOf(root, rd), side = sideOf(r0, pt), d0 = ringDist(world, r0);
  const ADJ = { N: ['N', 'NW', 'NE'], S: ['S', 'SE', 'SW'], W: ['W', 'NW', 'SW'], E: ['E', 'NE', 'SE'], NW: ['NW', 'N', 'W'], NE: ['NE', 'N', 'E'], SE: ['SE', 'S', 'E'], SW: ['SW', 'S', 'W'] };
  const want = scope === 'ring' ? null : new Set(ADJ[side] || [side]);
  const out = [];
  for (const p of pcs) {
    const d = PIECES[p.id]; if ((p.z || 0) > 0 || !isGroundStand(d)) continue;
    const r = rectOf(p, d); if (ringDist(world, r) !== d0) continue;
    const s = sideOf(r, pt); if (!s) continue;
    if (want && !want.has(s)) continue;
    // corners of a side: only the corner pieces themselves (a straight stand in a corner region belongs to no side)
    if (want && s.length === 2 && side.length === 1 && !d.corner) continue;
    out.push(p.uid);
  }
  return out;
}

const mergeV = (a, b) => {
  if (!a) return b.slice();
  const r = a.slice();
  for (let k = 0; k < 2; k++) {
    if (!b[k]) continue;
    if (r[k] && Math.sign(r[k]) !== Math.sign(b[k])) return null;
    if (Math.abs(b[k]) > Math.abs(r[k])) r[k] = b[k];
  }
  return r;
};
const sameV = (a, b) => (a ? a[0] : 0) === (b ? b[0] : 0) && (a ? a[1] : 0) === (b ? b[1] : 0);
const isPathDef = (d) => !!d && d.walk && !d.entry && d.footprint[0] === 1 && d.footprint[1] === 1;

/**
 * planUpgrade(state, uids, H, opts) – nothing in state changes.
 *   H = {isUnlocked, placeCost(state, id, ahead), refundRate(state), pieceRefund(state, p, rate), money}
 *   opts.push: push pieces behind outward · opts.step: only the next family · opts.preview: effective seat gain (plan)
 * → {ok, reason?, steps:[{uid, from, to, x, y, ups:[{uid, from, to}], kept}], cost, refund, net, seatsRaw, seats?,
 *    blockers:[{uid, id, name, x, y}], needPush, pushed:[…], merged, bridges, skipped:[{uid, reason}], _apply}
 */
export function planUpgrade(state, uids, H, opts = {}) {
  const world = state.world, pcs = world.pieces, pt = world.pitch, W = world.w, HH = world.h, P = world.plot || 8;
  const owned = new Set(world.plots || []);
  const G = buildGrid(world), Lg = { cols: G };
  const idx = new Map(pcs.map((p, i) => [p.uid, i]));
  const K0 = (x, y) => y * W + x;
  const fail = (reason, extra = {}) => ({ ok: false, reason, steps: [], cost: 0, refund: 0, net: 0, seatsRaw: 0, blockers: [], skipped: [], ...extra });

  // roots: the ground stands under the given pieces
  const roots = [], seen = new Set();
  for (const uid of uids || []) {
    const i = idx.get(uid); if (i == null) continue;
    const ri = rootIndex(world, G, i); if (ri < 0 || seen.has(ri)) continue;
    if (!isGroundStand(PIECES[pcs[ri].id])) continue;
    seen.add(ri); roots.push(ri);
  }
  if (!roots.length) return fail('Hier gibt es keine Tribüne zum Ausbauen');

  const steps = [], skipped = [];
  const inStep = new Set();                       // piece indices replaced or re-stacked by a step
  const depthAfter = new Map();                   // straight root index → depth after this plan
  // corners last: a corner square only grows as deep as the stands on both of its sides will be (else its outer
  // corner pushes the neighbouring side's path ring diagonally and tears it)
  roots.sort((a, b) => (PIECES[pcs[a].id].corner ? 1 : 0) - (PIECES[pcs[b].id].corner ? 1 : 0));
  const cornerLimit = (p, d) => {
    const k = d.footprint[0], cx = p.x + k / 2, cy = p.y + k / 2, sx = cx < pt.x + pt.w / 2 ? -1 : 1, sy = cy < pt.y + pt.h / 2 ? -1 : 1;
    const probes = [[sx < 0 ? p.x + k : p.x - 1, sy < 0 ? p.y + k - 1 : p.y], [sx < 0 ? p.x + k - 1 : p.x, sy < 0 ? p.y + k : p.y - 1]];
    let lim = Infinity;
    for (const [x, y] of probes) {
      if (x < 0 || y < 0 || x >= W || y >= HH) continue;
      const c = G[K0(x, y)]; if (!c || !c.length) continue;
      const j = c[0], qd = PIECES[pcs[j].id]; if (!qd || !(qd.seats > 0) || qd.corner || qd.stack) continue;
      lim = Math.min(lim, depthAfter.has(j) ? depthAfter.get(j) : depthOf(qd));
    }
    return lim;
  };
  for (const i of roots) {
    const p = pcs[i], d = PIECES[p.id];
    const above = stackedAbove(state, i, Lg).map((j) => [j, pcs[j]]).sort((a, b) => (a[1].z || 0) - (b[1].z || 0));
    if (p.build > 0 || above.some(([, q]) => q.build > 0)) { skipped.push({ uid: p.uid, reason: 'Wird noch gebaut' }); continue; }
    let to = targetFor(state, d, H, opts);
    if (to && d.corner) {
      const lim = cornerLimit(p, d);
      if (depthOf(to) > lim) { to = null; for (const id of [...(CHAIN_OF.get(famOf(d)) || [])].flatMap(({ chain, i: ci }) => chain.slice(ci + 1)).reverse()) { const t = PIECES[id]; if (t && H.isUnlocked(state, id) && depthOf(t) <= lim && depthOf(t) > depthOf(d)) { to = t; break; } } }
      if (!to && lim < Infinity && lim <= depthOf(d)) { const t = targetFor(state, d, H, opts); if (t) skipped.push({ uid: p.uid, reason: `Die Ecke wächst mit: erst die Tribünen daneben auf ${t.footprint[0]} Reihen Tiefe ausbauen`, corner: true }); }
    } else if (!d.corner) depthAfter.set(i, depthOf(to || d));
    const base = to || d, old = rectOf(p, d);
    const nr = to ? growRect(p, d, to, pt) : { ...old, v: [0, 0] };
    const depthX = d.corner ? null : (p.rot & 1) === 1;   // depth axis of a straight stand (x when rot is odd)
    const ups = [];
    let any = !!to;
    for (const [j, q] of above) {
      if (inStep.has(j)) continue;                  // spans two upgraded blocks: the first one carries it
      const qd = PIECES[q.id], qr = rectOf(q, qd);
      let qt = null, rect = null;
      const inside = qr.x >= old.x && qr.y >= old.y && qr.x + qr.w <= old.x + old.w && qr.y + qr.h <= old.y + old.h;
      if (inside && qd.seats > 0 && UPPER_OF.has(famOf(qd)) && !!qd.corner === !!d.corner) {
        const t = upperTarget(state, qd, depthOf(base), H);
        if (t) {
          if (d.corner) { if (qr.x === old.x && qr.y === old.y && qr.w === old.w) { qt = t; rect = { x: nr.x, y: nr.y }; } }
          else if (((q.rot & 1) === 1) === depthX) {
            if (depthX && qr.x === old.x && qr.w === old.w) { qt = t; rect = { x: nr.x, y: q.y }; }
            if (!depthX && qr.y === old.y && qr.h === old.h) { qt = t; rect = { x: q.x, y: nr.y }; }
          }
        }
      }
      ups.push({ j, q, to: qt, rect });
      if (qt) any = true;
    }
    if (!any) {
      if (skipped.length && skipped[skipped.length - 1].uid === p.uid) continue;
      const nl = nextLocked(state, d, H);
      skipped.push({ uid: p.uid, reason: nl ? `Nächste Ausbaustufe „${nl.name}“${nl.tier != null ? ` ab Stufe ${nl.tier + 1}` : ''}` : 'Schon die größte Ausbaustufe', next: nl });
      continue;
    }
    inStep.add(i); for (const u of ups) inStep.add(u.j);
    steps.push({ i, p, from: d, to, rect: nr, ups });
  }
  if (!steps.length) return fail(skipped[0]?.reason || 'Nichts auszubauen', { skipped });

  // ---- geometry: new ground rects of the roots, everything else as movable ground units
  const K = (x, y) => y * W + x;
  const rootTiles = new Map();
  for (let s = 0; s < steps.length; s++) {
    const r = steps[s].rect;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= HH) return fail('Der Ausbau ragt über den Kartenrand', { skipped });
      if (x >= pt.x && x < pt.x + pt.w && y >= pt.y && y < pt.y + pt.h) return fail('Der Ausbau ragt aufs Spielfeld', { skipped });
      if (!owned.has(`${Math.floor(x / P)},${Math.floor(y / P)}`)) return fail(`Dahinter fehlt Land – kauf das Grundstück bei ${x},${y}`, { skipped, landAt: [x, y] });
      if (rootTiles.has(K(x, y)) && rootTiles.get(K(x, y)) !== s) return fail('Zwei Ausbauten überschneiden sich', { skipped });
      rootTiles.set(K(x, y), s);
    }
  }
  // ground units: ground pieces joined by a stacked piece that spans them (roof over two blocks) move together
  const ground = [];
  for (let i = 0; i < pcs.length; i++) { const d = PIECES[pcs[i].id]; if (d && !d.overPitch && !((pcs[i].z || 0) > 0) && !inStep.has(i)) ground.push(i); }
  const par = new Map(ground.map((i) => [i, i])), find = (i) => { while (par.get(i) !== i) { par.set(i, par.get(par.get(i))); i = par.get(i); } return i; };
  const stackOf = new Map();          // ground index → stacked indices
  for (let j = 0; j < pcs.length; j++) {
    const q = pcs[j], qd = PIECES[q.id]; if (!qd || qd.overPitch || !((q.z || 0) > 0) || inStep.has(j)) continue;
    const r = rectOf(q, qd); let first = -1;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const c = G[K(x, y)]; if (!c || !c.length) continue; const b = c[0]; if (!par.has(b)) continue;
      if (first < 0) { first = b; if (!stackOf.has(b)) stackOf.set(b, []); stackOf.get(b).push(j); }
      else par.set(find(b), find(first));
    }
  }
  const units = new Map();            // unit id → {g:[ground idx], s:[stacked idx], path}
  for (const i of ground) { const u = find(i); if (!units.has(u)) units.set(u, { id: u, g: [], s: [] }); const e = units.get(u); e.g.push(i); for (const j of stackOf.get(i) || []) if (!e.s.includes(j)) e.s.push(j); }
  for (const u of units.values()) u.path = u.g.length === 1 && !u.s.length && isPathDef(PIECES[pcs[u.g[0]].id]);
  const unitOf = new Map(); for (const u of units.values()) for (const i of u.g) unitOf.set(i, u);
  const tilesOfUnit = (u, v) => { const out = []; for (const i of u.g) { const r = rectOf(pcs[i]); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push([x + (v ? v[0] : 0), y + (v ? v[1] : 0)]); } return out; };

  // blockers: ground units under the new rects
  const blockers = new Map();
  for (const [k, s] of rootTiles) { const c = G[k]; if (!c) continue; for (const i of c) { const u = unitOf.get(i); if (u) { if (!blockers.has(u.id)) blockers.set(u.id, { u, v: steps[s].rect.v.slice() }); else { const m = mergeV(blockers.get(u.id).v, steps[s].rect.v); if (m) blockers.get(u.id).v = m; } } } }
  const describe = (list) => list.map((u) => { const p = pcs[u.g[0]], d = PIECES[p.id]; return { uid: p.uid, id: p.id, name: d ? d.name : p.id, x: p.x, y: p.y, path: u.path }; });
  if (blockers.size && !opts.push) {
    return fail(blockerText(describe([...blockers.values()].map((b) => b.u))), { skipped, needPush: true, blockers: describe([...blockers.values()].map((b) => b.u)), steps: steps.map(stepOut) });
  }

  // ---- push cascade
  const vec = new Map(), dropped = new Set();
  for (const b of blockers.values()) vec.set(b.u.id, b.v);
  let pushFail = null;
  for (let it = 0; it < 80 && blockers.size; it++) {
    let changed = false;
    const occ = new Map();
    for (const u of units.values()) {
      if (dropped.has(u.id)) continue;
      const v = vec.get(u.id);
      for (const [x, y] of tilesOfUnit(u, v)) {
        if (v) {
          if (x < 0 || y < 0 || x >= W || y >= HH) { pushFail = { u, why: 'Kartenrand' }; break; }
          if (x >= pt.x && x < pt.x + pt.w && y >= pt.y && y < pt.y + pt.h) { pushFail = { u, why: 'Spielfeld' }; break; }
          if (!owned.has(`${Math.floor(x / P)},${Math.floor(y / P)}`)) { pushFail = { u, why: 'kein Land', at: [x, y] }; break; }
        }
        const k = K(x, y);
        const s = rootTiles.get(k);
        if (s != null) { const m = mergeV(v, steps[s].rect.v); if (!m) { pushFail = { u, why: 'eingeklemmt' }; break; } if (!sameV(m, v)) { vec.set(u.id, m); changed = true; } continue; }
        const o = occ.get(k);
        if (!o) { occ.set(k, u); continue; }
        if (o === u) continue;
        const vo = vec.get(o.id);
        if (u.path && o.path && !!v !== !!vo) { dropped.add(v ? u.id : o.id); changed = true; if (!v) occ.set(k, u); continue; }   // a moved path tile merges into the path that's there
        if (!v && !vo) continue;                                                       // overlap that was there before
        const m = vo && v ? mergeV(v, vo) : (v || vo).slice();
        if (!m) { pushFail = { u, why: 'eingeklemmt' }; break; }
        if (!sameV(m, v)) { vec.set(u.id, m); changed = true; }
        if (!sameV(m, vo)) { vec.set(o.id, m); changed = true; }
      }
      if (pushFail) break;
    }
    if (pushFail) break;
    if (!changed) break;
    if (vec.size > 600) { pushFail = { u: [...units.values()][0], why: 'zu viele Teile' }; break; }
  }
  if (pushFail) {
    const b = describe([pushFail.u])[0];
    const why = pushFail.why === 'kein Land' ? `dahinter fehlt Land${pushFail.at ? ` (${pushFail.at[0]},${pushFail.at[1]})` : ''}` : pushFail.why === 'Kartenrand' ? 'der Kartenrand ist im Weg' : pushFail.why === 'Spielfeld' ? 'das Spielfeld ist im Weg' : 'es klemmt';
    return fail(`Schieben geht nicht: ${b.name} bei ${b.x},${b.y} – ${why}`, { skipped, blockers: [b], pushFailed: true, landAt: pushFail.at, steps: steps.map(stepOut) });
  }

  // ---- final pieces
  const M = H.mods ? H.mods(state) : null;
  const rate = H.refundRate(state);
  let nextUid = Math.max(world.nextUid | 0, 1);
  const ahead = [];
  let cost = 0, refund = 0, seatsRaw = 0;
  const replaced = [], added = [], restack = [], stepInfo = [];
  const buildOf = (d) => (d.buildTime > 0 ? Math.max(1, Math.round(d.buildTime * 0.5 / ((M && M.buildSpeed) || 1))) : 0);
  const mk = (d, x, y, rot, c) => { const q = { uid: nextUid++, id: d.id, x, y, rot, z: 0, paid: c, placedAt: state.t }; const b = buildOf(d); if (b) { q.build = b; q.buildTotal = b; } return q; };
  const finalGround = [];                // [piece] new/kept ground pieces of steps
  for (const st of steps) {
    const p = st.p;
    let base = p;
    if (st.to) {
      const c = H.placeCost(state, st.to.id, ahead); ahead.push(st.to.id); cost += c;
      refund += H.pieceRefund(state, p, rate); seatsRaw += (st.to.seats || 0) - (st.from.seats || 0);
      base = mk(st.to, st.rect.x, st.rect.y, p.rot | 0, c); replaced.push(p); added.push(base);
    }
    finalGround.push(base);
    const ups = [];
    for (const u of st.ups) {
      if (u.to) {
        const c = H.placeCost(state, u.to.id, ahead); ahead.push(u.to.id); cost += c;
        refund += H.pieceRefund(state, u.q, rate); seatsRaw += (u.to.seats || 0) - (PIECES[u.q.id].seats || 0);
        const q = mk(u.to, u.rect.x, u.rect.y, u.q.rot | 0, c); q.z = u.q.z; q._z0 = u.q.z || 0; replaced.push(u.q); added.push(q); restack.push(q);
        ups.push({ uid: u.q.uid, from: u.q.id, to: u.to.id });
      } else { const q = { ...u.q, _z0: u.q.z || 0 }; restack.push(q); }
    }
    stepInfo.push({ ...stepOut(st), ups });
  }
  refund = Math.floor(refund);
  // moved units
  const moved = new Map();                // index → moved copy
  for (const u of units.values()) {
    const v = vec.get(u.id); if (!v || dropped.has(u.id)) continue;
    for (const i of [...u.g, ...u.s]) moved.set(i, { ...pcs[i], x: pcs[i].x + v[0], y: pcs[i].y + v[1] });
  }
  const droppedIdx = new Set(); for (const id of dropped) for (const i of units.get(id).g) droppedIdx.add(i);
  for (const i of droppedIdx) refund += Math.floor(pcs[i].paid || 0);
  // occupancy of the final ground (for the z pass and the bridges)
  const finalList = [];
  for (let i = 0; i < pcs.length; i++) {
    if (inStep.has(i) || droppedIdx.has(i)) continue;
    finalList.push(moved.get(i) || pcs[i]);
  }
  for (const q of finalGround) finalList.push(q);
  const cols = new Map();
  const colAdd = (q) => { const d = PIECES[q.id]; if (!d || d.overPitch) return; const r = rectOf(q, d), z0 = q.z || 0, z1 = z0 + (d.height || 0); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const k = K(x, y); let c = cols.get(k); if (!c) cols.set(k, (c = [])); c.push({ z0, z1, d, q }); } };
  for (const q of finalList) colAdd(q);
  // z pass: the steps' upper pieces, bottom-up, on whatever is now below them
  restack.sort((a, b) => a._z0 - b._z0);
  for (const q of restack) {
    const d = PIECES[q.id], r = rectOf(q, d);
    let z = 0, ok = true;
    for (let y = r.y; y < r.y + r.h && ok; y++) for (let x = r.x; x < r.x + r.w && ok; x++) {
      const c = cols.get(K(x, y)); if (!c || !c.length) { ok = false; break; }
      let top = c[0]; for (const e of c) if (e.z1 > top.z1) top = e;
      if (d.stack && !d.stack.on.some((t) => (top.d.tags || []).includes(t))) ok = false;
      z = Math.max(z, top.z1);
    }
    if (!ok) return fail(`${d.name} passt danach nicht mehr obendrauf`, { skipped, steps: steps.map(stepOut) });
    q.z = Math.round(z * 1000) / 1000; delete q._z0;
    colAdd(q); finalList.push(q);
  }
  // bridges: walk tiles that were neighbours and aren't any more get a free path between them
  let bridges = 0, broken = 0;
  const bridgeOut = [];
  if (vec.size) {
    const posOf = new Map();               // pre tile key → post tile [x,y] (moved/merged paths move with their unit)
    const walkPre = new Map();             // pre tile key → ground index
    for (const i of ground) {
      const p = pcs[i], d = PIECES[p.id]; if (!d || !d.walk) continue;
      const u = unitOf.get(i), v = vec.get(u.id) || null, r = rectOf(p, d);
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { walkPre.set(K(x, y), i); posOf.set(K(x, y), v ? [x + v[0], y + v[1]] : [x, y]); }
    }
    const occupied = (x, y) => (cols.get(K(x, y)) || []).length > 0;
    const freeT = (x, y) => x >= 0 && y >= 0 && x < W && y < HH && !(x >= pt.x && x < pt.x + pt.w && y >= pt.y && y < pt.y + pt.h) && owned.has(`${Math.floor(x / P)},${Math.floor(y / P)}`) && !occupied(x, y);
    const adj = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 1;
    const done = new Set();
    for (const [k, i] of walkPre) {
      const x = k % W, y = (k / W) | 0;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const k2 = K(x + dx, y + dy), j = walkPre.get(k2); if (j == null) continue;
        const a = posOf.get(k), b = posOf.get(k2); if (adj(a, b)) continue;
        const key = a + '|' + b; if (done.has(key)) continue; done.add(key);
        // BFS over free tiles from a neighbour of a to a neighbour of b
        const prev = new Map(), q = [];
        const goal = (t) => adj(t, b);
        for (const [ex, ey] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = [a[0] + ex, a[1] + ey]; if (freeT(...t)) { prev.set(K(...t), null); q.push([...t, 0]); } }
        let hit = null;
        for (let n = 0; n < q.length && !hit && n < 900; n++) {
          const [tx, ty, dd] = q[n];
          if (goal([tx, ty])) { hit = [tx, ty]; break; }
          if (dd > 14) continue;
          for (const [ex, ey] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = tx + ex, ny = ty + ey, nk = K(nx, ny); if (!prev.has(nk) && freeT(nx, ny)) { prev.set(nk, K(tx, ty)); q.push([nx, ny, dd + 1]); } }
        }
        if (!hit) { broken++; continue; }
        const pd = PIECES[pcs[i].id], id = isPathDef(pd) ? pd.id : isPathDef(PIECES[pcs[j].id]) ? pcs[j].id : 'trampelpfad';
        for (let t = K(...hit); t != null; t = prev.get(t)) {
          const q2 = { uid: nextUid++, id, x: t % W, y: (t / W) | 0, rot: 0, z: 0, paid: 0, placedAt: state.t };
          colAdd(q2); finalList.push(q2); added.push(q2); bridgeOut.push(q2); bridges++;
        }
      }
    }
  }
  const net = cost - refund;
  const out = {
    ok: true, steps: stepInfo, cost: Math.round(cost), refund, net: Math.round(net), seatsRaw,
    pushed: describe([...vec.keys()].filter((id) => !dropped.has(id)).map((id) => units.get(id))), merged: dropped.size, bridges, broken,
    blockers: describe([...blockers.values()].map((b) => b.u)), skipped,
    count: steps.length, toName: (() => { const n = [...new Set(steps.filter((s) => s.to).map((s) => PIECES[famOf(s.to)].name))]; return n.join(', '); })(),
  };
  if (H.money != null && H.money(state) + 1e-9 < out.net) { out.poor = true; out.reasonPoor = `Zu teuer – dir fehlen ${Math.ceil(out.net - H.money(state)).toLocaleString('de-DE')} €`; }
  out._apply = { replaced, added, finalList, nextUid, moved: [...moved.values()], droppedIdx: [...droppedIdx].map((i) => pcs[i]) };
  if (opts.preview) {
    try {
      const before = econPlan(state);
      const st2 = { ...state, world: { ...world, pieces: finalList.map((q) => (q.build > 0 ? { ...q, build: 0 } : q)), rev: -1 } };
      const after = econPlan(st2, { L: analyze(st2) });
      out.seats = after.seats - before.seats;
      const L0 = analyze(state), L1 = analyze(st2);
      out.lostReach = Math.max(0, (L1.unreachableSeats - L0.unreachableSeats));
    } catch { /* preview only */ }
  }
  return out;
}
function stepOut(st) { return { uid: st.p.uid, from: st.from.id, to: st.to ? st.to.id : null, x: st.rect.x, y: st.rect.y, w: st.rect.w, h: st.rect.h, v: st.rect.v }; }
function blockerText(list) {
  const by = new Map(); for (const b of list) by.set(b.name, (by.get(b.name) || 0) + 1);
  const parts = [...by].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
  return `Dahinter steht etwas im Weg: ${parts.slice(0, 4).join(', ')}${parts.length > 4 ? ' …' : ''}`;
}
