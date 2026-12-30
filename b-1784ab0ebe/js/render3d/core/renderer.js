// 3D world renderer (CORE3D). Drop-in for createRenderer (js/render/core/renderer.js): same outward API
// { resize, render(tSec), info, invalidate, setPieces, canvas } + ready (Promise) + debug extras.
// The game's 2D camera stays authoritative (pan/zoom/rotate/insets/gestures/zoom UI/picking/toScreenPx); the Three
// orthographic camera mirrors it exactly (scale.js). Frame pacing: draw only when something changed or animates, 30 fps cap
// for idle animation and on phones, nothing while hidden; WebGL context loss → wait, restore → full rebuild.
import * as THREE from './three.js';
import { T, ZU, PXM, ZK } from './scale.js';
import { registerBuilder, builderKinds } from './registry.js';
import { createCamera3D } from './camera3d.js';
import { createChunks } from './chunks.js';
import { createLighting } from './lighting.js';
import { createOverlays } from './overlays.js';
import { createFallbackCrowd } from './crowd-fallback.js';
import { createAnim } from './anim.js';

export const RENDERER_KIND = '3d';

/** true if a WebGL2/1 context can be created (used by main.js to fall back to 2D) */
export function webglAvailable() {
  try { const c = document.createElement('canvas'); const g = c.getContext('webgl2') || c.getContext('webgl'); if (!g) return false; const l = g.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); return true; } catch { return false; }
}

