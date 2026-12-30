// Fan agent sim: spawn at entrances/transit → walk paths → seat → (queue at services, pay) → leave.
// Individual agents up to a cap; above it each agent represents `weight` fans (aggregate flow with representative agents).
// Seated fans are not drawn as agents: they become seat "fill" which the renderer bakes into the static layer.
const SPEED = 1.5;               // tiles per second
const THOUGHT_EVERY = 1.6;       // s between sampled thought events
const EVENT_SAMPLE_BASE = 40;    // ≈ events per wave: few fans → every event, crowds → sampled
const SHIRTS = 8;

const FALLBACK_THOUGHTS = {
  noSeat: ['Ich finde keinen Platz!', 'Alles voll hier …', 'Wo soll ich sitzen?'],
  noPath: ['Wie komme ich da hin?', 'Kein Weg zu den Plätzen!'],
  queue: { food: 'Lange Schlange am Kiosk', drink: 'Ewig warten aufs Bier', toilet: 'Lange Schlange am Klo', merch: 'Der Fanshop ist so voll', _: 'Das dauert ja ewig …' },
  noService: { food: 'Ich hab Hunger, aber hier gibt\'s nix!', drink: 'Durst! Wo ist der Bierstand?', toilet: 'Wo ist hier ein Klo?!', merch: 'Ich will einen Schal!', _: 'Hier fehlt was …' },
  happy: ['Super Stimmung!', 'Toller Platz!', 'Lecker!', 'Was für ein Spiel!'],
  pricey: ['Zu teuer!'],
};
const pick = (a, r) => a[Math.floor(r() * a.length) % a.length];

