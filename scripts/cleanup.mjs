// Last clean-up of the merged railway, S-Bahn, U-Bahn and Lokalbahn lines (not buses: they keep their streets).
// After merging, big stations still showed loops, short dead ends, fans of single platform tracks and doubled
// strands (Stuttgart Hbf, Karlsruhe Hbf, München Hbf …). Three steps, each keeps every line connected:
//  1. station throats: junctions and line ends joined by a piece of track shorter than D metres are one point; the
//     short pieces between them (platform tracks, crossovers, loops) are dropped and the lines that enter meet there
//  2. strokes are split where another stroke's end touches them part-way (so step 3 sees the connection)
//  3. doubled strands and detours: a short stroke that has a parallel way between the same two points (within SEP
//     metres the whole way, at most RATIO × as long) — or a detour under DETOUR metres whose trains all run on the
//     direct way anyway — is dropped and its lines are drawn on that way
//  4. dead ends whose lines all go on elsewhere (dropSpurs)
// Input/output: [{ ll: [[lat, lon], …], s: [[group, [line, …]], …] }]
const K = Math.PI / 180;
const D = 120, INNER = 600, SNAP = 8, SPLIT = 15, BUB = 1500, SEP = 120, RATIO = 1.5, DETOUR = 800, SPUR = 400;

const dm = (p, q) => Math.hypot((p[0] - q[0]) * 110540, (p[1] - q[1]) * 111320 * Math.cos(p[0] * K));
const length = ll => { let l = 0; for (let i = 1; i < ll.length; i++) l += dm(ll[i - 1], ll[i]); return l; };
const mergeS = (a, b) => {
  const m = new Map();
  for (const [g, ls] of [...a, ...b]) { if (!m.has(g)) m.set(g, new Set()); for (const l of ls) m.get(g).add(l); }
  return [...m].map(([g, ls]) => [g, [...ls].sort((x, y) => x - y)]);
};
// points every ~10 m along a line, in a grid for nearest-point lookups
function dense(ll) {
  const pts = [];
  for (let i = 0; i < ll.length - 1; i++) {
    const n = Math.max(1, Math.round(dm(ll[i], ll[i + 1]) / 10));
    for (let t = 0; t < n; t++) pts.push([ll[i][0] + (ll[i + 1][0] - ll[i][0]) * t / n, ll[i][1] + (ll[i + 1][1] - ll[i][1]) * t / n]);
  }
  pts.push(ll[ll.length - 1]);
  return pts;
}
// the farthest any point of A is from line B (metres)
function maxSep(A, B) {
  const pts = dense(B), C = 0.0015, grid = new Map();
  for (const p of pts) { const k = Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
  let worst = 0;
  for (const a of A) {
    let best = Infinity; const i = Math.floor(a[0] / C), j = Math.floor(a[1] / C);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const p of grid.get((i + di) + ',' + (j + dj)) || []) best = Math.min(best, dm(a, p));
    if (best === Infinity) for (const p of pts) best = Math.min(best, dm(a, p));   // farther than one grid cell
    worst = Math.max(worst, best);
    if (worst > SEP * 4) break;
  }
  return worst;
}
// endpoints closer than snap metres → one node id
function nodes(segs, snap) {
  const pts = []; segs.forEach((s, i) => { pts.push([i, 0, s.ll[0]]); pts.push([i, 1, s.ll[s.ll.length - 1]]); });
  const par = pts.map((_, i) => i); const f = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const C = snap / 100000 * 1.5, grid = new Map();
  pts.forEach(([, , p], i) => {
    const ci = Math.floor(p[0] / C), cj = Math.floor(p[1] / C);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const j of grid.get((ci + di) + ',' + (cj + dj)) || []) if (dm(p, pts[j][2]) < snap) par[f(i)] = f(j);
    const k = ci + ',' + cj; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
  });
  const id = new Map(), pos = new Map();
  pts.forEach(([si, e, p], i) => { const r = f(i); id.set(si * 2 + e, r); if (!pos.has(r)) pos.set(r, p); });
  return { id: (si, e) => id.get(si * 2 + e), pos };
}

