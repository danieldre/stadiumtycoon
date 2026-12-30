// Stadion-Tycoon – prozedurale Iso-Kunst für Teile, Kacheln und Fans (Owner: DESIGN).
// Stil: RCT-Nostalgie trifft sauberes Pastell. Licht von links oben, weiche Bodenschatten,
// helle Oberkanten, feine Kontur. Alles in Vektoren auf Canvas 2D, keine Bilder.
//
// API (siehe docs/DESIGN.md §9):
//   drawPiece(ctx, def, {rot, iso, t, state, lod, x, y, z, viewRot, variant, neighbors, alpha, night, seed})
//   drawTile(ctx, kind, {x, y, z, iso, lod, seed, edges, t})
//   drawFan(ctx, fan, {iso, t, lod})          fan: {x, y, z?, state, dir?, team?, id?, mood?, color?}
//   drawThought(ctx, sx, sy, {icon, text, mood})
//   drawGhost(ctx, def, {rot, iso, x, y, valid, t})
//   drawPlotBorder(ctx, {x, y, w, h}, {iso, kind: 'owned'|'forsale'|'hover', price, t})
//   pieceSprite(def, opts) → {canvas, ox, oy, w, h}  (gecacht; zeichne mit drawImage(c, sx - ox, sy - oy))
//   footprintOf(def, rot) → [w, h]   ·   DRAW_KEYS (Liste aller bekannten drawKeys)
// Koordinaten: Ohne x/y zeichnet drawPiece mit der Footprint-Ecke (minX, minY, z) im Ursprung des ctx.
// Mit x/y und iso wird selbst nach iso.toScreen(x, y, z) verschoben.
import localIso from './iso-local.js';
import theme from '../../theme.js';
import { texFill, mix, muted, SUN, light, lightFrame as lightFrameM, drawLighting as drawLightingM, setLight as setLightM } from './material.js';
export { setLight, lightNow, clockOf } from './material.js';

const A = theme.art, T = theme.tiles, TEAM = theme.team, CATS = theme.cats, GH = theme.ghost;
const TAU = Math.PI * 2;

// ── Farb-Helfer ────────────────────────────────────────────────────────────
const shadeCache = new Map();
export function shade(c, f) {
  if (!c || !f) return c;
  if (c[0] !== '#') { if (c.startsWith('rgb(')) { const m = c.match(/\d+/g); c = '#' + m.slice(0, 3).map((v) => (+v).toString(16).padStart(2, '0')).join(''); } else return c; }
  const key = c + f; const hit = shadeCache.get(key); if (hit) return hit;
  let h = c.slice(1); if (h.length === 3) h = h.replace(/./g, (m) => m + m);
  const n = parseInt(h.slice(0, 6), 16), p = Math.abs(f), T = f < 0 ? [14, 20, 38] : [255, 255, 252];
  const m = (v, i) => Math.round((T[i] - v) * p + v);
  const out = `rgb(${m(n >> 16 & 255, 0)},${m(n >> 8 & 255, 1)},${m(n & 255, 2)})`;
  shadeCache.set(key, out); return out;
}
// Für das Abdunkeln der Seiten leicht ins Blaue ziehen (Pastell-Schatten statt Grau)
// Sonne von links oben (material.js SUN): Oberseite hell, linke Fläche (+vy) im Streiflicht, rechte (+vx) im Schatten.
const sideL = (c) => shade(c, -0.1), sideR = (c) => shade(c, -0.3);
// Schattenebene aktiv (Renderer ruft shadowOf/drawShadows): dann keine eigenen Bodenschatten in den Teilen
let SHADOW_LAYER = false;
function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; }
function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];

function isoOf(o) { return o && o.iso && o.iso.TILE_W ? o.iso : localIso; }
function scr(iso, x, y, z) { const p = iso.toScreen(x, y, z || 0); return Array.isArray(p) ? { x: p[0], y: p[1] } : p; }
const ZH = (iso) => iso.Z_H || iso.TILE_H * 0.75;
// Ansichtsdrehung: ENGINE-iso trägt sie selbst (iso.rot); sonst opts.viewRot.
const viewRotOf = (iso, o) => (iso.rot != null ? iso.rot : (o.viewRot || 0)) & 3;
// Bildschirm-Ursprung (Ansichts-Minimalecke) eines Welt-Rechtecks
function originOf(iso, x, y, w, h, z) {
  if (iso.viewRect) { const v = iso.viewRect(x, y, w, h); return { x: (v.vx0 - v.vy0) * iso.TILE_W / 2, y: (v.vx0 + v.vy0) * iso.TILE_H / 2 - (z || 0) * ZH(iso) }; }
  return scr(iso, x, y, z);
}

// ── Pen: lokaler Display-List-Zeichner mit Rotation und Tiefensortierung ──────
// Lokales Teil-Koordinatensystem: x ∈ [0,W], y ∈ [0,D], „vorne“ = +y (rot 0 → zeigt nach links unten).
class Pen {
  constructor(ctx, iso, W, D, rot, lod) {
    this.ctx = ctx; this.W = W; this.D = D; this.r = ((rot % 4) + 4) % 4; this.lod = lod || 0;
    this.hw = iso.TILE_W / 2; this.hh = iso.TILE_H / 2; this.zh = ZH(iso); // 1 Höheneinheit = Z_H px
    this.ops = []; this.grp = null; this.seq = 0; this.detail = this.lod === 0; this.ox = 0; this.oy = 0;
    // Bildschirm-Zoom (Gerätepixel/Weltpixel ÷ DPR): Einzelsitze erst ab ~1,5×, darunter durchgehende Sitzbänder
    let z = 1; if (ctx && ctx.getTransform) { const m = ctx.getTransform(); z = Math.hypot(m.a, m.b) / Math.min(2, (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1); }
    this.zoom = z; this.closeUp = this.lod === 0 && z >= 2.2;
  }
  // lokal → Welt (innerhalb des gedrehten Footprints)
  w(lx, ly) {
    const { W, D } = this;
    switch (this.r) { case 1: return [D - ly, lx]; case 2: return [W - lx, D - ly]; case 3: return [ly, W - lx]; default: return [lx, ly]; }
  }
  // lokale Richtung → Welt-Richtung
  dir(dx, dy) { switch (this.r) { case 1: return [-dy, dx]; case 2: return [-dx, -dy]; case 3: return [dy, -dx]; default: return [dx, dy]; } }
  P(lx, ly, z) { const [x, y] = this.w(lx, ly); return [(x - y) * this.hw, (x + y) * this.hh - (z || 0) * this.zh]; }
  Pw(x, y, z) { return [(x - y) * this.hw, (x + y) * this.hh - (z || 0) * this.zh]; }
  push(depth, fn) {
    if (this.grp) { this.grp.list.push(fn); return; }
    this.ops.push({ d: depth, s: this.seq++, list: [fn] });
  }
  depthOf(lx, ly, z = 0) { const [x, y] = this.w(lx, ly); return x + y + z * 0.001; }
  group(lx, ly, fn, z = 0) {
    const g = { d: this.depthOf(lx, ly, z), s: this.seq++, list: [] };
    const prev = this.grp; this.grp = g; fn(); this.grp = prev;
    if (prev) prev.list.push(...g.list); else this.ops.push(g);
  }
  flush() {
    this.ops.sort((a, b) => a.d - b.d || a.s - b.s);
    const c = this.ctx;
    for (const g of this.ops) for (const f of g.list) f(c);
    this.ops = [];
  }
  // Achsparalleler Quader in lokalen Koordinaten. c = Farbe oder {top,left,right}; o = {hi, line, seam}
  box(lx, ly, w, d, z, h, c, o = {}) {
    const a = this.w(lx, ly), b = this.w(lx + w, ly + d);
    const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
    const top = typeof c === 'string' ? c : c.top;
    const L = typeof c === 'string' ? sideL(c) : (c.left || sideL(c.top));
    const R = typeof c === 'string' ? sideR(c) : (c.right || sideR(c.top));
    const z1 = z + h, P = (x, y, zz) => this.Pw(x, y, zz);
    const line = o.line === false ? null : (o.line || (this.detail ? A.outline : null));
    const hi = o.hi !== false && this.detail && h > 0.04;
    const ao = o.ao !== false && this.lod < 2 && h >= 0.35, tex = this.lod < 2 ? o.tex : null, texA = o.texA ?? 0.5, aoK = o.aoK ?? (z <= 0.001 ? 0.16 : 0.08);
    this.push((x0 + x1) / 2 + (y0 + y1) / 2 + z * 0.001, (ctx) => {
      const q = (pts, fill, grad) => {
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath();
        let f = fill;
        if (grad && typeof fill === 'string' && !fill.startsWith('rgba')) { // senkrechte Fläche: unten dunkler (Umgebungsverdeckung), oben etwas heller
          const b = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2], t = [(pts[2][0] + pts[3][0]) / 2, (pts[2][1] + pts[3][1]) / 2];
          const g = ctx.createLinearGradient(b[0], b[1], t[0], t[1]); g.addColorStop(0, shade(fill, -aoK)); g.addColorStop(Math.min(0.5, 0.3 / Math.max(0.35, h)), fill); g.addColorStop(1, shade(fill, 0.04)); f = g;
        }
        ctx.fillStyle = f; ctx.fill(); ctx.lineWidth = 0.6; ctx.strokeStyle = typeof f === 'string' ? f : fill; ctx.stroke();
        if (tex) texFill(ctx, tex, texA);
      };
      if (h > 0) {
        q([P(x1, y0, z), P(x1, y1, z), P(x1, y1, z1), P(x1, y0, z1)], R, ao);
        q([P(x0, y1, z), P(x1, y1, z), P(x1, y1, z1), P(x0, y1, z1)], L, ao);
      }
      q([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], top);
      if (hi) { // helle Oberkante (vorne links + vorne rechts)
        ctx.beginPath(); const p1 = P(x0, y1, z1), p2 = P(x1, y1, z1), p3 = P(x1, y0, z1);
        ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]);
        ctx.strokeStyle = A.hi; ctx.lineWidth = 1; ctx.stroke();
      }
      if (line) { // Silhouette
        ctx.beginPath();
        const s = h > 0 ? [P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z), P(x0, y1, z1)] : [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)];
        ctx.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]); ctx.closePath();
        ctx.strokeStyle = line; ctx.lineWidth = 0.8; ctx.stroke();
      }
    });
  }
  // Freies Polygon aus lokalen Punkten [lx,ly,z]
  poly(pts, fill, o = {}) {
    let dx = 0, dy = 0; for (const p of pts) { dx += p[0]; dy += p[1]; }
    const W = pts.map((p) => this.P(p[0], p[1], p[2]));
    this.push(this.depthOf(dx / pts.length, dy / pts.length, o.z || 0) + (o.bias || 0), (ctx) => {
      ctx.beginPath(); ctx.moveTo(W[0][0], W[0][1]); for (let i = 1; i < W.length; i++) ctx.lineTo(W[i][0], W[i][1]); if (!o.open) ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (o.stroke) { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.lw || 1; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; if (o.dash) ctx.setLineDash(o.dash); ctx.stroke(); if (o.dash) ctx.setLineDash([]); }
    });
  }
  // Dekor auf einer Seitenfläche eines lokalen Quaders: side 'front'(+y) | 'back'(−y) | 'right'(+x) | 'left'(−x)
  // u0..u1 entlang der Fläche (lokal), z0..z1 Höhe. Nur sichtbare Welt-Flächen werden gezeichnet.
  face(bx, by, bw, bd, side, u0, u1, z0, z1, fill, o = {}) {
    const n = { front: [0, 1], back: [0, -1], right: [1, 0], left: [-1, 0] }[side];
    const wn = this.dir(n[0], n[1]);
    if (!(wn[0] === 1 || wn[1] === 1)) return false;
    let a, b;
    if (side === 'front') { a = [bx + u0, by + bd]; b = [bx + u1, by + bd]; }
    else if (side === 'back') { a = [bx + u0, by]; b = [bx + u1, by]; }
    else if (side === 'right') { a = [bx + bw, by + u0]; b = [bx + bw, by + u1]; }
    else { a = [bx, by + u0]; b = [bx, by + u1]; }
    const pts = [this.P(a[0], a[1], z0), this.P(b[0], b[1], z0), this.P(b[0], b[1], z1), this.P(a[0], a[1], z1)];
    const lit = wn[1] === 1; // +y Welt = linke, hellere Seite
    const col = typeof fill === 'function' ? fill(lit) : (o.shadeSide && !lit ? shade(fill, -0.12) : fill);
    this.push(this.depthOf(bx + bw / 2, by + bd / 2) + 0.0005, (ctx) => {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath();
      ctx.fillStyle = col; ctx.fill();
      if (o.text && this.detail) {
        const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4, cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
        const sk = (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0] || 1);
        ctx.save(); ctx.translate(cx, cy); ctx.transform(1, sk, 0, 1, 0, 0);
        const span = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) * 0.86; let fs = o.size || 7;
        ctx.font = `800 ${fs}px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`; const mw = ctx.measureText(o.text).width; if (mw > span) { fs *= span / mw; ctx.font = `800 ${fs}px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`; }
        ctx.fillStyle = o.textColor || '#fff';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.text, 0, 0.5); ctx.restore();
      }
    });
    return true;
  }
  // Bildschirm-Kreis (Kronen, Köpfe, Lampen) an lokalem Punkt
  ball(lx, ly, z, r, fill, o = {}) {
    const p = this.P(lx, ly, z), rr = r * this.hw;
    this.push(this.depthOf(lx, ly, z) + (o.bias || 0), (ctx) => {
      ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, TAU); ctx.fillStyle = fill; ctx.fill();
      if (o.hi && this.detail) { ctx.beginPath(); ctx.arc(p[0] - rr * 0.32, p[1] - rr * 0.34, rr * 0.42, 0, TAU); ctx.fillStyle = o.hi; ctx.fill(); }
      if (o.line && this.detail) { ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, TAU); ctx.strokeStyle = o.line; ctx.lineWidth = 0.8; ctx.stroke(); }
    });
  }
  // Flache Ellipse am Boden (Schatten, Spots)
  disc(lx, ly, z, rx, fill, o = {}) {
    if (o.under && SHADOW_LAYER && fill === A.shadow) return;
    const [x, y] = this.w(lx, ly); const p = this.Pw(x, y, z);
    this.push(o.under ? -1e6 : this.depthOf(lx, ly, z) + (o.bias || 0), (ctx) => {
      ctx.beginPath(); ctx.ellipse(p[0], p[1], rx * this.hw * 1.0, rx * this.hh * 1.0, 0, 0, TAU); ctx.fillStyle = fill; ctx.fill();
    });
  }
  // Senkrechter Zylinder (Masten, Pfosten): Bildschirm-Rechteck + Ellipsen
  cyl(lx, ly, z, r, h, c, o = {}) {
    const p0 = this.P(lx, ly, z), p1 = this.P(lx, ly, z + h), rx = r * this.hw, ry = r * this.hh;
    this.push(this.depthOf(lx, ly, z) + (o.bias || 0), (ctx) => {
      const g = ctx.createLinearGradient(p0[0] - rx, 0, p0[0] + rx, 0);
      g.addColorStop(0, shade(c, 0.12)); g.addColorStop(0.45, c); g.addColorStop(1, sideR(c));
      ctx.fillStyle = g; ctx.beginPath();
      ctx.ellipse(p0[0], p0[1], rx, ry, 0, 0, Math.PI); ctx.lineTo(p1[0] - rx, p1[1]); ctx.ellipse(p1[0], p1[1], rx, ry, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(p1[0], p1[1], rx, ry, 0, 0, TAU); ctx.fillStyle = o.top || shade(c, 0.18); ctx.fill();
    });
  }
  // Freie Zeichenfunktion an lokalem Punkt: fn(ctx, sx, sy, pen)
  at(lx, ly, z, fn, o = {}) {
    const p = this.P(lx, ly, z);
    this.push(this.depthOf(lx, ly, z) + (o.bias || 0), (ctx) => fn(ctx, p[0], p[1], this));
  }
  // Bodenschatten unter dem ganzen Teil (immer zuerst)
  shadow(inset = 0.06, alpha = 1) {
    if (this.noShadow || SHADOW_LAYER) return;
    const { W, D } = this;
    // Der Schatten bleibt im Footprint: ein Überstand würde über den Nachbarn gemalt (dunkle Naht zwischen Blöcken)
    const ext = Math.min(0.18, inset * 0.8), sh = Math.min(1, inset / 0.2);
    const pts = [[inset, inset], [W - inset + ext, inset], [W - inset + ext, D - inset + ext], [inset, D - inset + ext]].map((p) => this.Pw(...this.w(p[0], p[1]), 0));
    // Weltachsen-unabhängig: Schatten fällt nach rechts unten → leichter Versatz (nur bei kleinen, freistehenden Teilen)
    const off = [this.hw * 0.0, this.hh * 0.22 * sh];
    this.push(-1e6, (ctx) => {
      ctx.beginPath(); ctx.moveTo(pts[0][0] + off[0], pts[0][1] + off[1]); for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0] + off[0], pts[i][1] + off[1]); ctx.closePath();
      ctx.globalAlpha *= alpha; ctx.fillStyle = A.shadow; ctx.fill(); ctx.globalAlpha /= alpha;
    });
  }
}

