// installMotion(game, { fxCanvas, root }) – game feel / "juice" for Stadion-Tycoon (v2 builder).
//   world = the contract fxCanvas above the stadium: grid-anchored FX (dust, debris, scaffolding, fences,
//           steam, bubbles, crowd) + screen FX (TOR!, tier reveal, fireworks, drones)
//   ui    = a full-viewport overlay created here: coins ↔ money counter, shop beams, goal-bar sparkle
//   dom   = transform/opacity WAAPI motion on DESIGN's data-fx hooks (dom.js)
//   pieceFx (js/render/fx/anim.js) = hooks the renderer reads to squash/build the real piece art.
// Everything respects game.state.settings.motion and prefers-reduced-motion. See docs/MOTION.md.
import { createFx } from '../../js/render/fx/index.js';
import { createBuildFx } from '../../js/render/fx/build.js';
import { createView } from '../../js/render/fx/view.js';
import { pieceFx } from '../../js/render/fx/anim.js';
import { createDomMotion } from './dom.js';
import { createScene } from './scene.js';
import { builderHandlers } from './builder.js';
import { lifeHandlers } from './life.js';
import { progressHandlers } from './progress.js';
import { COLORS } from './tokens.js';

const CSS_ID = 'fx-motion-css';
const RANK = { off: 0, reduced: 1, full: 2 };