// 1. station throats
function contract(segs, o_ = {}) {
  const D = o_.d ?? 120, INNER = o_.inner ?? 600;
  for (let round = 0; round < 3; round++) {
    const N = nodes(segs, SNAP), deg = new Map();
    segs.forEach((_, i) => { for (const e of [0, 1]) { const n = N.id(i, e); deg.set(n, (deg.get(n) || 0) + 1); } });
    const busy = new Map();   // lines × metres meeting at each node
    segs.forEach((x, i) => { const v = x.s.reduce((t, [, ls]) => t + ls.length, 0) * Math.min(length(x.ll), 600); for (const e of [0, 1]) { const n = N.id(i, e); busy.set(n, (busy.get(n) || 0) + v); } });
    const keyNodes = [...N.pos.keys()].filter(n => deg.get(n) !== 2);   // junctions and line ends
    const par = new Map(keyNodes.map(n => [n, n])); const f = n => { while (par.get(n) !== n) { par.set(n, par.get(par.get(n))); n = par.get(n); } return n; };
    // only junctions joined by a short piece of track form one throat — not tracks that merely pass close by
    // (Stuttgart Hbf: the S-Bahn tunnel runs under the main-line throat and must not be pulled into it)
    // roads: shortest pieces first, and a knot never grows wider than `span` metres (else a chain of crossings one after the
    // other becomes a single point and the streets bend towards it)
    const span = o_.span ?? Infinity, group = new Map(keyNodes.map(n => [n, [n]]));
    const order = segs.map((_, i) => i); if (span < Infinity) { const l = segs.map(x => length(x.ll)); order.sort((x, y) => l[x] - l[y]); }
    for (const i of order) {
      const a = N.id(i, 0), b = N.id(i, 1);
      if (a === b || !par.has(a) || !par.has(b)) continue;
      if (length(segs[i].ll) >= D * 1.5 || dm(N.pos.get(a), N.pos.get(b)) >= D) continue;
      const ra = f(a), rb = f(b); if (ra === rb) continue;
      if (span < Infinity && group.get(ra).some(x => group.get(rb).some(y => dm(N.pos.get(x), N.pos.get(y)) > span))) continue;
      par.set(ra, rb); group.set(rb, group.get(rb).concat(group.get(ra)));
    }
    const members = new Map();
    for (const n of keyNodes) { const r = f(n); if (!members.has(r)) members.set(r, []); members.get(r).push(n); }
    const cluster = new Map(), centre = new Map();
    for (const [r, ms] of members) {
      if (ms.length < 2) continue;
      let w = 0, a = 0, o = 0; for (const m of ms) { const d = deg.get(m), p = N.pos.get(m); w += d; a += p[0] * d; o += p[1] * d; }
      // roads: the junction stays at one of the crossings (the one nearest to the busiest strokes) — the middle of several junctions lies beside every
      // street, and all lines stepped sideways to it and back (Wien Hbf, Wiedner Gürtel)
      if (o_.onStreet) { const cost = x => ms.reduce((t, y) => t + busy.get(y) * dm(N.pos.get(x), N.pos.get(y)), 0), p = N.pos.get(ms.reduce((x, y) => (cost(y) < cost(x) ? y : x))); a = p[0] * w; o = p[1] * w; }
      centre.set(r, [a / w, o / w]); for (const m of ms) cluster.set(m, r);
    }
    if (!centre.size) break;
    const out = [];
    segs.forEach((s, i) => {
      const ca = cluster.get(N.id(i, 0)), cb = cluster.get(N.id(i, 1));
      if (ca != null && ca === cb && length(s.ll) < INNER) return;   // inside the throat
      let ll = s.ll;
      if (ca != null) { const c = centre.get(ca); let k = 0; while (k < ll.length - 2 && dm(ll[k + 1], c) < D * 0.8) k++; ll = [c, ...ll.slice(k + 1)]; }
      if (cb != null) { const c = centre.get(cb); let k = ll.length - 1; while (k > 1 && dm(ll[k - 1], c) < D * 0.8) k--; ll = [...ll.slice(0, k), c]; }
      out.push({ ...s, ll });
    });
    segs = out;
  }
  return segs;
}

