// Stand family: stand · stacked tiers (stack → cantilever) · corner bowls (superellipse) · terrace · box (Logen).
// One row SECTION (d = metres from the pitch-side edge, y = metres above the piece base) is swept along the
// length (straight) or around the inner pitch corner (corner, n = 4 superellipse). Same section function for both,
// so row i meets the seam at exactly the neighbour's depth/height. Local frame: front (pitch side) = +z.
import * as THREE from '../../core/three.js';
import { V, C, shade, mix } from '../geo.js';
import { T, ZU, fpOf, hash01 } from '../units.js';
import { standAt, piecesAt } from '../nb.js';

const ROW = 0.8, TROW = 0.55; // seat row pitch / terrace step pitch (m)

// ------------------------------------------------------------------ styles per look.mat
function styleOf(def, ctx) {
  const m = def.look?.mat || 'concrete', kind = def.look?.kind;
  const home = ctx.theme?.team?.home?.seatReal || ['#b8423f', '#a83b38'];
  const club = ctx.theme?.team?.home?.main ? mix(ctx.theme.team.home.main, '#000000', 0.25) : C('#b8423f');
  const base = {
    mat: m, club, seat: [C(home[0]), C(home[1] || home[0])], terrace: kind === 'terrace',
    tread: C('#d2cec6'), riser: C('#aaa59c'), front: C('#4f5b54'), walk: C('#c4bfb6'), cap: club, soffit: C('#9c978f'), side: C('#c8c3ba'),
    treadMat: 'tread', riserMat: 'concrete', facadeMat: 'facade', frontMat: 'paint', capMat: 'paint', seatProto: 'seat', bench: false, open: false,
  };
  if (m === 'wood') Object.assign(base, { tread: C('#b08a62'), riser: C('#8a6644'), front: C('#7a5636'), walk: C('#a7825c'), side: C('#9b7550'), cap: C('#efe9dc'), soffit: C('#6e5238'),
    treadMat: 'wood', riserMat: 'wood', facadeMat: 'wood', frontMat: 'wood', capMat: 'paint', bench: true });
  if (m === 'metal') Object.assign(base, { tread: C('#b9bec4'), riser: C('#9aa1a9'), front: C('#6c747d'), walk: C('#b0b5bb'), side: C('#9aa1a9'), cap: club,
    treadMat: 'metal', riserMat: 'metal', facadeMat: 'mesh', frontMat: 'metal', open: true });
  if (m === 'glass') Object.assign(base, { seat: [C('#3b3f46'), C('#33373d')], seatProto: 'seatPad' });
  if (m === 'modern') Object.assign(base, { tread: C('#d9d6d0'), riser: C('#b9b5ad'), front: C('#2f3338'), facadeMat: 'glass', side: C('#d0ccc4') });
  if (m === 'grass') Object.assign(base, { tread: C('#7c9e57'), riser: C('#6f5a3e'), front: C('#6f5a3e'), walk: C('#a88d68'), side: C('#78985a'), treadMat: 'grass', riserMat: 'wood', frontMat: 'wood', facadeMat: 'grass' });
  if (kind === 'box') Object.assign(base, { seat: [C('#2f3338'), C('#2a2d32')], seatProto: 'seatPad' });
  return base;
}

// ------------------------------------------------------------------ section
/** {pts:[[d,y]], types[], rows:[{d0,d1,h,i}], capIdx, H, D} – a closed outline (front bottom → … → back bottom). */
export function section(def, D, opts = {}) {
  const H = Math.max(1, (def.height || 3) * ZU), upper = !!opts.upper, terrace = def.look?.kind === 'terrace';
  const pitch = terrace ? TROW : ROW;
  const pts = [], types = [], rows = [];
  if (!upper) {
    const hf = terrace ? 1.0 : 1.2, walk = terrace ? 1.0 : 1.2, back = opts.back ?? 0.6;
    const n = Math.max(2, Math.floor((D - walk - back) / pitch));
    const rise = Math.min(pitch * 0.74, (H - 1.15 - hf) / n);
    pts.push([0, 0], [0, hf]); types.push('front');
    pts.push([walk, hf]); types.push('walk');
    for (let i = 0; i < n; i++) {
      const d0 = walk + i * pitch, d1 = d0 + pitch, nh = hf + (i + 1) * rise;
      pts.push([d0, nh]); types.push('riser');
      pts.push([d1, nh]); types.push('tread');
      rows.push({ d0, d1, h: nh, i });
    }
    const dl = walk + n * pitch, top = hf + n * rise;
    if (H - top > 2.6) { pts.push([dl, top + 1.1]); types.push('riser'); pts.push([dl, H]); types.push('boxes'); }
    else { pts.push([dl, H]); types.push('riser'); }      // parapet / back wall top
    const capIdx = pts.length - 1;
    pts.push([D, H]); types.push('cap');
    pts.push([D, 0]); types.push('facade');
    return { pts, types, rows, capIdx, H, D, upper: false, rise, pitch };
  }
  // cantilevered upper tier: fascia set back from the front (tier 2: 20 %, tier 3: 30 % of the depth). Rings 4/5 (250k arc)
  // reach further over the pitch (15 % / 10 %) and step back from the outer box line (setback, SETBACK[tier]) so the
  // bowl reads as a stepped crown behind an exposed colonnade instead of one sheer 60 m glass wall.
  const tier = opts.tier || 2, sb = opts.setback ?? (SETBACK[tier] || 0), Db = D - sb;
  const lip = D * (LIP[tier] ?? 0.2), fh = Math.min(1.75, H * 0.3), soff = Math.min(0.5, H * 0.08), w0 = lip + 1.0;
  const n = Math.max(2, Math.floor((Db - w0 - 0.6) / pitch));
  const hw = fh - 1.05, rise = Math.min(pitch * 0.78, (H - 1.15 - hw) / n);
  pts.push([Db, 0], [lip, soff]); types.push('soffit');
  pts.push([lip, fh]); types.push('led');
  pts.push([lip + 0.3, fh]); types.push('cap');
  pts.push([lip + 0.3, hw]); types.push('riser');
  pts.push([w0, hw]); types.push('walk');
  for (let i = 0; i < n; i++) {
    const d0 = w0 + i * pitch, d1 = d0 + pitch, nh = hw + (i + 1) * rise;
    pts.push([d0, nh]); types.push('riser');
    pts.push([d1, nh]); types.push('tread');
    rows.push({ d0, d1, h: nh, i });
  }
  const dl = w0 + n * pitch, top = hw + n * rise;
  if (H - top > 2.6) { pts.push([dl, top + 1.1]); types.push('riser'); pts.push([dl, H]); types.push('boxes'); }
  else { pts.push([dl, H]); types.push('riser'); }
  const capIdx = pts.length - 1;
  pts.push([Db, H]); types.push('cap');
  pts.push([Db, 0]); types.push('facade');
  return { pts, types, rows, capIdx, H, D, Db, sb, tier, bays: tier >= 4 && sb > 0, upper: true, lip, fh, soff, rise, pitch };
}
const LIP = { 2: 0.2, 3: 0.3, 4: 0.15, 5: 0.1 }, SETBACK = { 4: 2.4, 5: 4.2 };
/** stand tier from the catalog tags: 1 ground, 2 Oberrang family, 3 Ultra, 4 Wolkenrang, 5 Stratosphären-Rang */
/** Rings 4/5 only step back on an OUTER face: a same-level stand right behind or one walkway tile further (the 250k bowl's
 *  second band) hides the back,
 *  so that face stays a plain full-depth wall (and the rows keep their depth). pts: local [x, z] probes behind the back. */
function backCovered(o, ctx, z, pts) {
  return pts.some(([lx, lz]) => { const w = o.w(V(lx, 0, lz)); return !!standAt(ctx, Math.floor(w.x / T), Math.floor(w.z / T), z); });
}
export function tierOf(def) {
  if (!def.stack) return 1;
  const t = def.tags || [];
  return t.includes('tier5') ? 5 : t.includes('tier4') ? 4 : t.includes('tier3') ? 3 : 2;
}

