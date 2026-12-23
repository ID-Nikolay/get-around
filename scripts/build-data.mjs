#!/usr/bin/env node
// Get Around — downloads public transport routes from OpenStreetMap (Overpass API)
// and turns them into compact files the map loads (data/*.json).
//
//   node scripts/build-data.mjs            → download + build
//   node scripts/build-data.mjs --from DIR → build from saved Overpass JSON in DIR (offline/testing)
//
// Rules applied:
//  • Intercity & regional trains are combined into one network per track.
//  • S-Bahn, U-Bahn, Lokalbahn, tram and bus lines stay individual lines.
//  • Lines of the same colour on the same track are drawn as one stroke;
//    different colours on the same track are drawn side by side.
//  • Normal service: replacement services for the Stammstrecke closure are ignored.
//  • Metro and commuter lines never split: their separate tracks are merged into one centre line
//    (collapse.mjs). Trams and buses keep each direction as mapped.

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { STATES, BUILD, areaOf as areaFor, BBOX, OVERPASS_ENDPOINTS, CATEGORIES, HIGH_SPEED, SBAHN_COLOUR, SBAHN_COLOURS, DROP_TRACKS, UBAHN_COLOURS, NORMAL_SERVICE, PRE_CLOSURE, PLANNED, EXTENSIONS, REROUTES, REROUTE_BBOX, COLLAPSE, SYSTEMS, endsTown, SYSTEM_ALIASES, REGIONAL_NETWORKS, CITY_BUS_OPERATORS, CITY_OPERATOR, TOWN_SYSTEM, REGIONAL_COLOURS, SYSTEM_PALETTE, STATION_ALIASES, STATION_NAMES, STATION_POS } from './config.mjs';
import { collapseTracks } from './collapse.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'data');
const args = process.argv.slice(2);
const FROM = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;
const RAW = path.join(ROOT, '.cache');

// ---------- Overpass ----------
const bbox = BBOX.join(',');
const areaOf = codes => areaFor(codes[0]);   // one state/canton/country per download (config.mjs)
// Rail is downloaded state by state: smaller requests get through when the public servers are busy,
// and a state that still fails falls back to its own last download.
const queries = {};
for (const s of STATES) queries[`rail-${s.id}`] = `[out:json][timeout:900][maxsize:1073741824];
${areaOf([s.code])}
rel(area.a)["type"="route"]["route"~"^(train|subway|light_rail|tram)$"]->.r;
.r out body;
way(r.r)(${s.bbox ? s.bbox.join(',') : bbox});
out geom qt;
node(r.r)(${s.bbox ? s.bbox.join(',') : bbox});
out qt;`;
queries.preClosure = `[out:json][timeout:900][maxsize:1073741824][date:"${PRE_CLOSURE.date}"];
rel(${PRE_CLOSURE.bbox.join(',')})["type"="route"]["route"~"^(train|tram)$"]->.r;
.r out body;
way(r.r)(${bbox});
out geom qt;
node(r.r)(${bbox});
out qt;`;
PLANNED.forEach((p, i) => {
  queries[`planned${i}`] = `[out:json][timeout:900][maxsize:1073741824][date:"${p.date}"];
rel(${p.bbox.join(',')})["type"="route"]["route"~"^(train|tram)$"]["ref"~"^(${p.refs.join('|')})$"]->.r;
.r out body;
way(r.r)(${bbox});
out geom qt;
node(r.r)(${bbox});
out qt;
way["highway"]["name"~"${p.newStops.map(n => n.crossing).join('|')}"](${p.bbox.join(',')});
out geom qt;`;
});
EXTENSIONS.forEach((x, i) => {
  const names = [...new Set([x.from, x.to, ...x.newStops.map(n => n.nearStop).filter(Boolean)])].join('|');
  const roads = x.newStops.map(n => n.crossing).filter(Boolean);
  queries[`extend${i}`] = `[out:json][timeout:600];
way["railway"~"^(rail|construction|disused|light_rail)$"](${x.bbox.join(',')});
out geom;
node["name"~"${names}"](${x.bbox.join(',')});
out;
${roads.length ? `way["highway"]["name"~"^(${roads.join('|')})$"](${x.bbox.join(',')});\nout geom;` : ''}`;
});
if (REROUTES.length) {
  const names = [...new Set(REROUTES.flatMap(x => [x.from, x.keep, ...x.stops.map(st => st.name)]).filter(Boolean))].join('|');
  queries.reroute = `[out:json][timeout:600];
way["railway"~"^(subway|construction|proposed)$"](${REROUTE_BBOX.join(',')});
out geom;
node["name"~"${names}"](${REROUTE_BBOX.join(',')});
out;`;
}
// bus downloads: one per state, or per part of a big state (Bavaria: per Regierungsbezirk, admin_level 5)
// (Baden-Württemberg's are named "Regierungsbezirk Stuttgart" etc. in OSM)
const BUS_UNITS = STATES.flatMap(s => s.busParts ? s.busParts.map(p => ({ ...p, own: !!s.ownColours, bbox: s.bbox, area: p.code ? `area["ISO3166-2"="${p.code}"]["boundary"="administrative"]->.a;` : `area["boundary"="administrative"]["admin_level"="${p.kreise ? 6 : 5}"]["name"~"^(Regierungsbezirk |Landkreis )?(${p.kreise || p.name})$"]->.a;` }))
  : [{ id: s.id, name: s.name, own: !!s.ownColours, bbox: s.bbox, area: areaOf([s.code]) }]);
for (const s of BUS_UNITS) {
  queries[`bus-${s.id}`] = `[out:json][timeout:900][maxsize:1073741824];
${s.area}
rel(area.a)["type"="route"]["route"~"^(bus|trolleybus)$"]->.r;
.r out body;
way(r.r)(${s.bbox ? s.bbox.join(',') : bbox});
out geom qt;
node(r.r)(${s.bbox ? s.bbox.join(',') : bbox});
out qt;`;
}

// every train in the map's box that the state downloads did not bring (it never enters our regions): a TGV that
// ends in Strasbourg, Swiss trains in Basel … Not drawn — listed at the stations it serves (see attachServices)
const SERVICE_AREAS = STATES.map(s => areaFor(s.code).replace('->.a;', '')).join(';\n  ');
queries.services = `[out:json][timeout:900][maxsize:1073741824];
( ${SERVICE_AREAS}; )->.a;
rel(area.a)["type"="route"]["route"~"^(train|high_speed)$"]->.in;
rel(${bbox})["type"="route"]["route"~"^(train|high_speed)$"]->.all;
(.all; - .in;)->.r;
.r out body;
node(r.r)(${bbox})["name"];
out qt;`;

// GitHub stops a build after 6 hours and then everything is lost: once the downloads have taken DOWNLOAD_HOURS (default
// 3.25; building takes up to 2 more), the rest comes from the last downloads, and regions that have none yet wait for the next build
const STOP_DOWNLOADS = Date.now() + Number(process.env.DOWNLOAD_HOURS || 3.25) * 3600e3;
const tried = new Set();   // asked for in this build already (prefetch): whatever is saved now is used
async function overpass(name, q, maxRounds = 4) {
  if (FROM) return JSON.parse(fs.readFileSync(path.join(FROM, `${name}.json`), 'utf8'));
  // a download of exactly this query from the last REUSE_HOURS (default 24) is reused: a rebuild after a change to the
  // rules does not ask the busy servers again (the weekly scheduled run sets REUSE_HOURS=0 and downloads everything)
  const hash = crypto.createHash('sha1').update(q).digest('hex');
  const saved = path.join(RAW, `${name}.json`), savedHash = path.join(RAW, `${name}.sha1`);
  const reuseMs = Number(process.env.REUSE_HOURS ?? 24) * 3600e3;
  if (tried.has(name)) {
    if (!fs.existsSync(saved)) throw new Error('no download yet, left for the next build');
    return JSON.parse(fs.readFileSync(saved, 'utf8'));
  }
  if (reuseMs > 0 && fs.existsSync(saved) && fs.existsSync(savedHash) && fs.readFileSync(savedHash, 'utf8') === hash && Date.now() - fs.statSync(saved).mtimeMs < reuseMs) {
    console.log(`[${name}] using the download from ${fs.statSync(saved).mtime.toISOString()} (same query)`);
    return JSON.parse(fs.readFileSync(saved, 'utf8'));
  }
  if (Date.now() > STOP_DOWNLOADS) {
    if (!fs.existsSync(saved)) throw new Error('download time used up, left for the next build');
    console.warn(`::warning::[${name}] download time used up; using the last downloaded data from ${fs.statSync(saved).mtime.toISOString()}.`);
    return JSON.parse(fs.readFileSync(saved, 'utf8'));
  }
  await sleep(30000);   // be polite to the public servers: a pause before every real download (none for reused ones)
  let lastErr;
  // with a saved copy to fall back on, give up on busy servers sooner (2 rounds instead of 4): failed downloads take most
  // of the build's time, and GitHub stops a build after 6 hours
  const rounds = Math.min(maxRounds, fs.existsSync(saved) ? 2 : 4);
  for (let attempt = 0; attempt < rounds && Date.now() < STOP_DOWNLOADS; attempt++) {
    for (const url of OVERPASS_ENDPOINTS) {
      try {
        console.log(`[${name}] querying ${url} …`);
        const t0 = Date.now();
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'get-around-map/1.0 (GitHub Actions)' },
          body: 'data=' + encodeURIComponent(q),
        });
        const txt = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt.slice(0, 200)}`);
        const json = JSON.parse(txt);
        if (json.remark && /error/i.test(json.remark)) throw new Error(json.remark);
        if (!json.elements?.length) throw new Error('empty result');
        console.log(`[${name}] ${(txt.length / 1e6).toFixed(1)} MB, ${json.elements.length} elements in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
        fs.mkdirSync(RAW, { recursive: true });
        fs.writeFileSync(saved, txt); fs.writeFileSync(savedHash, hash);
        return json;
      } catch (e) {
        lastErr = e;
        console.warn(`[${name}] ${url} failed: ${e.message}`);
      }
    }
    if (attempt === rounds - 1) break;
    console.log(`[${name}] waiting before retry ${attempt + 2} …`);
    await sleep(60000 * (attempt + 1));
  }
  // all servers failed: rebuild from the last successful download (kept by the workflow's cache),
  // so changes to the build rules still reach the map while Overpass is overloaded
  const cached = path.join(RAW, `${name}.json`);
  if (fs.existsSync(cached)) {
    console.warn(`::warning::[${name}] Overpass unavailable (${lastErr.message.slice(0, 80)}); using the last downloaded data from ${fs.statSync(cached).mtime.toISOString()}.`);
    return JSON.parse(fs.readFileSync(cached, 'utf8'));
  }
  throw lastErr;
}