// 2. split strokes where another stroke ends on them part-way
export function splitAtTouches(segs, SPLIT_ = SPLIT) {
  const C = 0.002, grid = new Map();
  segs.forEach((s, si) => { for (let k = 0; k < s.ll.length - 1; k++) {
    const a = s.ll[k], b = s.ll[k + 1];
    for (let i = Math.floor(Math.min(a[0], b[0]) / C); i <= Math.floor(Math.max(a[0], b[0]) / C); i++)
      for (let j = Math.floor(Math.min(a[1], b[1]) / C); j <= Math.floor(Math.max(a[1], b[1]) / C); j++) { const key = i + ',' + j; if (!grid.has(key)) grid.set(key, []); grid.get(key).push([si, k]); }
  } });
  const cuts = new Map(), snaps = new Map();
  segs.forEach((s, si) => { for (const e of [0, 1]) {
    const p = e ? s.ll[s.ll.length - 1] : s.ll[0], cx = 111320 * Math.cos(p[0] * K), cy = 110540;
    let best = null;
    for (const [sj, k] of grid.get(Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C)) || []) {
      if (sj === si) continue;
      const a = segs[sj].ll[k], b = segs[sj].ll[k + 1];
      const ax = (a[1] - p[1]) * cx, ay = (a[0] - p[0]) * cy, dx = (b[1] - a[1]) * cx, dy = (b[0] - a[0]) * cy, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < SPLIT_ && (!best || d < best.d)) best = { d, sj, k, t };
    }
    if (!best) continue;
    const ll = segs[best.sj].ll, q = [ll[best.k][0] + (ll[best.k + 1][0] - ll[best.k][0]) * best.t, ll[best.k][1] + (ll[best.k + 1][1] - ll[best.k][1]) * best.t];
    if (dm(q, ll[0]) < SPLIT_ || dm(q, ll[ll.length - 1]) < SPLIT_) continue;   // that is its end already
    if (!cuts.has(best.sj)) cuts.set(best.sj, []);
    cuts.get(best.sj).push([best.k, best.t, q]); snaps.set(si * 2 + e, q);
  } });
  const out = [];
  segs.forEach((s, si) => {
    const ll = s.ll.slice();
    if (snaps.has(si * 2)) ll[0] = snaps.get(si * 2);
    if (snaps.has(si * 2 + 1)) ll[ll.length - 1] = snaps.get(si * 2 + 1);
    const cs = (cuts.get(si) || []).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    if (!cs.length) { out.push({ ...s, ll }); return; }
    let cur = [ll[0]], ci = 0;
    for (let k = 0; k < ll.length - 1; k++) {
      while (ci < cs.length && cs[ci][0] === k) { const q = cs[ci][2]; cur.push(q); if (length(cur) > 0.5) out.push({ ...s, ll: cur }); cur = [q]; ci++; }
      cur.push(ll[k + 1]);
    }
    if (length(cur) > 0.5) out.push({ ...s, ll: cur });
  });
  return out;
}

// 3. doubled strands
function dropDoubles(segs, o = {}) {
  const SEP_ = o.sep ?? SEP, DETOUR_ = o.detour ?? DETOUR, BUB_ = o.bub ?? BUB;
  for (let changed = true; changed;) {
    changed = false;
    const N = nodes(segs, 10), lens = segs.map(s => length(s.ll)), adj = new Map();
    segs.forEach((_, i) => { const a = N.id(i, 0), b = N.id(i, 1);
      if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []); adj.get(a).push([i, b]); adj.get(b).push([i, a]); });
    const dead = new Set();
    for (const si of segs.map((_, i) => i).sort((x, y) => lens[x] - lens[y])) {
      if (dead.has(si) || lens[si] > BUB_) continue;
      const u = N.id(si, 0), v = N.id(si, 1); if (u === v) continue;
      // shortest other way from u to v: no longer than RATIO × this stroke (a parallel strand), or — for a short
      // detour (trains drawn through platform tracks and back) — up to 2× + 300 m
      const limit = Math.max(lens[si] * RATIO + 150, lens[si] <= DETOUR_ ? lens[si] * 2 + 300 : 0), dist = new Map([[u, 0]]), prev = new Map(), queue = [[0, u]];
      let found = false;
      while (queue.length) {
        queue.sort((x, y) => x[0] - y[0]); const [d, n] = queue.shift();
        if (n === v) { found = true; break; }
        if (d > (dist.get(n) ?? Infinity)) continue;
        for (const [sj, m] of adj.get(n) || []) {
          if (sj === si || dead.has(sj)) continue;
          const nd = d + lens[sj];
          if (nd < limit && nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, [n, sj]); queue.push([nd, m]); }
        }
      }
      if (!found) continue;
      const path = []; for (let n = v; n !== u;) { const [pn, sj] = prev.get(n); path.push(sj); n = pn; }
      const pts = path.flatMap(sj => segs[sj].ll), pathLen = path.reduce((t, sj) => t + lens[sj], 0);
      // a short detour (under DETOUR) whose trains all run on the direct way anyway: drawn only there. (Not for
      // detours with trains of their own: Karlsruhe's main line would be moved onto the Stadtbahn's street track.)
      const lineSet = new Set(segs[si].s.flatMap(([, ls]) => ls));
      const redundant = lens[si] <= DETOUR_ && path.every(sj => { const on = new Set(segs[sj].s.flatMap(([, ls]) => ls)); return [...lineSet].every(l => on.has(l)); });
      // a parallel strand (trains of one family on two tracks side by side between the same two points) is drawn as
      // one, whichever trains use which track (16.12.2026: no visible splits of lines running the same way). The S-Bahn
      // is tidied apart from the main line (its own family, COLLAPSE in config.mjs), so it is never folded into it here.
      // roads: never moved from the direct street onto a longer way round (through a bus station's lanes)
      if (o.direct && !redundant && pathLen > lens[si] * 1.1 + 10) continue;
      if (!redundant && (pathLen > lens[si] * RATIO + 150 || maxSep(segs[si].ll, pts) > SEP_ || maxSep(pts, segs[si].ll) > SEP_)) continue;
      for (const sj of path) segs[sj] = { ...segs[sj], s: mergeS(segs[sj].s, segs[si].s) };
      dead.add(si); changed = true;
    }
    segs = segs.filter((_, i) => !dead.has(i));
  }
  return segs;
}

