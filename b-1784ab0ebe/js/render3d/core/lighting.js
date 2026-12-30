// Lighting presets (CORE3D): day / dusk / night blended continuously from the SAME match clock as the 2D art
// (js/render/pieces/material.js lightNow → {hour, dusk, night}; ?light=day|dusk|night forces it there too).
// One shadow-casting sun (world-fixed direction from the hour; the shadow map is static and re-rendered only when the
// sun moves noticeably or chunks change), hemisphere fill, a night key spot over the bowl + up to 4 floodlight spots from
// the builders' `lights`, sky/background colour, ACES exposure. ART3D materials get the light via art.applyLight(L).
import * as THREE from './three.js';
import { T } from './scale.js';
import { lightNow } from '../../render/pieces/material.js';

const lerpC = (a, b, k, out = new THREE.Color()) => out.copy(a).lerp(b, k);
const C = (h) => new THREE.Color(h);
const PRE = {
  day:   { sky: C('#a9c6dc'), hemiS: C('#d6e6ff'), hemiG: C('#5d6d4b'), hemi: 0.8, sun: C('#fff3e0'), sunI: 2.8, exp: 1.0 },
  dusk:  { sky: C('#d49a7a'), hemiS: C('#f0b890'), hemiG: C('#4a3e3a'), hemi: 0.55, sun: C('#ffb070'), sunI: 2.0, exp: 1.05 },
  night: { sky: C('#0c1322'), hemiS: C('#3a4a78'), hemiG: C('#0a0b10'), hemi: 0.3, sun: C('#9fb4ff'), sunI: 0.18, exp: 1.1 },
};

export function createLighting({ scene, renderer, grid, quality }) {
  const hemi = new THREE.HemisphereLight('#d6e6ff', '#5d6d4b', 0.8);
  const sun = new THREE.DirectionalLight('#fff3e0', 2.8); sun.castShadow = true;
  const key = new THREE.SpotLight('#eef3ff', 0, 0, 0.5, 0.45, 0); key.castShadow = false;
  scene.add(hemi, sun, sun.target, key, key.target);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  // constant light set (4 flood spots always present, off by day) so the shader program key never changes → no recompile stalls
  const spots = [0, 1, 2, 3].map(() => { const sp = new THREE.SpotLight('#f3f6ff', 0, 0, 0.55, 0.5, 0); scene.add(sp, sp.target); return sp; });
  let spotN = 0, floodPow = 0;
  // floodlight look without extra lights: additive light pools on the pitch (one per spot) + faint beams from the mast heads
  const pools = createFloodFx(scene, quality);
  const bg = new THREE.Color();
  let L = { hour: 13, dusk: 0, night: 0, key: 'day' }, sig = '', shadowSize = 0, lightsSig = '';
  const state = { shadowDirty: true };

  function setShadowSize(n) {
    if (shadowSize === n) return; shadowSize = n;
    sun.shadow.mapSize.set(n, n); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    state.shadowDirty = true;
  }
  setShadowSize(quality === 'high' ? 4096 : 2048);

  function fitShadow() {
    const W = grid.W * T, H = grid.H * T, cx = W / 2, cz = H / 2, R = Math.hypot(W, H) / 2 + 10;
    const sc = sun.shadow.camera; sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = R * 4; sc.updateProjectionMatrix();
    sun.target.position.set(cx, 0, cz); sun.target.updateMatrixWorld();
    return { cx, cz, R };
  }
  function sunDir(hour, night) {
    if (night > 0.5) return new THREE.Vector3(-0.4, 0.8, -0.45).normalize();          // moon
    const az = THREE.MathUtils.degToRad(((hour - 12) / 6) * 90);                       // 12h south → 18h west
    const el = THREE.MathUtils.degToRad(Math.max(8, 52 * Math.cos(((hour - 13) / 7.5) * Math.PI / 2)));
    return new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
  }

  /** per frame: returns {changed, L}. chunkLights = [{position, target, kind}] in world metres */
  function update(gameState, chunkLights, art) {
    try { L = lightNow(gameState); } catch {}
    const s = [L.hour.toFixed(2), L.dusk.toFixed(2), L.night.toFixed(2)].join(',');
    let changed = false;
    if (s !== sig) {
      sig = s; changed = true;
      const n = L.night, d = L.dusk * (1 - n);
      const a = PRE.day, b = PRE.dusk, c = PRE.night;
      const mix3 = (k) => { const out = lerpC(a[k], b[k], d); return out.lerp(c[k], n); };
      const mixN = (k) => (a[k] * (1 - d) + b[k] * d) * (1 - n) + c[k] * n;
      bg.copy(mix3('sky')); scene.background = bg;
      hemi.color.copy(mix3('hemiS')); hemi.groundColor.copy(mix3('hemiG')); hemi.intensity = mixN('hemi');
      sun.color.copy(mix3('sun')); sun.intensity = mixN('sunI');
      renderer.toneMappingExposure = mixN('exp');
      const { cx, cz, R } = fitShadow();
      const dir = sunDir(L.hour, n);
      const prev = sun.position.clone();
      sun.position.set(cx, 0, cz).addScaledVector(dir, R * 2);
      if (prev.distanceTo(sun.position) > R * 0.01) state.shadowDirty = true;
      key.position.set(cx + 20, R * 1.2, cz + 15); key.target.position.set(cx, 0, cz); key.target.updateMatrixWorld();
      key.angle = Math.atan((grid.pitch ? Math.max(grid.pitch.w, grid.pitch.h) * T * 0.9 : 120) / (R * 1.2));
      key.distance = 0; key.decay = 0;
      applyFlood(n, d);
      if (art && typeof art.applyLight === 'function') { try { art.applyLight(L, { scene, renderer, THREE }); } catch (e) { console.warn('[render3d] applyLight', e && e.message); } }
    }
    // floodlight spots from mast builders (max 4: the ones closest to the pitch centre)
    const ls = chunkLights.filter((q) => q.kind === 'flood');
    const lsig = ls.length + ':' + ls.slice(0, 8).map((q) => q.uid).join(',');
    if (lsig !== lightsSig) {
      lightsSig = lsig; changed = true;
      const pc = grid.pitch ? new THREE.Vector3((grid.pitch.x + grid.pitch.w / 2) * T, 0, (grid.pitch.y + grid.pitch.h / 2) * T) : new THREE.Vector3();
      // one spot per pitch quadrant if possible (the nearest mast of each), else the nearest 4
      const quad = new Map();
      for (const q of ls.slice().sort((p, q2) => p.position.distanceTo(pc) - q2.position.distanceTo(pc))) { const k = (q.position.x < pc.x ? 0 : 1) + (q.position.z < pc.z ? 0 : 2); if (!quad.has(k)) quad.set(k, q); }
      let pick = [...quad.values()];
      if (pick.length < 4) for (const q of ls.slice().sort((p, q2) => p.position.distanceTo(pc) - q2.position.distanceTo(pc))) { if (pick.length >= 4) break; if (!pick.includes(q)) pick.push(q); }
      spotN = pick.length;
      floodPow = Math.min(1.6, ls.reduce((s, q) => s + Math.min(1, (q.power || 4) / 8), 0) / 4 + (ls.length ? 0.35 : 0));
      const pw = grid.pitch ? grid.pitch.w * T : 120, ph = grid.pitch ? grid.pitch.h * T : 84;
      const aims = [];
      spots.forEach((sp, i) => {
        const q = pick[i]; if (!q) return;
        // aim between the centre and the mast's side of the pitch so the spots overlap into an even wash
        const tgt = pc.clone(); tgt.x += Math.sign(q.position.x - pc.x) * pw * 0.18; tgt.z += Math.sign(q.position.z - pc.z) * ph * 0.18;
        sp.position.copy(q.position); sp.target.position.copy(tgt); sp.target.updateMatrixWorld();
        const dist = q.position.distanceTo(tgt); sp.angle = Math.min(1.1, Math.atan(Math.hypot(pw, ph) * 0.42 / Math.max(10, dist))); sp.penumbra = 0.7;
        aims.push({ from: q.position.clone(), to: tgt, r: Math.hypot(pw, ph) * 0.36 });
      });
      pools.set(aims, pc, pw, ph);
      applyFlood(L.night, L.dusk * (1 - L.night));
    }
    return { changed, L };
  }
  function applyFlood(n, d) {
    const on = spotN ? Math.min(1, n + d * 0.45) : 0;
    key.intensity = n * (spotN ? 0.85 : 1.15);           // moonlit pitch without masts, floods do the work with them
    spots.forEach((sp, i) => { sp.intensity = i < spotN ? on * (1.6 + floodPow * 1.4) : 0; });
    pools.intensity(on * Math.min(1, 0.55 + floodPow * 0.4));
  }
  return { update, setShadowSize, get L() { return L; }, state, sun, hemi, key, spots, pools, get shadowSize() { return shadowSize; }, get flood() { return { spots: spotN, power: +floodPow.toFixed(2) }; } };
}

