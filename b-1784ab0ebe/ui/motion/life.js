// World life: kickoff fan streams, thought bubbles, kiosk steam, floodlights at dusk, flags in the wind,
// goals (TOR! + crowd jump/wave over the real seats), matchday results.
import { T } from '../../js/render/fx/particles.js';
import { COLORS } from './tokens.js';

export const THOUGHTS = {
  expensive: 'Zu teuer!', 'too-expensive': 'Zu teuer!', price: 'Zu teuer!',
  'no-seat': 'Ich finde keinen Platz', seat: 'Ich finde keinen Platz', full: 'Alles voll!',
  queue: 'Lange Schlange …', 'queue-food': 'Lange Schlange am Kiosk', 'queue-toilet': 'Lange Schlange am Klo', toilet: 'Ich muss mal!',
  hungry: 'Hunger! 🌭', thirsty: 'Durst! 🍺', lost: 'Wo geht’s hier lang?', 'no-path': 'Wo geht’s hier lang?', dirty: 'Ganz schön dreckig hier',
  happy: 'Super Stimmung! 😄', great: 'Was für ein Stadion!', view: 'Tolle Sicht!', cold: 'Brr, kein Dach …', rain: 'Ich werd nass!', bored: 'Langweilig …',
};
const thoughtText = (p) => p.text || THOUGHTS[p.kind] || THOUGHTS[p.reason] || THOUGHTS[p.mood] || (p.kind ? String(p.kind) : '');

