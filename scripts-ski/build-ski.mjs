#!/usr/bin/env node
// Get Around — ski lifts and slopes from OpenStreetMap, one file per state (data/ski/<id>.json).
// Runs in its own workflow (.github/workflows/build-ski.yml), separate from the transit build.
//   node scripts-ski/build-ski.mjs            download from Overpass (falls back to the last download per state)
//   node scripts-ski/build-ski.mjs --from DIR use saved Overpass answers <DIR>/ski-<id>.json (tests)
import fs from 'node:fs';
import path from 'node:path';
import { STATES, OVERPASS_ENDPOINTS, areaOf } from '../scripts/config.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'data', 'ski');
const RAW = path.join(ROOT, '.cache-ski');
const FROM = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// GitHub stops this build after 4 hours and then nothing is saved (22.12.2026: no ski data for 25 new regions). After
// DOWNLOAD_HOURS nothing more is downloaded: the other states keep their last data, or wait for the next run
const STOP_DOWNLOADS = Date.now() + Number(process.env.DOWNLOAD_HOURS || 3) * 3600e3;
const timeUp = () => !FROM && Date.now() > STOP_DOWNLOADS;
// a download younger than this is reused, so a run after a failed one only asks for what is missing. The weekly run finds
// 7-day-old downloads and fetches them again
const REUSE_MS = 6 * 864e5;
const fresh = name => { const f = path.join(RAW, `${name}.json`);
  return !FROM && process.env.FRESH !== '1' && fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < REUSE_MS ? f : null; };

// lift types (aerialway=*) and slope difficulties (piste:difficulty=*) that are drawn
const LIFTS = ['cable_car', 'gondola', 'mixed_lift', 'chair_lift', 'drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow', 'magic_carpet', 'funicular'];
const DIFF = { novice: 0, easy: 1, intermediate: 2, advanced: 3, expert: 4, freeride: 5, extreme: 5 };

// bb (optional): only this box of the state — big states are downloaded in parts (one answer at once times out)
// noArea: the box alone, without "inside the state" (that check is what makes Steiermark time out, even for tiny boxes);
// lifts just across the border are then in two packs, drawn exactly on top of each other
const query = (s, bb, noArea = false) => { const f = bb ? (noArea ? `(${bb.join(',')})` : `(area.a)(${bb.join(',')})`) : '(area.a)'; return `[out:json][timeout:900][maxsize:1073741824];
${noArea ? '' : areaOf(s.code)}
(
  way["aerialway"~"^(${LIFTS.join('|')})$"]${f};
  way["piste:type"="downhill"]${f};
  way["railway"="funicular"]${f};
);
out geom qt;`; };
// states downloaded in parts (south, west, north, east boxes covering the state)
const PARTS = {
  stmk: [[46.60, 13.50, 47.30, 14.70], [46.60, 14.70, 47.30, 16.20], [47.30, 13.50, 47.90, 14.70], [47.30, 14.70, 47.90, 15.40], [47.30, 15.40, 47.90, 16.20]],
  // Friuli-Venezia Giulia timed out twice as one answer (16.12.2026): the plain, then the mountains west and east
  'it-fvg': [[45.55, 12.30, 46.15, 13.95], [46.15, 12.30, 46.70, 13.10], [46.15, 13.10, 46.70, 13.95]],
};
// only some states: ONLY=stmk,ktn (the others keep their last files)
const ONLY = (process.env.ONLY || '').split(',').map(x => x.trim()).filter(Boolean);
async function download(s, last) {
  if (!PARTS[s.id]) {
    const f = fresh(`ski-${s.id}`);
    if (f) { console.log(`[ski-${s.id}] using the download from ${fs.statSync(f).mtime.toISOString().slice(0, 10)}`); return JSON.parse(fs.readFileSync(f, 'utf8')); }
    return overpass(`ski-${s.id}`, query(s), false, 1, !last);
  }
  const seen = new Set(), elements = [];
  for (const [k, bb] of PARTS[s.id].entries()) {
    if (k && !FROM && !timeUp() && !fresh(`ski-${s.id}-${k + 1}`)) await sleep(20000);
    let got;
    try { got = await part(s, `ski-${s.id}-${k + 1}`, bb, 0); }
    catch (e) { console.warn(`::warning::[ski-${s.id}-${k + 1}] could not be downloaded (${e.message.slice(0, 60)}); ${s.name} is built without this box`); continue; }   // the rest of the state is still shown
    for (const e of got.elements) if (!seen.has(e.type + e.id)) { seen.add(e.type + e.id); elements.push(e); }
  }
  if (!elements.length) throw new Error('empty result');
  return { elements };
}
// one box of a state. A box that keeps timing out (Steiermark around Eisenerz/Hochschwab) is split into four smaller
// boxes, and those again if needed (up to 2 times), instead of skipping the whole state.
async function part(s, name, bb, depth) {
  // a box downloaded in the last 6 days is reused (saves asking the busy servers again for what we already have)
  const saved = path.join(RAW, `${name}.json`);
  if (!FROM && fs.existsSync(saved) && Date.now() - fs.statSync(saved).mtimeMs < REUSE_MS && process.env.FRESH !== '1') {
    console.log(`[${name}] using the download from ${new Date(fs.statSync(saved).mtimeMs).toISOString().slice(0, 10)}`);
    return JSON.parse(fs.readFileSync(saved, 'utf8'));
  }
  if (FROM && fs.existsSync(path.join(FROM, `${name}.json`))) return overpass(name, query(s, bb, depth > 0), true);
  try { return await overpass(name, query(s, bb, depth > 0), true, depth < 2 ? 1 : 3, depth < 2); }
  catch (e) {
    if (timeUp() && fs.existsSync(saved)) return JSON.parse(fs.readFileSync(saved, 'utf8'));
    if (depth >= 2 || timeUp()) throw e;
    console.warn(`[${name}] failed (${e.message.slice(0, 60)}); splitting it into 4 smaller boxes`);
    const [a0, o0, a1, o1] = bb, am = +((a0 + a1) / 2).toFixed(3), om = +((o0 + o1) / 2).toFixed(3);
    const out = [];
    try {
      for (const [i, sub] of [[a0, o0, am, om], [a0, om, am, o1], [am, o0, a1, om], [am, om, a1, o1]].entries()) {
        if (!FROM) await sleep(20000);
        out.push(...(await part(s, `${name}-${i + 1}`, sub, depth + 1)).elements);
      }
    } catch (e2) {   // the smaller boxes failed too: the last download of the whole box, if there is one
      if (fs.existsSync(saved)) { console.warn(`::warning::[${name}] Overpass unavailable; using the last download.`); return JSON.parse(fs.readFileSync(saved, 'utf8')); }
      throw e2;
    }
    if (!FROM) { fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(saved, JSON.stringify({ elements: out })); }   // reused next time like a normal box
    return { elements: out };
  }
}

