// Stadion-Tycoon (Idle Matchday v2) – boot & wiring (ENGINE).
// Modules load from their contract paths; if one is missing or broken, a stub from js/engine/stubs/ takes its place.
import { createGame } from './engine/game.js';
import { createWorld } from './world/index.js';
import { createRenderer } from './render/core/renderer.js';
// World renderer: 3D (js/render3d, Three.js) or the 2D canvas fallback. ?r=2d forces 2D, ?r=3d forces 3D; no WebGL / any
// 3D boot error → 2D automatically. DEFAULT_3D flips the default once the 3D done criteria pass (docs/3D-CONTRACT.md).
const DEFAULT_3D = true;
import { createKeys } from './engine/keys.js';

const params = new URLSearchParams(location.search);
let DEBUG = false;
const status = {};

async function load(name, path, stubPath, check) {
  try {
    const m = await import(path);
    if (check(m)) { status[name] = 'real'; return m; }
    status[name] = 'stub (Schnittstelle unvollständig)';
    console.info(`[main] ${name}: ${path} hat nicht die erwarteten v2-Exporte – nutze Stub`);
  } catch (e) {
    status[name] = 'stub (' + (e && e.message ? e.message.split('\n')[0].slice(0, 80) : 'fehlt') + ')';
    console.info(`[main] ${name}: ${path} nicht ladbar – nutze Stub`, e && e.message);
  }
  return import(stubPath);
}

// v1 modules (tag v1-idle) still export mountUI/installMotion – require a v2 marker so they don't mount on the builder
const v2 = (m, k) => (+m[k] || +m.VERSION || +m.API_VERSION || 0) >= 2;
const stubbed = (name, p) => { status[name] = 'stub (forced)'; return import(p); };

