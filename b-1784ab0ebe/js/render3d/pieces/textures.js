// Procedural textures (no image assets). Deterministic (seeded) so rebuilds look identical.
// Repeating surface textures are sampled with uv in METRES (material sets repeat = 1/size).
// One SIGN ATLAS (2048²) holds every non-repeating decal (shop signs, screens, crests, menus) + an emissive twin for night.
import * as THREE from '../core/three.js';
import { fieldOf } from './units.js';

const isDoc = typeof document !== 'undefined';
const cv = (w, h) => { const c = isDoc ? document.createElement('canvas') : new OffscreenCanvas(w, h); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
let seed = 1234567;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const reseed = (s) => { seed = s; };

function tex(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}
function speckle(g, w, h, n, a, light = true, size = 2) {
  const v = light ? 255 : 0;
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * size, 1 + rnd() * size); }
}
/** soft blotches, wrapped (seamless) */
function blotch(g, S, n, rmin, rmax, colA, colB) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * S, y = rnd() * S, r = rmin + rnd() * (rmax - rmin), col = rnd() < 0.5 ? colA : colB;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}
const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };

// ------------------------------------------------------------------ surfaces (size in metres per repeat)
export const SIZES = { concrete: 6, plaster: 6, brick: 3, wood: 3, corrugated: 3, glass: 12, facade: 7.5, grass: 9, stone: 4, cobble: 3, gravel: 3, dirt: 6, asphalt: 6, tread: 4 };

export const concreteTexture = () => once('concrete', () => {
  reseed(11); const S = 512; const [c, g] = cv(S, S);
  g.fillStyle = '#d6d3cc'; g.fillRect(0, 0, S, S);
  blotch(g, S, 70, 20, 90, 'rgba(120,115,105,0.10)', 'rgba(255,255,250,0.10)');
  speckle(g, S, S, 14000, 0.08, false); speckle(g, S, S, 9000, 0.08, true);
  // formwork joints (every 1.5 m vertical, 1 m horizontal at 6 m/512 px)
  g.fillStyle = 'rgba(60,55,50,0.10)'; for (let x = 0; x < S; x += S / 4) g.fillRect(x, 0, 2, S); for (let y = 0; y < S; y += S / 6) g.fillRect(0, y, S, 1);
  // rain streaks
  for (let i = 0; i < 40; i++) { const x = rnd() * S, y = rnd() * S, h = 30 + rnd() * 120; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(70,65,60,0.10)'); gr.addColorStop(1, 'rgba(70,65,60,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + rnd() * 4, h); }
  return tex(c);
});

export const plasterTexture = () => once('plaster', () => {
  reseed(12); const S = 256; const [c, g] = cv(S, S);
  g.fillStyle = '#f0eee8'; g.fillRect(0, 0, S, S);
  blotch(g, S, 40, 10, 50, 'rgba(120,110,100,0.06)', 'rgba(255,255,255,0.08)');
  speckle(g, S, S, 8000, 0.06, false, 1.5);
  return tex(c);
});

export const brickTexture = () => once('brick', () => {
  reseed(13); const S = 512; const [c, g] = cv(S, S); const ppm = S / 3, bw = 0.24 * ppm, bh = 0.075 * ppm;
  g.fillStyle = '#d9d2c6'; g.fillRect(0, 0, S, S); // mortar (light: vertex colour tints the brick)
  for (let y = 0, r = 0; y < S; y += bh, r++) for (let x = (r & 1 ? -bw / 2 : 0); x < S; x += bw) {
    const l = 0.82 + rnd() * 0.3; const v = Math.round(225 * l), v2 = Math.round(205 * l), v3 = Math.round(195 * l);
    g.fillStyle = `rgb(${v},${v2},${v3})`; g.fillRect(x + 1.2, y + 1.2, bw - 2.4, bh - 2.4);
  }
  speckle(g, S, S, 9000, 0.1, false, 1.5);
  return tex(c);
});

