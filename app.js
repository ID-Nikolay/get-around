// Get Around — map app
// No wrapping block: ski.js and journey.js use this file's globals (map, $, esc, store, lines, cats, showStation …).
// ubahn = Metro, sbahn = Suburban railway, lightrail = Light rail (Stadtbahn); labels come from the data (config.mjs)
const CAT_ORDER = ['coach', 'bus', 'tram', 'lightrail', 'rail', 'airport', 'sbahn', 'ubahn']; // bottom → top
const CAT_DEFAULT = { coach: false, bus: false, tram: true, lightrail: true, rail: true, airport: true, sbahn: true, ubahn: true };
const CAT_MINZOOM = { coach: 9, bus: 12, tram: 11, lightrail: 8, rail: 7, airport: 8, sbahn: 8, ubahn: 10 };   // light rail from 8: Badner Bahn, Citybahn Waidhofen
const CAT_WIDTH = { coach: .6, bus: .6, tram: .75, lightrail: 1.05, rail: 1, airport: 1, sbahn: 1, ubahn: 1.15 };
const RAPID = new Set(['rail', 'airport', 'sbahn', 'ubahn', 'lightrail']);

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem('ga:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('ga:' + k, JSON.stringify(v)); } catch {} } };

// ---------- map ----------
const map = L.map('map', { zoomControl: false, preferCanvas: true, minZoom: 5, maxZoom: 18 }).setView(store.get('view', [48.2085, 16.3726]).slice(0, 2), store.get('view', [0, 0, 12])[2] || 12);
L.control.zoom({ position: 'bottomright' }).addTo(map);
// One background map for all of Europe, so Austria and its neighbours look the same: OpenStreetMap's own map,
// turned grey (style.css) so the transit lines stay in front.
const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const BASES = { light: OSM, dark: OSM };
const ATTR = 'Map &amp; lines &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
let baseLayer = null;
function setBase(name) {
  if (baseLayer) map.removeLayer(baseLayer);
  baseLayer = BASES[name] ? L.tileLayer(BASES[name], { attribution: ATTR, maxZoom: 19, maxNativeZoom: 19, className: 'base-' + name }).addTo(map) : null;
  if (!baseLayer) map.attributionControl.addAttribution('Lines &copy; OpenStreetMap contributors');
  document.documentElement.classList.toggle('map-dark', name === 'dark');
  document.querySelectorAll('[data-base]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.base === name)));
  store.set('base', name);
}

// panes & canvas renderers so categories stack correctly
const renderers = {};
CAT_ORDER.forEach((c, i) => { map.createPane('p-' + c).style.zIndex = 410 + i; renderers[c] = L.canvas({ pane: 'p-' + c, tolerance: 6 }); });
map.createPane('p-focus').style.zIndex = 430;
map.createPane('p-stations').style.zIndex = 440;
const focusRenderer = L.canvas({ pane: 'p-focus' });
const stationRenderer = L.canvas({ pane: 'p-stations', tolerance: 4 });

// ---------- data ----------
let manifest = null, lines = [], cats = {};
const packs = new Map();   // id → {groups, segments(decoded), stations}
let stations = [];         // merged across packs
let enabled = Object.assign({}, CAT_DEFAULT, store.get('enabled', {}));

function decode(str) {
  const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let b, s = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); }
  return out;
}

async function getJSON(url, onBytes) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  if (!onBytes || !res.body) return res.json();
  const reader = res.body.getReader(); const parts = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; onBytes(n); }
  return JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
}
const mb = n => (n / 1e6).toFixed(1) + ' MB';

// One colour for every suburban railway, like Vienna's S-Bahn (SBAHN_COLOUR in scripts/config.mjs, 15.12.2026); only fixed
// exceptions (the S80's light purple) keep theirs. The build does the same — this also covers data built before that:
// S-Bahn groups are given the one colour and segments carrying several of them get one stroke with all their lines.
const SBAHN_COLOUR = '#159dd9', SBAHN_KEEP = new Set(['#b39ddb']);
function unifyColours(raw) {
  const to = raw.groups.map((g, i) => i), first = new Map();
  raw.groups.forEach((g, i) => {
    if (g.c === 'sbahn' && !SBAHN_KEEP.has(g.col)) g.col = SBAHN_COLOUR;
    const k = g.c + '|' + g.col; if (first.has(k)) to[i] = first.get(k); else first.set(k, i);
  });
  if (to.every((v, i) => v === i)) return;
  for (const s of raw.segments) {
    const m = new Map();
    for (const [g, ls] of s.s) { const t = to[g]; if (!m.has(t)) m.set(t, new Set()); ls.forEach(l => m.get(t).add(l)); }
    s.s = [...m].map(([g, ls]) => [g, [...ls]]);
  }
}

async function loadPack(id) {
  if (packs.has(id)) return packs.get(id);
  const meta = manifest.packs.find(p => p.id === id);
  const raw = await getJSON('data/' + meta.file, n => setStatus(`Loading ${meta.label}… ${mb(n)}${meta.bytes ? ' of ' + mb(meta.bytes) : ''}`));
  for (const g of raw.groups) if (g.c === 'lokalbahn') g.c = 'lightrail';   // older data (see init)
  unifyColours(raw);
  const pack = { id, groups: raw.groups, segments: raw.segments.map(s => ({ ll: decode(s.p), s: s.s })), stations: raw.stations };
  packs.set(id, pack);
  prepareSegments(pack);
  pack.segments.forEach(seg => {
    seg.pack = pack; seg.lines = new Set(seg.s.flatMap(([, ls]) => ls));
    let a0 = 90, o0 = 180, a1 = -90, o1 = -180;
    for (const [a, o] of seg.ll) { if (a < a0) a0 = a; if (a > a1) a1 = a; if (o < o0) o0 = o; if (o > o1) o1 = o; }
    seg.bb = [a0, o0, a1, o1];
  });
  indexSegments(pack);
  mergeStations(pack);
  projEpoch++;
  return pack;
}

// stations from several packs: same name key within 600 m → one station.
// Also one station: stops within 300 m where one name is the start of the other — the bus hub "Krems Bahnhof" (key "krems")
// and the train station "Krems an der Donau"; the name of the station with the more important lines is kept.
const stationsByKey = new Map();
const distM = (a, b) => { const k = Math.PI / 180, x = (b.o - a.o) * k * Math.cos(a.a * k), y = (b.a - a.a) * k; return Math.hypot(x, y) * 6371000; };
function near(a, b) { return distM(a, b) < 600; }
const stnGrid = new Map(), SG = 0.005;   // ~500 m cells
const gridKey = (a, o) => Math.floor(a / SG) + ',' + Math.floor(o / SG);
// b is a (the same place) with a place qualifier or a station word added: "krems" → "krems an der donau", "gmünd" → "gmünd nö",
// "flughafen wien" → "flughafen wien busterminal" — but not "krems" → "krems dreifaltigkeitsplatz" (another stop)
const SAME_PLACE = /^(?=\S)(?:(?:an der|an dem|am|bei|in der|im|ob der) \S+)?\s*(?:nö|noe)?\s*(?:\S*növog\S*|bahnhof\S*|busbahnhof|bf|bus|busterminal|terminal|vorplatz|\/?p\+r)?$/;
const prefixOf = (a, b) => a !== b && b.startsWith(a + ' ') && SAME_PLACE.test(b.slice(a.length + 1));
// Stops around a station all carry a station word, but in many forms: "Graz Hauptbahnhof" (trains), "Hauptbahnhof",
// "Hauptbahnhof Graz", "Daungasse/Hauptbahnhof" (trams, buses), "Wels Hauptbahnhof B3", "Bahnhof, Steig 3b" — within
// 350 m (Hauptbahnhof/Hbf on both) or 250 m (Bahnhof/Bf) they are one station. "Bahnhofstraße" is not a station word.
const HUB_H = /\b(hauptbahnhof|hbf)\b/i, HUB_B = /\b(bahnhof|bf)\b/i;
const hubWord = n => HUB_H.test(n) ? 'H' : HUB_B.test(n) ? 'B' : null;
// The same stop under two names: "Oed" / "Linz Oed", "Leonding" / "Leonding Lokalbahn", "Meixnerkreuzung" / "Meixnerkreuzung (B139)",
// "Traun" / "Traun Bahnhof (Vorplatz)" — once notes in brackets and station words are left out, one name's words are all in
// the other's (within 150 m); and any two stops within 50 m are one place ("Mühlkreisbahnhof" / "Linz Urfahr").
const STOP_WORDS = /^(bahnhof|bahnhst|bf|hbf|bahnhaltestelle|haltestelle|hst|lokalbahn|vorplatz|bus|busbahnhof|terminal|wien|u|s|s-bahn|u-bahn)$/;
const coreWords = n => String(n || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[\s,/\-–]+/).filter(w => w && !STOP_WORDS.test(w));
function sameStop(t, s) {
  const d = distM(t, s);
  if (d < 50) return true;
  if (d >= 150) return false;
  const a = coreWords(t.n0 || t.n), b = coreWords(s.n);
  if (!a.length || !b.length) return false;
  const [x, y] = a.length <= b.length ? [a, b] : [b, a];
  return x.some(w => w.length >= 4) && x.every(w => y.includes(w));
}
function sameHub(t, s) {
  const a = hubWord(t.n0 || t.n), b = hubWord(s.n);
  return !!(a && b) && distM(t, s) < (a === 'H' && b === 'H' ? 350 : 250);
}
const stnRank = s => Math.max(0, ...s.l.map(li => CAT_ORDER.indexOf(lines[li]?.c)));
function mergeStations(pack) {
  for (const s of pack.stations) {
    const list = stationsByKey.get(s.k) || []; stationsByKey.set(s.k, list);
    let hit = list.find(t => near(t, s));
    if (!hit) {
      const gi = Math.floor(s.a / SG), gj = Math.floor(s.o / SG);
      for (let di = -1; di <= 1 && !hit; di++) for (let dj = -1; dj <= 1 && !hit; dj++)
        hit = (stnGrid.get((gi + di) + ',' + (gj + dj)) || []).find(t => ((prefixOf(t.k, s.k) || prefixOf(s.k, t.k)) && distM(t, s) < 300) || sameHub(t, s) || sameStop(t, s));
      if (hit && stnRank(s) > stnRank(hit)) hit.n = s.n;
    }
    if (hit) { s.l.forEach(l => { if (!hit.l.includes(l)) hit.l.push(l); }); }
    else {
      const t = { n: s.n, n0: s.n, k: s.k, a: s.a, o: s.o, l: s.l.slice() }; list.push(t); stations.push(t);
      const g = gridKey(t.a, t.o); if (!stnGrid.has(g)) stnGrid.set(g, []); stnGrid.get(g).push(t);
    }
  }
}


