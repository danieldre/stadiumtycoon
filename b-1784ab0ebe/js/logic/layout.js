// Stadion-Tycoon – layout analysis (pure, owned by LOGIC).
// Computes from state.world alone: occupancy columns, path reachability from the
// entrances, which seats/services are connected, roof coverage, and capacity sums.
// ENGINE may import analyze() to draw reachability overlays and stay consistent
// with the goal bar. Results are cached per world revision (world.rev).
import { PIECES } from './catalog.js';
import { CHAIN_DEPTH, PITCH } from './config.js';

export const fpOf = (def, rot = 0) => (rot & 1 ? [def.footprint[1], def.footprint[0]] : [def.footprint[0], def.footprint[1]]);
export const plotKey = (px, py) => `${px},${py}`;

export function pitchOf(world) { return world.pitch || PITCH; }
export function inPitch(world, x, y) { const p = pitchOf(world); return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h; }
/** Chebyshev distance from tile to the pitch rectangle (0 = on the pitch). */
export function pitchDist(world, x, y) {
  const p = pitchOf(world);
  const dx = Math.max(p.x - x, 0, x - (p.x + p.w - 1));
  const dy = Math.max(p.y - y, 0, y - (p.y + p.h - 1));
  return Math.max(dx, dy);
}

const cache = new WeakMap();

export function ownedSet(world) {
  return new Set(world.plots);
}
export function isOwned(world, owned, x, y) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return false;
  return owned.has(plotKey(Math.floor(x / world.plot), Math.floor(y / world.plot)));
}

/** Occupancy: cols[k] = indices into world.pieces sorted bottom→top. Over-pitch pieces are not in cols. */
export function buildGrid(world) {
  const W = world.w, H = world.h;
  const cols = new Array(W * H);
  const pcs = world.pieces;
  for (let i = 0; i < pcs.length; i++) {
    const p = pcs[i], def = PIECES[p.id];
    if (!def || def.overPitch) continue;
    const [w, h] = fpOf(def, p.rot);
    for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const k = yy * W + xx;
      (cols[k] || (cols[k] = [])).push(i);
    }
  }
  for (const c of cols) if (c && c.length > 1) c.sort((a, b) => (pcs[a].z || 0) - (pcs[b].z || 0));
  return cols;
}

function perimeter(x, y, w, h, fn) {
  for (let xx = x; xx < x + w; xx++) { fn(xx, y - 1); fn(xx, y + h); }
  for (let yy = y; yy < y + h; yy++) { fn(x - 1, yy); fn(x + w, yy); }
}

const finished = (p) => !(p.build > 0);

/**
 * analyze(state) → {
 *   cols, owned, walkReached:Uint8Array, info: Map(uid → {connected, chain, covered, z}),
 *   seats, seatsStand, seatsSmall, seatsTotal, standing, upperSeats, coveredSeats, comfortSum, unreachableSeats,
 *   vipW (Σ seats×vip), entryCap, transportCap, cap:{food,drink,merch,toilet,medic,stairs}, price:{food,drink,merch},
 *   light, decor, attract, sponsor, income, fame, upkeep, pathQ, rainproof, coverAll, comfortBonus,
 *   counts:{id:n}, built:{id:true}, building:n, techLoad, pieceCount }
 */
export function analyze(state) {
  const world = state.world;
  const hit = cache.get(world);
  if (hit && hit.rev === world.rev && hit.n === world.pieces.length) return hit.res;
  const res = compute(world);
  cache.set(world, { rev: world.rev, n: world.pieces.length, res });
  return res;
}

export function invalidate(state) { cache.delete(state.world); }

/** Geometry-only layout {cols, owned} for one action that places several pieces (night_ux): geomCheck only needs these,
 *  and placeMany used to pay a full analyze() recompute per placed cell (every placement bumps world.rev). */
export function geomLayout(state) { return { cols: buildGrid(state.world), owned: analyze(state).owned }; }
/** Add piece index i (just pushed to world.pieces) to a geomLayout's columns. */
export function geomAdd(state, G, i) {
  const world = state.world, W = world.w, H = world.h, pcs = world.pieces, p = pcs[i], def = p && PIECES[p.id];
  if (!def || def.overPitch) return;
  const [w, h] = fpOf(def, p.rot);
  for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const c = G.cols[yy * W + xx] || (G.cols[yy * W + xx] = []); c.push(i);
    if (c.length > 1) c.sort((a, b) => (pcs[a].z || 0) - (pcs[b].z || 0));
  }
}

