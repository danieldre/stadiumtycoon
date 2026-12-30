// Stadion-Tycoon – "Laden" skill tree (pure data, owned by LOGIC).
// 7 columns × 6–9 rows (Tribünen-Ausbau: 9). Nodes can have several levels (max, cost × costGrowth^level).
// effect: {stat, op:'mul'|'add', value} applied once per level. op 'unlock' unlocks pieces.
// preview: which derived number the shop panel shows ("Einnahmen/Spieltag 1.234 € → 1.358 €").
// Everything can be refunded at 100 % ("Alles erstatten").

export const SHOP_COLS = [
  { id: 'bauen', name: 'Bauen', color: 'sky' },
  { id: 'tribuenen', name: 'Tribünen', color: 'mint' },
  { id: 'ausbau', name: 'Tribünen-Ausbau', color: 'mint' },
  { id: 'komfort', name: 'Komfort', color: 'rose' },
  { id: 'gastro', name: 'Gastro', color: 'peach' },
  { id: 'personal', name: 'Personal', color: 'lilac' },
  { id: 'einnahmen', name: 'Einnahmen', color: 'gold' },
];

// Row cost anchors in €; a node's cost = ROW[row] × k.
const ROW = [40, 500, 6000, 80000, 1.2e6, 2e7, 3e8, 4e9, 5e10];

const N = (col, row, id, name, desc, effect, o = {}) => ({
  id, col, row, name, desc, effect, requires: o.req ?? [], max: o.max ?? 1,
  cost: Math.round(ROW[row] * (o.k ?? 1)), costGrowth: o.g ?? 2.5, preview: o.preview, icon: o.icon || id,
});