async function boot() {
  const [themeM, logic, uiM, motionM, piecesM, piecesStub] = await Promise.all([
    load('theme', './theme.js', './engine/stubs/theme.js', (m) => !!(m.default || m.theme || m.eras)),
    load('logic', './logic/index.js', './engine/stubs/logic.js', (m) => typeof m.initialState === 'function' && typeof m.tick === 'function' && m.actions && m.select && !!(m.CATALOG && (m.CATALOG.length || Object.keys(m.CATALOG).length))),
    params.get('ui') === 'stub' ? stubbed('ui', './engine/stubs/ui.js') : load('ui', '../ui/index.js', './engine/stubs/ui.js', (m) => typeof (m.mountUI || m.default) === 'function' && v2(m, 'UI_VERSION')),
    params.get('motion') === 'stub' ? stubbed('motion', './engine/stubs/motion.js') : load('motion', '../ui/motion/index.js', './engine/stubs/motion.js', (m) => typeof (m.installMotion || m.default) === 'function' && v2(m, 'MOTION_VERSION')),
    load('pieces', './render/pieces/index.js', './engine/stubs/pieces.js', (m) => typeof m.drawPiece === 'function'),
    import('./engine/stubs/pieces.js'),
  ]);
  const theme = themeM.default || themeM.theme || themeM;
  const pieces = { drawTile: piecesStub.drawTile, drawPiece: piecesStub.drawPiece, drawFan: piecesStub.drawFan };
  for (const k of Object.keys(piecesM)) if (typeof piecesM[k] === 'function') pieces[k] = piecesM[k];

  const agentCap = parseInt(params.get('agents'), 10) || undefined;
  const world = createWorld({ logic, cap: agentCap });
  const game = createGame({ logic, world, debug: DEBUG });

  // one central keymap (js/engine/keys.js); created before the UI so buttons can show their shortcut, attached once everything exists
  const keys = createKeys();
  game.keys = keys;

  const root = document.getElementById('app') || document.body;
  const stageCanvas = document.createElement('canvas');
  stageCanvas.id = 'stadium'; stageCanvas.dataset.fx = 'stadium'; stageCanvas.setAttribute('aria-label', 'Baufläche');
  const fxCanvas = document.createElement('canvas');
  fxCanvas.id = 'fx'; fxCanvas.setAttribute('aria-hidden', 'true'); fxCanvas.style.pointerEvents = 'none';
  root.append(stageCanvas, fxCanvas);

  let ui = null, motion = null;
  const mountUI = uiM.mountUI || uiM.default;
  try { ui = mountUI(root, game, { theme, logic, world }); }
  catch (e) { console.warn('[main] UI-Mount fehlgeschlagen, nutze Stub', e); status.ui = 'stub (mount-Fehler)'; const s = await import('./engine/stubs/ui.js'); ui = s.mountUI(root, game, { theme, logic, world }); }
  const slot = (ui && ui.stageSlot) || root.querySelector('[data-slot="stadium"]');
  if (slot) { for (const c of [stageCanvas, fxCanvas]) if (c.parentElement !== slot) slot.append(c); }
  for (const c of [stageCanvas, fxCanvas]) Object.assign(c.style, slot ? { position: 'absolute', inset: '0', width: '100%', height: '100%' } : { position: 'fixed', inset: '0', width: '100%', height: '100%' });
  fxCanvas.style.pointerEvents = 'none';

  let renderer = null, stage = stageCanvas;
  const rq = params.get('r');
  if (rq === '3d' || (rq !== '2d' && DEFAULT_3D)) {
    try {
      const r3 = await import('./render3d/core/index.js');
      if (r3.webglAvailable()) { renderer = r3.createRenderer3D(stage, { world, pieces, theme, game }); status.renderer = '3d'; }
      else status.renderer = '2d (kein WebGL)';
    } catch (e) {
      console.warn('[main] 3D-Renderer fehlgeschlagen, nutze 2D', e); status.renderer = '2d (3D-Fehler: ' + String(e && e.message || e).slice(0, 80) + ')';
      // a canvas that already holds a WebGL context can't give a 2D one: swap in a fresh canvas
      const c = stage.cloneNode(false); stage.replaceWith(c); stage = c; renderer = null;
    }
  }
  if (!renderer) { renderer = createRenderer(stage, { world, pieces, theme, game }); status.renderer = status.renderer || '2d'; }
  world.installInput(stage);
  window.__keys = keys;

  const installMotion = motionM.installMotion || motionM.default;
  try { motion = installMotion(game, { fxCanvas, root, logic, world, iso: world.iso }); }
  catch (e) { console.warn('[main] Motion fehlgeschlagen, nutze Stub', e); status.motion = 'stub (install-Fehler)'; const s = await import('./engine/stubs/motion.js'); motion = s.installMotion(game, { fxCanvas, root }); }

  // sound is optional: missing or broken means silence. Not awaited, the game does not wait for it
  import('./audio/index.js').then((m) => { game.audio = m.installAudio(game); status.audio = 'real'; }).catch((e) => { status.audio = 'aus'; console.info('[main] kein Ton', e && e.message); });

  const applyInsets = () => { if (ui && typeof ui.stageInsets === 'function') { try { world.camera.setInsets(ui.stageInsets()); } catch {} } };
  let fitted = false, firstLook = false;
  const resize = () => {
    renderer.resize(); applyInsets();
    if (!fitted && world.camera.vw > 10) { firstLook = !world.restoreView(); if (firstLook) world.startView(); fitted = true; }
    game.bus.emit('stage:resize', { w: world.camera.vw, h: world.camera.vh });
  };
  game.bus.on('ui:layout', (p) => { if (p && p.insets) world.camera.setInsets(p.insets); else applyInsets(); renderer.resize(); });
  try { new ResizeObserver(resize).observe(stage); } catch { addEventListener('resize', resize); }
  addEventListener('orientationchange', () => setTimeout(resize, 250));
  resize();

  // nothing runs and nothing takes input until the picture is there; #boot-msg covers the page until then
  root.inert = true;
  if (renderer.ready) { try { await Promise.race([renderer.ready, new Promise((r) => setTimeout(r, 6000))]); } catch (e) { console.warn('[main] renderer.ready', e); } }
  root.inert = false;
  game.onFrame((t) => renderer.render(t));
  game.start();
  // One-shot restore: ?restore=backup replays the pre-migration backup through the current migrate(), strips the param, reloads
  try {
    if (params.get('restore') === 'backup') {
      const r = game.restoreBackup ? game.restoreBackup() : { ok: false, reason: 'n/a' };
      params.delete('restore');
      history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash);
      if (r && r.ok) { setTimeout(() => location.reload(), 300); }
    }
  } catch (e) { console.warn('[main] restore', e); }

  window.__im = { status, version: 2, get info() { return { ...renderer.info, agents: world.agentStats(), pieces: world.grid.pieces.size, paths: world.paths.stats }; } };
  window.__imWorld = world;
  window.__game = game; window.__world = world; // always exposed: the browser suites drive the game through them
  // two frames, or half a second in a background tab, which draws none
  await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 500))]);
  if (firstLook) { applyInsets(); world.startView(); }   // the panels only have their final size now
  keys.attach({ game, world, ui, camera: world.camera });
  document.documentElement.dataset.boot = 'ok';
  const bm = document.getElementById('boot-msg'); if (bm) bm.remove();
  return game;
}

boot().catch((e) => {
  console.error('[main] Start fehlgeschlagen', e);
  const el = document.getElementById('boot-msg'); if (el) { el.removeAttribute('data-loading'); el.textContent = 'Start fehlgeschlagen: ' + (e && e.message); }
  document.documentElement.dataset.boot = 'fail';
});
