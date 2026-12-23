// Get Around — build configuration
// All nine Austrian states and Bavaria (DE-BY).
export const STATES = [
  { code: 'AT-9', id: 'wien', name: 'Wien' },
  { code: 'AT-3', id: 'noe',  name: 'Niederösterreich' },
  { code: 'AT-1', id: 'bgld', name: 'Burgenland' },
  { code: 'AT-4', id: 'ooe',  name: 'Oberösterreich' },
  { code: 'AT-6', id: 'stmk', name: 'Steiermark' },
  { code: 'AT-2', id: 'ktn',  name: 'Kärnten' },
  { code: 'AT-5', id: 'sbg',  name: 'Salzburg' },
  { code: 'AT-7', id: 'tirol', name: 'Tirol' },
  { code: 'AT-8', id: 'vbg',  name: 'Vorarlberg' },
  // Bavaria: buses downloaded per Regierungsbezirk (one request for all of Bavaria would time out)
  { code: 'DE-BY', id: 'by', name: 'Bayern', busParts: [
    { id: 'by-obb', name: 'Oberbayern' }, { id: 'by-ndb', name: 'Niederbayern' }, { id: 'by-opf', name: 'Oberpfalz' },
    { id: 'by-ofr', name: 'Oberfranken' }, { id: 'by-mfr', name: 'Mittelfranken' }, { id: 'by-ufr', name: 'Unterfranken' },
    { id: 'by-swb', name: 'Schwaben' } ] },
  // Baden-Württemberg (#24, first neighbouring region): ownColours — its tram lines keep their colours from
  // OpenStreetMap (decision 13.12.2026); buses: one colour per city bus company, like Wiener Linien (14.12.2026)
  { code: 'DE-BW', id: 'bw', name: 'Baden-Württemberg', ownColours: true, busParts: [
    { id: 'bw-s', name: 'Stuttgart' }, { id: 'bw-ka', name: 'Karlsruhe' }, { id: 'bw-fr', name: 'Freiburg' }, { id: 'bw-tue', name: 'Tübingen' } ] },
  // Switzerland's cantons next to Austria and Liechtenstein (#24); code without "-" = a whole country
  { code: 'CH-SG', id: 'ch-sg', name: 'St. Gallen', ownColours: true },
  { code: 'CH-GR', id: 'ch-gr', name: 'Graubünden', ownColours: true, bbox: [46.10, 8.60, 47.10, 10.55] },   // to Tirano (Bernina line)
  { code: 'LI', id: 'li', name: 'Liechtenstein', ownColours: true },
  // Slovakia, Czechia and Hungary next to Austria (#24, 14.12.2026). Their regions go up to 18.2° E, past the main
  // box, so each has its own box. Czech kraje and Hungarian counties are not admin level 4 in OSM: anyLevel picks
  // the region by its ISO code alone
  { code: 'SK-BL', id: 'sk-bl', name: 'Bratislava', ownColours: true, bbox: [47.90, 16.80, 48.40, 17.40] },
  { code: 'SK-TA', id: 'sk-ta', name: 'Trnava', ownColours: true, bbox: [47.70, 16.80, 48.95, 18.20] },
  { code: 'CZ-64', id: 'cz-64', name: 'Jihomoravský kraj', ownColours: true, anyLevel: true, bbox: [48.55, 15.50, 49.65, 17.70] },
  { code: 'CZ-31', id: 'cz-31', name: 'Jihočeský kraj', ownColours: true, anyLevel: true, bbox: [48.55, 13.50, 49.65, 15.65] },
  { code: 'HU-GS', id: 'hu-gs', name: 'Győr-Moson-Sopron', ownColours: true, anyLevel: true, bbox: [47.25, 16.55, 48.00, 17.95] },
  { code: 'HU-VA', id: 'hu-va', name: 'Vas', ownColours: true, anyLevel: true, bbox: [46.75, 16.10, 47.45, 17.30] },
  // Italy and Slovenia next to Austria (#24, 16.12.2026) — the last neighbours on Austria's southern border.
  // South Tyrol and Belluno are provinces (admin level 6), Friuli-Venezia Giulia a region: anyLevel picks each by its
  // ISO code. Slovenia's ISO 3166-2 codes are its municipalities, so the whole country (code without "-") is taken
  { code: 'IT-BZ', id: 'it-bz', name: 'Südtirol', ownColours: true, anyLevel: true, bbox: [46.20, 10.35, 47.10, 12.50] },
  { code: 'IT-BL', id: 'it-bl', name: 'Belluno', ownColours: true, anyLevel: true, bbox: [45.80, 11.60, 46.70, 12.90] },
  { code: 'IT-36', id: 'it-fvg', name: 'Friuli-Venezia Giulia', ownColours: true, anyLevel: true, bbox: [45.55, 12.30, 46.70, 13.95] },
  { code: 'SI', id: 'si', name: 'Slovenija', ownColours: true, bbox: [45.40, 13.35, 46.90, 16.65] },
  // #30 Expansion 2, first batch (18.12.2026): Trentino, north-western Croatia, western Hungary, western Slovakia
  { code: 'IT-TN', id: 'it-tn', name: 'Trentino', ownColours: true, anyLevel: true, bbox: [45.67, 10.45, 46.54, 11.97] },
  { code: 'HR-21', id: 'hr-21', name: 'Grad Zagreb', ownColours: true, anyLevel: true, bbox: [45.60, 15.75, 45.97, 16.25] },
  { code: 'HR-01', id: 'hr-01', name: 'Zagrebačka županija', ownColours: true, anyLevel: true, bbox: [45.40, 15.45, 46.15, 16.65] },
  { code: 'HR-02', id: 'hr-02', name: 'Krapinsko-zagorska', ownColours: true, anyLevel: true, bbox: [45.90, 15.55, 46.30, 16.20] },
  { code: 'HR-05', id: 'hr-05', name: 'Varaždinska', ownColours: true, anyLevel: true, bbox: [46.05, 15.90, 46.45, 16.75] },
  { code: 'HR-20', id: 'hr-20', name: 'Međimurska', ownColours: true, anyLevel: true, bbox: [46.25, 16.20, 46.56, 16.65] },
  { code: 'HU-ZA', id: 'hu-za', name: 'Zala', ownColours: true, anyLevel: true, bbox: [46.40, 16.35, 47.15, 17.45] },
  { code: 'HU-VE', id: 'hu-ve', name: 'Veszprém', ownColours: true, anyLevel: true, bbox: [46.80, 17.15, 47.50, 18.25] },
  { code: 'HU-KE', id: 'hu-ke', name: 'Komárom-Esztergom', ownColours: true, anyLevel: true, bbox: [47.40, 17.75, 47.85, 18.85] },
  { code: 'SK-NI', id: 'sk-ni', name: 'Nitra', ownColours: true, bbox: [47.72, 17.70, 48.70, 18.90] },
  { code: 'SK-TC', id: 'sk-tc', name: 'Trenčín', ownColours: true, bbox: [48.55, 17.50, 49.35, 18.95] },
  // #30 Expansion 2, second batch (20.12.2026): north-eastern Switzerland with Zürich; Vysočina, Zlín, Plzeň; Istria,
  // Primorje-Gorski Kotar (Rijeka) and Karlovac
  { code: 'CH-TG', id: 'ch-tg', name: 'Thurgau', ownColours: true },
  { code: 'CH-SH', id: 'ch-sh', name: 'Schaffhausen', ownColours: true },
  { code: 'CH-ZH', id: 'ch-zh', name: 'Zürich', ownColours: true },
  { code: 'CH-AR', id: 'ch-ar', name: 'Appenzell Ausserrhoden', ownColours: true },
  { code: 'CH-AI', id: 'ch-ai', name: 'Appenzell Innerrhoden', ownColours: true },
  { code: 'CH-GL', id: 'ch-gl', name: 'Glarus', ownColours: true },
  { code: 'CH-SZ', id: 'ch-sz', name: 'Schwyz', ownColours: true },
  { code: 'CH-UR', id: 'ch-ur', name: 'Uri', ownColours: true },
  { code: 'CZ-63', id: 'cz-63', name: 'Kraj Vysočina', ownColours: true, anyLevel: true, bbox: [48.85, 14.85, 49.95, 16.50] },
  { code: 'CZ-72', id: 'cz-72', name: 'Zlínský kraj', ownColours: true, anyLevel: true, bbox: [48.80, 17.05, 49.60, 18.50] },
  { code: 'CZ-32', id: 'cz-32', name: 'Plzeňský kraj', ownColours: true, anyLevel: true, bbox: [48.90, 12.35, 50.10, 13.90] },
  { code: 'HR-18', id: 'hr-18', name: 'Istarska', ownColours: true, anyLevel: true, bbox: [44.70, 13.40, 45.55, 14.30] },
  { code: 'HR-08', id: 'hr-08', name: 'Primorsko-goranska', ownColours: true, anyLevel: true, bbox: [44.35, 14.10, 45.70, 15.20] },
  { code: 'HR-04', id: 'hr-04', name: 'Karlovačka', ownColours: true, anyLevel: true, bbox: [44.90, 15.00, 45.75, 16.00] },
  // #30 Expansion 2, third batch (23.12.2026): the rest of its Swiss and Czech regions — both Basels, Aargau, Ticino;
  // Prague with Central Bohemia, Karlovy Vary, Pardubice, Olomouc. Own boxes where a region reaches past the main one
  // (Basel's trams into Alsace, Ticino to the south, Central Bohemia to the north, Olomouc to the east)
  { code: 'CH-BS', id: 'ch-bs', name: 'Basel-Stadt', ownColours: true, bbox: [47.35, 7.25, 47.80, 8.00] },
  { code: 'CH-BL', id: 'ch-bl', name: 'Basel-Landschaft', ownColours: true, bbox: [47.30, 7.25, 47.70, 8.05] },
  { code: 'CH-AG', id: 'ch-ag', name: 'Aargau', ownColours: true },
  { code: 'CH-TI', id: 'ch-ti', name: 'Ticino', ownColours: true, bbox: [45.75, 8.35, 46.70, 9.25] },
  { code: 'CZ-10', id: 'cz-10', name: 'Praha', ownColours: true, anyLevel: true, bbox: [49.90, 14.15, 50.25, 14.80] },
  { code: 'CZ-20', id: 'cz-20', name: 'Středočeský kraj', ownColours: true, anyLevel: true, bbox: [49.45, 13.30, 50.70, 15.65] },
  { code: 'CZ-41', id: 'cz-41', name: 'Karlovarský kraj', ownColours: true, anyLevel: true, bbox: [49.85, 12.00, 50.50, 13.40] },
  { code: 'CZ-53', id: 'cz-53', name: 'Pardubický kraj', ownColours: true, anyLevel: true, bbox: [49.50, 15.25, 50.25, 16.95] },
  { code: 'CZ-71', id: 'cz-71', name: 'Olomoucký kraj', ownColours: true, anyLevel: true, bbox: [49.20, 16.60, 50.50, 18.00] },
  // #30 Expansion 2, fourth batch (23.12.2026): Hessen (buses per Regierungsbezirk), Thüringen, and Alsace (its two
  // départements; the rest of Grand Est later). All reach past the main box
  { code: 'DE-HE', id: 'he', name: 'Hessen', ownColours: true, bbox: [49.35, 7.70, 51.70, 10.30], busParts: [
    { id: 'he-da', name: 'Darmstadt' }, { id: 'he-gi', name: 'Gießen' }, { id: 'he-ks', name: 'Kassel' } ] },
  { code: 'DE-TH', id: 'th', name: 'Thüringen', ownColours: true, bbox: [50.15, 9.80, 51.70, 12.70] },
  { code: 'FR-67', id: 'fr-67', name: 'Bas-Rhin', ownColours: true, anyLevel: true, bbox: [48.05, 6.85, 49.10, 8.30] },
  { code: 'FR-68', id: 'fr-68', name: 'Haut-Rhin', ownColours: true, anyLevel: true, bbox: [47.35, 6.80, 48.35, 7.70] },
  // #30 Expansion 2, fifth batch (23.12.2026): Sachsen (no Regierungsbezirke any more, so its buses are downloaded in
  // three groups of Kreise) and the rest of Veneto, one download per province like Belluno
  { code: 'DE-SN', id: 'sn', name: 'Sachsen', ownColours: true, bbox: [50.10, 11.80, 51.75, 15.10], busParts: [
    { id: 'sn-c', name: 'Chemnitz', kreise: 'Chemnitz|Erzgebirgskreis|Mittelsachsen|Vogtlandkreis|Zwickau' },
    { id: 'sn-dd', name: 'Dresden', kreise: 'Dresden|Bautzen|Görlitz|Meißen|Sächsische Schweiz-Osterzgebirge' },
    { id: 'sn-l', name: 'Leipzig', kreise: 'Leipzig|Nordsachsen' } ] },
  { code: 'IT-VE', id: 'it-ve', name: 'Venezia', ownColours: true, anyLevel: true, bbox: [44.95, 11.95, 45.95, 13.15] },
  { code: 'IT-TV', id: 'it-tv', name: 'Treviso', ownColours: true, anyLevel: true, bbox: [45.50, 11.80, 46.15, 12.75] },
  { code: 'IT-VI', id: 'it-vi', name: 'Vicenza', ownColours: true, anyLevel: true, bbox: [45.20, 11.10, 46.05, 11.95] },
  { code: 'IT-VR', id: 'it-vr', name: 'Verona', ownColours: true, anyLevel: true, bbox: [45.00, 10.55, 45.85, 11.55] },
  { code: 'IT-PD', id: 'it-pd', name: 'Padova', ownColours: true, anyLevel: true, bbox: [45.05, 11.35, 45.75, 12.25] },
  { code: 'IT-RO', id: 'it-ro', name: 'Rovigo', ownColours: true, anyLevel: true, bbox: [44.75, 11.15, 45.25, 12.60] },
  // #30 Expansion 2, sixth and last batch (23.12.2026): Rheinland-Pfalz (buses in four groups of Kreise), Lombardia
  // (buses per province) and the rest of Grand Est (buses per département)
  { code: 'DE-RP', id: 'rp', name: 'Rheinland-Pfalz', ownColours: true, bbox: [48.90, 6.05, 51.00, 8.55], busParts: [
    { id: 'rp-ko', name: 'Koblenz', kreise: 'Koblenz|Mayen-Koblenz|Ahrweiler|Neuwied|Altenkirchen.*|Westerwaldkreis|Rhein-Lahn-Kreis|Rhein-Hunsrück-Kreis|Cochem-Zell|Birkenfeld|Bad Kreuznach' },
    { id: 'rp-tr', name: 'Trier', kreise: 'Trier|Trier-Saarburg|Bernkastel-Wittlich|Eifelkreis Bitburg-Prüm|Vulkaneifel(kreis)?' },
    { id: 'rp-mz', name: 'Rheinhessen und Vorderpfalz', kreise: 'Mainz|Mainz-Bingen|Alzey-Worms|Worms|Ludwigshafen am Rhein|Rhein-Pfalz-Kreis|Frankenthal.*|Speyer|Neustadt an der Weinstraße|Landau in der Pfalz|Bad Dürkheim|Germersheim|Südliche Weinstraße' },
    { id: 'rp-wp', name: 'Westpfalz', kreise: 'Kaiserslautern|Pirmasens|Zweibrücken|Südwestpfalz|Kusel|Donnersbergkreis' } ] },
  { code: 'IT-25', id: 'it-lom', name: 'Lombardia', ownColours: true, bbox: [44.65, 8.45, 46.70, 11.45], busParts: [
    { id: 'it-bg', name: 'Bergamo', code: 'IT-BG' }, { id: 'it-bs', name: 'Brescia', code: 'IT-BS' }, { id: 'it-co', name: 'Como', code: 'IT-CO' }, { id: 'it-cr', name: 'Cremona', code: 'IT-CR' }, { id: 'it-lc', name: 'Lecco', code: 'IT-LC' }, { id: 'it-lo', name: 'Lodi', code: 'IT-LO' }, { id: 'it-mn', name: 'Mantova', code: 'IT-MN' }, { id: 'it-mi', name: 'Milano', code: 'IT-MI' }, { id: 'it-mb', name: 'Monza e Brianza', code: 'IT-MB' }, { id: 'it-pv', name: 'Pavia', code: 'IT-PV' }, { id: 'it-so', name: 'Sondrio', code: 'IT-SO' }, { id: 'it-va', name: 'Varese', code: 'IT-VA' } ] },
  { code: 'FR-GES', id: 'fr-ges', name: 'Grand Est', ownColours: true, bbox: [47.35, 3.30, 50.25, 7.70], busParts: [
    { id: 'fr-08', name: 'Ardennes', code: 'FR-08' }, { id: 'fr-10', name: 'Aube', code: 'FR-10' }, { id: 'fr-51', name: 'Marne', code: 'FR-51' }, { id: 'fr-52', name: 'Haute-Marne', code: 'FR-52' }, { id: 'fr-54', name: 'Meurthe-et-Moselle', code: 'FR-54' }, { id: 'fr-55', name: 'Meuse', code: 'FR-55' }, { id: 'fr-57', name: 'Moselle', code: 'FR-57' }, { id: 'fr-88', name: 'Vosges', code: 'FR-88' } ] },
];
// the area of a state/canton (ISO 3166-2 code, admin level 4) or of a whole country (ISO 3166-1 code, admin level 2)
export const areaOf = code => code.includes('-')
  ? (STATES.find(s => s.code === code)?.anyLevel ? `area["ISO3166-2"="${code}"]["boundary"="administrative"]->.a;`
    : `area["ISO3166-2"="${code}"]["admin_level"="4"]->.a;`)
  : `area["ISO3166-1"="${code}"]["admin_level"="2"]->.a;`;

