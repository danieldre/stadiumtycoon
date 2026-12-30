// Idle Matchday – Palette für den Canvas-Renderer (ENGINE) und FX (MOTION).
// Spiegelt ui/tokens.css. Alle Farben sind CSS-Farbstrings (Canvas-kompatibel).
// Era-IDs kommen von LOGIC; unbekannte Eras fallen über eraByIndex() auf die Leiter zurück.

export const ui = {
  gold: '#ffcf3f', goldHi: '#ffe27a', goldDeep: '#8a5a00',
  green: '#43c463', greenText: '#8dff7a', greenDeep: '#1b6b2c',
  sky: '#9fdcff', skyLo: '#4dabf7', red: '#e5483b', redHi: '#ff6b5e',
  text: '#f4f1ea', night: '#121a17', fame: '#ffd84d',
};

// Untergrund / Umgebung
export const ground = {
  bg: '#142019',                 // Hintergrund hinter allem (Nacht-Rasen)
  vignette: 'rgba(4,8,16,.72)',
  terrain: '#1c2e22',            // Wiese um das Gelände
  terrainAlt: '#203426',
  plaza: '#384150',              // Vorplatz (Pflaster)
  plazaLine: 'rgba(255,255,255,.05)',
  path: '#4a5466',
  dirt: '#7a5a3a',               // Bolzplatz-Anfang
  tree: ['#2f6b3a', '#357a40', '#2a5e34'],
  treeTrunk: '#5a3d24',
  lamp: '#ffe9a8',
};

// Spielfläche je Untergrund (StageDescriptor.ground)
export const pitch = {
  grass:  { c1: '#6cc35a', c2: '#5fb64f', line: 'rgba(255,255,255,.85)', apron: '#3d8a3a' },
  turf:   { c1: '#4fbf6a', c2: '#45b35f', line: 'rgba(255,255,255,.92)', apron: '#2f7c46' },
  hybrid: { c1: '#74d063', c2: '#62bf53', line: '#ffffff',              apron: '#357f3a' },
  worn:   { c1: '#8fae55', c2: '#7f9f4a', line: 'rgba(255,255,255,.6)', apron: '#6b7d3c' }, // Stufe 0/1
};

// Tribünen je Ära: seat = Sitzfarben (abwechselnd), riser = Stufen/Beton, shell = Außenhülle,
// band = Zierband, windows = beleuchtete Fenster, roof = Dachfarbe, roofEdge = Dachkante.
export const eras = {
  bolzplatz: { seat: ['#8a6a48', '#7b5d3e'], riser: '#6d5a45', shell: '#5c4a38', band: '#9c7b55', windows: '#ffe2a0', roof: '#7b8a7a', roofEdge: '#5e6b5d' },
  amateur:   { seat: ['#2f6fd0', '#2a62b8'], riser: '#8f8a82', shell: '#7c776f', band: '#2f6fd0', windows: '#ffe9a8', roof: '#c9cfd6', roofEdge: '#9aa3ad' },
  regional:  { seat: ['#d32f2f', '#b71c1c'], riser: '#a7a29c', shell: '#8d8780', band: '#d32f2f', windows: '#ffe9a8', roof: '#e3e8ee', roofEdge: '#b2bac4' },
  profi:     { seat: ['#d32f2f', '#b71c1c'], riser: '#b4b0aa', shell: '#9a958e', band: '#e53935', windows: '#fff0c2', roof: '#eef2f6', roofEdge: '#c2c9d2' },
  arena:     { seat: ['#c62828', '#e53935'], riser: '#c9c6c1', shell: '#3a4250', band: '#ff5a4a', windows: '#fff4d6', roof: '#f4f7fa', roofEdge: '#cfd6de', glass: 'rgba(160,210,255,.35)' },
  mega:      { seat: ['#e53935', '#ffca28'], riser: '#d6d3ce', shell: '#1f2733', band: '#ffcf3f', windows: '#ffffff', roof: '#f8fafc', roofEdge: '#9fdcff', glass: 'rgba(159,220,255,.45)', led: ['#ff3d6e', '#ffcf3f', '#4dabf7', '#7dff96'] },
};
// Zukunft (Stufe 24+): Glas, Neon, Weltraum-Chrom. Renderer darf es nutzen oder auf `mega` mappen.
eras.zukunft = { seat: ['#7c4dff', '#4dd0e1'], riser: '#cfd8e3', shell: '#141a26', band: '#4dd0e1', windows: '#e0f7ff', roof: '#eaf6ff', roofEdge: '#7c4dff', glass: 'rgba(124,77,255,.35)', led: ['#7c4dff', '#4dd0e1', '#ff3d6e', '#ffffff'] };
export const eraOrder = ['bolzplatz', 'amateur', 'regional', 'profi', 'arena', 'mega'];
// LOGIC-Era-IDs → Palette (gleiches Mapping wie ENGINE)
export const eraAlias = { dorf: 'bolzplatz', amateur: 'amateur', profi: 'profi', elite: 'arena', mega: 'mega', zukunft: 'zukunft' };
export function eraByIndex(i) { return eras[eraOrder[Math.max(0, Math.min(eraOrder.length - 1, i | 0))]]; }
export function eraPalette(era, stageIndex = 0) {
  const k = eraAlias[era] || era;
  if (k && eras[k]) return eras[k];
  return eraByIndex(Math.floor(stageIndex / 5));
}

