// Fallback-Projektion, wenn der Aufrufer kein `iso` mitgibt: eine eigene Instanz der ENGINE-Projektion
// (js/render/core/iso.js) ohne Ansichtsdrehung. ENGINE reicht beim Rendern seine synchronisierte Instanz als opts.iso.
import { createIso } from '../core/iso.js';
const iso = createIso();
export default iso;
export const { TILE_W, TILE_H, Z_H } = iso;