function compute(world) {
  const W = world.w, H = world.h;
  const pcs = world.pieces;
  const cols = buildGrid(world);
  const owned = ownedSet(world);
  const baseAt = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return -1; const c = cols[y * W + x]; return c ? c[0] : -1; };

  // walkable base tiles
  const walk = new Uint8Array(W * H);
  const reached = new Uint8Array(W * H);
  const queue = [];
  for (let i = 0; i < pcs.length; i++) {
    const p = pcs[i], def = PIECES[p.id];
    if (!def || !def.walk || (p.z || 0) > 0 || !finished(p)) continue;
    const [w, h] = fpOf(def, p.rot);
    for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const k = yy * W + xx; walk[k] = 1;
      if (def.entry && !reached[k]) { reached[k] = 1; queue.push(k); }
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const k = queue[qi], x = k % W, y = (k / W) | 0;
    if (x > 0 && walk[k - 1] && !reached[k - 1]) { reached[k - 1] = 1; queue.push(k - 1); }
    if (x < W - 1 && walk[k + 1] && !reached[k + 1]) { reached[k + 1] = 1; queue.push(k + 1); }
    if (y > 0 && walk[k - W] && !reached[k - W]) { reached[k - W] = 1; queue.push(k - W); }
    if (y < H - 1 && walk[k + W] && !reached[k + W]) { reached[k + W] = 1; queue.push(k + W); }
  }

  const info = new Map();
  const order = pcs.map((_, i) => i).sort((a, b) => (pcs[a].z || 0) - (pcs[b].z || 0));
  const chain = new Int16Array(pcs.length).fill(-1); // seat chain depth for base seat pieces
  const conn = new Uint8Array(pcs.length);
  const isSeat = (i) => { const d = PIECES[pcs[i].id]; return d && d.seats > 0; };

  // 1) base pieces: connected if a perimeter tile is reached walkway (or the piece itself is walk & reached)
  const seatQueue = [];
  for (let i = 0; i < pcs.length; i++) {
    const p = pcs[i], def = PIECES[p.id];
    if (!def || (p.z || 0) > 0 || def.overPitch) continue;
    const [w, h] = fpOf(def, p.rot);
    let c = false;
    if (def.walk) c = reached[p.y * W + p.x] === 1;
    if (!c) perimeter(p.x, p.y, w, h, (xx, yy) => { if (!c && xx >= 0 && yy >= 0 && xx < W && yy < H && reached[yy * W + xx]) c = true; });
    if (c && finished(p)) { conn[i] = 1; if (isSeat(i)) { chain[i] = 0; seatQueue.push(i); } }
  }
  // 2) seat chains: fans shuffle through neighbouring seat pieces up to CHAIN_DEPTH
  for (let qi = 0; qi < seatQueue.length; qi++) {
    const i = seatQueue[qi]; const d = chain[i]; if (d >= CHAIN_DEPTH) continue;
    const p = pcs[i], [w, h] = fpOf(PIECES[p.id], p.rot);
    perimeter(p.x, p.y, w, h, (xx, yy) => {
      const j = baseAt(xx, yy);
      if (j < 0 || chain[j] >= 0 || !isSeat(j) || (pcs[j].z || 0) > 0 || !finished(pcs[j])) return;
      chain[j] = d + 1; conn[j] = 1; seatQueue.push(j);
    });
  }
  // 3) stacked pieces inherit from what is below them
  for (const i of order) {
    const p = pcs[i], def = PIECES[p.id];
    if (!def || !((p.z || 0) > 0) || def.overPitch) continue;
    const [w, h] = fpOf(def, p.rot);
    let c = false;
    for (let yy = p.y; yy < p.y + h && !c; yy++) for (let xx = p.x; xx < p.x + w && !c; xx++) {
      const col = cols[yy * W + xx]; if (!col) continue;
      const at = col.indexOf(i);
      if (at > 0 && conn[col[at - 1]]) c = true;
    }
    if (c && finished(p)) conn[i] = 1;
  }

  // 4) aggregate
  const r = {
    cols, owned, walkReached: reached, info,
    seats: 0, seatsStand: 0, seatsSmall: 0, seatsTotal: 0, standing: 0, upperSeats: 0, coveredSeats: 0, comfortSum: 0, unreachableSeats: 0,
    vipW: 0, entryCap: 0, transportCap: 0,
    cap: { food: 0, drink: 0, merch: 0, toilet: 0, medic: 0, stairs: 0 },
    price: { food: 0, drink: 0, merch: 0 },
    light: 0, decor: 0, attract: 0, sponsor: 0, income: 0, fame: 0, upkeep: 0, pathQ: 0, pathTiles: 0,
    rainproof: false, coverAll: false, comfortBonus: 0,
    counts: {}, built: {}, building: 0, techLoad: 0, pieceCount: pcs.length,
    seatSplit: {},   // "grp|stand|standing|open" → reachable seats (econ.js applies the Tribünen-Ausbau nodes per group)
  };
  const priceW = { food: 0, drink: 0, merch: 0 };
  for (const p of pcs) {
    const def = PIECES[p.id]; if (!def) continue;
    r.counts[p.id] = (r.counts[p.id] || 0) + 1;
    if (!finished(p)) { r.building++; continue; }
    r.built[p.id] = true;
    if (def.overPitch) {
      if (def.cover) r.coverAll = true;
      if (def.rainproof) r.rainproof = true;
      if (def.comfortBonus) r.comfortBonus += def.comfortBonus;
    }
  }
  for (let i = 0; i < pcs.length; i++) {
    const p = pcs[i], def = PIECES[p.id];
    if (!def) continue;
    const done = finished(p);
    const z = p.z || 0;
    const needs = def.needs && def.needs.length > 0;
    const ok = done && (def.overPitch || !needs && !(def.seats > 0) || conn[i] === 1);
    const [w, h] = fpOf(def, p.rot);
    // coverage: share of footprint tiles with anything stacked above this piece
    let covered = 0;
    if (def.seats > 0 && !def.overPitch) {
      if (r.coverAll) covered = 1;
      else {
        let n = 0;
        for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
          const col = cols[yy * W + xx]; if (!col) continue;
          const at = col.indexOf(i);
          if (at >= 0 && at < col.length - 1 && finished(pcs[col[col.length - 1]])) n++;
        }
        covered = n / (w * h);
      }
    }
    info.set(p.uid, { connected: ok, chain: chain[i], covered, z });
    if (!done) continue;
    if (def.walk && !def.entry && z === 0) { r.pathQ += def.pathQ || 0; r.pathTiles += w * h; }
    if (def.seats > 0) {
      r.seatsTotal += def.seats;
      if (!ok) { r.unreachableSeats += def.seats; }
      else {
        r.seats += def.seats;
        if (def.tags.includes('stand')) r.seatsStand += def.seats; else r.seatsSmall += def.seats;
        if (def.standing) r.standing += def.seats;
        if (z > 0) r.upperSeats += def.seats;
        r.coveredSeats += def.seats * covered;
        const view = z === 0 ? (pitchDist(world, p.x + (w >> 1), p.y + (h >> 1)) <= 3 ? 0.06 : 0) : 0;
        r.comfortSum += def.seats * ((def.comfort || 0) + view);
        if (def.vip) r.vipW += def.seats * def.vip;
        const key = seatKey(def, isOpenTop(cols, pcs, i, p, w, h, W));
        r.seatSplit[key] = (r.seatSplit[key] || 0) + def.seats;
      }
    }
    if (def.entry) r.entryCap += def.capacity || 0;
    else if (def.cat === 'verkehr' && ok) r.transportCap += def.capacity || 0;
    if (ok && def.services) for (const s of def.services) {
      r.cap[s.type] = (r.cap[s.type] || 0) + s.rate;
      if (s.price && priceW[s.type] !== undefined) { r.price[s.type] += s.price * s.rate; priceW[s.type] += s.rate; }
    }
    if (def.light) r.light += def.light;
    if (def.decor) r.decor += def.decor;
    if (ok && def.attract) r.attract += def.attract;
    if (def.sponsor) r.sponsor += def.sponsor;
    if (ok && def.income) r.income += def.income;
    if (ok && def.fame) r.fame += def.fame;
    r.upkeep += def.upkeep || 0;
    if (!def.walk && def.cat !== 'deko' && (def.upkeep || 0) > 0) r.techLoad++;
  }
  for (const t of Object.keys(priceW)) r.price[t] = priceW[t] > 0 ? r.price[t] / priceW[t] : 0;
  r.pathQ = r.pathTiles > 0 ? r.pathQ / r.pathTiles : 0;
  return r;
}