// Bounding box (south, west, north, east) used to clip geometry of long-distance
// routes that leave the covered states (e.g. Railjets to Munich or Budapest).
export const BBOX = [46.35, 7.45, 50.60, 17.20];    // all of Austria, Bavaria and Baden-Württemberg (west to the Rhine)
// a state can have its own box (bbox): Graubünden reaches south to Poschiavo/Tirano. Kept separate so the other
// states' downloads stay the same (a changed query cannot reuse the last download, see REUSE_HOURS)

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

// Categories, in drawing order (bottom → top).
// "combine": every route in the category is drawn as one network ("Intercity & regional").
export const CATEGORIES = {
  coach:     { label: 'Long-distance bus',   colour: '#5b8f22', combine: false },
  bus:       { label: 'Bus',                 colour: '#1f5aa6', combine: false },
  tram:      { label: 'Tram',                colour: '#d2232a', combine: false },
  lightrail: { label: 'Light rail',          colour: '#0f8a7e', combine: false },   // Stadtbahn systems (Stuttgart U1–U34, Karlsruhe S1–S81 …), Badner Bahn and other local railways
  rail:      { label: 'Intercity & regional', colour: '#2b2b2b', combine: true  },
  airport:   { label: 'City Airport Train',  colour: '#6cb33f', combine: false },
  sbahn:     { label: 'Suburban railway',    colour: '#159dd9', combine: false },   // S-Bahn (one colour: SBAHN_COLOUR)
  ubahn:     { label: 'Metro',               colour: '#555555', combine: false },   // U-Bahn
};

