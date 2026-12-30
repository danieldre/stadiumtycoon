// Animation layer (CORE3D): plays the builders' `anim` records cheaply.
//  · GPU, zero CPU per frame: flags (material 'flag' waves by uv), kiosk steam ('smoke' puffs rise/fade), LED boards + tier
//    fascias scroll (texture offset), fountain spray (one Points cloud, parabolas in the vertex shader).
//  · CPU, a few instance matrices: Ferris wheel cabins turn around the hub (stay upright), drones hover / lift into a
//    rotating show at night. Only for records on screen.
// Pacing: update() returns true (core keeps drawing at its idle cap, phones ≤ 30 fps) only while an animated record is on
// screen; motion 'reduced' = gentle + 15 fps, 'off' = static (nothing requests frames). Hidden tab: core doesn't call us.
import * as THREE from './three.js';

const FOUNTAIN_N = 90;

export function createAnim({ scene, chunks, getMats, getAnimU, motionMode, mobile, quality }) {
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
  const _frus = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();
  let recs = [], wheels = [], drones = [], fountains = null, sig = '';
  let t = 0, lastStep = 0, mode = 'full', kick0 = -1, wasMatch = null;
  const info = { recs: 0, visible: 0, wheels: 0, drones: 0, fountains: 0, mode: 'full', fps: 0 };

  // ------------------------------------------------------------------ fountain spray (one Points object for all fountains)
  const spray = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 1 }, uPx: { value: 3 }, uCol: { value: new THREE.Color('#e6f6ff') }, uLit: { value: 0 } },
    vertexShader: `attribute vec3 seed; uniform float uTime; uniform float uAmt; uniform float uPx; varying float vA;
      void main() {
        float life = fract(uTime * (0.55 + seed.y * 0.25) + seed.z);
        float a = seed.x * 6.2832, sp = 1.1 + seed.y * 0.9, up = 3.2 + seed.y * 1.6;
        vec3 p = position + vec3(cos(a) * sp * life, up * life - 4.9 * life * life * 0.9, sin(a) * sp * life);
        p.y = max(p.y, position.y - 2.15);
        vA = uAmt * (1.0 - life) * smoothstep(0.0, 0.08, life);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = uPx * (0.7 + seed.y * 0.6);
      }`,
    fragmentShader: `uniform vec3 uCol; uniform float uLit; varying float vA;
      void main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); if (r > 0.25) discard; gl_FragColor = vec4(uCol * (1.0 + uLit), vA * (1.0 - r * 3.0) * 0.85); }`,
  });
  function buildFountains(list) {
    if (fountains) { scene.remove(fountains); fountains.geometry.dispose(); fountains = null; }
    if (!list.length) return;
    const pos = new Float32Array(list.length * FOUNTAIN_N * 3), seed = new Float32Array(list.length * FOUNTAIN_N * 3);
    let k = 0; const rnd = mulberry(list.length * 7 + 3);
    for (const r of list) for (let i = 0; i < FOUNTAIN_N; i++, k++) { pos.set([r.pos.x, r.pos.y, r.pos.z], k * 3); seed.set([rnd(), rnd(), rnd()], k * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    g.computeBoundingSphere(); g.boundingSphere.radius += 6;
    fountains = new THREE.Points(g, spray); fountains.name = 'anim:fountains'; fountains.renderOrder = 3; fountains.frustumCulled = true;
    scene.add(fountains);
  }

  // ------------------------------------------------------------------ collect records + instance bindings after chunk builds
  function rebind() {
    recs = []; wheels = []; drones = [];
    const fl = [];
    for (const c of chunks.chunks.values()) {
      if (!c.group || !c.anim || !c.anim.length) continue;
      for (const a of c.anim) { if (!a || !a.pos) continue; recs.push(a); if (a.kind === 'fountain') fl.push(a); }
      const wl = c.anim.filter((a) => a.kind === 'wheel' && a.pos), dl = c.anim.filter((a) => a.kind === 'drones' && a.pos);
      if (!wl.length && !dl.length) continue;
      c.group.traverse((o) => {
        if (!o.isInstancedMesh) return;
        const key = o.name.split(':')[1];
        if (key === 'cabin' && wl.length) bindWheel(o, wl);
        else if (key === 'drone' && dl.length) bindDrones(o, dl);
      });
    }
    buildFountains(fl);
    info.recs = recs.length; info.wheels = wheels.length; info.drones = drones.length; info.fountains = fl.length;
  }
  function bindWheel(im, wl) {
    for (const w of wl) {
      // wheel plane: local X (piece matrix) + up; axis = local Z
      const ex = new THREE.Vector3(1, 0, 0).transformDirection(w.matrix), R = w.radius || 8;
      const items = [];
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, _m); _m.decompose(_p, _q, _s);
        const d = _p.clone().sub(w.pos), along = d.dot(ex), upv = d.y;
        if (Math.abs(Math.hypot(along, upv) - R) > 0.6 || d.clone().addScaledVector(ex, -along).setY(0).length() > 1.5) continue;
        items.push({ i, a0: Math.atan2(upv, along), q: _q.clone(), s: _s.clone(), off: d.clone().addScaledVector(ex, -along).setY(0) });
      }
      if (items.length) wheels.push({ im, rec: w, ex, R, items, sph: new THREE.Sphere(w.pos.clone(), R + 3) });
    }
  }
  function bindDrones(im, dl) {
    for (const d of dl) {
      const items = [];
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, _m); _m.decompose(_p, _q, _s);
        if (Math.abs(_p.x - d.pos.x) > 6 || Math.abs(_p.z - d.pos.z) > 6) continue;
        items.push({ i, p0: _p.clone(), q: _q.clone(), s: _s.clone(), k: items.length });
      }
      if (items.length) drones.push({ im, rec: d, items, lift: 0, sph: new THREE.Sphere(d.pos.clone(), 40) });
    }
  }

  // ------------------------------------------------------------------ per frame
  function visible(camera) {
    camera.updateMatrixWorld(); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _frus.setFromProjectionMatrix(_pm);
    let n = 0;
    for (const r of recs) { _sph.set(r.pos, r.kind === 'wheel' ? (r.radius || 8) + 3 : r.kind === 'drones' ? 30 : 4); if (_frus.intersectsSphere(_sph)) n++; }
    return n;
  }
  /** dt s, now ms, {camera, night, built}. Returns true while something animated is on screen (→ core draws). */
  function update(dt, now, { camera, night = 0, built = false, ppm = 6, match = false } = {}) {
    ledVisible = !!match;
    const k = chunks.info.builds + ':' + chunks.chunks.size;
    if (built || k !== sig) { sig = k; rebind(); }
    mode = motionMode ? motionMode() : 'full'; info.mode = mode;
    const U = getAnimU && getAnimU();
    if (mode === 'off' || !recs.length && !hasLed()) {
      if (U) { U.uFlag.value = 0; U.uSteam.value = 0; if (U.uKick) { U.uKick.value = 0; U.uLaunch.value = 0; } } spray.uniforms.uAmt.value = 0; if (fountains) fountains.visible = false;
      info.visible = 0; return false;
    }
    const reduced = mode === 'reduced';
    const step = 1000 / (reduced ? 15 : mobile ? 30 : 30);
    const vis = visible(camera); info.visible = vis;
    const ledOn = hasLed();
    if (!vis && !ledOn) return false;
    if (now - lastStep < step - 2) return false;
    const st = Math.min(0.1, (now - (lastStep || now)) / 1000); lastStep = now; info.fps = Math.round(1000 / Math.max(1, step));
    t += st * (reduced ? 0.5 : 1);
    if (U) { U.uTime.value = t; U.uFlag.value = reduced ? 0.35 : 1; U.uSteam.value = reduced ? 0.5 : 1; }
    // kickoff (match goes live): launch-pad steam ramps up (uKick), the rocket lifts after 3 s and is back on the pad ~45 s later
    if (U && U.uKick) {
      if (wasMatch === null) wasMatch = !!match;   // a save loaded mid-match is not a kickoff
      if (match && !wasMatch) kick0 = t; wasMatch = !!match;
      const k = kick0 < 0 ? 1e9 : t - kick0;
      U.uKick.value = reduced ? 0 : k < 14 ? Math.min(1, k / 1.5) * (k > 10 ? (14 - k) / 4 : 1) : 0;
      U.uLaunch.value = reduced || k < 3 ? 0 : k < 14 ? 3.2 * (k - 3) ** 2 : k < 45 ? 900 : 0;
    }
    spray.uniforms.uTime.value = t; spray.uniforms.uAmt.value = reduced ? 0.5 : 1; spray.uniforms.uPx.value = Math.max(1.5, Math.min(6, ppm * 0.22)) * (window.devicePixelRatio > 1 ? 1.6 : 1);
    spray.uniforms.uLit.value = night * 0.6; if (fountains) fountains.visible = true;
    scrollLed(st * (reduced ? 0.4 : 1));
    if (!reduced) { turnWheels(st); flyDrones(st, night); }
    return vis > 0 || ledOn;
  }
  // LED boards/fascias scroll on matchdays only (they're in every stadium: scrolling all the time would keep the GPU at 30 fps)
  let ledVisible = false;
  const hasLed = () => ledVisible;
  function scrollLed(st) {
    const M = getMats && getMats(); if (!M) return;
    for (const [key, sp] of [['led', 1.4 / 48], ['fascia', 0.9 / 48]]) { const m = M[key]; if (!m) continue; for (const tx of [m.map, m.emissiveMap]) if (tx) tx.offset.x = (tx.offset.x + st * sp) % 1; }
  }
  function turnWheels(st) {
    for (const w of wheels) {
      if (!_frus.intersectsSphere(w.sph)) continue;
      w.ang = (w.ang || 0) + st * 0.09;   // ~70 s per turn
      for (const it of w.items) {
        const a = it.a0 + w.ang;
        _v.copy(w.rec.pos).addScaledVector(w.ex, Math.cos(a) * w.R).add(it.off); _v.y += Math.sin(a) * w.R;
        _m.compose(_v, it.q, it.s); w.im.setMatrixAt(it.i, _m);
      }
      w.im.instanceMatrix.needsUpdate = true; w.im.computeBoundingSphere();
    }
  }
  function flyDrones(st, night) {
    for (const d of drones) {
      if (!_frus.intersectsSphere(d.sph)) continue;
      const want = night > 0.5 ? 1 : 0; d.lift += (want - d.lift) * Math.min(1, st * 0.35);
      const n = d.items.length, rot = t * 0.25;
      for (const it of d.items) {
        const bob = Math.sin(t * 2.1 + it.k * 1.7) * 0.15 + 0.25;
        // show: ring of drones (two rings) rotating 24–30 m above the pad
        const ring = it.k % 2, ang = (it.k / n) * Math.PI * 2 + rot * (ring ? -1 : 1), rr = ring ? 9 : 14;
        const sx = d.rec.pos.x + Math.cos(ang) * rr, sz = d.rec.pos.z + Math.sin(ang) * rr, sy = d.rec.pos.y + 24 + ring * 6 + Math.sin(t + it.k) * 0.6;
        const L = d.lift * d.lift * (3 - 2 * d.lift);
        _v.set(it.p0.x + (sx - it.p0.x) * L, it.p0.y + bob * (1 - L) + (sy - it.p0.y) * L, it.p0.z + (sz - it.p0.z) * L);
        _m.compose(_v, it.q, it.s); d.im.setMatrixAt(it.i, _m);
      }
      d.im.instanceMatrix.needsUpdate = true; d.im.computeBoundingSphere();
    }
  }
  function dispose() { if (fountains) { scene.remove(fountains); fountains.geometry.dispose(); } spray.dispose(); }
  function onContextRestored() { fountains = null; sig = ''; }
  return { update, rebind, dispose, onContextRestored, info, get t() { return t; } };
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
