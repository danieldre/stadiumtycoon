// Stadion-Tycoon – piece catalog (pure data, owned by LOGIC).
//
// Field reference (all optional unless noted):
//   id*, name*, desc*, cat*, footprint*:[w,h] (rot 1/3 swaps w/h), height (z units),
//   cost (€, base price of the first copy), esc (price × esc^copiesOwned), upkeep (€/Spieltag)
//   seats (reachable seats it adds), standing:true (Stehplätze, cheaper, more atmosphere),
//   comfort 0..1.5 (seat quality), vip (extra ticket-price multiples per filled seat),
//   capacity (entrances: fans per Spieltag through the gate · transport: fans per Spieltag delivered)
//   service:{type, rate, price} (type food|drink|merch|toilet|medic|stairs; rate = customers per Spieltag)
//   services:[…] (when a piece offers more than one), walk:true (fans can walk on it), entry:true (fans spawn here)
//   needs:['path'] (must touch a walkable tile) · ['access'] (seats: path OR a neighbouring seat piece)
//   stack:{on:[tags], label} (placed ON TOP of pieces whose top carries one of the tags; every footprint tile must qualify)
//   tags:[…] (what can be stacked on this piece), cover:true (roofs the pieces below)
//   overPitch:true (footprint = the pitch, placed exactly over it; layer zFixed)
//   nearPitch:true (must touch the pitch edge), unique:true (only one)
//   light (floodlight units), decor (beauty points), attract (extra fans drawn per Spieltag)
//   sponsor (share of the ticket price earned per fan), income (hotel rooms etc.: × ticket price per Spieltag)
//   fame (Ruf per Spieltag), rainproof, buildTime (s), unlock:{tier}|{node}, rotatable, drawKey, look:{kind, mat}
//
// Coordinates: (x, y) is the minimum tile corner of the ROTATED footprint.
import { CPS, PL, PRICE, PITCH, UPKEEP_SHARE, REV_PER_PRICE, nice } from './config.js';
import { tierIndexOfPiece } from './tiers.js';

export const CATEGORIES = [
  { id: 'sitze', name: 'Sitzplätze', icon: 'chair' },
  { id: 'tribuenen', name: 'Tribünen', icon: 'stand' },
  { id: 'wege', name: 'Wege & Eingänge', icon: 'path' },
  { id: 'gastro', name: 'Gastro', icon: 'food' },
  { id: 'service', name: 'Service', icon: 'wc' },
  { id: 'technik', name: 'Licht & Dach', icon: 'light' },
  { id: 'verkehr', name: 'Anreise', icon: 'bus' },
  { id: 'deko', name: 'Deko', icon: 'tree' },
  { id: 'spektakel', name: 'Spektakel', icon: 'star' },
];

const SEAT_TAGS = ['seat'];
const T1 = ['seat', 'stand', 'tier1'];
const T2 = ['seat', 'stand', 'tier2'];
const T3 = ['seat', 'stand', 'tier3'];
const T4 = ['seat', 'stand', 'tier4'];   // Wolkenrang (24 Dec, ENDGAME.md): 4th ring on the Ultra-Oberrang
const T5 = ['seat', 'stand', 'tier5'];   // Stratosphären-Rang: 5th ring on the Wolkenrang
const PF = [PITCH.w, PITCH.h];

