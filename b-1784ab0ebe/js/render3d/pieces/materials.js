// Shared materials (one instance per key → CORE3D merges builder geometry per chunk per key = few draw calls).
// All static materials use vertex colours (the builders tint), and uv in metres (texture.repeat = 1/size).
// setLighting(mats, {night}) switches emissives (lit windows, signs, LEDs, lamps) without any rebuild.
import * as THREE from '../core/three.js';
import * as TX from './textures.js';
import { clubHex } from './club.js';

const C = (h) => new THREE.Color(h);
let MATS = null;
/** Shared animation uniforms (CORE3D anim.js drives them): time in s, flag wave amount, steam amount (0 = static, motion off). */
export const ANIM_U = { uTime: { value: 0 }, uFlag: { value: 1 }, uSteam: { value: 1 }, uMatch: { value: 0 }, uKick: { value: 0 }, uLaunch: { value: 0 } };

function rep(t, size) { const c = t.clone(); c.needsUpdate = true; c.repeat.set(1 / size, 1 / size); c.wrapS = c.wrapT = THREE.RepeatWrapping; return c; }

/** World-space macro variation (no visible tiling) for big flat surfaces: multiplies diffuse by low-freq noise. */
function macroNoise(mat, amount = 0.18, scale = 0.015, desat = 0, dim = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMacroAmt = { value: amount }; sh.uniforms.uMacroScale = { value: scale }; sh.uniforms.uDesat = { value: desat }; sh.uniforms.uDim = { value: dim };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#ifdef USE_INSTANCING\nvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWPos; uniform float uMacroAmt; uniform float uMacroScale; uniform float uDesat; uniform float uDim;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*vn(p); p*=2.03; a*=0.5; } return s; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{ float n = fbm(vWPos.xz * uMacroScale); diffuseColor.rgb *= 1.0 + (n - 0.5) * 2.0 * uMacroAmt;
  float n2 = fbm(vWPos.xz * uMacroScale * 4.7 + 13.1); diffuseColor.rgb *= 1.0 + (n2 - 0.5) * uMacroAmt;
  float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l) * vec3(1.02, 1.0, 0.94), uDesat) * uDim; }`);
  };
  mat.customProgramCacheKey = () => 'macro' + amount + scale + ':' + desat + ':' + dim;
  return mat;
}

export function getMaterials(opts = {}) {
  if (MATS) return MATS;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const club = opts.club || clubHex(opts.theme).main;
  const glass = TX.glassTextures(), fac = TX.facadeTextures(club), atlas = TX.signAtlas(club);
  const S = TX.SIZES;
  MATS = {
    // structure
    concrete: macroNoise(std({ vertexColors: true, map: rep(TX.concreteTexture(), S.concrete), roughness: 0.92 }), 0.08, 0.05),
    tread: std({ vertexColors: true, map: rep(TX.pavingTexture('tread'), S.tread), roughness: 0.95 }),
    plaster: std({ vertexColors: true, map: rep(TX.plasterTexture(), S.plaster), roughness: 0.88 }),
    paint: std({ vertexColors: true, roughness: 0.62, metalness: 0.0 }),
    metal: std({ vertexColors: true, roughness: 0.42, metalness: 0.55 }),
    brick: std({ vertexColors: true, map: rep(TX.brickTexture(), S.brick), roughness: 0.9 }),
    wood: std({ vertexColors: true, map: rep(TX.woodTexture(), S.wood), roughness: 0.85 }),
    corrugated: std({ vertexColors: true, map: rep(TX.corrugatedTexture(), S.corrugated), roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide }),
    glass: std({ vertexColors: true, map: rep(glass.map, S.glass), emissiveMap: rep(glass.emissive, S.glass), emissive: C('#000000'), roughness: 0.12, metalness: 0.35 }),
    glassT: std({ vertexColors: true, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }),
    facade: std({ vertexColors: true, map: rep(fac.map, 7.5), emissiveMap: rep(fac.emissive, 7.5), emissive: C('#000000'), roughness: 0.85 }),
    atlas: std({ vertexColors: true, map: atlas.map, emissiveMap: atlas.emissive, emissive: C('#ffffff'), emissiveIntensity: 0.08, roughness: 0.55 }),
    led: std({ vertexColors: true, map: rep(TX.ledTexture('board', club), 1), emissiveMap: rep(TX.ledTexture('board', club), 1), emissive: C('#ffffff'), emissiveIntensity: 0.45, roughness: 0.35 }),
    fascia: std({ vertexColors: true, map: rep(TX.ledTexture('fascia', club), 1), emissiveMap: rep(TX.ledTexture('fascia', club), 1), emissive: C('#ffffff'), emissiveIntensity: 0.45, roughness: 0.35 }),
    fabric: std({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
    membrane: std({ vertexColors: true, roughness: 0.55, transparent: false, side: THREE.DoubleSide, emissive: C('#000000') }),
    lamp: std({ vertexColors: true, emissive: C('#fff1d6'), emissiveIntensity: 0.25, roughness: 0.3 }),
    neon: std({ vertexColors: true, emissive: C('#ffffff'), emissiveIntensity: 0.15, roughness: 0.4 }), // club-colour lit strips (vertex colour = emissive tint via shader below)
    net: std({ map: TX.netTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, color: C('#f4f4f2') }),
    mesh: std({ map: rep(TX.meshTexture(), 1.2), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.5, vertexColors: true }),
    water: std({ vertexColors: true, color: C('#5ab2cc'), roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85 }),
    smoke: new THREE.MeshBasicMaterial({ map: TX.smokeTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.75, color: C('#ffffff') }),
    glow: new THREE.MeshBasicMaterial({ map: TX.glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexColors: true }),
    // ground
    grass: macroNoise(std({ vertexColors: true, map: rep(TX.grassTexture(), S.grass), roughness: 1 }), 0.22, 0.012),
    grassBuy: macroNoise(std({ vertexColors: true, map: rep(TX.grassTexture(), S.grass), roughness: 1 }), 0.22, 0.012, 0.22, 0.985),
    grassOff: macroNoise(std({ vertexColors: true, map: rep(TX.grassTexture(), S.grass), roughness: 1 }), 0.22, 0.012, 0.42, 0.94),
    pitch: std({ roughness: 0.95, map: null }),
    stone: macroNoise(std({ vertexColors: true, map: rep(TX.pavingTexture('stone'), S.stone), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 0.1, 0.03),
    cobble: macroNoise(std({ vertexColors: true, map: rep(TX.pavingTexture('cobble'), S.cobble), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 0.12, 0.03),
    gravel: macroNoise(std({ vertexColors: true, map: rep(TX.pavingTexture('gravel'), S.gravel), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 0.14, 0.03),
    dirt: macroNoise(std({ vertexColors: true, map: rep(TX.pavingTexture('dirt'), S.dirt), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 0.18, 0.03),
    asphalt: macroNoise(std({ vertexColors: true, map: rep(TX.pavingTexture('asphalt'), S.asphalt), roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 0.12, 0.02),
    marking: std({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 }),
    // instanced protos
    seat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
    car: std({ vertexColors: true, roughness: 0.28, metalness: 0.5 }),
    foliage: macroNoise(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: rep(TX.leafTexture(), 2.2) }), 0.25, 0.3),
    bark: std({ vertexColors: true, roughness: 1 }),
  };
  // vertex colour drives the emissive tint for 'neon' (club-colour light strips)
  MATS.neon.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif'); };
  MATS.lamp.onBeforeCompile = MATS.neon.onBeforeCompile;
  // flag cloth: uv.x = 0 at the pole … 1 at the tip; waves along the face normal (merged world-space geometry → normal is world)
  MATS.flag = std({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  MATS.flag.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ANIM_U.uTime; sh.uniforms.uFlag = ANIM_U.uFlag;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uFlag;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float fw = clamp(uv.x, 0.0, 1.0), ph = (position.x + position.z) * 0.35;
  float w = sin(uTime * 4.2 - fw * 6.5 + ph) * 0.6 + sin(uTime * 2.3 - fw * 3.1 + ph * 1.7) * 0.4;
  transformed += normalize(objectNormal) * w * 0.17 * fw * uFlag; transformed.y -= (1.0 - cos(w)) * 0.05 * fw * uFlag; }`);
  };
  MATS.flag.customProgramCacheKey = () => 'art3d-flag';
  // steam puffs: vertex colour carries (puff index t, seed, 1) → each crossed-quad puff rises, sways and fades in a loop
  MATS.smoke.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ANIM_U.uTime; sh.uniforms.uSteam = ANIM_U.uSteam;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uSteam; varying float vLife;\n#ifndef USE_COLOR\nattribute vec3 color;\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float life = fract(uTime * 0.32 + color.g + color.r * 0.34);
  vLife = mix(1.0, smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.55, 1.0, life)), uSteam);
  transformed.y += uSteam * (life - 0.35) * 1.5;
  transformed.x += uSteam * sin(uTime * 1.1 + color.g * 6.28) * 0.22 * life;
  transformed.z += uSteam * cos(uTime * 0.9 + color.g * 4.0) * 0.12 * life; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLife;').replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vLife;');
  };
  MATS.smoke.customProgramCacheKey = () => 'art3d-steam';
  // rings 4/5 bay glass: same glazing by day, an even warm concourse glow at night (reads as a lit crown above the
  // podium's random office windows)
  MATS.glassR = std({ vertexColors: true, map: MATS.glass.map, emissive: C('#000000'), roughness: 0.12, metalness: 0.35 });
  // gold leaf (Goldene Thermoskanne): low roughness so the sun highlight runs over it, warm self-light when floodlit at night
  MATS.gold = std({ vertexColors: true, roughness: 0.26, metalness: 0.45, emissive: C('#ffcf66'), emissiveIntensity: 0.06 });
  MATS.gold.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= pow(dot(vColor.rgb, vec3(0.3, 0.59, 0.11)), 1.5) * 2.4;\n#endif'); };   // uplight gradient = vertex colour brightness
  MATS.gold.customProgramCacheKey = () => 'art3d-gold';
  // rocket on the Raketenrampe: lifts by ANIM_U.uLaunch metres (anim.js, at kickoff); merged world-space geometry → plain y offset
  MATS.rocket = std({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
  MATS.rocket.onBeforeCompile = (sh) => {
    sh.uniforms.uLaunch = ANIM_U.uLaunch;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uLaunch;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += uLaunch;');
  };
  MATS.rocket.customProgramCacheKey = () => 'art3d-rocket';
  // kickoff steam (launch pad): big puffs, only while ANIM_U.uKick > 0 (anim.js ramps it at kickoff)
  MATS.steamK = new THREE.MeshBasicMaterial({ map: TX.smokeTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.85, color: C('#ffffff') });
  MATS.steamK.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ANIM_U.uTime; sh.uniforms.uKick = ANIM_U.uKick;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uKick; varying float vLife;\n#ifndef USE_COLOR\nattribute vec3 color;\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float life = fract(uTime * 0.22 + color.g + color.r * 0.31);
  vLife = uKick * smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.5, 1.0, life));
  transformed.y += life * 8.0 * uKick; transformed.x += sin(uTime * 0.7 + color.g * 6.28) * 1.2 * life; transformed.z += cos(uTime * 0.5 + color.g * 3.0) * 0.8 * life; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLife;').replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vLife;');
  };
  MATS.steamK.customProgramCacheKey = () => 'art3d-steamK';
  // 'pulse': additive light (Hologramm-Himmel stars/aurora, Hyperloop tube lights, LED crowns). Vertex colour = tint × brightness.
  //   uv.y >= 0 → sprite mode: fract(uv) is the local 0..1 quad (soft round dot), floor(uv) = (phase, rate) → twinkle.
  //   uv.y <  0 → strip mode: uv.x = position along the strip (one wave per unit), -uv.y = speed → light runs along it.
  // Driven by ANIM_U.uTime (anim.js), so it freezes when motion is off. uLit: 0.35 by day … 1 at night (setLighting).
  MATS.pulse = new THREE.ShaderMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: ANIM_U.uTime, uSteam: ANIM_U.uSteam, uLit: { value: 0.35 } },
    vertexShader: `varying vec3 vCol; varying vec2 vUv;
      void main() { vCol = color; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uLit; varying vec3 vCol; varying vec2 vUv;
      void main() {
        float a;
        if (vUv.y >= 0.0) {
          vec2 l = fract(vUv) - 0.5, c = floor(vUv); float r = dot(l, l) * 4.0; if (r > 1.0) discard;
          float tw = 0.5 + 0.5 * sin(uTime * (0.7 + c.y * 0.45) + c.x * 2.39);
          a = (1.0 - r) * (1.0 - r) * (0.3 + 0.7 * tw * tw);
        } else {
          float s = 0.5 + 0.5 * sin(6.2832 * vUv.x - uTime * -vUv.y);
          a = 0.4 + 0.6 * pow(s, 6.0);
        }
        gl_FragColor = vec4(vCol * a * uLit, 1.0);
      }`,
  });
  for (const [k, m] of Object.entries(MATS)) m.name = 'art3d:' + k;
  MATS.__keys = Object.keys(MATS);
  setLighting(MATS, { night: 0 });
  return MATS;
}

