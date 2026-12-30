// GeoBuilder: tiny procedural mesh writer (non-indexed, flat normals, vertex colours, uv in METRES unless given).
// All builder geometry has the same attribute set (position, normal, color, uv) so CORE3D can merge per chunk.
import * as THREE from '../core/three.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3();
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
const colCache = new Map();
export const C = (hex) => { let c = colCache.get(hex); if (!c) colCache.set(hex, c = new THREE.Color(hex)); return c.clone(); };
export const mix = (a, b, t) => (typeof a === 'string' ? C(a) : a.clone()).lerp(typeof b === 'string' ? C(b) : b, t);
export const shade = (c, f) => (typeof c === 'string' ? C(c) : c.clone()).multiplyScalar(f);

export class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.m = new THREE.Matrix4(); this.nm = new THREE.Matrix3(); this.stack = []; }
  setMatrix(m) { this.m.copy(m); this.nm.getNormalMatrix(this.m); return this; }
  push(m) { this.stack.push(this.m.clone()); this.m.multiply(m); this.nm.getNormalMatrix(this.m); return this; }
  pop() { this.m.copy(this.stack.pop()); this.nm.getNormalMatrix(this.m); return this; }
  /** translate + yaw helper */
  at(x, y, z, yaw = 0) { return this.push(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw))); }
  get empty() { return this.p.length === 0; }
  get triCount() { return this.p.length / 9; }

  /** Quad a-b-c-d. expN = expected outward normal (local; winding is fixed to match). cols: Color or [4]. uvs: [[u,v]×4]. */
  quad(a, b, c, d, expN, cols, uvs) {
    const A = a.clone().applyMatrix4(this.m), B = b.clone().applyMatrix4(this.m), Cc = c.clone().applyMatrix4(this.m), D = d.clone().applyMatrix4(this.m);
    _e.copy(expN).applyMatrix3(this.nm).normalize();
    _n.subVectors(B, A).cross(_b.subVectors(Cc, A));
    if (_n.lengthSq() < 1e-14) _n.subVectors(Cc, A).cross(_b.subVectors(D, A));
    if (_n.lengthSq() < 1e-14) return this;
    _n.normalize();
    let P = [A, B, Cc, D], K = Array.isArray(cols) ? cols : [cols, cols, cols, cols], U = uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
    if (_n.dot(_e) < 0) { P = [A, D, Cc, B]; K = [K[0], K[3], K[2], K[1]]; U = [U[0], U[3], U[2], U[1]]; _n.negate(); }
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = P[i], k = K[i]; this.p.push(p.x, p.y, p.z); this.n.push(_n.x, _n.y, _n.z); this.c.push(k.r, k.g, k.b); this.uv.push(U[i][0], U[i][1]);
    }
    return this;
  }
  tri(a, b, c, expN, col, uvs) {
    const A = a.clone().applyMatrix4(this.m), B = b.clone().applyMatrix4(this.m), Cc = c.clone().applyMatrix4(this.m);
    _e.copy(expN).applyMatrix3(this.nm).normalize();
    _n.subVectors(B, A).cross(_b.subVectors(Cc, A)); if (_n.lengthSq() < 1e-14) return this; _n.normalize();
    let P = [A, B, Cc], K = Array.isArray(col) ? col : [col, col, col], U = uvs || [[0, 0], [1, 0], [0.5, 1]];
    if (_n.dot(_e) < 0) { P = [A, Cc, B]; K = [K[0], K[2], K[1]]; U = [U[0], U[2], U[1]]; _n.negate(); }
    for (let i = 0; i < 3; i++) { const p = P[i], k = K[i]; this.p.push(p.x, p.y, p.z); this.n.push(_n.x, _n.y, _n.z); this.c.push(k.r, k.g, k.b); this.uv.push(U[i][0], U[i][1]); }
    return this;
  }
  /** Axis-aligned box centred (x,y,z), size sx,sy,sz. uv in metres per face (u horizontal, v vertical).
   *  o.faces: string subset of 'tbnsew' (top, bottom, north -z, south +z, east +x, west -x); o.ao: darken the base of the sides. o.uv0: [u,v] offset. */
  box(x, y, z, sx, sy, sz, col, o = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, f = o.faces || 'tnsew' + (o.bottom ? 'b' : '');
    const P = (a, b, c) => V(x + a * hx, y + b * hy, z + c * hz);
    const ao = o.ao ?? 0.82, base = col, low = shade(col, ao), K = [low, low, base, base];
    const u0 = o.uv0 ? o.uv0[0] : 0, v0 = o.uv0 ? o.uv0[1] : y - hy, us = o.uvs || 1;
    const uvR = (w, h) => [[u0, v0], [u0 + w * us, v0], [u0 + w * us, v0 + h * us], [u0, v0 + h * us]];
    const topCol = o.top || col;
    if (f.includes('t')) this.quad(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), V(0, 1, 0), topCol, [[(x - hx) * us, (z - hz) * us], [(x + hx) * us, (z - hz) * us], [(x + hx) * us, (z + hz) * us], [(x - hx) * us, (z + hz) * us]]);
    if (f.includes('b')) this.quad(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), V(0, -1, 0), shade(col, 0.6));
    if (f.includes('s')) this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), V(0, 0, 1), K, uvR(sx, sy));
    if (f.includes('n')) this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), V(0, 0, -1), K, uvR(sx, sy));
    if (f.includes('e')) this.quad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), V(1, 0, 0), K, uvR(sz, sy));
    if (f.includes('w')) this.quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), V(-1, 0, 0), K, uvR(sz, sy));
    return this;
  }
  /** Box from min/max corners. */
  boxMM(x0, y0, z0, x1, y1, z1, col, o) { return this.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), col, o); }
  /** Vertical face only (decal plane) facing +z after the current matrix, centred (x,y,z), uv = explicit atlas rect [u0,v0,u1,v1]. */
  panel(x, y, z, w, h, col, uvRect, nrm = V(0, 0, 1)) {
    const hw = w / 2, hh = h / 2;
    let a, b, c, d;
    if (Math.abs(nrm.z) > 0.5) { const s = Math.sign(nrm.z); a = V(x - hw * s, y - hh, z); b = V(x + hw * s, y - hh, z); c = V(x + hw * s, y + hh, z); d = V(x - hw * s, y + hh, z); }
    else if (Math.abs(nrm.x) > 0.5) { const s = Math.sign(nrm.x); a = V(x, y - hh, z + hw * s); b = V(x, y - hh, z - hw * s); c = V(x, y + hh, z - hw * s); d = V(x, y + hh, z + hw * s); }
    else { a = V(x - hw, y, z + hh); b = V(x + hw, y, z + hh); c = V(x + hw, y, z - hh); d = V(x - hw, y, z - hh); }
    const [u0, v0, u1, v1] = uvRect || [0, 0, 1, 1];
    return this.quad(a, b, c, d, nrm, col, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  }
  /** n-gon prism (cylinder) axis y, centre (x,z), from y0 to y1, radius r (or [r0,r1] tapered). */
  cyl(x, z, y0, y1, r, n, col, o = {}) {
    const [r0, r1] = Array.isArray(r) ? r : [r, r], top = o.top !== false, ph = o.phase || 0;
    const lo = shade(col, o.ao ?? 0.85);
    for (let i = 0; i < n; i++) {
      const a0 = ph + (i / n) * Math.PI * 2, a1 = ph + ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const p00 = V(x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0), p10 = V(x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0);
      const p01 = V(x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1), p11 = V(x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1);
      const u = (k) => (k / n) * Math.PI * 2 * Math.max(r0, r1);
      this.quad(p00, p10, p11, p01, V(Math.cos(am), (r0 - r1) / Math.max(0.01, y1 - y0), Math.sin(am)), [lo, lo, col, col], [[u(i), y0], [u(i + 1), y0], [u(i + 1), y1], [u(i), y1]]);
      if (top && r1 > 0.001) this.tri(V(x, y1, z), p01, p11, V(0, 1, 0), o.topCol || col);
      if (o.bottom && r0 > 0.001) this.tri(V(x, y0, z), p00, p10, V(0, -1, 0), lo);
    }
    return this;
  }
  /** Tube (n-gon) between two points a→b, radius r. */
  tube(a, b, r, n, col, o = {}) {
    const d = _a.subVectors(b, a), len = d.length(); if (len < 1e-6) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
    const m = new THREE.Matrix4().compose(a, q, V(1, 1, 1));
    this.push(m); this.cyl(0, 0, 0, len, r, n, col, { top: o.caps ?? false, ao: 1 }); this.pop();
    return this;
  }
  /** Square beam a→b, width w (horizontal) × h. */
  beam(a, b, w, h, col) {
    const d = _a.subVectors(b, a), len = d.length(); if (len < 1e-6) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.clone().normalize());
    this.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
    this.box(0, 0, 0, w, h, len, col, { faces: 'tbew' + 'ns', ao: 1 });
    this.pop(); return this;
  }
  /** Extrude a 2D polygon in the x/z plane (CCW seen from above or any; fixed by expN) from y0 to y1. */
  extrude(poly, y0, y1, col, o = {}) {
    const n = poly.length, topCol = o.top || col, lo = shade(col, o.ao ?? 0.85);
    let ccw = 0; for (let i = 0; i < n; i++) { const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % n]; ccw += (x1 - x0) * (z1 + z0); }
    const cx = poly.reduce((s, p) => s + p[0], 0) / n, cz = poly.reduce((s, p) => s + p[1], 0) / n;
    let u = 0;
    for (let i = 0; i < n; i++) {
      const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % n], L = Math.hypot(x1 - x0, z1 - z0);
      const mx = (x0 + x1) / 2 - cx, mz = (z0 + z1) / 2 - cz;
      let nx = z1 - z0, nz = -(x1 - x0); if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      if (o.sides !== false) this.quad(V(x0, y0, z0), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z0), V(nx, 0, nz), [lo, lo, col, col], [[u, y0], [u + L, y0], [u + L, y1], [u, y1]]);
      u += L;
    }
    if (o.cap !== false) {
      const tris = THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), []);
      for (const [i, j, k] of tris) {
        this.tri(V(poly[i][0], y1, poly[i][1]), V(poly[j][0], y1, poly[j][1]), V(poly[k][0], y1, poly[k][1]), V(0, 1, 0), topCol, [[poly[i][0], poly[i][1]], [poly[j][0], poly[j][1]], [poly[k][0], poly[k][1]]]);
        if (o.bottom) this.tri(V(poly[i][0], y0, poly[i][1]), V(poly[j][0], y0, poly[j][1]), V(poly[k][0], y0, poly[k][1]), V(0, -1, 0), lo);
      }
    }
    void ccw; return this;
  }
  /** Gable roof over a rectangle (x along ridge), eaves at y0, ridge at y1, overhang ov. */
  gable(x, z, L, D, y0, y1, col, ov = 0.3) {
    const hx = L / 2 + ov, hz = D / 2 + ov, r = V(0, 0, 0);
    const a = V(x - hx, y0, z + hz), b = V(x + hx, y0, z + hz), c = V(x + hx, y1, z), d = V(x - hx, y1, z);
    const e = V(x - hx, y0, z - hz), f = V(x + hx, y0, z - hz);
    const sl = Math.hypot(hz, y1 - y0);
    this.quad(a, b, c, d, V(0, hz, y1 - y0), col, [[x - hx, 0], [x + hx, 0], [x + hx, sl], [x - hx, sl]]);
    this.quad(f, e, d, c, V(0, hz, -(y1 - y0)), shade(col, 0.95), [[x + hx, 0], [x - hx, 0], [x - hx, sl], [x + hx, sl]]);
    void r; return this;
  }
  /** Gable end triangles (wall colour). */
  gableEnds(x, z, L, D, y0, y1, col) {
    for (const s of [-1, 1]) this.tri(V(x + s * L / 2, y0, z - D / 2), V(x + s * L / 2, y0, z + D / 2), V(x + s * L / 2, y1, z), V(s, 0, 0), col, [[z - D / 2, y0], [z + D / 2, y0], [z, y1]]);
    return this;
  }
  /** Low-poly sphere/ellipsoid (icosahedron detail 1) at c with radii rx, ry, rz, colour jitter fn optional. */
  blob(c, rx, ry, rz, col, detail = 1, jit) {
    const g = new THREE.IcosahedronGeometry(1, detail), pos = g.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      const P = [0, 1, 2].map((k) => V(pos.getX(i + k) * rx + c.x, pos.getY(i + k) * ry + c.y, pos.getZ(i + k) * rz + c.z));
      const m = P[0].clone().add(P[1]).add(P[2]).divideScalar(3).sub(c);
      const k = jit ? jit(m) : col;
      this.tri(P[0], P[1], P[2], m, k);
    }
    g.dispose(); return this;
  }
  /** Smooth ellipsoid lobe (radial normals): reads as soft foliage. colFn(nLocal) → Color. jitter displaces vertices (deterministic). */
  blobSmooth(c, rx, ry, rz, colFn, detail = 2, jitter = 0, seed = 1) {
    const g = new THREE.IcosahedronGeometry(1, detail), pos = g.attributes.position, nrm = new THREE.Vector3(), P = new THREE.Vector3();
    const disp = (v) => { const h = Math.sin(v.x * 12.9898 * seed + v.y * 78.233 + v.z * 37.719) * 43758.5453; return 1 + jitter * ((h - Math.floor(h)) - 0.5); };
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)), d = disp(v);
      P.set(c.x + v.x * rx * d, c.y + v.y * ry * d, c.z + v.z * rz * d).applyMatrix4(this.m);
      nrm.set(v.x / rx, v.y / ry, v.z / rz).normalize().applyMatrix3(this.nm).normalize();
      const k = colFn(v);
      this.p.push(P.x, P.y, P.z); this.n.push(nrm.x, nrm.y, nrm.z); this.c.push(k.r, k.g, k.b); this.uv.push(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    }
    g.dispose(); return this;
  }
  /** Append another builder's raw data (already transformed). */
  append(o) { this.p.push(...o.p); this.n.push(...o.n); this.c.push(...o.c); this.uv.push(...o.uv); return this; }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Concatenate non-indexed geometries with identical attribute sets (position/normal/color/uv), optionally transformed. */