// ---------- helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => (s || '').trim().replace(/\s+/g, ' ');

function classify(t) {
  const route = t.route;
  const ref = norm(t.ref);
  const name = norm(t.name);
  // light rail (Stadtbahn): light-rail routes numbered like U or S lines — Stuttgart U1–U34, Karlsruhe S1–S81,
  // Heilbronn S4 … (Vienna's U6 stays metro)
  if (route === 'light_rail' && /^[US]\s?\d{1,2}[a-z]?$/i.test(ref) && !/wiener linien/i.test(t.operator || '')) return { cat: 'lightrail', ref: ref.replace(/\s/g, '').toUpperCase() };
  if (/^U\s?\d$/i.test(ref)) return { cat: 'ubahn', ref: ref.replace(/\s/g, '').toUpperCase() };
  if (/^CAT$/i.test(ref) || /city ?airport ?train/i.test(`${name} ${t.operator || ''}`)) return { cat: 'airport', ref: 'CAT' };
  if (route === 'subway') return { cat: 'ubahn', ref: ref || name };
  // buses first: Wiener Lokalbahnen also runs bus lines (e.g. 450), which are buses, not the Badner Bahn
  if (route === 'bus' || route === 'trolleybus') {
    // long-distance coaches (Flixbus, RegioJet, airport buses) are their own layer, not local buses
    const coach = SYSTEMS.find(s => s.cat === 'coach');
    return { cat: coach?.match?.(t, ref || name) ? 'coach' : 'bus', ref: ref || name };
  }
  // Badner Bahn and other local railways (no Lokalbahn layer any more): light rail; Wiener Lokalbahnen buses are buses (above)
  if (/^WLB$/i.test(ref) || /badner ?bahn|wiener lokalbahn/i.test(name + ' ' + (t.operator || ''))) return { cat: 'lightrail', ref: 'WLB' };
  if (route === 'light_rail') return { cat: 'lightrail', ref: ref || name };
  if (route === 'tram') return { cat: 'tram', ref: ref || name };
  if (route === 'bus' || route === 'trolleybus') return { cat: 'bus', ref: ref || name };
  // trains
  const s = ref.match(/^S\s?(\d+[a-z]?)$/i);
  if (s) return { cat: 'sbahn', ref: 'S' + s[1] };
  const sn = !ref && name.match(/^S\s?(\d+[a-z]?)\b/i);
  if (sn) return { cat: 'sbahn', ref: 'S' + sn[1] };
  // Intercity & regional: label by product (+ line number when it is a line, not a train number)
  return { cat: 'rail', ref: railLabel(ref, name) };
}

function railLabel(ref, name) {
  const parts = ref.split(';').map(norm).filter(Boolean);
  let label = parts.find(p => /^[A-ZÖ]/i.test(p)) || '';
  // no product in the ref: take it from the name; otherwise it is a regional train ("131 St. Valentin - Kleinreifling" → R)
  if (!label) {
    // Italian and other high-speed brands named in full ("Frecciarossa 9411: Bolzano – Roma", "Italo 8905")
    const brand = name.match(/^(Frecciarossa|Frecciargento|Italo|SuperCity)\b\s*(\d+)?/i);
    if (brand) label = ({ frecciarossa: 'FR', frecciargento: 'FA', italo: 'ITA', supercity: 'SC' }[brand[1].toLowerCase()]) + (brand[2] ? ' ' + brand[2] : '');
    else { const pm = name.match(/^(RJX|RJ|ICE|IC|EC|EN|NJ|CJX|REX|R|WB|D|FR|FA|ITA|TGV|SC)\b\s*(\d+)?/); label = pm ? pm[0] : 'R'; }
  }
  const m = label.match(/^([A-ZÖ]{1,4})\s*(\d+)/i);
  // a line number (ICE 82, REX 3) is kept, a long train number is dropped (R 2345 → R) — except for Railjet, Nightjet,
  // EuroCity and EuroNight, which are named with their number like on the departure boards (RJ 662, NJ 466, EC 113)
  if (m) label = m[2].length >= 3 && !/^(RJX?|NJ|EC|EN|FR|FA|ITA|SC|TGV)$/i.test(m[1]) ? m[1] : `${m[1].toUpperCase()} ${m[2]}`;
  if (/^westbahn$/i.test(label)) label = 'WB';
  return label;
}

function skipRoute(t) {
  // tourist, heritage and excursion trains (NÖVOG Erlebnisbahnen: Waldviertelbahn, Reblaus-Express, Wachaubahn, Schneebergbahn)
  if (t.tourism === 'yes' || /liliputbahn|donauparkbahn|parkbahn|museumsbahn|nostalgie|waldviertelbahn|waldviertler schmalspur|reblaus|wachaubahn|schneebergbahn|hochschneeberg|schafberg|museum|nostalgiebahn|histotram|lendcanal|salamander/i.test(`${t.name || ''} ${t.ref || ''}`)) return true;
  if (t.route === 'train' && /^(WVB|WSV|REB|WHB|SBB)$/i.test(norm(t.ref)) && /NÖVOG|NÖSBB/i.test(t.operator || '')) return true;
  // "Stammstrecke: Floridsdorf => Meidling" (ref S) is the trunk line as a whole, not a service: its S-Bahn lines are drawn
  if (/^S$/i.test(norm(t.ref)) && /^stammstrecke\b/i.test(norm(t.name))) return true;
  if (t['disused:route'] || t.disused === 'yes' || t.abandoned === 'yes') return true;
  const ref = norm(t.ref), name = norm(t.name);
  if (NORMAL_SERVICE.skipRefs.some(r => r.toLowerCase() === ref.toLowerCase())) return true;
  if (NORMAL_SERVICE.skipNamePattern.test(`${name} ${t.note || ''} ${t.description || ''}`)) return true;
  return false;
}

// Towns that town buses start and end in, collected from all bus routes before the lines are named (see buildPack).
// A line's town is the shortest of them its ends start with: "Zwettl Pater Werner…" → "Zwettl".
const TOWNS = new Set();
const rawTown = t => {
  const town = endsTown(t);
  // Vienna's stops are named "District, Stop" ("Breitenlee, Schukowitzgasse"): Vienna buses are Wiener Linien or regional
  if (!town || /^wien$/i.test(town) || /,/.test(town)) return '';
  // Italian and Slovenian stops start with the street, not the town ("Via Luzzatto", "Piazzale Valmaura", "Trg Oberdan")
  if (/^(Via|Viale|Piazza|Piazzale|Largo|Corso|Stazione|Ospedale|Centro|Circolare|Ulica|Trg|Cesta|Postaja|Avtobusna)\b/i.test(town)) return '';
  return town.replace(/\s+(Straße|Str\.|Gasse|Platz)$/i, '');
};
function townOf(t) {
  const town = rawTown(t); if (!town) return '';
  const t2 = [...TOWNS].filter(c => town === c || town.startsWith(c + ' ')).sort((a, b) => a.length - b.length)[0] || town;
  // a cut-off name ("Hall in", "St.", "Bayerisch") or a stop word ("Bahnhof IN") is not a town
  // a street or a place, not a town ("Kalmár utca" in Nagykanizsa, "U Prazdroje" in Plzeň)
  if (t2.length < 3 || new RegExp(`${t2.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (utca|út|útja|tér|tere|körút|sor|ulice|třída|náměstí|nám\\.|nábřeží|cesta|ulica|trg)\\b`, 'i').test(t.name || '')) return '';
  if (/^(bahnhof|hbf|hauptbahnhof)\b/i.test(t2) || /\s(in|an|am|im|bei|ob|St\.?|Sankt|Bad|Bayerisch)$|^(St\.?|Sankt|Bad|Bayerisch)$/i.test(t2)) return '';
  return t2.replace(/\s+(Bahnhof|Bf|Hbf|Hauptbahnhof)$/i, '');
}

// The local transport system a bus or tram line belongs to, with its colour (see SYSTEMS in config.mjs).
function systemFor(cat, ref, t) {
  // a town system named in the line's name comes first ("Stadtbus Wiener Neustadt 1B" is not Vienna's 1B-style bus)
  const town = norm(t.name).replace(/\s*\([^)]*\)/g, '').match(TOWN_SYSTEM);   // without notes like "(Sommerfahrplan)"
  let name = town ? norm(town[1]).replace(/\s+\d.*$/, '') : SYSTEMS.find(s => s.cat === cat && s.match?.(t, ref))?.name;   // "Stadtbus Eisenstadt 1 Georg" → "Stadtbus Eisenstadt"
  if (name && /\s(in|an|am|im|bei|St\.?|Bayerisch|Bahnhof)$|\s(Bahnhof|Bf)\s/i.test(name) && !SYSTEM_ALIASES[name]) name = SYSTEMS.find(s => s.cat === cat && s.match?.(t, ref))?.name;   // cut-off town name
  // a city bus company (Stuttgart's SSB, Stadtwerke Landshut …): one colour for all its lines
  if (!name && cat === 'bus' && t.operator) {
    const o = norm(t.operator.split(';')[0]);
    name = CITY_BUS_OPERATORS.find(([re]) => re.test(o))?.[1];
    const m = !name && o.match(CITY_OPERATOR);
    if (m) name = 'Stadtbus ' + m[1].replace(/\s+(Verkehrsbetriebe?|Verkehr)$/i, '').trim();
  }
  // a town bus: short line number and both ends in the same town ("Wiener Neustadt Hauptbahnhof" … "Wiener Neustadt Zehnergasse")
  if (!name && cat === 'bus' && /^[A-Z]?\d{1,2}[A-Z]?$/i.test(ref)) {
    const town = townOf(t);
    if (town && !/^(Gare|Mairie|Place|Rue|Piazza|Piazzale|Via|Stazione|Autostazione)$/i.test(town)) name = 'Stadtbus ' + town;   // not a town: "Gare …", "Piazza …"
  }
  // the network tag names a local system unless it is (only) a regional transport association; "VOR;IDS JMK" is regional
  if (!name && t.network) name = t.network.split(';').map(norm).find(n => n && !REGIONAL_NETWORKS.test(n) && !/verkehrsverbund|verbund/i.test(n));
  if (!name) return { name: cat === 'bus' ? 'Regionalbus' : 'Regionale Straßenbahn', colour: REGIONAL_COLOURS[cat] };
  name = SYSTEM_ALIASES[name] || name;
  const known = SYSTEMS.find(s => s.cat === cat && s.name.toLowerCase() === name.toLowerCase() && s.colour);
  if (known) return { name: known.name, colour: known.colour };
  let h = 0; for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { name, colour: SYSTEM_PALETTE[h % SYSTEM_PALETTE.length] };
}