// segment ends closer than 20 m are one junction (merged tracks do not always end on the exact same point);
// returns Map(seg → [junction at ll[0], junction at ll[last]])
function clusterEnds(segs) {
  const kx = Math.cos(48.2 * Math.PI / 180), G = 0.0003;
  const ends = [], grid = new Map(), parent = [];
  const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
  segs.forEach(seg => { for (const p of [seg.ll[0], seg.ll[seg.ll.length - 1]]) {
    const i = ends.length; ends.push(p); parent.push(i);
    const gi = Math.floor(p[0] / G), gj = Math.floor(p[1] / G);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const j of grid.get((gi + di) + ',' + (gj + dj)) || [])
      if (Math.hypot((ends[j][1] - p[1]) * kx, ends[j][0] - p[0]) * 111000 < 20) parent[find(i)] = find(j);
    const key = gi + ',' + gj; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i);
  } });
  const endKey = new Map(); segs.forEach((seg, n) => endKey.set(seg, [find(2 * n), find(2 * n + 1)]));
  return endKey;
}

// ---------- smoothing ----------
// Railway lines merged from several tracks bend where a joining track pulls the centre line sideways (a line joining a
// bundle, a crossover): S-bends and kinks of 10–30 m, which look like spikes once several colours run side by side.
// Railway lines (not trams and buses: they follow streets) are smoothed over about SMOOTH_SIGMA metres along the line,
// straight on through junctions where the line carries on, and never moved more than SMOOTH_MAX metres off the track.
const SMOOTH_CATS = new Set(['rail', 'airport', 'sbahn', 'ubahn', 'lightrail']);
const SMOOTH_SIGMA = 30, SMOOTH_MAX = 20, SMOOTH_STEP = 10;
function smoothSegments(pack, endKey) {
  const segs = pack.segments.filter(s => s.ll.length >= 2 && s.s.every(([g]) => SMOOTH_CATS.has(pack.groups[g].c)));
  if (!segs.length) return;
  const o = segs[0].ll[0], M = 111195, kx = Math.cos(o[0] * Math.PI / 180);
  const toXY = p => [(p[1] - o[1]) * kx * M, (p[0] - o[0]) * M], toLL = p => [o[0] + p[1] / M, o[1] + p[0] / (kx * M)];
  const XY = new Map(segs.map(s => [s, s.ll.map(toXY)]));
  // junctions: where the line carries on (the two railway strokes that continue each other best, bending less than 45°,
  // the biggest bundle first), both sides are smoothed as one line; elsewhere (line ends, trams or buses meeting there)
  // the ends stay where they are. Short pieces with both ends in one junction (crossovers in stations) move with it.
  const J = new Map(), isRail = new Set(segs);
  const jn = k => { if (!J.has(k)) J.set(k, { inc: [], inner: [], other: false }); return J.get(k); };
  pack.segments.forEach(s => { const [k0, k1] = endKey.get(s);
    if (!isRail.has(s)) { jn(k0).other = jn(k1).other = true; return; }
    if (k0 === k1) { jn(k0).inner.push(s); return; }
    jn(k0).inc.push({ seg: s, end: 0 }); jn(k1).inc.push({ seg: s, end: 1 });
  });
  const ptsFrom = (e, n) => { const P = XY.get(e.seg); return e.end === 0 ? P.slice(0, n) : P.slice(-n).reverse(); };   // from the junction outwards
  for (const j of J.values()) {
    j.thru = null;
    if (j.other || j.inc.length < 2) continue;
    const away = e => { const [a, b] = ptsFrom(e, 2), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
    let best = null, bv = 0;
    for (let a = 0; a < j.inc.length; a++) for (let b = a + 1; b < j.inc.length; b++) {
      const u = away(j.inc[a]), v = away(j.inc[b]), c = u[0] * v[0] + u[1] * v[1];
      const score = c - (j.inc[a].seg.s.length + j.inc[b].seg.s.length) * 1e-3;
      if (c < -0.707 && (best == null || score < bv)) { best = [j.inc[a], j.inc[b]]; bv = score; }
    }
    j.thru = best;
  }
  // the line beyond one end of seg where it carries on, from the junction outwards, up to `len` metres
  const beyond = (seg, end, len) => {
    const j = J.get(endKey.get(seg)[end]);
    if (!j.thru || !j.thru.some(x => x.seg === seg && x.end === end)) return [];
    const P = ptsFrom(j.thru.find(x => !(x.seg === seg && x.end === end)), Infinity), out = []; let d = 0;
    for (let i = 1; i < P.length && d < len; i++) { d += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); out.push(P[i]); }
    return out;
  };
  const W = 3 * SMOOTH_SIGMA, out = new Map();
  for (const seg of segs) {
    const [k0, k1] = endKey.get(seg); if (k0 === k1) continue;
    const own = XY.get(seg);
    let head = beyond(seg, 0, W + SMOOTH_STEP), tail = beyond(seg, 1, W + SMOOTH_STEP);
    // an end where the line does not carry on stays put; the line is mirrored beyond it (so the average is not pulled back)
    const pinH = !head.length, pinT = !tail.length;
    const mirror = (from, len) => { const out = [], q = from[0]; let d = 0; for (let i = 1; i < from.length && d < len; i++) { d += Math.hypot(from[i][0] - from[i - 1][0], from[i][1] - from[i - 1][1]); out.push([2 * q[0] - from[i][0], 2 * q[1] - from[i][1]]); } return out; };
    if (pinH) head = mirror(own, W + SMOOTH_STEP);
    if (pinT) tail = mirror(own.slice().reverse(), W + SMOOTH_STEP);
    head.reverse();
    const P = [...head, ...own, ...tail];
    // nothing to do where the line bends gently everywhere (no turn sharper than 12° between neighbouring points)
    let sharp = false;
    for (let i = 1; i < P.length - 1 && !sharp; i++) {
      const ux = P[i][0] - P[i - 1][0], uy = P[i][1] - P[i - 1][1], vx = P[i + 1][0] - P[i][0], vy = P[i + 1][1] - P[i][1];
      const l = Math.hypot(ux, uy) * Math.hypot(vx, vy); if (l && (ux * vx + uy * vy) / l < 0.978) sharp = true;
    }
    if (!sharp) continue;
    const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const a0 = cum[head.length], a1 = cum[head.length + own.length - 1], total = cum[cum.length - 1];
    if (a1 - a0 < 1) continue;
    const at = s => {   // the point at arc length s
      let lo = 1, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid + 1; else hi = mid; }
      const i = lo, t = cum[i] > cum[i - 1] ? Math.max(0, Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1]))) : 0;
      return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t];
    };
    // resampled every SMOOTH_STEP metres, then each point the Gaussian-weighted average of the line around it
    const n = Math.max(1, Math.round(total / SMOOTH_STEP)), st = total / n, S = [];
    for (let i = 0; i <= n; i++) S.push(at(i * st));
    const sm = s => {
      const c = s / st, i0 = Math.max(0, Math.ceil(c - W / st)), i1 = Math.min(n, Math.floor(c + W / st));
      let x = 0, y = 0, w = 0;
      for (let i = i0; i <= i1; i++) { const k = Math.exp(-(((i - c) * st) ** 2) / (2 * SMOOTH_SIGMA ** 2)); x += S[i][0] * k; y += S[i][1] * k; w += k; }
      const p = at(s); let dx = x / w - p[0], dy = y / w - p[1];
      const d = Math.hypot(dx, dy); if (d > SMOOTH_MAX) { dx *= SMOOTH_MAX / d; dy *= SMOOTH_MAX / d; }
      // ends that stay put: the smoothing fades in over 2 σ (a branch's end is then moved to its junction, below)
      let f = 1; if (pinH) f = Math.min(f, (s - a0) / (2 * SMOOTH_SIGMA)); if (pinT) f = Math.min(f, (a1 - s) / (2 * SMOOTH_SIGMA));
      f = Math.max(0, Math.min(1, f));
      return [p[0] + dx * f, p[1] + dy * f];
    };
    // the own part on the resampling grid (weights from a table), plus its two exact ends
    const K = []; for (let i = 0; i * st <= W; i++) K.push(Math.exp(-((i * st) ** 2) / (2 * SMOOTH_SIGMA ** 2)));
    const r = K.length - 1, Q = [sm(a0)];
    for (let i = Math.floor(a0 / st) + 1; i * st < a1 - 1e-6; i++) {
      if (i * st <= a0 + 1e-6) continue;
      let x = 0, y = 0, w = 0;
      for (let k = Math.max(0, i - r); k <= Math.min(n, i + r); k++) { const g = K[Math.abs(k - i)]; x += S[k][0] * g; y += S[k][1] * g; w += g; }
      let dx = x / w - S[i][0], dy = y / w - S[i][1];
      const d = Math.hypot(dx, dy); if (d > SMOOTH_MAX) { dx *= SMOOTH_MAX / d; dy *= SMOOTH_MAX / d; }
      const s = i * st; let f = 1;
      if (pinH) f = Math.min(f, (s - a0) / (2 * SMOOTH_SIGMA)); if (pinT) f = Math.min(f, (a1 - s) / (2 * SMOOTH_SIGMA));
      f = Math.max(0, Math.min(1, f));
      Q.push([S[i][0] + dx * f, S[i][1] + dy * f]);
    }
    Q.push(sm(a1));
    out.set(seg, Q);
  }
  // all ends at a junction where the line carries on go to one point (the first smoothed one), branches easing into it
  for (const j of J.values()) {
    if (!j.thru) continue;
    for (const e of j.inc) if (!out.has(e.seg)) out.set(e.seg, XY.get(e.seg).map(p => p.slice()));   // not smoothed itself
    const e0 = j.thru[0], Q0 = out.get(e0.seg);
    const target = e0.end === 0 ? Q0[0] : Q0[Q0.length - 1], was = ptsFrom(e0, 1)[0];
    for (const s of j.inner) out.set(s, XY.get(s).map(p => [p[0] + target[0] - was[0], p[1] + target[1] - was[1]]));
    for (const e of j.inc) {
      const Q = out.get(e.seg); if (!Q) continue;
      const end = e.end === 0 ? Q[0] : Q[Q.length - 1], dx = target[0] - end[0], dy = target[1] - end[1];
      if ((!dx && !dy) || Math.hypot(dx, dy) > SMOOTH_MAX) continue;   // ends farther apart (big stations) stay as they are
      const L = 2 * SMOOTH_SIGMA; let d = 0;
      for (let i = 0; i < Q.length; i++) {
        const q = e.end === 0 ? Q[i] : Q[Q.length - 1 - i];
        if (i) { const p = e.end === 0 ? Q[i - 1] : Q[Q.length - i]; d += Math.hypot(q[0] - p[0], q[1] - p[1]); }
        if (d >= L) break;
        const f = 1 - d / L; q[0] += dx * f; q[1] += dy * f;
      }
    }
  }
  // thinned out again: points closer than 1 m to the line through their neighbours are left out
  for (const [seg, Q] of out) seg.ll = simplify(Q, 1).map(toLL);
}
// Douglas–Peucker (points in metres)
function simplify(P, tol) {
  if (P.length < 3) return P;
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, bd = tol;
    const dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], l = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const d = l ? Math.abs((P[i][0] - P[a][0]) * dy - (P[i][1] - P[a][1]) * dx) / l : Math.hypot(P[i][0] - P[a][0], P[i][1] - P[a][1]);
      if (d > bd) { bd = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return P.filter((_, i) => keep[i]);
}

