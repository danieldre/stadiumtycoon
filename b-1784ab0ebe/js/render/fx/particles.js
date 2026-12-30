// Struct-of-arrays particle pool. Zero allocation per particle; free-list recycling; hard cap.
// COIN/SPARK/CONFETTI/ROCKET/STAR/EMBER (v1) + DUST/STEAM (soft puffs) + DEBRIS (chunks that bounce on a floor line).
export const T = { COIN: 0, SPARK: 1, CONFETTI: 2, ROCKET: 3, STAR: 4, EMBER: 5, DUST: 6, STEAM: 7, DEBRIS: 8 };

export function createPool(capacity) {
  const f = () => new Float32Array(capacity);
  const p = {
    capacity, count: 0, limit: capacity, hi: 0, // hi = 1 + highest index ever used (loop bound)
    x: f(), y: f(), vx: f(), vy: f(), life: f(), max: f(), size: f(), rot: f(), vr: f(),
    g: f(), drag: f(), tx: f(), ty: f(), k: f(), delay: f(), floor: f(),
    type: new Uint8Array(capacity), color: new Uint8Array(capacity), alive: new Uint8Array(capacity),
    home: new Uint8Array(capacity), // 1 = coin flies to (tx,ty) and counts as income, 2 = spend coin (no counter bump)
    free: new Int32Array(capacity), freeTop: capacity,
  };
  for (let i = 0; i < capacity; i++) p.free[i] = capacity - 1 - i;
  return p;
}

// Returns index or -1 when full / over limit.
export function spawn(p, type, x, y, vx, vy, life, size, color, opts) {
  if (p.count >= p.limit || p.freeTop === 0) return -1;
  const i = p.free[--p.freeTop];
  p.alive[i] = 1; p.count++; if (i >= p.hi) p.hi = i + 1;
  p.type[i] = type; p.x[i] = x; p.y[i] = y; p.vx[i] = vx; p.vy[i] = vy;
  p.life[i] = 0; p.max[i] = life; p.size[i] = size; p.color[i] = color;
  p.rot[i] = opts?.rot ?? Math.random() * 6.283; p.vr[i] = opts?.vr ?? 0;
  p.g[i] = opts?.g ?? 0; p.drag[i] = opts?.drag ?? 0; p.delay[i] = opts?.delay ?? 0;
  p.home[i] = opts?.home ? (opts.home === 2 ? 2 : 1) : 0; p.tx[i] = opts?.tx ?? 0; p.ty[i] = opts?.ty ?? 0; p.k[i] = 0;
  p.floor[i] = opts?.floor ?? 1e9;
  return i;
}

export function kill(p, i) {
  if (!p.alive[i]) return;
  p.alive[i] = 0; p.count--; p.free[p.freeTop++] = i;
  if (p.count === 0) p.hi = 0;
}

export function clear(p) {
  for (let i = 0; i < p.hi; i++) if (p.alive[i]) kill(p, i);
  p.hi = 0;
}

// Integrate. onDeath(i, arrived) called before kill (rockets explode, coins arrive).
export function step(p, dt, onDeath) {
  const { x, y, vx, vy, life, max, g, drag, alive, home, tx, ty, k, delay, floor } = p;
  const n = p.hi;
  for (let i = 0; i < n; i++) {
    if (!alive[i]) continue;
    if (delay[i] > 0) { delay[i] -= dt; continue; }
    life[i] += dt;
    if (home[i]) {
      // Critically damped spring toward target with stiffness ramping in after the pop-out phase.
      const t = life[i];
      if (t > 0.22) {
        k[i] = Math.min(k[i] + dt * 520, 260);
        const kk = k[i], c = 2 * Math.sqrt(kk);
        const dx = tx[i] - x[i], dy = ty[i] - y[i];
        vx[i] += (kk * dx - c * vx[i]) * dt;
        vy[i] += (kk * dy - c * vy[i]) * dt;
        if (dx * dx + dy * dy < 196 || t > 1.8) { onDeath && onDeath(i, true); kill(p, i); continue; }
      } else {
        vy[i] += 600 * dt; const d = 1 - 3 * dt; vx[i] *= d; vy[i] *= d;
      }
    } else {
      vy[i] += g[i] * dt;
      if (drag[i]) { const d = Math.max(0, 1 - drag[i] * dt); vx[i] *= d; vy[i] *= d; }
    }
    x[i] += vx[i] * dt; y[i] += vy[i] * dt;
    if (y[i] > floor[i] && vy[i] > 0) { y[i] = floor[i]; vy[i] *= -0.32; vx[i] *= 0.55; p.vr[i] *= 0.5; if (vy[i] > -12) vy[i] = 0; }
    p.rot[i] += p.vr[i] * dt;
    if (life[i] >= max[i]) { onDeath && onDeath(i, false); kill(p, i); }
  }
}
