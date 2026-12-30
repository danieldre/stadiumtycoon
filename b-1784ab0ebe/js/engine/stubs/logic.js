// LOGIC stub (v2 builder) – used when js/logic/index.js is missing or doesn't match the contract.
// Small but playable: build paths/seats/kiosks, matchdays every 60 s, tiers, a tiny shop with refund-all.
export const VERSION = 2;
const P = (id, name, cat, fp, height, cost, extra = {}) => ({ id, name, cat, footprint: fp, height, cost, upkeep: 0, rotatable: true, drawKey: id, unlock: { tier: 0 }, ...extra });
export const CATALOG = [
  P('path', 'Weg', 'path', [1, 1], 0, 2, { walkable: true, flat: true }),
  P('gate', 'Gartentor', 'entrance', [1, 1], 1, 30, { entrance: true }),
  P('chair', 'Klappstuhl', 'seats', [1, 1], 0.6, 5, { seats: 1 }),
  P('bench', 'Bank', 'seats', [2, 1], 0.6, 18, { seats: 4 }),
  P('seat_row', 'Sitzreihe', 'seats', [4, 1], 0.7, 60, { seats: 8, unlock: { tier: 1 } }),
  P('stand', 'Tribünenblock', 'seats', [4, 3], 1, 400, { seats: 36, stackable: true, unlock: { tier: 2 } }),
  P('kiosk', 'Würstchenbude', 'food', [2, 1], 1.2, 120, { service: { type: 'food', rate: 40, price: 3 } }),
  P('beer', 'Bierstand', 'food', [2, 1], 1.2, 150, { service: { type: 'drink', rate: 60, price: 4 }, unlock: { tier: 1 } }),
  P('toilet', 'Toiletten', 'service', [2, 2], 1.4, 200, { service: { type: 'toilet', rate: 80, price: 0.5 }, unlock: { tier: 1 } }),
  P('turnstile', 'Drehkreuz', 'entrance', [1, 1], 1, 250, { entrance: true, unlock: { tier: 2 } }),
  P('bus_stop', 'Bushaltestelle', 'transit', [2, 1], 1, 800, { transit: true, unlock: { tier: 3 } }),
  P('floodlight', 'Flutlicht', 'deco', [1, 1], 4, 900, { unlock: { tier: 3 } }),
  P('tree', 'Baum', 'deco', [1, 1], 1.6, 10),
  P('goal', 'Tor', 'pitch', [1, 3], 1, 0, { removable: false, rotatable: true }),
  P('pitch', 'Spielfeld', 'pitch', [8, 5], 0, 500, { flat: true, unlock: { tier: 2 } }),
];
const BY = Object.fromEntries(CATALOG.map((d) => [d.id, d]));
export const TIERS = [
  { id: 'opa', name: 'Opas Klappstuhl', goal: { type: 'seats', value: 5 }, unlocks: ['bench'] },
  { id: 'garten', name: 'Gartenplatz', goal: { type: 'seats', value: 30 }, unlocks: ['seat_row', 'beer', 'toilet'] },
  { id: 'dorf', name: 'Dorfplatz', goal: { type: 'seats', value: 150 }, unlocks: ['stand', 'turnstile', 'pitch'] },
  { id: 'kreis', name: 'Kreisliga-Arena', goal: { type: 'attendance', value: 500 }, unlocks: ['bus_stop', 'floodlight'] },
  { id: 'stadt', name: 'Stadtstadion', goal: { type: 'seats', value: 3000 }, unlocks: [] },
  { id: 'mega', name: 'Mega-Arena', goal: { type: 'seats', value: 100000 }, unlocks: [] },
];
export const SHOP = [
  { id: 'cheap1', col: 0, row: 0, name: 'Günstig bauen', desc: '−10 % Baukosten', cost: 100, requires: [], effect: { stat: 'buildCost', op: 'mul', value: 0.9 } },
  { id: 'fans1', col: 1, row: 0, name: 'Hungrige Fans', desc: '+20 % Ausgaben', cost: 150, requires: [], effect: { stat: 'spend', op: 'mul', value: 1.2 } },
  { id: 'fans2', col: 1, row: 1, name: 'Fan-Liebe', desc: '+30 % Ausgaben', cost: 600, requires: ['fans1'], effect: { stat: 'spend', op: 'mul', value: 1.3 } },
];
export const CONTENT = { CATALOG, TIERS, SHOP, config: { offlineCapSeconds: 8 * 3600 } };

const MATCH_EVERY = 60, MATCH_LEN = 45;