// ---------- side-by-side order ----------
// Strokes drawn side by side are offset relative to the direction a segment is stored in, so
// (1) connected segments are turned to run the same way (otherwise colours swap sides at the joint), and
// (2) the colours are ordered by where each line goes next: a line that turns off to the left is drawn
//     on the left, so lines never cross each other where they part.
function prepareSegments(pack) {
  const segs = pack.segments, at = new Map(), kx = Math.cos(48.2 * Math.PI / 180);
  const endKey = clusterEnds(segs);
  smoothSegments(pack, endKey);
  const head = seg => endKey.get(seg)[seg.rev ? 1 : 0], tail = seg => endKey.get(seg)[seg.rev ? 0 : 1];
  const add = (k, seg) => { let l = at.get(k); if (!l) at.set(k, l = []); if (!l.includes(seg)) l.push(seg); };
  segs.forEach(seg => { seg.gs = new Set(seg.s.map(([g]) => g)); add(head(seg), seg); add(tail(seg), seg); });
  const shared = (a, b) => { let n = 0; a.gs.forEach(g => { if (b.gs.has(g)) n++; }); return n; };
  // (1) orientation: walk outwards from the longest segments, continuing each one head-to-tail
  const seen = new Set();
  for (const s0 of [...segs].sort((a, b) => b.ll.length - a.ll.length)) {
    if (seen.has(s0)) continue;
    seen.add(s0); const queue = [s0];
    while (queue.length) {
      const S = queue.shift();
      for (const [k, wantHead] of [[tail(S), true], [head(S), false]]) {
        const nb = (at.get(k) || []).filter(T => !seen.has(T) && shared(T, S) > 0).sort((a, b) => shared(b, S) - shared(a, S));
        for (const T of nb) {
          if (head(T) === tail(T)) { seen.add(T); continue; }
          if ((wantHead && head(T) !== k) || (!wantHead && tail(T) !== k)) { T.ll.reverse(); T.rev = !T.rev; }
          seen.add(T); queue.push(T);
        }
      }
    }
  }
  // (2) order
  const dir = (ll, fromEnd) => { // unit direction of travel, measured over ~30 m, leaving the start / arriving at the end
    const n = ll.length, p0 = fromEnd ? ll[n - 1] : ll[0];
    let q = p0;
    for (let i = 1; i < n; i++) { q = fromEnd ? ll[n - 1 - i] : ll[i]; if (Math.hypot((q[1] - p0[1]) * kx, q[0] - p0[0]) * 111000 > 30) break; }
    let x = (q[1] - p0[1]) * kx, y = q[0] - p0[0]; if (fromEnd) { x = -x; y = -y; }
    const l = Math.hypot(x, y) || 1; return [x / l, y / l];
  };
  const leaving = (T, k) => head(T) === k ? { d: dir(T.ll, false), next: tail(T), arrive: dir(T.ll, true) } : { d: dir(T.ll, true).map(v => -v), next: head(T), arrive: dir(T.ll, false).map(v => -v) };
  const turn = (u, v) => Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]); // > 0 = left
  // follow g and h from one end of S until they part; > 0 when g turns off further left than h
  function part(S, forward, g, h) {
    let cur = S, k = forward ? tail(S) : head(S), d = forward ? dir(S.ll, true) : dir(S.ll, false).map(v => -v);
    for (let step = 0; step < 40; step++) {
      const cands = (at.get(k) || []).filter(T => T !== cur);
      const pick = (a, b) => cands.find(T => T.gs.has(a) && T.gs.has(b)) || cands.find(T => T.gs.has(a));
      const Tg = pick(g, h), Th = pick(h, g);
      if (!Tg && !Th) return 0;
      if (Tg && Tg === Th) { const lv = leaving(Tg, k); cur = Tg; k = lv.next; d = lv.arrive; continue; }
      return (Tg ? turn(d, leaving(Tg, k).d) : 0) - (Th ? turn(d, leaving(Th, k).d) : 0);
    }
    return 0;
  }
  const byDefault = (a, b) => CAT_ORDER.indexOf(pack.groups[a[0]].c) - CAT_ORDER.indexOf(pack.groups[b[0]].c) || pack.groups[a[0]].col.localeCompare(pack.groups[b[0]].col);
  for (const S of segs) {
    if (S.s.length < 2) { S.ord = S.s; continue; }
    const memo = new Map();
    // negative = a drawn left of b (in the direction of travel)
    const cmp = (a, b) => {
      const key = a[0] + '|' + b[0];
      if (!memo.has(key)) { const v = -part(S, true, a[0], b[0]) + part(S, false, a[0], b[0]); memo.set(key, Math.abs(v) > 0.05 ? v : 0); }
      return memo.get(key) || byDefault(a, b);
    };
    // leaflet-polylineoffset puts positive offsets on the left, i.e. the last stroke is the leftmost
    S.ord = S.s.slice().sort(cmp).reverse();
  }
  // (3) one order along a bundle: where a segment carries on into another holding two or more of its lines, those lines
  // keep their order across the joint. Each order above is worked out per segment and can differ from its neighbour's
  // (two lines that part only far away, or not at all), which swapped colours at the joint for no reason (Mannheim
  // S-Bahn, 15.12.2026). The biggest bundles keep their order; the segments next to them take it over, working outwards.
  const fixed = new Set();
  for (const S0 of segs.filter(S => S.ord.length > 1).sort((a, b) => b.ord.length - a.ord.length || b.ll.length - a.ll.length)) {
    if (fixed.has(S0)) continue;
    fixed.add(S0); const queue = [S0];
    while (queue.length) {
      const S = queue.shift();
      for (const [k, atTail] of [[tail(S), true], [head(S), false]]) for (const T of at.get(k) || []) {
        if (T === S || fixed.has(T) || T.ord.length < 2 || head(T) === tail(T)) continue;
        const slots = []; T.ord.forEach(([g], i) => { if (S.gs.has(g)) slots.push(i); });
        if (slots.length < 2) continue;
        const same = atTail ? head(T) === k : tail(T) === k;   // T runs on in S's direction (else its sides are swapped)
        const ref = S.ord.filter(([g]) => T.gs.has(g)).map(([g]) => g); if (!same) ref.reverse();
        const byG = new Map(T.ord.map(e => [e[0], e]));
        T.ord = T.ord.slice(); slots.forEach((i, n) => { T.ord[i] = byG.get(ref[n]); });
        fixed.add(T); queue.push(T);
      }
    }
  }
  // junctions, for joining strokes across segment ends (drawLines → joinOffset)
  pack.at = at;
  for (const S of segs) { S.jh = head(S); S.jt = tail(S); }
}

