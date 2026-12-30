// Central keymap (ENGINE): ONE keydown listener for the whole game, driven by a declarative table.
//   { id, keys:[spec…], label (German), group, show (display string), when?(ctx), run(ctx, e), repeat?, swallow? }
// A spec is "[Mod+][Shift+]<key>":
//   - lowercase letter / symbol ('m', '+', '?')   → matched on e.key (the printed label; layout-independent mnemonics)
//   - KeyW, Digit1, Numpad1, ArrowUp, Escape, …   → matched on e.code (the physical position: WASD, Q/E, digits)
//   - Mod = Ctrl or Cmd. Shift must match exactly for letters/codes; symbols ('+', '?') ignore Shift (they need it on some layouts).
// German QWERTZ: undo is Strg/Cmd + the key LABELLED Z (e.code 'KeyY'), so it is matched on e.key – like the OS does.
// Non-Latin layouts (e.key not a-z) fall back to the physical letter from e.code.
// Keys are ignored while typing (input/textarea/select/contenteditable) and during IME composition.
// The world/camera/UI are reached through their public APIs only (world.*, ui.keys.*, game.save); every UI call is
// optional so `?ui=stub` still gets the world shortcuts.
import { saveMessage } from './save.js';
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const MOD = IS_MAC ? '⌘' : 'Strg';
const PAN = 80;

const PATH_IDS = ['promenade', 'pflaster', 'kiesweg', 'trampelpfad'];   // best first

