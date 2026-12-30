// Local mirror of ENGINE's js/render/core/iso.js (contract: toScreen(x,y,z), TILE_W, TILE_H).
// Used only until/unless the real module loads; view.js swaps it in automatically.
// Grid units: x/y in tiles, z in tile-heights (1 z = Z_H px at zoom 1, same as ENGINE core).
export const TILE_W = 64, TILE_H = 32, Z_H = 24;
export function toScreen(x, y, z = 0) { return { x: (x - y) * TILE_W / 2, y: (x + y) * TILE_H / 2 - z * Z_H }; }