/** Day/dusk/night: night 0..1 (CORE3D maps light.day/dusk/night + match clock to it). */
export function setLighting(M, { night = 0, dusk = 0 } = {}) {
  const n = Math.max(0, Math.min(1, Math.max(night, (dusk || 0) * 0.75))), lit = n > 0.3 ? (n - 0.3) / 0.7 : 0;
  M.glass.emissive.set(lit ? '#ffffff' : '#000000'); M.glass.emissiveIntensity = 1.2 * lit;
  if (M.glassR) { M.glassR.emissive.set(lit ? '#ffcf8a' : '#000000'); M.glassR.emissiveIntensity = 0.55 * lit; }
  M.facade.emissive.set(lit ? '#ffffff' : '#000000'); M.facade.emissiveIntensity = 0.9 * lit;
  M.atlas.emissiveIntensity = 0.08 + 1.4 * lit;
  M.led.emissiveIntensity = 0.45 + 1.6 * lit; M.fascia.emissiveIntensity = 0.45 + 1.6 * lit;
  M.lamp.emissiveIntensity = 0.25 + 9 * lit;
  M.neon.emissiveIntensity = 0.12 + 2.2 * lit;
  M.membrane.emissive.set('#ffffff'); M.membrane.emissiveIntensity = 0.0 + 0.10 * lit;
  M.glow.opacity = 0.9 * Math.min(1, lit * 1.5);   // lamp pools already read at dusk
  M.glassT.opacity = 0.4 - 0.15 * lit;
  if (M.pulse) M.pulse.uniforms.uLit.value = 0.16 + 1.05 * Math.min(1, n * 1.3);
  if (M.gold) M.gold.emissiveIntensity = 0.06 + 0.5 * lit;
}

/** Keys that should not cast shadows (decals, glass, glow). */
export const NO_SHADOW = new Set(['glow', 'pulse', 'rocket', 'steamK', 'smoke', 'glassT', 'marking', 'grass', 'grassBuy', 'grassOff', 'pitch', 'stone', 'cobble', 'gravel', 'dirt', 'asphalt', 'water', 'net']);
