// Interaction overlays in 3D (CORE3D): everything the 2D renderer draws for building/interaction, from the same world state:
// placement ghost (builder geometry, translucent green/red + faint x-ray through stands) incl. drag rows / mixed module runs,
// valid-spot tint (+ pulse), invalid-tap flash, guide ring + arrow, owned-land border (tool active), for-sale dashed plot
// borders + land price signs, land-tool plot, selection (dashed outline, red top when unreachable), area bulldoze (rect / path
// tiles + red victims), move tool (hover, marquee + victims, held block: lifted ghost, footprint, dashed original outline),
// gap 🧩 strips for stand tools, and the G tile raster. Lines are screen-space ribbons with a constant CSS px width.
import * as THREE from './three.js';
import { T, ZU, ROT_Y } from './scale.js';
import { builderFor, genericBuilder } from './registry.js';
import { normalize } from './chunks.js';

const LIFT = 0.06;       // metres above a surface, against z-fighting (overlays mostly draw without depth test anyway)
const RO = 900;          // renderOrder base (after the scene)

// ------------------------------------------------------------------ ribbons (screen-space width lines, optional dashes)
const RIB_V = `
attribute vec3 aOther; attribute float aSide; attribute float aDist;
uniform vec2 uRes; uniform float uWidth;
varying float vDist;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vec2 sa = a.xy / a.w * uRes * 0.5, sb = b.xy / b.w * uRes * 0.5;
  vec2 d = sb - sa; float l = length(d); d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  a.xy += (n * aSide - d) * uWidth * 0.5 / (uRes * 0.5) * a.w;
  vDist = aDist; gl_Position = a;
}`;
const RIB_F = `
uniform vec3 uColor; uniform float uOpacity; uniform float uDash; uniform float uGap; uniform float uPxPerM;
varying float vDist;
void main() {
  if (uDash > 0.0 && mod(vDist * uPxPerM, uDash + uGap) > uDash) discard;
  gl_FragColor = vec4(uColor, uOpacity);
  #include <colorspace_fragment>
}`;