// ---------- joining side-by-side strokes ----------
// Where a line leaves (or joins) a bundle, its own segment is drawn centred, but inside the bundle it is
// offset to one side, so the two ends would not meet. The segment with fewer strokes eases its offset over
// its first/last few pixels to the line's place in the bigger bundle, so every colour runs on unbroken.
const visOrd = (pack, S) => S.ord.filter(([g]) => groupVisible(pack.groups[g]));
// offset (in stroke widths, in seg's direction) of group g in the biggest bundle at one end of seg; null if none is bigger
function joinOffset(pack, seg, g, n, atTail) {
  const k = atTail ? seg.jt : seg.jh;
  let best = null, bn = n;
  for (const T of pack.at.get(k) || []) {
    if (T === seg || T.jh === T.jt) continue;
    const tv = visOrd(pack, T), j = tv.findIndex(([h]) => h === g);
    if (j < 0 || tv.length <= bn) continue;
    const same = atTail ? T.jh === k : T.jt === k;   // T carries on in seg's direction
    bn = tv.length; best = (same ? 1 : -1) * (j - (tv.length - 1) / 2);
  }
  return best;
}
// the stroke's points, offset sideways by `own` stroke widths, easing to `oh` / `ot` at the head / tail
// (same side convention as leaflet-polylineoffset: positive = right of the direction of travel on screen)
function easedLine(ll, w, own, oh, ot) {
  const z = map.getZoom();
  let P = ll.map(p => map.project(p, z));
  const len = pts => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + pts[i].distanceTo(pts[i - 1])); return c; };
  let cum = len(P); const total = cum[cum.length - 1];
  const R = Math.min(8 * w, total / ((oh != null) + (ot != null) || 1));
  // extra points where the easing ends, so it does not stretch over a long straight
  for (const at of [oh != null ? R : null, ot != null ? total - R : null]) {
    if (at == null || at <= 0 || at >= total) continue;
    const i = cum.findIndex(c => c >= at); if (i <= 0 || cum[i] - at < .5 || at - cum[i - 1] < .5) continue;
    const t = (at - cum[i - 1]) / (cum[i] - cum[i - 1]);
    P.splice(i, 0, L.point(P[i - 1].x + (P[i].x - P[i - 1].x) * t, P[i - 1].y + (P[i].y - P[i - 1].y) * t));
    cum = len(P);
  }
  const off = s => { let o = own; if (oh != null) o += (oh - own) * Math.max(0, 1 - s / R); if (ot != null) o += (ot - own) * Math.max(0, 1 - (total - s) / R); return o * w; };
  const nrm = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); return l ? [-dy / l, dx / l] : null; };
  return P.map((p, i) => {
    const n1 = i > 0 ? nrm(P[i - 1], p) : null, n2 = i < P.length - 1 ? nrm(p, P[i + 1]) : null;
    let nx = (n1 ? n1[0] : 0) + (n2 ? n2[0] : 0), ny = (n1 ? n1[1] : 0) + (n2 ? n2[1] : 0);
    const l = Math.hypot(nx, ny); if (!l) return map.unproject(p, z);
    // mitre: keep the offset width through bends (capped at 2× on sharp corners)
    const k = n1 && n2 ? Math.min(2, 1 / Math.max(.5, (n1[0] * n2[0] + n1[1] * n2[1] + 1) / 2) ** .5) : 1;
    const o = off(cum[i]) * k;
    return map.unproject(L.point(p.x + nx / l * o, p.y + ny / l * o), z);
  });
}

// ---------- drawing ----------
let lineLayers = []; // {pl, cat, offIdx, n, lines}
const lineGroup = L.layerGroup().addTo(map);
const stationGroup = L.layerGroup().addTo(map);
const labelGroup = L.layerGroup().addTo(map);
const focusGroup = L.layerGroup().addTo(map);
let focusLine = null;

const baseWidth = z => z <= 9 ? 1.6 : z <= 11 ? 2.4 : z <= 13 ? 3.4 : z <= 15 ? 4.4 : 5.5;
const catVisible = c => enabled[c] && map.getZoom() >= CAT_MINZOOM[c];
// high-speed lines (Railjet, ICE, TGV … — the wine-red strokes) show from further out than the other trains
const HS_COLOUR = '#7b1e3a', HS_MINZOOM = 5;
const groupVisible = grp => grp.c === 'rail' && grp.col === HS_COLOUR ? enabled.rail && map.getZoom() >= HS_MINZOOM : catVisible(grp.c);

