// Stadion-Tycoon v2 – DOM-UI (DESIGN). mountUI(root, game, {theme, logic, world}) → ui-Handle.
// HUD (Stufe, Ziel-Balken, Münzen, Laden-Hinweis, Spieltag), Bau-Dock (Hotbar + Katalog), Platzier-Leiste,
// Laden (Skill-Baum), Spieltag & Kasse, Toasts, Modale (Event, Offline, Aufstieg, Einstellungen/Speichern).
// Gerüst einmal bauen, danach gedrosselt (≈10 Hz) nur Text/Klassen ändern. data-fx-Hooks: docs/DESIGN.md §7.
import { h, txt, cls, attr, width, keyed } from './dom.js';
import { createDialogs } from './dialogs.js';
import { mountSteps } from './steps.js';
import { fmt, fmtTime } from './fmt.js';
import { createVM } from './vm.js';
import { ICON, CATS, nodeIcon, effectText, statName } from './icons.js';
import { pieceArt, warmArt } from './sprites.js';
import { mountZoom } from './zoom.js';
import { mountSave } from './save.js';

export const UI_VERSION = 2;

const money = (n) => fmt(Math.floor(n || 0)) + ' €';
// Ticketpreise haben halbe Euro (1,50 €): nicht abrunden
const euro = (n) => { n = +n || 0; return n % 1 && Math.abs(n) < 1000 ? n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €' : money(n); };
const fans = (n) => `${fmt(n)} ${Math.floor(n) === 1 ? 'Fan' : 'Fans'}`;
const times = (n) => '×' + n.toLocaleString('de-DE');
const clock = (s) => { s = Math.max(0, Math.ceil(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const coin = () => h('i.im-coin', { 'aria-hidden': 'true' });
const icon = (name) => h('span', { html: ICON[name], style: { display: 'contents' } });

function ensureCss() {
  for (const f of ['tokens.css', 'ui.css']) {
    const href = new URL(f, import.meta.url).href;
    if (![...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href === href)) document.head.append(h('link', { rel: 'stylesheet', href }));
  }
  if (!document.querySelector('meta[name="viewport"]')) document.head.append(h('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }));
}

export function mountUI(root, game, opts = {}) {
  ensureCss();
  root = root || document.body;
  if (opts.world && !game.world) game.world = opts.world;
  const vm = createVM(game, opts.logic || game.logic);
  const W = () => game.world || opts.world || null;
  const ui = { game, vm, version: UI_VERSION };
  const offs = [];
  const on = (n, f) => { if (game.bus?.on) { const off = game.bus.on(n, f); offs.push(typeof off === 'function' ? off : () => game.bus.off?.(n, f)); } };
  const emit = (n, p) => { try { game.bus?.emit?.(n, p); } catch {} };
  let dirty = true;
  const dispatch = (name, ...a) => {
    try { const r = game.dispatch(name, ...a); dirty = true; return r ?? { ok: true }; }
    catch (e) { console.warn('[ui] dispatch', name, e); return { ok: false, reason: String(e.message || e) }; }
  };
  // Rebuild a button's content only when its key changes. Replacing children every sync tick swallows clicks in Safari
  // (mousedown and mouseup land on different nodes, so no click fires).
  const setBtn = (el, key, build) => { if (el.dataset.ck === key) return; el.dataset.ck = key; el.textContent = ''; el.append(...build()); };
  const wcall = (fn, ...a) => { const w = W(); try { const r = w && typeof w[fn] === 'function' ? w[fn](...a) : null; dirty = true; return r; } catch (e) { console.warn('[ui] world.' + fn, e); return null; } };
  const settings = () => (game.state.settings ||= {});
  const season = () => game.sel?.('season');   // {no, bonus, next, ready, max, log}

  // ── Gerüst ───────────────────────────────────────────────────────────
  const app = h('div.im-app', { 'data-layout': 'wide', 'data-fx': 'app' });
  const slot = h('div.im-stage__slot', { 'data-slot': 'stadium' });
  const stage = h('section.im-stage', { 'data-fx': 'stage', 'aria-label': 'Baugelände' }, slot);

  // HUD ─ links: Stufe + Menü
  const tierBadge = h('span.im-tier__badge.num'), tierK = h('span.im-tier__k'), tierN = h('span.im-tier__n');
  const tierBtn = h('button.im-tier.im-glass', { 'data-fx': 'tier', 'aria-label': 'Stufen ansehen', onclick: () => openLadder() }, tierBadge, h('span.im-tier__txt', null, tierK, tierN));
  const menuBtn = h('button.im-icon-btn.im-glass', { 'aria-label': 'Menü', 'data-fx': 'menu', onclick: () => openSettings() }, icon('menu'));
  const hudL = h('div.im-hud__l', null, h('div.im-row', null, tierBtn, menuBtn));
  // Mitte: Ziel
  const goalZone = h('div.im-goal__zone'), goalBig = h('div.im-goal__big.num'), goalFill = h('i.im-goal__fill', { 'data-fx': 'goal-fill' }), goalSub = h('div.im-goal__sub');
  const goal = h('div.im-goal.im-glass', { 'data-fx': 'goal', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 },
    goalZone, goalBig, h('div.im-goal__bar', { 'data-fx': 'goal-bar' }, goalFill, h('i.im-goal__mark', { style: { left: '100%' } })), goalSub);
  // Rechts: Münzen
  const coinsNum = h('span.num'), coinsRate = h('span.im-coins__rate.num');
  const coins = h('div.im-coins.im-glass', { 'data-fx': 'coins', 'aria-live': 'off' }, coin(), coinsNum, coinsRate);
  const hudR = h('div.im-hud__r', null, coins);
  // Zusatzzeile: Spieltag + Laden-Hinweis + Chips
  const matchK = h('span.im-match__k'), matchN = h('span.im-match__n.num'), matchBarI = h('i');
  const kickBtn = h('button.im-btn.im-btn--primary', { 'data-fx': 'kickoff', onclick: () => kickoff() });
  const match = h('div.im-match.im-glass', { 'data-fx': 'match' },
    h('button.im-match__txt', { 'aria-label': 'Spieltag & Kasse', onclick: () => openFinance(), style: { textAlign: 'left', minHeight: '44px', justifyContent: 'center' } }, matchK, matchN, h('div.im-match__bar', null, matchBarI)), kickBtn);
  const nudgeTxt = h('span');
  const nudge = h('button.im-nudge.im-glass', { 'data-fx': 'nudge', onclick: () => openShop() }, h('span.im-key', null, 'B'), nudgeTxt);
  const chipFans = h('b.num'), chipFansL = h('small', null, 'Fans'), chipPrice = h('b.num');
  const chips = h('div.im-chips', null,
    h('span.im-chip.im-glass', { 'data-fx': 'chip-fans' }, '👥 ', chipFans, chipFansL),
    h('button.im-chip.im-glass', { 'data-fx': 'chip-price', 'aria-label': 'Ticketpreis', onclick: () => openFinance() }, '🎟️ ', chipPrice));
  const aux = h('div.im-hud__aux', null, match, h('div.im-hud__r', { style: { gap: '8px' } }, nudge, chips));
  const hud = h('header.im-hud', { 'data-fx': 'hud' }, hudL, goal, hudR, aux);

  const toasts = h('div.im-toasts', { 'data-fx': 'toasts', 'aria-live': 'polite' });

  // Dock ─ Platzier-Leiste
  const placeArt = h('div', { style: { flex: 'none', width: '44px', height: '40px', display: 'grid', placeItems: 'center' } });
  const placeN = h('span.im-place__n'), placeS = h('span.im-place__s');
  const btnRot = h('button.im-icon-btn', { 'aria-label': 'Drehen (R)', 'data-fx': 'rotate', onclick: () => rotate() }, icon('rotate'));
  const btnUndo = h('button.im-icon-btn', { 'aria-label': 'Rückgängig (Strg+Z)', 'data-fx': 'undo', onclick: () => undo() }, icon('undo'));
  const btnDemo = h('button.im-btn.im-btn--soft', { 'data-fx': 'bulldoze-one', onclick: () => bulldozeSelected() });
  // Verschieben: the main action for a selected piece (free; Abriss stays as the small secondary button)
  const btnMove = h('button.im-btn.im-btn--primary', { 'data-fx': 'move-one', hidden: true, style: { minHeight: '44px', padding: '0 12px', whiteSpace: 'nowrap', gap: '6px' }, onclick: () => moveSelected() });
  const btnDone = h('button.im-icon-btn', { 'aria-label': 'Fertig (Esc)', onclick: () => cancel() }, icon('close'));
  // Abriss: filter toggle "Nur Wege" / "Alles" (ENGINE picks it from the first piece hit until you choose)
  const btnFilt = h('button.im-btn.im-btn--soft', { 'data-fx': 'bulldoze-filter', hidden: true, style: { minHeight: '44px', padding: '0 10px', whiteSpace: 'nowrap' }, onclick: () => { const f = W()?.bulldozeSelection?.()?.filter === 'paths' ? 'all' : 'paths'; wcall('setBulldozeFilter', f); } });
  const placeTxt = h('div.im-place__txt', null, placeN, placeS);
  // stand sizes: one chip per module length (1 · 2 · 4 · 8), seats + price, the current one pressed ([ ] / , . cycle)
  const placeSizes = h('div.im-place__sizes', { 'data-fx': 'place-sizes', role: 'radiogroup', 'aria-label': 'Blocklänge', hidden: true });
  // gaps between stands / open corners (ENGINE world.gaps): "Lücke: 2 Felder – 2er-Block passt" · one tap fills it
  const placeGap = h('button.im-place__gap', { 'data-fx': 'place-gap', hidden: true, onclick: () => { const r = wcall('fillGap'); if (r && r.ok === false && r.reason) toast({ icon: '🧩', title: r.reason, kind: 'bad', ms: 1800 }); syncPlace(); } });
  // Ausbauen (24 Dec): the selected stand one family up IN PLACE (U), or its whole side / ring (⇧U) – "Ausbauen ▲ Betonblock ·
  // +128 Pl. · 16.202 €". A row under the bar like the 🧩 gap button; side/ring and pushes ask first (price, refund, pushes).
  const btnUp = h('button.im-up.im-up--main', { 'data-fx': 'upgrade-one', onclick: () => doUpgrade('one') });
  const btnUpSide = h('button.im-up', { 'data-fx': 'upgrade-side', onclick: () => doUpgrade('side') });
  const btnUpRing = h('button.im-up', { 'data-fx': 'upgrade-ring', onclick: () => doUpgrade('ring') });
  const placeUp = h('div.im-place__up', { 'data-fx': 'place-upgrade', hidden: true }, btnUp, btnUpSide, btnUpRing);
  const place = h('div.im-place.im-glass', { 'data-fx': 'place-bar', hidden: true }, placeArt, placeTxt, btnRot, btnFilt, btnMove, btnDemo, btnUndo, btnDone, placeSizes, placeGap, placeUp);
  // Katalog
  const catTitle = h('span.im-catalog__title'), catSub = h('span.im-catalog__sub');
  const catList = h('div.im-catalog__list', { role: 'listbox', 'data-fx': 'catalog-list' });
  const catalog = h('div.im-catalog.im-glass', { 'data-fx': 'catalog', hidden: true },
    h('div.im-catalog__head', null, catTitle, catSub, h('button.im-icon-btn', { 'aria-label': 'Katalog schließen', onclick: () => setCat(null) }, icon('down'))), catList);
  // Hotbar
  const cats = h('div.im-hotbar__cats', { role: 'toolbar', 'aria-label': 'Bauen' });
  const shopSlot = h('button.im-slot.im-slot--shop.has-lbl', { 'data-fx': 'shop-slot', 'aria-label': 'Laden (B)', onclick: () => openShop() }, h('span.im-slot__key', null, 'B'), h('span.im-slot__emoji', null, '🛍️'), h('span.im-slot__lbl', null, 'Laden'), h('i.im-slot__dot', { hidden: true }));
  const hotbar = h('nav.im-hotbar.im-glass', { 'data-fx': 'hotbar' }, cats, h('span.im-hotbar__sep'), shopSlot);
  const sheet = h('div.im-sheet.im-glass', { 'data-fx': 'sheet' }, h('div.im-sheet__grab', { onclick: () => setCat(activeCat ? null : (lastCat || firstCat())) }), catalog, hotbar);
  const dock = h('footer.im-dock', { 'data-fx': 'dock' }, place, sheet);

  const overlay = h('div', { 'data-slot': 'overlay' });
  app.append(stage, hud, toasts, dock, overlay);
  root.append(app);
  Object.assign(ui, { root: app, stageEl: stage, stageSlot: slot });
  for (const c of new Set([...root.querySelectorAll(':scope > canvas'), ...document.querySelectorAll('body > canvas')])) slot.append(c);

  // ── Werkzeug-Zustand ─────────────────────────────────────────────────
  let activeCat = null, lastCat = null, selected = null, ghost = null, catSig = '', catData = [];
  const tool = () => W()?.tool ?? null;
  const firstCat = () => catData.find((c) => c.hasUnlocked)?.id || catData[0]?.id || null;
  function setCat(id) {
    activeCat = id; if (id) lastCat = id;
    catalog.hidden = !id;
    renderCatalog(); syncSlots(); layoutSoon(); dirty = true;
  }
  function pickTool(id) {
    const w = W(); if (!w) return;
    if (tool() === id) { wcall('setTool', null); return; }
    wcall('setTool', id);
    if (id && app.dataset.layout !== 'wide' && activeCat && id !== 'land' && id !== 'bulldoze') setCat(null); // Platz für das Gelände
  }
  function rotate() { if (tool() && tool() !== 'land' && tool() !== 'bulldoze') wcall('rotateTool'); else wcall('rotateView', 1); emit('ui:rotate', {}); }
  function undo() { const r = wcall('undo'); if (r && r.ok === false && r.reason) toast({ icon: '↩️', title: r.reason, kind: 'bad' }); }
  function moveSelected() {
    if (tool() === 'move' && W()?.moving) { const r = wcall('moveDrop'); if (r && r.ok === false && r.reason) toast({ icon: '🚧', title: r.reason, kind: 'bad', ms: 1800 }); syncPlace(); return; }
    if (!selected) { pickTool('move'); return; }
    const uid = selected.uid; selected = null;
    wcall('startMove', uid); syncPlace();
  }
  function cancel() { if (tool() === 'move' && W()?.moving) { wcall('moveCancel'); syncPlace(); return; } if (tool() === 'bulldoze' && bd?.pending) { wcall('bulldozeCancel'); syncPlace(); return; } if (tool()) wcall('setTool', null); else if (selected) wcall('select', null); selected = null; syncPlace(); }
  function bulldozeSelected() {
    if (tool() === 'bulldoze') { const r = wcall('bulldozeConfirm'); if (r && r.ok === false && r.reason) toast({ icon: '🚫', title: r.reason, kind: 'bad' }); syncPlace(); return; }
    if (!selected) { pickTool('bulldoze'); return; }
    const r = wcall('bulldoze', selected.uid);
    if (r && r.ok === false) { btnDemo.setAttribute('data-denied', ''); setTimeout(() => btnDemo.removeAttribute('data-denied'), 320); toast({ icon: '🚫', title: r.reason || 'Geht nicht', kind: 'bad' }); return; }
    selected = null; wcall('select', null); syncPlace();
  }
  // ── Ausbauen ─────────────────────────────────────────────────────────
  let upMemo = { key: '', info: null };
  function upInfo(uid) {
    const st = game.state; if (!st || uid == null) return null;
    const f = vm.logic?.select?.upgradeInfo; if (typeof f !== 'function') return null;
    const key = [uid, st.world?.rev, st.world?.pieces?.length, st.tier, JSON.stringify(st.shop || {})].join('|');
    if (upMemo.key !== key) { let info = null; try { info = f(st, uid); } catch (e) { console.warn('[ui] upgradeInfo', e); } upMemo = { key, info }; }
    return upMemo.info;
  }
  function carriedPlan() {
    const w = W(), m = w?.moving; if (!m || !m.roots?.length || typeof w.upgradePlan !== 'function') return null;
    const key = 'mv|' + m.roots.join(',') + '|' + game.state?.world?.rev;
    if (upMemo.key === key) return upMemo.info;
    let r = null;
    try { r = w.upgradePlan(m.roots, { preview: true }); if (!r.ok && r.needPush) { const r2 = w.upgradePlan(m.roots, { push: true, preview: true }); r = { ...r2, needPush: true, pushable: r2.ok, blockReason: r.reason }; } r = { ...r, uids: m.roots.slice(), scope: 'sel', count: m.roots.length }; } catch (e) { console.warn('[ui] upgradePlan', e); }
    upMemo = { key, info: r }; return r;
  }
  const famShort = (n) => String(n || '').replace(/-?Tribünenblock$/, '-Block').replace(/^Monster-Block$/, 'Monster-Block');
  const netText = (n) => (n < 0 ? `+${money(-n)} zurück` : money(n));
  const upLabel = (r) => `${famShort(r.toName)} · +${fmt(Math.max(0, r.seats ?? r.seatsRaw ?? 0))} Pl. · ${netText(r.net)}`;
  function upSummary(r, scopeName) {
    const lines = [];
    lines.push(`${r.steps.length} ${r.steps.length === 1 ? 'Tribüne' : 'Tribünen'} → ${r.toName}${r.steps.some((x) => x.ups?.length) ? ' (Oberränge passend neu)' : ''}`);
    lines.push(`+${fmt(Math.max(0, r.seats ?? r.seatsRaw))} Plätze · Neu ${money(r.cost)} − Erstattung ${money(r.refund)} = ${r.net < 0 ? `${money(-r.net)} zurück` : money(r.net)}`);
    if (r.needPush) lines.push(`Schiebt ${r.pushed.length} ${r.pushed.length === 1 ? 'Teil' : 'Teile'} dahinter nach außen${r.bridges ? `, ${r.bridges} Wegfelder werden gratis verlegt` : ''}.`);
    if (r.lostReach > 0) lines.push(`⚠️ ${fmt(r.lostReach)} Plätze hätten danach keinen Weg mehr.`);
    const sk = (r.skipped || []).filter((x) => !/größte/.test(x.reason));
    if (sk.length) lines.push(`${sk.length} ${sk.length === 1 ? 'Block bleibt' : 'Blöcke bleiben'}: ${sk[0].reason}`);
    lines.push('Ein Schritt rückgängig (Strg/⌘ Z).');
    return lines.join('\n');
  }
  function doUpgrade(scope) {
    const w = W(); if (!w || typeof w.upgrade !== 'function') { toast({ icon: '▲', title: 'Ausbauen gibt es noch nicht', kind: 'bad' }); return false; }
    let r = null;
    if (w.moving) r = carriedPlan();
    else if (selected) { const info = upInfo(selected.uid); r = info && info[scope]; }
    else { toast({ icon: '👆', title: 'Markiere zuerst eine Tribüne', text: 'Antippen, dann „Ausbauen ▲“ (U).', kind: 'bad' }); return false; }
    const deny = (title, text) => { const b = scope === 'side' ? btnUpSide : scope === 'ring' ? btnUpRing : btnUp; b.setAttribute('data-denied', ''); setTimeout(() => b.removeAttribute('data-denied'), 320); toast({ icon: '▲', title, text, kind: 'bad', ms: 3600 }); return false; };
    if (!r) return deny('Hier gibt es nichts auszubauen');
    if (!r.ok) return deny(r.reason || 'Geht nicht', r.blockers?.length ? 'Blockiert: ' + r.blockers.slice(0, 3).map((b) => `${b.name} (${b.x},${b.y})`).join(', ') : '');
    if (r.poor || vm.money() + 1e-9 < r.net) return deny(`Zu teuer – dir fehlen ${money(Math.ceil(r.net - vm.money()))}`, upLabel(r));
    const go = () => {
      const res = wcall('upgrade', r.uids, { push: !!r.needPush });
      if (!res || res.ok === false) { deny(res?.reason || 'Geht nicht'); syncPlace(); return; }
      toast({ icon: '▲', title: `Ausgebaut: ${res.steps.length} × ${res.toName}`, text: `+${fmt(Math.max(0, r.seats ?? res.seatsRaw))} Plätze · ${res.net < 0 ? `+${money(-res.net)}` : `−${money(res.net)}`}${res.pushed?.length ? ` · ${res.pushed.length} Teile nach außen geschoben` : ''}`, kind: 'good', fx: 'upgrade' });
      emit('ui:upgraded', { scope, count: res.steps.length, net: res.net });
      upMemo = { key: '', info: null }; syncPlace();
    };
    if (scope === 'one' && !r.needPush && r.steps.length === 1) { go(); return true; }
    const title = scope === 'ring' ? 'Ganzen Ring ausbauen?' : scope === 'side' ? 'Ganze Seite ausbauen?' : r.needPush ? 'Ausbauen und nach außen schieben?' : 'Auswahl ausbauen?';
    openConfirm({ title, text: upSummary(r), yes: `▲ Ausbauen · ${netText(r.net)}`, onYes: go });
    return true;
  }
  function renderUp() {
    const w = W(), mvS = tool() === 'move' ? w?.moving : null;
    const sdef = selected && !tool() ? (selected.def || vm.def(selected.piece?.id)) : null;
    const stand = !!(sdef && sdef.seats > 0);
    let show = false;
    if (mvS) {
      const r = carriedPlan(); show = !!(r && (r.ok || r.needPush));
      if (show) { setBtn(btnUp, 'mv' + r.uids.join(',') + upLabel(r), () => ['▲ Ausbauen ', h('small', null, `(${r.count}) · ${upLabel(r)}`)]); cls(btnUp, 'is-off', !r.ok || !!r.poor); attr(btnUp, 'aria-label', `Auswahl ausbauen: ${upLabel(r)}`); btnUpSide.hidden = true; btnUpRing.hidden = true; }
    } else if (stand) {
      const info = upInfo(selected.uid);
      const one = info?.one, side = info?.side, ring = info?.ring;
      show = !!one;
      if (one) {
        const ok = one.ok || one.pushable;
        const k = ok ? upLabel(one) + (one.needPush ? '|p' : '') : one.reason;
        setBtn(btnUp, 'one|' + k, () => ok ? ['▲ Ausbauen ', h('small', null, upLabel(one) + (one.needPush ? ' · schiebt' : ''))] : ['▲ ', h('small', null, one.reason || 'Nicht möglich')]);
        cls(btnUp, 'is-off', !ok); cls(btnUp, 'is-poor', ok && vm.money() + 1e-9 < one.net);
        attr(btnUp, 'aria-label', ok ? `Ausbauen (U): ${upLabel(one)}` : (one.reason || 'Nicht möglich'));
        const sub = (b, r, name) => {
          const ok2 = !!r && (r.ok || r.pushable) && r.steps.length > 1;
          b.hidden = !ok2; if (!ok2) return;
          setBtn(b, name + r.steps.length + '|' + r.net, () => [`${name} ▲ `, h('small', null, `${r.steps.length} · ${netText(r.net)}`)]);
          cls(b, 'is-poor', vm.money() + 1e-9 < r.net); attr(b, 'aria-label', `${name === 'Seite' ? 'Ganze Seite' : 'Ganzen Ring'} ausbauen: ${r.steps.length} Tribünen · ${upLabel(r)}`);
        };
        sub(btnUpSide, side, 'Seite'); sub(btnUpRing, ring && ring.count > (side?.count || 0) ? ring : null, 'Ring');
      }
    }
    if (placeUp.hidden === show) { placeUp.hidden = !show; layoutSoon(); }
  }
  function kickoff() {
    const r = dispatch('kickoff');
    if (r && r.ok === false) { kickBtn.setAttribute('data-denied', ''); setTimeout(() => kickBtn.removeAttribute('data-denied'), 320); if (r.reason) toast({ icon: '⚽', title: r.reason, kind: 'bad' }); }
  }

  // ── Hotbar / Katalog ─────────────────────────────────────────────────
  const TOOLS = [
    { id: '@land', tool: 'land', name: 'Land', icon: 'land', fx: 'tool-land' },
    { id: '@move', tool: 'move', name: 'Verschieben', icon: 'move', fx: 'tool-move' },
    { id: '@bulldoze', tool: 'bulldoze', name: 'Abriss', icon: 'bulldoze', fx: 'tool-bulldoze' },
    { id: '@view', name: 'Ansicht', icon: 'view', fx: 'tool-view', act: () => wcall('rotateView', 1) },
  ];
  function buildSlots() {
    const items = [...catData.map((c) => ({ kind: 'cat', ...c })), { kind: 'sep', id: '@sep' }, ...TOOLS.map((t) => ({ kind: 'tool', ...t }))];
    keyed(cats, items, (i) => i.id, (i) => {
      if (i.kind === 'sep') return h('span.im-hotbar__sep');
      if (i.kind === 'tool') {
        const kh = (() => { try { return game.keys?.hint?.({ land: 'land', move: 'move', bulldoze: 'remove' }[i.tool] || (i.id === '@view' ? 'view' : '')) || ''; } catch { return ''; } })();
        return h('button.im-slot.im-slot--tool.has-lbl', { 'data-fx': i.fx, 'data-tool': i.tool || '', 'aria-label': i.name, title: kh ? `${i.name} (${kh})` : i.name, 'aria-pressed': 'false', onclick: () => (i.act ? i.act() : pickTool(i.tool)) }, kh ? h('span.im-slot__key', null, kh) : null, icon(i.icon), h('span.im-slot__lbl', null, i.name));
      }
      const n = catData.indexOf(catData.find((c) => c.id === i.id)) + 1;
      const b = h('button.im-slot.has-lbl', { 'data-fx': 'slot', 'data-cat': i.id, 'aria-label': i.name, 'aria-pressed': 'false', onclick: () => setCat(activeCat === i.id ? null : i.id) },
        n <= 9 ? h('span.im-slot__key', null, String(n)) : null, h('span.im-slot__lbl', null, i.name), h('i.im-slot__dot', { hidden: true }));
      const def = i.sprite || i.items[0]?.def;
      b.prepend(def ? pieceArt(def, 44, 44, { ground: false, fill: 1 }) : h('span.im-slot__emoji', null, '📦'));
      return b;
    }, (b, i) => {
      if (i.kind === 'cat') { cls(b, 'is-locked', !i.hasUnlocked); b.querySelector('.im-slot__dot').hidden = !i.affordable || activeCat === i.id; }
    });
    syncSlots();
  }
  function syncSlots() {
    for (const b of cats.querySelectorAll('[data-cat]')) attr(b, 'aria-pressed', String(b.dataset.cat === activeCat));
    const t = tool();
    for (const b of cats.querySelectorAll('[data-tool]')) if (b.dataset.tool) attr(b, 'aria-pressed', String(b.dataset.tool === t));
  }
  function renderCatalog() {
    const c = catData.find((x) => x.id === activeCat);
    if (!c) { catalog.hidden = true; return; }
    txt(catTitle, c.title || c.name); txt(catSub, c.hint || '');
    const t = tool();
    keyed(catList, c.items, (i) => i.id, (i) => {
      const nameEl = h('span.im-item__name'), statEl = h('span.im-item__stat'), costEl = h('span.im-item__cost.num');
      const b = h('button.im-item', { role: 'option', 'data-fx': 'item', 'data-id': i.id, onclick: () => {
        const cur = catData.find((x) => x.id === activeCat)?.items.find((x) => x.id === i.id) || i;
        if (!cur.unlocked) { b.setAttribute('data-denied', ''); setTimeout(() => b.removeAttribute('data-denied'), 320); toast({ icon: '🔒', title: cur.name, text: cur.lockText, kind: 'bad' }); return; }
        pickTool(i.id);
      } }, h('div.im-item__art', null, pieceArt(i.def, app.dataset.layout === 'phone' ? 96 : 116, app.dataset.layout === 'phone' ? 52 : 70)), nameEl, statEl, costEl);
      b._r = { nameEl, statEl, costEl, newEl: null };
      return b;
    }, (b, i) => {
      const r = b._r;
      const zs = i.def?.sizes && i.def.sizes.length > 1 ? i.def.sizes : null, from = zs ? Math.min(...zs.map((z) => z.cost)) : i.cost;
      const lens = zs ? zs.map((z) => z.n).sort((a, b) => a - b).join('·') : '';
      txt(r.nameEl, i.name); txt(r.statEl, i.unlocked ? i.stat : '');
      if (i.unlocked) { const k = 'c' + from + lens; if (r.costEl.dataset.k !== k) { r.costEl.textContent = ''; if (zs) r.costEl.append(h('span', { style: { whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' } }, coin(), `ab ${money(from)}`)); else r.costEl.append(coin(), i.cost ? money(i.cost) : 'gratis'); if (zs) r.costEl.append(h('small.im-item__lens', { title: `Längen ${lens.replace(/·/g, ' · ')} Felder` }, lens)); r.costEl.dataset.k = k; } }
      else if (r.costEl.dataset.k !== 'l' + i.lockText) { r.costEl.textContent = '🔒 ' + i.lockText; r.costEl.dataset.k = 'l' + i.lockText; }
      cls(b, 'is-locked', !i.unlocked); cls(b, 'is-poor', i.unlocked && !i.affordable);
      attr(b, 'aria-pressed', String(t === i.id)); attr(b, 'aria-selected', String(t === i.id));
      if (i.isNew && !r.newEl) { r.newEl = h('span.im-item__new', null, 'NEU'); b.append(r.newEl); } else if (!i.isNew && r.newEl) { r.newEl.remove(); r.newEl = null; }
    });
  }
  function refreshCatalogData() {
    catData = vm.catalog();
    const sig = catData.map((c) => c.id + ':' + c.items.map((i) => i.id + (i.unlocked ? '+' : '-')).join(',')).join('|');
    if (sig !== catSig) { catSig = sig; buildSlots(); } else { for (const b of cats.querySelectorAll('[data-cat]')) { const c = catData.find((x) => x.id === b.dataset.cat); if (c) { cls(b, 'is-locked', !c.hasUnlocked); b.querySelector('.im-slot__dot').hidden = !c.affordable || activeCat === c.id; } } }
    if (activeCat) renderCatalog();
  }

  // ── Platzier-Leiste ──────────────────────────────────────────────────
  let placeKey = '', bd = null, mvSel = null;
  function syncPlace() {
    const t = tool(), touch = matchMedia('(pointer: coarse)').matches;
    const canUndo = vm.canUndo();
    btnUndo.disabled = !canUndo; cls(btnUndo, 'is-off', !canUndo);
    if (t) {
      const mvS = t === 'move' ? W()?.moving : null;
      const def = t === 'land' || t === 'bulldoze' || t === 'move' ? null : vm.def(t) || catData.flatMap((c) => c.items).find((i) => i.id === t)?.def;
      const key = 'tool:' + t;
      if (placeKey !== key) {
        placeKey = key; placeArt.textContent = '';
        if (def) placeArt.append(pieceArt(def, 44, 40, { ground: false, fill: 1 }));
        else placeArt.append(h('span', { html: ICON[t === 'land' ? 'land' : t === 'move' ? 'move' : 'bulldoze'], style: { width: '26px', height: '26px', color: 'var(--p-ink-2)', display: 'block' } }));
      }
      if (t === 'land') { txt(placeN, 'Land kaufen'); setStatus(ghost && ghost.valid === false && ghost.reason ? ghost.reason : touch ? 'Tippe auf ein Feld mit Schild' : 'Klick auf ein Feld mit Schild', ghost && ghost.valid === false); }
      else if (t === 'move') {
        const ms = mvSel || {};
        txt(placeN, mvS ? (mvS.count > 1 ? `Verschieben · ${mvS.count} Teile` : 'Verschieben') : 'Verschieben');
        if (mvS) setStatus(mvS.ok === false && !mvS.same ? (mvS.reason || 'Hier nicht möglich') : touch ? 'Ziehen zum Verschieben · tippen zum Absetzen' : 'Klicken setzt ab · R dreht · Esc zurück', mvS.ok === false && !mvS.same);
        else setStatus(ms.marquee ? `${ms.marquee} ${ms.marquee === 1 ? 'Teil' : 'Teile'} markiert` : touch ? 'Tippe ein Teil an · ziehen markiert mehrere' : 'Teil anklicken oder ziehen · Rahmen ziehen markiert mehrere', false);
      }
      else if (t === 'bulldoze') {
        const b = bd || {};
        txt(placeN, 'Abriss');
        if (b.count > 0) setStatus(`${b.count} ${b.count === 1 ? 'Teil' : 'Teile'} · +${money(b.refund || 0)}${b.pending ? ' · bitte bestätigen' : ''}`, false);
        else setStatus(touch ? 'Tippen oder ziehen markiert mehrere' : 'Klick auf ein Teil · ziehen markiert mehrere', false);
        txt(btnFilt, b.filter === 'paths' ? 'Nur Wege' : 'Alles'); attr(btnFilt, 'aria-label', `Filter: ${b.filter === 'paths' ? 'Nur Wege' : 'Alles'} (tippen zum Wechseln)`);
      }
      else {
        const item = catData.flatMap((c) => c.items).find((i) => i.id === t);
        const zs = (() => { try { return W()?.toolSizes || null; } catch { return null; } })(), zc = zs && zs.find((z) => z.current);
        const fdef = (zc && vm.def(zc.id)) || def;
        const fp = fdef?.footprint ? ` · ${fdef.footprint[0]}×${fdef.footprint[1]}` : '';
        txt(placeN, `${item?.name || def?.name || t}${fp}${zc ? ' · ' + money(zc.cost) : item ? ' · ' + money(item.cost) : ''}`);
        renderSizes(zs, ghost && ghost.tool === t ? ghost.fit : null);
        renderGap(def && def.cat === 'tribuenen');
        const bad = lastBad.r;
        const sp = (() => { try { return W()?.spots?.(); } catch { return null; } })();
        let hint = touch ? 'Tippen · ziehen für Reihen' : 'Klicken · ziehen für Reihen · R dreht', warn = false;
        if (sp) {
          if (!sp.count) { hint = sp.why || 'Kein freier Platz'; warn = true; }
          else if (sp.poor) { hint = 'Zu wenig Geld – warte auf den nächsten Spieltag'; warn = true; }
          else hint = touch ? `Tippe auf ein grünes Feld${sp.where}` : `Klick auf ein grünes Feld${sp.where} · ziehen für Reihen · R dreht`;
        }
        if (ghost && ghost.tool === t && ghost.hint) { hint = ghost.hint + (zs && ghost.fit ? (touch ? ' · Chip tippen' : ' · Chip klicken') : ghost.plan && ghost.ok ? (touch ? ' · tippen schließt sie' : ' · Klick schließt sie') : ''); warn = false; }   // ENGINE switched to a short module that fits
        if (ghost && ghost.tool === t && ghost.mix && ghost.mix.length > 1) { hint = `${ghost.mix.length} Blöcke (${ghost.mix.join('+')}) · ${fmt(ghost.seats || 0)} Plätze · ${money(ghost.cost)}`; warn = ghost.ok === false; }
        // a fresh invalid tap shows its reason for a moment, then the guidance comes back
        const showBad = bad && Date.now() - lastBad.t < 2500;
        setStatus(showBad ? bad : hint, !!showBad || warn);
        if (showBad) { clearTimeout(syncPlace.t); syncPlace.t = setTimeout(syncPlace, 2600); }
      }
      btnRot.hidden = t === 'land' || t === 'bulldoze' || (t === 'move' ? !mvS : def?.rotatable === false); btnDemo.hidden = true; btnFilt.hidden = t !== 'bulldoze';
      btnMove.hidden = !mvS; if (mvS) { setBtn(btnMove, 'drop', () => [h('span', { html: ICON.check, style: { width: '18px', height: '18px', display: 'block' } }), 'Absetzen']); btnMove.disabled = mvS.ok === false && !mvS.same; cls(btnMove, 'is-off', btnMove.disabled); attr(btnDone, 'aria-label', 'Zurück an den alten Platz (Esc)'); } else attr(btnDone, 'aria-label', 'Fertig (Esc)');
      const bdWait = t === 'bulldoze' && !!bd?.pending, narrow = innerWidth < 560;
      placeTxt.hidden = bdWait && narrow; btnUndo.hidden = bdWait && narrow; placeArt.hidden = bdWait && narrow;   // room for "Abreißen (n) · +x €" on phones
      if (mvS && innerWidth < 560) { placeArt.hidden = true; btnUndo.hidden = true; }   // phones: room for the status while carrying
      if (bdWait) { btnDemo.hidden = false; setBtn(btnDemo, `wait${bd.count}|${money(bd.refund || 0)}`, () => [h('span', { html: ICON.bulldoze, style: { width: '20px', height: '20px', display: 'block', color: 'var(--p-red)' } }), `Abreißen (${bd.count}) · +${money(bd.refund || 0)}`]); }
      place.hidden = false; place.dataset.mode = t === 'land' ? 'land' : t === 'bulldoze' ? 'bulldoze' : 'place';
    } else if (selected) {
      const def = selected.def || vm.def(selected.piece?.id) || {};
      const key = 'sel:' + selected.uid;
      if (placeKey !== key) { placeKey = key; placeArt.textContent = ''; if (def.id) placeArt.append(pieceArt(def, 44, 40, { ground: false, fill: 1 })); }
      txt(placeN, def.name || selected.piece?.id || 'Teil');
      const reach = (() => { try { return W().isReachable(selected.uid); } catch { return null; } })();
      const parts = [];
      const si = def.seats ? (() => { try { return vm.logic?.select?.standInfo?.(game.state, selected.uid) || null; } catch { return null; } })() : null;
      if (def.seats) parts.push(`${def.seats} ${def.seats === 1 ? 'Platz' : 'Plätze'}${si && si.eff !== si.base ? ` · mit Laden ${fmt(si.eff)} (+${si.pct} %${si.aufstock ? ', aufgestockt' : ''})` : ''}`);
      if (def.service) parts.push(effectLabel(def.service));
      if (def.upkeep) parts.push(`Unterhalt ${money(def.upkeep)}`);
      const unreachable = reach === false && (def.seats || def.service);
      setStatus(unreachable ? '⚠️ Kein Weg vom Eingang' : parts.join(' · ') || 'Gebaut', unreachable);
      const refund = (() => { try { const r = vm.logic.rules?.refund; if (!r) return null; let v = r(game.state, selected.uid); if (!(v > 0)) v = r(game.state, def.id, selected.piece); return v > 0 ? v : null; } catch { return null; } })();
      // Verschieben first (free); Abriss is the small secondary button (icon + refund)
      const movable = def.removable !== false && !def.overPitch;
      btnMove.hidden = !movable; btnMove.disabled = false; cls(btnMove, 'is-off', false);
      if (movable) setBtn(btnMove, 'move', () => [h('span', { html: ICON.move, style: { width: '18px', height: '18px', display: 'block' } }), 'Verschieben']);
      btnDemo.hidden = def.removable === false; { const wide = refund != null && innerWidth >= 560; setBtn(btnDemo, `one|${wide ? money(refund) : ''}`, () => [h('span', { html: ICON.bulldoze, style: { width: '18px', height: '18px', display: 'block', color: 'var(--p-red)' } }), wide ? h('small', { style: { fontSize: '12px' } }, `+${money(refund)}`) : '']); }
      attr(btnDemo, 'aria-label', refund != null ? `Abreißen · +${money(refund)}` : 'Abreißen'); btnDemo.style.padding = '0 8px'; btnDemo.style.minWidth = '44px';
      btnRot.hidden = true; btnFilt.hidden = true; placeTxt.hidden = false; btnUndo.hidden = false; placeArt.hidden = false; place.dataset.mode = 'select'; place.hidden = false;
    } else { place.hidden = true; placeKey = ''; btnMove.hidden = true; }
    if (!t || t === 'land' || t === 'bulldoze' || t === 'move') { renderSizes(null); renderGap(false); }
    renderUp();
    if (t && t !== 'move') btnMove.hidden = true;
    syncSlots();
  }
  function setStatus(s, bad) { txt(placeS, s); cls(placeS, 'is-bad', !!bad); }
  function renderGap(on) {
    let g = null;
    if (on) { try { const L = W()?.gaps?.() || []; g = L.find((q) => q.ok) || null; } catch { g = null; } }
    if (placeGap.hidden === !!g) { placeGap.hidden = !g; layoutSoon(); }
    if (!g) return;
    const t = `${g.label} · füllen (${money(g.cost)})`;
    if (placeGap.textContent !== '🧩 ' + t) { placeGap.textContent = '🧩 ' + t; attr(placeGap, 'aria-label', t); }
    cls(placeGap, 'is-poor', vm.money() < g.cost);
  }
  /** Size chips for a stand family (null hides them). Rebuilt only when the lengths change, so taps aren't swallowed. */
  function renderSizes(zs, fitN) {
    const show = !!(zs && zs.length > 1); if (placeSizes.hidden === show) { placeSizes.hidden = !show; layoutSoon(); }
    if (!show) return;
    const asc = zs.slice().sort((a, b) => a.n - b.n), sig = asc.map((z) => z.id).join(',');
    if (placeSizes.dataset.sig !== sig) {
      placeSizes.dataset.sig = sig; placeSizes.textContent = '';
      for (const z of asc) {
        const b = h('button.im-size', { role: 'radio', 'data-n': String(z.n), 'data-fx': 'size-chip', onclick: () => { wcall('setToolSize', z.n); syncPlace(); } },
          h('b.im-size__n', null, `${z.n}er`), h('span.im-size__s.num'));
        placeSizes.append(b);
      }
    }
    const money0 = vm.money();
    for (const b of placeSizes.children) {
      const z = asc.find((q) => String(q.n) === b.dataset.n); if (!z) continue;
      const s2 = `${fmt(z.seats)} Pl. · ${money(z.cost)}`, sEl = b.lastChild; if (sEl.textContent !== s2) sEl.textContent = s2;
      attr(b, 'aria-checked', String(!!z.current)); attr(b, 'aria-label', `${z.n}er-Block · ${z.seats} Plätze · ${money(z.cost)}`);
      cls(b, 'is-on', !!z.current); cls(b, 'is-fit', fitN === z.n && !z.current); cls(b, 'is-poor', money0 < z.cost);
    }
  }
  function effectLabel(sv) { const t = { food: 'Essen', drink: 'Getränke', toilet: 'Toilette', merch: 'Fanartikel', medical: 'Erste Hilfe' }[sv.type] || sv.type; return `${t}${sv.price ? ' · ' + money(sv.price) : ''}`; }

  // ── HUD-Update ───────────────────────────────────────────────────────
  let lastMoney = null, nudgeShown = null, phaseMax = { phase: '', max: 0 };
  function renderHud() {
    const T = vm.tier(), G = vm.goal(), S = vm.stats(), sn = season();
    txt(tierBadge, String(T.index + 1)); txt(tierK, `${sn?.no > 1 ? `Saison ${sn.no} · ` : ''}Stufe ${T.index + 1}${T.count ? ` von ${T.count}` : ''}`); txt(tierN, T.name);
    txt(goalZone, G.nextName ? `Ziel für „${G.nextName}“` : T.name);
    const big = G.target ? `${fmt(Math.floor(G.value))}` : '🏆';
    if (goalBig.dataset.k !== big + G.target + G.unit) {
      goalBig.dataset.k = big + G.target + G.unit; goalBig.textContent = big;
      if (G.target) goalBig.append(h('small', null, `/ ${fmt(G.target)} ${G.unit}`.trim()));
    }
    width(goalFill, G.pct); attr(goal, 'aria-valuenow', Math.round(G.pct * 100)); cls(goal, 'is-ready', G.pct >= 0.9 && !G.done);
    const sub = G.target ? `<b>${Math.floor(G.pct * 100)} %</b> · ${escapeHtml(G.hint || G.label)}` : escapeHtml(G.label);
    if (goalSub.dataset.k !== sub) { goalSub.dataset.k = sub; goalSub.innerHTML = sub; }
    const m = vm.money();
    txt(coinsNum, money(m));
    if (lastMoney != null && Math.floor(m) !== Math.floor(lastMoney)) { coins.dataset.delta = m > lastMoney ? 'up' : 'down'; }
    lastMoney = m;
    txt(coinsRate, S.incomePerMin ? `${S.incomePerMin > 0 ? '+' : '−'}${fmt(Math.abs(S.incomePerMin))}/Min.` : ''); cls(coinsRate, 'is-neg', S.incomePerMin < 0);
    // Spieltag
    const phone = app.dataset.layout === 'phone';
    match.dataset.state = S.matchRunning ? 'live' : 'soon';
    const phase = S.matchRunning ? 'live' : 'soon';
    if (phaseMax.phase !== phase) phaseMax = { phase, max: 0 };
    const left = S.matchRunning ? S.playLeft : S.nextMatchIn;
    if (left != null) phaseMax.max = Math.max(phaseMax.max, left);
    const frac = left != null && phaseMax.max ? 1 - left / phaseMax.max : S.matchRunning ? 1 : 0;
    if (S.matchRunning) {
      const sc = S.score ? ` · ${S.score[0]} : ${S.score[1]}` : '';
      if (matchK.dataset.k !== 'live') { matchK.dataset.k = 'live'; matchK.textContent = ''; matchK.append(h('i.im-live-dot'), 'LIVE'); }
      txt(matchN, phone ? `${fans(S.fans)}${sc}` : `Spieltag ${S.matchNo || ''} · ${fans(S.fans)}${sc}`);
      kickBtn.hidden = true;
    } else {
      matchK.dataset.k = ''; txt(matchK, phone ? `Spieltag ${(S.matchNo || 0)}` : `Spieltag ${(S.matchNo || 0)}${S.opponent && innerWidth >= 1280 ? ' · gegen ' + S.opponent : ''}`);
      txt(matchN, S.nextMatchIn != null ? (phone ? `in ${clock(S.nextMatchIn)}` : `Anpfiff in ${clock(S.nextMatchIn)}`) : S.waiting && phone ? 'wartet auf Fans' : S.matchLabel || 'Bereit');
      kickBtn.hidden = S.canKickoff === false; txt(kickBtn, phone ? '⚽' : '⚽ Jetzt'); attr(kickBtn, 'aria-label', 'Jetzt anpfeifen');
    }
    width(matchBarI, frac);
    txt(chipFans, fmt(S.fans)); txt(chipFansL, fans(S.fans).split(' ').pop()); txt(chipPrice, euro(S.ticketPrice));
    // Laden-Hinweis
    // the nudge needs the whole shop tree: 2 Hz is plenty (it was rebuilt on every 10 Hz tick; the open shop has its own)
    const nowH = performance.now(); if (!renderHud.shop || nowH - renderHud.shopT > 500) { renderHud.shop = vm.shop(); renderHud.shopT = nowH; }
    const shop = renderHud.shop; const nt = (() => { try { return game.sel?.('nudge'); } catch { return null; } })();
    const hot = !!(nt || shop.canBuyAny); const label = typeof nt === 'string' ? nt : nt?.text || (hot ? 'Laden: Du kannst was kaufen!' : 'Laden');
    if (nudgeShown !== label) { const was = nudgeShown; nudgeShown = label; txt(nudgeTxt, label); cls(nudge, 'is-hot', hot); if (hot && was !== label) emit('ui:nudge', { kind: 'shop', text: label }); }
    shopSlot.querySelector('.im-slot__dot').hidden = !hot;
    if (shopOpen) renderShop();
    if (tips) tips.sync();
    const modal = dialogs.modal; if (modal?.paint) { try { modal.paint(); } catch (e) { if (!renderHud.w) { renderHud.w = 1; console.warn('[ui] modal paint', e); } } }
  }
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ── Toasts ───────────────────────────────────────────────────────────
  function toast({ icon: ic = 'ℹ️', title = '', text = '', kind = '', ms = 2800, fx } = {}) {
    const el = h('div.im-toast', { 'data-kind': kind, 'data-fx': fx || 'toast', role: 'status', onclick: () => el.remove() }, h('span.im-toast__icon', null, ic), h('span.im-toast__txt', null, title, text ? h('small', null, text) : null));
    toasts.prepend(el);
    while (toasts.children.length > 3) toasts.lastChild.remove();
    setTimeout(() => { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, ms);
    return el;
  }

  // ── Modal-System ─────────────────────────────────────────────────────
  const dialogs = createDialogs({ app, overlay, emit, closeIcon: () => icon('close') });
  const { openModal, closeModal } = dialogs;
  function openConfirm({ title, text, yes = 'Ja', no = 'Abbrechen', onYes, danger, wait = 0 }) {
    const t0 = performance.now();   // wait: ms in which „yes“ does nothing yet, so a double tap can't answer two dialogs
    openModal({ icon: danger ? '⚠️' : '❓', title, text, kind: 'confirm', actions: [
      h('button.im-btn.im-btn--wide.' + (danger ? 'im-btn--primary' : 'im-btn--mint'), { onclick: () => { if (performance.now() - t0 < wait) return; closeModal(); onYes?.(); } }, yes),
      h('button.im-btn.im-btn--wide.im-btn--soft', { onclick: () => closeModal() }, no)] });
  }

  // Spieltag & Kasse: Status/Countdown, Ticketpreis (Stepper + Regler + Auto), Prognose, Personal, letzter Spieltag.
  // Alles wird live über modal.paint() aus renderHud() nachgezogen; die Bedienelemente bleiben stehen (Taps überleben).
  function openFinance() {
    const LIMIT = { seats: 'Plätze', entry: 'Einlass', transport: 'Anreise', demand: 'Nachfrage' };
    const raw = () => vm.stats().raw || {};
    // Status + Countdown
    const stK = h('b'), stN = h('span.num', { 'data-fx': 'fin-countdown' }), stBarI = h('i');
    const status = h('div.im-field.im-fin__status', null, h('div.im-field__l', null, stK, h('small', null, stN), h('div.im-match__bar', null, stBarI)));
    let phaseMax = { p: '', max: 0 };
    // Tabelle (Liga): eine Zeile mit dem Platz, die Tabelle klappt darunter auf
    const table = h('div.im-table', { id: 'im-table', hidden: true, 'data-fx': 'league-table' }), leagueT = h('b'), leagueS = h('small');
    const leagueBtn = h('button.im-fin__league', { 'aria-expanded': 'false', 'aria-controls': 'im-table', 'data-fx': 'league', onclick: () => {
      table.hidden = !table.hidden; attr(leagueBtn, 'aria-expanded', String(!table.hidden)); paint();
      if (!table.hidden) leagueBtn.scrollIntoView({ block: 'start' });
    } }, h('span.im-field__l', null, leagueT, leagueS), h('span.im-fin__more', { 'aria-hidden': 'true' }, '▾'));
    let leagueKey = '';
    const paintLeague = (running) => {
      const l = game.sel?.('league'); leagueBtn.hidden = !l; if (!l) return;
      txt(leagueT, `🏆 Tabelle: Platz ${l.pos}`);
      txt(leagueS, `${l.points} ${l.points === 1 ? 'Punkt' : 'Punkte'} · ${l.day} von ${l.days} Spielen · ${running ? 'jetzt' : 'als Nächstes'} gegen ${l.opponent}`);
      const key = [l.season, l.day, table.hidden].join(); if (key === leagueKey) return;
      leagueKey = key; table.textContent = ''; if (table.hidden) return;
      const cell = (v, c = '') => h('td.num' + c, null, v), head = (short, long, c = '') => h('th' + c, { scope: 'col' }, h('abbr', { title: long }, short));
      const share = l.prize.filter((p) => p > 0).map((p) => Math.round(p * 100)).join(' / ');
      table.append(h('table', null, h('caption', null, `Spielzeit ${l.season}${l.titles ? ` · ${l.titles}× Meister` : ''}`),
        h('thead', null, h('tr', null, head('Pl.', 'Platz'), h('th', { scope: 'col' }, 'Verein'), head('Sp.', 'Spiele'), head('S', 'Siege', '.im-wide'), head('U', 'Unentschieden', '.im-wide'), head('N', 'Niederlagen', '.im-wide'), head('Tore', 'Tore : Gegentore'), head('Pkt.', 'Punkte'))),
        h('tbody', null, ...l.rows.map((t) => h('tr' + (t.me ? '.is-me' : ''), null, cell(t.pos), h('th', { scope: 'row' }, t.name), cell(t.played), cell(t.wins, '.im-wide'), cell(t.draws, '.im-wide'), cell(t.losses, '.im-wide'), cell(`${t.goals}:${t.against}`), cell(h('b', null, t.points)))))),
      h('p', null, `Jeder Sieg bringt ${Math.round(l.winBonus * 100)} % extra. Prämie am Ende der Spielzeit für Platz 1 bis ${l.prize.filter((p) => p > 0).length}: ${share} % einer Spieltag-Einnahme. Danach beginnt eine neue Tabelle.`),
      l.last ? h('p', null, `Spielzeit ${l.last.season}: ${placeText(l.last)}.`) : '');
    };
    // Ticketpreis
    const out = h('output.num'); const hint = h('small'); const fore = h('small.im-fin__fore');
    const setP = (p) => { p = Math.max(0.5, Math.round(p * 2) / 2); dispatch('setTicketPrice', p); paint(); };
    const cur = () => vm.stats().ticketPrice || 0;
    const range = h('input.im-range', { type: 'range', min: '0.5', step: '0.5', 'aria-label': 'Ticketpreis', 'data-fx': 'price-range',
      oninput: () => setP(+range.value), onchange: () => setP(+range.value) });
    const autoBtn = h('button.im-btn.im-btn--soft.im-fin__auto', { 'data-fx': 'price-auto', 'aria-pressed': 'false', onclick: () => { dispatch('setTicketPrice', null); paint(); } }, 'Auto');
    const price = h('div.im-fin__price', null,
      h('div.im-field', null, h('div.im-field__l', null, h('b', null, '🎟️ Ticketpreis'), hint),
        h('div.im-stepper', null,
          h('button.im-icon-btn', { 'aria-label': 'Preis senken', 'data-fx': 'price-down', onclick: () => setP(cur() - step(cur() - 0.01)) }, icon('minus')), out,
          h('button.im-icon-btn', { 'aria-label': 'Preis erhöhen', 'data-fx': 'price-up', onclick: () => setP(cur() + step(cur())) }, icon('plus')))),
      h('div.im-fin__slider', null, range, autoBtn), fore);
    // Prognose je Spieltag
    const plan = h('div.im-detail__fx.im-fin__plan');
    // Personal
    const staffRows = vm.staff().map((s) => {
      const n = h('output.num'), sm = h('small');
      const hire = (d) => { const r = dispatch('hireStaff', s.id, d); if (r?.ok === false && r.reason) toast({ icon: '🧑‍💼', title: r.reason, kind: 'bad' }); paint(); };
      const row = h('div.im-field', null, h('div.im-field__l', null, h('b', null, `${staffIcon(s.id)} ${s.name}`), sm),
        h('div.im-stepper', null,
          h('button.im-icon-btn', { 'aria-label': s.name + ' entlassen', 'data-fx': 'fire', onclick: () => hire(-1) }, icon('minus')), n,
          h('button.im-icon-btn', { 'aria-label': s.name + ' einstellen', 'data-fx': 'hire', onclick: () => hire(1) }, icon('plus'))));
      row.upd = () => {
        const c = vm.staff().find((x) => x.id === s.id) || s; txt(n, String(c.n));
        const need = c.need != null ? (c.n < c.need ? `⚠️ Empfohlen: ${c.need}` : `Empfohlen: ${c.need}`) : '';
        txt(sm, [need, c.wage ? `${euro(Math.round(c.wage * 10) / 10)} je Spieltag` : '', c.desc].filter(Boolean).join(' · '));
      };
      return row;
    });
    // Letzter Spieltag
    const last = h('div.im-detail__fx.im-fin__last', { 'data-fx': 'fin-last' });
    const kick = h('button.im-btn.im-btn--wide.im-btn--primary', { 'data-fx': 'kickoff', onclick: () => {
      const r = dispatch('kickoff');
      if (r?.ok === false) { kick.setAttribute('data-denied', ''); setTimeout(() => kick.removeAttribute('data-denied'), 320); if (r.reason) toast({ icon: '⚽', title: r.reason, kind: 'bad' }); paint(); return; }
      paint();
    } }, '⚽ Jetzt anpfeifen');
    let lastKey = '', planKey = '';
    const paint = () => {
      const s = vm.stats(), R = raw();
      // Status
      const live = s.matchRunning, left = live ? s.playLeft : s.nextMatchIn;
      if (phaseMax.p !== (live ? 'l' : 's')) phaseMax = { p: live ? 'l' : 's', max: 0 };
      if (left != null) phaseMax.max = Math.max(phaseMax.max, left);
      txt(stK, live ? `🔴 LIVE · Spieltag ${s.matchNo}${s.score ? ` · ${s.score[0]} : ${s.score[1]}` : ''}` : `⏱️ Spieltag ${s.matchNo || 1}`);
      txt(stN, live ? `${s.matchLabel || 'läuft'} · noch ${clock(left)} · ${fans(s.fans)} im Stadion` : s.waiting ? s.matchLabel : `Anpfiff in ${clock(left)}`);
      width(stBarI, left != null && phaseMax.max ? 1 - left / phaseMax.max : 0);
      paintLeague(live);
      // Preis
      txt(out, euro(s.ticketPrice));
      const ref = s.refPrice || 0;
      const hi = Math.max(10, Math.ceil((ref || s.ticketPrice || 1) * 3), Math.ceil(s.ticketPrice * 1.2));
      if (range.max !== String(hi)) range.max = String(hi);
      if (document.activeElement !== range || !range.matches(':active')) range.value = String(s.ticketPrice);
      attr(autoBtn, 'aria-pressed', String(!!s.autoPrice)); cls(autoBtn, 'is-on', !!s.autoPrice);
      txt(hint, (s.autoPrice ? 'Automatisch · ' : '') + (ref ? (s.ticketPrice > ref * 1.3 ? `Zu teuer! Fair: ${euro(ref)}` : s.ticketPrice < ref * 0.8 ? `Unter Wert · fair: ${euro(ref)}` : `Fair: ${euro(ref)}`) : 'Höher = mehr € pro Fan, weniger Fans'));
      txt(fore, `Erwartet: ${fans(R.attendance || 0)} · Nachfrage ${fmt(R.demand || 0)} · Plätze ${fmt(R.capacity ?? s.seats ?? 0)}${R.limiter ? ' · Engpass: ' + (LIMIT[R.limiter] || R.limiter) : ''}`);
      // Prognose
      const pk = [R.tickets, R.stallRev, R.sponsorRev, R.vipRev, R.flatRev, R.costs, R.net].map((v) => Math.round(v || 0)).join();
      if (pk !== planKey) {
        planKey = pk; plan.textContent = '';
        const stalls = +R.stallRev || 0, spons = (R.sponsorRev || 0) + (R.vipRev || 0) + (R.flatRev || 0);
        plan.append(h('div.im-detail__k', null, 'Prognose nächster Spieltag'),
          h('div.im-fin__grid', null,
            h('span', null, '🎟️ Tickets'), h('b.num', null, '+' + money(R.tickets)),
            h('span', null, '🌭 Stände & Service'), h('b.num', null, '+' + money(stalls)),
            spons ? h('span', null, '🤝 Sponsoren & Sonstiges') : null, spons ? h('b.num', null, '+' + money(spons)) : null,
            h('span', null, '🧾 Unterhalt & Löhne'), h('b.num.is-neg', null, '−' + money(R.costs)),
            h('span.im-fin__sum', null, 'Netto'), h('b.num.im-fin__sum' + ((R.net || 0) < 0 ? '.is-neg' : ''), null, ((R.net || 0) < 0 ? '−' : '+') + money(Math.abs(R.net || 0)))),
          season()?.no > 1 ? h('div.im-fin__fore', { 'data-fx': 'season-bonus' }, `🏆 Saison-Bonus ${times(season().bonus)} (schon enthalten)`) : '');
      }
      for (const r of staffRows) r.upd();
      // Letzter Spieltag
      const L = s.lastMatch;
      const lk = L ? JSON.stringify(L) : 'none';
      if (lk !== lastKey) {
        lastKey = lk; last.textContent = '';
        if (!L) last.append(h('div.im-detail__k', null, 'Letzter Spieltag'), h('div', null, 'Noch kein Spieltag gespielt. Pfeif an!'));
        else {
          const rows = [];
          const add = (k, v, c) => { if (v == null) return; rows.push(h('span', null, k), h('b.num' + (c || ''), null, v)); };
          add('🎟️ Tickets', L.tickets != null ? '+' + money(L.tickets) : null);
          add('🌭 Stände & Service', L.stalls != null ? '+' + money(L.stalls) : null);
          if (L.sponsor) add('🤝 Sponsoren & Sonstiges', '+' + money(L.sponsor));
          if (L.bonus) add('🏆 Siegprämie', '+' + money(L.bonus));
          add('🧾 Kosten', L.costs != null ? '−' + money(L.costs) : null, '.is-neg');
          const net = L.net ?? (L.revenue != null && L.costs != null ? L.revenue - L.costs : null);
          if (net != null) { rows.push(h('span.im-fin__sum', null, 'Netto'), h('b.num.im-fin__sum' + (net < 0 ? '.is-neg' : ''), null, (net < 0 ? '−' : '+') + money(Math.abs(net)))); }
          else add('Einnahmen', '+' + money(L.revenue || 0));
          last.append(h('div.im-detail__k', null, `Letzter Spieltag${L.no ? ' · Nr. ' + L.no : ''}`),
            h('div', null, `👥 ${fmt(L.attendance || 0)} / ${fans(L.capacity || 0)}${L.score ? ` · ${L.score[0]} : ${L.score[1]}${L.opponent ? ' gegen ' + L.opponent : ''}` : ''}`),
            h('div.im-fin__grid', null, ...rows));
        }
      }
      // Anpfiff
      kick.disabled = false; cls(kick, 'is-off', live || s.waiting);
      txt(kick, live ? '⚽ Spiel läuft …' : '⚽ Jetzt anpfeifen');
    };
    const body = h('div.im-fin', null, status, leagueBtn, table, price, plan, ...staffRows, last);
    const m = openModal({ icon: '⚽', title: 'Spieltag & Kasse', body, kind: 'finance', actions: [kick] });
    m.paint = paint;
    paint();
  }
  const placeText = (p) => `Platz ${p.pos} mit ${p.points} Punkten${p.reward > 0 ? `, Prämie ${money(p.reward)}` : ''}`;
  const step = (p) => (p < 10 ? 0.5 : p < 50 ? 1 : p < 200 ? 5 : 10);
  const staffIcon = (id) => ({ ordner: '🦺', reinigung: '🧹', techniker: '🔧', security: '🦺', cleaner: '🧹' }[id] || '🧑‍💼');

  // Stufen-Leiter
  function openLadder() {
    const T = vm.logic.TIERS || vm.logic.CONTENT?.TIERS || [];
    const cur = vm.tier().index;
    const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, ...T.map((t, i) => h('div.im-field', null,
      h('span.im-tier__badge', { style: { background: i < cur ? 'var(--p-mint)' : i === cur ? 'var(--p-coral)' : 'var(--p-card-3)', color: i > cur ? 'var(--p-ink-3)' : '#fff', flex: 'none' } }, i < cur ? '✓' : String(i + 1)),
      h('div.im-field__l', null, h('b', null, i > cur + 2 ? '???' : t.name), h('small', null, t.label || goalText(t.goal))))));
    const sn = season();
    openModal({ icon: '🏟️', title: 'Vom Klappstuhl zur Mega-Arena', body: h('div', null, sn?.ready || sn?.no > 1 ? seasonCard(sn) : null, list), kind: 'ladder' });
    if (!sn?.ready) list.children[cur]?.scrollIntoView?.({ block: 'center' });   // the card is at the top
  }

  // Neue Saison (docs/SEASON-DESIGN.md): card in the ladder with the chronicle, then two dialogs, no shortcut
  function seasonCard(sn) {
    const more = !sn.ready ? '' : sn.max ? 'Dein Bonus ist schon am Maximum.' : `In der nächsten Saison: alle Einnahmen ${times(sn.next)}`;
    return h('div.im-season', { 'data-fx': 'season' },
      h('div.im-field__l', null, h('b', null, `🏆 Saison ${sn.no}${sn.no > 1 ? ` · alle Einnahmen ${times(sn.bonus)}` : ''}`), more ? h('small', null, more) : null),
      sn.ready ? h('button.im-btn.im-btn--wide.im-btn--mint', { 'data-fx': 'season-start', onclick: openSeason }, 'Neue Saison …') : null,
      sn.log.length ? h('div', null, h('div.im-detail__k', null, 'Vereinschronik'), ...sn.log.map((e) => h('div', null, `Saison ${e.no}: Rekord ${fans(e.best)}, ${fmt(e.matchdays)} Spieltage`))) : null);
  }
  function openSeason() {
    const sn = season(), b = (s) => h('b', null, s);
    openModal({ icon: '🏆', title: 'Neue Saison?', kind: 'season',
      body: h('div.im-modal__text', null, sn.max ? `Dein Bonus ist schon am Maximum (${times(sn.bonus)}). Eine Neue Saison bringt nur noch einen Eintrag in der Chronik.`
        : `Du fängst wieder mit Opas Klappstuhl an, aber alle Einnahmen steigen dauerhaft: jetzt ${times(sn.bonus)}, dann ${times(sn.next)}.`,
      '\n\n', b('Weg:'), ' Stadion, Land, Geld, Laden-Käufe, Personal, Ruf und Stufen.\n', b('Bleibt:'), ' Saison-Bonus, Vereinschronik und Einstellungen.'),
      actions: [h('button.im-btn.im-btn--wide.im-btn--mint', { 'data-fx': 'season-next', onclick: () => openConfirm({ title: 'Stadion wirklich verlassen?', danger: true, wait: 500, yes: `Ja, Saison ${sn.no + 1} beginnen`, onYes: startSeason,
        text: `Deine Arena (${vm.stats().seats.toLocaleString('de-DE')} Plätze) wird vorher unter „Sicherungen“ aufgehoben.` }) }, 'Weiter …'),
      h('button.im-btn.im-btn--wide.im-btn--soft', { onclick: () => closeModal() }, 'Hier weiterbauen')] });
  }
  function startSeason() {
    const r = game.newSeason(); if (r.ok || saveUi.blocked) return;
    openModal({ icon: '⚠️', title: 'Das ging nicht', text: r.reason, kind: 'season', actions: [h('button.im-btn.im-btn--wide.im-btn--soft', { 'data-fx': 'season-export', onclick: () => saveUi.download() }, 'Als Datei sichern')] });
  }
  const goalText = (g) => !g ? 'Ende der Leiter' : g.type === 'seats' ? `${fmt(g.value)} ${g.value === 1 ? 'erreichbarer Platz' : 'erreichbare Plätze'}` : g.type === 'attendance' ? `${fans(g.value)} an einem Spieltag` : g.type === 'revenue' ? `${money(g.value)} an einem Spieltag` : g.type === 'piece' ? `Bau: ${vm.def(g.id)?.name || g.id}` : g.type === 'covered' ? `${fmt(g.value)} überdachte Plätze` : '';

  // Einstellungen & Speichern
  function openSettings() {
    const set = (key, v) => {
      const r = dispatch('setSetting', key, v);
      if (r?.ok === false || settings()[key] !== v) { settings()[key] = v; game.bus?.emit?.('settings:changed', { key, value: v }); }   // also while the game is paused
    };
    const sw = (key, label, sub, def = true) => {
      const b = h('button.im-switch', { role: 'switch', 'aria-label': label, 'aria-checked': String(settings()[key] ?? def), onclick: () => {
        const v = !(settings()[key] ?? def);
        set(key, v);
        attr(b, 'aria-checked', String(v)); if (key === 'motion') app.dataset.motion = v ? 'on' : 'off'; if (key === 'sound') vol.disabled = !v;
      } });
      return h('div.im-field', null, h('div.im-field__l', null, h('b', null, label), sub ? h('small', null, sub) : null), b);
    };
    const vol = h('input.im-range', { type: 'range', id: 'im-volume', min: '0', max: '100', step: '5', 'data-fx': 'volume', disabled: settings().sound === false, oninput: () => { set('volume', +vol.value); showVol(); } });
    const volOut = h('small'), showVol = () => { txt(volOut, vol.value + ' %'); attr(vol, 'aria-valuetext', vol.value + ' Prozent'); };
    vol.value = String(settings().volume ?? 60); showVol();
    const body = h('div', null,
      sw('sound', 'Ton', 'Publikum, Pfiffe, Bauen'), h('div.im-field', null, h('label.im-field__l', { for: 'im-volume' }, h('b', null, 'Lautstärke'), volOut), vol),
      sw('motion', 'Animationen', 'Konfetti, Staubwolken, Wackeln'), sw('haptics', 'Vibration', 'auf dem Handy', true),
      h('div.im-field', null, h('div.im-field__l', null, h('b', null, 'Ansicht drehen'), h('small.im-desk-only', null, 'Tasten Q / E')), h('button.im-btn.im-btn--soft', { onclick: () => wcall('rotateView', 1) }, icon('view'), 'Drehen')),
      game.keys ? h('div.im-field.im-desk-only', { 'data-fx': 'menu-keys' }, h('div.im-field__l', null, h('b', null, 'Tastenkürzel'), h('small', null, 'Taste H oder ?')), h('button.im-btn.im-btn--soft', { onclick: () => openKeys() }, '⌨️ Anzeigen')) : null,
      h('div', { style: { marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' } },
        ...saveUi.settingsRows(),
        h('button.im-btn.im-btn--ghost', { style: { color: 'var(--p-red-ink)' }, onclick: () => openConfirm({ title: 'Alles zurücksetzen?', text: `${season()?.no > 1 ? 'Dein Stadion, Geld, Laden-Käufe, der Saison-Bonus und die Vereinschronik' : 'Dein Stadion, Geld und Laden-Käufe'} sind dann weg. Dein jetziger Stand bleibt unter „Sicherungen“ aufgehoben.`, yes: 'Ja, neu anfangen', danger: true, onYes: () => { const r = game.reset?.(); if (r?.ok === false) toast({ icon: '⚠️', title: 'Das ging nicht', text: r.reason, kind: 'bad' }); } }) }, 'Neues Spiel')));
    openModal({ icon: '⚙️', title: 'Einstellungen', body, kind: 'settings' });
  }

  // Event-Modal: payload {id, icon, title, text, choices:[{label, desc|effect, cost, kind}], ttl}
  function openEvent(ev) {
    if (!ev) return;
    const real = !!ev.id && game.state.event?.id === ev.id;   // answered by itself while it waited → skip it
    dialogs.arrive({ kind: 'event', show: () => showEvent(ev), valid: () => !real || game.state.event?.id === ev.id });
  }
  function showEvent(ev) {
    const choices = (ev.choices || ev.options || [{ label: 'Okay' }]).map((c, i) => h('button.im-choice' + (i === 0 ? '.im-choice--go' : ''), { 'data-fx': 'event-choice', onclick: () => { const r = dispatch('answerEvent', i); if (!r?.money || r.ok) closeModal(); if (r?.ok === false && r.reason) toast({ icon: '⚠️', title: r.reason, kind: 'bad' }); } },   // zu teuer: die andere Antwort bleibt wählbar
      h('b', null, c.label || c.name || `Option ${i + 1}`), c.desc || c.hint || c.effectText || c.cost || c.money ? h('small', null, [c.desc || c.hint || c.effectText, c.cost ? `Kostet ${money(c.cost)}` : '', c.money ? `${c.money < 0 ? 'kostet' : 'bringt'} ${money(Math.abs(c.money))}` : ''].filter(Boolean).join(' · ')) : null));
    openModal({ icon: ev.icon || '📣', title: ev.title || ev.name || 'Ereignis', text: ev.text || ev.desc || '', actions: choices, kind: 'event', dismissable: ev.dismissable !== false });
  }
  function openOffline(p) {
    if (!p || !(p.earned > 0)) return;
    dialogs.arrive({ kind: 'offline', show: () => showOffline(p) });
  }
  function showOffline(p) {
    openModal({ icon: '🌙', title: 'Willkommen zurück!', kind: 'offline',
      text: `Du warst ${fmtTime(p.seconds || 0)} weg.${(p.matches ?? p.matchdays) ? ` In der Zeit liefen ${fmt(p.matches ?? p.matchdays)} Spieltage${p.attendance ? ` mit je ${fans(p.attendance)}` : ''}.` : ''}`,
      body: h('div.im-detail__fx', { style: { textAlign: 'center', fontSize: '28px' } }, h('b.num', { 'data-fx': 'offline-amount' }, '+' + money(p.earned)),
        h('div', { style: { fontSize: '12px', color: 'var(--p-ink-3)', fontWeight: 700 } }, [p.eff != null ? `Offline-Tempo ${Math.round(p.eff * 100)} %` : '', p.cap && p.seconds >= p.cap ? 'Limit erreicht, im Laden erhöhbar' : p.cap ? `Limit ${fmtTime(p.cap)}` : '', season()?.no > 1 ? `inkl. Saison-Bonus ${times(season().bonus)}` : ''].filter(Boolean).join(' · ')), leagueLine(p.league)),
      actions: [h('button.im-btn.im-btn--wide.im-btn--mint', { 'data-fx': 'collect', onclick: () => closeModal() }, 'Einsammeln')] });
  }
  const leagueLine = (l) => (l?.wins || l?.seasons ? h('div.im-offline__league', { 'data-fx': 'offline-league' }, ['🏆 ' + (l.wins === 1 ? '1 Sieg' : `${fmt(l.wins)} Siege`),
    l.seasons ? `${l.seasons === 1 ? '1 Spielzeit' : `${fmt(l.seasons)} Spielzeiten`} beendet, ${l.titles ? `${l.titles}× Meister` : `bester Platz: ${l.best}`}` : `jetzt Platz ${l.pos}`, l.bonus >= 1 ? `davon Prämien ${money(l.bonus)}` : ''].filter(Boolean).join(' · ')) : null);
  function openTierUp(p) {
    const a = { kind: 'tierup', all: [p], show: () => showTierUp(a.all), merge: (w) => { w.all.push(p); } };   // several steps while waiting → one dialog
    dialogs.arrive(a);
  }
  function showTierUp(all) {
    const T = vm.logic.TIERS || vm.logic.CONTENT?.TIERS || [], p = all[all.length - 1];
    const t = T[p.to] || {}; const un = all.flatMap((q) => T[q.to]?.unlocks || q.unlocks || []).map((id) => vm.def(id)).filter(Boolean);
    const body = un.length ? h('div', null, h('div.im-detail__k', null, 'Neu freigeschaltet'),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' } }, ...un.map((d) => h('div.im-item', { style: { width: '104px' } }, h('div.im-item__art', null, pieceArt(d, 92, 52)), h('span.im-item__name', null, d.name))))) : null;
    openModal({ icon: '🎉', title: `Aufstieg: ${t.name || p.name || 'Neue Stufe'}`, text: [t.flavour || t.flavor || '', season()?.ready ? 'Lust auf mehr? Unter „Stufen“ kannst du eine Neue Saison beginnen.' : ''].filter(Boolean).join('\n\n'), body, kind: 'tierup',
      actions: [h('button.im-btn.im-btn--wide.im-btn--primary', { 'data-fx': 'tierup-ok', onclick: () => closeModal() }, 'Weiterbauen')] });
  }

  // ── Laden (Skill-Baum) ───────────────────────────────────────────────
  let shopOpen = false, shopSel = null, shopEl = null, shopParts = null;
  function openShop() {
    if (shopOpen) { closeShop(); return; }
    shopOpen = true;
    const title = h('div.im-shop__title'), stat = h('div.im-shop__stat'), coinsEl = h('div.im-coins', { style: { boxShadow: 'none', background: 'transparent', border: 0 } }, coin(), h('span.num'));
    const colsEl = h('div.im-shop__cols'), lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); lines.setAttribute('class', 'im-shop__lines');
    const tree = h('div.im-shop__tree', { 'data-fx': 'shop-tree' }, h('div', { style: { position: 'relative' } }, colsEl, lines));
    const side = h('div.im-shop__side', { 'data-fx': 'shop-detail' });
    const foot = h('div.im-shop__foot', null,
      h('button.im-btn.im-btn--soft', { 'data-fx': 'refund', onclick: () => openConfirm({ title: 'Alles erstatten?', text: 'Du bekommst 100 % zurück und kannst neu verteilen.', yes: 'Alles erstatten', onYes: () => { const r = dispatch('refundAll'); if (r?.ok !== false) toast({ icon: '↩️', title: r?.amount ? `+${money(r.amount)} erstattet` : 'Alles erstattet', text: 'Probier ruhig was anderes aus.', kind: 'good' }); else toast({ icon: '↩️', title: r.reason || 'Geht nicht', kind: 'bad' }); renderShop(); } }) }, '↩️ Alles erstatten'),
      h('small', null, 'Jederzeit 100 % zurück. Probier ruhig alles aus.'),
      h('button.im-btn.im-btn--ghost', { onclick: () => closeShop() }, 'Schließen'));
    const card = h('div.im-shop__card', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Laden' },
      h('div.im-shop__head', null, title, stat, coinsEl, h('button.im-icon-btn', { 'aria-label': 'Laden schließen', onclick: () => closeShop() }, icon('close'))), tree, side, foot);
    let downBg = false;   // see openModal: only a press that starts AND ends on the backdrop closes
    shopEl = h('div.im-shop', { 'data-fx': 'shop', onpointerdown: (e) => { downBg = e.target === shopEl; }, onclick: (e) => { if (e.target === shopEl && downBg) closeShop(); } }, card);
    shopParts = { title, stat, coinsEl, colsEl, lines, tree, side, sig: '', det: buildShopSide(side) };
    overlay.append(shopEl); dialogs.hold(shopEl);
    tips.shopOpened(); emit('ui:shop', { open: true });
    const nodes = vm.shop().nodes;
    shopSel = shopSel || nodes.find((n) => n.state === 'affordable')?.id || nodes.find((n) => n.state === 'available')?.id || nodes[0]?.id || null;
    renderShop();
  }
  function closeShop() { if (!shopOpen) return; shopOpen = false; const el = shopEl; shopEl = null; el?.remove(); emit('ui:shop', { open: false }); if (el) dialogs.drop(el); dialogs.next(); }
  function renderShop() {
    if (!shopOpen || !shopParts) return;
    const S = vm.shop(), P = shopParts;
    txt(P.title, S.title === 'Laden' ? 'Vereinsladen' : S.title);
    txt(P.coinsEl.querySelector('span'), money(vm.money()));
    const st = vm.stats();
    { const sh = S.statLabel ? escapeHtml(S.statLabel) : `Plätze <b>${fmt(st.seats)}</b> · Ticket <b>${escapeHtml(euro(st.ticketPrice))}</b>`; if (P.stat._h !== sh) { P.stat._h = sh; P.stat.innerHTML = sh; } }
    const sig = S.cols.map((c) => c.id).join() + '|' + S.nodes.map((n) => n.id + n.col + n.row).join();
    if (sig !== P.sig) {
      P.sig = sig; P.colsEl.textContent = '';
      P.colEls = S.cols.map((c) => { const col = h('div', { style: { '--c': c.color } }, h('div.im-col__head', { style: { '--c': c.color } }, c.name), h('div.im-col')); P.colsEl.append(col); return col.lastChild; });
      P.nodeEls = new Map();
      const maxRow = Math.max(0, ...S.nodes.map((n) => n.row));
      for (const col of P.colEls) col.style.gridTemplateRows = `repeat(${maxRow + 1}, var(--row, 92px))`;
      for (const n of S.nodes) {
        const disc = h('span.im-node__disc', null, nodeIcon(n)), price = h('span.im-node__price.num'), lvl = h('span.im-node__lvl', { hidden: true });
        const el = h('button.im-node', { 'data-fx': 'shop-node', 'data-id': n.id, 'aria-label': n.name, style: { gridRow: String(n.row + 1), '--c': S.cols[n.col]?.color }, onclick: () => { shopSel = n.id; renderShop(); } }, disc, price, lvl);
        el._r = { price, lvl, disc };
        P.colEls[n.col]?.append(el); P.nodeEls.set(n.id, el);
      }
    }
    for (const n of S.nodes) {
      const el = P.nodeEls.get(n.id); if (!el) continue;
      attr(el, 'data-state', n.state); attr(el, 'aria-pressed', String(n.id === shopSel)); cls(el, 'has-level', n.level > 0 && n.state !== 'max' && n.state !== 'bought');
      const pt = n.state === 'max' ? 'MAX' : n.state === 'bought' ? 'gekauft' : fmt(n.cost);
      if (el._r.price.dataset.k !== pt) { el._r.price.dataset.k = pt; el._r.price.textContent = ''; if (n.state !== 'bought' && n.state !== 'max') el._r.price.append(coin()); el._r.price.append(pt); }
      el._r.lvl.hidden = !(n.max > 1); if (n.max > 1) txt(el._r.lvl, `${n.level}/${n.max}`);
    }
    requestAnimationFrame(() => drawShopLines(S));
    renderShopDetail(S);
  }
  function pv(v, unit) { if (unit === '%') return fmt(Math.round(v * 100)) + ' %'; if (unit === 'x' || unit === '×') return '×' + (Math.round(v * 100) / 100).toLocaleString('de-DE'); if (unit === '€') return money(v); return (Math.round(v * 100) / 100).toLocaleString('de-DE') + (unit ? ' ' + unit : ''); }
  function drawShopLines(S) {
    const P = shopParts; if (!P) return;
    // night_ux: only when the tree's states or size changed – it ran every 10 Hz tick with 2 getBoundingClientRect per edge
    const lk = P.sig + '|' + S.nodes.map((n) => n.state + n.level).join(',') + '|' + P.colsEl.scrollWidth + 'x' + P.colsEl.scrollHeight;
    if (P._lk === lk) return; P._lk = lk;
    const base = P.colsEl.getBoundingClientRect(); const L = P.lines;
    L.setAttribute('width', P.colsEl.scrollWidth); L.setAttribute('height', P.colsEl.scrollHeight);
    let d = '';
    const byId = new Map(S.nodes.map((n) => [n.id, n]));
    const paths = [];
    for (const n of S.nodes) for (const r of n.requires) {
      const a = P.nodeEls.get(r)?.querySelector('.im-node__disc'), b = P.nodeEls.get(n.id)?.querySelector('.im-node__disc'); if (!a || !b) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const x1 = ra.left + ra.width / 2 - base.left, y1 = ra.top + ra.height / 2 - base.top, x2 = rb.left + rb.width / 2 - base.left, y2 = rb.top + rb.height / 2 - base.top;
      const rq = byId.get(r); const done = !!rq && (['bought', 'max'].includes(rq.state) || rq.level > 0);
      paths.push(`<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${done ? 'rgba(47,53,82,.45)' : 'rgba(47,53,82,.22)'}" stroke-width="${done ? 3 : 2.5}" ${done ? '' : 'stroke-dasharray="5 5"'} stroke-linecap="round" fill="none"/>`);
    }
    d = paths.join('');
    if (L._d !== d) { L._d = d; L.innerHTML = d; }
  }
  // Detail-Seite: Inhalt wird nur neu gebaut, wenn sich Knoten/Status ändern. Kaufen-Knopf + Begründung bleiben
  // dauerhaft stehen (vorher wurde alles alle 100 ms ersetzt → Taps auf iOS/Maus-Klicks gingen ins Leere).
  function buildShopSide(side) {
    const body = h('div.im-detail__body');
    const why = h('div.im-detail__why', { 'data-fx': 'shop-why', role: 'status' });
    const buy = h('button.im-btn.im-btn--wide', { 'data-fx': 'shop-buy', onclick: () => buySelected() });
    const hintEl = h('div.im-detail__hint', null, 'Tippen: auswählen · Kaufen: freischalten · alles erstattbar');
    side.append(body, why, buy, hintEl);
    return { body, why, buy, key: '' };
  }
  function buySelected() {
    const P = shopParts; if (!P) return;
    const S = vm.shop(), n = S.nodes.find((x) => x.id === shopSel);
    const deny = (title, ic = '🪙') => { P.det.buy.setAttribute('data-denied', ''); setTimeout(() => P.det.buy.removeAttribute('data-denied'), 320); toast({ icon: ic, title, kind: 'bad' }); };
    if (!n) return deny('Wähle zuerst ein Upgrade', '👆');
    if (n.state === 'bought' || n.state === 'max') return deny(n.state === 'max' ? 'Schon voll ausgebaut' : 'Schon gekauft', '✓');
    const r = dispatch('buyShopNode', n.id);
    if (r?.ok === false) { deny(r.reason || 'Noch nicht', n.state === 'locked' ? '🔒' : '🪙'); renderShop(); return; }
    emit('ui:shop-bought', { id: n.id, el: P.nodeEls.get(n.id) });
    renderShop();
  }
  function renderShopDetail(S) {
    const P = shopParts, D = P.det, n = S.nodes.find((x) => x.id === shopSel);
    const reqs = n ? n.requires.map((r) => S.nodes.find((x) => x.id === r)).filter(Boolean) : [];
    const done = (x) => ['bought', 'max'].includes(x.state) || x.level > 0;
    const key = n ? [n.id, n.state, n.level, n.cost, reqs.map((r) => r.id + ':' + done(r)).join(','), JSON.stringify(n.preview || null)].join('|') : '-';
    if (D.key !== key) {
      D.key = key; D.body.textContent = '';
      if (!n) D.body.append(h('div.im-detail__desc', null, 'Wähle oben ein Upgrade aus.'));
      else {
        const col = S.cols[n.col];
        const stateText = { bought: 'Gekauft', max: 'Voll ausgebaut', affordable: 'Kann gekauft werden', available: 'Zu wenig Geld', locked: 'Gesperrt · erst die Voraussetzung kaufen' }[n.state];
        const prev = n.preview || (n.effect ? { text: effectText(n.effect) } : null);
        D.body.append(...[
          h('div.im-detail__hero', null, h('span.im-node__disc', { style: { background: ['bought', 'max'].includes(n.state) ? col?.color : '#fff', boxShadow: `inset 0 0 0 3px ${col?.color}` } }, nodeIcon(n)),
            h('div', null, h('div.im-detail__k', null, col?.name || ''), h('div.im-detail__name', null, n.name), h('div.im-detail__state', null, stateText + (n.max > 1 ? ` · Stufe ${n.level}/${n.max}` : '')))),
          n.desc ? h('div.im-detail__desc', null, n.desc) : null,
          prev ? h('div.im-detail__fx', null, prev.from != null && prev.to != null
            ? [h('div', null, h('b', null, effectText(n.effect) || prev.label)), h('div', null, `Dein Wert: ${prev.label || statName(n.effect?.stat)} ${prev.fromText ?? pv(prev.from, prev.unit)} → `, h('span.up', null, prev.toText ?? pv(prev.to, prev.unit)))]
            : h('b', null, [prev.label, prev.text].filter(Boolean).join(': ')), prev.gainText ? h('div.im-detail__gain', { 'data-fx': 'shop-gain', class: prev.gain > 0 ? 'up' : '' }, (prev.gain > 0 ? '→ ' : '') + prev.gainText) : null) : null,
          reqs.length ? h('div.im-detail__reqs', null, h('span.im-detail__k', null, 'Voraussetzung'),
            ...reqs.map((r) => h('span.im-req' + (done(r) ? '.is-ok' : ''), { 'data-req': r.id }, (done(r) ? '✓ ' : '🔒 ') + r.name))) : null,
          S.stats ? h('div.im-detail__stats', null, h('div.im-detail__k', { style: { gridColumn: '1/-1' } }, 'Deine Werte'), ...Object.entries(S.stats).flatMap(([k, v]) => [h('span', null, k), h('b.num', null, String(v))])) : null,
          h('div.im-detail__price.num', null, n.state === 'bought' || n.state === 'max' ? '' : [coin(), money(n.cost)])].filter(Boolean));
      }
    }
    // Geldabhängiges live, ohne den Knopf zu ersetzen
    const m = vm.money();
    let label = 'Kaufen', why = '', bad = false, ok = false;
    if (!n) { label = 'Kaufen'; why = ''; }
    else if (n.state === 'max' || (n.state === 'bought' && !(n.level < n.max))) { label = n.state === 'max' ? '✓ Voll ausgebaut' : '✓ Gekauft'; why = n.max > 1 ? 'Alle Stufen gekauft.' : 'Schon aktiv. Über „Alles erstatten“ bekommst du 100 % zurück.'; }
    else if (n.state === 'locked') { const miss = reqs.filter((r) => !done(r)).map((r) => r.name); label = '🔒 Gesperrt'; why = `🔒 Erst kaufen: ${miss.join(', ') || 'Voraussetzung'}`; bad = true; }
    else if (m < n.cost) { label = `Noch ${money(Math.ceil(n.cost - m))}`; why = `🪙 Zu teuer: kostet ${money(n.cost)}, du hast ${money(m)}.`; bad = true; }
    else { label = `Kaufen · ${money(n.cost)}`; why = n.level > 0 ? `Stufe ${n.level + 1} von ${n.max}` : ''; ok = true; }
    txt(D.buy, label); cls(D.buy, 'im-btn--primary', ok); cls(D.buy, 'is-off', !ok); attr(D.buy, 'aria-disabled', String(!ok));
    txt(D.why, why); cls(D.why, 'is-bad', bad); D.why.hidden = !why;
  }

  // ── Layout & Insets ──────────────────────────────────────────────────
  let layoutRaf = 0, lastInsets = '';
  // top edge of what covers the ground at the bottom; without the phone sheet its box is `display: contents` and measures 0
  const dockTop = () => { const el = !place.hidden ? place : app.dataset.layout === 'phone' ? sheet : !catalog.hidden ? catalog : hotbar; return el.getBoundingClientRect().top; };
  function computeLayout() {
    const w = document.documentElement.clientWidth, hgt = document.documentElement.clientHeight;   // not innerWidth: iOS shrinks that while the page is zoomed
    const L = w < 700 && hgt >= w ? 'phone' : hgt < 560 && w > hgt ? 'land' : w < 700 ? 'phone' : 'wide';
    if (app.dataset.layout !== L) { app.dataset.layout = L; catSig = ''; refreshCatalogData(); }
    const r = app.getBoundingClientRect(), hb = hud.getBoundingClientRect(), db = dockTop();
    const top = Math.max(0, (L === 'phone' ? goal.getBoundingClientRect().bottom : hb.bottom) - r.top);
    const insets = { top: Math.round(top + 4), bottom: Math.round(Math.max(0, r.bottom - db) + 4), left: 0, right: 0 };
    const key = JSON.stringify(insets) + L;
    if (key !== lastInsets) { lastInsets = key; emit('ui:layout', { layout: L, insets }); window.dispatchEvent(new CustomEvent('ui:layout', { detail: { layout: L, insets } })); }
    app.style.setProperty('--toast-top', Math.round(hb.bottom - r.top + 8) + 'px');
  }
  const layoutSoon = () => { cancelAnimationFrame(layoutRaf); layoutRaf = requestAnimationFrame(computeLayout); };
  ui.stageInsets = () => { const r = app.getBoundingClientRect(), hb = hud.getBoundingClientRect(), db = dockTop(); return { top: Math.round((app.dataset.layout === 'phone' ? goal.getBoundingClientRect().bottom : hb.bottom) - r.top + 4), bottom: Math.round(r.bottom - db + 4), left: 0, right: 0 }; };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layoutSoon) : null;
  ro?.observe(app); ro?.observe(dock); ro?.observe(hud);
  addEventListener('resize', layoutSoon); addEventListener('orientationchange', layoutSoon);

  // ── Erste Schritte (ui/steps.js) ─────────────────────────────────────
  const tips = mountSteps({ dock, vm, dispatch,
    find: (what, id) => (what === 'shop' ? shopSlot : what === 'kick' ? kickBtn : what === 'slot' ? cats.querySelector(`[data-cat="${id}"]`) : catList.querySelector(`[data-id="${id}"]`)),
    view: () => ({ category: activeCat, tool: tool(), busy: !!(selected || shopOpen || dialogs.modal), catName: (id) => catData.find((c) => c.id === id)?.name || '' }) });

  // ── Tastatur: Tastenkürzel liegen zentral in js/engine/keys.js (game.keys); hier nur Hilfe + Tasten-Hinweise ──
  const KH = (id) => { try { return game.keys?.hint?.(id) || ''; } catch { return ''; } };
  // Badge (nur Desktop, per CSS) + Tooltip mit Kürzel
  function keyHint(el, id, badge = true) {
    const k = KH(id); if (!el || !k) return;
    if (badge) el.dataset.kh = k;
    const base = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    el.title = base ? `${base} (${k})` : k;
  }
  function cycleItem(dir) {
    const t = tool();
    const c = catData.find((x) => x.id === activeCat) || catData.find((x) => x.items.some((i) => i.id === t)) || catData.find((x) => x.id === (lastCat || firstCat()));
    if (!c) return;
    if (activeCat !== c.id) setCat(c.id);
    const list = c.items.filter((i) => i.unlocked); if (!list.length) return;
    const at = list.findIndex((i) => i.id === t);
    const next = list[at < 0 ? (dir > 0 ? 0 : list.length - 1) : (at + dir + list.length) % list.length];
    if (next.id !== t) wcall('setTool', next.id);
    catList.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
  function openKeys() {
    const K = game.keys; if (!K) return;
    const kbd = (show) => show.split(' / ').flatMap((s, i) => [i ? h('span.im-keys__or', null, '/') : null, h('kbd.im-key', null, s)]).filter(Boolean);
    const body = h('div.im-keys', { 'data-fx': 'keys' }, ...K.groups.map(([g, name]) => h('section.im-keys__grp', null, h('div.im-detail__k', null, name),
      ...[...K.table, ...K.mouse].filter((t) => t.group === g).map((t) => h('div.im-keys__row', { 'data-key': t.id || '' }, h('span.im-keys__k', null, ...kbd(t.show)), h('span.im-keys__l', null, t.label))))));
    openModal({ icon: '⌨️', title: 'Tastenkürzel', text: 'Funktionieren nicht, solange du in ein Textfeld tippst.', body, kind: 'keys' });
  }
  for (const [el, id] of [[btnRot, 'rotate'], [btnUndo, 'undo'], [btnDone, 'cancel'], [btnFilt, 'filter'], [btnDemo, 'remove']]) keyHint(el, id);
  keyHint(place.querySelector('[data-fx="move-one"]'), 'move');
  keyHint(shopSlot, 'shop', false);
  if (KH('kickoff')) kickBtn.title = 'Jetzt anpfeifen (Leertaste)';

  // ── Bus ──────────────────────────────────────────────────────────────
  on('state:changed', () => { dirty = true; });
  on('tool:changed', () => { ghost = null; if (tool()) selected = null; syncPlace(); if (activeCat) renderCatalog(); layoutSoon(); });
  on('ghost', (g) => { ghost = g; if (tool()) syncPlace(); });
  on('spots:changed', () => { if (tool()) syncPlace(); });   // a time-sliced valid-spot scan landed (world.spots)
  on('bulldoze:selection', (s) => { bd = s; if (tool() === 'bulldoze') syncPlace(); });
  on('move:state', (s) => { mvSel = s; if (tool() === 'move') syncPlace(); });
  on('piece:selected', (p) => { selected = p && p.uid != null ? p : null; syncPlace(); layoutSoon(); });
  on('world:changed', () => { dirty = true; syncPlace(); });
  on('world:undo', () => { dirty = true; syncPlace(); });
  on('place:invalid', (p) => { if (p?.reason && p.reason !== lastInvalid.r || Date.now() - lastInvalid.t > 1500) { lastInvalid = { r: p?.reason, t: Date.now() }; toast({ icon: '🚧', title: p?.reason || 'Geht hier nicht', kind: 'bad', ms: 1800, fx: 'toast-invalid' }); } lastBad = { r: p?.reason || 'Geht hier nicht', t: Date.now() }; syncPlace(); });
  let lastBad = { r: null, t: 0 };
  on('world:placed', () => { lastBad = { r: null, t: 0 }; });
  let lastInvalid = { r: null, t: 0 };
  on('piece:placed', (p) => { const d = vm.def(p?.id); if (d?.seats && (game.state?.world?.pieces?.length || 0) < 12) toast({ icon: '🪑', title: `${d.name} gebaut`, text: `+${d.seats} ${d.seats === 1 ? 'Platz' : 'Plätze'}${p.cost ? ' · −' + money(p.cost) : ''}`, kind: 'good', ms: 2000 }); });
  on('unlock', (p) => { if (p?.name && p.kind === 'piece') toast({ icon: '✨', title: `Neu: ${p.name}`, text: 'Jetzt im Katalog', kind: 'gold', ms: 2600, fx: 'toast-unlock' }); refreshCatalogData(); });
  on('land:bought', (p) => toast({ icon: '🗺️', title: 'Neues Land!', text: p?.cost ? `−${money(p.cost)}` : 'Mehr Platz zum Bauen', kind: 'good' }));
  on('tier:up', (p) => { openTierUp(p || {}); refreshCatalogData(); });
  on('shop:bought', (p) => { const n = vm.shop().nodes.find((x) => x.id === p?.id); toast({ icon: n ? nodeIcon(n) : '🛍️', title: n ? `${n.name} gekauft` : 'Gekauft', text: n?.effect ? effectText(n.effect) : '', kind: 'gold', fx: 'toast-shop' }); });
  on('shop:refund', () => { dirty = true; });
  on('matchday:start', (p) => toast({ icon: '⚽', title: 'Anpfiff!', text: p?.attendance != null ? `${fans(p.attendance)} ${Math.floor(p.attendance) === 1 ? 'kommt' : 'kommen'}${p.capacity ? ' · ' + fmt(p.capacity) + (p.capacity === 1 ? ' Platz' : ' Plätze') : ''}` : '', kind: 'good', fx: 'toast-kickoff' }));
  const RESULT = { win: 'Sieg', loss: 'Niederlage', draw: 'Remis' };
  on('matchday:end', (p) => { if (p) { vm._lastMatch = p; toast({ icon: '🏁', title: RESULT[p.result] ? `Abpfiff: ${RESULT[p.result]} ${p.score[0]} : ${p.score[1]}` : 'Abpfiff', text: `${fans(p.attendance || 0)} · +${money((p.revenue || 0) + (p.bonus || 0))}`, kind: 'gold', ms: 3600, fx: 'toast-matchend' }); } });
  on('league:end', (p) => toast({ icon: '🏆', title: p.pos === 1 ? `Meister der Spielzeit ${p.season}!` : `Spielzeit ${p.season} beendet`, text: placeText(p), kind: 'gold', ms: 6000, fx: 'toast-league' }));
  on('event:start', (p) => openEvent(p)); on('event', (p) => { if (p && (p.choices || p.options)) openEvent(p); });
  on('offline', (p) => openOffline(p)); on('offline:earnings', (p) => openOffline(p));
  on('save:reset', (p) => {
    dialogs.clear(); closeShop(); setCat(null); catSig = ''; refreshCatalogData(); dirty = true;
    if (p?.season) toast({ icon: '🏆', title: `Saison ${p.season} beginnt!`, text: `Alle Einnahmen ${times(season().bonus)}.`, kind: 'gold', ms: 6000, fx: 'toast-season' });
  });
  on('save:imported', () => { catSig = ''; refreshCatalogData(); dirty = true; });
  const saveUi = mountSave({ app, game, on, toast, openModal, closeModal, dialogs });
  on('game:start', () => dialogs.refocus());   // the page was inert while it loaded
  if (game.lastOffline) setTimeout(() => openOffline(game.lastOffline), 300);

  // ── Update-Schleife ──────────────────────────────────────────────────
  let raf = 0, lastT = 0, lastSlow = 0, lastCatT = 0, catDirty = true, blurT = 0;
  addEventListener('blur', () => { blurT = performance.now(); }); addEventListener('focus', () => { blurT = 0; dirty = true; if (frame.slow) { clearTimeout(frame.slow); frame.slow = 0; if (!raf) raf = requestAnimationFrame(frame); } });
  for (const n of ['world:changed', 'world:undo', 'shop:bought', 'shop:refund', 'tool:changed', 'save:imported', 'save:reset', 'matchday:end', 'land:bought']) on(n, () => { catDirty = true; dirty = true; });
  function frame(t) {
    // unfocused window > 5 s: the HUD runs at 2 Hz below anyway, so skip the 60 Hz rAF wakeups too (night_ux)
    if (blurT && performance.now() - blurT > 5000) { raf = 0; clearTimeout(frame.slow); frame.slow = setTimeout(() => { raf = requestAnimationFrame(frame); }, 250); }
    else raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    if ((dirty && t - lastT > (blurT && t - blurT > 5000 ? 500 : 100)) || t - lastSlow > 500) {   // unfocused window: HUD at 2 Hz
      lastT = t; lastSlow = t; dirty = false;
      // catalog data (prices/affordability of every card) at 2 Hz, or at once after a structural change (night_ux: it was
      // rebuilt on every 10 Hz tick – the biggest part of the UI's idle cost)
      const cat = catDirty || t - lastCatT > 500; if (cat) { catDirty = false; lastCatT = t; }
      try { renderHud(); if (cat) refreshCatalogData(); if (place.hidden === !!(tool() || selected)) syncPlace(); else syncPlaceLite(); } catch (e) { if (!frame.warned) { frame.warned = 1; console.warn('[ui] render', e); } }
    }
  }
  function syncPlaceLite() { const c = vm.canUndo(); if (btnUndo.disabled === c) { btnUndo.disabled = !c; cls(btnUndo, 'is-off', !c); } }
  app.dataset.motion = settings().motion === false ? 'off' : 'on';
  refreshCatalogData(); renderHud(); syncPlace(); computeLayout();
  try { ui.zoom = mountZoom(app, { game, world: W, hud, dock }); } catch (e) { console.warn('[ui] zoom', e); }
  raf = requestAnimationFrame(frame);
  setTimeout(layoutSoon, 60);
  // iOS Safari only applies :active (press states, ui.css) when a touchstart listener exists up the tree
  app.addEventListener('touchstart', () => {}, { passive: true });
  // idle warm-up of the catalog card art (first opening of a category painted ~30 ms of sprites in the key/click handler).
  // requestIdleCallback is missing in Safari → small setTimeout slices.
  {
    const idle = typeof requestIdleCallback === 'function' ? (f) => requestIdleCallback(f, { timeout: 3000 }) : (f) => setTimeout(() => f({ timeRemaining: () => 6 }), 60);
    const queue = () => { const phone = app.dataset.layout === 'phone'; return catData.flatMap((c) => c.items).map((i) => [i.def, phone ? 96 : 116, phone ? 52 : 70]); };
    let q = null;
    const step = (dl) => { if (!q) q = queue(); const t0 = performance.now(); while (q.length && (dl.timeRemaining() > 2 || performance.now() - t0 < 4)) { const [d, w, hh] = q.shift(); try { warmArt(d, w, hh); } catch {} if (performance.now() - t0 > 6) break; } if (q.length && !destroyed) idle(step); };
    let destroyed = false; offs.push(() => { destroyed = true; });
    setTimeout(() => idle(step), 1500);
  }

  Object.assign(ui, {
    toast, openModal, closeModal, openConfirm, openShop, closeShop, openFinance, openSettings, openEvent, openOffline, openTierUp, openLadder,
    setCategory: setCat, openKeys, refresh: () => { dirty = true; },
    // bridge for js/engine/keys.js (UI-only state + actions that toast/animate)
    keys: {
      get modalKind() { return saveUi.blocked || (dialogs.modal ? dialogs.modal.kind || 'modal' : ''); }, get shopOpen() { return shopOpen; }, get category() { return activeCat; },
      catalog: () => catData, setCat, pickTool, cycleItem, closeModal, closeShop, openShop, openFinance, openKeys, openLadder, openSettings, undo, kickoff,
      canKickoff: () => !kickBtn.hidden, removeSelected: () => bulldozeSelected(), upgrade: (scope) => doUpgrade(scope || 'one'),
    }, get layout() { return app.dataset.layout; }, get category() { return activeCat; },
    destroy() { cancelAnimationFrame(raf); clearTimeout(frame.slow); ro?.disconnect(); removeEventListener('resize', layoutSoon); offs.forEach((f) => { try { f(); } catch {} }); dialogs.destroy(); app.remove(); },
  });
  window.__ui = ui;
  return ui;
}
export default mountUI;
