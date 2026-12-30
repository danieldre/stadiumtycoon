// Icons & Kategorien (DESIGN). SVG-Linien-Icons für Werkzeuge, Emoji für Laden-Knoten, Kategorie-Zuordnung für den Katalog.

const svg = (d, w = 2.4) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 2.6),
  down: svg('<path d="M6 9l6 6 6-6"/>', 2.6),
  up: svg('<path d="M6 15l6-6 6 6"/>', 2.6),
  rotate: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  bulldoze: svg('<path d="M3 20h12"/><path d="M5 20v-5l5-2 2 5"/><path d="M12 13l6-8 3 2-5 8"/>', 2.2),
  move: svg('<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', 2.2),
  view: svg('<path d="M12 3 21 8v8l-9 5-9-5V8z"/><path d="M12 13v8M12 13l9-5M12 13 3 8"/>', 2),
  land: svg('<path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z"/><path d="M9 4v13M15 7v13"/>', 2),
  hand: svg('<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V12"/><path d="M14 11.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 4 15.5l-.8-2.2a1.5 1.5 0 0 1 2.7-1.2L8 15"/>', 2),
  check: svg('<path d="M5 12.5 10 17 19 7"/>', 2.8),
  minus: svg('<path d="M6 12h12"/>', 3), plus: svg('<path d="M12 6v12M6 12h12"/>', 3),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>', 2.2),
};

// UI-Kategorien (Hotbar-Reihenfolge). match: LOGIC-cat-Namen / Stichworte, sprite: Teil für das Hotbar-Bild.
export const CATS = [
  { id: 'sitze', name: 'Sitze', hint: 'Sitze zählen nur, wenn ein Weg vom Eingang hinführt.', match: ['seats', 'seat', 'sitze'], sprite: { id: 'chair', drawKey: 'chair', footprint: [1, 1], height: 1 } },
  { id: 'tribuenen', name: 'Tribünen', hint: 'Ränge stapeln sich nach oben. Treppen und Wege machen sie erreichbar.', match: ['tribuenen', 'tribünen', 'terrace', 'stehplatz'], sprite: { id: 'stand', drawKey: 'stand', footprint: [3, 2], height: 1.4, tiers: 2 } },
  { id: 'wege', name: 'Wege', hint: 'Fans laufen nur auf Wegen. Ziehen baut ganze Strecken.', match: ['path', 'paths', 'wege', 'weg', 'stairs', 'treppe'], sprite: { id: 'path', drawKey: 'path', footprint: [1, 1], height: 0.3 } },
  { id: 'eingang', name: 'Eingang', hint: 'Hier kommen die Fans rein. Mehr Drehkreuze = schnellerer Einlass.', match: ['entrance', 'eingang', 'gate', 'tickets', 'ticket'], sprite: { id: 'gate', drawKey: 'turnstile', footprint: [1, 1], height: 1.4 } },
  { id: 'gastro', name: 'Gastro', hint: 'Hungrige und durstige Fans geben Geld aus. Stände brauchen einen Weg.', match: ['food', 'drink', 'gastro', 'kiosk', 'catering'], sprite: { id: 'kiosk', drawKey: 'kiosk:wurst', footprint: [2, 1], height: 2 } },
  { id: 'service', name: 'Service', hint: 'Toiletten, Erste Hilfe, Fanshop. Lange Schlangen machen schlechte Laune.', match: ['service', 'toilet', 'medical', 'shop', 'merch', 'fanshop', 'komfort'], sprite: { id: 'toilet', drawKey: 'toilet', footprint: [2, 1], height: 2 } },
  { id: 'technik', name: 'Technik', hint: 'Flutlicht, Anzeigetafel, Dächer.', match: ['tech', 'technik', 'light', 'lights', 'screen', 'roof', 'dach', 'media', 'medien'], sprite: { id: 'flood', drawKey: 'floodlight', footprint: [1, 1], height: 4 } },
  { id: 'verkehr', name: 'Anreise', hint: 'Bus, Bahn und Parkplätze bringen Fans von weiter weg.', match: ['transit', 'verkehr', 'parking', 'transport'], sprite: { id: 'bus', drawKey: 'busstop', footprint: [2, 1], height: 2 } },
  { id: 'platz', name: 'Spielfeld', hint: 'Rasen, Tore, Trainerbank.', match: ['pitch', 'feld', 'spielfeld'], sprite: { id: 'goal', drawKey: 'goal', footprint: [2, 1], height: 1.4 } },
  { id: 'deko', name: 'Deko', hint: 'Bäume, Fahnen, Blumen. Schön ist gut für die Stimmung.', match: ['deco', 'deko', 'decor', 'nature', 'garden'], sprite: { id: 'tree', drawKey: 'tree', footprint: [1, 1], height: 2.4 } },
  { id: 'spektakel', name: 'Spektakel', hint: 'Die ganz großen Dinger.', match: ['spectacle', 'spektakel', 'special', 'mega', 'vip', 'landmark'], sprite: { id: 'vip', drawKey: 'vip', footprint: [2, 1], height: 3.4 } },
];
export const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));
const OTHER = { id: 'sonstiges', name: 'Sonstiges', hint: '', sprite: null };
export function catOf(def) {
  const c = String(def.cat || '').toLowerCase();
  for (const k of CATS) if (k.match.includes(c)) return k;
  if (def.seats) return CAT_BY_ID.sitze;
  if (def.walkable) return CAT_BY_ID.wege;
  if (def.entrance) return CAT_BY_ID.eingang;
  if (def.transit) return CAT_BY_ID.verkehr;
  const st = def.service?.type;
  if (st === 'food' || st === 'drink') return CAT_BY_ID.gastro;
  if (st) return CAT_BY_ID.service;
  return c ? { ...OTHER, id: c, name: c[0].toUpperCase() + c.slice(1) } : OTHER;
}