// relations downloaded for a state with ownColours (see STATES)
const OWN_COLOURS = new Set();
// a route's colour tag as #rrggbb, or null (no tag, unknown name, white)
function osmColour(t) {
  let c = norm(t.colour).toLowerCase();
  const named = { red: '#d2232a', blue: '#1f5aa6', green: '#319f49', yellow: '#f2c200', orange: '#ee7d00', purple: '#8e3f97', brown: '#8b5a2b', black: '#222222', grey: '#777777', gray: '#777777' };
  if (named[c]) c = named[c];
  if (/^#[0-9a-f]{3}$/.test(c)) c = '#' + [...c.slice(1)].map(x => x + x).join('');
  return /^#[0-9a-f]{6}$/.test(c) && c !== '#ffffff' ? c : null;
}

function colourFor(cat, ref, t) {
  if (cat === 'bus' || cat === 'tram' || cat === 'coach') return systemFor(cat, ref, t).colour;   // one colour per system
  if (cat === 'rail') return HIGH_SPEED.match.test(ref) || HIGH_SPEED.brand.test(`${t.name || ''} ${t.network || ''} ${t.brand || ''}`) || t.service === 'high_speed'
    ? HIGH_SPEED.colour : CATEGORIES.rail.colour; // combined network
  if (cat === 'airport') return CATEGORIES.airport.colour; // official CAT green
  if (cat === 'ubahn' && UBAHN_COLOURS[ref] && /wiener linien|VOR/i.test(`${t.operator || ''} ${t.network || ''}`)) return UBAHN_COLOURS[ref];   // Vienna only
  if (cat === 'sbahn') return SBAHN_COLOURS[ref] && /VOR|ÖBB|OEBB/i.test(`${t.network || ''} ${t.operator || ''}`) ? SBAHN_COLOURS[ref] : SBAHN_COLOUR;   // one S-Bahn colour; S80 Vienna
  const c = osmColour(t);
  if (c) return c;
  if (cat === 'bus' && /^N/i.test(ref)) return '#2d2a6e'; // night buses
  return CATEGORIES[cat].colour;
}

// Google polyline encoding (precision 5 ≈ 1 m)
function encode(coords) {
  let out = '', pLat = 0, pLon = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [lat, lon] of coords) {
    const a = Math.round(lat * 1e5), b = Math.round(lon * 1e5);
    out += enc(a - pLat) + enc(b - pLon); pLat = a; pLon = b;
  }
  return out;
}

const baseKey = n => norm(n).toLowerCase()
  .replace(/^wien[ -]/, '')
  .replace(/\bhbf\b\.?/g, 'hauptbahnhof')
  .replace(/\bbf\b\.?|\bbahnhof\b|\bbahnhst\b/g, '')
  .replace(/[,()]/g, ' ')
  .replace(/\s+(u|s|s\+u|u\+s|s-bahn|u-bahn)$/g, '')
  .replace(/\s+/g, ' ').trim();
const stationKey = n => { const k = baseKey(n); return STATION_ALIASES[k] || k; };

const distM = (a, b) => {
  const k = Math.PI / 180, x = (b[1] - a[1]) * k * Math.cos((a[0] + b[0]) / 2 * k), y = (b[0] - a[0]) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
};

// ---------- build one pack ----------
// lines: shared registry so ids are stable across packs
const lines = [];           // {c: cat, r: ref, n: name, col: colour}
const lineIndex = new Map(); // key → idx
const rank = { ubahn: 6, sbahn: 5, airport: 5, lightrail: 5, rail: 4, tram: 2, bus: 1, coach: 0 };

function lineFor(rel) {
  const t = rel.tags || {};
  const { cat, ref } = classify(t);
  // states with ownColours (Baden-Württemberg): tram lines in their own OSM colour, if they have one (buses: per company)
  const col = (OWN_COLOURS.has(rel.id) && cat === 'tram' && osmColour(t)) || colourFor(cat, ref, t);
  // bus and tram lines of different systems are different lines even with the same number (Wiener Neustadt 6 ≠ St. Pölten LUP 6)
  const city = cat === 'ubahn' || cat === 'lightrail' ? (/münchen|mvg|swm/i.test(`${t.operator} ${t.network}`) ? 'muc|' : /nürnberg|vag|vgn/i.test(`${t.operator} ${t.network}`) ? 'nue|' : /stuttgart|ssb|vvs/i.test(`${t.operator} ${t.network}`) ? 'str|' : '') : '';
  const key = cat === 'rail' ? `rail|${ref}` : `${cat}|${city}${t.network || ''}|${cat === 'bus' || cat === 'tram' || cat === 'coach' ? systemFor(cat, ref, t).name + '|' : ''}${ref}`;
  if (!lineIndex.has(key)) {
    lineIndex.set(key, lines.length);
    const from = norm(t.from), to = norm(t.to);
    lines.push({ c: cat, r: ref, n: norm(t['name']) || ref, col, ends: new Set(from && to ? [from, to] : []), op: norm(t.operator), ...(cat === 'bus' || cat === 'tram' || cat === 'coach' ? { sy: systemFor(cat, ref, t).name } : {}) });
  } else if (t.from && t.to) lines[lineIndex.get(key)].ends.add(norm(t.from)).add(norm(t.to));
  return lineIndex.get(key);
}

// S-Bahn lines that run between the same two stations are drawn on one path there, even where their trains
// use separate tracks (e.g. the S60 from Meidling towards the Hauptbahnhof follows the S1–S4 instead of its own
// track round the Matzleinsdorf freight yard). For each stretch of a line between two of its stops, if other
// S-Bahn lines also serve both stations, the stretch follows the path most of them take — from where the two
// paths meet near the first station to where they last meet near the second, so the line still reaches its
// own platforms. Only where the paths stay within 1 km of each other and are of similar length.
function shareStretches(routes, ways) {
  const geo = wid => ways.get(wid).geometry;
  const pts = ids => ids.flatMap(wid => geo(wid).map(p => [p.lat, p.lon]));
  const len = ids => ids.reduce((t, wid) => { const g = geo(wid); for (let k = 1; k < g.length; k++) t += distM([g[k - 1].lat, g[k - 1].lon], [g[k].lat, g[k].lon]); return t; }, 0);
  const wayDist = (a, b) => { let d = Infinity; const A = geo(a), B = geo(b);
    for (let i = 0; i < A.length; i += Math.max(1, A.length >> 3)) for (let j = 0; j < B.length; j += Math.max(1, B.length >> 3)) d = Math.min(d, distM([A[i].lat, A[i].lon], [B[j].lat, B[j].lon]));
    return d; };
  const wayOf = (r, st) => {   // index in r.ways of the way the stop lies on (or the nearest one)
    let best = -1, bd = Infinity;
    r.ways.forEach((wid, i) => { const w = ways.get(wid);
      if (w.nodes.includes(st.id)) { if (bd > 0) { best = i; bd = 0; } return; }
      for (const p of w.geometry) { const d = distM([p.lat, p.lon], [st.lat, st.lon]); if (d < bd) { bd = d; best = i; } } });
    return bd <= 100 ? best : -1;
  };
  const S = routes.filter(r => r.cat === 'sbahn' && r.stops.length >= 2);
  for (const r of S) r.idx = r.stops.map(st => wayOf(r, st));
  // the stretch of route r between stations a and b (by key, stops within 600 m), as way ids from a to b
  const stretch = (r, a, b) => {
    for (let x = 0; x < r.stops.length; x++) for (let y = 0; y < r.stops.length; y++) {
      if (x === y || r.stops[x].k !== a.k || r.stops[y].k !== b.k || Math.abs(x - y) > 3) continue;
      if (distM([r.stops[x].lat, r.stops[x].lon], [a.lat, a.lon]) > 600 || distM([r.stops[y].lat, r.stops[y].lon], [b.lat, b.lon]) > 600) continue;
      const i = r.idx[x], j = r.idx[y]; if (i < 0 || j < 0) continue;
      return i <= j ? r.ways.slice(i, j + 1) : r.ways.slice(j, i + 1).reverse();
    }
    return null;
  };
  const edits = [];
  for (const r of S) for (let q = 0; q + 1 < r.stops.length; q++) {
    const a = r.stops[q], b = r.stops[q + 1], i0 = r.idx[q], i1 = r.idx[q + 1];
    if (i0 < 0 || i1 < 0 || i1 < i0 || !a.k || !b.k || a.k === b.k) continue;
    const mine = r.ways.slice(i0, i1 + 1);
    // the other lines' paths between these stations; the most common one leads
    const paths = new Map();
    for (const o of S) { if (o.li === r.li) continue; const p = stretch(o, a, b); if (!p) continue;
      const k = p.join(); if (!paths.has(k)) paths.set(k, { p, n: 0 }); paths.get(k).n++; }
    if (!paths.size) continue;
    const lead = [...paths.values()].sort((x, y) => y.n - x.n || len(x.p) - len(y.p))[0].p;
    if (lead.join() === mine.join()) continue;
    const L1 = len(mine), L2 = len(lead);
    const leadPts = pts(lead);
    if (pts(mine).some((p, k) => k % 4 === 0 && leadPts.every(q => distM(p, q) > 1000))) continue;
    // where the paths meet: first near a, last near b
    let s = -1, sl = -1, e = -1, el = -1;
    for (let i = 0; i < mine.length && s < 0; i++) for (let j = 0; j < lead.length; j++) if (wayDist(mine[i], lead[j]) < 60) { s = i; sl = j; break; }
    for (let i = mine.length - 1; i >= 0 && e < 0; i--) for (let j = lead.length - 1; j >= 0; j--) if (wayDist(mine[i], lead[j]) < 60) { e = i; el = j; break; }
    if (s < 0 || e < 0 || e < s || el < sl) continue;
    const between = mine.slice(s + 1, e);
    // only if the line really runs apart somewhere in between (else nothing to fix)
    if (!between.some(wid => lead.every(l => wayDist(wid, l) > 40))) continue;
    edits.push({ r, i0: i0 + s, i1: i0 + e, ids: lead.slice(sl, el + 1) });
  }
  const byRoute = new Map(); for (const ed of edits) { if (!byRoute.has(ed.r)) byRoute.set(ed.r, []); byRoute.get(ed.r).push(ed); }
  for (const [r, list] of byRoute) {
    list.sort((x, y) => y.i0 - x.i0);   // from the back, so earlier indices stay valid
    let last = Infinity;
    for (const ed of list) { if (ed.i1 >= last) continue; r.ways.splice(ed.i0, ed.i1 - ed.i0 + 1, ...ed.ids); last = ed.i0; }
  }
}

