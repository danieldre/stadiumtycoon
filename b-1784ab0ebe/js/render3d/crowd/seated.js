// Seated + terrace crowd per chunk. Seat records come from ART3D's builders via ctx.seatSink → crowd.onChunk(id, seats).
// Per chunk: one instanced geometry (attributes sorted by a stable random rank) drawn with the LOD 0 or LOD 1 person,
// plus far "crowd cards" (one vertical quad per seat row, people drawn by the fragment shader from a small per-chunk
// texture). Fill per piece = fill texture slot (rank < fill → visible), instanceCount = the rank prefix that can be
// visible at all, so attendance changes never rebuild anything.
import * as THREE from './three.js';
import { personHi, personLo } from './people.js';
import { personMaterial, U, MAX_SLOTS, FILL_W } from './rig.js';
import { dress, hash3 } from './palette.js';

let GEO = null;
const geos = () => GEO || (GEO = { hi: personHi(), lo: personLo() });

/** Normalise a seat record: {x,y,z,yaw,uid,kind?:'seat'|'stand',away?:bool,team?:0|1|2} or [x,y,z,yaw,uid,kind?]. */
function rec(s) {
  if (Array.isArray(s)) return { x: s[0], y: s[1], z: s[2], yaw: s[3], uid: s[4], kind: s[5] === 1 || s[5] === 'stand' ? 'stand' : 'seat' };
  return s;
}

