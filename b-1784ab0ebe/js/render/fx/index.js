// FX canvas engine: particles, number pops, banners, fireworks, drone show, floodlights, crowd.
// One instance per canvas. Runs its own rAF only while something is alive; sleeps (0 cost) otherwise.
//
// Two particle pools:
//   pool  – screen space (CSS px of this canvas): banners' confetti, coins, UI sparkles
//   wpool – world space (zoom-free "world px", see view.js) when a view is given: dust, debris, steam, fans…
//           drawn through the camera transform, so they stay glued to the lot while the player pans/zooms.
// Effects: {dur, draw(ctx, fx), update?(dt), space:'screen'|'world', under?, ambient?, prio?}
import { createPool, spawn, step, clear as clearPool, T } from './particles.js';
import { coinSprite, glowSprite, starSprite, textSprite, puffSprite } from './sprites.js';
import { ease, BUDGET, COLORS } from '../../../ui/motion/tokens.js';

export const PAL = [...new Set([COLORS.gold, COLORS.green, COLORS.red, COLORS.white, COLORS.sky, ...COLORS.confetti, ...COLORS.fireworks,
  '#ffb020', '#c0eb75', '#b197fc', ...COLORS.dust, ...COLORS.debris, COLORS.steam, COLORS.smoke, COLORS.invalid])];
export const ci = (c) => { const i = PAL.indexOf(c); return i < 0 ? 0 : i; };
const CONF = COLORS.confetti.map(ci), FW = COLORS.fireworks.map(ci), DEB = COLORS.debris.map(ci);
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const FONT = '"Avenir Next", "Nunito", system-ui, sans-serif';