/** Additive floodlight pools on the pitch (soft ellipses, one per spot) + faint light beams from the mast heads (high tier). */
function createFloodFx(scene, quality) {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,250,1)'); gr.addColorStop(0.45, 'rgba(250,252,255,0.55)'); gr.addColorStop(1, 'rgba(240,245,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const poolMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, color: new THREE.Color('#bfc9d6'), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false });
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide, toneMapped: false });
  const group = new THREE.Group(); group.name = 'floodfx'; group.renderOrder = 3; scene.add(group);
  const quadGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  let beams = quality === 'high';
  function set(aims, pc, pw, ph) {
    for (const c of [...group.children]) { group.remove(c); if (c.geometry !== quadGeo) c.geometry.dispose(); }
    for (const a of aims) {
      const m = new THREE.Mesh(quadGeo, poolMat); m.position.set(a.to.x, 0.06, a.to.z); m.scale.set(pw * 0.78, 1, ph * 0.78); m.renderOrder = 3; m.name = 'floodpool'; group.add(m);
      if (!beams) continue;
      // beam: open cone from the head (r 1.5 m) to the target footprint, bright at the head → black (= invisible in additive) below
      const len = a.from.distanceTo(a.to), cg = new THREE.CylinderGeometry(1.4, a.r * 0.55, len, 18, 1, true);
      const col = []; const pos = cg.attributes.position; for (let i = 0; i < pos.count; i++) { const k = pos.getY(i) > 0 ? 0.5 : 0.0; col.push(k, k, k * 1.04); }
      cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); cg.translate(0, -len / 2, 0);
      const b = new THREE.Mesh(cg, beamMat); b.position.copy(a.from); b.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), a.to.clone().sub(a.from).normalize()); b.renderOrder = 3; b.name = 'floodbeam'; group.add(b);
    }
  }
  function intensity(k) { poolMat.opacity = 0.2 * k; beamMat.opacity = 0.032 * k; group.visible = k > 0.01; }
  intensity(0);
  return { set, intensity, group };
}
