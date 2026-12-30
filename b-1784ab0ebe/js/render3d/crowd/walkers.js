// Walkers: js/world/agents.js positions/modes → instanced people (dyn rig) + soft blob shadows.
// - interpolation between sim ticks (px/py → x/y over the measured tick interval, teleports snap)
// - walk cycle from distance travelled (feet don't slide), run pose when agents hurry
// - queues: agents of one service queue are laid out single-file along their route, head at the kiosk, facing it,
//   shuffling forward when the head is served
// - weighted agents (above the individual cap) show as small groups (up to 3 bodies)
import * as THREE from './three.js';
import { personHi, personLo, blobQuad } from './people.js';
import { personMaterial, blobMaterial } from './rig.js';
import { dress, hash3 } from './palette.js';

const STRIDE = 1.45;      // metres per walk cycle
const QUEUE_GAP = 0.68;   // metres between people in a queue
const GROUP = [[0, 0], [0.58, -0.32], [-0.52, -0.44]];

export function createDynPeople({ scene, name, capacity = 256, shadows = true }) {
  const mat = personMaterial({ static: false });
  let cap = 0, mesh = null, meshLo = null, blob = null, A = null;
  const hi = personHi(), lo = personLo(), bq = blobQuad();
  function alloc(n) {
    cap = Math.max(64, n);
    for (const m of [mesh, meshLo, blob]) if (m) { scene.remove(m); m.geometry.dispose(); }
    A = {
      iPos: new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iDyn: new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iDyn2: new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4),
      iShirt: new THREE.InstancedBufferAttribute(new Uint8Array(cap * 4), 4, true), iPants: new THREE.InstancedBufferAttribute(new Uint8Array(cap * 4), 4, true),
      iSkin: new THREE.InstancedBufferAttribute(new Uint8Array(cap * 4), 4, true), iHair: new THREE.InstancedBufferAttribute(new Uint8Array(cap * 4), 4, true),
    };
    for (const k of ['iPos', 'iDyn', 'iDyn2']) A[k].setUsage(THREE.DynamicDrawUsage);
    const mk = (base, mt, keys) => {
      const g = new THREE.InstancedBufferGeometry(); g.index = base.index;
      for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.getAttribute(k));
      for (const k of keys) g.setAttribute(k, A[k]);
      g.instanceCount = 0;
      const m = new THREE.Mesh(g, mt); m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = name; scene.add(m); return m;
    };
    const all = Object.keys(A);
    mesh = mk(hi, mat, all); meshLo = mk(lo, mat, all); meshLo.visible = false;
    if (shadows) { blob = mk(bq, blobMaterial(), ['iPos', 'iDyn', 'iDyn2']); blob.renderOrder = 1; blob.receiveShadow = false; }
  }
  alloc(capacity);
  let keys = new Float64Array(cap).fill(-1);
  return {
    get cap() { return cap; },
    ensure(n) { if (n > cap) { alloc(Math.ceil(n * 1.5)); keys = new Float64Array(cap).fill(-1); return true; } return false; },
    /** write instance i; colours only when the key changes */
    set(i, key, d, x, y, z, yaw, dyn, dyn2) {
      const p = A.iPos.array, o = i * 4;
      p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = yaw;
      A.iDyn.array.set(dyn, o); A.iDyn2.array.set(dyn2, o);
      if (keys[i] !== key) {
        keys[i] = key;
        A.iShirt.array.set([...d.shirt, d.scale], o); A.iPants.array.set([...d.pants, d.seedByte ?? 128], o);
        A.iSkin.array.set([...d.skin, d.flags], o); A.iHair.array.set([...d.hair, 0], o);
        A.dirtyCol = true;
      }
    },
    commit(n, lod) {
      for (const k of ['iPos', 'iDyn', 'iDyn2']) { A[k].needsUpdate = true; A[k].clearUpdateRanges(); A[k].addUpdateRange(0, Math.max(1, n) * 4); }
      if (A.dirtyCol) { for (const k of ['iShirt', 'iPants', 'iSkin', 'iHair']) A[k].needsUpdate = true; A.dirtyCol = false; }
      mesh.geometry.instanceCount = n; meshLo.geometry.instanceCount = n;
      mesh.visible = lod === 0 && n > 0; meshLo.visible = lod > 0 && n > 0;
      if (blob) { blob.geometry.instanceCount = n; blob.visible = n > 0; }
    },
    setVisible(v) { if (!v) this.commit(0, 0); },
    dispose() { for (const m of [mesh, meshLo, blob]) if (m) { scene.remove(m); m.geometry.dispose(); } },
  };
}

