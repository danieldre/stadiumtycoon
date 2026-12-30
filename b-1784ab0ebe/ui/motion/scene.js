// Scene index: reads game.state.world.pieces + LOGIC CATALOG (read-only) and classifies pieces for ambient FX.
// Rebuilt (debounced) on piece:placed/removed, land:bought, state load. Never mutates state.
const RX = {
  kiosk: /wurst|grill|bier|beer|kiosk|brezel|pretzel|food|imbiss|snack|gastro|stand_food|cafe|kaffee|pommes/i,
  smoke: /wurst|grill|bbq|pommes/i,
  flag: /flag|fahne|wimpel|banner|pennant/i,
  mast: /flood|flut|light|mast|licht/i,
  entrance: /entrance|eingang|turnstile|drehkreuz|gate|einlass|ticket|kasse|bus|tram|train|bahn|station|parking|park/i,
  seat: /seat|sitz|chair|stuhl|bank|bench|tribune|tribüne|stand(?!_food)|row|reihe|block|vip|loge/i,
  pitch: /pitch|spielfeld|rasen|platz|goal(?!s)|tor$/i,
};

export function createScene(game, L) {
  let defs = null, defsSrc = null;
  function catalog() {
    const c = L()?.CATALOG; if (c === defsSrc && defs) return defs;
    defsSrc = c; defs = new Map();
    if (Array.isArray(c)) c.forEach((d) => d && d.id != null && defs.set(String(d.id), d));
    else if (c && typeof c === 'object') for (const [k, d] of Object.entries(c)) defs.set(String(d?.id ?? k), { id: k, ...d });
    return defs;
  }
  const def = (id) => (id == null ? null : catalog().get(String(id)) || null);
  /** footprint in grid tiles for a placed piece / event payload. Payload w/h (ENGINE) and footprint (LOGIC fpOf)
   *  are already rotated; only the catalog footprint gets swapped for odd rot. */
  function footprint(p) {
    const d = def(p?.id) || {};
    let w, h;
    if (p?.w != null && p?.h != null) { w = p.w; h = p.h; }
    else if (Array.isArray(p?.footprint)) [w, h] = p.footprint;
    else { [w, h] = Array.isArray(d.footprint) ? d.footprint : [1, 1]; if ((p?.rot | 0) % 2 === 1) [w, h] = [h, w]; }
    w = +w || 1; h = +h || 1;
    const height = +(p?.height ?? d.height ?? (RX.mast.test(p?.id) ? 4 : 1)) || 1;
    return { x: +p?.x || 0, y: +p?.y || 0, z: +p?.z || 0, w, h, height, rot: p?.rot | 0, def: d, piece: p };
  }
  // Catalog data first (service.type, seats, tags, cat, entrance/transit flags); id regexes only as a fallback.
  const kindOf = (id, d) => {
    const sid = String(id ?? ''), st = d?.service?.type || '', cat = String(d?.cat || ''), tags = Array.isArray(d?.tags) ? d.tags : [];
    const known = !!d && (d.cat != null || d.service || d.tags);
    return {
      kiosk: st === 'food' || st === 'drink' || /kiosk|catering|gastro/.test(st) || (!known && RX.kiosk.test(sid)),
      smoke: /grill|wurst|curry|bbq|pommes|imbiss/i.test(sid),
      flag: /fahne|flag|wimpel|banner/i.test(sid) || tags.includes('flag'),
      mast: /flut|flood|funzel|mast|licht/i.test(sid) && (cat === 'technik' || cat === 'tech' || !known),
      entrance: !!(d?.entrance || d?.transit) || st === 'entrance' || st === 'transit' || cat === 'verkehr' || cat === 'entrance' || cat === 'transit'
        || /gartentor|drehkreuz|einlass|kasse|stadiontor|eingang|entrance|turnstile|gate$/i.test(sid),
      seat: d?.seats > 0 || tags.includes('seat') || (!known && RX.seat.test(sid)),
      pitch: cat === 'pitch' || /^pitch$|spielfeld/i.test(sid),
    };
  };
  const out = { seats: [], kiosks: [], flags: [], masts: [], entrances: [], pitch: null, bounds: { x: 0, y: 0, w: 16, h: 16 }, count: 0, version: 0 };
  function pieces() { const w = game?.state?.world; return Array.isArray(w?.pieces) ? w.pieces : Array.isArray(game?.state?.pieces) ? game.state.pieces : []; }
  function rebuild() {
    const list = pieces(); out.seats = []; out.kiosks = []; out.flags = []; out.masts = []; out.entrances = []; out.pitch = null;
    for (const p of list) {
      const f = footprint(p); const k = kindOf(p.id, f.def); const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
      if (k.kiosk) out.kiosks.push({ x: cx, y: cy, z: f.z + f.height + 0.15, kind: k.smoke ? 'smoke' : 'steam', uid: p.uid });
      else if (k.seat) {
        // one crowd point per tile (stacked tiers raise z), capped later
        const seats = +(f.def?.seats) || f.w * f.h; const per = Math.max(1, Math.round(seats / (f.w * f.h)));
        for (let i = 0; i < f.w; i++) for (let j = 0; j < f.h; j++) out.seats.push({ x: f.x + i + 0.5, y: f.y + j + 0.5, z: f.z + Math.min(f.height, 3) * 0.6, n: per });
      }
      if (k.flag) out.flags.push({ x: cx, y: cy, z: f.z + f.height, uid: p.uid });
      if (k.mast) out.masts.push({ x: cx, y: cy, z: f.z + f.height, uid: p.uid });
      if (k.entrance) out.entrances.push({ x: cx, y: cy + f.h / 2 + 0.5, uid: p.uid });
      if (k.pitch && !out.pitch) out.pitch = { x: cx, y: cy };
    }
    const w = game?.state?.world; const W = +(w?.w ?? w?.width) || 0, H = +(w?.h ?? w?.height) || 0;
    if (W && H) out.bounds = { x: 0, y: 0, w: W, h: H };
    else if (list.length) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of list) { const f = footprint(p); x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y); x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h); } out.bounds = { x: x0 - 2, y: y0 - 2, w: x1 - x0 + 4, h: y1 - y0 + 4 }; }
    const P = w?.pitch || L()?.CONTENT?.config?.pitch;
    if (P && P.w) out.pitch = { x: P.x + P.w / 2, y: P.y + P.h / 2 };
    if (!out.pitch) out.pitch = { x: out.bounds.x + out.bounds.w / 2, y: out.bounds.y + out.bounds.h / 2 };
    // FX bounds = owned land if known (plots "px,py"), else the whole map
    const plots = Array.isArray(w?.plots || w?.owned) ? (w.plots || w.owned) : null; const ps = +(w?.plot) || 8;
    if (plots && plots.length && (typeof plots[0] === 'string' || Array.isArray(plots[0]))) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const k of plots) { const [px, py] = typeof k === 'string' ? k.split(',').map(Number) : k; x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px + 1); y1 = Math.max(y1, py + 1); }
      out.bounds = { x: x0 * ps, y: y0 * ps, w: (x1 - x0) * ps, h: (y1 - y0) * ps };
    }
    out.building = list.filter((p) => p.build > 0).map((p) => ({ p, f: footprint(p) }));
    // cap crowd points (wave cost is per point per frame): evenly subsample
    const MAX = 700; if (out.seats.length > MAX) { const step = out.seats.length / MAX; out.seats = Array.from({ length: MAX }, (_, i) => out.seats[Math.floor(i * step)]); }
    out.count = list.length; out.version++;
    return out;
  }
  let t = 0;
  const schedule = (ms = 250) => { clearTimeout(t); t = setTimeout(rebuild, ms); };
  rebuild();
  return { get: () => out, rebuild, schedule, def, footprint, kindOf, RX, destroy: () => clearTimeout(t) };
}