/** Section with rows [i0, i0+k) replaced by a flat floor at row i0-1's height (vomitory opening) + a dark tunnel back. */
function vomSection(sec, i0, k) {
  const r0 = sec.rows[i0 - 1], rk = sec.rows[i0 + k - 1]; if (!r0 || !rk) return null;
  const find = (d, y) => sec.pts.findIndex((p) => Math.abs(p[0] - d) < 1e-6 && Math.abs(p[1] - y) < 1e-6);
  const a = find(r0.d1, r0.h), b = find(rk.d1, rk.h);
  if (a < 0 || b < 0 || b <= a) return null;
  const pts = [...sec.pts.slice(0, a + 1), [rk.d1, r0.h], ...sec.pts.slice(b)];
  const types = [...sec.types.slice(0, a), 'vfloor', 'vback', ...sec.types.slice(b)];
  return { ...sec, pts, types, capIdx: sec.capIdx - b + a + 2 };
}

// edge → [material, colour start, colour end]
function edgeStyle(type, S) {
  const AO = 0.7;
  switch (type) {
    case 'tread': return [S.treadMat, S.tread, shade(S.tread, AO)];
    case 'riser': return [S.riserMat, shade(S.riser, AO), S.riser];
    case 'walk': return [S.treadMat, S.walk, shade(S.walk, 0.82)];
    case 'front': return [S.frontMat, shade(S.front, 0.75), S.front];
    case 'cap': return [S.capMat, S.cap, S.cap];
    case 'soffit': return ['concrete', shade(S.soffit, 0.55), S.soffit];
    case 'led': return ['fascia', C('#ffffff'), C('#ffffff')];
    case 'vfloor': return [S.treadMat, shade(S.walk, 0.6), shade(S.walk, 0.4)];
    case 'vback': return ['paint', C('#15171b'), C('#2a2d33')];
    case 'facade': return [S.facadeMat, C('#ffffff'), C('#ffffff')];
    case 'boxes': return ['glass', C('#ffffff'), C('#ffffff')];
    default: return ['concrete', S.side, S.side];
  }
}

// superellipse direction (n = 4 → rounded square, the game's BOWL_P)
const SE_N = 4;
export function bowlDir(phi) {
  const c = Math.cos(phi), s = Math.sin(phi);
  return [-Math.sign(c) * Math.pow(Math.abs(c), 2 / SE_N), -Math.sign(s) * Math.pow(Math.abs(s), 2 / SE_N)];
}

/** Sweep a section over one straight interval [ua, ub] (local x) or the corner arc (phi samples). */
function sweepEdges(o, sec, S, P, samples, opts) {
  const last = opts.corner ? sec.capIdx : sec.pts.length - 1;
  for (let k = 0; k < last; k++) {
    const [d0, y0] = sec.pts[k], [d1, y1] = sec.pts[k + 1], type = sec.types[k];
    if (type === 'facade' && (S.open || sec.bays)) continue; // open scaffold: no back wall (mesh panels drawn separately); rings 4/5 draw bay facades
    const [mat, c0, c1] = edgeStyle(type, S);
    const dd = d1 - d0, dy = y1 - y0, n2 = [-dy, dd];
    const b = o.b(mat === 'grass' ? 'grass' : mat);
    for (let j = 0; j < samples.length - 1; j++) {
      const s0 = samples[j], s1 = samples[j + 1];
      const a0 = P(d0, y0, s0), b0 = P(d1, y1, s0), a1 = P(d0, y0, s1), b1 = P(d1, y1, s1);
      const dv = opts.dirAt(s0, s1);
      const en = dv.clone().multiplyScalar(n2[0]).add(V(0, n2[1], 0));
      const ua = opts.uOf(d0, s0), ub = opts.uOf(d0, s1), ua1 = opts.uOf(d1, s0), ub1 = opts.uOf(d1, s1);
      let uvs;
      if (type === 'boxes') {
        uvs = [[ua, y0], [ua1, y0], [ub1, y1], [ub, y1]].map(([u, v]) => [u, v]);
      } else if (type === 'facade') {
        const [vb, vt] = opts.facadeV || [0, 1], v = (y) => (vb + (vt - vb) * (y / sec.H)) * (mat === 'facade' ? 7.5 : sec.H);
        uvs = [[ua, v(y0)], [ua1, v(y1)], [ub1, v(y1)], [ub, v(y0)]];
      } else if (type === 'led') {
        const v = (y) => (y - sec.soff) / (sec.fh - sec.soff);
        const lu = (u) => u / 60;
        uvs = [[lu(ua), v(y0)], [lu(ua1), v(y1)], [lu(ub1), v(y1)], [lu(ub), v(y0)]];
      } else if (type === 'tread' || type === 'walk' || type === 'vfloor') {
        uvs = [[ua, d0], [ua1, d1], [ub1, d1], [ub, d0]];
      } else {
        uvs = [[ua, y0], [ua1, y1], [ub1, y1], [ub, y0]];
      }
      b.quad(a0, b0, b1, a1, en, [c0, c1, c1, c0], uvs);
    }
  }
}

function capSection(o, sec, S, Pf, normal) {
  let pts = sec.pts.slice();
  const f = pts[0], l = pts[pts.length - 1];
  if (Math.abs(f[0] - l[0]) < 1e-6 && Math.abs(f[1] - l[1]) < 1e-6) pts = pts.slice(0, -1);
  const tris = THREE.ShapeUtils.triangulateShape(pts.map(([d, y]) => new THREE.Vector2(d, y)), []);
  const mat = S.mat === 'wood' ? 'wood' : S.open ? 'metal' : 'concrete';
  for (const [i, j, k] of tris) o.b(mat).tri(Pf(...pts[i]), Pf(...pts[j]), Pf(...pts[k]), normal, S.side, [[pts[i][0], pts[i][1]], [pts[j][0], pts[j][1]], [pts[k][0], pts[k][1]]]);
}

