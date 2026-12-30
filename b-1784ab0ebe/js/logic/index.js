// Stadion-Tycoon – LOGIC public API (pure JS, no DOM). See CONTRACT.md.
//
//   CATALOG, TIERS, SHOP (+ CATEGORIES, SHOP_COLS, EVENTS, CONTENT)
//   initialState(), migrate(saved), seasonReady(state), nextSeason(state)
//   tick(state, dt, emit, world), offline(state, seconds, emit, world)
//   rules   = { canPlace, placeCost, refund, footprint, snap, landCost }
//   actions = { place, placeMany, remove, upgrade, undo, buyLand, buyShopNode, sellShopNode, refundAll,
//               setTicketPrice, hireStaff, setStaff, autoStaff, kickoff, answerEvent, markSeen, setSetting }
//   select  = { stats, goalProgress, tier, nextTier, shopTree, catalogFor, fanThought, fanThoughts,
//               matchStatus, league, season, landPlots, offlineCap, canAffordShop, event, layout, piece, … }
//
// Every action takes (state, …args, emit?) – a trailing function argument is the emitter,
// matching js/engine/game.js dispatch(). Actions return {ok, reason?, …}.
import {
  VERSION, MAP, START_PLOTS, PITCH, MATCH, CYCLE, CPS, PL, PRICE, LAND, REFUND, UNDO_WINDOW, OFFLINE, EVENT_EVERY,
  REWARD_SECONDS, SEASON, seasonBonus, STAFF, INFLATION, LEAGUE, nice, clamp, fmtEUR, fmtDE,
} from './config.js';
import { CATALOG, CATEGORIES, PIECES } from './catalog.js';
import { TIERS } from './tiers.js';
import { SHOP, SHOP_COLS, SHOP_BY_ID, PREVIEW_LABEL, nodeCost } from './shop.js';
import { EVENTS, EVENTS_BY_ID } from './events.js';
import { analyze, geomCheck, fpOf, plotKey, stackedAbove, pitchDist, invalidate, geomLayout, geomAdd, buildGrid } from './layout.js';
import { plan, mods, staffAdvice, eventMods } from './econ.js';
import { rand } from './rng.js';
import { newLeague, cleanLeague, playDay, guessScore, goalRates, positionOf, opponentName, leagueView } from './league.js';
import { refitWorld, ALIGN_V, LAYOUT_V, needsLayoutMigration, geomSig, mixedModules } from './refit.js';
import { planUpgrade, upgradeScope, upgradable, targetFor, nextLocked, UP_CHAINS, famOf } from './upgrade.js';
import { seatKey, seatFactor, seatGroup, aufstockable } from './layout.js';

export { CATALOG, CATEGORIES, TIERS, SHOP, SHOP_COLS, EVENTS };
export { analyze, plan, mods };
export { LAYOUT_V, needsLayoutMigration, geomSig, mixedModules };
export const CONTENT = {
  CATALOG, CATEGORIES, TIERS, SHOP, SHOP_COLS, EVENTS, STAFF, VERSION,
  config: { offlineCapSeconds: OFFLINE.cap, map: MAP, pitch: PITCH, match: MATCH, cycle: CYCLE },
};

const noop = () => {};
function popEmit(args) {
  if (args.length && typeof args[args.length - 1] === 'function') return args.pop();
  return noop;
}
/** Accept positional args or a single options object (the UI dispatches `{id}`, `{type, delta}`, `{price}` …). */
function argsOf(a, keys) {
  const o = a[0];
  if (a.length === 1 && o && typeof o === 'object' && !Array.isArray(o)) return keys.map((k) => (Array.isArray(k) ? k.map((kk) => o[kk]).find((v) => v !== undefined) : o[k]));
  return a;
}

// ---- state ---------------------------------------------------------------
export function initialState(seed = Date.now()) {
  // Opa's garden gate behind the south touchline (on the pitch's middle axis) and a Trampelpfad towards it: the path
  // ends 3 rows (9 m) short of the pitch, so the first chair sits next to it at the touchline with room for a front row.
  const cx = PITCH.x + (PITCH.w >> 1), ty = PITCH.y + PITCH.h;
  const pieces = [
    { uid: 1, id: 'gartentor', x: cx, y: ty + 5, rot: 0, z: 0, paid: 0, placedAt: -1e9 },
    { uid: 2, id: 'trampelpfad', x: cx, y: ty + 4, rot: 0, z: 0, paid: 0, placedAt: -1e9 },
    { uid: 3, id: 'trampelpfad', x: cx, y: ty + 3, rot: 0, z: 0, paid: 0, placedAt: -1e9 },
    { uid: 4, id: 'trampelpfad', x: cx, y: ty + 2, rot: 0, z: 0, paid: 0, placedAt: -1e9 },
  ];
  return {
    version: VERSION,
    t: 0,
    rng: (seed | 0) || 1,
    money: 12,
    tier: 0,
    world: { w: MAP.w, h: MAP.h, plot: MAP.plot, plots: START_PLOTS.slice(), pitch: { ...PITCH }, pieces, nextUid: 5, rev: 1, aligned: ALIGN_V, layoutV: LAYOUT_V },
    shop: {},
    shopSpent: 0,
    staff: { ordner: 0, reinigung: 0, techniker: 0 },
    staffAuto: false,
    ticketPrice: 0,
    autoPrice: true,
    fame: 0,
    match: { phase: 'pause', left: MATCH.firstPause, no: 0, score: [0, 0], cur: null, streamLeft: 0, incomeBuf: 0 },
    mods: [],
    event: null,
    nextEventAt: 4,
    recentEvents: [],
    league: newLeague((seed | 0) || 1),
    undo: null,
    seen: {},
    stats: {
      matchdays: 0, bestAttendance: 0, bestRevenue: 0, lastAttendance: 0, lastRevenue: 0, lastNet: 0, lastMatch: null,
      totalEarned: 0, placed: 0, removed: 0, tierTimes: [0], history: [],
    },
    settings: { motion: true, sound: true },
    season: { done: 0, log: [] },   // finished seasons ("Neue Saison"); log: the last ones as { t, matchdays, best }
  };
}

/** Can this save be opened by this version? → {ok} | {ok:false, kind: 'newer'|'foreign'|'damaged', reason}. Never changes it. */
export function checkSave(s) {
  const no = (kind, reason) => ({ ok: false, kind, reason });
  if (!s || typeof s !== 'object' || !s.world || typeof s.world !== 'object') return no('foreign', 'Das ist kein Spielstand von diesem Spiel');
  if (s.version > VERSION || s.world.layoutV > LAYOUT_V) return no('newer', 'Der Spielstand stammt aus einer neueren Version des Spiels');
  if (s.version !== VERSION) return no('foreign', 'Der Spielstand passt nicht zu dieser Version');
  if (!Number.isFinite(s.money) || !Number.isFinite(s.tier ?? 0) || !Array.isArray(s.world.pieces)) return no('damaged', 'Der Spielstand ist beschädigt');
  if (!s.world.pieces.every((p) => p && typeof p.id === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y))) return no('damaged', 'Im Spielstand sind Bauteile beschädigt');
  if (s.season !== undefined && !(Number.isInteger(s.season?.done) && s.season.done >= 0)) return no('damaged', 'Der Saison-Bonus im Spielstand ist beschädigt');
  return { ok: true };
}
/** What is in a (migrated) save, for previews. */
export function saveInfo(s) {
  return { season: s.season.done + 1, tier: s.tier + 1, tierName: TIERS[s.tier].name, seats: plan(s).seats, money: s.money, pieces: s.world.pieces.length };
}

export function migrate(saved) {
  if (!saved || typeof saved !== 'object' || saved.version !== VERSION || !saved.world || !Array.isArray(saved.world.pieces)) {
    const s = initialState();
    if (saved && typeof saved === 'object') s.migratedFrom = saved.version || 1;
    return s;
  }
  const base = initialState(saved.rng || 1);
  const s = { ...base, ...saved };
  s.world = { ...base.world, ...saved.world, aligned: saved.world.aligned | 0, layoutV: saved.world.layoutV | 0 };   // old saves: one alignment pass + the 40×28 stretch (refit.js)
  s.match = { ...base.match, ...(saved.match || {}) };
  s.stats = { ...base.stats, ...(saved.stats || {}) };
  s.staff = { ...base.staff, ...(saved.staff || {}) };
  s.settings = { ...base.settings, ...(saved.settings || {}) };
  s.season = { ...base.season, ...saved.season };
  s.season.log = (Array.isArray(s.season.log) ? s.season.log : []).filter((e) => e && [e.t, e.matchdays, e.best].every(Number.isFinite)).slice(-SEASON.log);
  s.shop = { ...(saved.shop || {}) };
  for (const id of Object.keys(s.shop)) if (!SHOP_BY_ID[id]) delete s.shop[id];
  // pieces whose id this catalog doesn't know (a newer save, or a stale catalog.js) are parked in world.orphans, never
  // deleted; they come back as soon as the id is known again
  const orph = [...(Array.isArray(saved.world.orphans) ? saved.world.orphans : []), ...s.world.pieces.filter((p) => !PIECES[p.id])];
  s.world.pieces = [...s.world.pieces.filter((p) => PIECES[p.id]), ...orph.filter((p) => p && PIECES[p.id])];
  const left = orph.filter((p) => p && !PIECES[p.id]); if (left.length) s.world.orphans = left; else delete s.world.orphans;
  for (const p of orph) if (p && (+p.uid | 0) >= (s.world.nextUid | 0)) s.world.nextUid = (+p.uid | 0) + 1;
  const fit = refitWorld(s); if (fit.removed.length || fit.aligned || fit.stretched) s.refit = fit;   // pitch 40×28 (stretch), 4-tile stand modules
  s.tier = clamp(s.tier | 0, 0, TIERS.length - 1);
  s.league = cleanLeague(saved.league, s.rng, s.tier);
  s.recentEvents = Array.isArray(saved.recentEvents) ? saved.recentEvents.filter((id) => EVENTS_BY_ID[id]).slice(-RECENT) : [];
  if (s.event && !EVENTS_BY_ID[s.event.id]) s.event = null;   // from another version: nobody could answer it
  s.world.rev = (s.world.rev | 0) + 1;
  return s;
}