// Laden-Knoten: Emoji nach Stichwort (ID, Name, Effekt-Stat)
const NODE = [
  [/bau|build|kran|cost|günstig|guenstig/i, '🏗️'], [/sitz|seat|tribün|tribun|platz/i, '🪑'], [/dach|roof|cover/i, '☂️'], [/komfort|polster|kissen|comfort/i, '🛋️'],
  [/wurst|food|essen|imbiss|hung/i, '🌭'], [/bier|drink|durst|getränk/i, '🍺'], [/brezel/i, '🥨'], [/klo|toilet|wc/i, '🚽'], [/ordner|security|sicher/i, '🦺'],
  [/reinig|clean|sauber/i, '🧹'], [/techni|repair|wartung|upkeep/i, '🔧'], [/ticket|eintritt|preis|price/i, '🎟️'], [/spend|ausgab|geld|einnahm|revenue|income|money/i, '💰'],
  [/fan|stimmung|mood|hype|liebe/i, '📣'], [/schal|merch|shop|trikot/i, '🧣'], [/bus|bahn|tram|zug|transit|park/i, '🚌'], [/licht|flut|light/i, '💡'],
  [/tafel|screen|led|anzeige/i, '📺'], [/offline|schlaf|idle|nacht/i, '🌙'], [/speed|schnell|tempo|turnstile|einlass|drehkreuz/i, '⚡'], [/land|grund|plot/i, '🗺️'],
  [/vip|loge/i, '🥂'], [/sponsor|werbung/i, '🤝'], [/tv|medien|presse/i, '🎥'], [/rasen|pitch|feld/i, '🌱'], [/derby|event|pokal/i, '🏆'],
];
export function nodeIcon(n) { if (n.icon && [...n.icon].length <= 3 && !/[a-z_]/i.test(n.icon)) return n.icon; const s = `${n.id} ${n.name} ${n.effect?.stat || ''}`; for (const [re, ic] of NODE) if (re.test(s)) return ic; return '⭐'; }

// Effekt-Vorschau „Baukosten −10 %“ / „Ausgaben +20 %“
const STAT_NAME = { buildCost: 'Baukosten', spend: 'Fan-Ausgaben', ticket: 'Ticketpreis', ticketPrice: 'Ticketpreis', demand: 'Nachfrage', speed: 'Einlass', turnstile: 'Einlass', upkeep: 'Unterhalt', offline: 'Offline-Einnahmen', offlineCap: 'Offline-Limit', walkSpeed: 'Lauftempo', serviceRate: 'Service-Tempo', mood: 'Stimmung', seats: 'Plätze', refund: 'Abriss-Erstattung', landCost: 'Landpreis', capacity: 'Kapazität', matchLen: 'Spieltag-Tempo', sponsor: 'Sponsoren' };
export function statName(stat) { return STAT_NAME[stat] || (stat ? stat[0].toUpperCase() + stat.slice(1) : 'Wert'); }
export function effectText(e) {
  if (!e) return '';
  const name = statName(e.stat), v = e.value;
  if (e.text) return e.text;
  if (e.op === 'mul') { const p = Math.round((v - 1) * 100); return `${name} ${p >= 0 ? '+' : '−'}${Math.abs(p)} %`; }
  if (e.op === 'add') return `${name} ${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('de-DE')}`;
  if (e.op === 'unlock' || e.unlock) return `Schaltet frei: ${e.name || e.id || v}`;
  return `${name}: ${v}`;
}
