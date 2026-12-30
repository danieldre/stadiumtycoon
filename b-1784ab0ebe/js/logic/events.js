// Stadion-Tycoon – matchday events with choices (data, owned by LOGIC).
// minTier / maxTier: the tiers it can come up at. when(c): extra condition; c = { tier, plan (econ.js), layout (analyze()),
// pos, day (league table) }. The last few events don't come again right away (maybeEvent in index.js).
// effects:
//   money: k      → ± k × last matchday gross revenue (negative = cost; choice disabled if unaffordable)
//   mods: {demand, tickets, spend, sponsor, entry, form} multipliers (form = the team's goals, live matches only), lasting `matches` matchdays
//   rain: true    → rain for `matches` matchdays (uncovered seats hurt the mood)
//   fame: k       → + k × last attendance as Ruf
// hint: left out, it is written from the effects. fallback: the choice taken automatically if you ignore it for 4 matchdays
// (it must not cost money).
export const EVENTS = [
  { id: 'opa', name: 'Opa Heinz hat Geburtstag!', text: 'Der treueste Fan wird 87. Das ganze Stadion soll singen.', minTier: 1, weight: 6,
    choices: [
      { label: 'Torte für alle', hint: '−0,3 Spieltage Einnahmen · Stimmung rauf', effects: { money: -0.3, mods: { demand: 1.25, spend: 1.2 }, matches: 3, fame: 0.5 } },
      { label: 'Ein Ständchen reicht', hint: 'kostenlos', effects: { mods: { demand: 1.08 }, matches: 2 } },
    ], fallback: 1 },
  { id: 'regen', name: 'Wolkenbruch!', text: 'Es schüttet wie aus Eimern. Wer kein Dach hat, wird nass.', minTier: 2, weight: 9, when: (c) => !c.layout.rainproof,
    choices: [
      { label: 'Regenponchos verkaufen', hint: 'Ausgaben +40 %, aber Regen', effects: { rain: true, mods: { spend: 1.4 }, matches: 2 } },
      { label: 'Spiel verschieben', hint: 'Ein Spieltag ohne Regen, aber −30 % Nachfrage', effects: { mods: { demand: 0.7 }, matches: 1 } },
    ], fallback: 0 },
  { id: 'sponsor', name: 'Sponsor-Angebot: Brauerei Hopfenglück', text: 'Die Brauerei will groß einsteigen. Wie verhandelst du?', minTier: 2, weight: 9,
    choices: [
      { label: 'Sofort kassieren', hint: '+1,5 Spieltage Einnahmen', effects: { money: 1.5 } },
      { label: 'Langfristiger Vertrag', hint: 'Sponsoren ×2 und Getränke +20 % für 12 Spieltage', effects: { mods: { sponsor: 2, spend: 1.2 }, matches: 12 } },
    ], fallback: 0 },
  { id: 'streik', name: 'Streik an der Würstchenbude!', text: 'Die Grillmeister legen die Zangen nieder. Forderung: mehr Senf.', minTier: 2, weight: 7, when: (c) => c.layout.cap.food > 0,
    choices: [
      { label: 'Mehr Senf für alle', hint: '−0,4 Spieltage Einnahmen', effects: { money: -0.4, mods: { spend: 1.15 }, matches: 4 } },
      { label: 'Opa Heinz an den Grill!', hint: 'Ausgaben −30 %, aber Kult: Nachfrage +20 %', effects: { mods: { spend: 0.7, demand: 1.2 }, matches: 3 } },
    ], fallback: 1 },
  { id: 'derby', name: 'Derby gegen den SV Rotkehlchen!', text: 'Der Erzrivale kommt. Die ganze Stadt ist auf den Beinen.', minTier: 3, weight: 10,
    choices: [
      { label: 'Preise rauf – volle Hütte!', hint: 'Tickets +50 %, Nachfrage +40 % für 2 Spieltage', effects: { mods: { tickets: 1.5, demand: 1.4 }, matches: 2 } },
      { label: 'Fan-Choreo sponsern', hint: '−0,5 Spieltage Einnahmen · viel Ruf', effects: { money: -0.5, mods: { demand: 1.6 }, matches: 2, fame: 2 } },
    ], fallback: 0 },
  { id: 'flitzer', name: 'Flitzer auf dem Platz!', text: 'Nur mit Vereinsschal bekleidet. Die Kurve tobt.', minTier: 3, weight: 6,
    choices: [
      { label: 'Applaus!', hint: 'Ruf +', effects: { fame: 1 } },
      { label: 'Ordner, los!', hint: 'Einlass +20 % für 3 Spieltage', effects: { mods: { entry: 1.2 }, matches: 3 } },
    ], fallback: 0 },
  { id: 'pokal', name: 'Pokalspiel gegen den Rekordmeister!', text: 'Losglück! Der große Klub muss zu uns aufs Land.', minTier: 5, maxTier: 14, weight: 8,
    choices: [
      { label: 'Heimspiel – alle Mann an Deck', hint: 'Nachfrage ×2, Tickets +30 % für 1 Spieltag', effects: { mods: { demand: 2, tickets: 1.3 }, matches: 1, fame: 1 } },
      { label: 'Heimrecht verkaufen', hint: '+2,5 Spieltage Einnahmen sofort', effects: { money: 2.5 } },
    ], fallback: 0 },
  { id: 'star', name: 'Star-Transfer!', text: 'Weltstar Zlatan Kowalczyk will unbedingt bei uns spielen. Sagt er zumindest auf Instagram.', minTier: 7, weight: 6,
    choices: [
      { label: 'Verpflichten', hint: '−3 Spieltage Einnahmen · Nachfrage +40 %, Merch ×2 für 15 Spieltage', effects: { money: -3, mods: { demand: 1.4, spend: 1.3 }, matches: 15, fame: 3 } },
      { label: 'Zu teuer – ablehnen', hint: 'nichts passiert', effects: {} },
    ], fallback: 1 },
  { id: 'tv', name: 'Live im Fernsehen!', text: 'Das Topspiel wird live übertragen. Der Sender will Werbefläche.', minTier: 10, weight: 7,
    choices: [
      { label: 'Banden vermieten', hint: 'Sponsoren ×3 für 3 Spieltage', effects: { mods: { sponsor: 3 }, matches: 3 } },
      { label: 'Stadion schmücken', hint: 'Ruf ++', effects: { fame: 3 } },
    ], fallback: 0 },
  { id: 'konzert', name: 'Konzertanfrage: Helene Fischbach', text: 'Die Schlagerkönigin will im Stadion auftreten. Der Rasen leidet …', minTier: 12, weight: 5,
    choices: [
      { label: 'Atemlos zusagen', hint: '+3 Spieltage Einnahmen, danach 2 Spieltage −20 % Nachfrage', effects: { money: 3, mods: { demand: 0.8 }, matches: 2 } },
      { label: 'Der Rasen ist heilig', hint: 'Ruf +', effects: { fame: 1 } },
    ], fallback: 1 },
  { id: 'bauamt', name: 'Besuch vom Bauamt', text: 'Herr Dr. Paragraf prüft die Fluchtwege. Er hat ein Klemmbrett.', minTier: 8, weight: 5,
    choices: [
      { label: 'Kaffee und Kuchen anbieten', hint: '−0,2 Spieltage Einnahmen', effects: { money: -0.2 } },
      { label: 'Alles nach Vorschrift', hint: 'Einlass −20 % für 2 Spieltage', effects: { mods: { entry: 0.8 }, matches: 2 } },
    ], fallback: 1 },
  // ---- village and lower leagues
  { id: 'nachbarin', name: 'Der Ball liegt im Blumenbeet!', text: 'Nachbarin Frau Petersen hat ihn eingezogen. Die Dahlien sind hin, die Stimmung am Zaun auch.', minTier: 1, maxTier: 8, weight: 7,
    choices: [
      { label: 'Neue Dahlien und eine Dauerkarte', effects: { money: -0.4, mods: { demand: 1.2 }, matches: 4, fame: 0.5 } },
      { label: 'Mit dem Strandball weiterspielen', effects: { mods: { form: 0.75, spend: 1.1 }, matches: 3 } },
    ], fallback: 1 },
  { id: 'kuchen', name: 'Kuchenbasar der E-Jugend', text: '14 Bleche Streuselkuchen für neue Trikots. Der Duft zieht bis in den Gästeblock.', minTier: 1, maxTier: 12, weight: 7,
    choices: [
      { label: 'Alles für die Jugend', effects: { mods: { demand: 1.15, spend: 0.85 }, matches: 3, fame: 1 } },
      { label: 'Halbe-halbe mit der Vereinskasse', effects: { money: 0.5, mods: { demand: 0.85 }, matches: 2 } },
    ], fallback: 0 },
  { id: 'kuehe', name: 'Kühe auf dem Platz!', text: 'Bauer Lüdtkes Herde hat das Gatter aufgedrückt. Berta steht im Fünfmeterraum und kaut.', minTier: 2, maxTier: 9, weight: 7,
    choices: [
      { label: 'Berta wird Maskottchen', effects: { mods: { demand: 1.2, form: 0.8 }, matches: 4 } },
      { label: 'Lüdtke einen Kasten Bier bringen', effects: { money: -0.15, mods: { form: 1.25 }, matches: 4 } },
    ], fallback: 0 },
  { id: 'trikots', name: 'Die Trikots sind rosa!', text: 'Jemand hat eine rote Socke mitgewaschen. Der Zeugwart schweigt verdächtig.', minTier: 3, maxTier: 16, weight: 7,
    choices: [
      { label: 'Rosa bleibt!', effects: { mods: { spend: 1.2, form: 0.85 }, matches: 4 } },
      { label: 'Neuen Satz bestellen', effects: { money: -0.3, mods: { form: 1.3, sponsor: 1.2 }, matches: 5 } },
    ], fallback: 0 },
  { id: 'schiri', name: 'Der Schiri steht im Stau', text: 'Noch zehn Minuten bis zum Anpfiff. Opa Heinz hat zufällig eine Trillerpfeife dabei.', minTier: 3, weight: 6, when: (c) => c.layout.cap.food > 0,
    choices: [
      { label: 'Opa pfeift!', effects: { mods: { form: 1.5, demand: 0.9 }, matches: 2 } },
      { label: 'Warten und Wurst verkaufen', effects: { mods: { spend: 1.25, entry: 0.9 }, matches: 2 } },
    ], fallback: 1 },
  { id: 'krise', name: 'Die Kurve will einen neuen Trainer', text: 'Unten in der Tabelle, drei Plakate, ein Sprechchor. Der Trainer trainiert jetzt mit Sonnenbrille.', minTier: 4, weight: 14, when: (c) => c.pos >= 7 && c.day >= 5,
    choices: [
      { label: 'Trainer wechseln', effects: { money: -0.2, mods: { form: 1.5 }, matches: 8 } },
      { label: 'Vertrauen aussprechen', effects: { mods: { form: 1.15, demand: 0.9 }, matches: 5 } },
    ], fallback: 1 },
  { id: 'spitze', name: 'Spitzenreiter, Spitzenreiter!', text: 'Ganz oben in der Tabelle. Der Bäcker verkauft schon Meisterbrötchen, ein bisschen verfrüht.', minTier: 4, weight: 12, when: (c) => c.pos === 1 && c.day >= 5,
    choices: [
      { label: 'Autokorso durch den Ort', effects: { mods: { demand: 1.3, form: 0.75 }, matches: 3 } },
      { label: 'Den Ball flach halten', effects: { mods: { form: 1.25, spend: 0.9 }, matches: 4 } },
    ], fallback: 1 },
  { id: 'nebel', name: 'Nebel in der Stehkurve', text: 'Die Kurve hat die Nebelmaschine aus der alten Dorfdisco gekauft. Man sieht: nichts.', minTier: 7, weight: 6, when: (c) => c.layout.standing > 0,
    choices: [
      { label: 'Sieht doch stark aus', effects: { mods: { demand: 1.25, sponsor: 0.7 }, matches: 3, fame: 0.5 } },
      { label: 'Maschine an die Disco zurückgeben', effects: { mods: { sponsor: 1.3, demand: 0.95 }, matches: 3 } },
    ], fallback: 1 },
  // ---- professional football
  { id: 'namensrecht', name: 'Namensrechte zu verkaufen?', text: 'Eine Matratzenfirma bietet viel Geld. Das Stadion hieße dann „Federkern-Park“.', minTier: 11, weight: 6,
    choices: [
      { label: 'Unterschreiben und gut schlafen', effects: { money: 2, mods: { demand: 0.85 }, matches: 6 } },
      { label: 'Der Name bleibt', effects: { mods: { demand: 1.1 }, matches: 5, fame: 2 } },
    ], fallback: 1 },
  { id: 'investor', name: 'Investor mit Sonnenbrille', text: 'Er möchte „nur ein bisschen mitreden“. Sein Berater misst schon die Ehrenloge aus.', minTier: 14, weight: 6,
    choices: [
      { label: 'Geld nehmen, Kaffee anbieten', effects: { money: 2.5, mods: { demand: 0.8 }, matches: 7 } },
      { label: '50 plus Opa', effects: { mods: { demand: 1.15, sponsor: 0.8 }, matches: 6, fame: 1 } },
    ], fallback: 1 },
  { id: 'rasen', name: 'Der Rasen hat Heimweh', text: 'Der neue Rollrasen aus Holland wächst nur bei Schlagermusik. Der Platzwart hat es getestet.', minTier: 15, weight: 6,
    choices: [
      { label: 'Kunstlicht und gut zureden', effects: { money: -0.4, mods: { form: 1.35, demand: 1.1 }, matches: 6 } },
      { label: 'Schlager in Dauerschleife', effects: { mods: { form: 1.25, spend: 0.88 }, matches: 5 } },
    ], fallback: 1 },
  { id: 'alteelf', name: 'Opas alte Elf will es noch mal wissen', text: 'Elf Herren, zusammen 834 Jahre alt, wünschen sich ein Vorspiel. Mit Halbzeitschläfchen.', minTier: 16, weight: 6,
    choices: [
      { label: 'Ehrenrunde im Golfwagen', effects: { money: -0.4, mods: { demand: 1.15, spend: 1.15 }, matches: 4, fame: 1 } },
      { label: 'Volle 90 Minuten', effects: { mods: { demand: 1.2, form: 0.8 }, matches: 3, fame: 1 } },
    ], fallback: 1 },
  // ---- late game
  { id: 'drohnen', name: 'Die Drohnen haben sich vertan', text: 'Statt des Vereinswappens schwebt eine riesige Bratwurst am Himmel. Sie blinkt.', minTier: 18, weight: 8, when: (c) => c.layout.built.drohnenpad,
    choices: [
      { label: 'Neue Software aufspielen', effects: { money: -0.5, mods: { sponsor: 1.8 }, matches: 5, fame: 1 } },
      { label: 'War genau so geplant', effects: { mods: { spend: 1.3, sponsor: 0.7 }, matches: 3 } },
    ], fallback: 1 },
  { id: 'minibar', name: 'Minibar-Skandal im Hotel-Turm', text: 'Die Gästemannschaft hat alle Erdnüsse gegessen. Und sie trägt noch die Bademäntel.', minTier: 19, weight: 8, when: (c) => c.layout.built.hotel,
    choices: [
      { label: 'Rechnung schicken', effects: { money: 0.8, mods: { demand: 0.85 }, matches: 3 } },
      { label: 'Nachschlag aufs Haus', effects: { money: -0.15, mods: { form: 1.6 }, matches: 3, fame: 1 } },
    ], fallback: 0 },
  { id: 'staatsbesuch', name: 'Staatsbesuch in Reihe 1', text: 'Zwei Könige, eine Präsidentin, 40 Leibwächter. Alle wollen neben Opa Heinz sitzen.', minTier: 20, weight: 6,
    choices: [
      { label: 'Roter Teppich', effects: { money: -0.7, mods: { sponsor: 2 }, matches: 5, fame: 3 } },
      { label: 'Anstellen wie alle anderen', effects: { mods: { demand: 1.25, entry: 0.8 }, matches: 3 } },
    ], fallback: 1 },
  { id: 'landregen', name: 'Es regnet in der Wetterkuppel', text: 'Jemand hat auf den Knopf „Landregen“ gedrückt. Es ist sehr realistisch.', minTier: 22, weight: 8, when: (c) => c.layout.built.wetterkuppel,
    choices: [
      { label: 'Techniker mit Handbuch wecken', effects: { money: -0.4, mods: { demand: 1.2, spend: 1.1 }, matches: 4 } },
      { label: 'Als Naturerlebnis verkaufen', effects: { mods: { tickets: 1.15, spend: 0.85 }, matches: 3 } },
    ], fallback: 1 },
  { id: 'denkmal', name: 'Opas Klappstuhl unter Denkmalschutz', text: 'Das Amt hat ihn vermessen: ein Sitzplatz, historisch wertvoll, leicht wackelig.', minTier: 23, weight: 7, when: (c) => c.layout.built.klappstuhl || c.layout.built.goldstuhl,
    choices: [
      { label: 'Glasvitrine mit Beleuchtung', effects: { money: -0.6, mods: { demand: 1.15, spend: 1.15 }, matches: 5, fame: 3 } },
      { label: 'Opa bleibt sitzen', effects: { mods: { demand: 1.15, sponsor: 0.85 }, matches: 4 } },
    ], fallback: 1 },
  { id: 'rathaus', name: 'Die Fan-Stadt wählt', text: 'Zwei Kandidaten fürs Rathaus: Opa Heinz und der Bratwurstverband. Beide versprechen Freibier.', minTier: 26, weight: 7,
    choices: [
      { label: 'Opa ins Rathaus', effects: { mods: { demand: 1.2, sponsor: 0.8 }, matches: 5, fame: 1 } },
      { label: 'Der Wurstverband soll es machen', effects: { mods: { spend: 1.3, demand: 0.92 }, matches: 5 } },
    ], fallback: 0 },
  { id: 'kapsel', name: 'Kapsel falsch abgebogen', text: 'Der Hyperloop hat die Gästefans nach Kopenhagen gebracht. Sie schicken Fotos von der Meerjungfrau.', minTier: 27, weight: 8, when: (c) => c.layout.built.hyperloop,
    choices: [
      { label: 'Rückfahrt mit Lunchpaket spendieren', effects: { money: -0.5, mods: { demand: 1.25 }, matches: 4, fame: 2 } },
      { label: 'Pünktlich ohne sie anpfeifen', effects: { mods: { form: 1.5, demand: 0.85 }, matches: 2 } },
    ], fallback: 1 },
  { id: 'ufo', name: 'Unbekanntes Flugobjekt parkt falsch', text: 'Drei grüne Gäste fragen nach dem Familienblock. Sie zahlen in Kieselsteinen.', minTier: 28, weight: 7,
    choices: [
      { label: 'Kieselsteine sind auch Geld', effects: { mods: { demand: 1.25, tickets: 0.92 }, matches: 4, fame: 3 } },
      { label: 'Parkgebühr für Raumschiffe', effects: { money: 1, mods: { demand: 0.88 }, matches: 3 } },
    ], fallback: 0 },
  { id: 'orbit', name: 'Der Spielball ist im Orbit', text: 'Der Anstoß war etwas zu kräftig. In 90 Minuten kommt der Ball wieder vorbei.', minTier: 31, weight: 8, when: (c) => c.layout.built.raketenrampe,
    choices: [
      { label: 'Live aus dem All übertragen', effects: { money: -0.8, mods: { sponsor: 2.2 }, matches: 5, fame: 2 } },
      { label: 'Ersatzball und Fernglas-Verleih', effects: { mods: { spend: 1.3, form: 0.85 }, matches: 3 } },
    ], fallback: 1 },
];

// ---- hints written from the effects, so they can't promise anything else ----
const NAMES = { demand: 'Nachfrage', tickets: 'Ticketpreis', spend: 'Ausgaben', sponsor: 'Sponsoren', entry: 'Einlass', form: 'Torchancen' };
const signed = (n) => (n < 0 ? '−' : '+') + String(Math.abs(n)).replace('.', ',');
export function hintOf({ money, mods = {}, matches = 1, fame }) {
  const list = Object.entries(mods).map(([k, v]) => `${NAMES[k]} ${signed(Math.round((v - 1) * 100))} %`).join(', ');
  return [money && `${signed(money)} ${Math.abs(money) === 1 ? 'Spieltag' : 'Spieltage'} Einnahmen`, list && `${list} für ${matches} ${matches === 1 ? 'Spieltag' : 'Spieltage'}`,
    fame && `Ruf ${'+'.repeat(Math.min(3, Math.ceil(fame)))}`].filter(Boolean).join(' · ') || 'nichts passiert';
}
for (const e of EVENTS) for (const c of e.choices) c.hint ??= hintOf(c.effects);
export const EVENTS_BY_ID = Object.fromEntries(EVENTS.map((e) => [e.id, e]));