export function lifeHandlers(M) {
  const { scene, B, world, dom } = M;
  const view = world.view;
  let life_mastShown = false;
  let agentsSeenAt = -1e9, lastGoal = -1e9, soldCap = null, lightsOnFor = null, fanSpawnBudget = 0, fanSpawnT = 0;
  // 3D renderer with the real crowd (js/render3d/core/renderer.js sets world.render3d): it plays goal jumps/waves itself and
  // knows where each fan's head is, so skip the 2D seat-dot FX and anchor thought bubbles at the 3D head
  const crowd3d = () => M.worldApi?.render3d?.crowd?.() || null;
  const crowdFx = (kind, dur) => { if (!crowd3d()) world.crowd(kind, dur, crowdPts); };

  // Crowd points in fxCanvas screen px (re-projected each frame so the wave follows pan/zoom).
  let crowdCache = null, crowdKey = '';
  function crowdPts() {
    const sc = scene.get(); if (!sc.seats.length) return null;
    const key = sc.version + ':' + view.version; if (key === crowdKey) return crowdCache;
    crowdKey = key; const pc = view.w(sc.pitch.x, sc.pitch.y, 0); const [px, py] = view.toScreen(pc[0], pc[1]);
    crowdCache = sc.seats.map((s, i) => { const w = view.w(s.x, s.y, s.z); const [x, y] = view.toScreen(w[0], w[1]); return { x, y, a: Math.atan2((y - py) * 1.9, x - px), c: ((i * 7919) % 97) / 97 }; });
    return crowdCache;
  }
  function screenOf(g, z = 0) { const w = view.w(g.x, g.y, g.z ?? z); return view.toScreen(w[0], w[1]); }
  function standConfetti(n = 50) {
    const sc = scene.get(); const pts = sc.seats.length ? [sc.seats[0], sc.seats[sc.seats.length - 1], sc.seats[(sc.seats.length / 2) | 0]] : null;
    if (!pts) { const b = world.bowl(); world.confetti(b.cx - b.rx * 0.6, b.cy, n); world.confetti(b.cx + b.rx * 0.6, b.cy, n); return; }
    pts.forEach((s) => { const [x, y] = screenOf(s); world.confetti(x, y, Math.round(n * 0.7), { speed: 420 }); });
  }

  // ---------- ambient: kiosk steam + flag gusts (refreshed when the scene changes) ----------
  let gustT = 0;
  function refreshAmbient() {
    const sc = scene.get();
    B.setEmitters(sc.kiosks);
    clearTimeout(gustT);
    if (sc.flags.length && M.mode() === 'full') { const loop = () => { gustT = setTimeout(loop, 9000 + Math.random() * 7000); if (!document.hidden) B.gust(sc.bounds); }; gustT = setTimeout(loop, 4000); }
  }

  function lightsOn(reason) {
    // 3D has real floodlights (spots + pitch pools + beams from the mast heads, render3d/core/lighting.js). The 2D screen-space
    // wedges were projected from the mast bases at z 0 and, at night (every match after 17 h local time), washed out the overview.
    if (M.worldApi?.render3d) return false;
    const sc = scene.get(); if (!sc.masts.length) return false;
    const key = sc.masts.length + ':' + (reason || ''); if (lightsOnFor === key) return false; lightsOnFor = key;
    const pitch = sc.pitch;
    world.floodlights(() => sc.masts.map((m) => { const [x, y] = screenOf(m); const [tx, ty] = screenOf(pitch, 0); return { x, y, tx, ty }; }), { dur: 3.4 });
    return true;
  }

  return {
    _refreshAmbient: refreshAmbient,
    /** first floodlight mast ever built → flicker-on demo once */
    _mastBuilt() { const sc = scene.get(); if (sc.masts.length && !life_mastShown) { life_mastShown = true; setTimeout(() => lightsOn('first-mast'), 500); } },
    'matchday:start'(p = {}) {
      const sf = world.safe(); const sc = scene.get();
      if (!world.slotBusy()) world.pop('Anpfiff! 📣', sf.x + sf.w / 2, sf.y + sf.h * 0.22, { size: 22, color: '#ffffff', shadow: '#1b4d2a', dur: 1.5 });
      // entrances pulse (turnstiles start spinning)
      sc.entrances.slice(0, 6).forEach((e, i) => setTimeout(() => { const [x, y] = screenOf(e); world.sparkle(x, y, 8, COLORS.green, { speed: 80, stars: false }); }, i * 120));
      // fallback stream if ENGINE's agent sim is not emitting fan:* yet
      setTimeout(() => {
        if (performance.now() - agentsSeenAt < 3000) return;
        const from = sc.entrances.length ? sc.entrances.map((e) => [e.x, e.y]) : [[sc.bounds.x + sc.bounds.w / 2, sc.bounds.y + sc.bounds.h + 0.5]];
        const to = sc.seats.length ? sc.seats.map((s) => [s.x, s.y]) : [[sc.pitch.x, sc.pitch.y]];
        B.fanStream(from, to, { n: Math.min(40, 8 + sc.seats.length), dur: 4.5 });
      }, 900);
      // No day cycle in LOGIC/ENGINE (yet): evening matches = game clock if present, else the player's local clock.
      const gh = +(M.game?.state?.clock?.hour ?? M.game?.state?.time?.hour ?? NaN); const hour = Number.isFinite(gh) ? gh : new Date().getHours();
      if (p.night || p.evening || p.floodlights || hour >= 17 || hour < 6) lightsOn('match' + (p.no ?? p.n ?? Date.now()));
      crowdFx('jump', 0.9);
    },
    'matchday:end'({ attendance = 0, capacity = 0, revenue = 0 } = {}) {
      const sf = world.safe();
      world.pop(`${M.F(attendance)} Zuschauer`, sf.x + sf.w / 2, sf.y + sf.h * 0.72, { size: 16, color: COLORS.sky, shadow: '#0d2a4a', dur: 1.8, rise: 30 });
      const sold = capacity > 0 && attendance >= capacity * 0.999;
      if (sold && capacity !== soldCap && world.banner('AUSVERKAUFT!', { size: Math.min(sf.w * 0.12, 64), stroke: '#7a4f00', glow: '#ffcf3f', dur: 2.2, tilt: -0.03, y: 0.4, prio: 1 }) !== false) {
        soldCap = capacity; standConfetti(40);
      }
      if (revenue > 0) {
        world.pop('+' + M.F(revenue) + ' €', sf.x + sf.w / 2, sf.y + sf.h * 0.62, { size: 20, dur: 1.6 });
        const [vx, vy] = M.toView(sf.x + sf.w / 2, sf.y + sf.h * 0.6); const [tx, ty] = M.counterPos(); M.ui.coins(vx, vy, 14, tx, ty);
      }
      const ti = M.tierIndex(), tn = M.tierCount();
      if (ti >= tn * 0.75 && Math.random() < 0.34) world.droneShow({ label: M.F(attendance), dur: 8 });
      else if (ti >= tn * 0.6) world.fireworks(4);
    },
    'fan:spawn'(p = {}) {
      agentsSeenAt = performance.now();
      // sampled already by ENGINE; we add a tiny puff for at most ~6 spawns per second
      const now = performance.now(); if (now - fanSpawnT > 1000) { fanSpawnT = now; fanSpawnBudget = 6; } if (fanSpawnBudget-- <= 0 || p.x == null) return;
      if (M.mode() !== 'full') return;
      const w = view.w(+p.x, +p.y, 0); world.wspawn(T.DUST, w[0], w[1], 0, -8, 0.4, 10, COLORS.dust[2], { drag: 3 });
    },
    'fan:seated'(p = {}) {
      agentsSeenAt = performance.now();
      if (M.mode() !== 'full' || p.x == null || Math.random() > 0.2) return;
      const [x, y] = screenOf({ x: +p.x, y: +p.y, z: +(p.z ?? 0.8) }); world.sparkle(x, y, 3, COLORS.green, { speed: 30, stars: false });
    },
    'fan:left'() { agentsSeenAt = performance.now(); },
    'fan:thought'(p = {}) {
      agentsSeenAt = performance.now();
      const text = thoughtText(p); if (!text) return;
      const sc = scene.get();
      const h = p.id != null && crowd3d()?.headOf?.(p.id);
      if (h) { B.bubble(text, h[0], h[1], h[2] + 0.25); return; }
      const g = p.x != null ? { x: +p.x, y: +p.y } : sc.seats.length ? sc.seats[(Math.random() * sc.seats.length) | 0] : sc.pitch;
      B.bubble(text, g.x, g.y, (+(p.z ?? g.z ?? 0)) + 1.1);
    },
    'fan:spend'(p = {}) {
      if (M.mode() !== 'full' || p.x == null) return;
      const w = view.w(+p.x, +p.y, 1); world.pop('+' + M.F(+p.amount || 0) + ' €', w[0], w[1], { size: 12, world: true, dur: 0.9, rise: 20 });
    },
    'goal'({ team } = {}) {
      const home = team == null || team === 'home' || team === 'H' || team === 0 || team === true || team === 'heim';
      const sf = world.safe();
      if (!home) { if (!world.slotBusy()) world.pop('Gegentor …', sf.x + sf.w / 2, sf.y + sf.h * 0.3, { size: 18, color: '#c7d0da', shadow: '#222' }); return; }
      const now = performance.now();
      if (now - lastGoal < 6000 || world.banner('TOR!', { prio: 2 }) === false) {
        world.pop('Tor!', sf.x + sf.w / 2, sf.y + sf.h * 0.35, { size: 26, color: '#ffffff', shadow: '#c62828' }); crowdFx('jump', 1.1); M.haptic(30); return;
      }
      lastGoal = now;
      world.flash('#ffffff', 0.3, 0.35);
      crowdFx('jump', 1.3); setTimeout(() => crowdFx('wave', 3.4), 1100);
      standConfetti(60);
      dom.shake(M.stageEls(), 4);
      M.haptic([40, 30, 70]);
    },
    'time:dusk'(p) { lightsOn('dusk' + (p?.day ?? '')); },
    'lights:on'(p) { lightsOn('on' + (p?.day ?? Date.now())); },
    'daytime'(p = {}) { if (/dusk|night|abend|nacht/i.test(p.phase || '')) lightsOn('dusk' + (p.day ?? '')); else lightsOnFor = null; },
    'weather'(p = {}) { if (/wind|storm/i.test(p.kind || p.type || '')) B.gust(scene.get().bounds); },
  };
}
