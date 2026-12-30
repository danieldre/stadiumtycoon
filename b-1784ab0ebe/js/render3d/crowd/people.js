// Low-poly people for instancing. One rest pose (standing, feet at y=0, facing +Z, metres); every vertex carries
// a body segment (aSeg) and a colour part (aPart) so the vertex shader (rig.js) can sit/walk/jump/raise arms, and
// colour each part from per-instance attributes. Hidden parts (flag, raised scarf, neck scarf) collapse in the shader.
import * as THREE from './three.js';

export const SEG = { SHIN_L: 0, SHIN_R: 1, THIGH_L: 2, THIGH_R: 3, PELVIS: 4, TORSO: 5, HEAD: 6, ARM_L: 7, ARM_R: 8, SCARF_UP: 9, FLAG: 10 };
export const PART = { SHIRT: 0, PANTS: 1, SKIN: 2, HAIR: 3, SCARF: 4, SHOE: 5, POLE: 6, CLOTH: 7, NECKSCARF: 8 };
// pivots (rest pose) shared with rig.js
export const RIG = { hipY: 0.93, kneeY: 0.48, shoulderY: 1.45, shoulderX: 0.255, handY: 0.88, legX: 0.1, seatY: 0.46 };

class Builder {
  constructor() { this.p = []; this.n = []; this.seg = []; this.part = []; this.u = []; this.idx = []; }
  quad(a, b, c, d, nrm, seg, part, u = [0, 0, 0, 0]) {
    const i = this.p.length / 3;
    for (const [k, v] of [a, b, c, d].entries()) { this.p.push(...v); this.n.push(...nrm); this.seg.push(seg); this.part.push(part); this.u.push(u[k]); }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  /** axis-aligned box centred at (cx, cy, cz). o: {bottom:false, top: partOverride, uFromX: [x0, x1]} */
  box(cx, cy, cz, w, h, d, seg, part, o = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const U = (x) => (o.uFromX ? (x - o.uFromX[0]) / (o.uFromX[1] - o.uFromX[0]) : 0);
    const P = part;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], seg, o.front ?? P, [U(x0), U(x1), U(x1), U(x0)]);   // front
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], seg, o.back ?? P, [U(x1), U(x0), U(x0), U(x1)]);  // back
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], seg, P, [U(x1), U(x1), U(x1), U(x1)]);          // right
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], seg, P, [U(x0), U(x0), U(x0), U(x0)]);         // left
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], seg, o.top ?? P, [U(x0), U(x1), U(x1), U(x0)]);    // top
    if (o.bottom !== false) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], seg, P, [U(x0), U(x1), U(x1), U(x0)]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aSeg', new THREE.Float32BufferAttribute(this.seg, 1));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('aU', new THREE.Float32BufferAttribute(this.u, 1));
    g.setIndex(this.idx);
    return g;
  }
}

function flag(b, cloth = 6) {
  // anchored at the right hand (origin), pole up, cloth to the side (+x), subdivided for the wave
  b.box(0, 1.0, 0, 0.035, 2.4, 0.035, SEG.FLAG, PART.POLE, { bottom: false });
  const W = 0.95, y0 = 1.55, y1 = 2.18;
  for (let i = 0; i < cloth; i++) {
    const xa = 0.02 + (i / cloth) * W, xb = 0.02 + ((i + 1) / cloth) * W, ua = (i / cloth), ub = (i + 1) / cloth;
    b.quad([xa, y0, 0.01], [xb, y0, 0.01], [xb, y1, 0.01], [xa, y1, 0.01], [0, 0, 1], SEG.FLAG, PART.CLOTH, [ua, ub, ub, ua]);
    b.quad([xb, y0, -0.01], [xa, y0, -0.01], [xa, y1, -0.01], [xb, y1, -0.01], [0, 0, -1], SEG.FLAG, PART.CLOTH, [ub, ua, ua, ub]);
  }
}

/** LOD 0: ~17 boxes, legs/arms jointed, hair, hands, shoes, neck scarf, raised scarf, flag (≈ 400 verts). */
export function personHi() {
  const b = new Builder(), R = RIG, nb = { bottom: false };
  for (const s of [-1, 1]) {
    const shin = s < 0 ? SEG.SHIN_L : SEG.SHIN_R, thigh = s < 0 ? SEG.THIGH_L : SEG.THIGH_R, arm = s < 0 ? SEG.ARM_L : SEG.ARM_R;
    b.box(s * R.legX, 0.04, 0.035, 0.12, 0.08, 0.24, shin, PART.SHOE);
    b.box(s * R.legX, 0.28, 0, 0.12, 0.41, 0.13, shin, PART.PANTS, nb);
    b.box(s * R.legX, 0.705, 0.005, 0.155, 0.47, 0.175, thigh, PART.PANTS, nb);
    b.box(s * R.shoulderX, 1.205, 0, 0.105, 0.52, 0.12, arm, PART.SHIRT, { bottom: false });
    b.box(s * R.shoulderX, 0.905, 0.005, 0.085, 0.09, 0.095, arm, PART.SKIN, nb);
  }
  b.box(0, 0.93, 0, 0.35, 0.16, 0.2, SEG.PELVIS, PART.PANTS, nb);
  b.box(0, 1.215, 0, 0.41, 0.51, 0.235, SEG.TORSO, PART.SHIRT, nb);
  b.box(0, 1.44, 0.005, 0.3, 0.11, 0.27, SEG.TORSO, PART.NECKSCARF, nb);
  b.box(0, 1.62, 0.005, 0.19, 0.26, 0.21, SEG.HEAD, PART.SKIN, { bottom: false, top: PART.HAIR, back: PART.HAIR });
  b.box(0, 1.765, -0.008, 0.205, 0.04, 0.225, SEG.HEAD, PART.HAIR, nb);
  b.box(0, 0, 0, 0.84, 0.17, 0.025, SEG.SCARF_UP, PART.SCARF, { uFromX: [-0.42, 0.42] });
  flag(b, 6);
  return b.geometry();
}

/** LOD 1: 7 boxes, no bottoms, no flag (140 verts). Same rig, so it jumps/waves/sits exactly like LOD 0. */
export function personLo() {
  const b = new Builder(), R = RIG, nb = { bottom: false };
  b.box(0, 0.25, 0.01, 0.32, 0.5, 0.15, SEG.SHIN_L, PART.PANTS, nb);
  b.box(0, 0.71, 0, 0.34, 0.46, 0.18, SEG.THIGH_L, PART.PANTS, nb);
  b.box(0, 1.2, 0, 0.42, 0.56, 0.24, SEG.TORSO, PART.SHIRT, nb);
  b.box(-R.shoulderX, 1.18, 0, 0.1, 0.56, 0.11, SEG.ARM_L, PART.SHIRT, nb);
  b.box(R.shoulderX, 1.18, 0, 0.1, 0.56, 0.11, SEG.ARM_R, PART.SHIRT, nb);
  b.box(0, 1.62, 0, 0.2, 0.28, 0.22, SEG.HEAD, PART.SKIN, { bottom: false, top: PART.HAIR, back: PART.HAIR });
  b.box(0, 0, 0, 0.84, 0.17, 0.03, SEG.SCARF_UP, PART.SCARF, { uFromX: [-0.42, 0.42], bottom: false });
  return b.geometry();
}

/** Soft blob shadow quad (y = 0.02), uv in aU/aSeg. */
export function blobQuad(r = 0.42) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-r, 0.03, -r, r, 0.03, -r, r, 0.03, r, -r, 0.03, r], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
}
