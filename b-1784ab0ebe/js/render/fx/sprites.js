// Pre-rendered sprites (drawn once, blitted with drawImage – far cheaper than per-frame paths/gradients).
const mk = (w, h) => {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d')];
};

let coin = null;
export function coinSprite() {
  if (coin) return coin;
  const S = 48; const [c, g] = mk(S, S); const r = S / 2 - 2;
  g.translate(S / 2, S / 2);
  g.fillStyle = '#8a5a00'; g.beginPath(); g.arc(0, 2, r, 0, 7); g.fill();
  const gr = g.createLinearGradient(0, -r, 0, r); gr.addColorStop(0, '#fff3b0'); gr.addColorStop(0.45, '#ffd34d'); gr.addColorStop(1, '#e09a10');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.strokeStyle = 'rgba(138,90,0,.55)'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, 0, r * 0.72, 0, 7); g.stroke();
  g.fillStyle = '#9a6400'; g.font = `900 ${r * 1.05}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('€', 0, 1.5);
  g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.ellipse(-r * 0.35, -r * 0.45, r * 0.28, r * 0.14, -0.6, 0, 7); g.fill();
  coin = c; return c;
}

const glows = new Map();
export function glowSprite(color) {
  let s = glows.get(color); if (s) return s;
  const S = 32; const [c, g] = mk(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.18, color); gr.addColorStop(0.5, color + '55'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  glows.set(color, c); return c;
}

const stars = new Map();
export function starSprite(color) {
  let s = stars.get(color); if (s) return s;
  const S = 40; const [c, g] = mk(S, S); g.translate(S / 2, S / 2);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, S / 2); gr.addColorStop(0, color + 'aa'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.fillRect(-S / 2, -S / 2, S, S);
  g.fillStyle = '#fff'; g.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 - Math.PI / 2; const rr = i % 2 ? 3 : S / 2 - 2; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  g.closePath(); g.fill();
  stars.set(color, c); return c;
}

// Soft cloud puff (dust, steam, smoke, bulldoze poof). Normal blending, lumpy edge so it reads as a cloud.
const puffs = new Map();
export function puffSprite(color) {
  let s = puffs.get(color); if (s) return s;
  const S = 48; const [c, g] = mk(S, S);
  const blob = (x, y, r, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, color); gr.addColorStop(0.55, color); gr.addColorStop(1, color + '00'); g.globalAlpha = a; g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  blob(24, 26, 20, 0.9); blob(16, 22, 12, 0.8); blob(32, 20, 13, 0.8); blob(24, 16, 11, 0.7);
  puffs.set(color, c); return c;
}

// Thought bubble (RCT style): white rounded bubble + two trailing dots, dark text. Cached per text (small LRU).
const bubbles = new Map();
export function bubbleSprite(text) {
  let s = bubbles.get(text); if (s) { bubbles.delete(text); bubbles.set(text, s); return s; }
  const font = `800 13px "Avenir Next", "Nunito", system-ui, sans-serif`;
  const [m, mg] = mk(4, 4); mg.font = font; const tw = Math.ceil(mg.measureText(text).width);
  const w = Math.min(220, tw + 22), h = 40; const [c, g] = mk(w + 4, h + 4);
  g.translate(2, 2);
  g.fillStyle = 'rgba(20,30,40,.25)'; rr(g, 1, 3, w - 2, 26, 13); g.fill();
  g.fillStyle = '#ffffff'; rr(g, 0, 0, w - 2, 26, 13); g.fill();
  g.strokeStyle = 'rgba(40,50,60,.18)'; g.lineWidth = 1; g.stroke();
  g.beginPath(); g.arc(14, 31, 4, 0, 7); g.fill(); g.beginPath(); g.arc(8, 37, 2.4, 0, 7); g.fill();
  g.font = font; g.fillStyle = '#26323d'; g.textBaseline = 'middle'; g.textAlign = 'center';
  g.fillText(text, (w - 2) / 2, 13.5, w - 14);
  s = { canvas: c, w: w + 4, h: h + 4 }; bubbles.set(text, s);
  if (bubbles.size > 24) bubbles.delete(bubbles.keys().next().value);
  void m; return s;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// Tiny fan (fallback fan stream when ENGINE has no agent sim yet). 4 shirt colours.
const fans = new Map();
export function fanSprite(shirt) {
  let s = fans.get(shirt); if (s) return s;
  const [c, g] = mk(12, 20);
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(6, 18, 4, 1.6, 0, 0, 7); g.fill();
  g.fillStyle = '#2b3440'; g.fillRect(3.6, 12, 1.8, 5.5); g.fillRect(6.6, 12, 1.8, 5.5);
  g.fillStyle = shirt; g.beginPath(); g.moveTo(2.5, 6.5); g.lineTo(9.5, 6.5); g.lineTo(9, 13); g.lineTo(3, 13); g.closePath(); g.fill();
  g.fillStyle = '#f3cfaa'; g.beginPath(); g.arc(6, 4, 2.6, 0, 7); g.fill();
  fans.set(shirt, c); return c;
}

// Text sprite for number pops ("+1.234 €"): gold fill, dark under-shadow like the concept art.
export function textSprite(canvas, text, { size = 18, color = '#ffe27a', shadow = '#5a3a00' } = {}) {
  const font = `900 ${size}px "Avenir Next", "Nunito", system-ui, sans-serif`;
  let g = canvas.getContext('2d'); g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 10, h = Math.ceil(size * 1.5) + 4;
  if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(w, canvas.width); canvas.height = Math.max(h, canvas.height); g = canvas.getContext('2d'); }
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = Math.max(3, size / 5); g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(text, 5, h / 2 + 1);
  g.fillStyle = shadow; g.fillText(text, 5, h / 2 + 2);
  g.fillStyle = color; g.fillText(text, 5, h / 2);
  return { w, h };
}