// ------------------------------------------------------------------ straight stands / terraces / tiers
export function buildStraight(o, def, piece, ctx) {
  const S = styleOf(def, ctx), [fw, fd] = def.footprint, L = fw * T, Dm = fd * T;
  const upper = !!def.stack, tier = tierOf(def);
  const sec = section(def, Dm, { upper, tier, setback: tier >= 4 && backCovered(o, ctx, piece.z || 0, [[0, -Dm / 2 - T / 2], [0, -Dm / 2 - 1.5 * T]]) ? 0 : undefined });
  const P = (d, y, s) => V(s.u, y, Dm / 2 - d);
  // world-continuous u along the run (aisles, texture)
  const axis = o.w(V(1, 0, 0)).sub(o.w(V(0, 0, 0)));
  const ax = Math.abs(axis.x) > 0.5 ? 'x' : 'z', sgn = Math.sign(ax === 'x' ? axis.x : axis.z);
  const worldU = (u) => { const w = o.w(V(u, 0, 0)); return (ax === 'x' ? w.x : w.z) * sgn; };
  const uOf = (d, s) => worldU(s.u);
  // ends: does a stand continue past this end on the same level?
  const z = piece.z || 0;
  const tileAt = (u) => { const w = o.w(V(u, 0, 0)); return [Math.floor(w.x / T), Math.floor(w.z / T)]; };
  // continues only if a same-level stand covers the WHOLE end (front and back tile): offset neighbours (corner one tile off,
  // deeper block) left both ends uncapped, and the open section read as tiers on stilts from far away
  const tileAtD = (u, dz) => { const w = o.w(V(u, 0, dz)); return [Math.floor(w.x / T), Math.floor(w.z / T)]; };
  const endCovered = (u) => !!standAt(ctx, ...tileAtD(u, Dm / 2 - T / 2), z) && !!standAt(ctx, ...tileAtD(u, -Dm / 2 + T / 2), z);
  const contStart = endCovered(-L / 2 - T / 2), contEnd = endCovered(L / 2 + T / 2);
  // aisles at even world tile boundaries (continuous across pieces), plus at open ends
  const aisles = [];
  for (let k = 0; k <= fw; k++) {
    const u = -L / 2 + k * T, wt = Math.round(worldU(u) / T);
    const end = k === 0 || k === fw, cont = k === 0 ? contStart : contEnd;
    if (end && cont) { if (((wt % 4) + 4) % 4 === 0) aisles.push(u + (k === 0 ? 0.6 : -0.6)); continue; }
    if (end) { aisles.push(u + (k === 0 ? 0.8 : -0.8)); continue; }
    if (((wt % 4) + 4) % 4 === 0) aisles.push(u);
  }
  // vomitories (deep lower stands, every second aisle) – interval-split sweep
  const nR = sec.rows.length, voms = [];
  if (!S.terrace && !S.open && nR >= 10 && def.look?.kind !== 'box') {
    const iv = Math.floor(nR * (upper ? 0.35 : 0.42)), k = 3;
    for (const ua of aisles) { const wt = Math.round(worldU(ua) / T); if (((wt % 8) + 8) % 8 === 4 && ua > -L / 2 + 2 && ua < L / 2 - 2) voms.push({ u: ua, i0: iv, k }); }
  }
  const VW = 1.4; // half width of the vomitory opening
  const cuts = [-L / 2]; for (const v of voms) cuts.push(v.u - VW, v.u + VW); cuts.push(L / 2);
  const vsec = voms.length ? vomSection(sec, voms[0].i0, voms[0].k) : null;
  for (let i = 0; i < cuts.length - 1; i++) {
    const inVom = i % 2 === 1 && vsec, s = inVom ? vsec : sec;
    sweepEdges(o, s, S, P, [{ u: cuts[i] }, { u: cuts[i + 1] }], { dirAt: () => V(0, 0, -1), uOf, facadeV: upper ? [0.0, 0.75] : [0, 1] });
    if (inVom) { capSection(o, sec, S, (d, y) => P(d, y, { u: cuts[i] }), V(1, 0, 0)); capSection(o, sec, S, (d, y) => P(d, y, { u: cuts[i + 1] }), V(-1, 0, 0)); }
  }
  if (!contStart) capSection(o, sec, S, (d, y) => P(d, y, { u: -L / 2 }), V(-1, 0, 0));
  if (!contEnd) capSection(o, sec, S, (d, y) => P(d, y, { u: L / 2 }), V(1, 0, 0));
  // vomitory dressing: railings + dark tunnel mouth + side wall tops
  for (const v of voms) {
    const r0 = sec.rows[v.i0 - 1], rk = sec.rows[v.i0 + v.k - 1], b = o.b('metal'), rail = C('#c9ccd0');
    for (const s of [-1, 1]) { const x = v.u + s * VW; b.tube(V(x, rk.h + 1.0, Dm / 2 - r0.d1), V(x, rk.h + 1.0, Dm / 2 - rk.d1), 0.035, 5, rail); for (const dd of [r0.d1, rk.d1]) b.tube(V(x, r0.h, Dm / 2 - dd), V(x, rk.h + 1.0, Dm / 2 - dd), 0.03, 5, rail); }
    b.tube(V(v.u - VW, rk.h + 1.0, Dm / 2 - rk.d1 - 0.05), V(v.u + VW, rk.h + 1.0, Dm / 2 - rk.d1 - 0.05), 0.035, 5, rail);
  }
  const inVom = (u, i) => voms.some((v) => Math.abs(u - v.u) < VW + 0.1 && i >= v.i0 - 0 && i < v.i0 + v.k);
  const inAisle = (u) => aisles.some((a) => Math.abs(u - a) < 0.6);
  // aisle steps + handrails
  for (const a of aisles) {
    if (S.terrace && def.look?.mat === 'grass') continue;
    const b = o.b(S.treadMat === 'grass' ? 'wood' : S.treadMat), nose = C('#e2b22e');
    let prev = sec.upper ? (sec.fh - 1.1) : (S.terrace ? 1.0 : 1.2);
    for (const r of sec.rows) {
      if (voms.some((v) => Math.abs(a - v.u) < VW + 0.7 && r.i >= v.i0 - 1 && r.i < v.i0 + v.k)) { prev = r.h; continue; }
      const half = (r.h - prev) / 2;
      if (!S.terrace && half > 0.12) { b.box(a, prev + half / 2, Dm / 2 - r.d0 - sec.pitch * 0.25, 1.1, half, sec.pitch * 0.5, mix(S.tread, '#ffffff', 0.12)); o.b('paint').box(a, prev + half + 0.005, Dm / 2 - r.d0 - 0.04, 1.1, 0.012, 0.08, nose, { faces: 't' }); }
      o.b('paint').box(a, r.h + 0.006, Dm / 2 - r.d0 - 0.04, 1.1, 0.012, 0.07, nose, { faces: 't' });
      prev = r.h;
    }
    // handrail along the aisle centre (posts every 4 rows)
    if (!S.terrace && sec.rows.length > 4) {
      const m = o.b('metal'), rc = C('#b8bcc2'), r0 = sec.rows[0], rn = sec.rows[sec.rows.length - 1];
      m.tube(V(a, r0.h + 0.95, Dm / 2 - r0.d0), V(a, rn.h + 0.95, Dm / 2 - rn.d0), 0.03, 5, rc);
      for (let i = 0; i < sec.rows.length; i += 4) { const r = sec.rows[i]; m.tube(V(a, r.h, Dm / 2 - r.d0 - 0.1), V(a, r.h + 0.95, Dm / 2 - r.d0 - 0.1), 0.025, 4, rc); }
    }
  }
  // seats / benches / standing spots + far-LOD seat bands
  const nRows = sec.rows.length;
  for (const r of sec.rows) {
    const zc = Dm / 2 - (r.d0 + (S.terrace ? 0.22 : 0.32));
    const col = S.seat[(Math.floor(r.i / 6) + (upper ? 1 : 0)) & 1];
    // band (visible from far away; hidden under seats close up)
    if (!S.terrace) {
      let u0 = -L / 2 + 0.1; const segs = [];
      const stops = [...aisles.map((a) => [a - 0.6, a + 0.6]), ...voms.filter((v) => r.i >= v.i0 && r.i < v.i0 + v.k).map((v) => [v.u - VW, v.u + VW])].sort((p, q) => p[0] - q[0]);
      for (const [s0, s1] of stops) { if (s0 > u0) segs.push([u0, s0]); u0 = Math.max(u0, s1); }
      if (u0 < L / 2 - 0.1) segs.push([u0, L / 2 - 0.1]);
      for (const [s0, s1] of segs) {
        if (S.bench) { o.b('wood').box((s0 + s1) / 2, r.h + 0.42, zc, s1 - s0, 0.05, 0.3, C('#c9a77c')); o.b('wood').box((s0 + s1) / 2, r.h + 0.2, zc, s1 - s0, 0.4, 0.06, shade(C('#8a6644'), 0.8), { faces: 'snt' }); }
        else o.b('paint').box((s0 + s1) / 2, r.h + 0.03, zc + 0.02, s1 - s0, 0.06, 0.44, shade(col, 0.85), { faces: 't' });
      }
    }
    for (let u = -L / 2 + 0.3; u < L / 2 - 0.25; u += 0.5) {
      if (inAisle(u) || inVom(u, r.i)) continue;
      const lp = V(u, r.h, zc);
      if (S.terrace) { o.seat(lp, 0, { kind: 'stand', row: r.i, rows: nRows }); continue; }
      if (!S.bench) o.inst(S.seatProto, [u, r.h, zc, 0, 1], col);
      o.seat(lp, 0, { kind: def.vip ? 'vip' : 'seat', row: r.i, rows: nRows });
    }
    // terrace crush barriers every 4th row
    if (S.terrace && r.i % 4 === 3 && def.look?.mat !== 'grass') {
      const m = o.b('metal'), bc = C('#c7cbd0');
      for (let u = -L / 2 + 1.5; u < L / 2 - 2; u += 4.5) {
        if (inAisle(u + 1.5)) continue;
        const zb = Dm / 2 - r.d1 + 0.12; m.tube(V(u, r.h + 1.05, zb), V(u + 3.2, r.h + 1.05, zb), 0.04, 6, bc);
        m.tube(V(u + 0.2, r.h, zb), V(u + 0.2, r.h + 1.05, zb), 0.035, 5, bc); m.tube(V(u + 3.0, r.h, zb), V(u + 3.0, r.h + 1.05, zb), 0.035, 5, bc);
      }
    }
  }
  if (S.terrace && def.look?.mat === 'grass') { // Erdwall: timber kerbs on the earth steps
    for (const r of sec.rows) if (r.i % 2 === 0) o.b('wood').box(0, r.h - sec.rise / 2, Dm / 2 - r.d0, L - 0.4, sec.rise + 0.06, 0.12, C('#7a5a3c'), { faces: 'tns' });
  }
  dressStand(o, def, piece, ctx, S, sec, L, Dm, { upper, tier, aisles, worldU, contStart, contEnd });
  if (!sec.bays && S.mat === 'modern' && !S.terrace) {
    const back = -Dm / 2;
    if (tier >= 4) // inner band of the 250k bowl: its back faces the outer band's rows → giant LED ribbon screens instead of a blank wall
      for (const [y0, y1] of [[sec.H - 3.6, sec.H - 0.7]]) o.b('fascia').quad(V(L / 2, y0, back - 0.05), V(-L / 2, y0, back - 0.05), V(-L / 2, y1, back - 0.05), V(L / 2, y1, back - 0.05), V(0, 0, -1), C('#ffffff'), [[-worldU(L / 2) / 60, 0], [-worldU(-L / 2) / 60, 0], [-worldU(-L / 2) / 60, 1], [-worldU(L / 2) / 60, 1]]);
    else if (podiumBelowRing4(ctx, o, piece, def) && !backCovered(o, ctx, piece.z || 0, [[0, -Dm / 2 - T / 2], [0, -Dm / 2 - 1.5 * T]]))
      podium(o, sec, [{ a: V(-L / 2, 0, back), b: V(L / 2, 0, back), n: V(0, 0, -1), u0: worldU(-L / 2) }], tier);
  }
  if (sec.bays) {
    const zf = Dm / 2 - sec.Db, zo = -Dm / 2 + 0.45;
    const cols = []; for (let k = 0; k < fw; k++) { const u = -L / 2 + k * T; if ((((Math.round(worldU(u) / T)) % 2) + 2) % 2 === 0) cols.push(k === 0 ? u + 0.4 : u); }
    ringArch(o, def, piece, ctx, S, sec, {
      walls: [{ a: V(-L / 2, 0, zf), b: V(L / 2, 0, zf), n: V(0, 0, -1), u0: worldU(-L / 2) }],
      lines: [{ a: V(-L / 2, 0, zo), b: V(L / 2, 0, zo), u0: worldU(-L / 2), out: V(0, 0, -1) }], cols: cols.map((u) => ({ p: V(u, 0, zo), tie: V(u, 0, zf) })),
      deck: [V(-L / 2, 0, zf), V(L / 2, 0, -Dm / 2 + (SETBACK[tier - 1] || 0))], side: (piece.rot | 0) & 3,
    });
  }
  return sec;
}