// rounds: how often all servers are tried; noCache: fail instead of falling back to an old download (the box is split then)
async function overpass(name, q, part = false, rounds = 3, noCache = false) {
  if (FROM) return JSON.parse(fs.readFileSync(path.join(FROM, `${name}.json`), 'utf8'));
  let lastErr = new Error('download time used up, left for the next run');
  const empty = new Set();   // servers that answered properly, but with nothing
  for (let attempt = 0; attempt < rounds && !timeUp(); attempt++) {
    for (const url of OVERPASS_ENDPOINTS) {
      if (timeUp()) break;
      try {
        console.log(`[${name}] querying ${url} …`);
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'get-around-map/1.0 ski (GitHub Actions)' }, body: 'data=' + encodeURIComponent(q) });
        const txt = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt.slice(0, 120)}`);
        const json = JSON.parse(txt);
        if (json.remark && /error|timeout|timed out/i.test(json.remark)) throw new Error(json.remark);
        // one empty answer can be a server fault (Tirol came back empty once); two servers saying the same means that the
        // region has no lifts or slopes (Prague, the Hungarian plain)
        if (!json.elements?.length && !part) { empty.add(url); if (empty.size < 2) throw new Error('empty result'); }
        fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(path.join(RAW, `${name}.json`), txt);
        console.log(`[${name}] ${(txt.length / 1e6).toFixed(1)} MB, ${json.elements.length} elements`);
        return json;
      } catch (e) { lastErr = e; console.warn(`[${name}] ${url} failed: ${e.message.slice(0, 160)}`); }
    }
    if (attempt < rounds - 1) await sleep(60000 * (attempt + 1));
  }
  const cached = path.join(RAW, `${name}.json`);
  if (!noCache && fs.existsSync(cached)) { console.warn(`::warning::[${name}] Overpass unavailable (${lastErr?.message.slice(0, 80)}); using the last download.`); return JSON.parse(fs.readFileSync(cached, 'utf8')); }
  throw lastErr;
}

// Douglas–Peucker in metres, then Google polyline encoding (precision 5, as the transit data)
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const o = pts[0], kx = 111320 * Math.cos(o[0] * Math.PI / 180), ky = 110540;
  const xy = pts.map(p => [(p[1] - o[1]) * kx, (p[0] - o[0]) * ky]), keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let best = 0, bi = -1; const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (xy[i][0] - ax) - dx * (xy[i][1] - ay)) / L; if (d > best) { best = d; bi = i; } }
    if (best > tol) { keep[bi] = 1; st.push([a, bi], [bi, b]); } }
  return pts.filter((_, i) => keep[i]);
}
function encode(pts) {
  let out = '', pl = 0, po = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [a, o] of pts) { const la = Math.round(a * 1e5), lo = Math.round(o * 1e5); out += enc(la - pl) + enc(lo - po); pl = la; po = lo; }
  return out;
}

fs.mkdirSync(OUT, { recursive: true });
const manifest = { generated: new Date().toISOString(), source: 'OpenStreetMap contributors (ODbL), via Overpass API', packs: [] };
let first = true;
// a state that is not downloaded this time keeps its last file
function keepLast(s) { const m = path.join(OUT, `${s.id}.meta.json`); if (fs.existsSync(path.join(OUT, `${s.id}.json`)) && fs.existsSync(m)) manifest.packs.push(JSON.parse(fs.readFileSync(m, 'utf8'))); }
// states without a file first, so that new regions at the end of the list get their turn before the time is used up
const has = s => fs.existsSync(path.join(OUT, `${s.id}.meta.json`));
// (each is asked once in turn; the ones that failed get more turns at the end, so one busy
// region does not use up the time. From the third turn on with a longer wait: on 23.12.2026 all servers were busy for half an
// hour and the four new regions had used up their turns)
const MAX_TURNS = 12;
const queue = [...STATES].sort((a, b) => has(a) - has(b)), turns = new Map();
for (let i = 0; i < queue.length; i++) {
  const s = queue[i], turn = (turns.get(s.id) || 0) + 1; turns.set(s.id, turn);
  if (ONLY.length && !ONLY.includes(s.id)) {   // keep the last file of this state
    keepLast(s); continue;
  }
  if (FROM && !fs.existsSync(path.join(FROM, `ski-${s.id}.json`)) && !PARTS[s.id]) continue;
  if (!FROM && !first && !timeUp() && !fresh(`ski-${s.id}`) && !PARTS[s.id]) await sleep(30000);
  first = false;
  let j;
  try { j = await download(s, turn === MAX_TURNS || timeUp()); }
  catch (e) {
    if (turn < MAX_TURNS && !FROM && !timeUp()) { queue.push(s); if (turn >= 2) await sleep(150000); continue; }
    console.warn(`::warning::Ski data for ${s.name} could not be downloaded (${e.message.slice(0, 80)}); skipped.`);  keepLast(s); continue; }
  if (!j.elements.length) {   // no lifts or slopes here: noted in the meta file, not listed for the map; data we already have is kept
    if (fs.existsSync(path.join(OUT, `${s.id}.json`))) { console.warn(`::warning::${s.name} came back without lifts or slopes; keeping the last data.`); keepLast(s); }
    else { fs.writeFileSync(path.join(OUT, `${s.id}.meta.json`), JSON.stringify({ id: s.id, name: s.name, lifts: 0, slopes: 0 })); console.log(`${s.name}: no lifts or slopes`); }
    continue;
  }
  const lifts = [], slopes = [];
  let bb = [90, 180, -90, -180];
  for (const w of j.elements) {
    if (w.type !== 'way' || !w.geometry || w.geometry.length < 2) continue;
    const t = w.tags || {}, ll = w.geometry.map(g => [g.lat, g.lon]);
    for (const [a, o] of ll) bb = [Math.min(bb[0], a), Math.min(bb[1], o), Math.max(bb[2], a), Math.max(bb[3], o)];
    const name = t.name || t.ref || '';
    if (t.aerialway && LIFTS.includes(t.aerialway) || t.railway === 'funicular') {
      lifts.push({ p: encode(simplify(ll, 2)), t: t.aerialway || 'funicular', ...(name ? { n: name } : {}) });
    } else if (t['piste:type'] === 'downhill') {
      const closed = ll.length > 3 && ll[0][0] === ll[ll.length - 1][0] && ll[0][1] === ll[ll.length - 1][1];
      const area = closed && (t.area === 'yes' || !!t.landuse || !!t.natural);
      const d = DIFF[t['piste:difficulty']] ?? 9;
      // a closed outline is simplified in two halves (start = end would collapse it)
      const m = ll.length >> 1, pts = area ? [...simplify(ll.slice(0, m + 1), 4), ...simplify(ll.slice(m), 4).slice(1)] : simplify(ll, 2.5);
      slopes.push({ p: encode(pts), d, ...(area ? { a: 1 } : {}), ...(name ? { n: name } : {}) });
    }
  }
  const meta = { id: s.id, name: s.name, file: `${s.id}.json`, lifts: lifts.length, slopes: slopes.length, bbox: bb.map(v => +v.toFixed(4)) };
  fs.writeFileSync(path.join(OUT, `${s.id}.json`), JSON.stringify({ lifts, slopes }));
  fs.writeFileSync(path.join(OUT, `${s.id}.meta.json`), JSON.stringify(meta));
  manifest.packs.push(meta);
  console.log(`${s.name}: ${lifts.length} lifts, ${slopes.length} slopes, ${(fs.statSync(path.join(OUT, `${s.id}.json`)).size / 1e6).toFixed(2)} MB`);
}
const order = new Map(STATES.map((s, i) => [s.id, i]));
manifest.packs.sort((a, b) => order.get(a.id) - order.get(b.id));
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
