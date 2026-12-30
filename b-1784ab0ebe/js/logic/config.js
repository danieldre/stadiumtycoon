// Stadion-Tycoon – balance constants (pure data, owned by LOGIC).
// All tunables live here so docs/BALANCE.md and sim/simulate.mjs can reference one place.

export const VERSION = 2;

// ---- world ---------------------------------------------------------------
// 1 tile = 3 m. Map of 96×96 tiles (288 m) split into 12×12 plots of 8×8 tiles.
// Pitch 40×28 tiles = 120×84 m (a 105×68 field plus run-off), x 28..67, y 36..63: 28 tiles (84 m) of land west and
// east, 36 north, 32 south – room for three stand rings plus parking, stations and the hotel.
// Both touchlines are multiples of the stand module: 40 = 5×8 = 10×4, 28 = 7×4 (the 8er blocks need a 4er fill on the
// goal lines). The south touchline sits on a plot boundary (y 64).
// You start owning the 12 plots that are pure pitch (px 4..7 × py 5..7, so the venue is yours) and a cosy 4×2 strip
// behind the south touchline (px 4..7 × py 8..9, tiles x 32..63, y 64..79): Opa's gate and path lead to the touchline.
// The touchline ends, the north side and the goal ends are bought plot by plot.
export const MAP = { w: 96, h: 96, plot: 8 };
export const PITCH = { x: 28, y: 36, w: 40, h: 28 };
export const PITCH_PLOTS = [5, 6, 7].flatMap((py) => [4, 5, 6, 7].map((px) => `${px},${py}`));
export const START_PLOTS = [...PITCH_PLOTS, ...[8, 9].flatMap((py) => [4, 5, 6, 7].map((px) => `${px},${py}`))];
// Stand module: every stand length along a touchline is a divisor of PITCH.w and PITCH.h (checked in sim/test.mjs).
export const STAND_MODULE = 4;

// ---- matchday ------------------------------------------------------------
// One Spieltag = PAUSE (countdown, "Anpfiff in …") + PLAY. Tickets are paid at
// kickoff, stalls/sponsors stream in during PLAY, upkeep + wages at the whistle.
export const MATCH = { pause: 8, play: 22, firstPause: 5 };
export const CYCLE = MATCH.pause + MATCH.play; // 30 s

// Seats reach the path network through up to CHAIN_DEPTH neighbouring seat pieces
// (fans shuffle along the rows), like real stands with aisles every few rows.
export const CHAIN_DEPTH = 3;

// Round to friendly prices: 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10^k
const STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
export function nice(n) {
  if (!(n > 0)) return 0;
  if (n < 10) return Math.max(1, Math.round(n));
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  const m = n / p;
  let best = STEPS[0];
  for (const s of STEPS) if (Math.abs(s - m) < Math.abs(best - m)) best = s;
  return Math.round(best * p);
}

// ---- economy curves (index = tier) ----------------------------------------
// CPS: base cost per seat for seat pieces unlocked at that tier.
// PRICE: reference ticket price in € at that tier (fans' expectation).
// PAYBACK: target seconds for a new seat to pay for itself at that tier (the pacing knob).
// CPS is derived from it: a fan brings ≈ REV_PER_PRICE × PRICE per matchday (ticket + stalls + sponsors).
// 24 Dec (ENDGAME.md): the ladder runs to T33 (250k arc T25–T32, finale T33). T0–T25 are unchanged, so saves keep their
// economy; T26+ are appended. (24 Dec, Ausbauen: T25 and the tail retuned, see below.)
export const PRICE = [2, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 10, 12, 14, 17, 20, 24, 28, 32, 36, 40, 45, 50, 55, 60, 70, 80,
  88, 96, 105, 115, 125, 135, 145, 155];
export const PAYBACK = [50, 55, 65, 80, 100, 130, 180, 260, 380, 550, 800, 1200, 1800, 2700, 4000, 6500, 11000, 18000, 30000, 48000, 95000, 220000, 420000, 680000, 940000, 1680000,
  2000000, 2210000, 2430000, 2660000, 2900000, 3070000, 3260000, 3440000];
