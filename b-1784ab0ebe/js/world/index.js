// World (ENGINE): grid occupancy + placement + tools/ghost/drag + undo + path graph + fan agents + camera/input.
// createWorld({logic}) → world; createGame({logic, world}) calls world.attach(game). See js/world/API.md.
import { createGrid } from './grid.js';
import { createPaths } from './paths.js';
import { createAgents } from './agents.js';
import { createCamera } from './camera.js';
import { installInput } from './input.js';
import { createView } from './view.js';
import { kindOf } from './kinds.js';
import { snapPlace, cornerPlan, upperCornerPlan } from './snap.js';
import { iso, footprintFor } from '../render/core/iso.js';

export { kindOf };

const MAX_DRAG = 120;   // max pieces per drag line
const BD_MAX_SPAN = 48;  // bulldoze rectangle: max tiles per side
const BD_MAX_ROOTS = 400;
const BD_CONFIRM = 10;   // touch: more than this many pieces → explicit "Abreißen (n)" confirm
const BD_FX_MAX = 80;    // poof FX events per batch (MOTION staggers + caps further)

export function agentCapDefault() {
  try {
    const coarse = matchMedia('(pointer: coarse)').matches;
    const small = Math.min(screen.width, screen.height) < 600 || innerWidth < 700;
    return coarse || small ? 400 : 1500;
  } catch { return 600; }
}

export function catalogMap(logic) {
  const c = logic && (logic.CATALOG || (logic.CONTENT && logic.CONTENT.CATALOG));
  const m = new Map();
  if (Array.isArray(c)) for (const d of c) { if (d && d.id) m.set(d.id, d); }
  else if (c && typeof c === 'object') for (const k of Object.keys(c)) { const d = c[k]; if (d) { if (!d.id) d.id = k; m.set(d.id, d); } }
  return m;
}