function buildPack(json, keepRel) {
  const ways = new Map(), nodes = new Map(), rels = [];
  for (const e of json.elements) {
    if (e.type === 'way' && e.geometry) ways.set(e.id, e);
    else if (e.type === 'node') nodes.set(e.id, e);
    else if (e.type === 'relation') rels.push(e);
  }

  // group = (cat, colour)
  const groups = []; const groupIndex = new Map();
  const groupFor = (cat, col) => { const k = `${cat}|${col}`; if (!groupIndex.has(k)) { groupIndex.set(k, groups.length); groups.push({ c: cat, col }); } return groupIndex.get(k); };

  const wayUse = new Map();      // wayId → Map(group → Set(line))
  const stopsRaw = [];           // {name, lat, lon, line, cat}
  const routes = [];             // {li, g, cat, ways: [wayId in order], stops: [{id, k, lat, lon}]}
  let used = 0, skipped = 0;

  for (const rel of rels) { const t = rel.tags || {};   // towns of town buses (short line numbers), for townOf()
    if ((t.route === 'bus' || t.route === 'trolleybus') && /^[A-Z]?\d{1,2}[A-Z]?$/i.test(norm(t.ref))) { const tw = rawTown(t); if (tw) TOWNS.add(tw); } }
  for (const rel of rels) {
    const t = rel.tags || {};
    if (!keepRel(rel)) continue;
    if (skipRoute(t)) { skipped++; continue; }
    const li = lineFor(rel); const L = lines[li];
    const g = groupFor(L.c, L.col);
    used++;
    let stops = rel.members.filter(m => m.type === 'node' && /^stop/.test(m.role));
    if (!stops.length) stops = rel.members.filter(m => m.type === 'node' && /^platform/.test(m.role));
    const route = { li, g, cat: L.c, ways: rel.members.filter(m => m.type === 'way' && !/platform|stop/.test(m.role) && ways.has(m.ref)).map(m => m.ref), stops: [] };
    for (const m of stops) {
      const n = nodes.get(m.ref); if (!n || !n.tags?.name) continue;
      stopsRaw.push({ name: norm(n.tags.name), lat: n.lat, lon: n.lon, line: li, cat: L.c });
      route.stops.push({ id: m.ref, k: stationKey(n.tags.name), lat: n.lat, lon: n.lon });
    }
    routes.push(route);
  }
  shareStretches(routes, ways);
  for (const r of routes) for (const wid of r.ways) {
    if (!wayUse.has(wid)) wayUse.set(wid, new Map());
    const u = wayUse.get(wid);
    if (!u.has(r.g)) u.set(r.g, new Set());
    u.get(r.g).add(r.li);
  }
  // tracks left out (DROP_TRACKS): wholly inside a box and used only by intercity & regional trains. Their trains are
  // drawn on the kept tracks of the box that already carry intercity & regional trains (the Railjets between Meidling
  // and Matzleinsdorfer Platz move onto the Südbahn beside the S-Bahn instead of vanishing there)
  const inBox = (w, b) => w?.geometry && w.geometry.every(g => g.lat >= b[0] && g.lat <= b[2] && g.lon >= b[1] && g.lon <= b[3]);
  for (const { bbox: b } of DROP_TRACKS) {
    const moved = new Map();
    for (const [wid, u] of [...wayUse]) {
      if (![...u.keys()].every(g => groups[g].c === 'rail') || !inBox(ways.get(wid), b)) continue;
      for (const [g, ls] of u) { if (!moved.has(g)) moved.set(g, new Set()); ls.forEach(l => moved.get(g).add(l)); }
      wayUse.delete(wid);
    }
    if (moved.size) for (const [wid, u] of wayUse) {
      if (![...u.keys()].some(g => groups[g].c === 'rail') || !inBox(ways.get(wid), b)) continue;
      for (const [g, ls] of moved) { if (!u.has(g)) u.set(g, new Set()); ls.forEach(l => u.get(g).add(l)); }
    }
  }

  // a track used by a Railjet or ICE is one high-speed (wine red) stroke carrying all its trains, not two strokes side by side
  const hs = groups.findIndex(g => g.c === 'rail' && g.col === HIGH_SPEED.colour);
  if (hs >= 0) for (const u of wayUse.values()) {
    if (!u.has(hs)) continue;
    for (const [g, ls] of [...u]) if (g !== hs && groups[g].c === 'rail') { ls.forEach(l => u.get(hs).add(l)); u.delete(g); }
  }

  // --- merge ways with identical signature into chains ---
  const bySig = new Map();
  for (const [wid, u] of wayUse) {
    const sig = [...u.entries()].map(([g, s]) => [g, [...s].sort((a, b) => a - b)]).sort((a, b) => a[0] - b[0]);
    const w = ways.get(wid), tun = /^(yes|building_passage|covered)$/.test(w?.tags?.tunnel || '');   // tunnels chained apart
    const k = JSON.stringify(sig) + (tun ? '|tunnel' : '');
    if (!bySig.has(k)) bySig.set(k, { sig, tun, ways: [] });
    bySig.get(k).ways.push(w);
  }
  const segments = [];
  for (const { sig, tun, ways: ws } of bySig.values()) {
    const ends = new Map(); // nodeId → [way]
    const addEnd = (nid, w) => { if (!ends.has(nid)) ends.set(nid, []); ends.get(nid).push(w); };
    for (const w of ws) { addEnd(w.nodes[0], w); addEnd(w.nodes[w.nodes.length - 1], w); }
    const done = new Set();
    const coordsOf = w => w.geometry.map(p => [p.lat, p.lon]);
    const extend = (chain, nid, rev) => {
      // walk from node nid while exactly 2 ways of this signature meet
      while (true) {
        const cand = (ends.get(nid) || []).filter(w => !done.has(w.id));
        if (cand.length !== 1 || (ends.get(nid) || []).length !== 2) break;
        const w = cand[0]; done.add(w.id);
        let c = coordsOf(w), nn = w.nodes;
        if (nn[0] !== nid) { c = c.slice().reverse(); nn = nn.slice().reverse(); }
        if (rev) chain.unshift(...c.slice(1).reverse()); else chain.push(...c.slice(1));
        nid = nn[nn.length - 1];
      }
    };
    for (const w of ws) {
      if (done.has(w.id)) continue;
      done.add(w.id);
      const chain = coordsOf(w);
      extend(chain, w.nodes[w.nodes.length - 1], false);
      extend(chain, w.nodes[0], true);
      segments.push({ ll: chain, s: sig, tun });
    }
  }

  // --- stations: cluster stops by normalised name within 600 m ---
  const clusters = []; const byKey = new Map();
  for (const st of stopsRaw) {
    const k = stationKey(st.name);
    if (!k) continue;
    const list = byKey.get(k) || []; byKey.set(k, list);
    let c = list.find(c => distM([c.lat, c.lon], [st.lat, st.lon]) < 600);
    if (!c) { c = { k, names: new Map(), lat: 0, lon: 0, cnt: 0, lines: new Set(), best: 0 }; list.push(c); clusters.push(c); }
    c.lat = (c.lat * c.cnt + st.lat) / (c.cnt + 1); c.lon = (c.lon * c.cnt + st.lon) / (c.cnt + 1); c.cnt++;
    c.lines.add(st.line);
    const r = rank[st.cat];
    c.names.set(st.name, (c.names.get(st.name) || 0) + r * 10 + 1);
  }
  // one station for stops of the same place under different names: "Hauptbahnhof (Arnulf-Klett-Platz)" (Stadtbahn) and
  // "Stuttgart Hauptbahnhof (tief)" (S-Bahn) join "Stuttgart Hauptbahnhof" — same name once the town in front, a
  // bracket at the end and "tief/oben" are left out, and within 500 m
  const core = n => norm(n).toLowerCase().replace(/\bhbf\b\.?/g, 'hauptbahnhof').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+(tief|oben|unten)$/, '').trim();
  const sameCore = (a, b) => a === b || (b.length >= 6 && a.endsWith(' ' + b) && !a.slice(0, -b.length - 1).includes(' ')) || (a.length >= 6 && b.endsWith(' ' + a) && !b.slice(0, -a.length - 1).includes(' '));
  for (const c of clusters) c.cores = new Set([...c.names.keys()].map(core));
  const gone = new Set();
  const big = clusters.slice().sort((x, y) => y.cnt - x.cnt), cgrid = new Map(), ck = (a, o) => Math.floor(a / 0.005) + ',' + Math.floor(o / 0.008);
  for (const c of clusters) { const k = ck(c.lat, c.lon); if (!cgrid.has(k)) cgrid.set(k, []); cgrid.get(k).push(c); }
  for (const c of big) {
    if (gone.has(c)) continue;
    const ci = Math.floor(c.lat / 0.005), cj = Math.floor(c.lon / 0.008), near = [];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) near.push(...(cgrid.get((ci + di) + ',' + (cj + dj)) || []));
    for (const d of near) {
      if (d === c || gone.has(d)) continue;
      if (distM([c.lat, c.lon], [d.lat, d.lon]) > 500) continue;
      if (![...c.cores].some(x => [...d.cores].some(y => sameCore(x, y)))) continue;
      c.lat = (c.lat * c.cnt + d.lat * d.cnt) / (c.cnt + d.cnt); c.lon = (c.lon * c.cnt + d.lon * d.cnt) / (c.cnt + d.cnt); c.cnt += d.cnt;
      for (const l of d.lines) c.lines.add(l);
      for (const [n, v] of d.names) c.names.set(n, (c.names.get(n) || 0) + v);
      for (const x of d.cores) c.cores.add(x);
      gone.add(d);
    }
  }
  if (gone.size) clusters.splice(0, clusters.length, ...clusters.filter(c => !gone.has(c)));
  const displayName = c => {
    const fix = STATION_NAMES[c.k];
    if (typeof fix === 'string') return fix;
    if (fix && [...c.names.keys()].some(n => fix.if.test(n))) return fix.name;
    return [...c.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };
  const posOf = c => { const f = STATION_POS[c.k]; return f && [...c.names.keys()].some(n => f.if.test(n)) ? f.at : [c.lat, c.lon]; };
  const stations = clusters.map(c => ({
    n: displayName(c),
    k: c.k,
    a: +posOf(c)[0].toFixed(5), o: +posOf(c)[1].toFixed(5),
    l: [...c.lines].sort((a, b) => a - b),
  }));

  const merged = tidyRail(groups, collapseTracks(groups, segments, COLLAPSE), stations).map(seg => ({ p: encode(seg.ll), s: seg.s }));
  return { groups, segments: merged, stations, used, skipped };
}