export function createSeated({ scene, palette, slotOf, teamOf }) {
  const group = new THREE.Group(); group.name = 'crowd-seated'; scene.add(group);
  const chunks = new Map();
  const matStatic = personMaterial({ static: true });

  function build(id, list) {
    drop(id);
    if (!list || !list.length) return null;
    const n = list.length;
    const fans = new Array(n);
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const s = rec(list[i]);
      const seed = hash3(s.x, s.y, s.z);
      const rank = Math.min(254, Math.floor(hash3(s.z + 7.3, s.x - 1.1, s.y + 3.7) * 255));
      const slot = slotOf(s.uid);
      const team = s.team ?? (s.kind === 'vip' ? 2 : s.away === true ? 1 : s.away === false ? 0 : teamOf(s, seed));
      const kind = s.kind === 'stand' ? 'stand' : 'seat';   // ART3D kinds: seat | stand | vip | bench | wheelchair
      // standers get a bit of positional jitter so terraces don't look like a grid
      const jx = kind === 'stand' ? (hash3(s.x + 1, s.y, s.z) - 0.5) * 0.16 : 0, jz = kind === 'stand' ? (hash3(s.x, s.y, s.z + 1) - 0.5) * 0.16 : 0;
      fans[i] = { s, x: s.x + jx, y: s.y, z: s.z + jz, yaw: (s.yaw || 0) + (hash3(s.x, s.z, s.y) - 0.5) * (kind === 'stand' ? 0.5 : 0.22), seed, rank, slot, team, kind, d: dress(palette, seed, team, kind) };
      cx += s.x; cy += s.y; cz += s.z;
    }
    fans.sort((a, b) => a.rank - b.rank);
    cx /= n; cy /= n; cz /= n;
    let rad = 0; for (const f of fans) rad = Math.max(rad, Math.hypot(f.x - cx, f.y - cy, f.z - cz));
    const sphere = new THREE.Sphere(new THREE.Vector3(cx, cy + 1, cz), rad + 3);

    const pos = new Float32Array(n * 4), sh = new Uint8Array(n * 4), pa = new Uint8Array(n * 4), sk = new Uint8Array(n * 4), ha = new Uint8Array(n * 4), sl = new Float32Array(n);
    const ranks = new Uint8Array(n);
    fans.forEach((f, i) => {
      pos.set([f.x, f.y, f.z, f.yaw], i * 4);
      sh.set([...f.d.shirt, f.d.scale], i * 4); pa.set([...f.d.pants, Math.floor(f.seed * 255)], i * 4);
      sk.set([...f.d.skin, f.d.flags], i * 4); ha.set([...f.d.hair, f.rank], i * 4);
      sl[i] = f.slot; ranks[i] = f.rank;
    });
    const attrs = {
      iPos: new THREE.InstancedBufferAttribute(pos, 4), iShirt: new THREE.InstancedBufferAttribute(sh, 4, true), iPants: new THREE.InstancedBufferAttribute(pa, 4, true),
      iSkin: new THREE.InstancedBufferAttribute(sk, 4, true), iHair: new THREE.InstancedBufferAttribute(ha, 4, true), iSlot: new THREE.InstancedBufferAttribute(sl, 1),
    };
    const mk = (base, name) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index; for (const k of ['position', 'normal', 'aSeg', 'aPart', 'aU']) g.setAttribute(k, base.getAttribute(k));
      for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, a);
      g.instanceCount = 0; g.boundingSphere = sphere.clone(); g.boundingBox = null;
      const m = new THREE.Mesh(g, matStatic); m.name = name; m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false; m.visible = false;
      group.add(m); return m;
    };
    const G = geos();
    const c = { id, n, fans: null, ranks, slots: [...new Set(fans.map((f) => f.slot))], sphere, hi: mk(G.hi, 'crowd-hi:' + id), lo: mk(G.lo, 'crowd-lo:' + id), lod: -1, count: 0 };
    c.strip = buildStrips(fans, sphere, id);
    if (c.strip) group.add(c.strip);
    c.kinds = { seat: fans.filter((f) => f.kind === 'seat').length, stand: fans.filter((f) => f.kind === 'stand').length };
    chunks.set(id, c);
    return c;
  }

  function drop(id) {
    const c = chunks.get(id); if (!c) return;
    for (const m of [c.hi, c.lo]) { group.remove(m); m.geometry.dispose(); }
    if (c.strip) { group.remove(c.strip); c.strip.geometry.dispose(); c.strip.userData.tex.dispose(); c.strip.material.dispose(); }
    chunks.delete(id);
  }

  /** instanceCount = number of fans whose rank is below the highest fill among the chunk's slots. */
  function refreshCounts(fillOf) {
    for (const c of chunks.values()) {
      let mx = 0; for (const s of c.slots) mx = Math.max(mx, fillOf(s));
      const lim = Math.round(mx * 255);
      let lo = 0, hi = c.n; while (lo < hi) { const m = (lo + hi) >> 1; if (c.ranks[m] < lim) lo = m + 1; else hi = m; }
      c.count = lo;
      c.hi.geometry.instanceCount = lo; c.lo.geometry.instanceCount = lo;
    }
  }

  /** lodOf(sphere) → 0 | 1 | 2. Hysteresis is the caller's job. */
  function applyLOD(lodOf) {
    const out = [0, 0, 0];
    for (const c of chunks.values()) {
      const l = lodOf(c.sphere, c.lod);
      c.lod = l;
      c.hi.visible = l === 0 && c.count > 0; c.lo.visible = l === 1 && c.count > 0;
      if (c.strip) c.strip.visible = l === 2 && c.count > 0;
      out[l] += c.count;
    }
    return out;
  }

  return {
    group, chunks, build, drop, refreshCounts, applyLOD,
    clear() { for (const id of [...chunks.keys()]) drop(id); },
    /** context loss: detach everything without dispose() (the GL objects died with the context) */
    forget() { for (const c of chunks.values()) { group.remove(c.hi, c.lo); if (c.strip) group.remove(c.strip); } chunks.clear(); },
    totals() { let seats = 0, vis = 0, stand = 0; for (const c of chunks.values()) { seats += c.n; vis += c.count; stand += c.kinds.stand; } return { seats, candidates: vis, standing: stand, chunks: chunks.size }; },
  };
}