// 4. dead ends: a stroke shorter than SPUR with a free end, whose lines all go on from its other end (a platform
//    track or siding drawn for trains that are drawn on the main line anyway), is dropped
function dropSpurs(segs, o = {}, anchors = []) {
  const SPUR_ = o.spur ?? SPUR, DETOUR_ = o.detour ?? DETOUR;
  // an end at an anchor (a tunnel portal: the tracks go on in another family) is not a dead end
  const anchored = p => anchors.some(a => Math.abs(a[0] - p[0]) < 0.0004 && Math.abs(a[1] - p[1]) < 0.0006 && Math.hypot((a[0] - p[0]) * 111320, (a[1] - p[1]) * 74000) < 40);
  for (let changed = true; changed;) {
    changed = false;
    const N = nodes(segs, 10), at = new Map();
    segs.forEach((_, i) => { for (const e of [0, 1]) { const n = N.id(i, e); if (!at.has(n)) at.set(n, []); at.get(n).push(i); } });
    const dead = new Set(), lineCount = new Map();
    for (const s of segs) for (const [, ls] of s.s) for (const l of ls) lineCount.set(l, (lineCount.get(l) || 0) + 1);
    segs.forEach((s, i) => {
      // a short piece connected to nothing whose lines are all drawn elsewhere (left over from a removed detour)
      const a = N.id(i, 0), b = N.id(i, 1);
      const ends = [s.ll[0], s.ll[s.ll.length - 1]];
      if (anchors.length && ends.some(anchored)) return;
      if (length(s.ll) <= DETOUR_ && at.get(a).length === 1 && at.get(b).length === 1 && s.s.every(([, ls]) => ls.every(l => lineCount.get(l) > 1))) { dead.add(i); return; }
      if (length(s.ll) > SPUR_) return;
      for (const [free, other] of [[N.id(i, 0), N.id(i, 1)], [N.id(i, 1), N.id(i, 0)]]) {
        if (free === other || at.get(free).length !== 1) continue;
        const goOn = new Set(at.get(other).filter(j => j !== i && !dead.has(j)).flatMap(j => segs[j].s.flatMap(([, ls]) => ls)));
        if (s.s.every(([, ls]) => ls.every(l => goOn.has(l)))) { dead.add(i); break; }
      }
    });
    if (dead.size) { segs = segs.filter((_, i) => !dead.has(i)); changed = true; }
  }
  return segs;
}

export function cleanupNetwork(segs, anchors = []) {
  if (!segs.length) return segs;
  return dropSpurs(dropDoubles(splitAtTouches(contract(segs))), {}, anchors);
}

// buses (16.12.2026): only the knots a bus station leaves behind — junctions closer than 35 m become one point, ramps and loops where the lines also run on the street next to them (within 40 m), turning loops
// at a stop, and stubs up to 60 m. A bus line's own terminus loop is kept.
// loose ends: an end within `max` metres of another stroke but not touching it is moved onto it (the two directions of
// a street merged a few metres apart leave pieces that stop just short of each other: broken-looking bus lines)
function snapEnds(segs, max) {
  const C = 0.002, grid = new Map(), cy = 111320;
  segs.forEach((s, si) => { for (let k = 0; k < s.ll.length - 1; k++) {
    const a = s.ll[k], b = s.ll[k + 1];
    for (let i = Math.floor(Math.min(a[0], b[0]) / C); i <= Math.floor(Math.max(a[0], b[0]) / C); i++)
      for (let j = Math.floor(Math.min(a[1], b[1]) / C); j <= Math.floor(Math.max(a[1], b[1]) / C); j++) { const key = i + ',' + j; if (!grid.has(key)) grid.set(key, []); grid.get(key).push([si, k]); }
  } });
  const ends = segs.flatMap((s, si) => [[si, 0], [si, s.ll.length - 1]]);
  const touching = (p, si) => ends.some(([sj, e]) => sj !== si && Math.hypot((segs[sj].ll[e][0] - p[0]) * cy, (segs[sj].ll[e][1] - p[1]) * cy * Math.cos(p[0] * Math.PI / 180)) < 3);
  for (const [si, e] of ends) {
    const p = segs[si].ll[e], cx = cy * Math.cos(p[0] * Math.PI / 180);
    if (touching(p, si)) continue;
    let best = null, bd = max;
    // prefer another stroke's end, then any point along another stroke
    for (const [sj, ej] of ends) if (sj !== si) { const q = segs[sj].ll[ej], d = Math.hypot((q[0] - p[0]) * cy, (q[1] - p[1]) * cx); if (d < bd) { bd = d; best = q; } }
    if (!best) for (let i = Math.floor(p[0] / C) - 1; i <= Math.floor(p[0] / C) + 1; i++) for (let j = Math.floor(p[1] / C) - 1; j <= Math.floor(p[1] / C) + 1; j++)
      for (const [sj, k] of grid.get(i + ',' + j) || []) {
        if (sj === si) continue;
        const a = segs[sj].ll[k], b = segs[sj].ll[k + 1];
        const ax = (a[1] - p[1]) * cx, ay = (a[0] - p[0]) * cy, bx = (b[1] - p[1]) * cx, by = (b[0] - p[0]) * cy;
        const L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = L2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / L2)) : 0;
        const qx = ax + t * (bx - ax), qy = ay + t * (by - ay), d = Math.hypot(qx, qy);
        if (d < bd) { bd = d; best = [p[0] + qy / cy, p[1] + qx / cx]; }
      }
    if (best && bd > 0.5) segs[si].ll[e] = [best[0], best[1]];
  }
  return segs;
}