export function createRenderer3D(canvas, { world, pieces, theme, game } = {}) {
  const Q = new URLSearchParams(location.search);
  const cam = world.camera, grid = world.grid;
  const coarse = matchMedia('(pointer: coarse)').matches || Math.min(screen.width || innerWidth, screen.height || innerHeight) < 600;
  const quality = Q.get('q') === 'high' || Q.get('q') === 'low' ? Q.get('q') : coarse ? 'low' : 'high';
  const mobile = coarse;
  const capIdle = 30, capMobile = +(Q.get('fps') || 30);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shots') || Q.get('debug') === '1', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;
  const gl = renderer.getContext();
  let GPU = '';
  try { const d = gl.getExtension('WEBGL_debug_renderer_info'); GPU = String(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch {}

  const scene = new THREE.Scene(); scene.name = 'stadion3d';
  // heights: 3D shows ZK × the 2D px per height unit (units.js), so scale z in the camera's tile↔CSS mapping while 3D runs.
  // Ground (z = 0) is unchanged; world.toScreenPx, pickPiece's height planes and stacking planes now match the 3D picture.
  if (!cam.__z3d) { const t2c = cam.tileToCss, c2t = cam.cssToTile; cam.tileToCss = (x, y, z = 0) => t2c(x, y, z * ZK); cam.cssToTile = (px, py, z = 0) => c2t(px, py, z * ZK); cam.__z3d = ZK; }
  // Vogelperspektive: the generalised projection (js/world/camera.js) is only switched on in 3D; the UI/keys check world.canTopDown
  if (cam.enableTilt) { cam.enableTilt(); try { game && game.bus && game.bus.emit('view:tilt', { tilt: cam.tilt, top: cam.tilt > 0.5, enabled: true }); } catch {} }
  const cam3 = createCamera3D(cam, { motionMode: () => (world.motionMode ? world.motionMode() : 'full') });
  const warned = new Set();
  const warn = (k, e) => { if (warned.has(k)) return; warned.add(k); console.warn('[render3d]', k, e && (e.message || e)); };

  // ground skirt outside the lot (so the map doesn't float in the sky colour)
  const skirtMat = new THREE.MeshStandardMaterial({ color: '#6f8a5a', roughness: 1 });
  const skirt = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), skirtMat); skirt.receiveShadow = true; skirt.name = 'skirt';
  scene.add(skirt);
  function fitSkirt() { const W = grid.W * T, H = grid.H * T; skirt.position.set(W / 2, -0.05, H / 2); skirt.scale.set(W + 4000, 1, H + 4000); }

  // art (ART3D) + crowd (CROWD3D) modules; until they land the generic builders + fallback crowd are used
  let art = null, crowd = null, crowdKind = 'fallback';
  let aufRows = -1;   // Laden „Aufstockung“ rows the stand art was built with (see sigExtra below)
  const status = { art: 'generic', crowd: 'fallback' };
  const ctxBase = { T, ZU, THREE, theme, quality, lod: quality === 'high' ? 0 : 1 };
  const getCtx = () => ({ ...ctxBase, state: game && game.state, night: lighting ? lighting.L.night : 0, plotFill: pieces && pieces.plotFill, ...(art && art.ctx ? art.ctx : {}) });

  let lighting = null;
  const chunks = createChunks({ scene, world, getCtx, warn, getArt: () => art, onSeats: (key, seats) => { if (crowd && crowd.onChunk) { try { crowd.onChunk(key, seats); } catch (e) { warn('crowd.onChunk', e); } } } });
  lighting = createLighting({ scene, renderer, grid, quality });
  const overlays = createOverlays({ scene, world, game, chunks, getCtx, theme, warn });
  // anim records (flags, steam, wheel, fountain, drones, LED) → cheap animation; motion setting via world.motionMode
  let artMod = null;
  const anim = createAnim({ scene, chunks, getMats: () => (art && art.ctx && art.ctx.mats) || null, getAnimU: () => (artMod && artMod.ANIM_U) || null,
    motionMode: () => (world.motionMode ? world.motionMode() : 'full'), mobile: coarse, quality });
  // MOTION hook (ui/motion/life.js): skip the 2D seat-crowd FX and anchor thought bubbles at 3D heads while the real crowd runs
  // pickLift(rec): z units the art draws an over-pitch piece above its logic z (Wetterkuppel on a ring-4/5 crown), so
  // world.pickPiece hits it where it's drawn; cached per grid version
  let liftV = -1, liftC = new Map();
  const pickLift = (rec) => {
    if (!artMod || !artMod.domeLift || !rec || !rec.def || rec.def.look?.kind !== 'dome') return 0;
    if (liftV !== grid.version) { liftV = grid.version; liftC = new Map(); }
    let v = liftC.get(rec.uid);
    if (v === undefined) { try { v = artMod.domeLift(null, rec.def, rec, { neighbors: (x, y) => grid.occupants(x, y) }).lift / ZU; } catch (e) { warn('pickLift', e); v = 0; } liftC.set(rec.uid, v); }
    return v;
  };
  world.render3d = { kind: '3d', crowd: () => (crowdKind === 'real' ? crowd : null), pickLift };
  world.onChange((ev) => { chunks.onWorld(ev); if (ev.type === 'view') cam3.onRotate(); dirty = true; if (ev.type === 'edit' && (ev.resized || ev.landChanged)) fitSkirt(); });

  function attachCrowd(c, kind) {
    try { if (crowd) (crowd.dispose || crowd.detach || (() => {})).call(crowd); } catch {}
    crowd = c; crowdKind = kind; status.crowd = kind;
    // world metres: origin at tile (0,0) like ART3D (units.js); crowd maps through these, never its own centring
    const tileToWorld = (x, y, z = 0) => [x * T, z * ZU, y * T], worldToTile = (X, Y, Z) => [X / T, Z / T, Y / ZU];
    try { crowd.attach({ scene, camera: cam3.camera, world, game, ctx: { T, ZU, THREE, theme, quality, tileToWorld, worldToTile, toScreenPx: (x, y, z) => world.toScreenPx(x, y, z), renderer, canvas, pxPerM: () => cam3.pxPerM() } }); } catch (e) { warn('crowd.attach', e); }
    for (const c2 of chunks.chunks.values()) if (c2.seats && c2.seats.length) { try { crowd.onChunk(c2.key, c2.seats); } catch (e) { warn('crowd.onChunk', e); } }
  }
  attachCrowd(createFallbackCrowd(), 'fallback');

  async function loadModules() {
    if (Q.get('art3d') !== 'off') {
      try {
        const m = await import('../pieces/index.js'); artMod = m;
        const reg = m.install || m.register || (m.default && (m.default.install || m.default.register));
        const api = { registerBuilder, THREE, T, ZU, theme, renderer, scene, quality };
        if (typeof reg === 'function') await reg(api, getCtx());
        else if (typeof m.registerAll === 'function') m.registerAll(registerBuilder);
        const b = m.builders || m.BUILDERS || (m.default && m.default.builders);
        if (b && typeof reg !== 'function' && typeof m.registerAll !== 'function') for (const [k, fn] of Object.entries(b)) registerBuilder(k, fn);
        // ART3D's kindOf maps corner flags + unknown kinds; route through it via per-id lookups only where it differs
        if (typeof m.buildPitch === 'function') registerBuilder('pitch', (def, piece, ctx) => m.buildPitch({ x: piece.x, y: piece.y, w: def.footprint[0], h: def.footprint[1] }, ctx));
        if (typeof m.buildTerrain === 'function') registerBuilder('terrain', (rect, _p, ctx) => m.buildTerrain(rect, ctx));
        if (typeof m.kindOf === 'function' && (m.BUILDERS || b)) { const B = m.BUILDERS || b; for (const d of (world.catalog ? world.catalog.values() : [])) { const k = m.kindOf(d); if (k && B[k] && k !== ((d.look && d.look.kind) || '')) registerBuilder('id:' + d.id, B[k]); } }
        const mats = typeof m.getMaterials === 'function' ? (() => { try { return m.getMaterials({ theme }); } catch { return null; } })() : null;
        art = { ctx: m.ctx || (m.default && m.default.ctx) || (mats ? { mats } : null), assemble: m.assemble || null,
          applyLight: m.applyLight || (m.setLighting && mats ? (L) => m.setLighting(mats, { night: L.night, dusk: L.dusk, hour: L.hour }) : null), update: m.update || (m.default && m.default.update), aufstockRows: m.aufstockRows || null, aufstockable: m.aufstockable || null };
        aufRows = aufNow();
        status.art = 'real (' + builderKinds().length + ' builders)';
        chunks.rebuildAll(); overlays.invalidate(); lighting.update(game && game.state, [], art); dirty = true;
      } catch (e) { status.art = 'generic (' + String(e && e.message || e).split('\n')[0].slice(0, 80) + ')'; console.info('[render3d] pieces not loaded – generic builders', e && e.message); }
    }
    if (Q.get('crowd3d') !== 'off') {
      try {
        const m = await import('../crowd/index.js');
        const c = (m.createCrowd && m.createCrowd()) || m.crowd || m.default;
        if (c && typeof c.attach === 'function' && typeof c.update === 'function') attachCrowd(c, 'real');
      } catch (e) { status.crowd = 'fallback (' + String(e && e.message || e).split('\n')[0].slice(0, 80) + ')'; console.info('[render3d] crowd not loaded – fallback crowd', e && e.message); }
    }
  }

  // three's compileAsync polls every material from a bare timer: one that was disposed meanwhile throws there and the
  // promise never settles. Same polling, but a material without a program counts as done.
  function compileSafe(obj, target) {
    const mats = renderer.compile(obj, cam3.camera, target), end = performance.now() + 5000;
    return new Promise((done) => {
      const poll = () => {
        for (const m of mats) { let p = null; try { p = renderer.properties.get(m).currentProgram; } catch {} if (!p || p.isReady()) mats.delete(m); }
        if (!mats.size || lost || performance.now() > end) done(); else setTimeout(poll, 10);
      };
      poll();
    });
  }
  // shader pre-compile on tool pick (night_ux): the first placement of a piece type linked its programs synchronously in
  // the frame after the click (getProgramInfoLog 15 ms desktop / ~60 ms 4× throttled). Build the piece once off-screen
  // and compileAsync its real materials (KHR_parallel_shader_compile) while the player aims.
  const precompiled = new Set();
  function precompileTool(id) {
    if (!id || id === 'bulldoze' || id === 'land' || id === 'move' || precompiled.has(id) || !art) return;
    const def = world.defOf && world.defOf(id); if (!def) return;
    precompiled.add(id);
    setTimeout(() => {
      let g = null; const uid = 'precompile:' + id;
      try {
        const fp = def.footprint || [1, 1];
        const rec = { uid, id, x: 1, y: 1, w: fp[0], h: fp[1], rot: 0, z: 0, height: +def.height || 0, def, kind: world.kindOf ? world.kindOf(def) : { seats: def.seats || 0 }, building: false, src: null };
        const ent = chunks.buildPiece(rec);
        if (ent.art && art.assemble) g = art.assemble([ent.art], { lod: chunks.lod });
        else { g = new THREE.Group(); for (const m of ent.out.meshes) g.add(new THREE.Mesh(m.geometry, m.material)); }
        g.updateMatrixWorld(true);
        compileSafe(g, scene).catch(() => {}).finally(() => { chunks.forget(uid); g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); });
      } catch (e) { chunks.forget(uid); warn('precompile', e); }
    }, 30);
  }
  // Laden „Aufstockung“ draws extra rows on open stands: a shop change re-bakes the stand pieces (sig) of every chunk
  const aufNow = () => { try { return art && art.aufstockRows ? art.aufstockRows(game && game.state) : 0; } catch { return 0; } };
  ctxBase.sigExtra = (r) => (art && art.aufstockable && art.aufstockable(r.def) ? 'a' + aufRows : '');
  const aufCheck = () => { const n = aufNow(); if (n === aufRows) return; const first = aufRows < 0; aufRows = n; if (!first) chunks.markAll(false); };
  if (game && game.bus) for (const ev of ['action', 'save:imported', 'save:reset', 'state:changed']) game.bus.on(ev, (p) => { if (ev !== 'action' || /shop|refund/i.test((p && p.name) || '')) aufCheck(); });
  if (game && game.bus) game.bus.on('tool:changed', (p) => { precompileTool(p && p.tool); try { if (world.toolId && world.toolId !== (p && p.tool)) precompileTool(world.toolId); } catch {} });

  // bloom only at night on the high tier, loaded lazily
  let composer = null, bloomWant = false, bloomLoading = false, bloomMods = null;
  async function ensureBloom() {
    if (bloomMods || bloomLoading) return; bloomLoading = true;
    try {
      const [ec, rp, ub, op] = await Promise.all([import('../../../vendor/three/addons/postprocessing/EffectComposer.js'), import('../../../vendor/three/addons/postprocessing/RenderPass.js'), import('../../../vendor/three/addons/postprocessing/UnrealBloomPass.js'), import('../../../vendor/three/addons/postprocessing/OutputPass.js')]);
      bloomMods = { EffectComposer: ec.EffectComposer, RenderPass: rp.RenderPass, UnrealBloomPass: ub.UnrealBloomPass, OutputPass: op.OutputPass };
    } catch (e) { warn('bloom', e); }
    bloomLoading = false; buildComposer();
  }
  function buildComposer() {
    if (composer) { composer.dispose && composer.dispose(); composer = null; }
    if (!bloomWant || !bloomMods) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    // float colour buffers are optional in WebGL (older iOS Safari): without the extension a HalfFloat target is incomplete → black frame
    const hf = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: hf ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 });
    composer = new bloomMods.EffectComposer(renderer, rt);
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(cssW, cssH);
    composer.addPass(new bloomMods.RenderPass(scene, cam3.camera));
    composer.addPass(new bloomMods.UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.5, 0.45, 1.5));
    composer.addPass(new bloomMods.OutputPass());
  }

  // ------------------------------------------------------------------ size
  let cssW = 1, cssH = 1, dpr = 1;
  function resize() {
    const r = canvas.getBoundingClientRect();
    cssW = Math.max(1, Math.round(r.width || canvas.clientWidth || innerWidth)); cssH = Math.max(1, Math.round(r.height || canvas.clientHeight || innerHeight));
    const nd = Math.min(2, window.devicePixelRatio || 1);
    if (nd !== dpr || renderer.getPixelRatio() !== nd) { dpr = nd; renderer.setPixelRatio(dpr); }
    const sz = renderer.getSize(new THREE.Vector2());
    if (sz.x !== cssW || sz.y !== cssH) renderer.setSize(cssW, cssH, false);
    cam.setViewport(cssW, cssH);
    if (composer) { composer.setPixelRatio(dpr); composer.setSize(cssW, cssH); }
    info.dpr = dpr; dirty = true;
  }

  // ------------------------------------------------------------------ context loss
  let lost = false, lostT = 0, lostSaid = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; info.contextLost++; clearTimeout(lostT); lostT = setTimeout(() => { if (lost && game) { lostSaid = true; game.bus.emit('game:fault', { kind: 'gpu' }); } }, 4000); console.info('[render3d] WebGL context lost – waiting for restore'); }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false; clearTimeout(lostT); if (lostSaid) { lostSaid = false; game.bus.emit('game:recovered', { kind: 'gpu' }); }
    console.info('[render3d] WebGL context restored – rebuilding');
    try { if (crowd && crowd.onContextRestored) crowd.onContextRestored(); } catch (e) { warn('crowd.onContextRestored', e); }
    if (art && art.onContextRestored) { try { art.onContextRestored(); } catch (e) { warn('art.onContextRestored', e); } }
    anim.onContextRestored();
    chunks.rebuildAll(false); overlays.invalidate(false); lighting.setShadowSize(lighting.shadowSize); renderer.shadowMap.needsUpdate = true; buildComposer(); dirty = true;
  }, false);

  // ------------------------------------------------------------------ frame
  const info = { renderer: '3d', fps: 0, frameMs: 0, drawMs: 0, chunkBuilds: 0, chunkMs: 0, chunks: 0, meshes: 0, items: 0, visibleAgents: 0, dpr: 1, zoom: 1, lod: 0, sortMs: 0, frames: 0, drawn: 0, skipped: 0,
    calls: 0, tris: 0, quality, gpu: GPU, art: status.art, crowd: status.crowd, contextLost: 0, light: 'day', mobile, unknownKinds: [] };
  let dirty = true, lastDraw = 0, lastT = 0, fpsN = 0, fpsT = performance.now(), lastShadowAt = 0;
  // last user input (any pointer/wheel/key/touch on the page) – drives the ambient-animation throttle in render()
  let lastInput = performance.now(), lastAmb = 0, lastAmbT = 0;
  const AMB_ALWAYS = Q.get('ambient') === 'always';
  const onInput = () => { const was = performance.now() - lastInput > 20000; lastInput = performance.now(); if (was) dirty = true; };
  for (const n of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) addEventListener(n, onInput, { capture: true, passive: true });
  // window focus: unfocused for > 5 s → 5 fps animation + ambient paused (render()); refocus restores at once
  let blurAt = 0, idleCap = 0;   // only real blur events count (headless/automation may report hasFocus() false at boot)
  // world activity through the API (edits, tool, selection, ghost) counts as "someone is playing" too
  world.onChange((ev) => { if (ev && (ev.type === 'edit' || ev.type === 'ghost' || ev.type === 'select' || ev.type === 'view')) lastInput = performance.now(); });
  addEventListener('blur', () => { blurAt = performance.now(); });
  addEventListener('focus', () => { blurAt = 0; lastInput = performance.now(); dirty = true; });
  fitSkirt();

  function render(tSec) {
    if (lost || document.hidden) return;
    // nobody playing: unfocused window > 5 s → 5 fps; focused but no input for 3 min → 15 fps, 10 min → 5 fps (matches
    // repeat every 30 s, so a visible tab is "watching a match" forever). Between those frames all per-frame work is skipped.
    { const n0 = performance.now(), q = n0 - lastInput;
      idleCap = AMB_ALWAYS ? 0 : blurAt && n0 - blurAt > 5000 ? 5 : q > 600000 ? 5 : q > 180000 ? 15 : 0;
      if (idleCap && !dirty && n0 - lastDraw < 1000 / idleCap - 2) { info.skipped++; return; } }
    const now = performance.now(), dt = lastT ? Math.min(0.1, tSec - lastT) : 0.016; lastT = tSec;
    const t0 = now;
    const camChanged = cam3.update(now);
    const fd = world.agents && world.agents.takeFillDirty ? world.agents.takeFillDirty() : null;
    if (fd) { dirty = true; if (crowd && crowd.onFill) { try { crowd.onFill(fd); } catch (e) { warn('crowd.onFill', e); } } }
    const built = chunks.update(info.frames < 2 || chunks.info.builds === 0 ? 400 : 8);
    const lt = lighting.update(game && game.state, chunks.lights, art);
    const ov = overlays.update(tSec, now);
    let crowdAnim = false; try { crowdAnim = !!crowd.update(dt, tSec, { camera: cam3.camera, pxPerM: cam3.pxPerM(), quality }) || !!crowd.animating; } catch (e) { warn('crowd.update', e); }
    // ambient-only animation (flags, steam, wheels, drones, art LEDs) is throttled when nobody is playing: 30 fps while
    // the user was active in the last 20 s (or a match is on / the crowd moves), then 10 fps, after 60 s it pauses –
    // an idle tab costs ~0 (night_ux; ?ambient=always keeps 30 fps for shots/videos). Any input restores it at once.
    const st0 = game && game.state, matchOn = !!(st0 && st0.match && st0.match.phase === 'play');
    const idleMs = now - lastInput, unfocused = blurAt && now - blurAt > 5000;
    const ambGap = AMB_ALWAYS ? 0 : unfocused ? Infinity : matchOn || crowdAnim || idleMs < 20000 ? 0 : idleMs < 60000 ? 100 : Infinity;
    info.ambient = ambGap === 0 ? 'full' : ambGap === Infinity ? 'paused' : 'slow';
    let artAnim = false, propAnim = false;
    if (built || now - lastAmb >= ambGap) {
      const adt = lastAmbT ? Math.min(0.1, tSec - lastAmbT) : dt; lastAmb = now; lastAmbT = tSec;
      if (art && art.update) { try { artAnim = !!art.update(adt, tSec, { night: lighting.L.night, scene }); } catch (e) { warn('art.update', e); } }
      try { propAnim = anim.update(adt, now, { camera: cam3.camera, night: lighting.L.night, built, ppm: cam3.pxPerM(), match: matchOn }); } catch (e) { warn('anim', e); }
      if (ambGap === Infinity) { artAnim = false; propAnim = false; }
    }
    const L = lighting.L;
    const wantBloom = quality === 'high' && L.night > 0.5 && Q.get('bloom') !== '0';
    if (wantBloom !== bloomWant) { bloomWant = wantBloom; if (wantBloom) ensureBloom(); else buildComposer(); dirty = true; }
    if (built || lt.changed) { if (built || now - lastShadowAt > 250) { renderer.shadowMap.needsUpdate = true; lastShadowAt = now; } }
    if (camChanged || built || lt.changed || ov.changed) dirty = true;
    if (roofFade(built, lt.changed)) dirty = true;
    const animating = ov.animating || crowdAnim || artAnim || propAnim || cam3.tweening;
    if (!dirty && !animating) { info.skipped++; return; }
    // window not focused for 5 s (Dan works in another app, the game stays visible): animation-only frames at 5 fps
    const blurred = !AMB_ALWAYS && blurAt && now - blurAt > 5000;
    info.blurred = !!blurred;
    const cap = idleCap && !dirty ? idleCap : mobile ? capMobile : !dirty ? capIdle : 0;
    info.idleCap = idleCap;
    if (cap && now - lastDraw < 1000 / cap - 2) { info.skipped++; return; }
    chunkLod();   // every drawn frame (cheap): a camera change whose frame was skipped by the cap used to leave the LOD stale
    const buf = renderer.getDrawingBufferSize(_buf);
    overlays.frame(buf.x, buf.y, cam3.pxPerM(), dpr);
    renderer.info.reset();
    const d0 = performance.now();
    if (composer) { composer.passes[0].camera = cam3.camera; composer.render(dt); } else renderer.render(scene, cam3.camera);
    const ms = performance.now() - d0;
    dirty = false; lastDraw = now; info.drawn++;
    info.drawMs = +(info.drawMs * 0.9 + ms * 0.1).toFixed(2);
    info.frameMs = +(info.frameMs * 0.9 + (performance.now() - t0) * 0.1).toFixed(2);
    info.calls = renderer.info.render.calls; info.tris = renderer.info.render.triangles;
    info.chunkBuilds = chunks.info.builds; info.chunkMs = chunks.info.ms; info.chunks = chunks.info.chunks; info.meshes = chunks.info.meshes; info.items = grid.pieces.size;
    info.tilt = +(cam.tilt || 0).toFixed(3); info.topDown = cam.tilt > 0.5;
    info.zoom = +cam.zoom.toFixed(3); info.lod = cam.zoom < 0.42 ? 2 : cam.zoom < 0.8 ? 1 : 0; info.light = L.night > 0.5 ? 'night' : L.dusk > 0.4 ? 'dusk' : 'day';
    info.art = status.art; info.crowd = status.crowd; info.unknownKinds = [...chunks.info.unknown];
    info.anim = anim.info; info.flood = lighting.flood;
    info.visibleAgents = world.agents ? world.agents.agents.filter((a) => a.mode !== 'seat').length : 0;
    fpsN++; if (now - fpsT > 1000) { info.fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now; }
    info.frames++;
  }
  const _buf = new THREE.Vector2();
  // top-down + any tool: roofs see-through (stands under them stay buildable/readable). Clones per original material,
  // re-cloned after a light change (setLighting mutates the originals' emissive). Shadows unchanged.
  let roofOn = false; const roofMats = new Map();
  const roofMat = (m) => { let c = roofMats.get(m); if (!c) { c = m.clone(); c.transparent = true; c.opacity = Math.min(m.opacity, 0.22); c.depthWrite = false; c.name = (m.name || '') + ':fade'; roofMats.set(m, c); } return c; };
  function roofFade(built, lightChanged) {
    const want = cam.tilt > 0.6 && !!world.tool && Q.get('rooffade') !== '0';
    if (want === roofOn && !(want && (built || lightChanged))) return false;
    if (lightChanged) { for (const c of roofMats.values()) c.dispose(); roofMats.clear(); }
    roofOn = want; let n = 0;
    for (const c of chunks.chunks.values()) if (c.group) for (const g of c.group.children) if (g.userData && g.userData.roof) g.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.userData.mat0) o.userData.mat0 = o.material;
      o.material = want ? (Array.isArray(o.userData.mat0) ? o.userData.mat0.map(roofMat) : roofMat(o.userData.mat0)) : o.userData.mat0;
      if (o.userData.ro0 == null) o.userData.ro0 = o.renderOrder;
      o.renderOrder = want ? 4 : o.userData.ro0; n++;
    });
    info.roofFade = want ? n : 0; return true;
  }
  // instanced-prototype LOD from CSS px per metre. ART3D tunes its protos for 0 above ~12 px/m, 1 at 4–12, 2 below 4
  // (pieces/README.md); phones switch at 16/6 (one step coarser sooner, like CROWD3D's 16/5.5). ±10 % hysteresis so a
  // zoom resting on a threshold doesn't flip seat backs/cars every frame.
  const LOD_PPM = quality === 'low' ? [16, 6] : [12, 4], LOD_H = 1.1;
  let lodArt = -1;
  function chunkLod() {
    const ppm = cam3.pxPerM(), [a, b] = LOD_PPM;
    let l = lodArt;
    if (l < 0) l = ppm > a ? 0 : ppm > b ? 1 : 2;
    else if (l === 0) { if (ppm < a / LOD_H) l = ppm < b / LOD_H ? 2 : 1; }
    else if (l === 1) { if (ppm > a * LOD_H) l = 0; else if (ppm < b / LOD_H) l = 2; }
    else if (ppm > b * LOD_H) l = ppm > a * LOD_H ? 0 : 1;
    lodArt = l; if (chunks.setLOD(l)) dirty = true; info.lodArt = l; info.ppm = +ppm.toFixed(2);
  }

  // ------------------------------------------------------------------ boot: modules, first build, shader pre-compile
  const ready = (async () => {
    resize();
    await loadModules();
    chunks.update(1000); lighting.update(game && game.state, chunks.lights, art);
    cam3.update(); overlays.frame(1, 1, cam3.pxPerM(), dpr);
    renderer.shadowMap.needsUpdate = true;
    try { await compileSafe(scene, null); } catch (e) { warn('compile', e); }
    // pre-compile the ghost materials too (first hover would stall otherwise)
    try { const g = new THREE.BoxGeometry(1, 1, 1), grp = new THREE.Group(); for (const m of [new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 })]) grp.add(new THREE.Mesh(g, m)); scene.add(grp); renderer.compile(scene, cam3.camera); scene.remove(grp); g.dispose(); } catch {}
    dirty = true; return { art: status.art, crowd: status.crowd };
  })();

  const api = {
    resize, render, info, ready, kind: '3d',
    invalidate: () => { chunks.rebuildAll(); overlays.invalidate(); dirty = true; },
    setPieces(p) { pieces = p; chunks.rebuildAll(); dirty = true; },
    get canvas() { return canvas; },
    // 3D extras (debug / tests / other 3D modules)
    three: THREE, scene, get camera() { return cam3.camera; }, gl: renderer, chunks, overlays, lighting, status,
    get crowd() { return crowd; }, crowdKind: () => crowdKind, anim,
    /** CSS px → uid of the topmost piece under the point (ray vs pick boxes) */
    pick(px, py) { return chunks.pick(cam3.rayAt(px, py)); },
    project: (x, y, z = 0) => cam3.project(x * T, z * ZU, y * T),
    requestDraw() { dirty = true; },
    loseContext() { const e = gl.getExtension('WEBGL_lose_context'); if (e) { e.loseContext(); setTimeout(() => e.restoreContext(), 300); return true; } return false; },
    /** synced frame cost: render + 1-px readPixels (forces the GPU to finish) */
    syncCost(n = 20) {
      const px = new Uint8Array(4), out = [];
      for (let i = 0; i < n; i++) { const a = performance.now(); dirty = true; lastDraw = 0; renderer.render(scene, cam3.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); out.push(performance.now() - a); }
      out.sort((a, b) => a - b); return +out[Math.floor(n / 2)].toFixed(2);
    },
    dispose() { overlays.dispose(); renderer.dispose(); },
  };
  return api;
}
export { registerBuilder };
