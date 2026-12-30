// Depth ordering for multi-tile and stacked iso boxes.
// Items: {vx0,vx1,vy0,vy1,z0,z1, bx0,by0,bx1,by1 (screen bbox, world px)}. Only screen-overlapping pairs need an order;
// we find them via a coarse bin grid and topologically sort the "behind" relation (Kahn, ties → painter key).

/** true if a must be drawn before b (a is behind b). Assumes footprints don't interpenetrate. */
export function behind(a, b) {
  const E = 1e-6;
  if (a.vx1 <= b.vx0 + E) return true;
  if (b.vx1 <= a.vx0 + E) return false;
  if (a.vy1 <= b.vy0 + E) return true;
  if (b.vy1 <= a.vy0 + E) return false;
  // footprints overlap → stacked
  if (a.z1 <= b.z0 + E) return true;
  if (b.z1 <= a.z0 + E) return false;
  return painterKey(a) < painterKey(b);
}
export const painterKey = (a) => (a.vx0 + a.vx1 + a.vy0 + a.vy1) * 0.5 + a.z0 * 0.01;

const overlap = (a, b) => a.bx0 < b.bx1 && b.bx0 < a.bx1 && a.by0 < b.by1 && b.by0 < a.by1;

/** Sort items in place into a valid draw order and set item.order. Returns {ms, edges}. */
export function depthSort(items, bin = 384) {
  const t0 = performance.now();
  const n = items.length;
  items.sort((a, b) => painterKey(a) - painterKey(b));
  for (let i = 0; i < n; i++) items[i]._i = i;
  const bins = new Map();
  for (const it of items) {
    const x0 = Math.floor(it.bx0 / bin), x1 = Math.floor(it.bx1 / bin), y0 = Math.floor(it.by0 / bin), y1 = Math.floor(it.by1 / bin);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const k = x * 73856093 ^ y * 19349663; let a = bins.get(k); if (!a) bins.set(k, a = []); a.push(it._i); }
  }
  const outs = new Array(n); const indeg = new Int32Array(n);
  for (let i = 0; i < n; i++) outs[i] = [];
  const seen = new Set(); let edges = 0;
  for (const a of bins.values()) {
    for (let p = 0; p < a.length; p++) for (let q = p + 1; q < a.length; q++) {
      const i = a[p], j = a[q];
      const lo = i < j ? i : j, hi = i < j ? j : i, key = lo * n + hi;
      if (seen.has(key)) continue; seen.add(key);
      const A = items[i], B = items[j];
      if (!overlap(A, B)) continue;
      if (behind(A, B)) { outs[i].push(j); indeg[j]++; } else { outs[j].push(i); indeg[i]++; }
      edges++;
    }
  }
  // Kahn with a min-heap on painter index (keeps near-painter order, deterministic)
  const heap = []; const push = (v) => { heap.push(v); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p] <= heap[c]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l] < heap[m]) m = l; if (r < heap.length && heap[r] < heap[m]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  for (let i = 0; i < n; i++) if (!indeg[i]) push(i);
  const order = []; const done = new Uint8Array(n);
  while (order.length < n) {
    if (!heap.length) { for (let i = 0; i < n; i++) if (!done[i]) { indeg[i] = 0; push(i); break; } } // cycle breaker
    const i = pop(); if (done[i]) continue; done[i] = 1; order.push(i);
    for (const j of outs[i]) if (--indeg[j] === 0 && !done[j]) push(j);
  }
  const sorted = order.map((i) => items[i]);
  for (let k = 0; k < n; k++) { items[k] = sorted[k]; items[k].order = k; }
  return { ms: +(performance.now() - t0).toFixed(1), edges };
}
