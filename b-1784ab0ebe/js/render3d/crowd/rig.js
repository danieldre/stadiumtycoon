// Person material: MeshLambertMaterial + an instanced vertex rig (no InstancedMesh matrices).
// STATIC (seated/terrace crowd): the pose comes from global uniforms (goal jump, La Ola, kickoff applause, scarf moment,
//   terrace bounce, idle stand-ups), and the per-piece fill from a fill texture (rank < fill[slot] → visible), so a
//   stadium of 80k fans animates with zero per-frame CPU work.
// DYN (walkers, players): the pose comes from per-instance iDyn/iDyn2 the CPU writes each frame.
import * as THREE from './three.js';
import { RIG } from './people.js';

export const FILL_W = 256, FILL_H = 16, MAX_SLOTS = FILL_W * FILL_H;
const fillData = new Uint8Array(MAX_SLOTS);
export const fillTex = new THREE.DataTexture(fillData, FILL_W, FILL_H, THREE.RedFormat, THREE.UnsignedByteType);
fillTex.needsUpdate = true;
export function setSlotFill(slot, f) { const v = Math.max(0, Math.min(255, Math.round(f * 255))); if (fillData[slot] !== v) { fillData[slot] = v; fillTex.needsUpdate = true; return true; } return false; }
export const slotFill = (slot) => fillData[slot] / 255;

/** Shared uniforms for every crowd material (CROWD3D owns their values; see index.js timeline). */
export const U = {
  uTime: { value: 0 },
  uGoal: { value: new THREE.Vector4(-99, 0, 1, 0) },     // t0, team (0 home | 1 away), strength, -
  uWave: { value: new THREE.Vector4(-99, 0, 0.62, -99) }, // t0, start angle, speed rad/s, tEnd
  uKick: { value: new THREE.Vector4(-99, -99, 0, 0) },    // applause t0, scarf t0, excitement 0..1, terrace bounce 0..1
  uCenter: { value: new THREE.Vector2(0, 0) },            // pitch centre (x, z) for the wave angle
  uTeamA: { value: [new THREE.Color('#d8473f'), new THREE.Color('#3f86c8')] },
  uTeamB: { value: [new THREE.Color('#ffffff'), new THREE.Color('#ffd35c')] },
  uFill: { value: fillTex },
  uWind: { value: 1 },
};