// ------------------------------------------------------------------ Aufstockung (Laden „Tribünen-Ausbau“, 24 Dec)
/** Extra rows the Laden adds on top of every topmost straight stand without a roof: 2 per Aufstockung level. */
export function aufstockRows(state) { const sh = (state && state.shop) || {}; return 2 * ((sh.a_aufstock | 0) + (sh.a_aufstock2 | 0)); }
/** Does anything sit on top of this piece (tier, roof, box)? Same rule as LOGIC layout.isOpenTop. */
export function topOpen(ctx, def, piece) {
  const [w, h] = fpOf(def, piece.rot | 0), z = piece.z || 0;
  for (let y = piece.y; y < piece.y + h; y++) for (let x = piece.x; x < piece.x + w; x++)
    for (const e of piecesAt(ctx, x, y)) if ((e.piece.z || 0) > z + 1e-3 && !e.def.overPitch) return false;
  return true;
}
export const aufstockable = (def) => !!def && def.cat === 'tribuenen' && def.seats > 0 && !def.corner && (def.look?.kind === 'stand' || def.look?.kind === 'terrace');
/** Two/four more rows on the back of the stand top: stepped treads with seats (crowd slots), a club-colour back wall,
 *  side cheeks and a rail. Sits above def.height (known pick-box exception, like the ring crowns). */
export function buildAufstock(o, def, piece, ctx, sec, n) {
  if (!(n > 0) || !sec) return;
  const S = styleOf(def, ctx), [fw, fd] = def.footprint, L = fw * T, Dm = fd * T;
  const pitch = S.terrace ? TROW : ROW, rise = S.terrace ? 0.38 : 0.46, back = -Dm / 2, H0 = sec.H;
  const Da = Math.min(Dm * 0.7, n * pitch + 0.7), zf = back + Da, top = H0 + n * rise;
  const tread = S.treadMat === 'grass' ? 'wood' : S.treadMat, col = S.seat[1] || S.seat[0];
  // walkway slab at the foot of the new rows + rail
  o.b('paint').box(0, H0 + 0.04, zf - 0.35, L - 0.1, 0.08, 0.7, S.walk, { faces: 'tnsew' });
  o.b('metal').tube(V(-L / 2 + 0.1, H0 + 1.0, zf - 0.02), V(L / 2 - 0.1, H0 + 1.0, zf - 0.02), 0.035, 5, C('#c3c7cc'));
  for (let i = 0; i < n; i++) {
    const z1 = zf - 0.7 - i * pitch, z0 = z1 - pitch, y = H0 + (i + 1) * rise;
    o.b(tread).box(0, H0 + (i + 1) * rise / 2, (z0 + z1) / 2, L - 0.1, (i + 1) * rise, pitch, S.tread, { faces: 'tnew' });
    o.b('paint').box(0, y + 0.004, z1 - 0.03, L - 0.1, 0.01, 0.06, C('#e2b22e'), { faces: 't' });   // yellow nosing reads "new rows"
    const zc = z1 - (S.terrace ? 0.22 : 0.32);
    for (let u = -L / 2 + 0.35; u < L / 2 - 0.3; u += 0.5) {
      if (Math.abs(((u + L / 2) % 12) - 6) < 0.45) continue;   // aisle every 12 m
      if (S.terrace) { o.seat(V(u, y, zc), 0, { kind: 'stand', row: 100 + i, rows: n }); continue; }
      if (!S.bench) o.inst(S.seatProto, [u, y, zc, 0, 1], col);
      o.seat(V(u, y, zc), 0, { kind: 'seat', row: 100 + i, rows: n });
    }
    if (S.bench) o.b('wood').box(0, y + 0.42, zc, L - 0.3, 0.05, 0.3, C('#c9a77c'));
  }
  // back wall in club colour + cap, side cheeks
  o.b('paint').box(0, (H0 + top + 1.1) / 2, back + 0.12, L, top + 1.1 - H0, 0.24, S.club, { faces: 'tnsew' });
  o.b('paint').box(0, top + 1.15, back + 0.12, L + 0.1, 0.1, 0.3, C('#efe9dc'), { faces: 'tnsew' });
  for (const sx of [-1, 1]) o.b('concrete').box(sx * (L / 2 - 0.1), (H0 + top + 0.4) / 2, (zf + back) / 2 - 0.3, 0.2, top + 0.4 - H0, Da - 0.6, S.side, { faces: 'tnsew' });
}

// ------------------------------------------------------------------ rings 1-3 under a ring 4: podium articulation
/** Does a Wolkenrang (tier4) sit somewhere on this stack column? (walks up through stacked stands) */
function podiumBelowRing4(ctx, o, piece, def) {
  const c = o.w(V(0, 0, 0)), tx = Math.floor(c.x / T), ty = Math.floor(c.z / T);
  let z = (piece.z || 0) + (def.height | 0);
  for (let k = 0; k < 4; k++) { const e = standAt(ctx, tx, ty, z); if (!e) return false; if (tierOf(e.def) >= 4) return true; z += e.def.height | 0; }
  return false;
}
/** floor spandrels every ~3.75 m, bay piers every 6 m and a heavy cornice on top of ring 3 (where the setback begins):
 *  the 38 m glass base reads as floors and bays instead of one sheet. walls like ringArch (on the facade plane). */
function podium(o, sec, walls, tier) {
  const H = sec.H, dark = C('#2c3137'), stone = C('#d8d5cf');
  for (const w of walls) {
    const d = w.b.clone().sub(w.a), Lw = d.length(), t = d.clone().normalize(), n = w.n, th = -Math.atan2(t.z, t.x);
    const bx = (x0, x1, y0, y1, k, dep, col, mat = 'metal') => { x0 = Math.max(0, x0); x1 = Math.min(Lw, x1); if (x1 - x0 < 0.02) return; const c = w.a.clone().addScaledVector(t, (x0 + x1) / 2).addScaledVector(n, k).setY((y0 + y1) / 2); o.b(mat).push(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationY(th))).box(0, 0, 0, x1 - x0, y1 - y0, dep, col, { faces: 'tbnsew', ao: 0.9 }).pop(); };
    const nf = Math.max(2, Math.round(H / 3.75));
    for (let i = 1; i < nf; i++) { const y = (i / nf) * H; bx(0, Lw, y - 0.22, y + 0.22, 0.25, 0.5, dark); }
    for (let x = 0; x <= Lw + 0.01; x += T) if ((((Math.round((w.u0 + x) / T)) % 2) + 2) % 2 === 0) bx(x - 0.3, x + 0.3, 0, H, 0.35, 0.7, C('#e4e2dd'), 'paint');
    if (tier === 3) { bx(0, Lw, H - 1.3, H, 0.5, 1.0, stone, 'concrete'); bx(0, Lw, H - 1.45, H - 1.3, 1.0, 0.1, C('#ffe9c2'), 'neon'); }
  }
}

