// Progress moments: tier-up celebration, goal-bar fill sparkle, shop node unlock + prerequisite beams,
// refund-all rewind. Plus kept v1 moments (income, offline, achievement, event, prestige).
import { COLORS, ease } from './tokens.js';
import { glowSprite } from '../../js/render/fx/sprites.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function progressHandlers(M) {
  const { world, ui, dom } = M;

  // ---------- tiers ----------
  function tierOf(v) {
    const T = M.L()?.TIERS;
    if (v && typeof v === 'object') return { index: v.index ?? (Array.isArray(T) ? T.indexOf(v) : 0), ...v };
    if (Array.isArray(T)) { const i = typeof v === 'number' ? v : T.findIndex((t) => t.id === v); if (T[i]) return { index: i, ...T[i] }; }
    return { index: typeof v === 'number' ? v : 0, name: typeof v === 'string' ? v : `Stufe ${(Number(v) || 0) + 1}`, unlocks: [] };
  }
  const nameOf = (id) => { const d = M.scene.def(id); if (d?.name) return d.name; const n = (M.L()?.SHOP || []).find?.((s) => s.id === id); return n?.name || null; };

  // DESIGN v2 opens an "Aufstieg" modal (data-fx=modal, data-kind=tierup) on tier:up. Then the world reveal would be
  // hidden behind it, so we celebrate on the overlay (above the modal) and play the world beats when it closes.
  let afterModal = null;
  const tierModal = () => M.root.querySelector('[data-fx="modal"][data-kind="tierup"]');
  function modalCelebrate(el, t, idx) {
    const card = el.querySelector('.im-modal__card') || el.firstElementChild || el; const ic = el.querySelector('.im-modal__icon');
    const run = () => {
      const r = dom.readRect(card); if (!r) return;
      if (M.mode() === 'full') { ui.confetti(r.left + 10, r.bottom, 60, { spread: 0.9, speed: 640 }); ui.confetti(r.right - 10, r.bottom, 60, { spread: 0.9, speed: 640 }); }
      const c = ic ? M.center(ic) : [r.left + 40, r.top + 40]; if (c) { ringBurst(c[0], c[1], { r1: 70 }); ui.sparkle(c[0], c[1], 26, COLORS.gold, { speed: 260 }); }
      if (ic) dom.pulse(ic, 1.3);
      [...el.querySelectorAll('.im-item,[data-fx="item"]')].slice(0, 12).forEach((it, i) => setTimeout(() => { dom.reveal(it); }, 380 + i * 90));
      // shine sweep over the title
      const ti = el.querySelector('.im-modal__title'); const tr = ti && dom.readRect(ti);
      if (tr && M.mode() === 'full') ui.add({ dur: 1.0, top: true, draw(cx) { const k = ease.inOut(clamp01((this.t - 0.25) / 0.75)); if (this.t < 0.25) return; cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = Math.sin(k * Math.PI) * 0.8; const s = tr.height * 2.4; cx.drawImage(glowSprite('#fff2c0'), tr.left + tr.width * k - s / 2, tr.top + tr.height / 2 - s / 2, s, s); } });
    };
    requestAnimationFrame(() => requestAnimationFrame(run)); // after DESIGN's entrance has laid out
    void t; void idx;
  }
  function tierUp(p = {}) {
    const modalEl = tierModal();
    if (modalEl) {
      const to0 = p.to ?? p.tier ?? M.game?.state?.tier; const t0 = tierOf(to0);
      modalCelebrate(modalEl, t0, t0.index ?? 0); M.haptic([60, 40, 120]);
      afterModal = () => worldBeats(p, { reveal: false });
      return;
    }
    worldBeats(p, { reveal: true });
  }
  function worldBeats(p = {}, { reveal = true } = {}) {
    const to = p.to ?? p.tier ?? p.index ?? M.game?.state?.tier;
    const t = tierOf(to); if (p.name) t.name = p.name;
    const idx = t.index ?? 0, n = M.tierCount();
    const unlocks = (p.unlocks || t.unlocks || []).map(nameOf).filter(Boolean).slice(0, 3);
    const goal = M.goalLabel?.();
    world.vignette(3.6, 0.5);
    // camera punch: ENGINE camera API if present, else CSS punch on the stage canvases
    const cam = M.game?.camera; if (M.mode() === 'full' && typeof cam?.punch === 'function') { try { cam.punch(1.1, 2.6); } catch {} } else dom.punchIn(M.stageEls(), { scale: 1.08, hold: 1500 });
    setTimeout(() => world.sweep({ dur: 1.1 }), 150);
    if (reveal) setTimeout(() => world.stageReveal({ kicker: `STUFE ${idx + 1} ERREICHT`, name: t.name || `Stufe ${idx + 1}`, sub: unlocks.length ? 'Neu: ' + unlocks.join(' · ') : (t.flavour || t.flavor || ''), sub2: goal ? 'Nächstes Ziel: ' + goal : '' }), 250);
    setTimeout(() => { const w = world.size; world.confetti(w.w * 0.08, w.h * 0.95, 70, { spread: 0.8, speed: 620 }); world.confetti(w.w * 0.92, w.h * 0.95, 70, { spread: 0.8, speed: 620 }); }, 900);
    setTimeout(() => { for (const sel of ['[data-fx="tier"]', '[data-fx="stage-chip"]', '[data-fx="goal-bar"]']) { const el = M.dom.$(sel); if (el) { dom.pulse(el, 1.1); const c = M.center(el); if (c) ui.sparkle(c[0], c[1], 14, COLORS.sky); } } }, 1100);
    // LOGIC tier moments: real-stadium · roof · skyline · dome · mega · finale
    const moment = p.moment || t.moment || null;
    const big = idx >= Math.floor(n * 0.4) || (idx + 1) % 5 === 0 || t.fireworks || t.big || !!moment;
    if (big) setTimeout(() => world.fireworks(moment ? 10 : 8, { spanSec: 2.6 }), 1500);
    if (moment === 'finale') setTimeout(() => world.fireworks(10, { spanSec: 3 }), 4600);
    if (idx >= Math.floor(n * 0.75) || t.droneShow || moment === 'mega' || moment === 'finale') setTimeout(() => world.droneShow({ label: t.short || String(idx + 1), label2: '★', dur: 10 }), 3400);
    M.haptic([60, 40, 120]);
  }

  // ---------- goal bar ----------
  let lastPct = null, lastSpark = 0;
  function goalProgress(p = {}) {
    let pct = +(p.pct ?? p.value ?? 0); if (pct > 1.0001 && pct <= 100) pct /= 100; pct = clamp01(pct);
    const prev = lastPct; lastPct = pct;
    if (prev == null || pct <= prev + 1e-4) return;
    const bar = M.dom.$('[data-fx="goal-bar"]'); const fill = M.dom.$('[data-fx="goal-fill"]') || bar?.querySelector('[data-fx="goal-fill"]');
    const r = dom.readRect(bar); if (!r) return;
    // fill end: DESIGN's fill element if it exists (width or transform), else computed from pct
    const fr = fill ? fill.getBoundingClientRect() : null;
    const ex = fr && fr.width ? fr.right : r.left + r.width * pct, ey = r.top + r.height / 2;
    const now = performance.now();
    const crossed = [0.25, 0.5, 0.75, 1].find((m) => prev < m && pct >= m);
    if (crossed === 1) {
      ui.sparkle(ex, ey, 30, COLORS.gold, { speed: 260 }); ui.pop('Ziel erreicht!', r.left + r.width / 2, r.bottom + 14, { size: 18, color: COLORS.gold, dur: 1.6 }); dom.barFlash(bar); M.haptic(25);
    } else if (crossed) {
      ui.sparkle(ex, ey, 16, COLORS.gold, { speed: 180 }); ui.pop(Math.round(crossed * 100) + ' %', ex, ey - 16, { size: 14, color: '#ffffff', shadow: '#5a3a00', dur: 1.0, rise: 20 }); dom.barFlash(bar);
    } else if (now - lastSpark > 380) { lastSpark = now; ui.sparkle(ex, ey, 5, COLORS.gold, { speed: 70 }); }
    // shine sweep along the filled part (overlay, transform-free)
    if (M.mode() === 'full' && (crossed || now - (goalProgress.lastShine || 0) > 2500)) {
      goalProgress.lastShine = now;
      ui.add({ dur: 0.8, top: true, draw(c) { const k = ease.inOut(this.t / 0.8); const x = r.left + (ex - r.left) * k; c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.sin(k * Math.PI) * 0.9; const s = r.height * 3.2; c.drawImage(glowSprite('#fff2c0'), x - s / 2, ey - s / 2, s, s); } });
    }
  }

  // ---------- shop (skill tree) ----------
  const nodeEl = (id) => dom.$id('shop-node', id) || dom.$id('node', id);
  const shopNodes = () => { const s = M.L()?.SHOP; return Array.isArray(s) ? s : s && typeof s === 'object' ? Object.entries(s).map(([k, v]) => ({ id: k, ...v })) : []; };
  function boughtSet() {
    const s = M.game?.state?.shop; const out = new Set(); if (!s) return out;
    if (Array.isArray(s)) s.forEach((x) => out.add(typeof x === 'object' ? x.id : x));
    else { const src = s.bought ?? s.nodes ?? s.levels ?? s; if (Array.isArray(src)) src.forEach((x) => out.add(x)); else for (const [k, v] of Object.entries(src || {})) if (v && typeof v !== 'object') out.add(k); else if (v?.level > 0 || v?.bought) out.add(k); }
    return out;
  }
  let knownBought = new Set();
  const snapshot = () => { try { knownBought = boughtSet(); } catch {} };
  function beam(a, b, { delay = 0, color = '#ffe27a', dur = 0.65, back = false } = {}) {
    ui.add({ dur: dur + delay + 0.5, top: true, draw(c) {
      const t = this.t - delay; if (t < 0) return; const k = clamp01(t / dur), out = t > dur ? 1 - (t - dur) / 0.5 : 1;
      const A = back ? b : a, Bp = back ? a : b; const hx = A[0] + (Bp[0] - A[0]) * ease.inOut(k), hy = A[1] + (Bp[1] - A[1]) * ease.inOut(k);
      c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      c.globalAlpha = 0.85 * out; c.strokeStyle = color; c.lineWidth = 4; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(hx, hy); c.stroke();
      c.globalAlpha = 0.35 * out; c.lineWidth = 10; c.stroke();
      if (k < 1) { c.globalAlpha = 1; const s = 34; c.drawImage(glowSprite(color), hx - s / 2, hy - s / 2, s, s); }
    } });
  }
  function ringBurst(x, y, { color = COLORS.gold, r0 = 14, r1 = 56, dur = 0.55, delay = 0 } = {}) {
    if (M.mode() === 'off') return;
    const reduced = M.mode() !== 'full';
    ui.add({ dur: dur + delay, top: true, draw(c) { const t = this.t - delay; if (t < 0) return; const k = clamp01(t / dur); const r = reduced ? r1 * 0.7 : r0 + (r1 - r0) * ease.out(k); c.globalAlpha = (1 - k) * 0.9; c.strokeStyle = color; c.lineWidth = 3 * (1 - k) + 1; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.stroke(); } });
  }
  async function shopBought(p = {}) {
    const id = p.id ?? p.node; const before = new Set(knownBought); before.delete(id);
    const el = await dom.waitFor(() => nodeEl(id), 300); const c = el && M.center(el);
    if (el) dom.pulse(el, 1.16);
    if (c) {
      ringBurst(c[0], c[1], { r1: 64 }); ringBurst(c[0], c[1], { r1: 40, delay: 0.12, color: '#ffffff' });
      ui.sparkle(c[0], c[1], 22, COLORS.gold, { speed: 230 });
      const [mx, my] = M.counterPos(); ui.coins(mx, my, 4, c[0], c[1], { spend: true });
      if (p.cost > 0) ui.pop('−' + M.F(p.cost) + ' €', mx, my + 26, { size: 15, color: '#ffffff', shadow: '#8a1c12', rise: -18, dur: 1.0 });
    }
    // prerequisite lines light up (prereq → this node), then newly reachable children glow
    const nodes = shopNodes(); const me = nodes.find((n) => n.id === id);
    if (c && me?.requires?.length) me.requires.forEach((rq, i) => { const re = nodeEl(rq); const rc = re && M.center(re); if (rc) beam(rc, c, { delay: i * 0.08 }); });
    if (c) {
      const now = new Set([...before, id]);
      const fresh = nodes.filter((n) => !now.has(n.id) && n.requires?.includes(id) && n.requires.every((r) => now.has(r)));
      fresh.slice(0, 6).forEach((n, i) => { const ce = nodeEl(n.id); const cc = ce && M.center(ce); if (!cc) return; beam(c, cc, { delay: 0.5 + i * 0.1, color: '#9fdcff' }); setTimeout(() => { dom.pulse(ce, 1.12); ringBurst(cc[0], cc[1], { color: '#9fdcff', r1: 44 }); ui.sparkle(cc[0], cc[1], 8, COLORS.sky, { speed: 120 }); }, 900 + i * 100); });
    }
    // stat preview ("Deine Malkraft 554 → 619") pulses
    const stat = M.dom.$('[data-fx="shop-stat"]'); if (stat) setTimeout(() => dom.pulse(stat, 1.08), 250);
    M.haptic(20, { light: true });
    knownBought.add(id);
  }
  function shopRefund(p = {}) {
    const ids = Array.isArray(p.ids) && p.ids.length ? p.ids : [...knownBought];
    const [mx, my] = M.counterPos(); let k = 0;
    const panel = M.dom.$('[data-fx="shop"]'); const pr = panel && dom.readRect(panel);
    ids.slice(0, 24).forEach((id) => {
      const el = nodeEl(id); const c = el && M.center(el); if (!c) return; const i = k++;
      // counter-clockwise rewind arc around each node, then coins back to the counter
      ui.add({ dur: 0.7 + i * 0.04, top: true, draw(cx) { const t = this.t - i * 0.04; if (t < 0) return; const q = clamp01(t / 0.7); cx.globalAlpha = 1 - q; cx.strokeStyle = '#9fdcff'; cx.lineWidth = 3; cx.beginPath(); const a0 = -Math.PI / 2; cx.arc(c[0], c[1], 22, a0, a0 - q * 6.283 * 0.9, true); cx.stroke(); } });
      setTimeout(() => { dom.pulse(el, 0.9); ui.coins(c[0], c[1], 2, mx, my); }, 120 + i * 40);
    });
    if (pr && M.mode() === 'full') ui.add({ dur: 0.7, top: true, draw(c) { const kx = ease.inOut(this.t / 0.7); const x = pr.right - pr.width * kx; c.globalAlpha = 0.5 * Math.sin(kx * Math.PI); c.fillStyle = '#9fdcff'; c.fillRect(x - 3, pr.top, 6, pr.height); c.globalAlpha *= 0.4; c.fillRect(x, pr.top, Math.min(60, pr.right - x), pr.height); } });
    const amt = +(p.amount ?? p.refund ?? 0);
    const at = pr ? [pr.left + pr.width / 2, pr.top + pr.height * 0.45] : [innerWidth / 2, innerHeight / 2];
    ui.pop(amt > 0 ? `↺ Alles erstattet · +${M.F(amt)} €` : '↺ Alles erstattet', at[0], at[1], { size: 18, color: '#ffffff', shadow: '#1d5fa8', dur: 1.7 });
    const btn = M.dom.$('[data-fx="refund-all"]') || M.dom.$('[data-fx="refund"]'); if (btn) dom.pulse(btn, 1.08);
    knownBought = new Set();
    M.haptic([20, 30, 20], { light: true });
  }

  // ---------- kept v1 moments ----------
  const pending = new Map(); let flushT = 0;
  function onIncome({ amount = 0, source = '' } = {}) {
    if (!(amount > 0) || document.hidden || M.mode() === 'off') return;
    pending.set(source, (pending.get(source) || 0) + amount);
    if (!flushT) flushT = setTimeout(flushIncome, 650);
  }
  function flushIncome() {
    flushT = 0; const list = [...pending].sort((a, b) => b[1] - a[1]); pending.clear();
    const sc = M.scene.get();
    list.slice(0, 2).forEach(([source, sum], i) => {
      // pop at a matching building (kiosk for catering, entrance for tickets), else at the pitch
      const pool = /kiosk|food|catering|gastro|bier|wurst/i.test(source) ? sc.kiosks : /ticket|entrance|gate/i.test(source) ? sc.entrances : sc.seats;
      const g = pool.length ? pool[(Math.random() * pool.length) | 0] : sc.pitch;
      const w = world.view.w(g.x, g.y, (g.z || 0) + 1);
      setTimeout(() => world.pop('+' + M.F(sum) + ' €', w[0], w[1], { size: 14 + Math.min(6, Math.log10(sum + 1)), world: true }), i * 180);
    });
  }

  return {
    _snapshot: snapshot,
    _modal(p) { if (p.open === false && afterModal) { const f = afterModal; afterModal = null; setTimeout(f, 120); } },
    'tier:up': tierUp, 'stage:up': tierUp,
    'goal:progress': goalProgress,
    'shop:bought': shopBought, 'shop:refund': shopRefund,
    'shop:sold'(p = {}) { const el = nodeEl(p.id); const c = el && M.center(el); if (!c) return; dom.pulse(el, 0.9); const [mx, my] = M.counterPos(); ui.coins(c[0], c[1], 3, mx, my); knownBought.delete(p.id); if (p.level > 0) knownBought.add(p.id); },
    async 'unlock'(p = {}) {
      // a newly unlocked piece in the catalog/hotbar gets the reveal treatment (if it's rendered)
      const el = await dom.waitFor(() => dom.$id('catalog-item', p.id) || dom.$id('tool', p.id), 600); if (!el) return;
      const r = dom.readRect(el); if (!r || r.bottom < 0 || r.top > innerHeight) return;
      dom.reveal(el);
    },
    'income': onIncome,
    'event'(p = {}) { this['event:start']?.(p); },
    'event:start'({ id } = {}) {
      const el = dom.$id('event', id) || dom.$id('event-pending', id); if (el) dom.pulse(el, 1.06);
      const sf = world.safe(); world.pop('Sonderevent!', sf.x + sf.w / 2, sf.y + sf.h * 0.25, { size: 20, color: COLORS.sky, shadow: '#0d2a4a', dur: 1.5 });
    },
    async 'achievement'() {
      const t = await dom.waitFor(() => M.root.querySelector('[data-fx="toast-achievement"]') || M.root.querySelector('[data-fx="toast"]'), 500);
      const r = t && dom.readRect(t); const x = r ? r.left + 24 : ui.size.w / 2, y = r ? r.top + r.height / 2 : 70;
      ui.sparkle(x, y, 20, COLORS.gold, { speed: 200 }); M.haptic(20);
    },
    async 'offline'({ seconds = 0, earned = 0 } = {}) {
      const el = await dom.offlineCountUp({ earned, seconds, fmtTime: M.fmtTime });
      const p = el && M.center(el);
      if (p) { ui.sparkle(p[0], p[1], 24, COLORS.gold, { speed: 260 }); ui.coinRain(14, { x: p[0] - 110, y: p[1] - 30, w: 220, h: 10 }); }
    },
    'prestige'({ gained = 0 } = {}) {
      M.haptic([80, 50, 80, 50, 160]);
      dom.prestigeCurtain({ gained, stageEl: M.stageEls()[0], onBurst: () => { const w = ui.size; ui.sparkle(w.w / 2, w.h * 0.45, 70, COLORS.gold, { speed: 520 }); setTimeout(() => ui.confetti(w.w / 2, w.h * 0.5, 120, { spread: Math.PI * 1.6, speed: 700 }), 300); } });
      world.clear();
    },
  };
}