const COMMON = /* glsl */`
#define CPI 3.14159265
attribute float aSeg; attribute float aPart; attribute float aU;
attribute vec4 iPos; attribute vec4 iShirt; attribute vec4 iPants; attribute vec4 iSkin; attribute vec4 iHair;
#ifdef CROWD_STATIC
attribute float iSlot;
uniform sampler2D uFill;
#else
attribute vec4 iDyn; attribute vec4 iDyn2;
#endif
uniform float uTime; uniform vec4 uGoal; uniform vec4 uWave; uniform vec4 uKick; uniform vec2 uCenter; uniform float uWind;
uniform vec3 uTeamA[2]; uniform vec3 uTeamB[2];
varying vec3 vCrowdCol;
mat3 cRotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
mat3 cRotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
mat3 cRotZ(float a){ float c=cos(a), s=sin(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }
float cHash(float x){ return fract(sin(x*127.1+11.7)*43758.5453); }
float cEnv(float t, float a, float b, float c){ return smoothstep(0., a, t) * (1. - smoothstep(b, c, t)); }
vec3 rigPos; vec3 rigNrm;

void crowdRig(vec3 p, vec3 n) {
  int seg = int(aSeg + .5); int part = int(aPart + .5);
  int fl = int(iSkin.a * 255. + .5);
  int team = fl & 3; bool hasScarf = (fl & 4) != 0; bool hasFlag = (fl & 8) != 0; bool stander = (fl & 16) != 0;
  float seed = iPants.a;
  float sit = 0., upL = 0., upR = 0., jump = 0., wph = 0., wamt = 0., lean = 0., sway = 0., vis = 1.;
#ifdef CROWD_STATIC
  int slot = int(iSlot + .5);
  float fill = texelFetch(uFill, ivec2(slot - (slot / ${FILL_W}) * ${FILL_W}, slot / ${FILL_W}), 0).r;
  vis = iHair.a < fill - 0.0005 ? 1. : 0.;
  if (vis < .5) { rigPos = iPos.xyz; rigNrm = n; vCrowdCol = vec3(0.); return; }
  sit = stander ? 0. : 1.;
  float exc = uKick.z;
  sway = sin(uTime * 0.6 + seed * 40.) * 0.025;
  if (hasFlag) upR = stander ? 0.78 : 0.5;
  // idle stand-ups / shouting during live play (a few % at a time, reshuffled every 6 s)
  float w6 = uTime / 6. + seed * 13.; float r6 = cHash(floor(w6) + seed * 91.);
  if (exc > 0. && r6 > 0.955) { float e = cEnv(fract(w6) * 6., .5, 4.4, 5.4) * exc; sit = mix(sit, 0., e); upR = max(upR, e * step(.982, r6)); upL = max(upL, e * step(.993, r6)); }
  // terrace bounce (Humba): standers hop in sync per 4 m block
  if (stander) { float b = uKick.w * max(0., sin(uTime * 6.6 + floor(iPos.x * .25) * .5 + floor(iPos.z * .25) * .3)); jump += b * .17; upL = max(upL, uKick.w * .55); upR = max(upR, uKick.w * .55); }
  // kickoff: applause (arms forward, clapping)
  float kd = uTime - uKick.x;
  if (kd > 0. && kd < 7.) { float e = cEnv(kd, .4, 5., 7.); float clap = .4 + .07 * sin(uTime * 23. + seed * 6.); upL = max(upL, e * clap); upR = max(upR, e * clap); sit = mix(sit, 0., e * step(.55, seed)); }
  // scarf moment: scarves stretched above the head
  float sd = uTime - uKick.y;
  if (sd > 0. && sd < 11. && hasScarf) { float e = cEnv(sd - seed * .8, .7, 8., 10.5); upL = max(upL, e * .93); upR = max(upR, e * .93); sit = mix(sit, 0., e); }
  // goal
  float gd = uTime - uGoal.x;
  if (gd > 0. && gd < 9.) {
    bool mine = uGoal.y < .5 ? (team != 1 && seed > .08) : (team == 1);
    if (mine) {
      float e = cEnv(gd - seed * .25, .22, 5.8, 8.5) * uGoal.z;
      sit = mix(sit, 0., e);
      float a = e * (.82 + .18 * sin(gd * 8. + seed * 30.)); upL = max(upL, a); upR = max(upR, a);
      jump = max(jump, e * max(0., sin(gd * 7.4 + seed * 6.283)) * .3 * (.45 + fract(seed * 7.)));
    } else if (seed > .5) { float e = cEnv(gd, .3, 1.6, 2.6); upL = max(upL, e * .86); upR = max(upR, e * .86); lean = -e * .12; }
  }
  // La Ola
  float wd = uTime - uWave.x;
  if (wd > 0. && uTime < uWave.w) {
    float ang = atan(iPos.z - uCenter.y, iPos.x - uCenter.x);
    float x = wd * uWave.z - mod(ang - uWave.y, 2. * CPI);
    if (x > 0.) { float b = mod(x, 2. * CPI) / .62; if (b < 1.) { float e = sin(CPI * b) * (1. - smoothstep(uWave.w - 3., uWave.w, uTime)); sit = mix(sit, 0., e); upL = max(upL, e); upR = max(upR, e); jump = max(jump, e * .22); } }
  }
#else
  wph = iDyn.x; wamt = iDyn.y; upL = iDyn.z; upR = max(iDyn.z, iDyn2.y); jump = iDyn.w; sit = iDyn2.x; lean = iDyn2.z; vis = iDyn2.w;
  if (hasFlag) upR = max(upR, .45);
#endif
  bool raise = hasScarf && min(upL, upR) > .62;
  float drop = (${RIG.hipY.toFixed(3)} - ${RIG.seatY.toFixed(3)}) * sit;
  vec3 body = vec3(0., jump - drop, -.07 * sit);
  vec3 hip = vec3(0., ${RIG.hipY.toFixed(3)}, 0.);
  vec3 q = p; vec3 nn = n;
  if (seg <= 3) {
    float side = (seg == 0 || seg == 2) ? -1. : 1.;
    float ph = wph + (side < 0. ? 0. : CPI);
    float sw = sin(ph) * .5 * wamt;
    float th = -CPI * .5 * sit + sw * (1. - sit);
    float shAbs = mix(sw * .4 - .55 * wamt * max(0., -cos(ph)), .14, sit);
    if (seg >= 2) { mat3 R = cRotX(th); q = hip + R * (p - hip); nn = R * n; }
    else { vec3 kr = vec3(0., ${RIG.kneeY.toFixed(3)}, 0.); vec3 kn = hip + cRotX(th) * (kr - hip); mat3 R = cRotX(shAbs); q = kn + R * (p - kr); nn = R * n; }
  } else {
    // upper body: arms, scarf, flag around the shoulders; then lean around the hip
    vec3 handL, handR;
    for (int k = 0; k < 2; k++) {
      float side = k == 0 ? -1. : 1.; float up = k == 0 ? upL : upR;
      vec3 sh = vec3(side * ${RIG.shoulderX.toFixed(3)}, ${RIG.shoulderY.toFixed(3)}, 0.);
      float rest = -sin(wph + (side < 0. ? CPI : 0.)) * .45 * wamt - .62 * sit;
      mat3 R = cRotZ(-side * .3 * up) * cRotX(mix(rest, -2.9, up));
      vec3 hand = sh + R * (vec3(side * ${RIG.shoulderX.toFixed(3)}, ${RIG.handY.toFixed(3)}, 0.) - sh);
      if (k == 0) handL = hand; else handR = hand;
      if ((seg == 7 && k == 0) || (seg == 8 && k == 1)) { q = sh + R * (p - sh); nn = R * n; }
    }
    if (seg == 6) { float nod = sin(uTime * 1.3 + seed * 20.) * .05; mat3 R = cRotY(sin(uTime * .37 + seed * 50.) * .25) * cRotX(nod); vec3 nk = vec3(0., 1.48, 0.); q = nk + R * (p - nk); nn = R * n; }
    if (seg == 9) {
      vec3 mid = (handL + handR) * .5 + vec3(0., .06, .02);
      float v = raise ? 1. : 0.;
      float flap = sin(aU * 9. - uTime * 8. + seed * 9.) * .03 * uWind;
      q = mid + vec3(p.x * clamp(length(handR - handL) / .84 + .1, .5, 1.1), p.y - (1. - pow(aU * 2. - 1., 2.)) * .05, p.z + flap) * v;
    }
    if (seg == 10) {
      float v = hasFlag ? 1. : 0.;
      float wave = sin(aU * 5.5 - uTime * 6.5 * uWind + seed * 10.) * .16 * aU * uWind;
      mat3 R = cRotZ(-.12 - .1 * sin(uTime * 1.7 + seed * 5.)) ;
      q = handR + R * vec3(p.x * (1. - .12 * abs(wave)), p.y, p.z + wave) * v;
    }
    if (part == 8 && raise) q = vec3(0., 1.44, 0.);
    if (part == 8 && !hasScarf) q = vec3(0., 1.44, 0.);
    mat3 L = cRotX(lean - .08 * sit);
    q = hip + L * (q - hip); nn = L * nn;
  }
  q += body;
  mat3 S = cRotZ(sway); q = S * q; nn = S * nn;
  float sc = .86 + iShirt.a * .28;
  mat3 Y = cRotY(iPos.w);
  rigPos = iPos.xyz + Y * (q * sc) * vis;
  rigNrm = Y * nn;
  // colour
  vec3 col = iShirt.rgb;
  int ti = team == 1 ? 1 : 0;
  if (part == 1) col = iPants.rgb;
  else if (part == 2) col = iSkin.rgb;
  else if (part == 3) col = iHair.rgb;
  else if (part == 4) col = fract(aU * 4.) < .5 ? uTeamA[ti] : uTeamB[ti];
  else if (part == 5) col = vec3(.13, .13, .14);
  else if (part == 6) col = vec3(.62, .62, .6);
  else if (part == 7) col = aU < .5 ? uTeamA[ti] : uTeamB[ti];
  else if (part == 8) col = uTeamA[ti];
  vCrowdCol = col;
}
`;