// One colour for every suburban railway (S-Bahn), in every city, like Vienna's S-Bahn (decision 15.12.2026): lines of one
// colour on the same track are drawn as one stroke, so the S-Bahn bundles (Mannheim, Munich, Nuremberg …) no longer
// run as 6–8 colours side by side. The line names are on the badges along the lines.
export const SBAHN_COLOUR = '#159dd9';
// Fixed exceptions: S80 Hütteldorf – Aspern Nord in light purple (distinct from the U2's purple).
export const SBAHN_COLOURS = { S80: '#b39ddb' };

// Tracks left out: inside each box, tracks used only by intercity & regional trains are dropped (the main line there
// also carries the S-Bahn and stays). For bypasses that would draw a second strand beside the main line.
export const DROP_TRACKS = [
  { name: 'Matzleinsdorf freight yard bypass (Wien)', bbox: [48.1745, 16.3360, 48.1810, 16.3600] },
];

// High-speed trains: tracks used by Railjet or ICE trains are drawn in this colour (with every service on them),
// the rest of the intercity & regional network in the category colour.
// high-speed trains: Railjet, ICE, TGV / Lyria / OUIGO, Italian Frecciarossa / Frecciargento / Italo, Spanish-style ECE
// high-speed trains (wine red): Railjet, ICE, TGV/Lyria/OUIGO, Italian Frecciarossa (FR) / Frecciargento (FA) / Italo (ITA),
// Czech SuperCity Pendolino (SC). Also when the name, network or brand says so, or OSM tags the route service=high_speed
export const HIGH_SPEED = { colour: '#7b1e3a', label: 'High-speed trains', match: /^(RJX?|ICE|TGV|LYR|OUIGO|FR|FA|ITA?|ECE|SC)\b/,
  brand: /\b(Frecciarossa|Frecciargento|Le Frecce|Italo|TGV|inOui|Lyria|OUIGO|ICE|Railjet|SuperCity|Pendolino)\b/i };