export function mergeGeos(list) {
  const items = list.filter((x) => x && x.geo && x.geo.attributes.position.count);
  if (!items.length) return null;
  const names = ['position', 'normal', 'color', 'uv'], sizes = [3, 3, 3, 2];
  let total = 0; for (const it of items) total += it.geo.attributes.position.count;
  const arrs = sizes.map((s) => new Float32Array(total * s));
  let off = 0; const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const { geo, m } of items) {
    const n = geo.attributes.position.count;
    if (m) nm.getNormalMatrix(m);
    names.forEach((name, k) => {
      const a = geo.attributes[name], s = sizes[k], out = arrs[k];
      if (!a) return;
      for (let i = 0; i < n; i++) {
        if (m && name === 'position') { v.fromBufferAttribute(a, i).applyMatrix4(m); out[(off + i) * 3] = v.x; out[(off + i) * 3 + 1] = v.y; out[(off + i) * 3 + 2] = v.z; }
        else if (m && name === 'normal') { v.fromBufferAttribute(a, i).applyMatrix3(nm).normalize(); out[(off + i) * 3] = v.x; out[(off + i) * 3 + 1] = v.y; out[(off + i) * 3 + 2] = v.z; }
        else for (let j = 0; j < s; j++) out[(off + i) * s + j] = a.array[i * s + j];
      }
    });
    off += n;
  }
  const g = new THREE.BufferGeometry();
  names.forEach((name, k) => g.setAttribute(name, new THREE.BufferAttribute(arrs[k], sizes[k])));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
