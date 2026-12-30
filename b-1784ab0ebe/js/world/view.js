// Camera view controller (ENGINE): smooth zoom, hold-to-zoom, animated fit/reset, and persistence of the view.
// Used by the zoom buttons (ui/zoom.js), the +/−/0 keys (js/engine/keys.js) and the mouse wheel (js/world/input.js).
//   zoomBy(f, {px, py, anchor})  animated zoom by factor f; anchored at CSS (px,py), else at the selected piece if it is
//                                on screen, else at the stage centre. Calls stack (the target accumulates), so fast wheel
//                                notches / repeated clicks / key repeat stay smooth.
//   hold(dir) / release()        continuous zoom while a button is held (dir +1 in, −1 out)
//   tweenTo({zoom, tx, ty})      eased flight so tile (tx,ty) ends at the stage centre at `zoom`
//   fit() / reset()              animated world.fit() (built stadium) / pitch centred at 100 %
//   tiltTo(t, dur) / toggleTop() Vogelperspektive (3D only): eased tilt 0 (iso) ↔ 1 (top-down) around the stage centre tile;
//                                runs alongside zoom chases/tweens (own rAF), emits 'view:tilt' {tilt, top} on every step
//   save() / restore(state)      state.settings.view = {tx, ty, zoom, rot, tilt}: the tile at the VIEWPORT centre (independent of
//                                HUD insets, so a different layout on reload still shows the same spot)
// Any direct camera call (pan/zoomAt/centreOn/fitRect/rotate, i.e. a finger, the trackpad, keys) stops the animation:
// world/index.js wraps those and calls stop(). Motion off/reduced → jumps instead of animating.
export function createView({ camera, iso, emit, motionMode, selectedPoint, fitTarget, pitchCentre, getState }) {
  let raf = 0, last = 0;
  let chase = null;          // {zt, wx, wy, px, py}: exponential chase of the target zoom around a fixed anchor
  let tween = null;          // {z0, z1, w0:[x,y], w1:[x,y], t0, dur}
  let holdDir = 0, holdT = 0;
  const TAU = 70;            // ms, chase time constant (≈ 200 ms to settle)
  const HOLD_RATE = 2.2;     // zoom factor per second while held
  const changed = () => emit('camera:changed', { zoom: camera.zoom, rot: camera.rot });
  const animate = () => (motionMode ? motionMode() : 'full') === 'full';
  const running = () => !!(chase || tween || holdDir);

  function loop(now) {
    raf = 0;
    const dt = Math.min(64, Math.max(1, now - (last || now - 16))); last = now;
    if (holdDir) {
      const f = Math.pow(HOLD_RATE, holdDir * dt / 1000);
      if (!chase) chase = anchorAt(camera.zoom);
      chase.zt = camera.clampZoom(chase.zt * f);
    }
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur), e = 1 - Math.pow(1 - k, 3);
      // interpolate zoom in log space and the centre in world px
      const z = k >= 1 ? tween.z1 : Math.exp(Math.log(tween.z0) + (Math.log(tween.z1) - Math.log(tween.z0)) * e);   // exact at the end (log/exp drifts 1 ulp)
      camera.zoom = z; camera.cx = tween.w0[0] + (tween.w1[0] - tween.w0[0]) * e; camera.cy = tween.w0[1] + (tween.w1[1] - tween.w0[1]) * e;
      camera.clamp(); camera.version++;
      if (k >= 1) tween = null;
    } else if (chase) {
      const a = 1 - Math.exp(-dt / TAU);
      let z = Math.exp(Math.log(camera.zoom) + (Math.log(chase.zt) - Math.log(camera.zoom)) * a);
      const done = Math.abs(Math.log(z / chase.zt)) < 0.003;
      if (done) z = chase.zt;
      camera.place(z, chase.wx, chase.wy, chase.px, chase.py);
      if (done && !holdDir) chase = null;
    }
    changed();
    if (running()) { raf = requestAnimationFrame(loop); } else last = 0;
  }
  const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } };

  /** Anchor for button/key zoom: the selected piece if it is inside the stage, else the stage centre. */
  function defaultAnchor() {
    const p = selectedPoint && selectedPoint();
    if (p) {
      const i = camera.insets, [x, y] = p;
      if (x > i.left + 20 && x < camera.vw - i.right - 20 && y > i.top + 20 && y < camera.vh - i.bottom - 20) return p;
    }
    return camera.centre();
  }
  function anchorAt(zt, px, py) {
    if (px == null) [px, py] = defaultAnchor();
    const [wx, wy] = camera.cssToWorld(px, py);
    return { zt, wx, wy, px, py };
  }

  // ---- tilt (Vogelperspektive) ----
  let traf = 0, ttw = null, tiltGoal = camera.tilt || 0;
  const tiltEmit = () => { emit('view:tilt', { tilt: camera.tilt, top: tiltGoal > 0.5, animating: !!ttw }); };
  function tiltLoop(now) {
    traf = 0; if (!ttw) return;
    const k = Math.min(1, (now - ttw.t0) / ttw.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.setTilt(k >= 1 ? ttw.t1 : ttw.t0v + (ttw.t1 - ttw.t0v) * e);
    if (k >= 1) ttw = null;
    changed(); tiltEmit();
    if (ttw) traf = requestAnimationFrame(tiltLoop);
  }

  const api = {
    get animating() { return running() || !!ttw; },
    get tilting() { return !!ttw; },
    /** where the tilt is heading (1 = top-down) */
    get tiltGoal() { return tiltGoal; },
    /** Eased tilt to t (0 iso … 1 top-down). dur 0 or motion off → jump. Returns false without 3D. */
    tiltTo(t, dur = 400) {
      if (!camera.tiltable) return false;
      t = Math.max(0, Math.min(1, +t || 0)); tiltGoal = t;
      if (traf) cancelAnimationFrame(traf); traf = 0;
      if (!dur || !animate() || Math.abs(t - camera.tilt) < 1e-4) { ttw = null; camera.setTilt(t); changed(); tiltEmit(); return true; }
      ttw = { t0: performance.now(), dur: dur * Math.min(1, Math.max(0.35, Math.abs(t - camera.tilt))), t0v: camera.tilt, t1: t };
      traf = requestAnimationFrame(tiltLoop); tiltEmit();
      return true;
    },
    /** V / zoom-bar button: iso ↔ top-down */
    toggleTop(dur = 400) { return api.tiltTo(tiltGoal > 0.5 ? 0 : 1, dur); },
    /** direct tilt (Shift+drag): no animation, cancels a running tilt tween */
    tiltBy(d) { if (!camera.tiltable) return false; if (traf) cancelAnimationFrame(traf); traf = 0; ttw = null; tiltGoal = Math.max(0, Math.min(1, camera.tilt + d)); camera.setTilt(tiltGoal); changed(); tiltEmit(); return true; },
    get target() { return chase ? chase.zt : tween ? tween.z1 : camera.zoom; },
    stop() { if (raf) cancelAnimationFrame(raf); raf = 0; chase = null; tween = null; holdDir = 0; last = 0; },
    zoomBy(f, o = {}) {
      const base = chase ? chase.zt : camera.zoom;
      const zt = camera.clampZoom(base * f);
      tween = null;
      // keep an existing anchor while chasing (smooth stacking); a new explicit anchor (cursor moved) re-anchors
      if (!chase || (o.px != null && (Math.abs(o.px - chase.px) > 2 || Math.abs(o.py - chase.py) > 2))) chase = anchorAt(zt, o.px, o.py);
      chase.zt = zt;
      if (!animate() || o.instant) { camera.place(zt, chase.wx, chase.wy, chase.px, chase.py); chase = null; changed(); return camera.zoom; }
      kick(); return zt;
    },
    hold(dir) {
      holdDir = dir > 0 ? 1 : -1; holdT = performance.now(); tween = null;
      if (!animate()) { api.zoomBy(holdDir > 0 ? 1.25 : 0.8); holdDir = 0; return; }
      chase = anchorAt(camera.zoom); kick();
    },
    release() { holdDir = 0; return performance.now() - holdT; },
    /** Eased flight: tile (tx,ty) at the stage centre, at zoom z. */
    tweenTo({ zoom, tx, ty, cx, cy }, dur = 380) {
      const z1 = camera.clampZoom(zoom);
      let w1 = cx != null ? [cx, cy] : iso.toScreen(tx, ty, 0);
      chase = null; holdDir = 0;
      if (!animate()) { camera.zoom = z1; camera.cx = w1[0]; camera.cy = w1[1]; camera.clamp(); camera.version++; changed(); return; }
      tween = { z0: camera.zoom, z1, w0: [camera.cx, camera.cy], w1, t0: performance.now(), dur };
      kick();
    },
    /** Animated fit of the built stadium (world.fit's target). */
    fit() { const t = fitTarget(); if (t) api.tweenTo(t); },
    /** Pitch centred at 100 % (or the closest allowed zoom). */
    reset() { const [tx, ty] = pitchCentre(); api.tweenTo({ zoom: 1, tx, ty }); },
    /** Store the view in state.settings.view (cheap; called on camera:changed). */
    save() {
      const s = getState && getState(); if (!s || !camera.vw || camera.vw < 10) return;
      const [tx, ty] = camera.cssToTile(camera.vw / 2, camera.vh / 2);
      if (!isFinite(tx) || !isFinite(ty)) return;
      const v = { tx: +tx.toFixed(2), ty: +ty.toFixed(2), zoom: +camera.zoom.toFixed(4), rot: camera.rot };
      // persist the tilt goal (not a mid-tween value); without 3D keep whatever a 3D session stored
      const old = s.settings && s.settings.view;
      if (camera.tiltable) { if (tiltGoal > 0) v.tilt = +tiltGoal.toFixed(3); } else if (old && old.tilt) v.tilt = old.tilt;
      (s.settings ||= {}).view = v;
    },
    /** Restore state.settings.view; returns false if there is none (caller fits instead). */
    restore(rotateView) {
      const s = getState && getState(), v = s && s.settings && s.settings.view;
      if (!v || !isFinite(v.tx) || !isFinite(v.ty) || !(v.zoom > 0)) return false;
      const k = ((v.rot | 0) - camera.rot + 4) & 3;
      if (k) rotateView(k);
      if (camera.tiltable && v.tilt > 0) { tiltGoal = Math.min(1, +v.tilt); camera.setTilt(tiltGoal); tiltEmit(); }
      camera.zoom = camera.clampZoom(v.zoom);
      const [wx, wy] = iso.toScreen(v.tx, v.ty, 0);
      camera.place(camera.zoom, wx, wy, camera.vw / 2, camera.vh / 2);
      changed();
      return true;
    },
  };
  return api;
}
