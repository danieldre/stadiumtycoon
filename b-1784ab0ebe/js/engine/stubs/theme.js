// Fallback palette (used only if js/theme.js from DESIGN fails to load). Same shape as js/theme.js.
export const ui = { gold: '#ffcf3f', goldHi: '#ffe27a', green: '#43c463', sky: '#9fdcff', red: '#e5483b', text: '#f4f1ea', night: '#121a17', fame: '#ffd84d' };
export const ground = { bg: '#142019', vignette: 'rgba(4,8,16,.72)', terrain: '#1c2e22', terrainAlt: '#203426', plaza: '#384150', plazaLine: 'rgba(255,255,255,.05)', path: '#4a5466', dirt: '#7a5a3a', tree: ['#2f6b3a', '#357a40', '#2a5e34'], treeTrunk: '#5a3d24', lamp: '#ffe9a8' };
export const pitch = {
  grass: { c1: '#6cc35a', c2: '#5fb64f', line: 'rgba(255,255,255,.85)', apron: '#3d8a3a' },
  turf: { c1: '#4fbf6a', c2: '#45b35f', line: 'rgba(255,255,255,.92)', apron: '#2f7c46' },
  hybrid: { c1: '#74d063', c2: '#62bf53', line: '#ffffff', apron: '#357f3a' },
  worn: { c1: '#8fae55', c2: '#7f9f4a', line: 'rgba(255,255,255,.6)', apron: '#6b7d3c' },
};
export const eras = {
  bolzplatz: { seat: ['#8a6a48', '#7b5d3e'], riser: '#6d5a45', shell: '#5c4a38', band: '#9c7b55', windows: '#ffe2a0', roof: '#7b8a7a', roofEdge: '#5e6b5d' },
  amateur: { seat: ['#2f6fd0', '#2a62b8'], riser: '#8f8a82', shell: '#7c776f', band: '#2f6fd0', windows: '#ffe9a8', roof: '#c9cfd6', roofEdge: '#9aa3ad' },
  regional: { seat: ['#d32f2f', '#b71c1c'], riser: '#a7a29c', shell: '#8d8780', band: '#d32f2f', windows: '#ffe9a8', roof: '#e3e8ee', roofEdge: '#b2bac4' },
  profi: { seat: ['#d32f2f', '#b71c1c'], riser: '#b4b0aa', shell: '#9a958e', band: '#e53935', windows: '#fff0c2', roof: '#eef2f6', roofEdge: '#c2c9d2' },
  arena: { seat: ['#c62828', '#e53935'], riser: '#c9c6c1', shell: '#3a4250', band: '#ff5a4a', windows: '#fff4d6', roof: '#f4f7fa', roofEdge: '#cfd6de', glass: 'rgba(160,210,255,.35)' },
  mega: { seat: ['#e53935', '#ffca28'], riser: '#d6d3ce', shell: '#1f2733', band: '#ffcf3f', windows: '#ffffff', roof: '#f8fafc', roofEdge: '#9fdcff', glass: 'rgba(159,220,255,.45)', led: ['#ff3d6e', '#ffcf3f', '#4dabf7', '#7dff96'] },
};
export const eraOrder = ['bolzplatz', 'amateur', 'regional', 'profi', 'arena', 'mega'];
export function eraByIndex(i) { return eras[eraOrder[Math.max(0, Math.min(eraOrder.length - 1, i | 0))]]; }
export function eraPalette(era, stageIndex = 0) { return (era && eras[era]) || eraByIndex(Math.floor(stageIndex / 2)); }
export const roof = {
  partial: { top: '#e3e8ee', side: '#b2bac4', shadow: 'rgba(0,0,0,.28)' },
  full: { top: '#eef2f6', side: '#c2c9d2', shadow: 'rgba(0,0,0,.32)' },
  retractable: { top: '#f4f7fa', side: '#9fdcff', rail: '#5b6575', shadow: 'rgba(0,0,0,.30)' },
};
export const crowd = { home: ['#e53935', '#d32f2f', '#ffffff', '#f5f5f5', '#ffca28'], away: ['#1e88e5', '#1565c0'], neutral: ['#2b2f36', '#5b6575', '#c9c6c1'], skin: ['#f3cfaa', '#e0b48c', '#c68d5e', '#8d5a3b'], mix: { home: 0.72, away: 0.12, neutral: 0.16 }, empty: 'rgba(0,0,0,.18)' };
export const players = { home: '#e53935', away: '#1e88e5', keeper: '#ffca28', ref: '#111111', ball: '#ffffff' };
export const light = { flood: { mast: '#5b6575', head: '#fffbe6', glow: 'rgba(255,246,200,.55)', cone: 'rgba(255,246,200,.10)' }, pitchGlow: 'rgba(255,255,230,.10)', windowsOn: '#ffe9a8' };
export const features = {
  floodlights: light.flood,
  scoreboard: { body: '#0b0f14', frame: '#3b4654', digits: '#ffcf3f', live: '#ff6b5e' },
  'led-halo': { colors: ['#ff3d6e', '#ffcf3f', '#4dabf7', '#7dff96'] },
  fanzone: { tent: ['#e53935', '#ffffff', '#ffcf3f'], ground: '#4a5466' },
  hotel: { body: '#2b3442', glass: '#9fdcff', windows: '#ffe9a8' },
  'rooftop-pool': { water: '#4dd0e1', deck: '#d7ccc8' },
  'drone-show': { colors: ['#9fdcff', '#ffffff', '#ffcf3f'] },
  monorail: { track: '#c9c6c1', car: '#f4f7fa', stripe: '#e53935' },
  generic: { body: '#3a4250', top: '#5b6575', accent: '#ffcf3f' },
};
export const floatText = { money: { fill: '#ffe066', stroke: '#3b2a00' }, bonus: { fill: '#9cff8a', stroke: '#0e3b05' }, goal: { fill: '#ffffff', bg: '#e5483b' }, font: '800 15px system-ui, sans-serif' };
export const blueprint = { fill: 'rgba(90,180,255,0.22)', stroke: 'rgba(170,225,255,0.95)', dash: [4, 3] };
const theme = { ui, ground, pitch, eras, eraOrder, eraByIndex, eraPalette, roof, crowd, players, light, features, floatText, blueprint, __stub: true };
export default theme;