const cache = new Map();
/** opts: {static:boolean} */
export function personMaterial(opts = {}) {
  const key = opts.static ? 'static' : 'dyn';
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.name = 'crowd-' + key;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    if (opts.static) sh.defines = { ...(sh.defines || {}), CROWD_STATIC: 1 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <beginnormal_vertex>', 'crowdRig(position, normal);\nvec3 objectNormal = rigNrm;\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = rigPos;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowdCol;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vCrowdCol, opacity );');
  };
  m.customProgramCacheKey = () => 'crowd-' + key;
  cache.set(key, m);
  return m;
}

/** Blob shadow material: soft radial dark disc, instanced via iPos (+ iDyn2.w visibility for dyn). */
export function blobMaterial() {
  if (cache.has('blob')) return cache.get('blob');
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uStrength: { value: 0.32 } },
    vertexShader: /* glsl */`
      attribute vec4 iPos; attribute vec4 iDyn; attribute vec4 iDyn2; varying vec2 vUv; varying float vA;
      void main() { vUv = uv; float j = max(0., iDyn.w); vA = iDyn2.w * (1. - clamp(j * 1.6, 0., .7));
        float s = 1. + j * .8; vec3 p = vec3(position.x * s, position.y, position.z * s) * iDyn2.w + iPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader: /* glsl */`
      uniform float uStrength; varying vec2 vUv; varying float vA;
      void main() { float d = length(vUv - .5) * 2.; float a = (1. - smoothstep(.15, 1., d)); gl_FragColor = vec4(0., 0., 0., a * a * uStrength * vA); }`,
  });
  cache.set('blob', m);
  return m;
}