// trains that serve a station on the map but never enter our regions (downloaded by queries.services): each is an
// Intercity & regional line (EC, EN, D, TGV, Frecciarossa, R …) added to the stations it stops at, without a stroke
function attachServices(pack, json) {
  const nodes = new Map(); for (const e of json.elements) if (e.type === 'node') nodes.set(e.id, e);
  const near = new Map();   // station key → stations
  for (const s of pack.stations) { if (!near.has(s.k)) near.set(s.k, []); near.get(s.k).push(s); }
  let added = 0, rels = 0;
  for (const rel of json.elements) {
    if (rel.type !== 'relation') continue;
    const t = rel.tags || {};
    if (skipRoute(t) || classify(t)?.cat !== 'rail') continue;   // only intercity & regional trains (not foreign S-Bahn)
    let li = null;
    for (const m of rel.members || []) {
      if (m.type !== 'node' || !/^(stop|platform|)/.test(m.role || '')) continue;
      const n = nodes.get(m.ref); if (!n?.tags?.name) continue;
      const p = [n.lat, n.lon];
      let st = (near.get(stationKey(n.tags.name)) || []).find(s => distM([s.a, s.o], p) < 1000);
      if (!st) st = pack.stations.find(s => Math.abs(s.a - p[0]) < 0.002 && Math.abs(s.o - p[1]) < 0.003 && distM([s.a, s.o], p) < 150);
      if (!st) continue;
      if (li === null) { li = lineFor(rel); rels++; }
      if (!st.l.includes(li)) { st.l.push(li); st.l.sort((a, b) => a - b); added++; }
    }
  }
  console.log(`services from outside the regions: ${rels} trains added to ${added} station listings`);
}

// After merging parallel tracks: (1) a bundle that carries the high-speed (wine red) stroke takes the other intercity &
// regional trains into it — one wine-red line, not grey and wine red side by side (regional trains often run on their
// own track a few metres away); (2) short intercity & regional pieces that lead nowhere (a free end without a station,
// under 600 m) are dropped.
function tidyRail(groups, segs, stations) {
  const hs = groups.findIndex(g => g.c === 'rail' && g.col === HIGH_SPEED.colour);
  if (hs >= 0) for (const seg of segs) {
    const h = seg.s.find(([g]) => g === hs);
    if (!h) continue;
    for (const [g, ls] of seg.s) if (g !== hs && groups[g].c === 'rail') for (const l of ls) if (!h[1].includes(l)) h[1].push(l);
    seg.s = seg.s.filter(([g]) => g === hs || groups[g].c !== 'rail');
  }
  // free ends: segment end points that no other segment touches (within ~25 m)
  const key = p => `${Math.round(p[0] * 4000)},${Math.round(p[1] * 2700)}`;   // ~28 m cells
  const ends = new Map();
  const near = p => { const [a, b] = key(p).split(',').map(Number); let n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += ends.get(`${a + i},${b + j}`) || 0; return n; };
  for (const seg of segs) for (const p of [seg.ll[0], seg.ll[seg.ll.length - 1]]) ends.set(key(p), (ends.get(key(p)) || 0) + 1);
  const len = ll => ll.reduce((t, p, i) => i ? t + distM(ll[i - 1], p) : 0, 0);
  // a terminus (Stuttgart, München Hbf): the tracks end at the platforms, up to ~400 m from the station's point
  const stationNear = p => stations.some(st => Math.abs(st.a - p[0]) < 0.005 && Math.abs(st.o - p[1]) < 0.007 && distM([st.a, st.o], p) < 400);
  let dropped = 0;
  const out = segs.filter(seg => {
    if (!seg.s.every(([g]) => groups[g].c === 'rail') || len(seg.ll) > 600) return true;
    const free = [seg.ll[0], seg.ll[seg.ll.length - 1]].filter(p => near(p) <= 1 && !stationNear(p));
    // a dead end: at least one end free (touches nothing) and no station there
    const deadEnd = free.some(p => { const [a, b] = key(p).split(',').map(Number); let other = false;
      for (const s2 of segs) if (s2 !== seg) for (const q of s2.ll) if (distM(p, q) < 30) { other = true; break; } return !other; });
    if (deadEnd) { dropped++; return false; }
    return true;
  });
  // short intercity & regional pieces between two high-speed strokes (crossovers, a few hundred metres of own track)
  // join the high-speed stroke, so the line stays wine red instead of flickering grey
  let joined = 0;
  if (hs >= 0) for (const seg of out) {
    if (!seg.s.every(([g]) => groups[g].c === 'rail') || seg.s.some(([g]) => g === hs) || len(seg.ll) > 600) continue;
    const hsAt = p => out.some(o => o !== seg && o.s.some(([g]) => g === hs) && o.ll.some(q => distM(p, q) < 30));
    if (hsAt(seg.ll[0]) && hsAt(seg.ll[seg.ll.length - 1])) { seg.s = [[hs, [...new Set(seg.s.flatMap(([, ls]) => ls))]]]; joined++; }
  }
  if (dropped || joined) console.log(`[tidyRail] dropped ${dropped} short dead-end intercity/regional pieces, ${joined} short pieces joined the high-speed line`);
  return out;
}

// Replace the current versions of the routes in `pick` (same relation, or same S-Bahn/CAT line) with `pick`.
// Old ways: reuse the current way when the track is unchanged (so shared tracks stay one stroke);
// otherwise keep the old geometry under a separate id.
// A track of an older version (planned / pre-closure lines) that has been re-mapped since: its points are moved onto
// today's track where one runs within SNAP_OLD metres, with today's bends in between. Otherwise the old line runs a few
// metres beside today's trains, is not merged with them and parts of it fall away (S80 Verbindungsbahn, 14.12.2026).
const SNAP_OLD = 25;
let railIndex = null;
function snapToCurrent(geom, cWays) {
  if (!railIndex) {
    railIndex = { cells: new Map(), ways: [] };
    for (const w of cWays.values()) {
      if (!w.geometry || !/^(rail|light_rail|subway|narrow_gauge)$/.test(w.tags?.railway || '')) continue;
      const wi = railIndex.ways.push(w.geometry.map(g => [g.lat, g.lon])) - 1, pts = railIndex.ways[wi];
      for (let k = 1; k < pts.length; k++) {
        const key = `${Math.floor((pts[k][0] + pts[k - 1][0]) / 2 / 0.001)}|${Math.floor((pts[k][1] + pts[k - 1][1]) / 2 / 0.0015)}`;
        if (!railIndex.cells.has(key)) railIndex.cells.set(key, []);
        railIndex.cells.get(key).push([wi, k]);
      }
    }
  }
  const near = p => {
    const ci = Math.floor(p[0] / 0.001), cj = Math.floor(p[1] / 0.0015);
    let best = null;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const [wi, k] of railIndex.cells.get(`${ci + di}|${cj + dj}`) || []) {
      const pts = railIndex.ways[wi], c = closestOnSeg(toXY(p, p), toXY(pts[k - 1], p), toXY(pts[k], p));
      if (c.d <= SNAP_OLD && (!best || c.d < best.d)) best = { d: c.d, wi, k, q: toLL(c.q, p) };
    }
    return best;
  };
  const pts = geom.map(g => [g.lat, g.lon]), out = [];
  let prev = null;
  for (const p of pts) {
    const n = near(p);
    if (n && prev && prev.wi === n.wi && prev.k !== n.k) {   // same track: take today's bends in between
      const way = railIndex.ways[n.wi];
      if (n.k > prev.k) for (let k = prev.k; k < n.k; k++) out.push(way[k]);
      else for (let k = prev.k - 1; k >= n.k; k--) out.push(way[k]);
    }
    out.push(n ? n.q : p);
    prev = n;
  }
  return out.map(([lat, lon]) => ({ lat: +lat.toFixed(7), lon: +lon.toFixed(7) }));
}

function swapIn(cur, pick, oNodes, oWays) {
  const refKey = t => { const c = classify(t); return `${c.cat}|${t.network || ''}|${c.ref}`; };
  const ids = new Set(pick.map(r => r.id));
  const keys = new Set(pick.filter(r => ['sbahn', 'airport', 'tram'].includes(classify(r.tags || {}).cat)).map(r => refKey(r.tags)));
  const cNodes = new Map(), cWays = new Map();
  const out = [];
  let dropped = 0;
  for (const e of cur.elements) {
    if (e.type === 'relation' && (ids.has(e.id) || (['sbahn', 'airport', 'tram'].includes(classify(e.tags || {}).cat) && keys.has(refKey(e.tags || {}))))) { dropped++; continue; }
    if (e.type === 'node') cNodes.set(e.id, e);
    if (e.type === 'way') cWays.set(e.id, e);
    out.push(e);
  }
  const remap = new Map();
  for (const r of pick) for (const m of r.members) {
    if (m.type !== 'way' || remap.has(m.ref) || !oWays.has(m.ref)) continue;
    const w = oWays.get(m.ref), c = cWays.get(m.ref);
    if (c && c.nodes.join() === w.nodes.join()) remap.set(m.ref, m.ref);
    else { const id = -m.ref; remap.set(m.ref, id); out.push({ ...w, id, geometry: snapToCurrent(w.geometry, cWays) }); }
  }
  for (const [id, n] of oNodes) if (!cNodes.has(id)) out.push(n);
  for (const r of pick) out.push({ ...r, members: r.members.map(m => m.type === 'way' && remap.has(m.ref) ? { ...m, ref: remap.get(m.ref) } : m) });
  return { json: { ...cur, elements: out }, dropped };
}

