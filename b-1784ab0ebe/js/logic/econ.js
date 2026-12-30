// Stadion-Tycoon – economy model (pure, owned by LOGIC).
// plan(state) predicts the next matchday: attendance = min(reachable seats, demand,
// entrance throughput, transport), then tickets, stall spending, sponsors, VIP,
// upkeep and wages. See docs/BALANCE.md for the formulas.
import { analyze, seatFactor } from './layout.js';
import { SHOP_BY_ID, MOD_DEFAULTS } from './shop.js';
import { TIERS } from './tiers.js';
import { PRICE, DEMAND, PROP, SERVICE_FREE, STAFF, walkers, clamp, CYCLE, seasonBonus } from './config.js';

/** Shop modifiers (optionally with a hypothetical level map) and the season bonus. */
export function mods(state, shopLevels = state.shop) {
  const m = { ...MOD_DEFAULTS };
  const apply = (e, lvl) => {
    if (!e || !e.stat) return;
    if (e.op === 'mul') m[e.stat] *= Math.pow(e.value, lvl);
    else if (e.op === 'add') m[e.stat] += e.value * lvl;
  };
  for (const id in shopLevels) {
    const lvl = shopLevels[id] | 0; const n = SHOP_BY_ID[id];
    if (!n || lvl <= 0) continue;
    apply(n.effect, lvl);
    if (n.effect.also) apply(n.effect.also, lvl);
  }
  m.income *= seasonBonus(state);
  return m;
}

/** Temporary event multipliers. */
export function eventMods(state) {
  const e = { demand: 1, tickets: 1, spend: 1, sponsor: 1, entry: 1, form: 1, rain: false };
  for (const x of state.mods || []) {
    for (const k in x.mods || {}) if (e[k] !== undefined && k !== 'rain') e[k] *= x.mods[k];
    if (x.rain) e.rain = true;
  }
  return e;
}

export const fameMult = (fame) => 1 + 0.05 * Math.log2(1 + Math.max(0, fame) / 100);

export function wageOf(state, type, M = mods(state)) {
  return STAFF[type].wage * PRICE[state.tier] * M.wages;
}

export function staffAdvice(state, att, L = analyze(state), M = mods(state)) {
  const eff = M.staffEff;
  return {
    ordner: Math.max(0, Math.ceil((att - 150) / (STAFF.ordner.covers * eff))),
    reinigung: Math.max(0, Math.ceil((att - 40) / (STAFF.reinigung.covers * eff))),
    techniker: Math.max(0, Math.ceil((L.techLoad - 10) / (STAFF.techniker.covers * eff))),
  };
}

/**
 * plan(state, opts) → full forecast of the next matchday.
 * opts.shop: hypothetical shop levels (for previews), opts.price: hypothetical ticket price.
 */