// ---- "Neue Saison" (docs/SEASON-DESIGN.md) ---------------------------------
const FINALE = TIERS.findIndex((t) => t.id === 'vermaechtnis');
/** A new season may start once Opas Vermächtnis is reached. */
export const seasonReady = (state) => state.tier >= FINALE;
/** The state after a restart: a fresh start that keeps the bonus, the chronicle, the settings and the finished hints. */
export function nextSeason(old, seed) {
  const s = initialState(seed), entry = { t: Math.round(old.t), matchdays: old.stats.matchdays, best: old.stats.bestAttendance };
  s.season = { ...old.season, done: old.season.done + 1, log: [...old.season.log, entry].slice(-SEASON.log) };
  s.settings = { ...old.settings };
  s.seen = Object.fromEntries(Object.entries(old.seen).filter(([k]) => k.startsWith('tipp:')));
  return s;
}
/** For the UI. max: the bonus doesn't grow any more. log: newest first, with the season's number. */
function seasonView(state) {
  const { done, log } = state.season;
  return { no: done + 1, bonus: seasonBonus(state), next: seasonBonus({ season: { done: done + 1 } }), ready: seasonReady(state), max: done >= SEASON.max,
    log: log.map((e, i) => ({ ...e, no: done - log.length + i + 1 })).reverse() };
}

// ---- unlocks & prices -----------------------------------------------------
export function isUnlocked(state, id) {
  const d = PIECES[id]; if (!d) return false;
  if (d.unlock.node) {
    if ((state.shop[d.unlock.node] | 0) > 0) return true;
    return false;
  }
  return state.tier >= d.unlock.tier;
}
function lockText(state, d) {
  if (d.unlock.node) { const n = SHOP_BY_ID[d.unlock.node]; return `Im Laden freischalten: „${n ? n.name : d.unlock.node}“`; }
  return `Ab Stufe ${d.unlock.tier + 1}: „${TIERS[d.unlock.tier].name}“`;
}

function countOf(state, id) { let n = 0; for (const p of state.world.pieces) if (p.id === id) n++; return n; }
/** Copies of a stand family for price escalation: short modules count by length (two 2er = one 4er block). */
/** `ahead`: ids queued earlier in the same run (drag/gap/corner quote) – they escalate the price like placed pieces. */
// placed-piece part memoised per world revision (night_ux: placeCost ran this O(pieces) loop for every catalog card at
// 10 Hz and for every tile of the valid-spot scan – 84 ms of a 176 ms tool pick on a 2.5k-piece arena)
const famMemo = new WeakMap();
function familyCount(state, d, ahead) {
  const fam = d.variantOf || d.id, base = PIECES[fam];
  const one = (id) => { if (!base || !base.variants) return id === d.id ? 1 : 0; const q = PIECES[id]; return q && (q.variantOf || q.id) === fam ? (q.module || base.module) / base.module : 0; };
  const w = state.world, pcs = w.pieces;
  let m = famMemo.get(w);
  if (!m || m.rev !== w.rev || m.pcs !== pcs || m.len !== pcs.length) famMemo.set(w, (m = { rev: w.rev, pcs, len: pcs.length, n: new Map() }));
  let n = m.n.get(d.id);
  if (n === undefined) { n = 0; for (const p of pcs) n += one(p.id); m.n.set(d.id, n); }
  if (ahead) for (const id of ahead) n += one(id);
  return n;
}

function placeCost(state, id, x, y, rot, api, ahead) {
  const d = PIECES[id]; if (!d) return Infinity;
  if (!d.cost) return 0;
  const M = mods(state);
  const seatish = d.seats > 0;
  const n = familyCount(state, d, ahead);
  const infl = d.fixedCost || state.tier <= d.t ? 1 : Math.pow(CPS[state.tier] / CPS[d.t], INFLATION);
  const c = d.cost * infl * Math.pow(d.esc || 1, n) * M.buildCost * (seatish ? M.seatCost : 1);
  return c < 10 ? Math.max(1, Math.round(c)) : Math.round(c);
}

function landCost(state) {
  const bought = Math.max(0, state.world.plots.length - START_PLOTS.length - (state.world.plotsFree | 0));   // plotsFree: land a refit gave away
  return nice(PL[state.tier] * LAND.k * Math.pow(LAND.growth, bought) * mods(state).landCost);
}

function refundRate(state) { return clamp(REFUND + mods(state).refund, 0, 1); }
/** Refund share of the old stand on "Ausbauen" (bulldoze rate + Umbau-Profis). */
function upRefundRate(state) { const M = mods(state); return clamp(REFUND + M.refund + M.upRefund, 0, 1); }
const UP_H = {
  isUnlocked: (state, id) => isUnlocked(state, id),
  placeCost: (state, id, ahead) => placeCost(state, id, 0, 0, 0, null, ahead),
  refundRate: upRefundRate,
  pieceRefund: (state, p, rate) => pieceRefund(state, p, rate),
  mods: (state) => mods(state),
  money: (state) => state.money,
};
// plan cache per world revision: the place bar asks every sync tick (night_ux style), a whole ring plan costs ~ms
const upMemo = new WeakMap();
function upgradePlan(state, uids, opts = {}) {
  const w = state.world; let m = upMemo.get(w);
  const key = [w.rev, w.pieces.length, state.tier, JSON.stringify(state.shop || {}), (uids || []).join(','), opts.push ? 1 : 0, opts.step ? 1 : 0, opts.to || '', opts.preview ? 1 : 0].join('|');
  if (!m || m.rev !== w.rev) upMemo.set(w, (m = { rev: w.rev, map: new Map() }));
  let r = m.map.get(key);
  if (!r) { r = planUpgrade(state, uids, UP_H, opts); if (m.map.size > 40) m.map.clear(); m.map.set(key, r); }
  const poor = r.ok && state.money + 1e-9 < r.net;
  return { ...r, poor, reasonPoor: poor ? `Zu teuer – dir fehlen ${fmtEUR(Math.ceil(r.net - state.money))}` : null };
}

// ---- rules ----------------------------------------------------------------
function canPlace(state, pieceId, x, y, rot = 0, world, G) {
  const d = PIECES[pieceId];
  if (!d) return { ok: false, reason: 'Unbekanntes Bauteil' };
  if (!isUnlocked(state, pieceId)) return { ok: false, reason: 'Noch gesperrt – ' + lockText(state, d), locked: true };
  if (d.unique && countOf(state, pieceId) > 0) return { ok: false, reason: 'Gibt es nur einmal' };
  rot = ((rot | 0) % 4 + 4) % 4;
  if (!d.rotatable && !d.overPitch && (rot & 1) && d.footprint[0] !== d.footprint[1]) rot = 0;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, reason: 'Ungültige Position' };
  const g = geomCheck(state, d, x | 0, y | 0, rot, G || undefined);
  if (!g.ok) return g;
  if (world && typeof world.canPlaceGeom === 'function') {
    const w = world.canPlaceGeom(pieceId, x, y, rot);
    if (w && w.ok === false) return w;
  }
  const cost = placeCost(state, pieceId);
  if (state.money + 1e-9 < cost) return { ok: false, reason: `Zu teuer – dir fehlen ${fmtEUR(Math.ceil(cost - state.money))}`, cost, z: g.z, money: true };
  return { ok: true, cost, z: g.z };
}

function refundOf(state, uid) {
  const pcs = state.world.pieces;
  const i = pcs.findIndex((p) => p.uid === uid);
  if (i < 0) return 0;
  const idx = [i, ...stackedAbove(state, i)];
  const rate = refundRate(state);
  return Math.floor(idx.reduce((a, j) => a + pieceRefund(state, pcs[j], rate), 0));
}
function pieceRefund(state, p, rate) {
  const fresh = state.t - (p.placedAt ?? -1e9) < UNDO_WINDOW || p.build > 0;
  return (p.paid || 0) * (fresh ? 1 : rate);
}

function snap(state, id, x, y, rot = 0) {
  const d = PIECES[id];
  if (d && d.overPitch) { const p = state.world.pitch; return { x: p.x, y: p.y, rot: 0 }; }
  return { x: x | 0, y: y | 0, rot };
}