// Official Wiener Linien U-Bahn colours (override OSM tags so they are always right).
export const UBAHN_COLOURS = {
  U1: '#e3000f', U2: '#a762a4', U3: '#ee7d00', U4: '#319f49', U5: '#2a9d9e', U6: '#a4693a',
};

// the bus region being built (set by build-data.mjs): Vienna-style line numbers (13A) are Wiener Linien only in Vienna and
// Lower Austria, not in Nagykanizsa (10A)
export const BUILD = { unit: '' };

// Local transport systems: every bus and tram line of one system is drawn in the system's colour, like the Wiener Linien,
// instead of each line's own colour from OpenStreetMap. A line's system is found in this order:
//   1. a town system named in the line's name — "Stadtbus Mödling Linie 1: …", "Citybus Baden C: …" → "Stadtbus Mödling", "Citybus Baden"
//   2. the first entry of SYSTEMS whose `match` fits the line's OSM tags
//   3. a town bus: short line number (3, 5A, 11) and both ends in the same town — "Wiener Neustadt Hauptbahnhof => Wiener Neustadt
//      Zehnergasse" → "Stadtbus Wiener Neustadt" (not for Wien: Vienna's own buses are Wiener Linien, the rest are regional)
//   4. the line's `network` tag, unless it is a regional transport association (REGIONAL_NETWORKS), e.g. "Graz Linien"
//   5. otherwise: regional buses / trams of that state (one colour each)
// Systems without a colour here get one from SYSTEM_PALETTE, always the same one for the same name.
// When adding a state: add its city systems (Graz Linien, Linz AG Linien, IVB, Salzburg O-Bus …) here if they need a fixed colour.
const op = t => `${t.operator || ''} ${t.network || ''}`;
// The town both ends of a line are in ("Wiener Neustadt Hauptbahnhof" … "Wiener Neustadt Zehnergasse" → "Wiener Neustadt"), or ''.
export function endsTown(t) {
  const sp = v => String(v || '').trim().replace(/\s+/g, ' ').split(' ');
  const a = sp(t.from), b = sp(t.to);
  let k = 0; while (k < a.length - 1 && k < b.length - 1 && a[k] === b[k]) k++;
  return a.slice(0, k).join(' ');
}
export const SYSTEMS = [
  { name: 'Wiener Linien',      cat: 'tram', colour: '#c00808', match: t => /wiener linien/i.test(op(t)) },
  { name: 'Wiener Linien',      cat: 'bus',  colour: '#0a295d', match: (t, ref) => /wiener linien/i.test(op(t)) || (/^\d{1,3}[AB]$/.test(ref) && /^(wien|noe|)$/.test(BUILD.unit) && /^(|wien)$/i.test(endsTown(t)) && /^(|VOR|Wiener Linien)$/i.test((t.network || '').trim()) && !/verkehrsverbund|\bRVV\b|regensburg/i.test(op(t))) || (/^Nachtbus\b/i.test(t.name || '') && /^(wien|noe|)$/.test(BUILD.unit)) },   // night buses elsewhere (Würzburg, Hessen) are not Vienna's
  { name: 'Fernbus',            cat: 'coach',  colour: '#5b8f22', match: (t, ref) => /flixbus|regiojet|student agency|air ?liner|airport shuttle|vienna airport lines|slovak lines|blaguss|eurolines|arriva express|bus ?express/i.test(`${t.name || ''} ${op(t)}`) || /^VAB\s?[123]$/i.test(ref) || /^\d{5,}$/.test(ref) },   // 5+ digit numbers: international coach services
  { name: 'Linz AG Linien',     cat: 'tram', colour: '#c8102e', match: t => /linz ag|linz linien/i.test(op(t)) },
  { name: 'Linz AG Linien',     cat: 'bus',  colour: '#7a1f5c', match: t => /linz ag|linz linien/i.test(op(t)) },   // buses and trolleybuses
  // Graz trams: by operator, or by their end stops (some have no operator in OpenStreetMap)
  { name: 'Graz Linien',        cat: 'tram', colour: '#3f8f29', match: t => /graz linien|holding graz/i.test(op(t)) || /mariatrost|andritz|puntigam|liebenau|eggenberg|reininghaus|krenngasse|st\.? ?leonhard|wetzelsdorf|smart city|peter-tunner|zentralfriedhof graz/i.test(t.name || '') },
  { name: 'Traunseetram',       cat: 'tram', colour: '#00838f', match: t => /stern & hafferl|traunsee|gmunden/i.test(`${t.name || ''} ${op(t)}`) },
  { name: 'Graz Linien',        cat: 'bus',  colour: '#00696b', match: t => /graz linien|holding graz/i.test(op(t)) },
  // Bavaria
  { name: 'MVG München',        cat: 'tram', colour: '#d6001c', match: t => /münchner verkehrsgesellschaft|\bMVG\b/i.test(op(t)) && !/mainz|marburg|\bRMV\b|\bRNN\b/i.test(op(t)) },
  { name: 'MVG München',        cat: 'bus',  colour: '#00586a', match: t => /münchner verkehrsgesellschaft|\bMVG\b/i.test(op(t)) && !/mainz|marburg|\bRMV\b|\bRNN\b/i.test(op(t)) },
  { name: 'VAG Nürnberg',       cat: 'tram', colour: '#c4001a', match: t => /\bVAG\b|verkehrs-aktiengesellschaft nürnberg/i.test(op(t)) },
  { name: 'VAG Nürnberg',       cat: 'bus',  colour: '#6b2c91', match: t => /\bVAG\b|verkehrs-aktiengesellschaft nürnberg/i.test(op(t)) },
  { name: 'swa Augsburg',       cat: 'tram', colour: '#00843d', match: t => /stadtwerke augsburg|\bswa\b/i.test(op(t)) },
  { name: 'swa Augsburg',       cat: 'bus',  colour: '#2e7d32', match: t => /stadtwerke augsburg|\bswa\b/i.test(op(t)) },
  { name: 'WVV Würzburg',       cat: 'tram', colour: '#e2001a', match: t => /würzburger versorgungs|\bWVV\b|\bWSB\b/i.test(op(t)) },
  { name: 'WVV Würzburg',       cat: 'bus',  colour: '#00838f', match: t => /würzburger versorgungs|\bWVV\b|\bWSB\b/i.test(op(t)) },
  { name: 'Stadtwerk Regensburg', cat: 'bus', colour: '#ad1457', match: (t, ref) => /stadtwerk regensburg|regensburger verkehrsbetriebe|\bRVB\b/i.test(op(t)) || (/regensburger verkehrsverbund|\bRVV\b/i.test(op(t)) && /^(A|D|C\d|[1-9][AB]?|1[0-3]|N[1-7])$/.test(ref) && !/,|\bRBO\b/.test(t.name || '')) },   // city lines: short number, no other town in the name
  { name: 'INVG Ingolstadt',    cat: 'bus',  colour: '#ef6c00', match: t => /\bINVG\b|ingolstädter verkehrs/i.test(op(t)) },
  { name: 'IVB Innsbruck',      cat: 'tram', colour: '#e2001a', match: t => /innsbrucker verkehrsbetriebe|\bIVB\b/i.test(op(t)) || /stubaitalbahn/i.test(t.name || '') },
  { name: 'IVB Innsbruck',      cat: 'bus',  colour: '#5e35b1', match: t => /innsbrucker verkehrsbetriebe|\bIVB\b/i.test(op(t)) },
  { name: 'Salzburg AG',        cat: 'bus',  colour: '#b5121b', match: t => /salzburg ag/i.test(op(t)) },   // Obus (trolleybuses) and city buses
  { name: 'KVG Kassel',         cat: 'bus',  colour: '#00838f', match: t => BUILD.unit === 'he-ks' && /kasseler verkehrs|\bKVG\b/i.test(t.operator || '') },
  // Veneto's companies run the city buses and the whole province's: only lines with one or two digits are the city's
  { name: 'ACTV Venezia',       cat: 'bus',  colour: '#e07b00', match: (t, ref) => BUILD.unit === 'it-ve' && /^N?\d{1,2}[A-DF-Z]?$/.test(ref) && /\bACTV\b|\bAVM\b/i.test(op(t)) },
  { name: 'MOM Treviso',        cat: 'bus',  colour: '#5e35b1', match: (t, ref) => BUILD.unit === 'it-tv' && /^\d{1,2}[A-Z]?$/.test(ref) && /\bMOM\b|mobilità di marca/i.test(op(t)) },
  { name: 'SVT Vicenza',        cat: 'bus',  colour: '#ad1457', match: (t, ref) => BUILD.unit === 'it-vi' && /^\d{1,2}[A-Z]?$/.test(ref) && /\bSVT\b|\bAIM\b|società vicentina/i.test(op(t)) },
  { name: 'ATV Verona',         cat: 'bus',  colour: '#00897b', match: (t, ref) => BUILD.unit === 'it-vr' && /^\d{1,2}[A-Z]?$/.test(ref) && /\bATV\b|azienda trasporti verona/i.test(op(t)) },
  { name: 'Busitalia Padova',   cat: 'bus',  colour: '#c2185b', match: (t, ref) => BUILD.unit === 'it-pd' && /^U?\d{1,2}[A-Z]?$/.test(ref) && /busitalia|\bAPS\b/i.test(op(t)) },
  { name: 'Klagenfurt Mobil',   cat: 'bus',  colour: '#00838f', match: t => /klagenfurt mobil|stadtwerke klagenfurt|\bKMG\b/i.test(op(t)) },
  { name: 'LUP St. Pölten',     cat: 'bus',  colour: '#e07b00', match: t => /^LUP\b/.test(t.name || '') || /^LUP$/i.test(t.network || '') },
  { name: 'Stadtbus Wiener Neustadt', cat: 'bus', colour: '#c2185b', match: t => /neustädter stadtwerke|wnsks/i.test(op(t)) },
  { name: 'Stadtbus Mödling',   cat: 'bus',  colour: '#7b3f98' },
  { name: 'Citybus Baden',      cat: 'bus',  colour: '#00897b' },
  { name: 'Stadtbus Krems',     cat: 'bus',  colour: '#b8860b' },
];
// Regional transport associations: their network tag does not name a local system.
// (Kärntner Linien is the brand of all Carinthian regional buses.)
export const REGIONAL_NETWORKS = /^(local|regional|STIBM|SITAM|Movibus|STIE|Autoguidovie|ASF Autolinee|STPS|VRT|Sita|DÚK|Doprava Ústeckého kraje|Verona-Velo V\.se|MBB|IOV|EW Bus|RS|TER Grand Est|VRM|TIS|Überlandlinien|VGW|WestfalenTarif|VWG des ÖPNV Sömmerda|Salza-Tours.*|Rheingau-Taunus-Verkehrsgesellschaft|VMS|VVO|MDV|ZVON|ATVO|ACTV|MOM|ATV|SVT|Mobilità di Marca|Busitalia( Veneto)?|Arriva Veneto|RMV|NVV|VMT|RNN|Fluo( .*)?|Verkehrsbund Schwarzwald-Baar-Heuberg|A-Welle|TNW|Tarifverbund Nordwestschweiz|Arcobaleno|Comunità tariffale Arcobaleno|PID|IDSOK|IDOK|CH-[A-Z]{2}|Libero|Veřejná doprava Vysočiny|ZVV|Zürcher Verkehrsverbund|Z-Pass|Schwyzer Tarifverbund|Tarifverbund Schwyz|Auto AG Uri|AAGU|IREDO|IDPK|IDP|VDV|IDZK|ZDS|PostAuto|Trentino Trasporti|Presečki|Čazmatrans|Autotrans|SAD Trenčín|SAD Nitra|TPL FVG|SAF|DolomitiBus|Dolomiti ?Bus|STA|IJPP|Nomago|Volánbusz|Volán|ÉNYKK|KNYKK|JIKORD|IDS JK|DÚK|Ostwind|Tarifverbund Ostwind|Engadin Mobil|VVS|KVV|VRN|RVF|naldo|bodo|HNV|VPE|VGC|VHB|TGO|KVSH|OstalbMobil|Filsland|Heilbronner Hohenloher Haller Nahverkehr|KreisVerkehr Schwäbisch Hall|VOR|VVNB|OÖVV|OOEVV|VVT|SVV|VVK|VVSt|Verbundlinie|VMOBIL|VVV|IDS JMK|ZSSK|IDS BK|RBO|MVV|VGN|AVV|RVV|VVM|DING|VLC|VSL|VVR|VAB|BEG|OVF|KVG|VLP|INVG-Region)$|extraurban|integrovan|dopravn|südtirol ?mobil|alto ?adige ?mobilit|regionalbus|regionalverkehr|ostbayern|kärnt(en|ner) linien|landbus|reisen\b|shuttles?$|verkehrs-?gemeinschaft|landkreis|tarifgebiet|frankenbus|nahverkehr mainfranken|arriva|network:short|^(OVG.*|RBA|PAN|KAV|BB|CH-GR|Ostwind|WerraBus|mona( GmbH)?)$/i;
// City bus companies (one colour per company, like Wiener Linien), for lines that no SYSTEMS entry or town name
// claims. Named ones first; then any operator called "Stadtwerke X", "Stadtverkehr X", "Stadtbus X",
// "Städtischer Verkehrsbetrieb X" or "Stadt X" becomes "Stadtbus X" (the same name the town-bus rule gives).
export const CITY_BUS_OPERATORS = [
  [/stuttgarter straßenbahnen|\bSSB\b/i, 'SSB Stuttgart'],
  [/verkehrsbetriebe karlsruhe|\bVBK\b/i, 'VBK Karlsruhe'],
  [/freiburger verkehrs|\bVAG Freiburg/i, 'VAG Freiburg'],
  [/rhein-neckar-verkehr|\brnv\b/i, 'rnv Rhein-Neckar'],
  [/^SWU\b|stadtwerke ulm/i, 'SWU Ulm'],
  [/tübus/i, 'TüBus Tübingen'],
  [/dopravný podnik bratislava|\bDPB\b/i, 'DPB Bratislava'],
  [/zagrebački električni tramvaj|\bZET\b/i, 'ZET Zagreb'],
  [/arriva nitra.*mhd|mhd nitra/i, 'MHD Nitra'],
  [/mhd trenčín|sad trenčín.*mhd/i, 'MHD Trenčín'],
  [/v-busz|veszprém.*helyi/i, 'V-Busz Veszprém'],
  [/dopravní podnik města brna|\bDPMB\b/i, 'DPMB Brno'],
  [/dopravní podnik města české budějovice|\bDPMČB\b/i, 'DPMČB České Budějovice'],
  [/dopravní podnik města znojma|znojemská dopravní/i, 'MHD Znojmo'],
  [/arriva trnava.*mhd|mhd trnava/i, 'MHD Trnava'],
  [/ljubljanski potniški promet|\bLPP\b/i, 'LPP Ljubljana'],
  [/marprom/i, 'Marprom Maribor'],
  [/\bSASA\b/i, 'SASA Bozen/Bolzano'],
  [/trieste trasporti/i, 'Trieste Trasporti'],
  [/arriva udine|\bSAF\b.*udine/i, 'Arriva Udine'],
  [/\bATAP\b/i, 'ATAP Pordenone'],
  [/\bAPT\b.*gorizia|azienda provinciale trasporti gorizia/i, 'APT Gorizia'],
  [/reutlinger stadtverkehr|\bRSV\b/i, 'Stadtbus Reutlingen'],
  [/^LVL\b|ludwigsburger verkehrslinien/i, 'LVL Ludwigsburg'],
  [/verkehrsbetrieb esslingen|\bSVE\b/i, 'Stadtbus Esslingen'],
  [/heidenheimer verkehrsgesellschaft/i, 'Stadtbus Heidenheim'],
  [/stadtverkehr pforzheim|\bSVP\b/i, 'Stadtbus Pforzheim'],
  [/erlanger stadtwerke|\bESTW\b/i, 'Stadtbus Erlangen'],
  [/infra fürth/i, 'Stadtbus Fürth'],
  [/augsburger verkehrsgesellschaft/i, 'swa Augsburg'],
  [/hofer verkehrsbetriebe/i, 'Stadtbus Hof'],
  [/verkehrsbetriebsgesellschaft passau/i, 'Stadtbus Passau'],
  [/verkehrsbetriebe st\.? ?gallen|\bVBSG\b/i, 'VBSG St. Gallen'],
  [/verkehrsbetriebe (der stadt )?zürich|\bVBZ\b/i, 'VBZ Zürich'],
  [/verkehrsbetriebe schaffhausen|\bvbsh\b/i, 'vbsh Schaffhausen'],
  [/plzeňské městské dopravní podniky|\bPMDP\b/i, 'PMDP Plzeň'],
  [/dopravní podnik města jihlavy|\bDPMJ\b/i, 'DPMJ Jihlava'],
  [/dopravní společnost zlín|\bDSZO\b/i, 'DSZO Zlín-Otrokovice'],
  [/autotrolej/i, 'Autotrolej Rijeka'],
  [/basler verkehrs-?betriebe|\bBVB\b/i, 'BVB Basel'],
  [/baselland transport|\bBLT\b/i, 'BLT Baselland'],
  [/regionale verkehrsbetriebe baden|\bRVBW\b/i, 'RVBW Baden-Wettingen'],
  [/busbetrieb aarau|\bBBA\b/i, 'BBA Aarau'],
  [/^TPL$|trasporti pubblici luganesi/i, 'TPL Lugano'],
  [/in-der-city-bus|verkehrsgesellschaft frankfurt|traffiq|\bVGF\b|\bICB\b/i, 'traffiQ Frankfurt'],
  [/\bESWE\b/i, 'ESWE Wiesbaden'],
  [/mainzer (verkehrsgesellschaft|mobilität)|\bMVG\b.*mainz/i, 'Mainzer Mobilität'],
  [/\bHEAG\b/i, 'HEAG mobilo Darmstadt'],
  [/kasseler verkehrs/i, 'KVG Kassel'],
  [/erfurter verkehrsbetriebe|\bEVAG\b/i, 'EVAG Erfurt'],
  [/städtische nahverkehrsgesellschaft.*suhl|^SNG$/i, 'SNG Suhl/Zella-Mehlis'],
  [/azienda trasporti milanesi|^ATM\b/i, 'ATM Milano'],
  [/azienda trasporti bergamo|\bATB\b/i, 'ATB Bergamo'],
  [/brescia trasporti/i, 'Brescia Trasporti'],
  [/koblenzer verkehrsbetriebe|\bkoveb\b/i, 'koveb Koblenz'],
  [/stadtwerke trier|\bSWT\b/i, 'SWT Trier'],
  [/leipziger verkehrsbetriebe|\bLVB\b/i, 'LVB Leipzig'],
  [/dresdner verkehrsbetriebe|\bDVB\b/i, 'DVB Dresden'],
  [/chemnitzer verkehrs|\bCVAG\b/i, 'CVAG Chemnitz'],
  [/städtische verkehrsbetriebe zwickau|\bSVZ\b/i, 'SVZ Zwickau'],
  [/görlitzer verkehrsbetriebe/i, 'GVB Görlitz'],
  [/plauener straßenbahn/i, 'PSB Plauen'],
  [/jenaer nahverkehr/i, 'Jenaer Nahverkehr'],
  [/gvb verkehrs|geraer verkehrsbetrieb/i, 'GVB Gera'],
  [/transports strasbourgeois|\bCTS\b/i, 'CTS Strasbourg'],
  [/\bsol[ée]a\b/i, 'Soléa Mulhouse'],
  [/autolinea mendrisiense|\bAMSA\b/i, 'AMSA Chiasso'],
  [/dopravní podnik (hl\. ?m\.|hlavního města) prahy|\bDPP\b/i, 'DPP Praha'],
  [/dopravní podnik města pardubic|\bDPMP\b/i, 'DPMP Pardubice'],
  [/dopravní podnik města olomouce|\bDPMO\b/i, 'DPMO Olomouc'],
  [/dopravní podnik karlovy vary|\bDPKV\b/i, 'DPKV Karlovy Vary'],
  [/pulapromet/i, 'Pulapromet Pula'],
  [/chur ?bus|stadtbus chur/i, 'Stadtbus Chur'],
  [/liemobil/i, 'LIEmobil'],
];
export const CITY_OPERATOR = /^(?:Stadtwerke|Stadtverkehr|Stadtbus|Städtischer Verkehrsbetrieb|Stadt)\s+(.+?)(?:\s+(?:Holding|GmbH|mbH|AG|-\s).*)?$/i;
// Systems that come out under several names → one name
export const SYSTEM_ALIASES = {
  'Rete Urbana Lido': 'ACTV Venezia', 'AIM': 'SVT Vicenza', 'Aim': 'SVT Vicenza', 'Stadtbus Isola': 'Stadtbus Chioggia', 'Stadtbus Dresden': 'DVB Dresden',
  'Stadtlinien': 'Stadtbus Nordhausen', 'Straßenbahn': 'Straßenbahn Nordhausen', 'Stadtbus Kassel': 'KVG Kassel', 'Trace': 'TRACE Colmar',
  'Stadtbus - Gesellschaft Mühlhausen und Sondershausen': 'Stadtbus Mühlhausen/Sondershausen',
  'Stadtbus Svatá': 'MHD Příbram',   // Svatá Hora is a part of the town
  'Stadtbus Bruck/Mur': 'Stadtbus Bruck an der Mur', 'Stadtbus Koloman-Wallisch-Platz': 'Stadtbus Bruck an der Mur',
  'Stadtbus Schirmitzbühel': 'Stadtbus Kapfenberg', 'Münchner Linien': 'MVG München', 'Stadtbus Hall': 'Stadtbus Hall in Tirol', 'Stadtbus Hall in': 'Stadtbus Hall in Tirol', 'Stadtbus Jenbach Bahnhof': 'Stadtbus Jenbach', 'Stadtbus Schüttdorf ÖBB-Postbus': 'Stadtbus Zell am See',
};
// Town systems named in the line's name.
export const TOWN_SYSTEM = /^((?:Stadtbus|Citybus|City-Bus|Ortsbus|Stadtverkehr|Stadtlinie)\s+.+?)(?:\s+Linie)?\s+\S+\s*:/i;
// Colours for regional lines (no local system).
export const REGIONAL_COLOURS = { bus: '#1f5aa6', tram: '#d2232a', coach: '#5b8f22' };
// Colours for systems without a fixed colour (distinct from the U-Bahn, S-Bahn and regional blue).
export const SYSTEM_PALETTE = ['#7b3f98', '#00897b', '#e07b00', '#c2185b', '#6d8f00', '#8d5524', '#0097a7', '#b8860b', '#5e35b1', '#d84315', '#2e7d32', '#ad1457'];

