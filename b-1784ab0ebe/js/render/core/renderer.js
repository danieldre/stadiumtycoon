// Iso renderer (ENGINE).
//  • Static layer (ground tiles, flat pieces, depth-sorted pieces, baked seated crowd) is drawn into 512-px chunk bitmaps
//    at a quantised cache scale. Edits invalidate only the chunks under the changed pieces (dirty regions); zoom changes
//    reuse the old bitmaps scaled until the gesture settles. Chunk builds are time-budgeted per frame.
//  • Dynamic layer per frame: ghost preview, selection, walking/queueing fans (culled, LOD dots far out), thought bubbles.
//  • DPR capped at 2. LOD: 0 near, 1 mid, 2 far (zoom-out) is passed to the art.
import { iso, TILE_W, TILE_H, Z_H, HALF_W, HALF_H, hashStr } from './iso.js';
import { depthSort } from './depth.js';

const CHUNK = 512;                 // device px
const BUDGET_MS = 7;
const SHIRT = ['#e85d5d', '#4f8fe8', '#f2c14e', '#5fbf77', '#b06be0', '#f08a3c', '#ffffff', '#2f3b52'];
const lodFor = (s) => (s < 0.42 ? 2 : s < 0.8 ? 1 : 0);

export function createRenderer(canvas, { world, pieces, theme, game } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const cam = world.camera, grid = world.grid;
  let dpr = 1, cssW = 1, cssH = 1;
  let heights = new Float32Array(1), maxH = 0;
  let items = [], flats = [], byUid = new Map(), sceneVer = -1, sortInfo = { ms: 0, edges: 0 };
  let cacheScale = 1, targetScale = 1, lastZoomChange = 0, lastZoom = cam.zoom;
  const chunks = new Map();        // key -> {cv, cs, cx, cy, stale, used}
  let staticEpoch = 0, lightKey = null;
  let lastTick = performance.now();
  const info = { fps: 0, frameMs: 0, chunkBuilds: 0, chunkMs: 0, chunks: 0, items: 0, visibleAgents: 0, dpr: 1, zoom: 1, lod: 0, sortMs: 0, frames: 0 };
  let fpsAcc = 0, fpsN = 0, fpsT = performance.now();
  const bg = (theme && (theme.world && theme.world.bg || theme.worldBg)) || '#a8d5a2';

  if (game && game.bus) game.bus.on('tick', () => { lastTick = performance.now(); });
  world.onChange((ev) => {
    if (ev.type === 'edit') {
      if (ev.resized || ev.landChanged) { rebuildScene(); invalidateAll(); return; }
      const old = byUid; rebuildScene();
      for (const r of [...ev.added, ...ev.removed, ...(ev.changed || [])]) {
        const b = bboxOf(r); dirtyRect(b);
        for (const m of [old, byUid]) { const it = m.get(r.uid); if (it?.sh) dirtyRect(it.sh); for (const q of it?.props || []) dirtyRect(q); }   // + cast shadows, props (DESIGN)
        if (r.kind && r.kind.flat) dirtyRect({ x0: b.x0 - 40, y0: b.y0 - 70, x1: b.x1 + 40, y1: b.y1 + 20 });                             // neighbours' lamps
      }
    } else if (ev.type === 'view') { rebuildScene(); invalidateAll(true); }
    else if (ev.type === 'hide') { for (const u of ev.uids || []) { const it = byUid.get(u); if (it) { dirtyRect({ x0: it.bx0, y0: it.by0, x1: it.bx1, y1: it.by1 }); if (it.sh) dirtyRect(it.sh); } } }
  });

  // -------------------------------------------------------------- scene index
  function bboxOf(r) {
    const extra = +(r.def && (r.def.drawHeight ?? r.def.artHeight)) || 0;
    const top = r.z + Math.max(r.height, extra) + 1.2;
    const pts = [iso.toScreen(r.x, r.y, r.z), iso.toScreen(r.x + r.w, r.y, r.z), iso.toScreen(r.x + r.w, r.y + r.h, r.z), iso.toScreen(r.x, r.y + r.h, r.z), iso.toScreen(r.x, r.y, top), iso.toScreen(r.x + r.w, r.y + r.h, top)];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return { x0: x0 - 18, y0: y0 - 18, x1: x1 + 18, y1: y1 + 10 };
  }
  function rebuildScene() {
    iso.setView(cam.rot, grid.W, grid.H);
    items = []; flats = []; byUid = new Map();
    for (const r of grid.pieces.values()) {
      const vr = iso.viewRect(r.x, r.y, r.w, r.h), b = bboxOf(r);
      const it = { r, vx0: vr.vx0, vx1: vr.vx1, vy0: vr.vy0, vy1: vr.vy1, z0: r.z, z1: r.z + Math.max(r.height, 0.01), bx0: b.x0, by0: b.y0, bx1: b.x1, by1: b.y1 };
      byUid.set(r.uid, it);
      if (r.kind.flat && r.z === 0) flats.push(it); else items.push(it);
      // DESIGN shadow layer: cast-shadow + contact-AO geometry per piece (world px), drawn per chunk after the flat pieces
      if (pieces.shadowOf && !(r.kind.flat && r.z === 0)) { try { it.sh = pieces.shadowOf(r.def || { id: r.id, drawKey: r.id }, { x: r.x, y: r.y, z: r.z, rot: r.rot, iso, variant: typeof r.uid === 'number' ? r.uid : hashStr(r.uid) }); } catch (e) { warnOnce('shadowOf', e); } }
    }
    // DESIGN props on flat pieces (street lamps, bins): tiny pseudo pieces in the depth sort so they stand correctly before/behind stands
    if (pieces.propsOf) for (const f of flats) {
      let pr = null; try { pr = pieces.propsOf(f.r.def || { id: f.r.id, drawKey: f.r.id }, { x: f.r.x, y: f.r.y, rot: f.r.rot, state: game && game.state }); } catch (e) { warnOnce('propsOf', e); }
      if (!pr) continue; f.props = [];
      for (const q of pr) {
        const r = { uid: f.r.uid + ':' + q.k, parent: f.r.uid, id: q.def.id, x: q.x, y: q.y, w: q.w, h: q.h, z: 0, rot: 0, height: q.height, def: q.def, kind: { flat: false, seats: 0 }, src: null, arm: q.arm };
        const vr = iso.viewRect(r.x, r.y, r.w, r.h), b = bboxOf(r);
        const it = { r, vx0: vr.vx0, vx1: vr.vx1, vy0: vr.vy0, vy1: vr.vy1, z0: 0, z1: r.height, bx0: b.x0, by0: b.y0, bx1: b.x1, by1: b.y1 };
        if (pieces.shadowOf) { try { it.sh = pieces.shadowOf(r.def, { x: r.x, y: r.y, z: 0, rot: 0, iso }); } catch (e) { warnOnce('shadowOf', e); } }
        items.push(it); byUid.set(r.uid, it); f.props.push(b); if (it.sh) f.props.push(it.sh);
      }
    }
    // height map (top of non-flat pieces per tile) for cheap agent occlusion
    heights = new Float32Array(grid.W * grid.H); maxH = 0;
    for (const it of items) { const r = it.r, top = r.z + r.height; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (grid.inBounds(x, y)) { const i = y * grid.W + x; if (top > heights[i]) heights[i] = top; } if (top > maxH) maxH = top; }
    // the fixed pitch (state.world.pitch) is drawn as a flat pseudo-piece unless a real piece covers it
    const pt = grid.pitch;
    if (pt && ![...grid.pieces.values()].some((r) => !r.kind.overPitch && r.x === pt.x && r.y === pt.y && /pitch|feld|rasen/.test(r.id))) {
      const def = { id: '__pitch', name: 'Spielfeld', drawKey: 'pitch', cat: 'pitch', footprint: [pt.w, pt.h], height: 0, flat: true };
      const r = { uid: '__pitch', id: '__pitch', x: pt.x, y: pt.y, rot: 0, z: 0, w: pt.w, h: pt.h, def, kind: { flat: true, seats: 0, overPitch: false }, height: 0, src: null };
      const vr = iso.viewRect(r.x, r.y, r.w, r.h), b = bboxOf(r);
      flats.push({ r, vx0: vr.vx0, vx1: vr.vx1, vy0: vr.vy0, vy1: vr.vy1, z0: 0, z1: 0.01, bx0: b.x0, by0: b.y0, bx1: b.x1, by1: b.y1 });
    }
    sortInfo = depthSort(items);
    flats.sort((a, b) => (a.r.uid === '__pitch' ? -1 : b.r.uid === '__pitch' ? 1 : (a.vx0 + a.vy0) - (b.vx0 + b.vy0)));
    sceneVer = grid.version; info.items = items.length + flats.length; info.sortMs = sortInfo.ms;
  }

  // -------------------------------------------------------------- chunk cache
  const chunkWorld = (cs) => CHUNK / cs;                       // world px per chunk
  function invalidateAll(hard) { staticEpoch++; if (hard) chunks.clear(); else for (const c of chunks.values()) c.stale = true; }
  function dirtyRect(b) {
    for (const c of chunks.values()) {
      const s = chunkWorld(c.cs), x0 = c.cx * s, y0 = c.cy * s;
      if (b.x1 > x0 && b.x0 < x0 + s && b.y1 > y0 && b.y0 < y0 + s) c.stale = true;
    }
  }

  function landPrice(px, py) {
    const L = world.logic; try { const f = L && ((L.select && (L.select.landPrice || L.select.landCost)) || (L.rules && L.rules.landCost)); if (typeof f === 'function') return f(game.state, px, py, world); } catch {}
    return null;
  }
  function tileKind(x, y) {
    if (grid.inPitch(x, y)) return 'pitch';
    const p = grid.plotInfo(x, y);
    if (!p) return 'locked';
    if (p.owned) return 'owned';
    return p.buyable ? 'forSale' : 'grass';
  }

  function buildChunk(c) {
    const t0 = performance.now();
    const s = chunkWorld(c.cs), wx0 = c.cx * s, wy0 = c.cy * s, wx1 = wx0 + s, wy1 = wy0 + s;
    if (!c.cv) { c.cv = document.createElement('canvas'); c.cv.width = CHUNK; c.cv.height = CHUNK; }
    const g = c.cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CHUNK, CHUNK);
    g.setTransform(c.cs, 0, 0, c.cs, -wx0 * c.cs, -wy0 * c.cs);
    const lod = lodFor(c.cs / dpr);
    drawGround(g, wx0, wy0, wx1, wy1, lod, c.cs);
    if (pieces.groundOverlay) { try { pieces.groundOverlay(g, { x0: wx0, y0: wy0, x1: wx1, y1: wy1, lod, iso, scale: c.cs / dpr }); } catch (e) { warnOnce('groundOverlay', e); } }   // DESIGN: seamless grass texture
    const hid = world.hidden && world.hidden.size ? world.hidden : null;     // picked up by the move tool
    const inR = (it) => it.bx1 > wx0 && it.bx0 < wx1 && it.by1 > wy0 && it.by0 < wy1 && !(hid && (hid.has(it.r.uid) || (it.r.parent != null && hid.has(it.r.parent))));
    for (const it of flats) if (inR(it)) drawItem(g, it, lod);
    if (pieces.drawShadows) {
      const sl = []; for (const it of items) { const sh = it.sh; if (sh && sh.x1 > wx0 && sh.x0 < wx1 && sh.y1 > wy0 && sh.y0 < wy1 && !(hid && hid.has(it.r.uid))) sl.push(sh); }
      try { pieces.drawShadows(g, sl, { lod }); } catch (e) { warnOnce('drawShadows', e); }
    }
    for (const it of items) if (inR(it)) drawItem(g, it, lod);
    c.stale = false; c.epoch = staticEpoch;
    info.chunkBuilds++; info.chunkMs = +(performance.now() - t0).toFixed(1);
  }

  function drawGround(g, wx0, wy0, wx1, wy1, lod, cs) {
    // view-space tile range covering the chunk rect
    const corners = [iso.toWorld(wx0, wy0), iso.toWorld(wx1, wy0), iso.toWorld(wx1, wy1), iso.toWorld(wx0, wy1)].map(([x, y]) => iso.toView(x, y));
    let vx0 = Math.floor(Math.min(...corners.map((v) => v[0]))) - 1, vx1 = Math.ceil(Math.max(...corners.map((v) => v[0]))) + 1;
    let vy0 = Math.floor(Math.min(...corners.map((v) => v[1]))) - 1, vy1 = Math.ceil(Math.max(...corners.map((v) => v[1]))) + 1;
    const VW = cam.rot & 1 ? grid.H : grid.W, VH = cam.rot & 1 ? grid.W : grid.H;
    vx0 = Math.max(0, vx0); vy0 = Math.max(0, vy0); vx1 = Math.min(VW - 1, vx1); vy1 = Math.min(VH - 1, vy1);
    if (cs / dpr < 0.2 || !pieces.drawTile) {
      // far: one quad per plot (+ thin plot borders) – cheap even for huge maps
      const P = grid.plot;
      const seen = new Set();
      for (let vy = vy0; vy <= vy1; vy += 1) for (let vx = vx0; vx <= vx1; vx += 1) {
        const [x, y] = iso.fromView(vx + 0.5, vy + 0.5), tx = Math.floor(x), ty = Math.floor(y);
        const px = Math.floor(tx / P), py = Math.floor(ty / P), k = px + ',' + py;
        if (seen.has(k)) continue; seen.add(k);
        const kind = tileKind(tx, ty);
        const fill = pieces.plotFill ? pieces.plotFill(kind) : kind === 'owned' ? '#8fcb7e' : kind === 'forSale' ? '#b9d99a' : '#a4c98f';
        iso.rect(g, fill, px * P, py * P, Math.min(P, grid.W - px * P), Math.min(P, grid.H - py * P), 0, kind === 'forSale' ? 'rgba(255,255,255,.55)' : 'rgba(60,90,50,.25)', 1.5 / cs);
      }
      return;
    }
    for (let vy = vy0; vy <= vy1; vy++) for (let vx = vx0; vx <= vx1; vx++) {
      const [x, y] = iso.fromView(vx + 0.5, vy + 0.5), tx = Math.floor(x), ty = Math.floor(y);
      const sx = (vx - vy) * HALF_W, sy = (vx + vy + 1) * HALF_H;
      if (sx + HALF_W < wx0 || sx - HALF_W > wx1 || sy + HALF_H < wy0 || sy - HALF_H > wy1) continue;
      const kind = tileKind(tx, ty);
      const plot = grid.plotInfo(tx, ty);
      if (plot && kind === 'forSale') plot.price = landPrice(plot.px, plot.py);
      try { pieces.drawTile(g, kind, { x: tx, y: ty, iso, lod, t: 0, plot, price: plot && plot.price, variant: hashStr(tx + ':' + ty) & 3, state: game && game.state }); }
      catch (e) { warnOnce('drawTile', e); iso.tile(g, '#8fcb7e', tx, ty); }
    }
  }

  // Laden „Aufstockung“: rows on topmost straight stands without a roof (pieces.aufstock2D)
  const aufRows = () => { const sh = (game && game.state && game.state.shop) || {}; return 2 * ((sh.a_aufstock | 0) + (sh.a_aufstock2 | 0)); };
  const openTop = (r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) for (const q of world.occupied(x, y)) if ((+q.z || 0) > (r.z || 0) + 1e-3) return false; return true; };
  function drawItem(g, it, lod, extra) {
    const r = it.r;
    const fill = r.kind.seats ? world.fill(r.uid) : 0;
    const o = { x: r.x, y: r.y, z: r.z, w: r.w, h: r.h, rot: r.rot, viewRot: cam.rot, iso, t: 0, lod, state: game && game.state, piece: r.src, fill, seats: r.kind.seats,
      building: !!r.building, build: r.src ? r.src.build : 0, armDir: r.arm, reachable: r.kind.seats ? world.isReachable(r.uid) : true, variant: typeof r.uid === 'number' ? r.uid : hashStr(r.uid),
      aufRows: r.kind.seats ? aufRows() : 0, aufTop: r.kind.seats ? openTop(r) : false, ...extra };
    try { pieces.drawPiece(g, r.def || { id: r.id, drawKey: r.id }, o); }
    catch (e) { warnOnce('drawPiece:' + r.id, e); iso.box(g, r.x + 0.08, r.y + 0.08, r.w - 0.16, r.h - 0.16, r.z, Math.max(0.2, r.height), '#c9b8a6'); }
    if (fill > 0 && !(r.def && r.def.drawsCrowd)) {
      if (pieces.drawCrowd) { try { pieces.drawCrowd(g, r.def, o); } catch (e) { warnOnce('drawCrowd', e); } }
      else drawCrowd(g, r, fill, lod);
    }
  }

  function drawCrowd(g, r, fill, lod) {
    const z = r.z + (r.def && r.def.seatZ != null ? +r.def.seatZ : Math.max(0.15, r.height * 0.55));
    if (lod === 2) { g.globalAlpha = 0.25 + 0.55 * fill; iso.rect(g, '#d95a5a', r.x + 0.1, r.y + 0.1, r.w - 0.2, r.h - 0.2, z); g.globalAlpha = 1; return; }
    const seats = Math.max(1, r.kind.seats), n = Math.round(seats * fill);
    const cols = Math.max(1, Math.round(Math.sqrt(seats * r.w / r.h))), rows = Math.max(1, Math.ceil(seats / cols));
    let h = hashStr(r.uid);
    const list = [];
    for (let k = 0; k < seats; k++) {
      h = (h * 1103515245 + 12345) >>> 0; if ((h >>> 8) % 1000 >= fill * 1000 && seats - k > n - list.length) continue;
      if (list.length >= n) break;
      const cx = k % cols, cy = Math.floor(k / cols);
      list.push([r.x + (cx + 0.5) / cols * r.w, r.y + (cy + 0.5) / rows * r.h, h]);
    }
    list.sort((a, b) => { const A = iso.toView(a[0], a[1]), B = iso.toView(b[0], b[1]); return (A[0] + A[1]) - (B[0] + B[1]); });
    for (const [x, y, hh] of list) {
      const [sx, sy] = iso.toScreen(x, y, z);
      g.fillStyle = SHIRT[hh % SHIRT.length]; g.fillRect(sx - 3, sy - 9, 6, 7);
      g.fillStyle = '#f3cfaa'; g.beginPath(); g.arc(sx, sy - 11, 2.6, 0, 6.283); g.fill();
    }
  }

  // -------------------------------------------------------------- frame
  function resize() {
    const r = canvas.getBoundingClientRect();
    cssW = Math.max(1, Math.round(r.width || canvas.clientWidth || innerWidth)); cssH = Math.max(1, Math.round(r.height || canvas.clientHeight || innerHeight));
    const nd = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(cssW * nd), H = Math.round(cssH * nd);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    if (nd !== dpr) { dpr = nd; chunks.clear(); }
    cam.setViewport(cssW, cssH);
    info.dpr = dpr;
  }

  // Chunks are baked at the exact zoom·dpr once the zoom settles (crisp, no resampling); during gestures the old
  // bitmaps are scaled. Within 0.2 % the current scale is kept so float drift does not trigger re-bakes.
  // cap 10 = 2 (DPR cap) × camera ZOOM_CAP, so max zoom stays crisp
  function quantScale(z) { const s = Math.min(10, Math.max(0.0625, z * dpr)); return Math.abs(s / cacheScale - 1) < 0.002 ? cacheScale : +s.toFixed(4); }

  // window unfocused > 5 s (Dan in another app, game visible): 5 fps – the canvas keeps the last frame in between (night_ux)
  let blurAt = 0, lastFull = 0;
  addEventListener('blur', () => { blurAt = performance.now(); });
  addEventListener('focus', () => { blurAt = 0; });
  function render(tSec) {
    const t0 = performance.now();
    if (blurAt && t0 - blurAt > 5000 && t0 - lastFull < 198 && sceneVer === grid.version) return;
    lastFull = t0;
    if (sceneVer !== grid.version) rebuildScene();
    // fills changed (fans sat down / left) → dirty only those pieces' chunks
    const fd = world.agents && world.agents.takeFillDirty();
    if (fd) for (const uid of fd) { const it = byUid.get(uid); if (it) dirtyRect({ x0: it.bx0, y0: it.by0, x1: it.bx1, y1: it.by1 }); }
    if (cam.zoom !== lastZoom) { lastZoom = cam.zoom; lastZoomChange = t0; }
    targetScale = quantScale(cam.zoom);
    if (targetScale !== cacheScale && (t0 - lastZoomChange > 160 || !chunks.size)) cacheScale = targetScale;
    const cs = cacheScale, z = cam.zoom, k = z * dpr;
    // DESIGN lighting: match-clock phase; static chunks re-bake when its key flips (night windows, softer shadows)
    if (pieces.lightFrame) { try { const lk = pieces.lightFrame(game && game.state); if (lk !== lightKey) { if (lightKey !== null) invalidateAll(); lightKey = lk; } } catch (e) { warnOnce('lightFrame', e); } }
    info.zoom = +z.toFixed(3); info.lod = lodFor(z);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);

    const [ox, oy] = cam.centre();
    const toDev = (wx, wy) => [((wx - cam.cx) * z + ox) * dpr, ((wy - cam.cy) * z + oy) * dpr];
    const vis = cam.visibleRect(4);
    const s = chunkWorld(cs);
    const cx0 = Math.floor(vis.x0 / s), cx1 = Math.floor(vis.x1 / s), cy0 = Math.floor(vis.y0 / s), cy1 = Math.floor(vis.y1 / s);
    // only chunks that overlap the map's screen bbox
    const mb = mapBBox();
    let budget = chunks.size ? BUDGET_MS : 200, used = 0, drawn = 0;
    const scaleK = k / cs;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      if ((cx + 1) * s < mb.x0 || cx * s > mb.x1 || (cy + 1) * s < mb.y0 || cy * s > mb.y1) continue;
      const key = cs + ':' + cx + ',' + cy;
      let c = chunks.get(key);
      if (!c) { c = { cs, cx, cy, stale: true, cv: null }; chunks.set(key, c); }
      if (c.stale && (used < budget || !c.cv)) {
        if (used < budget) { const b0 = performance.now(); buildChunk(c); used += performance.now() - b0; }
      }
      c.used = t0;
      if (c.cv && c.epoch !== undefined) {
        const [dx, dy] = toDev(cx * s, cy * s);
        if (Math.abs(scaleK - 1) < 0.002) ctx.drawImage(c.cv, Math.round(dx), Math.round(dy));          // 1:1 → pixel-exact
        else ctx.drawImage(c.cv, Math.floor(dx), Math.floor(dy), Math.ceil(CHUNK * scaleK) + 1, Math.ceil(CHUNK * scaleK) + 1);
        drawn++;
      } else drawFallback(cx * s, cy * s, s, toDev);
    }
    evict(t0);
    info.chunks = drawn;

    // dynamic layer in world px
    ctx.setTransform(k, 0, 0, k, (ox - cam.cx * z) * dpr, (oy - cam.cy * z) * dpr);
    const lod = lodFor(z);
    // DESIGN lighting pass (dusk/night tint + floodlight pools): after the fans, before thought bubbles, build aids, selection
    // and ghost so those stay readable at night
    const lighting = () => {
      if (!pieces.drawLighting) return;
      try { pieces.drawLighting(ctx, { state: game && game.state, iso, items, k, ex: (ox - cam.cx * z) * dpr, ey: (oy - cam.cy * z) * dpr, w: canvas.width, h: canvas.height }); } catch (e) { warnOnce('drawLighting', e); }
      ctx.setTransform(k, 0, 0, k, (ox - cam.cx * z) * dpr, (oy - cam.cy * z) * dpr); ctx.globalCompositeOperation = 'source-over';
    };
    drawAgents(ctx, vis, lod, tSec, lighting);
    drawBuildAids(ctx, tSec, vis);
    drawSelection(ctx, lod);
    drawGhost(ctx, lod, tSec);

    const ms = performance.now() - t0;
    info.frameMs = +(info.frameMs * 0.9 + ms * 0.1).toFixed(2);
    fpsN++; if (t0 - fpsT > 1000) { info.fps = Math.round(fpsN * 1000 / (t0 - fpsT)); fpsN = 0; fpsT = t0; }
    info.frames++;
  }

  // draw any cached chunk of another scale covering this area (keeps the picture during zoom / before builds)
  function drawFallback(wx, wy, s, toDev) {
    for (const c of chunks.values()) {
      if (!c.cv || c.cs === cacheScale || c.epoch === undefined) continue;
      const cw = chunkWorld(c.cs), x0 = c.cx * cw, y0 = c.cy * cw;
      if (x0 + cw <= wx || x0 >= wx + s || y0 + cw <= wy || y0 >= wy + s) continue;
      const [dx, dy] = toDev(x0, y0), sz = cw * cam.zoom * dpr;
      ctx.drawImage(c.cv, dx, dy, sz, sz);
    }
  }
  function evict(now) {
    const max = 48;
    if (chunks.size <= max) return;
    const arr = [...chunks.entries()].sort((a, b) => (a[1].used || 0) - (b[1].used || 0));
    for (let i = 0; i < arr.length - max; i++) chunks.delete(arr[i][0]);
  }
  let mbCache = null, mbKey = '';
  function mapBBox() {
    const key = cam.rot + ':' + grid.W + ':' + grid.H;
    if (key === mbKey) return mbCache;
    const pts = [iso.toScreen(0, 0), iso.toScreen(grid.W, 0), iso.toScreen(grid.W, grid.H), iso.toScreen(0, grid.H)];
    mbCache = { x0: Math.min(...pts.map((p) => p[0])) - 40, x1: Math.max(...pts.map((p) => p[0])) + 40, y0: Math.min(...pts.map((p) => p[1])) - 16 * Z_H, y1: Math.max(...pts.map((p) => p[1])) + 40 };
    mbKey = key; return mbCache;
  }

  function drawSelection(g, lod) {
    const uid = world.selected; if (!uid) return;
    const it = byUid.get(uid); if (!it) return;
    const r = it.r;
    g.save(); g.lineWidth = 2.5 / cam.zoom; g.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
    iso.rect(g, 'rgba(255,255,255,.18)', r.x, r.y, r.w, r.h, r.z, '#ffffff', 2.5 / cam.zoom);
    g.setLineDash([]);
    if (r.kind.seats && !world.isReachable(uid)) iso.rect(g, 'rgba(230,70,70,.25)', r.x, r.y, r.w, r.h, r.z + r.height);
    g.restore();
  }

  // -------------------------------------------------------------- build aids: valid spots, owned border, guide marker, flash
  // Spots + border are batched into cached Path2Ds (rebuilt only when the spot set / land / view rotation changes),
  // so a frame costs two fills + one stroke regardless of how many tiles are valid.
  let spotPath = null, spotPathKey = '', borderPath = null, borderKey = '';
  const tilePath = (p, x, y, inset) => {
    const a = iso.toScreen(x + inset, y + inset), b = iso.toScreen(x + 1 - inset, y + inset), c = iso.toScreen(x + 1 - inset, y + 1 - inset), d = iso.toScreen(x + inset, y + 1 - inset);
    p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); p.lineTo(c[0], c[1]); p.lineTo(d[0], d[1]); p.closePath();
  };
  function ownedBorder() {
    const key = grid.version + ':' + cam.rot + ':' + grid.owned.size;
    if (key === borderKey) return borderPath;
    const P = grid.plot, p = new Path2D(), own = (px, py) => grid.owned.has(px + ',' + py);
    const seg = (x0, y0, x1, y1) => { const a = iso.toScreen(x0, y0), b = iso.toScreen(x1, y1); p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); };
    for (const k of grid.owned) {
      const [px, py] = k.split(',').map(Number), x0 = px * P, y0 = py * P, x1 = Math.min(grid.W, x0 + P), y1 = Math.min(grid.H, y0 + P);
      if (!own(px, py - 1)) seg(x0, y0, x1, y0);
      if (!own(px + 1, py)) seg(x1, y0, x1, y1);
      if (!own(px, py + 1)) seg(x0, y1, x1, y1);
      if (!own(px - 1, py)) seg(x0, y0, x0, y1);
    }
    borderPath = p; borderKey = key; return p;
  }
  // G (js/engine/keys.js): tile raster over owned land, with or without a tool
  let gridPath = null, gridKey = '';
  function drawGrid(g) {
    const key = cam.rot + ':' + grid.W + ':' + grid.H + ':' + [...grid.owned].join(';');
    if (key !== gridKey) {
      const P = grid.plot, p = new Path2D();
      const seg = (x0, y0, x1, y1) => { const a = iso.toScreen(x0, y0), b = iso.toScreen(x1, y1); p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); };
      for (const k of grid.owned) {
        const [px, py] = k.split(',').map(Number), x0 = px * P, y0 = py * P, x1 = Math.min(grid.W, x0 + P), y1 = Math.min(grid.H, y0 + P);
        for (let x = x0; x <= x1; x++) seg(x, y0, x, y1);
        for (let y = y0; y <= y1; y++) seg(x0, y, x1, y);
      }
      gridPath = p; gridKey = key;
    }
    g.save(); g.strokeStyle = 'rgba(255,255,255,.38)'; g.lineWidth = 1 / cam.zoom; g.stroke(gridPath); g.restore();
  }
  function drawBuildAids(g, t, vis) {
    if (world.showGrid && cam.zoom > 0.25) drawGrid(g);
    const tool = world.tool; if (!tool || !world.spots) return;
    const z = cam.zoom, mm = world.motionMode ? world.motionMode() : 'full', anim = mm === 'full';
    // owned land: a clear white border (with a soft dark under-stroke for contrast on pale grass)
    if (tool !== 'bulldoze') {
      const bp = ownedBorder();
      g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
      g.strokeStyle = 'rgba(40,80,40,.28)'; g.lineWidth = 5 / z; g.stroke(bp);
      g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 2.2 / z; g.stroke(bp);
      g.restore();
    }
    const sp = world.spots(); if (!sp) return;
    const key = sp.key + ':' + sp.version + ':' + cam.rot;
    if (key !== spotPathKey) { const p = new Path2D(); for (const [x, y] of sp.tiles) tilePath(p, x, y, 0.07); spotPath = p; spotPathKey = key; }
    const pulse = anim ? 0.5 + 0.5 * Math.sin(t * 3.2) : 0.5;
    if (sp.count) {
      g.save();
      g.fillStyle = sp.poor ? 'rgba(240,190,80,.26)' : `rgba(110,225,140,${0.26 + 0.1 * pulse})`;
      g.fill(spotPath);
      g.strokeStyle = sp.poor ? 'rgba(200,140,40,.55)' : 'rgba(40,170,90,.7)'; g.lineWidth = 1.4 / z; g.stroke(spotPath);
      g.restore();
    }
    // flash: nearest valid tiles after an invalid tap
    const fl = world.flash;
    if (fl) {
      const k = (performance.now() - fl.t0) / fl.dur, a = anim ? (1 - k) * (0.55 + 0.45 * Math.sin(k * Math.PI * 6)) : 1 - k * 0.6;
      const p = new Path2D(); for (const [x, y] of fl.tiles) tilePath(p, x, y, 0.02);
      g.save(); g.globalAlpha = Math.max(0, a);
      g.fillStyle = 'rgba(120,255,160,.6)'; g.fill(p); g.strokeStyle = '#ffffff'; g.lineWidth = 2.5 / z; g.stroke(p);
      g.restore();
    }
    // guide marker: pulsing ring + bobbing arrow on the best tile (first steps)
    if (sp.guide && sp.best && !sp.poor) {
      const [bx, by] = sp.best, [cx, cy] = iso.toScreen(bx + 0.5, by + 0.5);
      if (cx > vis.x0 - 60 && cx < vis.x1 + 60 && cy > vis.y0 - 80 && cy < vis.y1 + 40) {
        const s = 1 / Math.max(0.55, Math.min(1.4, z));      // keep a readable on-screen size
        g.save();
        const ring = anim ? (t * 0.9) % 1 : 0.35;
        g.globalAlpha = anim ? 1 - ring : 0.8;
        g.strokeStyle = '#ffffff'; g.lineWidth = 3 / z;
        g.beginPath(); g.ellipse(cx, cy, HALF_W * (0.55 + 0.6 * ring), HALF_H * (0.55 + 0.6 * ring), 0, 0, 6.2832); g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(60,200,110,.55)'; g.beginPath(); tilePath(g, bx, by, 0.04); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = 2.5 / z; g.stroke();
        const bob = anim ? Math.abs(Math.sin(t * 3.4)) * 9 : 4;
        g.translate(cx, cy - (26 + bob) * s); g.scale(s, s);
        g.beginPath(); g.moveTo(-11, -20); g.lineTo(11, -20); g.lineTo(11, -6); g.lineTo(19, -6); g.lineTo(0, 12); g.lineTo(-19, -6); g.lineTo(-11, -6); g.closePath();
        g.fillStyle = '#ff6b4a'; g.strokeStyle = '#ffffff'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.stroke(); g.fill();
        g.restore();
      }
    }
  }

  function drawGhost(g, lod, t) {
    const gh = world.ghost; if (!gh) return;
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    if (gh.tool === 'bulldoze') {
      // marked area: rectangle ('all') or the path line ('paths'); a pending touch selection pulses until confirmed
      const k = gh.pending ? 0.75 + 0.25 * pulse : 1, lw = (gh.pending ? 2.6 : 2) / cam.zoom;
      if (gh.rect) { const [x0, y0, x1, y1] = gh.rect; iso.rect(g, `rgba(240,80,60,${0.2 * k})`, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, '#f0503c', lw); }
      else if (gh.tiles && gh.tiles.length) for (const [x, y] of gh.tiles) iso.rect(g, `rgba(240,80,60,${0.2 * k})`, x, y, 1, 1, 0, '#f0503c', lw * 0.7);
      const top = `rgba(240,80,60,${0.42 * k})`, left = `rgba(240,80,60,${0.34 * k})`, right = `rgba(200,50,40,${0.36 * k})`;
      for (const uid of gh.victims) { const it = byUid.get(uid); if (it) { const r = it.r; iso.box(g, r.x, r.y, r.w, r.h, r.z, Math.max(0.06, r.height), { top, left, right }); } }
      return;
    }
    if (gh.tool === 'move') { drawMoveGhost(g, gh, lod, t, pulse); return; }
    if (gh.tool === 'land') {
      const p = gh.plot; if (!p) return;
      iso.rect(g, gh.ok ? `rgba(90,200,120,${0.18 + 0.12 * pulse})` : 'rgba(240,80,60,.2)', p.x0, p.y0, p.size, p.size, 0, gh.ok ? '#3fbf6a' : '#f0503c', 3 / cam.zoom);
      return;
    }
    for (const c of gh.cells) {
      const ok = c.ok && gh.reason !== 'Zu wenig Geld';
      const w = c.w || 1, h = c.h || 1;
      const cd = (c.id && c.id !== gh.id && world.defOf && world.defOf(c.id)) || gh.def;   // mixed stand-module runs
      if (pieces.drawGhost && grid.inBounds(c.x, c.y)) {
        try { pieces.drawGhost(g, cd, { x: c.x, y: c.y, z: c.z || 0, w, h, rot: c.rot ?? gh.rot, viewRot: cam.rot, iso, t, lod, valid: ok, state: game && game.state }); continue; }
        catch (e) { warnOnce('drawGhost', e); }
      }
      iso.rect(g, ok ? 'rgba(80,210,120,.32)' : 'rgba(240,80,60,.32)', c.x, c.y, w, h, c.z || 0, ok ? '#2fae5d' : '#e0453a', 2 / cam.zoom);
      if (!grid.inBounds(c.x, c.y)) continue;
      g.globalAlpha = ok ? 0.78 : 0.5;
      try { pieces.drawPiece(g, cd, { x: c.x, y: c.y, z: c.z || 0, w, h, rot: c.rot ?? gh.rot, viewRot: cam.rot, iso, t, lod, state: game && game.state, ghost: true, valid: ok, fill: 0 }); }
      catch (e) { warnOnce('ghost', e); }
      g.globalAlpha = 1;
    }
  }

  // move tool: hover outline, marquee, or the held block (origin outline + ground shadow + lifted green/red art)
  function drawMoveGhost(g, gh, lod, t, pulse) {
    const lw = 2.2 / cam.zoom;
    if (gh.hover) { const r = gh.hover; g.save(); g.setLineDash([6 / cam.zoom, 4 / cam.zoom]); iso.rect(g, 'rgba(90,170,255,.16)', r.x, r.y, r.w, r.h, r.z, '#3d8bfd', lw); g.restore(); return; }
    if (gh.marquee) {
      if (gh.rect) { const [x0, y0, x1, y1] = gh.rect; iso.rect(g, 'rgba(61,139,253,.14)', x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, '#3d8bfd', lw); }
      for (const uid of gh.victims) { const it = byUid.get(uid); if (it) { const r = it.r; iso.box(g, r.x, r.y, r.w, r.h, r.z, Math.max(0.06, r.height), { top: 'rgba(61,139,253,.38)', left: 'rgba(61,139,253,.3)', right: 'rgba(40,100,220,.32)' }); } }
      return;
    }
    // where it came from (Esc / X puts it back there)
    if (gh.origin && !gh.same) { g.save(); g.setLineDash([5 / cam.zoom, 4 / cam.zoom]); for (const r of gh.origin) if (r && r.z === 0) iso.rect(g, 'rgba(255,255,255,.12)', r.x, r.y, r.w, r.h, 0, 'rgba(255,255,255,.85)', 1.6 / cam.zoom); g.restore(); }
    const mm = world.motionMode ? world.motionMode() : 'full';
    const lift = gh.lifted ? (mm === 'full' ? 0.32 + 0.06 * Math.sin(t * 4) : 0.3) : 0;
    const ok = gh.ok;
    // ground footprint + shadow
    for (const c of gh.cells) if (c.z0 === 0 || c === gh.cells[0]) iso.rect(g, ok ? `rgba(80,210,120,${0.22 + 0.1 * pulse})` : 'rgba(240,80,60,.3)', c.x, c.y, c.w, c.h, 0, ok ? '#2fae5d' : '#e0453a', 2 / cam.zoom);
    for (const c of gh.cells) {
      if (!grid.inBounds(c.x, c.y)) continue;
      const z = (c.z || 0) + lift;
      g.globalAlpha = ok ? 0.88 : 0.6;
      try {
        if (pieces.drawGhost) pieces.drawGhost(g, c.def, { x: c.x, y: c.y, z, w: c.w, h: c.h, rot: c.rot, viewRot: cam.rot, iso, t, lod, valid: ok, state: game && game.state, piece: c.rec && c.rec.src, moving: true });
        else pieces.drawPiece(g, c.def, { x: c.x, y: c.y, z, w: c.w, h: c.h, rot: c.rot, viewRot: cam.rot, iso, t, lod, state: game && game.state, piece: c.rec && c.rec.src, ghost: true, valid: ok, fill: world.fill ? world.fill(c.uid) : 0, seats: c.rec && c.rec.kind.seats });
      } catch (e) { warnOnce('moveGhost', e); iso.box(g, c.x + 0.08, c.y + 0.08, c.w - 0.16, c.h - 0.16, z, Math.max(0.2, c.rec ? c.rec.height : 1), ok ? '#9bd8a8' : '#e8a49c'); }
      g.globalAlpha = 1;
      if (!ok) iso.box(g, c.x, c.y, c.w, c.h, z, Math.max(0.06, c.rec ? c.rec.height : 1), { top: 'rgba(240,80,60,.22)', left: 'rgba(240,80,60,.16)', right: 'rgba(200,50,40,.18)' });
    }
  }

  function drawAgents(g, vis, lod, tSec, afterFans) {
    const ag = world.agents; if (!ag) { info.visibleAgents = 0; if (afterFans) afterFans(); return; }
    const list = ag.agents;
    const alpha = Math.min(1, (performance.now() - lastTick) / 100);
    const out = [];
    for (const a of list) {
      if (a.mode === 'seat') continue;
      const x = a.px + (a.x - a.px) * alpha, y = a.py + (a.y - a.py) * alpha;
      const v = iso.toView(x, y);
      const sx = (v[0] - v[1]) * HALF_W, sy = (v[0] + v[1]) * HALF_H;
      if (sx < vis.x0 - 20 || sx > vis.x1 + 20 || sy < vis.y0 - 10 || sy > vis.y1 + 40) continue;
      if (occluded(v[0], v[1])) continue;
      out.push([v[0] + v[1], sx, sy, a, x, y]);
    }
    info.visibleAgents = out.length;
    out.sort((p, q) => p[0] - q[0]);
    const dots = lod === 2 || out.length > 900 || !pieces.drawFan;
    if (dots) {
      const sz = lod === 2 ? 3.2 / Math.max(cam.zoom, 0.2) * 0.5 + 2 : 5;
      for (const [, sx, sy, a] of out) { g.fillStyle = SHIRT[a.shirt % SHIRT.length]; g.fillRect(sx - sz / 2, sy - sz * 1.6, sz, sz * 1.6); if (lod < 2) { g.fillStyle = '#f3cfaa'; g.fillRect(sx - sz / 2 + 1, sy - sz * 2.4, sz - 2, sz * 0.8); } }
    } else {
      for (const [, sx, sy, a, x, y] of out) {
        const fan = { x, y, z: 0, dir: a.dir, mode: a.mode, shirt: a.shirt, mood: a.mood, step: a.step, weight: a.weight, id: a.id };
        try { pieces.drawFan(g, fan, { iso, lod, t: tSec, sx, sy }); } catch (e) { warnOnce('drawFan', e); g.fillStyle = SHIRT[a.shirt % 8]; g.fillRect(sx - 3, sy - 10, 6, 10); }
      }
    }
    if (afterFans) afterFans();
    // thought bubbles (max a few, near zoom only)
    if (lod < 2) {
      let n = 0;
      for (const [, sx, sy, a] of out) {
        if (!a.thought || n > 6) continue; n++;
        thoughtAt(g, a.thought, sx, sy - 22, a.mood);
      }
      // seated fans with a thought: show above their seat
      for (const a of list) {
        if (a.mode !== 'seat' || !a.thought || n > 8) continue; n++;
        const [sx, sy] = iso.toScreen(a.x, a.y, a.seat ? a.seat[2] : 0);
        if (sx < vis.x0 || sx > vis.x1 || sy < vis.y0 || sy > vis.y1) continue;
        thoughtAt(g, a.thought, sx, sy - 18, a.mood);
      }
    }
  }

  // A fan (≈16 px tall) standing at view (vx,vy) is hidden when a piece k diagonal steps nearer the camera is at least
  // k·TILE_H/Z_H tall (its front face then covers the whole figure). Checks the diagonal and both half-diagonal neighbours.
  const KZ = TILE_H / Z_H;
  function hAtView(vx, vy) { const [x, y] = iso.fromView(vx, vy); const tx = Math.floor(x), ty = Math.floor(y); return tx < 0 || ty < 0 || tx >= grid.W || ty >= grid.H ? 0 : heights[ty * grid.W + tx]; }
  function occluded(vx, vy) {
    const bx = Math.floor(vx) + 0.5, by = Math.floor(vy) + 0.5;
    const kmax = Math.min(24, Math.ceil(maxH / KZ));
    for (let k = 1; k <= kmax; k++) {
      const need = k * KZ;
      if (hAtView(bx + k, by + k) >= need) return true;
      if (hAtView(bx + k, by + k - 1) >= need && hAtView(bx + k - 1, by + k) >= need) return true;
    }
    return false;
  }

  // thought bubbles keep a readable on-screen size regardless of zoom
  function thoughtAt(g, text, x, y, mood) {
    if (pieces.drawThought) {
      const sc = 1 / Math.max(0.6, cam.zoom);
      try { g.save(); g.translate(x, y); g.scale(sc, sc); pieces.drawThought(g, 0, 0, { text, mood }); g.restore(); return; }
      catch (e) { g.restore(); warnOnce('drawThought', e); }
    }
    bubble(g, text, x, y, mood);
  }
  function bubble(g, text, x, y, mood) {
    const s = 1 / Math.max(0.6, cam.zoom);
    g.save(); g.translate(x, y); g.scale(s, s);
    g.font = '600 11px "Avenir Next", system-ui, sans-serif';
    const w = Math.min(180, g.measureText(text).width) + 14, h = 20;
    g.fillStyle = 'rgba(255,255,255,.95)'; g.strokeStyle = mood < 0.45 ? '#e0453a' : 'rgba(40,50,60,.25)'; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect ? g.roundRect(-w / 2, -h, w, h, 9) : g.rect(-w / 2, -h, w, h); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-4, 0); g.lineTo(0, 6); g.lineTo(4, 0); g.fill();
    g.fillStyle = '#28323c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, -h / 2 + 0.5, 176);
    g.restore();
  }

  const warned = new Set();
  function warnOnce(k, e) { if (warned.has(k)) return; warned.add(k); console.warn('[render]', k, e && e.message); }

  return {
    resize, render, info,
    invalidate: () => invalidateAll(true),
    setPieces(p) { pieces = p; invalidateAll(true); },
    get canvas() { return canvas; },
  };
}