export const woodTexture = () => once('wood', () => {
  reseed(14); const S = 512; const [c, g] = cv(S, S); const ppm = S / 3, pw = 0.14 * ppm;
  g.fillStyle = '#efe4d2'; g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += pw) {
    const l = 0.85 + rnd() * 0.22; g.fillStyle = `rgba(${Math.round(240 * l)},${Math.round(226 * l)},${Math.round(205 * l)},1)`; g.fillRect(x, 0, pw - 2, S);
    for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(90,60,30,${0.05 + rnd() * 0.08})`; g.fillRect(x + rnd() * pw, 0, 1, S); }
    g.fillStyle = 'rgba(60,40,20,0.35)'; g.fillRect(x + pw - 2, 0, 2, S);
    if (rnd() < 0.5) { g.fillStyle = 'rgba(80,50,25,0.3)'; g.beginPath(); g.ellipse(x + pw / 2, rnd() * S, 3, 6, 0, 0, 7); g.fill(); }
  }
  speckle(g, S, S, 4000, 0.08, false, 1);
  return tex(c);
});

export const corrugatedTexture = () => once('corr', () => {
  reseed(15); const S = 256; const [c, g] = cv(S, S);
  const gr = g.createLinearGradient(0, 0, S / 12, 0);
  gr.addColorStop(0, '#d0d4d8'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(1, '#c0c4c9');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 24; i++) { g.fillStyle = `rgba(120,80,50,${rnd() * 0.08})`; g.fillRect(rnd() * S, rnd() * S, 3 + rnd() * 30, 20 + rnd() * 80); }
  speckle(g, S, S, 3000, 0.06, false, 1);
  return tex(c);
});

/** Curtain wall / office glazing: 1.5 m mullions, 3.5 m floors (repeat 12 × 14 m → 8 × 4 cells). emissive = lit offices at night. */
export const glassTextures = () => once('glass', () => {
  reseed(16); const W = 512, H = 512; const [c, g] = cv(W, H); const [ce, ge] = cv(W, H);
  const cw = W / 8, fh = H / 4;
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 8; k++) {
    const x = k * cw, y = r * fh;
    const gr = g.createLinearGradient(x, y, x + cw, y + fh); gr.addColorStop(0, '#6f8798'); gr.addColorStop(0.5, '#9db3c2'); gr.addColorStop(1, '#5c7384');
    g.fillStyle = gr; g.fillRect(x, y, cw, fh);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 4, y + 4, cw * 0.3, fh - 8);
    if (rnd() < 0.62) { const w = rnd(); ge.fillStyle = w < 0.7 ? `rgba(255,${200 + Math.round(rnd() * 30)},${130 + Math.round(rnd() * 50)},1)` : 'rgba(200,225,255,1)'; ge.fillRect(x + 3, y + fh * 0.25, cw - 6, fh * 0.75 - 3); }
  }
  g.fillStyle = '#3d4248'; for (let k = 0; k <= 8; k++) g.fillRect(k * cw - 2, 0, 4, H); for (let r = 0; r <= 4; r++) g.fillRect(0, r * fh - 6, W, 12);
  ge.fillStyle = '#000'; for (let k = 0; k <= 8; k++) ge.fillRect(k * cw - 2, 0, 4, H); for (let r = 0; r <= 4; r++) ge.fillRect(0, r * fh - 6, W, 12);
  return { map: tex(c), emissive: tex(ce) };
});

/** Stand facade module (7.5 m wide, v 0..1 over the wall): fins, slot windows, club band, plinth with a gate. */
export const facadeTextures = (club = '#b8423f') => once('facade' + club, () => {
  reseed(17); const W = 512, H = 512; const [c, g] = cv(W, H); const [ce, ge] = cv(W, H);
  g.fillStyle = '#d9d5cd'; g.fillRect(0, 0, W, H); speckle(g, W, H, 6000, 0.06, false);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  // vertical concrete fins every 1/4 module
  for (let k = 0; k < 4; k++) {
    const x = k * W / 4;
    const gr = g.createLinearGradient(x, 0, x + W / 4, 0); gr.addColorStop(0, 'rgba(0,0,0,0.18)'); gr.addColorStop(0.12, 'rgba(0,0,0,0)'); gr.addColorStop(0.88, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.15)');
    g.fillStyle = gr; g.fillRect(x, 0, W / 4, H * 0.8);
    for (let y = 36; y < H * 0.74; y += 64) {
      g.fillStyle = '#3a4552'; g.fillRect(x + 18, y, W / 4 - 36, 26);
      g.fillStyle = 'rgba(255,255,255,0.20)'; g.fillRect(x + 18, y, W / 4 - 36, 4);
      if (rnd() < 0.75) { ge.fillStyle = rnd() < 0.8 ? '#ffd9a0' : '#e8f0ff'; ge.fillRect(x + 18, y, W / 4 - 36, 26); }
    }
  }
  g.fillStyle = club; g.fillRect(0, H * 0.79, W, 16); ge.fillStyle = club; ge.fillRect(0, H * 0.79, W, 16);
  g.fillStyle = '#a8a49c'; g.fillRect(0, H * 0.82, W, H * 0.18);
  g.fillStyle = 'rgba(0,0,0,0.15)'; for (let x = 0; x < W; x += 32) g.fillRect(x, H * 0.82, 1.5, H * 0.18);
  g.fillStyle = '#2a2e35'; g.fillRect(W * 0.36, H * 0.86, W * 0.28, H * 0.14);
  g.fillStyle = '#4a515c'; for (let x = W * 0.36; x < W * 0.64; x += 10) g.fillRect(x, H * 0.86, 2, H * 0.14);
  ge.fillStyle = '#c58a4a'; ge.fillRect(W * 0.36, H * 0.86, W * 0.28, H * 0.14);
  const map = tex(c); map.wrapT = THREE.ClampToEdgeWrapping; const emissive = tex(ce); emissive.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissive };
});

/** Ground grass detail (blades + clover), seamless, tinted by vertex colour / shader macro noise. */
export const grassTexture = () => once('grass', () => {
  reseed(18); const S = 512; const [c, g] = cv(S, S);
  g.fillStyle = '#7c9e57'; g.fillRect(0, 0, S, S);
  blotch(g, S, 140, 8, 40, 'rgba(70,100,45,0.22)', 'rgba(160,180,100,0.16)');
  for (let i = 0; i < 26000; i++) { const x = rnd() * S, y = rnd() * S, l = rnd(); g.fillStyle = l < 0.5 ? `rgba(60,90,40,${0.2 + rnd() * 0.3})` : `rgba(170,195,120,${0.15 + rnd() * 0.25})`; g.fillRect(x, y, 1, 2 + rnd() * 3); }
  for (let i = 0; i < 70; i++) { g.fillStyle = rnd() < 0.7 ? 'rgba(245,245,235,0.55)' : 'rgba(240,215,90,0.6)'; g.fillRect(rnd() * S, rnd() * S, 2, 2); }
  return tex(c);
});

/** Paving: stone (large slabs, promenade with inset club crest rhythm), cobble (setts), gravel, dirt, asphalt, tread (stand concrete). */
export const pavingTexture = (kind) => once('pave-' + kind, () => {
  reseed(19 + kind.length); const S = 512; const [c, g] = cv(S, S);
  if (kind === 'asphalt') {
    g.fillStyle = '#5a5e63'; g.fillRect(0, 0, S, S);
    blotch(g, S, 50, 20, 80, 'rgba(30,30,35,0.12)', 'rgba(140,140,140,0.08)');
    speckle(g, S, S, 30000, 0.18, true, 1.5); speckle(g, S, S, 30000, 0.2, false, 1.5);
    return tex(c);
  }
  if (kind === 'gravel' || kind === 'dirt') {
    g.fillStyle = kind === 'gravel' ? '#cbbfa8' : '#a88d68'; g.fillRect(0, 0, S, S);
    blotch(g, S, 60, 10, 60, 'rgba(90,70,45,0.18)', 'rgba(255,245,220,0.12)');
    const n = kind === 'gravel' ? 16000 : 5000;
    for (let i = 0; i < n; i++) { const l = rnd(); g.fillStyle = l < 0.5 ? `rgba(90,80,65,${0.3 + rnd() * 0.4})` : `rgba(245,240,225,${0.3 + rnd() * 0.4})`; const s = 1 + rnd() * (kind === 'gravel' ? 3 : 2); g.fillRect(rnd() * S, rnd() * S, s, s); }
    if (kind === 'dirt') for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(80,110,50,0.35)'; g.fillRect(rnd() * S, rnd() * S, 2, 4); }
    return tex(c);
  }
  if (kind === 'tread') {
    g.fillStyle = '#cfcbc3'; g.fillRect(0, 0, S, S); speckle(g, S, S, 12000, 0.07, false); blotch(g, S, 40, 10, 50, 'rgba(90,85,75,0.08)', 'rgba(255,255,255,0.06)');
    return tex(c);
  }
  const ppm = S / (kind === 'stone' ? 4 : 3);
  const base = kind === 'stone' ? '#d2ccbf' : '#a9a093';
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  const sw = kind === 'stone' ? 0.8 * ppm : 0.16 * ppm, sh = kind === 'stone' ? 0.4 * ppm : 0.16 * ppm;
  for (let y = 0, r = 0; y < S; y += sh, r++) for (let x = (r & 1) * sw / 2 - sw; x < S; x += sw) {
    const l = (rnd() - 0.5) * (kind === 'stone' ? 16 : 34);
    g.fillStyle = l > 0 ? `rgba(255,255,250,${l / 100})` : `rgba(40,35,30,${-l / 100})`;
    if (kind === 'cobble') { g.beginPath(); g.roundRect(x + 1.5, y + 1.5, sw - 3, sh - 3, 4); g.fill(); }
    else g.fillRect(x + 1, y + 1, sw - 2, sh - 2);
  }
  g.strokeStyle = kind === 'stone' ? 'rgba(80,72,62,0.35)' : 'rgba(60,52,44,0.55)'; g.lineWidth = kind === 'stone' ? 1.6 : 2.4;
  for (let y = 0, r = 0; y <= S; y += sh, r++) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); for (let x = (r & 1) * sw / 2; x <= S; x += sw) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + sh); g.stroke(); } }
  blotch(g, S, 30, 20, 70, 'rgba(60,50,40,0.07)', 'rgba(255,255,255,0.05)');
  speckle(g, S, S, 7000, 0.08, false);
  return tex(c);
});

/** Pitch rect wm × hm metres (incl. run-off): mowing stripes, every line (field FIELD.l × FIELD.w), wear, subtle noise. */
export const pitchTexture = (wm, hm, ppm = 14) => once(`pitch-${wm}x${hm}`, () => {
  reseed(20); const W = Math.round(wm * ppm), H = Math.round(hm * ppm); const [c, g] = cv(W, H);
  const { l: FL, w: FWm } = fieldOf(wm, hm);
  g.fillStyle = '#44783a'; g.fillRect(0, 0, W, H);
  const fx = (wm - FL) / 2 * ppm, fy = (hm - FWm) / 2 * ppm, FW = FL * ppm, FH = FWm * ppm;
  const bands = 20, bw = FW / bands;
  for (let x = fx - bw * 6, i = -6; x < W + bw; x += bw, i++) { g.fillStyle = (i & 1) ? '#4f8641' : '#447a39'; g.fillRect(Math.round(x), 0, Math.ceil(bw), H); }
  for (let i = 0; i < 10; i++) if (i & 1) { g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(0, Math.round(fy + i * FH / 10), W, Math.ceil(FH / 10)); }
  blotch(g, Math.max(W, H), 120, 8 * ppm / 14, 40 * ppm / 14, 'rgba(40,70,30,0.06)', 'rgba(150,190,90,0.05)');
  speckle(g, W, H, W * H / 18, 0.06); speckle(g, W, H, W * H / 18, 0.08, false);
  for (let i = 0; i < W * H / 40; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '30,50,25' : '170,190,120'},${0.06 + rnd() * 0.06})`; g.fillRect(rnd() * W, rnd() * H, 1, 2 + rnd() * 2); }
  // wear: goal mouths, centre circle, linesman runs
  const wear = (x, y, rx, ry, a) => { g.save(); g.translate(x, y); g.scale(1, ry / rx); const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx); gr.addColorStop(0, `rgba(150,130,80,${a})`); gr.addColorStop(1, 'rgba(150,130,80,0)'); g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore(); };
  for (const gx of [fx + 2.5 * ppm, fx + FW - 2.5 * ppm]) { wear(gx, H / 2, 5 * ppm, 4 * ppm, 0.45); wear(gx, H / 2, 10 * ppm, 7 * ppm, 0.12); }
  wear(W / 2, H / 2, 6 * ppm, 5 * ppm, 0.12);
  for (const yy of [fy - 1.2 * ppm, fy + FH + 1.2 * ppm]) for (let x = fx; x < fx + FW; x += 3 * ppm) wear(x + rnd() * ppm, yy, 1.6 * ppm, 0.8 * ppm, 0.15);
  g.strokeStyle = 'rgba(250,250,245,0.95)'; g.lineWidth = 0.12 * ppm; g.lineCap = 'butt';
  const M = (x, y) => [fx + x * ppm, fy + y * ppm];
  const rect = (x, y, w, h) => { const [a, b] = M(x, y); g.strokeRect(a, b, w * ppm, h * ppm); };
  const cy = FWm / 2;
  rect(0, 0, FL, FWm);
  g.beginPath(); g.moveTo(...M(FL / 2, 0)); g.lineTo(...M(FL / 2, FWm)); g.stroke();
  g.beginPath(); g.arc(...M(FL / 2, cy), 9.15 * ppm, 0, Math.PI * 2); g.stroke();
  const dot = (x, y, r = 0.2) => { g.beginPath(); g.arc(...M(x, y), r * ppm, 0, Math.PI * 2); g.fillStyle = 'rgba(250,250,245,0.95)'; g.fill(); };
  dot(FL / 2, cy, 0.25);
  for (const side of [0, 1]) {
    const x0 = side ? FL - 16.5 : 0, xg = side ? FL - 5.5 : 0, xs = side ? FL - 11 : 11;
    rect(x0, cy - 20.16, 16.5, 40.32); rect(xg, cy - 9.16, 5.5, 18.32); dot(xs, cy);
    const a = Math.acos(5.5 / 9.15); g.beginPath();
    if (side) g.arc(...M(xs, cy), 9.15 * ppm, Math.PI - a, Math.PI + a); else g.arc(...M(xs, cy), 9.15 * ppm, -a, a);
    g.stroke();
  }
  for (const [x, y, s, e] of [[0, 0, 0, 0.5], [FL, 0, 0.5, 1], [FL, FWm, 1, 1.5], [0, FWm, 1.5, 2]]) { g.beginPath(); g.arc(...M(x, y), 1 * ppm, s * Math.PI, e * Math.PI); g.stroke(); }
  // technical areas (dashed) on the north touchline
  g.setLineDash([0.5 * ppm, 0.5 * ppm]); g.lineWidth = 0.1 * ppm;
  for (const s of [-1, 1]) { const x = FL / 2 + s * 13; g.strokeRect(...M(x - 6, -3), 12 * ppm, 2 * ppm); }
  g.setLineDash([]);
  return tex(c, { repeat: false, aniso: 16 });
});

