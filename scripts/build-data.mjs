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
import path from 'node:path';
import { STATES, BBOX, OVERPASS_ENDPOINTS, CATEGORIES, UBAHN_COLOURS, NORMAL_SERVICE, PRE_CLOSURE, COLLAPSE } from './config.mjs';
import { collapseTracks } from './collapse.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'data');
const args = process.argv.slice(2);
const FROM = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;
const RAW = path.join(ROOT, '.cache');

// ---------- Overpass ----------
const bbox = BBOX.join(',');
const areaOf = codes => `area["ISO3166-2"~"^(${codes.join('|')})$"]["admin_level"="4"]->.a;`;
const queries = {
  rail: `[out:json][timeout:900][maxsize:1073741824];
${areaOf(STATES.map(s => s.code))}
rel(area.a)["type"="route"]["route"~"^(train|subway|light_rail|tram)$"]->.r;
.r out body;
way(r.r)(${bbox});
out geom qt;
node(r.r)(${bbox});
out qt;`,
};
queries.preClosure = `[out:json][timeout:900][maxsize:1073741824][date:"${PRE_CLOSURE.date}"];
rel(${PRE_CLOSURE.bbox.join(',')})["type"="route"]["route"="train"]->.r;
.r out body;
way(r.r)(${bbox});
out geom qt;
node(r.r)(${bbox});
out qt;`;
for (const s of STATES) {
  queries[`bus-${s.id}`] = `[out:json][timeout:900][maxsize:1073741824];
${areaOf([s.code])}
rel(area.a)["type"="route"]["route"~"^(bus|trolleybus)$"]->.r;
.r out body;
way(r.r)(${bbox});
out geom qt;
node(r.r)(${bbox});
out qt;`;
}

async function overpass(name, q) {
  if (FROM) return JSON.parse(fs.readFileSync(path.join(FROM, `${name}.json`), 'utf8'));
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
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
        fs.writeFileSync(path.join(RAW, `${name}.json`), txt);
        return json;
      } catch (e) {
        lastErr = e;
        console.warn(`[${name}] ${url} failed: ${e.message}`);
      }
    }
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
  if (/^U\s?\d$/i.test(ref)) return { cat: 'ubahn', ref: ref.replace(/\s/g, '').toUpperCase() };
  if (/^CAT$/i.test(ref) || /city ?airport ?train/i.test(`${name} ${t.operator || ''}`)) return { cat: 'airport', ref: 'CAT' };
  if (route === 'subway') return { cat: 'ubahn', ref: ref || name };
  if (/^WLB$/i.test(ref) || /badner ?bahn|wiener lokalbahn/i.test(name + ' ' + (t.operator || ''))) return { cat: 'lokalbahn', ref: 'WLB' };
  if (route === 'light_rail') return { cat: 'lokalbahn', ref: ref || name };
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
  if (!label) { const pm = name.match(/^(RJX|RJ|ICE|IC|EC|EN|NJ|CJX|REX|R|WB|D)\b\s*(\d+)?/); label = pm ? pm[0] : (name || parts[0] || 'Zug'); }
  const m = label.match(/^([A-ZÖ]{1,4})\s*(\d+)/i);
  if (m) label = m[2].length >= 3 ? m[1] : `${m[1]} ${m[2]}`;
  if (/^westbahn$/i.test(label)) label = 'WB';
  return label;
}

function skipRoute(t) {
  if (t.tourism === 'yes' || /liliputbahn|donauparkbahn|parkbahn|museumsbahn|nostalgie/i.test(`${t.name || ''} ${t.ref || ''}`)) return true;
  if (t['disused:route'] || t.disused === 'yes' || t.abandoned === 'yes') return true;
  const ref = norm(t.ref), name = norm(t.name);
  if (NORMAL_SERVICE.skipRefs.some(r => r.toLowerCase() === ref.toLowerCase())) return true;
  if (NORMAL_SERVICE.skipNamePattern.test(`${name} ${t.note || ''} ${t.description || ''}`)) return true;
  return false;
}