export function createWorld({ logic, cap } = {}) {
  let game = null, bus = null;
  let catalog = catalogMap(logic);
  const defOf = (id) => catalog.get(id) || null;
  const grid = createGrid(defOf);
  const chainDepth = () => { const L = logic || {}; return L.CHAIN_DEPTH ?? (L.CONFIG && L.CONFIG.CHAIN_DEPTH) ?? (L.CONTENT && L.CONTENT.config && L.CONTENT.config.chainDepth) ?? 3; };
  const paths = createPaths(grid, { chainDepth });
  const camera = createCamera();
  const getState = () => (game ? game.state : null);
  let agents = null;
  let tool = null, toolRot = 0, selected = null;
  let rotManual = false;              // R / Drehen pressed for this tool → no auto-facing towards the pitch (snap.js)
  const toolSizeOf = new Map();       // stand family → chosen module length (place-bar size chips, [ / ] keys)
  let ghost = null;                  // {id, tool, cells:[{x,y,z,w,h,ok,reason}], ok, reason, rot}
  let drag = null;                   // {sx,sy, x0,y0, x1,y1, pointer}
  let undoRec = null;
  let collect = null;
  let batching = false;              // bulldozeMany: one sync at the end instead of one per removed piece
  let bdFilter = null;               // bulldoze filter chosen in the place bar: 'paths' | 'all' | null (auto: first piece hit)
  let bdKey = '';
  let crowdLock = false;             // debug/perf: a forced crowd ignores LOGIC's matchday events                // recs added during a placement (sync may run from the 'action' listener)
  let lastGhostEmit = 0;
  const listeners = new Set();       // internal change listeners (renderer)
  const notify = (what) => { for (const f of listeners) { try { f(what); } catch (e) { console.warn('[world] listener', e); } } };
  const emit = (n, p) => bus && bus.emit(n, p);

  // ---------------------------------------------------------------- sync
  function sync(reason) {
    if (batching) return null;
    const s = getState(); if (!s) return null;
    if (!s.world) return null;
    const res = grid.sync(s.world);
    if (collect) collect.push(...res.added);
    camera.setLot(grid.W, grid.H);
    if (res.added.length || res.removed.length || res.resized || res.landChanged) {
      notify({ type: 'edit', ...res, reason });
      emit('world:changed', { reason, added: res.added.length, removed: res.removed.length, land: res.landChanged });
      if (selected && !grid.pieces.has(selected)) select(null);
      // a held move whose pieces changed underneath (undo, import, construction done): refresh or drop it
      if (mv) { if (mv.all.some((u) => !grid.pieces.has(u))) moveCancel(); else { mv.recs = mv.all.map((u) => grid.pieces.get(u)); moveGhost(); } }
    }
    return res;
  }

  // ---------------------------------------------------------------- placement
  function check(id, x, y, rot) {
    const def = defOf(id);
    if (!def) return { ok: false, reason: 'Unbekanntes Bauteil' };
    const g = grid.check(def, x, y, rot);
    if (!g.ok) return g;
    const rules = logic && logic.rules;
    if (rules && typeof rules.canPlace === 'function') {
      try {
        const r = rules.canPlace(getState(), id, x, y, rot, api);
        if (r && r.ok === false) return { ...g, ok: false, reason: r.reason || 'Nicht möglich' };
        if (r === false) return { ...g, ok: false, reason: 'Nicht möglich' };
      } catch (e) { console.warn('[world] canPlace', e); }
    }
    return g;
  }

  function placeCost(id, x, y, rot, ahead) {
    const rules = logic && logic.rules;
    try { if (rules && typeof rules.placeCost === 'function') return rules.placeCost(getState(), id, x, y, rot, api, ahead); } catch {}
    const d = defOf(id); return d ? d.cost || 0 : 0;
  }
  // total of a multi-cell run as placeMany charges it: every placed cell escalates the next one's price
  function runCost(cells) { const ahead = []; let t = 0; for (const c of cells) { t += placeCost(c.id, c.x, c.y, c.rot, ahead) || 0; ahead.push(c.id); } return t; }

  function snapshot() {
    const s = getState();
    return { pieces: JSON.stringify(s.world.pieces || []), money: s.money, uid: s.world.uid, nextUid: s.world.nextUid };
  }

  const hasLogicUndo = () => !!(logic && logic.actions && typeof logic.actions.undo === 'function');
  const logicCanUndo = () => { try { const f = logic.select && logic.select.canUndo; return typeof f === 'function' ? !!f(getState()) : null; } catch { return null; } };

  /** Place one or more pieces (one undo step). cells: [{x,y}]. LOGIC actions are positional:
   *  place(id, x, y, rot) · placeMany(id, [[x,y],…], rot). Geometry is pre-checked here; LOGIC re-checks its rules. */
  function placeMany(id, cells, rot) {
    const s = getState(); if (!s) return { ok: false };
    const snap = hasLogicUndo() ? null : snapshot();
    const okCells = [], fails = [];
    for (const c of cells) { const chk = check(c.id || id, c.x, c.y, c.rot ?? rot); if (chk.ok) okCells.push(c); else fails.push(chk.reason); }
    const mixed = okCells.some((c) => (c.id && c.id !== (okCells[0].id || id)) || (c.rot != null && c.rot !== rot));
    if (!okCells.length) {
      const c = cells[0] || {};
      emit('place:invalid', { id, reason: fails[0] || 'Hier nicht möglich', x: c.x, y: c.y, ...cssOf((c.x ?? 0) + 0.5, (c.y ?? 0) + 0.5) });
      return { ok: false, placed: 0, reason: fails[0] };
    }
    collect = [];
    let res;
    if (okCells.length > 1 && logic.actions && typeof logic.actions.placeMany === 'function') res = game.dispatch('placeMany', okCells[0].id || id, okCells.map((c) => (mixed ? [c.x, c.y, c.id || id, c.rot ?? rot] : [c.x, c.y])), rot);
    else {
      res = null;
      for (const c of okCells) {
        const r = game.dispatch('place', c.id || id, c.x, c.y, c.rot ?? rot);
        if (!res || r.ok) res = r;
        if (r && r.ok === false && /geld|money|teuer|leisten|fehlen/i.test(r.reason || '')) break;
      }
    }
    sync('place');
    const added = collect; collect = null;
    for (const r of added) emitPlaced(r);
    if (added.length) { undoRec = { type: 'place', uids: added.map((r) => r.uid), snap }; emit('undo:changed', { can: true }); }
    return { ok: added.length > 0, placed: added.length, reason: added.length ? null : (res && res.reason) || 'Nicht möglich' };
  }
  function emitPlaced(r) {
    // LOGIC emits piece:placed (tile coords); this adds CSS px + size for MOTION / UI anchors
    emit('world:placed', { uid: r.uid, id: r.id, x: r.x, y: r.y, z: r.z, w: r.w, h: r.h, height: r.height, building: r.building, ...cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height) });
  }

  /** Bulldoze a piece (LOGIC's remove(uid) also removes everything stacked on top). */
  function bulldoze(uid) {
    const r = grid.pieces.get(uid); if (!r) return { ok: false, reason: 'Nichts zum Abreißen' };
    if (!r.kind.removable) { const reason = 'Kann nicht abgerissen werden'; emit('place:invalid', { reason, x: r.x, y: r.y, ...cssOf(r.x + 0.5, r.y + 0.5) }); return { ok: false, reason }; }
    const snap = hasLogicUndo() ? null : snapshot();
    const info = { uid, id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, ...cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height / 2) };
    const res = game.dispatch('remove', uid);
    sync('remove');
    if (res && res.ok === false) return res;
    undoRec = { type: 'remove', snap }; emit('undo:changed', { can: true });
    emit('world:removed', { ...info, refund: res && res.refund });
    return { ok: true, refund: res && res.refund };
  }

  /** Bulldoze many pieces as ONE undo step (drag/area demolition). Each root goes through LOGIC's remove(uid), so
   *  stacked pieces follow LOGIC's rules; ENGINE keeps the undo record (LOGIC's undo only knows the last remove). */
  function bulldozeMany(uids) {
    const s = getState(); if (!s) return { ok: false };
    const list = uids.map((u) => grid.pieces.get(u)).filter((r) => r && r.kind.removable);
    if (!list.length) return { ok: false, reason: 'Nichts zum Abreißen' };
    if (list.length === 1) return bulldoze(list[0].uid);
    const before = new Map(s.world.pieces.map((p) => [p.uid, p]));
    const live = new Set(before.keys());
    const infos = [];
    let refund = 0, n = 0;
    batching = true;
    try {
      // LOGIC's removeMany: one action for the whole selection (night_ux: 26 separate 'remove' dispatches each paid a full
      // layout analysis + goal check + action/state events); same per-root refunds, stacks go with their base
      if (logic && logic.actions && typeof logic.actions.removeMany === 'function') {
        const res = game.dispatch('removeMany', list.map((r) => r.uid));
        const per = new Map(((res && res.per) || []).map((q) => [q.uid, Math.max(0, +q.refund || 0)]));
        for (const r of list) if (per.has(r.uid)) { const got = per.get(r.uid); refund += got; n++; infos.push({ uid: r.uid, id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, refund: got, ...cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height / 2) }); }
        live.clear(); for (const p of s.world.pieces) live.add(p.uid);
      } else for (const r of list) {
        if (!live.has(r.uid)) continue;                       // already gone with a stack below it
        const info = { uid: r.uid, id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, ...cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height / 2) };
        const res = game.dispatch('remove', r.uid);
        if (res && res.ok === false) continue;
        const got = Math.max(0, +(res && res.refund) || 0);
        refund += got; n++;
        info.refund = got; infos.push(info);
        live.clear(); for (const p of s.world.pieces) live.add(p.uid);
      }
    } finally { batching = false; }
    const removed = [];
    for (const [uid, p] of before) if (!live.has(uid)) removed.push(JSON.parse(JSON.stringify(p)));
    sync('remove');
    if (!n) return { ok: false, reason: 'Nichts zum Abreißen' };
    s.undo = null;                                           // LOGIC would only undo the last piece of the batch
    undoRec = { type: 'removeMany', pieces: removed, refund, rev: s.world.rev };
    emit('undo:changed', { can: true });
    infos.slice(0, BD_FX_MAX).forEach((i) => emit('world:removed', i));
    const c = infos[infos.length - 1];
    emit('world:removedMany', { count: removed.length, roots: n, refund, sx: c.sx, sy: c.sy });
    return { ok: true, refund, count: removed.length };
  }
  function undoRemoveMany(u) {
    const s = getState();
    if (s.world.rev !== u.rev) return { ok: false, reason: 'Geht nicht mehr rückgängig' };
    if ((s.money || 0) + 1e-9 < u.refund) return { ok: false, reason: 'Zu wenig Geld zum Rückgängigmachen' };
    undoRec = null;
    s.money -= u.refund;
    for (const p of u.pieces) s.world.pieces.push({ ...p });
    s.world.rev = (s.world.rev || 0) + 1;
    s.undo = null;
    for (const p of u.pieces.slice(0, BD_FX_MAX)) emit('piece:placed', { uid: p.uid, id: p.id, x: p.x, y: p.y, rot: p.rot, z: p.z, cost: 0, restored: true });
    game.bus.emit('state:changed', { reason: 'undo' });
    sync('undo');
    emit('world:undo', { kind: 'removeMany', count: u.pieces.length });
    emit('undo:changed', { can: false });
    return { ok: true, cost: u.refund, count: u.pieces.length };
  }
  const removeManyUndoable = () => { const s = getState(); return !!(undoRec && undoRec.type === 'removeMany' && s && s.world.rev === undoRec.rev && (s.money || 0) + 1e-9 >= undoRec.refund); };

  // ---------------------------------------------------------------- Ausbauen (in-place stand upgrades, LOGIC upgrade.js)
  const upRules = () => (logic && logic.rules && typeof logic.rules.upgradePlan === 'function' ? logic.rules : null);
  /** uids of the stands an upgrade of `uid` covers: 'one' | 'side' | 'ring' */
  function upgradeScope(uid, scope = 'one') { const R = upRules(), s = getState(); if (!R || !s || uid == null) return []; try { return R.upgradeScope(s, uid, scope) || []; } catch (e) { console.warn('[world] upgradeScope', e); return []; } }
  function upgradePlan(uids, opts = {}) { const R = upRules(), s = getState(); if (!R || !s) return { ok: false, reason: 'Ausbauen gibt es noch nicht' }; return R.upgradePlan(s, Array.isArray(uids) ? uids : [uids], opts); }
  /** Upgrade stands in place (one undo step, LOGIC's undo). opts.push moves what's behind outward. */
  function upgrade(uids, opts = {}) {
    const s = getState(); if (!s || !logic.actions || typeof logic.actions.upgrade !== 'function') return { ok: false, reason: 'Ausbauen gibt es noch nicht' };
    uids = (Array.isArray(uids) ? uids : [uids]).filter((u) => u != null);
    if (!uids.length) return { ok: false, reason: 'Wähle zuerst eine Tribüne' };
    if (mv) moveCancel();
    const t0 = performance.now();
    collect = [];
    const res = game.dispatch('upgrade', uids, { push: !!opts.push, step: !!opts.step, to: opts.to });
    const t1 = performance.now();
    sync('upgrade');
    const added = collect; collect = null;
    const t2 = performance.now();
    if (!res || res.ok === false) {
      const r0 = grid.pieces.get(uids[0]);
      emit('place:invalid', { reason: (res && res.reason) || 'Geht nicht', ...(r0 ? cssOf(r0.x + r0.w / 2, r0.y + r0.h / 2, r0.z + r0.height) : {}) });
      return res || { ok: false };
    }
    const fresh = new Set(res.added || []);
    let cx = 0, cy = 0, n = 0, top = 0;
    for (const r of added) if (fresh.has(r.uid)) { emitPlaced(r); cx += r.x + r.w / 2; cy += r.y + r.h / 2; top = Math.max(top, r.z + r.height); n++; }
    if (agents && typeof agents.moved === 'function') { try { agents.moved(added.map((r) => r.uid)); } catch {} }
    undoRec = null;
    if (selected != null && !grid.pieces.has(selected)) { const nb = added.find((r) => fresh.has(r.uid) && r.z === 0); select(nb ? nb.uid : null); }
    emit('undo:changed', { can: true });
    emit('world:upgraded', { count: res.steps.length, net: res.net, seats: res.seatsRaw, to: res.toName, pushed: (res.pushed || []).length, ms: { logic: +(t1 - t0).toFixed(1), sync: +(t2 - t1).toFixed(1) }, ...(n ? cssOf(cx / n, cy / n, top) : {}) });
    res.ms = { logic: +(t1 - t0).toFixed(1), sync: +(t2 - t1).toFixed(1) };
    return res;
  }
  /** U key without a UI: the selected stand (or the carried block) → 'one' | 'side' | 'ring' */
  function upgradeSelected(scope = 'one', opts = {}) {
    let uids = [];
    if (mv) uids = mv.roots.slice();
    else if (selected != null) uids = upgradeScope(selected, scope);
    if (!uids.length) return { ok: false, reason: 'Markiere zuerst eine Tribüne' };
    return upgrade(uids, opts);
  }

  function buyLand(px, py) {
    const res = game.dispatch('buyLand', px, py);
    sync('land');
    const x = px * grid.plot + grid.plot / 2, y = py * grid.plot + grid.plot / 2;
    if (res && res.ok === false) { if (!/teuer/i.test(res.reason || '')) emit('place:invalid', { reason: res.reason || 'Nicht möglich', x, y, ...cssOf(x, y) }); }
    else emit('world:land', { px, py, ...cssOf(x, y) });
    return res;
  }

  function undo() {
    const s = getState();
    if (undoRec && undoRec.type === 'removeMany') {
      const res = undoRemoveMany(undoRec);
      if (res.ok === false) emit('place:invalid', { reason: res.reason });
      return res;
    }
    if (hasLogicUndo()) {
      if (mv) moveCancel();
      const res = game.dispatch('undo');
      sync('undo'); undoRec = null;
      if (res && res.ok === false) { emit('place:invalid', { reason: res.reason || 'Nichts rückgängig zu machen' }); return res; }
      if (res && res.type === 'move' && Array.isArray(res.from)) {
        const uids = res.from.map((q) => q.uid), fans = agents ? agents.moved(uids) : 0;
        emitMoved(uids, new Map(res.from.map((q) => [q.uid, q])), { undo: true, fans });
      }
      emit('world:undo', { kind: res && res.type }); emit('undo:changed', { can: false });
      return { ok: true, ...res };
    }
    if (!undoRec || !undoRec.snap) return { ok: false, reason: 'Nichts rückgängig zu machen' };
    const u = undoRec; undoRec = null;
    if (mv) moveCancel();
    // generic: restore pieces + money from the pre-action snapshot
    s.world.pieces = JSON.parse(u.snap.pieces);
    s.money = u.snap.money;
    s.world.rev = (s.world.rev || 0) + 1;
    game.bus.emit('state:changed', { reason: 'undo' });
    sync('undo');
    if (u.type === 'move' && agents && u.uids) agents.moved(u.uids);
    emit('world:undo', { kind: u.type });
    emit('undo:changed', { can: false });
    return { ok: true };
  }

  // ---------------------------------------------------------------- tools, ghost, drag
  function setTool(t, rot) {
    if (t && t !== 'bulldoze' && t !== 'land' && t !== 'move' && !defOf(t)) { console.warn('[world] unknown tool', t); t = null; }
    { const vd = t && defOf(t); if (vd && vd.variantOf && defOf(vd.variantOf)) { toolSizeOf.set(vd.variantOf, vd.module || vd.footprint[0]); t = vd.variantOf; } }
    if (t !== tool) { bdFilter = null; bdHoverPick = null; }
    if (mv && t !== 'move') moveCancel();
    if (t !== tool) rotManual = false;
    tool = t || null; if (rot != null) toolRot = rot & 3;
    const d = tool && defOf(tool);
    if (d && d.rotatable === false) toolRot = 0;
    drag = null; ghost = null; flash = null; notify({ type: 'ghost' });
    if (tool) select(null);
    emit('tool:changed', { tool, rot: toolRot });
    bdEmit(true);
    if (d && typeof document !== 'undefined') focusBuild(); else cancelCameraAnim();
  }
  function rotateTool() {
    if (tool === 'move') { if (moveRotate()) emit('tool:changed', { tool, rot: mv ? mv.k : 0 }); return; }
    const d = tool && defOf(tool);
    if (d && d.rotatable === false) return;
    // turn from what the ghost shows (it may be auto-facing the pitch); from now on the player's rotation wins
    toolRot = ((ghost && ghost.tool === tool && ghost.rot != null ? ghost.rot : toolRot) + 1) & 3;
    rotManual = true;
    if (ghost && ghost.anchor) buildGhost(ghost.anchor[0], ghost.anchor[1], drag ? [drag.x1, drag.y1] : null);
    emit('tool:changed', { tool, rot: toolRot });
  }
  // ---- stand sizes: one tool per family, the player picks the module length (largest first in def.variants)
  /** [{n, id, def}] of the current tool's family, largest first (null if it has no short modules). */
  function sizesOf(id) {
    const d = id && defOf(id); if (!d || !d.variants || !d.variants.length) return null;
    return [d, ...d.variants.map(defOf).filter(Boolean)].map((q) => ({ n: q.module || q.footprint[0], id: q.id, def: q }));
  }
  /** The piece id the tool currently places before any auto-fit (the chosen size of a stand family). */
  function toolId() {
    const zs = sizesOf(tool); if (!zs) return tool;
    const n = toolSizeOf.get(tool); return (zs.find((z) => z.n === n) || zs[0]).id;
  }
  function setToolSize(n) {
    const zs = sizesOf(tool); if (!zs) return false;
    const z = zs.find((q) => q.n === +n || q.id === n); if (!z) return false;
    if (toolSizeOf.get(tool) === z.n || (!toolSizeOf.has(tool) && z === zs[0])) { toolSizeOf.set(tool, z.n); return true; }
    toolSizeOf.set(tool, z.n);
    if (ghost && ghost.anchor) buildGhost(ghost.anchor[0], ghost.anchor[1], drag && drag.line ? [drag.x1, drag.y1] : null); else notify({ type: 'ghost' });
    emit('tool:changed', { tool, rot: toolRot, size: z.n, id: z.id });
    return true;
  }
  /** dir +1 = next larger, -1 = next smaller (wraps). */
  function cycleToolSize(dir = 1) {
    const zs = sizesOf(tool); if (!zs) return false;
    const cur = defOf(toolId()), i = zs.findIndex((z) => z.def === cur), L = zs.length;
    return setToolSize(zs[((i - (dir > 0 ? 1 : -1)) % L + L) % L].n);
  }
  function select(uid) {
    selected = uid && grid.pieces.has(uid) ? uid : null;
    const r = selected ? grid.pieces.get(selected) : null;
    notify({ type: 'select' });
    emit('piece:selected', r ? { uid: r.uid, id: r.id, piece: r.src, def: r.def, x: r.x, y: r.y, reachable: isReachable(r.uid), fill: agents ? agents.fill(r.uid) : 0, ...cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height) } : { uid: null });
  }

  /** Tile under a css point (for building: ground plane; for stackables the top of the stack under the cursor). */
  function tileAt(px, py) {
    const [x, y] = camera.cssToTile(px, py, 0);
    return [Math.floor(x), Math.floor(y)];
  }
  function tileAtZ(px, py, z = 0) { const [x, y] = camera.cssToTile(px, py, z); return [Math.floor(x), Math.floor(y)]; }
  /** Topmost piece under a css point (checks a few height planes). */
  // highest piece top in the grid (cached per version): the 250k tiers stack up to z 30, the old fixed scan started at z 8
  // so Wolkenrang/Stratorang & co. could not be hovered, selected, moved or bulldozed by click (night_ux)
  let topZc = 8, topZv = -1;
  function scanTop() {
    if (topZv !== grid.version) { topZv = grid.version; let m = 0; for (const r of grid.pieces.values()) if (!r.kind.overPitch) m = Math.max(m, r.z + Math.max(r.height, 0.05)); topZc = Math.max(8, Math.ceil(m * 2) / 2); }
    return topZc;
  }
  function pickPiece(px, py) {
    let best = null, bestKey = -Infinity;
    for (let z = scanTop(); z >= 0; z -= 0.5) {
      const [fx, fy] = camera.cssToTile(px, py, z);
      const tx = Math.floor(fx), ty = Math.floor(fy);
      for (const r of grid.occupants(tx, ty)) {
        const top = r.z + Math.max(r.height, 0.05);
        if (z >= r.z - 1e-6 && z <= top + 1e-6) { const [vx, vy] = iso.toView(fx, fy); const key = vx + vy + z * 2; if (key > bestKey) { bestKey = key; best = r; } }
      }
      if (best && z < best.z) break;
    }
    // Over-pitch pieces (Dach z 14, Halo z 12, Kuppel z 18, Rasen z 0) occupy no tiles and sit above the scanned planes:
    // test their own slab (top → bottom). The highest one hit wins over anything lower (it's drawn on top of it).
    let op = null, opTop = -Infinity;
    for (const r0 of overPitchRecs()) {
      const r = grid.pieces.get(r0.uid); if (!r) continue;
      // the 3D art may draw a piece higher than its logic z (the Wetterkuppel on a ring-4/5 crown): pick where it's drawn
      const lift = api.render3d && api.render3d.pickLift ? +api.render3d.pickLift(r) || 0 : 0;
      const h = Math.max(r.height, 0.05), top = r.z + lift + h;
      if (top <= opTop) continue;
      for (let i = 0; i <= 4; i++) {
        const [fx, fy] = camera.cssToTile(px, py, top - (h * i) / 4);
        if (fx >= r.x && fx < r.x + r.w && fy >= r.y && fy < r.y + r.h) { op = r; opTop = top; break; }
      }
    }
    if (op && (!best || opTop > best.z + Math.max(best.height, 0.05) + 1e-6)) return op;
    return best;
  }
  let opCache = null, opVer = -1;
  function overPitchRecs() {
    if (opVer !== grid.version || !opCache) { opVer = grid.version; opCache = []; for (const r of grid.pieces.values()) if (r.kind.overPitch) opCache.push(r); }
    return opCache;
  }

  function lineCells(def, x0, y0, x1, y1, rot) {
    const [w, h] = footprintFor(def, rot);
    const k = kindOf(def);
    const cells = [];
    const dx = x1 - x0, dy = y1 - y0;
    if (k.walkable && !k.spawn && w === 1 && h === 1) {
      // paths: L-shape, along the dominant axis first
      const sx = Math.sign(dx), sy = Math.sign(dy);
      if (Math.abs(dx) >= Math.abs(dy)) { for (let i = 0; i <= Math.abs(dx); i++) cells.push({ x: x0 + i * sx, y: y0 }); for (let j = 1; j <= Math.abs(dy); j++) cells.push({ x: x1, y: y0 + j * sy }); }
      else { for (let j = 0; j <= Math.abs(dy); j++) cells.push({ x: x0, y: y0 + j * sy }); for (let i = 1; i <= Math.abs(dx); i++) cells.push({ x: x0 + i * sx, y: y1 }); }
    } else if (def.drag === false || w * h > 9) {
      cells.push({ x: x1, y: y1 });
    } else {
      // rows: straight line along the dominant axis, stepping by the footprint
      if (Math.abs(dx) >= Math.abs(dy)) { const n = Math.floor(Math.abs(dx) / w), s = Math.sign(dx) || 1; for (let i = 0; i <= n; i++) cells.push({ x: x0 + i * w * s, y: y0 }); }
      else { const n = Math.floor(Math.abs(dy) / h), s = Math.sign(dy) || 1; for (let j = 0; j <= n; j++) cells.push({ x: x0, y: y0 + j * h * s }); }
    }
    return cells.slice(0, MAX_DRAG);
  }

  /** Snap `def` at the tap tile; if the block itself can't go there for geometric reasons (a neighbour or the pitch is
   *  in the way, the gap is too short), use the longest of its short modules (def.variants, largest first) that fits. */
  /** Full rules for snap.js (stands slide towards the pitch only while the spot stays valid; money doesn't count). */
  const validSpot = (d, x, y, rot) => { const r = check(d.id, x, y, rot); return r.ok || /teuer|Geld/.test(r.reason || ''); };
  function fitModule(def0, tx, ty) {
    const id = toolId(), def = defOf(id) || def0, base = defOf(tool) || def0;
    const sn = snapPlace(grid, def, tx, ty, toolRot, { manual: rotManual, valid: validSpot });
    const res = { id, def, sn, hint: null };
    if (!base.variants || !base.variants.length || grid.check(def, sn.x, sn.y, sn.rot).ok) return res;
    const n0 = def.module || def.footprint[0];
    for (const vid of base.variants) {
      const vd = defOf(vid); if (!vd || (vd.module || vd.footprint[0]) >= n0) continue;
      const s2 = snapPlace(grid, vd, tx, ty, toolRot, { manual: rotManual, valid: validSpot });
      if (!grid.check(vd, s2.x, s2.y, s2.rot).ok) continue;
      const r = check(vid, s2.x, s2.y, s2.rot);
      if (r.ok || /teuer|Geld/.test(r.reason || '')) return { id: vid, def: vd, sn: s2, fit: vd.module || vd.footprint[0], hint: `Passt nicht – ${vd.module || vd.footprint[0]}er-Block passt hier` };
    }
    return res;
  }
  /** Drag along a row with a stand family: blocks of the chosen size from the start towards the pointer, the rest of
   *  the run (and slots a full block doesn't fit) filled with the largest shorter module that fits. → [{x,y,id}] */
  function moduleRun(sn, endT, rot) {
    const zs = sizesOf(tool), cur = defOf(toolId());
    const n0 = cur.module || cur.footprint[0], cand = zs.filter((z) => z.n <= n0);
    const along = (rot & 1) === 0 ? 'x' : 'y';                    // footprint [len, depth]; rot 1/3 swap it
    const a0 = along === 'x' ? sn.x : sn.y, e = along === 'x' ? endT[0] : endT[1];
    const dir = e >= a0 ? 1 : -1;
    const lo = dir > 0 ? a0 : Math.min(e, a0 + n0 - 1), hi = dir > 0 ? Math.max(e, a0 + n0 - 1) : a0 + n0 - 1;
    const at = (a, n) => (along === 'x' ? { x: a, y: sn.y } : { x: sn.x, y: a });
    const fits = (id, c) => { const r = check(id, c.x, c.y, rot); return r.ok || /teuer|Geld/.test(r.reason || ''); };
    const out = [];
    let p = dir > 0 ? lo : hi, guard = 0;
    while ((dir > 0 ? p <= hi : p >= lo) && out.length < MAX_DRAG && guard++ < 400) {
      const room = dir > 0 ? hi - p + 1 : p - lo + 1;
      let hit = null;
      for (const z of cand) {
        if (z.n > room) continue;
        const c = at(dir > 0 ? p : p - z.n + 1);
        if (fits(z.id, c)) { hit = { ...c, id: z.id, n: z.n }; break; }
      }
      if (hit) { out.push(hit); p += dir * hit.n; }
      else { if (!out.length) out.push({ ...at(dir > 0 ? p : p - n0 + 1), id: cur.id, n: n0 }); p += dir; }   // keep one red ghost
    }
    return out;
  }
  /** Corner hole between two flush stands under the pointer → one-tap fill plan (snap.js cornerPlan), else null.
   *  Straight-stand tools need stands on both sides (it's a gap), corner tools one. Upper tiers: on top of a corner piece
   *  the next tier's corner once the stands beside it reached that tier (snap.js upperCornerPlan). */
  function planCorner(def, tx, ty) {
    if (!def || !(def.seats > 0) || def.cat !== 'tribuenen' || rotManual) return null;
    const s = getState(), un = (id) => { try { const f = logic && logic.rules && logic.rules.isUnlocked; return !f || f(s, id); } catch { return true; } };
    const corners = [...catalog.values()].filter((d) => d.corner && !d.hidden && !!d.stack === !!def.stack && un(d.id));
    if (def.stack) return upperCornerPlan(grid, defOf, tx, ty, { corners, prefer: def.corner ? def.id : ((def.tags || []).find((t) => /^tier\d$/.test(t)) || null), need: def.corner ? 1 : 2 });
    return cornerPlan(grid, defOf, tx, ty, { corners, prefer: def.corner ? def.id : null, need: def.corner ? 1 : 2 });
  }
  // ---- gaps between stands along the pitch sides + open corners (hint "Lücke: 2 Felder – 2er-Block passt", 1-tap fill)
  const SIDE_ROT = { N: 0, E: 1, S: 2, W: 3 };
  let gapCache = null;
  /** Fill `len` tiles of the flush row on `side` from `start` with modules of `def`'s family (largest that fits). */
  function fillRun(def, side, start, len) {
    const p = grid.pitch, base = defOf(def.variantOf || def.id) || def;
    const zs = [base, ...(base.variants || []).map(defOf).filter(Boolean)].sort((a, b) => (b.module || b.footprint[0]) - (a.module || a.footprint[0]));
    const d = base.footprint[1], rot = SIDE_ROT[side], ns = side === 'N' || side === 'S';
    const fixed = side === 'N' ? p.y - d : side === 'S' ? p.y + p.h : side === 'W' ? p.x - d : p.x + p.w;
    const cells = []; let a = 0;
    while (a < len) {
      let hit = null;
      for (const z of zs) {
        const n = z.module || z.footprint[0]; if (n > len - a) continue;
        const c = ns ? { x: start + a, y: fixed } : { x: fixed, y: start + a };
        if (validSpot(z, c.x, c.y, rot)) { hit = { id: z.id, ...c, rot, n }; break; }
      }
      if (hit) { cells.push(hit); a += hit.n; } else a++;
    }
    return cells;
  }
  const lenLabel = (cells) => (cells.length === 1 ? `${cells[0].n}er-Block` : cells.map((c) => `${c.n}er`).join(' + '));
  /** [{side|corner, x, y, len, cells:[{id,x,y,rot}], ok, cost, label}] – gaps between flush stands on each pitch side and
   *  open corner holes between two flush stands. Cached per grid version. */
  function standGaps() {
    const p = grid.pitch; if (!p) return [];
    const key = grid.version + ':' + grid.pieces.size + ':' + ((getState() || {}).tier | 0);
    if (gapCache && gapCache.key === key) return gapCache.list;
    const list = [];
    for (const side of ['N', 'E', 'S', 'W']) {
      const ns = side === 'N' || side === 'S', row = ns ? (side === 'N' ? p.y - 1 : p.y + p.h) : (side === 'W' ? p.x - 1 : p.x + p.w);
      const lo = (ns ? p.x : p.y) - 6, hi = (ns ? p.x + p.w : p.y + p.h) + 6, recs = [], seen = new Set();
      for (let i = lo; i < hi; i++) for (const q of grid.occupants(ns ? i : row, ns ? row : i) || []) {
        if (seen.has(q.uid) || q.z !== 0 || !(q.kind.seats > 0)) continue; seen.add(q.uid);
        if (side === 'N' ? q.y + q.h === p.y : side === 'S' ? q.y === p.y + p.h : side === 'W' ? q.x + q.w === p.x : q.x === p.x + p.w) recs.push(q);
      }
      recs.sort((a, b) => (ns ? a.x - b.x : a.y - b.y));
      if (!recs.length) continue;
      // between neighbours, plus from the pitch corner to the first / from the last to the other corner (the side is
      // being built: an open end along the pitch is a gap too)
      const P0 = ns ? p.x : p.y, P1 = ns ? p.x + p.w : p.y + p.h, s0 = (r) => (ns ? r.x : r.y), e0 = (r) => (ns ? r.x + r.w : r.y + r.h);
      const spans = [];
      if (s0(recs[0]) > P0) spans.push([P0, s0(recs[0]), null, recs[0]]);
      for (let i = 1; i < recs.length; i++) spans.push([e0(recs[i - 1]), s0(recs[i]), recs[i - 1], recs[i]]);
      if (e0(recs[recs.length - 1]) < P1) spans.push([e0(recs[recs.length - 1]), P1, recs[recs.length - 1], null]);
      for (const [from, to, a, b] of spans) {
        const len = to - from;
        if (len < 1) continue;
        const src = [a, b].find((r) => r && !r.def.corner && (defOf(r.def.variantOf || r.id) || {}).variants);
        const cells = src ? fillRun(src.def, side, from, len) : [];
        const filled = cells.reduce((t, c) => t + c.n, 0);
        const cost = runCost(cells);
        list.push({ side, x: ns ? from : row, y: ns ? row : from, len, cells, ok: filled === len, cost,
          label: `Lücke: ${len} Feld${len > 1 ? 'er' : ''} – ${cells.length ? `${lenLabel(cells)} passt${filled < len ? ` (${filled} von ${len}, Rest blockiert)` : ''}` : 'blockiert'}` });
      }
    }
    for (const [cx, cy] of [[p.x - 1, p.y - 1], [p.x + p.w, p.y - 1], [p.x + p.w, p.y + p.h], [p.x - 1, p.y + p.h]]) {
      // corner already (partly) built → maybe the next tier's corner on top of it (both sides reached that tier)
      const built = grid.occupants(cx, cy).some((q) => q.z === 0 && !q.kind.walkable);
      const pl = planCorner(built ? { cat: 'tribuenen', seats: 1, stack: { on: [] } } : { cat: 'tribuenen', seats: 1 }, cx, cy); if (!pl) continue;
      const ok = pl.cells.every((c) => validSpot(defOf(c.id), c.x, c.y, c.rot));
      const cells = pl.cells.map((c) => ({ ...c, n: (defOf(c.id) || {}).module || 1 }));
      list.push({ corner: pl.corner, x: cx, y: cy, len: 0, cells, ok, cost: runCost(cells),
        label: ok ? `Ecke passt: ${pl.label}` : `Ecke offen – ${pl.label} (Weg/Teil im Weg)` });
    }
    gapCache = { key, list };
    return list;
  }
  /** Fill gap i of standGaps() (default: the one nearest to the last ghost) – one undo step. */
  function fillGap(i) {
    const list = standGaps(); if (!list.length) return { ok: false, reason: 'Keine Lücke' };
    let g = list[i];
    if (!g) { const an = ghost && ghost.anchor; g = list.filter((q) => q.ok).sort((a, b) => (an ? Math.hypot(a.x - an[0], a.y - an[1]) - Math.hypot(b.x - an[0], b.y - an[1]) : 0))[0] || list[0]; }
    if (!g.cells.length) return { ok: false, reason: g.label };
    const r = placeMany(g.cells[0].id, g.cells, g.cells[0].rot);
    if (r.ok) emit('gap:filled', { side: g.side || g.corner, len: g.len, placed: r.placed });
    return r;
  }
  /** Centre a footprint on the pointer tile. */
  function anchorFor(def, tx, ty, rot) { const [w, h] = footprintFor(def, rot); return [tx - Math.floor((w - 1) / 2), ty - Math.floor((h - 1) / 2)]; }

  let ghostEmitT = 0;
  function buildGhost(tx, ty, end) {
    if (!tool) { ghost = null; return; }
    if (tool === 'bulldoze') {
      ghost = bdGhost(tx, ty, end);
      bdEmit();
    } else if (tool === 'land') {
      const p = grid.plotInfo(tx, ty);
      let price = null;
      try { const sel = logic.select || {}; const f = sel.landPrice || sel.landCost || (logic.rules && logic.rules.landCost); if (p && f) price = f(getState(), p.px, p.py); } catch {}
      ghost = { tool, plot: p, ok: !!(p && p.buyable), reason: p ? (p.owned ? 'Gehört dir schon' : p.buyable ? null : 'Nur angrenzendes Land') : 'Außerhalb', price, anchor: [tx, ty], cells: [] };
    } else {
      const def = defOf(tool);
      // snap.js: seats face the pitch + touchline module grid, upper tiers align to their block, no overlap nudge
      // the block doesn't fit here (gap too short) → the longest short module of the family that does (LOGIC variants)
      const fam = sizesOf(tool);
      const fit = end && !fam ? { id: tool, def, sn: snapPlace(grid, def, tx, ty, toolRot, { manual: rotManual }) } : fitModule(def, tx, ty);
      const pid = fit.id, pdef = fit.def, sn = fit.sn, rot = sn.rot;
      let ax = sn.x, ay = sn.y;
      if (kindOf(def).overPitch && grid.pitch) { ax = grid.pitch.x; ay = grid.pitch.y; end = null; }
      let cells;
      const plan = end ? null : planCorner(def, tx, ty);
      if (plan) cells = plan.cells.map((c) => ({ ...c, n: (defOf(c.id) || {}).module }));
      else if (end && fam) { const s0 = snapPlace(grid, defOf(toolId()), tx, ty, toolRot, { manual: rotManual }); cells = moduleRun(s0, end, s0.rot); }
      else if (end) { const [bx, by] = anchorFor(def, end[0], end[1], rot); cells = lineCells(def, ax, ay, bx, by, rot); }
      else cells = [{ x: ax, y: ay }];
      let cost = 0, okN = 0, seats = 0; const ahead = [];
      const out = cells.map((c) => { const cid = c.id || pid, cr = c.rot ?? rot, r = check(cid, c.x, c.y, cr); if (r.ok) { okN++; cost += placeCost(cid, c.x, c.y, cr, ahead) || 0; ahead.push(cid); seats += (defOf(cid) || {}).seats || 0; } return { x: c.x, y: c.y, id: cid, n: c.n, rot: c.rot, z: r.z || (grid.inBounds(c.x, c.y) ? grid.topZ(c.x, c.y, r.w || 1, r.h || 1) : 0), w: r.w, h: r.h, ok: r.ok, reason: r.reason }; });
      const mix = fam && end ? out.filter((c) => c.ok).map((c) => c.n) : null;
      const money = (getState() || {}).money ?? Infinity;
      if (plan && okN < out.length) { okN = 0; cost = 0; seats = 0; for (const c of out) if (c.ok) { c.ok = false; c.reason = 'Ecke nur komplett'; } }   // all or nothing
      ghost = { tool, id: plan ? plan.cells[0].id : pid, def: plan ? defOf(plan.cells[0].id) : pdef, rot: plan ? plan.cells[0].rot : rot, snap: plan ? 'corner-plan' : sn.snap, side: sn.side, flushWhy: sn.flushWhy || null, hint: !plan && sn.flushWhy && !fit.hint ? 'Bündig ans Spielfeld erst mit Weg oder Sitzen daneben – zuerst die Ecke schließen' : plan ? `Ecke passt: ${plan.label}${out.some((c) => !c.ok) ? ` – ${(out.find((c) => !c.ok) || {}).reason || 'blockiert'}` : ''}` : end && fam ? null : fit.hint || null, fit: end && fam || plan ? null : fit.fit || null, plan: plan ? plan.label : null, size: (defOf(toolId()) || {}).module || null, mix, seats, swap: pid !== toolId() ? pid : null, cells: out, ok: okN > 0 && cost <= money, okN, cost, reason: okN ? (cost > money ? 'Zu wenig Geld' : null) : (out[0] && out[0].reason), anchor: [tx, ty] };
    }
    notify({ type: 'ghost' });
    const now = performance.now();
    const payload = { tool, x: tx, y: ty, ok: ghost.ok, reason: ghost.reason, hint: ghost.hint, plan: ghost.plan, fit: ghost.fit, size: ghost.size, mix: ghost.mix, seats: ghost.seats, swap: ghost.swap, cost: ghost.cost, count: ghost.okN ?? ghost.count, price: ghost.price, refund: ghost.refund, filter: ghost.filter };
    clearTimeout(ghostEmitT);
    if (now - lastGhostEmit > 90) { lastGhostEmit = now; emit('ghost', payload); }
    else ghostEmitT = setTimeout(() => { if (ghost && ghost.tool === payload.tool) { lastGhostEmit = performance.now(); emit('ghost', payload); } }, 100);   // trailing: the last state always reaches the UI (drag totals)
  }

  // ---------------------------------------------------------------- area bulldoze (RCT-style drag demolition)
  // Drag with the Abriss tool marks a rectangle (filter 'all') or a path-style L line (filter 'paths'); every affected
  // piece (incl. what's stacked on top: LOGIC removes that with its base) is highlighted, the refund total is shown.
  // Mouse: release confirms. Touch: > BD_CONFIRM pieces wait for world.bulldozeConfirm() ("Abreißen (n) · +x €").
  const isPathRec = (r) => !!(r && r.kind.walkable && !r.kind.spawn);
  const bdMatch = (r, f) => r && r.kind.removable && (f !== 'paths' || isPathRec(r));
  const refundCache = new Map(); let refundVer = -1;
  function refundOf(uid) {
    const s = getState(), v = grid.version + ':' + (s ? Math.floor(s.t || 0) : 0);
    if (refundVer !== v) { refundCache.clear(); refundVer = v; }
    if (refundCache.has(uid)) return refundCache.get(uid);
    let v2 = 0;
    try { const f = logic && logic.rules && logic.rules.refund; if (typeof f === 'function') v2 = +f(s, uid) || 0; } catch {}
    refundCache.set(uid, v2); return v2;
  }
  /** Everything stacked on r (transitively), via the grid's per-tile stacks (bottom..top). */
  function stackAbove(r, out) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const a = grid.at(x, y); if (!a) continue;
      const i = a.indexOf(r.uid); if (i < 0) continue;
      for (let j = i + 1; j < a.length; j++) if (!out.has(a[j])) { out.add(a[j]); const q = grid.pieces.get(a[j]); if (q) stackAbove(q, out); }
    }
    return out;
  }
  /** Tiles of the current selection: rectangle (all) or L line along the dominant axis first (paths). */
  function bdTiles(x0, y0, x1, y1, filter) {
    x1 = Math.max(x0 - BD_MAX_SPAN + 1, Math.min(x0 + BD_MAX_SPAN - 1, x1));
    y1 = Math.max(y0 - BD_MAX_SPAN + 1, Math.min(y0 + BD_MAX_SPAN - 1, y1));
    const t = [];
    if (filter === 'paths') {
      const dx = x1 - x0, dy = y1 - y0, sx = Math.sign(dx), sy = Math.sign(dy);
      if (Math.abs(dx) >= Math.abs(dy)) { for (let i = 0; i <= Math.abs(dx); i++) t.push([x0 + i * sx, y0]); for (let j = 1; j <= Math.abs(dy); j++) t.push([x1, y0 + j * sy]); }
      else { for (let j = 0; j <= Math.abs(dy); j++) t.push([x0, y0 + j * sy]); for (let i = 1; i <= Math.abs(dx); i++) t.push([x0 + i * sx, y1]); }
      return { tiles: t, rect: null };
    }
    const a = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    for (let y = a[1]; y <= a[3]; y++) for (let x = a[0]; x <= a[2]; x++) t.push([x, y]);
    return { tiles: t, rect: a };
  }
  /** First removable piece hit, walking out from the drag start (decides the auto filter). */
  function bdFirstHit(tiles, x0, y0) {
    let best = null, bd = Infinity;
    for (const [x, y] of tiles) {
      const d = Math.abs(x - x0) + Math.abs(y - y0); if (d >= bd || !grid.inBounds(x, y)) continue;
      const r = grid.occupants(x, y).find((q) => q.kind.removable); if (r) { best = r; bd = d; }
    }
    return best;
  }
  function bdSelect(tiles, filter, single) {
    const roots = new Map();
    if (single) { if (bdMatch(single, null)) roots.set(single.uid, single); }
    else if (!tiles) return { roots: [], victims: [], refund: 0 };
    else for (const [x, y] of tiles) {
      if (roots.size >= BD_MAX_ROOTS || !grid.inBounds(x, y)) continue;
      for (const r of grid.occupants(x, y)) if (bdMatch(r, filter)) { roots.set(r.uid, r); break; }   // lowest match; its stack follows
    }
    const above = new Set();
    for (const r of roots.values()) stackAbove(r, above);
    for (const u of above) roots.delete(u);                   // removed with the piece below anyway
    const victims = new Set([...roots.keys(), ...above]);
    let refund = 0; for (const u of roots.keys()) refund += refundOf(u);
    return { roots: [...roots.keys()], victims: [...victims], refund: Math.floor(refund) };
  }
  /** Bulldoze ghost. Without `end`: hover/tap on the piece under the pointer (drag.pick / last hover pick). */
  function bdGhost(tx, ty, end) {
    const d = drag;
    const pending = null;
    if (!end || (d && !d.moved)) {
      const pick = d ? d.pick : bdHoverPick;
      const sel = bdSelect([], null, pick && grid.pieces.has(pick.uid) ? pick : null);
      const f = bdFilter || (pick ? (isPathRec(pick) ? 'paths' : 'all') : 'all');
      return { tool: 'bulldoze', single: true, rect: pick ? null : [tx, ty, tx, ty], tiles: pick ? [] : [[tx, ty]], ...sel, count: sel.victims.length, ok: sel.roots.length > 0, filter: f, auto: !bdFilter, anchor: [tx, ty], cells: [], pending };
    }
    // drag: the auto filter is decided by the first piece hit and then kept for this drag
    let f = bdFilter || (d && d.auto);
    if (!f) {
      const probe = bdTiles(tx, ty, end[0], end[1], 'all');
      const hit = (d && d.pick) || bdFirstHit(probe.tiles, tx, ty);
      if (hit) { f = isPathRec(hit) ? 'paths' : 'all'; if (d) d.auto = f; }
    }
    const shape = bdTiles(tx, ty, end[0], end[1], f || 'all');
    const sel = bdSelect(shape.tiles, f || 'all');
    return { tool: 'bulldoze', single: false, rect: shape.rect, tiles: shape.tiles, ...sel, count: sel.victims.length, ok: sel.roots.length > 0, filter: f || 'all', auto: !bdFilter, anchor: [tx, ty], end, cells: [], pending };
  }
  let bdHoverPick = null;
  function bdState() {
    const g = ghost && ghost.tool === 'bulldoze' ? ghost : null;
    return { active: tool === 'bulldoze', count: g ? g.count : 0, roots: g ? g.roots.length : 0, refund: g ? g.refund : 0, filter: g ? g.filter : (bdFilter || 'all'),
      auto: !bdFilter, pending: !!(g && g.pending), dragging: !!(drag && drag.moved), confirmAt: BD_CONFIRM };
  }
  function bdEmit(force) {
    const s = bdState(), k = [s.active, s.count, s.refund, s.filter, s.auto, s.pending, s.dragging].join('|');
    if (!force && k === bdKey) return; bdKey = k;
    emit('bulldoze:selection', s);
  }
  function bulldozeConfirm() {
    const g = ghost; if (!g || g.tool !== 'bulldoze' || !g.roots.length) return { ok: false, reason: 'Nichts markiert' };
    ghost = null; notify({ type: 'ghost' });
    const res = bulldozeMany(g.roots);
    bdEmit(true);
    return res;
  }
  function bulldozeCancel() { if (ghost && ghost.tool === 'bulldoze') { ghost = null; notify({ type: 'ghost' }); bdEmit(true); } }
  function setBulldozeFilter(f) {
    bdFilter = f === 'paths' || f === 'all' ? f : null;
    const g = ghost;
    if (g && g.tool === 'bulldoze' && !g.single) {
      // re-mark the same drag with the new filter (keeps a pending selection pending)
      if (drag) drag.auto = bdFilter;
      const n = bdGhost(g.anchor[0], g.anchor[1], g.end); n.pending = g.pending; ghost = n; notify({ type: 'ghost' });
    } else if (g && g.tool === 'bulldoze') { g.filter = bdFilter || g.filter; g.auto = !bdFilter; }
    bdEmit(true);
    return bdState();
  }

  // ---------------------------------------------------------------- valid spots (build guidance)
  // For the active piece tool: every TAP tile (pointer tile → centred anchor) where one tap would place the piece,
  // judged by grid geometry + logic.rules (money ignored here; `poor` says whether it's affordable). Only owned tiles
  // are scanned; cached until the tool/rotation, the pieces, construction, land, tier or shop change.
  let spotCache = null, flash = null, camAnim = 0;
  const SPOT_SCAN_MAX = 12000;
  function spotKey() {
    const s = getState() || {};
    let shop = 0; if (s.shop) for (const k in s.shop) shop += (+s.shop[k] || 0) + k.length * 1e-3;
    return [tool, toolId(), toolRot, rotManual, grid.version, grid.building, grid.pieces.size, s.tier, shop, grid.owned.size].join('|');
  }
  function whereHint(def) {
    const needs = def.needs || [];
    if (def.overPitch) return ' über dem Spielfeld';
    if (def.stack) return ` auf ${def.stack.label || 'dem Unterbau'}`;
    if (def.nearPitch) return ' direkt am Spielfeld';
    if (needs.includes('access')) return grid.pieces.size && [...grid.pieces.values()].some((r) => r.kind.seats > 0) ? ' am Weg oder an deinen Sitzen' : ' neben dem Weg';
    if (needs.length) return ' neben dem Weg';
    return '';
  }
  // night_ux: the scan is time-sliced. spots() returns the finished result for the current key, else advances a resumable
  // job by SPOT_SLICE_MS (the renderers call it every frame while a tool is active) and meanwhile keeps returning the
  // previous result of the same tool + rotation (stale while revalidating; null for a freshly picked tool). Small lots
  // finish inside the first slice, so nothing changes there. spots({sync:true}) finishes the scan now. 'spots:changed'
  // fires when a sliced scan lands (the UI refreshes its hint). Before: 176 ms (tool pick) / 51 ms (placement) on the
  // late arena, all inside one input handler / frame.
  let spotJob = null;
  const SPOT_SLICE_MS = 4, SPOT_FIRST_MS = 8;
  function spots(opt) {
    if (!tool || tool === 'bulldoze' || tool === 'land' || tool === 'move') { spotJob = null; return null; }
    const key = spotKey();
    if (spotCache && spotCache.key === key) { spotJob = null; return spotCache; }
    const fresh = !spotJob || spotJob.key !== key;
    if (fresh) spotJob = spotBegin(key);
    spotJob.step(opt && opt.sync ? Infinity : fresh ? SPOT_FIRST_MS : SPOT_SLICE_MS);
    if (spotJob.done) {
      const sliced = spotJob.slices > 1; spotCache = spotJob.result; spotJob = null;
      if (sliced) emit('spots:changed', { tool, count: spotCache.count });
      return spotCache;
    }
    return spotCache && spotCache.tool === tool && spotCache.rot === toolRot ? spotCache : null;
  }
  function spotBegin(key) {
    const t0 = performance.now(); let busy = 0;
    const def = defOf(tool), s = getState();
    const [w, h] = footprintFor(def, toolRot);
    const rules = logic && logic.rules;
    const W = grid.W, mask = new Uint8Array(grid.W * grid.H), tiles = [];
    const why = new Map();
    let poor = false, scanned = 0;
    // every tap tile goes through the same snapping as a real tap (rotation towards the pitch, module grid, nudge)
    const test = (tx, ty) => {
      scanned++;
      const op = kindOf(def).overPitch, fm = op ? { id: tool, sn: { x: tx, y: ty, rot: toolRot } } : fitModule(def, tx, ty), sn = fm.sn, ax = sn.x, ay = sn.y, rot = sn.rot;
      if (op) { tx += Math.floor((w - 1) / 2); ty += Math.floor((h - 1) / 2); }
      const g = grid.check(fm.def || def, ax, ay, rot);
      if (!g.ok) { why.set(g.reason, (why.get(g.reason) || 0) + 1); return; }
      if (rules && typeof rules.canPlace === 'function') {
        let r; try { r = rules.canPlace(s, fm.id, ax, ay, rot, api); } catch { r = null; }
        if (r === false || (r && r.ok === false && !r.money)) { const k = (r && r.reason) || 'Nicht möglich'; why.set(k, (why.get(k) || 0) + 1); return; }
        if (r && r.money) poor = true;
      }
      if (!grid.inBounds(tx, ty) || mask[ty * W + tx]) return;
      mask[ty * W + tx] = 1; tiles.push([tx, ty]);
    };
    // resumable cursor over the owned plots (plot list snapshot; the key includes owned.size + grid.version, so any
    // change restarts the job)
    const plots = kindOf(def).overPitch && grid.pitch ? null : [...grid.owned];
    let pi = 0, ti = 0;
    const P = grid.plot;
    const job = { key, done: false, slices: 0, result: null };
    function finish() {
      // the most useful "why not" when nothing fits (collisions/ownership are too generic)
      let bestWhy = null, bestN = 0;
      for (const [r, n] of why) if (n > bestN && !/schon was|gehört dir|nicht gekauft|Spielfeld|Außerhalb/i.test(r)) { bestWhy = r; bestN = n; }
      const best = bestSpot(def, tiles, mask);
      job.result = { key, tool, rot: toolRot, w, h, tiles, mask, count: tiles.length, poor, best, where: whereHint(def), why: bestWhy || (tiles.length ? null : 'Kein freier Platz – kauf Land oder reiß etwas ab'),
        guide: !!best && (api.countOf(tool) === 0 || grid.pieces.size < 12), ms: +busy.toFixed(2), wallMs: +(performance.now() - t0).toFixed(1), slices: job.slices, version: (spotCache ? spotCache.version : 0) + 1 };
      job.done = true;
    }
    job.step = (budget) => {
      if (job.done) return;
      job.slices++;
      const a = performance.now();
      try {
        if (!plots) { test(grid.pitch.x, grid.pitch.y); finish(); return; }
        let n = 0;
        for (; pi < plots.length; pi++, ti = 0) {
          const [px, py] = plots[pi].split(',').map(Number);
          for (; ti < P * P; ti++) {
            if (scanned >= SPOT_SCAN_MAX) { pi = plots.length; break; }
            const x = px * P + (ti % P), y = py * P + ((ti / P) | 0);
            if (!grid.inBounds(x, y) || grid.inPitch(x, y)) continue;
            test(x, y);
            if ((++n & 15) === 0 && performance.now() - a > budget) { ti++; return; }
          }
        }
        finish();
      } finally { busy += performance.now() - a; if (job.result) job.result.ms = +busy.toFixed(2); }
    };
    return job;
  }
  /** Best tile for the current goal: close to the existing build (same piece) or else to the pitch, but never one that
   *  would cap the end of a path (fans need it to continue). */
  function bestSpot(def, tiles, mask) {
    if (!tiles.length) return null;
    const W = grid.W;
    const walk = (x, y) => { const r = grid.inBounds(x, y) ? grid.occupants(x, y)[0] : null; return !!(r && r.kind.walkable); };
    let tx = null, ty = null, n = 0;
    for (const r of grid.pieces.values()) if (r.id === def.id) { tx = (tx || 0) + r.x + r.w / 2; ty = (ty || 0) + r.y + r.h / 2; n++; }
    if (n) { tx /= n; ty /= n; }
    else if (grid.pitch) { tx = grid.pitch.x + grid.pitch.w / 2; ty = grid.pitch.y + grid.pitch.h / 2; }
    else { tx = grid.W / 2; ty = grid.H / 2; }
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let best = null, bestS = Infinity;
    for (const [x, y] of tiles) {
      let s = Math.hypot(x + 0.5 - tx, y + 0.5 - ty);
      if (!kindOf(def).walkable) for (const [dx, dy] of D) {
        if (!walk(x + dx, y + dy)) continue;
        // (x,y) sits straight ahead of a path end → it would block the path from growing
        let deg = 0; for (const [ex, ey] of D) if (walk(x + dx + ex, y + dy + ey)) deg++;
        if (deg <= 1 && walk(x + dx * 2, y + dy * 2)) s += 6;
      }
      if (s < bestS) { bestS = s; best = [x, y]; }
    }
    return best;
  }
  /** Briefly highlight the valid tiles nearest to (x,y) (after an invalid tap). */
  function flashNear(x, y, n = 6) {
    const sp = spots(); if (!sp || !sp.count) { flash = null; return; }
    const list = sp.tiles.map((t) => [t, Math.hypot(t[0] - x, t[1] - y)]).sort((a, b) => a[1] - b[1]).slice(0, n).map((a) => a[0]);
    flash = { tiles: list, t0: performance.now(), dur: 1400, from: [x, y] };
    notify({ type: 'ghost' });
  }
  function motionMode() {
    let m = getState()?.settings?.motion;
    if (m === true || m == null) m = 'full'; else if (m === false) m = 'off';
    try { if (matchMedia('(prefers-reduced-motion: reduce)').matches && m === 'full') m = 'reduced'; } catch {}
    return m;
  }
  /** Safe stage rect (CSS px) not covered by HUD/place bar/hotbar. */
  function safeRect() {
    const i = camera.insets; let top = i.top, bottom = camera.vh - i.bottom;
    try {
      // the phone HUD has a second row (match + shop nudge) below the goal bar that the insets don't include
      for (const el of document.querySelectorAll('.im-hud__aux, .im-hud')) { const r = el.getBoundingClientRect(); if (r.height && r.bottom < camera.vh * 0.5) top = Math.max(top, r.bottom + 6); }
      const pb = document.querySelector('[data-fx="place-bar"]:not([hidden])'); if (pb) { const r = pb.getBoundingClientRect(); if (r.height && r.top > camera.vh * 0.5) bottom = Math.min(bottom, r.top - 6); }
    } catch {}
    return { x0: i.left + 8, x1: camera.vw - i.right - 8, y0: top, y1: Math.max(top + 80, bottom) };
  }
  /** Keep the relevant build area in view (best spot + nearby valid tiles + the path/entrance), readable to tap on touch. */
  function focusBuild({ delay = 140 } = {}) {
    cancelAnimationFrame(camAnim); clearTimeout(focusBuild.t);
    let tries = 0;
    focusBuild.t = setTimeout(function go() {
      const sp = spots();
      if (spotJob && (!sp || sp.tool !== tool) && ++tries < 60) { focusBuild.t = setTimeout(go, 30); return; }   // sliced scan still running
      if (!sp || !sp.best) return;
      const [bx, by] = sp.best;
      let x0 = bx, y0 = by, x1 = bx + 1, y1 = by + 1;
      for (const [x, y] of sp.tiles) if (Math.abs(x - bx) <= 4 && Math.abs(y - by) <= 4) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
      for (const r of grid.pieces.values()) if ((r.kind.walkable || r.kind.spawn) && Math.abs(r.x - bx) <= 5 && Math.abs(r.y - by) <= 5) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
      const coarse = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } })();
      const S = safeRect(), aw = S.x1 - S.x0, ah = S.y1 - S.y0;
      const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => iso.toScreen(x, y, 0));
      const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0])), minY = Math.min(...pts.map((p) => p[1])) - 30, maxY = Math.max(...pts.map((p) => p[1]));
      const fitZ = Math.min(aw / ((maxX - minX) * 1.25), ah / ((maxY - minY) * 1.25));
      // touch: tiles must be big enough to hit (≥ ~56 px wide); never zoom in further than needed, never out
      let zT = camera.zoom;
      if (coarse && camera.zoom < 0.9) zT = Math.min(1.1, Math.max(0.9, camera.zoom));
      zT = Math.min(zT, Math.max(camera.zoom, fitZ));
      // is the focus already comfortably inside the safe rect at the target zoom?
      const inside = () => { const a = camera.tileToCss(x0, y0), b = camera.tileToCss(x1, y0), c = camera.tileToCss(x1, y1), d = camera.tileToCss(x0, y1); return [a, b, c, d].every(([px, py]) => px >= S.x0 && px <= S.x1 && py >= S.y0 + 20 && py <= S.y1); };
      if (zT === camera.zoom && inside()) return;
      const [wx, wy] = iso.toScreen((x0 + x1) / 2, (y0 + y1) / 2, 0);
      const tx = (S.x0 + S.x1) / 2, ty = (S.y0 + S.y1) / 2 + 10;       // target CSS point for the focus centre
      const z0 = camera.zoom, [sx0, sy0] = camera.worldToCss(wx, wy);
      const apply = (k) => {
        const z = z0 + (zT - z0) * k, px = sx0 + (tx - sx0) * k, py = sy0 + (ty - sy0) * k;
        const [ox, oy] = camera.centre();
        camera.zoom = z; camera.cx = wx - (px - ox) / z; camera.cy = wy - (py - oy) / z; camera.clamp(); camera.version++;
        emit('camera:changed', { zoom: camera.zoom, rot: camera.rot });
      };
      if (motionMode() !== 'full') { apply(1); return; }
      const start = performance.now(), dur = 420;
      const step = (now) => { const k = Math.min(1, (now - start) / dur); apply(1 - Math.pow(1 - k, 3)); if (k < 1) camAnim = requestAnimationFrame(step); };
      camAnim = requestAnimationFrame(step);
    }, delay);
  }
  const cancelCameraAnim = () => { cancelAnimationFrame(camAnim); clearTimeout(focusBuild.t); view.stop(); };
  // smooth zoom / hold / animated fit + persisted view (js/world/view.js)
  let viewReady = false;
  // tilt steps move the world under a resting mouse: re-run hover there so the ghost stays under the cursor
  let lastHoverPx = null;
  const viewEmit = (n, p) => { emit(n, p); if (n === 'view:tilt' && lastHoverPx && tool && !drag) { try { world.hover(lastHoverPx[0], lastHoverPx[1]); } catch {} } };
  const view = createView({
    camera, iso, emit: viewEmit, motionMode, getState,
    selectedPoint: () => { const r = selected != null && grid.pieces.get(selected); return r ? camera.tileToCss(r.x + r.w / 2, r.y + r.h / 2, r.z || 0) : null; },
    pitchCentre: () => { const p = grid.pitch; return p ? [p.x + p.w / 2, p.y + p.h / 2] : [grid.W / 2, grid.H / 2]; },
    fitTarget: () => { const s = [camera.zoom, camera.cx, camera.cy, camera.version]; api.fit(); const t = { zoom: camera.zoom, cx: camera.cx, cy: camera.cy }; [camera.zoom, camera.cx, camera.cy] = s; camera.version = s[3] + 1; return t; },
  });
  // any explicit camera move (finger, wheel, keys, centreOn/fit, tests) wins over a pending/running auto-focus
  for (const m of ['pan', 'zoomAt', 'centreOn', 'fitRect', 'rotate']) { const f = camera[m]; camera[m] = function (...a) { cancelCameraAnim(); return f.apply(this, a); }; }

  // ---------------------------------------------------------------- move tool (Verschieben)
  // Pick a piece (or a marquee selection) up, carry it as a ghost (green/red), rotate, drop. Free: LOGIC moveMany keeps
  // uid, paid, build state; stacked tiers/roofs go with their base as one block (all or nothing). The originals are
  // hidden from the static layer while held; their old cells count as free. One undo step per move.
  let mv = null;                     // {roots, all, recs, bbox, k, anchor:[x,y], grab:[gx,gy], cells, moves, ok, reason}
  const hidden = new Set();
  const MOVE_LIFT_TOUCH = 72;        // css px: touch carries the ghost above the finger so it stays visible
  const isMoveTool = () => tool === 'move';
  function turnRect(ox, oy, w, h, BW, BH, k) { for (let i = 0; i < (k & 3); i++) [ox, oy, w, h, BW, BH] = [BH - oy - h, ox, h, w, BH, BW]; return [ox, oy]; }
  function mvDims() { const b = mv.bbox; return mv.k & 1 ? [b.h, b.w] : [b.w, b.h]; }
  function setHidden(uids) {
    const touched = new Set([...hidden, ...uids]);
    hidden.clear(); for (const u of uids) hidden.add(u);
    notify({ type: 'hide', uids: [...touched] });
  }
  function mvEmit() {
    emit('move:state', { active: isMoveTool(), holding: !!mv, count: mv ? mv.all.length : 0, roots: mv ? mv.roots.length : 0, ok: mv ? mv.ok : null, reason: mv ? mv.reason : null,
      rot: mv ? mv.k : 0, marquee: ghost && ghost.tool === 'move' && ghost.marquee ? ghost.victims.length : 0 });
  }
  /** Pick up pieces (roots; everything stacked on them comes along). grab: pointer tile, keeps the grabbed spot under it. */
  function moveStart(uids, { grab, planeZ = 0 } = {}) {
    const roots = new Map();
    for (const u of uids) { const r = grid.pieces.get(u); if (r && r.kind.removable && !r.kind.overPitch) roots.set(u, r); }
    if (!roots.size) {
      const r = grid.pieces.get(uids[0]);
      emit('place:invalid', { reason: r && r.kind.overPitch ? 'Gehört fest übers Spielfeld' : 'Lässt sich nicht verschieben', ...(r ? { x: r.x, y: r.y, ...cssOf(r.x + 0.5, r.y + 0.5) } : {}) });
      return { ok: false };
    }
    const above = new Set(); for (const r of roots.values()) stackAbove(r, above);
    for (const u of above) roots.delete(u);
    const all = [...roots.keys(), ...above];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of roots.values()) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
    const bbox = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const g = grab ? [Math.max(0, Math.min(bbox.w - 1, grab[0] - x0)), Math.max(0, Math.min(bbox.h - 1, grab[1] - y0))] : [Math.floor((bbox.w - 1) / 2), Math.floor((bbox.h - 1) / 2)];
    mv = { roots: [...roots.keys()], all, recs: all.map((u) => grid.pieces.get(u)), bbox, k: 0, anchor: [x0, y0], grab: g, start: [x0, y0], planeZ: +planeZ || 0 };
    select(null);
    setHidden(all);
    moveGhost();
    const c = cssOf(x0 + bbox.w / 2, y0 + bbox.h / 2, 1);
    emit('piece:pickup', { uids: all, roots: mv.roots, count: all.length, x: x0, y: y0, w: bbox.w, h: bbox.h, ...c });
    mvEmit();
    return { ok: true, count: all.length };
  }
  /** Target of every root (and, for the ghost, every piece of its stack) for the current anchor + extra turns. */
  function moveTargets() {
    const b = mv.bbox, k = mv.k, [ax, ay] = mv.anchor;
    const moves = [], cells = [];
    for (const uid of mv.roots) {
      const r = grid.pieces.get(uid);
      const [nx, ny] = turnRect(r.x - b.x, r.y - b.y, r.w, r.h, b.w, b.h, k);
      const rot = r.kind.rotatable ? (r.rot + k) & 3 : r.rot;
      moves.push({ uid, x: ax + nx, y: ay + ny, rot });
      // the stack on this root turns inside the root's own box
      const st = [r, ...[...stackAbove(r, new Set())].map((u) => grid.pieces.get(u))];
      for (const p of st) {
        const [ox, oy] = turnRect(p.x - r.x, p.y - r.y, p.w, p.h, r.w, r.h, k);
        const prot = p.kind.rotatable ? (p.rot + k) & 3 : p.rot;
        const [w, h] = footprintFor(p.def, prot);
        cells.push({ uid: p.uid, rec: p, def: p.def, id: p.id, x: ax + nx + ox, y: ay + ny + oy, rot: prot, w, h, z0: p.z, turnBad: !!(k & 1) && !p.kind.rotatable && p.w !== p.h });
      }
    }
    return { moves, cells: cells.sort((a, b) => a.z0 - b.z0) };
  }
  /** Validate the held block at its current target: grid geometry with the block's own old cells free, then LOGIC. */
  function moveCheck() {
    const { moves, cells } = moveTargets();
    let reason = null;
    grid.without(mv.all, (put) => {
      for (const c of cells) {
        if (c.turnBad) { c.ok = false; c.reason = `${c.def.name || 'Das'} lässt sich nicht drehen`; c.z = c.z0; }
        else {
          const g = grid.check(c.def, c.x, c.y, c.rot);
          c.ok = g.ok; c.reason = g.reason; c.z = g.ok ? g.z || 0 : (grid.inBounds(c.x, c.y) ? grid.topZ(c.x, c.y, c.w, c.h) : 0);
        }
        if (!c.ok && !reason) reason = c.reason;
        put(grid.recAt({ ...c.rec.src, uid: c.uid, x: c.x, y: c.y, rot: c.rot, z: c.z }));
      }
    });
    const rules = logic && logic.rules;
    if (!reason && rules && (rules.canMoveMany || rules.canMove)) {
      try {
        const r = rules.canMoveMany ? rules.canMoveMany(getState(), moves, api) : moves.length === 1 ? rules.canMove(getState(), moves[0].uid, moves[0].x, moves[0].y, moves[0].rot, api) : null;
        if (r && r.ok === false) { reason = r.reason || 'Nicht möglich'; for (const c of cells) if (!r.uid || c.uid === r.uid) c.ok = false; }
        else if (r && r.plan) { const z = new Map(r.plan.map((q) => [q.uid, q.z])); for (const c of cells) if (z.has(c.uid)) c.z = z.get(c.uid); }
      } catch (e) { console.warn('[world] canMove', e); }
    }
    return { moves, cells, ok: !reason, reason };
  }
  function moveGhost() {
    if (!mv) return;
    const r = moveCheck();
    mv.moves = r.moves; mv.cells = r.cells; mv.ok = r.ok; mv.reason = r.reason;
    const same = mv.k === 0 && mv.anchor[0] === mv.start[0] && mv.anchor[1] === mv.start[1];
    ghost = { tool: 'move', move: true, cells: r.cells, ok: r.ok, reason: r.reason, same, origin: mv.recs, anchor: mv.anchor.slice(), rot: mv.k, lifted: true };
    notify({ type: 'ghost' });
    const now = performance.now();
    if (now - lastGhostEmit > 90) { lastGhostEmit = now; emit('ghost', { tool: 'move', x: mv.anchor[0], y: mv.anchor[1], ok: r.ok, reason: r.reason }); }
    mvEmit();
  }
  /** Put the grabbed tile of the held block under tile (tx,ty). */
  function moveToTile(tx, ty) {
    if (!mv) return;
    const [W, H] = mvDims();
    const gx = Math.min(mv.grab[0], W - 1), gy = Math.min(mv.grab[1], H - 1);
    const ax = tx - gx, ay = ty - gy;
    if (ax === mv.anchor[0] && ay === mv.anchor[1] && ghost && ghost.tool === 'move' && ghost.rot === mv.k) return;
    mv.anchor = [ax, ay]; moveGhost();
  }
  function moveRotate() {
    if (!mv) return false;
    if (!mv.recs.some((r) => r.kind.rotatable)) return false;
    // keep the grabbed tile where it is while the block turns around it
    const [W, H] = mvDims();
    const cx = mv.anchor[0] + Math.min(mv.grab[0], W - 1), cy = mv.anchor[1] + Math.min(mv.grab[1], H - 1);
    const [gx, gy] = turnRect(mv.grab[0], mv.grab[1], 1, 1, W, H, 1);
    mv.k = (mv.k + 1) & 3; mv.grab = [gx, gy]; mv.anchor = [cx - gx, cy - gy];
    moveGhost();
    emit('piece:rotate', { uids: mv.all, rot: mv.k });
    return true;
  }
  function moveCancel() {
    if (!mv) return { ok: false };
    const m = mv; mv = null;
    if (ghost && ghost.tool === 'move') ghost = null;
    setHidden([]);
    const c = cssOf(m.start[0] + m.bbox.w / 2, m.start[1] + m.bbox.h / 2, 1);
    emit('move:cancel', { uids: m.all, x: m.start[0], y: m.start[1], ...c });
    notify({ type: 'ghost' }); mvEmit();
    return { ok: true };
  }
  /** Drop the held block at its ghost spot. Invalid → place:invalid, the block stays held (adjust or cancel). */
  function moveDrop() {
    if (!mv) return { ok: false, reason: 'Nichts aufgenommen' };
    if (!mv.cells) moveGhost();
    const m = mv, first = m.cells[0] || { x: m.anchor[0], y: m.anchor[1] };
    if (ghost && ghost.same) return moveCancel();                     // dropped where it was: nothing to do, no undo step
    if (!m.ok) {
      emit('place:invalid', { reason: m.reason || 'Hier nicht möglich', x: first.x, y: first.y, move: true, ...cssOf(first.x + 0.5, first.y + 0.5) });
      return { ok: false, reason: m.reason };
    }
    const s = getState(); if (!s) return { ok: false };
    const money0 = s.money;
    const from = new Map(m.recs.map((r) => [r.uid, { x: r.x, y: r.y, rot: r.rot, z: r.z }]));
    const snap = hasLogicUndo() ? null : snapshot();
    let res;
    mv = null;                                                        // committing: syncs during dispatch must not touch it
    const A = logic && logic.actions;
    if (A && typeof A.moveMany === 'function') res = game.dispatch('moveMany', m.moves);
    else if (A && typeof A.move === 'function' && m.moves.length === 1) res = game.dispatch('move', m.moves[0].uid, m.moves[0].x, m.moves[0].y, m.moves[0].rot);
    else {
      // no LOGIC move: apply the ENGINE plan directly (generic snapshot undo)
      const by = new Map(s.world.pieces.map((p) => [p.uid, p]));
      for (const c of m.cells) { const p = by.get(c.uid); if (p) { p.x = c.x; p.y = c.y; p.rot = c.rot; p.z = c.z; } }
      s.world.rev = (s.world.rev || 0) + 1;
      game.bus.emit('state:changed', { reason: 'move' });
      res = { ok: true };
    }
    if (!res || res.ok === false) {
      const reason = (res && res.reason) || 'Hier nicht möglich';
      emit('place:invalid', { reason, x: first.x, y: first.y, move: true, ...cssOf(first.x + 0.5, first.y + 0.5) });
      mv = m; moveGhost(); mv.ok = false; mv.reason = reason; if (ghost) { ghost.ok = false; ghost.reason = reason; }
      return { ok: false, reason };
    }
    if (typeof s.money === 'number' && s.money !== money0) { console.warn('[world] move changed money – restoring', money0, s.money); s.money = money0; }
    ghost = null;
    setHidden([]);
    sync('move');
    if (snap) undoRec = { type: 'move', snap, uids: m.all };
    else undoRec = null;
    const fans = agents ? agents.moved(m.all) : 0;
    emitMoved(m.all, from, { fans });
    emit('undo:changed', { can: true });
    notify({ type: 'ghost' }); mvEmit();
    try { if (game.save) game.save(); } catch {}
    return { ok: true, moved: m.all.length, fans };
  }
  function emitMoved(uids, from, extra = {}) {
    let n = 0;
    for (const uid of uids) {
      const r = grid.pieces.get(uid), f = from.get(uid); if (!r || !f) continue;
      // one event per piece (tiers too, so MOTION squashes the whole block); `base` marks the roots
      emit('piece:moved', { uid, id: r.id, from: { x: f.x, y: f.y, rot: f.rot }, to: { x: r.x, y: r.y, rot: r.rot },
        x: r.x, y: r.y, z: r.z, rot: r.rot, w: r.w, h: r.h, height: r.height, base: f.z === 0 || !n, cost: 0, ...extra, ...cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height) });
      n++;
    }
    if (n) { const r = grid.pieces.get(uids[0]); emit('world:moved', { count: n, ...extra, ...(r ? cssOf(r.x + r.w / 2, r.y + r.h / 2, r.z + r.height) : {}) }); }
  }
  /** Programmatic move (tests, LOGIC-driven UIs): pick up uid, put it at (x,y,rot) and drop in one go. */
  function moveTo(uid, x, y, rot) {
    const r = grid.pieces.get(uid); if (!r) return { ok: false, reason: 'Teil nicht gefunden' };
    const held = mv; if (held) moveCancel();
    const st = moveStart([uid]); if (!st.ok) return st;
    const k = rot == null ? 0 : ((rot - r.rot) % 4 + 4) % 4;
    mv.k = r.kind.rotatable ? k : 0; mv.anchor = [x, y]; mv.grab = [0, 0];
    moveGhost();
    const res = moveDrop();
    if (mv) moveCancel();
    return res;
  }
  /** Move-tool marquee: rectangle select like area-bulldoze (filter 'all', stacks follow their base). */
  function moveMarquee(x0, y0, x1, y1) {
    const shape = bdTiles(x0, y0, x1, y1, 'all');
    const sel = bdSelect(shape.tiles, 'all');
    const roots = sel.roots.filter((u) => { const r = grid.pieces.get(u); return r && !r.kind.overPitch; });
    ghost = { tool: 'move', marquee: true, rect: shape.rect, roots, victims: sel.victims, cells: [], ok: roots.length > 0, anchor: [x0, y0] };
    notify({ type: 'ghost' }); mvEmit();
  }
  /** Long-press (no tool): pick the piece under the finger up with the move tool. */
  let hoverUid = null;
  function longPress(px, py, pointerType) {
    const r = pickPiece(px, py);
    if (!r || !r.kind.removable || r.kind.overPitch) return false;
    setTool('move');
    world.beginDrag(px, py, pointerType);
    return !!mv;
  }

  const world = {
    hover(px, py) {
      lastHoverPx = [px, py];
      if (!tool || drag) return;
      if (tool === 'move') {
        if (mv) { const [tx, ty] = tileAtZ(px, py, mv.planeZ); moveToTile(tx, ty); return; }
        const pick = pickPiece(px, py), cur = ghost && ghost.tool === 'move' && ghost.hover ? ghost.hover : null;
        if (pick === cur) return;
        ghost = pick && pick.kind.removable && !pick.kind.overPitch ? { tool: 'move', hover: pick, cells: [], ok: true } : null; notify({ type: 'ghost' });
        return;
      }
      if (tool === 'bulldoze') {
        if (ghost && ghost.pending) return;                                  // keep a marked selection until confirmed
        const pick = pickPiece(px, py), [tx, ty] = tileAt(px, py);
        if (ghost && ghost.single && (pick ? pick === bdHoverPick : ghost.anchor[0] === tx && ghost.anchor[1] === ty && !bdHoverPick)) return;
        bdHoverPick = pick; buildGhost(tx, ty); return;
      }
      const [tx, ty] = tileAt(px, py); if (ghost && ghost.anchor && ghost.anchor[0] === tx && ghost.anchor[1] === ty && ghost.rot === toolRot) return; buildGhost(tx, ty);
    },
    /** Mouse over the stage without a tool (night_ux): the piece under the cursor (faint outline + pointer cursor, a click
     *  selects it). Returns true if a piece is under the pointer. */
    hoverIdle(px, py) {
      const r = tool || drag ? null : pickPiece(px, py), uid = r ? r.uid : null;
      if (uid !== hoverUid) { hoverUid = uid; notify({ type: 'hover' }); }
      return !!r;
    },
    get hovered() { return hoverUid; },
    hoverOut() { if (hoverUid != null) { hoverUid = null; notify({ type: 'hover' }); } lastHoverPx = null; if (tool === 'move' && mv) return; if (!drag && ghost && !ghost.pending) { ghost = null; notify({ type: 'ghost' }); if (tool === 'bulldoze') bdEmit(); } },
    beginDrag(px, py, pointerType) {
      const [tx, ty] = tileAt(px, py);
      drag = { x0: tx, y0: ty, x1: tx, y1: ty, touch: pointerType === 'touch' || pointerType === 'pen', spx: px, spy: py, moved: false };
      if (tool === 'move') {
        if (mv) { drag.mode = 'carry'; drag.onGhost = !!(mv.cells && mv.cells.some((c) => tx >= c.x && tx < c.x + c.w && ty >= c.y && ty < c.y + c.h)); drag.anchor0 = mv.anchor.slice(); return; }
        const pick = pickPiece(px, py);
        // press on a piece of the marked selection picks up the whole selection, else just that piece (+ its stack)
        const g = ghost && ghost.tool === 'move' && ghost.marquee ? ghost : null;
        if (pick && pick.kind.removable && !pick.kind.overPitch) {
          // carry on the plane where it was grabbed (the top of the piece), so the grabbed spot stays under the pointer
          const pz = pick.z + Math.max(0, pick.height), [gx, gy] = tileAtZ(px, py, pz);
          drag.mode = 'pickup'; moveStart(g && g.victims.includes(pick.uid) ? g.roots : [pick.uid], { grab: [gx, gy], planeZ: pz }); drag.anchor0 = mv ? mv.anchor.slice() : null; return;
        }
        drag.mode = 'marquee';
        return;
      }
      if (tool === 'bulldoze') {
        drag.prev = ghost && ghost.pending ? ghost : null;                  // restored if this press turns into a pinch
        drag.pick = pickPiece(px, py); drag.auto = bdFilter;
        if (drag.prev) return;                                               // keep showing the pending selection until the finger moves
      }
      buildGhost(tx, ty, null);
    },
    dragTo(px, py) {
      if (!drag) return;
      if (tool === 'bulldoze' && !drag.moved) {
        if (Math.hypot(px - drag.spx, py - drag.spy) <= (drag.touch ? 12 : 8)) return;   // still a tap
        drag.moved = true;
        // start the box/line on the tile the finger went down on (not where it is after the slop)
        if (!drag.prev) { const [sx, sy] = tileAt(drag.spx, drag.spy); drag.x0 = sx; drag.y0 = sy; }
        else { const [sx, sy] = tileAt(drag.spx, drag.spy); drag.x0 = sx; drag.y0 = sy; drag.prev = null; }
        drag.x1 = NaN;
      }
      if (tool === 'move') {
        if (!drag.moved) { if (Math.hypot(px - drag.spx, py - drag.spy) <= (drag.touch ? 12 : 8)) return; drag.moved = true; }
        if (drag.mode === 'marquee') { const [tx, ty] = tileAt(px, py); if (tx !== drag.x1 || ty !== drag.y1 || !ghost) { drag.x1 = tx; drag.y1 = ty; moveMarquee(drag.x0, drag.y0, tx, ty); } return; }
        // carrying: touch holds the ghost above the finger so it stays visible
        const [tx, ty] = tileAtZ(px, py - (drag.touch ? MOVE_LIFT_TOUCH : 0), mv ? mv.planeZ : 0);
        moveToTile(tx, ty); return;
      }
      const [tx, ty] = tileAt(px, py);
      if (tx === drag.x1 && ty === drag.y1) return; drag.x1 = tx; drag.y1 = ty;
      const def = tool && tool !== 'bulldoze' && tool !== 'land' ? defOf(tool) : null;
      // single big pieces: the ghost follows the finger instead of making a line
      if (def && def.variants && def.variants.length && !kindOf(def).overPitch) { drag.line = true; buildGhost(drag.x0, drag.y0, [tx, ty]); }
      else if (def && (def.drag === false || footprintFor(def, toolRot).reduce((a, b) => a * b) > 9)) { drag.x0 = tx; drag.y0 = ty; buildGhost(tx, ty, null); }
      else if (tool === 'land') buildGhost(tx, ty, null);
      else buildGhost(drag.x0, drag.y0, [tx, ty]);
    },
    endDrag(px, py) {
      if (drag && tool === 'move') {
        const d0 = drag; drag = null;
        if (d0.mode === 'marquee') {
          const g = ghost && ghost.tool === 'move' && ghost.marquee ? ghost : null;
          if (d0.moved && g && g.roots.length) { const [cx, cy] = [Math.round((d0.x0 + d0.x1) / 2), Math.round((d0.y0 + d0.y1) / 2)]; ghost = null; moveStart(g.roots, { grab: [cx, cy] }); }
          else if (!d0.moved) { ghost = null; notify({ type: 'ghost' }); mvEmit(); }
          return;
        }
        if (!mv) return;
        if (d0.moved) { moveDrop(); return; }                          // drag & release = drop
        if (d0.mode === 'pickup') return;                                // tap on a piece: it stays picked up
        // tap while holding: mouse drops (the ghost follows the cursor); touch drops on the ghost, elsewhere it moves there
        if (!d0.touch || d0.onGhost) { moveDrop(); return; }
        { const [tx, ty] = tileAtZ(d0.spx, d0.spy, 0); moveToTile(tx, ty); }       // a tapped ground tile
        return;
      }
      if (!drag || !ghost) { drag = null; return; }
      if (drag.line && px != null) world.dragTo(px, py);   // the release point counts (fast swipes coalesce the last moves)
      const g = ghost, touch = drag.touch, d0 = drag; drag = null;
      let placed = false;
      if (g.tool === 'bulldoze') {
        if (d0.prev && !d0.moved) {
          // a tap while a big selection waits for confirmation: tapping inside keeps it, outside drops it
          if (d0.pick && d0.prev.victims.includes(d0.pick.uid)) { ghost = d0.prev; notify({ type: 'ghost' }); bdEmit(); return; }
          ghost = null; notify({ type: 'ghost' }); bdEmit(true); return;
        }
        if (g.single) { if (g.roots.length) bulldoze(g.roots[0]); }
        else if (touch && g.count > BD_CONFIRM) {
          // big touch selection: wait for the "Abreißen (n) · +x €" button (no accidental mass demolition)
          g.pending = true; ghost = g; notify({ type: 'ghost' }); bdEmit(true);
          const c = g.tiles[g.tiles.length - 1] || g.anchor;
          emit('bulldoze:pending', { count: g.count, refund: g.refund, ...cssOf(c[0] + 0.5, c[1] + 0.5) });
          return;
        } else if (g.roots.length) bulldozeMany(g.roots);
        ghost = null; notify({ type: 'ghost' });
        if (!touch) { bdHoverPick = null; buildGhost(g.anchor[0], g.anchor[1], null); }
        bdEmit(true);
        return;
      }
      else if (g.tool === 'land') { if (g.plot && !g.plot.owned) buyLand(g.plot.px, g.plot.py); }
      else {
        const ok = g.cells.filter((c) => c.ok);
        if (ok.length) placed = placeMany(g.id, ok, g.rot).ok;
        else emit('place:invalid', { reason: g.reason || 'Hier nicht möglich', x: g.cells[0]?.x, y: g.cells[0]?.y, ...cssOf((g.cells[0]?.x ?? 0) + 0.5, (g.cells[0]?.y ?? 0) + 0.5) });
      }
      // mouse: keep showing the ghost at the last point. Touch: after a successful placement drop it, so the new piece
      // isn't covered by a red "occupied" ghost (the green spots show where to go next); after a miss keep it red.
      if (touch && placed) { ghost = null; notify({ type: 'ghost' }); emit('ghost', { tool, x: g.anchor[0], y: g.anchor[1], ok: true, reason: null }); }
      else buildGhost(g.anchor[0], g.anchor[1], null);
    },
    cancelDrag() {
      if (tool === 'move') { const d0 = drag; drag = null; if (d0 && d0.mode === 'marquee' && ghost && ghost.marquee) { ghost = null; notify({ type: 'ghost' }); } else if (d0 && mv && d0.anchor0 && d0.moved) { mv.anchor = d0.anchor0; moveGhost(); } return; }
      const prev = drag && drag.prev; drag = null; ghost = prev || null; notify({ type: 'ghost' }); if (tool === 'bulldoze') bdEmit(true); },
    /** Right click / Esc on the stage (night_ux): undo one level – carried piece back → drag → pending demolition → tool →
     *  selection. Returns what was cancelled ('move' | 'drag' | 'bulldoze' | 'tool' | 'select') or null. */
    cancelAction() {
      if (mv) { moveCancel(); return 'move'; }
      if (drag) { world.cancelDrag(); return 'drag'; }
      if (tool === 'bulldoze' && ghost && ghost.pending) { bulldozeCancel(); return 'bulldoze'; }
      if (tool) { setTool(null); return 'tool'; }
      if (selected) { select(null); return 'select'; }
      return null;
    },
    bulldozeConfirm, bulldozeCancel, bulldozeMany, setBulldozeFilter,
    get bulldozeFilter() { return bdFilter; },
    bulldozeSelection: () => bdState(),
    get dragging() { return !!drag; },
    tap(px, py, { double } = {}) {
      const r = pickPiece(px, py);
      if (r) select(r.uid === selected && !double ? null : r.uid); else select(null);
    },
  };

  function isReachable(uid) {
    const r = grid.pieces.get(uid); if (!r) return false;
    if (r.kind.seats) { const i = paths.seatInfo(uid); return !!(i && i.reachable); }
    if (r.kind.service) { const s = paths.services().find((x) => x.uid === uid); return !!(s && s.reachable); }
    if (r.kind.walkable) { const reach = paths.reach(); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (reach[y * grid.W + x] >= 0) return true; return false; }
    return true;
  }

  function cssOf(x, y, z = 0) { const [sx, sy] = camera.tileToCss(x, y, z); return { sx, sy }; }

  // ---------------------------------------------------------------- public api
  const api = {
    grid, paths, camera, iso, logic,
    get agents() { return agents; },
    get tool() { return tool; },
    get toolRot() { return toolRot; },
    get ghost() { return ghost; },
    get selected() { return selected; },
    get flash() { if (flash && performance.now() - flash.t0 > flash.dur) flash = null; return flash; },
    spots, flashNear, focusBuild, cancelCameraAnim, motionMode,
    /** true while a time-sliced valid-spot scan is running (spots() then returns the previous result or null) */
    get spotsPending() { return !!spotJob; },
    get undoable() { return api.canUndo(); },
    defOf, kindOf,
    get catalog() { return catalog; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    attach(g) {
      game = g; bus = g.bus;
      agents = createAgents({ grid, paths, bus, getState, logic, cap: cap || agentCapDefault(), worldApi: () => api });
      sync('attach');
      bus.on('action', () => sync('action'));
      bus.on('state:changed', (p) => { const r = p && p.reason; if (r && r !== 'tick' && r !== 'catchup') sync(r); });
      bus.on('save:imported', () => { agents.clear(); sync('import'); api.fit(); });
      bus.on('save:reset', () => { agents.clear(); undoRec = null; sync('reset'); while (camera.rot) api.rotateView(1); api.startView(); });   // new game = default view
      const playSecs = () => { const c = logic && logic.CONTENT && logic.CONTENT.config; return (c && c.match && c.match.play) || 30; };
      bus.on('matchday:start', (p) => { if (crowdLock) return; sync('matchday'); agents.start({ duration: playSecs(), ...(p || {}) }); });
      bus.on('matchday:end', () => { if (!crowdLock) agents.end(); });
      bus.on('offline', () => agents.clear());
      bus.on('camera:changed', () => { if (viewReady) view.save(); });
      bus.on('place:invalid', (p) => { if (p && p.x != null && tool && tool !== 'bulldoze' && tool !== 'land' && tool !== 'move') flashNear(p.x, p.y); });
    },
    /** Called by the engine after each logic tick. */
    step(dt) {
      if (!agents) return;
      if (grid.building > 0) sync('build');          // construction finishing changes walkability/reachability
      if (dt > 30) { agents.clear(); return; }
      agents.step(dt);
    },
    sync,
    /** Debug/perf: run a crowd of `attendance` fans for `duration` s regardless of LOGIC's schedule (null → release). */
    debugCrowd(attendance, duration = 60) {
      if (attendance == null) { crowdLock = false; agents.end(); return; }
      crowdLock = true; agents.start({ attendance, duration });
    },

    // queries for LOGIC/UI
    reachableSeats: () => paths.reachableSeats(),
    totalSeats: () => paths.totalSeats(),
    services: () => paths.services().map(({ uid, id, type, rate, price, reachable }) => ({ uid, id, type, rate, price, reachable })),
    entrances: () => paths.spawns().map((s) => ({ uid: s.uid, id: s.rec.id, x: s.rec.x, y: s.rec.y, connected: s.tiles.length > 0 })),
    countOf: (id) => { let n = 0; for (const r of grid.pieces.values()) if (r.id === id) n++; return n; },
    pieces: () => [...grid.pieces.values()].map((r) => r.src),
    pieceAt: (x, y) => { const t = grid.top(x, y); return t ? t.src : null; },
    occupied: (x, y) => grid.occupants(x, y).map((r) => r.src),
    owned: (x, y) => grid.owns(x, y),
    plotAt: (x, y) => grid.plotInfo(x, y),
    topZ: (x, y, w, h) => grid.topZ(x, y, w, h),
    isReachable,
    agentStats: () => (agents ? agents.summary() : { active: 0, walking: 0, seated: 0, queued: 0, represented: 0, weight: 1, servedByType: {}, thoughts: {} }),
    drainSpending: () => (agents ? agents.drainSpending() : 0),
    fill: (uid) => (agents ? agents.fill(uid) : 0),
    checkPlace: (id, x, y, rot = 0) => check(id, x, y, rot),

    // tools
    setTool, rotateTool, select, bulldoze, undo, buyLand,
    upgrade, upgradePlan, upgradeScope, upgradeSelected,
    // stand sizes (one card per family; the place bar / [ ] pick the module length)
    setToolSize, cycleToolSize,
    get toolId() { return toolId(); },
    gaps: () => standGaps().map(({ cells, ...g }) => ({ ...g, pieces: cells.map((c) => c.id) })),
    fillGap,
    get toolSizes() { const zs = sizesOf(tool); if (!zs) return null; const cur = toolId(); return zs.map((z) => ({ n: z.n, id: z.id, seats: z.def.seats, cost: placeCost(z.id), current: z.id === cur })); },
    // move tool (Verschieben)
    get moving() { return mv ? { roots: mv.roots.slice(), uids: mv.all.slice(), count: mv.all.length, ok: mv.ok, reason: mv.reason, rot: mv.k, anchor: mv.anchor.slice(), grab: (() => { const [W, H] = mvDims(); return [Math.min(mv.grab[0], W - 1), Math.min(mv.grab[1], H - 1)]; })(), planeZ: mv.planeZ, same: !!(ghost && ghost.same) } : null; },
    get hidden() { return hidden; },
    startMove: (uids) => { if (tool !== 'move') setTool('move'); return moveStart(Array.isArray(uids) ? uids : [uids]); },
    moveStart: (uids, o) => moveStart(Array.isArray(uids) ? uids : [uids], o),
    moveToTile, moveRotate, moveDrop, moveCancel, longPress,
    move: (uid, x, y, rot) => moveTo(uid, x | 0, y | 0, rot),
    moveSelection: () => { const g = ghost && ghost.tool === 'move' && ghost.marquee ? ghost : null; return { holding: !!mv, marked: g ? g.victims.length : 0, roots: g ? g.roots.slice() : [] }; },
    place: (id, x, y, rot = 0) => placeMany(id, [{ x, y }], rot & 3),
    placeLine: (id, x0, y0, x1, y1, rot = 0) => { const d = defOf(id); return d ? placeMany(id, lineCells(d, x0, y0, x1, y1, rot & 3), rot & 3) : { ok: false }; },
    canUndo: () => { if (undoRec && undoRec.type === 'removeMany') return removeManyUndoable(); const c = logicCanUndo(); return c == null ? !!undoRec : c; },
    rotateView(k = 1) { camera.rotate(k > 0 ? 1 : -1); notify({ type: 'view' }); emit('view:rotated', { rot: camera.rot }); emit('camera:changed', { zoom: camera.zoom, rot: camera.rot }); },
    zoomBy(f) { camera.zoomAt(f); emit('camera:changed', { zoom: camera.zoom, rot: camera.rot }); },
    /** Animated zoom by f (anchor: o.px/o.py CSS, else the selection if on screen, else the stage centre). */
    zoomSmooth(f, o) { cancelAnimationFrame(camAnim); clearTimeout(focusBuild.t); return view.zoomBy(f, o); },
    zoomHold(dir) { cancelCameraAnim(); view.hold(dir); },
    zoomRelease() { return view.release(); },
    fitSmooth() { cancelCameraAnim(); view.fit(); },
    resetView() { cancelCameraAnim(); view.reset(); },
    get view() { return view; },
    // Vogelperspektive (3D only; js/world/view.js tiltTo): tilt 0 = iso, 1 = top-down (north up at view rotation 0)
    get canTopDown() { return !!camera.tiltable; },
    get topDown() { return view.tiltGoal > 0.5; },
    get tilt() { return camera.tilt; },
    setTopDown(on, o = {}) { cancelAnimationFrame(camAnim); clearTimeout(focusBuild.t); view.stop(); return view.tiltTo(on ? 1 : 0, o.instant ? 0 : 400); },
    toggleTopDown(o = {}) { return api.setTopDown(!api.topDown, o); },
    tiltBy(d) { return view.tiltBy(d); },
    /** Boot: restore state.settings.view (zoom, centre tile, rotation); false → caller fits. Enables persistence. */
    restoreView() { viewReady = true; return view.restore((k) => { for (let i = 0; i < k; i++) api.rotateView(1); }); },
    centerOn(x, y) { camera.centreOn(x, y); emit('camera:changed', { zoom: camera.zoom, rot: camera.rot }); },
    centreOn(x, y) { api.centerOn(x, y); },
    /** Fit the built area (pieces + pitch, padded; never below a readable zoom), the owned land ('land') or the whole map (true). */
    fit(what) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (ax, ay, bx, by) => { x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by); };
      if (!what) {
        for (const r of grid.pieces.values()) add(r.x, r.y, r.x + r.w, r.y + r.h);
        if (grid.pitch) add(grid.pitch.x, grid.pitch.y, grid.pitch.x + grid.pitch.w, grid.pitch.y + grid.pitch.h);
        if (isFinite(x0)) { x0 -= 3; y0 -= 3; x1 += 3; y1 += 3; }
      }
      if (what === 'land' || (!what && !isFinite(x0))) for (const k of grid.owned) { const [px, py] = k.split(',').map(Number); add(px * grid.plot, py * grid.plot, (px + 1) * grid.plot, (py + 1) * grid.plot); }
      if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = grid.W; y1 = grid.H; }
      camera.fitRect(Math.max(0, x0), Math.max(0, y0), Math.min(grid.W, x1), Math.min(grid.H, y1));
      if (!what && camera.zoom < 0.45) camera.zoomAt(0.45 / camera.zoom);
      emit('camera:changed', { zoom: camera.zoom, rot: camera.rot });
    },
    /** First look at a new game: the building plot with its path at the touchline. Anything bigger → fit(). */
    startView() {
      const built = [...grid.pieces.values()], p = grid.pitch;
      if (!p || !built.length || built.length > 12) return api.fit();
      const x0 = Math.min(...built.map((r) => r.x)), x1 = Math.max(...built.map((r) => r.x + r.w)), y0 = Math.min(...built.map((r) => r.y)), y1 = Math.max(...built.map((r) => r.y + r.h));
      camera.fitRect(x0 - 3, y0 - 4, x1 + 3, y1 + 1);
      if (camera.zoom > 0.75) camera.zoomAt(0.75 / camera.zoom);
      emit('camera:changed', { zoom: camera.zoom, rot: camera.rot });
    },
    toScreenPx: (x, y, z = 0) => camera.tileToCss(x, y, z),
    tileAtPx: (px, py) => tileAt(px, py),
    pickPiece: (px, py) => { const r = pickPiece(px, py); return r ? r.src : null; },
    installInput(el) { return installInput(el, { camera, world: api, bus }); },
    _lineCells: lineCells,
  };
  // pointer-level controller (hover/drag/tap) lives on the api too
  Object.defineProperties(api, Object.getOwnPropertyDescriptors(world));
  return api;
}