// ---------- normal service on the Stammstrecke ----------
// Replace routes that were changed for the closure with their versions from before it.
function restorePreClosure(cur, old) {
  const oNodes = new Map(), oWays = new Map(), oRels = [];
  for (const e of old.elements) {
    if (e.type === 'node') oNodes.set(e.id, e);
    else if (e.type === 'way' && e.geometry) oWays.set(e.id, e);
    else if (e.type === 'relation') oRels.push(e);
  }
  const pick = oRels.filter(r => {
    const t = r.tags || {}; if (skipRoute(t)) return false;
    const { cat, ref } = classify(t);
    if ((cat === 'sbahn' || cat === 'airport') && PRE_CLOSURE.refs.includes(ref)) return true;
    if (cat === 'tram') return PRE_CLOSURE.trams.includes(ref);   // trams: only the listed lines (not every tram near the Stammstrecke)
    return r.members.some(m => m.type === 'node' && /^(stop|platform)/.test(m.role) && PRE_CLOSURE.stations.test(oNodes.get(m.ref)?.tags?.name || ''));
  });
  const { json, dropped } = swapIn(cur, pick, oNodes, oWays);
  console.log(`[preClosure] restored ${pick.length} routes from ${PRE_CLOSURE.date} (replacing ${dropped} current ones): ${[...new Set(pick.map(r => classify(r.tags || {}).ref))].sort().join(', ')}`);
  return { json, restored: pick.length };
}

// ---------- planned network ----------
// Lines of a finished construction project: taken from OpenStreetMap before the closure, plus the new stops.
const toXY = (p, o) => [(p[1] - o[1]) * 111320 * Math.cos(o[0] * Math.PI / 180), (p[0] - o[0]) * 110540];
const toLL = (q, o) => [o[0] + q[1] / 110540, o[1] + q[0] / (111320 * Math.cos(o[0] * Math.PI / 180))];
function closestOnSeg(p, a, b) {   // in metres (x, y)
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  const q = [a[0] + t * dx, a[1] + t * dy];
  return { q, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}
// the point of the track nearest to the road (where the road crosses or passes over it)
function meetPoint(trackLines, roadLines, o) {
  let best = null;
  const tr = trackLines.map(l => l.map(p => toXY(p, o))), rd = roadLines.map(l => l.map(p => toXY(p, o)));
  const tryPair = (A, B, onA) => { for (const a of A) for (const p of a) for (const b of B) for (let k = 1; k < b.length; k++) {
    const c = closestOnSeg(p, b[k - 1], b[k]); if (!best || c.d < best.d) best = { d: c.d, q: onA ? p : c.q }; } };
  // where a road segment crosses a track segment
  for (const t of tr) for (let i = 1; i < t.length; i++) for (const r of rd) for (let j = 1; j < r.length; j++) {
    const [a, b, c, d] = [t[i - 1], t[i], r[j - 1], r[j]];
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (!den) continue;
    const u = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, v = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return { d: 0, q: [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])] };
  }
  tryPair(rd, tr, false);   // road vertex → nearest point on the track
  tryPair(tr, rd, true);    // track vertex near the road
  return best;
}

function applyPlanned(cur, old, p) {
  const oNodes = new Map(), oWays = new Map(), oRels = [], roads = [];
  for (const e of old.elements) {
    if (e.type === 'node') oNodes.set(e.id, e);
    else if (e.type === 'way' && e.geometry) { if (e.tags?.highway) roads.push(e); else oWays.set(e.id, e); }
    else if (e.type === 'relation') oRels.push(e);
  }
  const pick = oRels.filter(r => !skipRoute(r.tags || {}) && p.refs.includes(classify(r.tags || {}).ref));
  if (!pick.length) throw new Error(`no ${p.refs.join('/')} routes on ${p.date}`);
  let added = 0;
  for (const ns of p.newStops) {
    const re = new RegExp(ns.crossing, 'i');
    const road = roads.filter(w => re.test(w.tags.name || '')).map(w => w.geometry.map(g => [g.lat, g.lon]));
    for (const r of pick) {
      const named = role => r.members.map((m, i) => ({ m, i })).filter(({ m }) => m.type === 'node' && role.test(m.role) && oNodes.get(m.ref)?.tags?.name);
      const stops = named(/^stop/).length ? named(/^stop/) : named(/^platform/);
      const role = stops[0] && /^platform/.test(stops[0].m.role) ? 'platform' : 'stop';
      const at = name => stops.findIndex(({ m }) => new RegExp(name, 'i').test(oNodes.get(m.ref).tags.name));
      const a = at(ns.between[0]), b = at(ns.between[1]);
      if (a < 0 || b < 0 || Math.abs(a - b) !== 1) continue;   // the line does not run between these stops
      if (stops.some(({ m }) => re.test(oNodes.get(m.ref).tags.name))) continue;   // already mapped
      const track = r.members.filter(m => m.type === 'way' && oWays.has(m.ref)).map(m => oWays.get(m.ref).geometry.map(g => [g.lat, g.lon]));
      let pos = null;
      if (road.length) { const mp = meetPoint(track, road, ns.near); if (mp && mp.d < 50) pos = toLL(mp.q, ns.near); }
      if (!pos) {   // fallback: the point of the track nearest to `near`
        const mp = meetPoint(track, [[ns.near]], ns.near);
        if (!mp || mp.d > 1000) { console.warn(`::warning::[planned] ${ns.name}: no track nearby on route ${r.id}`); continue; }
        pos = toLL(mp.q, ns.near);
        console.warn(`::warning::[planned] ${ns.name}: street "${ns.crossing}" not found at the track, placed near the given position`);
      }
      const id = -(9e9 + oNodes.size);
      oNodes.set(id, { type: 'node', id, lat: +pos[0].toFixed(7), lon: +pos[1].toFixed(7), tags: { name: ns.name, railway: 'stop', public_transport: 'stop_position' } });
      const ins = stops[Math.max(a, b)].i;   // just before the later of the two stops
      r.members = [...r.members.slice(0, ins), { type: 'node', ref: id, role }, ...r.members.slice(ins)];
      added++;
    }
  }
  const { json, dropped } = swapIn(cur, pick, oNodes, oWays);
  console.log(`[planned] ${p.name}: ${pick.length} routes from ${p.date} (replacing ${dropped} current ones), ${added} new stops added`);
  return { json, routes: pick.length, newStops: added };
}

// ---------- planned extensions along existing tracks ----------
function applyExtension(cur, data, x) {
  const ll = n => [n.lat, n.lon];
  const nodes = new Map(), rails = [], roads = [];
  for (const e of data.elements) {
    if (e.type === 'node') nodes.set(e.id, e);
    else if (e.type === 'way' && e.geometry) (e.tags?.highway ? roads : rails).push(e);
  }
  // railway graph of the corridor
  const pos = new Map(), adj = new Map();
  const edge = (a, b, w) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, w]); };
  for (const w of rails) {
    const t = w.tags || {}, pen = (t.service ? 4 : 1) * (t.railway === 'rail' ? 1 : 2);
    w.nodes.forEach((id, k) => { pos.set(id, [w.geometry[k].lat, w.geometry[k].lon]); if (k) { const d = distM(pos.get(w.nodes[k - 1]), pos.get(id)) * pen; edge(w.nodes[k - 1], id, d); edge(id, w.nodes[k - 1], d); } });
  }
  const routes = cur.elements.filter(e => e.type === 'relation' && !skipRoute(e.tags || {}) && classify(e.tags || {}).ref === x.ref);
  if (!routes.length) throw new Error(`no ${x.ref} routes`);
  const cNodes = new Map(), cWays = new Map();
  for (const e of cur.elements) { if (e.type === 'node') cNodes.set(e.id, e); else if (e.type === 'way') cWays.set(e.id, e); }
  const stopName = id => cNodes.get(id)?.tags?.name || '';
  // start: the line's own track nodes near its `from` stop; end: track nodes near the `to` station
  const fromStop = routes.flatMap(r => r.members).find(m => m.type === 'node' && new RegExp(x.from, 'i').test(stopName(m.ref)));
  if (!fromStop) throw new Error(`no stop ${x.from} on ${x.ref}`);
  const f = ll(cNodes.get(fromStop.ref));
  const own = new Set(routes.flatMap(r => r.members).filter(m => m.type === 'way' && cWays.has(m.ref)).flatMap(m => cWays.get(m.ref).nodes));
  const sources = [...pos.keys()].filter(id => own.has(id) && distM(pos.get(id), f) < 400);
  const isStation = n => /^(station|halt|stop)$/.test(n.tags?.railway || '') || (n.tags?.public_transport && n.tags?.train === 'yes');
  const toNodes = [...nodes.values()].filter(n => new RegExp(x.to, 'i').test(n.tags?.name || '') && isStation(n));
  const targets = new Set([...pos.keys()].filter(id => toNodes.some(n => distM(pos.get(id), ll(n)) < 150)));
  if (!sources.length || !targets.size) throw new Error(`track ends not found (start ${sources.length}, end ${targets.size})`);
  // shortest path (Dijkstra)
  const dist = new Map(), prev = new Map(), done = new Set();
  sources.forEach(id => dist.set(id, 0));
  let end = null;
  while (true) {
    let u = null, du = Infinity;
    for (const [id, d] of dist) if (!done.has(id) && d < du) { u = id; du = d; }
    if (u == null) break;
    if (targets.has(u)) { end = u; break; }
    done.add(u);
    for (const [v, w] of adj.get(u) || []) if (!done.has(v) && du + w < (dist.get(v) ?? Infinity)) { dist.set(v, du + w); prev.set(v, u); }
  }
  if (end == null) throw new Error('no railway path between the ends');
  const path = [end]; while (prev.has(path[0])) path.unshift(prev.get(path[0]));
  const pts = path.map(id => pos.get(id));
  // new stops on the path
  const at = q => { let best = 0, bd = Infinity; pts.forEach((p, k) => { const d = distM(p, q); if (d < bd) { bd = d; best = k; } }); return best; };
  const stops = [];
  for (const ns of x.newStops) {
    let p = null;
    if (ns.crossing) {
      const re = new RegExp(`^(${ns.crossing})$`, 'i');
      const road = roads.filter(w => re.test(w.tags.name || '')).map(w => w.geometry.map(ll));
      const mp = road.length && meetPoint([pts], road, pts[0]);
      if (mp && mp.d < 50) p = toLL(mp.q, pts[0]);
    } else {
      const cand = [...nodes.values()].filter(n => new RegExp(ns.nearStop, 'i').test(n.tags?.name || ''));
      let bd = Infinity; for (const n of cand) { const k = at(ll(n)), d = distM(pts[k], ll(n)); if (d < bd) { bd = d; p = pts[k]; } }
      if (bd > 400) p = null;
    }
    if (!p) { console.warn(`::warning::[extend] ${ns.name}: not found near the new track, left out`); continue; }
    stops.push({ name: ns.name, p, k: at(p) });
  }
  stops.sort((a, b) => a.k - b.k);
  // add the track and the stops to the line's routes
  const wid = -8e9 - cur.elements.length, out = [...cur.elements];
  out.push({ type: 'way', id: wid, nodes: path, geometry: pts.map(([lat, lon]) => ({ lat, lon })), tags: { railway: 'rail' } });
  const stopIds = stops.map((st, i) => { const id = -8.5e9 - cur.elements.length - i;
    out.push({ type: 'node', id, lat: +st.p[0].toFixed(7), lon: +st.p[1].toFixed(7), tags: { name: st.name, railway: 'stop', public_transport: 'stop_position' } }); return id; });
  for (const r of routes) {
    const named = r.members.map((m, i) => ({ m, i })).filter(({ m }) => m.type === 'node' && /^(stop|platform)/.test(m.role) && stopName(m.ref));
    if (!named.length) continue;
    const role = /^platform/.test(named[0].m.role) && !named.some(({ m }) => /^stop/.test(m.role)) ? 'platform' : 'stop';
    const re = new RegExp(x.from, 'i'), t = r.tags || {};
    const newM = ids => ids.map(ref => ({ type: 'node', ref, role }));
    if (re.test(stopName(named[named.length - 1].m.ref))) {        // runs towards `from`: continue after it
      const last = named[named.length - 1].i;
      r.members = [...r.members.slice(0, last + 1), ...newM(stopIds), ...r.members.slice(last + 1), { type: 'way', ref: wid, role: '' }];
      r.tags = { ...t, to: x.toName, name: (t.name || '').replace(/=>\s*[^=]*$/, `=> ${x.toName}`) };
    } else if (re.test(stopName(named[0].m.ref))) {                 // starts at `from`: begin at the new end
      const first = named[0].i;
      r.members = [...r.members.slice(0, first), ...newM([...stopIds].reverse()), ...r.members.slice(first), { type: 'way', ref: wid, role: '' }];
      r.tags = { ...t, from: x.toName, name: (t.name || '').replace(/:\s*[^=]*=>/, `: ${x.toName} =>`) };
    }
  }
  const km = pts.reduce((t, p, k) => k ? t + distM(pts[k - 1], p) : 0, 0) / 1000;
  console.log(`[extend] ${x.name}: ${x.ref} lengthened by ${km.toFixed(1)} km, stops ${stops.map(s => s.name).join(', ')}`);
  return { json: { ...cur, elements: out }, km: +km.toFixed(1), stops: stops.map(s => s.name) };
}