// ── Figur-Helfer (für Fans und Deko-Menschen) ──────────────────────────────
function figure(ctx, X, Y, k, shirt, skin, hair, o = {}) {
  // k = Pixel pro „Figur-Einheit“ (Figur ≈ 11 Einheiten hoch)
  const bob = o.bob || 0, step = o.step || 0, seated = o.seated;
  if (!o.noShadow) { ctx.fillStyle = 'rgba(40,60,90,.20)'; ctx.beginPath(); ctx.ellipse(X, Y, 3.0 * k, 1.3 * k, 0, 0, TAU); ctx.fill(); }
  if (o.lod >= 2) { ctx.fillStyle = shirt; ctx.fillRect(X - 1.4 * k, Y - 7 * k, 2.8 * k, 6 * k); return; }
  const by = Y - bob * k;
  if (!seated) { // Beine
    ctx.strokeStyle = o.pants || '#4b5378'; ctx.lineWidth = 1.3 * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(X - 0.8 * k, by - 3.2 * k); ctx.lineTo(X - 0.8 * k + step * k, Y - 0.4 * k);
    ctx.moveTo(X + 0.8 * k, by - 3.2 * k); ctx.lineTo(X + 0.8 * k - step * k, Y - 0.4 * k); ctx.stroke();
  }
  const bodyY = seated ? Y - 6.2 * k : by - 7.6 * k;
  // Körper (Kapsel)
  ctx.fillStyle = shirt;
  rr(ctx, X - 2.0 * k, bodyY, 4.0 * k, 4.8 * k, 1.6 * k); ctx.fill();
  if (o.scarf) { ctx.fillStyle = o.scarf; ctx.fillRect(X - 2.0 * k, bodyY + 0.2 * k, 4.0 * k, 1.0 * k); }
  // Kopf
  ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(X, bodyY - 1.9 * k, 2.0 * k, 0, TAU); ctx.fill();
  if (hair) { ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(X, bodyY - 2.3 * k, 2.05 * k, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); }
  if (o.cap) { ctx.fillStyle = o.cap; ctx.beginPath(); ctx.arc(X, bodyY - 2.5 * k, 2.0 * k, Math.PI, 0); ctx.fill(); ctx.fillRect(X - 0.2 * k, bodyY - 2.7 * k, 2.8 * k, 0.7 * k); }
  if (o.arms) { // Jubel-Arme
    ctx.strokeStyle = skin; ctx.lineWidth = 1.1 * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(X - 1.8 * k, bodyY + 1 * k); ctx.lineTo(X - 3.2 * k, bodyY - 2.6 * k); ctx.moveTo(X + 1.8 * k, bodyY + 1 * k); ctx.lineTo(X + 3.2 * k, bodyY - 2.6 * k); ctx.stroke();
  }
}
// ── Menschen (Realismus-Pass) ──────────────────────────────────────────────
// Maßstab: 1 Höheneinheit ≈ 2 m, ein Mensch ≈ 1,8 m ≈ 0,9 Einheiten ≈ 11,4 „Figur-Einheiten“ à k px (k = 1,9 px bei Zoom 1).
// Kleidung: Heimtrikot (Vereinsfarbe als Stoff), Ausweichtrikot, ein paar Gäste, viele Jacken/Hoodies in gedeckten Farben.
function outfitOf(h, team, awayShare = 0.07) {
  const r = hash(h), tm = team || TEAM.home;
  const kit = muted(tm.kit || tm.main, 0.18, 0.06), away = muted(TEAM.away.kit || TEAM.away.main, 0.18, 0.06);
  const shirt = r < 0.4 ? kit : r < 0.5 ? '#ecebe6' : r < 0.5 + awayShare ? away : pick(TEAM.neutral, hash(h + 3));
  const hs = hash(h + 11);
  return {
    shirt, trim: r < 0.4 ? '#f1f0ec' : r < 0.5 ? kit : null, skin: pick(TEAM.skin, hash(h + 5)), hair: pick(TEAM.hair, hash(h + 7)), pants: pick(TEAM.pants, hash(h + 9)),
    scarf: hash(h + 2) > 0.7 ? kit : null, hat: hs > 0.9 ? kit : hs > 0.85 ? '#2b2f3a' : null, flag: hash(h + 13) > 0.986, cheer: hash(h + 17) > 0.95,
  };
}
const darken = (c) => shade(c, -0.22);
// Sitzender Zuschauer: Hüfte auf der Sitzfläche bei (X, Y); front = Gesicht zur Kamera
function seatedPerson(ctx, X, Y, k, c, front, lod, tm) {
  if (lod >= 1) { ctx.fillStyle = c.shirt; ctx.fillRect(X - 1.25 * k, Y - 4.6 * k, 2.5 * k, 4.4 * k); ctx.fillStyle = c.hat || (front ? c.skin : c.hair); ctx.fillRect(X - 0.8 * k, Y - 6.3 * k, 1.6 * k, 1.6 * k); return; }
  if (front) { ctx.fillStyle = c.pants; ctx.fillRect(X - 1.2 * k, Y - 1.5 * k, 2.4 * k, 1.5 * k); }
  // Oberkörper (Trapez mit runden Schultern), rechte Hälfte im Schatten (Sonne von links)
  ctx.fillStyle = c.shirt; ctx.beginPath();
  ctx.moveTo(X - 1.25 * k, Y - 1.2 * k); ctx.lineTo(X - 1.3 * k, Y - 4.3 * k); ctx.quadraticCurveTo(X - 1.3 * k, Y - 5.0 * k, X - 0.6 * k, Y - 5.0 * k);
  ctx.lineTo(X + 0.6 * k, Y - 5.0 * k); ctx.quadraticCurveTo(X + 1.3 * k, Y - 5.0 * k, X + 1.3 * k, Y - 4.3 * k); ctx.lineTo(X + 1.25 * k, Y - 1.2 * k); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(10,14,30,.2)'; ctx.fillRect(X + 0.25 * k, Y - 5.0 * k, 1.05 * k, 3.8 * k);
  if (c.trim && front) { ctx.fillStyle = c.trim; ctx.fillRect(X - 0.5 * k, Y - 5.0 * k, 1.0 * k, 0.35 * k); }
  if (c.scarf) { ctx.fillStyle = c.scarf; ctx.fillRect(X - 1.0 * k, Y - 5.05 * k, 2.0 * k, 0.6 * k); if (front) { ctx.fillRect(X - 0.7 * k, Y - 4.5 * k, 0.45 * k, 2.0 * k); ctx.fillStyle = '#f1f0ec'; ctx.fillRect(X - 0.7 * k, Y - 3.4 * k, 0.45 * k, 0.3 * k); } }
  if (c.cheer) { ctx.strokeStyle = c.shirt; ctx.lineWidth = 0.75 * k; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(X - 1.1 * k, Y - 4.6 * k); ctx.lineTo(X - 1.7 * k, Y - 7.6 * k); ctx.moveTo(X + 1.1 * k, Y - 4.6 * k); ctx.lineTo(X + 1.7 * k, Y - 7.6 * k); ctx.stroke(); ctx.fillStyle = c.skin; ctx.beginPath(); ctx.arc(X - 1.75 * k, Y - 7.8 * k, 0.35 * k, 0, TAU); ctx.arc(X + 1.75 * k, Y - 7.8 * k, 0.35 * k, 0, TAU); ctx.fill(); }
  // Hals + Kopf
  ctx.fillStyle = c.skin; ctx.fillRect(X - 0.3 * k, Y - 5.5 * k, 0.6 * k, 0.6 * k);
  ctx.beginPath(); ctx.arc(X, Y - 6.15 * k, 0.85 * k, 0, TAU); ctx.fillStyle = front ? c.skin : c.hair; ctx.fill();
  if (front) { ctx.fillStyle = c.hair; ctx.beginPath(); ctx.arc(X, Y - 6.35 * k, 0.88 * k, Math.PI * 1.02, Math.PI * 1.98); ctx.fill(); ctx.fillStyle = 'rgba(10,14,30,.16)'; ctx.beginPath(); ctx.arc(X, Y - 6.15 * k, 0.85 * k, -Math.PI / 2, Math.PI / 2); ctx.fill(); }
  if (c.hat) { ctx.fillStyle = c.hat; ctx.beginPath(); ctx.arc(X, Y - 6.3 * k, 0.92 * k, Math.PI, 0); ctx.fill(); }
  if (c.flag && tm) { // Fahne am Stock über dem Kopf
    ctx.strokeStyle = '#d8d4c8'; ctx.lineWidth = 0.35 * k; ctx.beginPath(); ctx.moveTo(X + 1.2 * k, Y - 4 * k); ctx.lineTo(X + 1.6 * k, Y - 13 * k); ctx.stroke();
    ctx.fillStyle = tm.main; ctx.beginPath(); ctx.moveTo(X + 1.6 * k, Y - 13 * k); ctx.quadraticCurveTo(X + 4 * k, Y - 13.8 * k, X + 6.2 * k, Y - 12.6 * k); ctx.lineTo(X + 6 * k, Y - 9.6 * k); ctx.quadraticCurveTo(X + 3.8 * k, Y - 10.6 * k, X + 1.5 * k, Y - 9.9 * k); ctx.closePath(); ctx.fill();
    ctx.fillStyle = tm.alt; ctx.beginPath(); ctx.moveTo(X + 1.55 * k, Y - 11.9 * k); ctx.quadraticCurveTo(X + 3.9 * k, Y - 12.6 * k, X + 6.1 * k, Y - 11.5 * k); ctx.lineTo(X + 6.05 * k, Y - 10.8 * k); ctx.quadraticCurveTo(X + 3.85 * k, Y - 11.8 * k, X + 1.52 * k, Y - 11.1 * k); ctx.closePath(); ctx.fill();
  }
}
// Gehender/stehender Mensch, Füße bei (X, Y). side: 'right'|'left'|'back-right'|'back-left' (Bildschirm-Blick), ph = Schrittphase
function walker(ctx, X, Y, k, c, side, ph, moving, lod) {
  const front = side === 'right' || side === 'left', sx = side === 'right' || side === 'back-right' ? 1 : -1;
  ctx.fillStyle = 'rgba(14,20,38,.22)'; ctx.beginPath(); ctx.ellipse(X + 1.6 * k, Y + 0.1 * k, 2.6 * k, 0.75 * k, 0, 0, TAU); ctx.fill();
  const sw = moving ? Math.sin(ph) : 0, bob = moving ? Math.abs(Math.cos(ph)) * 0.35 * k : 0, hipY = Y - 5.3 * k - bob;
  if (lod >= 1) {
    ctx.fillStyle = c.pants; ctx.fillRect(X - 0.9 * k, hipY, 1.8 * k, 5.3 * k + bob);
    ctx.fillStyle = c.shirt; ctx.fillRect(X - 1.2 * k, hipY - 4 * k, 2.4 * k, 4.2 * k);
    ctx.fillStyle = c.hat || (front ? c.skin : c.hair); ctx.beginPath(); ctx.arc(X, hipY - 5.1 * k, 0.95 * k, 0, TAU); ctx.fill(); return;
  }
  ctx.lineCap = 'round';
  // Beine: Oberschenkel + Unterschenkel, gegengleich; hinteres Bein dunkler
  const leg = (s, back) => {
    const fx = X + (s * sw * 1.25 * sx) * k, kx = X + (s * sw * 0.55 * sx) * k + (back ? -0.35 : 0.35) * k;
    ctx.strokeStyle = back ? darken(c.pants) : c.pants; ctx.lineWidth = 0.95 * k;
    ctx.beginPath(); ctx.moveTo(X + (back ? -0.4 : 0.4) * k, hipY); ctx.lineTo(kx, Y - 2.7 * k); ctx.lineTo(fx, Y - 0.35 * k); ctx.stroke();
    ctx.strokeStyle = '#22252b'; ctx.lineWidth = 0.8 * k; ctx.beginPath(); ctx.moveTo(fx - 0.3 * k * sx, Y - 0.25 * k); ctx.lineTo(fx + 0.5 * k * sx, Y - 0.25 * k); ctx.stroke();
  };
  leg(-1, true); leg(1, false);
  // Arm hinten
  const arm = (s, back) => { ctx.strokeStyle = back ? darken(c.shirt) : c.shirt; ctx.lineWidth = 0.7 * k; const hx = X + (-s * sw * 1.1 * sx) * k + (back ? -1.2 : 1.2) * k; ctx.beginPath(); ctx.moveTo(X + (back ? -1.0 : 1.0) * k, hipY - 3.6 * k); ctx.lineTo(hx, hipY - 0.6 * k); ctx.stroke(); ctx.fillStyle = c.skin; ctx.beginPath(); ctx.arc(hx, hipY - 0.45 * k, 0.33 * k, 0, TAU); ctx.fill(); };
  arm(-1, true);
  // Oberkörper
  ctx.fillStyle = c.shirt; ctx.beginPath();
  ctx.moveTo(X - 1.0 * k, hipY + 0.3 * k); ctx.lineTo(X - 1.2 * k, hipY - 3.4 * k); ctx.quadraticCurveTo(X - 1.2 * k, hipY - 4.0 * k, X - 0.55 * k, hipY - 4.0 * k);
  ctx.lineTo(X + 0.55 * k, hipY - 4.0 * k); ctx.quadraticCurveTo(X + 1.2 * k, hipY - 4.0 * k, X + 1.2 * k, hipY - 3.4 * k); ctx.lineTo(X + 1.0 * k, hipY + 0.3 * k); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(10,14,30,.2)'; ctx.fillRect(X + 0.2 * k, hipY - 4 * k, 1.0 * k, 4.3 * k);
  if (c.scarf) { ctx.fillStyle = c.scarf; ctx.fillRect(X - 0.9 * k, hipY - 4.05 * k, 1.8 * k, 0.55 * k); if (front) ctx.fillRect(X + 0.15 * k, hipY - 3.6 * k, 0.45 * k, 1.9 * k); }
  arm(1, false);
  // Kopf
  const hy = hipY - 5.05 * k;
  ctx.fillStyle = c.skin; ctx.fillRect(X - 0.3 * k, hipY - 4.5 * k, 0.6 * k, 0.6 * k);
  ctx.beginPath(); ctx.arc(X, hy, 0.95 * k, 0, TAU); ctx.fillStyle = front ? c.skin : c.hair; ctx.fill();
  if (front) { ctx.fillStyle = c.hair; ctx.beginPath(); ctx.arc(X - 0.1 * sx * k, hy - 0.2 * k, 0.98 * k, Math.PI * 1.0, Math.PI * 2.0); ctx.fill(); ctx.fillStyle = 'rgba(10,14,30,.15)'; ctx.beginPath(); ctx.arc(X, hy, 0.95 * k, -Math.PI / 2, Math.PI / 2); ctx.fill(); }
  if (c.hat) { ctx.fillStyle = c.hat; ctx.beginPath(); ctx.arc(X, hy - 0.15 * k, 1.0 * k, Math.PI, 0); ctx.fill(); }
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

// ── Teile ──────────────────────────────────────────────────────────────────
// Vereinsfarben für die Kunst: dieselben Farben aus theme.team, aber als Material (leicht entsättigt/dunkler) – Original in .ui
const teamArtCache = new Map();
function teamOf(o) {
  const k = o.state?.team || o.state?.settings?.team, tm = k && TEAM[k] ? TEAM[k] : TEAM.home;
  let t = teamArtCache.get(tm); if (!t) { t = { ...tm, ui: tm, main: muted(tm.main, 0.22, 0.1), alt: tm.alt === '#ffffff' ? '#f1f0ec' : muted(tm.alt, 0.2, 0.05) }; teamArtCache.set(tm, t); }
  return t;
}
// Sitzfarben: Vereinsfarbe als realistischer Kunststoff (entsättigt, etwas dunkler), Reihen nur ganz leicht abgesetzt
function seatColors(o, def) {
  if (def.colors) return def.colors.map((c) => muted(c, 0.25, 0.1));
  if (def.color) { const c = muted(def.color, 0.25, 0.1); return [c, shade(c, 0.05)]; }
  const t = teamOf(o); return t.seatReal || t.seat.map((c) => muted(c));
}

// Bucket-Sitz auf (lx,ly) der Höhe z, Lehne nach hinten (−y)
function seat(p, lx, ly, z, col, s = 0.36) {
  const o = { line: false, hi: false, ao: false };
  if (p.lod >= 1) { p.box(lx - s / 2, ly - s * 0.4, s, s * 0.8, z, 0.18, col, o); return; }
  p.group(lx, ly, () => { // Schalensitz: dünne Sitzfläche, leicht zurückgesetzte Lehne mit Lichtkante
    p.box(lx - s * 0.47, ly - s * 0.36, s * 0.94, s * 0.74, z + 0.1, 0.04, { top: shade(col, 0.06), left: shade(col, -0.12), right: shade(col, -0.3) }, o);
    p.box(lx - s * 0.47, ly - s * 0.5, s * 0.94, s * 0.1, z + 0.12, 0.22, { top: shade(col, 0.2), left: col, right: shade(col, -0.25) }, o);
    p.poly([[lx - s * 0.47, ly - s * 0.4, z + 0.335], [lx + s * 0.47, ly - s * 0.4, z + 0.335]], null, { stroke: shade(col, 0.28), lw: 0.5, open: true });
  }, z);
}
// Sitzreihe als durchgehendes Band (normaler Zoom): Lehnenband + Sitzflächenband je zusammenhängendem Lauf zwischen Gängen,
// feine Lichtkante oben, Sitzteilungen als Haarlinien (LOD 0). Nah dran (closeUp): echte Einzelschalen.
function seatRuns(xs, sw) {
  const runs = []; let a = null, b = null;
  for (const x of xs) { if (a == null) { a = x; b = x; continue; } if (x - b > sw * 1.9) { runs.push([a, b]); a = x; } b = x; }
  if (a != null) runs.push([a, b]); return runs.map(([u, v]) => [u - sw * 0.55, v + sw * 0.55]);
}
function seatBand(p, xs, ly, z, col, sw) {
  if (p.closeUp) { for (const x of xs) seat(p, x, ly, z, col, sw); return; }
  const o = { line: false, hi: false, ao: false }, by = ly - sw * 0.5;
  for (const [a, b] of seatRuns(xs, sw)) {
    p.box(a, ly - sw * 0.38, b - a, sw * 0.78, z + 0.08, 0.06, { top: shade(col, 0.04), left: shade(col, -0.14), right: shade(col, -0.32) }, o);
    p.box(a, by, b - a, sw * 0.14, z + 0.1, 0.3, { top: shade(col, 0.22), left: col, right: shade(col, -0.26) }, o);
    if (p.detail) {
      const fr = p.dir(0, 1)[0] + p.dir(0, 1)[1] > 0, yy = fr ? by + sw * 0.14 : by;
      for (let i = 0; i < xs.length - 1; i++) { const m = (xs[i] + xs[i + 1]) / 2; if (m > a && m < b) p.poly([[m, yy, z + 0.12], [m, yy, z + 0.4]], null, { stroke: shade(col, -0.35), lw: 0.45, open: true }); }
    }
  }
}


// ── Tribünen-Geometrie (Kunst UND sitzende Fans nutzen dieselbe) ──────────────
// n Stufen à dep Tiefe hinter einer Rückwand der Stärke wall; die oberste Stufe endet 0,42 unter def.height, damit
// Sitzlehnen/Köpfe nicht über die Teilhöhe ragen und ein gestapelter Rang bündig auf z = height sitzt.
function standGeom(def, W, D, terrace = false) {
  const H0 = def.height || (terrace ? D * 0.32 : D * 0.5);
  if (terrace) {
    const wall = def.mat === 'modern' || D >= 3 ? 0.12 : 0;
    const n = Math.max(2, def.tiers || Math.round(D * 2)), dep = (D - wall) / n, rise = Math.max(0.08, (H0 - (wall ? 0.3 : 0.12)) / n);
    return { n, dep, rise, H0, wall };
  }
  const tiers = Math.max(1, def.tiers || D), wall = 0.14;
  const n = H0 / tiers >= 0.8 ? tiers * 2 : tiers, dep = (D - wall) / n, rise = def.rise || Math.max(0.1, (H0 - 0.42) / n);
  return { n, dep, rise, H0, wall };
}
// [Stufe, Stufe hell, Wand/Hülle]
function matOf(mat) {
  return { wood: [A.wood, shade(A.wood, 0.08), A.woodDark], metal: ['#a9b1bb', '#b3bac3', A.steelDark], glass: [A.concrete, shade(A.concrete, 0.06), A.glassDark],
    modern: ['#c9cbce', '#d1d3d6', '#343a44'], concrete: [A.concrete, shade(A.concrete, 0.05), A.concrete2] }[mat] || [A.concrete, shade(A.concrete, 0.05), A.concrete2];
}
// Rang-Ebene: 0 = Unterrang (steht auf dem Boden), 1 = Oberrang, 2 = Zweiter Oberrang
function tierLevel(def) { const t = def.tags || []; return t.includes('tier3') ? 2 : (def.upper || t.includes('tier2')) ? 1 : 0; }
// Reihen-Profil einer Tribüne (lokal, Front = +y). rows[i] = {y0, z}: Reihe i (0 = hinten/oben) liegt in y ∈ [y0, y0+dep], Stufenoberkante z.
// Oberränge: gleiche Reihentiefe und Sitze wie der Unterrang, aber nur die hinteren nU Reihen, etwas steiler. Die vordere Kante
// (lip) kragt über die hinteren Reihen des Rangs darunter aus; darunter bleibt eine Lücke (Untersicht ab z = base), durch die man die
// verschatteten Sitze darunter sieht. Rückwand immer exakt bis def.height, damit der nächste Rang bündig aufsitzt.
function standProfile(def, W, D, terrace = false) {
  const g = standGeom(def, W, D, terrace), { n, dep, rise, H0, wall } = g, level = terrace ? 0 : tierLevel(def);
  const rows = [];
  if (!level) { for (let i = 0; i < n; i++) rows.push({ y0: wall + i * dep, z: (n - i) * rise }); return { ...g, nL: n, level, rows, base: 0, back: 0, lip: D, z1: rise }; }
  const nU = Math.max(2, Math.min(n - 1, Math.round(n * 0.62) - (level - 1) * Math.max(1, Math.round(n / 6))));
  const back = 0.2 * level, top = H0 - 0.42, z1 = 0.82, riseU = Math.min(rise * (1.45 + 0.25 * (level - 1)), (top - z1) / Math.max(1, nU - 1));
  for (let i = 0; i < nU; i++) rows.push({ y0: back + wall + i * dep, z: z1 + (nU - 1 - i) * riseU });
  return { ...g, nL: n, n: nU, rise: riseU, level, rows, base: 0.32, back, lip: back + wall + nU * dep, z1 };
}
// Höhe (relativ zur Unterkante dieses Rangs) dessen, was unter einem Oberrang bei lokaler Tiefe y liegt (für Stützen und Schatten).
function belowZ(def, W, D, oz, y) {
  const lv = tierLevel(def);
  const b = lv >= 2 ? standProfile({ ...def, tags: ['tier2'], upper: true }, W, D) : standProfile({ ...def, upper: false, tags: [], height: oz || def.height }, W, D);
  const hB = lv >= 2 ? (def.height || 3) : (oz || def.height || 3);
  let z = b.rows[b.rows.length - 1].z;
  for (const r of b.rows) if (y >= r.y0 - 1e-6) z = r.z;
  return z - hB;
}
// Sitz-Positionen entlang einer Reihe der Breite W: 8 Sitze je 4er-Modul mit Treppe (Gang) in der Modulmitte.
function seatXs(W) {
  const xs = [], m = Math.floor(W / 4);
  if (m) { for (let k = 0; k < m; k++) for (const u of [0.22, 0.66, 1.1, 1.54, 2.46, 2.9, 3.34, 3.78]) xs.push(k * 4 + u); }
  const rest = W - m * 4, per = Math.round(rest * 2);
  for (let i = 0; i < per; i++) xs.push(m * 4 + (i + 0.5) * rest / per);
  return xs;
}
const seatW = (W) => (W >= 4 ? 0.36 : Math.min(0.36, W / Math.max(1, Math.round(W * 2)) * 0.74));
// Sitzfarbe: Reihen abwechselnd Vereinsfarbe / heller (Reihenschattierung statt Schachbrett)
const rowCol = (cols, i) => cols[i % 2];

// Fassade (Rückseite) – keine leeren Wände: Sockel mit Mundlöchern/Toren und Vereinsband, darüber Betonlisenen mit schmalen
// Fensterschlitzen, Treppenhaus je 4er-Modul, Attika in Vereinsfarbe (dachbereit). side/len wie Pen.face. lv: 0 = steht am Boden.
function facade(p, bx, by, bw, bd, side, len, H, o) {
  if (p.lod >= 2 || H < 0.3) return;
  const team = o.team, wallC = o.col, dark = o.mat === 'modern', wood = o.mat === 'wood';
  const F = (u0, u1, z0, z1, c, x) => { if (z1 > z0 && u1 > u0) p.face(bx, by, bw, bd, side, Math.max(0, u0), Math.min(len, u1), z0, z1, c, x); };
  const cap = Math.min(0.2, H * 0.08);
  F(0, len, H - cap, H, team.main); F(0, len, H - cap - 0.05, H - cap, '#ffffff');
  if (!p.detail) { // LOD 1: wenige große Flächen – Sockel, Vereinsband, Treppenhäuser, Tore
    if (wood) return;
    const pl = o.lv ? 0 : Math.min(0.95, H * 0.32);
    if (pl) { F(0, len, 0, pl, shade(wallC, -0.08)); F(0, len, pl, pl + 0.22, '#3a3f48'); F(0, len, pl + 0.22, pl + 0.27, team.main); }
    F(0, len, Math.max(pl + 0.5, H - cap - 0.55), H - cap - 0.12, dark ? '#56628a' : '#b4c7da');
    for (let u = 2; u < len; u += 4) { F(u - 0.38, u + 0.38, 0.07, H - cap - 0.05, dark ? '#4a5263' : shade(wallC, 0.14)); F(u + 0.3, u + 0.38, 0.07, H - cap - 0.05, team.main); if (pl) F(u - 0.26, u + 0.26, 0.07, Math.min(0.62, pl - 0.1), '#2a2e36'); }
    return;
  }
  if (wood) { for (let u = 0.25; u < len; u += 0.25) F(u - 0.012, u + 0.012, 0.05, H - cap - 0.05, shade(wallC, -0.12)); return; }
  const night = o.night ?? light().night > 0.5;
  const win = night ? '#e8c47a' : dark ? '#3e4d61' : '#6f8799', winHi = night ? '#f6dc9e' : dark ? '#647890' : '#a9bfcd';
  const finL = dark ? '#4b5379' : shade(wallC, 0.32), finD = dark ? '#2f3555' : shade(wallC, -0.1), joint = dark ? '#2c3150' : shade(wallC, -0.2);
  const lv = o.lv || 0, plinth = lv ? 0 : Math.min(0.95, H * 0.32);
  F(0, len, 0, 0.07, joint); // Stoßfuge / AO am Fuß
  if (!lv) { // Sockelgeschoss: dunklere Steinplatten, Mundlöcher mit Vereinsfarbe-Sturz
    F(0, len, 0.07, plinth, shade(wallC, -0.06));
    for (let u = 0.9; u < len - 0.2; u += 2.2) if (Math.abs((u % 4) - 2) > 0.55) {
      F(u - 0.25, u + 0.25, 0.07, plinth - 0.2, dark ? '#1f2440' : '#454c6a');
      F(u - 0.25, u + 0.25, plinth - 0.2, plinth - 0.13, '#8a8f97');
    }
    F(0, len, plinth, plinth + 0.22, '#3a3f48'); F(0, len, plinth + 0.22, plinth + 0.27, team.main); F(0, len, plinth + 0.27, plinth + 0.3, shade(wallC, 0.2));
  }
  // Obergeschosse: Lisenen (hell/dunkel = Relief) alle 0,5, schmale Fensterschlitze im oberen Drittel
  const b0 = lv ? 0.12 : plinth + 0.3, b1 = H - cap - 0.05;
  if (b1 - b0 > 0.2) {
    const w0 = Math.max(b0 + 0.1, b1 - Math.min(0.62, (b1 - b0) * 0.5)), w1 = b1 - 0.12;
    for (let u = 0; u < len - 1e-6; u += 0.5) {
      F(u + 0.12, u + 0.38, w0, w1, win); F(u + 0.12, u + 0.38, w1 - (w1 - w0) * 0.3, w1, winHi);
      F(u + 0.44, u + 0.5, b0, b1, finD); F(u, u + 0.06, b0, b1, finL);
    }
    if (lv) F(0, len, b0, b0 + 0.05, joint);
  }
  // Treppenhaus je 4er-Modul (Achse des Gangs): heller Turm mit gestaffelten Schlitzen, unten ein Tor (Unterrang)
  for (let u = 2; u < len; u += 4) {
    const core = dark ? '#4a5263' : shade(wallC, 0.14), slit = night ? '#e8c47a' : '#6f8799';
    F(u - 0.38, u + 0.38, 0.07, H - cap - 0.05, core);
    F(u + 0.3, u + 0.38, 0.07, H - cap - 0.05, team.main);
    F(u - 0.38, u - 0.33, 0.07, H - cap - 0.05, shade(core, 0.2));
    for (let z = (lv ? 0.3 : plinth + 0.45), j = 0; z < H - cap - 0.35; z += 0.4, j++) F(u - 0.22 + (j % 2) * 0.18, u + 0.04 + (j % 2) * 0.18, z, z + 0.14, slit);
    if (!lv) { F(u - 0.26, u + 0.26, 0.07, Math.min(0.62, plinth - 0.1), '#1c1f26'); F(u - 0.3, u + 0.3, Math.min(0.62, plinth - 0.1), Math.min(0.7, plinth - 0.02), team.main); }
  }
}

// Untersicht-Schatten unter einer Auskragung: oben dunkel, nach unten auslaufend (AO statt dunkler Scheibe)
function shadeBands(z0, z1) {
  const out = [], H = z1 - z0; if (H <= 0) return out;
  const cuts = [[0, 0.16, 0.34], [0.16, 0.42, 0.2], [0.42, 1, 0.09]];
  for (const [a, b, al] of cuts) out.push([z1 - Math.min(H, b * Math.max(1.4, H)), z1 - a * Math.max(1.4, H), al]);
  return out.filter(([a, b]) => b > z0).map(([a, b, al]) => [Math.max(z0, a), b, al]);
}
// Innenseite der Rückwand über der obersten Reihe: Logenband mit Glas statt leerer Wand (dachbereite Oberkante)
function parapet(p, bx, by, bw, bd, len, z0, H, team, night) {
  if (!p.detail || H - z0 < 0.25) return;
  const g = night ? '#ffe39a' : '#a8c4de', hi = night ? '#fff6d2' : '#d3e3f2';
  p.face(bx, by, bw, bd, 'front', 0, len, z0, H - 0.12, g);
  p.face(bx, by, bw, bd, 'front', 0, len, (z0 + H) / 2, H - 0.12, hi);
  for (let u = 0; u <= len + 1e-6; u += 0.5) p.face(bx, by, bw, bd, 'front', u - 0.035, u + 0.035, z0, H - 0.12, '#eef0f5');
  p.face(bx, by, bw, bd, 'front', 0, len, H - 0.12, H, team.main);
  p.face(bx, by, bw, bd, 'front', 0, len, z0 - 0.05, z0, '#ffffff');
}
// Gedrehter Sitz (Front-Richtung nx,ny lokal) für gebogene Reihen. Zeichnet sofort (innerhalb einer Gruppe in Aufrufreihenfolge).
function seatR(p, cx, cy, z, nx, ny, col, s = 0.34) {
  const tx = -ny, ty = nx, h = s / 2;
  const quad = (b0, b1) => [[cx + tx * h + nx * b0, cy + ty * h + ny * b0], [cx - tx * h + nx * b0, cy - ty * h + ny * b0], [cx - tx * h + nx * b1, cy - ty * h + ny * b1], [cx + tx * h + nx * b1, cy + ty * h + ny * b1]];
  if (p.lod >= 1) { prism(p, quad(-h, h * 0.8), z, z + 0.22, col); return; }
  const wn = p.dir(nx, ny), front = wn[0] + wn[1] > 0;
  const cush = () => prism(p, quad(-h, h * 0.8), z, z + 0.16, col), back = () => prism(p, quad(-h, -h + s * 0.22), z + 0.16, z + 0.42, shade(col, -0.04));
  if (front) { back(); cush(); } else { cush(); back(); }
}
// Senkrechtes Prisma über einem konvexen lokalen Grundriss (Seiten nur, wenn zur Kamera gewandt)
function prism(p, base, z0, z1, col) {
  const n = base.length;
  let cx = 0, cy = 0; for (const b of base) { cx += b[0]; cy += b[1]; } cx /= n; cy /= n;
  for (let i = 0; i < n; i++) {
    const a = base[i], b = base[(i + 1) % n];
    let nx = b[1] - a[1], ny = -(b[0] - a[0]);
    if (nx * (a[0] - cx) + ny * (a[1] - cy) < 0) { nx = -nx; ny = -ny; }
    vquad(p, a, b, z0, z1, col, nx, ny);
  }
  p.poly(base.map((b) => [b[0], b[1], z1]), col, { stroke: col, lw: 0.5 });
}
// Senkrechte Fläche a→b (lokal) mit Außennormale (nx,ny); Licht wie Pen.box (Welt +y −7 %, Welt +x −19 %).
function vquad(p, a, b, z0, z1, col, nx, ny, o = {}) {
  if (z1 - z0 <= 1e-4) return;
  const wn = p.dir(nx, ny); if (wn[0] + wn[1] <= 1e-6) return;
  const ax = Math.max(0, wn[0]), ay = Math.max(0, wn[1]), f = -(0.19 * ax + 0.07 * ay) / (ax + ay);
  const c = o.flat ? col : shade(col, f);
  p.poly([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], c, { stroke: o.flat ? null : c, lw: 0.6 });
}
// Seitenwange einer Tribüne an einer offenen Stirnseite: dünne, verschattete Wand mit Profil der Reihen.
function cheekOf(p, x, rows, dep, wall, base, H0, col, side) {
  const pts = [[x, 0, base], [x, 0, H0]];
  for (const r of rows) { pts.push([x, r.y0, r.z + 0.04]); pts.push([x, r.y0 + dep, r.z + 0.04]); }
  const last = rows[rows.length - 1]; pts.push([x, last.y0 + dep, base]);
  const wn = p.dir(side, 0); if (wn[0] + wn[1] <= 0) return;
  const f = wn[0] > 0 ? -0.24 : -0.12;
  p.poly(pts, shade(col, f), { stroke: shade(col, f - 0.06), lw: 0.6 });
}

// Superellipse-Bogen der Eckschüssel: Reihe mit Radius r (in Reihen-Einheiten ab Spielfeldecke), t ∈ [0, π/2]
const BOWL_P = 3.6;
function bowlPt(r, t) { const c = Math.max(0, Math.cos(t)), s = Math.max(0, Math.sin(t)); return [r * Math.pow(c, 2 / BOWL_P), r * Math.pow(s, 2 / BOWL_P)]; }
function bowlCurve(r, t0, t1, N) { const out = []; for (let j = 0; j <= N; j++) out.push(bowlPt(r, t0 + (t1 - t0) * j / N)); return out; }
// Sitze einer Eckreihe (gleich für Kunst und Fans): [{x, y, nx, ny, half}] entlang des Bogens, Gang auf der Diagonalen
function bowlSeats(r, X, dx, dy) {
  if (r <= 0.05) return [];
  const pts = bowlCurve(r, 0, Math.PI / 2, 32).map(([u, v], j) => ({ p: X(u, v), t: (j / 32) * Math.PI / 2 }));
  const cum = [0]; for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1] + Math.hypot(pts[j].p[0] - pts[j - 1].p[0], pts[j].p[1] - pts[j - 1].p[1]));
  const len = cum[cum.length - 1], cnt = Math.max(1, Math.round(len / 0.44)), out = [], aisle = cnt >= 6;
  for (let k = 0; k < cnt; k++) {
    const s = (k + 0.5) * len / cnt; if (aisle && Math.abs(s - len / 2) < 0.3) continue;
    let j = 1; while (j < cum.length - 1 && cum[j] < s) j++;
    const f = (s - cum[j - 1]) / (cum[j] - cum[j - 1] || 1), a = pts[j - 1].p, b = pts[j].p;
    const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
    let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    if (nx + ny < 0) { nx = -nx; ny = -ny; } // zur Spielfeldecke (+x/+y lokal)
    out.push({ x, y, nx, ny, half: s < len / 2 ? 'x' : 'y' });
  }
  return out;
}
// Eck-Profil: gleiche Reihen wie ein gleich tiefer Block; Reihe i liegt im Radius-Band [r0, r1] um die Innenecke (W, D)
function bowlProfile(def, W, D) {
  const S = Math.min(W, D), terr = !!def.terrace, pr = standProfile(def, S, S, terr), nL = pr.nL;
  const dx = (W - pr.wall) / nL, dy = (D - pr.wall) / nL;
  const rows = pr.rows.map((r) => { const r1 = (S - r.y0) / pr.dep; return { ...r, r1, r0: r1 - 1 }; });
  return { ...pr, back: pr.back || 0, terr, S, dx, dy, rows, X: (u, v) => [W - u * dx, D - v * dy] };
}

// Rückseite gliedern (Lisenen je Feld + helle Attika), damit ein Block von hinten nicht als flache Wand wirkt
function backRibs(p, bx, by, bw, bd, side, len, H, col) {
  if (!p.detail) return;
  const rib = shade(col, 0.14), cap = shade(col, 0.28);
  for (let u = 1; u < len - 0.01; u += 1) p.face(bx, by, bw, bd, side, u - 0.05, u + 0.05, 0, H, rib);
  p.face(bx, by, bw, bd, side, 0, len, H - 0.12, H, cap);
}