function drawLines() {
  lineGroup.clearLayers(); lineLayers = [];
  const z = map.getZoom();
  for (const pack of packs.values()) {
    for (const seg of pack.segments) {
      // side-by-side order was worked out on load (prepareSegments)
      const vis = seg.ord.filter(([g]) => groupVisible(pack.groups[g]));
      if (!vis.length) continue;
      vis.forEach(([g, ls], i) => {
        const grp = pack.groups[g];
        const w = baseWidth(z) * CAT_WIDTH[grp.c];
        const own = i - (vis.length - 1) / 2;
        // ends that join a bigger bundle ease into this line's place in it
        let oh = joinOffset(pack, seg, g, vis.length, false), ot = joinOffset(pack, seg, g, vis.length, true);
        if (oh != null && Math.abs(oh - own) < .01) oh = null;
        if (ot != null && Math.abs(ot - own) < .01) ot = null;
        const eased = oh != null || ot != null ? () => easedLine(seg.ll, baseWidth(map.getZoom()) * CAT_WIDTH[grp.c], own, oh, ot) : null;
        const pl = L.polyline(eased ? eased() : seg.ll, { renderer: renderers[grp.c], color: grp.col, weight: w, opacity: focusLine == null ? .95 : .18, lineCap: 'round', lineJoin: 'round', offset: eased ? 0 : own * w, smoothFactor: eased ? 0 : 1.2 });
        pl.on('click', e => { L.DomEvent.stop(e); showSegmentInfo(grp, ls, seg, pack); });
        pl.bindTooltip(() => tipFor(grp, ls), { sticky: true, className: 'line-tip', direction: 'top', offset: [0, -6] });
        lineGroup.addLayer(pl);
        lineLayers.push({ pl, cat: grp.c, i, n: vis.length, w: CAT_WIDTH[grp.c], eased });
      });
    }
  }
  drawFocus();
}

function restyle() {
  const z = map.getZoom();
  // categories that appear/disappear at this zoom need a redraw
  const sig = CAT_ORDER.map(catVisible).join() + (enabled.rail && map.getZoom() >= HS_MINZOOM);
  if (sig !== restyle.sig) { restyle.sig = sig; drawLines(); drawStations(); return; }
  for (const L1 of lineLayers) {
    const w = baseWidth(z) * L1.w; L1.pl.setStyle({ weight: w });
    if (L1.eased) L1.pl.setLatLngs(L1.eased()); else L1.pl.setOffset((L1.i - (L1.n - 1) / 2) * w);
  }
  drawStations();
  drawFocus();
}

function bullet(li) {
  const l = lines[li]; if (!l) return '';
  const fg = isLight(l.col) ? '#10223a' : '#fff';
  return `<span class="bullet ${esc(l.c)}" style="background:${esc(l.col)};color:${fg}" title="${esc(l.n)}">${esc(l.r)}</span>`;
}
function isLight(hex) { const n = parseInt(String(hex).slice(1), 16); if (isNaN(n)) return false; const r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 165; }
function tipFor(grp, ls) {
  const sys = [...new Set(ls.map(li => lines[li]?.sy).filter(Boolean))];   // local transport system (bus, tram)
  const label = sys.length ? sys.slice(0, 3).join(', ') + (sys.length > 3 ? ' …' : '') : cats[grp.c]?.label || grp.c;
  const shown = ls.slice(0, 14).map(bullet).join(' ');
  return `<div><b>${esc(label)}</b></div><div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;max-width:260px">${shown}${ls.length > 14 ? ` +${ls.length - 14}` : ''}</div>`;
}

// station drawing
function unitsAt(s) {
  // rail services count as one "line" (they are drawn as one combined network)
  const u = new Set();
  for (const li of s.l) { const l = lines[li]; if (!l || !enabled[l.c]) continue; u.add(l.c === 'rail' ? 'rail' : li); }
  return u;
}
function topCat(s) { let best = null; for (const li of s.l) { const l = lines[li]; if (l && enabled[l.c] && (!best || CAT_ORDER.indexOf(l.c) > CAT_ORDER.indexOf(lines[best].c))) best = li; } return best; }