/** LED ad strip. kind 'board' (pitch boards, 1 m) or 'fascia' (tier LED band). u repeats every 48 m (board) / 60 m (fascia). */
export const ledTexture = (kind = 'board', club = '#b8423f') => once('led-' + kind + club, () => {
  const W = 2048, H = kind === 'board' ? 64 : 96; const [c, g] = cv(W, H);
  const ads = kind === 'board'
    ? [['AUTOHAUS BRINKMANN', '#0d47a1', '#fff'], ['OPAS THERMOSKANNE', club, '#ffe082'], ['BRATWURST KÖNIG', '#212121', '#ff9800'], ['STADION-TYCOON', '#f4f3ef', club], ['BAUER LÜDTKE', '#1b5e20', '#fff'], ['LINIE 12', '#ffca28', '#212121']]
    : [['MATCHDAY', club, '#fff'], ['★ 1. FC IDLE ★', '#15171c', '#fff'], ['DIE WAND', club, '#ffe082'], ['AUTOHAUS BRINKMANN', '#0d47a1', '#fff']];
  const pw = W / ads.length;
  ads.forEach(([t, bg, fg], i) => {
    g.fillStyle = bg; g.fillRect(i * pw, 0, pw, H);
    g.fillStyle = fg; g.font = `900 ${H * 0.56}px "Arial Black", "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t, i * pw + pw / 2, H / 2 + 2, pw * 0.9);
  });
  g.fillStyle = 'rgba(0,0,0,0.16)'; for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1); for (let x = 0; x < W; x += 3) g.fillRect(x, 0, 1, H);
  const t = tex(c); t.wrapT = THREE.ClampToEdgeWrapping; return t;
});

export const netTexture = () => once('net', () => {
  const S = 256; const [c, g] = cv(S, S); g.clearRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 2.5;
  for (let i = 0; i <= S; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke(); }
  return tex(c);
});
/** Leaf clutter for crowns (uv = sphere param, repeats ~2 m): dark gaps + lit leaf clusters → no smooth plastic look. */
export const leafTexture = () => once('leaf', () => {
  reseed(33); const S = 256; const [c, g] = cv(S, S);
  g.fillStyle = '#c9d2b8'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) { const x = rnd() * S, y = rnd() * S, r = 2 + rnd() * 5, l = rnd(); g.fillStyle = l < 0.35 ? `rgba(40,55,30,${0.35 + rnd() * 0.3})` : `rgba(255,255,235,${0.15 + rnd() * 0.3})`; g.beginPath(); g.ellipse(x, y, r, r * 0.6, rnd() * 3, 0, 7); g.fill(); }
  return tex(c);
});
export const smokeTexture = () => once('smoke', () => {
  reseed(31); const S = 128; const [c, g] = cv(S, S);
  for (let i = 0; i < 14; i++) { const x = S / 2 + (rnd() - 0.5) * S * 0.35, y = S / 2 + (rnd() - 0.5) * S * 0.35, r = S * (0.18 + rnd() * 0.18); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(245,245,245,0.38)'); gr.addColorStop(1, 'rgba(245,245,245,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
  return tex(c, { repeat: false });
});
export const glowTexture = () => once('glow', () => {
  const S = 128; const [c, g] = cv(S, S); const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,225,170,1)'); gr.addColorStop(0.3, 'rgba(255,205,140,0.45)'); gr.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S); return tex(c, { repeat: false });
});
/** Fence / mesh panel (alpha) for site fences, turnstile cages, wire mesh. */
export const meshTexture = () => once('mesh', () => {
  // vertical bar railing (12 cm pitch at 1.2 m/texture) with top/bottom rails: reads as a modern stadium fence, no moiré
  const S = 128; const [c, g] = cv(S, S); g.clearRect(0, 0, S, S); g.fillStyle = 'rgba(255,255,255,1)';
  for (let x = 0; x < S; x += 12.8) g.fillRect(x, 0, 2, S);
  g.fillRect(0, 0, S, 4); g.fillRect(0, S / 2 - 2, S, 3);
  return tex(c);
});

// ------------------------------------------------------------------ sign atlas
// Cells are allocated on a 2048 × 2048 sheet; ATLAS[name] = [u0, v0, u1, v1] (v up, three.js convention).
export const ATLAS = {};
const AW = 2048, AH = 2048;
let _atlas = null;
export function signAtlas(club = '#b8423f') {
  if (_atlas) return _atlas;
  const [c, g] = cv(AW, AH), [ce, ge] = cv(AW, AH);
  g.fillStyle = '#808080'; g.fillRect(0, 0, AW, AH); ge.fillStyle = '#000'; ge.fillRect(0, 0, AW, AH);
  let x = 0, y = 0, rowH = 0;
  const cell = (name, w, h, draw) => {
    if (x + w > AW) { x = 0; y += rowH; rowH = 0; }
    g.save(); ge.save(); g.translate(x, y); ge.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); ge.beginPath(); ge.rect(0, 0, w, h); ge.clip();
    draw(g, ge, w, h); g.restore(); ge.restore();
    ATLAS[name] = [(x + 1) / AW, 1 - (y + h - 1) / AH, (x + w - 1) / AW, 1 - (y + 1) / AH];
    x += w; rowH = Math.max(rowH, h);
  };
  const font = (px, w = 900) => `${w} ${px}px "Helvetica Neue", "Arial Black", Arial, sans-serif`;
  // lit fascia sign: text on a box, emissive letters
  const sign = (name, text, bg, fg, { w = 512, h = 96, glow = true, sub } = {}) => cell(name, w, h, (g, ge) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = font(h * (sub ? 0.46 : 0.58)); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h * (sub ? 0.4 : 0.54), w * 0.9);
    if (sub) { g.font = font(h * 0.22, 700); g.fillText(sub, w / 2, h * 0.8, w * 0.9); }
    if (glow) { ge.fillStyle = fg; ge.font = g.font = font(h * (sub ? 0.46 : 0.58)); ge.textAlign = 'center'; ge.textBaseline = 'middle'; ge.fillText(text, w / 2, h * (sub ? 0.4 : 0.54), w * 0.9); ge.fillStyle = 'rgba(255,255,255,0.10)'; ge.fillRect(0, 0, w, h); }
  });
  sign('fanshop', 'FANSHOP', club, '#ffffff', { sub: '1. FC IDLE · OFFIZIELL' });
  sign('megastore', 'MEGASTORE', '#15171c', '#ffffff', { w: 768, sub: '1. FC IDLE · 3 ETAGEN' });
  sign('vereinsheim', 'Vereinsheim', '#2d4a35', '#f3e7c8', { sub: 'seit 1923 · Tresen · Pokale' });
  sign('bratwurst', 'BRATWURST', '#f4efe3', club, {});
  sign('currywurst', 'CURRYWURST', '#d9853a', '#ffffff', {});
  sign('bier', 'BIER', '#1f5d3a', '#ffe082', { w: 256 });
  sign('kaffee', 'KAFFEE', '#5a3a28', '#f3e7c8', { w: 256 });
  sign('brezel', 'BREZELN', '#8a5a2b', '#ffffff', { w: 256 });
  sign('eis', 'EIS', '#f3b6c8', '#3b2a4a', { w: 256 });
  sign('craftbeer', 'CRAFT BEER', '#2a2a2a', '#e2b22e', { sub: 'ABSEITSFALLE IPA' });
  sign('foodhall', 'FOOD HALL', '#2f3552', '#ffffff', { w: 768, sub: 'GOURMET · STREETFOOD · BAR' });
  sign('gastromeile', 'GASTROMEILE', '#15171c', '#ffcf70', { w: 768 });
  sign('biergarten', 'BIERGARTEN', '#2d4a35', '#ffe8a8', {});
  sign('wc', 'WC', '#1f5fa8', '#ffffff', { w: 192 });
  sign('wcgold', 'WC', '#1a1a1a', '#e2c26a', { w: 192 });
  sign('kasse', 'KASSE', '#1f3a5f', '#ffffff', { w: 256 });
  sign('eingang', 'EINGANG', '#15171c', '#ffffff', { w: 384 });
  sign('tv', 'TV · LIVE', club, '#ffffff', { w: 384 });
  sign('museum', 'VEREINSMUSEUM', '#5a3a28', '#f3e7c8', { w: 768 });
  sign('hotel', 'HOTEL', '#15171c', '#ffffff', { w: 384 });
  sign('parkhaus', 'P', '#1f5fa8', '#ffffff', { w: 128, h: 128 });
  sign('tram', 'Stadion', '#f4f3ef', '#15171c', { w: 384, sub: 'Linie 12 · Tram' });
  sign('sbahn', 'S  Stadion', '#2e7d32', '#ffffff', { w: 768 });
  sign('ice', 'Stadion-Bahnhof', '#f4f3ef', '#c62828', { w: 768, sub: 'ICE · IC · RE' });
  sign('monorail', 'MONORAIL', '#15171c', '#7fd3ff', { w: 512 });
  sign('studio', 'STUDIO', '#15171c', '#ff5252', { w: 384 });
  sign('press', 'PRESSE', '#15171c', '#ffffff', { w: 384 });
  // 250k arc (endgame.js)
  sign('hyperloop', 'HYPERLOOP', '#0d1418', '#7fe8ff', { w: 768, sub: 'STADION · 1.000 KM/H · GLEIS 1' });
  sign('airport', 'FLUGHAFEN-EXPRESS', '#1f3a6e', '#ffffff', { w: 768, sub: 'TERMINAL 1 · 2 · ALLE 4 MIN' });
  sign('terminal', 'FAN-TERMINAL', '#15171c', '#ffffff', { w: 768, sub: 'CHECK-IN · GATES A–F · 1. FC IDLE' });
  sign('markthalle', 'FAN-MARKTHALLE', '#5a3a28', '#f3e7c8', { w: 768, sub: '40 STÄNDE · OPAS ERBSENSUPPE' });
  sign('aufzug', 'EXPRESS-LIFT', '#15171c', '#ffffff', { w: 512, sub: 'WOLKENRANG · STRATOSPHÄRE' });
  sign('opa', 'OPAS THERMOSKANNE', '#3a2a12', '#f2d27a', { w: 768, sub: 'FÜR OPA HEINZ · DER KAFFEE WAR IMMER HEISS' });
  // pictogram signs
  const picto = (name, bg, draw, s = 128) => cell(name, s, s, (g, ge) => { g.fillStyle = bg; g.fillRect(0, 0, s, s); draw(g, s); ge.fillStyle = 'rgba(255,255,255,0.6)'; ge.fillRect(0, 0, s, s); });
  picto('redcross', '#ffffff', (g, s) => { g.fillStyle = '#d32f2f'; g.fillRect(s * 0.38, s * 0.16, s * 0.24, s * 0.68); g.fillRect(s * 0.16, s * 0.38, s * 0.68, s * 0.24); });
  picto('bus', '#ffd23f', (g, s) => { g.fillStyle = '#1b5e20'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.44, 0, 7); g.fill(); g.fillStyle = '#ffd23f'; g.font = font(s * 0.6); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', s / 2, s * 0.54); });
  picto('tramH', '#ffd23f', (g, s) => { g.fillStyle = '#1b5e20'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.44, 0, 7); g.fill(); g.fillStyle = '#ffd23f'; g.font = font(s * 0.6); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', s / 2, s * 0.54); });
  picto('sLogo', '#2e7d32', (g, s) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.42, 0, 7); g.fill(); g.fillStyle = '#2e7d32'; g.font = font(s * 0.62); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('S', s / 2, s * 0.54); });
  picto('db', '#ffffff', (g, s) => { g.strokeStyle = '#c62828'; g.lineWidth = s * 0.08; g.strokeRect(s * 0.12, s * 0.22, s * 0.76, s * 0.56); g.fillStyle = '#c62828'; g.font = font(s * 0.4); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DB', s / 2, s * 0.52); });
  picto('crest', club, (g, s) => { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(s * 0.2, s * 0.14); g.lineTo(s * 0.8, s * 0.14); g.lineTo(s * 0.8, s * 0.5); g.quadraticCurveTo(s * 0.8, s * 0.8, s * 0.5, s * 0.9); g.quadraticCurveTo(s * 0.2, s * 0.8, s * 0.2, s * 0.5); g.closePath(); g.fill(); g.fillStyle = club; g.font = font(s * 0.22); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FCI', s / 2, s * 0.45); g.beginPath(); g.arc(s / 2, s * 0.7, s * 0.07, 0, 7); g.fill(); }, 256);
  picto('heli', '#3a3f46', (g, s) => { g.strokeStyle = '#f4f3ef'; g.lineWidth = s * 0.05; g.beginPath(); g.arc(s / 2, s / 2, s * 0.42, 0, 7); g.stroke(); g.fillStyle = '#f4f3ef'; g.font = font(s * 0.56); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', s / 2, s * 0.54); }, 256);
  // screens
  cell('videowall', 512, 288, (g, ge, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#5aa04a'); gr.addColorStop(1, '#3a7a30'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { g.fillStyle = i & 1 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'; g.fillRect(i * w / 8, 0, w / 8, h); }
    g.fillStyle = '#f4f4f4'; g.fillRect(w * 0.62, h * 0.18, w * 0.04, h * 0.5); g.fillRect(w * 0.62, h * 0.18, w * 0.3, h * 0.03);
    const pl = (px, py, col) => { g.fillStyle = col; g.fillRect(px, py, w * 0.03, h * 0.16); g.fillStyle = '#e3b994'; g.beginPath(); g.arc(px + w * 0.015, py - h * 0.03, w * 0.016, 0, 7); g.fill(); };
    pl(w * 0.3, h * 0.5, '#d8473f'); pl(w * 0.4, h * 0.56, '#d8473f'); pl(w * 0.52, h * 0.44, '#3f86c8'); pl(w * 0.7, h * 0.4, '#e2b22e');
    g.fillStyle = '#fff'; g.beginPath(); g.arc(w * 0.47, h * 0.6, w * 0.012, 0, 7); g.fill();
    g.fillStyle = 'rgba(15,17,22,0.85)'; g.fillRect(w * 0.03, h * 0.05, w * 0.4, h * 0.14);
    g.fillStyle = '#fff'; g.font = font(h * 0.09, 800); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('FCI  2 : 1  GÄS   67\'', w * 0.05, h * 0.12);
    g.fillStyle = 'rgba(0,0,0,0.22)'; for (let yy = 0; yy < h; yy += 3) g.fillRect(0, yy, w, 1);
    ge.drawImage(g.canvas, -0, 0); // placeholder, replaced below
  });
  cell('scoreboard', 384, 128, (g, ge, w, h) => {
    g.fillStyle = '#111316'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffb300'; g.font = font(h * 0.3, 800); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('HEIM   2 : 1   GAST', w / 2, h * 0.36, w * 0.92);
    g.fillStyle = '#e0e0e0'; g.font = font(h * 0.2, 700); g.fillText('67:12', w / 2, h * 0.75);
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (let yy = 0; yy < h; yy += 3) g.fillRect(0, yy, w, 1);
  });
  cell('klapptafel', 256, 128, (g, ge, w, h) => {
    g.fillStyle = '#1f3d2a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f4f3ef'; g.font = font(h * 0.18, 800); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('HEIM          GAST', w / 2, h * 0.2);
    for (const [px, n] of [[0.22, '2'], [0.78, '1']]) { g.fillStyle = '#f4f3ef'; g.fillRect(w * px - w * 0.11, h * 0.36, w * 0.22, h * 0.54); g.fillStyle = '#15171c'; g.font = font(h * 0.46); g.fillText(n, w * px, h * 0.65); }
    g.fillStyle = 'rgba(255,255,255,0.08)'; for (let yy = 0; yy < h; yy += 8) g.fillRect(0, yy, w, 1);
  });
  // menu boards / posters / window displays
  cell('menu', 256, 128, (g, ge, w, h) => {
    g.fillStyle = '#22262c'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f3ef'; g.font = font(h * 0.13, 700); g.textAlign = 'left'; g.textBaseline = 'top';
    ['Bratwurst ........ 4,50', 'Currywurst ...... 5,00', 'Pommes ........... 3,50', 'Bier 0,5 .......... 4,50', 'Cola .................. 3,00'].forEach((t, i) => g.fillText(t, w * 0.06, h * (0.08 + i * 0.18)));
    ge.fillStyle = '#555'; ge.fillRect(0, 0, w, h);
  });
  cell('shopwindow', 512, 256, (g, ge, w, h) => {
    g.fillStyle = '#dfe6ea'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { const x = w * (0.08 + i * 0.15); g.fillStyle = i % 3 === 1 ? '#f4f3ef' : club; g.beginPath(); g.moveTo(x, h * 0.3); g.lineTo(x + w * 0.1, h * 0.3); g.lineTo(x + w * 0.12, h * 0.42); g.lineTo(x + w * 0.09, h * 0.44); g.lineTo(x + w * 0.09, h * 0.8); g.lineTo(x + w * 0.01, h * 0.8); g.lineTo(x + w * 0.01, h * 0.44); g.lineTo(x - w * 0.02, h * 0.42); g.closePath(); g.fill(); }
    g.fillStyle = '#9aa3ab'; g.fillRect(0, h * 0.86, w, h * 0.14);
    for (let i = 0; i < 9; i++) { g.fillStyle = [club, '#f4f3ef', '#2f3552'][i % 3]; g.fillRect(w * (0.05 + i * 0.1), h * 0.88, w * 0.06, h * 0.06); }
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.moveTo(w * 0.1, 0); g.lineTo(w * 0.3, 0); g.lineTo(w * 0.1, h); g.lineTo(0, h); g.fill();
    ge.fillStyle = '#ffe9c4'; ge.fillRect(0, 0, w, h);
  });
  cell('poster', 128, 192, (g, ge, w, h) => { g.fillStyle = club; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = font(w * 0.22); g.textAlign = 'center'; g.fillText('HEIM', w / 2, h * 0.3); g.fillText('SPIEL', w / 2, h * 0.48); g.font = font(w * 0.13, 700); g.fillText('SA 15:30', w / 2, h * 0.75); ge.fillStyle = '#222'; ge.fillRect(0, 0, w, h); });
  cell('timetable', 128, 192, (g, ge, w, h) => { g.fillStyle = '#f4f3ef'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b5e20'; g.fillRect(0, 0, w, h * 0.16); g.fillStyle = '#333'; for (let i = 0; i < 10; i++) g.fillRect(w * 0.1, h * (0.24 + i * 0.07), w * (0.4 + (i % 3) * 0.15), h * 0.025); ge.fillStyle = '#666'; ge.fillRect(0, 0, w, h); });
  cell('departure', 384, 96, (g, ge, w, h) => { g.fillStyle = '#0b1a3a'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f3ef'; g.font = font(h * 0.24, 700); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('ICE 1923  Hamburg Hbf   18:42', w * 0.04, h * 0.3, w * 0.92); g.fillText('S 12        Innenstadt     18:45', w * 0.04, h * 0.7, w * 0.92); ge.fillStyle = '#cfd8ff'; ge.font = g.font; ge.textAlign = 'left'; ge.textBaseline = 'middle'; ge.fillText('ICE 1923  Hamburg Hbf   18:42', w * 0.04, h * 0.3, w * 0.92); ge.fillText('S 12        Innenstadt     18:45', w * 0.04, h * 0.7, w * 0.92); });
  cell('trophies', 256, 128, (g, ge, w, h) => { g.fillStyle = '#3a2a1e'; g.fillRect(0, 0, w, h); g.fillStyle = '#5a4030'; for (let i = 0; i < 3; i++) g.fillRect(0, h * (0.3 + i * 0.3), w, h * 0.04); for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#e2c26a' : '#cfd4da'; g.fillRect(w * (0.06 + i * 0.1), h * (0.12 + (i % 3) * 0.3), w * 0.05, h * 0.16); } ge.fillStyle = '#ffcf8a'; ge.fillRect(0, 0, w, h); });
  cell('pool', 256, 256, (g, ge, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#5ec8e0'); gr.addColorStop(1, '#2f9fc4'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; for (let i = 0; i < 30; i++) { g.beginPath(); const x = (i * 37) % w, y = (i * 61) % h; g.moveTo(x, y); g.bezierCurveTo(x + 10, y - 6, x + 20, y + 6, x + 30, y); g.stroke(); } ge.fillStyle = '#2a8fc0'; ge.fillRect(0, 0, w, h); });
  cell('stripes', 256, 64, (g, ge, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i & 1 ? '#f4f3ef' : club; g.fillRect(i * w / 8, 0, w / 8, h); } });
  cell('white', 32, 32, (g, ge, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); ge.fillStyle = '#ffffff'; ge.fillRect(0, 0, w, h); });
  cell('dark', 32, 32, (g, ge, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); });
  cell('window', 128, 128, (g, ge, w, h) => { g.fillStyle = '#56707f'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(w * 0.08, h * 0.08, w * 0.3, h * 0.84); g.fillStyle = '#e8e4dc'; g.fillRect(0, h * 0.47, w, h * 0.06); g.fillRect(w * 0.47, 0, w * 0.06, h); ge.fillStyle = '#ffcf8a'; ge.fillRect(0, 0, w, h); ge.fillStyle = '#000'; ge.fillRect(0, h * 0.47, w, h * 0.06); ge.fillRect(w * 0.47, 0, w * 0.06, h); });
  // videowall: emissive = the image itself
  const r = ATLAS.videowall, px = (u) => u * AW, py = (v) => (1 - v) * AH;
  ge.drawImage(c, px(r[0]), py(r[3]), px(r[2]) - px(r[0]), py(r[1]) - py(r[3]), px(r[0]), py(r[3]), px(r[2]) - px(r[0]), py(r[1]) - py(r[3]));
  const s = ATLAS.scoreboard; ge.drawImage(c, px(s[0]), py(s[3]), px(s[2]) - px(s[0]), py(s[1]) - py(s[3]), px(s[0]), py(s[3]), px(s[2]) - px(s[0]), py(s[1]) - py(s[3]));
  const map = tex(c, { repeat: false }), emissive = tex(ce, { repeat: false });
  map.flipY = true; emissive.flipY = true;
  _atlas = { map, emissive };
  return _atlas;
}