/** agents: the createAgents() object (or anything with .agents[]); map: tile→metres mapper; svcRect(uid) → {x,y,w,h} tiles */
export function createWalkers({ scene, palette, map, svcRect, maxBodies = 4000 }) {
  const people = createDynPeople({ scene, name: 'crowd-walkers', capacity: 512 });
  const st = new Map();   // agent id → render state
  let tickAt = performance.now(), tickMs = 100, frame = 0;
  const dyn = [0, 0, 0, 0], dyn2 = [0, 0, 0, 1];
  const outfit = new Map();
  function outfitOf(id, j, shirt) {
    const k = id * 4 + j; let d = outfit.get(k);
    if (!d) {
      const r = hash3(id * 1.7, j * 3.1, 0.5);
      // agents.js shirt 0..7: 0-3 home kit, 4 home alt, 5 away, 6-7 neutral (same split as the 2D renderer)
      const s = j ? Math.floor(hash3(id, j, 9) * 8) : (shirt ?? 0);
      const team = s === 5 ? 1 : s >= 6 ? 2 : 0;
      d = dress(palette, r, team, 'walk'); d.seedByte = Math.floor(r * 255);
      outfit.set(k, d);
      if (outfit.size > 20000) outfit.clear();
    }
    return d;
  }
  const lerpAng = (a, b, k) => { let d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * k; };

  function update(agents, dt, t, lod, opts = {}) {
    frame++;
    const list = agents ? agents.agents || agents : [];
    const now = performance.now();
    const alpha = Math.min(1, (now - tickAt) / tickMs);
    const kStep = Math.min(1, dt * 10);
    // queues: group, order by waiting time (longest = front), lay out along the route
    const queues = new Map();
    for (const a of list) if (a.mode === 'queue' && a.svcUid != null) { const k = a.svcUid + ':' + a.svcType; let q = queues.get(k); if (!q) queues.set(k, q = []); q.push(a); }
    const qTarget = new Map();
    for (const q of queues.values()) {
      q.sort((a, b) => b.wait - a.wait || a.id - b.id);
      const route = q[0].outRoute; if (!route || !route.length) continue;
      const W = map.W;
      const pts = []; for (let i = route.length - 1; i >= 0; i--) { const tx = route[i] % W, ty = (route[i] / W) | 0; pts.push(map.tile(tx + 0.5, ty + 0.5)); }
      // head: the service-facing edge of the access tile
      const head = pts[0].slice();
      const r = svcRect && svcRect(q[0].svcUid);
      if (r) { const c = map.tile(Math.max(r.x, Math.min(r.x + r.w, route[route.length - 1] % W + 0.5)), Math.max(r.y, Math.min(r.y + r.h, ((route[route.length - 1] / W) | 0) + 0.5))); const dx = c[0] - head[0], dz = c[2] - head[2], d = Math.hypot(dx, dz) || 1; const k = Math.max(0, d - 0.9) / d; head[0] += dx * k; head[2] += dz * k; pts[0] = head; }
      // walk back along the polyline
      let slot = 0;
      for (const a of q) {
        const n = bodiesOf(a);
        const tg = [];
        for (let j = 0; j < n; j++, slot++) {
          const [p, dir] = along(pts, slot * QUEUE_GAP, r);
          const wob = (hash3(a.id, j, 2) - 0.5) * 0.22;
          tg.push([p[0] - dir[1] * wob, p[2] + dir[0] * wob, Math.atan2(dir[0], dir[1])]);
        }
        qTarget.set(a.id, tg);
      }
    }
    let n = 0;
    const budget = Math.max(64, maxBodies);
    people.ensure(Math.min(budget, list.length * 8 + 16));
    for (const a of list) {
      if (a.mode === 'seat') { st.delete(a.id); continue; }
      let s = st.get(a.id);
      const jump = Math.hypot(a.x - a.px, a.y - a.py) > 1.6;
      const ix = jump ? a.x : a.px + (a.x - a.px) * alpha, iy = jump ? a.y : a.py + (a.y - a.py) * alpha;
      let [X, Y, Z] = map.tile(ix, iy, a.z || 0);
      // final approach into a stand: climb towards the seat height over the last tile
      if (a.goal === 'seat' && a.seat && a.route && a.ri >= a.route.length) { const d = Math.hypot(a.seat[0] - ix, a.seat[1] - iy); Y = map.tile(a.seat[0], a.seat[1], a.seat[2])[1] * Math.max(0, Math.min(1, 1 - d / 1.2)); }
      if (!s) { s = { x: X, y: Y, z: Z, yaw: dirYaw(a.dir), ph: hash3(a.id, 1, 1) * 6.28, sp: 0, seen: frame, tg: null }; st.set(a.id, s); }
      const qt = qTarget.get(a.id);
      const nb = bodiesOf(a);
      let px = s.x, pz = s.z;
      if (qt) { s.x += (qt[0][0] - s.x) * Math.min(1, dt * 3); s.z += (qt[0][1] - s.z) * Math.min(1, dt * 3); s.y = 0; }
      else { s.x = X; s.y = Y; s.z = Z; }
      const moved = Math.hypot(s.x - px, s.z - pz);
      if (moved > 6) { s.sp = 0; } else s.sp += ((dt > 0 ? moved / dt : 0) - s.sp) * kStep;
      s.ph = (s.ph + Math.min(moved, 3) / STRIDE * Math.PI * 2) % (Math.PI * 200);
      if (qt) s.yaw = lerpAng(s.yaw, qt[0][2], Math.min(1, dt * 6));
      else if (moved > 0.004 && moved < 6) s.yaw = lerpAng(s.yaw, Math.atan2(s.x - px, s.z - pz), Math.min(1, dt * 9));
      s.seen = frame;
      const run = s.sp > 3.2;
      dyn[0] = s.ph; dyn[1] = Math.min(1, s.sp / 1.3) * (run ? 1.25 : 1); dyn[2] = 0; dyn[3] = 0;
      dyn2[0] = 0; dyn2[1] = a.thought && a.mood < 0.45 ? 0.35 : 0; dyn2[2] = run ? 0.16 : a.mode === 'queue' ? -0.03 : 0.04; dyn2[3] = 1;
      for (let j = 0; j < nb && n < budget; j++) {
        let x = s.x, z = s.z, yaw = s.yaw;
        if (qt && qt[j]) { if (j) { x = qt[j][0]; z = qt[j][1]; } yaw = j ? qt[j][2] : yaw; }
        else if (j) { const [ox, oz] = GROUP[j % 3]; const c = Math.cos(s.yaw), sn = Math.sin(s.yaw); x += ox * c + oz * sn; z += -ox * sn + oz * c; }
        if (j) { const ph = dyn[0]; dyn[0] = ph + j * 1.9; people.set(n, a.id * 4 + j, outfitOf(a.id, j, a.shirt), x, s.y, z, yaw, dyn, dyn2); dyn[0] = ph; }
        else people.set(n, a.id * 4, outfitOf(a.id, 0, a.shirt), x, s.y, z, yaw, dyn, dyn2);
        n++;
      }
    }
    if (frame % 120 === 0) for (const [id, s] of st) if (frame - s.seen > 60) st.delete(id);
    people.commit(n, lod);
    return n;
  }
  /** point at arc length s from pts[0] (queue head) going back along pts; dir = facing (towards the head) */
  function along(pts, s, r) {
    if (pts.length === 1) {
      let dir = [0, 1];
      if (r) { const c = map.tile(r.x + r.w / 2, r.y + r.h / 2); const dx = c[0] - pts[0][0], dz = c[2] - pts[0][2], d = Math.hypot(dx, dz) || 1; dir = [dx / d, dz / d]; }
      return [[pts[0][0] - dir[0] * s, 0, pts[0][2] - dir[1] * s], dir];
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const A = pts[i], B = pts[i + 1], L = Math.hypot(B[0] - A[0], B[2] - A[2]) || 1e-6;
      const dir = [(A[0] - B[0]) / L, (A[2] - B[2]) / L];
      if (s <= L || i === pts.length - 2) return [[A[0] - dir[0] * s, 0, A[2] - dir[1] * s], dir];
      s -= L;
    }
    return [pts[0], [0, 1]];
  }
  const bodiesOf = (a) => (a.mode === 'queue' ? Math.max(1, Math.min(8, Math.round((a.weight || 1) / 3))) : Math.max(1, Math.min(3, Math.round(a.weight || 1))));
  const dirYaw = (d) => (d === 'N' ? Math.PI : d === 'E' ? Math.PI / 2 : d === 'W' ? -Math.PI / 2 : 0);
  return {
    update, people,
    onTick() { const now = performance.now(); const d = now - tickAt; if (d > 20 && d < 1000) tickMs += (d - tickMs) * 0.2; tickAt = now; },
    stateOf: (id) => st.get(id),
    clear() { st.clear(); people.commit(0, 0); },
  };
}