// ---------- where each line actually runs past a station ----------
// Stations are drawn on the lines, not at the average stop position: every served line is projected
// onto its drawn stroke, lines that cross at the station meet at the crossing, points that touch
// merge into one circle big enough to cover every stroke, and separate points get a connector.
const CELL_LAT = 0.004, CELL_LON = 0.006;
const LINK_MAX = 400;   // metres: longest connector drawn between two parts of one station (Wien Meidling U6 ↔ S-Bahn, Wien Hbf U1 ↔ platforms ~250 m)
const edgeGrid = new Map(); // "i,j" → [[seg, k]]  (edge k = seg.ll[k] → seg.ll[k+1])
let projEpoch = 0;
function indexSegments(pack) {
  for (const seg of pack.segments) {
    for (let k = 0; k < seg.ll.length - 1; k++) {
      const [a1, o1] = seg.ll[k], [a2, o2] = seg.ll[k + 1];
      const i0 = Math.floor(Math.min(a1, a2) / CELL_LAT), i1 = Math.floor(Math.max(a1, a2) / CELL_LAT);
      const j0 = Math.floor(Math.min(o1, o2) / CELL_LON), j1 = Math.floor(Math.max(o1, o2) / CELL_LON);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const key = i + ',' + j; let c = edgeGrid.get(key); if (!c) edgeGrid.set(key, c = []); c.push([seg, k]);
      }
    }
  }
}
// local metres around a station
const metric = s => { const kx = 111320 * Math.cos(s.a * Math.PI / 180), ky = 110540; return { xy: ([a, o]) => [(o - s.o) * kx, (a - s.a) * ky], ll: ([x, y]) => [s.a + y / ky, s.o + x / kx] }; };
function nearestOnLine(s, li) {
  const M = metric(s); let best = null, bd = 400;
  const ci = Math.floor(s.a / CELL_LAT), cj = Math.floor(s.o / CELL_LON);
  const seen = new Set();
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const e of edgeGrid.get((ci + di) + ',' + (cj + dj)) || []) {
    const [seg, k] = e; if (!seg.lines.has(li)) continue;
    if (seen.has(e)) continue; seen.add(e);
    const p = M.xy(seg.ll[k]), q = M.xy(seg.ll[k + 1]);
    const dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(p[0] * dx + p[1] * dy) / l2)) : 0;
    const x = p[0] + t * dx, y = p[1] + t * dy, d = Math.hypot(x, y);
    if (d < bd) { bd = d; best = { ll: M.ll([x, y]), seg, k }; }
  }
  return best;
}
// where two strokes cross near the station (null if they do not)
function crossing(s, A, B) {
  const M = metric(s); let best = null, bd = 140;
  const span = (seg, k) => { const r = []; for (let i = Math.max(0, k - 25); i < Math.min(seg.ll.length - 1, k + 25); i++) r.push([M.xy(seg.ll[i]), M.xy(seg.ll[i + 1])]); return r; };
  const ea = span(A.seg, A.k), eb = span(B.seg, B.k);
  for (const [p, p2] of ea) for (const [q, q2] of eb) {
    const r = [p2[0] - p[0], p2[1] - p[1]], u = [q2[0] - q[0], q2[1] - q[1]];
    const den = r[0] * u[1] - r[1] * u[0];
    const lr = Math.hypot(...r), lu = Math.hypot(...u);
    if (!lr || !lu || Math.abs(den) / (lr * lu) < 0.34) continue; // nearly parallel: not a crossing (< 20°)
    const t = ((q[0] - p[0]) * u[1] - (q[1] - p[1]) * u[0]) / den, v = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
    if (t < 0 || t > 1 || v < 0 || v > 1) continue;
    const x = p[0] + t * r[0], y = p[1] + t * r[1], d = Math.hypot(x, y);
    if (d < bd) { bd = d; best = M.ll([x, y]); }
  }
  return best;
}
function stationGeometry(s) {
  if (s._pe !== projEpoch) { s._pe = projEpoch; s._proj = new Map(); s._cross = new Map(); }
  const pts = [];
  for (const li of s.l) {
    const l = lines[li]; if (!l || !catVisible(l.c)) continue;
    if (!s._proj.has(li)) s._proj.set(li, nearestOnLine(s, li));
    const p = s._proj.get(li); if (p) pts.push({ li, ...p });
  }
  // lines that cross here meet at the crossing; crossings of the most important lines are placed first,
  // a later crossing only joins a line to a point that is already placed if it is right there
  const rank = p => CAT_ORDER.indexOf(lines[p.li].c);
  const pairs = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (pts[i].seg !== pts[j].seg) pairs.push([pts[i], pts[j]]);
  pairs.sort((x, y) => rank(y[0]) + rank(y[1]) - rank(x[0]) - rank(x[1]));
  const M = metric(s), dm = (p, q) => { const a = M.xy(p), b = M.xy(q); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  for (const [A, B] of pairs) {
    if (A.fixed && B.fixed) continue;
    const key = A.li < B.li ? A.li + '|' + B.li : B.li + '|' + A.li;
    if (!s._cross.has(key)) s._cross.set(key, crossing(s, A, B));
    const x = s._cross.get(key); if (!x) continue;
    if (!A.fixed && !B.fixed) { A.ll = B.ll = x; A.fixed = B.fixed = true; }
    else { const [F, U] = A.fixed ? [A, B] : [B, A]; if (dm(F.ll, x) < 25) { U.ll = F.ll; U.fixed = true; } }
  }
  return pts;
}
// half the width of everything drawn on a stroke (side-by-side colours included), in pixels
function bundleHalf(seg, z) {
  let n = 0, w = 0;
  for (const [g] of seg.s) { const grp = seg.pack.groups[g]; if (!groupVisible(grp)) continue; n++; w = Math.max(w, baseWidth(z) * CAT_WIDTH[grp.c]); }
  return n * w / 2;
}

// How important a station is (1 = most). Zoomed out only the important ones are drawn; zooming in adds the rest.
//  1 hubs: long-distance trains (Railjet, IC, EC, Nightjet, WESTbahn …), 2+ U-Bahn lines, or U-Bahn + another rapid mode
//  2 interchanges between rapid modes (S-Bahn, Lokalbahn, CAT, REX/CJX trains), and stations with REX/CJX trains
//  3 other U-Bahn, S-Bahn, Lokalbahn and regional train stops
//  4 tram stops with 2+ lines, 5 other tram stops, 6 bus stops with 2+ lines, 7 other bus stops
// Only lines whose layer is switched on count.
const LONG_TRAIN = /^(RJX?|ICE?|EC|EN|NJ|WB|D)\b/, FAST_REGIONAL = /^(CJX|REX)\b/;
const TIER_ZOOM = { 1: [8, 9], 2: [11, 12], 3: [13, 14], 4: [14, 15], 5: [15, 16], 6: [15, 16], 7: [16, 17] }; // [draw from, label from]
function stationTier(s) {
  const modes = new Set(), other = new Set(); let rapid = 0, ubahn = 0, long = false, fast = false, tram = false;
  for (const li of s.l) {
    const l = lines[li]; if (!l || !enabled[l.c]) continue;
    if (RAPID.has(l.c)) {
      rapid++;
      if (l.c === 'ubahn' || l.c === 'lightrail') ubahn++;   // light rail hubs rank like metro ones
      if (l.c !== 'rail') modes.add(l.c);
      else if (LONG_TRAIN.test(l.r) || FAST_REGIONAL.test(l.r)) { modes.add('rail'); fast = true; long ||= LONG_TRAIN.test(l.r); }
    } else { other.add(li); if (l.c === 'tram') tram = true; }
  }
  if (rapid) {
    if (long || ubahn >= 2 || (ubahn && modes.size >= 2)) return 1;
    if (modes.size >= 2 || fast) return 2;
    return 3;
  }
  if (tram) return other.size >= 2 ? 4 : 5;
  return other.size >= 2 ? 6 : 7;
}

function drawStations() {
  stationGroup.clearLayers(); labelGroup.clearLayers();
  const z = map.getZoom(); const b = map.getBounds().pad(0.2);
  let labels = 0;
  const vis = [];
  for (const s of stations) {
    if (!b.contains([s.a, s.o])) continue;
    const top = topCat(s); if (top == null) continue;
    const cat = lines[top].c; if (!catVisible(cat)) continue;
    const inter = unitsAt(s).size >= 2;
    const rapid = RAPID.has(cat);
    const tier = stationTier(s);
    if (z < TIER_ZOOM[tier][0]) continue;
    vis.push({ s, top, inter, rapid, cat, tier });
  }
  // draw interchanges last so they sit on top
  vis.sort((a, b) => a.inter - b.inter || RAPID.has(a.cat) - RAPID.has(b.cat));
  const r0 = z <= 11 ? 3 : z <= 13 ? 4 : 5;
  for (const v of vis) {
    const { s, inter, top } = v;
    const rMin = v.tier === 1 ? r0 + 3 : inter ? r0 + 2 : r0 - (v.rapid ? 0 : 1);
    const ringW = inter ? 2.6 : 2;
    const ring = inter ? '#111' : lines[top].col;
    const opacity = focusLine == null || s.l.includes(focusLine) ? 1 : .25;
    // points (layer pixels) where the station's lines run, with the half-width of their strokes
    const pts = stationGeometry(s).map(p => ({ P: map.latLngToLayerPoint(p.ll), h: bundleHalf(p.seg, z) }));
    if (!pts.length) pts.push({ P: map.latLngToLayerPoint([s.a, s.o]), h: 0 });
    // stations without an interchange: a small dot on the line, in the line's colour
    if (!inter) {
      const c = L.point(pts.reduce((t, p) => t + p.P.x, 0) / pts.length, pts.reduce((t, p) => t + p.P.y, 0) / pts.length);
      const r = (z <= 13 ? 2 : z <= 15 ? 2.5 : 3) + (v.rapid ? 0.5 : 0), ll = map.layerPointToLatLng(c);
      stationGroup.addLayer(L.circleMarker(ll, { renderer: stationRenderer, radius: r, color: ring, weight: 1.5, fillColor: '#fff', fillOpacity: 1, opacity }).on('click', e => { L.DomEvent.stop(e); showStation(s); }));
      v.anchor = ll; v.r = r + 1;
      continue;
    }
    // points whose circles would touch become one circle
    const parent = pts.map((_, i) => i);
    const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
      if (pts[i].P.distanceTo(pts[j].P) <= Math.max(pts[i].h, rMin) + Math.max(pts[j].h, rMin) + 2) parent[find(i)] = find(j);
    const groups = new Map();
    pts.forEach((p, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); });
    const circles = [...groups.values()].map(g => {
      const c = L.point(g.reduce((t, p) => t + p.P.x, 0) / g.length, g.reduce((t, p) => t + p.P.y, 0) / g.length);
      const r = Math.max(rMin, ...g.map(p => c.distanceTo(p.P) + p.h + ringW / 2 + 1));
      return { c, r, ll: map.layerPointToLatLng(c), n: g.length };
    });
    // connectors: shortest links that join the circles of the station — but none longer than LINK_MAX: parts of a
    // big station farther apart (Wien Hbf's U1/S-Bahn side and its main platforms) keep their own circle, unlinked
    const links = [];
    const inTree = new Set([0]);
    while (inTree.size < circles.length) {
      let best = null;
      for (const i of inTree) circles.forEach((b, j) => { if (inTree.has(j)) return; const d = circles[i].c.distanceTo(b.c); if (!best || d < best[2]) best = [i, j, d]; });
      inTree.add(best[1]);
      if (map.distance(circles[best[0]].ll, circles[best[1]].ll) <= LINK_MAX) links.push([circles[best[0]].ll, circles[best[1]].ll]);
    }
    const click = e => { L.DomEvent.stop(e); showStation(s); };
    const cw = Math.max(4, Math.min(...circles.map(c => c.r)) * 1.1);
    for (const ln of links) stationGroup.addLayer(L.polyline(ln, { renderer: stationRenderer, color: ring, weight: cw + 2 * ringW, opacity, lineCap: 'round' }).on('click', click));
    for (const c of circles) stationGroup.addLayer(L.circleMarker(c.ll, { renderer: stationRenderer, radius: c.r, color: ring, weight: ringW, fillColor: '#fff', fillOpacity: 1, opacity }).on('click', click));
    for (const ln of links) stationGroup.addLayer(L.polyline(ln, { renderer: stationRenderer, color: '#fff', weight: cw, opacity, lineCap: 'round' }).on('click', click));
    const main = circles.reduce((a, b) => b.n > a.n || (b.n === a.n && b.r > a.r) ? b : a);
    v.anchor = main.ll; v.r = main.r;
  }
  // labels: most important first, skip any that would overlap one already placed
  const placed = [];
  const prio = v => (10 - v.tier) * 100 + (v.inter ? 50 : 0) + CAT_ORDER.indexOf(v.cat) * 5 + unitsAt(v.s).size;
  const cand = vis.filter(v => z >= TIER_ZOOM[v.tier][1]).sort((a, b) => prio(b) - prio(a));
  for (const v of cand) {
    if (labels >= 400) break;
    const text = shortName(v.s.n);
    const p = map.latLngToContainerPoint(v.anchor);
    const w = text.length * (v.inter ? 7.4 : 6.2) + 10, h = v.inter ? 18 : 16, dx = v.r + 4;
    const spots = [[dx, -h / 2, 'right'], [-dx - w, -h / 2, 'left'], [-w / 2, -h - v.r - 2, 'top'], [-w / 2, v.r + 2, 'bottom']];
    const free = spots.find(([x, y]) => { const r = [p.x + x, p.y + y, p.x + x + w, p.y + y + h]; return !placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]); });
    if (!free) continue;
    placed.push([p.x + free[0], p.y + free[1], p.x + free[0] + w, p.y + free[1] + h]);
    labels++;
    const off = { right: [dx, 0], left: [-dx, 0], top: [0, -v.r - 2], bottom: [0, v.r + 2] }[free[2]];
    labelGroup.addLayer(L.tooltip({ permanent: true, direction: free[2], offset: off, className: 'stn-label' + (v.tier <= 2 ? ' major' : v.inter ? '' : ' minor'), interactive: false }).setLatLng(v.anchor).setContent(esc(text)));
  }
  drawLineTags(placed, z);
}