// ------------------------------------------------------------------ rings 4/5: stepped facade, exposed colonnade, LED crown
// Local frame of the piece (front/pitch side +z). walls: bay facades at the set-back line; line: the outer box line where the
// colonnade stands (on the ring below's roof); cols: column feet; deck: setback terrace rect [a, b] (x/z) at y = 0.
// Side variation: rot 0/2 vs 1/3 get different bay rhythms and bracing; ring 4 = vertical mullions + panels, ring 5 =
// horizontal louvres. The topmost ring (nothing stacked above) carries the crown truss with a running LED band.
function ringArch(o, def, piece, ctx, S, sec, g) {
  const H = sec.H, tier = sec.tier, side = g.side & 1, white = C('#e9e7e2'), steel = C('#cdd1d6'), dark = C('#30353c');
  const up = def.height | 0, cw = o.w(V(0, 0, 0));
  const top = !standAt(ctx, Math.floor(cw.x / T), Math.floor(cw.z / T), (piece.z || 0) + up);
  const crownH = 0;   // the crown truss is the colonnade's top 2.4 m, flush with the ring's roof line (stays inside the pick box)
  // --- bay facades
  for (const w of g.walls) {
    const d = w.b.clone().sub(w.a), Lw = d.length(), t = d.clone().normalize(), n = w.n, out = (x, y, k = 0) => w.a.clone().addScaledVector(t, x).addScaledVector(n, k).setY(y);
    const q = (mat, x0, x1, y0, y1, k, col) => o.b(mat).quad(out(x0, y0, k), out(x1, y0, k), out(x1, y1, k), out(x0, y1, k), n, col, [[w.u0 + x0, y0], [w.u0 + x1, y0], [w.u0 + x1, y1], [w.u0 + x0, y1]]);
    const bx = (mat, x0, x1, y0, y1, k0, k1, col) => { x0 = Math.max(0, x0); x1 = Math.min(Lw, x1); if (x1 - x0 < 0.02) return; const c = out((x0 + x1) / 2, (y0 + y1) / 2, (k0 + k1) / 2); o.b(mat).push(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(t.z, t.x) * -1))).box(0, 0, 0, x1 - x0, y1 - y0, k1 - k0, col, { faces: 'tbnsew', ao: 0.9 }).pop(); };
    const nb = Math.max(1, Math.round(Lw / T));
    for (let i = 0; i < nb; i++) {
      const x0 = (i / nb) * Lw, x1 = ((i + 1) / nb) * Lw, wi = Math.round((w.u0 + x0) / T);
      const panel = tier === 4 && (side ? ((wi % 3) + 3) % 3 === 0 : false);
      if (panel) { q('metal', x0, x1, 0, H, 0.02, side ? C('#aab1b9') : C('#8c939b')); for (let y = 0.9; y < H - 0.5; y += 0.45) bx('metal', x0 + 0.1, x1 - 0.1, y, y + 0.05, 0, 0.12, C('#7d848c')); }
      else q('glassR', x0, x1, 0, H, 0, C(tier === 5 ? '#e8f0f6' : '#ffffff'));
      if (tier === 4) { if (!panel) bx('metal', x0 + 1.45, x0 + 1.55, 0.6, H - 0.6, 0, 0.25, dark); }
      else for (let y = 1.2; y < H - 0.6; y += 1.25) bx('metal', x0 + 0.05, x1 - 0.05, y, y + 0.06, 0.05, 0.42, steel);   // ring 5 louvres
      if (tier === 4 && !side && ((wi % 4) + 4) % 4 === 0) bx('paint', x0 - 0.25, x0 + 0.25, 0.6, H - 0.4, 0, 0.3, S.club);
      bx('metal', x0 - 0.12, x0 + 0.12, 0, H, 0, 0.35, dark);                                                                // bay pier
    }
    for (const y of [0, H / 3, (2 * H) / 3]) bx('metal', 0, Lw, y, y + (y ? 0.45 : 0.6), 0, 0.4, dark);                     // floor spandrels
    bx('concrete', 0, Lw, H - 0.55, H, 0, 0.5, C('#d8d5cf'));
  }
  // --- setback terrace on the ring below (sky garden): deck, glass balustrade, planters
  for (const [a, b] of g.decks || (g.deck ? [g.deck] : [])) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z);
    if (x1 - x0 > 0.5 && z1 - z0 > 0.5) {
      o.b('tread').box((x0 + x1) / 2, 0.04, (z0 + z1) / 2, x1 - x0, 0.08, z1 - z0, C('#cfcbc3'), { faces: 't' });
      if (tier === 4) for (let x = x0 + 3; x < x1 - 1; x += 6) o.inst('shrub', [x, 0.1, (z0 + z1) / 2, 0, [0.9, 0.8, 0.7]], C(hash01(x, o.seed & 255) < 0.5 ? '#4d7c32' : '#5d8a3a'));
    }
  }
  // --- exposed colonnade on the outer box line (rings 4 + 5 together read as one 22 m frame), ties back to the facade
  const yTop = H + crownH;
  for (const c of g.cols) {
    o.b('paint').box(c.p.x, yTop / 2, c.p.z, 0.75, yTop, 0.75, white, { faces: 'tnsew', ao: 0.8 });   // (feet are clamped inside the footprint by the callers)
    for (const ld of g.lines) if (Math.abs(ld.out.x * (c.p.x - ld.a.x) + ld.out.z * (c.p.z - ld.a.z)) < 0.2) { const q = c.p.clone().addScaledVector(ld.out, 0.39); o.b('neon').box(q.x, yTop / 2, q.z, ld.out.x ? 0.03 : 0.16, yTop - 0.4, ld.out.z ? 0.03 : 0.16, C('#fff3dc')); break; }
    for (const y of tier === 5 ? [H * 0.5, H - 0.4] : [H - 0.4]) o.b('paint').beam(c.p.clone().setY(y), c.tie.clone().setY(y), 0.35, 0.5, white);
  }
  // bracing between neighbouring columns: X on one side pair, chevrons on the other
  for (let i = 0; i + 1 < g.cols.length; i++) {
    const a = g.cols[i].p, b = g.cols[i + 1].p; if (a.distanceTo(b) > 6.5 || a.distanceTo(b) < 2) continue;
    if (side) { o.b('metal').tube(V(a.x, 0.3, a.z), V(b.x, H - 0.5, b.z), 0.14, 5, steel); o.b('metal').tube(V(b.x, 0.3, b.z), V(a.x, H - 0.5, a.z), 0.14, 5, steel); }
    else { const m = a.clone().add(b).multiplyScalar(0.5); o.b('metal').tube(V(a.x, 0.3, a.z), V(m.x, H - 0.5, m.z), 0.15, 5, steel); o.b('metal').tube(V(b.x, 0.3, b.z), V(m.x, H - 0.5, m.z), 0.15, 5, steel); }
  }
  for (const Lc of g.lines) {
    const lt = Lc.b.clone().sub(Lc.a), Ll = lt.length(); lt.normalize();
    if (!top) o.b('paint').beam(Lc.a.clone().setY(H - 0.25), Lc.b.clone().setY(H - 0.25), 0.5, 0.5, white);   // edge beam at the ring top
    { const q0 = Lc.a.clone().addScaledVector(Lc.out, 0.3), q1 = Lc.b.clone().addScaledVector(Lc.out, 0.3); o.b('neon').beam(q0.setY(0.25), q1.setY(0.25), 0.1, 0.1, mix(S.club, '#ffffff', 0.5)); }   // ledge light line
    if (!top) continue;
    // crown: open ring truss on the column tops + running LED band (club colour, strip mode: one wave per 36 m) + lit top chord
    const y0 = H - 2.4, y1 = H - 0.3, A = (y) => Lc.a.clone().setY(y), B = (y) => Lc.b.clone().setY(y);
    o.b('paint').beam(A(y1), B(y1), 0.6, 0.45, white); o.b('paint').beam(A(y0), B(y0), 0.45, 0.4, white);
    for (let s = 0; s < Ll - 0.1; s += 1.5) { const p = Lc.a.clone().addScaledVector(lt, s), p2 = Lc.a.clone().addScaledVector(lt, Math.min(Ll, s + 1.5)); o.b('metal').tube(p.clone().setY(y0), p2.clone().setY(y1), 0.07, 4, steel); }
    const nOut = Lc.out, k = 0.42, ym = (y0 + y1) / 2, u0 = Lc.u0 / 36, u1 = (Lc.u0 + Ll) / 36, clubLit = mix(S.club, '#ffffff', 0.3).multiplyScalar(2.2);
    const pa = Lc.a.clone().addScaledVector(nOut, k), pb = Lc.b.clone().addScaledVector(nOut, k);
    o.b('pulse').quad(pa.clone().setY(y0 - 0.1), pb.clone().setY(y0 - 0.1), pb.clone().setY(y1 + 0.2), pa.clone().setY(y1 + 0.2), nOut, clubLit, [[u0, -0.35], [u1, -0.35], [u1, -0.35], [u0, -0.35]]);
    o.b('paint').quad(pa.clone().addScaledVector(nOut, -0.05).setY(y0 - 0.1), pb.clone().addScaledVector(nOut, -0.05).setY(y0 - 0.1), pb.clone().addScaledVector(nOut, -0.05).setY(y1 + 0.2), pa.clone().addScaledVector(nOut, -0.05).setY(y1 + 0.2), nOut, C('#1c2026'));   // dark LED panel behind the light
    o.b('neon').beam(A(y1 + 0.24), B(y1 + 0.24), 0.14, 0.06, mix(S.club, '#ffffff', 0.35));
  }
  if (top && g.lines.length) o.anim({ kind: 'crown', pos: o.w(V(0, yTop, 0)) });
}