// ---- move (Verschieben): free – no sale, no refund, no rebuy. Keeps uid, paid, placedAt, build state; whatever is
// stacked on a moved piece moves (and turns) with it as one block. Rotation turns the block clockwise in its own box.
function turnRect(ox, oy, w, h, BW, BH, k) {
  for (let i = 0; i < (k & 3); i++) { [ox, oy, w, h, BW, BH] = [BH - oy - h, ox, h, w, BH, BW]; }
  return [ox, oy];
}
/** moves: [{uid, x, y, rot}] (roots). → {ok, reason, plan:[{uid,x,y,rot,z}]} – nothing in state changes. */
function planMoves(state, moves) {
  const world = state.world, pcs = world.pieces;
  const idxOf = new Map(pcs.map((p, i) => [p.uid, i]));
  const plan = new Map();
  for (const m of moves) {
    const i = idxOf.get(m.uid);
    if (i == null) return { ok: false, reason: 'Teil nicht gefunden' };
    const base = pcs[i], d = PIECES[base.id];
    if (!d) return { ok: false, reason: 'Unbekanntes Bauteil' };
    if (d.removable === false || d.locked) return { ok: false, reason: 'Lässt sich nicht verschieben' };
    if (d.overPitch) return { ok: false, reason: 'Gehört fest übers Spielfeld' };
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) return { ok: false, reason: 'Ungültige Position' };
    const rot = ((m.rot ?? base.rot) | 0) & 3, k = (rot - (base.rot | 0) + 4) & 3;
    const [BW, BH] = fpOf(d, base.rot);
    for (const j of [i, ...stackedAbove(state, i)]) {
      const p = pcs[j], pd = PIECES[p.id];
      if (plan.has(p.uid) || !pd) continue;
      if (k && !pd.rotatable && (k & 1) && pd.footprint[0] !== pd.footprint[1]) return { ok: false, reason: `${pd.name} lässt sich nicht drehen` };
      const [w, h] = fpOf(pd, p.rot), [nx, ny] = turnRect(p.x - base.x, p.y - base.y, w, h, BW, BH, k);
      plan.set(p.uid, { uid: p.uid, x: (m.x | 0) + nx, y: (m.y | 0) + ny, rot: pd.rotatable ? ((p.rot | 0) + k) & 3 : p.rot | 0, z0: p.z || 0, def: pd });
    }
  }
  const list = [...plan.values()].sort((a, b) => a.z0 - b.z0);
  // validate on a world without the moving pieces, putting them down one by one (bases before their tiers)
  const moving = new Set(plan.keys());
  const rest = pcs.filter((p) => !moving.has(p.uid));
  let res = { ok: true };
  try {
    world.pieces = rest.slice();
    for (const q of list) {
      invalidate(state);
      const g = geomCheck(state, q.def, q.x, q.y, q.rot);
      if (!g.ok) { res = { ok: false, reason: g.reason, uid: q.uid }; break; }
      q.z = g.z || 0;
      world.pieces.push({ ...pcs[idxOf.get(q.uid)], x: q.x, y: q.y, rot: q.rot, z: q.z });
    }
  } finally { world.pieces = pcs; invalidate(state); }
  if (!res.ok) return res;
  return { ok: true, plan: list.map(({ uid, x, y, rot, z }) => ({ uid, x, y, rot, z })) };
}
function applyMoves(state, plan) {
  const by = new Map(state.world.pieces.map((p) => [p.uid, p]));
  const from = [];
  for (const q of plan) { const p = by.get(q.uid); if (!p) continue; from.push({ uid: p.uid, x: p.x, y: p.y, rot: p.rot, z: p.z || 0 }); p.x = q.x; p.y = q.y; p.rot = q.rot; p.z = q.z; }
  state.world.rev++; invalidate(state);
  return from;
}
const canMove = (state, uid, x, y, rot) => planMoves(state, [{ uid, x, y, rot }]);
const canMoveMany = (state, moves) => planMoves(state, moves || []);

export const rules = {
  canPlace, placeCost, refund: refundOf, snap, landCost, isUnlocked, canMove, canMoveMany,
  /** upgradePlan(state, uids, {push, step, to, preview}) → plan (see upgrade.js) · upgradeScope(state, uid, 'one'|'side'|'ring') → [uid] */
  upgradePlan: (state, uids, opts) => upgradePlan(state, uids, opts || {}),
  upgradeScope: (state, uid, scope) => upgradeScope(state, uid, scope),
  footprint: (id, rot = 0) => { const d = PIECES[id]; return d ? fpOf(d, rot) : [1, 1]; },
};

// ---- goals & tiers ----------------------------------------------------------
function goalValue(state, goal, P = plan(state), L = analyze(state)) {
  switch (goal.type) {
    case 'seats': return P.seats;
    case 'attendance': return state.stats.bestAttendance;
    case 'revenue': return state.stats.bestRevenue;
    case 'covered': return P.coveredSeats;
    case 'piece': {
      if (L.built[goal.id]) return 1;
      const p = state.world.pieces.find((q) => q.id === goal.id);
      if (p && p.build > 0) return clamp(1 - p.build / Math.max(1, p.buildTotal || p.build), 0, 0.99);
      return 0;
    }
    default: return 0;
  }
}
const goalTarget = (goal) => (goal.type === 'piece' ? 1 : goal.value);

function goalLabel(t) {
  const g = t.goal;
  if (!g) return t.label || 'Alles erreicht!';
  if (t.label) return 'Ziel: ' + t.label;
  switch (g.type) {
    case 'seats': return `Ziel: ${fmtDE(g.value)} Plätze`;
    case 'attendance': return `Ziel: ${fmtDE(g.value)} Fans an einem Spieltag`;
    case 'revenue': return `Ziel: ${fmtEUR(g.value)} an einem Spieltag`;
    case 'covered': return `Ziel: ${fmtDE(g.value)} überdachte Plätze`;
    case 'piece': return `Ziel: Bau „${PIECES[g.id]?.name || g.id}“`;
    default: return 'Ziel';
  }
}

function tierUp(state, emit) {
  const from = state.tier;
  if (from >= TIERS.length - 1) return false;
  state.tier = from + 1;
  const T = TIERS[state.tier];
  const P = plan(state);
  const reward = nice(Math.max(CPS[state.tier] * 8, P.perSecond * REWARD_SECONDS));
  state.money += reward;
  state.stats.totalEarned += reward;
  state.stats.tierTimes[state.tier] = state.t;
  emit('tier:up', { from, to: state.tier, id: T.id, name: T.name, flavour: T.flavour, unlocks: T.unlocks.slice(), reward, moment: T.moment || null });
  for (const id of T.unlocks) if (PIECES[id]) emit('unlock', { id, name: PIECES[id].name, kind: 'piece' });
  return true;
}

function checkGoals(state, emit) {
  for (let guard = 0; guard < 5; guard++) {
    const T = TIERS[state.tier];
    if (!T.goal) break;
    const v = goalValue(state, T.goal);
    if (v >= goalTarget(T.goal)) { if (!tierUp(state, emit)) break; }
    else break;
  }
  const gp = goalProgress(state);
  const pct = Math.floor(gp.pct * 100);
  if (pct !== state._lastPct) { state._lastPct = pct; emit('goal:progress', { pct: gp.pct, value: gp.value, target: gp.target, label: gp.label }); }
}

function goalProgress(state) {
  const T = TIERS[state.tier];
  if (!T.goal) return { label: goalLabel(T), value: 1, target: 1, pct: 1, text: 'Fertig!', done: true, tier: T.name };
  const v = goalValue(state, T.goal);
  const target = goalTarget(T.goal);
  const unit = { seats: T.goal.value === 1 ? 'Platz' : 'Plätze', attendance: 'Fans', revenue: '€', covered: 'überdacht', piece: '' }[T.goal.type];
  const text = T.goal.type === 'piece' ? (v >= 1 ? 'Fertig!' : v > 0 ? `Im Bau · ${Math.floor(v * 100)} %` : 'Noch nicht gebaut')
    : `${fmtDE(Math.floor(v))} / ${fmtDE(target)} ${unit}`;
  return { label: goalLabel(T), value: v, target, pct: clamp(v / target, 0, 1), text, type: T.goal.type, tier: T.name, next: TIERS[state.tier + 1]?.name || null };
}

// ---- matchday ---------------------------------------------------------------
function startMatch(state, emit) {
  const m = state.match;
  if (state.staffAuto) {
    const P0 = plan(state);
    Object.assign(state.staff, staffAdvice(state, P0.capacity));
  }
  const P = plan(state);
  m.phase = 'play'; m.left = MATCH.play; m.score = [0, 0];
  m.cur = { attendance: P.attendance, capacity: P.capacity, seats: P.seats, price: P.price, demand: P.demand, limiter: P.limiter, mood: P.mood,
    rates: goalRates(state.league, P.mood, eventMods(state).form), tickets: P.tickets, stream: P.gross - P.tickets, costs: P.costs, gross: P.gross, fameGain: P.fameGain,
    stalls: P.stallRev || 0, sponsor: (P.sponsorRev || 0) + (P.vipRev || 0) + (P.flatRev || 0), upkeep: P.upkeep || 0, wages: P.wages || 0 };
  m.streamLeft = m.cur.stream;
  state.money += P.tickets;
  state.stats.totalEarned += P.tickets;
  emit('matchday:start', { no: m.no + 1, attendance: P.attendance, capacity: P.capacity, seats: P.seats, price: P.price, demand: P.demand, limiter: P.limiter, mood: P.mood, opponent: opponentName(state.league) });
  if (P.tickets > 0) emit('income', { amount: P.tickets, source: 'tickets' });
}