// "Normal service" mode: ignore replacement services created for the
// S-Bahn Stammstrecke closure (7 Sep 2026 – end of Oct 2027) and other
// rail-replacement buses, so the map shows the network as if no construction were happening.
export const NORMAL_SERVICE = {
  skipRefs: ['VAB 4', 'VAB4', 'VAB 5', 'VAB5', 'SV900', 'SV905', 'SEV'],
  skipNamePattern: /(schienenersatz|ersatzverkehr|\bSEV\b|replacement|náhradní (autobusov|doprav)|stammstreckensperre|shuttle.*stammstrecke)/i,
};

// Routes through the S-Bahn Stammstrecke (Floridsdorf – Praterstern – Wien Mitte – Rennweg –
// Quartier Belvedere – Hauptbahnhof – Meidling) and the CAT (Wien Mitte – Flughafen) were changed
// or removed in OpenStreetMap for the closure. They are rebuilt from OpenStreetMap as it was
// the day before the closure started, so the map shows normal service.
export const PRE_CLOSURE = {
  date: '2026-09-06T00:00:00Z',
  bbox: [48.10, 16.15, 48.34, 16.60],                 // Vienna
  refs: ['S1', 'S2', 'S3', 'S4', 'S7', 'CAT'],         // these lines are always taken from that date
  // tram 18: its permanent route to Stadion (since 5 Sep 2026) — current OSM data ends it at Schlachthausgasse (Dec 2026);
  // tram 62 is in PLANNED (its diversion started in July)
  trams: ['18'],
  stations: /wien mitte|rennweg|quartier belvedere/i,  // …and every other train that stopped on the Stammstrecke
};