// 24 Dec (Ausbauen + Laden „Tribünen-Ausbau“): the seat nodes add ~25–35 % seats late, so attendance (and income) in the
// 250k arc grew; T25 ×1.4 and the tail ramp ×1.6 → ×2.15 keep 250k at ~5.5 days casual (docs/BALANCE.md › Ausbauen).
// 23 Dec (40×28 pitch, real-world seats per tile, per-seat escalation): tail T21+ ×1.3 so 100k fans lands at ~2 days casual
export const REV_PER_PRICE = 1.6;
export const CPS = PAYBACK.map((p, t) => nice(p * REV_PER_PRICE * PRICE[t] / 30));
// Upkeep ≈ UPKEEP_SHARE of what a piece earns (seat-equivalent), per matchday.
export const UPKEEP_SHARE = 0.12;
// Price level for non-seat pieces: "what ten seats cost at that tier".
export const PL = CPS.map((c) => c * 10);

export const DEMAND = {
  base: 4,           // Opa + the neighbours always come
  perSeat: 1.1,      // a reachable seat creates this much interest
  elasticity: 1.6,   // demand ∝ (ref/price)^e
  priceMin: 0.6,    // auto price clamps (× reference)
  priceMax: 1.25,
};

// Fans who walk from the village – free transport capacity per tier.
export const walkers = (tier) => Math.round(30 + 10 * tier * tier);

// Share of fans wanting each service once per matchday.
export const PROP = { food: 0.55, drink: 0.7, merch: 0.1, toilet: 0.45 };
export const SERVICE_FREE = 5; // the first few fans bring their own thermos

export const STAFF = {
  ordner:    { name: 'Ordner',    plural: 'Ordner',     covers: 250, wage: 1.0, desc: 'Schnellerer Einlass, Sicherheit. Einer pro 250 Fans.' },
  reinigung: { name: 'Reinigung', plural: 'Reinigungskräfte', covers: 300, wage: 0.8, desc: 'Sauberkeit hebt die Stimmung. Eine pro 300 Fans.' },
  techniker: { name: 'Techniker', plural: 'Techniker',  covers: 20,  wage: 1.5, desc: 'Senkt den Unterhalt um bis zu 25 %. Einer pro 20 Bauten.' },
};

export const LAND = { k: 4, growth: 1.15 };                // plot price = PL[tier] × k × growth^(plots bought)
// "Baupreise steigen mit deinem Ruf": a piece unlocked at tier u costs × (CPS[tier]/CPS[u])^INFLATION later,
// so old cheap pieces don't stay the best deal forever (keeps the payback curve honest).
export const INFLATION = 0.9;
export const REFUND = 0.6;                                // bulldoze refund share
export const UNDO_WINDOW = 30;                            // seconds of 100 % refund after placing
export const OFFLINE = { cap: 3 * 3600, eff: 0.35, maxEff: 0.8 };
export const EVENT_EVERY = [6, 10];                       // matchdays between events
// League table (league.js): a win pays `win` × that matchday's income, the season's end `prize[position − 1]` × one matchday.
export const LEAGUE = { win: 0.04, prize: [1, 0.6, 0.4, 0.3, 0.2, 0.1, 0, 0, 0, 0] };
// "Neue Saison" (docs/SEASON-DESIGN.md): every finished season adds `step` to all income, at most `max` times. Always
// calculated from state.season.done, never stored. `log`: how many finished seasons the chronicle keeps.
export const SEASON = { step: 0.5, max: 5, log: 20 };
export const seasonBonus = (state) => 1 + SEASON.step * Math.min(state.season?.done || 0, SEASON.max);
export const REWARD_SECONDS = 15;                         // tier-up bonus ≈ 15 s of income

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// German number formatting for reason strings (logic must not import engine code)
export function fmtDE(n) {
  if (!Number.isFinite(n)) return '∞';
  const a = Math.abs(n);
  const s = (v, d) => v.toFixed(d).replace('.', ',').replace(/,0+$/, '');
  let out;
  if (a < 10000) out = Math.round(a).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  else if (a < 1e6) out = s(a / 1e3, a < 1e5 ? 1 : 0) + ' Tsd.';
  else if (a < 1e9) out = s(a / 1e6, 2) + ' Mio.';
  else out = s(a / 1e9, 2) + ' Mrd.';
  return (n < 0 ? '−' : '') + out;
}
export const fmtEUR = (n) => fmtDE(n) + ' €';