export function initialState() {
  return {
    version: VERSION, money: 250, tier: 0, shop: {}, ticketPrice: 2, totalEarned: 0, bestAttendance: 0,
    settings: { motion: true },
    match: { t: MATCH_EVERY - 8, running: false, n: 0 },
    world: {
      w: 64, h: 64, plot: 8, owned: ['3,3'], uid: 6,
      pieces: [
        { uid: 1, id: 'goal', x: 26, y: 26, rot: 0, z: 0 },
        { uid: 2, id: 'chair', x: 28, y: 27, rot: 1, z: 0 },
        { uid: 3, id: 'gate', x: 28, y: 31, rot: 0, z: 0 },
        { uid: 4, id: 'path', x: 28, y: 30, rot: 0, z: 0 },
        { uid: 5, id: 'path', x: 28, y: 29, rot: 0, z: 0 },
        { uid: 6, id: 'path', x: 28, y: 28, rot: 0, z: 0 },
      ],
    },
  };
}
export function migrate(s) { const base = initialState(); if (!s || s.version !== VERSION) return base; return { ...base, ...s, world: { ...base.world, ...s.world }, settings: { ...base.settings, ...s.settings } }; }

const mul = (state, stat) => { let m = 1; for (const n of SHOP) if (state.shop[n.id] && n.effect.stat === stat) m *= n.effect.value; return m; };
const unlocked = (state, id) => { const d = BY[id]; return d && (d.unlock?.tier ?? 0) <= state.tier; };
const cost = (state, id) => Math.ceil((BY[id]?.cost || 0) * mul(state, 'buildCost'));

function goalValue(state, g, world) {
  if (g.type === 'seats') return world ? world.reachableSeats() : 0;
  if (g.type === 'attendance') return state.bestAttendance || 0;
  return 0;
}

export function tick(state, dt, emit, world) {
  const m = state.match;
  m.t += dt;
  if (world && world.drainSpending) { const s = world.drainSpending() * mul(state, 'spend'); if (s) { state.money += s; state.totalEarned += s; } }
  if (!m.running && m.t >= MATCH_EVERY) {
    const cap = world ? world.reachableSeats() : 0;
    const att = Math.round(cap * Math.min(1, 0.6 + 0.4 * (3 / Math.max(1, state.ticketPrice))));
    const rev = att * state.ticketPrice;
    m.running = true; m.t = 0; m.n++; m.att = att;
    state.money += rev; state.totalEarned += rev; state.bestAttendance = Math.max(state.bestAttendance, att);
    emit('matchday:start', { attendance: att, capacity: cap, revenue: rev, duration: MATCH_LEN });
  } else if (m.running && m.t >= MATCH_LEN) {
    m.running = false; m.t = 0;
    emit('matchday:end', { attendance: m.att, capacity: world ? world.reachableSeats() : 0, revenue: m.att * state.ticketPrice });
  }
  const T = TIERS[state.tier];
  if (T && state.tier < TIERS.length - 1) {
    const v = goalValue(state, T.goal, world);
    if (v >= T.goal.value) { const from = state.tier; state.tier++; emit('tier:up', { from, to: state.tier, name: TIERS[state.tier].name }); }
  }
}
export function offline(state, seconds, emit, world) {
  const cap = world ? world.reachableSeats() : 0;
  const matches = Math.floor(seconds / (MATCH_EVERY + MATCH_LEN));
  const earned = Math.round(matches * cap * 0.8 * state.ticketPrice);
  state.money += earned; state.totalEarned += earned;
  return { seconds, earned, matches };
}

export const rules = {
  canPlace(state, id, x, y, rot, world) {
    if (!unlocked(state, id)) return { ok: false, reason: 'Noch gesperrt' };
    if (state.money < cost(state, id)) return { ok: false, reason: 'Zu wenig Geld' };
    return { ok: true };
  },
  placeCost: (state, id) => cost(state, id),
  refund: (state, id) => Math.floor((BY[id]?.cost || 0) * 0.75),
};

const landPrice = (state, px, py) => Math.round(100 * Math.pow(1.6, (state.world.owned.length - 1)));

