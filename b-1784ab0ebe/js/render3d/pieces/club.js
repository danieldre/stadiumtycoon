// Club colours for the 3D art, from js/theme.js (team.home / team.away). seatReal[0] is the realistic plastic-seat tone of the
// club colour (what the art used to hard-code as #b8423f), main/alt are the UI colours. Builders use the shared Color objects
// below; wrap() in index.js calls syncClub(ctx) before every build, so a theme change + rebuild recolours everything.
// GeoBuilder copies colours into vertex arrays, so never mutate CLUB & co. in a builder (use mix/shade, which clone).
import * as THREE from '../core/three.js';
import themeDefault from '../../theme.js';

export const CLUB = new THREE.Color('#b8423f');      // club colour (signs, fascias, flags, awnings, ring beams)
export const CLUB2 = new THREE.Color('#a83b38');     // second seat tone
export const CLUB_ALT = new THREE.Color('#f4f3ef');  // club second colour (white)
export const AWAY = new THREE.Color('#3d76ad');      // away colour (dugouts, away block)
let sig = '';

/** hex strings of the current club colours (textures, canvas signs) */
export function clubHex(theme = themeDefault) {
  const h = (theme && theme.team && theme.team.home) || {}, a = (theme && theme.team && theme.team.away) || {};
  const sr = h.seatReal || [], ar = a.seatReal || [];
  return { main: sr[0] || h.kit || h.main || '#b8423f', main2: sr[1] || sr[0] || '#a83b38', alt: h.alt && h.alt !== '#ffffff' ? h.alt : '#f4f3ef', away: ar[0] || a.kit || a.main || '#3d76ad' };
}
/** point the shared colours at ctx.theme (or js/theme.js). Cheap: string compare when nothing changed. */
export function syncClub(ctx) {
  const c = clubHex((ctx && ctx.theme) || themeDefault);
  const s = c.main + c.main2 + c.alt + c.away; if (s === sig) return c;
  sig = s; CLUB.set(c.main); CLUB2.set(c.main2); CLUB_ALT.set(c.alt); AWAY.set(c.away);
  return c;
}
syncClub(null);
