// Roofs (look.kind 'roof', stacked on seats): metal = corrugated shed roof (Wellblech) or cantilever truss roof
// (Tribünendach), fabric = PTFE membrane vaults between arched ribs (Membrandach). Everything stays inside
// footprint × height (3.5 m); front = +z (pitch side). Adjacent roof pieces continue seamlessly.
import { V, C, shade } from '../geo.js';

export function buildRoof(o, def) {
  const L = o.L, D = o.D, H = o.H || 3.5, f = D / 2, b = -D / 2;
  if (def.look?.mat === 'fabric') return membrane(o, L, D, H);
  if (def.footprint[1] <= 1) return shed(o, L, D, H);
  return cantilever(o, L, D, H);
}

function shed(o, L, D, H) {
  const f = D / 2, b = -D / 2, yF = H * 0.92, yB = H * 0.45, y = (z) => yB + (yF - yB) * ((z - b) / D);
  const steel = C('#4f5761'), sheet = C('#b7bcc1');
  // corrugated deck (uv along the slope, ribs run front-back)
  const sl = Math.hypot(D, yF - yB);
  o.b('corrugated').quad(V(-L / 2, y(b), b), V(L / 2, y(b), b), V(L / 2, y(f), f), V(-L / 2, y(f), f), V(0, 1, 0), sheet, [[0, 0], [L, 0], [L, sl], [0, sl]].map(([u, v]) => [v, u]));
  // rafters + purlins + front beam, rust-streaked edge, back brackets
  for (let u = -L / 2 + 0.3; u <= L / 2 - 0.29; u += (L - 0.6) / Math.max(1, Math.round(L / 3.75))) o.b('metal').beam(V(u, y(b) - 0.18, b + 0.1), V(u, y(f) - 0.18, f - 0.1), 0.12, 0.3, steel);
  for (const t of [0.15, 0.5, 0.85]) { const z = b + D * t; o.b('metal').beam(V(-L / 2, y(z) - 0.08, z), V(L / 2, y(z) - 0.08, z), 0.08, 0.14, steel); }
  o.b('paint').box(0, y(f) - 0.25, f - 0.06, L, 0.5, 0.12, C('#e9e6df'));
  o.b('metal').box(0, y(b) - 0.06, b + 0.05, L, 0.16, 0.1, shade(steel, 0.8));
  for (let u = -L / 2 + 0.3; u <= L / 2; u += 3.75) o.b('metal').beam(V(u, 0, b + 0.15), V(u, y(b) - 0.2, b + 0.15), 0.14, 0.14, steel);
}

function cantilever(o, L, D, H) {
  const f = D / 2, b = -D / 2, yB = H * 0.2, yF = H * 0.6, y = (z) => yB + (yF - yB) * ((z - b) / D);
  const deck = C('#eef0f2'), steel = C('#e6e9ed'), zg = f - Math.min(3.5, D * 0.3);
  o.b('corrugated').quad(V(-L / 2, y(b), b), V(L / 2, y(b), b), V(L / 2, y(zg), zg), V(-L / 2, y(zg), zg), V(0, 1, 0), deck, [[0, 0], [0, L], [D, L], [D, 0]]);
  o.b('glassT').quad(V(-L / 2, y(zg), zg), V(L / 2, y(zg), zg), V(L / 2, y(f), f), V(-L / 2, y(f), f), V(0, 1, 0), C('#e4eef4'));
  // underside (soffit) slightly darker so the roof reads from below/behind
  o.b('paint').quad(V(-L / 2, y(b) - 0.06, b), V(L / 2, y(b) - 0.06, b), V(L / 2, y(zg) - 0.06, zg), V(-L / 2, y(zg) - 0.06, zg), V(0, -1, 0), C('#a9b1ba'));
  o.b('paint').box(0, y(f) - 0.1, f - 0.2, L, 0.5, 0.4, C('#f4f5f7'));         // front gutter / fascia
  o.b('paint').box(0, y(b) - 0.05, b + 0.2, L, 0.4, 0.4, C('#d9dcdf'));
  for (let u = -L / 2 + 1.5; u < L / 2; u += 3) o.b('lamp').box(u, y(f) - 0.56, f - 0.25, 0.9, 0.02, 0.18, C('#ffffff'), { faces: 'b', bottom: true });
  // exposed cantilever trusses ABOVE the deck (top chord descends to the tip), every 7.5 m
  const m = o.b('metal'), top = (z) => y(z) + 0.2 + (H - 0.25 - y(b) - 0.2) * (1 - (z - b) / D) ** 1.3;
  const bays = Math.max(1, Math.round(L / 7.5));
  for (let k = 0; k <= bays; k++) {
    const u = -L / 2 + (k * L) / bays + (k === 0 ? 0.4 : k === bays ? -0.4 : 0);
    let pb = null, pt = null; const nodes = 7;
    for (let i = 0; i < nodes; i++) {
      const z = b + 0.3 + ((D - 0.6) * i) / (nodes - 1), B0 = V(u, y(z) + 0.12, z), T0 = V(u, top(z), z);
      m.tube(B0, T0, 0.06, 5, steel);
      if (pb) { m.tube(pb, B0, 0.13, 6, steel); m.tube(pt, T0, 0.13, 6, steel); m.tube(i & 1 ? pb : pt, i & 1 ? T0 : B0, 0.06, 5, steel); }
      pb = B0; pt = T0;
    }
    m.tube(V(u, 0, b + 0.3), V(u, top(b + 0.3), b + 0.3), 0.22, 8, steel); // rear mast
  }
  // longitudinal front + rear truss
  const zf = f - 0.6, y0 = y(zf) + 0.12, y1 = Math.min(H - 0.15, y0 + 0.9);
  m.tube(V(-L / 2, y0, zf), V(L / 2, y0, zf), 0.12, 6, steel); m.tube(V(-L / 2, y1, zf - 0.4), V(L / 2, y1, zf - 0.4), 0.12, 6, steel);
  for (let u = -L / 2, i = 0; u < L / 2 - 0.01; u += 2.5, i++) m.tube(V(u, i & 1 ? y1 : y0, i & 1 ? zf - 0.4 : zf), V(u + 2.5, i & 1 ? y0 : y1, i & 1 ? zf : zf - 0.4), 0.05, 4, steel);
  m.tube(V(-L / 2, top(b + 0.3), b + 0.3), V(L / 2, top(b + 0.3), b + 0.3), 0.1, 6, steel);
}