// ---------- line names along the lines ----------
// Small line bullets (U6, S45, 49, 13A) on the strokes, so the network can be read without clicking: one per stretch of
// line, at least ~300 px apart for the same line, never over a station name or another bullet. Trams from zoom 14,
// buses from zoom 16; the combined intercity & regional network has no line names to show.
const TAG_MINZOOM = { ubahn: 10, sbahn: 10, lightrail: 11, airport: 11, tram: 14, bus: 16, coach: 13 };
function drawLineTags(placed, z) {
  const b = map.getBounds(), size = map.getSize(), seen = new Map();   // line → points where it is already tagged
  const cand = [];
  for (const pack of packs.values()) for (const seg of pack.segments) {
    const ls = [];
    for (const [g, lis] of seg.s) { const grp = pack.groups[g];
      if (!catVisible(grp.c) || grp.c === 'rail' || z < (TAG_MINZOOM[grp.c] ?? 99)) continue;
      for (const li of lis) if (focusLine == null || li === focusLine) ls.push(li); }
    if (!ls.length) continue;
    if (!seg._bb) seg._bb = L.latLngBounds(seg.ll);
    if (!b.intersects(seg._bb)) continue;
    // the stroke's on-screen part and its length in pixels
    const pts = []; for (const p of seg.ll) if (b.contains(p)) pts.push(map.latLngToContainerPoint(p));
    if (pts.length < 2) continue;
    let len = 0; for (let k = 1; k < pts.length; k++) len += pts[k].distanceTo(pts[k - 1]);
    if (len < 120) continue;
    const rank = Math.max(...ls.map(li => CAT_ORDER.indexOf(lines[li].c)));
    cand.push({ pts, len, ls, rank });
  }
  cand.sort((a, c) => c.rank - a.rank || c.len - a.len);
  let n = 0;
  for (const c of cand) {
    if (n >= 150) break;
    // the point halfway along the on-screen stroke
    let half = c.len / 2, at = c.pts[0];
    for (let k = 1; k < c.pts.length; k++) { const d = c.pts[k].distanceTo(c.pts[k - 1]); if (half <= d) { at = c.pts[k - 1].add(c.pts[k].subtract(c.pts[k - 1]).multiplyBy(half / d)); break; } half -= d; }
    if (at.x < 20 || at.y < 20 || at.x > size.x - 20 || at.y > size.y - 20) continue;
    // one name per line (same number on several lines of a system → once), skip lines already tagged close by
    const byName = new Map(); for (const li of c.ls) { const k = lines[li].c + lines[li].r; if (!byName.has(k)) byName.set(k, li); }
    const show = [...byName.values()].filter(li => !(seen.get(li) || []).some(q => q.distanceTo(at) < 300))
      .sort((x, y) => CAT_ORDER.indexOf(lines[y].c) - CAT_ORDER.indexOf(lines[x].c) || String(lines[x].r).localeCompare(String(lines[y].r), 'de', { numeric: true }));
    if (!show.length) continue;
    const list = show.slice(0, 4);
    const w = list.reduce((t, li) => t + Math.max(22, String(lines[li].r).length * 7 + 8) + 2, 0) + (show.length > 4 ? 18 : 0), h = 16;
    const r = [at.x - w / 2, at.y - h / 2, at.x + w / 2, at.y + h / 2];
    if (placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
    placed.push(r); n++;
    for (const li of list) { if (!seen.has(li)) seen.set(li, []); seen.get(li).push(at); }
    const html = list.map(li => { const l = lines[li], fg = isLight(l.col) ? '#10223a' : '#fff';
      return `<span class="line-tag ${esc(l.c)}" style="background:${esc(l.col)};color:${fg}">${esc(l.r)}</span>`; }).join('') + (show.length > 4 ? `<span class="line-tag more">+${show.length - 4}</span>` : '');
    labelGroup.addLayer(L.marker(map.containerPointToLatLng(at), { icon: L.divIcon({ className: 'line-tags', html, iconSize: [w, h], iconAnchor: [w / 2, h / 2] }), interactive: false, keyboard: false }));
  }
}
// "Wien Hütteldorf" → "Hütteldorf" on the map (full name stays in the info panel)
const shortName = n => n.replace(/^Wien\s+(?=\S)/, '').replace(/\s+(Bahnhof|Bf\.?)$/, '');

// ---------- focus on one line ----------
function drawFocus() {
  focusGroup.clearLayers();
  if (focusLine == null) return;
  const z = map.getZoom(); const l = lines[focusLine];
  for (const pack of packs.values()) for (const seg of pack.segments) {
    if (!seg.s.some(([, ls]) => ls.includes(focusLine))) continue;
    focusGroup.addLayer(L.polyline(seg.ll, { renderer: focusRenderer, color: '#fff', weight: baseWidth(z) * 2 + 4, opacity: .9, interactive: false }));
    focusGroup.addLayer(L.polyline(seg.ll, { renderer: focusRenderer, color: l.col, weight: baseWidth(z) * 2, opacity: 1, interactive: false }));
  }
}
function setFocus(li, fit = true) {
  focusLine = li;
  const f = $('#focus');
  if (li == null) { f.hidden = true; }
  else {
    const l = lines[li];
    if (!enabled[l.c]) { enabled[l.c] = true; renderLayerList(); }
    f.hidden = false;
    f.innerHTML = `${bullet(li)}<span>${esc(l.e?.length ? l.e.join(' – ') : l.n)}</span><button type="button" id="unfocus">Show all</button>`;
    $('#unfocus').onclick = () => setFocus(null);
  }
  restyle.sig = null; restyle();
  if (li != null && fit) {
    let bb = null;
    for (const pack of packs.values()) for (const seg of pack.segments) if (seg.s.some(([, ls]) => ls.includes(li))) { const sb = L.latLngBounds(seg.ll); bb = bb ? bb.extend(sb) : sb; }
    if (bb) map.fitBounds(bb, { padding: [40, 40], maxZoom: 15 });
  }
}

// ---------- info panel ----------
function openInfo(html) {
  const el = $('#info'); el.hidden = false;
  el.innerHTML = `<button class="close" aria-label="Close">×</button>${html}`;
  el.querySelector('.close').onclick = () => { el.hidden = true; };
  el.querySelectorAll('[data-line]').forEach(b => b.onclick = () => setFocus(+b.dataset.line));
}
const chips = ls => `<div class="chips">${ls.map(li => `<button type="button" data-line="${li}" aria-label="Highlight ${esc(lines[li]?.n)}">${bullet(li)}</button>`).join('')}</div>`;
function byCat(ls) {
  const out = {};
  ls.forEach(li => { const c = lines[li]?.c; if (c && enabled[c]) (out[c] = out[c] || []).push(li); });
  return CAT_ORDER.slice().reverse().filter(c => out[c]).map(c => `<div class="grp">${esc(cats[c].label)}</div>${chips(out[c].sort((a, b) => lines[a].r.localeCompare(lines[b].r, 'de', { numeric: true })))}`).join('');
}
function showStation(s) { openInfo(`<h3>${esc(s.n)}</h3>${byCat(s.l)}`); }
function showSegmentInfo(grp, ls) {
  const t = grp.c === 'rail' ? 'Intercity & regional trains on this track' : `${cats[grp.c].label} on this track`;
  openInfo(`<h3>${esc(t)}</h3>${chips(ls.slice().sort((a, b) => lines[a].r.localeCompare(lines[b].r, 'de', { numeric: true })))}`);
}
map.on('click', () => { $('#info').hidden = true; });

// ---------- layer list ----------
function renderLayerList() {
  $('#layers').innerHTML = CAT_ORDER.slice().reverse().filter(c => cats[c]).map(c => `<li><label><input type="checkbox" data-cat="${c}" ${enabled[c] ? 'checked' : ''}><span class="sw" style="background:${esc(cats[c].colour)}"></span>${esc(cats[c].label)}</label><span class="count" data-count="${c}"></span></li>`).join('');
  updateCounts();
  document.querySelectorAll('[data-cat]').forEach(cb => cb.onchange = async () => {
    enabled[cb.dataset.cat] = cb.checked; store.set('enabled', enabled);
    if ((cb.dataset.cat === 'bus' || cb.dataset.cat === 'coach') && cb.checked) await loadBuses();   // coaches are in the bus files
    restyle.sig = null; restyle();
  });
}
// line counts in the layer list: only lines that run inside the part of the map on screen
// (zoomed into Vienna: its 6 U-Bahn lines; zoomed out: everything). Buses count once their data is loaded.
function updateCounts() {
  if (!lines.length) return;
  const b = map.getBounds(), A0 = b.getSouth(), O0 = b.getWest(), A1 = b.getNorth(), O1 = b.getEast();
  const inView = new Set();
  const loaded = new Set();
  for (const pack of packs.values()) {
    pack.groups.forEach(g => loaded.add(g.c));
    for (const seg of pack.segments) {
      const [a0, o0, a1, o1] = seg.bb;
      if (a1 < A0 || a0 > A1 || o1 < O0 || o0 > O1) continue;
      let hit = a0 >= A0 && a1 <= A1 && o0 >= O0 && o1 <= O1;   // whole segment on screen
      for (let k = 0; !hit && k < seg.ll.length - 1; k++) {   // else: does any piece of it cross the screen?
        const [p, q] = [seg.ll[k], seg.ll[k + 1]];
        hit = Math.max(p[0], q[0]) >= A0 && Math.min(p[0], q[0]) <= A1 && Math.max(p[1], q[1]) >= O0 && Math.min(p[1], q[1]) <= O1;
      }
      if (hit) for (const li of seg.lines) inView.add(li);
    }
  }
  const counts = {}; for (const li of inView) { const c = lines[li]?.c; if (c) counts[c] = (counts[c] || 0) + 1; }
  document.querySelectorAll('[data-count]').forEach(el => {
    const c = el.dataset.count, n = counts[c] || 0;
    el.textContent = loaded.has(c) || n ? `${n.toLocaleString('de-AT')} ${c === 'rail' ? (n === 1 ? 'service' : 'services') : (n === 1 ? 'line' : 'lines')}` : '';
  });
}
async function loadBuses() {
  const ids = manifest.packs.filter(p => p.id.startsWith('bus-')).map(p => p.id);
  for (const id of ids) await loadPack(id);
  updateCounts();
  setStatus(statusText());
}

// ---------- search ----------
let hits = [], sel = -1;
function search(q) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const ls = lines.map((l, i) => ({ i, l })).filter(({ l }) => l.r.toLowerCase() === q || l.r.toLowerCase().startsWith(q) || l.n.toLowerCase().includes(q))
    .sort((a, b) => (b.l.r.toLowerCase() === q) - (a.l.r.toLowerCase() === q) || CAT_ORDER.indexOf(b.l.c) - CAT_ORDER.indexOf(a.l.c)).slice(0, 8).map(x => ({ type: 'line', ...x }));
  const ss = stations.filter(s => s.n.toLowerCase().includes(q)).sort((a, b) => b.l.length - a.l.length).slice(0, 8).map(s => ({ type: 'station', s }));
  return [...ls, ...ss];
}
function renderResults() {
  const ul = $('#results');
  if (!hits.length) { ul.hidden = true; return; }
  ul.hidden = false;
  ul.innerHTML = hits.map((h, k) => h.type === 'line'
    ? `<li role="option" data-k="${k}" aria-selected="${k === sel}">${bullet(h.i)}<span>${esc(h.l.e?.length ? h.l.e.join(' – ') : h.l.n)}</span><span class="kind">${esc(cats[h.l.c].label)}</span></li>`
    : `<li role="option" data-k="${k}" aria-selected="${k === sel}"><span>${esc(h.s.n)}</span><span class="kind">Station</span></li>`).join('');
  ul.querySelectorAll('li').forEach(li => li.onclick = () => pick(+li.dataset.k));
}
function pick(k) {
  const h = hits[k]; if (!h) return;
  $('#results').hidden = true; $('#q').value = h.type === 'line' ? h.l.r : h.s.n;
  if (h.type === 'line') setFocus(h.i);
  else { map.setView([h.s.a, h.s.o], Math.max(map.getZoom(), 15)); showStation(h.s); }
}
$('#q').addEventListener('input', e => { hits = search(e.target.value); sel = hits.length ? 0 : -1; renderResults(); });
$('#q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); renderResults(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); renderResults(); e.preventDefault(); }
  else if (e.key === 'Enter') pick(sel);
  else if (e.key === 'Escape') { $('#results').hidden = true; }
});