// ---------- planned new U-Bahn routes ----------
function applyReroutes(cur, data) {
  const ll = n => [n.lat, n.lon];
  const nodes = [], pos = new Map(), adj = new Map();
  const edge = (a, b, w) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, w]); };
  for (const e of data.elements) {
    if (e.type === 'node') { if (e.tags?.name) nodes.push(e); continue; }
    if (e.type !== 'way' || !e.geometry) continue;
    const t = e.tags || {};
    if (t.railway !== 'subway' && !/subway|metro/i.test(`${t.construction || ''} ${t.proposed || ''}`)) continue;   // U-Bahn tracks only
    const pen = t.service ? 3 : 1;
    e.nodes.forEach((id, k) => { pos.set(id, ll(e.geometry[k])); if (k) { const d = distM(pos.get(e.nodes[k - 1]), pos.get(id)) * pen; edge(e.nodes[k - 1], id, d); edge(id, e.nodes[k - 1], d); } });
  }
  const graphNear = (p, r) => [...pos.keys()].filter(id => distM(pos.get(id), p) < r);
  const path = (a, b) => {   // shortest U-Bahn track from near point a to near point b, as points; null if none
    const src = graphNear(a, 120), dst = new Set(graphNear(b, 120));
    if (!src.length || !dst.size) return null;
    const dist = new Map(src.map(id => [id, 0])), prev = new Map(), done = new Set(); let end = null;
    for (;;) {
      let u = null, du = Infinity; for (const [id, d] of dist) if (!done.has(id) && d < du) { u = id; du = d; }
      if (u == null) break; if (dst.has(u)) { end = u; break; } done.add(u);
      for (const [v, w] of adj.get(u) || []) if (!done.has(v) && du + w < (dist.get(v) ?? Infinity)) { dist.set(v, du + w); prev.set(v, u); }
    }
    if (end == null) return null;
    const ids = [end]; while (prev.has(ids[0])) ids.unshift(prev.get(ids[0]));
    const pts = ids.map(id => pos.get(id));
    // no detours: a path much longer than the direct distance is not this line's tunnel
    const len = pts.reduce((t, p, k) => k ? t + distM(pts[k - 1], p) : 0, 0);
    return len < 2.5 * distM(a, b) + 300 ? pts : null;
  };
  const isStation = n => /^(station|stop|halt|construction|proposed)$/.test(n.tags.railway || '') || n.tags.subway === 'yes' || n.tags.station === 'subway' || /station|stop_position/.test(n.tags.public_transport || '');
  // where a stop is: the U-Bahn station of that name near `at` (in use or under construction), else `at`
  const place = st => {
    const re = new RegExp(`^(Wien )?${st.name}\\b`, 'i');
    const cand = nodes.filter(n => re.test(n.tags.name) && isStation(n) && distM(ll(n), st.at) < 400)
      .sort((a, b) => (b.tags.subway === 'yes') - (a.tags.subway === 'yes') || distM(ll(a), st.at) - distM(ll(b), st.at));
    if (st.fixed) return st.at;
    const p = cand[0] ? ll(cand[0]) : st.at;
    const g = graphNear(p, 150).sort((a, b) => distM(pos.get(a), p) - distM(pos.get(b), p))[0];   // on the track if there is one close by
    return g != null ? pos.get(g) : p;
  };
  const cNodes = new Map(), cWays = new Map();
  for (const e of cur.elements) { if (e.type === 'node') cNodes.set(e.id, e); else if (e.type === 'way') cWays.set(e.id, e); }
  let out = [...cur.elements], nid = -7e9, report = [];
  for (const x of REROUTES) {
    // only Vienna's line of that number — Munich and Nuremberg have a U2 and U5 too
    const inVienna = r => { const t = r.tags || {};
      if (/wiener linien/i.test(t.operator || '') || /^VOR$/i.test(t.network || '')) return true;
      const st = r.members.filter(m => m.type === 'node').map(m => cNodes.get(m.ref)).filter(Boolean);
      return st.length > 0 && st.every(n => n.lat > 48.10 && n.lat < 48.33 && n.lon > 16.18 && n.lon < 16.58) && !/münchen|mvg|vag|nürnberg|mvv|vgn/i.test(`${t.operator || ''} ${t.network || ''}`); };
    const old = out.filter(e => e.type === 'relation' && !skipRoute(e.tags || {}) && classify(e.tags || {}).ref === x.ref && inVienna(e));
    const members = [], stopPts = [];
    let base = old.find(r => new RegExp(x.from || '^$', 'i').test(cNodes.get(r.members.find(m => m.type === 'node' && /^stop/.test(m.role))?.ref)?.tags?.name || ''));
    if (x.keep) {
      if (!base) { console.warn(`::warning::[reroute] ${x.ref}: no current route from ${x.from}; skipped`); continue; }
      // the current route up to the `keep` stop: its stops, and its ways up to the one that stop lies on
      const stops = base.members.filter(m => m.type === 'node' && /^stop/.test(m.role) && cNodes.has(m.ref));
      const k = stops.findIndex(m => new RegExp(x.keep, 'i').test(cNodes.get(m.ref).tags?.name || ''));
      if (k < 0) { console.warn(`::warning::[reroute] ${x.ref}: stop ${x.keep} not found; skipped`); continue; }
      const keepNode = cNodes.get(stops[k].ref), kp = ll(keepNode);
      const ways = base.members.filter(m => m.type === 'way' && cWays.has(m.ref));
      let wi = ways.findIndex(m => cWays.get(m.ref).nodes.includes(keepNode.id));
      if (wi < 0) wi = ways.reduce((bi, m, i) => { const d = Math.min(...cWays.get(m.ref).geometry.map(g => distM([g.lat, g.lon], kp))); return d < bi[1] ? [i, d] : bi; }, [-1, Infinity])[0];
      members.push(...stops.slice(0, k + 1).map(m => ({ ...m, role: 'stop' })), ...ways.slice(0, wi + 1).map(m => ({ ...m, role: '' })));
      stopPts.push(kp);
    }
    const legs = []; let straight = 0;
    for (const st of x.stops) {
      const p = place(st);
      const id = nid--; out.push({ type: 'node', id, lat: +p[0].toFixed(7), lon: +p[1].toFixed(7), tags: { name: st.name, railway: 'stop', public_transport: 'stop_position', subway: 'yes' } });
      members.push({ type: 'node', ref: id, role: 'stop' });
      if (stopPts.length) {
        const a = stopPts[stopPts.length - 1];
        let pts = path(a, p); if (!pts) { pts = [a, p]; straight++; }
        else {   // start and end the track where it passes closest to the stops (no hook back to a track node behind a stop)
          const near = (q, from, to) => { let bi = from, bd = Infinity; for (let i = from; i < to; i++) { const d = distM(pts[i], q); if (d < bd) { bd = d; bi = i; } } return bi; };
          const h = Math.ceil(pts.length / 2), i0 = near(a, 0, h), i1 = near(p, Math.min(h, pts.length - 1), pts.length);
          pts = pts.slice(i0, i1 + 1);
        }
        legs.push([a, ...pts, p]);   // from stop to stop exactly
      }
      stopPts.push(p);
    }
    // the new stretch as one smooth line (rounded corners, also through the stations), like a bored tunnel
    let line = legs.flatMap((l, k) => k ? l.slice(1) : l).filter((q, k, arr) => !k || distM(arr[k - 1], q) > 3);
    const dp = (pts, tol) => {   // Douglas-Peucker: drop small wiggles so the curves get a wide radius
      if (pts.length < 3) return pts;
      const kx = Math.cos(pts[0][0] * Math.PI / 180) * 111320, ky = 110540;
      const off = (q, a, b) => { const [x, y] = [(q[1] - a[1]) * kx, (q[0] - a[0]) * ky], [dx, dy] = [(b[1] - a[1]) * kx, (b[0] - a[0]) * ky];
        const L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, (x * dx + y * dy) / L)) : 0; return Math.hypot(x - t * dx, y - t * dy); };
      let bi = 0, bd = 0; for (let i = 1; i < pts.length - 1; i++) { const d = off(pts[i], pts[0], pts[pts.length - 1]); if (d > bd) { bd = d; bi = i; } }
      return bd < tol ? [pts[0], pts[pts.length - 1]] : [...dp(pts.slice(0, bi + 1), tol).slice(0, -1), ...dp(pts.slice(bi), tol)];
    };
    line = dp(line, 25);
    for (let it = 0; it < 5 && line.length > 2; it++) {
      const nx = [line[0]];
      for (let k = 0; k < line.length - 1; k++) {
        const [a, b] = [line[k], line[k + 1]];
        nx.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      nx.push(line[line.length - 1]); line = nx;
    }
    if (line.length > 1) {
      if (stopPts.length > x.stops.length) line[0] = stopPts[0];   // join the kept part exactly
      const ids = line.map(q => { const i = nid--; out.push({ type: 'node', id: i, lat: q[0], lon: q[1] }); return i; });
      const wid = nid--; out.push({ type: 'way', id: wid, nodes: ids, geometry: line.map(([lat, lon]) => ({ lat, lon })), tags: { railway: 'subway' } });
      members.push({ type: 'way', ref: wid, role: '' });
    }
    const firstName = x.keep ? cNodes.get(members[0].ref)?.tags?.name || x.from : x.stops[0].name, lastName = x.stops[x.stops.length - 1].name;
    const t = base?.tags || old[0]?.tags || {};
    out = out.filter(e => !old.includes(e));
    out.push({ type: 'relation', id: nid--, tags: { type: 'route', route: 'subway', ref: x.ref, name: `${x.ref}: ${firstName} => ${lastName}`, from: firstName, to: lastName, network: t.network || 'VOR', operator: t.operator || 'Wiener Linien' }, members });
    report.push(`${x.ref} ${firstName} – ${lastName} (${x.stops.length} new stops${straight ? `, ${straight} straight` : ''})`);
    if (straight) console.warn(`::warning::[reroute] ${x.ref}: ${straight} stretch(es) without a mapped tunnel, drawn straight`);
  }
  console.log(`[reroute] ${report.join('; ')}`);
  return { json: { ...cur, elements: out }, report };
}

