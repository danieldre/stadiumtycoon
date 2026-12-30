// DOM-side motion: press squash/stretch, counter tweens, enter/exit, reveals, tabs, prestige + offline overlays.
// transform/opacity only (WAAPI → compositor). Layout reads are batched through readRect() caches.
import { DUR, EASE_CSS, ease } from './tokens.js';

// DESIGN names variants: data-fx="toast-achievement", "offline-sheet", "event-modal", "confirm" …
const MODAL_FX = new Set(['modal', 'confirm', 'event-modal', 'offline-sheet']);
// v2 builder: catalog drawer, Laden (skill-tree shop) sheet, piece info panel, ticket/staff panel.
const DRAWER_FX = new Set(['drawer', 'catalog', 'shop', 'piece-info', 'panel-economy', 'settings']);
export function kindOf(el) {
  const fx = el?.dataset?.fx; if (!fx) return null;
  if (fx === 'toast' || fx.startsWith('toast-')) return 'toast';
  if (MODAL_FX.has(fx) || fx.endsWith('-modal')) return 'modal';
  if (DRAWER_FX.has(fx) || fx.endsWith('-drawer')) return 'drawer';
  if (fx === 'panel' || fx === 'sheet') return fx;
  return null;
}
const idOf = (el) => el.dataset.fxId ?? el.dataset.id ?? '';
const keyOf = (el) => `${el.dataset.fx || ''}:${idOf(el)}`;

