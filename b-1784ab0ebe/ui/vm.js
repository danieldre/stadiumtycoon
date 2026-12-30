// View-Model v2: liest LOGIC (select.*, CATALOG, TIERS, SHOP) und ENGINE (game.world) defensiv
// und liefert der UI immer dieselben, flachen Strukturen. Fehlt etwas, gibt es sinnvolle Standardwerte.
import { catOf, CATS } from './icons.js';

const safe = (f, d) => { try { const v = f(); return v == null ? d : v; } catch { return d; } };

export function createVM(game, logic) {
  logic = logic || game.logic || {};
  const world = () => game.world || null;
  const sel = (name, ...a) => safe(() => (game.sel ? game.sel(name, ...a) : logic.select?.[name]?.(game.state, ...a)), null);
  const catalogAll = () => logic.CATALOG || logic.CONTENT?.CATALOG || [];
  const byId = () => { const m = vm._byId; if (m && m.src === catalogAll()) return m.map; const map = new Map(catalogAll().map((d) => [d.id, d])); vm._byId = { src: catalogAll(), map }; return map; };

  const vm = {
    logic,
    state: () => game.state,
    item: (id) => vm.catalog().flatMap((c) => c.items).find((i) => i.id === id) || null,
    def: (id) => byId().get(id) || null,
    money: () => game.state?.money ?? 0,

    tier() {
      const T = logic.TIERS || logic.CONTENT?.TIERS || [];
      const i = game.state?.tier ?? 0;
      const t = sel('tier') || T[i] || {};
      const next = sel('nextTier') || T[i + 1] || null;
      return { index: typeof t.index === 'number' ? t.index : i, count: T.length || null, name: t.name || 'Dein Platz', flavour: t.flavour || t.flavor || '', next };
    },

    goal() {
      const g = sel('goalProgress', world()) || {};
      const value = +g.value || 0, target = +g.target || 0;
      const pct = g.pct != null ? Math.max(0, Math.min(1, g.pct)) : target ? Math.min(1, value / target) : 0;
      const tier = vm.tier();
      const unit = g.unit || ({ seats: target === 1 ? 'Platz' : 'Plätze', attendance: 'Fans', revenue: '€', covered: 'überdacht' }[g.type] || '');
      return { label: g.label || (target ? `Ziel: ${target}` : 'Alles erreicht'), value, target, pct, unit, type: g.type, done: !target || pct >= 1, nextName: tier.next?.name || null, hint: g.hint || null };
    },

    stats() {
      const s = sel('stats') || {};
      const w = world();
      const ag = safe(() => w.agentStats(), {});
      const m = game.state?.match || {};
      const ms = sel('matchStatus') || {};
      const running = ms.phase ? ms.phase === 'play' || ms.phase === 'live' : !!(s.matchRunning ?? m.running);
      return {
        matchLabel: ms.label || null, waiting: !!ms.waiting, canKickoff: ms.canKickoff ?? !running,
        seats: s.seats ?? safe(() => w.reachableSeats(), 0),
        totalSeats: s.totalSeats ?? safe(() => w.totalSeats(), 0),
        fans: ag.represented ?? s.attendance ?? 0,
        matchRunning: running,
        nextMatchIn: !running && ms.left != null ? ms.left : s.nextMatchIn ?? null,
        playLeft: running ? ms.left ?? null : null, score: ms.score || m.score || null,
        matchT: s.matchT ?? null, matchLen: s.matchLen ?? ms.len ?? null, matchNo: ms.no ?? s.matchNo ?? m.no ?? m.n ?? 0, pauseLen: ms.pauseLen ?? null,
        opponent: s.opponent || null,
        ticketPrice: s.price ?? s.ticketPrice ?? game.state?.ticketPrice ?? 0, autoPrice: s.autoPrice ?? game.state?.autoPrice ?? false,
        refPrice: s.refPrice ?? null,
        perMatch: s.perMatch ?? s.revenuePerMatch ?? null,
        incomePerMin: s.incomePerMin ?? (s.perSecond ? s.perSecond * 60 : null), limiterText: s.limiterText || null, moodText: s.moodText || null,
        lastMatch: s.lastMatch || game.state?.lastMatch || vm._lastMatch || null,
        mood: s.mood ?? null,
        staff: s.staff || null,
        thoughts: ag.thoughts || {},
        raw: s,
      };
    },

    /** Katalog gruppiert nach UI-Kategorie (Reihenfolge = CATS). Jedes Item: {def, id, name, cost, unlocked, affordable, lockText, stat, isNew} */
    catalog() {
      const money = vm.money(), state = game.state || {};
      // night_ux: LOGIC's catalogFor (prices, lock texts, summaries of ~150 cards) only changes with tier / world / shop /
      // seen – memoised on that; money only flips `affordable`, recomputed here (was 30–45 ms per refresh 4× throttled)
      const w = state.world || {}, shopK = state.shop ? JSON.stringify(state.shop) : '', seenN = state.seen ? Object.keys(state.seen).length : 0;
      const ck = [state.tier, w.rev, (w.pieces || []).length, shopK, seenN].join('|');
      let list;
      if (vm._catK === ck && vm._catL) { list = vm._catL; for (const r of list) if (r.unlocked !== undefined && (r.minCost != null || r.cost != null)) r.affordable = !!r.unlocked && money >= (r.minCost ?? r.cost); }
      else { list = sel('catalogFor') || catalogAll().map((d) => ({ ...d })); vm._catK = ck; vm._catL = list; }
      const groups = new Map();
      const lcats = sel('categories') || logic.CATEGORIES || [];
      for (const raw of list) {
        const def = vm.def(raw.id) || raw;
        if (raw.hidden || def.hidden || def.removable === false && def.cat === 'pitch' && !raw.buildable) continue;
        const cost = raw.price ?? raw.cost ?? safe(() => logic.rules.placeCost(state, raw.id), def.cost) ?? 0;
        const unlocked = raw.unlocked !== false && !raw.locked;
        const c = catOf(def);
        const item = {
          def: { ...def, ...raw }, id: raw.id, name: raw.name || def.name || raw.id, cost, unlocked,
          affordable: raw.affordable ?? money >= cost,
          lockText: raw.lockText || raw.unlockText || (raw.unlockNode ? 'im Laden' : null) || (raw.unlockTier != null ? `ab Stufe ${raw.unlockTier + 1}` : def.unlock?.tier != null ? `ab Stufe ${def.unlock.tier + 1}` : def.unlock?.node ? 'im Laden' : 'gesperrt'),
          stat: raw.summary || statLine(def, raw), desc: raw.desc || def.desc || '', isNew: !!raw.isNew, count: raw.count ?? null, soldOut: !!raw.soldOut,
        };
        if (!groups.has(c.id)) { const lc = lcats.find((x) => x.id === c.id || x.id === def.cat); groups.set(c.id, { ...c, title: lc?.name || c.name, items: [] }); }
        groups.get(c.id).items.push(item);
      }
      const order = CATS.map((c) => c.id);
      return [...groups.values()].sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99))
        .map((g) => { g.items.sort((a, b) => (b.unlocked - a.unlocked) || (a.unlocked ? a.cost - b.cost : 0)); g.affordable = g.items.some((i) => i.unlocked && i.affordable); g.hasUnlocked = g.items.some((i) => i.unlocked); return g; });
    },

    /** Skill-Baum: {cols:[{id,name,color}], nodes:[{id,col,row,name,desc,cost,state,level,max,requires,effect,preview}], canBuyAny} */
    shop() {
      const tree = sel('shopTree');
      const nodesSrc = (tree && (tree.nodes || (Array.isArray(tree) ? tree : null))) || logic.SHOP || logic.CONTENT?.SHOP || [];
      const owned = game.state?.shop || {};
      const money = vm.money();
      const colsSrc = tree?.cols || tree?.columns || logic.SHOP_COLS || logic.SHOP_COLUMNS || logic.CONTENT?.SHOP_COLUMNS || null;
      const defaults = ['Bauen', 'Tribünen', 'Komfort', 'Gastro', 'Personal', 'Einnahmen', 'Verkehr', 'Spektakel'];
      const colIdx = new Map(); const cols = [];
      for (const n of nodesSrc) {
        const key = n.col;
        if (!colIdx.has(key)) {
          const meta = Array.isArray(colsSrc) ? (typeof key === 'number' ? colsSrc[key] : colsSrc.find((c) => c.id === key)) : null;
          colIdx.set(key, cols.length);
          cols.push({ id: key, name: (meta && (meta.name || meta)) || (typeof key === 'string' ? cap(key) : defaults[key] || `Spalte ${key + 1}`), color: COLVAR[meta?.color] || (meta?.color && meta.color[0] === '#' ? meta.color : null), order: typeof key === 'number' ? key : Array.isArray(colsSrc) ? colsSrc.findIndex((c) => c.id === key) : cols.length });
        }
      }
      cols.sort((a, b) => a.order - b.order); cols.forEach((c, i) => { colIdx.set(c.id, i); c.color = c.color || `var(--col-${(i % 6) + 1})`; });
      const nodes = nodesSrc.map((n) => {
        const lvl = n.level ?? (n.owned === true ? 1 : typeof owned[n.id] === 'number' ? owned[n.id] : owned[n.id] ? 1 : 0);
        const max = n.max ?? n.maxLevel ?? 1;
        const reqOk = n.available ?? (n.requires || []).every((r) => (typeof owned[r] === 'number' ? owned[r] > 0 : !!owned[r]));
        const cost = n.price ?? n.cost ?? 0;
        let state = n.state;
        if (!state && (n.status || n.maxed != null)) state = n.maxed || lvl >= max ? (max > 1 ? 'max' : 'bought') : n.status === 'locked' ? 'locked' : n.affordable ? 'affordable' : 'available';
        if (!state) state = lvl >= max ? (max > 1 ? 'max' : 'bought') : !reqOk ? 'locked' : money >= cost ? 'affordable' : 'available';
        if (state === 'owned') state = 'bought';
        return { ...n, col: colIdx.get(n.col), row: n.row ?? 0, cost, level: lvl, max, state, requires: n.requires || [], preview: n.preview || null };
      });
      const spent = nodes.reduce((a, n) => a + (n.spent ?? (n.level ? n.cost * n.level : 0)), 0);
      return { title: tree?.title || logic.SHOP_TITLE || 'Laden', cols, nodes, canBuyAny: tree?.anyAffordable ?? tree?.canBuyAny ?? nodes.some((n) => n.state === 'affordable'), spent: tree?.spent ?? spent, statLabel: tree?.statLabel || null, stats: tree?.stats || null };
    },

    staff() {
      const st = vm.stats().staff || sel('staff') || null;
      const cfg = logic.STAFF || logic.CONTENT?.STAFF || logic.config?.STAFF || null;
      const have = game.state?.staff || {};
      if (Array.isArray(st)) return st;
      const src = st && typeof st === 'object' ? st : cfg || { ordner: { name: 'Ordner' }, reinigung: { name: 'Reinigung' }, techniker: { name: 'Techniker' } };
      return Object.entries(src).map(([id, s]) => ({ id, name: s.name || cap(id), desc: s.desc || '', n: s.n ?? s.count ?? have[id] ?? 0, need: s.need ?? null, wage: s.wage ?? null }));
    },

    canUndo: () => safe(() => world().canUndo(), false),
  };
  return vm;
}

function statLine(def, raw) {
  if (raw.statText) return raw.statText;
  if (def.seats) return `+${def.seats} ${def.seats === 1 ? 'Platz' : 'Plätze'}`;
  const sv = def.service;
  if (sv) { const t = { food: 'Essen', drink: 'Getränke', toilet: 'Toiletten', merch: 'Fanartikel', medical: 'Erste Hilfe', ticket: 'Tickets' }[sv.type] || cap(sv.type || ''); return `${t}${sv.rate ? ' · ' + (Math.round(sv.rate * 10) / 10).toLocaleString('de-DE') + '/s' : ''}`; }
  if (def.walkable || def.cat === 'path') return 'Fans laufen hier';
  if (def.entrance) return 'Fans kommen hier rein';
  if (def.transit) return 'Bringt mehr Fans';
  if (def.capacity) return `+${def.capacity} Fans`;
  return def.desc || def.flavour || '';
}
const COLVAR = { sky: 'var(--col-1)', mint: 'var(--col-2)', rose: 'var(--col-3)', pink: 'var(--col-3)', peach: 'var(--col-4)', lilac: 'var(--col-5)', gold: 'var(--col-6)' };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