const SURF = {
  dirt: { a: '#e3c28f', b: '#dcb984', side: '#b88f5e', kerb: '#c9a473' },
  gravel: { a: '#e9e4da', b: '#ddd6c8', side: '#bfb5a2', kerb: '#cfc6b4', dots: '#b9ae99' },
  cobble: { a: '#d9d6e2', b: '#c9c5d6', side: '#a9a4ba', kerb: '#bdb8cc', stones: true },
  stone: { a: '#f4efe6', b: '#ebe4d6', side: '#d1c6b3', kerb: '#e0d6c4' },
  grass: { a: '#b4e09c', b: '#a8d98f', side: '#c99a6c', kerb: '#9fcf86' },
};
const DRAW = {
  // Opas Klappstuhl: Gestell aus Alu, grün-weiß gestreifter Stoff
  chair(p, def, o) { // Klappstuhl: Alu-Rohrgestell (X-Beine), Stoffbespannung; ≈ 45 cm Sitzhöhe
    const c = def.color ? muted(def.color, 0.2, 0.05) : A.canvas, alu = '#b9c0c8', x0 = 0.36, x1 = 0.64, y0 = 0.36, y1 = 0.62, zs = 0.23;
    p.group(0.5, 0.5, () => {
      const tube = (a, b) => p.poly([a, b], null, { stroke: alu, lw: 1.1, open: true });
      tube([x0, y1, 0], [x0, y0, zs]); tube([x0, y0, 0], [x0, y1, zs]); tube([x1, y1, 0], [x1, y0, zs]); tube([x1, y0, 0], [x1, y1, zs]);
      tube([x0, y0, zs], [x0, y0 - 0.02, zs + 0.28]); tube([x1, y0, zs], [x1, y0 - 0.02, zs + 0.28]);
      p.poly([[x0, y0, zs], [x1, y0, zs], [x1, y1, zs - 0.01], [x0, y1, zs - 0.01]], c, { stroke: shade(c, -0.2), lw: 0.5 });
      p.poly([[x0, y0 - 0.01, zs + 0.06], [x1, y0 - 0.01, zs + 0.06], [x1, y0 - 0.02, zs + 0.27], [x0, y0 - 0.02, zs + 0.27]], shade(c, -0.06), { stroke: shade(c, -0.25), lw: 0.5 });
      if (p.detail) p.poly([[x0, y0 - 0.015, zs + 0.17], [x1, y0 - 0.015, zs + 0.17]], null, { stroke: 'rgba(255,255,255,.35)', lw: 0.6, open: true });
    });
  },
  // Bierbank / Holzbank: Länge = Footprint-Breite
  bench(p, def) { // Bierbank / Holzbank: Lattensitz auf Stahlböcken, Sitzhöhe ≈ 45 cm, mit/ohne Lehne
    const W = p.W, wc = def.woodColor ? muted(def.woodColor, 0.3, 0.1) : A.wood, zs = 0.22, y0 = 0.4, y1 = 0.62, lat = 3;
    p.group(W / 2, 0.5, () => {
      for (const lx of [0.3, W - 0.3]) { for (const yy of [y0 + 0.03, y1 - 0.03]) p.poly([[lx - 0.06, yy, 0], [lx, yy, zs], [lx + 0.06, yy, 0]], null, { stroke: '#4a4f58', lw: 1, open: true }); }
      for (let i = 0; i < lat; i++) { const a = y0 + i * (y1 - y0) / lat + 0.008, b = y0 + (i + 1) * (y1 - y0) / lat - 0.008; p.box(0.08, a, W - 0.16, b - a, zs, 0.03, { top: i % 2 ? wc : shade(wc, 0.05), left: shade(wc, -0.15), right: shade(wc, -0.3) }, { line: false, hi: false, ao: false, tex: p.detail ? 'grain' : null, texA: 0.5 }); }
      if (def.back !== false) { for (const lx of [0.3, W - 0.3]) p.poly([[lx, y0, zs], [lx, y0 - 0.03, zs + 0.26]], null, { stroke: '#4a4f58', lw: 1, open: true }); p.box(0.08, y0 - 0.05, W - 0.16, 0.025, zs + 0.1, 0.07, wc, { line: false, hi: false, ao: false }); p.box(0.08, y0 - 0.055, W - 0.16, 0.025, zs + 0.2, 0.07, wc, { line: false, hi: false, ao: false }); }
    });
  },
  // Sitzreihe: Betonstufe mit Schalensitzen (2 pro Kachel)
  seatrow(p, def, o) {
    const W = p.W, D = p.D, cols = seatColors(o, def); p.shadow(0.04);
    for (let r = 0; r < D; r++) {
      p.group(W / 2, r + 0.5, () => {
        p.box(0.02, r + 0.02, W - 0.04, 0.96, 0, 0.18, A.concrete, { tex: p.detail ? 'grain' : null, texA: 0.14 });
        const per = def.wide ? W * 1.5 : W * 2, xs = []; for (let i = 0; i < per; i++) xs.push((i + 0.5) * W / per);
        seatBand(p, xs, r + 0.5, 0.18, cols[r % 2], def.wide ? 0.46 : 0.36);
      });
    }
  },
  // Tribünenblock (Unterrang, Oberrang, Zweiter Oberrang – eine Familie): Reihen steigen nach hinten (−y), vorne (+y) zeigt
  // zum Spielfeld. Alles bleibt im Footprint W×D und unter def.height (Profil: standProfile), Nachbarn schließen nahtlos an.
  stand(p, def, o) {
    const W = p.W, D = p.D, pr = standProfile(def, W, D), { rows, dep, H0, wall, level, base, lip, back } = pr;
    const mat = def.mat || 'concrete', MAT = matOf(mat), team = teamOf(o);
    const cols = mat === 'wood' && !def.color ? [shade(A.wood, -0.05), shade(A.wood, 0.1)] : seatColors(o, def);
    if (!level) p.shadow(0.02);
    const wallC = mat === 'glass' ? A.glassDark : MAT[2];
    const zw = level ? -0.42 : 0;
    if (back > 0) p.group(W / 2, back / 2, () => { // Rücksprung: Umgang auf dem Rang darunter mit Geländer in Vereinsfarbe
      p.poly([[0, 0, 0.01], [W, 0, 0.01], [W, back, 0.01], [0, back, 0.01]], shade(MAT[1], -0.08), { stroke: shade(MAT[1], -0.08), lw: 0.6 });
      p.box(0, 0.03, W, 0.04, 0.01, 0.16, team.main, { line: false, hi: false });
    });
    p.box(0, back, W, wall, zw, H0 - zw, wallC);
    facade(p, 0, back, W, wall, 'back', W, H0, { team, col: wallC, mat, lv: level, label: !level && W >= 8 ? def.sponsor : null, night: o.night });
    parapet(p, 0, back, W, wall, W, rows[0].z + 0.46, H0, team, o.night);
    const xs = seatXs(W), sw = seatW(W), aisle = W >= 4 && mat !== 'wood';
    // Stufen: ein Betonton (Trittfläche hell, Setzstufe dunkler, Textur), Kehle hinten verschattet, helle Stufenkante vorne
    const tread = MAT[0], riser = shade(MAT[0], -0.06), sc = { top: tread, left: shade(riser, -0.06), right: shade(riser, -0.24) };
    const nV = rows.length, vom = !level && nV >= 6 && mat !== 'wood' && W >= 4 ? Math.floor(nV / 2) - 1 : -1;   // Mundloch über 2 Reihen
    const inVom = (x, i) => vom >= 0 && (i === vom || i === vom + 1) && Math.abs(((x % 4) + 4) % 4 - 2) < 0.62;
    rows.forEach((r, i) => {
      const h = r.z;
      p.group(W / 2, r.y0 + dep / 2, () => {
        p.box(0, r.y0, W, dep, base, h - base, sc, { tex: p.detail ? 'grain' : null, texA: 0.14, ao: false });
        if (p.lod >= 2) return;
        p.poly([[0, r.y0, h + 0.001], [W, r.y0, h + 0.001], [W, r.y0 + dep * 0.16, h + 0.001], [0, r.y0 + dep * 0.16, h + 0.001]], 'rgba(16,22,40,.16)'); // Kehle
        if (p.detail) p.poly([[0, r.y0 + dep, h + 0.001], [W, r.y0 + dep, h + 0.001]], null, { stroke: 'rgba(255,255,255,.28)', lw: 0.6, open: true });
        if (aisle) for (let sx = 2; sx < W; sx += 4) { // Treppengang: hellere Stufen mit gelber Kante, Mittelhandlauf
          p.poly([[sx - 0.27, r.y0, h + 0.002], [sx + 0.27, r.y0, h + 0.002], [sx + 0.27, r.y0 + dep, h + 0.002], [sx - 0.27, r.y0 + dep, h + 0.002]], shade(tread, 0.1));
          if (p.detail) { p.poly([[sx - 0.27, r.y0 + dep * 0.5, h + 0.003], [sx + 0.27, r.y0 + dep * 0.5, h + 0.003]], null, { stroke: shade(tread, -0.14), lw: 0.5, open: true }); p.face(sx - 0.27, r.y0, 0.54, dep, 'front', 0, 0.54, h - 0.04, h, A.yellow); }
        }
        const row = xs.filter((x) => !inVom(x, i));
        if (mat === 'wood') p.box(0.05, r.y0 + dep * 0.35, W - 0.1, dep * 0.4, h, 0.14, cols[i % 2], { line: false, hi: false, ao: false, tex: p.detail ? 'grain' : null });
        else seatBand(p, row, r.y0 + dep * 0.52, h, rowCol(cols, i), Math.min(sw, dep * 0.7));
        if (aisle && p.detail && i < nV - 1) for (let sx = 2; sx < W; sx += 4) { // Handlauf-Segment zur nächsten Stufe
          const n2 = rows[i + 1]; p.poly([[sx, r.y0 + dep * 0.5, h + 0.42], [sx, n2.y0 + dep * 0.5, n2.z + 0.42]], null, { stroke: '#d9dde2', lw: 0.8, open: true, bias: 0.01 });
          p.poly([[sx, r.y0 + dep * 0.5, h], [sx, r.y0 + dep * 0.5, h + 0.42]], null, { stroke: '#aab1ba', lw: 0.6, open: true, bias: 0.01 });
        }
        if (vom >= 0 && i === vom + 1) for (let sx = 2; sx < W; sx += 4) { // Mundloch: dunkle Öffnung, Wangen, Sturz bündig mit Reihe vom, Geländer
          const r0 = rows[vom], fy = r.y0 + dep, z0 = rows[i + 1] ? rows[i + 1].z : base, zt = r0.z, a = sx - 0.5, b = sx + 0.5;
          p.poly([[a, fy, z0], [b, fy, z0], [b, fy, zt - 0.05], [a, fy, zt - 0.05]], '#191d26', { bias: 0.02 });
          p.poly([[a + 0.06, fy, z0], [b - 0.06, fy, z0], [b - 0.06, fy, z0 + (zt - z0) * 0.35], [a + 0.06, fy, z0 + (zt - z0) * 0.35]], 'rgba(255,214,150,.10)', { bias: 0.021 });
          for (const wx of [a, b - 0.06]) p.box(wx, r0.y0, 0.06, fy - r0.y0, z0, zt - z0 + 0.02, MAT[1], { line: false, hi: false, ao: false, bias: 0.02 });
          p.box(a, fy - 0.08, b - a, 0.08, zt - 0.05, 0.07, MAT[1], { line: false, hi: false, ao: false });
          if (p.detail) p.poly([[a, fy - 0.02, zt + 0.3], [b, fy - 0.02, zt + 0.3]], null, { stroke: '#d9dde2', lw: 0.8, open: true, bias: 0.03 });
        }
      });
    });
    aufstock2D(p, def, o, H0, cols);
    if (!level) {
      // Brüstung vorne: Betonmauer mit dunkler Sponsorfläche und Geländer obendrauf
      const fh = Math.min(pr.rise * 0.9, 0.42);
      p.group(W / 2, D + 0.01, () => {
        p.face(0, 0, W, D, 'front', 0, W, 0, fh, (lit) => (lit ? shade(MAT[2], 0.06) : shade(MAT[2], -0.12)));
        if (W >= 3) p.face(0, 0, W, D, 'front', 0.15, W - 0.15, fh * 0.22, fh * 0.86, mat === 'wood' ? '#5c4630' : '#262b33', { text: p.detail ? (def.sponsor || 'MATCHDAY') : '', textColor: mat === 'wood' ? '#e8dcc8' : '#f1f0ec', size: 5.5 });
        if (p.detail) { p.poly([[0, D - 0.02, fh + 0.24], [W, D - 0.02, fh + 0.24]], null, { stroke: '#cfd4da', lw: 0.9, open: true }); for (let x = 0.5; x < W; x += 1) p.poly([[x, D - 0.02, fh], [x, D - 0.02, fh + 0.24]], null, { stroke: '#aab1ba', lw: 0.6, open: true }); }
      });
      return;
    }
    // Oberrang: LED-Fascia in Vereinsfarbe an der auskragenden Vorderkante, Schatten in der Lücke darunter, schlanke Stützen
    const fr = rows[rows.length - 1], fz0 = base - 0.14, fd = p.dir(0, 1), front = fd[0] + fd[1] > 0;
    p.group(W / 2, lip + 0.002, () => {
      if (front && p.lod < 2) {
        const zb = belowZ(def, W, D, o.z, lip), zc = belowZ(def, W, D, o.z, lip - 0.14);
        for (const [a, b, al] of shadeBands(zb, fz0)) p.face(0, 0, W, lip, 'front', 0, W, a, b, `rgba(26,34,64,${al})`);
        p.poly([[0, lip, zb + 0.01], [W, lip, zb + 0.01], [W, Math.min(D, lip + dep * 0.75), zb + 0.01], [0, Math.min(D, lip + dep * 0.75), zb + 0.01]], 'rgba(26,34,64,.10)');
        for (let x = 1; x < W; x += 2) if (W < 4 || Math.abs((x % 4) - 2) > 0.5) p.cyl(x, lip - 0.14, zc, 0.05, fz0 - zc, '#d7dbe5', { top: '#eef0f5' });
      }
      p.face(0, 0, W, lip, 'front', 0, W, fz0, fr.z, team.main, { text: W >= 3 ? (def.sponsor || 'MATCHDAY') : '', textColor: '#ffffff', size: 6.5 });
      p.face(0, 0, W, lip, 'front', 0, W, fr.z - 0.05, fr.z, '#ffffff');
      p.face(0, 0, W, lip, 'front', 0, W, fz0, fz0 + 0.04, shade(team.main, -0.35));
    });
  },
  // Eckschüssel: die Reihen der beiden angrenzenden Blöcke laufen als Superellipsen-Bögen um die Spielfeldecke (Innenecke = lokal
  // (W, D), Fronten nach +x und +y). Reihe i hat exakt Höhe und Tiefe der i-ten Reihe eines gleich tiefen Blocks (auch als Oberrang),
  // die Bögen treffen die Nahtkanten x = W / y = D rechtwinklig. Rückwände liegen außen (−x/−y). Alles bleibt im Footprint.
  // Zeichenreihenfolge exakt je Ansicht: entfernte Rückwände → zwei Hälften (Diagonale als Grenze) → nahe Rückwände.
  corner(p, def, o) {
    const W = p.W, D = p.D, B = bowlProfile(def, W, D), { rows, H0, wall, level, base, terr, X, dx, dy, S, back } = B, rB = rows[0].r1;
    const mat = def.mat || 'concrete', MAT = matOf(mat), team = teamOf(o);
    const grass = def.mat === 'grass', tc = [grass ? T.grass.a : '#ece8e0', grass ? T.grass.b : '#e3ded5'];
    const stepC = (i) => (terr ? tc[i % 2] : MAT[0]);
    const wallC = terr ? (mat === 'modern' ? '#3b4262' : '#cfc9bd') : mat === 'glass' ? A.glassDark : MAT[2];
    const cols = mat === 'wood' && !def.color ? [shade(A.wood, -0.05), shade(A.wood, 0.1)] : seatColors(o, def);
    if (!level) p.shadow(0.02);
    const cam = [[1, 1], [1, -1], [-1, 1], [-1, -1]].find(([a, b]) => { const d = p.dir(a, b); return d[0] > 0 && d[1] > 0; });
    const fx = cam[0] > 0, fy = cam[1] > 0, Q = Math.PI / 4, N = p.detail ? 8 : 4;
    const span = { x: [0, Q], y: [Q, 2 * Q] };
    const curve = (r, h) => (r <= 1e-6 ? [[0, 0]] : bowlCurve(r, span[h][0], span[h][1], N)).map(([u, v]) => X(u, v));
    const flatPoly = (pts, z, c) => p.poly(pts.map((q) => [q[0], q[1], z]), c, { stroke: c, lw: 0.7 });
    const riser = (r, z0, z1, h, c, ro) => { if (r <= 1e-6) return; const cv = curve(r, h); for (let j = 0; j < cv.length - 1; j++) { const a = cv[j], b = cv[j + 1]; let nx = b[1] - a[1], ny = -(b[0] - a[0]); if (nx + ny < 0) { nx = -nx; ny = -ny; } vquad(p, a, b, z0, z1, c, nx, ny, ro); } };
    const sw = Math.min(0.34, B.dep * 0.7), deckC = terr ? tc[0] : shade(MAT[1], -0.04), fo = { team, col: wallC, mat, lv: level, night: o.night };
    const zb = level ? belowZ(def, S, S, o.z, S - rows[rows.length - 1].r0 * B.dep) : 0;
    const drawHalf = (h) => {
      const vis = h === 'x' ? fx : fy, last = rows.length - 1;
      const deck = () => { const c = curve(rB, h); c.push(X(rB, rB)); flatPoly(c, rows[0].z, deckC); };
      const tread = (i) => { const r = rows[i]; flatPoly([...curve(r.r1, h), ...curve(Math.max(0, r.r0), h).reverse()], r.z, stepC(i)); };
      if (vis) {
        deck();
        for (let i = 0; i <= last; i++) {
          const r = rows[i], nx = rows[i + 1];
          tread(i);
          if (nx) riser(r.r0, nx.z, r.z, h, stepC(i));
          else if (!level) riser(r.r0, 0, r.z, h, stepC(i));
          if (p.lod >= 2 || terr) continue;
          if (!p.closeUp) { // durchgehendes, gebogenes Sitzband (Sitzfläche + Lehne), Gang auf der Diagonalen ausgespart
            const rs = r.r1 - 0.52, c = rowCol(cols, i), gap = 0.07, sp = h === 'x' ? [0, Q - gap] : [Q + gap, 2 * Q];
            const cv = (rr) => bowlCurve(rr, sp[0], sp[1], N).map(([u, v]) => X(u, v));
            const ro = rs + 0.34, ri = rs - 0.34, rb = rs + 0.42;
            flatPoly([...cv(ro), ...cv(ri).reverse()], r.z + 0.13, shade(c, 0.04));
            const bk = cv(rb); for (let j = 0; j < bk.length - 1; j++) { const a = bk[j], b = bk[j + 1]; let nx = b[1] - a[1], ny = -(b[0] - a[0]); if (nx + ny < 0) { nx = -nx; ny = -ny; } vquad(p, a, b, r.z + 0.1, r.z + 0.4, c, nx, ny); }
            flatPoly([...cv(rb + 0.08), ...cv(rb).reverse()], r.z + 0.4, shade(c, 0.22));
            continue;
          }
          const ss = bowlSeats(r.r1 - 0.52, X, dx, dy).filter((s) => s.half === h).sort((a, b) => p.depthOf(a.x, a.y) - p.depthOf(b.x, b.y));
          for (const s of ss) seatR(p, s.x, s.y, r.z, s.nx, s.ny, rowCol(cols, i), sw);
        }
        if (level) { // Fascia + Schatten + Stützen an der gebogenen Vorderkante
          const r0 = rows[last].r0, fz0 = base - 0.14, fz1 = rows[last].z;
          if (p.lod < 2) {
            for (const [a, b, al] of shadeBands(zb, fz0)) riser(r0, a, b, h, `rgba(26,34,64,${al})`, { flat: true });
            const t = h === 'x' ? Q * 0.45 : Q * 1.55, [cu, cv] = bowlPt(r0 + 0.3, t), [cx, cy] = X(cu, cv);
            const zc = belowZ(def, S, S, o.z, S - (r0 + 0.3) * B.dep);
            p.cyl(cx, cy, zc, 0.05, fz0 - zc, '#d7dbe5', { top: '#eef0f5' });
          }
          riser(r0, fz0, fz1, h, team.main);
          riser(r0, fz1 - 0.05, fz1, h, '#ffffff', { flat: true });
          riser(r0, fz0, fz0 + 0.04, h, shade(team.main, -0.35), { flat: true });
        }
      } else {
        for (let i = last; i >= 0; i--) tread(i);
        deck();
      }
      // Stirnflächen an den Nahtkanten (werden von einem angrenzenden Block verdeckt)
      rows.forEach((r, i) => {
        const r0 = Math.max(0, r.r0), z0 = level ? base : 0;
        if (h === 'y' && fx) vquad(p, [W, D - r.r1 * dy], [W, D - r0 * dy], z0, r.z, stepC(i), 1, 0);
        if (h === 'x' && fy) vquad(p, [W - r.r1 * dx, D], [W - r0 * dx, D], z0, r.z, stepC(i), 0, 1);
      });
    };
    const zw = level ? -0.42 : 0, b2 = back + wall, ledgeC = shade(MAT[1], -0.08);
    const ledge = (pts, rail) => { if (back <= 0) return; flatPoly(pts, 0.01, ledgeC); p.box(...rail, 0.01, 0.16, team.main, { line: false, hi: false }); };
    const walls = wall > 0 ? [
      { far: fy, r: [0, 0, W, b2], draw: () => { ledge([[0, 0], [W, 0], [W, back], [back, back]], [0, 0.03, W, 0.04]); p.box(back, back, W - back, wall, zw, H0 - zw, wallC); facade(p, back, back, W - back, wall, 'back', W - back, H0, fo); parapet(p, back, back, W - back, wall, W - back, rows[0].z + 0.46, H0, team, o.night); } },
      { far: fx, r: [0, b2, b2, D], draw: () => { ledge([[0, 0], [back, back], [back, D], [0, D]], [0.03, 0, 0.04, D]); p.box(back, b2, wall, D - b2, zw, H0 - zw, wallC); facade(p, back, b2, wall, D - b2, 'left', D - b2, H0, fo); if (p.detail && H0 - rows[0].z > 0.7) { const pd = p.dir(1, 0); if (pd[0] + pd[1] > 0) p.face(back, b2, wall, D - b2, 'right', 0, D - b2, rows[0].z + 0.46, H0 - 0.12, o.night ? '#ffe39a' : '#a8c4de'); } } },
    ] : [];
    const vr = (w) => { const a = p.w(w.r[0], w.r[1]), b = p.w(w.r[2], w.r[3]); return { vx0: Math.min(a[0], b[0]), vx1: Math.max(a[0], b[0]), vy0: Math.min(a[1], b[1]), vy1: Math.max(a[1], b[1]) }; };
    const E = 1e-6, behind = (a, b) => (a.vx1 <= b.vx0 + E ? true : b.vx1 <= a.vx0 + E ? false : a.vy1 <= b.vy0 + E);
    if (walls.length === 2 && behind(vr(walls[1]), vr(walls[0]))) walls.reverse();
    p.group(W / 2, D / 2, () => {
      for (const w of walls) if (w.far) w.draw();
      for (const h of (cam[0] - cam[1] > 0 ? ['x', 'y'] : ['y', 'x'])) drawHalf(h);
      for (const w of walls) if (!w.far) w.draw();
    });
  },
  // Stehplatz-Terrasse: Stufen ohne Sitze, Wellenbrecher. Gleiche Geometrie wie die Fans (standGeom).
  terrace(p, def, o) {
    const W = p.W, D = p.D, { n, dep, rise, H0, wall } = standGeom(def, W, D, true); p.shadow(0.02);
    const grass = def.mat === 'grass', modern = def.mat === 'modern';
    const c0 = grass ? T.grass.a : modern ? (def.accent ? shade(def.accent, 0.35) : '#e3e6ef') : '#ece8e0', c1 = grass ? T.grass.b : modern ? (def.accent || '#d6dbe8') : '#e3ded5';
    if (wall) { p.box(0, 0, W, wall, 0, H0, modern ? '#3b4262' : '#cfc9bd'); backRibs(p, 0, 0, W, wall, 'back', W, H0, modern ? '#3b4262' : '#cfc9bd'); }
    for (let i = 0; i < n; i++) {
      const ly = wall + i * dep, h = (n - i) * rise;
      p.group(W / 2, ly + dep / 2, () => {
        p.box(0, ly, W, dep, 0, h, grass ? { top: i % 2 ? c1 : c0, left: T.grass.side, right: shade(T.grass.side, -0.12) } : i % 2 ? c1 : c0);
        if (p.detail && !grass && i % 3 === 1) for (let x = 0.5; x < W - 0.5; x += 1.5) { p.box(x, ly + dep * 0.45, 0.8, 0.04, h, 0.3, A.steel, { line: false, hi: false }); }
      });
    }
    aufstock2D(p, def, o, n * rise, null);
  },
  stairs(p, def) {
    const W = p.W, D = p.D, n = Math.max(2, D * 3), rise = (def.height || D * 0.5) / n; p.shadow(0.02);
    for (let i = 0; i < n; i++) {
      const ly = (i / n) * D, h = (n - i) * rise;
      p.group(W / 2, ly + D / n / 2, () => {
        p.box(0.05, ly, W - 0.1, D / n, 0, h, A.concrete);
        p.face(0.05, ly, W - 0.1, D / n, 'front', 0, W - 0.1, h - 0.04, h, A.yellow);
      });
    }
  },
  // Weg als Teil (flach, 1×1, nie gedreht → lokal = Welt). Offene Kanten (kein Nachbar-Weg) bekommen Bordstein/Einfassung.
  path(p, def, o) {
    const W = p.W, D = p.D, sf = def.surface || 'cobble', ps = pathSet(o.state), X = o.x ?? 0, Y = o.y ?? 0;
    const nb = o.neighbors || { n: ps.has(X + ',' + (Y - 1)), s: ps.has(X + ',' + (Y + D)), w: ps.has((X - 1) + ',' + Y), e: ps.has((X + W) + ',' + Y) };
    const C = { dirt: ['#9d8463', '#947b5a'], gravel: ['#b5ad9e', '#aca493'], cobble: ['#8e8f8d', '#858684'], stone: ['#cbc6bb', '#c3bdb1'] }[sf] || ['#8e8f8d', '#858684'];
    const top = C[0], z = sf === 'dirt' ? 0.012 : 0.03, tex = sf === 'dirt' ? 'blotch' : null, ox = p.ox, oy = p.oy;
    p.push(-5e5, (ctx) => { // Fläche (unter allem anderen des Teils)
      const q = [p.P(0, 0, z), p.P(W, 0, z), p.P(W, D, z), p.P(0, D, z)];
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath();
      ctx.fillStyle = top; ctx.fill(); ctx.strokeStyle = top; ctx.lineWidth = 0.7; ctx.stroke();
      if (p.lod < 2) { if (tex) texFill(ctx, tex, 0.45, ox, oy); texFill(ctx, sf === 'stone' ? 'grain' : 'speckle', sf === 'gravel' ? 0.75 : sf === 'cobble' ? 0.25 : 0.4, ox, oy); }
    });
    if (p.lod >= 2) return;
    const line = (pts, c, lw) => p.poly(pts.map(([x, y]) => [x, y, z + 0.001]), null, { stroke: c, lw, bias: -4e5 });
    if (sf === 'cobble' && p.detail) { // Granit-Kleinpflaster im Reihenverband: 5 Reihen, versetzte Fugen, einzelne Steine heller/dunkler
      for (let r = 0; r < 5; r++) for (let i = -1; i < 4; i++) {
        const y0 = r * 0.2, x0 = i * 0.25 + (r % 2) * 0.125, h = hash(((X * 31 + Y * 17) * 97 + r * 7 + i) >>> 0);
        if (h > 0.62) { const xa = Math.max(0, x0 + 0.02), xb = Math.min(W, x0 + 0.23); if (xb > xa) p.poly([[xa, y0 + 0.02, z + 0.001], [xb, y0 + 0.02, z + 0.001], [xb, y0 + 0.18, z + 0.001], [xa, y0 + 0.18, z + 0.001]], h > 0.85 ? 'rgba(255,255,255,.09)' : 'rgba(0,0,0,.07)', { bias: -4.5e5 }); }
      }
      for (let r = 1; r < 5; r++) line([[0, r * 0.2], [W, r * 0.2]], 'rgba(40,40,44,.28)', 0.55);
      for (let r = 0; r < 5; r++) for (let i = 0; i <= 4; i++) { const x = i * 0.25 + (r % 2) * 0.125; if (x > 0.01 && x < W - 0.01) line([[x, r * 0.2], [x, r * 0.2 + 0.2]], 'rgba(40,40,44,.22)', 0.5); }
    } else if (sf === 'stone' && p.detail) { // große Platten 0,5 × 0,5 mit Fugen, leichte Tonvariation
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const h = hash(((X * 2 + i) * 131 + (Y * 2 + j) * 71) >>> 0); if (h > 0.5) p.poly([[i * 0.5, j * 0.5, z + 0.001], [i * 0.5 + 0.5, j * 0.5, z + 0.001], [i * 0.5 + 0.5, j * 0.5 + 0.5, z + 0.001], [i * 0.5, j * 0.5 + 0.5, z + 0.001]], h > 0.8 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.05)', { bias: -4.5e5 }); }
      line([[0.5, 0], [0.5, D]], 'rgba(60,55,50,.25)', 0.6); line([[0, 0.5], [W, 0.5]], 'rgba(60,55,50,.25)', 0.6);
    } else if (sf === 'dirt' && p.detail) { // ausgetretene Spur in der Mitte, Grasnarbe an offenen Rändern
      p.poly([[0.3, 0, z + 0.001], [0.7, 0, z + 0.001], [0.7, D, z + 0.001], [0.3, D, z + 0.001]].map((q, i) => (nb.n || nb.s ? q : [q[1] * W, q[0], q[2]])), 'rgba(70,52,34,.10)', { bias: -4.5e5 });
    }
    // Ränder
    const edges = [['n', [0, 0], [W, 0], [0, 1]], ['s', [0, D], [W, D], [0, -1]], ['w', [0, 0], [0, D], [1, 0]], ['e', [W, 0], [W, D], [-1, 0]]];
    for (const [k, a0, a1, n] of edges) {
      if (nb[k]) continue;
      const e = sf === 'dirt' ? 0.1 : 0.075, i0 = [a0[0] + n[0] * e, a0[1] + n[1] * e], i1 = [a1[0] + n[0] * e, a1[1] + n[1] * e];
      if (sf === 'dirt') { // Gras wächst unregelmäßig in den Pfad
        const pts = [[...a0, z + 0.002], [...a1, z + 0.002]]; const N = 6;
        for (let j = N; j >= 0; j--) { const t = j / N, jit = 0.35 + hash(((X * 13 + Y * 7) * 11 + j + k.charCodeAt(0)) >>> 0) * 0.9; pts.push([a0[0] + (a1[0] - a0[0]) * t + n[0] * e * jit, a0[1] + (a1[1] - a0[1]) * t + n[1] * e * jit, z + 0.002]); }
        p.poly(pts, mix(T.grass.a, '#8c8a5a', 0.35), { bias: -4.4e5 });
      } else if (sf === 'gravel') { // Holzeinfassung
        p.poly([[...a0, z + 0.025], [...a1, z + 0.025], [...i1, z + 0.025], [...i0, z + 0.025]], '#6e5539', { bias: -4.4e5 });
      } else { // Betonbordstein mit Fuge
        const kc = sf === 'stone' ? '#d9d5cc' : '#c4c0b8';
        p.poly([[...a0, z + 0.03], [...a1, z + 0.03], [...i1, z + 0.03], [...i0, z + 0.03]], kc, { bias: -4.4e5, stroke: kc, lw: 0.4 });
        p.poly([[...i0, z + 0.003], [...i1, z + 0.003]], null, { stroke: 'rgba(30,30,36,.35)', lw: 0.7, bias: -4.39e5 });
        const wn = p.dir(-n[0], -n[1]); if (wn[0] + wn[1] > 0) p.poly([[...a0, 0], [...a1, 0], [...a1, z + 0.03], [...a0, z + 0.03]], shade(kc, wn[0] > 0 ? -0.3 : -0.12), { bias: -4.38e5 });
      }
    }
  },
  // Eingang mit Drehkreuzen und Torbogen-Schild
  // Stadiontor / Einlassplaza: Betonpfeiler + Stahlträger mit Schriftzug, Drehkreuz-Reihe, Kassenfenster, Pflaster
  entrance(p, def, o) {
    const W = p.W, D = p.D, tm = teamOf(o), glass = def.glass;
    p.box(0, 0, W, D, 0, 0.03, { top: '#bdb9b1', left: '#99958d', right: '#7f7b74' }, { line: false, hi: false, tex: p.detail ? 'speckle' : null, texA: 0.18 });
    const PH = Math.max(1.6, (def.height || 2.5) - 0.9), pw = W >= 4 ? 0.42 : 0.22, pc = glass ? { top: '#9aa1a9', left: '#a9c2d4', right: '#5f7d94' } : { top: A.concrete, left: A.concrete, right: shade(A.concrete, -0.25) };
    p.box(0.05, D / 2 - 0.22, pw, 0.44, 0.03, PH, pc, { tex: glass ? null : 'grain', texA: 0.14 });
    p.box(W - 0.05 - pw, D / 2 - 0.22, pw, 0.44, 0.03, PH, pc, { tex: glass ? null : 'grain', texA: 0.14 });
    const n = Math.max(1, Math.round(W) - 1);
    for (let i = 0; i < n; i++) {
      const cx = 0.5 + (i + 0.5) * ((W - 1) / n);
      p.group(cx, D / 2, () => turnstileUnit(p, cx, D / 2, 0.03));
    }
    const SH = W >= 4 ? 0.62 : 0.4;
    p.group(W / 2, D / 2 + 0.25, () => {
      p.box(0.02, D / 2 - 0.16, W - 0.04, 0.32, PH + 0.03, SH, { top: '#4a5059', left: glass ? '#2f3540' : tm.main, right: shade(glass ? '#2f3540' : tm.main, -0.28) }, { line: false });
      for (const side of ['front', 'back']) p.face(0.02, D / 2 - 0.16, W - 0.04, 0.32, side, 0.1, W - 0.14, PH + 0.1, PH + SH - 0.04, glass ? '#2f3540' : tm.main, { text: def.label || 'EINGANG', textColor: '#fbf6ea', size: W >= 4 ? 11 : 7 });
    }, PH);
  },
  // Gartentor (Start-Eingang): zwei Holzpfosten, Lattentor, kleines Schild
  gate(p, def, o) { // Gartentor: Holzpfosten, weißes Lattentor mit Querriegeln, kleines Vereinsschild
    const W = p.W, D = p.D, cy = D / 2, post = { top: shade(A.woodDark, 0.1), left: A.woodDark, right: shade(A.woodDark, -0.3) };
    p.box(0.04, cy - 0.06, 0.12, 0.12, 0, 0.62, post, { tex: 'grain' }); p.box(W - 0.16, cy - 0.06, 0.12, 0.12, 0, 0.62, post, { tex: 'grain' });
    p.group(W / 2, cy, () => {
      const n = 7, gw = W - 0.36; for (let i = 0; i < n; i++) { const x = 0.18 + i * gw / n; p.box(x + 0.01, cy - 0.015, gw / n - 0.035, 0.03, 0.06, 0.46 + (i % 2 ? 0.03 : 0), { top: '#efede6', left: '#e6e3da', right: '#b9b6ae' }, { line: false, hi: false, ao: false }); }
      for (const z of [0.15, 0.4]) p.box(0.16, cy - 0.03, W - 0.32, 0.02, z, 0.05, '#d9d5cb', { line: false, hi: false, ao: false });
    });
    if (p.detail) p.at(W - 0.1, cy, 0.78, (ctx, x, y) => badge(ctx, x, y, p.hw * 0.13, '#f1f0ec', teamOf(o).main, '⚽'), { bias: 0.2 });
  },
  turnstile(p, def, o) { // Drehkreuzanlage: Edelstahl-Drehkreuze mit Ticketlesern, Trenngitter, Vordach in Vereinsfarbe
    const W = p.W, D = p.D, tm = teamOf(o);
    p.box(0, 0, W, D, 0, 0.03, { top: '#bdb9b1', left: '#99958d', right: '#7f7b74' }, { line: false, hi: false, tex: p.detail ? 'speckle' : null, texA: 0.18 });
    for (let i = 0; i < W; i++) p.group(i + 0.5, D / 2, () => turnstileUnit(p, i + 0.5, D / 2, 0.03));
    if (W >= 2) { for (const x of [0.05, W - 0.09]) p.box(x, D / 2 - 0.3, 0.04, 0.04, 0.03, 1.1, A.steel, { line: false, hi: false, ao: false }); p.box(0, D / 2 - 0.34, W, 0.62, 1.13, 0.06, { top: tm.main, left: shade(tm.main, -0.1), right: shade(tm.main, -0.3) }, { line: false, hi: false }); }
  },
  // Kassenhäuschen
  ticket(p, def, o) {
    const W = p.W, D = p.D; p.shadow(0.08);
    p.group(W / 2, D / 2, () => {
      p.box(0.15, 0.15, W - 0.3, D - 0.3, 0, 1.5, '#fff6e6');
      p.face(0.15, 0.15, W - 0.3, D - 0.3, 'front', 0.2, W - 0.5, 0.75, 1.2, A.glass);
      p.face(0.15, 0.15, W - 0.3, D - 0.3, 'front', 0.1, W - 0.4, 0.55, 0.65, A.coral);
      p.box(0.05, 0.05, W - 0.1, D - 0.1, 1.5, 0.14, A.coral);
      p.face(0.05, 0.05, W - 0.1, D - 0.1, 'front', 0.1, W - 0.2, 1.52, 1.62, '#ffffff');
      p.at(W / 2, D / 2, 1.9, (ctx, x, y) => ticketIcon(ctx, x, y, p.hw * 0.4), { bias: 0.1 });
    });
  },
  // Kiosk: Variante über def.variant oder drawKey 'kiosk:bier'
  kiosk(p, def, o) { // Imbissbude/Wagen: Paneelwände, Verkaufsklappe mit Tresen, Markise, Leuchtschild, Menütafel; Wagen mit Rädern + Deichsel
    const W = p.W, D = p.D, v = o.variant || 'wurst', tm = teamOf(o);
    const pal = { wurst: ['#b8463d', '#ece9e2'], bier: ['#c9952e', '#ece9e2'], brezel: ['#a86a35', '#ece5d6'], pommes: ['#c9a22e', '#b8463d'], kaffee: ['#5d4a3c', '#ece9e2'], eis: ['#c97895', '#ece9e2'] }[v] || ['#3f7f6a', '#ece9e2'];
    const wagon = o.wagon || def.wagon, z0 = wagon ? 0.32 : 0, brick = def.brick, H = 1.25, wall = brick ? A.brick : (wagon ? '#e9e7e1' : '#dcd6ca');
    p.group(W / 2, D / 2, () => {
      if (wagon) { for (const wx of [0.28, W - 0.28]) p.at(wx, D - 0.14, 0.15, (ctx, x, y) => { const r = p.hw * 0.13; ctx.fillStyle = '#1b1d22'; ctx.beginPath(); ctx.ellipse(x, y, r * 0.8, r, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#9aa0a8'; ctx.beginPath(); ctx.ellipse(x, y, r * 0.35, r * 0.45, 0, 0, TAU); ctx.fill(); }, { bias: 0.6 }); p.box(W - 0.04, D / 2 - 0.03, 0.04, 0.06, 0.18, 0.05, A.steelDark, { line: false }); p.box(0.15, 0.2, W - 0.3, D - 0.4, 0.05, z0 - 0.05, '#3b3f46', { line: false, hi: false }); }
      p.box(0.08, 0.12, W - 0.16, D - 0.24, z0, H, { top: '#8f949b', left: wall, right: shade(wall, -0.26) }, { tex: brick ? 'stripes' : 'grain', texA: brick ? 0.9 : 0.15 });
      // Verkaufsöffnung (warm beleuchtetes Inneres) + Tresen
      p.face(0.08, 0.12, W - 0.16, D - 0.24, 'front', 0.12, W - 0.28, z0 + 0.55, z0 + 1.02, light().night > 0.3 ? '#f3c776' : '#4a3a30');
      p.face(0.08, 0.12, W - 0.16, D - 0.24, 'front', 0.12, W - 0.28, z0 + 0.55, z0 + 0.62, '#2a2420');
      p.box(0.06, D - 0.2, W - 0.12, 0.14, z0 + 0.52, 0.05, '#a7adb5', { line: false, hi: false, ao: false });
      if (p.detail) p.face(0.08, 0.12, W - 0.16, D - 0.24, 'right', 0.15, D - 0.45, z0 + 0.6, z0 + 1.0, '#272a30', { text: v === 'bier' ? 'BIER 4,50' : v === 'kaffee' ? 'KAFFEE 2,–' : v === 'eis' ? 'EIS 1,80' : v === 'brezel' ? 'BREZN 2,50' : 'WURST 3,50', textColor: '#f1ead8', size: 3.8 });
      // Markise mit Streifen, leicht hängend
      const n = Math.max(4, Math.round(W * 5)), aw = (W - 0.08) / n;
      for (let i = 0; i < n; i++) p.poly([[0.04 + i * aw, D - 0.14, z0 + H + 0.06], [0.04 + (i + 1) * aw, D - 0.14, z0 + H + 0.06], [0.04 + (i + 1) * aw, D + 0.0, z0 + H - 0.16], [0.04 + i * aw, D + 0.0, z0 + H - 0.16]], i % 2 ? pal[1] : pal[0], { bias: 0.4 });
      p.poly([[0.04, D, z0 + H - 0.16], [W - 0.04, D, z0 + H - 0.16], [W - 0.04, D, z0 + H - 0.22], [0.04, D, z0 + H - 0.22]], shade(pal[0], -0.15), { bias: 0.41 });
      // Leuchtschild auf dem Dach
      p.box(0.18, D / 2 - 0.1, W - 0.36, 0.06, z0 + H, 0.26, { top: '#2a2d33', left: pal[0], right: shade(pal[0], -0.3) }, { line: false, hi: false, ao: false });
      if (p.detail) p.face(0.18, D / 2 - 0.1, W - 0.36, 0.06, 'front', 0.04, W - 0.4, z0 + H + 0.03, z0 + H + 0.23, pal[0], { text: { wurst: 'BRATWURST', bier: 'BIER', brezel: 'BREZELN', pommes: 'POMMES', kaffee: 'KAFFEE', eis: 'EIS' }[v] || 'IMBISS', textColor: '#fbf6ea', size: 4.5 });
    });
  },
  toilet(p, def, o) { // WC-Haus: Putzfassade mit Sockel, zwei Türen (Damen/Herren) mit Piktogramm-Schildern, Lüftungsband, Flachdach mit Attika
    const W = p.W, D = p.D, gold = def.gold, wall = gold ? '#e6d6a8' : A.render, H = 1.55;
    p.group(W / 2, D / 2, () => {
      p.box(0.06, 0.08, W - 0.12, D - 0.16, 0, H, { top: '#8f949b', left: wall, right: shade(wall, -0.24) }, { tex: 'grain', texA: 0.15 });
      p.face(0.06, 0.08, W - 0.12, D - 0.16, 'front', 0, W - 0.12, 0, 0.18, shade(wall, -0.18));
      p.face(0.06, 0.08, W - 0.12, D - 0.16, 'right', 0, D - 0.16, 0, 0.18, shade(wall, -0.18));
      p.box(0.03, 0.05, W - 0.06, D - 0.1, H, 0.08, gold ? A.gold : '#9aa1a9', { line: false, hi: false, ao: false });
      const doors = Math.max(2, Math.round(W)), dw = (W - 0.3) / doors;
      for (let i = 0; i < doors; i++) { const u = 0.15 + i * dw; p.face(0.06, 0.08, W - 0.12, D - 0.16, 'front', u + dw * 0.22, u + dw * 0.78, 0, 1.02, i < doors / 2 ? '#4f6f86' : '#6a5a72'); p.face(0.06, 0.08, W - 0.12, D - 0.16, 'front', u + dw * 0.3, u + dw * 0.7, 1.12, 1.34, '#f1f0ec', { text: i < doors / 2 ? 'DAMEN' : 'HERREN', textColor: '#2d3340', size: 3.2 }); }
      p.face(0.06, 0.08, W - 0.12, D - 0.16, 'right', 0.15, D - 0.3, 1.2, 1.38, '#3d434b');
      if (p.detail) p.at(W / 2, D - 0.1, H + 0.42, (ctx, x, y) => badge(ctx, x, y, p.hw * 0.2, '#f1f0ec', '#2f5f8f', 'WC'), { bias: 0.5 });
    });
  },
  fanshop(p, def, o) { // Fanshop: Glasfront mit Trikot-Puppen, Vereinsfarben-Blende mit Schriftzug, Betonsockel
    const W = p.W, D = p.D, tm = teamOf(o), H = 1.75;
    p.group(W / 2, D / 2, () => {
      p.box(0.06, 0.06, W - 0.12, D - 0.12, 0, H, { top: '#8f949b', left: '#d7d4cd', right: '#a9a8a3' }, { tex: 'grain', texA: 0.15 });
      const glass = (lit) => (lit ? '#9fb7c8' : '#56728a');
      p.face(0.06, 0.06, W - 0.12, D - 0.12, 'front', 0.15, W - 0.27, 0.12, 1.4, glass);
      p.face(0.06, 0.06, W - 0.12, D - 0.12, 'front', 0.15, W - 0.27, 0.95, 1.4, 'rgba(225,238,246,.35)');
      p.face(0.06, 0.06, W - 0.12, D - 0.12, 'right', 0.15, D - 0.27, 0.12, 1.4, glass);
      if (p.detail) for (let i = 0; i < Math.round(W * 1.5); i++) { const u = 0.4 + i * 0.6; if (u > W - 0.4) break; p.face(0.06, 0.06, W - 0.12, D - 0.12, 'front', u - 0.1, u + 0.1, 0.55, 1.0, i % 3 === 1 ? '#ecebe6' : tm.main); }
      p.box(0.02, 0.02, W - 0.04, D - 0.04, H, 0.32, { top: '#6f747b', left: tm.main, right: shade(tm.main, -0.28) }, { line: false, hi: false });
      p.face(0.02, 0.02, W - 0.04, D - 0.04, 'front', 0.15, W - 0.19, H + 0.05, H + 0.27, tm.main, { text: 'FANSHOP', textColor: '#fbf6ea', size: 7 });
    });
  },
  firstaid(p, def) { // Sanitätsstation: weißer Container mit rotem Kreuz-Schild, Glastür, Rampe
    const W = p.W, D = p.D, H = 1.45;
    p.group(W / 2, D / 2, () => {
      p.box(0.12, 0.12, W - 0.24, D - 0.24, 0, H, { top: '#9aa1a9', left: '#eceae4', right: '#b9bcc0' }, { tex: 'stripes', texA: 0.6 });
      p.face(0.12, 0.12, W - 0.24, D - 0.24, 'front', W / 2 - 0.42, W / 2 - 0.02, 0, 1.05, '#7f9cb2');
      p.face(0.12, 0.12, W - 0.24, D - 0.24, 'front', W / 2 + 0.1, W - 0.4, 0.55, 1.05, (lit) => (lit ? '#a9c2d4' : '#5f7d94'));
      p.box(0.08, 0.08, W - 0.16, D - 0.16, H, 0.06, '#c9ccd0', { line: false, hi: false, ao: false });
      p.box(W / 2 - 0.5, D - 0.12, 1.0, 0.12, 0, 0.06, A.concrete2, { line: false, hi: false });
      p.at(W / 2, D / 2, H + 0.32, (ctx, x, y) => { const s = p.hw * 0.2; ctx.fillStyle = '#f4f3ef'; ctx.fillRect(x - s, y - s, s * 2, s * 2); ctx.fillStyle = '#c8302c'; ctx.fillRect(x - s * 0.22, y - s * 0.75, s * 0.44, s * 1.5); ctx.fillRect(x - s * 0.75, y - s * 0.22, s * 1.5, s * 0.44); }, { bias: 0.3 });
    });
  },
  // Flutlicht: Stahl-Gittermast (Eckstiele, Diagonalen, Podest, Lampenrahmen zum Spielfeld gedreht), Holzmast (Funzel) oder LED-Säule
  floodlight(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 7, cx = W / 2, cy = D / 2, wood = def.mat === 'wood', modern = def.mat === 'modern';
    const pt = o.state?.world?.pitch, wx = (o.x ?? 0) + W / 2, wy = (o.y ?? 0) + D / 2;
    let ax = 1, ay = 1; if (pt) { ax = pt.x + pt.w / 2 - wx; ay = pt.y + pt.h / 2 - wy; const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l; }
    const rotW = (x, y) => { switch (((o.rot || 0) & 3)) { case 1: return [y, -x]; case 2: return [-x, -y]; case 3: return [-y, x]; default: return [x, y]; } }; // Welt → lokal
    const [lax, lay] = rotW(ax, ay), tx = -lay, ty = lax;        // lokale Ziel- und Querrichtung
    const head = (ctx, z, half, rowsN, colsN, frame) => { // Lampenrahmen als Fläche quer zur Zielrichtung, leicht geneigt
      const P = (u, h) => p.P(cx + tx * u + lax * h * 0.25, cy + ty * u + lay * h * 0.25, z + h);
      const q = [P(-half, 0), P(half, 0), P(half, rowsN * 0.32), P(-half, rowsN * 0.32)];
      ctx.fillStyle = frame; ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); ctx.fill();
      const on = light().night > 0.2 || light().dusk > 0.5;
      for (let j = 0; j < rowsN; j++) for (let i = 0; i < colsN; i++) { const u = -half + (i + 0.5) * (2 * half) / colsN, [lx, ly] = P(u, (j + 0.5) * 0.32); ctx.fillStyle = on ? '#fffbe8' : '#dfe3e6'; ctx.beginPath(); ctx.ellipse(lx, ly, p.hw * 0.05, p.hh * 0.09, 0, 0, TAU); ctx.fill(); }
    };
    if (wood) {
      p.cyl(cx, cy, 0, 0.05, H, A.woodDark, { bias: 0.1 });
      p.at(cx, cy, H, (ctx, x, y) => { ctx.strokeStyle = A.woodDark; ctx.lineWidth = 1.6; const [ex, ey] = p.P(cx + tx * 0.32, cy + ty * 0.32, H - 0.15), [fx, fy] = p.P(cx - tx * 0.32, cy - ty * 0.32, H - 0.15); ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(fx, fy); ctx.stroke(); }, { bias: 0.15 });
      p.at(cx, cy, H, (ctx) => head(ctx, H - 0.1, 0.28, 1, 2, '#3d424b'), { bias: 0.2 });
      return;
    }
    if (modern) { // LED-Säule: konische Betonsäule, schräger LED-Balken
      p.box(cx - 0.5, cy - 0.5, 1, 1, 0, 0.18, A.concrete2, { tex: 'grain', texA: 0.15 });
      p.at(cx, cy, 0.18, (ctx, x, y) => { const zh = p.zh, b = p.hw * 0.2, t = p.hw * 0.1, g = ctx.createLinearGradient(x - b, 0, x + b, 0); g.addColorStop(0, '#e3e5e8'); g.addColorStop(1, '#8e949c'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - b, y); ctx.lineTo(x - t, y - (H - 1.4) * zh); ctx.lineTo(x + t, y - (H - 1.4) * zh); ctx.lineTo(x + b, y); ctx.closePath(); ctx.fill(); }, { bias: 0.1 });
      p.at(cx, cy, H, (ctx) => head(ctx, H - 1.6, 0.48, 5, 6, '#2a2f37'), { bias: 0.2 });
      return;
    }
    // Gittermast
    p.box(cx - 0.32, cy - 0.32, 0.64, 0.64, 0, 0.12, A.concrete2, { tex: 'grain', texA: 0.15 });
    const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]], b0 = 0.24, b1 = 0.08, z0 = 0.12, zt = H - 0.9;
    const L = (i, z) => { const f = (z - z0) / (zt - z0), w = b0 + (b1 - b0) * f, [sx, sy] = legs[i]; return [cx + sx * w, cy + sy * w, z]; };
    p.at(cx, cy, 0, (ctx) => {
      const dk = (i) => { const d = p.dir(legs[i][0], legs[i][1]); return d[0] + d[1]; };
      const order = [0, 1, 2, 3].sort((a, b) => dk(a) - dk(b)), seg = Math.max(4, Math.round((zt - z0) / 0.8));
      const line = (a, b, c, lw) => { const A1 = p.P(...a), B1 = p.P(...b); ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(A1[0], A1[1]); ctx.lineTo(B1[0], B1[1]); ctx.stroke(); };
      ctx.lineCap = 'round';
      for (const i of order) { const back = dk(i) < 0; line(L(i, z0), L(i, zt), back ? '#5a626d' : '#9aa3ad', back ? 0.9 : 1.2); }
      // Diagonalen auf allen vier Seiten (hinten dunkler)
      for (let f = 0; f < 4; f++) { const i = f, j = (f + 1) % 4, mx = (legs[i][0] + legs[j][0]) / 2, my = (legs[i][1] + legs[j][1]) / 2, d = p.dir(mx, my), back = d[0] + d[1] < 0;
        for (let k = 0; k < seg; k++) { const za = z0 + (zt - z0) * k / seg, zb = z0 + (zt - z0) * (k + 1) / seg; line(L(k % 2 ? i : j, za), L(k % 2 ? j : i, zb), back ? 'rgba(80,88,98,.7)' : '#8a939d', back ? 0.5 : 0.65); } }
    }, { bias: 0.1 });
    p.at(cx, cy, H, (ctx) => { // Podest + Lampenrahmen (4 × 6 Strahler)
      const pl = [[-0.34, -0.34], [0.34, -0.34], [0.34, 0.34], [-0.34, 0.34]].map(([a, b]) => p.P(cx + a, cy + b, zt));
      ctx.fillStyle = '#5a626d'; ctx.beginPath(); ctx.moveTo(pl[0][0], pl[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(pl[i][0], pl[i][1]); ctx.closePath(); ctx.fill();
      head(ctx, zt + 0.05, 0.5, 3, 6, '#30353d');
    }, { bias: 0.2 });
  },
  scoreboard(p, def, o) { // Anzeigetafel: Stahlfachwerk-Stützen, schwarzes Gehäuse, LED-Feld mit Spielstand + Uhr, Rückseite Wartungsgitter
    const W = p.W, D = p.D, H = def.height || 2.6, big = def.led || o.variant === 'led', bh = big ? 1.8 : 1.3;
    for (const x of [0.3, W - 0.46]) p.box(x, D / 2 - 0.08, 0.16, 0.16, 0, H, { top: '#6b737d', left: '#8b939c', right: '#5a616b' }, { line: false, hi: false });
    p.group(W / 2, D / 2 + 0.2, () => {
      p.box(0.05, D / 2 - 0.14, W - 0.1, 0.28, H, bh, { top: '#2a2d33', left: '#30343b', right: '#1f2227' }, { line: false });
      const sc = o.state?.match?.score || o.state?.score || [0, 0];
      p.face(0.05, D / 2 - 0.14, W - 0.1, 0.28, 'front', 0.1, W - 0.2, H + 0.1, H + bh - 0.1, '#0d0f12', { text: `HEIM ${sc[0]} : ${sc[1]} GAST`, textColor: '#ffcf5a', size: big ? 10 : 7 });
      p.face(0.05, D / 2 - 0.14, W - 0.1, 0.28, 'back', 0.1, W - 0.2, H + 0.1, H + bh - 0.1, '#3a3e45');
      p.face(0.05, D / 2 - 0.14, W - 0.1, 0.28, 'front', 0.1, W - 0.2, H + bh - 0.1, H + bh - 0.05, '#4a4f57');
    }, H);
  },
  // Dachsegment auf Stützen; transparent genug, damit Sitze darunter erahnbar bleiben (alpha via ctx)
  // Tribünendach: Stahl-Fachwerkträger (Untergurt, Obergurt, Diagonalen) an der Vorderkante, Trapezblech oder Lichtplatten, Membran
  roof(p, def, o) {
    const W = p.W, D = p.D, H = def.posts || (def.height > 2 ? def.height : 3.2), fabric = def.mat === 'fabric', metal = def.mat === 'metal';
    for (const [x, y] of [[0.08, 0.06], [W - 0.2, 0.06], ...(W > 5 ? [[W / 2 - 0.06, 0.06]] : [])]) p.box(x, y, 0.12, 0.12, 0, H + 0.35, { top: '#7a828c', left: '#9aa3ad', right: '#68707a' }, { line: false, hi: false });
    p.group(W / 2, D / 2, () => {
      const zF = H + 0.18, zB = H + 0.42;  // leicht nach vorn geneigt
      if (fabric) {
        const n = Math.max(2, Math.round(W / 2));
        for (let i = 0; i < n; i++) { const x0 = i * W / n, x1 = (i + 1) * W / n, xm = (x0 + x1) / 2; p.poly([[x0, 0, zB + 0.5], [x1, 0, zB + 0.5], [x1, D, zF], [x0, D, zF]], 'rgba(238,240,240,.9)'); p.poly([[x0, 0, zB + 0.5], [xm, D * 0.55, zF + 0.05], [x0, D, zF]], 'rgba(170,180,195,.35)', { bias: 0.01 }); p.poly([[xm, 0, zB + 0.75], [xm, D, zF + 0.2]], null, { stroke: '#9aa3ad', lw: 1, open: true }); }
        return;
      }
      // Dachhaut: Trapezblech (Rippen) bzw. Lichtplatten (transluzent)
      const skin = metal ? '#a9b1ba' : 'rgba(205,222,232,.55)';
      p.poly([[0, 0, zB], [W, 0, zB], [W, D, zF], [0, D, zF]], skin, { stroke: metal ? '#8f98a2' : 'rgba(235,244,250,.7)', lw: 0.6 });
      if (p.lod < 2) for (let x = metal ? 0.18 : 0.5; x < W; x += metal ? 0.18 : 0.5) p.poly([[x, 0, zB + 0.003], [x, D, zF + 0.003]], null, { stroke: metal ? 'rgba(60,66,76,.3)' : 'rgba(255,255,255,.55)', lw: metal ? 0.5 : 0.8, open: true });
      // Fachwerkträger vorne
      const fy = D - 0.02, seg = Math.max(3, Math.round(W * 2));
      p.poly([[0, fy, zF], [W, fy, zF]], null, { stroke: '#6b737d', lw: 1.4, open: true });
      p.poly([[0, fy, zF - 0.3], [W, fy, zF - 0.3]], null, { stroke: '#6b737d', lw: 1.1, open: true });
      if (p.lod < 2) for (let i = 0; i < seg; i++) { const xa = i * W / seg, xb = (i + 1) * W / seg; p.poly([[xa, fy, i % 2 ? zF : zF - 0.3], [xb, fy, i % 2 ? zF - 0.3 : zF]], null, { stroke: '#7d858f', lw: 0.7, open: true }); }
      p.face(0, 0, W, D, 'front', 0, W, zF - 0.06, zF, '#c9ced4');
    }, H);
  },
  // Parkplatz: Asphalt mit weißen Stellplatz-Markierungen (2,4 m × 4,8 m ≈ 1,2 × 2,4 Kacheln), Fahrgasse vorne; Parkwiese ohne Linien.
  parking(p, def, o) {
    const W = p.W, D = p.D, grass = def.surface === 'grass' || def.mat === 'grass', ox = p.ox, oy = p.oy;
    p.push(-5e5, (ctx) => {
      const q = [p.P(0, 0, 0.02), p.P(W, 0, 0.02), p.P(W, D, 0.02), p.P(0, D, 0.02)];
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath();
      const c = grass ? mix(T.grass.a, '#8f9a5a', 0.3) : T.asphalt.a; ctx.fillStyle = c; ctx.fill();
      if (p.lod < 2) { texFill(ctx, 'blotch', grass ? 0.3 : 0.25, ox, oy); texFill(ctx, grass ? 'blades' : 'speckle', grass ? 0.6 : 0.28, ox, oy); }
    });
    if (p.lod >= 2) return;
    const bayW = 1.2, rows = D >= 6 ? 2 : 1, bayD = Math.min(2.4, D * (rows === 2 ? 0.32 : 0.6)), n = Math.max(1, Math.floor(W / bayW)), x0 = (W - n * bayW) / 2;
    const ln = (pts) => p.poly(pts.map(([x, y]) => [x, y, 0.022]), null, { stroke: 'rgba(240,240,232,.85)', lw: 0.9, bias: -4e5 });
    const rowsY = rows === 2 ? [[0, 1], [D - bayD, -1]] : [[0, 1]];
    for (const [ry, dir] of rowsY) {
      if (!grass) { for (let i = 0; i <= n; i++) ln([[x0 + i * bayW, ry], [x0 + i * bayW, ry + bayD]]); ln([[x0, dir > 0 ? ry + bayD : ry], [x0 + n * bayW, dir > 0 ? ry + bayD : ry]]); }
      for (let i = 0; i < n; i++) {
        const h = hash(((o.variant || 7) * 131 + i * 17 + ry * 7) >>> 0); if (h < 0.28) continue;
        car(p, x0 + (i + 0.5) * bayW + (h - 0.5) * 0.08, ry + bayD / 2 + (hash(i * 3 + 1) - 0.5) * 0.1, CAR_COLS[Math.floor(hash(i * 29 + ry * 3 + (o.variant || 1)) * CAR_COLS.length)], 0.02, dir);
      }
    }
    if (!grass && p.detail) { // Fahrgasse: Richtungspfeil
      const ay = rows === 2 ? D / 2 : bayD + (D - bayD) / 2;
      p.poly([[W / 2 - 0.5, ay - 0.04, 0.022], [W / 2 + 0.3, ay - 0.04, 0.022], [W / 2 + 0.3, ay - 0.12, 0.022], [W / 2 + 0.55, ay, 0.022], [W / 2 + 0.3, ay + 0.12, 0.022], [W / 2 + 0.3, ay + 0.04, 0.022], [W / 2 - 0.5, ay + 0.04, 0.022]], 'rgba(240,240,232,.7)', { bias: -4e5 });
    }
  },
  busstop(p, def, o) {
    const W = p.W, D = p.D; p.shadow(0.06, 0.6);
    p.box(0, 0, W, D, 0, 0.06, T.plaza.a, { line: false, hi: false });
    p.box(0.15, 0.1, 0.08, 0.08, 0.06, 1.7, A.steel); p.box(W - 0.23, 0.1, 0.08, 0.08, 0.06, 1.7, A.steel);
    p.box(0.15, 0.1, W - 0.3, 0.06, 0.2, 1.4, A.glass);
    p.box(0.1, 0.05, W - 0.2, 0.55, 1.76, 0.08, A.sky2);
    p.box(0.3, 0.2, W - 0.6, 0.2, 0.06, 0.4, A.wood);
    p.cyl(W - 0.15, D - 0.2, 0.06, 0.04, 1.9, A.steel);
    p.at(W - 0.15, D - 0.2, 2.15, (ctx, x, y) => badge(ctx, x, y, p.hw * 0.26, A.yellow, '#2f9b4f', 'H'), { bias: 0.2 });
  },
  tram(p, def, o) {
    const W = p.W, D = p.D; railBed(p, W, D);
    p.group(W / 2, D / 2, () => vehicle(p, 0.2, D / 2 - 0.45, W - 0.4, 0.9, 1.6, '#ffffff', A.coral));
    p.box(0.2, D - 0.35, W - 0.4, 0.3, 0, 0.25, T.plaza.a);
  },
  train(p, def, o) {
    const W = p.W, D = p.D; p.shadow(0.02);
    p.box(0, 0, W, D, 0, 0.08, T.plaza.b, { line: false, hi: false });
    p.group(W / 2, D * 0.35, () => {
      p.box(0.3, 0.2, W - 0.6, D * 0.45, 0.08, 2.6, '#fff4e3');
      p.face(0.3, 0.2, W - 0.6, D * 0.45, 'front', 0.4, W - 1.0, 0.1, 2.0, A.glass);
      p.poly([[0.1, 0.0, 2.68], [W - 0.1, 0.0, 2.68], [W - 0.1, D * 0.45 + 0.4, 2.68], [0.1, D * 0.45 + 0.4, 2.68]], A.coral);
      p.at(W / 2, D * 0.45 + 0.2, 3.5, (ctx, x, y) => { const s = p.hw * 0.42; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill(); ctx.strokeStyle = A.ink; ctx.lineWidth = 1.2; ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s * 0.7); ctx.moveTo(x, y); ctx.lineTo(x + s * 0.5, y); ctx.stroke(); }, { bias: 0.3 });
    });
    p.group(W / 2, D * 0.8, () => vehicle(p, 0.2, D * 0.7, W - 0.4, 0.7, 1.5, '#ffffff', A.sky2));
  },
  vip(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 2.2; p.shadow(0.04);
    p.box(0.1, 0.1, W - 0.2, D - 0.2, 0, H, '#3b4262');
    p.group(W / 2, D / 2, () => {
      p.box(0, 0, W, D, H, 1.3, { top: '#f4f6fb', left: A.glass, right: A.glassDark });
      p.face(0, 0, W, D, 'front', 0, W, H + 1.2, H + 1.3, A.gold);
      p.face(0, 0, W, D, 'right', 0, D, H + 1.2, H + 1.3, A.gold);
      if (p.detail) for (let x = 0.5; x < W; x += 0.5) p.face(0, 0, W, D, 'front', x - 0.02, x + 0.02, H, H + 1.2, 'rgba(255,255,255,.7)');
      p.face(0, 0, W, D, 'front', 0.1, W - 0.1, H + 0.05, H + 0.35, A.gold, { text: 'VIP', textColor: '#3b4262', size: 7 });
    }, H);
  },
  tree(p, def, o) { // Laubbaum (Kastanie) aus geschichteten Blattwolken: Schattenseite unten rechts, Lichtkuppen oben links; ab und zu Nadelbaum
    const W = p.W, D = p.D, r = hash((o.variant ?? o.seed ?? 3) * 7 + 1), cx = W / 2, cy = D / 2, H = Math.max(2.5, (def.height || 2.5) * (0.82 + r * 0.3));
    const leaf = pick(A.leaf, r), dark = A.leafDark, lit = A.leafLit;
    if (def.kind === 'pine' || r > 0.82) {
      p.cyl(cx, cy, 0, 0.05, H * 0.25, A.trunk);
      p.at(cx, cy, 0, (ctx, x, y) => { const zh = p.zh, n = 6; for (let i = 0; i < n; i++) { const t = i / n, w = p.hw * (0.62 - t * 0.48), yb = y - (H * 0.18 + t * H * 0.72) * zh, ht = H * 0.26 * zh; ctx.fillStyle = shade(dark, 0.08 + t * 0.12); ctx.beginPath(); ctx.moveTo(x - w, yb); ctx.quadraticCurveTo(x, yb + w * 0.25, x + w, yb); ctx.lineTo(x, yb - ht); ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(255,255,220,.10)'; ctx.beginPath(); ctx.moveTo(x - w, yb); ctx.lineTo(x, yb - ht); ctx.lineTo(x - w * 0.2, yb + w * 0.05); ctx.closePath(); ctx.fill(); } }, { bias: 0.1 });
      return;
    }
    const tH = H * 0.34;
    p.at(cx, cy, 0, (ctx, x, y) => { // Stamm mit Rinden-Verlauf + zwei Äste
      const zh = p.zh, w = p.hw * 0.07, g = ctx.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, shade(A.trunk, 0.15)); g.addColorStop(1, shade(A.trunk, -0.35));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - w * 1.3, y); ctx.lineTo(x - w * 0.7, y - tH * zh); ctx.lineTo(x + w * 0.7, y - tH * zh); ctx.lineTo(x + w * 1.3, y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = shade(A.trunk, -0.1); ctx.lineWidth = w * 0.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y - tH * zh * 0.85); ctx.lineTo(x - p.hw * 0.22, y - tH * zh * 1.35); ctx.moveTo(x, y - tH * zh * 0.9); ctx.lineTo(x + p.hw * 0.2, y - tH * zh * 1.4); ctx.stroke();
    }, { bias: 0.05 });
    p.at(cx, cy, 0, (ctx, x, y) => { // Krone: ~11 Blattwolken in drei Tonlagen
      const zh = p.zh, R = p.hw * 0.62, yc = y - (tH + (H - tH) * 0.5) * zh, ry = (H - tH) * zh * 0.5;
      const blobs = []; for (let i = 0; i < 15; i++) { const a = hash(i * 13 + r * 997) * TAU, d = Math.sqrt(hash(i * 7 + r * 311)), bx = x + Math.cos(a) * R * 0.6 * d, by = yc + Math.sin(a) * ry * 0.72 * d; blobs.push([bx, by, R * (0.34 + hash(i * 5 + r * 77) * 0.2)]); }
      blobs.sort((a, b) => a[1] - b[1]);
      ctx.fillStyle = dark; for (const [bx, by, br] of blobs) { ctx.beginPath(); ctx.arc(bx + br * 0.18, by + br * 0.22, br, 0, TAU); ctx.fill(); }
      ctx.fillStyle = leaf; for (const [bx, by, br] of blobs) { ctx.beginPath(); ctx.arc(bx - br * 0.05, by - br * 0.05, br * 0.86, 0, TAU); ctx.fill(); }
      ctx.fillStyle = lit; for (const [bx, by, br] of blobs) if (bx < x + R * 0.1 && by < yc + ry * 0.15) { ctx.beginPath(); ctx.arc(bx - br * 0.28, by - br * 0.3, br * 0.48, 0, TAU); ctx.fill(); }
      if (p.lod < 1) { ctx.beginPath(); for (const [bx, by, br] of blobs) { ctx.moveTo(bx + br, by); ctx.arc(bx, by, br, 0, TAU); } texFill(ctx, 'grain', 0.55); }
    }, { bias: 0.1 });
  },
  hedge(p, def) { const W = p.W, D = p.D; p.shadow(0.05); p.box(0.08, 0.2, W - 0.16, D - 0.4, 0, 0.7, A.leaf[1]); },
  flowers(p, def, o) {
    const W = p.W, D = p.D; p.box(0.05, 0.05, W - 0.1, D - 0.1, 0, 0.22, A.woodDark);
    p.box(0.1, 0.1, W - 0.2, D - 0.2, 0.22, 0.02, '#9a6b46', { line: false, hi: false });
    const cs = [A.pink, A.yellow, '#ffffff', A.lilac, A.coral];
    for (let i = 0; i < W * D * 6; i++) { const rx = hash(i * 7 + (o.seed || 1)), ry = hash(i * 13 + 5); p.ball(0.15 + rx * (W - 0.3), 0.15 + ry * (D - 0.3), 0.34, 0.06, pick(cs, hash(i)), { bias: 0.01 }); }
  },
  flag(p, def, o) { // Fahnenmast (Alu, Kugel) mit Vereinsfahne im Wind
    const W = p.W, D = p.D, tm = teamOf(o), H = def.height || 3.2, t = o.t || 0, cx = W / 2, cy = D / 2;
    p.cyl(cx, cy, 0, 0.025, H, '#d4d7dc');
    p.at(cx, cy, H, (ctx, x, y) => {
      const s2 = p.hw, fw = s2 * 0.8, fh = s2 * 0.48, ph = (o.seed || o.variant || 0) * 1.7, wv = (u, d) => Math.sin(t * 4 + u * 5 + ph + d) * s2 * 0.05 * u;
      const band = (a, b, c) => { ctx.beginPath(); for (let i = 0; i <= 8; i++) { const u = i / 8; ctx.lineTo(x + u * fw, y + 1 + fh * a + wv(u, 0)); } for (let i = 8; i >= 0; i--) { const u = i / 8; ctx.lineTo(x + u * fw, y + 1 + fh * b + wv(u, 0.3)); } ctx.closePath(); ctx.fillStyle = c; ctx.fill(); };
      band(0, 1, tm.main); band(0.36, 0.64, tm.alt);
      ctx.fillStyle = 'rgba(10,14,30,.14)'; ctx.beginPath(); for (let i = 0; i <= 8; i++) { const u = i / 8; ctx.lineTo(x + u * fw, y + 1 + fh * 0.5 + wv(u, 0)); } for (let i = 8; i >= 0; i--) { const u = i / 8; ctx.lineTo(x + u * fw, y + 1 + fh + wv(u, 0.3)); } ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d6b44a'; ctx.beginPath(); ctx.arc(x, y - 1.2, 1.4, 0, TAU); ctx.fill();
    }, { bias: 0.2 });
  },
  statue(p, def, o) {
    const W = p.W, D = p.D, cx = W / 2, cy = D / 2, sc = Math.min(W, D), bronze = def.mat === 'bronze', c = bronze ? '#c98a4b' : A.gold; p.shadow(0.2);
    p.box(cx - 0.35 * sc, cy - 0.35 * sc, 0.7 * sc, 0.7 * sc, 0, 0.7 * sc, A.concrete);
    p.box(cx - 0.4 * sc, cy - 0.4 * sc, 0.8 * sc, 0.8 * sc, 0.7 * sc, 0.08, A.concrete2);
    if (bronze) p.face(cx - 0.35 * sc, cy - 0.35 * sc, 0.7 * sc, 0.7 * sc, 'front', 0.1, 0.7 * sc - 0.1, 0.25 * sc, 0.5 * sc, A.gold, { text: 'OPA HEINZ', textColor: '#6b4a32', size: 7 });
    p.at(cx, cy, 0.78 * sc, (ctx, x, y) => { const k = p.hw / 7 * sc; figure(ctx, x, y, k * 1.3, c, shade(c, 0.15), shade(c, -0.2), { arms: true, noShadow: true }); if (sc < 2) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + 3.2 * k * 1.3, y - 13 * k * 1.3, 1.4 * k * 1.3, 0, TAU); ctx.fill(); } }, { bias: 0.1 });
  },
  fence(p, def) { // Stabmattenzaun: Pfosten alle 1,25 m, Gitter halbtransparent
    const W = p.W, D = p.D, y = D / 2, h = 0.9;
    for (let x = 0; x <= W + 1e-6; x += 0.625) p.box(x - 0.02, y - 0.02, 0.04, 0.04, 0, h, '#4f5a50', { line: false, hi: false, ao: false });
    p.poly([[0, y, 0.02], [W, y, 0.02], [W, y, h - 0.03], [0, y, h - 0.03]], 'rgba(70,84,72,.32)');
    if (p.detail) for (let x = 0.1; x < W; x += 0.1) p.poly([[x, y, 0.02], [x, y, h - 0.03]], null, { stroke: 'rgba(60,72,62,.4)', lw: 0.35, open: true });
    p.poly([[0, y, h - 0.03], [W, y, h - 0.03]], null, { stroke: '#4f5a50', lw: 0.8, open: true });
  },
  // Fußballtor (weiß, Netz)
  goal(p, def) {
    const W = p.W, D = p.D, H = 1.25;
    if (D > W) { // längs y: Pfosten vorne/hinten, Netz nach −x
      const x = W * 0.62; p.shadow(0.2, 0.4);
      p.poly([[x, 0.1, H], [0.1, 0.25, H * 0.7], [0.1, D - 0.25, H * 0.7], [x, D - 0.1, H]], 'rgba(255,255,255,.35)');
      p.box(x, 0.06, 0.08, 0.08, 0, H, '#ffffff'); p.box(x, D - 0.14, 0.08, 0.08, 0, H, '#ffffff');
      p.box(x, 0.06, 0.08, D - 0.12, H, 0.08, '#ffffff');
      if (p.detail) for (let i = 1; i < D * 4; i++) p.poly([[x - 0.02, i / 4, 0], [x - 0.02, i / 4, H]], null, { stroke: 'rgba(255,255,255,.5)', lw: 0.6 });
      return;
    }
    p.shadow(0.1, 0.5);
    p.box(0.05, 0.1, 0.07, 0.07, 0, H, '#ffffff'); p.box(W - 0.12, 0.1, 0.07, 0.07, 0, H, '#ffffff');
    p.box(0.05, 0.1, W - 0.1, 0.07, H, 0.07, '#ffffff');
    if (p.detail) for (let i = 1; i < W * 4; i++) p.poly([[i / 4, 0.12, 0], [i / 4, 0.12, H]], null, { stroke: 'rgba(255,255,255,.55)', lw: 0.6 });
  },
  // Spielfeld: Spielfläche 110 × 64 m (FIFA-Rahmen) mittig im Footprint, Mähstreifen à 5,5 m über die ganze Länge, alle
  // Markierungen maßstäblich (Strafraum 16,5 × 40,32, Torraum 5,5 × 18,32, Kreis/Bögen r 9,15, Punkt 11 m, Eckbögen 1 m),
  // Tore 7,32 × 2,44 m mit Netz, Abnutzung in den Torräumen, Bandenring, Trainerbänke + Coaching-Zonen an der Seitenlinie v = 0.
  // Senkrechtes bleibt ≥ 1,5·Höhe vom Footprint-Rand (sonst würde eine Tribüne dahinter es überdecken).
  pitch(p, def, o) {
    const W = p.W, D = p.D, P = T.pitch, long = W >= D, Lp = long ? W : D, Wp = long ? D : W, tm = teamOf(o), ox = p.ox, oy = p.oy;
    const L = (u, v, z = 0) => (long ? [u, v, z] : [v, u, z]);                 // Spielfeld-Rahmen (u längs, v quer) → lokal
    const sm = Math.min(0.85, Wp * 0.11), fw = Wp - 2 * sm, flen = Math.min(Lp - 2.2, fw * 110 / 64), em = (Lp - flen) / 2, M = fw / 64;
    const u0 = em, u1 = Lp - em, v0 = sm, v1 = Wp - sm, vc = Wp / 2, uc = Lp / 2, Z = 0.05;
    const quad = (ua, va, ub, vb, c, z = Z + 0.001, bias = -4.9e5) => p.poly([L(ua, va, z), L(ub, va, z), L(ub, vb, z), L(ua, vb, z)], c, { bias });
    // Rasen + Unterbau
    p.push(-5e5, (ctx) => {
      const q = [p.P(0, 0, Z), p.P(W, 0, Z), p.P(W, D, Z), p.P(0, D, Z)];
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath();
      ctx.fillStyle = shade(P.a, -0.06); ctx.fill();
    });
    // Mähstreifen (ab der Mittellinie symmetrisch), außerhalb der Bande unge-streift und etwas matter
    const bu0 = u0 - 0.55, bu1 = u1 + 0.55, bv0 = 0.36, bv1 = Wp - 0.36, sw = 5.5 * M;
    const nS = Math.ceil((bu1 - uc) / sw);
    for (let k = -nS; k < nS; k++) { const a = Math.max(bu0, uc + k * sw), b = Math.min(bu1, uc + (k + 1) * sw); if (b > a) quad(a, bv0, b, bv1, (k & 1) ? P.a : P.b); }
    p.push(-4.8e5, (ctx) => { // Halm-Textur über allem Grün (weltverankert)
      const q = [p.P(0, 0, Z), p.P(W, 0, Z), p.P(W, D, Z), p.P(0, D, Z)];
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath();
      if (p.lod < 2) { texFill(ctx, 'blotch', 0.12, ox, oy); texFill(ctx, p.lod ? 'grain' : 'blades', p.lod ? 0.2 : 0.42, ox, oy); }
    });
    if (p.lod >= 2) return;
    // Abnutzung: Torraum, Elfmeterpunkt, Mittelkreis, Linienrichter-Spur
    const wear = (uc0, vc0, ru, rv, a) => { for (const [f, al] of [[1, 0.18], [0.66, 0.22], [0.36, 0.28]]) { const pts = []; for (let i = 0; i < 18; i++) { const t = i / 18 * TAU; pts.push(L(uc0 + Math.cos(t) * ru * f, vc0 + Math.sin(t) * rv * f, Z + 0.0015)); } p.poly(pts, `rgba(150,135,80,${al * a})`, { bias: -4.7e5 }); } };
    for (const [ug, sgn] of [[u0, 1], [u1, -1]]) { wear(ug + sgn * 3.2 * M, vc, 4.2 * M, 7.5 * M, 1); wear(ug + sgn * 11 * M, vc, 1.6 * M, 1.6 * M, 0.8); }
    wear(uc, vc, 3 * M, 2.4 * M, 0.5);
    quad(u0 + 2, v1 + 0.04, u1 - 2, v1 + 0.16, 'rgba(150,135,80,.12)', Z + 0.0015, -4.7e5);
    // Linien (12 cm, aber mind. ~1 px)
    const lw = 1.05, ln = (pts, closed) => p.poly(pts.map(([u, v]) => L(u, v, Z + 0.002)), null, { stroke: P.line, lw, bias: -4.6e5, open: !closed });
    const arc = (cu, cv, r, a0, a1, n = 28) => { const pts = []; for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * i / n; pts.push([cu + Math.cos(t) * r, cv + Math.sin(t) * r]); } return pts; };
    ln([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], true);
    ln([[uc, v0], [uc, v1]]);
    ln(arc(uc, vc, 9.15 * M, 0, TAU, 40), true);
    for (const [ug, sg] of [[u0, 1], [u1, -1]]) {
      const pa = 16.5 * M, ph = 20.16 * M, ga = 5.5 * M, gh = 9.16 * M, spot = ug + sg * 11 * M;
      ln([[ug, vc - ph], [ug + sg * pa, vc - ph], [ug + sg * pa, vc + ph], [ug, vc + ph]]);
      ln([[ug, vc - gh], [ug + sg * ga, vc - gh], [ug + sg * ga, vc + gh], [ug, vc + gh]]);
      const da = Math.acos((pa - 11 * M) / (9.15 * M)); // Strafraumbogen: nur der Teil außerhalb des Strafraums
      ln(sg > 0 ? arc(spot, vc, 9.15 * M, -da, da) : arc(spot, vc, 9.15 * M, Math.PI - da, Math.PI + da));
      for (const [cu, cv, a0] of [[ug, v0, sg > 0 ? 0 : Math.PI / 2], [ug, v1, sg > 0 ? -Math.PI / 2 : Math.PI]]) ln(arc(cu, cv, 1 * M * 1.6, a0, a0 + Math.PI / 2, 6));
      p.at(...L(spot, vc, Z + 0.002), (ctx, x, y) => { ctx.fillStyle = P.line; ctx.beginPath(); ctx.ellipse(x, y, 1.3, 0.7, 0, 0, TAU); ctx.fill(); }, { bias: -4.6e5 });
    }
    p.at(...L(uc, vc, Z + 0.002), (ctx, x, y) => { ctx.fillStyle = P.line; ctx.beginPath(); ctx.ellipse(x, y, 1.5, 0.8, 0, 0, TAU); ctx.fill(); }, { bias: -4.6e5 });
    // Coaching-Zonen (gestrichelt) vor den Bänken
    const benches = [uc - 1.25, uc + 1.25];
    if (p.detail) for (const bu of benches) p.poly([L(bu - 0.9, 0.7, Z + 0.002), L(bu - 0.9, v0 - 0.06, Z + 0.002), L(bu + 0.9, v0 - 0.06, Z + 0.002), L(bu + 0.9, 0.7, Z + 0.002)], null, { stroke: 'rgba(250,252,248,.75)', lw: 0.7, dash: [2, 2], bias: -4.6e5, open: true });
    // Tore: Pfosten/Latte weiß, Netz 2 m tief, transparent mit Maschen
    const GH = 2.44 * M * 1.15, GD = 2.0 * M, gw = 3.66 * M;
    for (const [ug, sg] of [[u0, 1], [u1, -1]]) {
      const ub = ug - sg * GD;
      p.group(...L(ug - sg * GD / 2, vc).slice(0, 2), () => {
        const net = 'rgba(245,248,250,.28)', mesh = 'rgba(250,252,255,.5)';
        p.poly([L(ug, vc - gw, Z + GH), L(ug, vc + gw, Z + GH), L(ub, vc + gw, Z + GH * 0.7), L(ub, vc - gw, Z + GH * 0.7)], net);     // Dach
        p.poly([L(ub, vc - gw, Z), L(ub, vc + gw, Z), L(ub, vc + gw, Z + GH * 0.7), L(ub, vc - gw, Z + GH * 0.7)], net);               // Rückwand
        for (const vs of [vc - gw, vc + gw]) p.poly([L(ug, vs, Z), L(ub, vs, Z), L(ub, vs, Z + GH * 0.7), L(ug, vs, Z + GH)], net); // Seiten
        if (p.detail) { for (let i = 1; i < 8; i++) { const v = vc - gw + i * gw / 4; p.poly([L(ub, v, Z), L(ub, v, Z + GH * 0.7), L(ug, v, Z + GH)], null, { stroke: mesh, lw: 0.35, open: true }); } for (let j = 1; j < 3; j++) p.poly([L(ub, vc - gw, Z + GH * 0.7 * j / 3), L(ub, vc + gw, Z + GH * 0.7 * j / 3)], null, { stroke: mesh, lw: 0.35, open: true }); }
        const post = (v) => p.poly([L(ug, v, Z), L(ug, v, Z + GH)], null, { stroke: '#fbfbf8', lw: 1.6, open: true });
        post(vc - gw); post(vc + gw); p.poly([L(ug, vc - gw, Z + GH), L(ug, vc + gw, Z + GH)], null, { stroke: '#fbfbf8', lw: 1.6, open: true });
      });
    }
    // Eckfahnen
    for (const [cu, cv] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) p.at(...L(cu, cv, Z), (ctx, x, y) => { ctx.strokeStyle = '#f2efe6'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 7); ctx.stroke(); ctx.fillStyle = A.yellow; ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 3.5, y - 6); ctx.lineTo(x, y - 4.6); ctx.closePath(); ctx.fill(); });
    // Bandenring (LED, 0,24 hoch) – Lücke vor den Trainerbänken; Vorderseite mit Werbung, Rückseite dunkel
    const BH = 0.24, BT = 0.04, ads = ['MATCHDAY', tm === TEAM.home ? 'HEIMSIEG' : 'AUSWÄRTS', 'STADION', 'FANSHOP', 'BRATWURST', 'TICKETS'];
    const adCol = [muted(tm.main, 0.15, 0.08), '#f1f1ec', '#1f3d6b', muted(tm.main, 0.15, 0.08), '#2d3340', '#f1f1ec'];
    const board = (ua, va, ub, vb, i, inward) => {
      const [xa, ya] = L(ua, va), [xb, yb] = L(ub, vb), bx = Math.min(xa, xb), by = Math.min(ya, yb), bw = Math.max(BT, Math.abs(xb - xa)), bd = Math.max(BT, Math.abs(yb - ya));
      p.group(bx + bw / 2, by + bd / 2, () => {
        p.box(bx, by, bw, bd, Z, BH, { top: '#2a2e36', left: '#3a3f49', right: '#2b2f38' }, { line: false, hi: false, ao: false });
        const along = bw >= bd, len = along ? bw : bd, c = adCol[i % adCol.length], txt = p.detail ? ads[i % ads.length] : '';
        const side = along ? (inward[1] > 0 ? 'front' : 'back') : (inward[0] > 0 ? 'right' : 'left');
        p.face(bx, by, bw, bd, side, 0.03, len - 0.03, Z + 0.03, Z + BH - 0.03, c, { text: txt, textColor: c === '#f1f1ec' ? '#2d3340' : '#ffffff', size: 5 });
      });
    };
    const segs = (a, b, n, fn) => { const st = (b - a) / n; for (let i = 0; i < n; i++) fn(a + i * st + 0.02, a + (i + 1) * st - 0.02, i); };
    const inV = long ? [0, 1] : [1, 0], inVn = long ? [0, -1] : [-1, 0], inU = long ? [1, 0] : [0, 1], inUn = long ? [-1, 0] : [0, -1];
    segs(bu0, bu1, Math.round((bu1 - bu0) / 1.5), (a, b, i) => { if (b > benches[0] - 0.95 && a < benches[1] + 0.95) return; board(a, bv0, b, bv0 + BT, i, inV); });
    segs(bu0, bu1, Math.round((bu1 - bu0) / 1.5), (a, b, i) => board(a, bv1 - BT, b, bv1, i + 2, inVn));
    for (const [uu, inn, k] of [[bu0, inU, 1], [bu1 - BT, inUn, 3]]) segs(bv0 + 0.1, bv1 - 0.1, Math.round((bv1 - bv0) / 1.5), (a, b, i) => board(uu, a, uu + BT, b, i + k, inn));
    // Trainerbänke: Schale (Rückwand, Seiten) mit Plexi-Dach, Schalensitze in Vereinsfarbe; Tisch des 4. Offiziellen dazwischen
    if (p.detail) for (const bu of benches) {
      const va = 0.4, vb = 0.68, ua = bu - 0.7, ub = bu + 0.7, h = 0.24, seatC = muted(tm.seat[0], 0.3, 0.12);
      const [x0, y0] = L(ua, va), [x1, y1] = L(ub, vb), bx = Math.min(x0, x1), by = Math.min(y0, y1), bw = Math.abs(x1 - x0), bd = Math.abs(y1 - y0);
      p.group(bx + bw / 2, by + bd / 2, () => {
        p.box(...(long ? [bx, by, bw, 0.03] : [bx, by, 0.03, bd]), Z, h, '#3b414c', { line: false, hi: false, ao: false });
        for (const e of [0, 1]) p.box(...(long ? [e ? bx + bw - 0.03 : bx, by, 0.03, bd] : [bx, e ? by + bd - 0.03 : by, bw, 0.03]), Z, h, '#3b414c', { line: false, hi: false, ao: false });
        for (let i = 0; i < 6; i++) { const u = ua + 0.12 + i * (ub - ua - 0.24) / 5, [sx, sy] = L(u, va + 0.1); p.box(sx - 0.05, sy - 0.04, 0.1, 0.08, Z, 0.07, seatC, { line: false, hi: false, ao: false }); p.box(...(long ? [sx - 0.05, sy - 0.05, 0.1, 0.02] : [sx - 0.05, sy - 0.05, 0.02, 0.1]), Z + 0.07, 0.06, shade(seatC, -0.1), { line: false, hi: false, ao: false }); }
        p.poly([L(ua, va, Z + h), L(ub, va, Z + h), L(ub, vb, Z + h * 0.78), L(ua, vb, Z + h * 0.78)], 'rgba(200,220,235,.42)', { stroke: 'rgba(235,242,248,.7)', lw: 0.5 });
      });
    }
    if (p.detail) { const [tx, ty] = L(uc, 0.46); p.box(tx - 0.12, ty - 0.05, 0.24, 0.1, Z, 0.09, '#d9dade', { line: false, hi: false, ao: false }); }
  },
  // Vereinsheim: Holzhaus mit Satteldach, Vereinswappen
  clubhouse(p, def, o) {
    const W = p.W, D = p.D, tm = teamOf(o); p.shadow(0.03);
    p.group(W / 2, D / 2, () => {
      p.box(0.1, 0.1, W - 0.2, D - 0.2, 0, 1.7, '#fff1dc');
      for (let u = 0.3; u < W - 0.5; u += 0.8) p.face(0.1, 0.1, W - 0.2, D - 0.2, 'front', u, u + 0.45, 0.7, 1.3, A.glass);
      p.face(0.1, 0.1, W - 0.2, D - 0.2, 'right', 0.3, 0.75, 0, 1.2, A.woodDark);
      const r = 1.7, top = 2.6;
      p.poly([[0, 0, r], [W, 0, r], [W, D / 2, top], [0, D / 2, top]], shade(tm.main, -0.12));
      p.poly([[0, D / 2, top], [W, D / 2, top], [W, D, r], [0, D, r]], tm.main);
      p.poly([[W, 0, r], [W, D, r], [W, D / 2, top]], '#ffe6c4');
      p.at(W / 2, D, 1.9, (ctx, x, y) => badge(ctx, x, y, p.hw * 0.26, '#ffffff', tm.main, '⚽'), { bias: 0.2 });
    });
  },
  // Spätes Spektakel ─────────────────────────────────────────────
  hotel(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 14; p.shadow(0.02);
    p.group(W / 2, D / 2, () => {
      p.box(0.1, 0.1, W - 0.2, D - 0.2, 0, H, { top: '#ffffff', left: '#eef3fb', right: '#d8e1ef' });
      if (p.lod < 2) for (let z = 1.2; z < H - 0.5; z += 1.1) {
        for (let u = 0.3; u < W - 0.4; u += 0.7) p.face(0.1, 0.1, W - 0.2, D - 0.2, 'front', u, u + 0.4, z, z + 0.6, (lit) => (lit ? A.glass : A.glassDark));
        for (let u = 0.3; u < D - 0.4; u += 0.7) p.face(0.1, 0.1, W - 0.2, D - 0.2, 'right', u, u + 0.4, z, z + 0.6, A.glassDark);
      }
      p.face(0.1, 0.1, W - 0.2, D - 0.2, 'front', 0.2, W - 0.4, H - 0.9, H - 0.2, A.coral, { text: 'HOTEL', size: 10 });
    }, H / 3);
  },
  pool(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 0;
    p.box(0, 0, W, D, H, 0.3, '#f3eee6');
    p.poly([[0.25, 0.25, H + 0.31], [W - 0.25, 0.25, H + 0.31], [W - 0.25, D - 0.25, H + 0.31], [0.25, D - 0.25, H + 0.31]], A.water, { z: H + 0.3 });
    if (p.detail) p.poly([[0.5, 0.5, H + 0.32], [W * 0.6, 0.5, H + 0.32]], null, { stroke: A.waterHi, lw: 1.5, z: H + 0.33 });
    for (let i = 0; i < 2; i++) p.box(0.4 + i * 0.8, D - 0.22, 0.5, 0.18, H + 0.3, 0.08, i ? A.pink : A.yellow, { line: false });
  },
  dronepad(p, def, o) {
    const W = p.W, D = p.D, t = o.t || 0;
    p.box(0, 0, W, D, 0, 0.12, '#3b4262');
    p.at(W / 2, D / 2, 0.13, (ctx, x, y) => { ctx.strokeStyle = A.yellow; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y, p.hw * W * 0.32, p.hh * D * 0.32, 0, 0, TAU); ctx.stroke(); ctx.fillStyle = A.yellow; ctx.font = `900 ${p.hw * 0.6}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('H', x, y); });
    for (let i = 0; i < 4; i++) p.at(W / 2, D / 2, 2.2 + Math.sin(t * 2 + i) * 0.2, (ctx, x, y) => { const a = i / 4 * TAU + t * 0.6, X = x + Math.cos(a) * p.hw * 0.7, Y = y + Math.sin(a) * p.hh * 0.7; ctx.fillStyle = [A.sky2, A.pink, A.yellow, A.mint][i]; ctx.beginPath(); ctx.arc(X, Y, 2.4, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(X, Y, 5, 0, TAU); ctx.fill(); }, { bias: 1 });
  },
  monorail(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 3;
    p.cyl(W / 2, D / 2, 0, 0.15, H, A.concrete2);
    p.box(0, D / 2 - 0.15, W, 0.3, H, 0.3, A.concrete);
    if (o.variant !== 'track') p.group(W / 2, D / 2 + 0.1, () => vehicle(p, 0.1, D / 2 - 0.35, W - 0.2, 0.7, 1.1, '#ffffff', A.coral, H + 0.3), H);
  },
  halo(p, def, o) {
    const W = p.W, D = p.D, H = def.height > 2 ? def.height : 6, t = o.t || 0, cs = [A.pink, A.yellow, A.sky2, A.mint];
    if (def.ring || (W > 6 && D > 4)) { // LED-Ring über dem Spielfeld
      for (const [x, y] of [[0.2, 0.2], [W - 0.2, 0.2], [0.2, D - 0.2], [W - 0.2, D - 0.2]]) p.cyl(x, y, 0, 0.06, H, A.steel);
      const seg = (x0, y0, x1, y1, n) => { for (let i = 0; i < n; i++) { const f0 = i / n, f1 = (i + 1) / n; p.poly([[x0 + (x1 - x0) * f0, y0 + (y1 - y0) * f0, H], [x0 + (x1 - x0) * f1, y0 + (y1 - y0) * f1, H], [x0 + (x1 - x0) * f1, y0 + (y1 - y0) * f1, H + 0.5], [x0 + (x1 - x0) * f0, y0 + (y1 - y0) * f0, H + 0.5]], cs[(i + Math.floor(t * 3)) % 4], { bias: x0 + y0 > 0 ? 40 : -40 }); } };
      seg(0, 0, W, 0, W); seg(0, 0, 0, D, D); seg(0, D, W, D, W); seg(W, 0, W, D, D);
      return;
    }
    p.cyl(0.3, 0.3, 0, 0.06, H, A.steel); p.cyl(W - 0.3, 0.3, 0, 0.06, H, A.steel);
    const n = Math.round(W * 3);
    for (let i = 0; i < n; i++) p.box(i / 3, 0.2, 1 / 3, 0.2, H, 0.4, cs[(i + Math.floor(t * 3)) % 4], { line: false, hi: false });
  },
  retractroof(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 6, open = o.state?.roofOpen ?? 0.5;
    p.box(0, 0, 0.25, 0.25, 0, H, A.steel); p.box(W - 0.25, 0, 0.25, 0.25, 0, H, A.steel);
    p.box(0, 0, W, 0.2, H, 0.25, A.steelDark); p.box(0, D - 0.2, W, 0.2, H, 0.25, A.steelDark);
    const pw = W / 2 * (1 - open);
    p.box(0, 0.2, pw, D - 0.4, H + 0.05, 0.15, { top: A.roof, left: A.roofUnder });
    p.box(W - pw, 0.2, pw, D - 0.4, H + 0.05, 0.15, { top: A.roof, left: A.roofUnder });
  },
  // ── v2-Katalog-Ergänzungen (LOGIC-IDs) ─────────────────────────────────
  wheelchair(p, def) {
    const W = p.W, D = p.D; p.box(0, 0, W, D, 0, 0.08, A.concrete, { hi: false });
    p.box(0.1, 0.1, W - 0.2, 0.06, 0.08, 0.7, A.steel, { line: false });
    p.at(W / 2, D / 2 + 0.1, 0.09, (ctx, x, y) => { ctx.fillStyle = '#4a8fe0'; ctx.beginPath(); ctx.ellipse(x, y, p.hw * 0.42, p.hh * 0.42, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = `700 ${p.hw * 0.4}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('♿', x, y); });
  },
  // Treppenhaus / Rolltreppe: Turm mit diagonalen Treppenbändern
  stairtower(p, def) {
    const W = p.W, D = p.D, H = def.height || 5, glass = def.mat === 'glass'; p.shadow(0.03);
    p.group(W / 2, D / 2, () => {
      p.box(0.08, 0.08, W - 0.16, D - 0.16, 0, H, glass ? { top: '#f4f6fb', left: A.glass, right: A.glassDark } : A.concrete);
      const n = Math.max(2, Math.floor(H / 1.2));
      for (let i = 0; i < n; i++) { const z = 0.3 + i * (H - 0.5) / n; p.face(0.08, 0.08, W - 0.16, D - 0.16, 'front', 0.15, W - 0.3, z, z + 0.12, glass ? 'rgba(255,255,255,.7)' : A.yellow); p.face(0.08, 0.08, W - 0.16, D - 0.16, 'right', 0.15, D - 0.3, z + 0.3, z + 0.42, glass ? 'rgba(255,255,255,.5)' : shade(A.yellow, -0.1)); }
      p.box(0, 0, W, D, H, 0.15, glass ? A.sky2 : A.concrete2);
    });
  },
  grill(p, def) {
    const W = p.W, D = p.D, cx = W / 2, cy = D / 2; p.shadow(0.2, 0.6);
    p.box(cx + 0.05, cy - 0.35, 0.35, 0.7, 0, 0.5, A.wood);
    for (const [dx, dy] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) p.box(cx - 0.2 + dx, cy + dy, 0.03, 0.03, 0, 0.45, '#4a4f6e', { line: false, hi: false });
    p.cyl(cx - 0.2, cy, 0.45, 0.2, 0.18, '#3b4262', { bias: 0.1 });
    p.at(cx - 0.2, cy, 0.66, (ctx, x, y) => { ctx.fillStyle = '#ff9a5c'; ctx.beginPath(); ctx.ellipse(x, y, p.hw * 0.18, p.hh * 0.18, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#c8703f'; for (let i = -1; i <= 1; i++) { ctx.fillRect(x - p.hw * 0.12, y + i * 2.4 - 0.8, p.hw * 0.24, 1.6); } ctx.fillStyle = 'rgba(230,236,245,.75)'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + Math.sin(i * 2) * 3, y - 8 - i * 7, 3.5 + i * 1.5, 0, TAU); ctx.fill(); } }, { bias: 0.2 });
  },
  beergarden(p, def, o) {
    const W = p.W, D = p.D, cols = [A.coral, A.sky2, A.yellow, A.mint];
    p.box(0, 0, W, D, 0, 0.04, T.dirt.a, { line: false, hi: false });
    p.group(0.9, 0.6, () => DRAW.kiosk(Object.assign(Object.create(Pen.prototype), p, { W: Math.min(2, W), D: 1, ops: p.ops }), def, { ...o, variant: 'bier' }));
    let k = 0;
    for (let x = 0.4; x < W - 0.6; x += 1.4) for (let y = 1.4; y < D - 0.4; y += 1.1) {
      const c = cols[k++ % 4];
      p.group(x + 0.5, y + 0.3, () => {
        p.box(x, y + 0.05, 1.0, 0.36, 0.38, 0.06, A.wood); p.box(x, y - 0.2, 1.0, 0.16, 0.22, 0.05, A.woodDark, { line: false }); p.box(x, y + 0.5, 1.0, 0.16, 0.22, 0.05, A.woodDark, { line: false });
        p.cyl(x + 0.5, y + 0.23, 0.44, 0.03, 1.1, '#e6e9f0');
        p.at(x + 0.5, y + 0.23, 1.5, (ctx, sx, sy) => { const r = p.hw * 0.62; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(sx, sy - r * 0.35); ctx.lineTo(sx + r, sy + r * 0.12); ctx.quadraticCurveTo(sx, sy + r * 0.42, sx - r, sy + r * 0.12); ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(sx, sy - r * 0.35); ctx.lineTo(sx + r * 0.3, sy + r * 0.3); ctx.lineTo(sx - r * 0.3, sy + r * 0.3); ctx.closePath(); ctx.fill(); }, { bias: 0.4 });
      });
    }
  },
  foodrow(p, def, o) { // Gastromeile: mehrere bunte Buden nebeneinander
    const W = p.W, D = p.D, vs = ['wurst', 'bier', 'pommes', 'eis', 'kaffee', 'brezel'], n = Math.max(1, Math.floor(W / 2));
    for (let i = 0; i < n; i++) { const sub = Object.assign(Object.create(Pen.prototype), p); sub.W = W / n; sub.D = D; const r = p.r, ww = W / n; sub.w = (lx, ly) => p.w(lx + i * ww, ly); sub.P = (lx, ly, z) => p.P(lx + i * ww, ly, z); sub.depthOf = (lx, ly, z) => p.depthOf(lx + i * ww, ly, z); sub.dir = p.dir.bind(p); sub.r = r; DRAW.kiosk(sub, def, { ...o, variant: vs[i % vs.length] }); }
  },
  hall(p, def, o) { // Foodhall / Megastore / TV-Studio / Museum-Basis
    const W = p.W, D = p.D, H = Math.min(def.height || 3, 5), v = o.variant || def.hallKind || 'food'; p.shadow(0.02);
    const sign = { food: 'FOOD HALL', store: 'MEGASTORE', tv: 'TV', museum: 'MUSEUM', parkhaus: 'P' }[v] || (def.name || '').toUpperCase();
    const accent = { food: A.orange, store: teamOf(o).main, tv: A.lilac, museum: A.gold }[v] || A.sky2;
    p.group(W / 2, D / 2, () => {
      if (v === 'museum') {
        p.box(0.1, 0.1, W - 0.2, D - 0.2, 0, H, '#f6efe2');
        for (let u = 0.4; u < W - 0.3; u += 0.6) p.face(0.1, 0.1, W - 0.2, D - 0.2, 'front', u, u + 0.18, 0.2, H - 0.5, '#ffffff', { shadeSide: true });
        p.poly([[0, 0, H], [W, 0, H], [W, D / 2, H + 1.0], [0, D / 2, H + 1.0]], '#e9dfcc'); p.poly([[0, D / 2, H + 1], [W, D / 2, H + 1], [W, D, H], [0, D, H]], '#f6efe2');
        p.face(0.1, 0.1, W - 0.2, D - 0.2, 'front', 0.3, W - 0.5, H - 0.4, H - 0.05, A.gold, { text: 'MUSEUM', textColor: '#6b4a32', size: 9 });
        return;
      }
      p.box(0.06, 0.06, W - 0.12, D - 0.12, 0, H, { top: '#ffffff', left: '#f2f5fb', right: '#dde4f0' });
      p.face(0.06, 0.06, W - 0.12, D - 0.12, 'front', 0.2, W - 0.32, 0.1, H * 0.72, A.glass);
      p.face(0.06, 0.06, W - 0.12, D - 0.12, 'right', 0.2, D - 0.32, 0.3, H * 0.72, A.glassDark);
      p.box(0.02, 0.02, W - 0.04, D - 0.04, H, 0.3, accent);
      p.face(0.02, 0.02, W - 0.04, D - 0.04, 'front', 0.2, W - 0.24, H + 0.03, H + 0.27, accent, { text: sign, size: 10 });
      if (v === 'tv') { p.cyl(W - 0.8, 0.8, H + 0.3, 0.05, 0.7, A.steel); p.at(W - 0.8, 0.8, H + 1.1, (ctx, x, y) => { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(x, y, p.hw * 0.5, p.hh * 0.75, -0.5, 0, TAU); ctx.fill(); ctx.strokeStyle = A.steel; ctx.lineWidth = 1.5; ctx.stroke(); }, { bias: 0.5 }); }
    });
  },
  carpark(p, def) {
    const W = p.W, D = p.D, H = def.height || 8, levels = Math.max(2, Math.round(H / 2)); p.shadow(0.02);
    for (let i = 0; i < levels; i++) {
      const z = i * H / levels;
      p.group(W / 2, D / 2, () => {
        p.box(0.05, 0.05, W - 0.1, D - 0.1, z, 0.25, A.concrete);
        if (i > 0) for (let u = 0.6; u < W - 0.4; u += 1.2) { const c = [A.coral, A.sky2, A.yellow, '#ffffff'][(u * 3 + i) % 4 | 0]; p.face(0.05, 0.05, W - 0.1, D - 0.1, 'front', u, u + 0.6, z - H / levels + 0.3, z - 0.05, c); }
        if (i > 0) p.face(0.05, 0.05, W - 0.1, D - 0.1, 'front', 0, W - 0.1, z - H / levels + 0.25, z, 'rgba(60,70,100,.55)');
      }, z);
    }
    p.box(W - 1.0, 0.1, 0.8, 0.8, H, 0.9, A.sky2);
    p.at(W - 0.6, 0.9, H + 0.5, (ctx, x, y) => badge(ctx, x, y, p.hw * 0.3, '#2f6fd0', '#ffffff', 'P'), { bias: 0.5 });
  },
  bikes(p, def) {
    const W = p.W, D = p.D; p.box(0, 0, W, D, 0, 0.04, T.plaza.a, { line: false, hi: false });
    const cols = [A.coral, A.mint, A.sky2, A.yellow];
    for (let i = 0; i < W * 3; i++) p.at(0.3 + i * 0.33, D / 2, 0.04, (ctx, x, y) => { const s = p.hw * 0.16; ctx.strokeStyle = '#4a4f6e'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x - s, y - s, s * 0.8, 0, TAU); ctx.arc(x + s + s * 0.8, y - s, s * 0.8, 0, TAU); ctx.stroke(); ctx.strokeStyle = cols[i % 4]; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x, y - s * 2.2); ctx.lineTo(x + s, y - s); ctx.lineTo(x - s, y - s); ctx.stroke(); }, { bias: 0.01 * i });
  },
  cablecar(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 12, cx = W / 2, cy = D / 2; p.shadow(0.3, 0.6);
    p.box(cx - 0.6, cy - 0.6, 1.2, 1.2, 0, 0.4, A.concrete2);
    p.box(cx - 0.12, cy - 0.12, 0.24, 0.24, 0.4, H - 0.4, A.steel);
    p.box(cx - 0.8, cy - 0.1, 1.6, 0.2, H, 0.2, A.steelDark);
    p.at(cx, cy, H, (ctx, x, y) => { ctx.strokeStyle = '#4a4f6e'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x - p.hw * 3, y + p.hh * 2.5); ctx.lineTo(x + p.hw * 3, y - p.hh * 2.5); ctx.stroke(); const gx = x + p.hw * 1.4, gy = y - p.hh * 1.17; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx, gy + 10); ctx.stroke(); ctx.fillStyle = A.coral; rr(ctx, gx - 8, gy + 10, 16, 13, 4); ctx.fill(); ctx.fillStyle = A.glass; ctx.fillRect(gx - 6, gy + 12, 12, 5); }, { bias: 0.5 });
  },
  helipad(p, def, o) { const q = DRAW.dronepad; return q(p, def, { ...o, drones: 0 }); },
  gnome(p, def) {
    const W = p.W, D = p.D, cx = W / 2, cy = D / 2; p.disc(cx, cy, 0, 0.16, A.shadow, { under: true });
    p.at(cx, cy, 0, (ctx, x, y) => { const s = p.hw / 32;
      ctx.fillStyle = '#5a78c8'; rr(ctx, x - 5 * s, y - 9 * s, 10 * s, 9 * s, 3 * s); ctx.fill();
      ctx.fillStyle = '#f6d3b3'; ctx.beginPath(); ctx.arc(x, y - 12 * s, 3.6 * s, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(x - 3.6 * s, y - 11 * s); ctx.quadraticCurveTo(x, y - 3 * s, x + 3.6 * s, y - 11 * s); ctx.fill();
      ctx.fillStyle = A.red; ctx.beginPath(); ctx.moveTo(x - 4.4 * s, y - 13.5 * s); ctx.lineTo(x + 4.4 * s, y - 13.5 * s); ctx.lineTo(x + 1 * s, y - 24 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = A.gold; ctx.fillRect(x + 4 * s, y - 9 * s, 1.4 * s, 9 * s); }, { bias: 0.1 });
  },
  planter(p, def, o) { // Betonpflanzkübel mit Buchs-Kugel und ein paar Blüten
    const W = p.W, D = p.D, cx = W / 2, cy = D / 2;
    p.box(cx - 0.26, cy - 0.26, 0.52, 0.52, 0, 0.32, { top: '#8a7a64', left: '#b9b5ad', right: '#8f8b84' }, { tex: 'grain', texA: 0.15 });
    p.at(cx, cy, 0.32, (ctx, x, y) => { const R = p.hw * 0.26, yc = y - R * 0.9; const bl = [[-0.3, 0.1, 0.62], [0.3, 0.12, 0.6], [0, -0.25, 0.68], [0, 0.2, 0.7]];
      ctx.fillStyle = A.leafDark; for (const [dx, dy, r2] of bl) { ctx.beginPath(); ctx.arc(x + dx * R + R * 0.12, yc + dy * R + R * 0.14, R * r2, 0, TAU); ctx.fill(); }
      ctx.fillStyle = A.leaf[1]; for (const [dx, dy, r2] of bl) { ctx.beginPath(); ctx.arc(x + dx * R, yc + dy * R, R * r2 * 0.86, 0, TAU); ctx.fill(); }
      ctx.fillStyle = A.leafLit; ctx.beginPath(); ctx.arc(x - R * 0.25, yc - R * 0.35, R * 0.32, 0, TAU); ctx.fill();
      for (let i = 0; i < 5; i++) { ctx.fillStyle = ['#d9c9e8', '#f1efe8', '#c9556f'][i % 3]; ctx.beginPath(); ctx.arc(x + (hash(i + (o.variant || 0)) - 0.5) * R * 1.3, yc + (hash(i * 3 + 1) - 0.5) * R, R * 0.09, 0, TAU); ctx.fill(); } }, { bias: 0.1 });
  },
  fountain(p, def, o) {
    const W = p.W, D = p.D, cx = W / 2, cy = D / 2; p.shadow(0.05, 0.7);
    p.box(0.15, 0.15, W - 0.3, D - 0.3, 0, 0.35, '#e6e1d8');
    p.poly([[0.3, 0.3, 0.36], [W - 0.3, 0.3, 0.36], [W - 0.3, D - 0.3, 0.36], [0.3, D - 0.3, 0.36]], A.water, { z: 0.36 });
    p.cyl(cx, cy, 0.36, 0.12, 0.8, '#e6e1d8', { bias: 0.1 });
    p.at(cx, cy, 1.2, (ctx, x, y) => { ctx.strokeStyle = 'rgba(214,244,255,.95)'; ctx.lineWidth = 1.6; for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + d * p.hw * 0.5, y - p.hh * 1.4, x + d * p.hw * 0.75, y + p.hh * 1.2); ctx.stroke(); } ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y - 2, 2.2, 0, TAU); ctx.fill(); }, { bias: 0.3 });
  },
  fanzone(p, def, o) {
    const W = p.W, D = p.D, tm = teamOf(o);
    p.box(0, 0, W, D, 0, 0.04, T.plaza.a, { line: false, hi: false });
    p.group(W * 0.3, D * 0.3, () => tent(p, 0.3, 0.3, 1.6, 1.4, tm.main, '#ffffff'));
    p.group(W * 0.75, D * 0.35, () => tent(p, W - 1.9, 0.4, 1.5, 1.3, A.yellow, '#ffffff'));
    p.group(W / 2, D - 0.6, () => { p.box(W / 2 - 1, D - 1.2, 2, 0.15, 0, 1.6, '#3b4262'); p.face(W / 2 - 1, D - 1.2, 2, 0.15, 'front', 0.1, 1.9, 0.5, 1.5, '#1f2440', { text: 'FANZONE', textColor: A.yellow, size: 9 }); });
  },
  tent(p, def, o) { // Sanitätszelt: weißes Faltpavillon mit Volant, rotes Kreuz, Liege darunter
    const W = p.W, D = p.D;
    p.group(W / 2, D / 2, () => tent(p, 0.1, 0.1, W - 0.2, D - 0.2, '#eeede8', '#e3e2dc'));
    p.at(W / 2, D, 1.1, (ctx, x, y) => { const s2 = p.hw * 0.16; ctx.fillStyle = '#c8302c'; ctx.fillRect(x - s2 * 0.3, y - s2, s2 * 0.6, s2 * 2); ctx.fillRect(x - s2, y - s2 * 0.3, s2 * 2, s2 * 0.6); }, { bias: 0.4 });
  },
  dixi(p, def) { // Dixi-Klo: Kunststoffkabine mit Rillen, Lüftungsdach, Tür mit Belegt-Anzeige
    const W = p.W, D = p.D, c = '#3f7f5c';
    p.group(W / 2, D / 2, () => {
      p.box(0.24, 0.24, W - 0.48, D - 0.48, 0, 1.15, { top: '#e8e7e2', left: c, right: shade(c, -0.3) }, { tex: 'stripes', texA: 0.8 });
      p.face(0.24, 0.24, W - 0.48, D - 0.48, 'front', 0.05, W - 0.53, 0.03, 1.02, shade(c, 0.06));
      p.face(0.24, 0.24, W - 0.48, D - 0.48, 'front', 0.38, 0.46, 0.55, 0.6, '#c8302c');
      p.poly([[0.22, 0.22, 1.15], [W - 0.22, 0.22, 1.15], [W - 0.22, D - 0.22, 1.12], [0.22, D - 0.22, 1.12]], '#e8e7e2');
      p.box(W / 2 - 0.06, D / 2 - 0.06, 0.12, 0.12, 1.15, 0.12, '#cfcdc6', { line: false, hi: false, ao: false });
    });
  },
  merchtable(p, def, o) {
    const W = p.W, D = p.D, tm = teamOf(o); p.shadow(0.12);
    p.group(W / 2, D / 2, () => {
      p.box(0.1, 0.25, W - 0.2, D - 0.5, 0, 0.55, '#ffffff');
      p.face(0.1, 0.25, W - 0.2, D - 0.5, 'front', 0, W - 0.2, 0.05, 0.5, tm.main);
      for (let i = 0; i < 3; i++) p.box(0.2 + i * 0.22, 0.4, 0.16, D - 0.8, 0.55, 0.05, i % 2 ? tm.alt : tm.main, { line: false });
      p.cyl(0.18, 0.3, 0.55, 0.025, 0.9, '#e6e9f0'); p.cyl(W - 0.18, 0.3, 0.55, 0.025, 0.9, '#e6e9f0');
      p.box(0.15, 0.27, W - 0.3, 0.04, 1.25, 0.2, tm.main, { line: false });
    });
  },
  ledboard(p, def, o) {
    const W = p.W, D = p.D, cs = [A.pink, A.sky2, A.yellow, A.mint]; p.shadow(0.05, 0.6);
    p.box(0, D / 2 - 0.12, W, 0.24, 0, 0.7, '#2b3047');
    for (let i = 0; i < W; i++) { p.face(0, D / 2 - 0.12, W, 0.24, 'front', i + 0.05, i + 0.95, 0.08, 0.62, cs[i % 4], { text: ['TOR!', 'MATCHDAY', 'OPA ♥', 'FANSHOP'][i % 4], textColor: '#1f2440', size: 6 }); p.face(0, D / 2 - 0.12, W, 0.24, 'back', i + 0.05, i + 0.95, 0.08, 0.62, cs[(i + 2) % 4]); }
  },
  flipboard(p, def, o) { // Klapptafel (Holz, Zahlenkarten)
    const W = p.W, D = p.D, sc = o.state?.score || [0, 0]; p.shadow(0.1, 0.6);
    p.box(0.2, D / 2 - 0.06, 0.12, 0.12, 0, 1.4, A.woodDark); p.box(W - 0.32, D / 2 - 0.06, 0.12, 0.12, 0, 1.4, A.woodDark);
    p.group(W / 2, D / 2 + 0.1, () => {
      p.box(0.05, D / 2 - 0.1, W - 0.1, 0.2, 1.1, 0.9, A.wood);
      for (const side of ['front', 'back']) { p.face(0.05, D / 2 - 0.1, W - 0.1, 0.2, side, 0.2, W * 0.45, 1.25, 1.85, '#ffffff', { text: String(sc[0]), textColor: A.ink, size: 12 }); p.face(0.05, D / 2 - 0.1, W - 0.1, 0.2, side, W * 0.55, W - 0.3, 1.25, 1.85, '#ffffff', { text: String(sc[1]), textColor: A.ink, size: 12 }); }
    }, 1.1);
  },
  dome(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 6;
    p.at(W / 2, D / 2, 0, (ctx, x, y) => {
      const rx = (W + D) * p.hw / 2 * 0.98, ry = (W + D) * p.hh / 2 * 0.98, top = Math.max(H * p.zh * 2.2, ry * 2.2);
      const g = ctx.createLinearGradient(0, y - top, 0, y + ry); g.addColorStop(0, 'rgba(225,244,255,.55)'); g.addColorStop(1, 'rgba(160,215,250,.22)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI); ctx.bezierCurveTo(x - rx, y - top * 0.95, x + rx, y - top * 0.95, x + rx, y); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.4;
      for (let i = 1; i < 6; i++) { const f = i / 6; ctx.beginPath(); ctx.moveTo(x - rx + 2 * rx * f, y + Math.sin(Math.PI * f) * ry * 0.98); ctx.quadraticCurveTo(x - rx * 0.4 + rx * 0.8 * f, y - top * 0.95, x, y - top * 0.71); ctx.stroke(); }
      ctx.beginPath(); ctx.ellipse(x, y - top * 0.35, rx * 0.86, ry * 0.5, 0, Math.PI, TAU); ctx.stroke();
    }, { bias: 50 });
  },
  fireworks(p, def, o) {
    const W = p.W, D = p.D; p.box(0, 0, W, D, 0, 0.12, '#3b4262');
    for (let i = 0; i < 4; i++) { const x = 0.5 + (i % 2) * (W - 1), y = 0.5 + Math.floor(i / 2) * (D - 1); p.cyl(x, y, 0.12, 0.16, 0.6, [A.coral, A.yellow, A.sky2, A.mint][i]); }
    p.at(W / 2, D / 2, 0.13, (ctx, x, y) => { ctx.fillStyle = A.yellow; ctx.font = `900 ${p.hw * 0.5}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('✦', x, y); });
  },
  ferris(p, def, o) {
    const W = p.W, D = p.D, H = def.height || 22, cx = W / 2, cy = D / 2, t = o.t || 0; p.shadow(0.1, 0.6);
    p.box(0.3, cy - 0.4, W - 0.6, 0.8, 0, 0.3, A.concrete2);
    p.at(cx, cy, 0.3, (ctx, x, y) => {
      const R = (H - 1) * p.zh / 2, c = [x, y - R - 6];
      ctx.strokeStyle = A.steel; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x - R * 0.45, y); ctx.lineTo(c[0], c[1]); ctx.lineTo(x + R * 0.45, y); ctx.stroke();
      ctx.strokeStyle = A.lilac; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(c[0], c[1], R * 0.62, R, 0, 0, TAU); ctx.stroke(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = 'rgba(168,156,245,.7)'; ctx.lineWidth = 2;
      const n = 12, cs = [A.coral, A.yellow, A.sky2, A.mint, A.lilac, A.pink];
      for (let i = 0; i < n; i++) { const a = i / n * TAU + t * 0.2, px = c[0] + Math.cos(a) * R * 0.62, py = c[1] + Math.sin(a) * R; ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(px, py); ctx.stroke(); }
      for (let i = 0; i < n; i++) { const a = i / n * TAU + t * 0.2, px = c[0] + Math.cos(a) * R * 0.62, py = c[1] + Math.sin(a) * R; ctx.fillStyle = cs[i % cs.length]; rr(ctx, px - 11, py, 22, 18, 6); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(px - 7, py + 3, 14, 6); }
      ctx.fillStyle = A.gold; ctx.beginPath(); ctx.arc(c[0], c[1], 9, 0, TAU); ctx.fill();
    }, { bias: 0.5 });
  },
  ledscreen(p, def, o) { return DRAW.scoreboard(p, { ...def, led: true, height: def.height || 3 }, o); },
  // Straßenleuchte (Requisit an Wegen/Parkplätzen, vom Renderer als Mini-Teil einsortiert): Mast ≈ 4,5 m, Ausleger, LED-Kopf
  lamp(p, def, o) {
    const W = p.W, D = p.D, cx = W / 2, cy = D / 2, H = 2.25, on = light().night > 0.25 || light().dusk > 0.6;
    p.cyl(cx, cy, 0, 0.022, H, '#4b525b', { top: '#5a616a' });
    p.at(cx, cy, H, (ctx, x, y) => {
      const a = o.armDir || [0.22, 0], [fx, fy] = p.P(cx + a[0], cy + a[1], H + 0.04);
      ctx.strokeStyle = '#4b525b'; ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.fillStyle = '#3a4048'; ctx.beginPath(); ctx.ellipse(fx, fy + 0.6, 2.6, 1.1, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = on ? '#fff3cf' : '#c9ced4'; ctx.beginPath(); ctx.ellipse(fx, fy + 1.3, 1.8, 0.6, 0, 0, TAU); ctx.fill();
    }, { bias: 0.2 });
  },
  bin(p, def) { // Abfalleimer: Stahlrohr-Ständer mit grauem Behälter
    const W = p.W, D = p.D;
    p.cyl(W / 2, D / 2, 0, 0.06, 0.3, '#5c636b', { top: '#2a2d33' });
    p.poly([[W / 2 - 0.06, D / 2, 0.3], [W / 2 + 0.06, D / 2, 0.3]], null, { stroke: '#8f969e', lw: 0.6, open: true });
  },
  // Generischer, aufgeräumter Block für unbekannte drawKeys
  generic(p, def, o) {
    const W = p.W, D = p.D, H = Math.max(0.4, def.height || 1.4), c = CATS[def.cat] || CATS.default; p.shadow(0.04);
    p.group(W / 2, D / 2, () => {
      p.box(0.08, 0.08, W - 0.16, D - 0.16, 0, H, { top: '#ffffff', left: shade(c, 0.55), right: shade(c, 0.35) });
      p.box(0.04, 0.04, W - 0.08, D - 0.08, H, 0.14, c);
      const label = (def.icon || def.name || '?');
      p.at(W / 2, D / 2, H + 0.6, (ctx, x, y) => badge(ctx, x, y, p.hw * 0.34, '#ffffff', c, [...label][0].toUpperCase()), { bias: 0.3 });
    });
  },
};
// Aliase: alles, was LOGIC realistisch als drawKey vergibt, landet auf einem gezeichneten Teil
const ALIAS = {
  seat_row: 'seatrow', 'seat-row': 'seatrow', seatrows: 'seatrow', gartentor: 'gate', drehkreuz: 'turnstile', bus_stop: 'busstop', beer: 'kiosk:bier', sausage: 'kiosk:wurst', pretzel: 'kiosk:brezel',
  tram_stop: 'tram', train_station: 'train', first_aid: 'firstaid', fan_shop: 'fanshop', vip_box: 'vip', led_wall: 'ledscreen', video_wall: 'ledscreen', ticket_booth: 'ticket',
  vereinsheim: 'clubhouse', clubhouse: 'clubhouse', rooftop: 'pool', wetterkuppel: 'retractroof', dome: 'retractroof', schiebedach: 'retractroof', hotel: 'hotel',
  klappstuhl: 'chair', 'folding-chair': 'chair', stuhl: 'chair', bank: 'bench', bierbank: 'bench', 'beer-bench': 'bench',
  sitzreihe: 'seatrow', row: 'seatrow', seats: 'seatrow', tribune: 'stand', tribuene: 'stand', ecke: 'corner', eckblock: 'corner', 'stand-block': 'stand', block: 'stand', upper: 'stand',
  stehplatz: 'terrace', stairs: 'stairs', treppe: 'stairs', aisle: 'stairs', weg: 'path', plaza: 'path', turnstile: 'entrance', eingang: 'entrance', gate: 'entrance',
  kasse: 'ticket', 'ticket-booth': 'ticket', booth: 'ticket', imbiss: 'kiosk', food: 'kiosk', grill: 'kiosk', bier: 'kiosk', wurst: 'kiosk', brezel: 'kiosk',
  wc: 'toilet', toilets: 'toilet', klo: 'toilet', shop: 'fanshop', 'first-aid': 'firstaid', sani: 'firstaid', flutlicht: 'floodlight', light: 'floodlight',
  anzeigetafel: 'scoreboard', led: 'ledscreen', screen: 'ledscreen', videowand: 'ledscreen', dach: 'roof', parkplatz: 'parking', bus: 'busstop', 'bus-stop': 'busstop',
  strassenbahn: 'tram', 'tram-stop': 'tram', bahnhof: 'train', station: 'train', logen: 'vip', 'vip-box': 'vip', baum: 'tree', pine: 'tree', hecke: 'hedge',
  blumen: 'flowers', fahne: 'flag', statue: 'statue', zaun: 'fence', tor: 'goal', feld: 'pitch', rasen: 'pitch', 'rooftop-pool': 'pool', drone: 'dronepad',
  'drone-show': 'dronepad', 'led-halo': 'halo', 'retractable-roof': 'retractroof', schiebedach: 'retractroof', 'sliding-pitch': 'pitch',
};
export const DRAW_KEYS = Object.keys(DRAW);
// LOGIC-Katalog (js/logic/catalog.js): drawKey → [Zeichnung, Variante, Def-Ergänzungen]
const BY_KEY = {
  klappstuhl: ['chair'], goldstuhl: ['chair', null, { color: '#ffc94a' }],
  bierbank: ['bench', null, { back: false }], gartenbank: ['bench', null, { woodColor: '#7fc79a' }], holzbank: ['bench'],
  sitzreihe: ['seatrow'], schalensitze: ['seatrow', null, { bucket: true }], polsterreihe: ['seatrow', null, { color: '#8f9cf5' }],
  rollstuhlplaetze: ['wheelchair'], familienblock: ['seatrow', null, { colors: ['#6fd8b4', '#ffd35c'] }], business: ['seatrow', null, { color: '#5b4a6e', wide: true }],
  stehwall: ['terrace', null, { mat: 'grass' }], stehstufen: ['terrace'], stehkurve: ['terrace'], gelbewand: ['terrace', null, { mat: 'modern', accent: '#ffd35c' }],
  holztribuene: ['stand', null, { mat: 'wood' }], stahlrohr: ['stand', null, { mat: 'metal' }], betonblock: ['stand'], kurvenblock: ['corner'], haupttribuene: ['stand', null, { sponsor: 'HAUPTTRIBÜNE' }],
  pressetribuene: ['stand', null, { mat: 'glass', sponsor: 'PRESSE' }], oberrang: ['stand', null, { upper: true }], oberrang2: ['stand', null, { upper: true }],
  logen: ['vip', null, { height: 0.4 }], skylounge: ['vip', null, { height: 0.3 }],
  steilwand: ['stand', null, { mat: 'modern' }], megablock: ['stand', null, { mat: 'modern' }], megaoberrang: ['stand', null, { mat: 'modern', upper: true }], ultraoberrang: ['stand', null, { mat: 'modern', upper: true }],
  eckholz: ['corner', null, { mat: 'wood' }], eckstufen: ['corner', null, { terrace: true }], oberrangecke: ['corner', null, { upper: true }],
  megaecke: ['corner', null, { mat: 'modern' }], megaoberrangecke: ['corner', null, { mat: 'modern', upper: true }],
  steilwandecke: ['corner', null, { mat: 'modern' }], oberrang2ecke: ['corner', null, { upper: true }], ultraoberrangecke: ['corner', null, { mat: 'modern', upper: true }],   // tier3 tags → level 2 bowl
  // 250k arc (ENDGAME.md): 4th/5th ring draw with the level-2 (set-back, steep) profile – visual tags only, logic keeps tier4/tier5
  wolkenrang: ['stand', null, { mat: 'modern', upper: true, tags: ['seat', 'stand', 'tier3'] }], stratorang: ['stand', null, { mat: 'modern', upper: true, tags: ['seat', 'stand', 'tier3'] }],
  wolkenrangecke: ['corner', null, { mat: 'modern', upper: true, tags: ['seat', 'stand', 'tier3'] }], stratorangecke: ['corner', null, { mat: 'modern', upper: true, tags: ['seat', 'stand', 'tier3'] }],
  aufzug: ['stairtower', null, { mat: 'glass' }], fanterminal: ['entrance', null, { label: 'TERMINAL', glass: true }], markthalle: ['hall', 'food'],
  parkturm: ['carpark'], hyperloop: ['monorail'], flughafen: ['train', null, { modern: true }],
  holohimmel: ['halo', null, { ring: true }], raketenrampe: ['dronepad'], goldthermos: ['statue', null, { big: true }],
  trampelpfad: ['path', null, { surface: 'dirt' }], kiesweg: ['path', null, { surface: 'gravel' }], pflaster: ['path', null, { surface: 'cobble' }], promenade: ['path', null, { surface: 'stone' }],
  treppenhaus: ['stairtower'], rolltreppe: ['stairtower', null, { mat: 'glass' }],
  gartentor: ['gate'], kassenhaeuschen: ['ticket'], drehkreuz: ['turnstile'], drehkreuzanlage: ['turnstile'], stadiontor: ['entrance', null, { label: 'STADION' }], einlassplaza: ['entrance', null, { label: 'EINLASS', glass: true }],
  kaffeestand: ['kiosk', 'kaffee'], grill: ['grill'], brezel: ['kiosk', 'brezel'], bierwagen: ['kiosk', 'bier', { wagon: true }], eiswagen: ['kiosk', 'eis', { wagon: true }],
  bratwurstbude: ['kiosk', 'wurst'], currywurst: ['kiosk', 'pommes'], biergarten: ['beergarden'], craftbeer: ['kiosk', 'bier', { brick: true }], gastromeile: ['foodrow'], foodhall: ['hall', 'food'],
  dixi: ['dixi'], toilettenhaus: ['toilet'], sanitaerblock: ['toilet'], goldwc: ['toilet', null, { gold: true }], sanitaeter: ['tent'], sanistation: ['firstaid'],
  fantisch: ['merchtable'], fanshop: ['fanshop'], megastore: ['hall', 'store'], vereinsheim: ['clubhouse'],
  funzel: ['floodlight', null, { mat: 'wood' }], flutlichtmast: ['floodlight'], ledflutlicht: ['floodlight', null, { mat: 'modern' }],
  wellblech: ['roof', null, { mat: 'metal', posts: 1.3 }], tribuenendach: ['roof', null, { mat: 'metal', posts: 1.5 }], membrandach: ['roof', null, { mat: 'fabric', posts: 1.6 }],
  klapptafel: ['flipboard'], ledbande: ['ledboard'], anzeigetafel: ['scoreboard'], videowand: ['ledscreen'], tvstudio: ['hall', 'tv'],
  fahrrad: ['bikes'], parkwiese: ['parking', null, { surface: 'grass' }], parkplatz: ['parking'], bushalte: ['busstop'], parkhaus: ['carpark'], tram: ['tram'], sbahn: ['train'],
  seilbahn: ['cablecar'], monorail: ['monorail'], helipad: ['helipad'], icebahnhof: ['train', null, { modern: true }],
  gartenzwerg: ['gnome'], blumenkuebel: ['planter'], kastanie: ['tree'], fahne: ['flag'], brunnen: ['fountain'], fanzone: ['fanzone'], museum: ['hall', 'museum'], opastatue: ['statue', null, { big: true }],
  schiebedach: ['retractroof'], ledhalo: ['halo', null, { ring: true }], schieberasen: ['pitch'], wetterkuppel: ['dome'], drohnenpad: ['dronepad'], feuerwerk: ['fireworks'], hotel: ['hotel'], rooftop: ['pool'], riesenrad: ['ferris'],
};
// Fallback über look.kind (neue LOGIC-Teile ohne Eintrag oben)
const BY_LOOK = { seat: 'seatrow', terrace: 'terrace', stand: 'stand', corner: 'corner', box: 'vip', path: 'path', gate: 'entrance', stall: 'kiosk', building: 'hall', booth: 'dixi', tent: 'tent', mast: 'floodlight', roof: 'roof', board: 'scoreboard', screen: 'ledscreen', transit: 'busstop', lot: 'parking', tower: 'hotel', deco: 'planter', tree: 'tree', flag: 'flag', plaza: 'fanzone', statue: 'statue', 'pitch-roof': 'retractroof', halo: 'halo', 'pitch-skin': 'pitch', dome: 'dome', pad: 'dronepad', pool: 'pool', wheel: 'ferris' };
function mapDef(def) {
  const k = String(def.drawKey || def.id || '').toLowerCase();
  const m = BY_KEY[k];
  if (m) return { key: m[0], variant: m[1] || null, def: m[2] ? { ...def, ...m[2], mat: m[2].mat || def.look?.mat } : { ...def, mat: def.look?.mat } };
  const r = resolveKey(k);
  if (r.key === 'generic' && def.look?.kind && BY_LOOK[def.look.kind]) return { key: BY_LOOK[def.look.kind], variant: null, def: { ...def, mat: def.look.mat } };
  return { key: r.key, variant: r.variant, def: { ...def, mat: def.mat || def.look?.mat } };
}
export function artKeyOf(def) { return mapDef(def || {}).key; }
const VARIANT_OF = { bier: 'bier', wurst: 'wurst', brezel: 'brezel', pommes: 'pommes', kaffee: 'kaffee', eis: 'eis', led: 'led', track: 'track' };

export function resolveKey(drawKey) {
  const raw = String(drawKey || 'generic').toLowerCase();
  if (ALIAS[raw] && ALIAS[raw].includes(':')) { const [a, b] = ALIAS[raw].split(':'); return { key: a, variant: b }; }
  const [base, variant] = raw.split(/[:/.]/);
  let k = DRAW[base] ? base : ALIAS[base] || null;
  if (k && k.includes(':')) { const [a, b] = k.split(':'); return { key: a, variant: variant || b }; }
  let v = variant;
  if (!k) { const d = base.split(/[-_]/); if (DRAW[d[0]] || ALIAS[d[0]]) { k = DRAW[d[0]] ? d[0] : ALIAS[d[0]]; v = v || d.slice(1).join('-'); } }
  if (!v && VARIANT_OF[base]) v = VARIANT_OF[base];
  return { key: k || 'generic', variant: v };
}

export function footprintOf(def, rot = 0) {
  const f = def.footprint || [1, 1]; const w = f[0] || 1, h = f[1] || 1;
  return (((rot % 4) + 4) % 2) ? [h, w] : [w, h];
}

/** Ein Teil zeichnen. */
export function drawPiece(ctx, def, o = {}) {
  def = def || {};
  const iso = isoOf(o), prot = (o.rot || 0) & 3, rot = (prot + viewRotOf(iso, o)) & 3;
  const [W, D] = def.footprint ? [def.footprint[0] || 1, def.footprint[1] || 1] : [1, 1];
  const mp = mapDef(def), key = mp.key, variant = mp.variant; def = mp.def;
  const lod = o.lod || 0;
  ctx.save();
  let org = { x: 0, y: 0 };
  if (o.x != null) { const [fw, fh] = footprintOf(def, prot); org = originOf(iso, o.x, o.y, fw, fh, o.z || 0); ctx.translate(org.x, org.y); }
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  const p = new Pen(ctx, iso, W, D, rot, lod);
  p.ox = org.x; p.oy = org.y;                          // Weltanker für Texturen (nahtlos über Teilgrenzen)
  if (o.ghost) p.noShadow = true;
  try {
    if (o.highlight) selectionRing(p, o.t || 0);
    if (lod >= 2) lodBlock(p, def, key, o);
    else (DRAW[key] || DRAW.generic)(p, def, { ...o, seed: o.seed ?? (typeof o.variant === 'number' ? o.variant : undefined), variant: variant || def.variant || o.variant });
    p.flush();
  } catch (e) { p.ops = []; DRAW.generic(p, def, o); p.flush(); if (!drawPiece._warned) { drawPiece._warned = 1; console.warn('[pieces] Zeichenfehler', key, e); } }
  ctx.restore();
}
// LOD 3 (weit herausgezoomt): ein farbiger Klotz je Teil, Höhe gedeckelt
function lodBlock(p, def, key, o = {}) {
  if (key === 'stand' || key === 'corner' || key === 'terrace') return lodStand(p, def, key, o);
  if (key === 'tree') { const W = p.W, D = p.D, h = Math.max(2.5, def.height || 2.5); p.cyl(W / 2, D / 2, 0, 0.05, h * 0.35, A.trunk); p.at(W / 2, D / 2, h * 0.66, (ctx, x, y) => { const R = p.hw * 0.42; ctx.fillStyle = A.leafDark; ctx.beginPath(); ctx.arc(x + R * 0.2, y + R * 0.25, R, 0, TAU); ctx.fill(); ctx.fillStyle = A.leaf[1]; ctx.beginPath(); ctx.arc(x - R * 0.1, y - R * 0.05, R * 0.85, 0, TAU); ctx.fill(); ctx.fillStyle = A.leafLit; ctx.beginPath(); ctx.arc(x - R * 0.35, y - R * 0.35, R * 0.4, 0, TAU); ctx.fill(); }, { bias: 0.1 }); return; }
  if (key === 'pitch') return DRAW.pitch(p, def, o);
  if (key === 'path' || key === 'parking') return DRAW[key](p, def, o);
  const tall = { floodlight: 0, flag: 0, tree: 1.6, stand: def.height || p.D * 0.5, corner: def.height || p.D * 0.5, roof: 0.2, hotel: def.height || 10 }[key];
  const h = tall != null ? tall : Math.min(def.height || 1, 2.5);
  const c = key === 'seatrow' ? seatColors(o, def)[0] : mix(muted(CATS[def.cat] || CATS.default, 0.6, 0.1), '#c9c6bf', 0.55);
  if (key === 'floodlight') { p.cyl(p.W / 2, p.D / 2, 0, 0.12, def.height || 7, A.steel); p.ball(p.W / 2, p.D / 2, def.height || 7, 0.3, '#fffbe6'); return; }
  if (key === 'roof') { p.box(0, 0, p.W, p.D, def.posts || 3.2, 0.2, '#a9b1ba', { line: false, hi: false }); return; }
  const top = h > 0.6 ? '#8f949b' : c;
  p.box(0.06, 0.06, p.W - 0.12, p.D - 0.12, 0, Math.max(0.04, h), { top, left: shade(c, 0.1), right: shade(c, -0.22) }, { line: false, hi: false });
}
// LOD 2 einer Tribüne: Rückwand (Hülle + gedeckte Vereinsband-Linie), Sitzschräge in Sitzfarbe – je nach Belegung mit
// Publikum durchmischt (Farbton + Sprenkel statt tausender Einzelfiguren), helle Reihenlinien, Brüstung vorn.
function lodStand(p, def, key, o) {
  const W = p.W, D = p.D, mat = def.mat || 'concrete', MAT = matOf(mat), team = teamOf(o), fill = Math.max(0, Math.min(1, o.fill || 0));
  const seat = key === 'terrace' ? (def.mat === 'grass' ? T.grass.a : '#bdb9b1') : seatColors(o, def)[0], crowdC = mix(seat, '#4b4340', 0.55 * fill);
  const wallC = mat === 'glass' ? A.glassDark : MAT[2], line = { line: false, hi: false, ao: false };
  const tex = (pts) => { if (fill > 0.05) p.push(p.depthOf(W / 2, D / 2) + 0.01, (ctx) => { ctx.beginPath(); const q = pts.map((t) => p.P(...t)); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); texFill(ctx, 'blotch', 0.5 * fill); if (p.zoom > 0.3) texFill(ctx, 'grain', 0.3 * fill); }); };
  if (key === 'corner') {
    const B = bowlProfile(def, W, D), top = B.rows[0].z, fz = B.rows[B.rows.length - 1].z, b2 = (B.back || 0) + B.wall, zw = B.level ? -0.42 : 0;
    p.group(W / 2, D / 2, () => {
      p.box(0, 0, W, b2, zw, B.H0 - zw, wallC, line); p.box(0, b2, b2, D - b2, zw, B.H0 - zw, wallC, line);
      const pts = [[b2, b2, top], [W, b2, top], [W, D, fz], [b2, D, top]];
      p.poly([[b2, b2, top], [W, b2, top], [W, D, fz]], crowdC); p.poly([[b2, b2, top], [W, D, fz], [b2, D, top]], shade(crowdC, -0.05)); tex(pts);
    });
    return;
  }
  const pr = key === 'terrace' ? null : standProfile(def, W, D), g = key === 'terrace' ? standGeom(def, W, D, true) : null;
  const back = pr ? pr.back : 0, wall = pr ? pr.wall : g.wall, H0 = pr ? pr.H0 : g.H0, top = pr ? pr.rows[0].z : g.n * g.rise, fz = pr ? pr.rows[pr.rows.length - 1].z : g.rise, lip = pr ? pr.lip : D, base = pr ? pr.base : 0, zw = pr && pr.level ? -0.42 : 0;
  p.group(W / 2, D / 2, () => {
    if (wall > 0) { p.box(0, back, W, wall, zw, H0 - zw, wallC, line); p.face(0, back, W, wall, 'back', 0, W, H0 * 0.55, H0 * 0.55 + 0.2, team.main); p.face(0, back, W, wall, 'back', 0, W, H0 * 0.72, H0 - 0.25, mat === 'modern' ? '#46566a' : '#8ea3b5'); }
    const y0 = back + wall, pts = [[0, y0, top], [W, y0, top], [W, lip, fz], [0, lip, fz]];
    p.poly(pts, crowdC); tex(pts);
    for (let i = 1; i < 4; i++) { const t = i / 4; p.poly([[0, y0 + (lip - y0) * t, top + (fz - top) * t + 0.01], [W, y0 + (lip - y0) * t, top + (fz - top) * t + 0.01]], null, { stroke: 'rgba(235,235,230,.35)', lw: 0.6, open: true }); }
    p.face(0, 0, W, lip, 'front', 0, W, base, fz, pr && pr.level ? team.main : shade(MAT[0], -0.08));
    for (const [x, sd] of [[0, 'left'], [W, 'right']]) { const d = p.dir(sd === 'right' ? 1 : -1, 0); if (d[0] + d[1] > 0) p.poly([[x, y0, base], [x, y0, top], [x, lip, fz], [x, lip, base]], shade(MAT[0], d[0] > 0 ? -0.28 : -0.1)); }
  });
}

// ── Sprite-Cache ─────────────────────────────────────────────────────────
const spriteCache = new Map();
export function pieceSprite(def, o = {}) {
  const iso = isoOf(o), rot = ((o.rot || 0) + viewRotOf(iso, o)) & 3, scale = o.scale || 1, lod = o.lod || 0;
  const key = [def.id || def.drawKey, def.drawKey, rot, scale, lod, o.variant || '', o.team || o.state?.team || '', iso.TILE_W, o.seed ?? ''].join('|');
  let s = spriteCache.get(key); if (s) return s;
  const [w, d] = footprintOf(def, rot), H = (def.height || 3) + 4;
  const hw = iso.TILE_W / 2, hh = iso.TILE_H / 2;
  const ox = d * hw + hw, oy = H * ZH(iso) + hh;
  const cw = Math.ceil((w + d) * hw + 2 * hw), ch = Math.ceil(oy + (w + d) * hh + hh);
  const c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(Math.ceil(cw * scale), Math.ceil(ch * scale)) : Object.assign(document.createElement('canvas'), { width: Math.ceil(cw * scale), height: Math.ceil(ch * scale) });
  const g = c.getContext('2d'); g.scale(scale, scale); g.translate(ox, oy);
  drawPiece(g, def, { ...o, x: null, iso, t: 0 });
  s = { canvas: c, ox, oy, w: cw, h: ch, scale };
  if (spriteCache.size > 600) spriteCache.clear();
  spriteCache.set(key, s); return s;
}
export function clearSpriteCache() { spriteCache.clear(); }

// ── Auswahl-Ring (o.highlight) ───────────────────────────────────────────
function selectionRing(p, t) {
  const { W, D } = p, a = 0.55 + Math.sin(t * 5) * 0.25;
  const pts = [[-0.06, -0.06], [W + 0.06, -0.06], [W + 0.06, D + 0.06], [-0.06, D + 0.06]].map(([x, y]) => p.P(x, y, 0));
  p.push(-1e6 + 1, (ctx) => {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath();
    ctx.fillStyle = `rgba(255,211,92,${0.22 * a})`; ctx.fill(); ctx.strokeStyle = A.yellow; ctx.lineWidth = 2.5; ctx.stroke();
  });
}

// ── Geister-Vorschau (eigenständig; ENGINE zeichnet den Footprint selbst und ruft drawPiece mit ghost:true) ──
export function drawGhost(ctx, def, o = {}) {
  const iso = isoOf(o), prot = (o.rot || 0) & 3, [w, d] = footprintOf(def, prot), ok = o.valid !== false;
  const hw = iso.TILE_W / 2, hh = iso.TILE_H / 2, pulse = 0.85 + Math.sin((o.t || 0) * 6) * 0.15;
  const vr = viewRotOf(iso, o), [vw, vd] = (vr & 1) ? [d, w] : [w, d];
  ctx.save();
  if (o.x != null) { const s = originOf(iso, o.x, o.y, w, d, o.z || 0); ctx.translate(s.x, s.y); }
  const P = (x, y) => [(x - y) * hw, (x + y) * hh];
  ctx.beginPath(); const c = [P(0, 0), P(vw, 0), P(vw, vd), P(0, vd)];
  ctx.moveTo(...c[0]); for (let i = 1; i < 4; i++) ctx.lineTo(...c[i]); ctx.closePath();
  ctx.fillStyle = ok ? GH.ok : GH.bad; ctx.fill();
  const m = ctx.getTransform(), sc = Math.max(0.05, Math.hypot(m.a, m.b) / ((typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1));
  ctx.setLineDash([7 / sc, 5 / sc]); ctx.lineDashOffset = -(o.t || 0) * 20 / sc; ctx.lineWidth = 2.5 / sc; ctx.strokeStyle = ok ? GH.okLine : GH.badLine; ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
  drawPiece(ctx, def, { ...o, ghost: true, alpha: GH.alpha * pulse });
}

// ── Kacheln ──────────────────────────────────────────────────────────────
// ENGINE-Arten: 'owned' (eigenes Land), 'forSale' (angrenzend, kaufbar), 'grass' (fremd, nicht angrenzend), 'locked' (außerhalb).
// Eigene Arten: grass, path, plaza, asphalt, dirt, sand, water, forsale, pitch.
const KIND = { owned: 'grass', forSale: 'forsale', locked: 'locked', grass: 'wild' };
const EXTRA_TILES = {
  wild: { a: '#8ba566', b: '#87a162', side: '#77593d', tuft: '#6a8a48' },     // fremdes Land: Wiese, leicht entsättigt
  locked: { a: '#93a27a', b: '#909f77', side: '#73593f' },
};
// Glatte Wert-Rauschfunktion über Kachelkoordinaten (für großflächige Farbvariation ohne Schachbrett)
function vnoise(x, y, f, seed = 0) {
  const X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, s = (t) => t * t * (3 - 2 * t);
  const h = (a, b) => hash(((a * 73856093) ^ (b * 19349663) ^ seed) >>> 0);
  const a0 = h(i, j), a1 = h(i + 1, j), b0 = h(i, j + 1), b1 = h(i + 1, j + 1), su = s(u), sv = s(v);
  return (a0 + (a1 - a0) * su) * (1 - sv) + (b0 + (b1 - b0) * su) * sv;
}
// Wege-Index aus dem Spielstand: welche Kacheln sind Weg (für Trittspuren im Rasen und Bordsteine nur an offenen Kanten)
const PATH_ID = /pfad|kiesweg|pflaster|promenade/;
let pathIdx = { ref: null, n: -1, rev: -1, set: new Set() };
function pathSet(state) {
  const ps = state && state.world && state.world.pieces; if (!ps) return pathIdx.set;
  if (pathIdx.ref === ps && pathIdx.n === ps.length && pathIdx.rev === state.world.rev) return pathIdx.set;
  const set = new Set(); for (const q of ps) if (PATH_ID.test(q.id) && !q.z) set.add(q.x + ',' + q.y);
  pathIdx = { ref: ps, n: ps.length, rev: state.world.rev, set }; return set;
}
/** Boden-Kachel (x,y). o.edges {s,e} (Ansicht) → Erdkante; ohne Angabe automatisch am Kartenrand (ENGINE-iso). */
export function drawTile(ctx, kind, o = {}) {
  const iso = isoOf(o), k = KIND[kind] || kind, t = T[k] || EXTRA_TILES[k] || T.grass;
  const hw = iso.TILE_W / 2, hh = iso.TILE_H / 2, zh = ZH(iso);
  const x = o.x || 0, y = o.y || 0, lod = o.lod || 0;
  const seed = o.seed ?? ((x * 73856093) ^ (y * 19349663)) >>> 0;
  ctx.save();
  const s = o.x != null ? originOf(iso, x, y, 1, 1, o.z || 0) : { x: 0, y: 0 };
  ctx.translate(s.x, s.y);
  const P = (a, b, z = 0) => [(a - b) * hw, (a + b) * hh - z * zh];
  const grassy = k === 'grass' || k === 'forsale' || k === 'wild' || k === 'locked';
  // großflächige Variation (zwei Frequenzen) statt Schachbrett; Gras leicht ins Gelbe/Dunkle verschoben
  // Rasen: eine Farbe je Landart (keine Kachelnähte); großflächige Variation + Halme legt groundOverlay() je Chunk darüber
  let top = t.a;
  if (!grassy && t.b) top = hash(seed) > 0.5 ? t.a : t.b;
  ctx.beginPath(); ctx.moveTo(...P(0, 0)); ctx.lineTo(...P(1, 0)); ctx.lineTo(...P(1, 1)); ctx.lineTo(...P(0, 1)); ctx.closePath();
  ctx.fillStyle = top; ctx.fill(); ctx.strokeStyle = top; ctx.lineWidth = 0.7; ctx.stroke();
  if (lod < 2 && !grassy) texFill(ctx, k === 'asphalt' ? 'speckle' : 'grain', 0.35, s.x, s.y);
  // Trittspuren: Rasen neben Wegen ist abgelaufen (Verlauf von der Wegkante weg)
  if (grassy && k === 'grass' && lod < 2 && o.state) {
    const ps = pathSet(o.state);
    if (ps.size) {
      const sides = [[0, -1, [0, 0], [1, 0]], [1, 0, [1, 0], [1, 1]], [0, 1, [1, 1], [0, 1]], [-1, 0, [0, 1], [0, 0]]];
      for (const [dx, dy, e0, e1] of sides) {
        if (!ps.has((x + dx) + ',' + (y + dy))) continue;
        // Kante in Weltkoordinaten → Bildschirm relativ zum Kachel-Ursprung
        const A0 = iso.toScreen(x + e0[0], y + e0[1]), A1 = iso.toScreen(x + e1[0], y + e1[1]), C = iso.toScreen(x + 0.5, y + 0.5), O = iso.toScreen(x, y);
        const ox = s.x, oy = s.y, m = [(A0[0] + A1[0]) / 2 - ox, (A0[1] + A1[1]) / 2 - oy], c = [C[0] - ox, C[1] - oy];
        const g = ctx.createLinearGradient(m[0], m[1], m[0] + (c[0] - m[0]) * 0.75, m[1] + (c[1] - m[1]) * 0.75);
        const wn = 0.22 + vnoise(x + dx * 0.5, y + dy * 0.5, 0.7, 3) * 0.3;
        g.addColorStop(0, `rgba(150,134,92,${wn})`); g.addColorStop(0.35, `rgba(150,134,92,${wn * 0.3})`); g.addColorStop(1, 'rgba(150,134,92,0)');
        ctx.beginPath(); ctx.moveTo(...P(0, 0)); ctx.lineTo(...P(1, 0)); ctx.lineTo(...P(1, 1)); ctx.lineTo(...P(0, 1)); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
        void O;
      }
    }
  }
  let e = o.edges;
  if (!e && iso.toView && iso.w > 1) { const v = iso.toView(x + 0.5, y + 0.5), VW = iso.rot & 1 ? iso.h : iso.w, VH = iso.rot & 1 ? iso.w : iso.h; e = { s: Math.floor(v[1]) === VH - 1, e: Math.floor(v[0]) === VW - 1 }; }
  e = e || {};
  const dep = o.depth ?? 1.1;
  const skirt = (q0, q1, dark) => { // Erdschnitt mit Schichten: Grasnarbe, Humus, heller Unterboden
    const quad = (z0, z1, c) => { ctx.beginPath(); ctx.moveTo(...P(q0[0], q0[1], -z0)); ctx.lineTo(...P(q1[0], q1[1], -z0)); ctx.lineTo(...P(q1[0], q1[1], -z1)); ctx.lineTo(...P(q0[0], q0[1], -z1)); ctx.closePath(); ctx.fillStyle = c; ctx.fill(); };
    const d = dark ? -0.16 : 0;
    quad(0, dep, shade('#6b4e35', d)); quad(dep * 0.45, dep, shade('#8a6a48', d)); quad(0, 0.22, shade('#4a3a28', d));
    if (grassy) quad(0, 0.07, shade(top, d - 0.15));
    if (lod < 2) { ctx.beginPath(); ctx.moveTo(...P(q0[0], q0[1], 0)); ctx.lineTo(...P(q1[0], q1[1], 0)); ctx.lineTo(...P(q1[0], q1[1], -dep)); ctx.lineTo(...P(q0[0], q0[1], -dep)); ctx.closePath(); texFill(ctx, 'speckle', 0.5, s.x, s.y); }
  };
  if (e.s) skirt([0, 1], [1, 1], false);
  if (e.e) skirt([1, 0], [1, 1], true);
  if (lod === 0) {
    if ((k === 'grass' || k === 'wild') && hash(seed) > 0.62) { // vereinzelte dunklere Grasbüschel, sehr selten Gänseblümchen
      const r1 = hash(seed + 1), r2 = hash(seed + 2), q = P(0.2 + r1 * 0.6, 0.2 + r2 * 0.6);
      ctx.strokeStyle = shade(top, -0.22); ctx.lineWidth = 0.8; ctx.lineCap = 'round'; ctx.beginPath();
      for (let i = 0; i < 5; i++) { const dx = (hash(seed + 20 + i) - 0.5) * 6, h = 2 + hash(seed + 30 + i) * 2.5; ctx.moveTo(q[0] + dx, q[1]); ctx.lineTo(q[0] + dx * 1.3, q[1] - h); }
      ctx.stroke();
      if (hash(seed + 9) > 0.965) { ctx.fillStyle = hash(seed + 4) > 0.4 ? 'rgba(250,250,245,.9)' : 'rgba(232,200,70,.9)'; ctx.beginPath(); ctx.arc(q[0] + 5, q[1] - 0.5, 0.9, 0, TAU); ctx.fill(); }
    } else if (k === 'path' || k === 'plaza') {
      ctx.strokeStyle = t.joint; ctx.lineWidth = 0.7; ctx.beginPath();
      ctx.moveTo(...P(0.5, 0)); ctx.lineTo(...P(0.5, 1)); ctx.moveTo(...P(0, 0.5)); ctx.lineTo(...P(1, 0.5)); ctx.stroke();
    } else if (k === 'water') {
      const ph = (o.t || 0) * 1.5 + hash(seed) * 6; ctx.strokeStyle = t.hi; ctx.globalAlpha = 0.5 + Math.sin(ph) * 0.3; ctx.lineWidth = 1.2;
      const q = P(0.3, 0.5); ctx.beginPath(); ctx.moveTo(q[0] - 5, q[1]); ctx.quadraticCurveTo(q[0], q[1] - 2, q[0] + 5, q[1]); ctx.stroke(); ctx.globalAlpha = 1;
    }
  }
  // Grundstücksgrenzen: gestrichelt an den Plot-Kanten kaufbarer Plots, Preisschild in der Plot-Mitte
  const pl = o.plot;
  if (pl && kind === 'forSale' && lod < 2) {
    const P8 = pl.size || 8, lx = x - pl.x0, ly = y - pl.y0;
    ctx.strokeStyle = T.forsale.dash; ctx.lineWidth = 1.4; ctx.setLineDash([5, 4]); ctx.beginPath();
    const edge = (wx0, wy0, wx1, wy1) => { const a = iso.toScreen(wx0, wy0), b = iso.toScreen(wx1, wy1); ctx.moveTo(a[0] - s.x, a[1] - s.y); ctx.lineTo(b[0] - s.x, b[1] - s.y); };
    if (iso.toScreen(0, 0) && Array.isArray(iso.toScreen(0, 0))) {
      if (lx === 0) edge(x, y, x, y + 1); if (ly === 0) edge(x, y, x + 1, y);
      if (lx === P8 - 1) edge(x + 1, y, x + 1, y + 1); if (ly === P8 - 1) edge(x, y + 1, x + 1, y + 1);
    }
    ctx.stroke(); ctx.setLineDash([]);
    if (lx === (P8 >> 1) && ly === (P8 >> 1) && o.price !== false) {
      const price = pl.price ?? o.price; const c = P(0, 0);
      priceSign(ctx, c[0], c[1], iso.TILE_W / 64, price != null ? '🪙 ' + (typeof price === 'number' ? fmtN(price) : price) : 'Land kaufen');
    }
  }
  ctx.restore();
}
const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' Mio.' : Math.round(n).toLocaleString('de-DE'));
function priceSign(ctx, x, y, s, label) {
  ctx.fillStyle = A.woodDark; ctx.fillRect(x - 1.5 * s, y - 26 * s, 3 * s, 26 * s);
  ctx.font = `800 ${11 * s}px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`;
  const tw = ctx.measureText(label).width + 14 * s;
  ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(40,60,90,.25)'; ctx.shadowBlur = 6 * s; ctx.shadowOffsetY = 2 * s;
  rr(ctx, x - tw / 2, y - 44 * s, tw, 20 * s, 7 * s); ctx.fill(); ctx.shadowColor = 'transparent';
  ctx.fillStyle = A.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y - 33.5 * s);
}

/** Grundstücks-Rand als Ganzes (für eigene Renderer/Mockups): owned | forsale | hover. */
export function drawPlotBorder(ctx, r, o = {}) {
  const iso = isoOf(o), kind = o.kind || 'owned';
  const C = (x, y, z = 0) => scr(iso, x, y, z);
  const pts = [C(r.x, r.y), C(r.x + r.w, r.y), C(r.x + r.w, r.y + r.h), C(r.x, r.y + r.h)];
  ctx.save();
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath();
  if (kind === 'forsale' || kind === 'hover') {
    ctx.fillStyle = kind === 'hover' ? 'rgba(124,198,245,.22)' : 'rgba(255,255,255,.12)'; ctx.fill();
    ctx.setLineDash([6, 5]); ctx.lineDashOffset = -(o.t || 0) * 12; ctx.strokeStyle = kind === 'hover' ? '#3a8fd6' : T.forsale.dash; ctx.lineWidth = kind === 'hover' ? 2.5 : 1.6; ctx.stroke(); ctx.setLineDash([]);
    if (o.price != null || o.label) { const c = C(r.x + r.w / 2, r.y + r.h / 2); priceSign(ctx, c.x, c.y, iso.TILE_W / 64, o.label || ('🪙 ' + o.price)); }
  } else { ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.2; ctx.stroke(); }
  ctx.restore();
}

// ── Fans ─────────────────────────────────────────────────────────────────
// ENGINE-Felder: {x,y,z, dir, mode:'walk'|'queue'|'seat'|'leave', shirt:0..7, mood:0..1, step:0..1, id}; o.sx/o.sy = Füße in px.
// Eigene Felder: state ('walk'|'queue'|'seated'|'idle'|'cheer'), team ('home'|'away'), color, thought.
function shirtOf(fan, id) {
  if (fan.color) return fan.color;
  const tmAway = fan.team === 'away', tm = tmAway ? TEAM.away : TEAM.home;
  if (typeof fan.shirt === 'number') { const i = fan.shirt & 7; return i < 4 ? tm.main : i === 4 ? tm.alt : i === 5 ? TEAM.away.main : pick(TEAM.neutral, hash(id + 3)); }
  const r = hash(id); return r > 0.86 ? pick(TEAM.neutral, hash(id + 3)) : (hash(id + 1) > 0.78 ? tm.alt : tm.main);
}
export function drawFan(ctx, fan, o = {}) {
  const iso = isoOf(o), t = o.t || 0, lod = o.lod || 0;
  const s = o.sx != null ? { x: o.sx, y: o.sy } : scr(iso, fan.x, fan.y, fan.z || 0);
  const id = typeof fan.id === 'number' ? fan.id : hashStr(fan.id || `${fan.x},${fan.y}`);
  const k = iso.TILE_W / 64 * (o.size || 1) * 1.9;
  const tm = fan.team === 'away' ? TEAM.away : teamOf(o);
  const mode = fan.mode || fan.state || 'idle';
  const c = outfitOf(id, tm, 0.05);
  if (typeof fan.shirt === 'number') { const i = fan.shirt & 7; c.shirt = i < 4 ? muted(tm.kit || tm.main, 0.18, 0.06) : i === 4 ? '#ecebe6' : i === 5 ? muted(TEAM.away.kit, 0.18, 0.06) : pick(TEAM.neutral, hash(id + 3)); }
  if (fan.color) c.shirt = fan.color;
  const walking = mode === 'walk' || mode === 'walking' || mode === 'leave';
  const ph = fan.step != null ? fan.step * TAU : t * 9 + hash(id) * 20;
  const side = iso.sideScreen && fan.dir ? iso.sideScreen(fan.dir) : (hash(id + 1) > 0.5 ? 'right' : 'back-left');
  if (mode === 'seat' || mode === 'seated') seatedPerson(ctx, s.x, s.y, k, c, true, lod, tm);
  else walker(ctx, s.x, s.y, k, c, side, ph, walking, lod);
  if (fan.mood != null && fan.mood < 0.3 && lod === 0 && !fan.thought) { ctx.fillStyle = '#7cc6f5'; ctx.beginPath(); ctx.arc(s.x + 1.8 * k, s.y - 11 * k, 0.55 * k, 0, TAU); ctx.fill(); } // Schweißtropfen
  if (fan.thought && lod < 2) drawThought(ctx, s.x, s.y - 13 * k, typeof fan.thought === 'string' ? { text: fan.thought } : fan.thought);
}

// Gedanken-Text → Symbol (RCT-Blasen). Unbekannt → 💭
const THOUGHT_ICON = [
  [/teuer|preis|geld/i, '💸'], [/platz|sitz|voll/i, '🪑'], [/klo|wc|toilette|pinkeln/i, '🚽'], [/schlange|warten|lange/i, '⏳'],
  [/hunger|wurst|essen|brezel/i, '🌭'], [/durst|bier|trinken/i, '🍺'], [/weg|verlaufen|eingang|finde/i, '🗺️'], [/schal|trikot|shop/i, '🧣'],
  [/regen|nass/i, '🌧️'], [/dreck|müll|schmutz/i, '🗑️'], [/tor|super|toll|geil|stimmung|liebe/i, '😍'], [/langweil/i, '🥱'],
];
export function thoughtIcon(text) { for (const [re, ic] of THOUGHT_ICON) if (re.test(text)) return ic; return '💭'; }
/** Gedankenblase. Zwei Formen: drawThought(ctx, sx, sy, {icon,text,mood}) oder drawThought(ctx, text|{icon,text}, {sx, sy, mood}). */
export function drawThought(ctx, x, y, o = {}) {
  if (typeof x !== 'number') { const th = typeof x === 'string' ? { text: x } : (x || {}); const oo = y || {}; return drawThought(ctx, oo.sx, oo.sy, { ...th, mood: th.mood ?? oo.mood }); }
  const text = o.text || '', icon = o.icon || thoughtIcon(text);
  const bad = o.mood === 'bad' || (typeof o.mood === 'number' && o.mood < 0.4);
  ctx.save();
  ctx.font = `800 11px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`;
  const tw = text ? ctx.measureText(text).width + 6 : 0, w = 22 + tw, h = 20;
  const bx = x - w / 2, by = y - h - 8;
  ctx.shadowColor = 'rgba(40,60,90,.22)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#ffffff'; rr(ctx, bx, by, w, h, 10); ctx.fill();
  ctx.beginPath(); ctx.arc(x - 2, y - 5, 2.6, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(x, y - 1.5, 1.5, 0, TAU); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.font = '12px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; ctx.fillText(icon, bx + 5, by + h / 2 + 1);
  if (text) { ctx.font = `800 11px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`; ctx.fillStyle = bad ? '#d9434a' : A.ink; ctx.fillText(text, bx + 21, by + h / 2 + 0.5); }
  ctx.restore();
}

// ── Sitzende Zuschauer auf Sitz-Teilen (ENGINE ruft das nach drawPiece mit o.fill 0..1) ──────────────
// Sitzplätze je drawKey in lokalen Koordinaten [lx, ly, z]; dieselbe Geometrie wie die Sitze oben.
function seatSpots(key, def, W, D) {
  const out = [];
  if (key === 'chair') out.push([0.5, 0.52, 0.46]);
  else if (key === 'bench') for (let i = 0; i < Math.max(1, Math.round(W * 2)); i++) out.push([(i + 0.5) * W / Math.max(1, Math.round(W * 2)), 0.5, 0.47]);
  else if (key === 'seatrow') for (let r = 0; r < D; r++) for (let i = 0; i < W * 2; i++) out.push([0.25 + i * 0.5, r + 0.52, 0.18]);
  else if (key === 'terrace') {
    const { n, dep, rise, wall } = standGeom(def, W, D, true), per = Math.max(1, Math.round(W * 2));
    for (let i = 0; i < n; i++) for (let k = 0; k < per; k++) out.push([(k + 0.5) * (W / per), wall + i * dep + dep * 0.5, (n - i) * rise, i, 'y']);
  } else if (key === 'stand') {
    const pr = standProfile(def, W, D), xs = seatXs(W);
    pr.rows.forEach((r, i) => { for (const x of xs) out.push([x, r.y0 + pr.dep * 0.52, r.z, i, 'y']); });
  } else if (key === 'corner') {
    const B = bowlProfile(def, W, D);
    if (!B.terr) B.rows.forEach((r, i) => { for (const s of bowlSeats(r.r1 - 0.52, B.X, B.dx, B.dy)) out.push([s.x, s.y, r.z, i, s.half]); });
    else B.rows.forEach((r, i) => { for (const s of bowlSeats(r.r1 - 0.5, B.X, B.dx, B.dy)) out.push([s.x, s.y, r.z, i, s.half]); });
  }
  return out;
}
export function drawCrowd(ctx, def, o = {}) {
  def = def || {};
  const iso = isoOf(o), fill = Math.max(0, Math.min(1, o.fill || 0)); if (!fill) return;
  const mp = mapDef(def), key = mp.key; def = mp.def;
  if ((o.lod || 0) >= 2 && (key === 'stand' || key === 'corner' || key === 'terrace')) return;   // LOD 2: Publikum als Tönung der Sitzschräge
  const prot = (o.rot || 0) & 3, rot = (prot + viewRotOf(iso, o)) & 3;
  const [W, D] = def.footprint ? [def.footprint[0] || 1, def.footprint[1] || 1] : [1, 1];
  const p = new Pen(ctx, iso, W, D, rot, o.lod || 0);
  let spots = seatSpots(key, def, W, D);
  if (!spots.length) { // unbekanntes Sitz-Teil: Raster auf halber Höhe
    const n = Math.max(1, o.seats || def.seats || 4), cols = Math.max(1, Math.round(Math.sqrt(n * W / D))), rows = Math.ceil(n / cols);
    for (let i = 0; i < n; i++) spots.push([((i % cols) + 0.5) / cols * W, (Math.floor(i / cols) + 0.5) / rows * D, Math.max(0.2, (def.height || 1) * 0.55)]);
  }
  // Von hinten gesehen (lokale Front zeigt weg): nur die oberste Reihe lugt über die Rückwand
  const vis = (dx, dy) => { const d = p.dir(dx, dy); return d[0] === 1 || d[1] === 1; };
  if (key === 'stand' || key === 'terrace' || key === 'corner') { const fy = vis(0, 1), fx = vis(1, 0); spots = spots.filter((s) => (s[4] === 'x' ? fx : fy) || s[3] === 0); }
  // Realistische Belegung: Freundesgruppen (glattes Rauschen über den Sitzplätzen), bevorzugt mittlere/untere Reihen, Zufall
  const seed = hashStr(o.piece?.uid ?? `${o.x},${o.y}`), n = Math.round(spots.length * fill);
  let nRows = 1; for (const sp of spots) if (sp[3] != null && sp[3] + 1 > nRows) nRows = sp[3] + 1;
  const score = (sp, i) => { const rp = sp[3] != null && nRows > 1 ? 1 - Math.abs(sp[3] / (nRows - 1) - 0.62) : 0.5; return hash(seed + i * 7) * 0.45 + vnoise(sp[0] * 1.3, sp[1] * 2.1, 1, seed & 0xffff) * 0.37 + rp * 0.18; };
  const chosen = spots.map((sp, i) => [score(sp, i), sp]).sort((a, b) => b[0] - a[0]).slice(0, n).map((e) => e[1]);
  ctx.save();
  if (o.x != null) { const [fw, fh] = footprintOf(def, prot); const s = originOf(iso, o.x, o.y, fw, fh, o.z || 0); ctx.translate(s.x, s.y); }
  const k = iso.TILE_W / 64 * 1.9, far = (o.lod || 0) >= 2, tm = teamOf(o), zh = ZH(iso);
  const frontVis = vis(0, 1);
  const pts = chosen.map((s, i) => { const q = p.P(s[0], s[1], s[2]); return [q[0], q[1], p.depthOf(s[0], s[1]), hashStr(seed + ':' + i), s]; }).sort((a, b) => a[2] - b[2]);
  const pan = (key === 'chair' || key === 'bench') ? 0 : 0.13 * zh;
  for (const [x, y, , h, sp] of pts) {
    const c = outfitOf(h, tm);
    if (far) { ctx.fillStyle = c.shirt; ctx.fillRect(x - 1.3 * k, y - 4.5 * k, 2.6 * k, 3.8 * k); continue; }
    const front = sp[4] === 'x' ? vis(1, 0) : frontVis;
    seatedPerson(ctx, x, y - pan, k, c, front, o.lod || 0, tm);
  }
  ctx.restore();
}

// ── kleine Symbole ───────────────────────────────────────────────────────
function badge(ctx, x, y, s, bg, fg, label) {
  ctx.save(); ctx.shadowColor = 'rgba(40,60,90,.25)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill(); ctx.shadowColor = 'transparent';
  ctx.strokeStyle = fg; ctx.lineWidth = Math.max(1, s * 0.14); ctx.stroke();
  ctx.fillStyle = fg; ctx.font = `900 ${s * (label.length > 1 ? 0.8 : 1.05)}px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y + s * 0.06); ctx.restore();
}
function ticketIcon(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.25); ctx.fillStyle = A.yellow; rr(ctx, -s, -s * 0.55, s * 2, s * 1.1, s * 0.2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillRect(-s * 0.35, -s * 0.55, s * 0.1, s * 1.1); ctx.restore();
}
function foodIcon(ctx, x, y, s, v) {
  ctx.save(); ctx.shadowColor = 'rgba(40,60,90,.22)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, s * 0.72, 0, TAU); ctx.fill(); ctx.shadowColor = 'transparent';
  if (v === 'bier') { ctx.fillStyle = A.yellow; rr(ctx, x - s * 0.3, y - s * 0.3, s * 0.5, s * 0.66, s * 0.08); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - s * 0.18, y - s * 0.32, s * 0.16, 0, TAU); ctx.arc(x + s * 0.06, y - s * 0.34, s * 0.16, 0, TAU); ctx.fill(); ctx.strokeStyle = A.yellow; ctx.lineWidth = s * 0.1; ctx.beginPath(); ctx.arc(x + s * 0.24, y, s * 0.14, -1.4, 1.4); ctx.stroke(); }
  else if (v === 'brezel') { ctx.strokeStyle = A.woodDark; ctx.lineWidth = s * 0.16; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(x - s * 0.17, y + s * 0.02, s * 0.24, 0, TAU); ctx.moveTo(x + s * 0.41, y + s * 0.02); ctx.arc(x + s * 0.17, y + s * 0.02, s * 0.24, 0, TAU); ctx.stroke(); }
  else if (v === 'kaffee') { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#8f5f40'; ctx.lineWidth = s * 0.1; rr(ctx, x - s * 0.3, y - s * 0.22, s * 0.5, s * 0.5, s * 0.1); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(x + s * 0.24, y + s * 0.02, s * 0.12, -1.4, 1.4); ctx.stroke(); ctx.fillStyle = '#8f5f40'; ctx.fillRect(x - s * 0.25, y - s * 0.18, s * 0.4, s * 0.1); ctx.strokeStyle = 'rgba(143,95,64,.5)'; ctx.beginPath(); ctx.moveTo(x - s * 0.1, y - s * 0.3); ctx.quadraticCurveTo(x - s * 0.2, y - s * 0.42, x - s * 0.06, y - s * 0.52); ctx.stroke(); }
  else if (v === 'eis') { ctx.fillStyle = '#e8b56a'; ctx.beginPath(); ctx.moveTo(x - s * 0.2, y - s * 0.05); ctx.lineTo(x + s * 0.2, y - s * 0.05); ctx.lineTo(x, y + s * 0.45); ctx.closePath(); ctx.fill(); ctx.fillStyle = A.pink; ctx.beginPath(); ctx.arc(x, y - s * 0.12, s * 0.22, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - s * 0.06, y - s * 0.32, s * 0.12, 0, TAU); ctx.fill(); }
  else if (v === 'pommes') { ctx.fillStyle = A.yellow; for (let i = 0; i < 4; i++) ctx.fillRect(x - s * 0.28 + i * s * 0.15, y - s * 0.42, s * 0.1, s * 0.4); ctx.fillStyle = A.red; rr(ctx, x - s * 0.34, y - s * 0.06, s * 0.68, s * 0.42, s * 0.08); ctx.fill(); }
  else { ctx.strokeStyle = '#c8703f'; ctx.lineWidth = s * 0.26; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - s * 0.34, y + s * 0.12); ctx.quadraticCurveTo(x, y - s * 0.12, x + s * 0.34, y + s * 0.12); ctx.stroke(); ctx.strokeStyle = A.yellow; ctx.lineWidth = s * 0.06; ctx.beginPath(); ctx.moveTo(x - s * 0.22, y + s * 0.02); ctx.lineTo(x - s * 0.1, y - s * 0.04); ctx.lineTo(x + s * 0.02, y + s * 0.02); ctx.lineTo(x + s * 0.14, y - s * 0.04); ctx.stroke(); }
  ctx.restore();
}
const CAR_COLS = ['#e9e9e6', '#c9ccd0', '#9aa0a8', '#2b2e33', '#43474f', '#1f3d6b', '#8c1f24', '#5a6d7d', '#e9e9e6', '#2b2e33', '#6b7d5a', '#b8a58a', '#304a8c'];
// PKW ≈ 4,4 × 1,8 × 1,45 m → 2,2 × 0,9 Kacheln, 0,72 hoch. Längs lokal y, Front zeigt nach dir (+1 → +y). Karosserie mit Motorhaube,
// Glas-Kabine (Seiten- + Front/Heckscheibe mit Himmelsreflex), Räder an der sichtbaren Seite, Kontaktschatten.
function car(p, cx, cy, col, z = 0, dir = 1) {
  const w = 0.9, L = 2.2, x0 = cx - w / 2, y0 = cy - L / 2, f = dir >= 0 ? 1 : -1, Y = (t) => (f > 0 ? y0 + t : y0 + L - t); // t: 0 = Heck … L = Front
  const glass = '#2e3a48', glassHi = '#7f97ab', body = col, zb = z + 0.1, zt = z + 0.42, zr = z + 0.72;
  p.group(cx, cy, () => {
    p.poly([[x0 - 0.04, y0 - 0.04, z + 0.003], [x0 + w + 0.08, y0 - 0.04, z + 0.003], [x0 + w + 0.08, y0 + L + 0.06, z + 0.003], [x0 - 0.04, y0 + L + 0.06, z + 0.003]], 'rgba(10,14,24,.32)');
    const side = p.dir(1, 0), nearX = side[0] + side[1] > 0 ? x0 + w : x0;   // sichtbare Längsseite
    const wheel = (t, xx) => p.at(xx, Y(t), z + 0.15, (ctx, sx, sy) => { const r = p.hw * 0.15; ctx.fillStyle = '#121418'; ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.62, r, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#9aa0a8'; ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.3, r * 0.48, 0, 0, TAU); ctx.fill(); });
    for (const t of [0.42, 1.78]) wheel(t, nearX === x0 ? x0 + w : x0);
    // Unterbau + Schultern (Prisma mit abgeschrägter Front/Heck)
    const ya = Math.min(Y(0.05), Y(L - 0.05)), yb = Math.max(Y(0.05), Y(L - 0.05));
    p.box(x0, ya, w, yb - ya, zb, zt - zb, { top: shade(body, 0.06), left: shade(body, -0.1), right: shade(body, -0.28) }, { line: false, hi: false, ao: false });
    // Kabine: etwas schmaler, zwischen t = 0.55 (Heckscheibe) und 1.55 (Windschutzscheibe)
    const cy0 = Math.min(Y(0.62), Y(1.5)), cy1 = Math.max(Y(0.62), Y(1.5)), ci = 0.07;
    p.box(x0 + ci, cy0, w - ci * 2, cy1 - cy0, zt, zr - zt - 0.03, { top: shade(body, 0.04), left: glass, right: shade(glass, -0.2) }, { line: false, hi: false, ao: false });
    // Front-/Heckscheibe (geneigt) – nur die zur Kamera zeigende ist sichtbar
    const slope = (tA, tB) => { const yA = Y(tA), yB = Y(tB); p.poly([[x0 + ci, yA, zr - 0.03], [x0 + w - ci, yA, zr - 0.03], [x0 + w - ci, yB, zt], [x0 + ci, yB, zt]], glass); p.poly([[x0 + ci + 0.05, yA, zr - 0.04], [x0 + w - ci - 0.05, yA, zr - 0.04], [x0 + w - ci - 0.05, (yA + yB) / 2, (zr + zt) / 2 - 0.02]], 'rgba(170,195,215,.35)'); };
    const fwd = p.dir(0, f); if (fwd[0] + fwd[1] > 0) slope(1.5, 1.82); else slope(0.62, 0.34);
    if (p.detail) {
      p.poly([[x0 + ci, cy0 + (cy1 - cy0) * 0.48, zr - 0.03], [x0 + w - ci, cy0 + (cy1 - cy0) * 0.48, zr - 0.03]], null, { stroke: shade(body, -0.05), lw: 0.6 }); // Dachkante
      p.face(x0, ya, w, yb - ya, side[0] + side[1] > 0 ? 'right' : 'left', 0.25, L - 0.25, zt - 0.02, zt, glassHi);           // Gürtellinie-Glanz
      // Lichter: vorne hell, hinten rot
      for (const [t, c] of [[L - 0.06, '#f3f1e4'], [0.06, '#9c1f22']]) { const yy = Y(t); for (const xx of [x0 + 0.1, x0 + w - 0.22]) p.poly([[xx, yy, zt - 0.1], [xx + 0.12, yy, zt - 0.1], [xx + 0.12, yy, zt - 0.03], [xx, yy, zt - 0.03]], c); }
    }
    for (const t of [0.42, 1.78]) wheel(t, nearX);
  });
}
// Ein Drehkreuz: Edelstahlgehäuse mit grüner/roter Ampel, Dreiarm-Sperre, Ticketleser
function turnstileUnit(p, cx, cy, z) {
  p.box(cx - 0.32, cy - 0.12, 0.14, 0.24, z, 0.5, { top: '#c9ced4', left: '#b3b9c0', right: '#7f868e' }, { line: false, hi: false });
  p.box(cx + 0.18, cy - 0.12, 0.14, 0.24, z, 0.5, { top: '#c9ced4', left: '#b3b9c0', right: '#7f868e' }, { line: false, hi: false });
  p.cyl(cx - 0.16, cy, z, 0.04, 0.46, '#9aa1a9');
  for (const a of [0, 2.1, 4.2]) p.poly([[cx - 0.16, cy, z + 0.4], [cx - 0.16 + Math.cos(a) * 0.22, cy + Math.sin(a) * 0.22, z + 0.36]], null, { stroke: '#d5d9de', lw: 1, open: true });
  if (p.detail) { p.ball(cx - 0.25, cy - 0.12, z + 0.52, 0.025, light().night > 0.3 ? '#7dffb0' : '#3fae6a', { bias: 0.1 }); p.box(cx - 0.3, cy - 0.04, 0.1, 0.08, z + 0.5, 0.06, '#2a2d33', { line: false, hi: false, ao: false }); }
}
function tent(p, x, y, w, d, c1, c2) { // Faltpavillon: vier Stahlbeine, Spitzdach, Volant ringsum
  const z = 0.95, top = 1.45;
  for (const [lx, ly] of [[x + 0.04, y + 0.04], [x + w - 0.04, y + 0.04], [x + w - 0.04, y + d - 0.04], [x + 0.04, y + d - 0.04]]) p.poly([[lx, ly, 0], [lx, ly, z]], null, { stroke: '#8f969e', lw: 0.9, open: true });
  const cx = x + w / 2, cy = y + d / 2, c = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4], wn = p.dir(b[1] - a[1], -(b[0] - a[0])), lit = wn[1] > 0; p.poly([[a[0], a[1], z], [b[0], b[1], z], [cx, cy, top]], shade(i % 2 ? c2 : c1, lit ? -0.02 : wn[0] > 0 ? -0.2 : 0.04)); }
  for (const side of ['front', 'right', 'back', 'left']) p.face(x, y, w, d, side, 0, side === 'front' || side === 'back' ? w : d, z - 0.14, z, (lit) => shade(c1, lit ? -0.05 : -0.2));
}
function railBed(p, W, D) {
  p.box(0, 0, W, D, 0, 0.06, '#d9d3c8', { line: false, hi: false });
  for (let x = 0.15; x < W; x += 0.4) p.box(x, D / 2 - 0.45, 0.14, 0.9, 0.06, 0.03, A.woodDark, { line: false, hi: false });
  p.box(0, D / 2 - 0.32, W, 0.05, 0.09, 0.05, A.steelDark, { line: false, hi: false }); p.box(0, D / 2 + 0.27, W, 0.05, 0.09, 0.05, A.steelDark, { line: false, hi: false });
}
function vehicle(p, x, y, w, d, h, body, stripe, z = 0.06) {
  p.box(x, y, w, d, z + 0.1, h, body);
  p.face(x, y, w, d, 'front', 0.1, w - 0.1, z + h * 0.45, z + h * 0.8, A.glass);
  p.face(x, y, w, d, 'front', 0, w, z + 0.25, z + 0.42, stripe);
  p.face(x, y, w, d, 'right', 0.1, d - 0.1, z + h * 0.45, z + h * 0.8, A.glassDark);
  p.face(x, y, w, d, 'right', 0, d, z + 0.25, z + 0.42, stripe);
}

// ── Schattenebene (ENGINE-Renderer: shadowOf beim Szenenaufbau, drawShadows je Chunk nach den flachen Teilen) ─────────
// Ein Sonnenstand für alles (material.js SUN). Schlagschatten = konvexe Hülle aus Grundriss und um z·SUN versetzter Oberkante,
// alle Hüllen gleich orientiert → eine Füllung (nonzero) ergibt die Vereinigung ohne doppeltes Abdunkeln. Dazu drei weiche
// AO-Ringe um den Fuß jedes bodenständigen Teils (Kontaktschatten). Schatten fallen nur auf Boden/flache Teile.
// Grundriss der eigentlichen Kunst (lokal, Anteil des Footprints) für kleine/eingerückte Teile: [x0, y0, x1, y1, Höhe]
const ART_BOX = { gnome: [0.4, 0.4, 0.6, 0.6, 0.45], planter: [0.22, 0.22, 0.78, 0.78, 1.05], grill: [0.25, 0.15, 0.85, 0.85, 0.7], dixi: [0.22, 0.22, 0.78, 0.78, 1.75],
  gate: [0.04, 0.42, 0.96, 0.58, 1.1], flowers: [0.05, 0.05, 0.95, 0.95, 0.35], merchtable: [0.1, 0.25, 0.9, 0.75, 1.45], statue: [0.15, 0.15, 0.85, 0.85, 2.4],
  fountain: [0.08, 0.08, 0.92, 0.92, 0.45], ticket: [0.08, 0.08, 0.92, 0.92, 1.65], turnstile: [0.02, 0.2, 0.98, 0.8, 1.15], busstop: [0.06, 0.04, 0.94, 0.5, 1.85] };
const ART_H = { kiosk: 1.6, toilet: 1.75, fanshop: 2.3, firstaid: 1.55, ticket: 1.65, clubhouse: 2.6, turnstile: 1.15, gate: 1.1, dixi: 1.75, tent: 1.7,
  merchtable: 1.45, busstop: 1.85, train: 2.7, tram: 1.75, grill: 0.75, ledboard: 0.7, flipboard: 2.0, beergarden: 1.5, foodrow: 1.6, hedge: 0.7,
  flowers: 0.35, planter: 1.1, gnome: 0.45, bikes: 0.5, wheelchair: 0.7, fountain: 0.5, statue: 2.4, fireworks: 0.6, dronepad: 0.12, pool: 0.3 };
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}
/** Shadow geometry of a placed piece in world px: {cast:[[ [sx,sy]… ]…], ao:[ring0, ring1, ring2], x0,y0,x1,y1} | null */
export function shadowOf(def, o = {}) {
  SHADOW_LAYER = true;
  def = def || {};
  const mp = mapDef(def), key = mp.key; def = mp.def;
  if (def.flat || key === 'path' || key === 'parking' || key === 'pitch' || key === 'goal') return null;
  const iso = isoOf(o), prot = (o.rot || 0) & 3, rot = (prot + viewRotOf(iso, o)) & 3;
  const [W, D] = def.footprint ? [def.footprint[0] || 1, def.footprint[1] || 1] : [1, 1];
  const [fw, fh] = footprintOf(def, prot), v = iso.viewRect ? iso.viewRect(o.x, o.y, fw, fh) : { vx0: o.x, vy0: o.y, vx1: o.x + fw, vy1: o.y + fh };
  const pen = new Pen(null, iso, W, D, rot, 0), hw = iso.TILE_W / 2, hh = iso.TILE_H / 2, z0 = o.z || 0, [sa, sb] = SUN.view, L = SUN.len;
  const S = (lx, ly, z) => { const [a, b] = pen.w(lx, ly), vx = v.vx0 + a + z * sa * L, vy = v.vy0 + b + z * sb * L; return [(vx - vy) * hw, (vx + vy) * hh]; };
  const cast = []; let base = null;
  // prism over a local rectangle with per-corner top heights (relative to the piece base)
  const prism = (x0, y0, x1, y1, zb, zt) => { if (!base && zb <= 0.001) base = [x0, y0, x1, y1]; const t = typeof zt === 'number' ? [zt, zt, zt, zt] : zt; const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; const pts = []; c.forEach(([x, y], i) => { pts.push(S(x, y, z0 + zb)); pts.push(S(x, y, z0 + t[i])); }); cast.push(hull(pts)); };
  const pole = (x, y, h, r, zb = 0) => cast.push(hull([S(x - r, y - r, z0 + zb), S(x + r, y + r, z0 + zb), S(x - r, y - r, z0 + h), S(x + r, y + r, z0 + h), S(x + r, y - r, z0 + zb), S(x + r, y - r, z0 + h)]));
  const blob = (x, y, z, r, n = 10) => { const pts = []; for (let i = 0; i < n; i++) { const a = i / n * TAU; pts.push(S(x + Math.cos(a) * r, y + Math.sin(a) * r, z0 + z)); } cast.push(hull(pts)); };
  if (key === 'stand') {
    const pr = standProfile(def, W, D), fz = pr.level ? pr.rows[pr.rows.length - 1].z : pr.rows[pr.rows.length - 1].z;
    prism(0, pr.back, W, pr.level ? pr.lip : D, pr.level ? pr.base : 0, [pr.H0, pr.H0, fz, fz]);
  } else if (key === 'corner') {
    const B = bowlProfile(def, W, D), fz = B.rows[B.rows.length - 1].z;
    cast.push(hull([[0, 0], [W, 0], [W, D], [0, D]].flatMap(([x, y], i) => [S(x, y, z0), S(x, y, z0 + (i === 2 ? fz : B.H0))])));
  } else if (key === 'terrace') {
    const g = standGeom(def, W, D, true); prism(0, 0, W, D, 0, [g.H0, g.H0, g.rise, g.rise]);
  } else if (key === 'seatrow') prism(0.02, 0.02, W - 0.02, D - 0.02, 0, 0.55);
  else if (key === 'chair') prism(0.36, 0.34, 0.64, 0.62, 0, 0.5);
  else if (key === 'bench') prism(0.1, 0.36, W - 0.1, 0.64, 0, def.back === false ? 0.24 : 0.45);
  else if (key === 'floodlight') {
    const H = def.height || 7, wood = def.mat === 'wood', modern = def.mat === 'modern';
    pole(W / 2, D / 2, H, wood ? 0.06 : modern ? 0.2 : 0.16);
    if (!wood) prism(W / 2 - (modern ? 0.9 : 0.55), D / 2 - 0.12, W / 2 + (modern ? 0.9 : 0.55), D / 2 + 0.12, H - (modern ? 1.6 : 1.0), H + 0.1);
  } else if (key === 'tree') {
    const r = hash((o.variant ?? o.seed ?? 3) * 7 + 1), H = Math.max(2.5, (def.height || 2.5) * (0.82 + r * 0.3)), tH = H * 0.34, pine = def.kind === 'pine' || r > 0.82;
    pole(W / 2, D / 2, pine ? H * 0.3 : tH, 0.05);
    const pts = []; for (const [z, rr] of pine ? [[H * 0.18, 0.4], [H * 0.95, 0.04]] : [[tH + 0.15, 0.36], [tH + (H - tH) * 0.5, 0.46], [H - 0.15, 0.3]]) for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; pts.push(S(W / 2 + Math.cos(a) * rr, D / 2 + Math.sin(a) * rr, z0 + z)); }
    cast.push(hull(pts));
  } else if (key === 'flag') pole(W / 2, D / 2, def.height || 3.2, 0.03);
  else if (key === 'lamp') { pole(W / 2, D / 2, 2.25, 0.018); blob(W / 2 + 0.18, D / 2, 2.25, 0.05, 6); }
  else if (key === 'bin') pole(W / 2, D / 2, 0.3, 0.05);
  else if (key === 'roof') {
    const H = def.posts || (def.height > 2 ? def.height : 3.2); prism(0, 0, W, D, H, H + 0.2);
  } else if (key === 'scoreboard' || key === 'ledscreen') {
    const H = def.height || 2.6, big = def.led || key === 'ledscreen'; pole(0.38, D / 2, H, 0.08); pole(W - 0.38, D / 2, H, 0.08); prism(0.05, D / 2 - 0.15, W - 0.05, D / 2 + 0.15, H, H + (big ? 1.8 : 1.3));
  } else if (key === 'fence') prism(0, D / 2 - 0.03, W, D / 2 + 0.03, 0, 0.8);
  else if (key === 'cablecar' || key === 'ferris' || key === 'monorail') { const H = def.height || 8; pole(W / 2, D / 2, H, 0.2); }
  else if (key === 'halo' || key === 'retractroof' || key === 'dome') return null;
  else if (ART_BOX[key]) { const b = ART_BOX[key]; prism(b[0] * W, b[1] * D, b[2] * W, b[3] * D, 0, b[4]); }
  else { const h = ART_H[key] ?? Math.max(0.3, def.height || 1); if (h < 0.15) return null; prism(0.08, 0.08, W - 0.08, D - 0.08, 0, h); }
  // AO rings at the base (only for pieces standing on the ground)
  // AO-Ringe eng um den tatsächlichen Fuß der Kunst (nicht um den Footprint → keine Kachel-Rauten unter kleinen Teilen)
  const ao = [];
  if (z0 < 0.01 && base) {
    const sz = Math.min(base[2] - base[0], base[3] - base[1]), es = sz < 0.6 ? [0.02, 0.05, 0.09] : [0.03, 0.08, 0.15];
    for (const e of es) ao.push(hull([[base[0] - e, base[1] - e], [base[2] + e, base[1] - e], [base[2] + e, base[3] + e], [base[0] - e, base[3] + e]].map(([x, y]) => S(x, y, 0))));
  } else if (z0 < 0.01 && (key === 'tree' || key === 'floodlight' || key === 'flag')) {
    const e = key === 'tree' ? 0.16 : key === 'floodlight' ? 0.3 : 0.06; ao.push(hull([[W / 2 - e, D / 2 - e], [W / 2 + e, D / 2 - e], [W / 2 + e, D / 2 + e], [W / 2 - e, D / 2 + e]].map(([x, y]) => S(x, y, 0))));
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of [...cast, ...ao]) for (const [x, y] of poly) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { cast, ao, x0, y0, x1, y1 };
}
const addPoly = (p, poly) => { if (!poly || poly.length < 3) return; p.moveTo(poly[0][0], poly[0][1]); for (let i = 1; i < poly.length; i++) p.lineTo(poly[i][0], poly[i][1]); p.closePath(); };
/** Draw a chunk's shadows: list = shadowOf() results. One union fill for cast shadows, three soft AO passes. */
export function drawShadows(ctx, list, o = {}) {
  if (!list || !list.length) return;
  const night = light().night, k = 1 - night * 0.55;
  const P = typeof Path2D !== 'undefined' ? Path2D : null; if (!P) return;
  const cp = new P(); for (const s of list) for (const poly of s.cast) addPoly(cp, poly);
  ctx.save();
  ctx.fillStyle = `rgba(18,26,46,${(0.27 * k).toFixed(3)})`; ctx.fill(cp);
  if ((o.lod || 0) >= 2) { ctx.restore(); return; }       // weit weg: nur Schlagschatten, keine AO-Ringe
  for (let i = 2; i >= 0; i--) { const q = new P(); let any = false; for (const s of list) if (s.ao[i]) { addPoly(q, s.ao[i]); any = true; } if (any) { ctx.fillStyle = `rgba(14,20,38,${(0.075 * k).toFixed(3)})`; ctx.fill(q); } }
  ctx.restore();
}
// ── Requisiten an flachen Teilen: Straßenleuchten (+ Abfalleimer) an offenen Wegkanten und Parkplatzrändern ─────────────
// Der Renderer sortiert sie als winzige Teile (eigener Footprint ≈ 0,12 Kacheln) in die Tiefensortierung ein, damit sie
// korrekt vor/hinter Tribünen stehen. Rückgabe: [{k, def, x, y, w, h, height, arm}] in Weltkoordinaten | null.
const LAMP_DEF = { id: '__lamp', drawKey: 'lamp', footprint: [0.12, 0.12], height: 2.3, cat: 'deko' }, BIN_DEF = { id: '__bin', drawKey: 'bin', footprint: [0.12, 0.12], height: 0.35, cat: 'deko' };
export function propsOf(def, o = {}) {
  def = def || {}; const mp = mapDef(def), key = mp.key; def = mp.def;
  const x = o.x | 0, y = o.y | 0, out = [], S = 0.12;
  if (key === 'path' && (def.surface === 'cobble' || def.surface === 'stone' || def.surface === 'gravel')) {
    const ps = pathSet(o.state);
    // Kanten ohne Nachbar-Weg; Leuchte alle 5 Kacheln entlang der Kante (versetzt je Seite), Eimer an jeder zweiten Leuchte
    const edges = [['n', 0, -1, x, 0.5, 0.07], ['s', 0, 1, x + 2, 0.5, 0.93], ['w', -1, 0, y + 1, 0.07, 0.5], ['e', 1, 0, y + 3, 0.93, 0.5]];
    for (const [k, dx, dy, run, ex, ey] of edges) {
      if (ps.has((x + dx) + ',' + (y + dy))) continue;
      if (((run % 5) + 5) % 5 !== 0) continue;
      const lx = x + ex - S / 2, ly = y + ey - S / 2;
      out.push({ k: 'lamp' + k, def: LAMP_DEF, x: lx, y: ly, w: S, h: S, height: 2.3, arm: [-dx * 0.22, -dy * 0.22] });
      if (((run / 5) | 0) % 2 === 0) { const bx = dx ? lx : lx + 0.3, by = dy ? ly : ly + 0.3; out.push({ k: 'bin' + k, def: BIN_DEF, x: bx, y: by, w: S, h: S, height: 0.35 }); }
    }
    return out.length ? out : null;
  }
  if (key === 'parking') { // Leuchten an den hinteren Ecken
    const [fw] = footprintOf(def, (o.rot || 0) & 3);
    for (const cx of [0.15, fw - 0.27]) out.push({ k: 'lamp' + cx, def: LAMP_DEF, x: (o.x || 0) + cx, y: (o.y || 0) + 0.15, w: S, h: S, height: 2.3, arm: [0, 0.22] });
    return out;
  }
  return null;
}
/** Renderer hooks: light phase key per frame (static chunks re-bake on change) and the lighting pass over the frame. */
// Laden „Aufstockung“ (24 Dec): the key also carries the extra stand rows, so the 2D chunk cache re-bakes on a purchase
const aufRowsOf = (state) => { const sh = (state && state.shop) || {}; return 2 * ((sh.a_aufstock | 0) + (sh.a_aufstock2 | 0)); };
export function lightFrame(state) { return lightFrameM(state) + '|a' + aufRowsOf(state); }
/** 2D Aufstockung: two/four rows on the back of the stand top + a club-colour back wall (o.aufRows, o.aufTop from the
 *  renderer: nothing stacked on the piece). Mirrors the 3D add-on in js/render3d/pieces/kinds/stands.js. */