function membrane(o, L, D, H) {
  const f = D / 2, b = -D / 2, rib = C('#e9ecef'), mem = C('#f6f6f3');
  const yB = H * 0.22, yF = H * 0.55, bulge = H - yF - 0.25, base = (z) => yB + (yF - yB) * ((z - b) / D);
  const bays = Math.max(1, Math.round(L / 7.5)), bw = L / bays, nz = 10, nu = 6;
  // membrane vaults: each bay bulges up between the ribs (sin profile across, slight sag along)
  for (let k = 0; k < bays; k++) {
    const u0 = -L / 2 + k * bw;
    const P = (i, j) => { const z = b + (D * j) / nz, t = i / nu, u = u0 + bw * t; return V(u, base(z) + Math.sin(Math.PI * t) * bulge * (0.6 + 0.4 * Math.sin(Math.PI * j / nz)), z); };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nz; j++) {
      const a = P(i, j), c = P(i + 1, j), d = P(i + 1, j + 1), e = P(i, j + 1);
      const s = 0.86 + 0.14 * Math.sin(Math.PI * (i + 0.5) / nu);
      o.b('membrane').quad(a, c, d, e, V(0, 1, 0), shade(mem, s));
    }
  }
  // arched ribs (tubes) between bays + front compression ring + rear tie beam + back struts
  const m = o.b('metal');
  for (let k = 0; k <= bays; k++) {
    const u = -L / 2 + k * bw + (k === 0 ? 0.2 : k === bays ? -0.2 : 0);
    let prev = null;
    for (let j = 0; j <= nz; j++) { const z = b + (D * j) / nz, p = V(u, base(z) + 0.1 + 0.3 * Math.sin(Math.PI * j / nz), z); if (prev) m.tube(prev, p, 0.14, 6, rib); prev = p; }
    m.tube(V(u, 0, b + 0.35), V(u, base(b) + 0.2, b + 0.35), 0.25, 8, rib);
    m.tube(V(u, base(b) + 0.2, b + 0.35), V(u, H - 0.15, b + 1.4), 0.09, 6, rib);
    m.tube(V(u, H - 0.15, b + 1.4), V(u, base(f) + 0.2, f - 0.4), 0.04, 4, rib); // tension cable to the tip
  }
  m.tube(V(-L / 2, base(f) + 0.1, f - 0.35), V(L / 2, base(f) + 0.1, f - 0.35), 0.3, 10, rib);
  m.tube(V(-L / 2, base(b) + 0.15, b + 0.35), V(L / 2, base(b) + 0.15, b + 0.35), 0.2, 8, rib);
  m.tube(V(-L / 2, H - 0.15, b + 1.4), V(L / 2, H - 0.15, b + 1.4), 0.08, 6, rib);
  for (let u = -L / 2 + 1.5; u < L / 2; u += 3) o.b('lamp').box(u, base(f) - 0.35, f - 0.8, 1.0, 0.02, 0.2, C('#ffffff'), { faces: 'b', bottom: true });
}
