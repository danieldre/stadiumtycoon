// Zoom-Leiste (UI): + / Zoomstufe / − / Ganzes Stadion / Zentrieren, unten rechts über dem Dock (Hotbar/Platzier-Leiste).
// Klick = ein animierter Schritt (×1,25, zum Bildschirmzentrum bzw. zum markierten Teil), Halten = stufenlos weiter
// (world.zoomHold/zoomRelease). „Ganzes Stadion“ = world.fitSmooth() (Taste 0), „Zentrieren“ = world.resetView()
// (Spielfeld mittig, 100 %). Auf Touch-Geräten kleiner (Pinch gibt es dort). Positioniert sich selbst: sitzt über dem
// Dock-Element, das bis an den rechten Rand reicht, sonst unten rechts; wird kompakt (nur + / −), wenn der Platz bis zum
// HUD nicht reicht, und verschwindet, wenn nicht einmal das passt.
// Vogelperspektive (nur 3D, world.canTopDown): Umschalter Schrägansicht ↔ Draufsicht (Taste V, world.toggleTopDown); das
// Symbol zeigt die Ansicht, zu der der Klick wechselt (Würfel = Schrägansicht, Quadrat mit Raster = Draufsicht), aria-pressed = Draufsicht an.
// Bleibt auch in der kompakten Leiste sichtbar; ohne 3D (?r=2d) ausgeblendet.
import { h, txt, attr } from './dom.js';

const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  in: SVG('<path d="M12 5v14M5 12h14"/>'),
  out: SVG('<path d="M5 12h14"/>'),
  fit: SVG('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1.2" stroke-width="2.2"/>'),
  // top-down square with a pitch-like grid (switch TO Vogelperspektive) / iso cube (switch back to the oblique view)
  top: SVG('<rect x="4.5" y="4.5" width="15" height="15" rx="1.6" stroke-width="2.3"/><path d="M12 4.5v15M4.5 12h15" stroke-width="1.7"/><circle cx="12" cy="12" r="2.6" stroke-width="1.7"/>'),
  iso: SVG('<path d="M12 3.2l7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z" stroke-width="2.2"/><path d="M4.4 7.6L12 12l7.6-4.4M12 12v8.8" stroke-width="2"/>'),
  reset: SVG('<circle cx="12" cy="12" r="7.5" stroke-width="2.2"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3" stroke-width="2.2"/>'),
};
const STEP = 1.25, HOLD_MS = 260;

function ensureCss() {
  const href = new URL('zoom.css', import.meta.url).href;
  if (![...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href === href)) document.head.append(h('link', { rel: 'stylesheet', href }));
}

