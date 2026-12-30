// All sounds, made with WebAudio on the spot: oscillators, noise, filters, envelopes. No audio files.
//   createMixer(ctx)            → {k, volume(0…100), cut()}: k is what every sound gets, {ctx, out, noise}
//   SOUNDS[name](k, t, o)       plays once from time t; o.level 0…1 = how big the crowd is (cheer, groan)
//   createCrowd(k)              → {to(level, seconds), stop()}: the murmur during a match
// Nothing here knows the game, so an OfflineAudioContext can render every sound for the level checks (tools/steps-v2-sound.json).

const NOISE_S = 4;

/** 0…1 from the attendance: 3 fans are silent, 100 a murmur, 100,000 the full roar. */
export const crowdLevel = (fans) => Math.max(0, Math.min(1, (Math.log10(Math.max(1, fans || 0)) - 0.5) / 4.5));

export function createMixer(ctx) {
  // everything → limiter → volume → speakers. The volume comes last, so a low volume does not change the mix.
  const limiter = ctx.createDynamicsCompressor(), vol = ctx.createGain();
  limiter.threshold.value = -12; limiter.knee.value = 6; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.2;
  vol.gain.value = 0;                                         // silent until volume() is called
  limiter.connect(vol); vol.connect(ctx.destination);
  const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * NOISE_S), ctx.sampleRate), d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const k = { ctx, noise, out: null };
  const open = () => { k.out = ctx.createGain(); k.out.connect(limiter); };
  open();
  return {
    k,
    volume(v) { vol.gain.setTargetAtTime(0.9 * (v / 100) ** 2, ctx.currentTime, 0.02); },   // squared: the slider feels even
    /** Drop whatever is still sounding, so it does not come out later. */
    cut() { k.out.disconnect(); open(); },
  };
}

// ---- building blocks --------------------------------------------------------
/** Gain that rises to `g` within `a` seconds and falls away within `d`. */
function env(k, t, g, a, d) {
  const e = k.ctx.createGain();
  e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(g / 1000, t + a + d);
  e.connect(k.out);
  return e;
}
/** One note; `to` = pitch it slides to. */
function tone(k, t, { f, to, type = 'sine', g = 0.2, a = 0.005, d = 0.3 }) {
  const o = k.ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + d);
  o.connect(env(k, t, g, a, d)); o.start(t); o.stop(t + a + d);
}
/** Filtered noise; the filter slides from `f` to `to`. */
function hiss(k, t, { f, to = f, type = 'bandpass', q = 0.8, g = 0.2, a = 0.005, d = 0.3 }) {
  const s = k.ctx.createBufferSource(), b = k.ctx.createBiquadFilter();
  s.buffer = k.noise; s.loop = true; b.type = type; b.Q.value = q;
  b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + a + d);
  s.connect(b); b.connect(env(k, t, g, a, d)); s.start(t, Math.random() * (NOISE_S - 1)); s.stop(t + a + d);
}
/** Referee's whistle: a high note with the rattle of the pea inside. */
function blow(k, t, len) {
  const o = k.ctx.createOscillator(), pea = k.ctx.createOscillator(), depth = k.ctx.createGain(), e = k.ctx.createGain();
  o.type = 'sine'; o.frequency.value = 2150; pea.frequency.value = 32; depth.gain.value = 90;
  pea.connect(depth); depth.connect(o.frequency); o.connect(e); e.connect(k.out);
  e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.13, t + 0.02); e.gain.setValueAtTime(0.13, t + len - 0.05); e.gain.linearRampToValueAtTime(0, t + len);
  for (const x of [o, pea]) { x.start(t); x.stop(t + len); }
  hiss(k, t, { f: 2600, q: 2, g: 0.06, a: 0.02, d: len });
}
const vary = () => 0.94 + Math.random() * 0.12;   // the same knock twice sounds like a machine