function aufstock2D(p, def, o, H0, cols) {
  const n = o.aufRows | 0; if (!(n > 0) || !o.aufTop) return;
  const W = p.W, D = p.D, dep = Math.min(0.27, (D * 0.6) / n), rise = 0.2, team = teamOf(o), wall = 0.08;
  p.box(0, 0, W, wall, H0, n * rise + 0.45, team.main);
  for (let i = n - 1; i >= 0; i--) {
    const y0 = wall + (n - 1 - i) * dep, h = (i + 1) * rise;
    p.box(0.04, y0, W - 0.08, dep, H0, h, { top: '#d8d3ca', left: '#b9b3a8', right: '#a39d92' }, { line: false, ao: false });
    if (p.detail) p.face(0.04, y0, W - 0.08, dep, 'front', 0, W - 0.08, H0 + h - 0.03, H0 + h, A.yellow);
    if (p.lod < 2 && !def.standing) seatBand(p, seatXs(W), y0 + dep * 0.52, H0 + h, cols ? cols[i % 2] : team.main, Math.min(seatW(W), dep * 0.7));
  }
}
export function drawLighting(ctx, o) { return drawLightingM(ctx, { ...o, keyOf: artKeyOf }); }
/** Renderer hook after the ground tiles of a chunk: one continuous, world-anchored grass texture over the map diamond
 *  (large soft colour variation + blades), so there are no per-tile seams. o = {x0,y0,x1,y1 (world px), lod, iso}. */