export function createDomMotion({ root, getMode, fmt, layer }) {
  const full = () => getMode() === 'full';
  const off = () => getMode() === 'off';

  // ---------- WAAPI helpers ----------
  // Transform animations compose on top of whatever transform the element already has (composite:'add').
  function tf(el, frames, o) {
    if (!el?.animate || off()) return null;
    if (!full()) return null;
    try { return el.animate(frames.map((t) => ({ transform: t })), { composite: 'add', ...o }); } catch { return null; }
  }
  function op(el, frames, o) {
    if (!el?.animate || off()) return null;
    const d = full() ? o.duration : Math.min(o.duration, DUR.fast);
    try { return el.animate(frames.map((v) => ({ opacity: v })), { ...o, duration: d }); } catch { return null; }
  }

  // ---------- rect cache (avoid layout thrash: ≤1 read per element per 400ms) ----------
  const rectCache = new WeakMap();
  let rectEpoch = 0;
  const bumpEpoch = () => rectEpoch++;
  window.addEventListener('resize', bumpEpoch, { passive: true });
  window.addEventListener('scroll', bumpEpoch, { passive: true, capture: true });
  function readRect(el) {
    if (!el) return null;
    const now = performance.now(); const c = rectCache.get(el);
    if (c && c.epoch === rectEpoch && now - c.t < 400) return c.r;
    const r = el.getBoundingClientRect(); rectCache.set(el, { r, t: now, epoch: rectEpoch });
    return r.width || r.height ? r : null;
  }
  const $ = (sel) => root.querySelector(sel);
  const $id = (kind, id) => { if (id == null) return null; const v = CSS.escape(String(id)); return root.querySelector(`[data-fx="${kind}"][data-fx-id="${v}"],[data-fx="${kind}"][data-id="${v}"]`); };
  // Wait (rAF-polled, max timeout) for an element to appear – UI may render a frame after the bus event.
  function waitFor(sel, timeout = 800) {
    return new Promise((res) => {
      const t0 = performance.now();
      const look = () => { const el = typeof sel === 'function' ? sel() : $(sel); if (el) return res(el); if (performance.now() - t0 > timeout) return res(null); requestAnimationFrame(look); };
      look();
    });
  }

  // ---------- counter tweens ----------
  // Elements with data-fx-value="<raw number>" are owned by motion: we tween their textContent.
  const tweens = new Map(); // key -> {el, from, to, t0, dur, shown}
  const shown = new Map();  // key -> last displayed value
  let tweenRaf = 0;
  function formatFor(el, v) {
    const f = el.dataset.fxFormat || el.__fxFormat || (el.dataset.fx === 'money' ? 'money' : 'num');
    const suf = el.dataset.fxSuffix ?? (f === 'money' ? ' €' : '');
    return (el.dataset.fxPrefix ?? el.__fxPrefix ?? '') + (f === 'raw' ? String(Math.round(v)) : fmt(v)) + suf;
  }
  function tweenTo(el, to, { dur = DUR.counter, from } = {}) {
    const key = keyOf(el) + (el.dataset.fx ? '' : ':' + (el.id || ''));
    if (!Number.isFinite(to)) return;
    const cur = from ?? shown.get(key) ?? to;
    if (off() || !Number.isFinite(cur) || cur === to) { shown.set(key, to); el.textContent = formatFor(el, to); tweens.delete(key); return; }
    // Big jumps (e.g. prestige reset to 0) skip the tween when decreasing.
    if (to < cur && from == null) { shown.set(key, to); el.textContent = formatFor(el, to); tweens.delete(key); return; }
    tweens.set(key, { el, from: cur, to, t0: performance.now(), dur: full() ? dur : Math.min(dur, 200), key, e: dur > 1000 ? ease.outExpo : ease.out });
    if (!tweenRaf) tweenRaf = requestAnimationFrame(tweenFrame);
  }
  function tweenFrame(now) {
    tweenRaf = 0;
    for (const tw of tweens.values()) {
      const k = Math.min(1, (now - tw.t0) / tw.dur);
      const v = tw.from + (tw.to - tw.from) * tw.e(k);
      shown.set(tw.key, v);
      const txt = formatFor(tw.el, k >= 1 ? tw.to : v);
      if (tw.el.textContent !== txt) tw.el.textContent = txt; // write-only, no reads
      if (k >= 1) { tweens.delete(tw.key); tw.done && tw.done(); }
    }
    if (tweens.size && !document.hidden) tweenRaf = requestAnimationFrame(tweenFrame);
    else if (tweens.size) for (const tw of tweens.values()) { tw.el.textContent = formatFor(tw.el, tw.to); shown.set(tw.key, tw.to); tweens.delete(tw.key); }
  }
  function syncValueEl(el) { const v = parseFloat(el.dataset.fxValue); if (Number.isFinite(v)) tweenTo(el, v); }

  // ---------- press: squash & stretch ----------
  const PRESS = ['card-buy', 'prestige', 'prestige-btn', 'tab', 'hire', 'fame-buy', 'kickoff', 'event-choice', 'offline-claim', 'offline-double', 'offline-collect', 'confirm-ok',
    'tool', 'cat', 'shop-node', 'shop-buy', 'refund-all', 'rotate', 'bulldoze', 'undo', 'shop-open', 'catalog-item',
    // DESIGN v2 names
    'slot', 'item', 'refund', 'tierup-ok', 'collect', 'tool-land', 'tool-bulldoze', 'tool-view', 'price-up', 'price-down', 'bulldoze-one', 'nudge'].map((k) => `[data-fx="${k}"]`).join(',') + ',[data-fx-press]';
  const pressAnims = new WeakMap();
  const isDisabled = (el) => el.disabled || el.getAttribute('aria-disabled') === 'true' || el.dataset.fxDisabled === 'true';
  function onDown(e) {
    const el = e.target.closest?.(PRESS); if (!el || !root.contains(el)) return;
    if (isDisabled(el)) return;
    const a = tf(el, ['scale(1,1)', 'scale(.96,.9)'], { duration: DUR.instant, easing: EASE_CSS.out, fill: 'forwards' });
    if (a) pressAnims.set(el, a);
    const up = () => { release(el); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('pointerleave', up); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
  }
  function release(el) {
    const a = pressAnims.get(el); if (a) { a.cancel(); pressAnims.delete(el); }
    if (!el.isConnected) return;
    tf(el, ['scale(.96,.9)', 'scale(1.05,1.04)', 'scale(.99,1.01)', 'scale(1,1)'], { duration: 320, easing: EASE_CSS.out });
  }
  function onClick(e) {
    const el = e.target.closest?.(PRESS); if (!el || !root.contains(el)) return;
    if (isDisabled(el)) nope(el);
  }
  function nope(el) { tf(el, ['translateX(0)', 'translateX(-6px)', 'translateX(5px)', 'translateX(-3px)', 'translateX(2px)', 'translateX(0)'], { duration: 300, easing: 'linear' }); }
  root.addEventListener('pointerdown', onDown, { passive: true });
  root.addEventListener('click', onClick, { passive: true });

  // ---------- pulses / bumps ----------
  let lastBump = 0;
  function bump(el, amt = 1.08, minGap = 90) {
    const now = performance.now(); if (!el || now - lastBump < minGap) return; lastBump = now;
    tf(el, ['scale(1)', `scale(${amt})`, 'scale(1)'], { duration: DUR.fast, easing: EASE_CSS.out });
  }
  function pulse(el, amt = 1.035) { tf(el, ['scale(1)', `scale(${amt})`, 'scale(1)'], { duration: DUR.base + 60, easing: EASE_CSS.back }); }
  function barFlash(el) {
    tf(el, ['scaleY(1)', 'scaleY(1.9)', 'scaleY(1)'], { duration: DUR.slow, easing: EASE_CSS.back });
    op(el, [1, 0.55, 1, 0.7, 1], { duration: DUR.slow });
  }

  // ---------- enter / exit ----------
  const lastRect = new WeakMap();
  function remember(el) {
    const read = () => { const r = el.isConnected ? el.getBoundingClientRect() : null; if (r && r.width) lastRect.set(el, r); };
    requestAnimationFrame(read); setTimeout(read, DUR.slow + 140); // again once enter animations have settled
  }
  // DESIGN may already animate entries in CSS (toast-in, sheet-in) – then we only cache the rect.
  const hasOwnAnim = (el) => { try { return el.getAnimations().some((a) => a.animationName); } catch { return false; } };
  function enter(el, kind) {
    if (off()) return;
    if ((kind === 'toast' || kind === 'modal') && hasOwnAnim(el)) { remember(el); return; }
    if (kind === 'toast') { tf(el, ['translateY(-16px) scale(.94)', 'translateY(0) scale(1)'], { duration: DUR.slow, easing: EASE_CSS.back }); op(el, [0, 1], { duration: DUR.base, easing: EASE_CSS.out }); }
    else if (kind === 'modal') {
      tf(el, ['translateY(18px) scale(.9)', 'translateY(0) scale(1)'], { duration: DUR.slow + 80, easing: EASE_CSS.back });
      op(el, [0, 1], { duration: DUR.base, easing: EASE_CSS.out });
      const bd = el.closest('[data-fx="backdrop"]') || root.querySelector('[data-fx="backdrop"]'); if (bd && bd !== el) op(bd, [0, 1], { duration: DUR.base });
    }
    else if (kind === 'panel') { tf(el, [`translateX(${tabDir * 26}px)`, 'translateX(0)'], { duration: DUR.base + 40, easing: EASE_CSS.out }); op(el, [0, 1], { duration: DUR.base, easing: EASE_CSS.out }); }
    else if (kind === 'sheet') { tf(el, ['translateY(40px)', 'translateY(0)'], { duration: DUR.slow, easing: EASE_CSS.out }); op(el, [0.3, 1], { duration: DUR.base }); }
    else if (kind === 'drawer') {
      if (hasOwnAnim(el)) { remember(el); return; }
      const side = el.dataset.side || (el.closest('[data-layout="wide"]') && el.dataset.fx !== 'catalog' ? 'right' : 'bottom');
      const from = side === 'right' ? 'translateX(36px)' : side === 'left' ? 'translateX(-36px)' : 'translateY(48px)';
      tf(el, [from, 'translate(0,0)'], { duration: DUR.slow, easing: EASE_CSS.out }); op(el, [0, 1], { duration: DUR.base, easing: EASE_CSS.out });
      // children cascade in (catalog items, shop columns)
      if (full()) [...el.querySelectorAll('[data-fx="catalog-item"],[data-fx="shop-col"]')].slice(0, 14).forEach((c, i) => {
        tf(c, ['translateY(10px) scale(.96)', 'translateY(0) scale(1)'], { duration: DUR.base + 60, delay: 60 + i * 28, easing: EASE_CSS.back, fill: 'backwards' });
      });
    }
    remember(el);
  }
  // Exit after the fact: UI already removed/hid the node, so we animate a visual clone ("ghost") out.
  function ghostExit(el, kind, parent) {
    if (off()) return;
    const r = lastRect.get(el); if (!r) return;
    if (el.classList.contains('is-out') || el.dataset.fxExited) return; // DESIGN already played its own exit
    const g = el.cloneNode(true);
    g.style.animation = 'none'; g.querySelectorAll('*').forEach((n) => { n.style.animation = 'none'; }); g.removeAttribute('hidden'); g.removeAttribute('id'); g.classList.add('fx-ghost'); g.setAttribute('aria-hidden', 'true');
    g.dataset.fxGhost = '1'; delete g.dataset.fx;
    g.querySelectorAll('[data-fx]').forEach((n) => delete n.dataset.fx);
    Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', transform: 'none', display: '' });
    (parent?.isConnected ? parent : layer).appendChild(g);
    const dur = kind === 'modal' || kind === 'drawer' ? DUR.base : DUR.fast + 40;
    const a = full() ? g.animate([{ transform: 'none', opacity: 1 }, { transform: kind === 'toast' ? 'translateY(-12px) scale(.96)' : kind === 'drawer' ? 'translateY(36px)' : 'scale(.94)', opacity: 0 }], { duration: dur, easing: EASE_CSS.in, fill: 'forwards' })
      : g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.fast, fill: 'forwards' });
    a.onfinish = a.oncancel = () => g.remove();
  }

  // ---------- tabs ----------
  let tabIndex = 0, tabDir = 1;
  function tabSelected(el) {
    const tabs = [...root.querySelectorAll('[data-fx="tab"]')]; const i = tabs.indexOf(el);
    if (i >= 0) { tabDir = i >= tabIndex ? 1 : -1; tabIndex = i; }
    tf(el, ['scale(1)', 'scale(1.1)', 'scale(1)'], { duration: DUR.base, easing: EASE_CSS.back });
  }

  // ---------- hotbar tool selection ----------
  let onTool = null;
  const isOn = (el) => el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-checked') === 'true' || el.classList.contains('is-active') || el.classList.contains('is-selected');
  const toolT = new WeakMap();
  function toolSelected(el) {
    const now = performance.now(); if (now - (toolT.get(el) || 0) < 250) return; toolT.set(el, now);
    tf(el, ['translateY(0) scale(1)', 'translateY(-6px) scale(1.14)', 'translateY(-2px) scale(.98)', 'translateY(0) scale(1)'], { duration: DUR.slow, easing: EASE_CSS.out });
    onTool && onTool(el);
  }

  // ---------- reason tooltip (invalid placement) ----------
  let tipEl = null, tipT = 0;
  function tooltip(text, x, y, { kind = 'bad', ms = 1700 } = {}) {
    if (!text) return;
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'fx-tip'; tipEl.setAttribute('role', 'status'); tipEl.setAttribute('aria-live', 'polite'); layer.appendChild(tipEl); }
    tipEl.dataset.kind = kind; tipEl.textContent = text;
    const vw = innerWidth; const w = Math.min(260, vw - 16);
    tipEl.style.maxWidth = w + 'px';
    // keep inside the viewport (left/top are layout props, set once per show – not animated)
    const r = tipEl.getBoundingClientRect(); const tw = r.width || 160;
    const left = Math.max(8, Math.min(vw - tw - 8, x - tw / 2)), top = Math.max(8, y - 54);
    tipEl.style.left = left + 'px'; tipEl.style.top = top + 'px'; tipEl.style.setProperty('--tip-x', (x - left) + 'px');
    tipEl.getAnimations().forEach((a) => a.cancel());
    if (off()) { tipEl.style.opacity = '1'; } else {
      tipEl.animate(full() ? [{ opacity: 0, transform: 'translateY(6px) scale(.9)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }] : [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.base, easing: EASE_CSS.back, fill: 'forwards' });
      if (full()) tipEl.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 280, delay: 120, composite: 'add' });
    }
    clearTimeout(tipT);
    tipT = setTimeout(() => { if (!tipEl) return; const a = tipEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: off() ? 1 : DUR.base, fill: 'forwards' }); a.onfinish = () => {}; }, ms);
  }

  // ---------- unlock reveal ----------
  const kindById = new Map(); // id -> 'teaser' | 'card'
  let onReveal = null;
  function scanCards(scope) {
    const nodes = scope.matches?.('[data-fx="card"],[data-fx="teaser"]') ? [scope] : [];
    nodes.push(...(scope.querySelectorAll?.('[data-fx="card"],[data-fx="teaser"]') || []));
    for (const n of nodes) {
      const id = idOf(n); if (!id) continue;
      const kind = n.dataset.fx === 'teaser' || (n.hasAttribute('data-fx-locked') && n.dataset.fxLocked !== 'false') || n.classList.contains('is-locked') ? 'teaser' : 'card';
      const prev = kindById.get(id); kindById.set(id, kind);
      if (prev === 'teaser' && kind === 'card') reveal(n);
    }
  }
  function reveal(el) {
    if (off()) return;
    tf(el, ['scale(.86)', 'scale(1.05)', 'scale(1)'], { duration: DUR.slow + 120, easing: EASE_CSS.back });
    op(el, [0.25, 1], { duration: DUR.slow });
    onReveal && onReveal(el);
  }

  // ---------- mutation observer ----------
  const mo = new MutationObserver((list) => {
    const added = new Map(), removed = new Map();
    for (const m of list) {
      if (m.type === 'attributes') {
        const el = m.target; if (el.dataset?.fxGhost) continue;
        const a = m.attributeName;
        if (a === 'data-fx-value') syncValueEl(el);
        else if (a === 'data-fx-locked' || a === 'data-fx') scanCards(el);
        else if (a === 'class') { if (el.dataset.fx === 'card' && /is-locked/.test(m.oldValue || '') !== el.classList.contains('is-locked')) scanCards(el); }
        else if (a === 'hidden' && el.parentElement?.dataset.fx === 'sheet-body' && !el.hidden && m.oldValue !== null) enter(el, 'panel');
        else if (a === 'aria-selected' && el.dataset.fx === 'tab' && el.getAttribute('aria-selected') === 'true' && m.oldValue !== 'true') tabSelected(el);
        else if (/^(tool|slot|item)(-|$)/.test(el.dataset.fx || '') && (a === 'aria-pressed' || a === 'aria-selected' || a === 'aria-checked' || a === 'class')) {
          const was = a === 'class' ? /\bis-(active|selected|sel|on)\b/.test(m.oldValue || '') : m.oldValue === 'true';
          const now = a === 'class' ? /\bis-(active|selected|sel|on)\b/.test(el.className) : el.getAttribute(a) === 'true';
          if (now && !was) toolSelected(el);
        }
        else if ((a === 'hidden' || a === 'open') && kindOf(el)) {
          const k = kindOf(el);
          const visible = a === 'hidden' ? !el.hidden : el.hasAttribute('open');
          const was = a === 'hidden' ? m.oldValue === null : m.oldValue !== null;
          if (visible && !was) enter(el, k);
          else if (!visible && was && (k === 'modal' || k === 'toast' || k === 'drawer')) ghostExit(el, k, el.parentElement);
        }
      } else if (m.type === 'childList') {
        m.addedNodes.forEach((n) => { if (n.nodeType !== 1 || n.dataset?.fxGhost) return; collect(n, added); scanCards(n); n.matches('[data-fx-value]') && syncValueEl(n); n.querySelectorAll('[data-fx-value]').forEach(syncValueEl); });
        m.removedNodes.forEach((n) => { if (n.nodeType !== 1 || n.dataset?.fxGhost) return; collect(n, removed, m.target); });
      }
    }
    // Re-render (same key removed + added in one batch) ⇒ no animation.
    for (const [k, v] of added) if (!removed.has(k) && !v.el.hidden) enter(v.el, v.kind);
    for (const [k, v] of removed) if (!added.has(k) && (v.kind === 'modal' || v.kind === 'toast' || v.kind === 'drawer')) ghostExit(v.el, v.kind, v.parent);
  });
  function collect(n, map, parent) {
    const nodes = n.matches('[data-fx]') ? [n] : []; if (n.childElementCount) nodes.push(...n.querySelectorAll('[data-fx^="toast"],[data-fx$="modal"],[data-fx="confirm"],[data-fx="offline-sheet"],[data-fx="drawer"],[data-fx="catalog"],[data-fx="shop"],[data-fx$="-drawer"]'));
    for (const el of nodes) { const kind = kindOf(el); if (kind === 'toast' || kind === 'modal' || kind === 'drawer' || (kind === 'sheet' && el === n)) map.set(keyOf(el) + (idOf(el) ? '' : ':' + map.size), { el, kind, parent: parent || el.parentElement }); }
  }
  mo.observe(root, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-fx-value', 'data-fx-locked', 'data-fx', 'hidden', 'open', 'aria-selected', 'aria-pressed', 'aria-checked', 'class'] });
  // initial scan
  scanCards(root);
  root.querySelectorAll('[data-fx-value]').forEach((el) => { const v = parseFloat(el.dataset.fxValue); if (Number.isFinite(v)) shown.set(keyOf(el), v); });
  root.querySelectorAll('[data-fx^="toast-"],[data-fx="toast"],[data-fx$="modal"],[data-fx="offline-sheet"],[data-fx="confirm"],[data-fx="drawer"],[data-fx="catalog"],[data-fx="shop"]').forEach(remember);

  // ---------- stage camera ----------
  function punchIn(stageEl, { scale = 1.1, hold = 1500 } = {}) {
    if (Array.isArray(stageEl)) { stageEl.forEach((e) => punchIn(e, { scale, hold })); return; }
    if (!stageEl || !full()) return;
    tf(stageEl, ['scale(1)', `scale(${scale})`, `scale(${scale})`, 'scale(1)'], { duration: 600 + hold + 700, easing: EASE_CSS.inOut });
  }
  function shake(el, px = 4) {
    if (Array.isArray(el)) { el.forEach((e) => shake(e, px)); return; }
    if (!el || !full()) return;
    tf(el, [0, 1, 2, 3, 4, 5, 6].map((i) => i === 6 ? 'translate(0,0)' : `translate(${(i % 2 ? -1 : 1) * px * (1 - i / 6)}px, ${(i % 3 - 1) * px * 0.6 * (1 - i / 6)}px)`), { duration: 320, easing: 'linear' });
  }

  // ---------- prestige curtain ----------
  function prestigeCurtain({ gained = 0, stageEl, onBurst } = {}) {
    if (off()) return Promise.resolve();
    const ov = document.createElement('div'); ov.className = 'fx-prestige';
    ov.innerHTML = '<div class="fx-p-inner"><div class="fx-p-kicker">NEUE SAISON</div><div class="fx-p-gain"><span data-fx-pg></span> ★</div><div class="fx-p-sub">Fan-Ruhm verdient · das Stadion wird neu gebaut</div></div>';
    layer.appendChild(ov);
    const inner = ov.firstChild, num = ov.querySelector('[data-fx-pg]');
    num.textContent = '+' + fmt(0);
    const F = full();
    ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: F ? 450 : 200, easing: EASE_CSS.out, fill: 'forwards' });
    if (F) inner.animate([{ transform: 'scale(.5) translateY(30px)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 750, delay: 280, easing: EASE_CSS.back, fill: 'both' });
    else inner.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 150, fill: 'both' });
    const sa = F && stageEl?.animate ? stageEl.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.8)', opacity: 0 }], { duration: 520, easing: EASE_CSS.in, fill: 'forwards', composite: 'add' }) : null;
    const t0 = performance.now(), cd = F ? 1100 : 300;
    const count = (now) => { const k = Math.min(1, (now - t0 - 350) / cd); if (k > 0) num.textContent = '+' + fmt(Math.round(gained * ease.outExpo(k))); if (k < 1) requestAnimationFrame(count); };
    requestAnimationFrame(count);
    setTimeout(() => onBurst && onBurst(), F ? 450 : 0);
    return new Promise((res) => setTimeout(() => {
      const out = ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: F ? 650 : 200, easing: EASE_CSS.in, fill: 'forwards' });
      if (sa) { sa.cancel(); stageEl.animate([{ transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 900, easing: EASE_CSS.back, composite: 'add' }); }
      out.onfinish = () => { ov.remove(); res(); };
    }, F ? 2700 : 1600));
  }

  // ---------- offline count-up ----------
  async function offlineCountUp({ earned = 0, seconds = 0, fmtTime }) {
    let el = await waitFor('[data-fx="offline-total"],[data-fx="offline-amount"]', 1200);
    let banner = null;
    if (!el) {
      if (off()) return null;
      banner = document.createElement('div'); banner.className = 'fx-offline';
      banner.innerHTML = `Willkommen zurück! <span style="opacity:.75">${fmtTime ? fmtTime(seconds) : Math.round(seconds / 60) + ' Min.'} weg</span><b data-fx="offline-amount" data-fx-format="money">0 €</b>`;
      layer.appendChild(banner); el = banner.querySelector('b');
      tf(banner, ['translateY(-20px) scale(.9)', 'translateY(0) scale(1)'], { duration: DUR.slow, easing: EASE_CSS.back });
      op(banner, [0, 1], { duration: DUR.base });
    }
    if (!el.dataset.fxFormat && !el.dataset.fxSuffix && /€/.test(el.textContent)) el.__fxFormat = 'money';
    if (el.dataset.fxPrefix == null && /^\s*\+/.test(el.textContent)) el.__fxPrefix = '+';
    await new Promise((res) => { tweenTo(el, earned, { from: 0, dur: DUR.count }); const tw = [...tweens.values()].find((t) => t.el === el); if (tw) tw.done = res; else res(); });
    pulse(el, 1.15);
    if (banner) setTimeout(() => { const a = banner.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(-50%) translateY(-12px)' }], { duration: DUR.base, fill: 'forwards' }); a.onfinish = () => banner.remove(); }, 1600);
    return el;
  }

  return {
    $, $id, readRect, waitFor, tweenTo, bump, pulse, barFlash, enter, ghostExit, reveal, nope, punchIn, shake, prestigeCurtain, offlineCountUp, tooltip, toolSelected, isOn,
    set onReveal(fn) { onReveal = fn; }, set onTool(fn) { onTool = fn; },
    destroy() { tipEl?.remove(); clearTimeout(tipT); mo.disconnect(); root.removeEventListener('pointerdown', onDown); root.removeEventListener('click', onClick); window.removeEventListener('resize', bumpEpoch); },
  };
}