// ------------------------------------------------------------------ far LOD: crowd cards
const CARD_H = 2.15;
function buildStrips(fans, sphere, id) {
  // rows: same slot + kind, same yaw (±1°), same height (±5 cm), same depth along the facing (±12 cm)
  const rows = new Map();
  for (const f of fans) {
    const yaw = f.s.yaw || 0, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const depth = f.s.x * fx + f.s.z * fz;
    const key = `${f.slot}|${f.kind}|${Math.round(yaw / 0.0175)}|${Math.round(f.s.y / 0.1)}|${Math.round(depth / 0.25)}`;
    let r = rows.get(key); if (!r) rows.set(key, r = { yaw, fx, fz, list: [] });
    r.list.push(f);
  }
  const strips = [];
  for (const r of rows.values()) {
    const rx = r.fz, rz = -r.fx;   // right = forward × up
    r.list.forEach((f) => (f.u = f.s.x * rx + f.s.z * rz));
    r.list.sort((a, b) => a.u - b.u);
    const gaps = []; for (let i = 1; i < r.list.length; i++) gaps.push(r.list[i].u - r.list[i - 1].u);
    const sp = gaps.length ? Math.min(0.9, Math.max(0.35, [...gaps].sort((a, b) => a - b)[gaps.length >> 1])) : 0.5;
    let cur = [r.list[0]];
    const flush = () => { if (cur.length) for (let i = 0; i < cur.length; i += 255) strips.push({ r, sp, list: cur.slice(i, i + 255) }); cur = []; };
    for (let i = 1; i < r.list.length; i++) {
      const a = r.list[i - 1], b = r.list[i];
      if (b.u - a.u > sp * 1.6) flush();
      cur.push(b);
    }
    flush();
  }
  if (!strips.length) return null;
  const rowsN = strips.length, TW = 256;
  const tex = new Uint8Array(TW * rowsN * 4);
  const P = [], N = [], A = [], B = [], idx = [];
  strips.forEach((st, row) => {
    const { r, sp, list } = st;
    const rx = r.fz, rz = -r.fx;
    const f0 = list[0], f1 = list[list.length - 1];
    // place cells at even spacing from the first to the last seat
    const nCells = Math.max(1, Math.round((f1.u - f0.u) / sp) + 1);
    const step = list.length > 1 ? (f1.u - f0.u) / (nCells - 1 || 1) : sp;
    const sx = f0.s.x - rx * step / 2, sz = f0.s.z - rz * step / 2, ex = f1.s.x + rx * step / 2, ez = f1.s.z + rz * step / 2;
    const y = f0.s.y, slot = f0.slot, stand = f0.kind === 'stand' ? 1 : 0;
    // texels: one per cell; fans fill the nearest cell (empty cells stay rank 255 = never visible)
    for (let k = 0; k < nCells && k < TW; k++) tex[(row * TW + k) * 4 + 3] = 255;
    for (const f of list) {
      const k = Math.min(TW - 1, Math.max(0, Math.round((f.u - f0.u) / step)));
      const o = (row * TW + k) * 4;
      const sc = f.d.shirt;
      tex[o] = (sc[0] & 0xfe) | (f.team & 1); tex[o + 1] = (sc[1] & 0xfe) | ((f.team >> 1) & 1); tex[o + 2] = (sc[2] & 0xfe) | ((f.d.flags >> 2) & 1); tex[o + 3] = f.rank;
    }
    const i0 = P.length / 3;
    const cells = Math.min(nCells, TW);
    for (const [px, pz, u] of [[sx, sz, 0], [ex, ez, cells]]) for (const v of [0, 1]) {
      P.push(px, y + v * CARD_H, pz); N.push(r.fx, 0, r.fz);
      A.push(u, v, slot, row); B.push(step, stand, 0, 0);
    }
    idx.push(i0, i0 + 2, i0 + 3, i0, i0 + 3, i0 + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(A, 4));
  g.setAttribute('aCard2', new THREE.Float32BufferAttribute(B, 4));
  g.setIndex(idx);
  g.boundingSphere = sphere.clone();
  const t = new THREE.DataTexture(tex, TW, rowsN, THREE.RGBAFormat, THREE.UnsignedByteType); t.needsUpdate = true;
  const m = new THREE.Mesh(g, stripMaterial(t));
  m.userData.tex = t; m.name = 'crowd-cards:' + id; m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false;
  m.userData.cards = rowsN;
  return m;
}

/** One material per chunk (own uCards texture); all share one program via customProgramCacheKey. */
function stripMaterial(tex) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  m.name = 'crowd-cards';
  const uCards = { value: tex };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uCards });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aCard; attribute vec4 aCard2; varying vec4 vCard; varying vec4 vCard2; varying vec3 vWp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCard = aCard; vCard2 = aCard2; vWp = position;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