// k = cost factor: seat pieces → × seats × CPS[tier]; others → × PL[tier] (≈ ten seats' worth)
const RAW = [
  // ---------------------------------------------------------------- Sitzplätze
  { id: 'klappstuhl', name: 'Klappstuhl', cat: 'sitze', footprint: [1, 1], height: 1, seats: 1, comfort: 0.35, k: 1, esc: 1.12,
    desc: 'Quietscht bei jedem Tor. Opa schwört drauf.', look: { kind: 'seat', mat: 'wood' } },
  { id: 'bierbank', name: 'Bierbank', cat: 'sitze', footprint: [2, 1], height: 1, seats: 3, comfort: 0.3, k: 1, esc: 1.09,
    desc: 'Mit Tisch wär’s ein Fest. Ohne Tisch ist’s ein Spieltag.', look: { kind: 'seat', mat: 'wood' } },
  { id: 'gartenbank', name: 'Gartenbank', cat: 'sitze', footprint: [2, 1], height: 1, seats: 3, comfort: 0.65, k: 1.2, esc: 1.08,
    desc: 'Von Tante Erika. Mit Kissen!', look: { kind: 'seat', mat: 'wood' } },
  { id: 'holzbank', name: 'Holzbank-Reihe', cat: 'sitze', footprint: [4, 1], height: 1, seats: 8, comfort: 0.4, k: 1, esc: 1.07,
    desc: 'Acht Plätze mit viel Ellbogenfreiheit. Splitter gibt’s gratis dazu.', look: { kind: 'seat', mat: 'wood' } },
  { id: 'sitzreihe', name: 'Sitzreihe', cat: 'sitze', footprint: [4, 1], height: 1, seats: 20, comfort: 0.5, k: 0.95, esc: 1.085,
    desc: 'Zwanzig Plastiksitze in einer Reihe. Einer ist immer kaputt.', look: { kind: 'seat', mat: 'plastic' } },
  { id: 'schalensitze', name: 'Schalensitze', cat: 'sitze', footprint: [4, 1], height: 1, seats: 24, comfort: 0.65, k: 1, esc: 1.087,
    desc: 'Ergonomisch geformt. Für Hintern aller Art.', look: { kind: 'seat', mat: 'plastic' } },
  { id: 'polsterreihe', name: 'Polstersitz-Reihe', cat: 'sitze', footprint: [4, 1], height: 1, seats: 18, comfort: 1.0, k: 1.2, esc: 1.061,
    desc: 'Weicher als Opas Sofa. Und das will was heißen.', look: { kind: 'seat', mat: 'fabric' } },
  { id: 'rollstuhlplaetze', name: 'Rollstuhlplätze', cat: 'sitze', footprint: [2, 1], height: 1, seats: 4, comfort: 0.9, decor: 2, k: 0.9, esc: 1.05, t: 6,
    unlock: { node: 'k_barrierefrei' }, desc: 'Beste Sicht, kein Gedränge. So muss das.', look: { kind: 'seat', mat: 'metal' } },
  { id: 'familienblock', name: 'Familienblock', cat: 'sitze', footprint: [4, 2], height: 1, seats: 144, comfort: 0.75, decor: 4, k: 0.85, esc: 1.1, t: 9,
    unlock: { node: 't_familie' }, desc: 'Mit Wickeltisch und Blick auf die Hüpfburg.', look: { kind: 'seat', mat: 'plastic' } },
  { id: 'business', name: 'Business-Seats', cat: 'sitze', footprint: [4, 1], height: 1, seats: 16, comfort: 1.2, vip: 3, k: 2.2, esc: 1.081,
    desc: 'Lederbezug, Steckdose, Häppchen. Das Spiel ist Nebensache.', look: { kind: 'seat', mat: 'leather' } },
  { id: 'goldstuhl', name: 'Goldener Klappstuhl', cat: 'sitze', footprint: [1, 1], height: 1, seats: 1, comfort: 2, decor: 200, attract: 5000, fame: 500, unique: true, cost: 1e9, esc: 1,
    desc: 'Opas Original, vergoldet. Reihe 1, Platz 1. Für immer.', look: { kind: 'seat', mat: 'gold' } },

  // ---------------------------------------------------------------- Tribünen
  { id: 'stehwall', name: 'Erdwall (Stehplätze)', cat: 'tribuenen', footprint: [4, 2], height: 1, seats: 24, standing: true, comfort: 0.15, k: 0.7, esc: 1.06,
    desc: 'Aufgeschüttete Erde. Matschig, laut, herrlich.', look: { kind: 'terrace', mat: 'grass' } },
  { id: 'stehstufen', name: 'Stehstufen', cat: 'tribuenen', footprint: [4, 2], height: 2, seats: 320, standing: true, comfort: 0.2, k: 0.65, esc: 1.1,
    desc: 'Betonstufen mit Wellenbrechern. Die Kurve wird geboren.', look: { kind: 'terrace', mat: 'concrete' } },
  { id: 'holztribuene', name: 'Holztribüne', cat: 'tribuenen', footprint: [4, 2], height: 2, seats: 160, comfort: 0.45, k: 0.9, esc: 1.1, tags: ['seat', 'stand'],
    desc: 'Riecht nach Harz und Vereinsgeschichte.', look: { kind: 'stand', mat: 'wood' } },
  { id: 'stahlrohr', name: 'Stahlrohrtribüne', cat: 'tribuenen', footprint: [4, 2], height: 3, seats: 176, comfort: 0.5, k: 0.85, esc: 1.1, tags: ['seat', 'stand'],
    desc: 'Klappert bei Wind, hält bei Toren. Meistens.', look: { kind: 'stand', mat: 'metal' } },
  { id: 'betonblock', name: 'Betonblock', cat: 'tribuenen', footprint: [4, 3], height: 3, seats: 288, comfort: 0.55, k: 0.8, esc: 1.082, tags: T1,
    desc: 'Grau, stabil, stapelbar. Hier kann ein Oberrang drauf.', look: { kind: 'stand', mat: 'concrete' } },
  { id: 'kurvenblock', name: 'Eckblock', cat: 'tribuenen', footprint: [3, 3], height: 3, seats: 172, comfort: 0.55, k: 0.85, esc: 1.07, tags: T1, corner: true,
    desc: 'Schließt die Ecken. Endlich kein Durchzug mehr.', look: { kind: 'corner', mat: 'concrete' } },
  { id: 'eckholz', name: 'Holz-Eckstück', cat: 'tribuenen', footprint: [2, 2], height: 2, seats: 64, comfort: 0.45, k: 0.95, esc: 1.1, tags: ['seat', 'stand'], corner: true,
    desc: 'Zwei Holztribünen geben sich die Hand. Mit Splitterschutz.', look: { kind: 'corner', mat: 'wood' } },
  { id: 'stehkurve', name: 'Stehkurve', cat: 'tribuenen', footprint: [8, 3], height: 3, seats: 960, standing: true, comfort: 0.25, k: 0.6, esc: 1.061, tags: ['seat', 'stand'],
    desc: 'Fahnen, Trommeln, Gänsehaut. Sitzen ist hier verboten.', look: { kind: 'terrace', mat: 'concrete' } },
  { id: 'haupttribuene', name: 'Haupttribüne', cat: 'tribuenen', footprint: [8, 3], height: 3, seats: 528, comfort: 0.7, k: 0.8, esc: 1.042, tags: T1,
    desc: 'Mit Spielertunnel und Ehrenloge für den Bürgermeister.', look: { kind: 'stand', mat: 'concrete' } },
  { id: 'pressetribuene', name: 'Pressetribüne', cat: 'tribuenen', footprint: [4, 2], height: 2, seats: 48, comfort: 0.9, sponsor: 0.04, fame: 3, k: 2.5, esc: 1.15,
    desc: 'Drei Journalisten, ein Blogger und sehr viel Kaffee.', look: { kind: 'stand', mat: 'glass' } },
  { id: 'oberrang', name: 'Oberrang', cat: 'tribuenen', footprint: [4, 3], height: 3, seats: 288, comfort: 0.6, k: 0.85, esc: 1.063, tags: T2,
    stack: { on: ['tier1'], label: 'einen Betonblock oder eine Haupttribüne' },
    desc: 'Ein Rang obendrauf. Von hier sieht man den Hafen.', look: { kind: 'stand', mat: 'concrete' } },
  { id: 'oberrangecke', name: 'Oberrang-Ecke', cat: 'tribuenen', footprint: [3, 3], height: 3, seats: 172, comfort: 0.6, k: 0.9, esc: 1.058, tags: T2, corner: true,
    stack: { on: ['tier1'], label: 'einen Eckblock' },
    desc: 'Der Oberrang biegt um die Ecke. Kein Platz mehr für Zugluft.', look: { kind: 'corner', mat: 'concrete' } },
  { id: 'logen', name: 'VIP-Logen', cat: 'tribuenen', footprint: [4, 2], height: 2, seats: 48, comfort: 1.4, vip: 8, k: 2.4, esc: 1.1, tags: ['seat', 'stand', 'tier2'],
    stack: { on: ['tier1'], label: 'einen Unterrang' },
    desc: 'Glasfront, Sekt, Kaminfeuer. Ja, Kaminfeuer.', look: { kind: 'box', mat: 'glass' } },
  { id: 'oberrang2', name: 'Zweiter Oberrang', cat: 'tribuenen', footprint: [4, 3], height: 3, seats: 288, comfort: 0.6, k: 0.85, esc: 1.052, tags: T3,
    stack: { on: ['tier2'], label: 'einen Oberrang' },
    desc: 'Schwindelfrei? Dann willkommen im Olymp.', look: { kind: 'stand', mat: 'concrete' } },
  { id: 'oberrang2ecke', name: 'Zweiter-Oberrang-Ecke', cat: 'tribuenen', footprint: [3, 3], height: 3, seats: 172, comfort: 0.6, k: 0.9, esc: 1.051, tags: T3, corner: true,
    stack: { on: ['tier2'], label: 'eine Oberrang-Ecke' },
    desc: 'Ganz oben um die Kurve. Der Wind pfeift jetzt woanders.', look: { kind: 'corner', mat: 'concrete' } },
  { id: 'steilwand', name: 'Steilwand-Block', cat: 'tribuenen', footprint: [8, 4], height: 7, seats: 1152, comfort: 0.7, k: 0.75, esc: 1.053, tags: T1,
    desc: '37 Grad Neigung. Man sitzt quasi auf dem Elfmeterpunkt.', look: { kind: 'stand', mat: 'modern' } },
  { id: 'megablock', name: 'Monster-Tribünenblock', cat: 'tribuenen', footprint: [8, 4], height: 7, seats: 1408, comfort: 0.8, k: 0.7, esc: 1.04, tags: T1,
    desc: 'Zwei Ränge in einem Block, 1.408 Plätze am Stück. Hat eine eigene Postleitzahl.', look: { kind: 'stand', mat: 'modern' } },
  { id: 'megaecke', name: 'Mega-Eckblock', cat: 'tribuenen', footprint: [4, 4], height: 7, seats: 560, comfort: 0.8, k: 0.75, esc: 1.039, tags: T1, corner: true,
    desc: 'Die Ecke, in der die Welle beginnt.', look: { kind: 'corner', mat: 'modern' } },
  { id: 'steilwandecke', name: 'Steilwand-Ecke', cat: 'tribuenen', footprint: [4, 4], height: 7, seats: 460, comfort: 0.7, k: 0.75, esc: 1.045, tags: T1, corner: true,
    desc: 'Auch in der Ecke 37 Grad. Wer hier stolpert, landet im Strafraum.', look: { kind: 'corner', mat: 'modern' } },
  { id: 'megaoberrang', name: 'Mega-Oberrang', cat: 'tribuenen', footprint: [8, 4], height: 5, seats: 1152, comfort: 0.7, k: 0.75, esc: 1.04, tags: T2,
    stack: { on: ['tier1'], label: 'einen 8×4-Tribünenblock' },
    desc: 'Der Rang über dem Rang. Mit eigener Wetterlage.', look: { kind: 'stand', mat: 'modern' } },
  { id: 'megaoberrangecke', name: 'Mega-Oberrang-Ecke', cat: 'tribuenen', footprint: [4, 4], height: 5, seats: 460, comfort: 0.7, k: 0.8, esc: 1.04, tags: T2, corner: true,
    stack: { on: ['tier1'], label: 'einen Mega-Eckblock' },
    desc: 'Schließt den Mega-Oberrang zum Ring.', look: { kind: 'corner', mat: 'modern' } },
  { id: 'gelbewand', name: 'Die Wand', cat: 'tribuenen', footprint: [8, 5], height: 7, seats: 2400, standing: true, comfort: 0.3, k: 0.5, esc: 1.047, fame: 40, tags: ['seat', 'stand'],
    desc: 'Zweitausendvierhundert Stehplätze, eine Stimme. Gegner zittern beim Aufwärmen.', look: { kind: 'terrace', mat: 'modern' } },
  { id: 'ultraoberrang', name: 'Ultra-Oberrang', cat: 'tribuenen', footprint: [8, 4], height: 5, seats: 1152, comfort: 0.75, k: 0.75, esc: 1.033, tags: T3,
    stack: { on: ['tier2'], label: 'einen Mega-Oberrang' },
    desc: 'Ganz oben. Die Spieler sehen aus wie Tipp-Kick-Figuren.', look: { kind: 'stand', mat: 'modern' } },
  { id: 'ultraoberrangecke', name: 'Ultra-Oberrang-Ecke', cat: 'tribuenen', footprint: [4, 4], height: 5, seats: 460, comfort: 0.75, k: 0.8, esc: 1.033, tags: T3, corner: true,
    stack: { on: ['tier2'], label: 'eine Mega-Oberrang-Ecke' },
    desc: 'Die Kurve unter den Wolken. Höhenangst wird hier geheilt oder bestätigt.', look: { kind: 'corner', mat: 'modern' } },
  // 250k arc: the same 8×4 / 4×4 mega geometry, 1.5 tiers per block (36 / 29 seats per tile), escalation per seat a bit
  // gentler than the Ultra-Oberrang so a full 4th/5th ring (~62 blocks each) stays affordable
  { id: 'wolkenrang', name: 'Wolkenrang', cat: 'tribuenen', footprint: [8, 4], height: 5, seats: 1152, comfort: 0.75, k: 0.75, esc: 1.03, tags: T4,
    stack: { on: ['tier3'], label: 'einen Ultra-Oberrang' },
    desc: 'Der vierte Rang. Wer hier oben jubelt, hört das Tor eine Sekunde später.', look: { kind: 'stand', mat: 'modern' } },
  { id: 'wolkenrangecke', name: 'Wolkenrang-Ecke', cat: 'tribuenen', footprint: [4, 4], height: 5, seats: 460, comfort: 0.75, k: 0.8, esc: 1.03, tags: T4, corner: true,
    stack: { on: ['tier3'], label: 'eine Ultra-Oberrang-Ecke' },
    desc: 'Die Ecke über den Wolken. Hier oben fliegen die Tauben unter dir durch.', look: { kind: 'corner', mat: 'modern' } },
  { id: 'stratorang', name: 'Stratosphären-Rang', cat: 'tribuenen', footprint: [8, 4], height: 5, seats: 1152, comfort: 0.8, k: 0.75, esc: 1.028, tags: T5,
    stack: { on: ['tier4'], label: 'einen Wolkenrang' },
    desc: 'Rang Nummer fünf. Unter jedem Sitz liegt eine Wolldecke und ein Fernglas.', look: { kind: 'stand', mat: 'modern' } },
  { id: 'stratorangecke', name: 'Stratosphären-Ecke', cat: 'tribuenen', footprint: [4, 4], height: 5, seats: 460, comfort: 0.8, k: 0.8, esc: 1.028, tags: T5, corner: true,
    stack: { on: ['tier4'], label: 'eine Wolkenrang-Ecke' },
    desc: 'Die höchste Ecke der Welt. Opa nennt sie „den Hochsitz“.', look: { kind: 'corner', mat: 'modern' } },

  // ---------------------------------------------------------------- Wege & Eingänge
  { id: 'trampelpfad', name: 'Trampelpfad', cat: 'wege', footprint: [1, 1], height: 0, walk: true, cost: 1, esc: 1, pathQ: 0,
    desc: 'Entsteht von selbst, wenn man oft genug drüberläuft.', look: { kind: 'path', mat: 'dirt' }, rotatable: false },
  { id: 'kiesweg', name: 'Kiesweg', cat: 'wege', footprint: [1, 1], height: 0, walk: true, cost: 2, esc: 1, pathQ: 0.4,
    desc: 'Knirscht schön. Fans mögen Knirschen.', look: { kind: 'path', mat: 'gravel' }, rotatable: false },
  { id: 'pflaster', name: 'Pflasterweg', cat: 'wege', footprint: [1, 1], height: 0, walk: true, cost: 6, esc: 1, pathQ: 0.7,
    desc: 'Kopfsteinpflaster, wie in der Altstadt.', look: { kind: 'path', mat: 'cobble' }, rotatable: false },
  { id: 'promenade', name: 'Stadion-Promenade', cat: 'wege', footprint: [1, 1], height: 0, walk: true, cost: 60, esc: 1, pathQ: 1,
    desc: 'Breit, glatt, mit eingelassenen Vereinswappen.', look: { kind: 'path', mat: 'stone' }, rotatable: false },
  { id: 'treppenhaus', name: 'Treppenhaus', cat: 'wege', footprint: [2, 2], height: 5, walk: true, needs: ['path'], service: { type: 'stairs', rate: 1500 }, k: 0.6, esc: 1.05,
    desc: 'Bringt Fans in die Oberränge. Je 1.500 Plätze oben eines.', look: { kind: 'building', mat: 'concrete' } },
  { id: 'rolltreppe', name: 'Rolltreppen-Turm', cat: 'wege', footprint: [2, 2], height: 7, walk: true, needs: ['path'], service: { type: 'stairs', rate: 8000 }, k: 0.6, esc: 1.05,
    desc: 'Nach oben fahren, nach unten jubeln.', look: { kind: 'building', mat: 'glass' } },
  { id: 'aufzug', name: 'Express-Aufzugsturm', cat: 'wege', footprint: [3, 3], height: 26, walk: true, needs: ['path'], service: { type: 'stairs', rate: 30000 }, k: 0.6, esc: 1.05,
    desc: 'Zwölf Aufzüge bis in den Wolkenrang. Fahrstuhlmusik: die Vereinshymne. 30.000 Plätze oben je Turm.', look: { kind: 'building', mat: 'glass' } },
  { id: 'gartentor', name: 'Gartentor', cat: 'wege', footprint: [1, 1], height: 1, walk: true, entry: true, capacity: 25, cost: 20, esc: 1.5,
    desc: 'Quietscht. Durch passen ungefähr 25 Fans pro Spieltag.', look: { kind: 'gate', mat: 'wood' } },
  { id: 'kassenhaeuschen', name: 'Kassenhäuschen', cat: 'wege', footprint: [2, 1], height: 2, walk: true, entry: true, capacity: 120, k: 0.5, esc: 1.12,
    desc: 'Ein Fenster, eine Kasse, Frau Kowalski. Lässt 120 Fans rein.', look: { kind: 'gate', mat: 'wood' } },
  { id: 'drehkreuz', name: 'Drehkreuz', cat: 'wege', footprint: [1, 1], height: 1, walk: true, entry: true, capacity: 320, k: 0.4, esc: 1.08,
    desc: 'Klick, klack, drin. 320 Fans pro Spieltag.', look: { kind: 'gate', mat: 'metal' } },
  { id: 'drehkreuzanlage', name: 'Drehkreuz-Anlage', cat: 'wege', footprint: [3, 1], height: 2, walk: true, entry: true, capacity: 1600, k: 0.4, esc: 1.07,
    desc: 'Zwölf Drehkreuze unter einem Dach.', look: { kind: 'gate', mat: 'metal' } },
  { id: 'stadiontor', name: 'Stadiontor', cat: 'wege', footprint: [4, 2], height: 5, walk: true, entry: true, capacity: 6000, k: 0.4, esc: 1.07,
    desc: 'Großes Tor mit Vereinswappen. 6.000 Fans pro Spieltag.', look: { kind: 'gate', mat: 'concrete' } },
  { id: 'einlassplaza', name: 'Einlass-Plaza', cat: 'wege', footprint: [6, 3], height: 4, walk: true, entry: true, capacity: 25000, k: 0.4, esc: 1.07,
    desc: 'Gesichtsscanner, Konfetti-Kanonen, null Wartezeit.', look: { kind: 'gate', mat: 'glass' } },
  { id: 'fanterminal', name: 'Fan-Terminal', cat: 'wege', footprint: [8, 3], height: 5, walk: true, entry: true, capacity: 50000, k: 0.4, esc: 1.07,
    desc: 'Check-in wie am Flughafen, nur mit Schal statt Koffer. 50.000 Fans pro Spieltag.', look: { kind: 'gate', mat: 'glass' } },

  // ---------------------------------------------------------------- Gastro
  { id: 'kaffeestand', name: 'Opas Thermoskanne', cat: 'gastro', footprint: [1, 1], height: 1, needs: ['path'], service: { type: 'drink', rate: 10, price: 1.5 }, k: 0.5, esc: 1.15,
    desc: 'Kaffee mit Schuss. Der Schuss ist Kaffee.', look: { kind: 'stall', mat: 'wood' } },
  { id: 'grill', name: 'Würstchengrill', cat: 'gastro', footprint: [1, 1], height: 1, needs: ['path'], service: { type: 'food', rate: 14, price: 2.5 }, k: 0.6, esc: 1.12,
    desc: 'Holzkohle, Zange, Senf. Mehr braucht kein Mensch.', look: { kind: 'stall', mat: 'metal' } },
  { id: 'brezel', name: 'Brezelstand', cat: 'gastro', footprint: [1, 1], height: 2, needs: ['path'], service: { type: 'food', rate: 45, price: 3 }, k: 0.4, esc: 1.08,
    desc: 'Laugenbrezeln, so groß wie Wagenräder.', look: { kind: 'stall', mat: 'wood' } },
  { id: 'bierwagen', name: 'Bierwagen', cat: 'gastro', footprint: [2, 1], height: 2, needs: ['path'], service: { type: 'drink', rate: 110, price: 4 }, k: 0.5, esc: 1.08,
    desc: 'Zapfhahn auf Rädern. Kommt immer gut an.', look: { kind: 'stall', mat: 'metal' } },
  { id: 'eiswagen', name: 'Eiswagen', cat: 'gastro', footprint: [1, 2], height: 2, needs: ['path'], service: { type: 'food', rate: 90, price: 3 }, k: 0.35, esc: 1.08,
    desc: 'Spaghetti-Eis in Vereinsfarben.', look: { kind: 'stall', mat: 'metal' } },
  { id: 'bratwurstbude', name: 'Bratwurstbude', cat: 'gastro', footprint: [2, 2], height: 2, needs: ['path'], service: { type: 'food', rate: 300, price: 4.5 }, k: 0.5, esc: 1.07,
    desc: 'Mit Schornstein. Der Rauch ist die beste Werbung.', look: { kind: 'stall', mat: 'wood' } },
  { id: 'currywurst', name: 'Currywurst-Pavillon', cat: 'gastro', footprint: [3, 2], height: 2, needs: ['path'], service: { type: 'food', rate: 900, price: 6 }, k: 0.45, esc: 1.06,
    desc: 'Sieben Schärfegrade. Stufe sieben nur mit Unterschrift.', look: { kind: 'stall', mat: 'glass' } },
  { id: 'biergarten', name: 'Biergarten', cat: 'gastro', footprint: [4, 3], height: 2, needs: ['path'], service: { type: 'drink', rate: 2800, price: 6 }, decor: 6, k: 0.45, esc: 1.06,
    desc: 'Kastanien, Bierbänke, Blasmusik. Halbzeit wird verlängert.', look: { kind: 'stall', mat: 'wood' } },
  { id: 'craftbeer', name: 'Craft-Beer-Bar', cat: 'gastro', footprint: [3, 2], height: 3, needs: ['path'], service: { type: 'drink', rate: 4500, price: 8 }, k: 0.45, esc: 1.06,
    desc: 'Das IPA heißt „Abseitsfalle“. Es ist sehr bitter.', look: { kind: 'stall', mat: 'brick' } },
  { id: 'gastromeile', name: 'Gastromeile', cat: 'gastro', footprint: [6, 2], height: 3, needs: ['path'], service: { type: 'food', rate: 9000, price: 9 }, k: 0.45, esc: 1.06,
    desc: 'Döner, Pommes, Bao-Buns. Für jeden Magen was.', look: { kind: 'stall', mat: 'glass' } },
  { id: 'foodhall', name: 'Gourmet-Food-Hall', cat: 'gastro', footprint: [6, 4], height: 4, needs: ['path'], service: { type: 'food', rate: 24000, price: 14 }, services: [{ type: 'drink', rate: 12000, price: 12 }], k: 0.45, esc: 1.06,
    desc: 'Trüffel-Currywurst. Opa findet’s albern und isst drei.', look: { kind: 'building', mat: 'glass' } },
  { id: 'markthalle', name: 'Fan-Markthalle', cat: 'gastro', footprint: [8, 4], height: 5, needs: ['path'], service: { type: 'food', rate: 60000, price: 16 }, services: [{ type: 'drink', rate: 40000, price: 13 }], k: 0.45, esc: 1.06,
    desc: 'Vierzig Stände unter einem Glasdach. Die längste Schlange: Opas Erbsensuppe.', look: { kind: 'building', mat: 'glass' } },

  // ---------------------------------------------------------------- Service
  { id: 'dixi', name: 'Dixi-Klo', cat: 'service', footprint: [1, 1], height: 2, needs: ['path'], service: { type: 'toilet', rate: 15 }, k: 0.35, esc: 1.12,
    desc: 'Blau, eng, unverzichtbar. Nicht tief einatmen.', look: { kind: 'booth', mat: 'plastic' } },
  { id: 'toilettenhaus', name: 'Toilettenhaus', cat: 'service', footprint: [2, 2], height: 2, needs: ['path'], service: { type: 'toilet', rate: 260 }, k: 0.45, esc: 1.07,
    desc: 'Mit Spülung! Und Seife! Die Fans sind begeistert.', look: { kind: 'building', mat: 'brick' } },
  { id: 'sanitaerblock', name: 'Sanitärblock', cat: 'service', footprint: [4, 2], height: 3, needs: ['path'], service: { type: 'toilet', rate: 2500 }, k: 0.4, esc: 1.06,
    desc: 'Vierzig Kabinen. Die Schlange ist trotzdem in der Halbzeit lang.', look: { kind: 'building', mat: 'concrete' } },
  { id: 'goldwc', name: 'Gold-WC-Tempel', cat: 'service', footprint: [4, 4], height: 4, needs: ['path'], service: { type: 'toilet', rate: 16000 }, decor: 20, k: 0.4, esc: 1.06,
    desc: 'Vergoldete Armaturen. Touristen machen hier Selfies.', look: { kind: 'building', mat: 'gold' } },
  { id: 'sanitaeter', name: 'Sanitäter-Zelt', cat: 'service', footprint: [2, 2], height: 2, needs: ['path'], service: { type: 'medic', rate: 1500 }, k: 0.5, esc: 1.08,
    desc: 'Pflaster, Kühlpacks, Traubenzucker. Und Trost.', look: { kind: 'tent', mat: 'fabric' } },
  { id: 'sanistation', name: 'Sanitätsstation', cat: 'service', footprint: [3, 3], height: 3, needs: ['path'], service: { type: 'medic', rate: 15000 }, k: 0.4, esc: 1.06,
    desc: 'Mit Notarzt und Liege. Hoffentlich bleibt sie leer.', look: { kind: 'building', mat: 'concrete' } },
  { id: 'fantisch', name: 'Fanartikel-Tisch', cat: 'service', footprint: [1, 1], height: 1, needs: ['path'], service: { type: 'merch', rate: 12, price: 6 }, k: 0.4, esc: 1.1,
    desc: 'Gestrickte Schals von Oma Gisela. Unikate!', look: { kind: 'stall', mat: 'wood' } },
  { id: 'fanshop', name: 'Fanshop', cat: 'service', footprint: [3, 2], height: 3, needs: ['path'], service: { type: 'merch', rate: 450, price: 15 }, k: 0.5, esc: 1.07,
    desc: 'Trikots, Tassen, Toaster mit Vereinslogo.', look: { kind: 'building', mat: 'glass' } },
  { id: 'megastore', name: 'Megastore', cat: 'service', footprint: [6, 3], height: 4, needs: ['path'], service: { type: 'merch', rate: 6000, price: 30 }, k: 0.45, esc: 1.06,
    desc: 'Drei Etagen Merch. Der Vereinsteddy ist ausverkauft.', look: { kind: 'building', mat: 'glass' } },
  { id: 'vereinsheim', name: 'Vereinsheim', cat: 'service', footprint: [4, 3], height: 3, needs: ['path'], service: { type: 'drink', rate: 120, price: 3 }, services: [{ type: 'food', rate: 60, price: 3 }],
    attract: 15, decor: 6, fame: 1, unique: true, k: 0.9, buildTime: 12,
    desc: 'Tresen, Pokalvitrine, Dartscheibe. Das Herz des Vereins.', look: { kind: 'building', mat: 'brick' } },

  // ---------------------------------------------------------------- Licht & Dach
  { id: 'funzel', name: 'Flutlicht-Funzel', cat: 'technik', footprint: [1, 1], height: 6, light: 1, k: 0.4, esc: 1.15,
    desc: 'Vier Glühbirnen an einem Holzmast. Abendspiele!', look: { kind: 'mast', mat: 'wood' } },
  { id: 'flutlichtmast', name: 'Flutlichtmast', cat: 'technik', footprint: [1, 1], height: 14, light: 4, k: 0.5, esc: 1.12,
    desc: 'Sieht man aus drei Dörfern. Die Motten freuen sich.', look: { kind: 'mast', mat: 'metal' } },
  { id: 'ledflutlicht', name: 'LED-Flutlichtturm', cat: 'technik', footprint: [2, 2], height: 20, light: 16, k: 0.4, esc: 1.1,
    desc: 'Taghell, flackerfrei, mit Lichtshow bei Toren.', look: { kind: 'mast', mat: 'modern' } },
  { id: 'wellblech', name: 'Wellblechdach', cat: 'technik', footprint: [3, 1], height: 1, cover: true, tags: ['roof'], stack: { on: ['seat'], label: 'Sitze' }, k: 0.25, esc: 1.03,
    desc: 'Trommelt bei Regen. Die Fans trommeln mit.', look: { kind: 'roof', mat: 'metal' } },
  { id: 'tribuenendach', name: 'Tribünendach', cat: 'technik', footprint: [5, 3], height: 1, cover: true, tags: ['roof'], stack: { on: ['seat'], label: 'Sitze oder eine Tribüne' }, k: 0.35, esc: 1.03,
    desc: 'Freitragend. Keine Pfosten mehr vor der Nase.', look: { kind: 'roof', mat: 'metal' } },
  { id: 'membrandach', name: 'Membrandach', cat: 'technik', footprint: [8, 4], height: 1, cover: true, tags: ['roof'], stack: { on: ['seat'], label: 'Sitze oder eine Tribüne' }, k: 0.35, esc: 1.03,
    desc: 'Weiße Segel über den Rängen. Leuchtet nachts in Vereinsfarben.', look: { kind: 'roof', mat: 'fabric' } },
  { id: 'klapptafel', name: 'Klapp-Anzeigetafel', cat: 'technik', footprint: [2, 1], height: 2, sponsor: 0.03, k: 0.4, esc: 1.25,
    desc: 'Zahlen zum Umhängen. Der Platzwart hängt meistens richtig.', look: { kind: 'board', mat: 'wood' } },
  { id: 'ledbande', name: 'LED-Bande', cat: 'technik', footprint: [4, 1], height: 1, sponsor: 0.02, nearPitch: true, k: 0.25, esc: 1.12,
    desc: 'Muss direkt ans Spielfeld. Zeigt Werbung für Autohaus Brinkmann.', look: { kind: 'board', mat: 'led' } },
  { id: 'anzeigetafel', name: 'Anzeigetafel', cat: 'technik', footprint: [3, 1], height: 4, sponsor: 0.04, k: 0.4, esc: 1.25,
    desc: 'Elektrisch! Zeigt sogar die Uhrzeit.', look: { kind: 'board', mat: 'metal' } },
  { id: 'videowand', name: 'Videowand', cat: 'technik', footprint: [4, 1], height: 6, sponsor: 0.06, attract: 300, k: 0.5, esc: 1.25,
    desc: 'Zeitlupe vom Tor, Kiss-Cam in der Halbzeit.', look: { kind: 'screen', mat: 'led' } },
  { id: 'tvstudio', name: 'TV-Studio', cat: 'technik', footprint: [4, 3], height: 3, needs: ['path'], sponsor: 0.08, fame: 20, k: 0.5, esc: 1.3,
    desc: 'Mit Expertentisch. Die Experten sind sich nie einig.', look: { kind: 'building', mat: 'glass' } },

  // ---------------------------------------------------------------- Anreise
  { id: 'fahrrad', name: 'Fahrradständer', cat: 'verkehr', footprint: [2, 1], height: 1, needs: ['path'], capacity: 25, k: 0.3, esc: 1.1,
    desc: 'Für 25 Drahtesel. Schloss nicht vergessen.', look: { kind: 'transit', mat: 'metal' } },
  { id: 'parkwiese', name: 'Parkwiese', cat: 'verkehr', footprint: [4, 4], height: 0, needs: ['path'], capacity: 120, k: 0.3, esc: 1.08,
    desc: 'Bauer Lüdtke kassiert zwei Euro pro Auto. Und lacht.', look: { kind: 'lot', mat: 'grass' } },
  { id: 'parkplatz', name: 'Parkplatz', cat: 'verkehr', footprint: [6, 4], height: 0, needs: ['path'], capacity: 500, k: 0.35, esc: 1.08,
    desc: 'Asphalt mit weißen Linien. Die Linien sind optional.', look: { kind: 'lot', mat: 'asphalt' } },
  { id: 'bushalte', name: 'Bushaltestelle', cat: 'verkehr', footprint: [2, 1], height: 2, needs: ['path'], capacity: 900, k: 0.3, esc: 1.1,
    desc: 'Linie 12 fährt jetzt bis vors Stadion. Alle zehn Minuten.', look: { kind: 'transit', mat: 'glass' } },
  { id: 'parkhaus', name: 'Parkhaus', cat: 'verkehr', footprint: [6, 6], height: 8, needs: ['path'], capacity: 4500, k: 0.35, esc: 1.07,
    desc: 'Sechs Etagen, keine Ausfahrt nach dem Spiel.', look: { kind: 'building', mat: 'concrete' } },
  { id: 'tram', name: 'Straßenbahn-Haltestelle', cat: 'verkehr', footprint: [6, 2], height: 2, needs: ['path'], capacity: 6000, k: 0.3, esc: 1.08,
    desc: 'Bimmel, bimmel – die Kurve rollt an.', look: { kind: 'transit', mat: 'metal' } },
  { id: 'sbahn', name: 'S-Bahnhof', cat: 'verkehr', footprint: [10, 3], height: 3, needs: ['path'], capacity: 18000, k: 0.3, esc: 1.08,
    desc: 'Eigener Bahnsteig, eigene Durchsage: „Nächster Halt: Ekstase.“', look: { kind: 'transit', mat: 'glass' } },
  { id: 'seilbahn', name: 'Fan-Seilbahn', cat: 'verkehr', footprint: [4, 4], height: 12, needs: ['path'], capacity: 12000, attract: 2000, k: 10, esc: 1.1,
    desc: 'Gondeln in Vereinsfarben schweben über die Stadt.', look: { kind: 'tower', mat: 'metal' } },
  { id: 'monorail', name: 'Monorail-Station', cat: 'verkehr', footprint: [8, 4], height: 8, needs: ['path'], capacity: 35000, attract: 3000, k: 12, esc: 1.08,
    desc: 'Eine Schiene, null Stau. Fühlt sich an wie in der Zukunft.', look: { kind: 'transit', mat: 'modern' } },
  { id: 'helipad', name: 'Helipad', cat: 'verkehr', footprint: [4, 4], height: 1, needs: ['path'], capacity: 60, attract: 600, fame: 30, k: 0.3, esc: 1.3,
    desc: 'Für Stars, Scheichs und den Bürgermeister (der fliegt nur einmal).', look: { kind: 'lot', mat: 'asphalt' } },
  { id: 'icebahnhof', name: 'ICE-Stadionbahnhof', cat: 'verkehr', footprint: [12, 4], height: 5, needs: ['path'], capacity: 70000, k: 15, esc: 1.1, buildTime: 600,
    desc: 'Direktverbindung aus ganz Europa. Der Zug hat ein Fanabteil.', look: { kind: 'transit', mat: 'modern' } },
  { id: 'parkturm', name: 'Parkturm', cat: 'verkehr', footprint: [4, 4], height: 16, needs: ['path'], capacity: 12000, k: 0.35, esc: 1.07,
    desc: 'Zwanzig Etagen, die Autos fahren Aufzug. Die Ausfahrt nach Abpfiff dauert trotzdem.', look: { kind: 'building', mat: 'concrete' } },
  { id: 'hyperloop', name: 'Hyperloop-Portal', cat: 'verkehr', footprint: [12, 4], height: 5, needs: ['path'], capacity: 120000, attract: 8000, fame: 60, k: 18.2, esc: 1.1, buildTime: 600,
    desc: 'Kapseln mit 1.000 km/h bis unter die Haupttribüne. Riecht trotzdem nach Bratwurst.', look: { kind: 'transit', mat: 'modern' } },
  { id: 'flughafen', name: 'Flughafen-Express', cat: 'verkehr', footprint: [12, 4], height: 5, needs: ['path'], capacity: 90000, attract: 6000, fame: 40, k: 10, esc: 1.1, buildTime: 480,
    desc: 'Vom Rollfeld direkt in die Kurve. Das Gepäck wird bis Block 312 durchgecheckt.', look: { kind: 'transit', mat: 'glass' } },

  // ---------------------------------------------------------------- Deko
  { id: 'gartenzwerg', name: 'Gartenzwerg', cat: 'deko', footprint: [1, 1], height: 1, decor: 1, k: 0.15, esc: 1.1, rotatable: true,
    desc: 'Trägt einen Mini-Schal. Bewacht die Eckfahne.', look: { kind: 'deco', mat: 'ceramic' } },
  { id: 'blumenkuebel', name: 'Blumenkübel', cat: 'deko', footprint: [1, 1], height: 1, decor: 1.5, k: 0.12, esc: 1.08,
    desc: 'Geranien in Vereinsfarben. Opa gießt.', look: { kind: 'deco', mat: 'plant' } },
  { id: 'kastanie', name: 'Kastanie', cat: 'deko', footprint: [1, 1], height: 5, decor: 3, k: 0.1, esc: 1.08,
    desc: 'Spendet Schatten und im Herbst Munition.', look: { kind: 'tree', mat: 'plant' } },
  { id: 'fahne', name: 'Vereinsfahne', cat: 'deko', footprint: [1, 1], height: 5, decor: 3, k: 0.12, esc: 1.08,
    desc: 'Flattert stolz. Bei Windstille wedelt Opa nach.', look: { kind: 'flag', mat: 'fabric' } },
  { id: 'brunnen', name: 'Springbrunnen', cat: 'deko', footprint: [2, 2], height: 2, decor: 25, k: 0.15, esc: 1.12,
    desc: 'Nach Aufstiegen springt hier die halbe Mannschaft rein.', look: { kind: 'deco', mat: 'stone' } },
  { id: 'fanzone', name: 'Fanzone mit Torwand', cat: 'deko', footprint: [5, 4], height: 2, needs: ['path'], attract: 600, decor: 40, k: 0.4, esc: 1.2,
    desc: 'Torwandschießen, Kinderschminken, Hüpfburg in Ballform.', look: { kind: 'plaza', mat: 'grass' } },
  { id: 'museum', name: 'Vereinsmuseum', cat: 'deko', footprint: [4, 4], height: 4, needs: ['path'], attract: 2000, decor: 60, fame: 25, k: 8, esc: 1.3, buildTime: 120,
    desc: 'Ausgestellt: Opas erster Klappstuhl. Hinter Panzerglas.', look: { kind: 'building', mat: 'brick' } },
  { id: 'opastatue', name: 'Opa-Heinz-Statue', cat: 'deko', footprint: [2, 2], height: 6, decor: 300, attract: 4000, fame: 100, unique: true, k: 60,
    desc: 'In Bronze, mit Thermoskanne. Wer ihn streichelt, schießt ein Tor.', look: { kind: 'statue', mat: 'bronze' } },
  { id: 'goldthermos', name: 'Goldene Thermoskanne', cat: 'deko', footprint: [3, 3], height: 10, decor: 500, attract: 20000, fame: 500, unique: true, k: 150, buildTime: 600,
    desc: 'Opas Thermoskanne, zwölf Meter hoch, blattvergoldet. Drin: Kaffee mit Schuss. Der Schuss ist Kaffee.', look: { kind: 'statue', mat: 'gold' } },

  // ---------------------------------------------------------------- Spektakel
  { id: 'schiebedach', name: 'Einfahrbares Dach', cat: 'spektakel', footprint: PF, height: 2, overPitch: true, zFixed: 14, cover: true, rainproof: true, unique: true,
    attract: 3000, fame: 50, k: 250, buildTime: 480,
    desc: 'Fährt in acht Minuten zu. Wie ein Cabrio, nur mit 40.000 Fans drin.', look: { kind: 'pitch-roof', mat: 'glass' } },
  { id: 'ledhalo', name: 'LED-Halo', cat: 'spektakel', footprint: PF, height: 1, overPitch: true, zFixed: 12, unique: true, attract: 5000, sponsor: 0.1, fame: 80, k: 200, buildTime: 360,
    desc: 'Ein 360°-Bildschirmring über dem Rasen. Zeitlupe von allen Seiten.', look: { kind: 'halo', mat: 'led' } },
  { id: 'schieberasen', name: 'Ausfahrbarer Rasen', cat: 'spektakel', footprint: PF, height: 0, overPitch: true, zFixed: 0, unique: true, attract: 4000, fame: 100, k: 250, buildTime: 360,
    desc: 'Der Rasen fährt zum Sonnenbaden raus. Wochentags: Konzerte.', look: { kind: 'pitch-skin', mat: 'grass' } },
  { id: 'wetterkuppel', name: 'Wetterkuppel', cat: 'spektakel', footprint: PF, height: 6, overPitch: true, zFixed: 18, cover: true, rainproof: true, unique: true, attract: 12000, fame: 300, comfortBonus: 0.15, k: 700, buildTime: 900,
    desc: 'Klimatisiert, regenfrei, 21 Grad. Auch im Februar.', look: { kind: 'dome', mat: 'glass' } },
  { id: 'drohnenpad', name: 'Drohnenshow-Rampe', cat: 'spektakel', footprint: [3, 3], height: 1, attract: 3500, fame: 60, k: 25, esc: 1.3, buildTime: 120,
    desc: '500 Drohnen malen das Vereinswappen in den Nachthimmel.', look: { kind: 'pad', mat: 'led' } },
  { id: 'feuerwerk', name: 'Feuerwerks-Batterie', cat: 'spektakel', footprint: [2, 2], height: 1, attract: 1500, fame: 30, k: 10, esc: 1.3,
    desc: 'Nach jedem Heimsieg. Die Nachbarn haben sich dran gewöhnt.', look: { kind: 'pad', mat: 'metal' } },
  { id: 'hotel', name: 'Hotel-Turm', cat: 'spektakel', footprint: [5, 5], height: 30, needs: ['path'], tags: ['hotel'], attract: 6000, income: 600, fame: 120, unique: true, k: 400, buildTime: 600,
    desc: '30 Stockwerke, jedes Zimmer mit Blick auf den Anstoßpunkt.', look: { kind: 'tower', mat: 'glass' } },
  { id: 'rooftop', name: 'Rooftop-Pool', cat: 'spektakel', footprint: [5, 5], height: 3, stack: { on: ['hotel'], label: 'den Hotel-Turm' }, attract: 6000, income: 400, fame: 150, unique: true, k: 450, buildTime: 420,
    desc: 'Infinity-Pool in 120 m Höhe. Elfmeterschießen mit Wasserball.', look: { kind: 'pool', mat: 'water' } },
  { id: 'skylounge', name: 'VIP-Sky-Lounge', cat: 'spektakel', footprint: [4, 2], height: 3, stack: { on: ['roof'], label: 'ein Dach' }, seats: 48, comfort: 1.5, vip: 25, fame: 40, k: 6, esc: 1.12, buildTime: 240,
    desc: 'Auf dem Dach, über den Wolken, mit Hummer-Currywurst.', look: { kind: 'box', mat: 'glass' } },
  { id: 'riesenrad', name: 'Riesenrad', cat: 'spektakel', footprint: [6, 2], height: 22, needs: ['path'], attract: 5000, income: 250, decor: 80, k: 40, esc: 1.25, buildTime: 300,
    desc: 'Damit es in der Halbzeit nicht langweilig wird.', look: { kind: 'wheel', mat: 'metal' } },
  { id: 'holohimmel', name: 'Hologramm-Himmel', cat: 'spektakel', footprint: PF, height: 1, overPitch: true, zFixed: 30, unique: true, attract: 25000, sponsor: 0.05, fame: 400, k: 390, buildTime: 900,
    desc: 'Ein Sternenhimmel aus Licht über dem Rasen, höher als jeder Rang. Bei Toren regnet es Kometen.', look: { kind: 'halo', mat: 'led' } },
  { id: 'raketenrampe', name: 'Anstoß-Raketenrampe', cat: 'spektakel', footprint: [4, 4], height: 3, attract: 15000, fame: 300, unique: true, k: 325, buildTime: 600,
    desc: 'Zum Anstoß bringt eine Rakete den Spielball. Landet meistens im Mittelkreis. Meistens.', look: { kind: 'pad', mat: 'metal' } },
];

