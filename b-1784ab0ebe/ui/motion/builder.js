// Building feel: place pop + dust + coin cost, drag-row ripple, bulldoze poof, invalid shake + reason,
// scaffolding timelapse for big pieces, land fence sweep, undo rewind.
import { pieceFx } from '../../js/render/fx/anim.js';
import { BUILD, COLORS } from './tokens.js';

// LOGIC/ENGINE reason codes → German copy. Free text (contains a space) is shown as-is.
export const REASONS = {
  money: 'Zu wenig Geld', 'no-money': 'Zu wenig Geld', funds: 'Zu wenig Geld', cost: 'Zu wenig Geld',
  blocked: 'Hier steht schon was', occupied: 'Hier steht schon was', collision: 'Hier steht schon was', overlap: 'Hier steht schon was',
  'not-owned': 'Das Grundstück gehört dir noch nicht', land: 'Das Grundstück gehört dir noch nicht', owned: 'Das Grundstück gehört dir noch nicht', plot: 'Das Grundstück gehört dir noch nicht',
  bounds: 'Außerhalb des Geländes', outside: 'Außerhalb des Geländes', edge: 'Außerhalb des Geländes',
  path: 'Braucht Anschluss an einen Weg', 'needs-path': 'Braucht Anschluss an einen Weg', access: 'Braucht Anschluss an einen Weg',
  locked: 'Noch nicht freigeschaltet', tier: 'Noch nicht freigeschaltet', unlock: 'Noch nicht freigeschaltet',
  pitch: 'Nicht aufs Spielfeld!', support: 'Braucht etwas darunter', stack: 'Kann hier nicht gestapelt werden', height: 'Zu hoch',
  rotate: 'So passt es nicht – dreh es mal', limit: 'Davon hast du schon genug',
};
export const reasonText = (r) => { if (!r) return 'Hier geht das nicht'; const s = String(r); if (/\s/.test(s)) return s; return REASONS[s] || REASONS[s.toLowerCase()] || REASONS[s.split(/[:._]/)[0]] || 'Hier geht das nicht'; };