export function createAgents({ grid, paths, bus, getState, logic, cap = 600, rand = Math.random, worldApi = () => null }) {
  const agents = [];
  const occ = new Map();       // uid -> seated weight
  const reserved = new Map();  // uid -> reserved weight (walking to it)
  const queues = new Map();    // 'uid:type' -> [agent]
  const svcTimer = new Map();  // 'uid:type' -> progress
  const fillBucket = new Map();// uid -> last emitted bucket (0..8)
  const fillDirty = new Set();
  let nextId = 1, version = -1;
  let match = null;            // {attendance, weight, toSpawn, spawnRate, acc, t, duration, ending}
  let thoughtCD = 0;
  const stats = { spawned: 0, seated: 0, left: 0, turnedAway: 0, served: 0, spent: 0, spentSinceDrain: 0, servedByType: {}, thoughts: {}, stepMs: 0 };
  const emit = (n, p) => bus && bus.emit(n, p);
  let EVENT_SAMPLE = 1;
  const resample = () => { EVENT_SAMPLE = Math.min(1, EVENT_SAMPLE_BASE / Math.max(1, agents.length + (match ? match.toSpawn : 0))); };

  const W = () => grid.W;
  const tileXY = (i) => [i % grid.W, (i / grid.W) | 0];

  function setCap(c) { cap = Math.max(20, c | 0); }

  function bucketOf(uid) { const info = paths.seatInfo(uid); if (!info || !info.seats) return 0; return Math.min(8, Math.round(8 * (occ.get(uid) || 0) / info.seats)); }
  function touchFill(uid) { const b = bucketOf(uid); if (fillBucket.get(uid) !== b) { fillBucket.set(uid, b); fillDirty.add(uid); } }
  function addOcc(map, uid, w) { const v = (map.get(uid) || 0) + w; if (v <= 1e-6) map.delete(uid); else map.set(uid, v); }

  function thought(a, kind, sub, force) {
    let text = null;
    if (kind === 'ambient') {
      // LOGIC knows the venue-wide mood drivers (prices, dirt, rain, comfort…): fanThought(state, r, world) → {text} | string
      try { const f = logic && logic.select && logic.select.fanThought; if (typeof f === 'function') { const r = f(getState(), rand(), worldApi()); text = r && (typeof r === 'string' ? r : r.text); if (r && r.good === false) a.mood -= 0.03; } } catch {}
      if (!text) return;
    }
    if (!text) {
      const T = FALLBACK_THOUGHTS[kind];
      text = Array.isArray(T) ? pick(T, rand) : T && typeof T === 'object' ? (T[sub] || T._) : null;
    }
    if (!text) return;
    stats.thoughts[text] = (stats.thoughts[text] || 0) + (a.weight || 1);
    if (force || thoughtCD <= 0) {
      thoughtCD = THOUGHT_EVERY; a.thought = text; a.thoughtT = 3.5;
      emit('fan:thought', { id: a.id, text, kind, x: a.x, y: a.y, mood: a.mood });
    }
  }

  function chooseSeat() {
    const seats = paths.seats();
    let total = 0; const cands = [];
    for (const [uid, info] of seats) {
      if (!info.reachable) continue;
      const free = info.seats - (occ.get(uid) || 0) - (reserved.get(uid) || 0);
      if (free > 1e-6) { cands.push([uid, info, free]); total += free; }
    }
    if (!cands.length) return null;
    let r = rand() * total;
    for (const c of cands) { r -= c[2]; if (r <= 0) return c; }
    return cands[cands.length - 1];
  }

  function spawnOne(weight) {
    const sp = paths.spawns().filter((s) => s.tiles.length);
    if (!sp.length) { stats.turnedAway += weight; return null; }
    const s = sp[Math.floor(rand() * sp.length)];
    const start = s.tiles[Math.floor(rand() * s.tiles.length)];
    const [sx, sy] = tileXY(start);
    const a = { id: nextId++, x: sx + 0.5, y: sy + 0.5, z: 0, px: sx + 0.5, py: sy + 0.5, ox: (rand() - 0.5) * 0.56, oy: (rand() - 0.5) * 0.56,
      mode: 'walk', goal: 'seat', route: null, ri: 0, seg: 0, seatUid: null, seat: null, access: -1, spawnUid: s.uid, startTile: start,
      weight, mood: 0.7 + rand() * 0.2, shirt: Math.floor(rand() * SHIRTS), speed: SPEED * (0.8 + rand() * 0.4), step: rand(),
      needT: match && match.duration ? (rand() < 0.7 ? match.duration * (0.25 + rand() * 0.45) : Infinity) : 8 + rand() * 40, svcUid: null, wait: 0, thought: null, thoughtT: 0, dir: 'S', idle: 0 };
    stats.spawned += weight;
    const seat = chooseSeat();
    if (!seat) {
      stats.turnedAway += weight; a.mood -= 0.35; a.goal = 'exit'; a.idle = 1.5;
      thought(a, paths.totalSeats() > paths.reachableSeats() ? 'noPath' : 'noSeat', null, true);
      a.route = [start]; a.ri = 0;
    } else {
      const [uid, info, free] = seat;
      const w = Math.min(weight, free); a.weight = w; addOcc(reserved, uid, w);
      a.seatUid = uid; a.access = info.access;
      const r = grid.pieces.get(uid);
      a.seat = [r.x + 0.2 + rand() * (r.w - 0.4), r.y + 0.2 + rand() * (r.h - 0.4), r.z + r.height];
      a.route = paths.routeTo(paths.spawnField(s.uid), info.access) || [start];
      hurry(a, 0.45);
    }
    agents.push(a);
    if (rand() < EVENT_SAMPLE) emit('fan:spawn', { id: a.id, x: a.x, y: a.y, weight: a.weight });
    return a;
  }

  const holdsReservation = (a) => a.seatUid && a.mode !== 'seat' && a.goal !== 'exit' && a.mode !== 'leave';
  /** Matchdays are short: scale walking speed so the route fits into `share` of the remaining match time. */
  function hurry(a, share) {
    const len = (a.route ? a.route.length : 0) + 2;
    const left = match && match.duration ? Math.max(4, (match.duration - match.t) * share) : 30;
    a.speed = Math.min(14, Math.max(SPEED * (0.8 + rand() * 0.4), len / left));
  }
  const keyOf = (a) => a.svcUid + ':' + a.svcType;

  function remove(a, idx) {
    if (a.mode === 'seat') { addOcc(occ, a.seatUid, -a.weight); touchFill(a.seatUid); }
    else if (holdsReservation(a)) addOcc(reserved, a.seatUid, -a.weight);
    if (a.mode === 'queue' && a.svcUid) { const q = queues.get(keyOf(a)); if (q) { const j = q.indexOf(a); if (j >= 0) q.splice(j, 1); } }
    agents.splice(idx, 1);
  }

  /** Move along route by dist tiles. Returns true when the route end is reached. */
  function walk(a, dist) {
    const route = a.route; if (!route || !route.length) return true;
    while (dist > 0) {
      if (a.ri >= route.length) return true;
      const [tx, ty] = tileXY(route[a.ri]);
      const gx = tx + 0.5 + a.ox, gy = ty + 0.5 + a.oy;
      const dx = gx - a.x, dy = gy - a.y, d = Math.hypot(dx, dy);
      if (d > 1e-4) a.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : (dy > 0 ? 'S' : 'N');
      if (d <= dist) { a.x = gx; a.y = gy; dist -= d; a.ri++; }
      else { a.x += dx / d * dist; a.y += dy / d * dist; dist = 0; }
    }
    return a.ri >= route.length;
  }

  function goHome(a, fromTile) {
    if (a.mode === 'seat') { addOcc(occ, a.seatUid, -a.weight); touchFill(a.seatUid); }
    else if (holdsReservation(a)) addOcc(reserved, a.seatUid, -a.weight);
    if (a.mode === 'queue' && a.svcUid) { const q = queues.get(keyOf(a)); if (q) { const j = q.indexOf(a); if (j >= 0) q.splice(j, 1); } }
    a.mode = 'leave'; a.goal = 'exit'; a.ri = 0;
    const from = fromTile >= 0 ? fromTile : (Math.floor(a.y) * grid.W + Math.floor(a.x));
    a.route = paths.routeFrom(paths.exitField(), from) || [];
    a.speed = Math.min(14, Math.max(SPEED, (a.route.length + 2) / 7));   // clear out before the next kickoff
  }

  function seatReached(a) {
    addOcc(reserved, a.seatUid, -a.weight); addOcc(occ, a.seatUid, a.weight); touchFill(a.seatUid);
    a.mode = 'seat'; a.x = a.seat[0]; a.y = a.seat[1]; a.route = null; stats.seated += a.weight;
    a.mood = Math.min(1, a.mood + 0.1);
    if (rand() < EVENT_SAMPLE) emit('fan:seated', { id: a.id, x: a.x, y: a.y, z: a.seat[2], uid: a.seatUid });
    if (rand() < 0.04) thought(a, 'happy');
  }

  function wantService(a) {
    const svcs = paths.services().filter((s) => s.reachable);
    const types = ['food', 'drink', 'toilet', 'merch'];
    const have = new Set(svcs.map((s) => s.type));
    const want = rand() < 0.75 && have.size ? pick([...have], rand) : pick(types, rand);
    if (!have.has(want)) { a.mood -= 0.08; thought(a, 'noService', want); a.needT = 30 + rand() * 60; return; }
    const f = paths.serviceField(want);
    const route = paths.routeFrom(f, a.access);
    if (!route || !route.length) { a.needT = 30 + rand() * 60; return; }
    const end = route[route.length - 1];
    const svc = svcs.find((s) => s.type === want && s.access === end) || svcs.find((s) => s.type === want);
    addOcc(occ, a.seatUid, -a.weight); touchFill(a.seatUid);
    const [ax, ay] = tileXY(a.access);
    a.x = ax + 0.5 + a.ox; a.y = ay + 0.5 + a.oy;
    a.mode = 'walk'; a.goal = 'service'; a.svcUid = svc.uid; a.svcType = want; a.route = route; a.ri = 0; a.outRoute = route;
    addOcc(reserved, a.seatUid, a.weight);
    hurry(a, 0.25);
  }

  function step(dt, matchInfo) {
    const t0 = performance.now();
    if (version !== paths.version) onEdit();
    thoughtCD -= dt;
    resample();
    // spawning
    if (match && !match.ending) {
      match.t += dt;
      match.acc += match.spawnRate * dt;
      let n = Math.min(Math.floor(match.acc), match.toSpawn, Math.max(0, cap - agents.length));
      if (n > 0) { match.acc -= n; match.toSpawn -= n; while (n-- > 0) spawnOne(match.weight); }
      if (match.toSpawn <= 0) match.acc = 0;
      if (match.duration && match.t >= match.duration) end();
    }
    const W = grid.W;
    for (let i = agents.length - 1; i >= 0; i--) {
      const a = agents[i];
      a.px = a.x; a.py = a.y;
      if (a.thoughtT > 0) { a.thoughtT -= dt; if (a.thoughtT <= 0) a.thought = null; }
      if (a.idle > 0) { a.idle -= dt; continue; }
      if (a.mode === 'walk' || a.mode === 'leave') {
        a.step = (a.step + dt * a.speed * 1.6) % 1;
        const done = walk(a, a.speed * dt);
        if (!done) continue;
        if (a.mode === 'leave' || a.goal === 'exit') { stats.left += a.weight; if (rand() < EVENT_SAMPLE) emit('fan:left', { id: a.id, x: a.x, y: a.y, mood: a.mood }); remove(a, i); continue; }
        if (a.goal === 'seat') { const r = a.seat; const d = Math.hypot(r[0] - a.x, r[1] - a.y); if (d > 0.05 && dt < 1) { const k = Math.min(1, a.speed * dt / d); a.x += (r[0] - a.x) * k; a.y += (r[1] - a.y) * k; if (k < 1) continue; } seatReached(a); continue; }
        if (a.goal === 'service') { a.mode = 'queue'; a.wait = 0; const k = keyOf(a); const q = queues.get(k) || []; q.push(a); queues.set(k, q); continue; }
        if (a.goal === 'return') { a.goal = 'seat'; a.route = null; continue; }
      } else if (a.mode === 'seat') {
        if (match && !match.ending) { a.needT -= dt; if (a.needT <= 0) wantService(a); else if (thoughtCD <= 0 && rand() < dt * 0.05) thought(a, 'ambient'); }
      } else if (a.mode === 'queue') {
        a.wait += dt; a.mood -= dt * 0.004;
        const q = queues.get(keyOf(a)) || [];
        const pos = q.indexOf(a);
        if (a.wait > 6 && pos > 3 && rand() < dt * 0.05) thought(a, 'queue', a.svcType);
        // stand in line behind the service along the route
        if (pos > 0 && a.outRoute) { const k = Math.max(0, a.outRoute.length - 1 - Math.floor(pos / 3)); const [qx, qy] = tileXY(a.outRoute[k]); a.x = qx + 0.5 + a.ox; a.y = qy + 0.5 + a.oy; }
      }
    }
    // serve queues
    const perMatch = match && match.duration ? match.duration : 30;
    for (const [key, q] of queues) {
      if (!q.length) continue;
      const uid = q[0].svcUid, type = q[0].svcType;
      const svc = paths.services().find((s) => s.uid === uid && s.type === type);
      if (!svc) { for (const a of q) { a.mode = 'walk'; a.goal = 'seat'; a.route = a.outRoute ? [...a.outRoute].reverse() : []; a.ri = 0; } q.length = 0; continue; }
      // catalog rates are customers per matchday → per second over the match length
      let prog = (svcTimer.get(key) || 0) + dt * Math.max(0.2, (svc.rate || 10) / perMatch) * speedMult();
      while (q.length && prog >= q[0].weight) {
        prog -= q[0].weight;
        const a = q.shift();
        const amount = (svc.price || 0) * a.weight;
        stats.served += a.weight; stats.spent += amount; stats.spentSinceDrain += amount;
        stats.servedByType[svc.type] = (stats.servedByType[svc.type] || 0) + a.weight;
        if (rand() < EVENT_SAMPLE * 2) emit('fan:paid', { id: a.id, x: a.x, y: a.y, amount, type: svc.type, uid });
        if (a.wait < 6 && rand() < 0.05) thought(a, 'happy');
        a.mood = Math.min(1, a.mood + 0.05);
        if (match && match.ending) { goHome(a); continue; }
        // walk back the same way and sit down again (the seat stayed reserved)
        a.mode = 'walk'; a.goal = 'seat'; a.ri = 0; a.route = a.outRoute ? [...a.outRoute].reverse() : []; a.needT = Infinity;
        hurry(a, 0.3);
      }
      if (!q.length) prog = 0;
      svcTimer.set(key, prog);
    }
    stats.stepMs = +(performance.now() - t0).toFixed(2);
  }
  const speedMult = () => { try { const s = getState(); return (s && s.mods && s.mods.serviceSpeed) || 1; } catch { return 1; } };

  function onEdit() {
    version = paths.version;
    // agents on tiles that vanished or whose targets vanished: re-route or send home
    for (let i = agents.length - 1; i >= 0; i--) {
      const a = agents[i];
      const tx = Math.floor(a.x), ty = Math.floor(a.y);
      if (a.seatUid && !grid.pieces.has(a.seatUid)) {
        if (a.mode === 'seat') { occ.delete(a.seatUid); a.mode = 'walk'; }
        else reserved.delete(a.seatUid);
        a.seatUid = null; a.goal = 'exit'; a.mode = 'leave'; a.ri = 0;
        a.route = paths.routeFrom(paths.exitField(), ty * grid.W + tx) || [];
        if (!a.route.length) { remove(a, i); }
        continue;
      }
      if ((a.mode === 'walk' || a.mode === 'leave') && a.route) {
        const walk = paths.walk();
        if (a.route.some((t) => !walk[t])) {
          const here = ty * grid.W + tx;
          if (!walk[here]) { remove(a, i); continue; }
          if (a.goal === 'seat') { const info = paths.seatInfo(a.seatUid); const nr = info && info.reachable ? paths.routeTo(paths.field('from:' + here, () => [here]), info.access) : null; if (nr) { a.route = nr; a.ri = 0; } else goHome(a, here); }
          else { a.route = paths.routeFrom(paths.exitField(), here) || []; a.ri = 0; a.goal = 'exit'; a.mode = 'leave'; }
        }
      }
    }
    for (const [uid] of occ) if (!grid.pieces.has(uid)) occ.delete(uid);
    for (const [key, q] of queues) if (!q.length || !grid.pieces.has(q[0].svcUid)) { for (const a of q) { a.mode = 'leave'; a.goal = 'exit'; } queues.delete(key); }
  }

  function start({ attendance = 0, capacity = 0, duration = 0, spawnWindow } = {}) {
    if (match && !match.ending) end(true);
    attendance = Math.max(0, Math.round(attendance || capacity || paths.reachableSeats()));
    const n = Math.min(cap, attendance);
    const weight = n ? attendance / n : 1;
    const win = spawnWindow || (duration ? Math.min(40, Math.max(6, duration * 0.3)) : 25);
    match = { attendance, weight, toSpawn: n, spawnRate: n / win, acc: 1, t: 0, duration: duration || 0, ending: false };
    stats.spawned = 0; stats.seated = 0; stats.left = 0; stats.turnedAway = 0; stats.served = 0; stats.spent = 0; stats.servedByType = {}; stats.thoughts = {};
  }
  function end(quiet) {
    if (!match) return;
    match.ending = true; match.toSpawn = 0;
    for (const a of agents) if (a.mode !== 'leave') {
      const from = a.mode === 'seat' ? a.access : (Math.floor(a.y) * grid.W + Math.floor(a.x));
      if (a.mode === 'seat') { const [ax, ay] = tileXY(a.access); a.x = ax + 0.5 + a.ox; a.y = ay + 0.5 + a.oy; }
      a.idle = quiet ? 0 : Math.random() * 4;
      goHome(a, from);
    }
  }
  /** Pieces kept their uid but changed place (Verschieben): fans heading for / sitting on / queueing at them re-path.
   *  Seat occupancy and reservations stay with the piece; an unreachable new spot sends its fans home. */
  function moved(uids) {
    const set = new Set(uids); if (!set.size) return 0;
    let n = 0;
    const routeFromHere = (here, to) => (to >= 0 ? paths.routeTo(paths.field('from:' + here, () => [here]), to) : null);
    for (let i = agents.length - 1; i >= 0; i--) {
      const a = agents[i];
      const here = Math.floor(a.y) * grid.W + Math.floor(a.x);
      if (a.seatUid != null && set.has(a.seatUid) && a.goal !== 'exit' && a.mode !== 'leave') {
        const r = grid.pieces.get(a.seatUid), info = paths.seatInfo(a.seatUid);
        if (!r) continue;
        n++;
        a.seat = [r.x + 0.2 + rand() * (r.w - 0.4), r.y + 0.2 + rand() * (r.h - 0.4), r.z + r.height];
        if (!info || !info.reachable) {
          const from = a.mode === 'seat' ? a.access : here;
          if (a.mode === 'seat') { const [ax, ay] = tileXY(a.access); a.x = ax + 0.5 + a.ox; a.y = ay + 0.5 + a.oy; }
          goHome(a, from); if (!a.route.length) remove(a, i);
          continue;
        }
        a.access = info.access;
        if (a.mode === 'seat') { a.x = a.seat[0]; a.y = a.seat[1]; a.px = a.x; a.py = a.y; continue; }
        if (a.mode === 'walk' && a.goal === 'seat') { const nr = routeFromHere(here, info.access); if (nr && nr.length) { a.route = nr; a.ri = 0; } else { goHome(a, here); if (!a.route.length) remove(a, i); } continue; }
      }
      if (a.svcUid != null && set.has(a.svcUid) && (a.mode === 'queue' || (a.mode === 'walk' && a.goal === 'service'))) {
        n++;
        if (a.mode === 'queue') { const q = queues.get(keyOf(a)); if (q) { const j = q.indexOf(a); if (j >= 0) q.splice(j, 1); } }
        const svc = paths.services().find((s) => s.uid === a.svcUid && s.type === a.svcType);
        const nr = svc && svc.reachable ? routeFromHere(here, svc.access) : null;
        if (nr && nr.length) { a.mode = 'walk'; a.goal = 'service'; a.route = nr; a.ri = 0; a.outRoute = routeFromHere(a.access, svc.access) || nr; continue; }
        // the shop/kiosk is out of reach now: back to the seat
        const back = routeFromHere(here, a.access);
        a.mode = 'walk'; a.goal = 'return'; a.route = back || []; a.ri = 0; a.needT = 30 + rand() * 60;
      }
    }
    for (const [key, q] of queues) if (!q.length) queues.delete(key);
    return n;
  }
  /** Fast-forward (offline/high speed): drop all agents and fills. */
  function clear() {
    agents.length = 0; for (const uid of occ.keys()) fillDirty.add(uid);
    occ.clear(); reserved.clear(); queues.clear(); fillBucket.clear(); match = null;
  }

  return {
    agents, stats, step, start, end, clear, setCap, moved,
    get cap() { return cap; },
    get match() { return match; },
    fill(uid) { const info = paths.seatInfo(uid); return info && info.seats ? Math.min(1, (occ.get(uid) || 0) / info.seats) : 0; },
    fillBucket(uid) { return fillBucket.get(uid) || 0; },
    takeFillDirty() { if (!fillDirty.size) return null; const s = [...fillDirty]; fillDirty.clear(); return s; },
    drainSpending() { const v = stats.spentSinceDrain; stats.spentSinceDrain = 0; return v; },
    summary() {
      let walking = 0, seated = 0, queued = 0, represented = 0, mood = 0;
      const qt = { food: 0, drink: 0, toilet: 0, merch: 0 };
      for (const a of agents) { represented += a.weight; mood += a.mood * a.weight; if (a.mode === 'seat') seated += a.weight; else if (a.mode === 'queue') { queued += a.weight; qt[a.svcType] = (qt[a.svcType] || 0) + a.weight; } else walking += a.weight; }
      return { active: agents.length, walking: Math.round(walking), seated: Math.round(seated), queued: Math.round(queued), represented: Math.round(represented),
        weight: match ? +match.weight.toFixed(2) : 1, mood: represented ? +(mood / represented).toFixed(3) : 0, cap,
        servedByType: { ...stats.servedByType }, thoughts: { ...stats.thoughts }, spent: Math.round(stats.spent), turnedAway: Math.round(stats.turnedAway),
        matchRunning: !!(match && !match.ending),
        queueFood: Math.round(qt.food), queueDrink: Math.round(qt.drink), queueToilet: Math.round(qt.toilet), queueMerch: Math.round(qt.merch) };
    },
  };
}