export function createOverlays({ scene, world, game, chunks, getCtx, theme, warn }) {
  const grid = world.grid, cam = world.camera;
  const root = new THREE.Group(); root.name = 'overlays'; scene.add(root);
  const shared = { uRes: { value: new THREE.Vector2(1, 1) }, uPxPerM: { value: 1 } };
  let dpr = 1;
  const ribMat = (color, px, opacity = 1, dash = 0, gap = 0) => {
    const m = new THREE.ShaderMaterial({ vertexShader: RIB_V, fragmentShader: RIB_F, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uRes: shared.uRes, uPxPerM: shared.uPxPerM, uWidth: { value: px }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uDash: { value: dash }, uGap: { value: gap } } });
    m.userData.px = px; m.userData.dash = dash; m.userData.gap = gap; return m;
  };
  /** segments [[x0,y0,z0, x1,y1,z1]] in metres → ribbon geometry (dash distance continues along each segment) */
  function ribbonGeom(segs) {
    const n = segs.length, pos = new Float32Array(n * 12), oth = new Float32Array(n * 12), side = new Float32Array(n * 4), dist = new Float32Array(n * 4), idx = [];
    for (let i = 0; i < n; i++) {
      const [ax, ay, az, bx, by, bz] = segs[i], len = Math.hypot(bx - ax, by - ay, bz - az), o = i * 12, v = i * 4;
      pos.set([ax, ay, az, ax, ay, az, bx, by, bz, bx, by, bz], o); oth.set([bx, by, bz, bx, by, bz, ax, ay, az, ax, ay, az], o);
      side.set([1, -1, -1, 1], v); dist.set([0, 0, len, len], v);
      idx.push(v, v + 1, v + 3, v, v + 3, v + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aOther', new THREE.BufferAttribute(oth, 3));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1)); g.setAttribute('aDist', new THREE.BufferAttribute(dist, 1));
    g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    return g;
  }
  const rectSegs = (x, y, w, h, Y, out = []) => { const X0 = x * T, Z0 = y * T, X1 = (x + w) * T, Z1 = (y + h) * T; out.push([X0, Y, Z0, X1, Y, Z0], [X1, Y, Z0, X1, Y, Z1], [X1, Y, Z1, X0, Y, Z1], [X0, Y, Z1, X0, Y, Z0]); return out; };
  /** rects [[x,y,w,h,Y]] (tiles, metres for Y) → one flat quad geometry */
  function quadGeom(rects, inset = 0) {
    const pos = new Float32Array(rects.length * 18);
    rects.forEach(([x, y, w, h, Y], i) => {
      const X0 = (x + inset) * T, Z0 = (y + inset) * T, X1 = (x + w - inset) * T, Z1 = (y + h - inset) * T;
      pos.set([X0, Y, Z0, X0, Y, Z1, X1, Y, Z1, X0, Y, Z0, X1, Y, Z1, X1, Y, Z0], i * 18);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeBoundingSphere(); return g;
  }
  const fillMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const boxMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  // layers: each {group, key}; rebuilt when its key changes, materials animated per frame
  const layers = {};
  function layer(name, order) { if (!layers[name]) { const g = new THREE.Group(); g.name = 'ov:' + name; g.renderOrder = RO + order; root.add(g); layers[name] = { group: g, key: null, order, anim: null }; } return layers[name]; }
  function clear(L) { for (const o of [...L.group.children]) { L.group.remove(o); if (o.geometry && !o.userData.keepGeom) o.geometry.dispose(); if (o.material && !o.userData.keepMat) { if (o.material.map && !o.userData.keepMap) o.material.map.dispose(); o.material.dispose(); } } L.anim = null; }
  function addTo(L, obj, order = 0) { obj.renderOrder = RO + L.order * 10 + order; obj.frustumCulled = false; L.group.add(obj); return obj; }
  const ribbon = (L, segs, color, px, opacity, dash, gap, order) => segs.length ? addTo(L, new THREE.Mesh(ribbonGeom(segs), ribMat(color, px, opacity, dash, gap)), order) : null;
  const quads = (L, rects, color, opacity, order, inset) => rects.length ? addTo(L, new THREE.Mesh(quadGeom(rects, inset), fillMat(color, opacity)), order) : null;

  // ------------------------------------------------------------------ text sprites (price signs, 🧩, arrow)
  const spriteCache = new Map();
  function labelTex(text, o = {}) {
    const k = text + '|' + (o.kind || 'sign'); if (spriteCache.has(k)) return spriteCache.get(k);
    const s = 2, c = document.createElement('canvas'), g = c.getContext('2d');
    const font = `800 ${12 * s}px ui-rounded, "SF Pro Rounded", "Avenir Next", system-ui, sans-serif`;
    g.font = font; const tw = Math.ceil(g.measureText(text).width) + 16 * s, hgt = (o.kind === 'icon' ? 30 : 48) * s;
    c.width = tw; c.height = hgt; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (o.kind === 'icon') { g.font = `${22 * s}px system-ui, sans-serif`; g.fillText(text, tw / 2, hgt / 2); }
    else {
      g.fillStyle = '#6b4a2e'; g.fillRect(tw / 2 - 1.5 * s, 22 * s, 3 * s, hgt - 22 * s);           // post
      g.fillStyle = '#ffffff'; g.shadowColor = 'rgba(40,60,90,.25)'; g.shadowBlur = 6 * s; g.shadowOffsetY = 2 * s;
      const r = 7 * s, x = 1, y = 1, w = tw - 2, h = 20 * s; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill();
      g.shadowColor = 'transparent'; g.fillStyle = '#2f3552'; g.fillText(text, tw / 2, y + h / 2 + 0.5);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    const v = { tex: t, w: tw / s, h: hgt / s }; spriteCache.set(k, v); if (spriteCache.size > 300) { const [k0, v0] = spriteCache.entries().next().value; v0.tex.dispose(); spriteCache.delete(k0); } return v;
  }
  /** sprite of constant CSS px size, anchored at its bottom centre at world metres (X,Y,Z) */
  function label(L, text, X, Y, Z, o = {}) {
    const lt = labelTex(text, o);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: lt.tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, sizeAttenuation: true }));
    sp.center.set(0.5, 0); sp.position.set(X, Y, Z); sp.userData.px = [lt.w * (o.scale || 1), lt.h * (o.scale || 1)]; sp.userData.keepMap = true;
    return addTo(L, sp, 5);
  }

  // ------------------------------------------------------------------ ghost geometry from the piece builders
  const ghostGeo = new Map();
  function ghostGeometry(def) {
    const k = def.id; if (ghostGeo.has(k)) return ghostGeo.get(k);
    let g = null;
    try {
      const fp = def.footprint || [1, 1];
      const rec = { uid: 'ghost:' + def.id, id: def.id, x: 0, y: 0, w: fp[0], h: fp[1], rot: 0, z: 0, height: +def.height || 0, def, kind: { seats: def.seats || 0 }, building: false, src: null };
      const ctx = { ...getCtx(), rec, variant: 0, neighbors: () => [], seatSink: () => {} };
      let out; try { out = (builderFor(def) || genericBuilder)(def, rec, ctx); } catch (e) { warn('ghost:' + def.id, e); out = genericBuilder(def, rec, ctx); }
      const n = out && out.geos && out.matrix ? { meshes: Object.values(out.geos).map((geometry) => ({ geometry, matrix: null })) } : normalize(out), list = [];
      for (const m of n.meshes) {
        let gg = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        if (m.matrix) gg.applyMatrix4(m.matrix);
        for (const a of Object.keys(gg.attributes)) if (a !== 'position' && a !== 'normal') gg.deleteAttribute(a);
        if (!gg.attributes.normal) gg.computeVertexNormals();
        gg.morphAttributes = {}; list.push(gg);
      }
      if (list.length) { g = list.length === 1 ? list[0] : THREE.mergeGeometries(list, false); if (g !== list[0]) for (const q of list) q.dispose(); }
    } catch (e) { warn('ghostGeometry', e); }
    if (!g) { const fp = def.footprint || [1, 1]; g = new THREE.BoxGeometry(fp[0] * T * 0.9, Math.max(0.3, (+def.height || 1) * ZU), fp[1] * T * 0.9); g.translate(0, Math.max(0.3, (+def.height || 1) * ZU) / 2, 0); }
    g.computeBoundingSphere(); ghostGeo.set(k, g); return g;
  }
  const GM = {
    ok: new THREE.MeshStandardMaterial({ color: '#59d983', emissive: '#1f7a3e', emissiveIntensity: 0.35, transparent: true, opacity: 0.62, depthWrite: false, roughness: 0.7 }),
    bad: new THREE.MeshStandardMaterial({ color: '#f0645a', emissive: '#8a1f18', emissiveIntensity: 0.35, transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.7 }),
    okX: new THREE.MeshBasicMaterial({ color: '#59d983', transparent: true, opacity: 0.16, depthTest: false, depthWrite: false, toneMapped: false }),
    badX: new THREE.MeshBasicMaterial({ color: '#f0645a', transparent: true, opacity: 0.16, depthTest: false, depthWrite: false, toneMapped: false }),
  };
  const _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
  function ghostPiece(L, def, x, y, w, h, rot, z, ok) {
    const geo = ghostGeometry(def);
    for (const xray of [false, true]) {
      const m = new THREE.Mesh(geo, xray ? (ok ? GM.okX : GM.badX) : (ok ? GM.ok : GM.bad));
      m.position.set((x + w / 2) * T, z * ZU + 0.02, (y + h / 2) * T); m.quaternion.copy(_q.setFromAxisAngle(_Y, ROT_Y[rot & 3]));
      m.userData.keepGeom = true; m.userData.keepMat = true; m.userData.lift = z * ZU + 0.02;
      addTo(L, m, xray ? -1 : 2);
      if (xray) m.renderOrder = RO - 1; else m.renderOrder = 10;      // the solid ghost sorts with the scene (depth-tested)
    }
  }
  function victimBoxes(L, uids, color, opacity) {
    const geo = new THREE.BoxGeometry(1, 1, 1), mat = boxMat(color, opacity);
    let first = true;
    for (const uid of uids) {
      const r = grid.pieces.get(uid); if (!r) continue;
      const b = chunks.boxOf(uid);
      const m = new THREE.Mesh(geo, mat);
      if (b) { b.getCenter(m.position); b.getSize(m.scale); m.scale.addScalar(0.3); }
      else { m.position.set((r.x + r.w / 2) * T, (r.z + Math.max(0.06, r.height) / 2) * ZU, (r.y + r.h / 2) * T); m.scale.set(r.w * T + 0.3, Math.max(0.06, r.height) * ZU + 0.3, r.h * T + 0.3); }
      if (!first) { m.userData.keepGeom = true; m.userData.keepMat = true; } first = false;
      addTo(L, m, 1); m.renderOrder = RO + 1;
    }
  }

  // ------------------------------------------------------------------ land price (same lookup as the 2D renderer)
  function landPrice(px, py) {
    const Lg = world.logic; try { const f = Lg && ((Lg.select && (Lg.select.landPrice || Lg.select.landCost)) || (Lg.rules && Lg.rules.landCost)); if (typeof f === 'function') return f(game.state, px, py, world); } catch {}
    return null;
  }
  const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' Mio.' : Math.round(n).toLocaleString('de-DE'));
  const ownedKey = () => [...grid.owned].sort().join(';');

  // ------------------------------------------------------------------ per-frame
  let ghostVer = 0, selVer = 0;
  world.onChange((ev) => { if (ev.type === 'ghost') ghostVer++; else if (ev.type === 'select') selVer++; });
  const tm = theme && theme.ghost || {};
  const isSeatTool = (tool) => { if (!tool || tool === 'bulldoze' || tool === 'land' || tool === 'move') return false; const d = world.defOf && world.defOf(world.toolId || tool); return !!(d && (d.seats > 0)); };

  function update(tSec, now = performance.now()) {
    let changed = false, animating = false;
    const z = cam.zoom, mm = world.motionMode ? world.motionMode() : 'full', anim = mm === 'full';
    const pulse = anim ? 0.5 + 0.5 * Math.sin(tSec * 3.2) : 0.5, pulse6 = anim ? 0.5 + 0.5 * Math.sin(tSec * 6) : 0.5;
    const tool = world.tool, own = ownedKey(), gv = grid.version;

    // G raster over owned land
    { const L = layer('grid', 0), key = world.showGrid && z > 0.25 ? 'g:' + own + ':' + grid.W : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (key) { const segs = [], P = grid.plot, Y = LIFT; for (const k of grid.owned) { const [px, py] = k.split(',').map(Number), x0 = px * P, y0 = py * P, x1 = Math.min(grid.W, x0 + P), y1 = Math.min(grid.H, y0 + P); for (let x = x0; x <= x1; x++) segs.push([x * T, Y, y0 * T, x * T, Y, y1 * T]); for (let y = y0; y <= y1; y++) segs.push([x0 * T, Y, y * T, x1 * T, Y, y * T]); } ribbon(L, segs, '#ffffff', 1, 0.38, 0, 0, 0); } } }

    // for-sale plot borders (dashed) + price signs (like drawTile 'forSale', near/mid zoom only)
    { const L = layer('land', 1), key = z >= 0.42 ? 'l:' + own + ':' + gv + ':' + ((game.state && game.state.tier) | 0) : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (key) {
          const P = grid.plot, nx = Math.ceil(grid.W / P), ny = Math.ceil(grid.H / P), segs = [];
          for (let py = 0; py < ny; py++) for (let px = 0; px < nx; px++) {
            const info = grid.plotInfo(px * P, py * P); if (!info || info.owned || !info.buyable) continue;
            rectSegs(px * P, py * P, Math.min(P, grid.W - px * P), Math.min(P, grid.H - py * P), LIFT, segs);
            const price = landPrice(px, py);
            label(L, price != null ? '🪙 ' + (typeof price === 'number' ? fmtN(price) : price) : 'Land kaufen', (px * P + P / 2) * T, 0, (py * P + P / 2) * T);
          }
          ribbon(L, segs, '#ffffff', 1.4, 0.8, 5, 4, 0);
        } } }

    // owned border when a tool is active (not bulldoze)
    { const L = layer('border', 2), key = tool && tool !== 'bulldoze' ? 'b:' + own : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (key) { const P = grid.plot, segs = [], has = (px, py) => grid.owned.has(px + ',' + py), Y = LIFT;
          for (const k of grid.owned) { const [px, py] = k.split(',').map(Number), x0 = px * P * T, y0 = py * P * T, x1 = Math.min(grid.W, px * P + P) * T, y1 = Math.min(grid.H, py * P + P) * T;
            if (!has(px, py - 1)) segs.push([x0, Y, y0, x1, Y, y0]); if (!has(px + 1, py)) segs.push([x1, Y, y0, x1, Y, y1]); if (!has(px, py + 1)) segs.push([x0, Y, y1, x1, Y, y1]); if (!has(px - 1, py)) segs.push([x0, Y, y0, x0, Y, y1]); }
          ribbon(L, segs, '#284f28', 5, 0.28, 0, 0, 0); ribbon(L, segs, '#ffffff', 2.2, 0.92, 0, 0, 1); } } }

    // valid spots + guide marker + flash
    { const L = layer('spots', 3), sp = tool && world.spots ? world.spots() : null;
      const key = sp && sp.count ? 's:' + sp.key + ':' + sp.version + ':' + (sp.poor ? 1 : 0) : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (key) { const rects = sp.tiles.map(([x, y]) => [x, y, 1, 1, LIFT]), segs = []; for (const [x, y] of sp.tiles) rectSegs(x + 0.07, y + 0.07, 0.86, 0.86, LIFT, segs);
          const f = quads(L, rects, sp.poor ? '#f0be50' : '#6ee18c', 0.26, 0, 0.07); ribbon(L, segs, sp.poor ? '#c88c28' : '#28aa5a', 1.4, sp.poor ? 0.55 : 0.7, 0, 0, 1);
          if (f && !sp.poor) L.anim = () => { f.material.opacity = 0.26 + 0.1 * pulse; }; } }
      if (L.anim) { L.anim(); animating = animating || anim; }
      const G = layer('guide', 4), gk = sp && sp.guide && sp.best && !sp.poor ? 'g:' + sp.best.join(',') : '';
      if (gk !== G.key) { clear(G); G.key = gk; changed = true;
        if (gk) { const [bx, by] = sp.best, Y = (grid.topZ ? 0 : 0) + LIFT;
          quads(G, [[bx, by, 1, 1, Y]], '#3cc86e', 0.55, 0, 0.04); const segs = rectSegs(bx + 0.04, by + 0.04, 0.92, 0.92, Y); ribbon(G, segs, '#ffffff', 2.5, 1, 0, 0, 1);
          const ring = []; for (let i = 0; i < 48; i++) { const a0 = i / 48 * 6.2832, a1 = (i + 1) / 48 * 6.2832; ring.push([Math.cos(a0), 0, Math.sin(a0), Math.cos(a1), 0, Math.sin(a1)]); }
          const rm = ribbon(G, ring, '#ffffff', 3, 1, 0, 0, 2); rm.position.set((bx + 0.5) * T, Y, (by + 0.5) * T);
          const ar = label(G, '⬇️', (bx + 0.5) * T, 0, (by + 0.5) * T, { kind: 'icon', scale: 1.3 });
          G.anim = () => { const k = anim ? (tSec * 0.9) % 1 : 0.35, r = T * 0.5 * (0.55 + 0.6 * k) * Math.SQRT2; rm.scale.set(r, 1, r); rm.material.uniforms.uOpacity.value = anim ? 1 - k : 0.8;
            ar.userData.bob = (26 + (anim ? Math.abs(Math.sin(tSec * 3.4)) * 9 : 4)); }; } }
      if (G.anim) { G.anim(); animating = animating || anim; }
      const F = layer('flash', 5), fl = world.flash, fk = fl ? 'f:' + fl.t0 : '';
      if (fk !== F.key) { clear(F); F.key = fk; changed = true;
        if (fk) { const qm = quads(F, fl.tiles.map(([x, y]) => [x, y, 1, 1, LIFT]), '#78ffa0', 0.6, 0, 0.02), segs = []; for (const [x, y] of fl.tiles) rectSegs(x + 0.02, y + 0.02, 0.96, 0.96, LIFT, segs); const rb = ribbon(F, segs, '#ffffff', 2.5, 1, 0, 0, 1);
          F.anim = () => { const k = Math.min(1, (now - fl.t0) / fl.dur), a = Math.max(0, anim ? (1 - k) * (0.55 + 0.45 * Math.sin(k * Math.PI * 6)) : 1 - k * 0.6); if (qm) qm.material.opacity = 0.6 * a; if (rb) rb.material.uniforms.uOpacity.value = a; }; } }
      if (F.anim) { F.anim(); animating = true; } }

    // gap 🧩 strips while a stand/seat tool is active
    { const L = layer('gaps', 6); let list = [];
      if (isSeatTool(tool) && world.gaps) { try { list = world.gaps(); } catch {} }
      const key = list.length ? 'p:' + gv + ':' + list.map((g) => [g.side || g.corner, g.x, g.y, g.len, g.ok ? 1 : 0].join(',')).join(';') : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (key) { const okR = [], badR = [], segsOk = [], segsBad = [];
          for (const g of list) {
            const ns = g.side === 'N' || g.side === 'S', r = g.corner != null || !g.side ? [g.x, g.y, 1, 1] : ns ? [g.x, g.y, g.len, 1] : [g.x, g.y, 1, g.len];
            (g.ok ? okR : badR).push([...r, LIFT]); rectSegs(r[0], r[1], r[2], r[3], LIFT, g.ok ? segsOk : segsBad);
            if (g.ok) label(L, '🧩', (r[0] + r[2] / 2) * T, 0.5, (r[1] + r[3] / 2) * T, { kind: 'icon' });
          }
          const f = quads(L, okR, '#ffc94a', 0.3, 0); quads(L, badR, '#9aa0a8', 0.2, 0);
          ribbon(L, segsOk, '#f0a020', 2, 0.95, 6, 4, 1); ribbon(L, segsBad, '#80868e', 1.4, 0.6, 4, 4, 1);
          if (f) L.anim = () => { f.material.opacity = 0.22 + 0.16 * pulse; }; } }
      if (L.anim) { L.anim(); animating = animating || anim; } }

    // selection
    { const L = layer('select', 7), uid = world.selected, r = uid ? grid.pieces.get(uid) : null;
      const key = r ? 'x:' + uid + ':' + gv + ':' + r.x + ',' + r.y + ',' + r.rot : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (r) { const Y = r.z * ZU + LIFT; quads(L, [[r.x, r.y, r.w, r.h, Y]], '#ffffff', 0.18, 0); ribbon(L, rectSegs(r.x, r.y, r.w, r.h, Y), '#ffffff', 2.5, 1, 6, 4, 1);
          if (r.kind.seats && !world.isReachable(uid)) quads(L, [[r.x, r.y, r.w, r.h, (r.z + r.height) * ZU + LIFT]], '#e64646', 0.25, 2);
          const b = chunks.boxOf(uid); if (b) { const top = []; const Yt = b.max.y + 0.1; top.push(...rectSegs(r.x, r.y, r.w, r.h, Yt)); ribbon(L, top, '#ffffff', 1.6, 0.85, 0, 0, 3); } } } }

    // hover without a tool (night_ux): faint outline of the piece under the mouse – a click selects it
    { const L = layer('hover', 7), uid = !tool ? world.hovered : null, r = uid != null && uid !== world.selected ? grid.pieces.get(uid) : null;
      const key = r ? 'hv:' + uid + ':' + gv : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true;
        if (r) { const Y = r.z * ZU + LIFT; quads(L, [[r.x, r.y, r.w, r.h, Y]], '#ffffff', 0.1, 0); ribbon(L, rectSegs(r.x, r.y, r.w, r.h, Y), '#ffffff', 1.8, 0.75, 0, 0, 1);
          const b = chunks.boxOf(uid); if (b) ribbon(L, rectSegs(r.x, r.y, r.w, r.h, b.max.y + 0.1), '#ffffff', 1.4, 0.6, 0, 0, 2); } } }

    // ghost (place / bulldoze / move / land)
    { const L = layer('ghost', 8), gh = world.ghost;
      const key = gh ? 'h:' + ghostVer + ':' + gv + ':' + (gh.pending ? 1 : 0) : '';
      if (key !== L.key) { clear(L); L.key = key; changed = true; if (gh) { try { buildGhost(L, gh); } catch (e) { warn('ghost', e); } } }
      if (L.anim) { L.anim(pulse6, tSec); animating = animating || anim; } }

    // per-frame: ribbon resolution + px/m, sprites at constant px size
    const ppm = world.camera.zoom * (layers.__ppm || 1);
    return { changed, animating };
  }

  function buildGhost(L, gh) {
    const okCol = '#2fae5d', badCol = '#e0453a';
    if (gh.tool === 'bulldoze') {
      const k = gh.pending ? 1 : 1, segs = [], rects = [];
      if (gh.rect) { const [x0, y0, x1, y1] = gh.rect; rects.push([x0, y0, x1 - x0 + 1, y1 - y0 + 1, LIFT]); rectSegs(x0, y0, x1 - x0 + 1, y1 - y0 + 1, LIFT, segs); }
      else if (gh.tiles) for (const [x, y] of gh.tiles) { rects.push([x, y, 1, 1, LIFT]); rectSegs(x, y, 1, 1, LIFT, segs); }
      const f = quads(L, rects, '#f0503c', 0.2 * k, 0); const rb = ribbon(L, segs, '#f0503c', gh.pending ? 2.6 : 2, 1, 0, 0, 1);
      victimBoxes(L, gh.victims || [], '#f0503c', 0.38);
      if (gh.pending) L.anim = (p) => { const kk = 0.75 + 0.25 * p; if (f) f.material.opacity = 0.2 * kk; if (rb) rb.material.uniforms.uOpacity.value = kk; };
      return;
    }
    if (gh.tool === 'land') {
      const p = gh.plot; if (!p) return;
      const f = quads(L, [[p.x0, p.y0, p.size, p.size, LIFT]], gh.ok ? '#5ac878' : '#f0503c', 0.2, 0); ribbon(L, rectSegs(p.x0, p.y0, p.size, p.size, LIFT), gh.ok ? '#3fbf6a' : '#f0503c', 3, 1, 0, 0, 1);
      if (gh.ok && f) L.anim = (p6) => { f.material.opacity = 0.18 + 0.12 * p6; };
      return;
    }
    if (gh.tool === 'move') {
      if (gh.hover) { const r = gh.hover, Y = r.z * ZU + LIFT; quads(L, [[r.x, r.y, r.w, r.h, Y]], '#5aaaff', 0.16, 0); ribbon(L, rectSegs(r.x, r.y, r.w, r.h, Y), '#3d8bfd', 2.2, 1, 6, 4, 1); return; }
      if (gh.marquee) {
        if (gh.rect) { const [x0, y0, x1, y1] = gh.rect; quads(L, [[x0, y0, x1 - x0 + 1, y1 - y0 + 1, LIFT]], '#3d8bfd', 0.14, 0); ribbon(L, rectSegs(x0, y0, x1 - x0 + 1, y1 - y0 + 1, LIFT), '#3d8bfd', 2.2, 1, 0, 0, 1); }
        victimBoxes(L, gh.victims || [], '#3d8bfd', 0.34); return;
      }
      if (gh.origin && !gh.same) { const segs = []; for (const r of gh.origin) if (r && r.z === 0) rectSegs(r.x, r.y, r.w, r.h, LIFT, segs); ribbon(L, segs, '#ffffff', 1.6, 0.85, 5, 4, 0); }
      const ok = gh.ok, rects = [];
      for (const c of gh.cells) if (c.z0 === 0 || c === gh.cells[0]) rects.push([c.x, c.y, c.w, c.h, LIFT]);
      const f = quads(L, rects, ok ? '#50d278' : '#f0503c', ok ? 0.26 : 0.3, 1); const segs = []; for (const r of rects) rectSegs(r[0], r[1], r[2], r[3], LIFT, segs); ribbon(L, segs, ok ? okCol : badCol, 2, 1, 0, 0, 2);
      const meshes = [];
      for (const c of gh.cells) { if (!grid.inBounds(c.x, c.y)) continue; const def = c.def || (c.rec && c.rec.def); if (!def) continue; const n0 = L.group.children.length; ghostPiece(L, def, c.x, c.y, c.w, c.h, c.rot, c.z || 0, ok); meshes.push(...L.group.children.slice(n0)); }
      const mm = world.motionMode ? world.motionMode() : 'full';
      L.anim = (p6, t) => { const lift = gh.lifted ? (mm === 'full' ? 0.32 + 0.06 * Math.sin(t * 4) : 0.3) : 0; for (const m of meshes) m.position.y = m.userData.lift + lift * ZU; if (f && ok) f.material.opacity = 0.22 + 0.1 * p6; };
      return;
    }
    // placement (incl. drag rows + mixed module runs)
    const fills = { ok: [], bad: [] }, segs = { ok: [], bad: [] };
    for (const c of gh.cells || []) {
      const ok = c.ok && gh.reason !== 'Zu wenig Geld', w = c.w || 1, h = c.h || 1, Y = (c.z || 0) * ZU + LIFT;
      (ok ? fills.ok : fills.bad).push([c.x, c.y, w, h, Y]); rectSegs(c.x, c.y, w, h, Y, ok ? segs.ok : segs.bad);
      if (!grid.inBounds(c.x, c.y)) continue;
      const cd = (c.id && c.id !== gh.id && world.defOf && world.defOf(c.id)) || gh.def; if (!cd) continue;
      ghostPiece(L, cd, c.x, c.y, w, h, c.rot ?? gh.rot, c.z || 0, ok);
    }
    const fo = quads(L, fills.ok, '#50d278', 0.32, 0); quads(L, fills.bad, '#f0503c', 0.32, 0);
    ribbon(L, segs.ok, okCol, 2, 1, 0, 0, 1); ribbon(L, segs.bad, badCol, 2, 1, 0, 0, 1);
    if (fo) L.anim = (p6) => { fo.material.opacity = 0.24 + 0.14 * p6; GM.ok.opacity = 0.55 + 0.15 * p6; };
  }

  /** per frame before rendering: sizes for screen-space parts */
  function frame(bufW, bufH, pxPerM, d) {
    dpr = d; shared.uRes.value.set(bufW, bufH); shared.uPxPerM.value = pxPerM;
    root.traverse((o) => {
      if (o.material && o.material.uniforms && o.material.userData.px != null) { o.material.uniforms.uWidth.value = o.material.userData.px * dpr; o.material.uniforms.uDash.value = o.material.userData.dash; o.material.uniforms.uGap.value = o.material.userData.gap; }
      if (o.isSprite && o.userData.px) { o.scale.set(o.userData.px[0] / pxPerM, o.userData.px[1] / pxPerM, 1); if (o.userData.bob != null) o.center.y = -o.userData.bob / o.userData.px[1]; }
    });
  }
  function dispose() { for (const L of Object.values(layers)) clear(L); for (const g of ghostGeo.values()) g.dispose(); ghostGeo.clear(); }
  // dispose=false after a context restore (old GPU objects belong to the lost context; just drop them)
  function invalidate(dispose = true) {
    for (const L of Object.values(layers)) { if (dispose) clear(L); else { for (const o of [...L.group.children]) L.group.remove(o); L.anim = null; } L.key = null; }
    if (dispose) for (const g of ghostGeo.values()) g.dispose(); ghostGeo.clear();
  }
  return { root, update, frame, dispose, invalidate, ghostGeometry, layers };
}
