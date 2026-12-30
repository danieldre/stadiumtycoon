// Builder output collector. Builders model in the piece LOCAL frame (units.js pieceMatrix) and call:
//   o.b('concrete').box(...)            geometry per shared material key
//   o.inst('seat', localMatrix, colour)  instanced prototype (protos.js)
//   o.seat(localPos, localYaw, info)     → ctx.seatSink (world coords) for CROWD3D
//   o.light({...}) / o.anim({...})
// finish() → BuildResult:
//   { matrix: Matrix4 local→world, geos: {matKey: BufferGeometry (LOCAL)}, inst: [{proto, m: Matrix4 (WORLD), c: Color|null}],
//     lights: [{kind, pos: Vector3, target?: Vector3, color, power, angle}] (WORLD), anim: [...], pickBox: Box3 (WORLD), castShadow, tris }
import * as THREE from '../core/three.js';
import { GeoBuilder } from './geo.js';
import { pieceMatrix, pickBoxOf, hash01, rng, T, ZU, fpOf } from './units.js';

export class Out {
  constructor(def, piece, ctx) {
    this.def = def; this.piece = piece; this.ctx = ctx || {};
    this.M = pieceMatrix(piece, def);
    this.B = {}; this.instances = []; this.lights = []; this.anims = []; this.seats = 0;
    const [w, h] = fpOf(def, piece.rot | 0);
    this.L = (def.footprint?.[0] || 1) * T; this.D = (def.footprint?.[1] || 1) * T; this.H = (def.height || 0) * ZU;
    this.fw = w; this.fh = h;
    this.seed = Math.floor(hash01(piece.x | 0, piece.y | 0, piece.z | 0, (piece.uid | 0) * 0 + strHash(def.id)) * 2 ** 31);
    this.rnd = rng(this.seed);
    this.yaw = [0, -Math.PI / 2, Math.PI, Math.PI / 2][(piece.rot | 0) & 3];
  }
  b(key) { return this.B[key] || (this.B[key] = new GeoBuilder()); }
  /** local matrix (or [x,y,z,yaw,scale|[sx,sy,sz]]) → world instance */
  inst(proto, m, c) {
    let mm = m;
    if (Array.isArray(m)) { const [x, y, z, yaw = 0, s = 1] = m; const sc = Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s); mm = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), sc); }
    this.instances.push({ proto, m: this.M.clone().multiply(mm), c: c ? (typeof c === 'string' ? new THREE.Color(c) : c.clone()) : null });
  }
  /** Seat slot for CROWD3D: local position (seat floor), local yaw (0 = facing local +z), info {kind:'seat'|'stand'|'vip', row, block}. */
  seat(lp, yawL, info = {}) {
    const sink = this.ctx.seatSink; this.seats++;
    if (!sink) return;
    const w = lp.clone().applyMatrix4(this.M);
    const k = info.kind || 'seat', rec = { uid: this.piece.uid, id: this.def.id, x: w.x, y: w.y, z: w.z, yaw: yawL + this.yaw, row: info.row ?? 0, tier: (this.piece.z || 0) > 0 ? 1 : 0, ...info, kind: k === 'stand' ? 'stand' : 'seat', seatType: k };
    if (typeof sink === 'function') sink(rec); else if (sink.add) sink.add(rec); else if (sink.push) sink.push(rec);
  }
  light(l) { const r = { ...l }; if (r.pos) r.pos = r.pos.clone().applyMatrix4(this.M); if (r.target) r.target = r.target.clone().applyMatrix4(this.M); this.lights.push(r); }
  anim(a) { this.anims.push({ ...a, uid: this.piece.uid, matrix: this.M }); }
  /** local point → world */
  w(v) { return v.clone().applyMatrix4(this.M); }
  finish() {
    const geos = {}; let tris = 0;
    for (const [k, b] of Object.entries(this.B)) if (!b.empty) { geos[k] = b.geometry(); tris += b.triCount; }
    return { matrix: this.M, geos, inst: this.instances, lights: this.lights, anim: this.anims, pickBox: this.pickLift ? pickBoxOf(this.piece, this.def).translate(new THREE.Vector3(0, this.pickLift, 0)) : pickBoxOf(this.piece, this.def), castShadow: true, tris, seats: this.seats, kind: this.def.look?.kind, id: this.def.id };
  }
}

export function strHash(s) { let h = 0; for (let i = 0; i < (s || '').length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