/** Seat group for the Tribünen-Ausbau nodes: light (Holz/Stahlrohr), concrete, modern (Mega), ring (rings 4/5), other. */
export function seatGroup(def) {
  if (!def || !(def.seats > 0) || def.cat !== 'tribuenen') return 'other';
  const tags = def.tags || [], mat = def.look && def.look.mat, kind = def.look && def.look.kind;
  if (tags.includes('tier4') || tags.includes('tier5')) return 'ring';
  if (kind === 'box') return 'other';
  if (mat === 'wood' || mat === 'metal') return kind === 'terrace' ? 'other' : 'light';
  if (mat === 'concrete') return kind === 'terrace' ? 'other' : 'concrete';
  if (mat === 'modern') return 'modern';
  return 'other';
}
/** Aufstockung applies to straight stands/terraces with nothing (no tier, no roof) on top. */
export const aufstockable = (def) => !!def && def.cat === 'tribuenen' && def.seats > 0 && !def.corner && (def.look?.kind === 'stand' || def.look?.kind === 'terrace');
function isOpenTop(cols, pcs, i, p, w, h, W) {
  if (!aufstockable(PIECES[p.id])) return false;
  for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
    const col = cols[yy * W + xx]; if (!col) continue;
    if (col[col.length - 1] !== i) return false;
  }
  return true;
}
export const seatKey = (def, open) => `${seatGroup(def)}|${(def.tags || []).includes('stand') ? 1 : 0}|${def.standing ? 1 : 0}|${open ? 1 : 0}`;
/** Effective seats of one piece's raw seats under shop modifiers M (same formula as econ.plan). */
export function seatFactor(M, key) {
  const [g, stand, standing, open] = key.split('|');
  const fam = g === 'light' ? M.famLight : g === 'concrete' ? M.famConcrete : g === 'modern' ? M.famModern : g === 'ring' ? M.famRing : 1;
  return (stand === '1' ? M.seatMult * M.standAll : 1) * fam * (standing === '1' ? M.standingMult : 1) * (open === '1' ? 1 + M.aufstock : 1);
}