function keyName(e) {
  const k = e.key || '';
  if (k.length === 1 && /[a-z]/i.test(k)) return k.toLowerCase();
  if (k.length === 1 && /\p{L}/u.test(k) && /^Key[A-Z]$/.test(e.code || '')) return e.code.slice(3).toLowerCase();   // Cyrillic/Greek … → physical letter
  return k;
}
function parse(spec) {
  const parts = spec.split('+'), key = parts.pop() || '+';   // 'Mod++' → key '+'
  const mods = new Set(parts.filter(Boolean));
  const byCode = /^(Key[A-Z]|Digit\d|Numpad\w+|Arrow\w+|Escape|Tab|Enter|NumpadEnter|Space|Delete|Backspace|Home|End)$/.test(key);
  return { key, byCode, mod: mods.has('Mod'), shift: mods.has('Shift'), symbol: !byCode && !/^[a-z]$/.test(key) };
}
function matches(p, e) {
  if (!!(e.ctrlKey || e.metaKey) !== p.mod || e.altKey) return false;
  if (!p.symbol && !!e.shiftKey !== p.shift) return false;
  return p.byCode ? e.code === p.key : keyName(e) === p.key;
}
const typing = (t) => !!t && ((/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') && t.type !== 'range') || t.isContentEditable);

export function createKeys() {
  let ctx = null, on = false, lastPath = null;
  const W = () => ctx && ctx.world;
  const U = () => (ctx && ctx.ui && ctx.ui.keys) || null;
  const call = (o, fn, ...a) => (o && typeof o[fn] === 'function' ? o[fn](...a) : undefined);
  const toast = (t) => { const u = ctx && ctx.ui; if (u && typeof u.toast === 'function') u.toast({ ms: 1600, ...t }); };
  const free = () => { const u = U(); return !u || (!u.modalKind && !u.shopOpen); };   // nothing covering the stage
  const camChanged = () => { const w = W(); if (w && ctx.game && ctx.game.bus) ctx.game.bus.emit('camera:changed', { zoom: w.camera.zoom, rot: w.camera.rot }); };
  const isPiece = (t) => !!t && t !== 'bulldoze' && t !== 'land' && t !== 'move';
  const hasMove = () => { const w = W(); return !!w && (typeof w.startMove === 'function' || typeof w.moveStart === 'function'); };

  function setTool(t) { const w = W(); if (!w) return; const u = U(); if (u && u.pickTool && t) { if (w.tool !== t) u.pickTool(t); } else w.setTool(t); }
  function toggleTool(t) { const w = W(); if (!w) return; if (w.tool === t) w.setTool(null); else setTool(t); }
  function pan(dx, dy, e) { const w = W(); if (!w) return; call(w, 'cancelCameraAnim'); const s = e && e.shiftKey ? 3 : 1; w.camera.pan(dx * s, dy * s); camChanged(); if (w.tool) call(w, 'hover', w.camera.vw / 2, w.camera.vh / 2); }
  function rotate(dir) {
    const w = W(); if (!w || !w.tool) return false;
    if (w.tool === 'move' ? !w.moving : !isPiece(w.tool)) return false;
    for (let i = 0; i < (dir < 0 ? 3 : 1); i++) w.rotateTool();
    call(ctx.game && ctx.game.bus, 'emit', 'ui:rotate', {});
    return true;
  }
  function escape() {
    const w = W(), u = U();
    if (u && u.modalKind) return u.closeModal(), true;
    if (u && u.shopOpen) return u.closeShop(), true;
    if (!w) return false;
    if (w.moving) return call(w, 'moveCancel'), true;
    if (w.dragging) return call(w, 'cancelDrag'), true;
    const bd = call(w, 'bulldozeSelection');
    if (w.tool === 'bulldoze' && bd && bd.pending) return call(w, 'bulldozeCancel'), true;
    if (w.tool) return w.setTool(null), true;
    if (w.selected) return w.select(null), true;
    if (u && u.category) return u.setCat(null), true;
    return false;
  }
  function confirm() {
    const w = W(); if (!w) return false;
    if (w.moving) { call(w, 'moveDrop'); return true; }
    const bd = call(w, 'bulldozeSelection');
    if (w.tool === 'bulldoze' && bd && bd.pending) { const r = call(w, 'bulldozeConfirm'); if (r && r.ok === false && r.reason) toast({ icon: '🚫', title: r.reason, kind: 'bad' }); return true; }
    return false;
  }
  function remove() {
    const w = W(), u = U(); if (!w) return;
    if (w.moving) { call(w, 'moveCancel'); return; }                      // put the held block back
    const bd = call(w, 'bulldozeSelection');
    if (w.tool === 'bulldoze') { if (bd && bd.pending) confirm(); else w.setTool(null); return; }
    if (w.selected != null) {
      if (u && u.removeSelected) { u.removeSelected(); return; }
      const r = w.bulldoze(w.selected); if (r && r.ok === false) toast({ icon: '🚫', title: r.reason || 'Geht nicht', kind: 'bad' }); else w.select(null);
      return;
    }
    setTool('bulldoze');
  }
  function move() {
    const w = W(); if (!w) return;
    if (!hasMove()) { toast({ icon: '✋', title: 'Verschieben gibt es noch nicht', kind: 'bad' }); return; }
    if (w.moving) { call(w, 'moveDrop'); return; }
    if (w.selected != null) { (w.startMove || w.moveStart)(w.selected); return; }
    toggleTool('move');
  }
  function pathTool() {
    const w = W(); if (!w) return;
    if (isPiece(w.tool) && PATH_IDS.includes(w.tool)) { lastPath = w.tool; w.setTool(null); return; }
    const u = U(), items = u && u.catalog ? u.catalog().flatMap((c) => c.items || []) : null;
    const st = (id) => (items ? items.find((i) => i.id === id) : (w.defOf(id) ? { unlocked: true, affordable: true } : null));
    const ok = (id) => { const i = st(id); return i && i.unlocked; };
    const pick = (lastPath && ok(lastPath) && lastPath) || PATH_IDS.find((id) => ok(id) && st(id).affordable !== false) || PATH_IDS.slice().reverse().find(ok);
    if (!pick) { toast({ icon: '🔒', title: 'Noch kein Weg freigeschaltet', kind: 'bad' }); return; }
    lastPath = pick; setTool(pick);
  }
  function filter() {
    const w = W(); if (!w || w.tool !== 'bulldoze') return false;
    const f = (call(w, 'bulldozeSelection') || {}).filter === 'paths' ? 'all' : 'paths';
    call(w, 'setBulldozeFilter', f);
    toast({ icon: f === 'paths' ? '🛤️' : '🧱', title: f === 'paths' ? 'Abriss: Nur Wege' : 'Abriss: Alles' });
    return true;
  }
  function grid() {
    const w = W(); if (!w) return;
    w.showGrid = !w.showGrid;
    const s = ctx.game && ctx.game.state; if (s) (s.settings ||= {}).grid = w.showGrid;
    call(w, 'onGridToggle', w.showGrid);
    camChanged();
    toast({ icon: '▦', title: w.showGrid ? 'Raster an' : 'Raster aus' });
  }
  function save() {
    const g = ctx.game;
    try { g.save(); toast(saveMessage(g.saveState.result)); } catch { toast(saveMessage('failed')); }
  }
  function fitView() { const w = W(); if (!w) return false; if (w.fitSmooth) w.fitSmooth(); else { call(w, 'cancelCameraAnim'); w.fit(); } }
  // Ausbauen (U): the marked stand (or the block carried with the move tool) one family up in place; ⇧U the whole side
  function upgrade(scope) {
    const u = U(); if (u && u.upgrade) return u.upgrade(scope);
    const w = W(); if (!w || typeof w.upgradeSelected !== 'function') { toast({ icon: '▲', title: 'Ausbauen gibt es noch nicht', kind: 'bad' }); return false; }
    const r = w.upgradeSelected(scope, { push: true });
    if (r && r.ok === false && r.reason) toast({ icon: '▲', title: r.reason, kind: 'bad' });
  }
  function undo() { const u = U(); if (u && u.undo) return u.undo(); const r = call(W(), 'undo'); if (r && r.ok === false && r.reason) toast({ icon: '↩️', title: r.reason, kind: 'bad' }); }

  // ── the table ───────────────────────────────────────────────────────
  // group: 'bauen' | 'werkzeug' | 'kamera' | 'spiel'; `show` is what the help overlay prints; `hint` is the short badge on buttons.
  const T = [
    { id: 'cat', group: 'bauen', show: '1 – 9', label: 'Bau-Kategorie öffnen / schließen', keys: [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => ['Digit' + n, 'Numpad' + n]),
      when: free, run: (c, e) => { const u = U(); if (!u) return false; const n = +(e.code.slice(-1)); const cat = u.catalog()[n - 1]; if (!cat) return false; u.setCat(u.category === cat.id ? null : cat.id); } },
    { id: 'cycle', group: 'bauen', show: 'Tab / ⇧ Tab', label: 'Nächstes / voriges Teil im Katalog', keys: ['Tab', 'Shift+Tab'], repeat: true,
      when: free, run: (c, e) => { const u = U(); if (!u || !u.cycleItem) return false; u.cycleItem(e.shiftKey ? -1 : 1); } },
    { id: 'rotate', group: 'bauen', show: 'R / ⇧ R', hint: 'R', label: 'Teil drehen (auch beim Verschieben) / andersherum', keys: ['r', 'Shift+r'], repeat: true,
      when: free, run: (c, e) => rotate(e.shiftKey ? -1 : 1) },
    // stand sizes (1·2·4·8er, js/world cycleToolSize); ',' '.' for QWERTZ where [ ] need AltGr
    { id: 'size', group: 'bauen', show: ', / . · [ / ]', hint: ', .', label: 'Tribüne: kleinere / größere Blocklänge', keys: [',', '.', '[', ']'], repeat: true,
      when: free, run: (c, e) => { const w = W(); if (!w || typeof w.cycleToolSize !== 'function' || !w.toolSizes) return false; w.cycleToolSize(e.key === ',' || e.key === '[' ? -1 : 1); } },
    { id: 'confirm', group: 'bauen', show: '↵ Enter', hint: '↵', label: 'Bestätigen (Abriss-Auswahl, Absetzen)', keys: ['Enter', 'NumpadEnter'],
      when: free, run: () => confirm() },
    { id: 'cancel', group: 'bauen', show: 'Esc', hint: 'Esc', label: 'Abbrechen · Werkzeug weglegen · Fenster schließen', keys: ['Escape'], run: () => escape() },
    { id: 'undo', group: 'bauen', show: `${MOD} Z`, hint: `${MOD}Z`, label: 'Rückgängig', keys: ['Mod+z'], repeat: true, when: free, run: () => undo() },

    { id: 'move', group: 'werkzeug', show: 'M', hint: 'M', label: 'Verschieben (markiertes Teil aufnehmen)', keys: ['m'], when: free, run: () => move() },
    { id: 'upgrade', group: 'werkzeug', show: 'U / ⇧ U', hint: 'U', label: 'Ausbauen: markierte Tribüne / ganze Seite eine Stufe größer', keys: ['u', 'Shift+u'], when: free, run: (c, e) => upgrade(e.shiftKey ? 'side' : 'one') },
    { id: 'remove', group: 'werkzeug', show: 'X / Entf / ⌫', hint: 'X', label: 'Abriss · markiertes Teil abreißen', keys: ['x', 'Delete', 'Backspace'], when: free, run: () => remove() },
    { id: 'filter', group: 'werkzeug', show: 'F', hint: 'F', label: 'Abriss-Filter: Nur Wege / Alles', keys: ['f'], when: free, run: () => filter() },
    { id: 'path', group: 'werkzeug', show: 'P', hint: 'P', label: 'Weg bauen (bester freigeschalteter Weg)', keys: ['p'], when: free, run: () => pathTool() },
    { id: 'land', group: 'werkzeug', show: 'L', hint: 'L', label: 'Land kaufen', keys: ['l'], when: free, run: () => toggleTool('land') },
    { id: 'grid', group: 'werkzeug', show: 'G', hint: 'G', label: 'Raster ein / aus', keys: ['g'], when: free, run: () => grid() },

    { id: 'view', group: 'kamera', show: 'Q / E', hint: 'E', label: 'Ansicht drehen', keys: ['KeyQ', 'KeyE'], repeat: true,
      when: free, run: (c, e) => W() && W().rotateView(e.code === 'KeyQ' ? -1 : 1) },
    // Vogelperspektive (3D only: world.canTopDown; the 2D fallback has no top-down view, V then does nothing)
    { id: 'topdown', group: 'kamera', show: 'V', hint: 'V', label: 'Vogelperspektive ein / aus (⇧ + Rechtsklick ziehen = neigen)', keys: ['v'],
      when: () => free() && !!W() && !!W().canTopDown, run: () => { const w = W(); if (!w.toggleTopDown) return false; w.toggleTopDown(); camChanged(); } },
    { id: 'pan', group: 'kamera', show: 'W A S D / Pfeile', label: 'Schwenken (mit ⇧ schneller)', repeat: true,
      keys: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].flatMap((k) => [k, 'Shift+' + k]), when: free,
      run: (c, e) => { const k = e.code; pan(/A$|Left$/.test(k) ? PAN : /D$|Right$/.test(k) ? -PAN : 0, /W$|Up$/.test(k) ? PAN : /S$|Down$/.test(k) ? -PAN : 0, e); } },
    { id: 'zoom', group: 'kamera', show: '+ / − / Mausrad', label: 'Zoomen', keys: ['+', '=', '-', '_', 'NumpadAdd', 'NumpadSubtract'], repeat: true,
      when: free, run: (c, e) => { const w = W(); if (!w) return false; const f = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd' ? 1.25 : 1 / 1.25; if (w.zoomSmooth) w.zoomSmooth(f); else { call(w, 'cancelCameraAnim'); w.zoomBy(f); } } },
    { id: 'fit', group: 'kamera', show: '0', hint: '0', label: 'Ganzes Stadion zeigen', keys: ['Digit0', 'Numpad0'], when: free, run: () => fitView() },
    { id: 'centre', group: 'kamera', show: 'Pos1 / C', hint: 'C', label: 'Aufs Stadion zentrieren', keys: ['Home', 'c'], when: free, run: () => fitView() },

    { id: 'kickoff', group: 'spiel', show: 'Leertaste', hint: '␣', label: 'Anpfiff (wenn möglich)', keys: ['Space'], swallow: true,
      when: free, run: () => { const u = U(); if (!u || !u.kickoff) return false; if (u.canKickoff && !u.canKickoff()) return false; u.kickoff(); } },
    { id: 'shop', group: 'spiel', show: 'B', hint: 'B', label: 'Laden öffnen / schließen', keys: ['b'], when: () => { const u = U(); return !!u && !u.modalKind; }, run: () => U().openShop() },
    { id: 'finance', group: 'spiel', show: 'K', hint: 'K', label: 'Spieltag & Kasse', keys: ['k'], when: () => { const u = U(); return !!u && !u.shopOpen && (!u.modalKind || u.modalKind === 'finance'); },
      run: () => { const u = U(); if (u.modalKind === 'finance') u.closeModal(); else u.openFinance(); } },
    ...[['ladder', 'T', 'Stufen ansehen', 'openLadder'], ['settings', 'O', 'Einstellungen', 'openSettings']].map(([id, k, label, open]) => ({ id, group: 'spiel', show: k, hint: k, label, keys: [k.toLowerCase()],
      when: () => { const u = U(); return !!u && !u.shopOpen && (!u.modalKind || u.modalKind === id); }, run: () => { const u = U(); if (u.modalKind === id) u.closeModal(); else if (u[open]) u[open](); else return false; } })),
    { id: 'save', group: 'spiel', show: `${MOD} S`, label: 'Jetzt speichern', keys: ['Mod+s'], run: () => save() },
    { id: 'help', group: 'spiel', show: 'H / ?', hint: '?', label: 'Diese Übersicht', keys: ['h', '?'], when: () => { const u = U(); return !!u && !u.shopOpen && (!u.modalKind || u.modalKind === 'keys'); },
      run: () => { const u = U(); if (u.modalKind === 'keys') u.closeModal(); else u.openKeys(); } },
  ];
  for (const t of T) t.specs = t.keys.map(parse);
  // conflict check (dev aid): two entries must never share a spec
  const seen = new Map();
  for (const t of T) for (const k of t.keys) { if (seen.has(k)) console.warn(`[keys] ${k} doppelt: ${seen.get(k)} / ${t.id}`); seen.set(k, t.id); }

  const MOUSE = [
    { group: 'kamera', show: 'Rechts-/Mittelklick ziehen', label: 'Schwenken (ohne Werkzeug auch Linksklick)' },
    { group: 'bauen', show: 'Klicken & ziehen', label: 'Reihe / Weg bauen · Abriss-Rahmen' },
  ];
  const GROUPS = [['bauen', 'Bauen'], ['werkzeug', 'Werkzeuge'], ['kamera', 'Kamera'], ['spiel', 'Spiel']];

  let last = null;
  function onKey(e) {
    if (!ctx || e.isComposing || e.keyCode === 229 || (typing(e.target) && e.key !== 'Escape')) return;
    for (const t of T) {
      if (!t.specs.some((p) => matches(p, e))) continue;
      if (e.repeat && !t.repeat) { e.preventDefault(); return; }
      if (t.when && !t.when(ctx)) return;
      let r;
      try { r = t.run(ctx, e); } catch (err) { console.warn('[keys]', t.id, err); }
      if (r !== false || t.swallow) e.preventDefault();
      last = { id: t.id, ok: r !== false, t: performance.now() };
      return;
    }
  }

  return {
    table: T, groups: GROUPS, mouse: MOUSE, isMac: IS_MAC, mod: MOD,
    /** short badge for a button ('R', '⌘Z' …) or '' */
    hint: (id) => (T.find((t) => t.id === id) || {}).hint || '',
    entry: (id) => T.find((t) => t.id === id) || null,
    get last() { return last; },
    attach(c) {
      ctx = c;
      const w = c.world, s = c.game && c.game.state;
      if (w && s && s.settings && s.settings.grid) w.showGrid = true;
      if (!on && typeof window !== 'undefined') { window.addEventListener('keydown', onKey); on = true; }
      return this;
    },
    detach() { if (on) window.removeEventListener('keydown', onKey); on = false; ctx = null; },
    handle: onKey,
  };
}