// Streets as OpenStreetMap has them: is there one at p, running in direction u (both in metres)?
function streetIndex(raw) {
  const C = 0.0003, grid = new Map();
  for (const x of raw) for (let i = 1; i < x.ll.length; i++) {
    const a = x.ll[i - 1], b = x.ll[i], l = dm(a, b); if (l < 0.5) continue;
    const u = dir(a, b), n = Math.max(1, Math.ceil(l / 8));
    for (let t = 0; t <= n; t++) { const p = [a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n], k = Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([p, u]); }
  }
  return (p, u, tol = 9) => { const i = Math.floor(p[0] / C), j = Math.floor(p[1] / C);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const [q, v] of grid.get((i + di) + ',' + (j + dj)) || []) if (dm(p, q) < tol && Math.abs(u[0] * v[0] + u[1] * v[1]) > 0.94) return true;
    return false; };
}
const dir = (a, b) => { const x = (b[1] - a[1]) * 111320 * Math.cos(a[0] * K), y = (b[0] - a[0]) * 110540, l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
// the point d metres along ll, and how many vertices lie before it; null if ll is shorter
function along(ll, d) {
  for (let i = 1; i < ll.length; i++) { const l = dm(ll[i - 1], ll[i]); if (l >= d) { const t = l ? d / l : 0; return { p: [ll[i - 1][0] + (ll[i][0] - ll[i - 1][0]) * t, ll[i - 1][1] + (ll[i][1] - ll[i - 1][1]) * t], i }; } d -= l; }
  return null;
}
const linesOf = s => new Set(s.s.flatMap(([, ls]) => ls));

// nearest point on ll to p: { d: metres, q: the point }
function nearest(p, ll) {
  const cx = 111320 * Math.cos(p[0] * K), cy = 110540; let best = { d: Infinity, q: null };
  for (let k = 1; k < ll.length; k++) {
    const a = ll[k - 1], b = ll[k], ax = (a[1] - p[1]) * cx, ay = (a[0] - p[0]) * cy, dx = (b[1] - a[1]) * cx, dy = (b[0] - a[0]) * cy, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.d) best = { d, q: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
  }
  return best;
}
// which strokes of one line hang together (an end within snap metres of another stroke): component number per stroke
function components(lls, snap) {
  const par = lls.map((_, i) => i), f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const C = 0.0006, grid = new Map();
  lls.forEach((ll, i) => { for (let k = 1; k < ll.length; k++) { const p = ll[k - 1], q = ll[k];
    for (let x = Math.floor(Math.min(p[0], q[0]) / C); x <= Math.floor(Math.max(p[0], q[0]) / C); x++) for (let y = Math.floor(Math.min(p[1], q[1]) / C); y <= Math.floor(Math.max(p[1], q[1]) / C); y++) { const h = x + ',' + y; if (!grid.has(h)) grid.set(h, []); grid.get(h).push([i, p, q]); } } });
  const e = 0.00006;
  lls.forEach((ll, i) => { for (const p of [ll[0], ll[ll.length - 1]]) for (const h of new Set([[-e, -e], [-e, e], [e, -e], [e, e]].map(([a, b]) => Math.floor((p[0] + a) / C) + ',' + Math.floor((p[1] + b) / C))))
    for (const [j, a, b] of grid.get(h) || []) if (f(i) !== f(j) && nearest(p, [a, b]).d < snap) par[f(i)] = f(j); });
  return lls.map((_, i) => f(i));
}
// ends of a line's strokes that touch no other stroke of it
function looseEnds(lls, snap) {
  const C = 0.0006, grid = new Map(), out = [], e0 = 0.00006;
  lls.forEach((ll, i) => { for (let k = 1; k < ll.length; k++) { const p = ll[k - 1], q = ll[k];
    for (let x = Math.floor(Math.min(p[0], q[0]) / C); x <= Math.floor(Math.max(p[0], q[0]) / C); x++) for (let y = Math.floor(Math.min(p[1], q[1]) / C); y <= Math.floor(Math.max(p[1], q[1]) / C); y++) { const h = x + ',' + y; if (!grid.has(h)) grid.set(h, []); grid.get(h).push([i, p, q]); } } });
  lls.forEach((ll, i) => { for (const e of [0, 1]) { const p = ll[e ? ll.length - 1 : 0]; let open = dm(ll[0], ll[ll.length - 1]) > snap;
    if (open) for (const h of new Set([[-e0, -e0], [-e0, e0], [e0, -e0], [e0, e0]].map(([a, b]) => Math.floor((p[0] + a) / C) + ',' + Math.floor((p[1] + b) / C))))
      for (const [j, a, b] of grid.get(h) || []) if (j !== i && nearest(p, [a, b]).d < snap) open = false;
    if (open) out.push({ p, i, e }); } });
  return out;
}
function goesOn(lls, p, u) {
  const cx = 111320 * Math.cos(p[0] * K), cy = 110540;
  for (const ll of lls) for (let k = 1; k < ll.length; k++) {
    const a = ll[k - 1], b = ll[k];
    if (Math.min(a[0], b[0]) - p[0] > 0.001 || p[0] - Math.max(a[0], b[0]) > 0.001 || Math.min(a[1], b[1]) - p[1] > 0.0015 || p[1] - Math.max(a[1], b[1]) > 0.0015) continue;
    const n = Math.max(1, Math.ceil(dm(a, b) / 10));
    for (let t = 0; t <= n; t++) { const x = (a[1] + (b[1] - a[1]) * t / n - p[1]) * cx, y = (a[0] + (b[0] - a[0]) * t / n - p[0]) * cy, d = Math.hypot(x, y); if (d > 25 && d < 70 && (x * u[0] + y * u[1]) / d > 0.9) return true; }
  }
  return false;
}
// Safety net for streets (like restoreGaps for railways): a line that is one piece in OpenStreetMap is drawn in one
// piece. Where the merge left a gap of up to `max` metres, the loose end is joined to the rest of its line.
export function healBreaks(segs, raw, max = 60) {
  const group = arr => { const m = new Map(); arr.forEach((s, i) => { for (const [g, ls] of s.s) for (const l of ls) { if (!m.has(l)) m.set(l, { g, at: [] }); m.get(l).at.push(i); } }); return m; };
  const before = group(raw), joins = new Map();
  const join = (si, e, p, q, g, l) => {
    const key = si + '/' + e + '/' + q.map(v => v.toFixed(5));
    if (!joins.has(key)) joins.set(key, { si, e, p, q, lines: [] });
    const ls = joins.get(key).lines; if (!ls.some(x => x[1] === l)) ls.push([g, l]);
  };
  for (const [l, { g, at }] of group(segs)) {
    if (at.length < 2) continue;
    // (a) an end in the open where the line goes on in OpenStreetMap: joined to the nearest other stroke of the line
    // (it goes on if it has track 25–70 m further ahead; a terminus or turning loop has none)
    const rawLl = (before.get(l)?.at || []).map(i => raw[i].ll), mine = at.map(i => segs[i].ll), found = [], settled = [];
    for (const { p, i, e } of looseEnds(mine, 4)) {
      const ll = e ? mine[i].slice().reverse() : mine[i], u = dir(along(ll, 25)?.p || ll[ll.length - 1], p);
      if (!goesOn(rawLl, p, u)) continue;
      // the point to join: near, and rather straight ahead than sideways or back
      let best = null;
      mine.forEach((o, j) => { if (j === i || nearest(p, o).d > max) return;
        for (const q of dense(o)) { const d = dm(p, q); if (d > max * 1.2) continue; const c = d < 1 ? 1 : (w => w[0] * u[0] + w[1] * u[1])(dir(p, q)), cost = d * (1 + 6 * (1 - c)); if (!best || cost < best.cost) best = { q, cost }; } });
      if (best) found.push({ i, e, p, ...best });
    }
    for (const x of found.sort((a, b) => a.cost - b.cost)) {   // the straightest first; two ends facing each other are joined once
      if (settled.some(q => dm(q, x.p) < max)) continue;
      join(at[x.i], x.e, x.p, x.q, g, l); settled.push(x.p, x.q);
    }
    // (b) pieces of the line that hang apart although they are one in OpenStreetMap
    const lls = at.map(i => segs[i].ll), comp = components(lls, 4); let n = new Set(comp).size;
    if (n < 2) continue;
    const r = before.get(l), want = r ? new Set(components(r.at.map(i => raw[i].ll), 1)).size : n;
    while (n > want) {
      let best = null;
      lls.forEach((ll, i) => { for (const e of [0, 1]) { const p = ll[e ? ll.length - 1 : 0];
        lls.forEach((o, j) => { if (comp[j] === comp[i] || Math.abs(o[0][0] - p[0]) > 1) return;
          const x = nearest(p, o); if (x.d < max && (!best || x.d < best.d)) best = { ...x, i, j, e, p }; }); } });
      if (!best) break;
      join(at[best.i], best.e, best.p, best.q, g, l);
      const a = comp[best.i], b = comp[best.j]; for (let k = 0; k < comp.length; k++) if (comp[k] === a) comp[k] = b;
      n--;
    }
  }
  // most lines of the stroke go on there: the stroke itself is extended; otherwise a short link for the lines that do
  const ext = new Set(), out = segs.slice();
  for (const j of [...joins.values()].sort((a, b) => b.lines.length - a.lines.length)) {
    const s = out[j.si], id = j.si + '/' + j.e;
    if (!ext.has(id) && j.lines.length * 2 > s.s.reduce((t, [, ls]) => t + ls.length, 0)) {
      ext.add(id); out[j.si] = { ...s, ll: j.e ? [...s.ll, j.q] : [j.q, ...s.ll] };
    } else out.push({ ll: [j.p, j.q], s: mergeS(j.lines.map(([g, l]) => [g, [l]]), []) });
  }
  return out;
}

// Sideways steps: where a line changes from one carriageway or track to the one beside it, the merge joins the two by a
// short cross piece that is no street, and the line jumps (Wien Hbf, Wiedner Gürtel). The step is drawn as a long, flat
// change over instead (8 × its width, up to 220 m). Steps that follow a real street (staggered crossings) stay.
export function easeSteps(segs, raw) {
  if (!segs.length) return segs;
  const street = streetIndex(raw), N = nodes(segs, 3), at = new Map();
  segs.forEach((_, i) => { for (const e of [0, 1]) { const n = N.id(i, e); if (!at.has(n)) at.set(n, []); at.get(n).push([i, e]); } });
  // direction in which the line arrives at end e of stroke i, from the stroke that carries most of its lines on
  const arriving = (i, e) => {
    const mine = linesOf(segs[i]); let best = null, bn = 0;
    for (const [j, f] of at.get(N.id(i, e)) || []) { if (j === i) continue; let n = 0; for (const l of linesOf(segs[j])) if (mine.has(l)) n++; n += Math.min(length(segs[j].ll), 900) / 1000; if (n > bn && n >= 1) { bn = n; best = f ? segs[j].ll.slice().reverse() : segs[j].ll; } }
    if (!best) return null;
    const q = along(best, 50)?.p || best[best.length - 1]; return dir(q, best[0]);
  };
  segs.forEach((s, si) => {
    const seen = new Set();
    for (let guard = 0; guard < 40; guard++) {
      const ll = s.ll, made = ll.map((p, k) => { if (!k) return false; const a = ll[k - 1], u = dir(a, p), m = [(a[0] + p[0]) / 2, (a[1] + p[1]) / 2]; return dm(a, p) < 130 && !street(m, u); });
      let hit = null;
      for (let k = 1; k < ll.length && !hit; k++) {
        if (!made[k]) continue;
        let m = k; while (m + 1 < ll.length && made[m + 1]) m++;
        const A = ll[k - 1], B = ll[m], key = A.map(v => v.toFixed(5)) + '/' + B.map(v => v.toFixed(5));
        const from = k - 1, to = m; k = m;
        if (seen.has(key)) continue; seen.add(key);
        const back = ll.slice(0, from + 1).reverse(), fwd = ll.slice(to);
        const u = back.length > 1 ? dir(along(back, 50)?.p || back[back.length - 1], A) : arriving(si, 0);
        const v = fwd.length > 1 ? dir(B, along(fwd, 50)?.p || fwd[fwd.length - 1]) : (w => w && [-w[0], -w[1]])(arriving(si, 1));
        if (!u || !v || u[0] * v[0] + u[1] * v[1] < 0.87) continue;
        const c = dir(A, B), L = dm(A, B), h = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2], off = Math.abs(c[0] * h[1] - c[1] * h[0]) * L;
        if (off < 2 || off > 60) continue;
        const need = Math.min(220, off * 8) - Math.max(0, c[0] * h[0] + c[1] * h[1]) * L; if (need < 10) continue;
        hit = { back, fwd, need };
      }
      if (!hit) break;
      // half of the change over on each side; what one side is too short for goes to the other
      const lb = length(hit.back) * 0.8, lf = length(hit.fwd) * 0.8;
      let b = Math.min(hit.need / 2, lb), f = Math.min(hit.need - b, lf); b = Math.min(hit.need - f, lb);
      // the stretch replaced must be straight (a corner of the street stays)
      const straight = (pts, d) => { while (d > 5) { const q = along(pts, d); if (q && pts.slice(1, q.i).every(p => { const c = dir(pts[0], q.p), w = dir(pts[0], p); return Math.abs(c[0] * w[1] - c[1] * w[0]) * dm(pts[0], p) < 6; })) return d; d *= 0.7; } return 0; };
      b = straight(hit.back, b); f = straight(hit.fwd, f);
      const cut = (pts, d) => { if (d <= 0) return pts; const q = along(pts, d); return q ? [q.p, ...pts.slice(q.i)] : pts; };
      s = segs[si] = { ...s, ll: [...cut(hit.back, b).reverse(), ...cut(hit.fwd, f)] };
    }
  });
  return segs;
}

