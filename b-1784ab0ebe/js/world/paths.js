// Path graph over walkable tiles: reachability from spawns, seat/service access, cached BFS distance fields.
// Everything is rebuilt lazily after the grid version changes (edit → invalidate).
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function createPaths(grid, opts = {}) {
  const chainDepth = () => (typeof opts.chainDepth === 'function' ? opts.chainDepth() : opts.chainDepth) ?? 3;
  let version = -1;
  let walk = null;          // Uint8Array W*H
  let reach = null;         // Int32Array distance from nearest spawn (-1 = unreachable)
  let spawns = [];          // [{uid, tiles:[idx], rec}]
  let seatInfo = new Map(); // uid -> {reachable, access: idx|-1, seats}
  let serviceList = [];     // [{uid,id,type,rate,price,reachable,access}]
  let reachSeats = 0, allSeats = 0;
  const fields = new Map(); // key -> Int32Array
  const stats = { rebuilds: 0, fieldBuilds: 0, lastMs: 0 };

  function bfs(sources) {
    const W = grid.W, H = grid.H, n = W * H;
    const d = new Int32Array(n).fill(-1);
    const q = new Int32Array(n); let qh = 0, qt = 0;
    for (const s of sources) if (s >= 0 && s < n && walk[s] && d[s] < 0) { d[s] = 0; q[qt++] = s; }
    while (qh < qt) {
      const i = q[qh++], x = i % W, y = (i / W) | 0, nd = d[i] + 1;
      if (x + 1 < W) { const j = i + 1; if (walk[j] && d[j] < 0) { d[j] = nd; q[qt++] = j; } }
      if (x > 0) { const j = i - 1; if (walk[j] && d[j] < 0) { d[j] = nd; q[qt++] = j; } }
      if (y + 1 < H) { const j = i + W; if (walk[j] && d[j] < 0) { d[j] = nd; q[qt++] = j; } }
      if (y > 0) { const j = i - W; if (walk[j] && d[j] < 0) { d[j] = nd; q[qt++] = j; } }
    }
    stats.fieldBuilds++;
    return d;
  }

  /** Walkable tiles touching a piece's footprint (incl. its own tiles if walkable). */
  function accessTiles(r) {
    const W = grid.W, out = [];
    for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
      const inside = x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
      const corner = (x < r.x || x >= r.x + r.w) && (y < r.y || y >= r.y + r.h);
      if (corner || !grid.inBounds(x, y)) continue;
      if (inside && !r.kind.walkable) continue;
      const i = y * W + x; if (walk[i]) out.push(i);
    }
    return out;
  }

  function rebuild() {
    const t0 = performance.now();
    version = grid.version; fields.clear(); stats.rebuilds++;
    const W = grid.W, H = grid.H;
    walk = new Uint8Array(W * H);
    for (const r of grid.pieces.values()) if (r.kind.walkable && r.z === 0 && !r.building && !r.kind.overPitch)
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (grid.inBounds(x, y)) walk[y * W + x] = 1;
    spawns = [];
    for (const r of grid.pieces.values()) if (r.kind.spawn && !r.building) {
      const tiles = r.kind.walkable ? [] : accessTiles(r);
      if (r.kind.walkable) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (grid.inBounds(x, y)) tiles.push(y * W + x);
      spawns.push({ uid: r.uid, rec: r, tiles });
    }
    reach = bfs(spawns.flatMap((s) => s.tiles));
    // seats: ground pieces by adjacency to a reached walkway, then chains through neighbouring ground seat pieces
    // (fans shuffle along the rows, up to chainDepth pieces), then stacked pieces inherit from the piece below.
    seatInfo = new Map(); reachSeats = 0; allSeats = 0;
    const recs = [...grid.pieces.values()].filter((r) => !r.kind.overPitch);
    const infoOf = new Map();
    const q = [];
    for (const r of recs) {
      if (r.z > 0 || r.building) continue;
      if (!(r.kind.seats > 0 || r.kind.stackable)) continue;
      let best = -1, bd = Infinity;
      for (const i of accessTiles(r)) if (reach[i] >= 0 && reach[i] < bd) { bd = reach[i]; best = i; }
      if (best >= 0) { const inf = { reachable: true, access: best, seats: r.kind.seats, chain: 0, dist: bd }; infoOf.set(r.uid, inf); if (r.kind.seats > 0) q.push(r); }
    }
    const depth = chainDepth();
    for (let qi = 0; qi < q.length; qi++) {
      const r = q[qi], inf = infoOf.get(r.uid); if (inf.chain >= depth) continue;
      for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
        const edge = (x < r.x || x >= r.x + r.w) !== (y < r.y || y >= r.y + r.h); if (!edge) continue;
        const a = grid.at(x, y); if (!a || !a.length) continue;
        const b = grid.pieces.get(a[0]);
        if (!b || b.z > 0 || b.building || !(b.kind.seats > 0) || b.kind.stacks || infoOf.has(b.uid)) continue;
        infoOf.set(b.uid, { reachable: true, access: inf.access, seats: b.kind.seats, chain: inf.chain + 1, dist: inf.dist + 1, via: r.uid });
        q.push(b);
      }
    }
    const stacked = recs.filter((r) => r.z > 0).sort((a, b) => a.z - b.z);
    for (const r of stacked) {
      if (r.building) continue;
      let found = null;
      for (let y = r.y; y < r.y + r.h && !found; y++) for (let x = r.x; x < r.x + r.w && !found; x++) {
        const a = grid.at(x, y) || []; const k = a.indexOf(r.uid);
        if (k > 0) { const below = infoOf.get(a[k - 1]); if (below) found = below; }
      }
      if (found) infoOf.set(r.uid, { reachable: true, access: found.access, seats: r.kind.seats, chain: found.chain, dist: found.dist + 1, upper: true });
    }
    for (const r of recs) if (r.kind.seats > 0) {
      const inf = infoOf.get(r.uid) || { reachable: false, access: -1, seats: r.kind.seats, chain: -1, dist: -1 };
      seatInfo.set(r.uid, inf); allSeats += r.kind.seats; if (inf.reachable) reachSeats += r.kind.seats;
    }
    serviceList = [];
    for (const r of grid.pieces.values()) if (r.kind.services.length && !r.building && !r.kind.overPitch) {
      let best = -1, bd = Infinity;
      for (const i of accessTiles(r)) if (reach[i] >= 0 && reach[i] < bd) { bd = reach[i]; best = i; }
      for (const sv of r.kind.services) serviceList.push({ uid: r.uid, id: r.id, type: sv.type, rate: sv.rate, price: sv.price, reachable: best >= 0, access: best, x: r.x, y: r.y });
    }
    stats.lastMs = +(performance.now() - t0).toFixed(2);
  }
  const ensure = () => { if (version !== grid.version || !walk) rebuild(); };

  const api = {
    stats,
    ensure,
    get version() { ensure(); return version; },
    walk() { ensure(); return walk; },
    reach() { ensure(); return reach; },
    spawns() { ensure(); return spawns; },
    seatInfo(uid) { ensure(); return seatInfo.get(uid) || null; },
    seats() { ensure(); return seatInfo; },
    reachableSeats() { ensure(); return reachSeats; },
    totalSeats() { ensure(); return allSeats; },
    services() { ensure(); return serviceList; },
    /** Distance field from a set of tile indices (cached by key until the next edit). */
    field(key, sourcesFn) {
      ensure();
      let f = fields.get(key);
      if (!f) { f = bfs(sourcesFn()); fields.set(key, f); if (fields.size > 64) fields.delete(fields.keys().next().value); }
      return f;
    },
    spawnField(uid) { return api.field('spawn:' + uid, () => (spawns.find((s) => s.uid === uid) || { tiles: [] }).tiles); },
    serviceField(type) { return api.field('svc:' + type, () => serviceList.filter((s) => s.type === type && s.reachable).map((s) => s.access)); },
    exitField() { return api.field('exit', () => spawns.flatMap((s) => s.tiles)); },
    /** Route (tile indices) from the field's source to `target`, by descending the field from the target. */
    routeTo(field, target) {
      if (target < 0 || !field || field[target] < 0) return null;
      const W = grid.W, out = [target]; let i = target, guard = field[target] + 2;
      while (field[i] > 0 && guard-- > 0) {
        const x = i % W, y = (i / W) | 0; let nx = -1;
        for (const [dx, dy] of N4) { const xx = x + dx, yy = y + dy; if (!grid.inBounds(xx, yy)) continue; const j = yy * W + xx; if (field[j] >= 0 && field[j] < field[i]) { nx = j; break; } }
        if (nx < 0) break; out.push(nx); i = nx;
      }
      return out.reverse();
    },
    /** Route from `from` down a field to its nearest source. */
    routeFrom(field, from) { const r = api.routeTo(field, from); return r ? r.reverse() : null; },
    invalidate() { version = -1; },
  };
  return api;
}
