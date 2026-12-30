// Matchday life on the pitch: 22 players + referee + ball. A cheap possession sim (dribble, pass, interception,
// shot → keeper) keeps it plausible; real goals only come from LOGIC's `goal` bus event (scorer finishes into the net,
// runs to the corner flag, team mobs him, the other side trudges back, kickoff by the conceding team).
import * as THREE from './three.js';
import { createDynPeople } from './walkers.js';
import { hash3, rng } from './palette.js';

// 4-4-2 in field units (u along the length: −1 own goal … +1 opponent goal, v across −1..1)
const FORM = [[-0.93, 0], [-0.62, -0.62], [-0.68, -0.22], [-0.68, 0.22], [-0.62, 0.62], [-0.3, -0.66], [-0.34, -0.2], [-0.34, 0.2], [-0.3, 0.66], [-0.08, -0.22], [-0.1, 0.24]];
const KICK = [[-0.93, 0], [-0.5, -0.6], [-0.55, -0.2], [-0.55, 0.2], [-0.5, 0.6], [-0.22, -0.62], [-0.25, -0.18], [-0.25, 0.18], [-0.22, 0.62], [-0.01, -0.03], [-0.05, 0.22]];

export function createMatch({ scene, palette, theme }) {
  const people = createDynPeople({ scene, name: 'crowd-players', capacity: 64 });
  const ballMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), ballMat); ball.name = 'crowd-ball'; ball.castShadow = true; ball.visible = false; scene.add(ball);
  const r = rng(0.4242);
  const P = theme && theme.players || {};
  const kit = (shirt, pants, flags = 0, i = 0) => {
    const k = hash3(i, 3, 7);
    return { shirt, pants, skin: palette.skin[Math.floor(k * palette.skin.length)], hair: palette.hair[Math.floor(hash3(i, 5, 1) * palette.hair.length)], scale: 120 + Math.floor(k * 90), flags, seedByte: Math.floor(k * 255) };
  };
  const C = (hex) => { const c = new THREE.Color(hex); return [c.r * 255 | 0, c.g * 255 | 0, c.b * 255 | 0]; };
  const home = palette.home.kit, away = palette.away.kit;
  const players = [];
  for (let t = 0; t < 2; t++) for (let i = 0; i < 11; i++) {
    const gk = i === 0;
    const d = kit(gk ? C(t ? '#3bd16f' : (P.keeper || '#ffca28')) : t ? away : home, gk ? C('#222428') : t ? palette.kitShorts.away : palette.kitShorts.home, 0, t * 11 + i);
    players.push({ team: t, i, gk, d, x: 0, z: 0, vx: 0, vz: 0, yaw: 0, ph: r() * 6, sp: 0, up: 0, jump: 0, lean: 0, tx: 0, tz: 0, max: 7 + r() * 1.2, ph2: r() * 6 });
  }
  const ref = { team: 2, i: 22, d: kit(C(P.ref || '#111111'), C('#111111'), 0, 22), x: 0, z: 0, vx: 0, vz: 0, yaw: 0, ph: 0, sp: 0, up: 0, jump: 0, lean: 0, tx: 0, tz: 0, max: 6.5 };
  const all = [...players, ref];

  // field frame: centre, length axis (unit), half length/width in metres
  let F = null;
  const toW = (u, v) => [F.cx + F.ax * u * F.hl + F.bx * v * F.hw, F.cz + F.az * u * F.hl + F.bz * v * F.hw];
  const toF = (x, z) => { const dx = x - F.cx, dz = z - F.cz; return [(dx * F.ax + dz * F.az) / F.hl, (dx * F.bx + dz * F.bz) / F.hw]; };

  const S = { on: false, phase: 'off', t: 0, carrier: -1, flight: null, attack: 0, hold: 0, celebrate: null, side: 1, ballY: 0.2, bx: 0, bz: 0, offT: 0 };
  // team 0 attacks +u in the first half (S.side = +1); dir(team) = +1|-1
  const dirOf = (team) => (team === 0 ? S.side : -S.side);

  function setField(rect) {
    // rect: {x0, z0, x1, z1} metres (the pitch dressing's touch/goal lines)
    const lx = rect.x1 - rect.x0, lz = rect.z1 - rect.z0;
    const alongX = lx >= lz;
    F = { cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2, ax: alongX ? 1 : 0, az: alongX ? 0 : 1, bx: alongX ? 0 : 1, bz: alongX ? 1 : 0, hl: (alongX ? lx : lz) / 2, hw: (alongX ? lz : lx) / 2 };
  }

  function lineup(kickTeam) {
    for (const p of players) {
      const f = (p.team === kickTeam ? KICK : FORM)[p.i], d = dirOf(p.team);
      const [x, z] = toW(f[0] * d * (p.team === kickTeam ? 1 : 0.98), f[1] * (p.team === 0 ? 1 : -1));
      p.x = x; p.z = z; p.vx = p.vz = 0; p.up = 0; p.jump = 0; p.lean = 0;
      p.yaw = Math.atan2(F.ax * d, F.az * d);
    }
    const [rx, rz] = toW(0.06, -0.3); ref.x = rx; ref.z = rz;
    S.bx = F.cx; S.bz = F.cz; S.ballY = 0.2; S.flight = null;
    S.carrier = players.findIndex((p) => p.team === kickTeam && p.i === 9);
    S.attack = kickTeam; S.hold = 0.8; S.wait = 1.6;
  }

  function start(kickTeam = 0) { if (!F) return; S.on = true; S.phase = 'play'; S.side = 1; S.celebrate = null; lineup(kickTeam); }
  function end() { if (!S.on) return; S.phase = 'off'; S.offT = 0; S.carrier = -1; S.flight = null; }

  function pass(from, to, speed = 17, lob = false) {
    const a = players[from], b = to >= 0 ? players[to] : null;
    const tx = b ? b.x + b.vx * 0.6 : to.x, tz = b ? b.z + b.vz * 0.6 : to.z;
    const d = Math.hypot(tx - S.bx, tz - S.bz);
    S.flight = { x0: S.bx, z0: S.bz, x1: tx, z1: tz, t: 0, dur: Math.max(0.25, d / speed), h: lob ? d * 0.12 : d > 25 ? d * 0.05 : 0, to: b ? to : -1, from };
    S.carrier = -1;
  }

  function goal(team) {
    if (!S.on || S.phase === 'off') return;
    team = team === 'away' || team === 1 ? 1 : 0;
    const d = dirOf(team);
    const mates = players.filter((p) => p.team === team && !p.gk);
    let best = mates[0], bu = -9;
    for (const p of mates) { const u = toF(p.x, p.z)[0] * d; if (u > bu) { bu = u; best = p; } }
    // scorer finishes from the box
    const [sx, sz] = toW(0.78 * d, (r() - 0.5) * 0.5);
    best.x = sx; best.z = sz; S.bx = sx + F.ax * d * 0.6; S.bz = sz + F.az * d * 0.6;
    const [gx, gz] = toW(1.03 * d, (r() - 0.5) * 0.08);
    S.flight = { x0: S.bx, z0: S.bz, x1: gx, z1: gz, t: 0, dur: 0.45, h: 0.9, to: -1, from: players.indexOf(best), net: true };
    S.carrier = -1;
    const corner = toW(1 * d, (r() < 0.5 ? -1 : 1) * 1);
    S.phase = 'goal'; S.celebrate = { team, scorer: players.indexOf(best), t: 0, corner };
  }

  function steer(p, tx, tz, dt, speed) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    const want = d < 0.3 ? 0 : Math.min(speed, d * 1.6);
    const vx = d > 1e-3 ? dx / d * want : 0, vz = d > 1e-3 ? dz / d * want : 0;
    const k = Math.min(1, dt * 3.2);
    p.vx += (vx - p.vx) * k; p.vz += (vz - p.vz) * k;
    p.x += p.vx * dt; p.z += p.vz * dt;
    p.sp = Math.hypot(p.vx, p.vz);
  }

  function face(p, x, z, dt) {
    const want = p.sp > 0.8 ? Math.atan2(p.vx, p.vz) : Math.atan2(x - p.x, z - p.z);
    let d = ((want - p.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    p.yaw += d * Math.min(1, dt * 7);
  }

  function update(dt, t, lod, phaseHint) {
    if (!F) return 0;
    if (phaseHint === 'play' && !S.on) start(0);
    if (phaseHint === 'pause' && S.on && S.phase !== 'off') end();
    if (!S.on) { people.commit(0, lod); ball.visible = false; return 0; }
    dt = Math.min(dt, 0.1);
    S.t += dt;
    const [bu, bv] = toF(S.bx, S.bz);
    // ---- ball
    if (S.flight) {
      const f = S.flight; f.t += dt; const k = Math.min(1, f.t / f.dur);
      S.bx = f.x0 + (f.x1 - f.x0) * k; S.bz = f.z0 + (f.z1 - f.z0) * k; S.ballY = 0.2 + 4 * f.h * k * (1 - k);
      if (k >= 1) {
        S.flight = null;
        if (f.net) { S.ballY = 0.2; }
        else if (f.to >= 0) { S.carrier = f.to; S.attack = players[f.to].team; S.hold = 0.6 + r() * 1.8; }
        else { // loose: nearest player gets it
          let bi = -1, bd = 1e9; players.forEach((p, i) => { const d = Math.hypot(p.x - S.bx, p.z - S.bz); if (d < bd) { bd = d; bi = i; } });
          S.carrier = bi; S.attack = players[bi].team; S.hold = 0.5 + r();
        }
      }
    } else if (S.carrier >= 0 && S.phase === 'play') {
      const c = players[S.carrier];
      S.bx = c.x + Math.sin(c.yaw) * 0.55; S.bz = c.z + Math.cos(c.yaw) * 0.55; S.ballY = 0.2;
    }
    // ---- decisions
    if (S.phase === 'play') {
      if (S.wait > 0) S.wait -= dt;
      else if (S.carrier >= 0 && !S.flight) {
        S.hold -= dt;
        const c = players[S.carrier], d = dirOf(c.team), [cu, cv] = toF(c.x, c.z);
        if (S.hold <= 0) {
          if (cu * d > 0.62 && r() < 0.35) {
            // shot: saved/held by the keeper or wide → keeper restarts
            const gk = players.findIndex((p) => p.team !== c.team && p.gk);
            const [gx, gz] = toW(0.99 * d, (r() - 0.5) * 0.22);
            pass(S.carrier, { x: gx, z: gz }, 24); S.flight.to = gk;
          } else {
            // pass: prefer teammates ahead and open; 14 % get intercepted
            const mates = players.map((p, i) => [p, i]).filter(([p, i]) => p.team === c.team && i !== S.carrier);
            let best = null, bs = -1e9;
            for (const [p, i] of mates) {
              const [pu] = toF(p.x, p.z); const dist = Math.hypot(p.x - c.x, p.z - c.z);
              if (dist < 6 || dist > 42) continue;
              const s = (pu - cu) * d * 18 - Math.abs(dist - 16) * 0.4 + r() * 12 - (p.gk ? 12 : 0);
              if (s > bs) { bs = s; best = i; }
            }
            if (best == null) best = mates[Math.floor(r() * mates.length)][1];
            if (r() < 0.14) { // intercepted: nearest opponent to the pass midpoint
              const b = players[best], mx = (b.x + c.x) / 2, mz = (b.z + c.z) / 2;
              let oi = -1, od = 1e9; players.forEach((p, i) => { if (p.team !== c.team && !p.gk) { const dd = Math.hypot(p.x - mx, p.z - mz); if (dd < od) { od = dd; oi = i; } } });
              pass(S.carrier, { x: mx, z: mz }, 16); S.flight.to = oi;
            } else pass(S.carrier, best, 15 + r() * 6, r() < 0.12);
          }
        }
      }
    }
    // ---- movement
    const cel = S.celebrate;
    if (cel) {
      cel.t += dt;
      if (cel.t > 8.5) { S.celebrate = null; S.phase = 'play'; lineup(1 - cel.team); }
    }
    if (S.phase === 'off') S.offT += dt;
    const target = S.flight ? [S.flight.x1, S.flight.z1] : [S.bx, S.bz];
    // the 2 nearest defenders press the ball
    const press = new Set();
    if (S.phase === 'play') { const opp = players.map((p, i) => [p, i]).filter(([p]) => p.team !== S.attack && !p.gk).sort((a, b) => Math.hypot(a[0].x - target[0], a[0].z - target[1]) - Math.hypot(b[0].x - target[0], b[0].z - target[1])); opp.slice(0, 2).forEach(([, i]) => press.add(i)); }
    let n = 0;
    players.forEach((p, i) => {
      const d = dirOf(p.team), f = FORM[p.i];
      let tx, tz, speed = 4.8; p.up = 0; p.jump = 0; p.lean = 0;
      if (S.phase === 'off') {
        // walk off to the tunnel (middle of the near touchline)
        [tx, tz] = toW((p.team ? 0.05 : -0.05), -1.15); speed = 2.4;
      } else if (cel) {
        const sc = players[cel.scorer];
        if (i === cel.scorer) { [tx, tz] = cel.t < 4.5 ? cel.corner : [p.x, p.z]; speed = 7.5; p.up = cel.t > 0.4 ? 1 : 0; p.jump = cel.t > 4.5 ? Math.max(0, Math.sin(cel.t * 7)) * 0.35 : 0; }
        else if (p.team === cel.team && !p.gk) { [tx, tz] = cel.t > 1 ? [sc.x + Math.sin(i * 2.4) * 1.1, sc.z + Math.cos(i * 2.4) * 1.1] : [p.x, p.z]; speed = 7; p.up = cel.t > 1.5 ? 0.9 + 0.1 * Math.sin(cel.t * 6 + i) : 0; }
        else { const [fx, fz] = toW(f[0] * d * 0.8, f[1] * (p.team === 0 ? 1 : -1) * 0.8); tx = fx; tz = fz; speed = 1.4; p.lean = -0.14; }
      } else if (i === S.carrier && !S.flight) {
        // dribble towards goal with a bit of weave
        const [cu, cv] = toF(p.x, p.z);
        [tx, tz] = toW(Math.min(0.95, cu * d + 0.2) * d, cv * 0.85 + Math.sin(S.t * 0.9 + i) * 0.15); speed = 5.8;
      } else if (S.flight && S.flight.to === i) { [tx, tz] = [S.flight.x1, S.flight.z1]; speed = 6.8; }
      else if (press.has(i)) { [tx, tz] = target; speed = 6.2; }
      else if (p.gk) { const [, v] = toF(target[0], target[1]); [tx, tz] = toW(-0.93 * d, Math.max(-0.12, Math.min(0.12, v * 0.25))); speed = 3; }
      else {
        // shape: formation slid with the ball, pushed up when attacking
        const att = S.attack === p.team ? 0.22 : -0.08;
        const u = Math.max(-0.9, Math.min(0.92, f[0] + att + bu * d * 0.42)) * d;
        const v = (f[1] * (p.team === 0 ? 1 : -1)) * 0.82 + bv * 0.28;
        [tx, tz] = toW(u, v); speed = 4.2;
        tx += Math.sin(S.t * 0.5 + p.ph) * 1.2; tz += Math.cos(S.t * 0.4 + p.ph) * 1.2;
      }
      steer(p, tx, tz, dt, Math.min(speed, p.max));
      face(p, S.bx, S.bz, dt);
      p.ph += p.sp * dt / 1.9 * Math.PI * 2;
      const vis = S.phase === 'off' && S.offT > 9 ? 0 : 1;
      people.set(n++, i + 1, p.d, p.x, 0, p.z, p.yaw, [p.ph, Math.min(1.35, p.sp / 4.2), p.up, p.jump], [0, 0, p.sp > 5.5 ? 0.18 : p.lean, vis]);
    });
    // referee: trails the play diagonally
    { const [tx, tz] = S.phase === 'off' ? toW(0, -1.15) : cel ? [F.cx, F.cz] : [target[0] - F.ax * 9 - F.bx * 11 * Math.sign(bv || 1), target[1] - F.az * 9 - F.bz * 11 * Math.sign(bv || 1)];
      steer(ref, tx, tz, dt, S.phase === 'off' ? 1.6 : 6); face(ref, S.bx, S.bz, dt); ref.ph += ref.sp * dt / 1.9 * Math.PI * 2;
      people.set(n++, 23, ref.d, ref.x, 0, ref.z, ref.yaw, [ref.ph, Math.min(1.2, ref.sp / 4.2), 0, 0], [0, 0, 0, S.phase === 'off' && S.offT > 9 ? 0 : 1]); }
    people.commit(n, lod);
    ball.visible = S.phase !== 'off';
    ball.position.set(S.bx, S.ballY, S.bz);
    ball.rotation.x += dt * (S.flight ? 9 : players[S.carrier]?.sp || 0) * 2.5;
    if (S.phase === 'off' && S.offT > 10) S.on = false;
    return n;
  }

  return { update, setField, start, end, goal, get state() { return S; }, get field() { return F; }, players, ref, ball };
}