export function createFx(canvas, { getMode = () => 'full', onCoinArrive, dprCap, name = 'fx', view = null, getBowl = null, budgetScale = 1 } = {}) {
  const ctx = canvas.getContext('2d');
  const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const DPR_CAP = dprCap ?? (lowEnd ? 1.5 : 2);
  let W = 1, H = 1, dpr = 1;
  const pool = createPool(BUDGET.full.particles);
  const wpool = view ? createPool(BUDGET.full.worldParticles) : null;
  const effects = [];
  const pops = [];
  const popFree = [];
  let anchors = null;
  let insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const safe = () => { const x = insets.left || 0, y = insets.top || 0; return { x, y, w: Math.max(80, W - x - (insets.right || 0)), h: Math.max(80, H - y - (insets.bottom || 0)) }; };
  let running = false, raf = 0, last = 0, drewLast = false, lastHot = 0, skip = 0, accDt = 0;
  let q = 1, ema = 16.7, slowFor = 0;
  const stats = { frames: 0, drawn: 0, workMs: 0, workMax: 0, peakParticles: 0, sampleStart: 0, intervals: [] };

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  ro ? ro.observe(canvas) : window.addEventListener('resize', resize);
  resize();

  function bowl() {
    if (anchors?.bowl) return anchors.bowl;
    const b = getBowl && getBowl(); if (b) return b;
    const s = safe(); const rx = Math.min(s.w * 0.42, s.h * 0.7), ry = rx * 0.52;
    return { cx: s.x + s.w * 0.5, cy: s.y + s.h * 0.55, rx, ry, inner: 0.6 };
  }
  function lights() {
    if (anchors?.lights?.length) return anchors.lights;
    const b = bowl();
    return [0.78, 2.36, 3.93, 5.5].map((a) => ({ x: b.cx + Math.cos(a) * b.rx * 1.12, y: b.cy + Math.sin(a) * b.ry * 1.12 - b.ry * 0.95 }));
  }

  // ---------- loop ----------
  function wake(hot = true) {
    if (hot) lastHot = performance.now();
    if (running || document.hidden) return;
    running = true; last = performance.now(); raf = requestAnimationFrame(frame);
  }
  const budget = () => BUDGET[getMode()] || BUDGET.full;
  function onDeath(P) {
    return (i, arrived) => {
      const ty = P.type[i];
      if (ty === T.COIN && arrived) { if (P.home[i] === 1 && onCoinArrive) onCoinArrive(); spawn(P, T.SPARK, P.x[i], P.y[i], 0, 0, 0.25, 22, ci(COLORS.gold)); }
      else if (ty === T.ROCKET) explode(P.x[i], P.y[i], P.color[i]);
    };
  }
  const deathS = onDeath(pool), deathW = wpool ? onDeath(wpool) : null;
  function explode(x, y, color) {
    const n = Math.round(46 * q), ring = Math.random() < 0.35;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + rnd(-0.08, 0.08), s = ring ? 200 : rnd(50, 230);
      spawn(pool, T.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(1.0, 1.6), rnd(11, 17), Math.random() < 0.15 ? ci('#ffffff') : color, { g: 110, drag: 1.6 });
    }
    flash(PAL[color], 0.08, 0.25);
  }
  const alive = () => pool.count > 0 || (wpool && wpool.count > 0) || effects.length > 0 || pops.length > 0;

  function frame(now) {
    const t0 = performance.now();
    let dt = (now - last) / 1000; last = now;
    if (stats.sampleStart) stats.intervals.push(dt * 1000);
    if (dt > 0.05) dt = 0.05; if (dt <= 0) dt = 0.001;
    // Ambient-only (steam, flags gusts, idle bubbles): render at 30 fps to save battery.
    const hot = now - lastHot < 1200;
    if (!hot && (++skip & 1)) { accDt += dt; raf = requestAnimationFrame(frame); return; }
    dt = Math.min(0.066, dt + accDt); accDt = 0;
    const camMoved = view ? view.update(now) : false;
    if (camMoved && view.rotated && wpool) { clearPool(wpool); view.rotated = false; }
    const lim = budget();
    pool.limit = Math.max(0, Math.round(lim.particles * q * budgetScale));
    if (wpool) wpool.limit = Math.max(0, Math.round(lim.worldParticles * q * budgetScale));
    step(pool, dt, deathS); if (wpool) step(wpool, dt, deathW);
    for (let i = 0; i < pool.hi; i++) if (pool.alive[i] && pool.type[i] === T.ROCKET && pool.delay[i] <= 0 && Math.random() < 0.7)
      spawn(pool, T.EMBER, pool.x[i] + rnd(-1, 1), pool.y[i] + 4, rnd(-10, 10), rnd(10, 40), 0.45, 6, pool.color[i]);
    for (let i = effects.length - 1; i >= 0; i--) { const e = effects[i]; e.t += dt; if (e.update) e.update(dt, api); if (e.t >= e.dur) { effects.splice(i, 1); e.done && e.done(); } }
    for (let i = pops.length - 1; i >= 0; i--) { const p = pops[i]; p.t += dt; if (p.t >= p.dur) { pops.splice(i, 1); popFree.push(p); } }

    const any = alive();
    if (any || drewLast) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }
    if (any) { draw(); stats.drawn++; }
    drewLast = any;

    const work = performance.now() - t0;
    stats.frames++; stats.workMs += work; if (work > stats.workMax) stats.workMax = work;
    const pc = pool.count + (wpool ? wpool.count : 0); if (pc > stats.peakParticles) stats.peakParticles = pc;
    if (hot) {
      ema = ema * 0.9 + dt * 1000 * 0.1;
      if (ema > 22 && pc > 80) { slowFor += dt; if (slowFor > 0.6) { q = Math.max(0.3, q * 0.75); slowFor = 0; } }
      else { slowFor = 0; if (ema < 17.5 && q < 1) q = Math.min(1, q + dt * 0.1); }
    }
    if (any && !document.hidden) raf = requestAnimationFrame(frame);
    else { running = false; if (!any) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); drewLast = false; } }
  }

  function drawPool(P, bx, by, bs) {
    if (!P.count) return;
    // positions follow the camera exactly; sizes never shrink below 55 % so dust stays readable when zoomed out
    const S = dpr, SS = S * (bs < 1 ? Math.max(bs, 0.55) : bs), n = P.hi;
    const X = (i) => (bx + P.x[i] * bs) * S, Y = (i) => (by + P.y[i] * bs) * S;
    ctx.globalCompositeOperation = 'source-over';
    // soft puffs first (they sit "behind" chunks)
    for (let i = 0; i < n; i++) {
      if (!P.alive[i] || P.delay[i] > 0) continue; const ty = P.type[i];
      if (ty !== T.DUST && ty !== T.STEAM) continue;
      const lf = P.life[i] / P.max[i]; const s = P.size[i] * (0.55 + lf * (ty === T.STEAM ? 1.3 : 0.9));
      ctx.globalAlpha = (ty === T.STEAM ? 0.5 : 0.85) * clamp01(lf < 0.12 ? lf / 0.12 : Math.pow(1 - lf, 1.4));
      ctx.setTransform(SS, 0, 0, SS, X(i), Y(i));
      ctx.drawImage(puffSprite(PAL[P.color[i]]), -s / 2, -s / 2, s, s);
    }
    // debris + confetti batched by colour (rotating flat rects)
    for (const c of DEB) {
      let set = false;
      for (let i = 0; i < n; i++) {
        if (!P.alive[i] || P.type[i] !== T.DEBRIS || P.color[i] !== c || P.delay[i] > 0) continue;
        if (!set) { ctx.fillStyle = PAL[c]; set = true; }
        const lf = P.life[i] / P.max[i], r = P.rot[i], cs = Math.cos(r), sn = Math.sin(r), s = P.size[i];
        ctx.globalAlpha = lf > 0.7 ? (1 - lf) / 0.3 : 1;
        ctx.setTransform(cs * SS, sn * SS, -sn * SS, cs * SS, X(i), Y(i));
        ctx.fillRect(-s / 2, -s * 0.35, s, s * 0.7);
      }
    }
    for (const c of CONF) {
      let set = false;
      for (let i = 0; i < n; i++) {
        if (!P.alive[i] || P.type[i] !== T.CONFETTI || P.color[i] !== c || P.delay[i] > 0) continue;
        if (!set) { ctx.fillStyle = PAL[c]; set = true; }
        const lf = P.life[i] / P.max[i]; const r = P.rot[i]; const fl = Math.cos(r * 1.7);
        const cs = Math.cos(r), sn = Math.sin(r), s = P.size[i];
        ctx.globalAlpha = lf > 0.75 ? (1 - lf) * 4 : 1;
        ctx.setTransform(cs * SS, sn * SS, -sn * fl * SS, cs * fl * SS, X(i) + Math.sin(P.life[i] * 6 + i) * 6 * SS, Y(i));
        ctx.fillRect(-s / 2, -s * 0.3, s, s * 0.6);
      }
    }
    const coin = coinSprite();
    for (let i = 0; i < n; i++) {
      if (!P.alive[i] || P.type[i] !== T.COIN || P.delay[i] > 0) continue;
      const s = P.size[i], sx = Math.max(0.15, Math.abs(Math.cos(P.rot[i])));
      const clf = P.home[i] ? 0 : P.life[i] / P.max[i];
      ctx.globalAlpha = clf > 0.7 ? (1 - clf) / 0.3 : 1; ctx.setTransform(sx * SS, 0, 0, SS, X(i), Y(i));
      ctx.drawImage(coin, -s / 2, -s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      if (!P.alive[i] || P.delay[i] > 0) continue; const ty = P.type[i];
      if (ty !== T.SPARK && ty !== T.EMBER && ty !== T.STAR && ty !== T.ROCKET) continue;
      const lf = P.life[i] / P.max[i];
      const col = PAL[P.color[i]];
      const img = ty === T.STAR ? starSprite(col) : glowSprite(col);
      let s = P.size[i];
      if (ty === T.SPARK || ty === T.EMBER) s *= 1 - lf * 0.6;
      if (ty === T.STAR) s *= Math.sin(Math.min(1, lf) * Math.PI);
      ctx.globalAlpha = ty === T.ROCKET ? 1 : clamp01(1 - lf * lf);
      if (ty === T.STAR) { const c = Math.cos(P.rot[i]), sn = Math.sin(P.rot[i]); ctx.setTransform(c * SS, sn * SS, -sn * SS, c * SS, X(i), Y(i)); }
      else ctx.setTransform(SS, 0, 0, SS, X(i), Y(i));
      ctx.drawImage(img, -s / 2, -s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function setSpace(e) {
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (e.space === 'world' && view) ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
    else ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function draw() {
    const S = dpr;
    for (const e of effects) if (e.under) { setSpace(e); e.draw(ctx, api); }
    if (wpool) drawPool(wpool, view.ox, view.oy, view.s);
    drawPool(pool, 0, 0, 1);
    for (const e of effects) if (!e.under && !e.top) { setSpace(e); e.draw(ctx, api); }
    for (const p of pops) {
      const k = p.t / p.dur;
      const sc = (p.reduced ? 1 : 0.6 + 0.4 * ease.back(clamp01(p.t / 0.22))) * (p.world && view ? Math.max(0.75, Math.min(1.25, view.s)) : 1);
      const rise = p.reduced ? 0 : ease.out(clamp01(k)) * p.rise;
      let x = p.x, y = p.y; if (p.world && view) [x, y] = view.toScreen(p.x, p.y);
      ctx.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : p.reduced ? clamp01(p.t / 0.15) : 1;
      ctx.setTransform(sc * S, 0, 0, sc * S, x * S, (y - rise) * S);
      ctx.drawImage(p.canvas, 0, 0, p.w, p.h, -p.w / 2, -p.h / 2, p.w, p.h);
    }
    for (const e of effects) if (e.top) { setSpace(e); e.draw(ctx, api); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  const add = (e) => { e.t = 0; effects.push(e); wake(!e.ambient); return e; };
  let slot = null;
  function claimSlot(prio) {
    if (slot && effects.includes(slot) && slot.t < slot.dur * 0.82) {
      if (prio < slot.prio) return false;
      slot.t = Math.max(slot.t, slot.dur * 0.82);
    }
    return true;
  }
  const slotBusy = () => !!(slot && effects.includes(slot) && slot.t < slot.dur * 0.85);
  const full = () => getMode() === 'full';
  const on = () => getMode() !== 'off';

  // ---------- public effects (screen space unless noted) ----------
  function coins(x, y, n, tx, ty, { delay = 0, spend = false } = {}) {
    if (!full()) return; n = Math.round(Math.min(n, budget().coinsPerBurst) * q) || 1;
    for (let k = 0; k < n; k++) {
      const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), s = rnd(160, 340);
      spawn(pool, T.COIN, x, y, Math.cos(a) * s, Math.sin(a) * s, 2, rnd(15, 21), 0, { home: spend ? 2 : 1, tx: tx + rnd(-6, 6), ty, vr: rnd(8, 16), delay: delay + k * (spend ? 0.035 : 0.018) });
    }
    wake();
  }
  function coinRain(n, area) {
    if (!full()) return; const a = area || { x: 0, y: 0, w: W, h: H };
    n = Math.round(n * q);
    for (let k = 0; k < n; k++) spawn(pool, T.COIN, a.x + Math.random() * a.w, a.y - rnd(10, 60), rnd(-60, 60), rnd(-260, -120), rnd(0.9, 1.3), rnd(14, 22), 0, { g: 700, vr: rnd(6, 14), delay: Math.random() * 0.4 });
    wake();
  }
  function confetti(x, y, n, { spread = Math.PI * 0.7, up = 1, speed = 420 } = {}) {
    if (!full()) return; n = Math.round(n * q);
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 * up + rnd(-spread / 2, spread / 2), s = rnd(speed * 0.4, speed);
      spawn(pool, T.CONFETTI, x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(1.6, 2.6), rnd(6, 10), pick(CONF), { g: 380, drag: 2.2, vr: rnd(-12, 12) });
    }
    wake();
  }
  function sparkle(x, y, n = 14, color = COLORS.gold, { speed = 140, stars = true } = {}) {
    if (!on()) return;
    if (!full()) n = Math.min(n, 4);
    n = Math.max(1, Math.round(n * q));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, s = full() ? rnd(speed * 0.3, speed) : 0;
      const star = stars && k % 3 === 0;
      spawn(pool, star ? T.STAR : T.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.5, 0.9), star ? rnd(18, 28) : rnd(8, 14), ci(color), { drag: 3, vr: rnd(-3, 3) });
    }
    wake();
  }
  function pop(text, x, y, { size = 18, color = COLORS.gold, shadow = '#5a3a00', dur = 1.15, rise = 36, world = false } = {}) {
    if (!on()) return;
    if (pops.length >= budget().pops) { const o = pops.shift(); popFree.push(o); }
    const p = popFree.pop() || { canvas: typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(160, 40) : document.createElement('canvas') };
    const { w, h } = textSprite(p.canvas, text, { size, color, shadow });
    Object.assign(p, { w, h, x, y, t: 0, dur, rise, reduced: !full(), world: world && !!view });
    pops.push(p); wake();
  }
  function flash(color = '#ffffff', alpha = 0.32, dur = 0.35) {
    if (!full()) return;
    add({ dur, draw(c) { const k = this.t / dur; c.globalAlpha = alpha * (1 - k) * (1 - k); c.fillStyle = color; c.fillRect(0, 0, W, H); } });
  }
  function sweep({ dur = 1.0, color = 'rgba(255,240,190,', width = 0.22, delay = 0 } = {}) {
    if (!full()) return;
    add({ dur: dur + delay, draw(c) {
      const k = (this.t - delay) / dur; if (k < 0) return;
      const cx = (-0.3 + 1.6 * ease.inOut(clamp01(k))) * W, bw = W * width;
      const g = c.createLinearGradient(cx - bw, 0, cx + bw, 0);
      g.addColorStop(0, color + '0)'); g.addColorStop(0.5, color + '0.38)'); g.addColorStop(1, color + '0)');
      c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.setTransform(dpr, 0, -0.35 * dpr, dpr, 0, 0); c.fillRect(-H, 0, W + 2 * H, H);
    } });
  }
  let vigGrad = null, vigKey = '';
  function vignette(dur = 2.6, strength = 0.55) {
    if (!on()) return;
    add({ dur, draw(c) {
      const k = this.t / dur; const a = strength * Math.min(1, k * 5, (1 - k) * 3);
      const key = W + 'x' + H; if (key !== vigKey) { vigKey = key; vigGrad = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75); vigGrad.addColorStop(0, 'rgba(0,0,0,0)'); vigGrad.addColorStop(1, 'rgba(0,0,0,1)'); }
      c.globalAlpha = a; c.fillStyle = vigGrad; c.fillRect(0, 0, W, H);
    } });
  }
  function banner(text, { sub = '', size, color = '#ffffff', stroke = '#c62828', glow = '#ffcf3f', dur = 2.0, tilt = -0.06, y = 0.5, prio = 2 } = {}) {
    if (!on() || !claimSlot(prio)) return false;
    const reduced = !full();
    slot = add({ dur, prio, top: true, draw(c) {
      const t = this.t, k = t / dur; const sf0 = safe(); const fs = size || Math.min(sf0.w * 0.26, sf0.h * 0.3, 150);
      let sc = reduced ? 1 : t < 0.38 ? 0.2 + 0.8 * ease.back(t / 0.38) : 1 + Math.sin(t * 9) * 0.012;
      let a = reduced ? Math.min(1, t / 0.2) : 1, dy = 0;
      if (k > 0.78) { const e = (k - 0.78) / 0.22; a *= 1 - e; if (!reduced) { dy = -e * 40; sc *= 1 + e * 0.15; } }
      const sf = safe(); const cx = sf.x + sf.w / 2, cy = sf.y + sf.h * y + dy;
      const cs = Math.cos(tilt) * sc, sn = Math.sin(tilt) * sc;
      c.setTransform(cs * dpr, sn * dpr, -sn * dpr, cs * dpr, cx * dpr, cy * dpr);
      c.globalAlpha = a; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.font = `900 ${fs}px ${FONT}`;
      c.shadowColor = glow; c.shadowBlur = reduced ? 0 : 28;
      c.lineWidth = fs * 0.16; c.strokeStyle = stroke; c.strokeText(text, 0, 0);
      c.shadowBlur = 0; c.fillStyle = '#5a1010'; c.fillText(text, 0, fs * 0.06);
      c.fillStyle = color; c.fillText(text, 0, 0);
      if (sub) { c.font = `800 ${Math.max(14, fs * 0.2)}px ${FONT}`; c.lineWidth = 5; c.strokeStyle = 'rgba(0,0,0,.6)'; c.strokeText(sub, 0, fs * 0.72); c.fillStyle = '#ffe27a'; c.fillText(sub, 0, fs * 0.72); }
      c.textAlign = 'start';
    } });
  }
  function stageReveal({ kicker = 'NEUE STUFE', name = '', sub = '', sub2 = '', dur = 3.6, prio = 3 } = {}) {
    if (!on() || !claimSlot(prio)) return false;
    const reduced = !full();
    const letters = [...name]; let widths = null;
    slot = add({ dur, prio, top: true, draw(c) {
      const t = this.t, k = t / dur;
      const sf = safe(); let fs = Math.min(sf.w * 0.11, sf.h * 0.16, 64);
      c.font = `900 ${fs}px ${FONT}`;
      if (!widths) { widths = letters.map((l) => c.measureText(l).width); const tw = widths.reduce((a, b) => a + b, 0), maxW = sf.w * 0.86 - fs; if (tw > maxW) { const f = maxW / tw; widths = widths.map((w) => w * f); this.fs = fs * f; } }
      if (this.fs) { fs = this.fs; c.font = `900 ${fs}px ${FONT}`; }
      const total = widths.reduce((a, b) => a + b, 0);
      const out = k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1;
      const cy = sf.y + sf.h * 0.5;
      const pa = clamp01(t / 0.3) * out;
      c.globalAlpha = pa * 0.8; c.fillStyle = '#0b0f14';
      const CX = sf.x + sf.w / 2;
      const pw = Math.min(sf.w * 0.96, Math.max(total + fs * 1.6, fs * 6)), ph = fs * (sub2 ? 2.8 : 2.3);
      const grow = reduced ? 1 : ease.out(clamp01(t / 0.35));
      const px = CX - pw / 2 * grow, pwNow = pw * grow;
      c.beginPath(); c.roundRect ? c.roundRect(px, cy - fs * 1.27, pwNow, ph, 14) : c.rect(px, cy - fs * 1.27, pwNow, ph); c.fill();
      c.globalAlpha = pa; c.strokeStyle = '#ffcf3f'; c.lineWidth = 2; c.stroke();
      c.textBaseline = 'middle'; c.textAlign = 'center';
      c.font = `800 ${Math.max(12, fs * 0.3)}px ${FONT}`; c.fillStyle = '#ffcf3f';
      c.globalAlpha = clamp01((t - 0.25) / 0.3) * out; c.fillText(kicker.split('').join(' '), CX, cy - fs * 0.7);
      c.font = `900 ${fs}px ${FONT}`; c.textAlign = 'left';
      let x = CX - total / 2;
      for (let i = 0; i < letters.length; i++) {
        const lt = reduced ? clamp01((t - 0.4) / 0.3) : clamp01((t - 0.45 - i * 0.045) / 0.35);
        const yy = cy + (reduced ? 0 : (1 - ease.back(lt)) * fs * 0.6);
        c.globalAlpha = lt * out;
        c.fillStyle = '#5a3a00'; c.fillText(letters[i], x, yy + fs * 0.06);
        c.fillStyle = '#ffffff'; c.fillText(letters[i], x, yy);
        x += widths[i];
      }
      c.textAlign = 'center';
      if (sub) { c.font = `800 ${Math.max(12, fs * 0.28)}px ${FONT}`; c.fillStyle = '#9fdcff'; c.globalAlpha = clamp01((t - 1.0) / 0.4) * out; c.fillText(sub, CX, cy + fs * 0.75, pw - 20); }
      if (sub2) { c.font = `800 ${Math.max(11, fs * 0.24)}px ${FONT}`; c.fillStyle = '#8dff7a'; c.globalAlpha = clamp01((t - 1.3) / 0.4) * out; c.fillText(sub2, CX, cy + fs * 1.15, pw - 20); }
      if (!reduced && t > 0.9 && t < 2.0) {
        const sk = (t - 0.9) / 1.1, sx = CX - total / 2 - fs + (total + 2 * fs) * ease.inOut(sk);
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.9 * Math.sin(sk * Math.PI);
        const img = glowSprite('#fff2c0'); c.drawImage(img, sx - fs, cy - fs, fs * 2, fs * 2);
      }
      c.textAlign = 'start';
    } });
  }
  function floodlights(pts, { dur = 3.0 } = {}) {
    if (!on()) return;
    const reduced = !full();
    add({ dur, draw(c) {
      const P = typeof pts === 'function' ? pts() : pts || lights(); const b = bowl();
      const t = this.t; c.globalCompositeOperation = 'lighter';
      P.forEach((p, i) => {
        let lit = reduced ? clamp01((t - i * 0.15) / 0.4) : t < 1.1 + i * 0.12 ? (hash(Math.floor(t * 16) + i * 13) > 0.5 ? 1 : 0.08) : 1;
        if (t > dur - 0.8) lit *= (dur - t) / 0.8;
        if (lit <= 0.01) return;
        const tx = p.tx ?? b.cx, ty = p.ty ?? b.cy;
        c.globalAlpha = 0.5 * lit;
        const g = c.createLinearGradient(p.x, p.y, tx, ty); g.addColorStop(0, 'rgba(255,248,215,.55)'); g.addColorStop(1, 'rgba(255,248,215,0)');
        c.fillStyle = g; c.beginPath(); c.moveTo(p.x, p.y);
        const dx = tx - p.x, dy = ty - p.y, nx = -dy, ny = dx, l = Math.hypot(nx, ny) || 1, wd = Math.max(20, b.rx * 0.35);
        c.lineTo(tx + (nx / l) * wd, ty + (ny / l) * wd); c.lineTo(tx - (nx / l) * wd, ty - (ny / l) * wd); c.closePath(); c.fill();
        c.globalAlpha = lit; const img = glowSprite('#fff6d0'); const s = 56 + 20 * lit; c.drawImage(img, p.x - s / 2, p.y - s / 2, s, s);
      });
    } });
  }
  // Crowd: 'wave' (travels around the stands by angle from the pitch centre) or 'jump'.
  // getPts() → [{x,y,a,c}] in screen px (motion supplies seat positions); fallback = bowl ellipse.
  let crowdPts = null, crowdKey = '';
  function bowlPoints() {
    const b = bowl(); const key = [b.cx, b.cy, b.rx, b.ry, b.inner].join();
    if (key === crowdKey) return crowdPts; crowdKey = key; crowdPts = [];
    const rows = 4, per = Math.round(Math.min(110, b.rx * 0.5));
    for (let r = 0; r < rows; r++) { const rr = b.inner + ((1 - b.inner) * (r + 0.5)) / rows;
      for (let i = 0; i < per; i++) { const a = (i / per) * 6.283 + r * 0.03; crowdPts.push({ x: b.cx + Math.cos(a) * b.rx * rr, y: b.cy + Math.sin(a) * b.ry * rr, a, c: hash(i * 7 + r) }); } }
    return crowdPts;
  }
  function crowd(kind = 'wave', dur = kind === 'wave' ? 3.4 : 1.4, getPts = null) {
    if (!full()) return;
    const cols = ['#ffffff', '#ffcf3f', '#ff6b5e'];
    add({ dur, under: false, draw(c) {
      const pts = (getPts && getPts()) || bowlPoints(); const t = this.t, k = t / dur; const fade = Math.min(1, t * 4, (1 - k) * 4);
      const head = -Math.PI / 2 + t * (6.283 * 1.25 / 3.4);
      const z = view ? Math.max(0.6, Math.min(1.6, view.s)) : 1;
      for (const p of pts) {
        let it;
        if (kind === 'wave') { const d = Math.atan2(Math.sin(p.a - head), Math.cos(p.a - head)); it = Math.exp(-(d * d) / 0.09); }
        else it = Math.abs(Math.sin(t * Math.PI * 3.2 + p.c * 1.5)) * (1 - k * 0.6);
        if (it < 0.06) continue;
        c.globalAlpha = it * fade * 0.95; c.fillStyle = cols[(p.c * 3) | 0];
        c.fillRect(p.x - 1.3 * z, p.y - (3 + it * 7) * z, 2.6 * z, 4.5 * z);
      }
    } });
  }
  function fireworks(n = 6, { spanSec = 2.4 } = {}) {
    if (!full()) return; n = Math.min(n, budget().rockets); const b = bowl();
    for (let k = 0; k < n; k++) {
      const a = rnd(Math.PI * 1.05, Math.PI * 1.95); const x = b.cx + Math.cos(a) * b.rx * rnd(0.7, 1.05), y = b.cy + Math.sin(a) * b.ry;
      const sf = safe(); const apex = sf.y + rnd(0.08, 0.35) * sf.h; const vy = -Math.sqrt(2 * 300 * Math.max(40, y - apex));
      spawn(pool, T.ROCKET, x, y, rnd(-20, 20), vy, -vy / 300, 7, pick(FW), { g: 300, delay: (k / n) * spanSec + rnd(0, 0.2) });
    }
    wake();
  }

  function sampleText(label, n) {
    const w = 220, h = 90; const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }); const g = cv.getContext('2d', { willReadFrequently: true });
    let fs = 76; g.font = `900 ${fs}px ${FONT}`; const tw = g.measureText(label).width; if (tw > w - 10) { fs = Math.floor(fs * (w - 10) / tw); g.font = `900 ${fs}px ${FONT}`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(label, w / 2, h / 2 + 2);
    const d = g.getImageData(0, 0, w, h).data; const pts = [];
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) if (d[(y * w + x) * 4 + 3] > 128) pts.push([(x - w / 2) / (w / 2), (y - h / 2) / (w / 2)]);
    return resample(pts, n);
  }
  function resample(pts, n) { const out = []; if (!pts.length) return Array.from({ length: n }, () => [0, 0]); for (let i = 0; i < n; i++) out.push(pts[Math.floor((i / n) * pts.length)]); for (let i = out.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [out[i], out[j]] = [out[j], out[i]]; } return out; }
  function shapeBall(n) { const pts = []; for (let i = 0; i < n; i++) { const r = i < n * 0.6 ? 1 : i < n * 0.8 ? 0.3 : 0.62; const a = (i / (r === 1 ? n * 0.6 : n * 0.2)) * 6.283 + (r === 0.62 ? 0.3 : 0); pts.push([Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42]); } return pts; }
  function shapeStar(n) { const pts = []; for (let i = 0; i < n; i++) { const u = i / n, seg = Math.floor(u * 10), f = u * 10 - seg; const p0 = starV(seg), p1 = starV(seg + 1); pts.push([(p0[0] + (p1[0] - p0[0]) * f) * 0.45, (p0[1] + (p1[1] - p0[1]) * f) * 0.45]); } return pts; }
  function starV(i) { const a = (i / 10) * 6.283 - Math.PI / 2, r = i % 2 ? 0.42 : 1; return [Math.cos(a) * r, Math.sin(a) * r]; }
  function droneShow({ label = 'TOR!', label2 = '', dur = 10 } = {}) {
    if (!full()) return; const N = Math.round(budget().drones * Math.max(0.5, q)); const b = bowl();
    const forms = [shapeBall(N), shapeStar(N), sampleText(label, N)]; if (label2) forms.push(sampleText(label2, N));
    const colors = ['#9fdcff', '#ffd84d', '#ffffff', '#7dff96'];
    const sx = new Float32Array(N), sy = new Float32Array(N), jit = new Float32Array(N);
    for (let i = 0; i < N; i++) { const a = Math.random() * 6.283; sx[i] = b.cx + Math.cos(a) * b.rx * rnd(0.3, 1); sy[i] = b.cy + Math.sin(a) * b.ry * rnd(0.3, 1); jit[i] = Math.random() * 0.3; }
    const rise = 1.4, seg = (dur - rise - 1.2) / forms.length;
    add({ dur, draw(c) {
      const t = this.t; const bb = bowl(); const sky = anchors?.sky; const sf = safe();
      const scale = sky?.scale || Math.min(bb.rx * 0.95, sf.w * 0.44, 300); const fx = sky?.x ?? bb.cx, fy = sky?.y ?? Math.max(sf.y + scale * 0.5, bb.cy - bb.ry * 0.6);
      c.globalCompositeOperation = 'lighter';
      const fi = Math.min(forms.length - 1, Math.max(0, Math.floor((t - rise) / seg)));
      const img = glowSprite(colors[fi % colors.length]);
      const endK = t > dur - 1.2 ? (t - (dur - 1.2)) / 1.2 : 0;
      for (let i = 0; i < N; i++) {
        let x, y; const tl = t - jit[i];
        if (tl < rise) { const e = ease.inOut(clamp01(tl / rise)); const p = forms[0][i]; x = sx[i] + (fx + p[0] * scale - sx[i]) * e; y = sy[i] + (fy + p[1] * scale - sy[i]) * e; }
        else {
          const lt = tl - rise, f = Math.min(forms.length - 1, Math.floor(lt / seg)), within = lt - f * seg;
          const a = forms[f][i], nb = forms[Math.min(forms.length - 1, f + 1)][i];
          const m = f < forms.length - 1 ? ease.inOut(clamp01((within - seg * 0.55) / (seg * 0.45))) : 0;
          x = fx + (a[0] + (nb[0] - a[0]) * m) * scale; y = fy + (a[1] + (nb[1] - a[1]) * m) * scale;
        }
        if (endK) y += endK * endK * 120;
        c.globalAlpha = (1 - endK) * (0.75 + 0.25 * Math.sin(t * 7 + i)) * Math.min(1, t * 2);
        c.drawImage(img, x - 6, y - 6, 12, 12);
        c.fillStyle = '#fff'; c.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
      }
    } });
  }

  function onVis() { if (!document.hidden) { last = performance.now(); if (alive()) wake(false); } }
  document.addEventListener('visibilitychange', onVis);

  const api = {
    canvas, resize, wake, view, pool, wpool, add, budget, full, on, T,
    get q() { return q; }, get dpr() { return dpr; },
    get size() { return { w: W, h: H }; },
    setAnchors(a) { anchors = a; crowdKey = ''; }, bowl, lights, safe,
    setInsets(i) { insets = { top: 0, right: 0, bottom: 0, left: 0, ...(i || {}) }; crowdKey = ''; },
    /** spawn into the world pool at world px (wx, wy); velocities in world px/s */
    wspawn: (type, wx, wy, vx, vy, life, size, color, opts) => { if (!wpool) return -1; const i = spawn(wpool, type, wx, wy, vx, vy, life, size, typeof color === 'string' ? ci(color) : color, opts); return i; },
    sspawn: (type, x, y, vx, vy, life, size, color, opts) => spawn(pool, type, x, y, vx, vy, life, size, typeof color === 'string' ? ci(color) : color, opts),
    coins, coinRain, confetti, sparkle, pop, flash, sweep, vignette, banner, stageReveal, floodlights, crowd, fireworks, droneShow, slotBusy,
    clear() { clearPool(pool); if (wpool) clearPool(wpool); effects.length = 0; pops.length = 0; wake(false); },
    clearAmbient() { for (let i = effects.length - 1; i >= 0; i--) if (effects[i].ambient) effects.splice(i, 1); },
    get busy() { return alive(); },
    stats() { return { name, particles: pool.count + (wpool ? wpool.count : 0), world: wpool ? wpool.count : 0, effects: effects.length, pops: pops.length, quality: +q.toFixed(2), frames: stats.frames, drawn: stats.drawn, avgWorkMs: stats.frames ? +(stats.workMs / stats.frames).toFixed(3) : 0, maxWorkMs: +stats.workMax.toFixed(2), peakParticles: stats.peakParticles, dpr, view: view ? view.info() : null }; },
    resetStats() { stats.frames = 0; stats.drawn = 0; stats.workMs = 0; stats.workMax = 0; stats.peakParticles = 0; stats.intervals = []; stats.sampleStart = performance.now(); },
    intervals() { return stats.intervals.slice(); },
    destroy() { cancelAnimationFrame(raf); ro && ro.disconnect(); document.removeEventListener('visibilitychange', onVis); },
  };
  return api;
}
