// Game engine: fixed 10 Hz sim, rAF render (paused when hidden), save/load/migrate,
// autosave, offline catch-up from wall-clock timestamps, export/import.
import { createBus } from './bus.js';
import { SAVE_KEY, ENVELOPE, storage, readRaw, writeRaw, clearRaw, wrap, unwrap, b64encode, readBackup, writeBackupOnce, writeBackupTag, addBackup, newestBackup, listBackups, readBackupKey } from './save.js';
import { createTabLock } from './tablock.js';

export const SIM_HZ = 10;
export const SIM_DT = 1 / SIM_HZ;
export const AUTOSAVE_MS = 10_000;
export const OFFLINE_MIN_S = 60;            // gaps shorter than this are simulated silently with ticks
export const BACKUP_MIN_MS = 10 * 60_000, BACKUP_EVERY_MS = 30 * 60_000;   // spacing of the automatic backups
export const OFFLINE_CAP_S = 8 * 3600;      // default cap; logic can override via CONTENT.config.offlineCapSeconds

export function createGame({ logic, world = null, autostart = false, debug = false } = {}) {
  if (!logic) throw new Error('createGame: logic fehlt');
  const bus = createBus();
  let state = null;
  let lastWall = Date.now();      // wall-clock time up to which the sim has advanced
  let timeOffset = 0;             // debug: shift game.now() into the future
  let simTimer = 0, rafId = 0, saveTimer = 0, running = false;
  let lastFrameTs = 0, lastSaveAt = 0;
  const frameFns = new Map();     // fn → {errs, until}: a throwing frame function is retried, never dropped
  // docs/SAVE-DESIGN.md: reasons why the game stands still and writes nothing
  let hold = null;                // {kind: 'damaged'|'newer'|'foreign', reason}: the stored save could not be opened and stays untouched
  let simFault = null, tickErrs = 0, tickBad = false;
  let lastRaw = null;             // the stored text this tab last read or wrote; anything else there came from another tab
  const paused = () => !!(hold || simFault || lock.role === 'guest');

  const emit = (name, payload) => bus.emit(name, payload);

  function now() { return Date.now() + timeOffset; }

  function offlineCap() {
    const c = logic.CONTENT && (logic.CONTENT.config || logic.CONTENT.balance || {});
    const sel = logic.select && typeof logic.select.offlineCap === 'function' ? logic.select.offlineCap(state) : null;
    return sel || c.offlineCapSeconds || c.offlineCap || OFFLINE_CAP_S;
  }

  function ensureShape(s) {
    if (!s || typeof s !== 'object') s = logic.initialState();
    if (!s.settings || typeof s.settings !== 'object') s.settings = {};
    if (s.settings.motion === undefined) s.settings.motion = true;
    return s;
  }

  /** Parse, check and convert a save text without touching the running game. → {ok, state, savedAt, raw} | {ok:false, kind, reason} */
  function open(text) {
    let raw;
    try { raw = unwrap(text); } catch (e) { return { ok: false, kind: 'damaged', reason: e.message || String(e) }; }
    if (!raw) return { ok: false, kind: 'damaged', reason: 'Leerer Spielstand' };
    if (raw.format > ENVELOPE) return { ok: false, kind: 'newer', reason: 'Der Spielstand stammt aus einer neueren Version des Spiels' };
    const c = typeof logic.checkSave === 'function' ? logic.checkSave(raw.state) : { ok: true };
    if (!c.ok) return c;
    try { return { ok: true, raw, savedAt: raw.savedAt, state: ensureShape(typeof logic.migrate === 'function' ? logic.migrate(JSON.parse(JSON.stringify(raw.state))) : raw.state) }; }
    catch (e) { console.warn('[engine] migrate failed', e); return { ok: false, kind: 'damaged', reason: 'Der Spielstand lässt sich nicht umwandeln' }; }
  }

  // ---- simulation ---------------------------------------------------------
  function simStep(dt) {
    if (simFault) return;
    try { logic.tick(state, dt, emit, world); tickBad = false; tickErrs = Math.max(0, tickErrs - 0.2); }
    catch (e) {
      if (!simStep.warned) { simStep.warned = 1; console.warn('[engine] tick failed', e); }
      tickBad = true;                                         // save() refuses while the last step failed
      if (++tickErrs >= 10) { simFault = String(e && e.message || e); emit('game:fault', { kind: 'sim', message: simFault }); return; }
    }
    if (world) { try { world.step(dt); } catch (e) { if (!simStep.wwarned) { simStep.wwarned = 1; console.warn('[engine] world.step failed', e); } } }
  }

  /** Advance the sim by `sec` seconds of game time (speed already applied). */
  function advance(sec) {
    // keep each logic tick ≤ 1 s so high debug speeds stay stable
    let left = sec;
    while (left > 1e-6) { const d = Math.min(1, left); simStep(d); left -= d; }
  }

  function runOffline(seconds, reason = 'offline') {
    const capped = Math.min(seconds, offlineCap());
    if (capped <= 0) return { earned: 0, seconds: 0 };
    let emitted = false;
    const em = (n, p) => { if (n === 'offline') emitted = true; emit(n, p); };
    let res = { earned: 0, seconds: capped };
    try {
      if (world && world.agents) world.agents.clear();
      if (typeof logic.offline === 'function') res = logic.offline(state, capped, em, world) || res;
      else advance(capped);
    } catch (e) { console.warn('[engine] offline failed', e); }
    const payload = { seconds: res.seconds ?? capped, earned: res.earned ?? 0, away: seconds, capped: seconds > capped, reason, ...res };
    game.lastOffline = { ...payload, at: now() };
    if (!emitted) emit('offline', payload);
    emit('state:changed', { reason: 'offline' });
    return payload;
  }

  /** Catch up a wall-clock gap (ms). Short gaps tick, long ones use logic.offline. */
  function catchUp(gapMs, reason) {
    if (gapMs <= 0) return null;
    const sec = gapMs / 1000;
    if (sec >= OFFLINE_MIN_S) return runOffline(sec, reason);
    advance(sec * game.speed);
    emit('state:changed', { reason: 'catchup' });
    return null;
  }

  function simLoop() {
    const t = now();
    if (paused()) { lastWall = t; return; }
    let gap = t - lastWall;
    if (gap < 0) { lastWall = t; return; }                // clock went backwards
    if (gap > 5000) { lastWall = t; catchUp(gap, 'stall'); return; }
    const steps = Math.floor(gap / (SIM_DT * 1000));
    if (!steps) return;
    lastWall += steps * SIM_DT * 1000;
    for (let i = 0; i < steps; i++) {
      advance(SIM_DT * game.speed);
      emit('tick', { dt: SIM_DT * game.speed });
    }
    emit('state:changed', { reason: 'tick' });
    if (t - lastSaveAt > AUTOSAVE_MS) saveSoon();
  }
  // autosave off the input path (night_ux): JSON + localStorage of a big save is 2–6 ms (4× throttled) and landed inside a
  // sim tick; now it runs in an idle slice (requestIdleCallback, Safari: setTimeout 0 after the current task), once.
  // pagehide / hidden tab / export still save synchronously.
  let saveQueued = 0;
  const ric = typeof requestIdleCallback === 'function' ? (f) => requestIdleCallback(f, { timeout: 2000 }) : (f) => setTimeout(f, 0);
  function saveSoon() { if (saveQueued) return; saveQueued = 1; lastSaveAt = now(); ric(() => { saveQueued = 0; if (running) save(); }); }

  // ---- render loop --------------------------------------------------------
  // window unfocused for > 5 s (game visible next to another app): frames on a 200 ms timer instead of 60 Hz rAF wakeups
  // (night_ux: the renderers draw at 5 fps then anyway; real Safari WebContent 20 % → see docs). Focus resumes rAF at once.
  let blurAt = 0, slowT = 0;
  addEventListener('blur', () => { blurAt = performance.now(); });
  addEventListener('focus', () => { blurAt = 0; if (slowT) { clearTimeout(slowT); slowT = 0; rafId = requestAnimationFrame(frame); } });
  const FRAME_ERRS = 8;                                      // ≈ 1.5 s without a picture → notice
  function next() {
    if (blurAt && performance.now() - blurAt > 5000) { rafId = -1; slowT = setTimeout(() => { slowT = 0; rafId = requestAnimationFrame(frame); }, 200); }
    else rafId = requestAnimationFrame(frame);
  }
  function frame(ts) {
    rafId = 0;
    if (!running || document.hidden) return;
    const dt = lastFrameTs ? Math.min(0.1, (ts - lastFrameTs) / 1000) : 0;
    lastFrameTs = ts;
    for (const [fn, f] of frameFns) {
      if (ts < f.until) continue;
      try { fn(ts / 1000, dt); if (f.errs) { if (f.errs >= FRAME_ERRS) emit('game:recovered', { kind: 'frame' }); f.errs = 0; f.until = 0; } }
      catch (e) {
        if (!f.errs) console.warn('[engine] frame fn', e);
        f.errs++; if (f.errs >= 3) f.until = ts + 250;        // three quick tries, then four a second
        if (f.errs === FRAME_ERRS) emit('game:fault', { kind: 'frame', message: String(e && e.message || e) });
      }
    }
    next();
  }
  function startLoops() {
    if (!simTimer) simTimer = setInterval(simLoop, SIM_DT * 1000);
    if (!saveTimer) saveTimer = setInterval(() => { if (now() - lastSaveAt >= AUTOSAVE_MS - 50) saveSoon(); }, AUTOSAVE_MS);
    if (!rafId && !document.hidden) { lastFrameTs = 0; rafId = requestAnimationFrame(frame); }
  }
  function stopLoops() {
    clearInterval(simTimer); simTimer = 0;
    clearInterval(saveTimer); saveTimer = 0;
    if (slowT) { clearTimeout(slowT); slowT = 0; }
    if (rafId > 0) cancelAnimationFrame(rafId); rafId = 0;
  }

  function onVisibility() {
    if (!running) return;
    if (document.hidden) { simLoop(); save(); stopLoops(); emit('app:hidden'); }
    else {
      const gap = now() - lastWall; lastWall = now();
      if (!paused()) catchUp(gap, 'resume');
      startLoops(); emit('app:visible', { away: gap / 1000 });
    }
  }
  function onPageHide() { if (running) save(); }
  function onLeave() { onPageHide(); lock.leave(); }
  // back/forward cache: this page gave its save away when it was left, so start again from what is stored now
  function onPageShow(e) { if (e.persisted) location.reload(); }

  // ---- persistence (docs/SAVE-DESIGN.md) ----------------------------------
  const lock = createTabLock({
    store: storage(), session: (() => { try { return sessionStorage; } catch { return null; } })(), target: globalThis, key: SAVE_KEY + ':tab',
    onRole: (role) => { if (role === 'owner') backupLoaded(); emit('save:role', { role }); },
    onHandover: () => { if (running) { simLoop(); save(); } },
  });
  const worthKeeping = (s) => !!s && ((s.tier | 0) > 0 || ((s.stats && s.stats.placed) | 0) >= 5);
  let loaded = null;                                          // {text, at}: the save as it was read, backed up once this tab owns it
  function backupLoaded() {
    if (!loaded || hold) return;
    const b = newestBackup('auto'), l = loaded; loaded = null;
    if (!b || Math.abs(l.at - b.at) >= BACKUP_MIN_MS) addBackup('auto', l.text, l.at);
    lastAuto = (newestBackup('auto') || { at: 0 }).at;
  }
  let lastAuto = 0;

  /** Write the save. True only if it is really in the browser's storage; game.saveState says what happened. */
  function save() {
    if (!state) return false;
    lastSaveAt = now();
    const pausedNow = () => { game.saveState = { result: 'paused', at: game.saveState.at }; return false; };
    if (hold || simFault || tickBad || !lock.confirm()) return pausedNow();
    const there = readRaw();
    if (there != null && there !== lastRaw) { lock.lose(); return pausedNow(); }   // another tab (or old game code) wrote it
    const text = JSON.stringify(wrap(state, lastWall || lastSaveAt));
    const result = writeRaw(text);
    if (result !== 'failed') lastRaw = text;
    const bad = game.saveState.result === 'failed' || game.saveState.result === 'memory';
    game.saveState = { result, at: result === 'stored' ? lastSaveAt : game.saveState.at };
    if (result !== 'stored') { emit('save:problem', { result }); return false; }
    emit('save', { at: lastSaveAt, recovered: bad });
    if (lastSaveAt - lastAuto >= BACKUP_EVERY_MS && worthKeeping(state)) { lastAuto = lastSaveAt; addBackup('auto', text, lastSaveAt); }
    return true;
  }

  /** Load from storage. Returns savedAt (ms) or null. Does NOT run offline. An unusable save stays where it is (hold). */
  function load() {
    const text = lastRaw = readRaw();
    hold = null; loaded = null;
    if (!text) { state = ensureShape(logic.initialState()); return null; }
    const r = open(text);
    if (!r.ok) { hold = { kind: r.kind, reason: r.reason }; console.info('[engine] save not opened, kept untouched:', r.reason); state = ensureShape(logic.initialState()); return null; }
    // a layout migration happened (e.g. the 40×28 pitch): keep the original save untouched under idle-matchday:v3:backup
    // (any old geometry counts – also a save whose marker says v3 but whose pitch/map are old – and every old geometry
    // gets its own once-only copy :backup:<sig>, so a second migration never loses the state before it)
    try {
      const lv = logic.LAYOUT_V | 0, w = r.raw.state.world;
      const need = w && (typeof logic.needsLayoutMigration === 'function' ? logic.needsLayoutMigration(w) : lv && (w.layoutV | 0) < lv);
      if (need) { writeBackupOnce(text); writeBackupTag(logic.geomSig ? logic.geomSig(w) : 'v' + (w.layoutV | 0), text); }
    } catch {}
    state = r.state;
    if (worthKeeping(state)) loaded = { text, at: r.savedAt || now() };
    return r.savedAt;
  }

  /** Before the current game is replaced: keep it. An unreadable original must be kept or nothing is replaced. */
  function setAside() {
    if (lock.role === 'guest') return { ok: false, reason: 'Das Spiel läuft in einem anderen Tab' };
    if (hold) return addBackup('kept', readRaw(), now()) ? { ok: true } : { ok: false, reason: 'Kein Platz, um den alten Spielstand aufzuheben. Sichere ihn erst als Datei.' };
    if (worthKeeping(state)) addBackup('before', simFault || tickBad ? readRaw() : JSON.stringify(wrap(state, now())), now());
    return { ok: true };
  }
  function replaceState(next, reason, event, payload) {
    state = next; lastWall = now(); loaded = null;
    const was = hold || simFault; hold = null; simFault = null; tickErrs = 0; tickBad = false;
    save();
    if (was) emit('game:resumed', {});
    emit(event, payload); emit('state:changed', { reason });
  }

  /** Look into a save text without loading it. → {ok, info:{season, tier, tierName, seats, money, pieces, savedAt}} | {ok:false, kind, reason} */
  function inspectSave(text) {
    const r = open(text); if (!r.ok) return r;
    try { return { ok: true, info: { ...(logic.saveInfo ? logic.saveInfo(r.state) : {}), savedAt: r.savedAt } }; }
    catch (e) { return { ok: false, kind: 'damaged', reason: 'Der Spielstand ist unvollständig' }; }
  }
  /** Replace the game with a save text (checked first; the current game is kept as a backup). → {ok, reason?} */
  function importSave(text, payload = {}) {
    const r = open(text); if (!r.ok) return { ok: false, kind: r.kind, reason: r.reason };
    const a = setAside(); if (!a.ok) return a;
    replaceState(r.state, 'import', 'save:imported', payload);
    return { ok: true };
  }
  function restoreBackup(key) {
    const text = key ? readBackupKey(key) : readBackup();
    return text ? importSave(text, { backup: true }) : { ok: false, reason: 'Keine Sicherung vorhanden' };
  }
  const inspectBackup = (key) => inspectSave(readBackupKey(key) || '');
  function backups() {
    return listBackups().map((b) => {
      try { const r = unwrap(readBackupKey(b.key)), s = r.state; return { ...b, at: r.savedAt || b.at, season: (s.season?.done | 0) + 1, tier: (s.tier | 0) + 1, money: +s.money || 0, pieces: s.world.pieces.length }; }
      catch { return { ...b, unreadable: true }; }
    });
  }
  function exportSave() { if (hold) return readRaw() || ''; save(); return b64encode(JSON.stringify(wrap(state, now()))); }

  function reset() {
    const a = setAside(); if (!a.ok) return a;
    clearRaw();
    // sound, vibration and so on belong to the player, not to the stadium: somebody who muted the game stays muted
    const fresh = ensureShape(logic.initialState()); fresh.settings = { ...fresh.settings, ...(state?.settings || {}) };
    replaceState(fresh, 'reset', 'save:reset', {});
    return { ok: true };
  }
  /** "Neue Saison": start again with a higher bonus. Refused unless the arena is really stored, as the save and as a backup. */
  function newSeason() {
    if (!logic.seasonReady?.(state)) return { ok: false, reason: 'Das geht erst nach „Opas Vermächtnis“' };
    if (!save() || !addBackup('season', lastRaw, now())) return { ok: false, reason: 'Deine Arena konnte nicht gesichert werden. Sichere sie erst als Datei.' };
    const next = ensureShape(logic.nextSeason(state));
    replaceState(next, 'season', 'save:reset', { season: next.season.done + 1 });
    return { ok: true };
  }
  /** Second tab: "Hier weiterspielen". The other tab saves and pauses, this one starts again from that save. */
  async function takeOver() { running = false; stopLoops(); await lock.take(); location.reload(); }

  function dispatch(name, ...args) {
    const fn = logic.actions && logic.actions[name];
    if (typeof fn !== 'function') { console.warn('[engine] unknown action', name); return { ok: false, reason: 'Unbekannte Aktion' }; }
    if (paused()) return { ok: false, reason: 'Das Spiel ist angehalten' };
    let res;
    try { res = fn(state, ...args, emit); }
    catch (e) { console.warn('[engine] action failed', name, e); res = { ok: false, reason: String(e.message || e) }; }
    if (res == null) res = { ok: true };
    emit('action', { name, args, res });
    emit('state:changed', { reason: 'action', action: name });
    return res;
  }

  /** Begin: offline catch-up since the saved timestamp, then start loops. Call after UI/motion mounted. */
  function start() {
    if (running) return;
    running = true;
    const savedAt = game._savedAt;
    lastWall = now();
    emit('state:changed', { reason: 'start' });
    if (savedAt && savedAt < lastWall) catchUp(lastWall - savedAt, 'offline');
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('beforeunload', onPageHide);
    startLoops();
    emit('game:start', {});
  }
  function stop() {
    running = false; stopLoops(); lock.release();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onLeave);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('beforeunload', onPageHide);
  }

  const game = {
    get state() { return state; },
    bus, logic, world, dispatch, save, load, exportSave, importSave, inspectSave, inspectBackup, restoreBackup, backups, readBackup: readBackupKey, takeOver, reset, newSeason, now, start, stop,
    saveState: { result: null, at: null },
    get hold() { return hold; }, get simFault() { return simFault; }, get saveRole() { return lock.role; }, get paused() { return paused(); },
    speed: 1,
    debug,
    /** Read-only helpers forwarded from logic.select with the current state bound. */
    sel(name, ...args) { const f = logic.select && logic.select[name]; return typeof f === 'function' ? f(state, ...args) : undefined; },
    onFrame(fn) { frameFns.set(fn, { errs: 0, until: 0 }); return () => frameFns.delete(fn); },
    /** Debug/test: pretend `sec` seconds passed while away (runs offline path). */
    skip(sec) { return runOffline(sec, 'debug'); },
    /** Debug/test: shift wall clock (e.g. to test offline on reload). */
    shiftClock(ms) { timeOffset += ms; },
    get running() { return running; },
  };
  game._savedAt = load();
  lock.start();
  if (world && typeof world.attach === 'function') world.attach(game);
  if (autostart) start();
  return game;
}