/**
 * Geometry part of placement (no money/unlock rules). Returns {ok, reason?, z}.
 * Also used by the sim bot to scan candidate spots quickly.
 */
export function geomCheck(state, def, x, y, rot, L = analyze(state)) {
  const world = state.world, W = world.w;
  const pcs = world.pieces;
  if (def.overPitch) {
    const p = pitchOf(world);
    // the footprint of an over-pitch piece IS the pitch (state.world.pitch, whatever size a save has)
    if (x !== p.x || y !== p.y) return { ok: false, reason: 'Muss genau über das Spielfeld' };
    return { ok: true, z: def.zFixed || 0 };
  }
  const [w, h] = fpOf(def, rot);
  let z = 0;
  let nearPitch = false;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    if (xx < 0 || yy < 0 || xx >= world.w || yy >= world.h) return { ok: false, reason: 'Außerhalb der Karte' };
    if (!isOwned(world, L.owned, xx, yy)) return { ok: false, reason: 'Das Grundstück gehört dir noch nicht – kauf das Land' };
    if (inPitch(world, xx, yy)) return { ok: false, reason: 'Nicht aufs Spielfeld!' };
    const col = L.cols[yy * W + xx];
    if (def.stack) {
      if (!col || !col.length) return { ok: false, reason: `Braucht ${def.stack.label} darunter` };
      const top = pcs[col[col.length - 1]], tdef = PIECES[top.id];
      if (!tdef || !def.stack.on.some((t) => tdef.tags.includes(t))) return { ok: false, reason: `Braucht ${def.stack.label} darunter` };
      if (top.build > 0) return { ok: false, reason: 'Darunter wird noch gebaut' };
      z = Math.max(z, (top.z || 0) + (tdef.height || 1));
    } else if (col && col.length) return { ok: false, reason: 'Da steht schon was' };
  }
  if (def.nearPitch) {
    perimeter(x, y, w, h, (xx, yy) => { if (inPitch(world, xx, yy)) nearPitch = true; });
    if (!nearPitch) return { ok: false, reason: 'Muss direkt ans Spielfeld' };
  }
  if (!def.stack && def.needs && def.needs.length) {
    const seat = def.needs.includes('access');
    let ok = false;
    perimeter(x, y, w, h, (xx, yy) => {
      if (ok || xx < 0 || yy < 0 || xx >= world.w || yy >= world.h) return;
      const col = L.cols[yy * W + xx]; if (!col) return;
      const b = PIECES[pcs[col[0]].id];
      if (b && b.walk) ok = true;
      else if (seat && b && b.seats > 0 && !b.stack) ok = true;
    });
    if (!ok) return { ok: false, reason: seat ? 'Sitze brauchen einen Weg oder Sitze daneben' : 'Braucht einen Weg daneben' };
  }
  return { ok: true, z };
}

/** Pieces stacked on top of piece index i (recursively), as indices. */
export function stackedAbove(state, i, L = analyze(state)) {
  const world = state.world, W = world.w, pcs = world.pieces;
  const p = pcs[i], def = PIECES[p.id];
  const out = new Set();
  if (!def || def.overPitch) return [];
  const [w, h] = fpOf(def, p.rot);
  for (let yy = p.y; yy < p.y + h; yy++) for (let xx = p.x; xx < p.x + w; xx++) {
    const col = L.cols[yy * W + xx]; if (!col) continue;
    const at = col.indexOf(i);
    for (let j = at + 1; j < col.length; j++) out.add(col[j]);
  }
  return [...out];
}