function colourFor(cat, ref, t) {
  if (cat === 'rail') return CATEGORIES.rail.colour; // combined network, one colour
  if (cat === 'airport') return CATEGORIES.airport.colour; // official CAT green
  if (cat === 'ubahn' && UBAHN_COLOURS[ref]) return UBAHN_COLOURS[ref];
  let c = norm(t.colour).toLowerCase();
  const named = { red: '#d2232a', blue: '#1f5aa6', green: '#319f49', yellow: '#f2c200', orange: '#ee7d00', purple: '#8e3f97', brown: '#8b5a2b', black: '#222222', grey: '#777777', gray: '#777777' };
  if (named[c]) c = named[c];
  if (/^#[0-9a-f]{3}$/.test(c)) c = '#' + [...c.slice(1)].map(x => x + x).join('');
  if (/^#[0-9a-f]{6}$/.test(c) && c !== '#ffffff') return c;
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

const stationKey = n => norm(n).toLowerCase()
  .replace(/^wien[ -]/, '')
  .replace(/\bhbf\b\.?/g, 'hauptbahnhof')
  .replace(/\bbf\b\.?|\bbahnhof\b|\bbahnhst\b/g, '')
  .replace(/[,()]/g, ' ')
  .replace(/\s+(u|s|s\+u|u\+s|s-bahn|u-bahn)$/g, '')
  .replace(/\s+/g, ' ').trim();

const distM = (a, b) => {
  const k = Math.PI / 180, x = (b[1] - a[1]) * k * Math.cos((a[0] + b[0]) / 2 * k), y = (b[0] - a[0]) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
};

// ---------- build one pack ----------
// lines: shared registry so ids are stable across packs
const lines = [];           // {c: cat, r: ref, n: name, col: colour}
const lineIndex = new Map(); // key → idx
const rank = { ubahn: 6, sbahn: 5, airport: 5, rail: 4, lokalbahn: 3, tram: 2, bus: 1 };

function lineFor(rel) {
  const t = rel.tags || {};
  const { cat, ref } = classify(t);
  const col = colourFor(cat, ref, t);
  const key = cat === 'rail' ? `rail|${ref}` : `${cat}|${t.network || ''}|${ref}`;
  if (!lineIndex.has(key)) {
    lineIndex.set(key, lines.length);
    const from = norm(t.from), to = norm(t.to);
    lines.push({ c: cat, r: ref, n: norm(t['name']) || ref, col, ends: new Set(from && to ? [from, to] : []), op: norm(t.operator) });
  } else if (t.from && t.to) lines[lineIndex.get(key)].ends.add(norm(t.from)).add(norm(t.to));
  return lineIndex.get(key);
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
  let used = 0, skipped = 0;

  for (const rel of rels) {
    const t = rel.tags || {};
    if (!keepRel(rel)) continue;
    if (skipRoute(t)) { skipped++; continue; }
    const li = lineFor(rel); const L = lines[li];
    const g = groupFor(L.c, L.col);
    used++;
    let stops = rel.members.filter(m => m.type === 'node' && /^stop/.test(m.role));
    if (!stops.length) stops = rel.members.filter(m => m.type === 'node' && /^platform/.test(m.role));
    for (const m of rel.members) {
      if (m.type !== 'way' || /platform|stop/.test(m.role) || !ways.has(m.ref)) continue;
      if (!wayUse.has(m.ref)) wayUse.set(m.ref, new Map());
      const u = wayUse.get(m.ref);
      if (!u.has(g)) u.set(g, new Set());
      u.get(g).add(li);
    }
    for (const m of stops) {
      const n = nodes.get(m.ref); if (!n || !n.tags?.name) continue;
      stopsRaw.push({ name: norm(n.tags.name), lat: n.lat, lon: n.lon, line: li, cat: L.c });
    }
  }

  // --- merge ways with identical signature into chains ---
  const bySig = new Map();
  for (const [wid, u] of wayUse) {
    const sig = [...u.entries()].map(([g, s]) => [g, [...s].sort((a, b) => a - b)]).sort((a, b) => a[0] - b[0]);
    const k = JSON.stringify(sig);
    if (!bySig.has(k)) bySig.set(k, { sig, ways: [] });
    bySig.get(k).ways.push(ways.get(wid));
  }
  const segments = [];
  for (const { sig, ways: ws } of bySig.values()) {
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
      segments.push({ ll: chain, s: sig });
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
  const stations = clusters.map(c => ({
    n: [...c.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
    k: c.k,
    a: +c.lat.toFixed(5), o: +c.lon.toFixed(5),
    l: [...c.lines].sort((a, b) => a - b),
  }));

  const merged = collapseTracks(groups, segments, COLLAPSE).map(seg => ({ p: encode(seg.ll), s: seg.s }));
  return { groups, segments: merged, stations, used, skipped };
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
  const refKey = t => { const c = classify(t); return `${c.cat}|${t.network || ''}|${c.ref}`; };
  const pick = oRels.filter(r => {
    const t = r.tags || {}; if (skipRoute(t)) return false;
    const { cat, ref } = classify(t);
    if ((cat === 'sbahn' || cat === 'airport') && PRE_CLOSURE.refs.includes(ref)) return true;
    return r.members.some(m => m.type === 'node' && /^(stop|platform)/.test(m.role) && PRE_CLOSURE.stations.test(oNodes.get(m.ref)?.tags?.name || ''));
  });
  const ids = new Set(pick.map(r => r.id));
  const keys = new Set(pick.filter(r => ['sbahn', 'airport'].includes(classify(r.tags || {}).cat)).map(r => refKey(r.tags)));
  const cNodes = new Map(), cWays = new Map();
  const out = [];
  let dropped = 0;
  for (const e of cur.elements) {
    if (e.type === 'relation' && (ids.has(e.id) || (['sbahn', 'airport'].includes(classify(e.tags || {}).cat) && keys.has(refKey(e.tags || {}))))) { dropped++; continue; }
    if (e.type === 'node') cNodes.set(e.id, e);
    if (e.type === 'way') cWays.set(e.id, e);
    out.push(e);
  }
  // Old ways: reuse the current way when the track is unchanged (so shared tracks stay one stroke);
  // otherwise keep the old geometry under a separate id.
  const remap = new Map();
  for (const r of pick) for (const m of r.members) {
    if (m.type !== 'way' || remap.has(m.ref) || !oWays.has(m.ref)) continue;
    const w = oWays.get(m.ref), c = cWays.get(m.ref);
    if (c && c.nodes.join() === w.nodes.join()) remap.set(m.ref, m.ref);
    else { const id = -m.ref; remap.set(m.ref, id); out.push({ ...w, id }); }
  }
  for (const [id, n] of oNodes) if (!cNodes.has(id)) out.push(n);
  for (const r of pick) out.push({ ...r, members: r.members.map(m => m.type === 'way' && remap.has(m.ref) ? { ...m, ref: remap.get(m.ref) } : m) });
  console.log(`[preClosure] restored ${pick.length} routes from ${PRE_CLOSURE.date} (replacing ${dropped} current ones): ${[...new Set(pick.map(r => classify(r.tags || {}).ref))].sort().join(', ')}`);
  return { json: { ...cur, elements: out }, restored: pick.length };
}

// ---------- main ----------
const manifest = { generated: new Date().toISOString(), source: 'OpenStreetMap contributors (ODbL), via Overpass API', states: STATES.map(({ id, name, code }) => ({ id, name, code })), normalService: true, packs: [] };
fs.mkdirSync(OUT, { recursive: true });

let railJson = await overpass('rail', queries.rail);
let restored = 0;
if (!FROM || fs.existsSync(path.join(FROM, 'preClosure.json'))) {
  if (!FROM) await sleep(45000);
  try { ({ json: railJson, restored } = restorePreClosure(railJson, await overpass('preClosure', queries.preClosure))); }
  catch (e) { console.warn(`::warning::Pre-closure Stammstrecke/CAT routes could not be downloaded (${e.message}); using current OSM data this time.`); }
}
const rail = buildPack(railJson, () => true);
const packs = [{ id: 'rail', label: 'Rail, U-Bahn & tram', ...rail }];
manifest.preClosure = { date: PRE_CLOSURE.date, restoredRoutes: restored };

const seenBus = new Set();
for (const s of STATES) {
  if (!FROM) await sleep(45000); // be polite to the public Overpass servers
  let j;
  try { j = await overpass(`bus-${s.id}`, queries[`bus-${s.id}`]); }
  catch (e) { console.warn(`::warning::Bus data for ${s.name} could not be downloaded (${e.message}); skipped this time, it will be added on the next successful run.`); continue; }
  const p = buildPack(j, rel => { if (seenBus.has(rel.id)) return false; seenBus.add(rel.id); return true; });
  packs.push({ id: `bus-${s.id}`, label: `Bus — ${s.name}`, ...p });
}

const linesOut = lines.map(l => ({ c: l.c, r: l.r, n: l.n, col: l.col, e: [...l.ends].slice(0, 2), ...(l.op ? { op: l.op } : {}) }));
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