// Dach-Varianten (StageDescriptor.roof)
export const roof = {
  partial: { top: '#e3e8ee', side: '#b2bac4', shadow: 'rgba(0,0,0,.28)' },
  full: { top: '#eef2f6', side: '#c2c9d2', shadow: 'rgba(0,0,0,.32)' },
  retractable: { top: '#f4f7fa', side: '#9fdcff', rail: '#5b6575', shadow: 'rgba(0,0,0,.30)' },
};

// Zuschauer: Heim-Fans dominieren, ein paar Gäste und neutrale Shirts.
export const crowd = {
  home: ['#e53935', '#d32f2f', '#ffffff', '#f5f5f5', '#ffca28'],
  away: ['#1e88e5', '#1565c0'],
  neutral: ['#2b2f36', '#5b6575', '#c9c6c1'],
  skin: ['#f3cfaa', '#e0b48c', '#c68d5e', '#8d5a3b'],
  mix: { home: 0.72, away: 0.12, neutral: 0.16 },
  empty: 'rgba(0,0,0,.18)',      // leere Sitze leicht abdunkeln
};

// Spieler auf dem Feld
export const players = { home: '#e53935', away: '#1e88e5', keeper: '#ffca28', ref: '#111111', ball: '#ffffff' };

// Licht: day / dusk / night. Renderer multipliziert ambient, addiert glow um Masten.
export const light = {
  day:   { sky: '#6fa8d6', ambient: 1.0,  tint: 'rgba(0,0,0,0)' },
  dusk:  { sky: '#3a3550', ambient: 0.82, tint: 'rgba(255,140,60,.10)' },
  night: { sky: '#0b1016', ambient: 0.62, tint: 'rgba(10,20,50,.28)' },
  flood: { mast: '#5b6575', head: '#fffbe6', glow: 'rgba(255,246,200,.55)', cone: 'rgba(255,246,200,.10)' },
  pitchGlow: 'rgba(255,255,230,.10)',
  windowsOn: '#ffe9a8',
};

// Feature-Akzente (StageDescriptor.features) – generisch, damit Unbekanntes trotzdem hübsch ist.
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

// Fließtexte über dem Stadion (Einnahmen-Pops)
export const floatText = {
  money: { fill: '#ffe066', stroke: '#3b2a00' },
  bonus: { fill: '#9cff8a', stroke: '#0e3b05' },
  goal: { fill: '#ffffff', bg: '#e5483b' },
  font: '800 15px "Avenir Next", "Segoe UI", system-ui, sans-serif',
};

// Blaupause des nächsten Ausbaus (Geister-Boxen)
export const blueprint = { fill: 'rgba(90,180,255,0.22)', stroke: 'rgba(170,225,255,0.95)', dash: [4, 3] };


// ════════════════════════════════════════════════════════════════════════
// v2 „Stadion-Tycoon“ – Pastell-Palette für Bau-Modus, Teile, Kacheln, Fans.
// Benutzt von js/render/pieces/** (DESIGN) und gern von ENGINE/MOTION.
// Spiegelt ui/tokens.css (--p-*). Licht kommt von links oben: top hell, left −8 %, right −20 %.
// ════════════════════════════════════════════════════════════════════════
export const art = {
  sky: ['#cfdbe4', '#e8eef2'],          // Hintergrund-Verlauf (oben → unten)
  void: '#7d9a64',                       // jenseits des Grundstücks
  outline: 'rgba(20,26,42,.10)',         // feine Kontur (realistisch: kaum sichtbar)
  hi: 'rgba(255,255,255,.30)',           // Oberkanten-Licht
  shadow: 'rgba(22,30,48,.30)',          // Schlagschatten am Boden
  ink: '#2f3552', ink2: '#5d6486',
  // Material (Realismus-Pass: gedeckte, leicht entsättigte Töne)
  concrete: '#cdcac3', concrete2: '#b7b3ab', concreteDark: '#8f8b84', steel: '#8b95a3', steelDark: '#58616f',
  wood: '#b48655', woodDark: '#7a5534', canvas: '#3f7f5c',
  glass: '#9db8cb', glassDark: '#56748c', glassSky: '#c9dbe7', roof: '#e3e6ea', roofUnder: '#a7b0bb',
  asphalt: '#5c6167', asphaltLine: '#e8e7e1', water: '#5ea3bd', waterHi: '#cfe6ee',
  leaf: ['#5b8a3a', '#4d7c32', '#6d9a44'], leafDark: '#32561f', leafLit: '#8cb556', trunk: '#5f4532',
  brick: '#a5573f', render: '#e6e1d6', metalRoof: '#9aa3ad',
  // Akzente (gedeckt; Vereinsfarben kommen aus team.*)
  coral: '#d4574c', red: '#c8423c', yellow: '#e2b22e', mint: '#4fa88a', sky2: '#4f8cc0',
  lilac: '#8077c4', pink: '#cf7d9b', orange: '#d9853a', gold: '#c9a13a', white: '#f4f3ef',
};