// upkeep factor per category, relative to "a seat's worth of earnings" (see UPKEEP_SHARE)
const UPKEEP_CAT = { sitze: 1, tribuenen: 1, wege: 0.5, gastro: 1.3, service: 1.3, technik: 1, verkehr: 0.8, deko: 0.3, spektakel: 0.6 };

// Short modules ("Kurzblöcke"): every straight stand (incl. upper tiers, Logen, Presse) also comes in the shorter
// lengths that divide the pitch (4 → 2, 1 · 8 → 4, 2, 1), with the SAME seats per tile, so any gap along a touchline
// can be filled exactly. They are not separate catalog cards: the card carries `sizes` and the player picks the length
// in the place bar (ENGINE also falls back to the longest one that fits). Price escalation is shared by the whole
// family (weighted by length). Per-piece effects (fame, sponsor, decor) scale with length too, and short blocks pay
// a small surcharge (MODULE_SURCHARGE × the missing share, ≤ 10 %) so the full block stays the efficient choice.
const MODULE_LENS = [8, 4, 2, 1];
export const MODULE_SURCHARGE = 0.1;
function withModules(raw) {
  const out = [];
  for (const r of raw) {
    out.push(r);
    const L = r.footprint[0], kind = r.look?.kind;
    if (r.cat !== 'tribuenen' || !(r.seats > 0) || r.corner || r.unique || r.fixed || !(kind === 'stand' || kind === 'terrace' || kind === 'box')) continue;
    if (!(L === 4 || L === 8)) continue;
    const lens = MODULE_LENS.filter((n) => n < L && L % n === 0);
    r.variants = lens.map((n) => `${r.id}_${n}`);
    for (const n of lens) {
      const f = n / L, sc = (v) => (v ? Math.round(v * f * 1000) / 1000 : v);
      out.push({
        ...r, id: `${r.id}_${n}`, name: `${r.name} · ${n}er`, footprint: [n, r.footprint[1]], seats: Math.max(1, Math.round(r.seats * f)),
        fame: sc(r.fame), sponsor: sc(r.sponsor), decor: sc(r.decor), modFrac: f,
        variantOf: r.id, module: n, hidden: true, variants: undefined, drawKey: r.drawKey || r.id, t: r.t ?? tierIndexOfPiece[r.id] ?? 0,
        desc: `${n} Feld${n > 1 ? 'er' : ''} lang – füllt Lücken an der Seitenlinie. ${r.desc}`,
      });
    }
    r.module = L;
  }
  return out;
}