export function mountZoom(app, { game, world, hud, dock }) {
  ensureCss();
  const W = typeof world === 'function' ? world : () => world;
  const KH = (id) => { try { return game.keys?.hint?.(id) || ''; } catch { return ''; } };
  const lbl = (s, k) => (k ? `${s} (${k})` : s);
  const btn = (fx, name, label, extra) => h('button.im-zoom__btn' + (extra ? '.im-zoom__extra' : ''), { type: 'button', 'data-fx': fx, 'aria-label': label, title: label, html: ICONS[name] });
  const bIn = btn('zoom-in', 'in', lbl('Hineinzoomen · halten = weiter', '+'));
  const bOut = btn('zoom-out', 'out', lbl('Herauszoomen · halten = weiter', '−'));
  const bFit = btn('zoom-fit', 'fit', lbl('Ganzes Stadion zeigen', KH('fit') || '0'), true);
  const bReset = btn('zoom-reset', 'reset', 'Spielfeld zentrieren · 100 %', true);
  const lvl = h('div.im-zoom__lvl.num.im-zoom__extra', { 'data-fx': 'zoom-level', role: 'status', 'aria-live': 'off', title: 'Zoomstufe · tippen = 100 %' });
  const bTop = btn('zoom-topdown', 'top', lbl('Vogelperspektive', KH('topdown') || 'V'));
  bTop.classList.add('im-zoom__top'); bTop.hidden = true; attr(bTop, 'aria-pressed', 'false');
  const sepTop = h('i.im-zoom__sep'); sepTop.hidden = true;
  const el = h('div.im-zoom.im-glass', { 'data-fx': 'zoom', role: 'group', 'aria-label': 'Zoom' }, bIn, lvl, bOut, sepTop, bTop, h('i.im-zoom__sep.im-zoom__extra'), bFit, bReset);
  app.append(el);
  const coarse = () => { try { return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; } catch { return false; } };

  // ── press: tap = one animated step, hold = continuous ──
  function wire(b, dir) {
    let t = 0, held = false, id = null;
    const end = (e) => {
      if (id == null || (e && e.pointerId !== id)) return;
      clearTimeout(t); id = null; b.classList.remove('is-held');
      if (held) W()?.zoomRelease?.();
      held = false;
    };
    b.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      e.preventDefault(); e.stopPropagation();
      const w = W(); if (!w) return;
      id = e.pointerId; try { b.setPointerCapture(id); } catch {}
      b.classList.add('is-held');
      step(dir);
      t = setTimeout(() => { if (id == null) return; held = true; w.zoomHold ? w.zoomHold(dir) : null; }, HOLD_MS);
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, end);
    b.addEventListener('click', (e) => { if (e.detail === 0) step(dir); });   // keyboard (Enter/Space)
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function step(dir) { const w = W(); if (!w) return; const f = dir > 0 ? STEP : 1 / STEP; if (w.zoomSmooth) w.zoomSmooth(f); else w.zoomBy(f); }
  wire(bIn, 1); wire(bOut, -1);
  bFit.addEventListener('click', (e) => { if (e.detail) bFit.blur(); const w = W(); if (!w) return; w.fitSmooth ? w.fitSmooth() : w.fit(); });
  const reset = (e) => { if (e && e.detail) e.currentTarget.blur?.(); const w = W(); if (!w) return; w.resetView ? w.resetView() : w.fit(); };
  bReset.addEventListener('click', reset); lvl.addEventListener('click', reset);
  bTop.addEventListener('click', (e) => { if (e.detail) bTop.blur(); const w = W(); if (!w || !w.toggleTopDown) return; w.toggleTopDown(); syncTop(); });
  bTop.addEventListener('pointerdown', (e) => e.stopPropagation());
  // ── Vogelperspektive toggle: visible only with 3D; icon = the view a click switches to ──
  let topState = null;
  function syncTop() {
    const w = W(), can = !!(w && w.canTopDown), on = !!(can && w.topDown);
    const key = can + ':' + on; if (key === topState) return; topState = key;
    const vis = bTop.hidden !== !can; bTop.hidden = !can; sepTop.hidden = !can;
    bTop.innerHTML = on ? ICONS.iso : ICONS.top;
    const label = lbl(on ? 'Schrägansicht' : 'Vogelperspektive', KH('topdown') || 'V');
    attr(bTop, 'title', label); attr(bTop, 'aria-label', label); attr(bTop, 'aria-pressed', on ? 'true' : 'false');
    bTop.classList.toggle('is-on', on);
    if (vis) layoutSoon();
  }
  // wheel over the buttons zooms the stage too (instead of doing nothing)
  el.addEventListener('wheel', (e) => { e.preventDefault(); const w = W(); if (!w || !e.deltaY) return; const f = Math.exp(-Math.max(-300, Math.min(300, e.deltaY * (e.deltaMode ? 16 : 1))) * (e.ctrlKey ? 0.011 : 0.0019)); w.zoomSmooth ? w.zoomSmooth(f) : w.zoomBy(f); }, { passive: false });

  // ── level indicator + disabled ends ──
  let raf = 0;
  function sync() {
    raf = 0; const w = W(); const c = w && w.camera; if (!c) return;
    syncTop();
    const z = c.zoom, tgt = w.view ? w.view.target : z;
    txt(lvl, Math.round(z * 100) + ' %');
    attr(bIn, 'aria-disabled', tgt >= c.maxZoom() * 0.999 ? 'true' : null);
    attr(bOut, 'aria-disabled', tgt <= c.minZoom() * 1.001 ? 'true' : null);
  }
  const soon = () => { if (!raf) raf = requestAnimationFrame(sync); };

  // ── placement: right edge, above whatever of the dock reaches the right side; compact/gone if squeezed ──
  function layout() {
    const touch = coarse();
    el.classList.toggle('is-touch', touch);
    const ar = app.getBoundingClientRect();
    el.classList.remove('is-compact', 'is-gone');
    const myW = el.offsetWidth || 52, edge = parseFloat(getComputedStyle(el).right) || 12;
    const leftLimit = ar.right - edge - myW - 8;
    let bottom = edge + 4;
    // dock children; a child without a box (landscape: the sheet is display:contents) counts through its own children
    const boxes = [];
    for (const c of dock ? dock.children : []) {
      if (c.hidden) continue;
      const r = c.getBoundingClientRect();
      if (r.width && r.height) boxes.push(r); else for (const k of c.children) { if (k.hidden) continue; const q = k.getBoundingClientRect(); if (q.width && q.height) boxes.push(q); }
    }
    for (const r of boxes) if (r.right > leftLimit && r.left < ar.right) bottom = Math.max(bottom, ar.bottom - r.top + 10);
    el.style.setProperty('--zoom-b', Math.round(bottom) + 'px');
    // top limit: lowest HUD element on the right half
    let top = ar.top + 8;
    if (hud) for (const n of hud.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (r.height && r.width && r.right > leftLimit && r.bottom < ar.top + ar.height * 0.6) top = Math.max(top, r.bottom + 8);
    }
    for (const n of document.querySelectorAll('.im-dbg, #im-debug, [data-debug-panel]')) { const r = n.getBoundingClientRect(); if (r.height && r.right > leftLimit && r.bottom < ar.top + ar.height * 0.6) top = Math.max(top, r.bottom + 8); }
    const room = ar.bottom - bottom - top;
    if (room < el.offsetHeight) { el.classList.add('is-compact'); if (room < el.offsetHeight) el.classList.add('is-gone'); }
    soon();
  }
  let lraf = 0;
  const layoutSoon = () => { cancelAnimationFrame(lraf); lraf = requestAnimationFrame(layout); };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layoutSoon) : null;
  if (ro) { ro.observe(app); if (dock) { ro.observe(dock); for (const c of dock.children) ro.observe(c); } if (hud) ro.observe(hud); }
  addEventListener('resize', layoutSoon);
  const offs = [];
  const on = (n, f) => { const o = game.bus?.on?.(n, f); if (typeof o === 'function') offs.push(o); };
  on('camera:changed', soon); on('view:tilt', soon); on('ui:layout', layoutSoon); on('tool:changed', layoutSoon); on('piece:selected', layoutSoon); on('stage:resize', () => { layoutSoon(); soon(); });
  // the place bar toggles via [hidden] (no size change on the dock when swapping place ↔ sheet of equal height)
  const mo = typeof MutationObserver !== 'undefined' && dock ? new MutationObserver(layoutSoon) : null;
  mo?.observe(dock, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
  layout(); setTimeout(layoutSoon, 120);

  return { el, layout, sync, destroy() { ro?.disconnect(); mo?.disconnect(); removeEventListener('resize', layoutSoon); offs.forEach((f) => { try { f(); } catch {} }); el.remove(); } };
}