export const SHOP = [
  // ---- Bauen
  N('bauen', 0, 'b_schubkarre', 'Schubkarre', 'Alles bauen wird 5 % billiger.', { stat: 'buildCost', op: 'mul', value: 0.95 }, { max: 3, preview: 'buildCost' }),
  N('bauen', 1, 'b_abriss', 'Abrissbirne mit Herz', 'Abriss erstattet 10 % mehr.', { stat: 'refund', op: 'add', value: 0.1 }, { req: ['b_schubkarre'], max: 3, preview: 'refund' }),
  N('bauen', 2, 'b_bautrupp', 'Bautrupp', 'Große Bauten sind 30 % schneller fertig.', { stat: 'buildSpeed', op: 'mul', value: 1.3 }, { req: ['b_abriss'], max: 3, preview: 'buildSpeed' }),
  N('bauen', 3, 'b_makler', 'Grundstücksmakler', 'Land wird 12 % billiger.', { stat: 'landCost', op: 'mul', value: 0.88 }, { req: ['b_bautrupp'], max: 3, preview: 'landCost' }),
  N('bauen', 4, 'b_fertigteil', 'Fertigteil-Werk', 'Alles bauen wird 8 % billiger.', { stat: 'buildCost', op: 'mul', value: 0.92 }, { req: ['b_makler'], max: 3, preview: 'buildCost' }),
  N('bauen', 5, 'b_kran', 'Kran-Armada', 'Bauzeit halbiert. Krane überall.', { stat: 'buildSpeed', op: 'mul', value: 2 }, { req: ['b_fertigteil'], max: 1, preview: 'buildSpeed' }),
  N('bauen', 6, 'b_bauloewe', 'Baulöwe', 'Land wird 25 % billiger.', { stat: 'landCost', op: 'mul', value: 0.75 }, { req: ['b_kran'], max: 2, preview: 'landCost' }),

  // ---- Tribünen
  N('tribuenen', 0, 't_kissen', 'Sitzkissen', '+0,05 Sitzkomfort für alle Plätze.', { stat: 'seatComfort', op: 'add', value: 0.05 }, { max: 3, preview: 'mood' }),
  N('tribuenen', 1, 't_reihen', 'Engere Reihen', 'Tribünen fassen 5 % mehr Fans.', { stat: 'seatMult', op: 'mul', value: 1.05 }, { req: ['t_kissen'], max: 3, preview: 'seats' }),
  N('tribuenen', 2, 't_familie', 'Familienblock', 'Schaltet den Familienblock frei (36 Plätze, Deko-Bonus).', { op: 'unlock', ids: ['familienblock'] }, { req: ['t_reihen'], k: 0.6 }),
  N('tribuenen', 3, 't_steil', 'Steile Ränge', 'Tribünen fassen 8 % mehr Fans.', { stat: 'seatMult', op: 'mul', value: 1.08 }, { req: ['t_familie'], max: 2, preview: 'seats' }),
  N('tribuenen', 4, 't_klapp', 'Klappsitze 2.0', 'Sitzplätze und Tribünen kosten 10 % weniger.', { stat: 'seatCost', op: 'mul', value: 0.9 }, { req: ['t_steil'], max: 3, preview: 'seatCost' }),
  N('tribuenen', 5, 't_mailand', 'Architekt aus Mailand', 'Tribünen fassen 10 % mehr Fans.', { stat: 'seatMult', op: 'mul', value: 1.1 }, { req: ['t_klapp'], max: 2, preview: 'seats' }),

  // ---- Tribünen-Ausbau (24 Dec): the stadium grows with its stands. Ausbauen (U) rebuilds a stand in place one family
  // up; these nodes add seats to the stands you HAVE. 'aufstock' is physical (two more rows on the back of every topmost
  // straight stand without a roof – the 3D art draws them); the others are denser rows / statics (stand info shows them).
  N('ausbau', 0, 'a_umbau', 'Umbau-Profis', 'Ausbauen erstattet 10 % mehr für die alte Tribüne.', { stat: 'upRefund', op: 'add', value: 0.1, text: 'Erstattung beim Ausbauen +10 %' }, { max: 2, preview: 'upRefund', k: 12, icon: '🔁' }),
  N('ausbau', 1, 'a_leicht', 'Leichtbau-Statik', 'Holz- und Stahlrohrtribünen (und Holz-Ecken) fassen 15 % mehr.', { stat: 'famLight', op: 'mul', value: 1.15, text: '+15 % Plätze auf Holz & Stahlrohr' }, { req: ['a_umbau'], max: 2, preview: 'seats', k: 4, icon: '🪵' }),
  N('ausbau', 2, 'a_steh', 'Stehplatz-Umbau', 'Stehplätze bekommen Wellenbrecher und schmalere Stufen: 10 % mehr Fans.', { stat: 'standingMult', op: 'mul', value: 1.1, text: '+10 % Stehplätze' }, { req: ['a_leicht'], max: 3, preview: 'seats', k: 2, g: 3, icon: '🙌' }),
  N('ausbau', 3, 'a_aufstock', 'Aufstockung', 'Jede oberste gerade Tribüne ohne Dach bekommt hinten zwei Reihen obendrauf: +8 % Plätze. Sieht man!', { stat: 'aufstock', op: 'add', value: 0.08, text: '+8 % Plätze auf offenen Tribünen (2 Reihen mehr)' }, { req: ['a_steh'], max: 2, preview: 'seats', g: 6, icon: '⬆️' }),
  N('ausbau', 4, 'a_beton', 'Beton-Statik', 'Betonblöcke, Haupttribünen, Eckblöcke und die Beton-Oberränge fassen 10 % mehr.', { stat: 'famConcrete', op: 'mul', value: 1.1, text: '+10 % Plätze auf Beton-Tribünen' }, { req: ['a_aufstock'], max: 2, preview: 'seats', k: 1, g: 4, icon: '🧱' }),
  N('ausbau', 5, 'a_mega', 'Mega-Statik', 'Steilwand, Monster-Blöcke, Die Wand und die Mega-/Ultra-Oberränge fassen 8 % mehr.', { stat: 'famModern', op: 'mul', value: 1.08, text: '+8 % Plätze auf Mega-Tribünen' }, { req: ['a_beton'], max: 2, preview: 'seats', k: 1, g: 5, icon: '🏟️' }),
  N('ausbau', 6, 'a_aufstock2', 'Aufstockung XXL', 'Noch zwei Reihen auf jede oberste gerade Tribüne ohne Dach: weitere +8 %.', { stat: 'aufstock', op: 'add', value: 0.08, text: '+8 % Plätze auf offenen Tribünen (2 Reihen mehr)' }, { req: ['a_mega'], max: 1, preview: 'seats', k: 1.5, icon: '⏫' }),
  N('ausbau', 7, 'a_wolken', 'Wolken-Statik', 'Wolkenrang und Stratosphären-Rang fassen 10 % mehr.', { stat: 'famRing', op: 'mul', value: 1.1, text: '+10 % Plätze auf Wolken- & Stratosphären-Rang' }, { req: ['a_aufstock2'], max: 2, preview: 'seats', k: 1, g: 4, icon: '☁️' }),
  N('ausbau', 8, 'a_zukunft', 'Stadion der Zukunft', 'Leichtere Sitze, schmalere Gänge: alle Tribünen fassen 4 % mehr.', { stat: 'standAll', op: 'mul', value: 1.04, text: '+4 % Plätze auf allen Tribünen' }, { req: ['a_wolken'], max: 3, preview: 'seats', k: 1, g: 4, icon: '🚀' }),

  // ---- Komfort
  N('komfort', 0, 'k_zwerge', 'Gartenzwerg-Charme', 'Deko wirkt 50 % stärker.', { stat: 'decorMult', op: 'mul', value: 1.5 }, { max: 2, preview: 'mood' }),
  N('komfort', 1, 'k_duft', 'Duftbäume im Dixi', 'Klos schaffen 25 % mehr Fans.', { stat: 'toiletCap', op: 'mul', value: 1.25 }, { req: ['k_zwerge'], max: 3, preview: 'mood' }),
  N('komfort', 2, 'k_barrierefrei', 'Barrierefrei', 'Schaltet Rollstuhlplätze frei. +3 % Stimmung.', { stat: 'mood', op: 'add', value: 0.03, unlock: ['rollstuhlplaetze'] }, { req: ['k_duft'], preview: 'mood', k: 0.5 }),
  N('komfort', 3, 'k_ponchos', 'Gratis-Regenponchos', 'Regen stört 50 % weniger.', { stat: 'rainResist', op: 'add', value: 0.5 }, { req: ['k_barrierefrei'], max: 2, preview: 'rain' }),
  N('komfort', 4, 'k_betreuung', 'Fan-Betreuung', '+5 % Stimmung.', { stat: 'mood', op: 'add', value: 0.05 }, { req: ['k_ponchos'], max: 3, preview: 'mood' }),
  N('komfort', 5, 'k_heizung', 'Sitzheizung', 'Überdachte Plätze +0,1 Komfort.', { stat: 'roofComfort', op: 'add', value: 0.1 }, { req: ['k_betreuung'], max: 2, preview: 'mood' }),

  // ---- Gastro
  N('gastro', 0, 'g_senf', 'Extra-Senf', 'Fans geben 10 % mehr an den Ständen aus.', { stat: 'spend', op: 'mul', value: 1.1 }, { max: 3, preview: 'income' }),
  N('gastro', 1, 'g_zange', 'Zweite Grillzange', 'Stände bedienen 20 % mehr Fans.', { stat: 'serviceCap', op: 'mul', value: 1.2 }, { req: ['g_senf'], max: 3, preview: 'income' }),
  N('gastro', 2, 'g_pfand', 'Pfandbecher', 'Fans geben 10 % mehr aus.', { stat: 'spend', op: 'mul', value: 1.1 }, { req: ['g_zange'], max: 2, preview: 'income' }),
  N('gastro', 3, 'g_oma', 'Omas Bratwurst-Rezept', 'Essen bringt 15 % mehr ein.', { stat: 'foodPrice', op: 'mul', value: 1.15 }, { req: ['g_pfand'], max: 3, preview: 'income' }),
  N('gastro', 4, 'g_app', 'Bestell-App', 'Stände bedienen 30 % mehr Fans.', { stat: 'serviceCap', op: 'mul', value: 1.3 }, { req: ['g_oma'], max: 2, preview: 'income' }),
  N('gastro', 5, 'g_sternekoch', 'Sternekoch', 'Fans geben 25 % mehr aus.', { stat: 'spend', op: 'mul', value: 1.25 }, { req: ['g_app'], max: 2, preview: 'income' }),

  // ---- Personal
  N('personal', 0, 'p_westen', 'Ordner-Westen', 'Personal arbeitet 25 % effektiver.', { stat: 'staffEff', op: 'mul', value: 1.25 }, { max: 2, preview: 'entry' }),
  N('personal', 1, 'p_drehkreuz', 'Geölte Drehkreuze', 'Eingänge lassen 20 % mehr Fans durch.', { stat: 'entryCap', op: 'mul', value: 1.2 }, { req: ['p_westen'], max: 3, preview: 'entry' }),
  N('personal', 2, 'p_tarif', 'Tarifvertrag', 'Löhne 15 % günstiger. Alle zufrieden.', { stat: 'wages', op: 'mul', value: 0.85 }, { req: ['p_drehkreuz'], max: 2, preview: 'costs' }),
  N('personal', 3, 'p_shuttle', 'Shuttlebusse', 'Anreise +20 % Fans.', { stat: 'transportCap', op: 'mul', value: 1.2 }, { req: ['p_tarif'], max: 3, preview: 'transport' }),
  N('personal', 4, 'p_wartung', 'Wartungsplan', 'Unterhalt 10 % günstiger.', { stat: 'upkeep', op: 'mul', value: 0.9 }, { req: ['p_shuttle'], max: 3, preview: 'costs' }),
  N('personal', 5, 'p_scan', 'Gesichtsscan-Einlass', 'Eingänge lassen 40 % mehr Fans durch.', { stat: 'entryCap', op: 'mul', value: 1.4 }, { req: ['p_wartung'], max: 2, preview: 'entry' }),

  // ---- Einnahmen
  N('einnahmen', 0, 'e_dauerkarte', 'Dauerkarten', 'Fans zahlen 8 % mehr fürs Ticket.', { stat: 'ticketRef', op: 'mul', value: 1.08 }, { max: 3, preview: 'income' }),
  N('einnahmen', 1, 'e_sparschwein', 'Sparschwein', 'Offline-Zeit +1 Std.', { stat: 'offlineCap', op: 'add', value: 3600 }, { req: ['e_dauerkarte'], max: 5, preview: 'offline', g: 2 }),
  N('einnahmen', 2, 'e_trikot', 'Trikotsponsor', 'Sponsoren zahlen 25 % mehr.', { stat: 'sponsor', op: 'mul', value: 1.25 }, { req: ['e_sparschwein'], max: 3, preview: 'income' }),
  N('einnahmen', 3, 'e_nachtschicht', 'Nachtschicht', 'Offline-Ertrag +10 %.', { stat: 'offlineEff', op: 'add', value: 0.1 }, { req: ['e_trikot'], max: 3, preview: 'offline' }),
  N('einnahmen', 4, 'e_tv', 'TV-Vertrag', 'Ruf wächst 30 % schneller.', { stat: 'fameGain', op: 'mul', value: 1.3 }, { req: ['e_nachtschicht'], max: 2, preview: 'income' }),
  N('einnahmen', 5, 'e_weltmarke', 'Weltmarke', 'Alle Einnahmen +10 %.', { stat: 'income', op: 'mul', value: 1.1 }, { req: ['e_tv'], max: 3, preview: 'income' }),

  // ---- cross links (dashed lines in the tree)
  N('gastro', 6, 'g_vip', 'VIP-Catering', 'Logen und Business-Seats bringen 25 % mehr.', { stat: 'vip', op: 'mul', value: 1.25 }, { req: ['g_sternekoch', 't_mailand'], max: 2, preview: 'income' }),
  N('personal', 6, 'p_ki', 'KI-Stadionsteuerung', 'Unterhalt 15 % günstiger und Einlass +20 %.', { stat: 'upkeep', op: 'mul', value: 0.85, also: { stat: 'entryCap', op: 'mul', value: 1.2 } }, { req: ['p_scan', 'b_kran'], max: 1, preview: 'costs' }),
];