export function plan(state, opts = {}) {
  const L = opts.L || analyze(state);
  const M = mods(state, opts.shop || state.shop);
  const ev = eventMods(state);
  const tier = state.tier;
  const st = state.staff || {};
  const eff = M.staffEff;

  // seats: raw stand seats × Laden nodes per group (Engere Reihen …, Tribünen-Ausbau: statics per family, Stehplatz-Umbau,
  // Aufstockung on open-topped straight stands). Without the Ausbau nodes this is seatsSmall + seatsStand × seatMult.
  let seatsF = 0; for (const k in L.seatSplit) seatsF += L.seatSplit[k] * seatFactor(M, k);
  const seats = Math.floor(L.seatSplit ? seatsF + 1e-6 : L.seatsSmall + L.seatsStand * M.seatMult);
  const seatsRaw = Math.max(1, L.seats);
  const coveredFrac = L.seats > 0 ? L.coveredSeats / L.seats : 0;
  let comfort = L.seats > 0 ? L.comfortSum / seatsRaw : 0;
  comfort += M.seatComfort + coveredFrac * (0.12 + M.roofComfort) + L.comfortBonus;
  const stairsCap = 800 + L.cap.stairs;
  const stairsShort = L.upperSeats > stairsCap ? 1 - stairsCap / L.upperSeats : 0;
  comfort -= 0.25 * stairsShort;
  comfort = clamp(comfort, 0, 1.6);

  const lightNeed = 4 + seats / 2500;
  const light = clamp(L.light / lightNeed, 0, 1);
  const refPrice = PRICE[tier] * M.ticketRef * (0.8 + 0.25 * Math.min(comfort, 1.2)) * (1 + 0.1 * light) * ev.tickets;

  const secCov = (n) => clamp((150 + (st.ordner || 0) * 250 * eff) / Math.max(1, n), 0, 1);
  const entryCap = Math.floor(L.entryCap * M.entryCap * ev.entry * (1 + 0.5 * secCov(seats)));
  const transportCap = Math.floor((walkers(tier) + L.transportCap) * M.transportCap);
  const cap = Math.max(0, Math.min(seats, entryCap, transportCap));

  const fm = fameMult(state.fame || 0);
  const D0 = (DEMAND.base + seats * DEMAND.perSeat + L.attract) * fm * (1 + 0.25 * light) * ev.demand;

  const serviceCap = {
    food: L.cap.food * M.serviceCap, drink: L.cap.drink * M.serviceCap,
    merch: L.cap.merch * M.serviceCap, toilet: L.cap.toilet * M.toiletCap,
  };
  const moodAt = (att, price) => {
    const need = Math.max(0, att - SERVICE_FREE);
    const sat = (t) => { const want = need * PROP[t]; return want > 0 ? clamp(serviceCap[t] / want, 0, 1) : 1; };
    const serviceSat = 0.35 * sat('food') + 0.3 * sat('drink') + 0.35 * sat('toilet');
    const clean = clamp((40 + (st.reinigung || 0) * 300 * eff) / Math.max(1, att), 0, 1);
    const medic = clamp((300 + L.cap.medic) / Math.max(1, att), 0, 1);
    const safe = (secCov(att) + medic) / 2;
    const decor = clamp(L.decor * M.decorMult / (4 + att * 0.015), 0, 1);
    const r = price / refPrice;
    const priceFeel = r <= 1 ? 0.08 * clamp((1 - r) / 0.4, 0, 1) : -0.45 * (r - 1);
    const rain = ev.rain && !L.rainproof ? -0.25 * (1 - coveredFrac) * clamp(1 - M.rainResist, 0, 1) : 0;
    const standShare = L.seats > 0 ? L.standing / L.seats : 0;
    const mood = clamp(0.15 + 0.28 * Math.min(comfort, 1.25) + 0.22 * serviceSat + 0.1 * clean + 0.08 * safe + 0.08 * decor
      + 0.04 * L.pathQ + 0.05 * standShare + priceFeel + M.mood + rain, 0, 1.3);
    return { mood, serviceSat, sat: { food: sat('food'), drink: sat('drink'), toilet: sat('toilet'), merch: sat('merch') }, clean, safe, medic, decor, priceFeel, rain };
  };
  const q = (mood) => 0.45 + 0.75 * mood;
  const demandAt = (price, mood) => D0 * q(mood) * clamp(Math.pow(refPrice / price, DEMAND.elasticity), 0, 3);

  const auto = opts.price === undefined ? (state.autoPrice !== false || !(state.ticketPrice > 0)) : false;
  let price = opts.price !== undefined ? opts.price : auto ? refPrice : state.ticketPrice;
  let m = moodAt(cap, price);
  if (auto) {
    // choose the price where demand meets capacity (fair: never above 1.35× the reference)
    for (let it = 0; it < 4; it++) {
      const dRef = D0 * q(m.mood);
      const ratio = cap > 0 ? dRef / cap : 1;
      price = refPrice * clamp(Math.pow(Math.max(ratio, 1e-6), 1 / DEMAND.elasticity), DEMAND.priceMin, DEMAND.priceMax);
      m = moodAt(Math.min(cap, demandAt(price, m.mood)), price);
    }
    price = Math.max(0.5, Math.round(price * 2) / 2);
  }
  let demand = demandAt(price, m.mood);
  let attendance = Math.floor(Math.min(cap, demand));
  m = moodAt(attendance, price);
  demand = demandAt(price, m.mood);
  attendance = Math.max(0, Math.floor(Math.min(cap, demand)));

  // limiter: what keeps the next fan out?
  const lim = [['seats', seats], ['entry', entryCap], ['transport', transportCap], ['demand', Math.floor(demand)]].sort((a, b) => a[1] - b[1])[0][0];

  // revenue
  const spendMood = 0.7 + 0.5 * m.mood;
  const need = Math.max(0, attendance - SERVICE_FREE);
  const served = {}; const serviceRev = {};
  for (const t of ['food', 'drink', 'merch', 'toilet']) {
    served[t] = Math.min(need * PROP[t], serviceCap[t]);
    const p = t === 'toilet' ? 0 : L.price[t] * (t === 'food' ? M.foodPrice : 1);
    serviceRev[t] = served[t] * p * M.spend * spendMood * ev.spend * M.income;
  }
  const tickets = attendance * price * M.income;
  // sponsor shares saturate: at most ~35 % of the ticket price (×shop/events)
  const sponsorShare = 0.35 * (1 - Math.exp(-L.sponsor / 0.35));
  const sponsorRev = attendance * price * sponsorShare * M.sponsor * ev.sponsor * M.income;
  const fill = seats > 0 ? attendance / seats : 0;
  const vipRev = L.vipW * fill * price * M.vip * M.income;
  const flatRev = L.income * refPrice * (0.5 + 0.5 * fill) * M.income;
  const stallRev = serviceRev.food + serviceRev.drink + serviceRev.merch;
  const gross = tickets + stallRev + sponsorRev + vipRev + flatRev;

  const adv = staffAdvice(state, attendance, L, M);
  const techCov = L.techLoad > 10 ? clamp((st.techniker || 0) * STAFF.techniker.covers * eff / (L.techLoad - 10), 0, 1) : 1;
  const upkeep = L.upkeep * M.upkeep * (1 - 0.25 * techCov);
  const wages = ['ordner', 'reinigung', 'techniker'].reduce((a, t) => a + (st[t] || 0) * STAFF[t].wage * PRICE[tier] * M.wages, 0);
  const costs = upkeep + wages;
  const net = gross - costs;

  const fameGain = (attendance * (0.4 + m.mood) * 0.02 * (1 + (L.seats > 0 ? L.standing / L.seats : 0)) + L.fame) * M.fameGain;

  return {
    seats, seatsTotal: L.seatsTotal, unreachableSeats: L.unreachableSeats, coveredSeats: Math.floor(L.coveredSeats), coveredFrac,
    upperSeats: L.upperSeats, stairsCap, stairsShort,
    comfort, light, lightNeed, refPrice, price, autoPrice: auto,
    entryCap, transportCap, walkers: walkers(tier), capacity: cap, demand: Math.floor(demand), attendance, limiter: lim,
    mood: m.mood, moodParts: m, fame: state.fame || 0, fameMult: fm, fameGain,
    served, serviceCap, tickets, stallRev, serviceRev, sponsorRev, vipRev, flatRev, gross,
    upkeep, wages, costs, net, perSecond: net / CYCLE, staffNeed: adv, techCov,
  };
}
