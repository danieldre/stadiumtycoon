// Stadion-Tycoon – the venue ladder (pure data, owned by LOGIC).
//
// Semantics: while you are AT tier i, the top bar shows TIERS[i].goal. Meeting it
// promotes you to tier i+1, pays a bonus and unlocks TIERS[i+1].unlocks.
// TIERS[0].unlocks are the starting pieces. The last tier has goal null.
//
// goal.type:
//   seats      – reachable seats (incl. standing) ≥ value
//   attendance – best matchday attendance ≥ value
//   revenue    – best matchday gross revenue (€) ≥ value
//   covered    – reachable roofed seats ≥ value
//   piece      – a finished piece with that id exists
// moment: hint for MOTION/DESIGN to stage something special on arrival.
// big / droneShow: ui/motion/progress.js scales fireworks (idx ≥ 40 % of the ladder) and drone shows (≥ 75 %) by the
// tier count; the flags keep T10–T12 and T19–T23 as festive as on the 26-tier ladder (24 Dec, ENDGAME.md).

export const TIERS = [
  { id: 'klappstuhl', name: 'Opas Klappstuhl', goal: { type: 'seats', value: 1 }, label: 'Stell Opas Klappstuhl an den Weg',
    unlocks: ['klappstuhl', 'trampelpfad', 'gartentor'],
    flavour: 'Eine Wiese, ein Weg, ein Gartentor. Opa Heinz wartet mit Thermoskanne.' },
  { id: 'gartenparty', name: 'Gartenparty am Spielfeldrand', goal: { type: 'seats', value: 6 },
    unlocks: ['bierbank', 'gartenzwerg', 'kaffeestand'],
    flavour: 'Opa sitzt. Die Nachbarn gucken schon neidisch über den Zaun.' },
  { id: 'kuhkamp', name: 'Bolzplatz Am Kuhkamp', goal: { type: 'attendance', value: 12 },
    unlocks: ['holzbank', 'grill', 'dixi', 'blumenkuebel'],
    flavour: 'Die Kühe vom Bauern Lüdtke zählen leider nicht als Zuschauer.' },
  { id: 'dorfwiese', name: 'Dorfwiese mit Stehwall', goal: { type: 'seats', value: 30 },
    unlocks: ['stehwall', 'kiesweg', 'gartenbank', 'fahrrad'],
    flavour: 'Ein Erdwall! Die erste Kurve. Es wird gesungen (schief).' },
  { id: 'waldesruh', name: 'Sportplatz Waldesruh', goal: { type: 'revenue', value: 100 }, label: '100 € an einem Spieltag',
    unlocks: ['kassenhaeuschen', 'fantisch', 'kastanie', 'fahne', 'funzel'],
    flavour: 'Ein Kassenhäuschen! Ab jetzt wird offiziell abkassiert.' },
  { id: 'vereinsheim', name: 'Vereinsheim-Platz', goal: { type: 'piece', id: 'vereinsheim' }, label: 'Bau das Vereinsheim',
    unlocks: ['vereinsheim', 'sitzreihe', 'parkwiese', 'brezel'],
    flavour: 'Jeder echte Verein braucht ein Heim. Mit Tresen. Und Pokalvitrine (noch leer).' },
  { id: 'kreisliga', name: 'Kreisliga-Kampfbahn', goal: { type: 'attendance', value: 150 },
    unlocks: ['holztribuene', 'eckholz', 'wellblech', 'klapptafel', 'sanitaeter'],
    flavour: 'Die erste echte Tribüne steht im Katalog. Opa bekommt feuchte Augen.' },
  { id: 'holzidyll', name: 'Holztribünen-Idyll', goal: { type: 'covered', value: 60 }, label: '60 überdachte Plätze', moment: 'real-stadium',
    unlocks: ['stehstufen', 'drehkreuz', 'bierwagen', 'toilettenhaus', 'pflaster'],
    flavour: 'Holz, Dach, Flutlicht-Funzeln: Das ist ein Stadion. Ein echtes!' },
  { id: 'bezirksliga', name: 'Bezirksliga-Stadion', goal: { type: 'attendance', value: 450 },
    unlocks: ['stahlrohr', 'schalensitze', 'parkplatz', 'eiswagen', 'flutlichtmast'],
    flavour: 'Stahlrohr und Schalensitze. Die Lokalzeitung schickt einen Fotografen.' },
  { id: 'landesliga', name: 'Landesliga-Kessel', goal: { type: 'seats', value: 1200 },
    unlocks: ['betonblock', 'kurvenblock', 'bratwurstbude', 'bushalte', 'ledbande'],
    flavour: 'Beton! Der Kessel kocht, die Bratwurst auch.' },
  { id: 'oberliga', big: true, name: 'Oberliga-Stadion Am Hafen', goal: { type: 'attendance', value: 2000 },
    unlocks: ['oberrang', 'oberrangecke', 'treppenhaus', 'fanshop', 'tribuenendach', 'brunnen', 'anzeigetafel'],
    flavour: 'Ränge übereinander! Von oben sieht man sogar die Kräne am Hafen.' },
  { id: 'regionalliga', big: true, name: 'Regionalliga-Arena', goal: { type: 'seats', value: 4000 },
    unlocks: ['haupttribuene', 'stehkurve', 'drehkreuzanlage', 'currywurst', 'pressetribuene'],
    flavour: 'Eine Haupttribüne mit Pressebereich. Drei Journalisten, ein Blog.' },
  { id: 'drittliga', big: true, name: 'Drittliga-Stadion', goal: { type: 'attendance', value: 6500 },
    unlocks: ['logen', 'business', 'sanitaerblock', 'tram', 'videowand'],
    flavour: 'VIP-Logen und eine Videowand. Die Straßenbahn hält vor der Tür.' },
  { id: 'zweitliga', name: 'Zweitliga-Hexenkessel', goal: { type: 'seats', value: 10000 },
    unlocks: ['oberrang2', 'oberrang2ecke', 'biergarten', 'stadiontor', 'parkhaus', 'fanzone', 'sanistation', 'polsterreihe'],
    flavour: 'Zehntausend Kehlen. Die Südkurve ist eine Wand aus Lärm.' },
  { id: 'bundesliga', name: 'Bundesliga-Arena', goal: { type: 'attendance', value: 15000 },
    unlocks: ['steilwand', 'steilwandecke', 'membrandach', 'tvstudio', 'craftbeer', 'rolltreppe', 'promenade'],
    flavour: 'Erste Liga! Das Fernsehen ist da, und Opa winkt in jede Kamera.' },
  { id: 'europapokal', name: 'Europapokal-Nächte', goal: { type: 'seats', value: 22000 },
    unlocks: ['ledflutlicht', 'sbahn', 'megastore', 'gastromeile', 'museum'],
    flavour: 'Flutlichtnächte gegen Mailand und Madrid. Gänsehaut ab der 1. Minute.' },
  { id: 'champions', name: 'Champions-Arena', goal: { type: 'piece', id: 'schiebedach' }, label: 'Bau das einfahrbare Dach', moment: 'roof',
    unlocks: ['schiebedach', 'megablock', 'megaecke'],
    flavour: 'Ein Dach, das in acht Minuten auf- und zufährt. Wie ein Cabrio, nur größer.' },
  { id: 'kathedrale', name: 'Kathedrale des Fußballs', goal: { type: 'attendance', value: 35000 },
    unlocks: ['megaoberrang', 'megaoberrangecke', 'ledhalo', 'einlassplaza', 'gelbewand', 'goldwc'],
    flavour: 'Steile Ränge und ein LED-Halo unterm Dach. Gänsehaut ist inklusive.' },
  { id: 'hightech', name: 'Hightech-Arena', goal: { type: 'seats', value: 45000 },
    unlocks: ['schieberasen', 'drohnenpad', 'feuerwerk', 'foodhall'],
    flavour: 'Der Rasen fährt zum Sonnenbaden raus. Drohnen malen das Vereinswappen in den Himmel.' },
  { id: 'hotelarena', droneShow: true, name: 'Hotel-Arena', goal: { type: 'piece', id: 'hotel' }, label: 'Bau den Hotel-Turm', moment: 'skyline',
    unlocks: ['hotel', 'helipad', 'ultraoberrang', 'ultraoberrangecke'],
    flavour: 'Schlafen mit Blick auf den Anstoßpunkt. Zimmer 1 heißt „Opa Heinz“.' },
  { id: 'rooftop', droneShow: true, name: 'Rooftop-Arena', goal: { type: 'piece', id: 'rooftop' }, label: 'Bau den Rooftop-Pool',
    unlocks: ['rooftop', 'skylounge', 'riesenrad'],
    flavour: 'Infinity-Pool auf dem Hoteldach. Opa trägt eine Badekappe in Vereinsfarben.' },
  { id: 'monorail', droneShow: true, name: 'Monorail-Metropole', goal: { type: 'attendance', value: 60000 },
    unlocks: ['monorail', 'seilbahn'],
    flavour: 'Eine Einschienenbahn bis vor die Kurve. Die Stadt baut sich um dein Stadion.' },
  { id: 'wetterfest', droneShow: true, name: 'Wetterfeste Mega-Arena', goal: { type: 'piece', id: 'wetterkuppel' }, label: 'Bau die Wetterkuppel', moment: 'dome',
    unlocks: ['wetterkuppel', 'opastatue'],
    flavour: 'Regen? Kennen wir nur noch aus Erzählungen.' },
  { id: 'weltwunder', droneShow: true, name: 'Weltwunder-Stadion', goal: { type: 'seats', value: 85000 },
    unlocks: ['icebahnhof'],
    flavour: 'Touristen kommen extra her, um sich die Klos anzuschauen. Die goldenen.' },
  { id: 'megaarena', name: 'Mega-Arena', goal: { type: 'attendance', value: 100000 }, label: '100.000 Fans an einem Spieltag', moment: 'mega',
    unlocks: ['goldstuhl'],
    flavour: 'Hunderttausend. Und ganz unten, in Reihe 1: ein alter Klappstuhl.' },
  // ---- the 250k arc (24 Dec, docs/ENDGAME.md): the lot stays 96×96, the arena grows UP (4th + 5th ring) and the
  // transport grows OUT (terminal, parking tower, hyperloop, airport express). T0–T24 and their indices are unchanged;
  // a save sitting on the old finale (index 25, 100k reached) simply starts the arc here.
  { id: 'wolkenrang', name: 'Wolkenrang-Arena', goal: { type: 'seats', value: 120000 }, moment: 'skyline',
    unlocks: ['wolkenrang', 'wolkenrangecke', 'aufzug'],
    flavour: 'Hunderttausend waren erst der Anfang. Ein vierter Rang! Bei Föhn sieht man die Alpen, bei Nebel den Rang darunter nicht.' },
  { id: 'fanstadt', name: 'Fan-Stadt', goal: { type: 'attendance', value: 140000 },
    unlocks: ['fanterminal', 'parkturm', 'markthalle'],
    flavour: 'Das Stadion hat jetzt eine eigene Postleitzahl, einen Bürgermeister und drei Bäckereien.' },
  { id: 'hyperloop', name: 'Hyperloop-Metropole', goal: { type: 'piece', id: 'hyperloop' }, label: 'Bau das Hyperloop-Portal',
    unlocks: ['hyperloop'],
    flavour: 'Aus Hamburg in acht Minuten in die Kurve. Auswärtsfahrten heißen jetzt Kapselfahrten.' },
  { id: 'stratosphaere', name: 'Stratosphären-Schüssel', goal: { type: 'seats', value: 180000 }, moment: 'skyline',
    unlocks: ['stratorang', 'stratorangecke'],
    flavour: 'Fünf Ränge übereinander. Die Wettervorhersage gilt ab Reihe 40 nur noch für den Unterrang.' },
  { id: 'hologramm', name: 'Hologramm-Himmel', goal: { type: 'piece', id: 'holohimmel' }, label: 'Bau den Hologramm-Himmel', moment: 'dome',
    unlocks: ['holohimmel'],
    flavour: 'Über dem Rasen leuchtet ein eigener Sternenhimmel. Das Sternbild in der Mitte heißt „Großer Klappstuhl“.' },
  { id: 'weltpokal', name: 'Weltpokal-Arena', goal: { type: 'attendance', value: 210000 },
    unlocks: ['flughafen'],
    flavour: 'Das Endspiel der Welt findet bei dir statt. Die FIFA fragt höflich, ob noch Stehplätze frei sind.' },
  { id: 'raumhafen', name: 'Raumhafen-Stadion', goal: { type: 'piece', id: 'raketenrampe' }, label: 'Bau die Anstoß-Raketenrampe',
    unlocks: ['raketenrampe'],
    flavour: 'Der Spielball kommt jetzt per Rakete. Der Schiri hat sich einen Helm gekauft.' },
  { id: 'gigaarena', name: 'Giga-Arena', goal: { type: 'attendance', value: 250000 }, label: '250.000 Fans an einem Spieltag', moment: 'mega',
    unlocks: ['goldthermos'],
    flavour: 'Eine Viertelmillion. Rungrado? Niedlich. Und in Reihe 1 steht immer noch ein alter Klappstuhl.' },
  { id: 'vermaechtnis', name: 'Opas Vermächtnis', goal: null, label: 'Alles erreicht. Opa ist stolz.', moment: 'finale',
    unlocks: [],
    flavour: 'Vom Klappstuhl zur Giga-Arena. Opa Heinz hat es immer gewusst – und schenkt sich einen Kaffee ein.' },
];

export const tierIndexOfPiece = (() => {
  const m = {};
  TIERS.forEach((t, i) => t.unlocks.forEach((id) => { if (m[id] === undefined) m[id] = i; }));
  return m;
})();