export const SHOP_BY_ID = Object.fromEntries(SHOP.map((n) => [n.id, n]));

export const MOD_DEFAULTS = {
  buildCost: 1, seatCost: 1, refund: 0, buildSpeed: 1, landCost: 1,
  seatMult: 1, seatComfort: 0, decorMult: 1, toiletCap: 1, mood: 0, rainResist: 0, roofComfort: 0,
  spend: 1, serviceCap: 1, foodPrice: 1, staffEff: 1, entryCap: 1, wages: 1, transportCap: 1, upkeep: 1,
  ticketRef: 1, offlineCap: 0, sponsor: 1, offlineEff: 0, fameGain: 1, income: 1, vip: 1,
  upRefund: 0, famLight: 1, famConcrete: 1, famModern: 1, famRing: 1, standingMult: 1, aufstock: 0, standAll: 1,
};

export const PREVIEW_LABEL = {
  income: 'Einnahmen pro Spieltag', buildCost: 'Baukosten', seatCost: 'Kosten für Sitzplätze', refund: 'Abriss-Erstattung',
  buildSpeed: 'Baugeschwindigkeit', landCost: 'Landpreis', seats: 'Erreichbare Plätze', mood: 'Stimmung',
  rain: 'Regenschutz', entry: 'Einlass pro Spieltag', transport: 'Anreise pro Spieltag', costs: 'Kosten pro Spieltag',
  offline: 'Offline-Ertrag', upRefund: 'Erstattung beim Ausbauen',
};

export function nodeCost(node, level) { return Math.round(node.cost * Math.pow(node.costGrowth, level)); }