// Planned network: lines drawn as they will run once a construction project is finished.
// Each project takes its lines from OpenStreetMap as they were on `date` (before the closure), replacing the
// current versions, and adds the project's new stops. A new stop is placed on the line's track where the named
// street (`crossing`) meets it — `near` is only a fallback position — and inserted between the stops in `between`.
export const PLANNED = [
  {
    name: 'Attraktivierung Verbindungsbahn (ÖBB, finished 2036)',
    // S80 Hütteldorf – Meidling closed from 4 Jul 2026 to the end of 2027; take the S80 from before that
    date: '2026-07-01T00:00:00Z',
    bbox: [48.10, 16.15, 48.34, 16.60],
    refs: ['S80', '62'],   // tram 62: diverted to Quartier Belvedere from 7 Jul 2026 to end 2027 (Ringstraße works + closure)
    newStops: [
      { name: 'Wien Hietzinger Hauptstraße', between: ['Hütteldorf', 'Speising'], crossing: 'Hietzinger Hauptstraße', near: [48.1860, 16.2930] },
      { name: 'Wien Stranzenbergbrücke',     between: ['Speising', 'Meidling'],   crossing: 'Stranzenberg',           near: [48.1700, 16.3030] },
    ],
  },
];

// Planned extensions of a line along existing tracks (e.g. freight lines): the line's routes are lengthened from the stop
// `from` along the shortest railway path inside `bbox` to the stop `to`, and get the new stops — placed where a named street
// crosses the track (`crossing`) or at the track point nearest an existing stop of that name (`nearStop`, e.g. a U-Bahn station).
export const EXTENSIONS = [
  {
    name: 'Attraktivierung der S45 (ÖBB, 2030s)',
    ref: 'S45',
    from: 'Handelskai', to: 'Praterkai', toName: 'Wien Praterkai',
    bbox: [48.195, 16.378, 48.248, 16.448],          // Handelskai – Donauuferbahn – Praterkai
    newStops: [
      { name: 'Wien Mexikoplatz',  crossing: 'Reichsbrücke' },  // at the Reichsbrücke, joined with U1 Vorgartenstraße
      { name: 'Wien Donaumarina',  nearStop: 'Donaumarina' },   // U2
      { name: 'Wien Praterkai',    nearStop: 'Praterkai' },     // S80
    ],
  },
];