const popEmit = (a) => (typeof a[a.length - 1] === 'function' ? a.pop() : () => {});
function doRemove(state, uid, full) {
  const pcs = state.world.pieces, p = pcs.find((q) => q.uid === uid);
  if (!p) return { ok: false, reason: 'Nicht gefunden' };
  if (BY[p.id]?.removable === false) return { ok: false, reason: 'Kann nicht abgerissen werden' };
  const [w, h] = (p.rot & 1) ? [BY[p.id].footprint[1], BY[p.id].footprint[0]] : BY[p.id].footprint;
  const gone = pcs.filter((q) => q === p || (q.z > p.z && q.x < p.x + w && q.x >= p.x && q.y < p.y + h && q.y >= p.y));
  state.world.pieces = pcs.filter((q) => !gone.includes(q));
  let back = 0; for (const q of gone) back += full ? cost(state, q.id) : rules.refund(state, q.id);
  state.money += back;
  return { ok: true, refund: back, removed: gone };
}
// positional signatures, same as the real LOGIC: place(id,x,y,rot) · placeMany(id,[[x,y]],rot) · remove(uid) · undo() · buyLand(px,py)
export const actions = {
  place(state, ...a) {
    const emit = popEmit(a); const [id, x, y, rot = 0] = a;
    const c = cost(state, id);
    if (state.money < c) { emit('place:invalid', { reason: 'Zu wenig Geld' }); return { ok: false, reason: 'Zu wenig Geld' }; }
    const z = stackZ(state, id, x, y, rot);
    state.money -= c;
    const uid = ++state.world.uid;
    state.world.pieces.push({ uid, id, x, y, rot, z });
    state.undo = { type: 'place', uids: [uid] };
    emit('piece:placed', { uid, id, x, y, rot, z, cost: c });
    return { ok: true, uid };
  },
  placeMany(state, ...a) {
    const emit = popEmit(a); const [id, cells = [], rot = 0] = a; const uids = [];
    for (const [x, y] of cells) { const r = actions.place(state, id, x, y, rot, emit); if (r.ok) uids.push(r.uid); else break; }
    state.undo = { type: 'place', uids };
    return uids.length ? { ok: true, placed: uids.length, uids } : { ok: false, reason: 'Zu wenig Geld' };
  },
  remove(state, ...a) {
    const emit = popEmit(a); const [uid] = a;
    const r = doRemove(state, uid, false);
    if (r.ok) { state.undo = { type: 'remove', pieces: r.removed.map((p) => ({ ...p })), refund: r.refund }; emit('piece:removed', { uid, refund: r.refund }); }
    return r;
  },
  undo(state, ...a) {
    popEmit(a); const u = state.undo; if (!u) return { ok: false, reason: 'Nichts rückgängig zu machen' };
    if (u.type === 'place') for (const uid of u.uids.slice().reverse()) doRemove(state, uid, true);
    else { state.money -= u.refund; state.world.pieces.push(...u.pieces); }
    state.undo = null; return { ok: true, type: u.type };
  },
  buyLand(state, ...a) {
    const emit = popEmit(a); let [px, py] = a; if (px && typeof px === 'object') ({ px, py } = px);
    const k = px + ',' + py; if (state.world.owned.includes(k)) return { ok: false, reason: 'Gehört dir schon' };
    const c = landPrice(state, px, py); if (state.money < c) return { ok: false, reason: 'Zu teuer' };
    state.money -= c; state.world.owned.push(k); emit('land:bought', { px, py, cost: c }); return { ok: true };
  },
  buyShopNode(state, ...a) {
    const emit = popEmit(a); const [id] = a;
    const n = SHOP.find((s) => s.id === id); if (!n || state.shop[n.id]) return { ok: false };
    if (n.requires.some((r) => !state.shop[r])) return { ok: false, reason: 'Voraussetzung fehlt' };
    if (state.money < n.cost) return { ok: false, reason: 'Zu wenig Geld' };
    state.money -= n.cost; state.shop[n.id] = 1; emit('shop:bought', { id }); return { ok: true };
  },
  refundAll(state, ...a) { const emit = popEmit(a); let amount = 0; for (const n of SHOP) if (state.shop[n.id]) { amount += n.cost; delete state.shop[n.id]; } state.money += amount; emit('shop:refund', { amount }); return { ok: true, amount }; },
  setTicketPrice(state, ...a) { popEmit(a); state.ticketPrice = Math.max(0, Math.min(500, +a[0] || 0)); return { ok: true }; },
  kickoff(state, ...a) { popEmit(a); if (state.match.running) return { ok: false, reason: 'Spieltag läuft schon' }; state.match.t = MATCH_EVERY; return { ok: true }; },
  hireStaff() { return { ok: true }; },
  answerEvent() { return { ok: true }; },
};
function stackZ(state, id, x, y, rot) {
  const d = BY[id]; if (!d || !d.stackable) return 0;
  let z = 0;
  for (const p of state.world.pieces) { const q = BY[p.id]; if (!q || !q.stackable) continue; const [w, h] = (p.rot & 1) ? [q.footprint[1], q.footprint[0]] : q.footprint; if (x < p.x + w && x + d.footprint[0] > p.x && y < p.y + h && y + d.footprint[1] > p.y) z = Math.max(z, (p.z || 0) + q.height); }
  return z;
}

export const select = {
  tier: (s) => TIERS[s.tier],
  nextTier: (s) => TIERS[s.tier + 1] || null,
  goalProgress(s, world) {
    const T = TIERS[s.tier]; const v = goalValue(s, T.goal, world || (globalThis.__imWorld));
    const label = T.goal.type === 'seats' ? `Ziel: ${T.goal.value} Plätze` : `Ziel: ${T.goal.value} Fans am Spieltag`;
    return { label, value: v, target: T.goal.value, pct: Math.min(1, v / T.goal.value) };
  },
  stats: (s) => ({ money: s.money, tier: s.tier, ticketPrice: s.ticketPrice, matchRunning: s.match.running, nextMatchIn: s.match.running ? 0 : Math.max(0, MATCH_EVERY - s.match.t) }),
  shopTree: (s) => SHOP.map((n) => ({ ...n, owned: !!s.shop[n.id], available: n.requires.every((r) => s.shop[r]) })),
  catalogFor: (s) => CATALOG.filter((d) => d.cost > 0 || d.id === 'path').map((d) => ({ ...d, unlocked: unlocked(s, d.id), price: cost(s, d.id) })),
  landPrice,
  offlineCap: () => 8 * 3600,
  fanThought: () => null,
  canUndo: (s) => !!s.undo,
};