// All downloads, before anything is built. Regions without any data come first (asked up to 4 times, in turns, so that a
// busy quarter of an hour does not cost a region its chance), then the others, oldest data first. In the order of the
// list, new regions at its end never got their turn before the time was used up (20.12.2026: no buses for 14 regions).
async function prefetch() {
  const file = (n, x) => path.join(RAW, `${n}.${x}`), names = Object.keys(queries);
  const age = n => { const h = crypto.createHash('sha1').update(queries[n]).digest('hex');
    return fs.existsSync(file(n, 'sha1')) && fs.readFileSync(file(n, 'sha1'), 'utf8') === h ? fs.statSync(file(n, 'json')).mtimeMs : 0; };
  const left = () => names.filter(n => !fs.existsSync(file(n, 'json')));
  const old = names.filter(n => fs.existsSync(file(n, 'json'))).sort((a, b) => age(a) - age(b));
  console.log(`no data yet: ${left().join(', ') || 'none'}`);
  for (let turn = 0; turn < 4; turn++) for (const n of left()) {
    if (Date.now() > STOP_DOWNLOADS) break;
    try { await overpass(n, queries[n], 1); } catch (e) { console.warn(`[${n}] not downloaded in turn ${turn + 1}`); }
  }
  for (const n of old) { try { await overpass(n, queries[n]); } catch (e) { console.warn(`[${n}] ${e.message}`); } }
  // time left over: the regions still without data are asked again, every 5 minutes (the servers turn big requests away
  // while they are busy, and are often free again a little later)
  while (left().length && Date.now() + 15 * 60e3 < STOP_DOWNLOADS) {
    await sleep(5 * 60e3);
    for (const n of left()) { if (Date.now() > STOP_DOWNLOADS) break; try { await overpass(n, queries[n], 1); } catch (e) { console.warn(`[${n}] not downloaded`); } }
  }
  for (const n of names) tried.add(n);
  console.log(`still without data: ${left().join(', ') || 'none'}`);
}

// ---------- main ----------
const manifest = { generated: new Date().toISOString(), source: 'OpenStreetMap contributors (ODbL), via Overpass API', states: STATES.map(({ id, name, code }) => ({ id, name, code })), normalService: true, packs: [] };
fs.mkdirSync(OUT, { recursive: true });

// rail: one download per state, merged (routes crossing a state border come in twice: kept once)
let railJson;
if (!FROM) await prefetch();
{
  const seen = new Set(), elements = []; let missing = [];
  const add = j => { for (const e of j.elements) { const k = e.type + '/' + e.id; if (!seen.has(k)) { seen.add(k); elements.push(e); } } };
  for (const [i, s] of STATES.entries()) {
    if (FROM && !fs.existsSync(path.join(FROM, `rail-${s.id}.json`))) { missing.push(s); continue; }
    try { const j = await overpass(`rail-${s.id}`, queries[`rail-${s.id}`]);
      if (s.ownColours) for (const e of j.elements) if (e.type === 'relation' && !seen.has('relation/' + e.id)) OWN_COLOURS.add(e.id);   // not already from an earlier state
      add(j); }
    catch (e) { console.warn(`::warning::Rail data for ${s.name} could not be downloaded (${e.message.slice(0, 80)}).`); missing.push(s); }
  }
  // states without their own download: use the older all-states download (before rail was split by state), if there is one
  const legacy = FROM ? path.join(FROM, 'rail.json') : path.join(RAW, 'rail.json');
  if (missing.length && fs.existsSync(legacy)) {
    console.warn(`::warning::Using the older combined rail download for ${missing.map(s => s.name).join(', ')}.`);
    add(JSON.parse(fs.readFileSync(legacy, 'utf8')));
  }
  if (!elements.length) throw new Error('no rail data');
  railJson = { elements };
}
let restored = 0;
if (!FROM || fs.existsSync(path.join(FROM, 'preClosure.json'))) {
  try { ({ json: railJson, restored } = restorePreClosure(railJson, await overpass('preClosure', queries.preClosure))); }
  catch (e) { console.warn(`::warning::Pre-closure Stammstrecke/CAT routes could not be downloaded (${e.message}); using current OSM data this time.`); }
}
manifest.planned = [];
for (const [i, p] of PLANNED.entries()) {
  if (FROM && !fs.existsSync(path.join(FROM, `planned${i}.json`))) continue;
  try { const r = applyPlanned(railJson, await overpass(`planned${i}`, queries[`planned${i}`]), p); railJson = r.json; manifest.planned.push({ name: p.name, date: p.date, routes: r.routes, newStops: r.newStops }); }
  catch (e) { console.warn(`::warning::Planned project "${p.name}" could not be applied (${e.message}); using current OSM data this time.`); }
}
manifest.extensions = [];
for (const [i, x] of EXTENSIONS.entries()) {
  if (FROM && !fs.existsSync(path.join(FROM, `extend${i}.json`))) continue;
  try { const r = applyExtension(railJson, await overpass(`extend${i}`, queries[`extend${i}`]), x); railJson = r.json; manifest.extensions.push({ name: x.name, km: r.km, stops: r.stops }); }
  catch (e) { console.warn(`::warning::Extension "${x.name}" could not be applied (${e.message}); drawn without it this time.`); }
}
if (REROUTES.length && (!FROM || fs.existsSync(path.join(FROM, 'reroute.json')))) {
  try { const r = applyReroutes(railJson, await overpass('reroute', queries.reroute)); railJson = r.json; manifest.reroutes = r.report; }
  catch (e) { console.warn(`::warning::Planned U-Bahn routes could not be applied (${e.message}); drawn as today this time.`); }
}
const rail = buildPack(railJson, () => true);
try { attachServices(rail, await overpass('services', queries.services)); }
catch (e) { console.warn(`::warning::Trains from outside the regions could not be downloaded (${e.message}); stations list only the drawn ones this time.`); }
const packs = [{ id: 'rail', label: 'Rail, U-Bahn & tram', ...rail }];
manifest.preClosure = { date: PRE_CLOSURE.date, restoredRoutes: restored };

const seenBus = new Set();
for (const s of BUS_UNITS) {
  BUILD.unit = s.id;   // the region whose lines are being named (rules in config.mjs that hold for one region only)
  let j;
  try { j = await overpass(`bus-${s.id}`, queries[`bus-${s.id}`]); }
  catch (e) { console.warn(`::warning::Bus data for ${s.name} could not be downloaded (${e.message}); skipped this time, it will be added on the next successful run.`); continue; }
  if (s.own) for (const e of j.elements) if (e.type === 'relation' && !seenBus.has(e.id)) OWN_COLOURS.add(e.id);
  const p = buildPack(j, rel => { if (seenBus.has(rel.id)) return false; seenBus.add(rel.id); return true; });
  packs.push({ id: `bus-${s.id}`, label: `Bus — ${s.name}`, ...p });
}

const linesOut = lines.map(l => ({ c: l.c, r: l.r, n: l.n, col: l.col, e: [...l.ends].slice(0, 2), ...(l.op ? { op: l.op } : {}), ...(l.sy ? { sy: l.sy } : {}) }));
fs.writeFileSync(path.join(OUT, 'lines.json'), JSON.stringify(linesOut));
for (const p of packs) {
  const file = `${p.id}.json`;
  fs.writeFileSync(path.join(OUT, file), JSON.stringify({ groups: p.groups, segments: p.segments, stations: p.stations }));
  const size = fs.statSync(path.join(OUT, file)).size;
  manifest.packs.push({ id: p.id, label: p.label, file, bytes: size, routes: p.used, skippedReplacement: p.skipped, segments: p.segments.length, stations: p.stations.length });
  console.log(`${file}: ${(size / 1e6).toFixed(2)} MB, ${p.used} routes (${p.skipped} replacement skipped), ${p.segments.length} segments, ${p.stations.length} stations`);
}
manifest.lines = linesOut.length;
manifest.categories = CATEGORIES;
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`lines.json: ${linesOut.length} lines`);