/** Front rail/fence, parapet glazing, columns, open-scaffold structure, press desks, terrace fences, back stair cores. */
function dressStand(o, def, piece, ctx, S, sec, L, Dm, x) {
  const m = o.b('metal'), rail = C('#c3c7cc');
  const hFront = sec.upper ? sec.fh : sec.pts[1][1];
  // front: glazed balustrade on upper tiers, fence on terraces, handrail on seated lower tiers
  if (sec.upper) o.b('glassT').box(0, sec.fh + 0.5, Dm / 2 - sec.lip - 0.15, L, 1.0, 0.03, C('#cfe0ea'), { faces: 'sn' });
  else if (S.terrace && def.look?.mat !== 'grass') {
    o.b('mesh').box(0, hFront + 1.0, Dm / 2 - 0.05, L, 2.0, 0.02, C('#c4c9ce'), { faces: 'sn', uvs: 1 });
    for (let u = -L / 2 + 0.05; u <= L / 2 - 0.04; u += 3) m.tube(V(u, 0, Dm / 2 - 0.05), V(u, hFront + 2.0, Dm / 2 - 0.05), 0.04, 5, rail);
    m.tube(V(-L / 2, hFront + 2.0, Dm / 2 - 0.05), V(L / 2, hFront + 2.0, Dm / 2 - 0.05), 0.035, 5, rail);
  } else m.tube(V(-L / 2, hFront + 0.9, Dm / 2 - 0.08), V(L / 2, hFront + 0.9, Dm / 2 - 0.08), 0.035, 5, rail);
  // back parapet: glass box band above the top row (concrete/modern) or plank rail (wood)
  const top = sec.pts[sec.capIdx], last = sec.rows[sec.rows.length - 1];
  if (S.mat === 'wood' && last) { const yr = last.h; for (let u = -L / 2 + 0.1; u <= L / 2 - 0.09; u += 2.5) o.b('wood').box(u, yr + 0.5, Dm / 2 - top[0] + 0.08, 0.1, 1.0, 0.1, S.cap); o.b('paint').box(0, yr + 0.95, Dm / 2 - top[0] + 0.08, L - 0.1, 0.08, 0.08, S.cap); }
  void top;
  // facade dressing per material
  const back = -Dm / 2;
  if (S.mat === 'modern') { // club-colour vertical fins over the curtain wall + plinth
    for (let u = -L / 2 + 0.75; u < L / 2; u += 1.5) o.b('paint').box(u, sec.H / 2, back + 0.2, 0.25, sec.H - 0.2, 0.4, (Math.round(x.worldU(u) / 1.5) % 4 === 0) ? S.club : C('#e7e4de'), { faces: 'tnew' });
    o.b('concrete').box(0, 1.4, back + 0.12, L, 2.8, 0.24, C('#9e9a92'), { faces: 'tnew' });
  }
  if (S.mat === 'wood' && !S.terrace) for (let u = -L / 2 + 0.15; u < L / 2; u += 3) o.b('wood').box(u, sec.H / 2, back + 0.13, 0.25, sec.H - 0.05, 0.25, C('#6e5238'));
  if (S.open) openScaffold(o, sec, L, Dm, S, x);
  if (def.look?.mat === 'glass' && !sec.upper) pressDesks(o, sec, L, Dm);
  // upper tier: slim columns under the soffit every 2 tiles (never on aisles)
  if (sec.upper) {
    const c = C('#d8d5cf');
    for (let k = 1; k < def.footprint[0]; k += 2) { const u = -L / 2 + k * T; if (x.aisles.some((a) => Math.abs(a - u) < 1)) continue; }
    void c;
  }
  // stair core towers at module ends on the back (lower tiers ≥ 3 deep, concrete/modern): club colour
  if (!sec.upper && !S.terrace && !S.open && S.mat !== 'wood' && def.footprint[1] >= 3) {
    for (let k = 0; k + 4 <= def.footprint[0]; k += 4) {
      const u = -L / 2 + k * T + 2 * T;
      o.b('concrete').box(u, sec.H * 0.5 - 0.1, back + 0.7, 2.6, sec.H - 0.2, 1.4, C('#c9c5bd'), { faces: 'tnew' });
      o.b('paint').box(u, sec.H - 0.9, back - 0.01, 2.6, 0.5, 0.02, S.club, { faces: 'n' });
      o.b('glass').box(u + 0.9, sec.H * 0.5, back - 0.01, 0.5, sec.H - 2.6, 0.02, C('#ffffff'), { faces: 'n' });
      o.b('atlas').panel(u, 2.0, back - 0.02, 2.0, 0.5, C('#ffffff'), atlasRect('eingang'), V(0, 0, -1));
      o.b('paint').box(u, 1.1, back - 0.015, 1.6, 2.2, 0.02, C('#1b1d22'), { faces: 'n' });
    }
  }
}

function openScaffold(o, sec, L, Dm, S, x) {
  const m = o.b('metal'), tc = C('#9aa1a9'), d0 = 1.4, dN = sec.pts[sec.capIdx][0];
  const hAt = (d) => { let h = sec.pts[1][1]; for (const r of sec.rows) if (d >= r.d0) h = r.h; return h; };
  for (let u = -L / 2 + 0.2; u <= L / 2 - 0.1; u += 2.5) {
    let prev = null;
    for (let d = d0; d <= dN + 0.01; d += 2.4) {
      const h = hAt(d), z = Dm / 2 - d; m.tube(V(u, 0, z), V(u, h, z), 0.045, 5, tc);
      if (prev) { m.tube(V(u, prev[1] * 0.5, prev[0]), V(u, h * 0.5, z), 0.03, 4, tc); m.tube(V(u, 0.15, prev[0]), V(u, h - 0.2, z), 0.03, 4, tc); }
      prev = [z, h];
    }
    m.tube(V(u, 0, Dm / 2 - dN), V(u, sec.H - 0.05, Dm / 2 - dN), 0.05, 5, tc);
  }
  for (const d of [d0, (d0 + dN) / 2, dN]) { const h = hAt(d) * 0.5, z = Dm / 2 - d; m.tube(V(-L / 2, h, z), V(L / 2, h, z), 0.035, 4, tc); m.tube(V(-L / 2, 0.2, z), V(L / 2, 0.2, z), 0.035, 4, tc); }
  // back: mesh sheeting with a club banner strip
  o.b('mesh').box(0, sec.H / 2, Dm / 2 - dN - 0.05, L, sec.H, 0.02, C('#7e868f'), { faces: 'sn', uvs: 1 });
  o.b('paint').box(0, sec.H * 0.55, Dm / 2 - dN - 0.1, L * 0.9, 1.2, 0.03, S.club, { faces: 'n' });
}