export function groundOverlay(ctx, o = {}) {
  const iso = isoOf(o), lod = o.lod || 0; if (lod >= 2 && (o.scale || 1) < 0.2) return;
  const W = iso.w || 1, H = iso.h || 1, c = [iso.toScreen(0, 0), iso.toScreen(W, 0), iso.toScreen(W, H), iso.toScreen(0, H)];
  ctx.save();
  ctx.beginPath(); ctx.moveTo(c[0][0], c[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(c[i][0], c[i][1]); ctx.closePath(); ctx.clip();
  ctx.beginPath(); ctx.rect(o.x0, o.y0, o.x1 - o.x0, o.y1 - o.y0);
  texFill(ctx, 'blotch', 0.09);
  if (lod < 2) texFill(ctx, lod ? 'grain' : 'blades', lod ? 0.2 : 0.45);
  ctx.restore();
}
/** Far-zoom plot colours (renderer draws one quad per plot below LOD 2). */
export function plotFill(kind) { return kind === 'owned' ? T.grass.a : kind === 'forSale' ? T.forsale.a : EXTRA_TILES.wild.a; }

export default { drawPiece, drawTile, drawFan, drawThought, drawCrowd, drawGhost, drawPlotBorder, pieceSprite, footprintOf, resolveKey, thoughtIcon, DRAW_KEYS, clearSpriteCache, shadowOf, drawShadows, lightFrame, drawLighting, plotFill, groundOverlay, propsOf };
