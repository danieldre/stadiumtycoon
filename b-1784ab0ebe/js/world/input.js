// Pointer input → camera + build tools.
// Mouse: wheel zoom (at cursor, animated), left-drag pans when no tool (or places/drags with a tool), right/middle-drag always pans.
// Trackpad (macOS): pinch zooms at the cursor (ctrl+wheel in Chrome/Firefox, gesture* events in Safari), two-finger scroll pans.
// Touch: with a tool, one finger taps/drags to place; without a tool, one finger pans. Two fingers always pan + pinch-zoom
// (and cancel a placement in progress). Keys live in js/engine/keys.js.
const TAP_SLOP = 8;          // css px before a press becomes a drag
const TAP_SLOP_TOUCH = 12;
const LONG_PRESS_MS = 450;   // touch: hold a piece (no tool) to pick it up and move it
const IS_MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent || '');

export function installInput(el, { camera, world, bus }) {
  const pts = new Map();     // pointerId -> {x,y,sx,sy,type,button}
  let mode = null;           // 'pan' | 'tool' | 'pinch' | 'press'
  let pinch = null;          // {d, cx, cy}
  let multiUsed = false;
  let lastTap = 0;
  let longT = 0;
  const changed = () => bus && bus.emit('camera:changed', { zoom: camera.zoom, rot: camera.rot });

  // CSS px inside the canvas; corrects for CSS transforms on the stage (e.g. a celebration zoom/shake)
  // The rect is read once per frame (night_ux): getBoundingClientRect/clientWidth force a synchronous layout whenever the
  // HUD changed the DOM since the last frame, and a 120 Hz trackpad delivers several moves per frame.
  let rc = null;
  const rect = () => {
    if (rc && performance.now() - rc.t < 100) return rc;   // the age guard covers a tab that was hidden (no rAF)
    const r = el.getBoundingClientRect();
    rc = { t: performance.now(), left: r.left, top: r.top, sx: r.width ? (el.clientWidth || r.width) / r.width : 1, sy: r.height ? (el.clientHeight || r.height) / r.height : 1 };
    requestAnimationFrame(() => { rc = null; });
    return rc;
  };
  const local = (e) => { const r = rect(); return [(e.clientX - r.left) * r.sx, (e.clientY - r.top) * r.sy]; };

  let idleXY = null, idleRaf = 0, cursor = '';
  const setCursor = (c) => { if (c !== cursor) { cursor = c; el.style.cursor = c; } };
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    idleXY = null; setCursor('');
    const [x, y] = local(e);
    if (world.cancelCameraAnim) world.cancelCameraAnim();      // the user takes over the camera
    try { el.setPointerCapture(e.pointerId); } catch {}
    // macOS: Ctrl+click is the secondary click (arrives as button 0 + ctrlKey) → treat it as the right button (pan / cancel), never place
    const button = e.pointerType === 'mouse' && e.button === 0 && e.ctrlKey && IS_MAC ? 2 : e.button;
    pts.set(e.pointerId, { x, y, sx: x, sy: y, type: e.pointerType, button, t: performance.now() });
    if (pts.size >= 2) {
      // second finger: cancel whatever the first one was doing and start pinch/pan
      if (mode === 'tool') world.cancelDrag();
      mode = 'pinch'; multiUsed = true; pinch = pinchInfo();
      e.preventDefault(); return;
    }
    multiUsed = false;
    const panButton = e.pointerType === 'mouse' && (button === 1 || button === 2);
    // Shift + right/middle drag (or Shift + left drag without a tool): continuous tilt iso ↔ Vogelperspektive (3D only)
    if (e.pointerType === 'mouse' && e.shiftKey && world.canTopDown && world.tiltBy && (panButton || !world.tool)) { mode = 'tilt'; e.preventDefault(); return; }
    if (panButton) { mode = 'pan'; e.preventDefault(); return; }
    if (world.tool) {
      mode = 'tool';
      world.beginDrag(x, y, e.pointerType);
    } else {
      mode = 'press';
      // touch long-press on a piece (no tool): pick it up with the move tool and keep dragging it
      clearTimeout(longT);
      if (e.pointerType !== 'mouse' && world.longPress) {
        const id = e.pointerId;
        longT = setTimeout(() => {
          const p = pts.get(id);
          if (mode !== 'press' || pts.size !== 1 || !p || Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_SLOP_TOUCH) return;
          if (world.longPress(p.x, p.y, p.type)) { mode = 'tool'; try { navigator.vibrate && navigator.vibrate(12); } catch {} }
        }, LONG_PRESS_MS);
      }
    }
    e.preventDefault();
  }

  function onMove(e) {
    const [x, y] = local(e);
    const p = pts.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'mouse') return;
      if (world.tool) { setCursor(''); world.hover(x, y); return; }
      // no tool: highlight the piece under the cursor (one pick per frame, however many moves arrive)
      if (world.hoverIdle) { idleXY = [x, y]; if (!idleRaf) idleRaf = requestAnimationFrame(() => { idleRaf = 0; if (!idleXY || world.tool || pts.size) return; setCursor(world.hoverIdle(idleXY[0], idleXY[1]) ? 'pointer' : ''); }); }
      return;
    }
    // Safari can drop the mouse pointerup (Cmd+Tab / window blur mid-drag): a move with no button held ends the stale drag as a cancel
    if (p.type === 'mouse' && e.buttons === 0) { onUp({ type: 'pointercancel', pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY }); if (world.tool) world.hover(x, y); return; }
    // right button pressed while a left tool drag runs (chorded buttons arrive as pointermove): cancel that drag, RCT-style
    if (p.type === 'mouse' && mode === 'tool' && (e.buttons & 2)) { if (world.cancelAction) world.cancelAction(); else world.cancelDrag(); mode = 'cancelled'; e.preventDefault(); return; }
    if (mode === 'cancelled') { e.preventDefault(); return; }
    const dx = x - p.x, dy = y - p.y; p.x = x; p.y = y;
    if (mode === 'pinch' && pts.size >= 2) {
      const n = pinchInfo();
      if (pinch) {
        camera.pan(n.cx - pinch.cx, n.cy - pinch.cy);
        if (pinch.d > 10 && n.d > 10) camera.zoomAt(n.d / pinch.d, n.cx, n.cy);
        changed();
      }
      pinch = n; e.preventDefault(); return;
    }
    const slop = p.type === 'touch' ? TAP_SLOP_TOUCH : TAP_SLOP;
    const far = Math.hypot(x - p.sx, y - p.sy) > slop;
    if (mode === 'press' && far) mode = 'pan';
    if (mode === 'tilt') { world.tiltBy(dy / 260); e.preventDefault(); return; }
    if (mode === 'pan') { camera.pan(dx, dy); changed(); }
    else if (mode === 'tool') world.dragTo(x, y);
    e.preventDefault();
  }

  function onUp(e) {
    const p = pts.get(e.pointerId);
    if (!p) return;
    pts.delete(e.pointerId);
    clearTimeout(longT);
    try { el.releasePointerCapture(e.pointerId); } catch {}
    const [x, y] = local(e);
    if (mode === 'pinch') { if (pts.size === 1) { pinch = null; mode = 'pinch-rest'; } else if (!pts.size) mode = null; return; }
    if (mode === 'pinch-rest') { if (!pts.size) mode = null; return; }
    if (e.type === 'pointercancel') { if (mode === 'tool') world.cancelDrag(); mode = null; return; }
    // right click without dragging = cancel one level (like Esc on the stage); a right drag stays a pan
    if (mode === 'pan' && p.type === 'mouse' && p.button === 2 && Math.hypot(x - p.sx, y - p.sy) <= TAP_SLOP && world.cancelAction) {
      world.cancelAction(); if (world.tool) world.hover(x, y); mode = null; return;
    }
    if (mode === 'cancelled') { mode = null; return; }
    if (mode === 'tool') { if (!multiUsed) world.endDrag(x, y); else world.cancelDrag(); }
    else if (mode === 'press') {
      const now = performance.now();
      world.tap(x, y, { double: now - lastTap < 300 });
      lastTap = now;
    }
    mode = null;
  }

  function pinchInfo() {
    const a = [...pts.values()];
    const [p, q] = a;
    return { d: Math.hypot(p.x - q.x, p.y - q.y), cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2 };
  }

  // ── Wheel / trackpad ──
  // Normalise to CSS px: deltaMode 0 = px, 1 = lines (Firefox mouse, ×16), 2 = pages (× viewport height).
  // Classification of a wheel event without ctrlKey ("mouse wheel → zoom" vs "trackpad two-finger scroll → pan", like Figma/Maps):
  //   1. deltaMode 1/2                                   → mouse (only wheels report lines/pages)
  //   2. deltaX ≠ 0                                      → trackpad (a plain wheel is vertical only; Shift+wheel pans too, fine)
  //   3. fractional deltaY                               → trackpad (smooth-scrolling devices report sub-pixel deltas)
  //   4. wheelDeltaY (Chrome/Safari, non-standard) is a non-zero multiple of 120 and ≠ −3·deltaY → mouse notch
  //      (Chrome reports trackpads as wheelDeltaY === −3·deltaY)
  //   5. otherwise |deltaY| ≥ 50 → mouse notch, smaller → trackpad
  // A classification sticks for the whole stream (events < 140 ms apart) so momentum scrolling never flips to zoom;
  // rule 2 (deltaX) can still upgrade a stream to trackpad. ctrlKey = trackpad pinch (Chrome/Firefox/Edge on macOS, also
  // Ctrl+wheel on a mouse) → continuous zoom at the cursor. Safari sends gesturestart/change/end for pinch instead (below).
  let wheelKind = null, wheelT = 0, gesture = null;
  const PINCH_K = 0.011, WHEEL_K = 0.0019;
  function classify(e, dy) {
    if (e.deltaMode) return 'mouse';
    if (e.deltaX) return 'trackpad';
    if (dy % 1 !== 0) return 'trackpad';
    const w = e.wheelDeltaY;
    if (w && w % 120 === 0 && w !== -3 * e.deltaY) return 'mouse';
    return Math.abs(dy) >= 50 ? 'mouse' : 'trackpad';
  }
  function onWheel(e) {
    e.preventDefault();                                // never scroll / zoom the page
    const [x, y] = local(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? camera.vh : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    const now = performance.now();
    if (e.ctrlKey) {
      if (gesture) return;                             // Safari: the gesture events already zoom
      if (world.cancelCameraAnim) world.cancelCameraAnim();
      camera.zoomAt(Math.exp(-Math.max(-60, Math.min(60, dy)) * PINCH_K), x, y);
      wheelKind = 'pinch'; wheelT = now;
    } else {
      const fresh = now - wheelT > 140 || wheelKind === 'pinch';
      const k = classify(e, dy);
      if (fresh || (k === 'trackpad' && e.deltaX)) wheelKind = k;
      wheelT = now;
      if (wheelKind === 'mouse') {
        // one notch (~100 px) ≈ ×1.2, animated + stacking; clamp so a fast flick can't jump the whole range
        const f = Math.exp(-Math.max(-300, Math.min(300, dy)) * WHEEL_K);
        if (world.zoomSmooth) world.zoomSmooth(f, { px: x, py: y }); else { if (world.cancelCameraAnim) world.cancelCameraAnim(); camera.zoomAt(f, x, y); }
      } else {
        if (world.cancelCameraAnim) world.cancelCameraAnim();
        camera.pan(-dx, -dy);                          // trackpad two-finger scroll pans
      }
    }
    changed();
    if (world.tool) world.hover(x, y);
  }
  // Safari (macOS trackpad pinch): gesture* events carry a cumulative e.scale since gesturestart, plus clientX/Y.
  function onGesture(e) {
    e.preventDefault();
    const [x, y] = local(e);
    if (e.type === 'gesturestart') { if (world.cancelCameraAnim) world.cancelCameraAnim(); gesture = { s: 1 }; return; }
    if (!gesture) gesture = { s: 1 };
    if (e.type === 'gesturechange' && e.scale > 0) {
      camera.zoomAt(e.scale / gesture.s, x, y); gesture.s = e.scale; changed();
      if (world.tool) world.hover(x, y);
    }
    if (e.type === 'gestureend') gesture = null;
  }

  // a pinch on the stage zooms the game, on panels and dialogs the page; while the page is zoomed the stage lets it move,
  // so nobody gets stuck in a corner
  const vv = window.visualViewport, zoomed = () => !!vv && vv.scale > 1.02;
  const setTouch = () => { el.style.touchAction = zoomed() ? 'pan-x pan-y pinch-zoom' : 'none'; };
  setTouch(); vv?.addEventListener('resize', setTouch);
  el.addEventListener('pointerdown', onDown, { passive: false });
  el.addEventListener('pointermove', onMove, { passive: false });
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pts.size) { idleXY = null; setCursor(''); world.hoverOut(); } });
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // Safari pinch gestures: zoom the stage, never the page (iOS touch pinch goes through pointer events; the gesture
  // events there are only prevented). On a trackpad listen on the document too, so a pinch over HUD/buttons doesn't zoom the page.
  const touchy = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } })();
  for (const n of ['gesturestart', 'gesturechange', 'gestureend']) {
    el.addEventListener(n, (e) => { if (zoomed()) return; if (touchy || pts.size) { e.preventDefault(); return; } onGesture(e); }, { passive: false });
    if (!touchy) document.addEventListener(n, (e) => e.preventDefault(), { passive: false });
  }
  // Chrome: ctrl+wheel (pinch) over HUD/buttons would zoom the page
  document.addEventListener('wheel', (e) => { if (e.ctrlKey && e.target !== el) e.preventDefault(); }, { passive: false });
  // keyboard: js/engine/keys.js (one central keymap for the whole game)
  return { get mode() { return mode; }, get pointers() { return pts.size; } };
}