// ---------- misc UI ----------
function setStatus(t) { $('#status').textContent = t; }
function statusText() {
  const d = new Date(manifest.generated);
  return `Network data from OpenStreetMap, updated ${d.toLocaleDateString('de-AT')} · ${lines.length.toLocaleString('de-AT')} lines`;
}
$('#collapse').onclick = () => { const p = $('#panel'); p.classList.toggle('collapsed'); $('#collapse').setAttribute('aria-expanded', String(!p.classList.contains('collapsed'))); };
document.querySelectorAll('[data-base]').forEach(b => b.onclick = () => setBase(b.dataset.base));
setBase(store.get('base', 'light'));
map.on('zoomend', restyle);
map.on('moveend', () => { drawStations(); updateCounts(); const c = map.getCenter(); store.set('view', [+c.lat.toFixed(4), +c.lng.toFixed(4), map.getZoom()]); });
if (matchMedia('(max-width:600px)').matches) $('#panel').classList.add('collapsed');

// ---------- start ----------
(async () => {
  try {
    manifest = await getJSON('data/manifest.json');
    { const at = manifest.states.filter(s => /^AT-/.test(s.code)), other = manifest.states.filter(s => !/^AT-/.test(s.code));   // "Österreich & Bayern"
  const names = [...(at.length >= 9 ? ['Austria'] : at.map(s => s.name)), ...other.map(s => s.name)];
  const all = names.join(', ').replace(/, ([^,]*)$/, ' & $1');
  $('#region').textContent = names.length > 3 && at.length >= 9 ? 'Austria & neighbouring regions' : all;   // full list on hover
  $('#region').title = all; }
    cats = manifest.categories;
    lines = await getJSON('data/lines.json');
    // data built before 14.12.2026 still has a Lokalbahn layer: show it as light rail
    if (cats.lokalbahn) { cats.lightrail ||= { ...cats.lokalbahn, label: 'Light rail', colour: '#0f8a7e' }; delete cats.lokalbahn; }
    for (const l of lines) if (l.c === 'lokalbahn') l.c = 'lightrail';
    for (const l of lines) if (l.c === 'sbahn' && !SBAHN_KEEP.has(l.col)) l.col = SBAHN_COLOUR;   // see unifyColours
    if (cats.sbahn) cats.sbahn.colour = SBAHN_COLOUR;
    renderLayerList();
    await loadPack('rail');
    if (enabled.bus || enabled.coach) await loadBuses();
    updateCounts();
    restyle.sig = null; restyle();
    setStatus(statusText());
  } catch (err) {
    console.error(err);
    setStatus('No network data yet. Run the "Build network data" workflow in the GitHub Actions tab, then reload.');
  }
})();