// Planned new routes of U-Bahn lines (new tunnels): each line is drawn from its stops in order, along the shortest
// U-Bahn track between them — tunnels in use or mapped as under construction in OpenStreetMap; where none is mapped, a straight
// line. `keep`: keep the line's current route from its first stop up to this stop, then continue with `stops`.
// A stop is the station of that name near `at` (existing or under construction in OpenStreetMap), or a new stop at `at`;
// `fixed`: always exactly at `at`.
export const REROUTES = [
  {
    name: 'U2xU5 (Wiener Linien): 1st stage 2030, 2nd stage to Wienerberg',
    ref: 'U2', from: 'Seestadt', keep: 'Schottentor',
    stops: [
      { name: 'Rathaus',                  at: [48.2100, 16.3552] },
      { name: 'Neubaugasse',              at: [48.1992, 16.3526] },   // U3
      { name: 'Pilgramgasse',             at: [48.1921, 16.3543] },   // U4
      { name: 'Reinprechtsdorfer Straße', at: [48.18555, 16.35351], fixed: true },   // Siebenbrunnenplatz; with trams at Arbeitergasse
      { name: 'Matzleinsdorfer Platz',    at: [48.1806, 16.3585] },   // S-Bahn
      // 2nd stage (#17): on to Wienerberg
      { name: 'Gußriegelstraße',          at: [48.17234, 16.35897], fixed: true },
      { name: 'Wienerberg City',          at: [48.16821, 16.34596], fixed: true },   // one hub with the Wienerberg City buses
    ],
  },
  {
    name: 'U2xU5 (Wiener Linien): 1st stage 2030, 2nd stage to Hernals',
    ref: 'U5',
    stops: [
      { name: 'Karlsplatz',      at: [48.2010, 16.3693] },
      { name: 'Museumsquartier', at: [48.2027, 16.3612] },
      { name: 'Volkstheater',    at: [48.2052, 16.3580] },
      { name: 'Rathaus',         at: [48.2100, 16.3552] },
      { name: 'Frankhplatz',     at: [48.21500, 16.35528], fixed: true },   // with trams at Landesgerichtsstraße
      // 2nd stage (#16): on to Hernals
      { name: 'Arne-Karlsson-Park', at: [48.2211, 16.3529], fixed: true },   // with trams at Spitalgasse
      { name: 'Michelbeuern-AKH',   at: [48.2210, 16.3439] },        // U6
      { name: 'Elterleinplatz',     at: [48.2190, 16.3345] },        // trams 43, 9
      { name: 'Hernals',            at: [48.2230, 16.3164] },        // S45 station (not the tram stop Hernals, Wattgasse)
    ],
  },
];
// west edge must take in Elterleinplatz and Hernals (U5 2nd stage), or their stations and tunnels are not downloaded
export const REROUTE_BBOX = [48.170, 16.305, 48.240, 16.520];   // Vienna's U-Bahn area for the U2 and U5