// a dead end that runs beside another stroke from the same junction (the lanes of a bus station next to the street, up to
// `sep` metres away) is drawn on that stroke, which is cut where the dead end stops
function foldSpurs(segs, sep, max) {
  for (let changed = true, guard = 0; changed && guard < 6; guard++) {
    changed = false;
    const N = nodes(segs, 10), at = new Map(), dead = new Set(), add = [];
    segs.forEach((_, i) => { for (const e of [0, 1]) { const n = N.id(i, e); if (!at.has(n)) at.set(n, []); at.get(n).push([i, e]); } });
    segs.forEach((s, i) => {
      const L = length(s.ll); if (dead.has(i) || L > max) return;
      for (const e of [0, 1]) {
        if (at.get(N.id(i, e)).length !== 1 || N.id(i, 0) === N.id(i, 1)) continue;
        const free = s.ll[e ? s.ll.length - 1 : 0];
        for (const [j, f] of at.get(N.id(i, 1 - e))) {
          if (j === i || dead.has(j)) continue;
          const t = f ? segs[j].ll.slice().reverse() : segs[j].ll, LT = length(t); if (LT < L * 0.7) continue;
          let bd = Infinity, bs = 0; for (let d = 0; d <= Math.min(LT, L * 1.4); d += 5) { const q = along(t, d)?.p || t[t.length - 1], x = dm(q, free); if (x < bd) { bd = x; bs = d; } }
          if (bd > sep || bs < L * 0.6) continue;
          const whole = LT - bs < 60, q = whole ? null : along(t, bs), part = whole ? t : [...t.slice(0, q.i), q.p];
          if (maxSep(s.ll, part) > sep) continue;
          add.push({ ...segs[j], ll: part, s: mergeS(segs[j].s, s.s) });
          if (!whole) add.push({ ...segs[j], ll: [q.p, ...t.slice(q.i)] });
          dead.add(i); dead.add(j); changed = true; break;
        }
        break;
      }
    });
    segs = segs.filter((_, i) => !dead.has(i)).concat(add);
  }
  return segs;
}