// ---- the sounds -------------------------------------------------------------
export const SOUNDS = {
  kickoff(k, t) { blow(k, t, 0.55); },
  final(k, t) { blow(k, t, 0.18); blow(k, t + 0.28, 0.18); blow(k, t + 0.56, 0.7); },
  cheer(k, t, { level = 0.5 } = {}) {
    const g = 0.12 + 0.9 * level;
    hiss(k, t, { f: 650, to: 1100, q: 0.7, g, a: 0.18, d: 2.6 });
    hiss(k, t + 0.05, { f: 1500, to: 1900, q: 1, g: g * 0.5, a: 0.3, d: 1.8 });
  },
  groan(k, t, { level = 0.5 } = {}) { hiss(k, t, { f: 520, to: 260, q: 1.2, g: 0.08 + 0.35 * level, a: 0.2, d: 1.1 }); },
  coin(k, t) { tone(k, t, { f: 1175, g: 0.12, d: 0.12 }); tone(k, t + 0.07, { f: 1568, g: 0.14, d: 0.35 }); },
  build(k, t) {
    const v = vary();
    tone(k, t, { f: 170 * v, to: 70, g: 0.4, d: 0.16 }); tone(k, t, { f: 440 * v, to: 300, type: 'triangle', g: 0.12, a: 0.002, d: 0.06 });
    hiss(k, t, { f: 900, to: 300, type: 'lowpass', g: 0.12, a: 0.002, d: 0.1 });
  },
  built(k, t) { tone(k, t, { f: 784, type: 'triangle', g: 0.13, d: 0.18 }); tone(k, t + 0.1, { f: 1047, type: 'triangle', g: 0.13, d: 0.35 }); },
  demolish(k, t) {
    const v = vary();
    hiss(k, t, { f: 1400 * v, to: 180, type: 'lowpass', g: 0.35, d: 0.45 });
    for (const [at, f] of [[0, 120], [0.09, 95], [0.2, 75]]) tone(k, t + at, { f: f * v, to: 50, g: 0.25, d: 0.15 });
  },
  tier(k, t) {
    [523, 659, 784, 1047].forEach((f, i) => { tone(k, t + i * 0.12, { f, type: 'triangle', g: 0.17, a: 0.01, d: 0.5 }); });
    for (const f of [523, 659, 784, 1047]) tone(k, t + 0.52, { f, type: 'triangle', g: 0.09, a: 0.03, d: 1.3 });
  },
  event(k, t) { tone(k, t, { f: 659, g: 0.2, a: 0.01, d: 0.6 }); tone(k, t + 0.22, { f: 523, g: 0.2, a: 0.01, d: 0.8 }); },
  invalid(k, t) { tone(k, t, { f: 196, type: 'triangle', g: 0.2, d: 0.1 }); tone(k, t + 0.1, { f: 156, type: 'triangle', g: 0.2, d: 0.16 }); },
};

/** Endless murmur: noise through two voice-like bands, slowly swelling. Bigger crowds are louder and brighter. */
export function createCrowd(k) {
  const { ctx } = k, src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter();
  const bright = ctx.createGain(), swell = ctx.createGain(), level = ctx.createGain();
  src.buffer = k.noise; src.loop = true;
  low.type = high.type = 'bandpass'; low.frequency.value = 420; low.Q.value = 0.7; high.frequency.value = 1150; high.Q.value = 0.9;
  bright.gain.value = 0; level.gain.value = 0;
  src.connect(low); low.connect(swell); src.connect(high); high.connect(bright); bright.connect(swell); swell.connect(level); level.connect(k.out);
  const waves = [0.13, 0.31].map((f) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = 0.16; o.connect(g); g.connect(swell.gain); o.start(); return o; });
  src.start();
  return {
    to(l, seconds) {
      const go = (p, v) => { p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(v, ctx.currentTime, seconds / 3); };
      go(level.gain, 0.18 * l); go(bright.gain, 0.8 * l);
    },
    stop() { for (const s of [src, ...waves]) s.stop(); },
  };
}