// Metro and commuter lines are drawn as ONE line: OpenStreetMap's separate tracks (one per direction,
// several in stations) are merged into a centre line. tol = how far apart (metres) parallel tracks may be.
// shared: categories with the same value merge with each other (they run on the same railway tracks);
// without it, a line only merges with tracks of its own colour.
// centre: only tracks within this distance pull the drawn line sideways (keeps split points on the main line).
// join (U-Bahn): each line is first merged on its own (so one line's tracks far apart in a station, e.g. Munich
// Marienplatz – Odeonsplatz, are one line), then lines whose centre lines run within `join` metres share one stroke
// and are drawn side by side like the S-Bahn (Munich U3/U6, U1/U2, U4/U5; Nuremberg U2/U3).
// Railway tracks up to 120 m apart are merged, so the S-Bahn stays one line through wide stations (Hauptbahnhof).
// Buses: both directions of a line (separate roads, carriageways or one-way pairs up to 25 m apart) are drawn as
// one line; all buses form one family, so lines of different colours on the same street stay side by side.
// Trams are not listed: they keep each direction as mapped.
export const COLLAPSE = {
  // buses and coaches: no curve smoothing (polish) and no curves drawn where a line branches off (tidy) — both are made
  // for railways and cut street corners; buses keep their streets exactly, only the two directions are merged
  bus:       { tol: 40, centre: 25, shared: 'road', polish: false, tidy: false },   // 40 m: both carriageways of a boulevard (Gürtel) are one line
  coach:     { tol: 40, centre: 25, shared: 'road', polish: false, tidy: false },
  ubahn:     { tol: 150, join: 25 },
  // trams: the two directions (and lines on the same track) as one line; one-way loops on different streets stay
  // trams run in the street: no station clean-up (junctions are only 100–200 m apart) and no smoothed curves at branches
  // (tidy: false) — those cut corners through buildings (Wien Karlsplatz / Schwarzenbergplatz, 18.12.2026); the line keeps
  // the shape of the tracks
  tram:      { tol: 25, join: 15, cleanup: false, tidy: false, corners: true },
  lightrail: { tol: 150, join: 25 },
  // S-Bahn and main line merged together (16.12.2026): trains running the same way are one bundle, even on separate
  // tracks side by side (Wien Meidling – Hbf, München Pasing – Hbf); the station clean-up folds the remaining parallel
  // strands into it (cleanup.mjs), so the bundle no longer switches between merged and separate
  sbahn:     { tol: 120, centre: 20, shared: 'railway' },
  airport:   { tol: 120, centre: 20, shared: 'railway' },
  rail:      { tol: 120, centre: 20, shared: 'railway' },
};

// Stops with different names that are one interchange (walkable, signposted as one station): their name keys
// (lower case, without "Wien ") are mapped to one key, so they are drawn as one station with connectors.
export const STATION_ALIASES = {
  'landstraße': 'mitte',                // U3/U4 Landstraße
  'landstraße wien mitte': 'mitte',
  'landstraße-wien mitte': 'mitte',
  'wien mitte-landstraße': 'mitte',
  'mitte-landstraße': 'mitte',
  'mitte cat': 'mitte',                 // City Airport Train terminal
  'südtiroler platz-hauptbahnhof': 'hauptbahnhof',   // U1 Südtiroler Platz – Wien Hauptbahnhof
  'südtiroler platz - hauptbahnhof': 'hauptbahnhof',
  'südtiroler platz': 'hauptbahnhof',
  'mexikoplatz': 'vorgartenstraße',                  // S45 Mexikoplatz (planned) – U1 Vorgartenstraße
  // planned U2/U5 stations joined with the tram/bus stops next to them
  'frankhplatz': 'landesgerichtsstraße',
  'arne-karlsson-park': 'spitalgasse',
  'reinprechtsdorfer straße': 'reinprechtsdorfer straße/arbeitergasse',
};

// Display names for stations whose stops carry different names (key → name shown on the map, or { name, if: pattern one of the
// station's stop names must match }).
export const STATION_NAMES = {
  'vorgartenstraße': { name: 'Mexikoplatz/Vorgartenstraße', if: /mexikoplatz/i },
  'mitte': 'Landstraße/Wien Mitte',
  'hauptbahnhof': { name: 'Wien Hauptbahnhof', if: /südtiroler|^wien hauptbahnhof$/i },   // only Vienna's, not other towns' "Hauptbahnhof" stops
  'landesgerichtsstraße': { name: 'Frankhplatz/Landesgerichtsstraße', if: /^frankhplatz$/i },
  'spitalgasse': { name: 'Arne-Karlsson-Park/Spitalgasse', if: /^arne-karlsson-park$/i },
  'reinprechtsdorfer straße/arbeitergasse': { name: 'Reinprechtsdorfer Straße/Arbeitergasse', if: /^reinprechtsdorfer straße$/i },
};
// Where a joined station's dot goes (at the U-Bahn station, not between it and the tram stops); `if` as above.
export const STATION_POS = {
  'landesgerichtsstraße': { at: [48.21500, 16.35528], if: /^frankhplatz$/i },
  'spitalgasse': { at: [48.2211, 16.3529], if: /^arne-karlsson-park$/i },
  'reinprechtsdorfer straße/arbeitergasse': { at: [48.18555, 16.35351], if: /^reinprechtsdorfer straße$/i },
};