function endMatch(state, emit) {
  const m = state.match, c = m.cur || { attendance: 0, capacity: 0, gross: 0, costs: 0, fameGain: 0 };
  if (m.streamLeft > 0) { state.money += m.streamLeft; state.stats.totalEarned += m.streamLeft; m.streamLeft = 0; }
  // debt goes no deeper than one match's income: a profitable stadium never gets there (so spending everything just before
  // the whistle doesn't dodge the costs); beyond it bills stay unpaid and staff that costs too much leaves
  const floor = -(c.gross || 0), paid = clamp(state.money - floor, 0, c.costs || 0);
  state.money = Math.max(floor, state.money - paid);
  if (paid < (c.costs || 0) && (c.wages || 0) > 0) {
    const need = c.gross > 0 ? staffAdvice(state, c.attendance) : {};
    let left = 0;
    for (const k of Object.keys(state.staff)) { const n = Math.min(state.staff[k] | 0, need[k] | 0); left += (state.staff[k] | 0) - n; state.staff[k] = n; }
    if (left > 0) emit('staff:quit', { count: left });
  }
  // league: a win pays a little extra, the last matchday of a season a reward by position
  const won = m.score[0] > m.score[1], lost = m.score[0] < m.score[1], opponent = opponentName(state.league);
  const bonus = won ? Math.round(LEAGUE.win * c.gross) : 0, season = playDay(state.league, m.score, c.gross, state.tier);
  const extra = bonus + (season ? season.reward : 0);
  state.money += extra; state.stats.totalEarned += extra;
  const net = c.gross - paid + bonus;
  m.no++;
  const s = state.stats;
  s.matchdays++;
  s.lastAttendance = c.attendance; s.lastRevenue = c.gross; s.lastNet = net;
  const r0 = (v) => Math.round(v || 0);
  s.lastMatch = { no: m.no, attendance: c.attendance, capacity: c.capacity, price: c.price, tickets: r0(c.tickets), stalls: r0(c.stalls), sponsor: r0(c.sponsor),
    revenue: r0(c.gross), upkeep: r0(c.upkeep), wages: r0(c.wages), costs: r0(paid), net: r0(net), bonus, opponent, score: m.score.slice(), limiter: c.limiter || null };
  s.bestAttendance = Math.max(s.bestAttendance, c.attendance);
  s.bestRevenue = Math.max(s.bestRevenue, Math.floor(c.gross));
  s.history.push({ no: m.no, attendance: c.attendance, capacity: c.capacity, gross: Math.round(c.gross), net: Math.round(net) });
  if (s.history.length > 12) s.history.shift();
  state.fame += c.fameGain || 0;
  // events & temporary mods
  state.mods = (state.mods || []).map((x) => ({ ...x, left: x.left - 1 })).filter((x) => x.left > 0);
  if (state.event && m.no - state.event.since >= 4) resolveEvent(state, EVENTS_BY_ID[state.event.id]?.fallback ?? 0, emit, true);
  emit('matchday:end', { no: m.no, attendance: c.attendance, capacity: c.capacity, revenue: Math.round(c.gross), costs: Math.round(paid), net: Math.round(net), bonus, opponent, score: m.score.slice(), result: won ? 'win' : lost ? 'loss' : 'draw' });
  if (season) emit('league:end', season);
  m.phase = 'pause'; m.left = MATCH.pause; m.cur = null;
  rescue(state, emit);
  maybeEvent(state, emit);
  checkGoals(state, emit);
}

/** Money a working start needs: the cheapest seat, two paths, and a gate if there is none. */
export function rescueNeed(state) {
  const cost = (id) => placeCost(state, id);
  const seat = Math.min(...CATALOG.filter((d) => d.seats > 0 && !d.stack && isUnlocked(state, d.id)).map((d) => cost(d.id)));
  return Math.ceil(seat + 2 * cost('trampelpfad') + (state.world.pieces.some((p) => PIECES[p.id]?.entry) ? 0 : cost('gartentor')));
}
/** The very first matchday waits for the first seat. Not for a player who already spent too much to build one: their clock
 *  runs, so the rescue after the match can help. */
export function matchWaits(state) {
  return state.match.phase === 'pause' && !state.match.no && !state.world.pieces.some((p) => PIECES[p.id]?.seats > 0) && state.money >= rescueNeed(state);
}
/** Dead end (no income, no seat being built, a working start is out of reach): top up to exactly that amount. */
function rescue(state, emit) {
  if (state.world.pieces.some((p) => p.build > 0 && PIECES[p.id]?.seats > 0) || plan(state).gross > 0) return;
  const need = rescueNeed(state);
  if (state.money >= need) return;
  const amount = need - state.money; state.money = need;
  state.stats.rescues = (state.stats.rescues | 0) + 1;
  emit('rescue', { amount });
}

const RECENT = 6;   // events that don't come again yet
function maybeEvent(state, emit) {
  if (state.event || state.tier < 1 || state.match.no < state.nextEventAt) return;
  const c = { tier: state.tier, plan: plan(state), layout: analyze(state), pos: positionOf(state.league), day: state.league.day };
  const fits = EVENTS.filter((e) => state.tier >= e.minTier && state.tier <= (e.maxTier ?? Infinity) && (!e.when || e.when(c)));
  // none of the last few again; with little choice, at least never the same twice in a row
  const recent = state.recentEvents, fresh = fits.filter((e) => !recent.includes(e.id));
  const pool = fresh.length ? fresh : fits.filter((e) => e.id !== recent[recent.length - 1]);
  if (!pool.length) return;
  const tot = pool.reduce((a, e) => a + e.weight, 0);
  let r = rand(state) * tot, pick = pool[0];
  for (const e of pool) { r -= e.weight; if (r <= 0) { pick = e; break; } }
  state.event = { id: pick.id, since: state.match.no };
  state.recentEvents = [...recent, pick.id].slice(-RECENT);
  state.nextEventAt = state.match.no + EVENT_EVERY[0] + Math.floor(rand(state) * (EVENT_EVERY[1] - EVENT_EVERY[0] + 1));
  emit('event', selectEvent(state));
}

function eventMoneyBase(state) { return Math.max(state.stats.lastRevenue || 0, plan(state).gross, 10); }

function selectEvent(state) {
  if (!state.event) return null;
  const e = EVENTS_BY_ID[state.event.id]; if (!e) return null;
  const base = eventMoneyBase(state);
  return {
    id: e.id, name: e.name, text: e.text,
    choices: e.choices.map((c, i) => {
      const money = c.effects.money ? Math.round(c.effects.money * base) : 0;
      return { index: i, label: c.label, hint: c.hint, money, affordable: money >= 0 || state.money >= -money };
    }),
  };
}

function resolveEvent(state, idx, emit, auto = false) {
  const e = state.event && EVENTS_BY_ID[state.event.id];
  if (!e) return { ok: false, reason: 'Kein Ereignis offen' };
  const c = e.choices[idx | 0];
  if (!c) return { ok: false, reason: 'Unbekannte Wahl' };
  const fx = c.effects || {};
  const money = fx.money ? Math.round(fx.money * eventMoneyBase(state)) : 0;
  if (money < 0 && state.money < -money) {
    if (!auto) return { ok: false, money: true, reason: `Zu teuer – dir fehlen ${fmtEUR(-money - state.money)}` };
    return resolveEvent(state, e.fallback ?? 0, emit, false);
  }
  state.money += money;
  if (fx.mods || fx.rain) state.mods.push({ id: e.id, mods: fx.mods || {}, rain: !!fx.rain, left: (fx.matches || 1) + (state.match.phase === 'play' ? 1 : 0) });
  if (fx.fame) state.fame += fx.fame * Math.max(10, state.stats.lastAttendance);
  state.event = null;
  emit('event:resolved', { id: e.id, choice: idx | 0, money, auto });
  return { ok: true, money };
}

// ---- tick / offline -----------------------------------------------------------
export function tick(state, dt, emit = noop, world) {
  if (typeof emit !== 'function') emit = noop;
  if (!(dt > 0)) return;
  state.t += dt;
  // construction
  let built = false;
  for (const p of state.world.pieces) {
    if (p.build > 0) {
      p.build -= dt;
      if (p.build <= 0) { delete p.build; built = true; emit('piece:built', { uid: p.uid, id: p.id, x: p.x, y: p.y }); }
    }
  }
  if (built) {
    // finishing construction doesn't change the layout: the pending undo (place / move / Ausbauen) stays valid
    const keep = state.undo && state.undo.rev === state.world.rev;
    state.world.rev++; if (keep) state.undo.rev = state.world.rev;
    checkGoals(state, emit);
  }
  // matchday
  const m = state.match;
  m.left -= dt;
  if (m.phase === 'pause') {
    if (matchWaits(state)) m.left = MATCH.firstPause;
    else if (m.left <= 0) startMatch(state, emit);
  } else {
    const share = Math.min(1, dt / Math.max(dt, m.left + dt));
    const amt = m.streamLeft * share;
    m.streamLeft -= amt; state.money += amt; state.stats.totalEarned += amt;
    m.incomeBuf = (m.incomeBuf || 0) + amt;
    m.bufT = (m.bufT || 0) + dt;
    if (m.bufT >= 1 && m.incomeBuf > 0) { emit('income', { amount: m.incomeBuf, source: 'stands' }); m.incomeBuf = 0; m.bufT = 0; }
    // match goals (TOR!): the score counts for the league table
    if (m.cur && m.cur.attendance > 0) {
      const [home, away] = m.cur.rates || [0.05, 0.035];   // no rates: saved mid-match by an older version
      if (rand(state) < home * dt) { m.score[0]++; emit('goal', { team: 'home', score: m.score.slice() }); }
      else if (rand(state) < away * dt) { m.score[1]++; emit('goal', { team: 'away', score: m.score.slice() }); }
    }
    if (m.left <= 0) endMatch(state, emit);
  }
  state._gt = (state._gt || 0) + dt;
  if (state._gt >= 1) { state._gt = 0; checkGoals(state, emit); }
}

export function offlineCap(state) { return OFFLINE.cap + mods(state).offlineCap; }
export function offlineEff(state) { return clamp(OFFLINE.eff + mods(state).offlineEff, 0, OFFLINE.maxEff); }

/** The league goes on while the player is away; bonuses at offline efficiency, everything summed up for one dialog. */
function offlineLeague(state, matchdays, P, eff) {
  const l = state.league, out = { bonus: 0, wins: 0, seasons: 0, titles: 0, best: null, pos: 0 };
  for (let i = 0; i < matchdays; i++) {
    const score = P.attendance > 0 ? guessScore(l, P.mood) : [0, 0];
    if (score[0] > score[1]) { out.wins++; out.bonus += LEAGUE.win * P.gross * eff; }
    const s = playDay(l, score, P.gross * eff, state.tier);
    if (s) { out.seasons++; out.bonus += s.reward; if (s.pos === 1) out.titles++; out.best = Math.min(out.best ?? s.pos, s.pos); }
  }
  out.pos = positionOf(l);
  return out;
}

