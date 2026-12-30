// installAudio(game): sound for the matchday, driven only by events on the bus. The sounds themselves are in sounds.js.
// - The AudioContext is created in the first tap or key press, never before, and only if sound is on.
// - It runs only while sound is on and the page is visible; otherwise it is suspended.
// - Any error in here ends in silence, never in a broken game.
// Settings (in the save, like the others): settings.sound (default on), settings.volume 0…100 (default 60).
import { SOUNDS, createMixer, createCrowd, crowdLevel } from './sounds.js';

export const VOLUME = 60;
// shortest time between two starts of the same sound (ms), so a long row or a flood of events stays one knock at a time
const GAP = { kickoff: 2000, final: 2000, cheer: 2500, groan: 2500, coin: 250, build: 160, built: 600, demolish: 300, tier: 1500, event: 800, invalid: 350 };
const PER_SECOND = 7;                                         // all sounds together
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];

export function installAudio(game) {
  let ctx = null, mixer = null, crowd = null, broken = false, woken = 0;
  let recent = [];
  const last = {}, counts = {}, log = [];
  const settings = () => game.state?.settings || {};
  const volume = () => { const v = settings().volume; return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : VOLUME; };
  const enabled = () => !broken && settings().sound !== false && volume() > 0;

  function safe(fn) {
    if (broken) return;
    try { fn(); } catch (e) { broken = true; console.info('[audio] kein Ton:', e && e.message); try { ctx?.close?.()?.catch?.(() => {}); } catch {} ctx = mixer = crowd = null; }
  }
  const quiet = (p) => p?.catch?.(() => {});                   // iOS refuses resume() outside a tap; the next tap tries again

  function create() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('WebAudio fehlt');
    // iPhone: a game, not a music player. Obeys the mute switch and leaves the player's own music running
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch {}
    ctx = new AC();
    mixer = createMixer(ctx);
    ctx.onstatechange = () => { if (ctx && ctx.state === 'interrupted') return; apply(); };   // e.g. after a phone call
  }
  /** Bring the context in line with the settings and the page. */
  function apply() {
    safe(() => {
      if (!ctx) return;
      if (enabled() && !document.hidden) {
        mixer.volume(volume());
        if (ctx.state !== 'running') quiet(ctx.resume());
        syncCrowd();
      } else {
        if (crowd) { crowd.stop(); crowd = null; mixer.cut(); }
        if (ctx.state === 'running') { mixer.cut(); quiet(ctx.suspend()); }
      }
    });
  }
  function onGesture() {
    if (!enabled() || ctx?.state === 'running') return;
    if (!ctx && navigator.userActivation && !navigator.userActivation.isActive) return;   // does not count as a tap (Esc, a finger just going down)
    woken = performance.now();
    safe(() => { if (!ctx) create(); });
    apply();
  }

  function play(name, o) {
    if (!ctx || !enabled() || document.hidden) return;
    const now = performance.now();
    // not running = still waking up: a sound may wait for that right after a tap, but a catch-up after a pause is dropped
    if (ctx.state !== 'running' && now - woken > 500) return;
    recent = recent.filter((t) => now - t < 1000);
    if (now - (last[name] ?? -1e9) < GAP[name] || recent.length >= PER_SECOND) return;
    last[name] = now; recent.push(now);
    safe(() => {
      SOUNDS[name](mixer.k, ctx.currentTime + 0.01, o);
      counts[name] = (counts[name] || 0) + 1; log.push({ name, t: Math.round(now) }); if (log.length > 50) log.shift();
    });
  }

  // ---- crowd ----------------------------------------------------------------
  const level = () => { const m = game.state?.match; return m && m.phase === 'play' && m.cur && !game.paused ? crowdLevel(m.cur.attendance) : 0; };
  let want = 0;
  function setCrowd(l, seconds) {
    want = l;
    if (!ctx || !enabled() || document.hidden || (!crowd && !l)) return;
    safe(() => { crowd ||= createCrowd(mixer.k); crowd.to(l, seconds); });
  }
  const syncCrowd = () => setCrowd(level(), 1.5);

  // ---- events ---------------------------------------------------------------
  const H = {
    'matchday:start'() { play('kickoff'); setCrowd(level(), 3); },
    'matchday:end'(p) { play('final'); setCrowd(0, 5); if (p.revenue > 0) setTimeout(() => play('coin'), 1400); },
    'goal'(p) { play(p.team === 'away' ? 'groan' : 'cheer', { level: level() }); },
    // the steady income from the stands stays silent: a clink every second would only annoy
    'rescue'() { play('coin'); }, 'shop:bought'() { play('coin'); }, 'shop:sold'() { play('coin'); }, 'shop:refund'() { play('coin'); }, 'land:bought'() { play('coin'); },
    'piece:placed'() { play('build'); }, 'piece:moved'() { play('build'); }, 'piece:built'() { play('built'); },
    'piece:removed'(p) { if (!p.upgrade) play('demolish'); }, 'world:removedMany'() { play('demolish'); },
    'place:invalid'() { play('invalid'); }, 'upgrade:invalid'() { play('invalid'); },
    // the sound comes with the dialog, which may have waited in the queue
    'ui:modal'(p) { if (p.open && p.kind === 'tierup') play('tier'); else if (p.open && p.kind === 'event') play('event'); },
    'settings:changed'(p) { if (p.key !== 'sound' && p.key !== 'volume') return; onGesture(); apply(); play('coin'); },   // a sample of the new volume
  };
  for (const n of ['save:imported', 'save:reset', 'save:role', 'game:fault', 'game:resumed']) H[n] = apply;
  const offs = Object.entries(H).map(([n, f]) => game.bus.on(n, (p) => f(p || {})));
  for (const g of GESTURES) addEventListener(g, onGesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', apply);

  return {
    play,
    /** For tests: what was really played, by name and in order. */
    counts, log,
    get context() { return ctx; }, get state() { return broken ? 'broken' : ctx ? ctx.state : 'none'; }, get crowd() { return want; }, get volume() { return enabled() ? volume() : 0; },
    destroy() {
      for (const off of offs) off();
      for (const g of GESTURES) removeEventListener(g, onGesture, { capture: true });
      document.removeEventListener('visibilitychange', apply);
      safe(() => { if (ctx) { ctx.onstatechange = null; quiet(ctx.close()); } ctx = null; });
    },
  };
}
export default installAudio;
