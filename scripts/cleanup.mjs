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
function contract(segs, o = {}) {
  const D = o.d ?? 120, INNER = o.inner ?? 600;
  for (let round = 0; round < 3; round++) {
    const N = nodes(segs, SNAP), deg = new Map();
    segs.forEach((_, i) => { for (const e of [0, 1]) { const n = N.id(i, e); deg.set(n, (deg.get(n) || 0) + 1); } });
    const keyNodes = [...N.pos.keys()].filter(n => deg.get(n) !== 2);   // junctions and line ends
    const par = new Map(keyNodes.map(n => [n, n])); const f = n => { while (par.get(n) !== n) { par.set(n, par.get(par.get(n))); n = par.get(n); } return n; };
    // only junctions joined by a short piece of track form one throat — not tracks that merely pass close by
    // (Stuttgart Hbf: the S-Bahn tunnel runs under the main-line throat and must not be pulled into it)
    segs.forEach((s, i) => {
      const a = N.id(i, 0), b = N.id(i, 1);
      if (a === b || !par.has(a) || !par.has(b)) return;
      if (length(s.ll) < D * 1.5 && dm(N.pos.get(a), N.pos.get(b)) < D) par.set(f(a), f(b));
    });
    const members = new Map();
    for (const n of keyNodes) { const r = f(n); if (!members.has(r)) members.set(r, []); members.get(r).push(n); }
    const cluster = new Map(), centre = new Map();
    for (const [r, ms] of members) {
      if (ms.length < 2) continue;
      let w = 0, a = 0, o = 0; for (const m of ms) { const d = deg.get(m), p = N.pos.get(m); w += d; a += p[0] * d; o += p[1] * d; }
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
function splitAtTouches(segs) {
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
      if (d < SPLIT && (!best || d < best.d)) best = { d, sj, k, t };
    }
    if (!best) continue;
    const ll = segs[best.sj].ll, q = [ll[best.k][0] + (ll[best.k + 1][0] - ll[best.k][0]) * best.t, ll[best.k][1] + (ll[best.k + 1][1] - ll[best.k][1]) * best.t];
    if (dm(q, ll[0]) < SPLIT || dm(q, ll[ll.length - 1]) < SPLIT) continue;   // that is its end already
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

export function cleanupRoads(segs) {
  if (!segs.length) return segs;
  segs = splitAtTouches(snapEnds(segs, 35));   // split where a loose end was joined on, so the junction can be contracted
  const o = { d: 45, inner: 250, sep: 70, detour: 400, bub: 700, spur: 60 };
  const out = dropSpurs(dropDoubles(splitAtTouches(contract(segs, o)), o), o);
  // leftovers of a bus station: pieces of no length and small loops that start and end at the same point
  return out.filter(x => { const a = x.ll[0], z = x.ll[x.ll.length - 1], len = length(x.ll);
    return len > 1 && !(Math.abs(a[0] - z[0]) < 1e-5 && Math.abs(a[1] - z[1]) < 1e-5 && len < 150); });
}
