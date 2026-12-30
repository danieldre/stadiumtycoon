// Mini-Bilder der echten Teile-Kunst für Hotbar, Katalog, Info-Karte (gecacht, DPR 2).
import * as P from '../js/render/pieces/index.js';
import localIso from '../js/render/pieces/iso-local.js';

const cache = new Map();
/** Canvas mit dem Teil `def` in einer Box w×h (CSS px). o: {ground, fill, team} */
export function pieceArt(def, w, h, o = {}) {
  const dpr = Math.min(2, Math.max(1, (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1));
  const key = [def.id, def.drawKey, w, h, dpr, o.ground !== false, o.fill || 0.9, o.team || ''].join('|');
  let src = cache.get(key);
  if (!src) {
    src = document.createElement('canvas'); src.width = Math.round(w * dpr); src.height = Math.round(h * dpr);
    try { paint(src.getContext('2d'), def, w, h, dpr, o); } catch (e) { console.warn('[ui] Sprite', def.id, e); }
    cache.set(key, src);
  }
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.style.width = w + 'px'; c.style.height = h + 'px';
  c.getContext('2d').drawImage(src, 0, 0); c.setAttribute('aria-hidden', 'true');
  return c;
}
function paint(g, def, bw, bh, dpr, o) {
  const iso = localIso, rot = def.footprint && def.footprint[1] > def.footprint[0] ? 1 : 0;
  const [w, h] = P.footprintOf(def, rot);
  const tall = Math.max(0.6, Math.min(def.height || 1, 6));
  const sw = (w + h) * iso.TILE_W / 2, sh = (w + h) * iso.TILE_H / 2 + tall * iso.Z_H + 8;
  const k = Math.min(bw / sw, bh / sh) * (o.fill || 0.9);
  g.scale(dpr * k, dpr * k);
  const mid = iso.toScreen(w / 2, h / 2, tall / 2);
  g.translate(bw / 2 / k - mid[0], bh / 2 / k - mid[1]);
  if (o.ground !== false) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P.drawTile(g, 'grass', { iso, x, y, lod: 1, edges: { s: y === h - 1, e: x === w - 1 }, depth: 0.35 });
  P.drawPiece(g, def, { iso, x: 0, y: 0, rot, t: 0.3, lod: 0, state: { team: o.team || 'home', score: [2, 1] } });
}
export function clearArt() { cache.clear(); }
/** Paint into the cache only (no copy) – idle warm-up so the first opening of a catalog category is instant. */
export function warmArt(def, w, h, o = {}) {
  const dpr = Math.min(2, Math.max(1, (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1));
  const key = [def.id, def.drawKey, w, h, dpr, o.ground !== false, o.fill || 0.9, o.team || ''].join('|');
  if (cache.has(key)) return false;
  const src = document.createElement('canvas'); src.width = Math.round(w * dpr); src.height = Math.round(h * dpr);
  try { paint(src.getContext('2d'), def, w, h, dpr, o); } catch { /* pieceArt warns on the real call */ }
  cache.set(key, src); return true;
}