// Kacheln (Boden). a/b = zwei sehr nahe Töne (Variation statt Schachbrett).
export const tiles = {
  grass:   { a: '#7ea654', b: '#78a050', side: '#7a5a3c', sideDark: '#5a412c', tuft: '#5b863a', worn: '#a39468' },
  pitch:   { a: '#5a9a3f', b: '#67a84a', line: 'rgba(250,252,248,.92)', side: '#7a5a3c', wear: '#8f8a55' },
  path:    { a: '#b39b74', b: '#a8916b', joint: 'rgba(80,60,40,.25)', kerb: '#c8c4bb', side: '#8a7454' },
  plaza:   { a: '#c8c5be', b: '#bfbcb4', joint: 'rgba(60,60,70,.22)', side: '#99958d' },
  asphalt: { a: '#5c6167', b: '#575c62', line: '#e8e7e1', side: '#45494e' },
  dirt:    { a: '#9c7f5a', b: '#957853', side: '#6f5639' },
  sand:    { a: '#d6c497', b: '#cfbc8e', side: '#a8956a' },
  water:   { a: '#5ea3bd', b: '#589cb6', hi: '#cfe6ee', side: '#3f7f97' },
  forsale: { a: '#97ab78', b: '#93a774', side: '#7a6a52', dash: 'rgba(250,250,240,.75)' },
};

// Teams: Heim (Korall/Weiß) und Gäste (Himmelblau). main/alt = Vereinsfarben (UI + Akzente);
// seatReal = dieselbe Farbe als realistischer Kunststoff-Sitz (entsättigt, dunkler).
export const team = {
  home: { main: '#f2555a', alt: '#ffffff', seat: ['#f2555a', '#ff7f78'], seatReal: ['#b8423f', '#a83b38'], kit: '#d8473f', scarf: '#ffffff' },
  away: { main: '#5aa9f0', alt: '#ffffff', seat: ['#5aa9f0', '#86c3f6'], seatReal: ['#3d76ad', '#366a9d'], kit: '#3f86c8', scarf: '#ffd35c' },
  neutral: ['#2b2f3a', '#3e4a5e', '#6b7280', '#e6e3dc', '#1f3a5f', '#5a4636', '#7a2e2e', '#2e5a3a', '#8a8f98', '#c9b48a'],
  skin: ['#f1d3b8', '#e3b994', '#cf9c74', '#a8734d', '#7a5137', '#5a3a28'],
  hair: ['#2a211c', '#4b3426', '#7a5636', '#c49a5e', '#1c1c22', '#9a9aa0', '#d8c7a0'],
  pants: ['#2c3445', '#3b4660', '#1f2430', '#4f5866', '#6b5a48', '#2a3a55'],
};

// Kategorie-Farben (Katalog-Reiter, generische Blöcke, LOD-Flächen)
export const cats = {
  sitze: '#f2555a', wege: '#efe1c4', eingang: '#7cc6f5', gastro: '#ffad5c', service: '#6fd8b4',
  technik: '#a89cf5', deko: '#8fd47a', verkehr: '#949db0', spektakel: '#ffc94a', land: '#a6e08f', default: '#b9c3d6',
};

// Geister-Vorschau beim Platzieren
export const ghost = { ok: 'rgba(63,207,142,.5)', okLine: '#1fae6c', bad: 'rgba(242,85,90,.5)', badLine: '#d83a41', alpha: 0.72 };

export const world = { bg: '#6f8a58' };
const theme = { world, art, tiles, team, cats, ghost, ui, ground, pitch, eras, eraOrder, eraAlias, eraByIndex, eraPalette, roof, crowd, players, light, features, floatText, blueprint };
export default theme;