// a hook at a junction: the first piece of a stroke (under 40 m) runs out and straight back (turns by more than 115°)
export function dropHooks(segs) {
  for (const s of segs) for (const rev of [false, true]) {
    let ll = rev ? s.ll.slice().reverse() : s.ll, n = ll.length;
    while (ll.length > 2 && dm(ll[0], ll[1]) < 40) { const u = dir(ll[0], ll[1]), v = dir(ll[1], ll[2]); if (u[0] * v[0] + u[1] * v[1] > -0.42) break; ll = [ll[0], ...ll.slice(2)]; }
    if (ll.length < n) s.ll = rev ? ll.reverse() : ll;
  }
  return segs;
}

export function cleanupRoads(segs, raw = []) {
  if (!segs.length) return segs;
  segs = splitAtTouches(snapEnds(segs, 35));   // split where a loose end was joined on, so the junction can be contracted
  const o = { d: 45, inner: 250, sep: 70, detour: 400, bub: 700, spur: 60, onStreet: true, span: 60, direct: true };
  const out = foldSpurs(dropSpurs(dropDoubles(splitAtTouches(contract(segs, o)), o), o), 70, 350);
  // leftovers of a bus station: pieces of no length and small loops that start and end at the same point
  return easeSteps(splitAtTouches(foldSpurs(healBreaks(dropHooks(out).filter(x => { const a = x.ll[0], z = x.ll[x.ll.length - 1], len = length(x.ll);
    return len > 1 && !(Math.abs(a[0] - z[0]) < 1e-5 && Math.abs(a[1] - z[1]) < 1e-5 && len < 150); }), raw), 70, 350), 4), raw);
}
