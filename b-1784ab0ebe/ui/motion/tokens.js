// Motion tokens – single source of truth for durations / easings (mirrored as CSS vars in motion.css).
// Keep names in sync with docs/MOTION.md.

export const DUR = {
  instant: 80,   // press-down, tap acknowledgement
  fast: 160,     // tab pop, small UI responses
  base: 240,     // panel/toast enter, card pulse
  slow: 420,     // modal enter, reveal
  long: 700,     // banner hold-in, punch-in release
  epic: 1400,    // stage-up / prestige beats
  count: 1600,   // offline earnings count-up
  counter: 450,  // money/fans counter tween
};

export const EASE_CSS = {
  out: 'cubic-bezier(.22,1,.36,1)',      // default for entering things
  in: 'cubic-bezier(.55,0,1,.45)',       // leaving things
  inOut: 'cubic-bezier(.65,0,.35,1)',    // camera moves, morphs
  back: 'cubic-bezier(.34,1.56,.64,1)',  // overshoot pops
  linear: 'linear',
};

const c1 = 1.70158, c3 = c1 + 1;
export const ease = {
  linear: (t) => t,
  out: (t) => 1 - Math.pow(1 - t, 4),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  in: (t) => t * t * t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t) => 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2),
  elastic: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
};

export const STAGGER = 40; // ms between staggered siblings

// Budget per motion mode. 'off' disables everything except instant counter writes.
// particles = screen pool, worldParticles = world pool (dust/debris/steam), bubbles = concurrent thought bubbles,
// emitters = ambient steam/smoke sources animated at once (nearest to the view centre).
export const BUDGET = {
  full: { particles: 700, worldParticles: 600, pops: 24, coinsPerBurst: 18, drones: 160, rockets: 10, bubbles: 5, emitters: 10, scaffolds: 4 },
  reduced: { particles: 60, worldParticles: 40, pops: 8, coinsPerBurst: 0, drones: 0, rockets: 0, bubbles: 3, emitters: 0, scaffolds: 4 },
  off: { particles: 0, worldParticles: 0, pops: 0, coinsPerBurst: 0, drones: 0, rockets: 0, bubbles: 0, emitters: 0, scaffolds: 0 },
};

// Builder timings (ms). Ripple = per-tile delay when a drag places a row.
export const BUILD = { ripple: 38, rippleMax: 900, dropFall: 160, scaffoldMin: 1400, scaffoldMax: 4200, fenceSweep: 1100, tooltip: 1700 };

export const COLORS = {
  gold: '#ffe27a', goldDeep: '#8a5a00', green: '#8dff7a', red: '#e5483b', white: '#ffffff', sky: '#9fdcff',
  confetti: ['#ffcf3f', '#e5483b', '#ffffff', '#7dff96', '#4dabf7', '#d32f2f'],
  fireworks: ['#ffd84d', '#ff6b5e', '#9fdcff', '#7dff96', '#ffffff', '#f783ac'],
  dust: ['#e6d7b8', '#cbb894', '#efe6d2'],
  debris: ['#8a6a48', '#a7a39b', '#6f7a3d', '#c9b08a', '#5d4a3a'],
  steam: '#f4f6f8', smoke: '#9aa3ad', invalid: '#ff5a4e', grass: '#7ccf5a',
};