export function builderHandlers(M) {
  const { scene, B, world, ui, dom } = M;
  const view = world.view;

  // ---------- spending (coins fly OUT of the money counter to the new piece) ----------
  let spendSum = 0, spendTargets = [], spendT = 0, spendCount = 0;
  function spend(amount, screenPt) {
    if (!(amount > 0)) return;
    spendSum += amount; spendCount++; if (screenPt) spendTargets.push(screenPt);
    if (!spendT) spendT = setTimeout(flushSpend, 90);
  }
  function flushSpend() {
    spendT = 0; const sum = spendSum, n = spendCount, targets = spendTargets.splice(0); spendSum = 0; spendCount = 0;
    const [cx, cy] = M.counterPos();
    ui.pop('−' + M.F(sum) + ' €', cx, cy + 26, { size: 15, color: '#ffffff', shadow: '#8a1c12', rise: -18, dur: 1.0 });
    dom.pulse(M.moneyEl(), 0.94);
    // coins: counter → piece(s), staggered in drag order
    const coins = Math.min(12, 2 + n);
    targets.slice(0, coins).forEach((t, i) => { const [vx, vy] = M.toView(t[0], t[1]); ui.coins(cx, cy, 1, vx, vy, { spend: true, delay: i * 0.03 }); });
    if (targets.length && targets.length < coins) { const t = targets[targets.length - 1]; const [vx, vy] = M.toView(t[0], t[1]); ui.coins(cx, cy, coins - targets.length, vx, vy, { spend: true, delay: 0.05 }); }
  }
  const costOf = (p, f) => {
    if (Number.isFinite(+p.cost)) return +p.cost; if (Number.isFinite(+p.price)) return +p.price;
    try { const c = M.L()?.rules?.placeCost?.(M.game.state, p.id, p.x, p.y, p.rot, M.game.world); if (Number.isFinite(+c)) return +c; if (Number.isFinite(+c?.cost)) return +c.cost; } catch {}
    return +(f.def?.cost) || 0;
  };
  const isBig = (p, f) => !!(p.build > 0 || p.buildTime || f.def?.buildTime || f.def?.big || f.w * f.h >= 6 || f.height >= 3);
  // LOGIC: piece.build = remaining real construction seconds (ends with piece:built). Otherwise a visual timelapse.
  const buildDur = (p, f) => { if (+p.build > 0) return +p.build; const d = +(p.buildTime ?? p.dur); if (d > 0) return d > 600 ? d / 1000 : d; return Math.min(BUILD.scaffoldMax, Math.max(BUILD.scaffoldMin, 1000 + f.w * f.h * 110 + f.height * 330)) / 1000; };

  // ENGINE emits world:placed (footprint + height + CSS coords) and LOGIC may emit piece:placed (cost) for the
  // same piece → dedupe by uid; a later duplicate only contributes the cost if the first had none.
  const seen = new Map();
  function dedupe(list) {
    const now = performance.now(); const out = [];
    for (const p of list) {
      const k = p.uid ?? `${p.id}@${p.x},${p.y}`; const prev = seen.get(k);
      if (prev && now - prev.t < 1500) { if (!prev.cost && costOf(p, scene.footprint(p)) > 0 && Number.isFinite(+p.cost)) { prev.cost = +p.cost; spend(+p.cost, prev.pt); } continue; }
      const rec = { t: now, cost: Number.isFinite(+p.cost) ? +p.cost : 0, pt: null }; seen.set(k, rec); p.__rec = rec; out.push(p);
    }
    if (seen.size > 300) for (const [k, v] of seen) if (now - v.t > 1500) seen.delete(k);
    return out;
  }
  // ---------- placed (single or drag batch) ----------
  function placed(list0) {
    const list = dedupe(list0); if (!list.length) return;
    const n = list.length; const step = n > 1 ? Math.min(BUILD.ripple, BUILD.rippleMax / n) / 1000 : 0;
    let lastPt = null, totalCost = 0;
    list.forEach((p, i) => {
      const f = scene.footprint(p); const delay = i * step; const uid = p.uid ?? `${p.id}@${p.x},${p.y}`;
      if (isBig(p, f) && (n === 1 || p.build > 0)) {
        const total = +(f.def?.buildTime) || 0, dur = buildDur(p, f);
        B.scaffold(f, { height: f.height, dur, uid, label: f.def?.name || '', from: p.build > 0 && total > dur ? 1 - dur / total : 0 });
      } else {
        if (M.mode() === 'full') pieceFx.drop(uid, { delay, height: 14 + f.height * 6 });
        B.impact(f, { delay: delay + BUILD.dropFall / 1000, uid, height: f.height, small: n > 1 });
      }
      const top = view.w(f.x + f.w / 2, f.y + f.h / 2, f.z + f.height); lastPt = view.toScreen(top[0], top[1]); if (p.__rec) p.__rec.pt = lastPt;
      const c = costOf(p, f); totalCost += c;
      if (n <= 3 && c > 0) world.pop('−' + M.F(c) + ' €', top[0], top[1] - 6, { size: 14, color: '#ffe27a', world: true, dur: 1.0, rise: 26 });
      if (c > 0) spend(c, lastPt);
    });
    if (n > 3 && totalCost > 0 && lastPt) { const p = list[n - 1], f = scene.footprint(p); const top = view.w(f.x + f.w / 2, f.y + f.h / 2, f.z + f.height); world.pop(`${n}× · −${M.F(totalCost)} €`, top[0], top[1] - 8, { size: 15, color: '#ffe27a', world: true, dur: 1.3, rise: 30 }); }
    M.haptic(n > 1 ? [6, 30, 6] : 8, { light: true });
    scene.schedule();
  }

  // ---------- removed (bulldoze; single or drag batch) ----------
  const seenR = new Map();
  function removed(list0) {
    const now = performance.now(); const list = list0.filter((p) => { const k = p.uid ?? `${p.id}@${p.x},${p.y}`; if (now - (seenR.get(k) || -1e9) < 1500) return false; seenR.set(k, now); return true; });
    if (seenR.size > 300) for (const [k, t] of seenR) if (now - t > 1500) seenR.delete(k);
    if (!list.length) return;
    const n = list.length; const step = n > 1 ? Math.min(45, 700 / n) : 0; let sum = 0, last = null;
    list.forEach((p, i) => {
      const f = scene.footprint(p); pieceFx.cancel(p.uid);
      const sc = p.uid != null && B.scaffoldOf ? B.scaffoldOf(p.uid) : null; if (sc && sc.cancel) sc.cancel();   // undo / bulldoze while building
      const go = () => B.poof(f, { height: f.height });
      i && step ? setTimeout(go, i * step) : go();
      const r = +(p.refund ?? p.amount ?? p.value ?? 0) || 0; sum += r;
      const top = view.w(f.x + f.w / 2, f.y + f.h / 2, f.z + f.height * 0.6); last = top;
      if (r > 0 && n <= 3) world.pop('+' + M.F(r) + ' €', top[0], top[1], { size: 14, color: COLORS.green, shadow: '#0d4a1a', world: true });
    });
    if (sum > 0 && last) {
      if (n > 3) world.pop(`+${M.F(sum)} €`, last[0], last[1], { size: 15, color: COLORS.green, shadow: '#0d4a1a', world: true });
      const [sx, sy] = view.toScreen(last[0], last[1]); const [vx, vy] = M.toView(sx, sy); const [tx, ty] = M.counterPos(); ui.coins(vx, vy, Math.min(8, 2 + n), tx, ty);
    }
    M.haptic([14, 20, 10], { light: true });
    scene.schedule();
  }

  // ---------- invalid ----------
  let lastInvalid = 0, lastReason = '';
  function invalid(p) {
    const now = performance.now(); const text = reasonText(p.reason ?? p.code ?? p.message);
    // drag across blocked tiles fires repeatedly: full effect at most every 350 ms, tooltip only on reason change or 1.2 s
    if (now - lastInvalid < 350 && text === lastReason) return;
    const showTip = text !== lastReason || now - lastInvalid > 1200; lastInvalid = now; lastReason = text;
    let sx = null, sy = null;
    if (p.x != null && p.y != null) {
      const f = scene.footprint(p); B.invalid(f);
      const top = view.w(f.x + f.w / 2, f.y + f.h / 2, f.z + Math.max(1, f.height));
      [sx, sy] = M.toView(...view.toScreen(top[0], top[1]));
    } else pieceFx.shakeGhost(6, 0.36);
    // off-screen tile (e.g. far outside the view) → anchor above the active tool, else the stage centre
    const sr = dom.readRect(M.fxCanvas);
    if (sx != null && sr && (sx < sr.left + 8 || sx > sr.right - 8 || sy < sr.top + 60 || sy > sr.bottom - 40)) sx = null;
    // Off-screen tile: DESIGN's toast already says why → no floating tooltip, only the tool shake (unless clientX/Y given).
    if (sx == null && p.clientX != null) { sx = p.clientX; sy = p.clientY; }
    if (showTip && sx != null) dom.tooltip(text, sx, sy, { ms: BUILD.tooltip });
    // shake the active hotbar tool + red blink on the money counter for money reasons
    const tool = M.activeTool(p.id); if (tool) dom.nope(tool);
    if (/geld/i.test(text)) { const m = M.moneyEl(); dom.nope(m); }
    M.haptic([12, 40, 12]);
  }

  // ---------- land ----------
  function land(p) {
    // ENGINE world:land / LOGIC land:bought give plot coords {px,py} (plot = state.world.plot tiles, default 8)
    const P = +(M.game?.state?.world?.plot) || 8;
    const raw = Array.isArray(p.plots) ? p.plots : [p.plot && typeof p.plot === 'object' ? p.plot : p.area || p.rect || p];
    const plots = raw.map((q) => (q.px != null && q.x == null ? { x: q.px * P, y: q.py * P, w: P, h: P, cost: q.cost } : q));
    const lk = plots.map((q) => q.x + ',' + q.y).join('|'); if (lk === land.last && performance.now() - land.lastT < 1500) return; land.last = lk; land.lastT = performance.now();
    plots.forEach((q, i) => {
      const f = { x: +(q.x ?? q.x0 ?? 0), y: +(q.y ?? q.y0 ?? 0), w: +(q.w ?? q.width ?? (q.x1 != null ? q.x1 - q.x0 : 4)), h: +(q.h ?? q.height ?? (q.y1 != null ? q.y1 - q.y0 : 4)) };
      setTimeout(() => B.fenceSweep(f, { dur: BUILD.fenceSweep / 1000 }), i * 220);
      const c = view.w(f.x + f.w / 2, f.y + f.h / 2, 0.4);
      if (i === 0) world.pop('Neues Land!', c[0], c[1], { size: 18, color: '#ffffff', shadow: '#2e6b1f', world: true, dur: 1.6, rise: 34 });
      const cost = +(p.cost ?? q.cost ?? 0); if (cost > 0) spend(cost, view.toScreen(c[0], c[1]));
    });
    scene.schedule(); M.haptic([10, 30, 20], { light: true });
  }

  // ---------- construction with real (LOGIC) build times ----------
  function constructStart(p) { const f = scene.footprint(p); B.scaffold(f, { height: f.height, dur: buildDur(p, f), uid: p.uid, label: f.def?.name || '' }); }
  function constructDone(p) {
    const s = B.scaffoldOf(p.uid); if (s) { s.finish(); }
    else { const f = scene.footprint(p); B.impact(f, { height: f.height }); }
    if (M.mode() === 'full') pieceFx.bump(p.uid);
    const f = scene.footprint(p); const top = view.w(f.x + f.w / 2, f.y + f.h / 2, f.z + f.height);
    world.pop('Fertig! ' + (f.def?.name || ''), top[0], top[1] - 10, { size: 15, color: '#ffffff', shadow: '#2e6b1f', world: true, dur: 1.6 });
    M.haptic([10, 30, 20], { light: true }); scene.schedule();
  }
  // after load / reload: put scaffolds back on pieces still under construction
  function resumeBuilds() {
    for (const { p, f } of scene.get().building || []) { const total = +(f.def?.buildTime) || p.build; B.scaffold(f, { height: f.height, dur: p.build, uid: p.uid, label: f.def?.name || '', from: total > p.build ? 1 - p.build / total : 0 }); }
  }

  // ---------- undo: quick reverse swirl at the piece (the placed/removed event that follows does the rest) ----------
  function undo(p = {}) {
    const f = p && p.x != null ? scene.footprint(p) : null;
    const pt = f ? view.toScreen(...view.w(f.x + f.w / 2, f.y + f.h / 2, f.height)) : null;
    if (pt) world.sparkle(pt[0], pt[1], 10, COLORS.sky, { speed: 90 });
    const b = M.dom.$('[data-fx="undo"]'); if (b) dom.pulse(b, 1.12);
  }

  // ---------- move (Verschieben): small lift on pickup, squash + dust on drop. Free → never a cost coin ----------
  function pickup(p = {}) {
    if (p.sx != null) { const [vx, vy] = M.toView(p.sx, p.sy); if (M.mode() === 'full') ui.sparkle?.(vx, vy, 6, COLORS.white, { speed: 60 }); }
    M.haptic(6, { light: true });
  }
  const seenM = new Map();
  function moved(p = {}) {
    const now = performance.now(), k = `${p.uid}@${p.x},${p.y},${p.rot}`;
    if (now - (seenM.get(k) || -1e9) < 600) return; seenM.set(k, now);
    if (seenM.size > 200) for (const [kk, t] of seenM) if (now - t > 2000) seenM.delete(kk);
    const f = scene.footprint(p);
    pieceFx.cancel(p.uid);
    if (M.mode() === 'full') pieceFx.drop(p.uid, { height: 8 + Math.min(10, f.height * 2) });
    // dust only around the ground piece of a block; upper tiers just squash with it
    B.impact(f, { uid: p.uid, height: f.height, small: p.base === false || f.z > 0 });
    if (p.base !== false) M.haptic(8, { light: true });
    clearTimeout(moved.t); moved.t = setTimeout(() => scene.rebuild?.(), 250);
    scene.schedule();
  }
  function moveCancel(p = {}) {
    if (p.sx == null || M.mode() !== 'full') return;
    const [vx, vy] = M.toView(p.sx, p.sy); ui.sparkle?.(vx, vy, 8, COLORS.sky, { speed: 70 });
  }

  return {
    _resumeBuilds: resumeBuilds,
    'piece:pickup': pickup, 'piece:moved': moved, 'move:cancel': moveCancel,
    'piece:placed': placed, 'piece:removed': removed, 'place:invalid': invalid, 'land:bought': land,
    'world:placed': placed, 'world:removed': removed, 'world:land': land, 'world:undo': undo,
    'piece:selected'(p = {}) { if (p.uid == null || p.x == null) return; const f = scene.footprint(p); B.select(f); },
    'tool:changed'(p = {}) { const el = M.activeTool(p.tool); if (el && !dom.isOn(el)) dom.toolSelected(el); },
    'construct:start': constructStart, 'construct:done': constructDone, 'piece:built': constructDone, 'undo': undo, 'action:undo': undo,
  };
}