function pressDesks(o, sec, L, Dm) {
  const desk = C('#e9e6df');
  for (const r of sec.rows) {
    o.b('paint').box(0, r.h + 0.72, Dm / 2 - r.d0 + 0.14, L - 1.2, 0.05, 0.4, desk, { faces: 'tsnew' });
    for (let u = -L / 2 + 1.2; u < L / 2 - 1; u += 1.5) o.b('paint').box(u, r.h + 0.9, Dm / 2 - r.d0 + 0.18, 0.45, 0.3, 0.03, C('#1c1f24'));
  }
  const last = sec.rows[sec.rows.length - 1], z = Dm / 2 - last.d1;
  o.b('atlas').panel(0, sec.H - 0.35, Dm / 2 - sec.pts[sec.capIdx][0] + 0.03, 2.4, 0.45, C('#ffffff'), atlasRect('press'));
  void z;
}

// ------------------------------------------------------------------ corner bowl
export function buildCorner(o, def, piece, ctx) {
  const S = styleOf(def, ctx), Sm = def.footprint[0] * T, upper = !!def.stack, tier = tierOf(def);
  const sec = section(def, Sm, { upper, tier, setback: tier >= 4 && backCovered(o, ctx, piece.z || 0, [[0, -Sm / 2 - T / 2], [-Sm / 2 - T / 2, 0], [0, -Sm / 2 - 1.5 * T], [-Sm / 2 - 1.5 * T, 0]]) ? 0 : undefined });
  const segs = 28, samples = []; for (let j = 0; j <= segs; j++) samples.push({ phi: (j / segs) * Math.PI / 2 });
  const P = (d, y, s) => { const [dx, dz] = bowlDir(s.phi); return V(Sm / 2 + d * dx, y, Sm / 2 + d * dz); };
  const dirAt = (s0, s1) => { const [dx, dz] = bowlDir((s0.phi + s1.phi) / 2); return V(dx, 0, dz).normalize(); };
  const arcU = (d, s) => d * s.phi * 0.93;
  sweepEdges(o, sec, S, P, samples, { corner: true, dirAt, uOf: arcU });
  // open ends: without a stand continuing on the same level the section was open, so from outside you looked under the
  // treads and the facade edge stood alone like a stilt (Dan: "upper tiers on stilts"). Close them like straight stands do.
  {
    const z = piece.z || 0;
    const tileOf = (lx, lz) => { const w = o.w(V(lx, 0, lz)); return [Math.floor(w.x / T), Math.floor(w.z / T)]; };
    const e = Sm / 2 + T / 2, a = Sm / 2 - T / 2;
    const cov = (p, q) => !!standAt(ctx, ...tileOf(...p), z) && !!standAt(ctx, ...tileOf(...q), z);
    if (!cov([-a, e], [a, e])) capSection(o, sec, S, (d, y) => P(d, y, samples[0]), V(0, 0, 1));
    if (!cov([e, -a], [e, a])) capSection(o, sec, S, (d, y) => P(d, y, samples[segs]), V(1, 0, 0));
  }
  // flat cap between the parapet arc and the square outer edge + the square facade
  const dl = sec.pts[sec.capIdx][0], H = sec.H, Ds = sec.Db || Sm;
  const Q = (s, y) => { const [dx, dz] = bowlDir(s.phi); const m = Math.max(Math.abs(dx), Math.abs(dz)); return V(Sm / 2 + Ds * dx / m, y, Sm / 2 + Ds * dz / m); };
  let len = 0;
  for (let j = 0; j < segs; j++) {
    const s0 = samples[j], s1 = samples[j + 1];
    o.b(S.mat === 'wood' ? 'wood' : 'concrete').quad(P(dl, H, s0), Q(s0, H), Q(s1, H), P(dl, H, s1), V(0, 1, 0), S.side);
    o.b(S.capMat).quad(P(dl, H + 0.01, s0), P(dl + 0.35, H + 0.01, s0), P(dl + 0.35, H + 0.01, s1), P(dl, H + 0.01, s1), V(0, 1, 0), S.cap);
    if (S.open || sec.bays) continue;
    const q0 = Q(s0, 0), q1 = Q(s1, 0), seg = q0.distanceTo(q1);
    const mid = q0.clone().add(q1).multiplyScalar(0.5).sub(V(Sm / 2, 0, Sm / 2));
    const on = Math.abs(mid.x) > Math.abs(mid.z) ? V(Math.sign(mid.x), 0, 0) : V(0, 0, Math.sign(mid.z));
    const fm = S.facadeMat, vs = fm === 'facade' ? 7.5 : H, vb = upper ? 0 : 0, vt = upper ? 0.75 : 1;
    o.b(fm).quad(q0, Q(s1, 0), Q(s1, H), Q(s0, H), on, C('#ffffff'), [[len, vb * vs], [len + seg, vb * vs], [len + seg, vt * vs], [len, vt * vs]]);
    len += seg;
  }
  if (!sec.bays && S.mat === 'modern' && !S.terrace && tier <= 3 && podiumBelowRing4(ctx, o, piece, def) && !backCovered(o, ctx, piece.z || 0, [[0, -Sm / 2 - T / 2], [-Sm / 2 - T / 2, 0], [0, -Sm / 2 - 1.5 * T], [-Sm / 2 - 1.5 * T, 0]]))
    podium(o, sec, [{ a: V(-Sm / 2, 0, -Sm / 2), b: V(Sm / 2, 0, -Sm / 2), n: V(0, 0, -1), u0: 0 }, { a: V(-Sm / 2, 0, Sm / 2), b: V(-Sm / 2, 0, -Sm / 2), n: V(-1, 0, 0), u0: 0 }], tier);
  if (sec.bays) { // rings 4/5: two bay walls on the set-back square, colonnade + crown on the outer box line (both legs)
    const f = Sm / 2 - Ds, e = Sm / 2, zo = -Sm / 2 + 0.45, wu = (lx, lz) => { const w = o.w(V(lx, 0, lz)); return Math.abs(w.x) + Math.abs(w.z); };
    const prev = Sm / 2 - (Sm - (SETBACK[tier - 1] || 0));
    ringArch(o, def, piece, ctx, S, sec, {
      walls: [{ a: V(f, 0, f), b: V(e, 0, f), n: V(0, 0, -1), u0: wu(f, f) }, { a: V(f, 0, e), b: V(f, 0, f), n: V(-1, 0, 0), u0: wu(f, e) }],
      lines: [{ a: V(zo, 0, zo), b: V(e, 0, zo), u0: wu(zo, zo), out: V(0, 0, -1) }, { a: V(zo, 0, e), b: V(zo, 0, zo), u0: wu(zo, e), out: V(-1, 0, 0) }],
      cols: [{ p: V(zo, 0, zo), tie: V(f, 0, f) }, { p: V(0, 0, zo), tie: V(0, 0, f) }, { p: V(zo, 0, 0), tie: V(f, 0, 0) }],   // zo keeps the feet 0.45 m inside
      decks: [[V(prev, 0, prev), V(e, 0, f)], [V(prev, 0, f), V(f, 0, e)]], side: (piece.rot | 0) & 3,
    });
  }
  // seats along arcs, diagonal aisle; terrace = standing spots
  const nRows = sec.rows.length;
  for (const r of sec.rows) {
    const rd = r.d0 + 0.32, N = 64, pts = [];
    for (let j = 0; j <= N; j++) { const [dx, dz] = bowlDir((j / N) * Math.PI / 2); pts.push(V(Sm / 2 + rd * dx, r.h, Sm / 2 + rd * dz)); }
    const acc = [0]; for (let j = 1; j <= N; j++) acc.push(acc[j - 1] + pts[j].distanceTo(pts[j - 1]));
    const Lc = acc[N], col = S.seat[(Math.floor(r.i / 6) + (upper ? 1 : 0)) & 1];
    // band segments (two halves around the aisle)
    if (!S.terrace) for (const [a0, a1] of [[0, N / 2 - 1], [N / 2 + 1, N]]) for (let j = a0; j < a1; j++) {
      const p0 = pts[j], p1 = pts[j + 1], t = p1.clone().sub(p0).normalize(), n = V(-t.z, 0, t.x); if (n.dot(V(Sm / 2 - p0.x, 0, Sm / 2 - p0.z)) < 0) n.negate();
      const w0 = n.clone().multiplyScalar(0.22);
      if (S.bench) o.b('wood').quad(p0.clone().add(w0).setY(r.h + 0.44), p1.clone().add(w0).setY(r.h + 0.44), p1.clone().sub(w0).setY(r.h + 0.44), p0.clone().sub(w0).setY(r.h + 0.44), V(0, 1, 0), C('#c9a77c'));
      else o.b('paint').quad(p0.clone().add(w0).setY(r.h + 0.06), p1.clone().add(w0).setY(r.h + 0.06), p1.clone().sub(w0).setY(r.h + 0.06), p0.clone().sub(w0).setY(r.h + 0.06), V(0, 1, 0), shade(col, 0.85));
    }
    for (let s = 0.3; s < Lc - 0.25; s += 0.5) {
      if (Math.abs(s - Lc / 2) < 0.6) continue;
      let j = 1; while (j < N && acc[j] < s) j++;
      const t = (s - acc[j - 1]) / (acc[j] - acc[j - 1] || 1);
      const lp = pts[j - 1].clone().lerp(pts[j], t), tg = pts[j].clone().sub(pts[j - 1]).normalize();
      let n = V(-tg.z, 0, tg.x); if (n.dot(V(Sm / 2 - lp.x, 0, Sm / 2 - lp.z)) < 0) n.negate();
      const yaw = Math.atan2(n.x, n.z);
      if (S.terrace) { o.seat(lp, yaw, { kind: 'stand', row: r.i, rows: nRows }); continue; }
      if (!S.bench) o.inst(S.seatProto, [lp.x, lp.y, lp.z, yaw, 1], col);
      o.seat(lp, yaw, { kind: 'seat', row: r.i, rows: nRows });
    }
  }
  // diagonal aisle steps
  const diag = bowlDir(Math.PI / 4); let prev = sec.upper ? sec.fh - 1.1 : 1.2;
  for (const r of sec.rows) {
    const half = (r.h - prev) / 2, dm = r.d0 + sec.pitch * 0.25, c = V(Sm / 2 + dm * diag[0], 0, Sm / 2 + dm * diag[1]);
    o.b(S.treadMat === 'grass' ? 'wood' : S.treadMat).push(new THREE.Matrix4().makeTranslation(c.x, 0, c.z).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 4)))
      .box(0, prev + half / 2, 0, 1.1, Math.max(0.02, half), sec.pitch * 0.5, mix(S.tread, '#ffffff', 0.12)).pop();
    prev = r.h;
  }
  // front rail along the arc
  const hFront = sec.upper ? sec.fh : sec.pts[1][1];
  for (let j = 0; j < segs; j++) {
    const a = P(sec.upper ? sec.lip : 0.08, hFront + 0.9, samples[j]), b = P(sec.upper ? sec.lip : 0.08, hFront + 0.9, samples[j + 1]);
    if (sec.upper) { const a0 = a.clone().setY(sec.fh), b0 = b.clone().setY(sec.fh); o.b('glassT').quad(a0, b0, b0.clone().setY(sec.fh + 1), a0.clone().setY(sec.fh + 1), V(1, 0, 1), C('#cfe0ea')); }
    else o.b('metal').tube(a, b, 0.035, 5, C('#c3c7cc'));
    if (S.terrace) { const a0 = a.clone().setY(hFront), b0 = b.clone().setY(hFront); o.b('mesh').quad(a0, b0, b0.clone().setY(hFront + 2.0), a0.clone().setY(hFront + 2.0), V(1, 0, 1), C('#c4c9ce'), [[0, 0], [a0.distanceTo(b0), 0], [a0.distanceTo(b0), 2.0], [0, 2.0]]); }
  }
  return sec;
}

