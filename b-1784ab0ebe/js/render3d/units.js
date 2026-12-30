// Stadion-Tycoon 3D world units: the ONE place for the scale (owned by CORE3D per docs/3D-CONTRACT.md; ART3D + CROWD3D import it).
//
// Dan, 23 Dec 22:00: 1 tile = 3 m, 1 height unit = 2.25 m (as in the spike); the pitch becomes 40×28 tiles = 120×84 m
// (LOGIC is migrating). Never hard-code the pitch size: read state.world.pitch / grid.pitch.
//
// Projection: the orthographic camera mirrors the game's 2D dimetric (TILE_W 64 / TILE_H 32 at zoom 1, elevation 30°,
// azimuth 45° + view·90°), so on the ground (z = 0) every CSS↔tile mapping of js/world/camera.js is exact in 3D.
// Heights: 2D draws Z_H = 24 px per height unit, 3D shows ZU·PXM·cos30° = 29.4 px. That's the same projection with
// Z_H scaled by ZK = ZU / ZU_PROJ (≈ 1.2247), so while 3D is active the renderer wraps camera.tileToCss/cssToTile to
// scale z by ZK. world.toScreenPx, world.pickPiece's height planes, DOM/MOTION overlays and stacking planes all stay exact.
import * as THREE from './core/three.js';
import { TILE_W, Z_H } from '../render/core/iso.js';

export const T = 3;                                          // metres per tile
export const ZU = 2.25;                                      // metres per height unit (def.height, piece.z)
export const EL = Math.PI / 6;                               // camera elevation (2:1 diamonds)
export const PXM = (TILE_W / 2) * Math.SQRT2 / T;            // CSS px per metre at zoom 1 (ground)
export const ZU_PROJ = Z_H / (PXM * Math.cos(EL));           // metres per height unit that the 2D Z_H would imply
export const ZK = ZU / ZU_PROJ;                              // 3D height px / 2D height px
export const ROT_Y = [0, -Math.PI / 2, Math.PI, Math.PI / 2]; // piece rot → yaw; rot 0 front = +Z (south), 1 W, 2 N, 3 E
export const CHUNK = 16;                                     // tiles per chunk edge (48 m)

/** World convention: tile (x, y) min corner → (x·T, z·ZU, y·T); +X east, +Z south, +Y up, origin at tile (0,0). */
export const toM = (x, y, z = 0) => [x * T, z * ZU, y * T];
export const tileToWorld = (x, y, z = 0) => new THREE.Vector3(x * T, z * ZU, y * T);
export const worldToTile = (v) => [Math.floor(v.x / T), Math.floor(v.z / T)];
/** Rotated footprint [w, h] in tiles (rot 1/3 swaps). */
export function fpOf(def, rot = 0) { const f = (def && def.footprint) || [1, 1]; return rot & 1 ? [f[1], f[0]] : [f[0], f[1]]; }
/** Piece local frame → world: origin = centre of the footprint on the piece base (z·ZU), local +X = footprint[0], local +Z = front. */
export function pieceMatrix(piece, def) {
  const [w, h] = fpOf(def, piece.rot | 0);
  return new THREE.Matrix4().makeTranslation((piece.x + w / 2) * T, (piece.z || 0) * ZU, (piece.y + h / 2) * T)
    .multiply(new THREE.Matrix4().makeRotationY(ROT_Y[(piece.rot | 0) & 3]));
}
/** Pick box (world AABB) = footprint × height. */
export function pickBoxOf(piece, def) {
  const [w, h] = fpOf(def, piece.rot | 0), y0 = (piece.z || 0) * ZU;
  return new THREE.Box3(new THREE.Vector3(piece.x * T, y0, piece.y * T), new THREE.Vector3((piece.x + w) * T, y0 + Math.max(0.2, (+def.height || 0) * ZU), (piece.y + h) * T));
}