export function offline(state, seconds, emit = noop, world) {
  if (typeof emit !== 'function') emit = noop;
  const secs = clamp(seconds || 0, 0, offlineCap(state));
  if (secs <= 0) return { earned: 0, seconds: 0, matchdays: 0 };
  // construction finishes while away
  for (const p of state.world.pieces) if (p.build > 0) { p.build -= secs; if (p.build <= 0) delete p.build; }
  state.world.rev++;
  if (matchWaits(state)) return { earned: 0, seconds: 0, matchdays: 0 };   // nobody plays on an empty plot, not even while away
  const P = plan(state);
  const n = secs / CYCLE;
  const eff = offlineEff(state);
  const whole = Math.floor(n), league = offlineLeague(state, whole, P, eff);
  const earned = Math.max(0, P.net * n * eff) + league.bonus;
  state.money += earned;
  state.stats.totalEarned += earned;
  state.fame += P.fameGain * n * eff;
  state.match.no += whole;
  state.stats.matchdays += whole;
  if (whole > 0) {
    state.stats.bestAttendance = Math.max(state.stats.bestAttendance, P.attendance);
    state.stats.bestRevenue = Math.max(state.stats.bestRevenue, Math.floor(P.gross));
    state.mods = (state.mods || []).map((x) => ({ ...x, left: x.left - whole })).filter((x) => x.left > 0);
  }
  state.t += secs;
  const tierBefore = state.tier;
  checkGoals(state, emit);
  const res = { seconds: secs, earned, matchdays: whole, attendance: P.attendance, eff, cap: offlineCap(state), league, tiersGained: state.tier - tierBefore };
  emit('offline', res);
  return res;
}

// ---- actions --------------------------------------------------------------------
function doPlace(state, id, x, y, rot, emit, G) {
  rot = ((rot | 0) % 4 + 4) % 4;
  const d = PIECES[id];
  if (d && d.overPitch) ({ x, y, rot } = snap(state, id, x, y, rot));
  if (d && !d.rotatable && (rot & 1) && d.footprint[0] !== d.footprint[1]) rot = 0;
  const r = canPlace(state, id, x, y, rot, undefined, G);
  if (!r.ok) { emit('place:invalid', { id, x, y, reason: r.reason }); return r; }
  const M = mods(state);
  const uid = state.world.nextUid++;
  const p = { uid, id, x: x | 0, y: y | 0, rot, z: r.z || 0, paid: r.cost, placedAt: state.t };
  if (d.buildTime > 0) { p.build = Math.max(1, Math.round(d.buildTime / M.buildSpeed)); p.buildTotal = p.build; }
  state.world.pieces.push(p);
  if (G) geomAdd(state, G, state.world.pieces.length - 1);
  state.world.rev++;
  state.money -= r.cost;
  state.stats.placed++;
  state.undo = { type: 'place', uid, rev: state.world.rev };
  emit('piece:placed', { uid, id, x: p.x, y: p.y, rot, z: p.z, cost: r.cost, build: p.build || 0, footprint: fpOf(d, rot), height: d.height });
  return { ok: true, uid, cost: r.cost, z: p.z, build: p.build || 0 };
}

