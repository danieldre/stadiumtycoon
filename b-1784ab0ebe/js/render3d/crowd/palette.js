// Outfits from the theme (team home/away/neutral, skin, hair, pants). Deterministic per seed so a rebuilt chunk
// shows the same people in the same seats.
import * as THREE from './three.js';

export function hash3(x, y, z) {
  let h = Math.imul(Math.round(x * 20) | 0, 73856093) ^ Math.imul(Math.round(y * 20) | 0, 19349663) ^ Math.imul(Math.round(z * 20) | 0, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function rng(seed) {
  let s = (Math.floor(seed * 2147483646) + 1) | 0;
  return () => ((s = Math.imul(s, 48271) % 2147483647) & 0x7fffffff) / 2147483647;
}

const DEF = {
  home: { main: '#f2555a', alt: '#ffffff', kit: '#d8473f', scarf: '#ffffff' },
  away: { main: '#5aa9f0', alt: '#ffffff', kit: '#3f86c8', scarf: '#ffd35c' },
  neutral: ['#2b2f3a', '#3e4a5e', '#6b7280', '#e6e3dc', '#1f3a5f', '#5a4636', '#7a2e2e', '#2e5a3a', '#8a8f98', '#c9b48a'],
  skin: ['#f1d3b8', '#e3b994', '#cf9c74', '#a8734d', '#7a5137', '#5a3a28'],
  hair: ['#2a211c', '#4b3426', '#7a5636', '#c49a5e', '#1c1c22', '#9a9aa0', '#d8c7a0'],
  pants: ['#2c3445', '#3b4660', '#1f2430', '#4f5866', '#6b5a48', '#2a3a55'],
};

/** Palette from the game theme (js/theme.js `team`), as 0..255 RGB triples with a slight real-world desaturation. */
export function makePalette(theme) {
  const t = (theme && theme.team) || {};
  const home = { ...DEF.home, ...(t.home || {}) }, away = { ...DEF.away, ...(t.away || {}) };
  const c = new THREE.Color();
  const rgb = (hex, sat = 0.82, val = 0.92) => { c.set(hex); const hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h, hsl.s * sat, hsl.l * val); return [c.r * 255 | 0, c.g * 255 | 0, c.b * 255 | 0]; };
  const list = (a, s, v) => a.map((h) => rgb(h, s, v));
  const P = {
    home: { kit: rgb(home.kit || home.main), main: rgb(home.main, 0.85, 0.9), alt: rgb(home.alt, 1, 0.9), scarfA: home.kit || home.main, scarfB: home.scarf || home.alt },
    away: { kit: rgb(away.kit || away.main), main: rgb(away.main, 0.85, 0.9), alt: rgb(away.alt, 1, 0.9), scarfA: away.kit || away.main, scarfB: away.scarf || away.alt },
    neutral: list(t.neutral || DEF.neutral, 0.9, 0.95),
    skin: list(t.skin || DEF.skin, 1, 1),
    hair: list(t.hair || DEF.hair, 1, 1),
    pants: list(t.pants || DEF.pants, 1, 1),
    kitShorts: { home: rgb('#f2f2f2', 1, 0.95), away: rgb('#1d2540', 1, 1) },
  };
  return P;
}

const jit = (c, r, k = 0.14) => { const f = 1 - k / 2 + r() * k; return [Math.min(255, c[0] * f) | 0, Math.min(255, c[1] * f) | 0, Math.min(255, c[2] * f) | 0]; };
const pick = (a, r) => a[Math.floor(r() * a.length) % a.length];

/**
 * team: 0 home, 1 away, 2 neutral. kind: 'seat' | 'stand' | 'walk'.
 * → {shirt, pants, skin, hair: [r,g,b], scale 0..255, flags (team | scarf<<2 | flag<<3 | stander<<4)}
 */
export function dress(P, seed, team, kind = 'seat') {
  const r = rng(seed);
  const T = team === 1 ? P.away : P.home;
  let shirt;
  const x = r();
  if (team === 2) shirt = pick(P.neutral, r);
  else if (x < 0.4) shirt = T.kit;
  else if (x < 0.52) shirt = T.alt;
  else if (x < 0.6) shirt = T.main;
  else shirt = pick(P.neutral, r);           // winter jackets
  const scarf = team !== 2 && r() < (kind === 'stand' ? 0.38 : 0.22);
  const flag = team !== 2 && r() < (kind === 'stand' ? 0.025 : 0.01);
  let hair = pick(P.hair, r);
  if (team !== 2 && r() < 0.16) hair = r() < 0.6 ? T.kit : T.alt;   // beanie / cap in club colours
  return {
    shirt: jit(shirt, r), pants: jit(pick(P.pants, r), r, 0.2), skin: jit(pick(P.skin, r), r, 0.08), hair: jit(hair, r, 0.1),
    scale: Math.floor(r() * 255), flags: (team & 3) | (scarf ? 4 : 0) | (flag ? 8 : 0) | (kind === 'stand' ? 16 : 0),
  };
}
