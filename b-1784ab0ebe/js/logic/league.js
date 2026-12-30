// Stadion-Tycoon – the league table ("Tabelle"): ten fictional clubs, 18 matchdays per season ("Spielzeit"), then a new
// table. Pure, owned by LOGIC. Not to be confused with the restart after the finale ("Neue Saison", state.season).
//   state.league = { rng, season, day, level, rows: [[wins, draws, losses, goalsFor, goalsAgainst] × 10], titles, last }
// Rows 0–8 are the opponents (names by `level`, fixed for a season), row 9 is the player. The league has its own rng, so
// the result is the same whether matchdays are played live or caught up offline in one or several steps.
import { rand } from './rng.js';
import { MATCH, LEAGUE } from './config.js';

export const ME = 9, DAYS = 2 * ME;
export const RIVALS = [
  ['SV Rotkehlchen', 'TuS Hinterm Deich', 'FC Gummistiefel', 'SG Rübenacker', 'SpVgg Dosenwurf', 'VfL Querpass', 'SC Maulwurfshügel', 'TSV Butterblume', 'FC Letzte Runde'],
  ['SV Rotkehlchen', 'FC Nebelhorn', 'TSG Bratkartoffel', 'SC Pfandflasche', 'VfR Dauerregen', 'SpVgg Gegenverkehr', 'TuS Schrebergarten', 'SV Kanaldeckel', 'FC Verlängerung'],
  ['SV Rotkehlchen', 'AC Espresso', 'Racing Radarfalle', 'Torpedo Tiefgarage', 'FC Glasfassade', 'SC Stromausfall', 'Atletico Siesta', 'VfB Dachterrasse', 'Sporting Rolltreppe'],
  ['SV Rotkehlchen', 'FC Schwerelos', 'Orbit Rovers', 'SC Sternschnuppe', 'Mondkrater Kickers', 'Komet Kaltstart', 'VfL Milchstraße', 'Roter Zwerg SV', 'AC Andromeda'],
];
const LEVEL_FROM = [0, 7, 15, 25];   // tier from which a season is played against these clubs
const STRENGTH = [1.15, 0.8, 1, 0.9, 1.25, 0.75, 1.1, 0.95, 1.3];   // the same everywhere: the last one is the favourite

const levelOf = (tier) => LEVEL_FROM.findLastIndex((t) => tier >= t);
const emptyRows = () => Array.from({ length: ME + 1 }, () => [0, 0, 0, 0, 0]);
const played = (r) => r[0] + r[1] + r[2], points = (r) => 3 * r[0] + r[1];

export function newLeague(seed, tier = 0) {
  return { rng: (seed ^ 0x5eed) | 0, season: 1, day: 0, level: levelOf(tier), rows: emptyRows(), titles: 0, last: null };
}
/** The league of a loaded save, or a new one if it is missing or doesn't add up. */
export function cleanLeague(l, seed, tier) {
  const count = (n, max = 1e9) => Number.isInteger(n) && n >= 0 && n <= max;
  const good = l && Number.isInteger(l.rng) && count(l.season) && l.season > 0 && count(l.day, DAYS - 1) && count(l.level, RIVALS.length - 1) && count(l.titles)
    && Array.isArray(l.rows) && l.rows.length === ME + 1 && l.rows.every((r) => Array.isArray(r) && r.length === 5 && r.every((n) => count(n)) && played(r) === l.day);
  if (!good) return newLeague(seed, tier);
  const p = l.last, lastOk = p && count(p.season) && count(p.pos, ME + 1) && p.pos > 0 && count(p.points) && Number.isFinite(p.reward);
  return { ...l, rows: l.rows.map((r) => r.slice()), last: lastOk ? { ...p } : null };
}

export const opponentOf = (l) => l.day % ME;
export const opponentName = (l) => RIVALS[l.level][opponentOf(l)];

/** Goals per second [home, away] in the player's stadium: a good mood carries the team, strong guests score more. */
export function goalRates(l, mood, form = 1) {
  const s = STRENGTH[opponentOf(l)];
  return [(0.036 + 0.018 * mood) * form / s, 0.036 * s];
}
/** Goals for an expected number (Poisson, one random number). */
function goals(l, mean) {
  let p = Math.exp(-mean), n = 0, r = rand(l) - p;
  while (r > 0 && n < 9) { p *= mean / ++n; r -= p; }
  return n;
}
/** A result for a matchday nobody watched. */
export function guessScore(l, mood) { return goalRates(l, mood).map((r) => goals(l, r * MATCH.play)); }

function enter(l, a, b, [ga, gb]) {
  const A = l.rows[a], B = l.rows[b];
  A[ga > gb ? 0 : ga === gb ? 1 : 2]++; B[gb > ga ? 0 : ga === gb ? 1 : 2]++;
  A[3] += ga; A[4] += gb; B[3] += gb; B[4] += ga;
}
/** Rows in table order: points, goal difference, goals; level on all three the player is ahead. */
export function standings(l) {
  const diff = (r) => r[3] - r[4];
  return l.rows.map((r, i) => ({ i, r })).sort((a, b) => points(b.r) - points(a.r) || diff(b.r) - diff(a.r) || b.r[3] - a.r[3] || (b.i === ME) - (a.i === ME) || a.i - b.i);
}
export const positionOf = (l) => standings(l).findIndex((x) => x.i === ME) + 1;

/**
 * One matchday: the player's score plus the four other games (round robin, twice through).
 * `base` = one matchday's income, for the reward. → the finished season {season, pos, points, reward, champion} or null.
 */
export function playDay(l, score, base, tier) {
  const d = opponentOf(l);
  enter(l, ME, d, score);
  for (let k = 1; k <= 4; k++) {
    const a = (d + k) % ME, b = (d - k + ME) % ME, s = STRENGTH[a] / STRENGTH[b];
    enter(l, a, b, [goals(l, 1.15 * s), goals(l, 1.15 / s)]);
  }
  if (++l.day < DAYS) return null;
  const table = standings(l), pos = positionOf(l);
  const done = { season: l.season, pos, points: points(l.rows[ME]), reward: Math.round(LEAGUE.prize[pos - 1] * base), champion: pos === 1 ? null : RIVALS[l.level][table[0].i] };
  if (pos === 1) l.titles++;
  Object.assign(l, { season: l.season + 1, day: 0, level: levelOf(tier), rows: emptyRows(), last: done });
  return done;
}

/** For the UI. */
export function leagueView(l) {
  return {
    season: l.season, day: l.day, days: DAYS, titles: l.titles, last: l.last, opponent: opponentName(l), pos: positionOf(l), points: points(l.rows[ME]), prize: LEAGUE.prize, winBonus: LEAGUE.win,
    rows: standings(l).map(({ i, r }, k) => ({ pos: k + 1, me: i === ME, name: i === ME ? 'Dein Verein' : RIVALS[l.level][i], played: played(r), wins: r[0], draws: r[1], losses: r[2], goals: r[3], against: r[4], points: points(r) })),
  };
}
