// Minimal crowd used only until CROWD3D's js/render3d/crowd lands (same attach/update/onChunk interface):
// walkers/queuers from world.agents as instanced bodies, seated fans on the builders' seats by world.fill(uid).
import * as THREE from './three.js';
import { T, ZU } from './scale.js';

const SHIRT = ['#e85d5d', '#4f8fe8', '#f2c14e', '#5fbf77', '#b06be0', '#f08a3c', '#ffffff', '#2f3b52'].map((c) => new THREE.Color(c));
export function createFallbackCrowd() {
  let scene, world, game, walk, sit, lastTick = performance.now();
  const seats = new Map(); let seatsDirty = true;
  const MAXW = 3000, MAXS = 40000;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  return {
    attach(o) {
      ({ scene, world, game } = o);
      const body = new THREE.CylinderGeometry(0.28, 0.32, 1.7, 6).translate(0, 0.85, 0);
      const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
      walk = new THREE.InstancedMesh(body, mat, MAXW); walk.count = 0; walk.frustumCulled = false; walk.name = 'fallback:walkers';
      const torso = new THREE.BoxGeometry(0.42, 0.7, 0.36).translate(0, 0.35, 0);
      sit = new THREE.InstancedMesh(torso, mat, MAXS); sit.count = 0; sit.frustumCulled = false; sit.name = 'fallback:seated';
      for (let i = 0; i < MAXW; i++) walk.setColorAt(i, SHIRT[i % 8]);
      for (let i = 0; i < MAXS; i++) sit.setColorAt(i, SHIRT[(i * 7) % 8]);
      scene.add(walk, sit);
      if (game && game.bus) game.bus.on('tick', () => { lastTick = performance.now(); });
    },
    onChunk(key, list) { seats.set(key, list); seatsDirty = true; },
    onFill() { seatsDirty = true; },
    update() {
      const ag = world.agents; let n = 0;
      if (ag) {
        const alpha = Math.min(1, (performance.now() - lastTick) / 100);
        for (const a of ag.agents) {
          if (a.mode === 'seat' || n >= MAXW) continue;
          const x = a.px + (a.x - a.px) * alpha, y = a.py + (a.y - a.py) * alpha;
          v.set(x * T, 0, y * T); q.setFromAxisAngle(Y, 0); m4.compose(v, q, s); walk.setMatrixAt(n++, m4);
        }
      }
      walk.count = n; walk.instanceMatrix.needsUpdate = true;
      let changed = n > 0;
      if (seatsDirty) {
        seatsDirty = false; let k = 0;
        const by = new Map();
        for (const list of seats.values()) for (const st of list) { let a = by.get(st.uid); if (!a) by.set(st.uid, (a = [])); a.push(st); }
        for (const [uid, list] of by) {
          const f = world.fill ? world.fill(uid) : 0, want = Math.round(list.length * f);
          for (let i = 0; i < want && k < MAXS; i++) { const st = list[(i * 7919) % list.length]; v.set(st.x, st.y, st.z); q.setFromAxisAngle(Y, st.yaw || 0); m4.compose(v, q, s); sit.setMatrixAt(k++, m4); }
        }
        sit.count = k; sit.instanceMatrix.needsUpdate = true; changed = true;
      }
      return changed;
    },
    dispose() { if (walk) { scene.remove(walk, sit); walk.dispose(); sit.dispose(); } },
  };
}