/** 3 significant digits (module prices: exact share of the block, not snapped to nice() steps). */
const sig3 = (n) => { if (!(n > 0)) return 0; if (n < 100) return Math.max(1, Math.round(n)); const p = Math.pow(10, Math.floor(Math.log10(n)) - 2); return Math.round(n / p) * p; };

function buildCatalog() {
  const built = new Map();
  return withModules(RAW).map((r) => {
    const t = r.t ?? tierIndexOfPiece[r.id] ?? 0;
    const unlock = r.unlock || { tier: t };
    const isSeat = (r.seats || 0) > 0;
    const base = r.variantOf ? built.get(r.variantOf) : null, f = r.modFrac || 1;
    let cost = r.cost;
    // short module: its share of the block's price + a small surcharge for the missing length (4er of 8 +5 %, 1er of 8 +8.75 %)
    if (base) cost = sig3(base.cost * (r.seats / base.seats) * (1 + MODULE_SURCHARGE * (1 - f)));
    else if (cost === undefined) cost = isSeat ? nice(r.seats * CPS[t] * r.k) : nice(PL[t] * r.k);
    const area = r.footprint[0] * r.footprint[1];
    const buildTime = base ? Math.round(base.buildTime * f) : r.buildTime ?? (area <= 3 || t < 6 ? 0 : Math.round(Math.min(300, 1.2 * area * (1 + t / 5))));
    // € per matchday: cost × (share of a seat's earnings per € of seat cost at that tier)
    const rate = t < 2 ? 0 : UPKEEP_SHARE * REV_PER_PRICE * PRICE[t] / CPS[t] * (UPKEEP_CAT[r.cat] ?? 1);
    const upkeep = r.upkeep ?? (r.walk && !r.entry ? 0 : Math.round(Math.min(cost, 1e12) * rate * 100) / 100);
    let needs = r.needs;
    if (!needs && isSeat && !r.stack) needs = ['access'];
    const tags = r.tags || (isSeat ? SEAT_TAGS.slice() : []);
    const def = {
      ...r, t, unlock, cost, buildTime, upkeep, tags, fixedCost: base ? base.fixedCost : r.cost !== undefined,
      needs: needs || [],
      height: r.height ?? 1,
      esc: r.esc ?? 1.05,
      rotatable: r.rotatable ?? !r.overPitch,   // every piece turns (squares: 4 facings); paths opt out, over-pitch pieces can't
      drawKey: r.drawKey || r.id,
    };
    if (r.service && !def.services) def.services = [r.service];
    else if (r.service) def.services = [r.service, ...r.services];
    delete def.k; delete def.modFrac;
    built.set(def.id, def);
    return Object.freeze(def);
  });
}

export const CATALOG = buildCatalog();
export const PIECES = Object.fromEntries(CATALOG.map((d) => [d.id, d]));
export const pieceDef = (id) => PIECES[id] || null;