function fallbackFmt(n) {
  n = Number(n) || 0; const neg = n < 0 ? '-' : ''; n = Math.abs(n);
  if (n < 10000) return neg + (n < 100 && n % 1 ? n.toFixed(1).replace('.', ',') : Math.floor(n).toLocaleString('de-DE'));
  const U = [[1e15, 'Brd.'], [1e12, 'Bio.'], [1e9, 'Mrd.'], [1e6, 'Mio.'], [1e3, 'Tsd.']];
  for (const [u, s] of U) if (n >= u) { const v = n / u; return neg + v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2).replace('.', ',') + ' ' + s; }
  return neg + n.toExponential(2);
}
const fallbackFmtTime = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} Std. ${m} Min.` : `${m} Min.`; };

export { pieceFx };
export const MOTION_VERSION = 2;

export function installMotion(game, opts = {}) {
  let { fxCanvas, root = document.body, logic, expose, project, world: worldApi, iso: isoOpt } = opts;
  worldApi = worldApi || game?.world || null;
  if (!document.getElementById(CSS_ID)) {
    const l = document.createElement('link'); l.id = CSS_ID; l.rel = 'stylesheet'; l.href = new URL('./motion.css', import.meta.url).href; document.head.appendChild(l);
  }
  let fmt = fallbackFmt, fmtTime = fallbackFmtTime;
  import('../../js/engine/format.js').then((m) => { if (m.fmt) fmt = m.fmt; if (m.fmtTime) fmtTime = m.fmtTime; }).catch(() => {});

  // ---------- mode ----------
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let mode = 'full';
  function computeMode() {
    let s = game?.state?.settings?.motion;
    if (s === true) s = 'full'; else if (s === false) s = 'off';
    const os = mq?.matches ? 'reduced' : 'full';
    const pref = s === 'off' || s === 'reduced' || s === 'full' ? s : os;
    mode = RANK[pref] <= RANK[os] ? pref : os;
    const app = root.querySelector?.('[data-fx="app"]'); if (app && mode === 'off') app.dataset.motion = 'off';
    return mode;
  }
  computeMode(); mq?.addEventListener?.('change', computeMode);
  const getMode = () => mode;

  // ---------- canvases ----------
  if (!fxCanvas) { fxCanvas = document.createElement('canvas'); Object.assign(fxCanvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' }); (root.querySelector('[data-fx="stage"]') || root).appendChild(fxCanvas); }
  fxCanvas.dataset.fxCanvas = 'world'; fxCanvas.style.pointerEvents = 'none';
  const overlay = document.createElement('canvas'); overlay.className = 'fx-overlay'; overlay.dataset.fxCanvas = 'ui'; overlay.setAttribute('aria-hidden', 'true');
  Object.assign(overlay.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '9000' });
  document.body.appendChild(overlay);
  const layer = document.createElement('div'); layer.className = 'fx-layer'; Object.assign(layer.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '9001' }); document.body.appendChild(layer);

  const F = (n) => fmt(n);
  const dom = createDomMotion({ root, getMode, fmt: F, layer });
  // counter: [data-fx=money] (ownership handshake) or DESIGN v2's [data-fx=coins] (position/bump only)
  const moneyEl = () => dom.$('[data-fx="money"]') || dom.$('[data-fx="coins"] .num') || dom.$('[data-fx="coins"]');
  const ownMoneyEl = () => dom.$('[data-fx="money"]');

  // logic (read-only): opts → game.logic → dynamic import
  let importedLogic = null;
  const L = () => logic || game?.logic || importedLogic || null;
  if (!logic && !game?.logic) import('../../js/logic/index.js').then((m) => { importedLogic = m; scene.rebuild(); life._refreshAmbient(); }).catch(() => {});
  const scene = createScene(game, L);

  let worldFx = null;
  const view = createView({ game, world: worldApi, project, getSize: () => worldFx ? worldFx.size : { w: 1, h: 1 }, getSafe: () => worldFx ? worldFx.safe() : { x: 0, y: 0, w: 1, h: 1 } });
  // bowl (fireworks launch line, drone centre) = the lot projected
  function lotBowl() {
    const b = scene.get().bounds; const c = view.screen(b.x + b.w / 2, b.y + b.h / 2, 0);
    const xs = [view.screen(b.x, b.y), view.screen(b.x + b.w, b.y), view.screen(b.x + b.w, b.y + b.h), view.screen(b.x, b.y + b.h)];
    const rx = (Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0]))) / 2, ry = (Math.max(...xs.map((p) => p[1])) - Math.min(...xs.map((p) => p[1]))) / 2;
    return rx > 20 ? { cx: c[0], cy: c[1], rx, ry, inner: 0.5 } : null;
  }
  const world = worldFx = createFx(fxCanvas, { getMode, name: 'world', view, getBowl: lotBowl });
  const ui = createFx(overlay, { getMode, name: 'ui', onCoinArrive: () => dom.bump(moneyEl()) });
  const B = createBuildFx(world);
  // real piece art for the fallback placement pop (DESIGN drawPiece through ENGINE's rotation-aware iso)
  const artIso = isoOpt || worldApi?.iso || null;
  if (artIso && !opts.noArt) import('../../js/render/pieces/index.js').then((m) => { if (typeof m.drawPiece === 'function') B.setArt({ drawPiece: m.drawPiece, iso: artIso, state: () => game.state, viewRot: () => worldApi?.camera?.rot | 0 }); }).catch(() => {});

  const stageEls = () => { const s = root.querySelector('[data-fx="stadium"]') || [...(fxCanvas.parentElement?.querySelectorAll('canvas') || [])].find((c) => c !== fxCanvas && !c.dataset.fxCanvas); return s ? [s, fxCanvas] : [fxCanvas]; };
  const onScreen = (r) => r && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  dom.onReveal = (el) => { const r = dom.readRect(el); if (!onScreen(r)) return; ui.sparkle(r.left + r.width / 2, r.top + r.height / 2, 22, COLORS.green, { speed: 220 }); ui.pop('NEU!', r.left + r.width - 30, r.top + 10, { color: COLORS.green, shadow: '#0d4a1a', size: 16 }); };
  dom.onTool = (el) => { const r = dom.readRect(el); if (!r || mode !== 'full') return; ui.sparkle(r.left + r.width / 2, r.top + r.height * 0.3, 6, COLORS.gold, { speed: 90, stars: false }); haptic(6, { light: true }); };

  let wr = null, wrT = 0;
  const worldRect = () => { const now = performance.now(); if (!wr || now - wrT > 500) { wr = fxCanvas.getBoundingClientRect(); wrT = now; } return wr; };
  const toView = (x, y) => { const r = worldRect(); return [r.left + x, r.top + y]; };
  const center = (el) => { const r = dom.readRect(el); return r ? [r.left + r.width / 2, r.top + r.height / 2] : null; };
  const counterPos = () => center(moneyEl()) || [ui.size.w / 2, 40];
  const activeTool = (id) => (id != null && (dom.$id('tool', id) || dom.$id('item', id))) || root.querySelector('[data-fx^="tool"][aria-pressed="true"],[data-fx="slot"][aria-pressed="true"],[data-fx="item"][aria-selected="true"],[data-fx="item"].is-sel,[data-fx="item"].is-active,[data-fx="tool"].is-active') || null;

  // ---------- haptics (opt-in: settings.haptics === true) ----------
  let lastVib = 0, lastTick = 0;
  function haptic(pattern, { light = false } = {}) {
    if (game?.state?.settings?.haptics !== true || mode === 'off' || !navigator.vibrate) return;
    const now = performance.now();
    if (light) { if (now - lastTick < 70) return; lastTick = now; } else { if (now - lastVib < 400) return; lastVib = now; }
    try { navigator.vibrate(pattern); } catch {}
  }

  const tierCount = () => (Array.isArray(L()?.TIERS) ? L().TIERS.length : 25);
  const tierIndex = () => { const t = game?.state?.tier; if (typeof t === 'number') return t; const T = L()?.TIERS; return Array.isArray(T) ? Math.max(0, T.findIndex((x) => x.id === (t?.id ?? t))) : 0; };
  const goalLabel = () => { try { const n = L()?.select?.nextTier?.(game.state); const g = L()?.select?.goalProgress?.(game.state); return g?.label || n?.goal?.label || ''; } catch { return ''; } };

  const M = { game, root, world, ui, dom, B, scene, view, fxCanvas, worldApi, iso: isoOpt, L, F, fmtTime, haptic, toView, center, counterPos, moneyEl, stageEls, activeTool, tierCount, tierIndex, goalLabel, mode: () => mode };
  const builder = builderHandlers(M);
  const life = lifeHandlers(M);
  const progress = progressHandlers(M);

  // ---------- money counter ownership (DESIGN handshake: data-fx-owned="1") ----------
  let moneyRaf = 0, ownedEl = null;
  function syncMoney() {
    moneyRaf = 0;
    const el = ownMoneyEl(); const v = Number(game?.state?.money);
    if (!el || !Number.isFinite(v) || el.hasAttribute('data-fx-value')) return;
    if (ownedEl !== el) { ownedEl = el; el.dataset.fxOwned = '1'; }
    dom.tweenTo(el, v, { dur: 420 });
    const n = (fmt(v) + ' €').length; const len = n > 18 ? 'xl' : n > 13 ? 'l' : null;
    if ((el.getAttribute('data-len') || null) !== len) len ? el.setAttribute('data-len', len) : el.removeAttribute('data-len');
  }
  const scheduleMoney = () => { if (!moneyRaf && !document.hidden) moneyRaf = requestAnimationFrame(syncMoney); };
  scheduleMoney();

  const H = {
    ...progress, ...life, ...builder,
    'income'(p) { progress.income(p); scheduleMoney(); },
    'app:visible'() { scheduleMoney(); },
    'state:changed'() { const m = mode; computeMode(); if (m !== mode) { if (mode === 'off') { world.clear(); ui.clear(); } life._refreshAmbient(); } scheduleMoney(); },
    'state:loaded'() { scene.rebuild(); life._refreshAmbient(); progress._snapshot(); world.clear(); builder._resumeBuilds(); },
    'settings:changed'() { H['state:changed'](); },
    'save:imported'() { H['state:loaded'](); },
    'save:reset'() { H['game:reset'](); },
    'game:reset'() { scene.rebuild(); life._refreshAmbient(); progress._snapshot(); world.clear(); pieceFx.clear(); },
    'ui:layout'({ insets } = {}) { if (insets) world.setInsets(insets); },
    'ui:modal'(p = {}) { progress._modal(p); },
    'camera:changed'(p) { view.setCamera(p); world.wake(false); },
    'view:rotated'() { world.view.update(); if (world.wpool) world.clear(); },
    'stage:resize'() { world.resize(); },
  };
  delete H._modal; delete H._refreshAmbient; delete H._snapshot; delete H._resumeBuilds; delete H._mastBuilt;
  // piece placed → re-index; first floodlight mast → flicker-on
  for (const n of ['piece:placed', 'world:placed']) { const f = H[n]; H[n] = (list) => { f(list); setTimeout(() => { scene.rebuild(); life._refreshAmbient(); life._mastBuilt(); }, 300); }; }

  // ---------- batching ----------
  // Events are collected per JS task. Grouped events (drag-placing a row, drag-bulldoze) are passed as one list
  // so the row ripples tile by tile. Offline catch-up / load fast-forwards (>40 events or `offline`) only keep
  // the big beats.
  const GROUPED = new Set(['piece:placed', 'piece:removed', 'world:placed', 'world:removed']);
  const IMMEDIATE = new Set(['ui:modal', 'state:changed', 'ui:layout', 'app:visible', 'camera:changed', 'view:rotated', 'stage:resize', 'state:loaded', 'game:reset', 'save:imported', 'save:reset']);
  const MAXPER = { goal: 1, 'matchday:start': 1, 'matchday:end': 1, 'tier:up': 1, 'stage:up': 1, 'shop:bought': 4, 'shop:refund': 1, 'land:bought': 3, 'place:invalid': 1, 'fan:thought': 2, 'fan:spawn': 8, 'fan:seated': 4, 'goal:progress': 1, achievement: 2, 'event:start': 1 };
  const BULK_OK = new Set(['offline', 'prestige', 'tier:up', 'stage:up', 'achievement', 'goal:progress']);
  const batch = []; let batchQueued = false;
  function run(name, p) { try { const r = H[name](p); if (r?.catch) r.catch((e) => console.warn('[motion]', name, e)); } catch (err) { console.warn('[motion]', name, err); } }
  function flushBatch() {
    batchQueued = false; const b = batch.splice(0);
    const bulk = b.length > 40 || b.some(([n]) => n === 'offline');
    const lastIdx = new Map(); b.forEach(([n], i) => lastIdx.set(n, i));
    const count = new Map(); const groups = new Map();
    b.forEach(([n, p], i) => {
      if (bulk && !BULK_OK.has(n)) { if (n === 'income') scheduleMoney(); if (GROUPED.has(n) || n === 'land:bought') scene.schedule(); return; }
      if (GROUPED.has(n)) { (groups.get(n) || groups.set(n, []).get(n)).push(p || {}); return; }
      if ((n === 'tier:up' || n === 'stage:up' || n === 'goal:progress') && i !== lastIdx.get(n)) return;
      const c = (count.get(n) || 0) + 1; count.set(n, c);
      if (c > (bulk ? 1 : MAXPER[n] ?? Infinity)) return;
      run(n, p || {});
    });
    for (const [n, list] of groups) run(n, list.slice(0, 120));
  }
  // These keep running with motion 'off' (counter ownership, layout, camera, offline value).
  const ALWAYS = new Set(['state:changed', 'income', 'app:visible', 'ui:layout', 'offline', 'camera:changed', 'view:rotated', 'stage:resize', 'state:loaded', 'game:reset', 'save:imported', 'save:reset']);
  const moneyTimer = setInterval(scheduleMoney, 250);
  const offs = [];
  for (const [name] of Object.entries(H)) {
    const wrapped = (p) => {
      if (mode === 'off' && !ALWAYS.has(name)) {
        if (GROUPED.has(name) || name === 'land:bought' || name === 'world:land') scene.schedule(); // keep the scene index current
        else if (name === 'shop:bought' || name === 'shop:refund') progress._snapshot();
        return;
      }
      if (IMMEDIATE.has(name)) return run(name, p || {});
      batch.push([name, p]); if (!batchQueued) { batchQueued = true; queueMicrotask(flushBatch); }
    };
    game?.bus?.on?.(name, wrapped); offs.push(() => game?.bus?.off?.(name, wrapped));
  }
  const onAnchors = (a) => world.setAnchors(a); game?.bus?.on?.('stadium:anchors', onAnchors);

  // settings may change without an event
  const modeTimer = setInterval(() => { const m = mode; computeMode(); if (m !== mode) { if (mode === 'off') { world.clear(); ui.clear(); pieceFx.clear(); } life._refreshAmbient(); } }, 1000);
  progress._snapshot(); life._refreshAmbient(); builder._resumeBuilds(); life_init();
  function life_init() { if (scene.get().masts.length) life._mastBuilt = () => {}; }

  // Collect button on the offline modal: big coin flight amount → counter (capture: DESIGN removes the modal on click).
  const onCollect = (e) => {
    const b = e.target.closest?.('[data-fx="offline-claim"],[data-fx="offline-double"],[data-fx="offline-collect"],[data-fx="collect"]'); if (!b) return;
    const a = center(root.querySelector('[data-fx="offline-total"],[data-fx="offline-amount"]') || b); const [tx, ty] = counterPos();
    if (a) ui.coins(a[0], a[1], 18, tx, ty);
  };
  root.addEventListener('click', onCollect, { capture: true, passive: true });

  const api = {
    world, ui, dom, build: B, view, scene, pieceFx,
    get mode() { return mode; },
    setAnchors: (a) => world.setAnchors(a),
    /** fire a handler directly (dev / tests); grouped events accept a payload or an array */
    trigger: (name, payload) => { if (!H[name]) return false; run(name, GROUPED.has(name) ? (Array.isArray(payload) ? payload : [payload || {}]) : payload || {}); return true; },
    events: () => Object.keys(H),
    tween: (el, to, o) => dom.tweenTo(el, to, o),
    stats: () => ({ mode, world: world.stats(), ui: ui.stats(), pieceAnims: pieceFx.size, rendererHooks: pieceFx.consumed(), scene: (({ seats, kiosks, flags, masts, entrances, count }) => ({ pieces: count, seats: seats.length, kiosks: kiosks.length, flags: flags.length, masts: masts.length, entrances: entrances.length }))(scene.get()) }),
    destroy() { offs.forEach((f) => f()); game?.bus?.off?.('stadium:anchors', onAnchors); clearInterval(modeTimer); clearInterval(moneyTimer); cancelAnimationFrame(moneyRaf); root.removeEventListener('click', onCollect, { capture: true }); if (ownedEl) delete ownedEl.dataset.fxOwned; scene.destroy(); B.setEmitters([]); pieceFx.clear(); dom.destroy(); world.destroy(); ui.destroy(); overlay.remove(); layer.remove(); },
  };
  if (expose || /[?&]debug=1/.test(location.search)) window.__motion = api;
  return api;
}

export default installMotion;
