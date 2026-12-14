// Network map editions (#25, #26): writes a city's metro / suburban / light-rail network as a LOOM line graph
// (GeoJSON: stations and junctions as points, track pieces as lines with the lines running on them), from our own
// built map data. LOOM (github.com/ad-freiburg/loom) then orders the lines and draws the schematic version.
//   node network/export.mjs wien > wien.json
import fs from 'node:fs';
import path from 'node:path';
import { CITIES, CATS, stretch } from './cities.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const city = CITIES.find(c => c.id === process.argv[2]);
if (!city) { console.error(`unknown city; one of: ${CITIES.map(c => c.id).join(', ')}`); process.exit(1); }
const [S, W, N, E] = city.box;
const inBox = p => p[0] >= S && p[0] <= N && p[1] >= W && p[1] <= E;
const K = Math.PI / 180;
const dm = (p, q) => Math.hypot((p[0] - q[0]) * 110540, (p[1] - q[1]) * 111320 * Math.cos(p[0] * K));
const decode = str => { const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let b, s = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); } return out; };

const rail = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/rail.json'), 'utf8'));
const lines = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lines.json'), 'utf8'));
const wanted = g => CATS.includes(rail.groups[g].c);

// 1. track pieces inside the box that carry wanted lines (cut where they leave the box)
const runs = [];
for (const seg of rail.segments) {
  const ls = [...new Set(seg.s.filter(([g]) => wanted(g)).flatMap(([, l]) => l))];
  if (!ls.length) continue;
  let cur = [];
  for (const p of decode(seg.p)) {
    if (inBox(p)) cur.push(p);
    else { if (cur.length > 1) runs.push({ ll: cur, lines: ls }); cur = []; }
  }
  if (cur.length > 1) runs.push({ ll: cur, lines: ls });
}

// 2. stations of those lines: placed on the nearest piece (within 150 m) that carries one of their lines
const stations = rail.stations.filter(s => inBox([s.a, s.o]) && s.l.some(li => CATS.includes(lines[li]?.c)));
const cuts = runs.map(() => []);
stations.forEach((st, si) => {
  const p = [st.a, st.o], cx = 111320 * Math.cos(p[0] * K), cy = 110540;
  const mine = new Set(st.l);
  runs.forEach((r, ri) => {
    if (!r.lines.some(l => mine.has(l))) return;
    let best = null;
    for (let k = 0; k < r.ll.length - 1; k++) {
      const a = r.ll[k], b = r.ll[k + 1];
      const ax = (a[1] - p[1]) * cx, ay = (a[0] - p[0]) * cy, dx = (b[1] - a[1]) * cx, dy = (b[0] - a[0]) * cy, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < 150 && (!best || d < best.d)) best = { d, k, t };
    }
    if (best) cuts[ri].push({ k: best.k, t: best.t, si });
  });
});

// 3. nodes (junctions, line ends, stations) and edges between them
const nodes = [], edges = [];
const nodeAt = (p, si) => {   // one node per station; other points merged within 15 m
  if (si != null) {
    const id = 's' + si;
    if (!nodes.some(n => n.id === id)) nodes.push({ id, p: [stations[si].a, stations[si].o], station: stations[si] });
    return id;
  }
  const near = nodes.find(n => !n.station && dm(n.p, p) < 15);
  if (near) return near.id;
  const id = 'n' + nodes.length; nodes.push({ id, p }); return id;
};
runs.forEach((r, ri) => {
  const cs = cuts[ri].sort((a, b) => a.k - b.k || a.t - b.t);
  let from = nodeAt(r.ll[0]), cur = [r.ll[0]], ci = 0;
  for (let k = 0; k < r.ll.length - 1; k++) {
    while (ci < cs.length && cs[ci].k === k) {
      const { t, si } = cs[ci++], a = r.ll[k], b = r.ll[k + 1], q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const to = nodeAt(q, si); cur.push(q);
      if (to !== from) edges.push({ from, to, ll: cur, lines: r.lines });
      from = to; cur = [q];
    }
    cur.push(r.ll[k + 1]);
  }
  const to = nodeAt(r.ll[r.ll.length - 1]);
  if (to !== from) edges.push({ from, to, ll: cur, lines: r.lines });
});

// 4. enlarge the centre (see stretch in cities.mjs), then LOOM GeoJSON
const st = stretch(city), ck = Math.cos(st.centre[0] * K);
const warp = p => {
  const dy = (p[0] - st.centre[0]) * 110540, dx = (p[1] - st.centre[1]) * 111320 * ck, r = Math.hypot(dx, dy);
  if (r < 1) return p;
  const f = Math.pow(r / st.R, st.power - 1);
  return [st.centre[0] + dy * f / 110540, st.centre[1] + dx * f / (111320 * ck)];
};
for (const n of nodes) n.p = warp(n.p);
for (const e of edges) e.ll = e.ll.map(warp);
const used = new Set(edges.flatMap(e => [e.from, e.to]));
const lineObj = li => ({ id: String(li), label: lines[li].r, color: String(lines[li].col || '#555555').replace('#', '') });
const features = [
  ...nodes.filter(n => used.has(n.id)).map(n => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [n.p[1], n.p[0]] },
    properties: n.station ? { id: n.id, station_id: n.id, station_label: n.station.n } : { id: n.id } })),
  ...edges.map(e => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: e.ll.map(p => [p[1], p[0]]) },
    properties: { from: e.from, to: e.to, lines: e.lines.map(lineObj) } })),
];
process.stdout.write(JSON.stringify({ type: 'FeatureCollection', properties: { city: city.id, name: city.name }, features }));
console.error(`${city.name}: ${stations.length} stations, ${edges.length} track pieces, ${new Set(edges.flatMap(e => e.lines)).size} lines`);