function doRemove(state, uid, emit, opts = {}) {
  const pcs = state.world.pieces;
  const i = pcs.findIndex((p) => p.uid === uid);
  if (i < 0) return { ok: false, reason: 'Nichts zum Abreißen' };
  // batch removal (removeMany): only the occupancy grid is needed here, not a full analyze() per removed root
  const idx = [i, ...stackedAbove(state, i, opts.batch ? { cols: buildGrid(state.world) } : undefined)];
  const rate = refundRate(state);
  const removed = idx.map((j) => pcs[j]);
  let refund = 0;
  for (const p of removed) refund += opts.full ? (p.paid || 0) : pieceRefund(state, p, rate);
  refund = Math.floor(refund);
  const set = new Set(removed.map((p) => p.uid));
  state.world.pieces = pcs.filter((p) => !set.has(p.uid));
  state.world.rev++;
  state.money += refund;
  state.stats.removed += removed.length;
  for (const p of removed) emit('piece:removed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, refund: Math.floor(p === removed[0] ? refund : 0) });
  if (!opts.batch) checkGoals(state, emit);
  return { ok: true, refund, removed: removed.map((p) => ({ ...p })) };
}

function canUndo(state) {
  const u = state.undo; if (!u) return false;
  if (u.type === 'place') return state.world.pieces.some((p) => p.uid === u.uid) && state.world.rev === u.rev;
  if (u.type === 'remove') return state.world.rev === u.rev && state.money >= u.refund;
  if (u.type === 'move') return state.world.rev === u.rev;
  if (u.type === 'upgrade') return state.world.rev === u.rev && state.money + 1e-9 >= -u.net;
  return false;
}

export const actions = {
  /** place(pieceId, x, y, rot) */
  place(state, ...a) {
    const emit = popEmit(a);
    const [id, x, y, rot = 0] = a;
    const r = doPlace(state, id, x, y, rot, emit);
    if (r.ok) checkGoals(state, emit);
    return r;
  },
  /** placeMany(pieceId, [[x,y(,id(,rot))],…], rot) – drag-to-place rows and paths (a cell may name its own piece and
   *  rotation: mixed stand-module runs 4+4+2, corner fills). Stops at the first unaffordable tile. */
  placeMany(state, ...a) {
    const emit = popEmit(a);
    const [id, cells = [], rot = 0] = a;
    let n = 0, cost = 0, last = null;
    const uids = [];
    const G = cells.length > 1 ? geomLayout(state) : null;   // one occupancy grid for the whole run (night_ux)
    for (const c of cells) {
      const [x, y, cid, crot] = Array.isArray(c) ? c : [c.x, c.y, c.id, c.rot];
      const r = doPlace(state, cid || id, x, y, crot ?? rot, n === 0 ? emit : (name, p) => { if (name !== 'place:invalid') emit(name, p); }, G);
      if (r.ok) { n++; cost += r.cost; uids.push(r.uid); } else { last = r; if (r.money) break; }
    }
    if (n > 1) state.undo = { type: 'placeMany', uids, rev: state.world.rev };
    checkGoals(state, emit);
    return n ? { ok: true, placed: n, cost, uids } : (last || { ok: false, reason: 'Nichts platziert' });
  },
  /** removeMany([uid…]) – area demolition as one action (night_ux): every root through doRemove (incl. its stack; roots
   *  already gone with a stack below are skipped), goals checked once. → {ok, refund, roots, per:[{uid, refund}]} */
  removeMany(state, ...a) {
    const emit = popEmit(a);
    const [uids = []] = a;
    let refund = 0; const per = [];
    for (const uid of uids) { const r = doRemove(state, uid, emit, { batch: true }); if (r.ok) { refund += r.refund; per.push({ uid, refund: r.refund }); } }
    checkGoals(state, emit);
    return per.length ? { ok: true, refund, roots: per.length, per } : { ok: false, reason: 'Nichts zum Abreißen' };
  },
  /** remove(uid) – bulldoze incl. everything stacked on top. 100 % back within 30 s. */
  remove(state, ...a) {
    const emit = popEmit(a);
    const [uid] = a;
    const r = doRemove(state, uid, emit);
    if (r.ok) state.undo = { type: 'remove', pieces: r.removed, refund: r.refund, rev: state.world.rev };
    return r.ok ? { ok: true, refund: r.refund, count: r.removed.length } : r;
  },
  /** upgrade(uids, {push, step, to}) – "Ausbauen": every stand in uids (or the block under a tier) becomes the best
   *  unlocked family of its chain in place (same length and facing, deeper blocks grow away from the pitch, tiers on it
   *  rebuilt to match or kept on top). opts.push moves what's behind outward. Price = new − refund of the old (Umbau-Profis
   *  raise it). New blocks build (half the normal time). ONE undo step (100 % back). → {ok, steps, cost, refund, net, …} */
  upgrade(state, ...a) {
    const emit = popEmit(a);
    let [uids, opts = {}] = a;
    if (uids && !Array.isArray(uids) && typeof uids === 'object') { opts = uids; uids = opts.uids; }
    uids = Array.isArray(uids) ? uids : uids != null ? [uids] : [];
    const r = planUpgrade(state, uids, UP_H, { push: !!opts.push, step: !!opts.step, to: opts.to });
    if (!r.ok) { emit('upgrade:invalid', { reason: r.reason, blockers: r.blockers }); return { ...r, _apply: undefined }; }
    if (state.money + 1e-9 < r.net) { const reason = `Zu teuer – dir fehlen ${fmtEUR(Math.ceil(r.net - state.money))}`; emit('upgrade:invalid', { reason }); return { ...r, _apply: undefined, ok: false, reason, money: true }; }
    const A = r._apply, world = state.world, pcs = world.pieces;
    const finalSet = new Set(A.finalList), byUid = new Map(pcs.map((p) => [p.uid, p]));
    const finalUids = new Set(A.finalList.map((p) => p.uid));
    const before = [], addedUids = [];
    for (const p of pcs) if (!finalSet.has(p)) before.push(JSON.parse(JSON.stringify(p)));
    for (const q of A.finalList) if (!byUid.has(q.uid)) addedUids.push(q.uid);
    world.pieces = A.finalList;
    world.nextUid = Math.max(world.nextUid | 0, A.nextUid);
    world.rev++;
    invalidate(state);
    state.money -= r.net;
    state.stats.placed += addedUids.length;
    state.stats.upgrades = (state.stats.upgrades | 0) + r.steps.length;
    state.undo = { type: 'upgrade', before, added: addedUids, net: r.net, rev: world.rev };
    for (const p of A.replaced) emit('piece:removed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, refund: 0, upgrade: true });
    for (const p of A.added) { const d = PIECES[p.id]; emit('piece:placed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, cost: p.paid || 0, build: p.build || 0, footprint: fpOf(d, p.rot), height: d.height, upgrade: true }); }
    for (const p of A.moved) emit('piece:moved', { uid: p.uid, id: p.id, x: p.x, y: p.y, upgrade: true });
    emit('stand:upgraded', { count: r.steps.length, cost: r.cost, refund: r.refund, net: r.net, seats: r.seatsRaw, pushed: r.pushed.length, bridges: r.bridges, to: r.toName });
    checkGoals(state, emit);
    void finalUids;
    const { _apply, ...out } = r;
    return { ...out, ok: true, type: 'upgrade', added: addedUids };
  },
  /** move(uid, x, y, rot) – Verschieben, free. The stack on top moves along. One undo step. */
  move(state, ...a) {
    const emit = popEmit(a);
    const [uid, x, y, rot] = a;
    return actions.moveMany(state, [{ uid, x, y, rot }], emit);
  },
  /** moveMany([{uid, x, y, rot}]) – move a selection as one block (all or nothing, one undo step). */
  moveMany(state, ...a) {
    const emit = popEmit(a);
    const [moves] = a;
    const r = planMoves(state, Array.isArray(moves) ? moves : []);
    if (!r.ok) return r;
    const from = applyMoves(state, r.plan);
    state.undo = { type: 'move', from, to: r.plan, rev: state.world.rev };
    checkGoals(state, emit);
    return { ok: true, type: 'move', moved: r.plan.length, from, to: r.plan, cost: 0 };
  },
  /** undo() – revert the last place/remove at full value. */
  undo(state, ...a) {
    const emit = popEmit(a);
    const u = state.undo;
    if (!u) return { ok: false, reason: 'Nichts rückgängig zu machen' };
    if (u.type === 'placeMany') {
      let refund = 0;
      for (const uid of u.uids.slice().reverse()) { const r = doRemove(state, uid, emit, { full: true }); if (r.ok) refund += r.refund; }
      state.undo = null; emit('undo', { type: 'placeMany', refund });
      return { ok: true, refund };
    }
    if (!canUndo(state)) return { ok: false, reason: 'Geht nicht mehr rückgängig' };
    if (u.type === 'move') {
      applyMoves(state, u.from);
      state.undo = null; emit('undo', { type: 'move' });
      checkGoals(state, emit);
      return { ok: true, type: 'move', from: u.to, to: u.from };
    }
    if (u.type === 'upgrade') {
      const gone = new Set([...u.added, ...u.before.map((p) => p.uid)]);
      const out = state.world.pieces.filter((p) => gone.has(p.uid));
      state.world.pieces = state.world.pieces.filter((p) => !gone.has(p.uid));
      for (const p of u.before) state.world.pieces.push({ ...p });
      state.world.rev++; invalidate(state);
      state.money += u.net;
      for (const p of out) if (u.added.includes(p.uid)) emit('piece:removed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, refund: 0, undo: true });
      for (const p of u.before) emit('piece:placed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, cost: 0, restored: true });
      state.undo = null; emit('undo', { type: 'upgrade', refund: u.net });
      checkGoals(state, emit);
      return { ok: true, type: 'upgrade', refund: u.net };
    }
    if (u.type === 'place') {
      const r = doRemove(state, u.uid, emit, { full: true });
      state.undo = null; emit('undo', { type: 'place', refund: r.refund });
      return { ok: true, refund: r.refund };
    }
    // restore removed pieces
    state.money -= u.refund;
    for (const p of u.pieces) state.world.pieces.push({ ...p });
    state.world.rev++;
    for (const p of u.pieces) emit('piece:placed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, cost: 0, restored: true });
    state.undo = null; emit('undo', { type: 'remove', cost: u.refund });
    checkGoals(state, emit);
    return { ok: true, cost: u.refund };
  },
  /** buyLand(px, py) or buyLand('px,py') – plot coordinates (tile = plot × 8). */
  buyLand(state, ...a) {
    const emit = popEmit(a);
    let [px, py] = a;
    if (typeof px === 'string') [px, py] = px.split(',').map(Number);
    if (px && typeof px === 'object') ({ px, py } = px);
    const w = state.world, nx = w.w / w.plot, ny = w.h / w.plot;
    if (!(px >= 0 && py >= 0 && px < nx && py < ny)) return { ok: false, reason: 'Außerhalb der Karte' };
    const key = plotKey(px, py);
    if (w.plots.includes(key)) return { ok: false, reason: 'Gehört dir schon' };
    const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => w.plots.includes(plotKey(px + dx, py + dy)));
    if (!adj) return { ok: false, reason: 'Nur Grundstücke direkt neben deinem Land' };
    const cost = landCost(state);
    if (state.money < cost) { emit('place:invalid', { reason: `Zu teuer – dir fehlen ${fmtEUR(cost - state.money)}` }); return { ok: false, reason: `Zu teuer – dir fehlen ${fmtEUR(Math.ceil(cost - state.money))}`, cost }; }
    state.money -= cost;
    w.plots.push(key);
    w.rev++;
    emit('land:bought', { px, py, x: px * w.plot, y: py * w.plot, w: w.plot, h: w.plot, cost });
    return { ok: true, cost };
  },
  buyShopNode(state, ...a) {
    const emit = popEmit(a);
    const [id] = argsOf(a, ['id']);
    const n = SHOP_BY_ID[id];
    if (!n) return { ok: false, reason: 'Unbekanntes Upgrade' };
    const lvl = state.shop[id] | 0;
    if (lvl >= n.max) return { ok: false, reason: 'Schon ausgebaut' };
    const miss = n.requires.filter((r) => !(state.shop[r] > 0));
    if (miss.length) return { ok: false, reason: `Erst „${SHOP_BY_ID[miss[0]].name}“ kaufen` };
    const cost = nodeCost(n, lvl);
    if (state.money < cost) return { ok: false, reason: `Zu teuer – dir fehlen ${fmtEUR(Math.ceil(cost - state.money))}` };
    state.money -= cost;
    state.shopSpent = (state.shopSpent || 0) + cost;
    state.shop[id] = lvl + 1;
    emit('shop:bought', { id, level: lvl + 1, cost, name: n.name });
    const ids = n.effect.op === 'unlock' ? n.effect.ids : n.effect.unlock || [];
    if (lvl === 0) for (const pid of ids) emit('unlock', { id: pid, name: PIECES[pid]?.name, kind: 'piece' });
    return { ok: true, cost, level: lvl + 1 };
  },
  /** sellShopNode(id) – take one level back at 100 % (only if nothing depends on it). */
  sellShopNode(state, ...a) {
    const emit = popEmit(a);
    const [id] = argsOf(a, ['id']);
    const n = SHOP_BY_ID[id]; const lvl = state.shop[id] | 0;
    if (!n || lvl <= 0) return { ok: false, reason: 'Nicht gekauft' };
    if (lvl === 1 && SHOP.some((o) => o.requires.includes(id) && state.shop[o.id] > 0)) return { ok: false, reason: 'Andere Upgrades bauen darauf auf' };
    const back = nodeCost(n, lvl - 1);
    state.money += back; state.shopSpent = Math.max(0, (state.shopSpent || 0) - back);
    if (lvl - 1 > 0) state.shop[id] = lvl - 1; else delete state.shop[id];
    emit('shop:sold', { id, level: lvl - 1, refund: back });
    return { ok: true, refund: back };
  },
  /** refundAll() – "Alles erstatten": 100 % of everything spent in the Laden. */
  refundAll(state, ...a) {
    const emit = popEmit(a);
    let amount = 0;
    for (const id in state.shop) { const n = SHOP_BY_ID[id]; if (!n) continue; for (let l = 0; l < state.shop[id]; l++) amount += nodeCost(n, l); }
    state.money += amount;
    state.shop = {}; state.shopSpent = 0;
    emit('shop:refund', { amount });
    return { ok: true, amount };
  },
  /** setTicketPrice(€) – null/0/'auto' switches to automatic pricing. */
  setTicketPrice(state, ...a) {
    const emit = popEmit(a);
    const [price] = argsOf(a, ['price']);
    if (price === null || price === 'auto' || !(price > 0)) { state.autoPrice = true; state.ticketPrice = 0; }
    else { state.autoPrice = false; state.ticketPrice = clamp(Math.round(price * 2) / 2, 0.5, 100000); }
    emit('price:changed', { price: state.ticketPrice, auto: state.autoPrice });
    return { ok: true, price: state.ticketPrice, auto: state.autoPrice };
  },
  /** hireStaff(type, delta=1) – negative to dismiss. */
  hireStaff(state, ...a) {
    const emit = popEmit(a);
    const [type, delta = 1] = argsOf(a, [['type', 'id'], 'delta']);
    if (!STAFF[type]) return { ok: false, reason: 'Unbekanntes Personal' };
    state.staff[type] = Math.max(0, (state.staff[type] | 0) + (delta | 0));
    state.staffAuto = false;
    emit('staff:changed', { type, n: state.staff[type] });
    return { ok: true, n: state.staff[type] };
  },
  setStaff(state, ...a) {
    const emit = popEmit(a);
    const [type, n] = argsOf(a, [['type', 'id'], ['n', 'count']]);
    if (!STAFF[type]) return { ok: false, reason: 'Unbekanntes Personal' };
    state.staff[type] = Math.max(0, n | 0);
    emit('staff:changed', { type, n: state.staff[type] });
    return { ok: true, n: state.staff[type] };
  },
  /** autoStaff(on=true) – keep staff at the recommended numbers each kickoff. */
  autoStaff(state, ...a) {
    const emit = popEmit(a);
    const [on = true] = a;
    state.staffAuto = !!on;
    if (on) Object.assign(state.staff, staffAdvice(state, plan(state).capacity));
    emit('staff:changed', { auto: state.staffAuto });
    return { ok: true, auto: state.staffAuto };
  },
  /** kickoff() – skip the countdown ("Anpfiff!"). */
  kickoff(state, ...a) {
    const emit = popEmit(a);
    if (state.match.phase !== 'pause') return { ok: false, reason: 'Das Spiel läuft schon' };
    if (matchWaits(state)) return { ok: false, reason: 'Stell zuerst einen Klappstuhl auf' };
    startMatch(state, emit);
    return { ok: true };
  },
  answerEvent(state, ...a) {
    const emit = popEmit(a);
    const [idx = 0] = argsOf(a, [['index', 'choice']]);
    return resolveEvent(state, idx, emit);
  },
  /** markSeen([ids]) – clears "NEU" badges in the catalog. */
  markSeen(state, ...a) {
    popEmit(a);
    const [ids = []] = a;
    for (const id of [].concat(ids)) state.seen[id] = 1;
    return { ok: true };
  },
  setSetting(state, ...a) {
    const emit = popEmit(a);
    const [key, value] = argsOf(a, ['key', 'value']);
    if (typeof key !== 'string') return { ok: false, reason: 'Unbekannte Einstellung' };
    state.settings[key] = value;
    emit('settings:changed', { key, value });
    return { ok: true };
  },
};

// ---- selectors --------------------------------------------------------------
const LIMIT_TEXT = {
  seats: 'Mehr Plätze! Fans würden kommen, finden aber keinen Platz.',
  entry: 'Der Einlass ist das Nadelöhr – bau Eingänge oder stell Ordner ein.',
  transport: 'Die Fans kommen nicht hin – bau Parkplätze oder ÖPNV.',
  demand: 'Zu wenig Nachfrage – Preis senken, Komfort und Stimmung verbessern.',
};
function moodText(m) { return m > 1 ? 'Ekstase' : m > 0.8 ? 'Super' : m > 0.6 ? 'Gut' : m > 0.4 ? 'Geht so' : m > 0.2 ? 'Mies' : 'Katastrophe'; }

function stats(state) {
  const P = plan(state);
  const L = analyze(state);
  const st = state.staff;
  return {
    ...P,
    money: state.money, tier: state.tier, tierName: TIERS[state.tier].name,
    limiterText: LIMIT_TEXT[P.limiter], moodText: moodText(P.mood),
    building: L.building, pieces: state.world.pieces.length, plots: state.world.plots.length,
    staff: Object.fromEntries(Object.keys(STAFF).map((k) => [k, { n: st[k] | 0, need: P.staffNeed[k], wage: STAFF[k].wage * PRICE[state.tier] * mods(state).wages, name: STAFF[k].name, desc: STAFF[k].desc }])),
    staffAuto: !!state.staffAuto,
    offlineCap: offlineCap(state), offlineEff: offlineEff(state),
    matchdays: state.stats.matchdays, bestAttendance: state.stats.bestAttendance, lastAttendance: state.stats.lastAttendance,
    lastMatch: state.stats.lastMatch || null, opponent: opponentName(state.league),
    canUndo: canUndo(state) || state.undo?.type === 'placeMany',
  };
}

function matchStatus(state) {
  const m = state.match;
  if (matchWaits(state)) return { phase: 'pause', waiting: true, left: null, label: 'Wartet auf den ersten Platz', no: 1, canKickoff: false };
  if (m.phase === 'pause') return { phase: 'pause', left: Math.max(0, m.left), label: `Anpfiff in ${Math.max(0, Math.ceil(m.left))} s`, no: m.no + 1, canKickoff: true };
  const minute = clamp(Math.floor((MATCH.play - m.left) / MATCH.play * 90) + 1, 1, 90);
  return { phase: 'play', left: Math.max(0, m.left), minute, label: `${minute}. Minute`, score: m.score.slice(), no: m.no + 1, attendance: m.cur?.attendance || 0, canKickoff: false };
}

function previewValue(state, key, shopLevels) {
  const M = mods(state, shopLevels);
  switch (key) {
    case 'buildCost': return { v: M.buildCost, unit: '%' };
    case 'seatCost': return { v: M.buildCost * M.seatCost, unit: '%' };
    case 'refund': return { v: clamp(REFUND + M.refund, 0, 1), unit: '%' };
    case 'buildSpeed': return { v: M.buildSpeed, unit: '%' };
    case 'landCost': return { v: M.landCost, unit: '%' };
    case 'rain': return { v: clamp(M.rainResist, 0, 1), unit: '%' };
    case 'upRefund': return { v: clamp(REFUND + M.refund + M.upRefund, 0, 1), unit: '%' };
    case 'offline': {
      const P = plan(state, { shop: shopLevels });
      const cap = OFFLINE.cap + M.offlineCap, eff = clamp(OFFLINE.eff + M.offlineEff, 0, OFFLINE.maxEff);
      return { v: Math.max(0, P.net) / CYCLE * cap * eff, unit: '€', extra: `${Math.round(cap / 3600)} Std. · ${Math.round(eff * 100)} %` };
    }
    default: {
      const P = plan(state, { shop: shopLevels });
      const map = { income: P.gross, seats: P.seats, mood: P.mood, entry: P.entryCap, transport: P.transportCap, costs: P.costs };
      return { v: map[key] ?? 0, unit: key === 'mood' ? '%' : key === 'income' || key === 'costs' ? '€' : '' };
    }
  }
}

function shopTree(state) {
  const nodes = SHOP.map((n) => {
    const level = state.shop[n.id] | 0;
    const maxed = level >= n.max;
    const reqOk = n.requires.every((r) => state.shop[r] > 0);
    const cost = maxed ? null : nodeCost(n, level);
    let preview = null;
    if (n.effect.op === 'unlock' || n.effect.unlock) {
      const ids = n.effect.ids || n.effect.unlock;
      preview = { label: 'Schaltet frei', text: ids.map((i) => PIECES[i]?.name).join(', ') };
    }
    if (n.preview) {
      const a = previewValue(state, n.preview, state.shop);
      const b = maxed ? a : previewValue(state, n.preview, { ...state.shop, [n.id]: level + 1 });
      preview = { ...(preview || {}), label: PREVIEW_LABEL[n.preview] || n.preview, key: n.preview, from: a.v, to: b.v, unit: a.unit, extra: b.extra };
      // live gain on the stands you have: "+8 % Plätze auf allen Tribünen → +12.400 Plätze"
      if (n.preview === 'seats' && !maxed) { const g = Math.round(b.v - a.v); preview.gain = g; preview.gainText = g > 0 ? `+${fmtDE(g)} Plätze auf deinen Tribünen` : 'Noch keine passende Tribüne gebaut'; }
    }
    return {
      ...n, level, maxed, cost,
      status: maxed ? 'maxed' : !reqOk ? 'locked' : level > 0 ? 'bought' : 'available',
      buyable: !maxed && reqOk, affordable: !maxed && reqOk && state.money >= cost, preview,
    };
  });
  let refundable = 0;
  for (const id in state.shop) { const n = SHOP_BY_ID[id]; if (n) for (let l = 0; l < state.shop[id]; l++) refundable += nodeCost(n, l); }
  return { cols: SHOP_COLS, nodes, refundable, spent: refundable, money: state.money, anyAffordable: nodes.some((n) => n.affordable) };
}

function catalogFor(state) {
  const L = analyze(state);
  return CATALOG.filter((d) => !d.hidden).map((d) => {   // short stand modules are picked by ENGINE, not listed
    const unlocked = isUnlocked(state, d.id);
    const cost = placeCost(state, d.id);
    const count = L.counts[d.id] || 0;
    // one card per family: the lengths (largest first) with seats + current price; the player picks one in the place bar
    const sizes = d.variants ? [d, ...d.variants.map((v) => PIECES[v]).filter(Boolean)].map((q) => ({ n: q.module || q.footprint[0], id: q.id, seats: q.seats, cost: placeCost(state, q.id), upkeep: q.upkeep, buildTime: q.buildTime })) : null;
    const minCost = sizes ? Math.min(...sizes.map((z) => z.cost)) : cost;
    return {
      sizes, minCost,
      id: d.id, name: d.name, desc: d.desc, cat: d.cat, footprint: d.footprint, height: d.height, drawKey: d.drawKey, look: d.look,
      rotatable: d.rotatable, overPitch: !!d.overPitch, stack: d.stack || null, needs: d.needs,
      cost, baseCost: d.cost, count, unique: !!d.unique, soldOut: !!d.unique && count > 0,
      unlocked, locked: !unlocked, lockText: unlocked ? null : lockText(state, d),
      affordable: unlocked && state.money >= minCost, isNew: unlocked && !state.seen[d.id] && d.unlock.tier !== 0,
      unlockTier: d.unlock.tier ?? null, unlockNode: d.unlock.node || null,
      summary: pieceSummary(d),
    };
  });
}

/** Short German stat line for the catalog card ("12 Plätze · Komfort 50 %"). */
export function pieceSummary(d) {
  const out = [];
  if (d.seats) out.push(`${fmtDE(d.seats)} ${d.standing ? 'Stehplätze' : 'Plätze'}`);
  if (d.comfort && d.seats) out.push(`Komfort ${Math.round(d.comfort * 100)} %`);
  if (d.vip) out.push('VIP');
  if (d.entry) out.push(`Einlass ${fmtDE(d.capacity)}/Spieltag`);
  else if (d.capacity) out.push(`Anreise ${fmtDE(d.capacity)}/Spieltag`);
  const nm = { food: 'Essen', drink: 'Getränke', merch: 'Fanartikel', toilet: 'Klo', medic: 'Sanitäter', stairs: 'Treppen' };
  for (const s of d.services || []) out.push(`${nm[s.type]} ${fmtDE(s.rate)}${s.price ? ` · ${String(s.price).replace('.', ',')} €` : ''}`);
  if (d.light) out.push(`Licht +${d.light}`);
  if (d.cover) out.push('Überdacht');
  if (d.sponsor) out.push(`Sponsor +${Math.round(d.sponsor * 100)} %`);
  if (d.attract) out.push(`+${fmtDE(d.attract)} Fans`);
  if (d.decor) out.push(`Deko +${fmtDE(d.decor)}`);
  if (d.walk && !d.entry && !d.services) out.push('Weg');
  if (d.upkeep) out.push(`Unterhalt ${fmtEUR(d.upkeep)}`);
  if (d.buildTime) out.push(`Bauzeit ${d.buildTime} s`);
  return out.join(' · ');
}

const THOUGHTS = {
  noSeat: 'Ich finde keinen Platz!', entry: 'Ewig Schlange am Eingang …', transport: 'Kein Parkplatz weit und breit!',
  food: 'Hunger! Aber die Schlange an der Wurst …', drink: 'Durst! Wo gibt’s hier was zu trinken?', toilet: 'Lange Schlange am Klo!',
  pricey: 'Zu teuer!', cheap: 'Was für ein Schnäppchen!', dirty: 'Hier liegt überall Müll.', rain: 'Es regnet rein!',
  comfy: 'Bequeme Sitze!', dry: 'Schön trocken hier.', pretty: 'Hübsch hier!', unreachable: 'Wie komm ich zu den Plätzen da drüben?',
  stairs: 'So viele Treppen …', ecstatic: 'Was für eine Stimmung!', dark: 'Man sieht ja kaum was!', opa: 'Opa Heinz: „Früher war hier nur Wiese.“',
  merch: 'Ich will einen Schal! Wo ist der Fanshop?', unsafe: 'Ganz schön Gedränge hier …',
};
function fanThoughts(state, world) {
  const P = plan(state);
  const m = P.moodParts;
  const out = [];
  const add = (kind, w, good = false) => { if (w > 0) out.push({ kind, text: THOUGHTS[kind], weight: w, good }); };
  if (P.limiter === 'seats' && P.demand > P.seats * 1.05) add('noSeat', 3);
  if (P.limiter === 'entry') add('entry', 3);
  if (P.limiter === 'transport') add('transport', 3);
  if (P.attendance > 8) { add('food', (1 - m.sat.food) * 3); add('drink', (1 - m.sat.drink) * 3); add('toilet', (1 - m.sat.toilet) * 4); }
  if (P.attendance > 40) add('merch', (1 - m.sat.merch) * 0.8);
  const r = P.price / P.refPrice;
  if (r > 1.25) add('pricey', (r - 1) * 4); else if (r < 0.8) add('cheap', 1.5, true);
  if (m.clean < 0.8) add('dirty', (1 - m.clean) * 3);
  if (m.safe < 0.8 && P.attendance > 200) add('unsafe', (1 - m.safe) * 2);
  if (m.rain < 0) add('rain', -m.rain * 10);
  if (P.comfort > 0.75) add('comfy', 1, true);
  if (P.coveredFrac > 0.6) add('dry', 0.6, true);
  if (m.decor > 0.7) add('pretty', 0.8, true);
  if (P.unreachableSeats > 0) add('unreachable', 2);
  if (P.stairsShort > 0) add('stairs', P.stairsShort * 3);
  if (P.mood > 0.9) add('ecstatic', 1.5, true);
  if (state.tier >= 6 && P.light < 0.5) add('dark', (1 - P.light) * 1.5);
  add('opa', 0.25, true);
  if (world && typeof world.agentStats === 'function') {
    try { const a = world.agentStats(); if (a && a.queueToilet > 10) add('toilet', 2); } catch { /* optional */ }
  }
  return out.sort((a, b) => b.weight - a.weight);
}
function fanThought(state, r = Math.random(), world) {
  const list = fanThoughts(state, world);
  const tot = list.reduce((a, t) => a + t.weight, 0);
  let x = r * tot;
  for (const t of list) { x -= t.weight; if (x <= 0) return t; }
  return list[0] || null;
}

function landPlots(state) {
  const w = state.world, nx = w.w / w.plot, ny = w.h / w.plot, cost = landCost(state);
  const owned = new Set(w.plots);
  const out = [];
  for (let py = 0; py < ny; py++) for (let px = 0; px < nx; px++) {
    const key = plotKey(px, py), own = owned.has(key);
    const adj = !own && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => owned.has(plotKey(px + dx, py + dy)));
    out.push({ px, py, key, x: px * w.plot, y: py * w.plot, w: w.plot, h: w.plot, owned: own, buyable: adj, cost: adj ? cost : null, affordable: adj && state.money >= cost });
  }
  return out;
}

function pieceInfo(state, uid) {
  const p = state.world.pieces.find((q) => q.uid === uid); if (!p) return null;
  const d = PIECES[p.id]; const L = analyze(state); const inf = L.info.get(uid) || {};
  return {
    ...p, def: d, name: d.name, desc: d.desc, summary: pieceSummary(d), connected: !!inf.connected, covered: inf.covered || 0,
    building: p.build > 0, buildLeft: p.build || 0, refund: refundOf(state, uid),
    warning: p.build > 0 ? 'Im Bau' : !inf.connected && (d.needs.length || d.seats) ? (d.seats ? 'Kein Weg zu einem Eingang – Fans kommen hier nicht hin' : 'Nicht ans Wegenetz angeschlossen') : null,
  };
}

/** Seats of one stand with the Laden boosts: {base, eff, pct, parts:[{name, pct}], aufstock:bool, group} or null. */
function standInfo(state, uid) {
  const p = state.world.pieces.find((q) => q.uid === uid); if (!p) return null;
  const d = PIECES[p.id]; if (!d || !(d.seats > 0)) return null;
  const L = analyze(state), M = mods(state), i = state.world.pieces.indexOf(p), [w, h] = fpOf(d, p.rot);
  let open = aufstockable(d);
  if (open) for (let yy = p.y; yy < p.y + h && open; yy++) for (let xx = p.x; xx < p.x + w; xx++) { const c = L.cols[yy * state.world.w + xx]; if (c && c[c.length - 1] !== i) { open = false; break; } }
  const key = seatKey(d, open), f = seatFactor(M, key), [g, stand, standing] = key.split('|');
  const parts = [];
  const add = (name, v) => { if (Math.abs(v - 1) > 1e-6) parts.push({ name, pct: Math.round((v - 1) * 100) }); };
  if (stand === '1') { add('Laden: Tribünen', M.seatMult); add('Stadion der Zukunft', M.standAll); }
  add({ light: 'Leichtbau-Statik', concrete: 'Beton-Statik', modern: 'Mega-Statik', ring: 'Wolken-Statik' }[g] || '', g === 'light' ? M.famLight : g === 'concrete' ? M.famConcrete : g === 'modern' ? M.famModern : g === 'ring' ? M.famRing : 1);
  if (standing === '1') add('Stehplatz-Umbau', M.standingMult);
  if (open && M.aufstock > 0) add('Aufstockung', 1 + M.aufstock);
  return { base: d.seats, eff: Math.floor(d.seats * f + 1e-6), pct: Math.round((f - 1) * 100), parts, aufstock: open && M.aufstock > 0, canAufstock: aufstockable(d), open, group: g };
}
/** What "Ausbauen" would do for uid: {one, side, ring} plans (push when needed) with short labels, or null. */
function upgradeInfo(state, uid, scopes = ['one', 'side', 'ring']) {
  const p = state.world.pieces.find((q) => q.uid === uid); if (!p) return null;
  const out = {};
  for (const sc of scopes) {
    const uids = upgradeScope(state, uid, sc); if (!uids.length) { out[sc] = null; continue; }
    let r = upgradePlan(state, uids, { preview: true });
    if (!r.ok && r.needPush) { const r2 = upgradePlan(state, uids, { push: true, preview: true }); r = { ...r2, needPush: true, pushable: r2.ok, blockReason: r.reason }; }
    out[sc] = { ...r, uids, scope: sc, _apply: undefined, count: uids.length };
  }
  return out;
}

export const select = {
  standInfo,
  upgradeInfo,
  stats,
  goalProgress,
  tier: (state) => ({ index: state.tier, ...TIERS[state.tier] }),
  nextTier: (state) => (TIERS[state.tier + 1] ? { index: state.tier + 1, ...TIERS[state.tier + 1] } : null),
  tiers: (state) => TIERS.map((t, i) => ({ index: i, id: t.id, name: t.name, reached: i <= state.tier, current: i === state.tier, at: state.stats.tierTimes[i] ?? null })),
  shopTree,
  catalogFor,
  categories: () => CATEGORIES,
  fanThought,
  fanThoughts,
  matchStatus,
  league: (state) => leagueView(state.league),
  season: seasonView,
  landPlots,
  landCost,
  offlineCap,
  offlineEff,
  canAffordShop: (state) => shopTree(state).anyAffordable,
  nudge: (state) => (shopTree(state).anyAffordable ? 'Laden: Du kannst was kaufen!' : null),
  event: selectEvent,
  layout: (state) => analyze(state),
  piece: pieceInfo,
  pieceDef: (id) => PIECES[id] || null,
  canUndo: (state) => canUndo(state) || state.undo?.type === 'placeMany',
  plan: (state, opts) => plan(state, opts),
  pitch: (state) => ({ ...state.world.pitch }),
  pitchDist: (state, x, y) => pitchDist(state.world, x, y),
  // engine helper: lets the matchday sim size its crowd
  matchCrowd: (state) => (state.match.phase === 'play' ? state.match.cur?.attendance || 0 : 0),
};