// ------------------------------------------------------------------ VIP boxes (Logen) + Sky-Lounge
export function buildBoxes(o, def, piece, ctx) {
  const [fw, fd] = def.footprint, L = fw * T, Dm = fd * T, H = def.height * ZU, front = Dm / 2;
  const onRoof = def.stack?.on?.includes('roof');
  const c = C('#e9e6e0'), dark = C('#2b2f35'), wood = C('#8a5a3a');
  // floor slab + soffit, balcony seats, glass wall, roof slab with cap, back wall
  o.b('concrete').box(0, 0.35, 0, L, 0.7, Dm, C('#bdb9b1'));
  const balcony = onRoof ? 4.5 : 3.6, gz = front - balcony;
  const rows = onRoof ? 3 : 3;
  for (let i = 0; i < rows; i++) {
    const zz = front - 0.6 - i * 0.95, hh = 0.7 + i * 0.32;
    o.b('tread').box(0, (0.7 + hh) / 2, zz - 0.2, L, hh - 0.7 + 0.01, 0.95, C('#d6d2ca'));
    for (let u = -L / 2 + 0.5; u < L / 2 - 0.4; u += 0.6) { if (Math.abs(((u + L / 2) % 7.5) - 3.75) < 0.4) continue; o.inst('seatPad', [u, hh, zz, 0, 1], i & 1 ? C('#3a3e45') : C('#33363c')); o.seat(V(u, hh, zz), 0, { kind: 'vip', row: i, rows }); }
  }
  o.b('glassT').box(0, 1.4, front - 0.05, L, 1.1, 0.03, C('#d8e6ee'), { faces: 'sn' });
  // glazing with mullions per box (every 3.75 m), lit interiors at night (glass mat)
  o.b('glass').box(0, (0.7 + H - 0.9) / 2 + 0.0, gz - 0.2, L, H - 1.6, 0.2, C('#ffffff'), { faces: 's' });
  for (let u = -L / 2; u <= L / 2 + 0.01; u += 3.75) o.b('paint').box(u, (0.7 + H - 0.9) / 2, gz - 0.12, 0.18, H - 1.6, 0.16, dark);
  // interior hint behind glass (bar counter + lounge colour)
  o.b('paint').box(0, 1.2, gz - 1.0, L - 1, 1.0, 0.5, wood);
  // roof slab with club-colour fascia + downlights
  o.b('concrete').box(0, H - 0.4, 0, L, 0.8, Dm, C('#d8d5cf'));
  o.b('paint').box(0, H - 0.4, front - 0.04, L, 0.8, 0.06, mix(ctx.theme?.team?.home?.main || '#b8423f', '#000', 0.25), { faces: 's' });
  for (let u = -L / 2 + 1.5; u < L / 2; u += 3) o.b('lamp').box(u, H - 0.81, front - 1.5, 0.4, 0.02, 0.4, C('#ffffff'), { faces: 'b', bottom: true });
  if (!onRoof) { o.b('gravel').box(0, H + 0.005, 0, L - 0.4, 0.01, Dm - 0.4, C('#ffffff'), { faces: 't' }); for (let u = -L / 2 + 1.5; u < L / 2 - 1; u += 3) o.b('glass').box(u, H + 0.08, -Dm / 4, 1.6, 0.16, 1.2, C('#ffffff'), { faces: 'tsnew' }); }
  o.b('plaster').box(0, H / 2, -Dm / 2 + 0.1, L, H, 0.2, c, { faces: 'new' });
  if (onRoof) { // sky-lounge: rooftop pavilion with planters + umbrellas on the deck
    for (const s of [-1, 1]) o.inst('umbrella', [s * L * 0.3, 0.7, front - 1.4, 0, 0.8], C('#f4f3ef'));
    for (let u = -L / 2 + 1; u < L / 2; u += 3) o.inst('shrub', [u, 0.7, -Dm / 2 + 0.8, 0, [0.6, 0.6, 0.4]], C('#4d7c32'));
  }
}

// ------------------------------------------------------------------ helpers
import { ATLAS, signAtlas } from '../textures.js';
export function atlasRect(name) { signAtlas(); return ATLAS[name] || ATLAS.white; }
export const _unused = { fpOf, hash01 };
