// Materials, sun and lighting for the realistic piece art (Owner: DESIGN).
//  • Noise textures (generated once, tiny, cached as CanvasPatterns): fine grain, blotches, grass blades, asphalt speckle.
//    texFill(ctx, kind, alpha) overlays the current path with a texture whose texels stay ~1 device px at any chunk scale.
//  • One sun for everything: SUN.view = horizontal shadow direction in VIEW space (screen-consistent for every view rotation),
//    SUN.len = shadow length per height unit (elevation ≈ 50°). Face shading in index.js follows the same sun.
//  • Match clock → light phase: kick-off slots 15:30 / 18:30 / 20:30 (by match number), a match covers ~1.9 h of daylight;
//    pauses run to the next slot. lightNow() → {hour, dusk 0..1, night 0..1, key 'day'|'night'}. ?light=day|dusk|night forces it.
//  • drawLighting(): half-res multiply light map (dusk warmth / night blue) with additive floodlight pools on the pitch,
//    mast heads and warm spill at kiosks/buildings. Zero cost by day.
const TAU = Math.PI * 2;
const hasDOM = typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined';
function mkCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
// deterministic PRNG
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

// ── Textures ──────────────────────────────────────────────────────────────
const TEX = {};
function makeTex(kind) {
  const N = kind === 'blotch' ? 256 : 128, c = mkCanvas(N, N), g = c.getContext('2d'), r = rng(kind.length * 7919 + N);
  if (kind === 'grain') { // fine ± noise
    const img = g.createImageData(N, N), d = img.data;
    for (let i = 0; i < N * N; i++) { const v = r(); const lite = v > 0.5; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = lite ? 255 : 0; d[i * 4 + 3] = Math.round(Math.abs(v - 0.5) * 2 * 95); }
    g.putImageData(img, 0, 0);
  } else if (kind === 'speckle') { // asphalt / gravel: sparse light + dark stones
    for (let i = 0; i < N * N * 0.09; i++) { const x = r() * N, y = r() * N, s = 0.6 + r() * 1.3; g.fillStyle = r() > 0.55 ? `rgba(255,255,255,${0.25 + r() * 0.35})` : `rgba(0,0,0,${0.2 + r() * 0.3})`; g.fillRect(x, y, s, s * 0.8); }
  } else if (kind === 'blades') { // grass: short strokes, mostly darker, some sunlit
    g.lineCap = 'round';
    for (let i = 0; i < N * N * 0.05; i++) {
      const x = r() * N, y = r() * N, l = 1.2 + r() * 2.6, a = -Math.PI / 2 + (r() - 0.5) * 0.9, lit = r() > 0.62;
      g.strokeStyle = lit ? `rgba(255,255,210,${0.16 + r() * 0.2})` : `rgba(0,30,0,${0.16 + r() * 0.22})`; g.lineWidth = 0.6 + r() * 0.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  } else if (kind === 'blotch') { // low-frequency value noise (dark/light), tileable
    const G = 8, v = []; for (let j = 0; j < G; j++) { v.push([]); for (let i = 0; i < G; i++) v[j].push(r()); }
    const img = g.createImageData(N, N), d = img.data, sm = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * G, fy = y / N * G, i0 = Math.floor(fx), j0 = Math.floor(fy), tx = sm(fx - i0), ty = sm(fy - j0);
      const a = v[j0 % G][i0 % G], b = v[j0 % G][(i0 + 1) % G], cc = v[(j0 + 1) % G][i0 % G], dd = v[(j0 + 1) % G][(i0 + 1) % G];
      const n = (a + (b - a) * tx) * (1 - ty) + (cc + (dd - cc) * tx) * ty, k = (y * N + x) * 4, lite = n > 0.5;
      d[k] = d[k + 1] = d[k + 2] = lite ? 255 : 0; d[k + 3] = Math.round(Math.min(1, Math.abs(n - 0.5) * 2.4) * 120);
    }
    g.putImageData(img, 0, 0);
  } else if (kind === 'stripes') { // concrete formwork / steel cladding: faint horizontal lines
    for (let y = 0; y < N; y += 4) { g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.08})`; g.fillRect(0, y, N, 1); }
  }
  return c;
}
const patCache = new Map();
/** Overlay the current path with texture `kind` at `alpha` (multiplies with ctx.globalAlpha). ox/oy anchor it in world px. */
export function texFill(ctx, kind, alpha, ox = 0, oy = 0) {
  if (!hasDOM || alpha <= 0) return;
  let pc = patCache.get(ctx); if (!pc) { pc = {}; patCache.set(ctx, pc); }
  let p = pc[kind];
  if (!p) { const src = TEX[kind] || (TEX[kind] = makeTex(kind)); p = pc[kind] = ctx.createPattern(src, 'repeat'); if (!p) return; }
  if (p.setTransform && typeof DOMMatrix !== 'undefined') {
    // blotch: world-anchored (4 world px per texel → repeats every 16 tiles, size independent of zoom);
    // fine textures: ~1.4 device px per texel at any chunk scale
    if (kind === 'blotch') p.setTransform(new DOMMatrix([4, 0, 0, 4, -ox, -oy]));
    else { const m = ctx.getTransform(), k = Math.max(0.25, Math.hypot(m.a, m.b)) / 1.4; p.setTransform(new DOMMatrix([1 / k, 0, 0, 1 / k, -ox, -oy])); }
  }
  const a = ctx.globalAlpha; ctx.globalAlpha = a * alpha; ctx.fillStyle = p; ctx.fill(); ctx.globalAlpha = a;
}

// ── Colour helpers ────────────────────────────────────────────────────────
const rgbCache = new Map();
export function rgbOf(c) {
  let v = rgbCache.get(c); if (v) return v;
  if (c[0] === '#') { let h = c.slice(1); if (h.length === 3) h = h.replace(/./g, (m) => m + m); const n = parseInt(h.slice(0, 6), 16); v = [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  else { const m = c.match(/[\d.]+/g) || [0, 0, 0]; v = [+m[0], +m[1], +m[2]]; }
  rgbCache.set(c, v); return v;
}
const mixCache = new Map();
/** Mix colour a towards b by t (0..1). */
export function mix(a, b, t) {
  const key = a + b + t; let v = mixCache.get(key); if (v) return v;
  const A = rgbOf(a), B = rgbOf(b), m = (i) => Math.round(A[i] + (B[i] - A[i]) * t);
  v = `rgb(${m(0)},${m(1)},${m(2)})`; if (mixCache.size > 6000) mixCache.clear(); mixCache.set(key, v); return v;
}
/** Desaturate + darken a UI colour into a believable material tone (seats, cladding). */
export function muted(c, desat = 0.28, dark = 0.12) {
  const [r, g, b] = rgbOf(c), l = 0.3 * r + 0.59 * g + 0.11 * b, f = (v) => Math.round((v + (l - v) * desat) * (1 - dark));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// ── Sun ───────────────────────────────────────────────────────────────────
// Sun from screen upper-left. Shadows fall to the right, slightly down. View-space horizontal shadow direction (unit) and
// length per height unit (cot of the elevation ≈ 50°).
export const SUN = { view: [0.8, -0.6], len: 0.82 };
/** World-space shadow offset per unit height for the current view rotation. */
export function sunWorld(iso) {
  const r = (iso && iso.rot) || 0, [a, b] = SUN.view, L = SUN.len;
  // view → world direction (inverse of iso rotXY for directions)
  switch (r & 3) { case 1: return [b * L, -a * L]; case 2: return [-a * L, -b * L]; case 3: return [-b * L, a * L]; default: return [a * L, b * L]; }
}

// ── Match clock → light ───────────────────────────────────────────────────
const SLOTS = [15.5, 18.5, 20.5], SPAN = 1.9, PLAY = 22, PAUSE = 8;
let forced = null;
try { const q = typeof location !== 'undefined' && new URLSearchParams(location.search).get('light'); if (q) forced = q; } catch {}
export function setLight(p) { forced = p || null; }
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function clockOf(state) {
  const m = state && state.match; if (!m) return SLOTS[0];
  const no = m.no || 0;
  // m.no = matches finished so far: the running match (and the next one in a pause) uses slot m.no % 3
  if (m.phase === 'play') { const k = 1 - Math.max(0, Math.min(1, (m.left || 0) / (m.dur || PLAY))); return SLOTS[no % 3] + k * SPAN; }
  const prevEnd = no > 0 ? SLOTS[(no - 1) % 3] + SPAN : 13.5;
  let to = SLOTS[no % 3]; if (to < prevEnd - 0.01) to += 24;
  const k = 1 - Math.max(0, Math.min(1, (m.left || 0) / (m.pauseDur || PAUSE)));
  return (prevEnd + (to - prevEnd) * k) % 24;
}
export function lightOf(hour) {
  const night = Math.max(smooth(19.4, 20.7, hour), 1 - smooth(5.2, 6.8, hour));
  const dusk = Math.max(0, smooth(17.0, 18.6, hour) * (1 - smooth(19.6, 20.9, hour))) * (1 - night * 0.6);
  return { hour, dusk, night, key: night > 0.5 ? 'night' : 'day' };
}
const FORCED = { day: 13, dusk: 18.9, night: 21.5 };
export function lightNow(state) { return lightOf(forced && FORCED[forced] != null ? FORCED[forced] : clockOf(state)); }
let LIGHT = lightOf(13);
export const light = () => LIGHT;
/** Called by the renderer every frame; returns the static-layer key (chunks re-bake when it changes). */
export function lightFrame(state) { LIGHT = lightNow(state); return LIGHT.key; }

// ── Lighting pass ─────────────────────────────────────────────────────────
let lm = null, lmCtx = null;
const NIGHT = [52, 66, 112], DUSK = [255, 196, 150];
/**
 * o = {state, iso, items:[{r}], keyOf(def) → art key, k (zoom·dpr), ex, ey (device = world·k + e), w, h (device px)}
 * Draws onto ctx in device space. Floodlights light the pitch and their surroundings at dusk/night.
 */
export function drawLighting(ctx, o) {
  const L = LIGHT, n = L.night, d = L.dusk;
  if (n < 0.02 && d < 0.02) return;
  const W = Math.max(1, Math.ceil(o.w / 2)), H = Math.max(1, Math.ceil(o.h / 2));
  if (!lm || lm.width !== W || lm.height !== H) { lm = mkCanvas(W, H); lmCtx = lm.getContext('2d'); }
  const g = lmCtx, mixc = (i) => Math.round(255 + (DUSK[i] - 255) * d * (1 - n) + (NIGHT[i] - 255) * n);
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over';
  g.fillStyle = `rgb(${mixc(0)},${mixc(1)},${mixc(2)})`; g.fillRect(0, 0, W, H);
  const k = o.k / 2, ex = o.ex / 2, ey = o.ey / 2, iso = o.iso;
  g.setTransform(k, 0, 0, k, ex, ey);
  const masts = lightsOf(o), lit = Math.min(1, n * 1.1 + d * 0.25);
  g.globalCompositeOperation = 'lighter';
  // floodlit pitch (+ spill onto the lower stands)
  const pt = o.state && o.state.world && o.state.world.pitch;
  if (pt && masts.flood && lit > 0.02) {
    const s = Math.min(1, 0.45 + masts.flood * 0.14) * lit;
    for (const [grow, a] of [[2.6, 0.16], [1.3, 0.22], [0.2, 0.4]]) {
      const pts = [[pt.x - grow, pt.y - grow], [pt.x + pt.w + grow, pt.y - grow], [pt.x + pt.w + grow, pt.y + pt.h + grow], [pt.x - grow, pt.y + pt.h + grow]].map(([x, y]) => iso.toScreen(x, y, 0));
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < 4; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath();
      g.fillStyle = `rgba(255,246,222,${a * s})`; g.fill();
    }
  }
  // pools under masts + warm spill at buildings – only sources in view (+ their radius), small ones skipped when far out
  const vx0 = -ex / k, vy0 = -ey / k, vx1 = (W - ex) / k, vy1 = (H - ey) / k, scr = o.k / ((typeof devicePixelRatio !== 'undefined' && Math.min(2, devicePixelRatio)) || 1);
  let drawn = 0;
  for (const m of masts.list) {
    const [sx, sy] = iso.toScreen(m.x, m.y, 0), R = m.r * 32, a = m.a * (m.kind === 'mast' ? lit : Math.min(1, n * 1.2));
    if (a <= 0.01 || sx + R < vx0 || sx - R > vx1 || sy + R < vy0 || sy - R > vy1) continue;
    if (m.kind !== 'mast' && (scr < 0.32 || drawn > 160)) continue;
    drawn++;
    const gr = g.createRadialGradient(sx, sy, 0, sx, sy, R);
    gr.addColorStop(0, m.kind === 'mast' ? `rgba(255,248,226,${a})` : `rgba(255,214,150,${a})`); gr.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = gr; g.save(); g.translate(sx, sy); g.scale(1, 0.5); g.translate(-sx, -sy); g.beginPath(); g.arc(sx, sy, R, 0, TAU); g.fill(); g.restore();
  }
  // multiply the light map onto the frame
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(lm, 0, 0, W, H, 0, 0, W * 2, H * 2);
  // additive glare at the mast heads
  ctx.globalCompositeOperation = 'lighter'; ctx.setTransform(o.k, 0, 0, o.k, o.ex, o.ey);
  for (const m of masts.list) {
    if (m.kind !== 'mast' || lit < 0.05) continue;
    const [sx, sy] = iso.toScreen(m.x, m.y, m.z), R = 26 * m.size;
    if (sx + R < vx0 || sx - R > vx1 || sy + R < vy0 || sy - R > vy1) continue;
    const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    gr.addColorStop(0, `rgba(255,252,236,${0.85 * lit})`); gr.addColorStop(0.18, `rgba(255,246,214,${0.35 * lit})`); gr.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = gr; ctx.fillRect(sx - R, sy - R, R * 2, R * 2);
  }
  ctx.restore();
}
let lightCache = { items: null, rot: -1, val: null };
function lightsOf(o) {
  if (lightCache.items === o.items && lightCache.rot === o.iso.rot) return lightCache.val;
  const list = []; let flood = 0;
  for (const it of o.items || []) {
    const r = it.r, def = r.def || {}, key = o.keyOf ? o.keyOf(def) : '';
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    if (key === 'lamp') { list.push({ kind: 'warm', x: r.x + r.w / 2, y: r.y + r.h / 2, z: 0, r: 1.05, a: 0.34 }); continue; }
    if (key === 'floodlight') { const H = def.height || 7, big = H >= 12; flood += big ? 1 : 0.4; list.push({ kind: 'mast', x: cx, y: cy, z: r.z + H, r: big ? 6 : 3, a: big ? 0.3 : 0.24, size: big ? 1.4 : 0.8 }); }
    else if (/kiosk|toilet|fanshop|firstaid|hall|ticket|entrance|clubhouse|vip|hotel|turnstile|busstop|tram|train/.test(key)) list.push({ kind: 'warm', x: cx, y: cy + r.h / 2, z: 0, r: 1.1 + Math.min(2.4, (r.w + r.h) * 0.25), a: 0.22 });
    else if (key === 'stand' && (def.tags || []).includes('tier1')) list.push({ kind: 'warm', x: cx, y: cy, z: 0, r: 2.2, a: 0.1 });
  }
  lightCache = { items: o.items, rot: o.iso.rot, val: { list, flood } };
  return lightCache.val;
}