#define CPI 3.14159265
uniform sampler2D uFill; uniform sampler2D uCards; uniform float uTime; uniform vec4 uGoal; uniform vec4 uWave; uniform vec4 uKick; uniform vec2 uCenter;
varying vec4 vCard; varying vec4 vCard2; varying vec3 vWp;
float cHash(float x){ return fract(sin(x*127.1+11.7)*43758.5453); }
float cEnv(float t, float a, float b, float c){ return smoothstep(0., a, t) * (1. - smoothstep(b, c, t)); }`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
  float cell = floor(vCard.x); int row = int(vCard.w + .5); int slot = int(vCard.z + .5);
  vec4 tx = texelFetch(uCards, ivec2(int(cell), row), 0);
  float fill = texelFetch(uFill, ivec2(slot - (slot / ${FILL_W}) * ${FILL_W}, slot / ${FILL_W}), 0).r;
  if (tx.a >= fill - .0005) discard;
  ivec3 bits = ivec3(tx.rgb * 255. + .5) & 1; int team = bits.r | (bits.g << 1); bool scarf = bits.b == 1;
  float seed = cHash(cell * 1.37 + float(row) * 17.1 + tx.a * 91.);
  bool stander = vCard2.y > .5;
  float sit = stander ? 0. : 1., up = 0., jump = 0.;
  float gd = uTime - uGoal.x;
  if (gd > 0. && gd < 9.) { bool mine = uGoal.y < .5 ? (team != 1 && seed > .08) : team == 1; if (mine) { float e = cEnv(gd - seed * .25, .22, 5.8, 8.5) * uGoal.z; sit = mix(sit, 0., e); up = max(up, e); jump = e * max(0., sin(gd * 7.4 + seed * 6.283)) * .3; } }
  float wd = uTime - uWave.x;
  if (wd > 0. && uTime < uWave.w) { float ang = atan(vWp.z - uCenter.y, vWp.x - uCenter.x); float x = wd * uWave.z - mod(ang - uWave.y, 2. * CPI); if (x > 0.) { float b = mod(x, 2. * CPI) / .62; if (b < 1.) { float e = sin(CPI * b) * (1. - smoothstep(uWave.w - 3., uWave.w, uTime)); sit = mix(sit, 0., e); up = max(up, e); jump = max(jump, e * .22); } } }
  float sd = uTime - uKick.y; if (scarf && sd > 0. && sd < 14.) { float e = cEnv(sd, .7, 11., 13.5); sit = mix(sit, 0., e); up = max(up, e); }
  if (stander) jump += uKick.w * max(0., sin(uTime * 6.6 + floor(vWp.x * .25) * .5)) * .17;
  float lift = jump - .47 * sit;
  float lx = (fract(vCard.x) - .5) * vCard2.x, y = vCard.y * ${CARD_H.toFixed(2)} - lift;
  vec3 col = vec3(0.);
  bool hit = false;
  vec3 shirt = tx.rgb;
  if (abs(lx) < .2 && y > .93 && y < 1.47) { hit = true; col = shirt; }
  else if (abs(lx) < .16 && y > (stander ? 0. : .7) && y <= .93) { hit = true; col = vec3(.2, .21, .25); }
  else if (length(vec2(lx, (y - 1.63) * .9)) < .115) { hit = true; col = vec3(.82, .63, .5); if (y > 1.68) col = vec3(.2, .16, .13); }
  else if (up > .4 && abs(abs(lx) - .25) < .05 && y > 1.4 && y < 1.4 + .6 * up) { hit = true; col = shirt; }
  if (!hit) discard;
  vec4 diffuseColor = vec4(col, opacity);`);
  };
  m.customProgramCacheKey = () => 'crowd-cards';
  return m;
}
