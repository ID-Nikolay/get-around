// Get Around — collapse parallel tracks into one centre line.
//
// OpenStreetMap maps every track separately, so a double-track U-Bahn or S-Bahn line shows up as
// two strokes (one per direction) that drift apart around stations and tunnels. Metro and commuter
// lines must look like one line, so for the categories in COLLAPSE (config.mjs) every stroke is
// matched against the strokes already placed: points that run parallel within the tolerance are
// merged and moved to the centre of all tracks, everything else is kept as a branch that starts and
// ends on the merged line. Buses are merged the same way; trams are left exactly as mapped.
//
//   collapseTracks(groups, segments, cfg)
//     groups   [{c: category, col}]
//     segments [{ll: [[lat, lon], …], s: [[group, [line, …]], …]}]
//     cfg      { category: { tol: metres, shared?: 'family', join?: metres } }   — see COLLAPSE in config.mjs
//   → new segments in the same shape.

const R = 6371000, K = Math.PI / 180;
const STEP = 8;          // resample tracks every 8 m
const MIN_RUN = 4;       // a parallel stretch must be ≥ 4 points (~30 m) to count (stops crossings from snapping)
const MAX_GAP = 4;       // short non-parallel gaps inside a shared stretch are bridged
const PARALLEL = 0.8;    // |cos| between directions to count as running alongside
const PARALLEL_TRAM = 0.92;   // trams: where another line turns off, the line going straight on must not follow it into the bend (Wien Hbf: 18 / O)

import { cleanupNetwork, cleanupRoads, easeSteps, dropHooks, splitAtTouches, healBreaks } from './cleanup.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const lenM = ll => { let d = 0; for (let i = 1; i < ll.length; i++) d += Math.hypot((ll[i][0] - ll[i - 1][0]) * 111320, (ll[i][1] - ll[i - 1][1]) * 111320 * Math.cos(ll[i][0] * Math.PI / 180)); return d; };
export function collapseTracks(groups, segments, cfg) {
  const out = [];
  const fams = new Map();
  for (const seg of segments) {
    const rest = [], byFam = new Map();
    for (const e of seg.s) {
      const c = cfg[groups[e[0]].c];
      if (!c) { rest.push(e); continue; }
      let k = c.shared ? 'f:' + c.shared : 'g:' + e[0];
      // S-Bahn tunnels are merged on their own: next to a station they would otherwise be pulled onto the main-line
      // tracks above them (Stuttgart Hbf, where the S-Bahn tunnel runs ~100 m from the platforms)
      // (only real tunnels: a short covered stretch under a road bridge stays with the tracks around it — München Hackerbrücke)
      if (seg.tun && seg.s.every(([g]) => groups[g].c === 'sbahn') && lenM(seg.ll) >= 400) k += '|tunnel';
      // polish (curve smoothing): railways yes, buses no — buses turn at street corners (roads: keep corners exact);
      // trams keep their street corners too (corners: true)
      if (!fams.has(k)) fams.set(k, { tol: c.tol, centre: c.centre || c.tol, polish: c.polish ?? !!c.shared, roads: c.polish === false || !!c.corners, tidy: c.tidy ?? true, cleanup: c.cleanup ?? true, join: c.join ? { key: c.joinKey || groups[e[0]].c, tol: c.join, cleanup: c.cleanup ?? true } : null, strokes: [] });
      if (!byFam.has(k)) byFam.set(k, []);
      byFam.get(k).push(e);
    }
    if (rest.length) out.push({ ll: seg.ll, s: rest });
    for (const [k, s] of byFam) fams.get(k).strokes.push({ ll: seg.ll, s });
  }
  // two passes: the second one cleans up tracks that only became parallel after the first merge
  const twice = (strokes, tol, centre, tidy, polish, roads) =>
    collapseFamily((x => roads ? splitAtTouches(x, 1) : x)(collapseFamily(strokes, tol, centre, false, false, roads).map(x => ({ ll: x.ll, s: x.s }))), tol, centre, tidy, polish, roads);
  const joins = new Map();   // join: lines collapsed on their own first, then lines of one category on the same track joined
  const done = [...fams].map(([k, f]) => [k, f, twice(f.strokes, f.tol, f.centre, f.tidy, f.polish, f.roads)]);
  const mergedCopy = new Map(done.map(([k, , res]) => [k, res.map(x => ({ ll: x.ll.map(p => [...p]), s: x.s }))]));   // for the debug dump: the clean-up changes strokes in place   // tidy: false → no curves drawn at branches (buses)
  // where a tunnel family meets the tracks around it (the portal), the clean-up must not cut the last piece to it as a
  // dead end: those ends are anchors (16.12.2026, München Stammstrecke portal)
  const anchorsFor = k => done.filter(([k2]) => k2 !== k && k2.split('|')[0] === k.split('|')[0]).flatMap(([, , r]) => r.flatMap(x => [x.ll[0], x.ll[x.ll.length - 1]]));
  const cleaned = new Map();
  for (const [k, f, res] of done) {
    if (!f.join) { cleaned.set(k, f.roads ? cleanupRoads(res, f.strokes) : !f.cleanup ? res : cleanupNetwork(res, anchorsFor(k))); continue; }   // stations tidied (cleanup.mjs); buses: only bus-station knots; trams: none
    if (!joins.has(f.join.key)) joins.set(f.join.key, { tol: f.join.tol, cleanup: f.join.cleanup, tidy: f.tidy, corners: f.roads, strokes: [], raw: [] });
    if (f.roads) joins.get(f.join.key).raw.push(...f.strokes);
    joins.get(f.join.key).strokes.push(...res.map(x => ({ ll: x.ll, s: x.s })));
  }
  // a tunnel's ends are joined to the nearest end of the tracks around it (within 150 m), so the line runs on into
  // the tunnel without a gap (Stuttgart Hbf tief, München Hbf)
  for (const [k, segs] of cleaned) {
    if (!k.endsWith('|tunnel')) continue;
    const around = cleaned.get(k.split('|')[0]) || [];
    // only ends of strokes that carry some of the tunnel's lines (the S-Bahn going on above ground)
    const ends = around.flatMap(x => [x.ll[0], x.ll[x.ll.length - 1]].map(p => [p, new Set(x.s.flatMap(([, l]) => l))]));
    const dist = (p, q) => Math.hypot((p[0] - q[0]) * 111320, (p[1] - q[1]) * 111320 * Math.cos(p[0] * Math.PI / 180));
    const own = segs.flatMap(x => [x.ll[0], x.ll[x.ll.length - 1]]);
    for (const x of segs) for (const e of [0, x.ll.length - 1]) {
      const p = x.ll[e];
      if (own.filter(q => dist(p, q) < 10).length > 1) continue;   // joined to more tunnel: not a portal
      const mine = x.s.flatMap(([, l]) => l);
      let best = null, bd = 150;
      for (const [q, ls] of ends) { const d = dist(p, q); if (d < bd && mine.some(l => ls.has(l))) { bd = d; best = q; } }
      // the end point itself moves there (no right-angled dog-leg at the portal), unless that would leave nothing of the stroke
      if (best && bd > 1) { if (x.ll.length > 2) x.ll[e] = [...best]; else if (e === 0) x.ll.unshift([...best]); else x.ll.push([...best]); }
    }
  }
  // safety net (16.12.2026): every stretch a line had after the merge must still be drawn for that line after the
  // station clean-up, within 130 m (parallel strands are folded up to 120 m apart). A stroke that lost a stretch
  // (München Hackerbrücke: 400 m of the main line and S-Bahn gone) is put back whole, for the lines that lost it
  for (const [k, f, res] of done) if (cleaned.has(k) && !f.roads && f.cleanup) cleaned.set(k, restoreGaps(res, cleaned.get(k), 130));
  debugDump(done, cleaned, mergedCopy);
  for (const segs of cleaned.values()) out.push(...segs);
  for (const j of joins.values()) { const res = twice(j.strokes, j.tol, j.tol, j.tidy, false, j.corners); out.push(...(j.cleanup ? cleanupNetwork(res) : j.corners ? easeSteps(splitAtTouches(healBreaks(dropHooks(res), j.raw), 4), j.raw) : res)); }
  return out;
}

// tol: tracks this close and parallel are one line. centre: only tracks within this distance pull the
// drawn line towards them (full weight up to centre, fading out by 2 × centre) — a branch that is
// already leaving still belongs to the line but no longer drags it sideways, so the split point stays
// on the main line instead of drifting towards the branch.
function collapseFamily(strokes, tol, centre = tol, tidy = true, smooth = false, roads = false) {
  if (!strokes.length) return [];
  let lat0 = 0, n0 = 0;
  for (const s of strokes) for (const p of s.ll) { lat0 += p[0]; n0++; }
  lat0 /= n0;
  const cx = Math.cos(lat0 * K);
  const toXY = ([a, o]) => [o * K * cx * R, a * K * R];
  const toLL = ([x, y]) => [y / R / K, x / R / K / cx];

  // resample + tangents
  const S = strokes.map((s, id) => {
    const pts = resample(s.ll.map(toXY), STEP, roads);   // roads (buses): keep street corners
    return { id, pts, tan: tangents(pts), sig: s.s, len: pts.length };
  }).map(st => ({ ...st, busy: st.sig.reduce((t, [, ls]) => t + ls.length, 0) }))
    // busiest tracks first (most lines), then longest: the main line is laid down first and branches attach to it
    .sort((a, b) => b.busy - a.busy || b.len - a.len);

  const cell = tol;
  const grid = new Map();
  const gk = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  const polys = [];   // {nodes: [node], head, tail}
  const links = [];   // {a, b, use}
  const landed = [];  // [end point of a stroke, network node it landed on, its lines]
  const addUse = (node, sig) => { for (const [g, ls] of sig) { let s = node.use.get(g); if (!s) node.use.set(g, s = new Set()); ls.forEach(l => s.add(l)); } };
  const addPos = (node, sid, p) => { let a = node.acc.get(sid); if (!a) node.acc.set(sid, a = [0, 0, 0]); a[0] += p[0]; a[1] += p[1]; a[2]++; };

  for (const st of S) {
    const { pts, tan } = st;
    // 1. nearest parallel node of the existing network for every point
    const m = pts.map((p, i) => {
      const [ix, iy] = [Math.floor(p[0] / cell), Math.floor(p[1] / cell)];
      let best = null, bd = tol;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const nd of grid.get((ix + dx) + ',' + (iy + dy)) || []) {
          const d = Math.hypot(nd.x - p[0], nd.y - p[1]);
          // …and beside it, not ahead of it: past the end of a branch a track is not matched to its last node over and over
          // (München Hackerbrücke: 120 m of the main line all fell onto one end node and vanished, 17.12.2026)
          if (d < bd && Math.abs(nd.tx * tan[i][0] + nd.ty * tan[i][1]) >= (roads && tol <= 25 ? PARALLEL_TRAM : PARALLEL)
              && Math.abs((p[0] - nd.x) * nd.tx + (p[1] - nd.y) * nd.ty) <= STEP * 1.5) { bd = d; best = nd; }
        }
      }
      return best;
    });
    // 2. drop short matched runs in the middle (crossings, brushing past another track)
    runs(m, x => x != null).forEach(([a, b]) => { if (b - a < MIN_RUN && a > 0 && b < m.length) for (let i = a; i < b; i++) m[i] = null; });
    // 3. walk the stroke
    const newPolys = [], at = [];   // at: the network node each end of the stroke landed on
    let prev = null, i = 0;
    while (i < pts.length) {
      if (m[i]) {
        const nd = m[i]; if (i === 0) at[0] = nd; if (i === pts.length - 1) at[1] = nd;
        addPos(nd, st.id, pts[i]); addUse(nd, st.sig);
        if (prev && prev !== nd) connect(prev, nd, st.sig);
        prev = nd; i++; continue;
      }
      let j = i; while (j < pts.length && !m[j]) j++;
      const next = j < pts.length ? m[j] : null;
      if (prev && next && j - i <= MAX_GAP) { i = j; continue; }  // short gap: bridged by connect()
      // unmatched stretch → new branch of the network
      const nodes = [];
      for (let k = i; k < j; k++) {
        const nd = { x: pts[k][0], y: pts[k][1], tx: tan[k][0], ty: tan[k][1], acc: new Map(), use: new Map(), poly: null, idx: nodes.length };
        addPos(nd, st.id, pts[k]); addUse(nd, st.sig);
        nodes.push(nd); if (k === 0) at[0] = nd; if (k === pts.length - 1) at[1] = nd;
      }
      const poly = { nodes, head: prev, tail: next, sig: st.sig };
      nodes.forEach(nd => { nd.poly = poly; });
      polys.push(poly); newPolys.push(poly);
      prev = null; i = j;
    }
    // index the new nodes only now, so a stroke never matches itself
    landed.push([pts[0], at[0], st.sig], [pts[pts.length - 1], at[1], st.sig]);
    for (const p of newPolys) for (const nd of p.nodes) { const k = gk(nd.x, nd.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(nd); }
  }

  function connect(a, b, sig) {
    if (a.poly === b.poly && Math.abs(a.idx - b.idx) <= 2 * MAX_GAP + 6) {
      const [lo, hi] = a.idx < b.idx ? [a.idx, b.idx] : [b.idx, a.idx];
      for (let k = lo; k <= hi; k++) addUse(a.poly.nodes[k], sig);
    } else links.push({ a, b, sig });
  }

  // strokes that met at a point in the input and share a line must still meet: if their ends landed on different nodes,
  // they are linked (Wien Hbf: tram 18 stopped 30 m short of the tracks it shares with the O)
  if (roads) {
    const meet = new Map();
    for (const e of landed) { const k = e[0].map(v => Math.round(v)).join(); if (!meet.has(k)) meet.set(k, []); meet.get(k).push(e); }
    for (const es of meet.values()) for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      const a = es[i][1], b = es[j][1]; if (!a || !b || a === b) continue;
      const B = new Map(es[j][2].map(([g, ls]) => [g, new Set(ls)]));
      const both = es[i][2].map(([g, ls]) => [g, ls.filter(l => B.get(g)?.has(l))]).filter(([, ls]) => ls.length);
      if (both.length) connect(a, b, both);
    }
  }

  // final node positions: centre of every track that ran alongside (each track counts once).
  // A track's offset from the branch is interpolated over nodes it skipped, so the centre line stays smooth.
  for (const p of polys) {
    const nodes = p.nodes;
    const sids = new Map(); // stroke → [[idx, dx, dy]]
    nodes.forEach((nd, k) => {
      for (const [sid, [sx, sy, c]] of nd.acc) {
        if (!sids.has(sid)) sids.set(sid, []);
        sids.get(sid).push([k, sx / c - nd.x, sy / c - nd.y]);
      }
    });
    const ox = new Float64Array(nodes.length), oy = new Float64Array(nodes.length), on = new Float64Array(nodes.length);
    for (const obs of sids.values()) {
      for (let q = 0; q < obs.length; q++) {
        const [k, dx, dy] = obs[q];
        const wt = (x, y) => { const d = Math.hypot(x, y); return d <= centre ? 1 : d >= 2 * centre ? 0 : (2 * centre - d) / centre; };
        const add = (j, x, y) => { const w = wt(x, y); ox[j] += w * x; oy[j] += w * y; on[j] += w; };
        add(k, dx, dy);
        const nx = obs[q + 1];
        if (nx && nx[0] - k > 1 && nx[0] - k <= 3 * MAX_GAP + 8) {
          for (let j = k + 1; j < nx[0]; j++) { const t = (j - k) / (nx[0] - k); add(j, dx + (nx[1] - dx) * t, dy + (nx[2] - dy) * t); }
        }
      }
    }
    // roads (buses, trams): the line keeps the shape of the busiest track or carriageway exactly. Averaging it with the
    // others made it step sideways wherever one of them started or ended (Wien Hbf: buses in zigzag along the Gürtel)
    if (roads) { for (const nd of nodes) nd.p = [nd.x, nd.y]; continue; }
    const raw = nodes.map((nd, k) => on[k] ? [nd.x + ox[k] / on[k], nd.y + oy[k] / on[k]] : [nd.x, nd.y]);
    // light smoothing so the averaged line does not wobble
    const W = 3;
    nodes.forEach((nd, k) => {
      const a = Math.max(0, k - W), b = Math.min(raw.length - 1, k + W);
      const w = Math.min(k - a, b - k); // symmetric window, shrinking at the ends
      let x = 0, y = 0;
      for (let d = -w; d <= w; d++) { x += raw[k + d][0]; y += raw[k + d][1]; }
      nd.p = [x / (2 * w + 1), y / (2 * w + 1)];
    });
  }
  const pos = nd => nd.p;

  // pieces: split each branch where the set of lines changes
  const sigKey = use => JSON.stringify([...use.entries()].map(([g, s]) => [g, [...s].sort((a, b) => a - b)]).sort((a, b) => a[0] - b[0]));
  const pieces = [];
  for (const p of polys) {
    const nodes = p.nodes;
    let start = 0;
    for (let k = 1; k <= nodes.length; k++) {
      if (k < nodes.length && sigKey(nodes[k].use) === sigKey(nodes[start].use)) continue;
      const pts = nodes.slice(start, Math.min(k + 1, nodes.length)).map(pos);
      if (start === 0 && p.head) pts.unshift(pos(p.head));
      if (k === nodes.length && p.tail) pts.push(pos(p.tail));
      pieces.push({ pts, key: sigKey(nodes[start].use) });
      start = k;
    }
  }
  for (const l of links) {
    const use = new Map(); for (const [g, ls] of l.sig) use.set(g, new Set(ls));
    pieces.push({ pts: [pos(l.a), pos(l.b)], key: sigKey(use) });
  }
  // tidy only after the last pass (a curved branch must not be merged again)
  return (tidy ? (smooth ? x => chain(polish(x)) : x => x)(finish(tidyEnds(chain(absorb(dedupe(pieces)))))) : chain(dedupe(pieces))).map(({ pts, key }) => ({ ll: simplify(pts, 1.5).map(toLL).map(([a, o]) => [+a.toFixed(5), +o.toFixed(5)]), s: JSON.parse(key) }))
    .filter(s => s.ll.length >= 2 && s.ll.some(p => p[0] !== s.ll[0][0] || p[1] !== s.ll[0][1]));
}

// Pieces that run along the same path (the same stretch reached by two strokes, or a straight link next to
// the stretch it bridges) are one piece carrying all their lines — otherwise they are drawn twice, slightly
// apart, and split the line into short fragments.
function dedupe(pieces) {
  const len = pts => { let l = 0; for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return l; };
  const dist = (p, pts) => { let b = Infinity; for (let k = 1; k < pts.length; k++) b = Math.min(b, segDist(p, pts[k - 1], pts[k])); return b; };
  const same = (A, B) => A.every(p => dist(p, B) < 12) && B.every(p => dist(p, A) < 12);
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ends = (A, B) => { const a0 = A[0], a1 = A[A.length - 1], b0 = B[0], b1 = B[B.length - 1]; return (d(a0, b0) < 15 && d(a1, b1) < 15) || (d(a0, b1) < 15 && d(a1, b0) < 15); };
  const live = pieces.filter(p => p.pts.length >= 2 && len(p.pts) >= 1).map(p => ({ ...p }));
  const G = 40, grid = new Map(), gk = p => Math.floor(p[0] / G) + ',' + Math.floor(p[1] / G);
  live.forEach((p, i) => { const k = gk(p.pts[0]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const gone = new Set();
  live.forEach((p, i) => {
    if (gone.has(i)) return;
    const [x, y] = [Math.floor(p.pts[0][0] / G), Math.floor(p.pts[0][1] / G)], [x1, y1] = [Math.floor(p.pts[p.pts.length - 1][0] / G), Math.floor(p.pts[p.pts.length - 1][1] / G)];
    const cand = new Set();
    for (const [cx, cy] of [[x, y], [x1, y1]]) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of grid.get((cx + dx) + ',' + (cy + dy)) || []) if (j > i && !gone.has(j)) cand.add(j);
    for (const j of cand) {
      const q = live[j];
      if (!ends(p.pts, q.pts) || !same(p.pts, q.pts)) continue;
      p.key = unionKeys(p.key, q.key); gone.add(j);
    }
  });
  return live.filter((_, i) => !gone.has(i));
}
// A piece that runs along part of a longer piece (typically a straight link between two nodes of the same
// track) is folded into it: the longer piece is cut where the short one starts and ends, and the stretch in
// between carries the lines of both.
function absorb(pieces) {
  const plen = pts => { let l = 0; for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return l; };
  // arc position and distance of the point on pts nearest to p
  const proj = (p, pts) => { let best = [Infinity, 0], acc = 0;
    for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
      const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l))) : 0;
      const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); if (d < best[0]) best = [d, acc + t * l]; acc += l; }
    return best; };
  const sample = pts => { const out = [pts[0]]; const L = plen(pts); for (let s = 8; s < L; s += 8) out.push(alongPoint(pts, s)); out.push(pts[pts.length - 1]); return out; };
  const cutAt = (pts, s0, s1) => { // pieces of pts for [0,s0], [s0,s1], [s1,end]
    const parts = [[], [], []]; let acc = 0; const P0 = alongPoint(pts, s0), P1 = alongPoint(pts, s1);
    parts[0].push(pts[0]);
    for (let k = 1; k < pts.length; k++) { acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const i = acc <= s0 ? 0 : acc <= s1 ? 1 : 2; parts[i].push(pts[k]); }
    parts[0].push(P0); parts[1].unshift(P0); parts[1].push(P1); parts[2].unshift(P1);
    return parts; };
  let list = pieces.slice();
  const boxes = new Map(), box = pts => { if (!boxes.has(pts)) { let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of pts) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; boxes.set(pts, b); } return boxes.get(pts); };
  const G = 60;
  for (let round = 0; round < 4; round++) {
    let changed = false;
    const grid = new Map();
    list.forEach((p, i) => { for (const q of sample(p.pts)) { const k = Math.floor(q[0] / G) + ',' + Math.floor(q[1] / G); if (!grid.has(k)) grid.set(k, new Set()); grid.get(k).add(i); } });
    const gone = new Set(), add = [];
    const order = list.map((p, i) => [plen(p.pts), i]).sort((a, b) => a[0] - b[0]);
    for (const [L, i] of order) {
      if (gone.has(i) || L < 10 || L > 400) continue;
      const S = sample(list[i].pts), c = new Set();
      const [x, y] = S[0]; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of grid.get((Math.floor(x / G) + dx) + ',' + (Math.floor(y / G) + dy)) || []) c.add(j);
      for (const j of c) {
        if (j === i || gone.has(j)) continue;
        const B = list[j].pts, bb = box(B); if (S.some(q => q[0] < bb[0] - 12 || q[0] > bb[2] + 12 || q[1] < bb[1] - 12 || q[1] > bb[3] + 12) || plen(B) < L + 5) continue;
        const pr = S.map(q => proj(q, B)); if (pr.some(([d]) => d > 12)) continue;
        // must run along B, not fold back on itself
        let ok = true; const dir = Math.sign(pr[pr.length - 1][1] - pr[0][1]);
        for (let k = 1; k < pr.length; k++) if ((pr[k][1] - pr[k - 1][1]) * dir < -4) { ok = false; break; }
        if (!ok || !dir) continue;
        const s0 = Math.min(pr[0][1], pr[pr.length - 1][1]), s1 = Math.max(pr[0][1], pr[pr.length - 1][1]);
        const parts = cutAt(B, s0, s1), key = unionKeys(list[j].key, list[i].key);
        if (s0 > 3) add.push({ pts: parts[0], key: list[j].key });
        add.push({ pts: parts[1], key });
        if (plen(B) - s1 > 3) add.push({ pts: parts[2], key: list[j].key });
        gone.add(i); gone.add(j); changed = true; break;
      }
    }
    list = list.filter((_, i) => !gone.has(i)).concat(add.filter(p => p.pts.length >= 2));
    if (!changed) break;
  }
  return list;
}
function unionKeys(a, b) {
  const m = new Map();
  for (const [g, ls] of [...JSON.parse(a), ...JSON.parse(b)]) { if (!m.has(g)) m.set(g, new Set()); ls.forEach(l => m.get(g).add(l)); }
  return JSON.stringify([...m.entries()].map(([g, s]) => [g, [...s].sort((x, y) => x - y)]).sort((x, y) => x[0] - y[0]));
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
// last clean-up: tracks never turn sharply, so a point where a drawn line folds back (> 100°) is left over
// from joining pieces — drop it, whatever the length of its arms
function finish(pieces) {
  for (const p of pieces) p.pts = despike(p.pts, Infinity, -0.17);
  return dedupe(pieces);
}

// ---------- polish: how each line runs through junctions (railway) ----------
// After merging, a line can still (a) run a short dead-end spur next to its real path (the other direction's
// track at a flyover), (b) stop and restart a little further on, or turn sharply where two pieces meet, and
// (c) make a sharp step where it leaves a bundle. Each is fixed per line: spurs are dropped, gaps and sharp
// turns are replaced by the widest smooth curve that fits both sides, and sharp steps inside a piece are eased.
const toks = key => JSON.parse(key).flatMap(([g, ls]) => ls.map(l => g + ':' + l));
const fromToks = ts => { const m = new Map(); for (const t of ts) { const [g, l] = t.split(':').map(Number); if (!m.has(g)) m.set(g, []); m.get(g).push(l); }
  return m.size ? JSON.stringify([...m].map(([g, ls]) => [g, ls.sort((a, b) => a - b)]).sort((a, b) => a[0] - b[0])) : null; };
const plen = pts => { let l = 0; for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return l; };
// pts split at arc length s: [start…s], [s…end]
function splitAt(pts, s) {
  const Q = alongPoint(pts, s); let acc = 0, k = 1;
  for (; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); if (acc + d >= s) break; acc += d; }
  return [pts.slice(0, k).concat([Q]), [Q].concat(pts.slice(k))];
}
function polish(pieces) {
  let P = pieces.map(p => ({ pts: p.pts, t: new Set(toks(p.key)) })).filter(p => p.t.size && p.pts.length >= 2 && plen(p.pts) >= 5);   // stubs shorter than 5 m only confuse the junctions
  const EPS = 3, end = (p, i) => i ? p.pts[p.pts.length - 1] : p.pts[0];
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < EPS;
  const at = (tok, q) => P.flatMap(p => p.t.has(tok) ? [0, 1].filter(i => same(end(p, i), q)).map(i => [p, i]) : []);
  const allToks = () => [...new Set(P.flatMap(p => [...p.t]))];
  const inward = (p, i) => i ? p.pts.slice().reverse() : p.pts;   // from the end at i into the piece

  // (a) dead-end spurs: from a free end back to a junction where the line also carries on two other ways
  for (const tok of allToks()) {
    for (const p0 of P.filter(p => p.t.has(tok))) for (const i0 of [0, 1]) {
      if (!p0.t.has(tok) || at(tok, end(p0, i0)).length !== 1) continue;
      const chain = [p0]; let p = p0, i = 1 - i0, L = plen(p0.pts);
      for (let guard = 0; guard < 20 && L <= 600; guard++) {
        const o = at(tok, end(p, i)).filter(([q]) => q !== p);
        if (o.length >= 2) { for (const q of chain) q.t.delete(tok); break; }   // spur: drop the line from it
        if (o.length !== 1 || chain.includes(o[0][0])) break;
        p = o[0][0]; i = 1 - o[0][1]; chain.push(p); L += plen(p.pts);
      }
    }
  }
  // isolated fragments: a short stretch of a line, joined to nothing of the same line at either end, next to
  // where the line runs anyway (a station track used by one direction) — the line is drawn on its main path
  for (const tok of allToks()) {
    const seen = new Set();
    for (const p0 of P.filter(p => p.t.has(tok))) {
      if (seen.has(p0)) continue;
      // collect the connected run of pieces with this line
      const run = [p0], stack = [p0]; seen.add(p0); let free = 0;
      while (stack.length) { const p = stack.pop();
        for (const i of [0, 1]) { const o = at(tok, end(p, i)).filter(([q]) => q !== p); if (!o.length) free++;
          for (const [q] of o) if (!seen.has(q)) { seen.add(q); run.push(q); stack.push(q); } } }
      const L = run.reduce((t, p) => t + plen(p.pts), 0);
      if (L > 600 || free < 2) continue;
      const others = P.filter(p => p.t.has(tok) && !run.includes(p));
      if (!others.length) continue;
      const close = run.every(p => resample(p.pts, 20).every(q => others.some(o => o.pts.some((r, k) => k > 0 && segDist(q, o.pts[k - 1], r) < 200))));
      if (close) for (const p of run) p.t.delete(tok);
    }
  }
  P = P.filter(p => p.t.size);

  // (b) gaps and sharp turns between two pieces of a line → one smooth curve
  const done = new Set();
  for (let round = 0; round < 400; round++) {
    let pair = null;
    for (const tok of allToks()) {
      const ends = P.filter(p => p.t.has(tok)).flatMap(p => [[p, 0], [p, 1]]);
      for (const [A, ia] of ends) {
        const here = at(tok, end(A, ia));
        let B, ib;
        if (here.length === 2) {                                         // two pieces meet: is it a sharp turn?
          [B, ib] = here.find(([q, j]) => q !== A || j !== ia) || []; if (!B || B === A) continue;
          const a = inward(A, ia), b = inward(B, ib), qa = alongPoint(a, 30), qb = alongPoint(b, 30);
          const u = qa && unit([a[0][0] - qa[0], a[0][1] - qa[1]]), v = qb && unit([qb[0] - b[0][0], qb[1] - b[0][1]]);
          if (!u || !v) continue;
          if (u[0] * v[0] + u[1] * v[1] > Math.cos(35 * Math.PI / 180)) {
            // not a sharp turn — but is there a sideways step close by (a line leaving a bundle for a parallel track)?
            const around = [...a.slice().reverse(), ...b.slice(1)], la = plen(a), r = resample(around, 8), j0 = Math.round(la / 8);
            let worst = 0;
            for (let k = Math.max(2, j0 - 15); k < Math.min(r.length - 2, j0 + 15); k++) {
              const p1 = unit([r[k][0] - r[k - 2][0], r[k][1] - r[k - 2][1]]), p2 = unit([r[k + 2][0] - r[k][0], r[k + 2][1] - r[k][1]]);
              if (p1 && p2) worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, p1[0] * p2[0] + p1[1] * p2[1]))));
            }
            if (worst < 10 * Math.PI / 180) continue;
          }
        } else if (here.length === 1) {                                  // the line stops: does it restart nearby?
          let best = null;
          for (const [q, j] of ends) { if (q === A) continue; const e = end(q, j), d = Math.hypot(e[0] - end(A, ia)[0], e[1] - end(A, ia)[1]);
            if (d >= EPS && d <= 150 && at(tok, e).length === 1 && (!best || d < best[2])) best = [q, j, d]; }
          if (!best) continue; [B, ib] = best;
        } else continue;
        const id = [tok, ...[end(A, ia), end(B, ib)].map(e => e.map(Math.round).join('/')).sort()].join();
        if (done.has(id)) continue; done.add(id);
        pair = { tok, A, ia, B, ib }; break;
      }
      if (pair) break;
    }
    if (!pair) break;
    fillet(pair);
  }
  // the line's path from the end (p, i) inward, carrying on through the next pieces of the line, up to 300 m
  function path(tok, p, i) {
    const parts = [], seen = new Set([p]); let L = 0;
    for (;;) {
      const pts = inward(p, i); parts.push({ p, i, pts, from: L }); L += plen(pts);
      if (L >= 400) break;
      const o = at(tok, end(p, 1 - i)).filter(([q]) => q !== p);
      if (o.length !== 1 || seen.has(o[0][0])) break;
      [p, i] = o[0]; seen.add(p);
    }
    const pts = parts.flatMap((x, k) => k ? x.pts.slice(1) : x.pts);
    return { parts, pts, len: L };
  }
  function fillet({ tok, A, ia, B, ib }) {
    // the lines that make this move together: on both pieces, and doing the same at these ends
    const gap = !same(end(A, ia), end(B, ib));
    const T = [...A.t].filter(t => B.t.has(t) && (gap ? at(t, end(A, ia)).length === 1 && at(t, end(B, ib)).length === 1 : at(t, end(A, ia)).length === 2));
    if (!T.includes(tok)) T.push(tok);
    const pa = path(tok, A, ia), pb = path(tok, B, ib), a = pa.pts, b = pb.pts;
    // the curve must reach past any bend near the junction (the step it replaces)
    const reach = pts => { const r = resample(pts, 8); let last = 0;
      for (let k = 2; k < Math.min(r.length - 2, 38); k++) { const p1 = unit([r[k][0] - r[k - 2][0], r[k][1] - r[k - 2][1]]), p2 = unit([r[k + 2][0] - r[k][0], r[k + 2][1] - r[k][1]]);
        if (p1 && p2 && p1[0] * p2[0] + p1[1] * p2[1] < Math.cos(8 * Math.PI / 180)) last = k * 8 + 16; }
      return last; };
    const ma = reach(a), mb = reach(b);
    let best = null;
    for (let sa = 0; sa <= Math.min(300, pa.len * 0.8); sa += 10) for (let sb = 0; sb <= Math.min(300, pb.len * 0.8); sb += 10) {
      if (sa < Math.min(ma, pa.len * 0.8 - 10) || sb < Math.min(mb, pb.len * 0.8 - 10)) continue;
      const PA = alongPoint(a, sa), PB = alongPoint(b, sb), qa = alongPoint(a, sa + 15), qb = alongPoint(b, sb + 15);
      if (!PA || !PB || !qa || !qb) continue;
      const tA = unit([PA[0] - qa[0], PA[1] - qa[1]]), tB = unit([qb[0] - PB[0], qb[1] - PB[1]]), c = unit([PB[0] - PA[0], PB[1] - PA[1]]);
      if (!tA || !tB || !c || c[0] * tA[0] + c[1] * tA[1] < 0.2 || c[0] * tB[0] + c[1] * tB[1] < 0.2) continue;
      const chord = Math.hypot(PB[0] - PA[0], PB[1] - PA[1]), th = Math.acos(Math.max(-1, Math.min(1, tA[0] * tB[0] + tA[1] * tB[1])));
      let score;
      if (th < 15 * Math.PI / 180) {
        // both sides run (nearly) the same way: a long, gentle S across the sideways step
        const side = Math.abs((PB[0] - PA[0]) * tA[1] - (PB[1] - PA[1]) * tA[0]);
        if (chord < 20 || side / chord > 0.2) continue;
        score = 1000 - (sa + sb);
      } else {
        // a turn: the arc whose chord halves it, as wide as possible
        const h = unit([tA[0] + tB[0], tA[1] + tB[1]]); if (!h) continue;
        if (1 - (c[0] * h[0] + c[1] * h[1]) > 0.02) continue;
        score = Math.min(chord / (2 * Math.sin(th / 2)), 250) - (sa + sb) / 100;
      }
      if (!best || score > best.score) best = { sa, sb, PA, PB, tA, tB, chord, score };
    }
    if (!best) return;
    const { sa, sb, PA, PB, tA, tB, chord } = best;
    // the stretch within s of the end loses the lines T (across as many pieces as it covers)
    const cut = (pp, s) => {
      for (const { p, i, pts, from } of pp.parts) {
        if (s <= from) break;
        const L = plen(pts), rest = new Set([...p.t].filter(t => !T.includes(t)));
        if (s >= from + L - 0.5) { p.t = rest; continue; }                  // wholly inside: just drop the lines
        const [near, far] = splitAt(pts, s - from);
        p.pts = i ? far.slice().reverse() : far;
        if (rest.size) P.push({ pts: near, t: rest });
      }
    };
    cut(pa, sa); cut(pb, sb);
    P = P.filter(p => p.t.size);
    const C1 = [PA[0] + tA[0] * chord * 0.4, PA[1] + tA[1] * chord * 0.4], C2 = [PB[0] - tB[0] * chord * 0.4, PB[1] - tB[1] * chord * 0.4];
    const curve = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16, u = 1 - t;
      curve.push([u ** 3 * PA[0] + 3 * u * u * t * C1[0] + 3 * u * t * t * C2[0] + t ** 3 * PB[0], u ** 3 * PA[1] + 3 * u * u * t * C1[1] + 3 * u * t * t * C2[1] + t ** 3 * PB[1]]); }
    P.push({ pts: curve, t: new Set(T) });
  }

  // (c) ease sharp steps inside a piece (where it leaves a bundle sideways): smooth only around them,
  // never moving a point more than 40 m, and keep the ends where they are
  for (const p of P) {
    if (plen(p.pts) < 60) continue;
    const r = resample(p.pts, 8), n = r.length;
    const turn = i => { const a = r[Math.max(0, i - 3)], b = r[i], c = r[Math.min(n - 1, i + 3)];
      const u = unit([b[0] - a[0], b[1] - a[1]]), v = unit([c[0] - b[0], c[1] - b[1]]); return u && v ? Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) : 0; };
    const sharp = r.map((_, i) => turn(i) > 15 * Math.PI / 180);
    if (!sharp.some(Boolean)) continue;
    const w = r.map((_, i) => { let d = Infinity; for (let k = Math.max(0, i - 25); k < Math.min(n, i + 26); k++) if (sharp[k]) d = Math.min(d, Math.abs(k - i)); return d <= 12 ? 1 : d <= 25 ? (25 - d) / 13 : 0; });
    let cur = r.map(q => q.slice());
    for (let it = 0; it < 80; it++) {
      cur = cur.map((q, i) => { if (i === 0 || i === n - 1 || !w[i]) return q;
        const m = [(cur[i - 1][0] + cur[i + 1][0]) / 2, (cur[i - 1][1] + cur[i + 1][1]) / 2];
        let x = q[0] + (m[0] - q[0]) * 0.5 * w[i], y = q[1] + (m[1] - q[1]) * 0.5 * w[i];
        const dx = x - r[i][0], dy = y - r[i][1], d = Math.hypot(dx, dy); if (d > 40) { x = r[i][0] + dx * 40 / d; y = r[i][1] + dy * 40 / d; }
        return [x, y]; });
    }
    p.pts = cur;
  }
  return P.filter(p => p.pts.length >= 2 && p.t.size).map(p => ({ pts: p.pts, key: fromToks(p.t) }));
}

// join pieces with the same lines end-to-end into longer strokes (smoother offsets, smaller files)
function chain(pieces) {
  const byKey = new Map();
  for (const p of pieces) { if (p.pts.length < 2) continue; if (!byKey.has(p.key)) byKey.set(p.key, []); byKey.get(p.key).push(p); }
  const out = [];
  const pk = p => p[0].toFixed(2) + ',' + p[1].toFixed(2);
  for (const [key, ps] of byKey) {
    const ends = new Map();
    const add = (k, p) => { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(p); };
    ps.forEach(p => { add(pk(p.pts[0]), p); add(pk(p.pts[p.pts.length - 1]), p); });
    const done = new Set();
    const grow = (line, atEnd) => {
      for (;;) {
        const end = atEnd ? line[line.length - 1] : line[0];
        const at = ends.get(pk(end)) || [];
        if (at.length !== 2) return;
        const nx = at.find(p => !done.has(p)); if (!nx) return;
        done.add(nx);
        let pts = nx.pts; if (pk(pts[0]) !== pk(end)) pts = pts.slice().reverse();
        if (atEnd) line.push(...pts.slice(1)); else line.unshift(...pts.slice(1).reverse());
      }
    };
    for (const p of ps) {
      if (done.has(p)) continue;
      done.add(p);
      const line = p.pts.slice();
      grow(line, true); grow(line, false);
      out.push({ pts: line, key });
    }
  }
  return out;
}

// Where lines part, merged tracks can leave short spikes (the line runs to the branch point and back)
// and branches that stop a few metres short of the line they leave. Remove the spikes, then attach each
// dangling end to the nearest end of a piece with more lines, so branches leave cleanly.
const SNAP = 60;
function tidyEnds(pieces) {
  for (const p of pieces) p.pts = despike(p.pts);
  const weight = p => JSON.parse(p.key).reduce((t, [, ls]) => t + 1 + ls.length / 1000, 0);
  const ends = [];
  pieces.forEach(p => { if (p.pts.length >= 2) ends.push({ p, i: 0 }, { p, i: -1 }); });
  const at = e => e.i === 0 ? e.p.pts[0] : e.p.pts[e.p.pts.length - 1];
  const set = (e, q) => { if (e.i === 0) e.p.pts[0] = q; else e.p.pts[e.p.pts.length - 1] = q; };
  const grid = new Map(), gk = (x, y) => Math.floor(x / SNAP) + ',' + Math.floor(y / SNAP);
  ends.forEach(e => { const [x, y] = at(e); const k = gk(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(e); });
  const near = (e, r) => { const [x, y] = at(e), out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const o of grid.get((Math.floor(x / SNAP) + dx) + ',' + (Math.floor(y / SNAP) + dy)) || []) {
      if (o === e) continue; const q = at(o), d = Math.hypot(q[0] - x, q[1] - y); if (d <= r) out.push([o, d]); }
    return out; };
  for (const e of ends.slice().sort((a, b) => weight(a.p) - weight(b.p))) {   // weakest first
    // join the end of the strongest nearby piece with more lines (ends of equally strong pieces join if they are not joined yet)
    const all = near(e, SNAP).filter(([o]) => o.p !== e.p);
    let cand = all.filter(([o]) => weight(o.p) > weight(e.p));
    if (!cand.length && !all.some(([, d]) => d <= 1)) cand = all.filter(([o]) => weight(o.p) === weight(e.p));
    cand.sort((a, b) => weight(b[0].p) - weight(a[0].p) || a[1] - b[1]);  // strongest piece first, then closest
    if (cand.length) { e.orig = at(e).slice(); set(e, at(cand[0][0]).slice()); e.parent = cand[0][0]; }
  }
  // a line that still ends in the open although it carries on nearby (its track was merged a little further
  // along) joins the nearest end of a stronger piece that carries the same line, up to 150 m away
  const isFree = e => !e.parent && !ends.some(o => o !== e && (o.parent === e || Math.hypot(at(o)[0] - at(e)[0], at(o)[1] - at(e)[1]) <= 1));
  for (const e of ends.slice().sort((a, b) => weight(a.p) - weight(b.p))) {
    if (!isFree(e)) continue;
    let best = null;
    for (const o of ends) {
      if (o.p === e.p || weight(o.p) <= weight(e.p) || !shares(o.p.key, e.p.key)) continue;
      const d = Math.hypot(at(o)[0] - at(e)[0], at(o)[1] - at(e)[1]);
      if (d <= 150 && (!best || d < best[1])) best = [o, d];
    }
    if (best) { e.orig = at(e).slice(); set(e, at(best[0]).slice()); e.parent = best[0]; }
  }
  // branches leave the line they split from along a curve that starts in that line's direction
  const extra = [];
  for (const e of ends) {
    if (!e.parent) continue;
    if (splitOff(e)) continue;
    let pts = e.i === 0 ? e.p.pts : e.p.pts.slice().reverse();
    const J = pts[0], mp = e.parent.i === 0 ? e.parent.p.pts : e.parent.p.pts.slice().reverse(); // mp[0] = J
    // a start that runs back along the line it joins is dropped: the branch leaves from J along its own track
    let cut = 1; while (cut < pts.length - 2 && mp.some((q, k) => k > 0 && segDist(pts[cut], mp[k - 1], q) < 12)) cut++;
    if (cut > 1) { pts = [J, ...pts.slice(cut)]; e.p.pts = e.i === 0 ? pts : pts.slice().reverse(); }
    const back = alongPoint(mp, 40); if (!back) continue;
    let dir = [J[0] - back[0], J[1] - back[1]]; const ld = Math.hypot(...dir); if (!ld) continue; dir = [dir[0] / ld, dir[1] / ld];
    // end of the curve: far enough along the branch to bridge the gap to its own track (3 × the gap, at
    // least 40 m, at most 150 m and half the branch) — the rest of the branch keeps its real course, so a
    // branch that already leaves along its own curve (S45 at Penzing) is not cut short by a made-up one
    let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const gap = Math.max(Math.hypot(e.orig[0] - J[0], e.orig[1] - J[1]), pts.length > 1 ? Math.hypot(pts[1][0] - J[0], pts[1][1] - J[1]) : 0);
    const L = Math.min(250, len / 2, Math.max(40, 6 * gap)); if (L < 10) continue;
    let acc = 0, k = 1;
    for (; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); if (acc + d >= L) break; acc += d; }
    if (k >= pts.length) continue;
    const E = pts[k], ex = E[0] - J[0], ey = E[1] - J[1], el = Math.hypot(ex, ey);
    if ((ex * dir[0] + ey * dir[1]) / el < 0.2) continue;  // branch leaves at a wide angle: no curve
    // cubic curve: leaves J along the line it splits from, arrives at E along the branch's own track
    const F = alongPoint(pts.slice(k), 30) || pts[pts.length - 1];
    let te = [F[0] - E[0], F[1] - E[1]]; const lt = Math.hypot(...te) || 1; te = [te[0] / lt, te[1] / lt];
    const C1 = [J[0] + dir[0] * el * 0.4, J[1] + dir[1] * el * 0.4], C2 = [E[0] - te[0] * el * 0.4, E[1] - te[1] * el * 0.4];
    const curve = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12, u = 1 - t;
      curve.push([u ** 3 * J[0] + 3 * u * u * t * C1[0] + 3 * u * t * t * C2[0] + t ** 3 * E[0], u ** 3 * J[1] + 3 * u * u * t * C1[1] + 3 * u * t * t * C2[1] + t ** 3 * E[1]]); }
    const out = curve.concat(pts.slice(k + 1));
    e.p.pts = e.i === 0 ? out : out.reverse();
  }
  return pieces.concat(extra).filter(p => p.pts.length >= 2);

  // A line that leaves a bundle it was part of (S45 leaving the Westbahn at Penzing) often runs beside
  // the bundle on its own track and curves away gently, so the merged tracks part later than the real
  // tracks do. Move the split back along the bundle to where a smooth curve from the bundle meets the
  // branch's own track: the bundle ends there, the other lines carry on without the branch line, and the
  // branch follows its real course from there. Returns false when this does not apply.
  function splitOff(e) {
    const P = e.parent.p;
    const rest = withoutLines(P.key, e.p.key); if (!rest) return false;   // the branch line is not in the bundle
    const mp = e.parent.i === 0 ? P.pts : P.pts.slice().reverse();      // mp[0] = J, then into the bundle
    const pts = e.i === 0 ? e.p.pts : e.p.pts.slice().reverse();          // pts[0] = J, then along the branch
    let bp = [e.orig || pts[0], ...pts.slice(1)];                           // the branch's own track…
    const onBundle = q => { for (let k = 1; k < mp.length; k++) if (segDist(q, mp[k - 1], mp[k]) < 12) return true; return false; };
    while (bp.length > 2 && onBundle(bp[0])) bp = bp.slice(1);              // …without any start that doubles the bundle
    // only where the bundle really forks: the other lines carry on from here, and turn less than the branch
    const sib = ends.find(o => o !== e && o.parent === e.parent && shares(o.p.key, rest)); if (!sib) return false;
    const back = alongPoint(mp, 40), fwd = back && unit([mp[0][0] - back[0], mp[0][1] - back[1]]); if (!fwd) return false;
    const heading = x => { const q = x.i === 0 ? x.p.pts : x.p.pts.slice().reverse(), f = alongPoint(q, 60), d = f && unit([f[0] - q[0][0], f[1] - q[0][1]]); return d ? d[0] * fwd[0] + d[1] * fwd[1] : 1; };
    const hb = alongPoint(bp, 60), he = hb && unit([hb[0] - mp[0][0], hb[1] - mp[0][1]]);
    if ((he ? he[0] * fwd[0] + he[1] * fwd[1] : 1) >= heading(sib)) return false;
    // where the curve meets the branch (O, within its first 80 m: the start can still be a straight stub
    // from the merge) and where it leaves the bundle (Q, up to 250 m back): the chord should halve the turn
    let best = null;
    for (let o = 0, run = 0; o < bp.length - 1 && run <= 150; run += Math.hypot(bp[o + 1][0] - bp[o][0], bp[o + 1][1] - bp[o][1]), o++) {
      const O = bp[o], ahead = alongPoint(bp.slice(o), 30);
      const b = ahead && unit([ahead[0] - O[0], ahead[1] - O[1]]); if (!b) continue;
      // O must lie on the branch's own smooth track, not on a straight stub left from merging
      const ahead2 = alongPoint(bp.slice(o), 60), b2 = ahead2 && unit([ahead2[0] - ahead[0], ahead2[1] - ahead[1]]);
      if (b2 && b[0] * b2[0] + b[1] * b2[1] < 0.94) continue;
      for (let s = 0; s <= 250; s += 4) {
        const Q = alongPoint(mp, s), Q2 = alongPoint(mp, s + 20); if (!Q || !Q2) break;
        const a = unit([Q[0] - Q2[0], Q[1] - Q2[1]]), c = unit([O[0] - Q[0], O[1] - Q[1]]), h = a && unit([a[0] + b[0], a[1] + b[1]]);
        if (!a || !c || !h || c[0] * a[0] + c[1] * a[1] <= 0 || a[0] * b[0] + a[1] * b[1] > 0.985) continue;
        const score = 1 - (c[0] * h[0] + c[1] * h[1]);
        // among the curves that fit, the widest one (real junctions are gentle)
        const el = Math.hypot(O[0] - Q[0], O[1] - Q[1]);
        if (score <= 0.02 && (!best || el > best.el)) best = { s, Q, a, o, O, b, score, el };
      }
    }
    if (!best || best.score > 0.02 || best.s < 8) return false;            // no smooth fit, or already right
    const { s, Q, a, o, O, b } = best;
    // cut the bundle at Q: J…Q keeps only the other lines
    let acc = 0, k = 1;
    for (; k < mp.length; k++) { const d = Math.hypot(mp[k][0] - mp[k - 1][0], mp[k][1] - mp[k - 1][1]); if (acc + d >= s) break; acc += d; }
   
    if (k >= mp.length) return false;                                       // the bundle is shorter than that
    const near = mp.slice(0, k).concat([Q]), far = [Q].concat(mp.slice(k));
    P.pts = e.parent.i === 0 ? far : far.reverse();
    const piece = { pts: near, key: rest }; extra.push(piece);
    // other pieces that joined the bundle here: those with only the remaining lines now join the cut-off
    // part (they stay where they are), the others move to the new split point
    for (const x of ends) {
      if (x === e || x.parent !== e.parent) continue;
      if (shares(x.p.key, e.p.key) && !shares(x.p.key, rest)) set(x, Q.slice());
      else x.parent = { p: piece, i: 0 };
    }
    // the branch: curve from Q (along the bundle) to O (along its own track), then its own track
    const el = Math.hypot(O[0] - Q[0], O[1] - Q[1]);
    const C1 = [Q[0] + a[0] * el * 0.4, Q[1] + a[1] * el * 0.4], C2 = [O[0] - b[0] * el * 0.4, O[1] - b[1] * el * 0.4];
    const curve = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12, u = 1 - t;
      curve.push([u ** 3 * Q[0] + 3 * u * u * t * C1[0] + 3 * u * t * t * C2[0] + t ** 3 * O[0], u ** 3 * Q[1] + 3 * u * u * t * C1[1] + 3 * u * t * t * C2[1] + t ** 3 * O[1]]); }
    const out = curve.concat(bp.slice(o + 1));
    e.p.pts = e.i === 0 ? out : out.reverse();
    return true;
  }
}
const unit = v => { const l = Math.hypot(v[0], v[1]); return l > 1e-9 ? [v[0] / l, v[1] / l] : null; };
// do keys a and b have a line in common?
function shares(a, b) {
  const B = new Map(JSON.parse(b).map(([g, ls]) => [g, new Set(ls)]));
  return JSON.parse(a).some(([g, ls]) => B.has(g) && ls.some(l => B.get(g).has(l)));
}
// the lines of key `a` without those of key `b`; null if b has a line that a does not, or nothing is left
function withoutLines(a, b) {
  const A = JSON.parse(a), B = new Map(JSON.parse(b).map(([g, ls]) => [g, new Set(ls)]));
  for (const [g, ls] of B) { const ga = A.find(x => x[0] === g); if (!ga || [...ls].some(l => !ga[1].includes(l))) return null; }
  const out = A.map(([g, ls]) => [g, ls.filter(l => !(B.get(g) || new Set()).has(l))]).filter(([, ls]) => ls.length);
  return out.length ? JSON.stringify(out) : null;
}
// point ~dist metres along pts from pts[0] (null if the line is shorter)
function alongPoint(pts, dist) {
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (acc + d >= dist) { const t = (dist - acc) / d; return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t]; }
    acc += d;
  }
  return pts.length > 1 ? pts[pts.length - 1] : null;
}
// remove spikes: points where the line turns back on itself (> 110°) with a short arm (< 60 m)
function despike(pts, arm = 60, cos = -0.34) {
  const d = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  let changed = true, guard = 0;
  while (changed && pts.length > 2 && guard++ < 20) {
    changed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v);
      if (!lu || !lv) { pts.splice(i, 1); changed = true; break; }
      if ((u[0] * v[0] + u[1] * v[1]) / (lu * lv) < cos && Math.min(lu, lv) < arm) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts;
}

// keepCorners: also keep every vertex where the line turns by more than 25° (street corners), so they are not cut
function resample(pts, step, keepCorners = false) {
  const out = [pts[0]];
  let carry = 0;
  const turn = i => { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], [cx, cy] = pts[i + 1];
    const u = Math.atan2(by - ay, bx - ax), v = Math.atan2(cy - by, cx - bx); let d = Math.abs(u - v); if (d > Math.PI) d = 2 * Math.PI - d; return d; };
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const d = Math.hypot(x1 - x0, y1 - y0);
    let t = step - carry;
    while (t <= d) { out.push([x0 + (x1 - x0) * t / d, y0 + (y1 - y0) * t / d]); t += step; }
    carry = d - (t - step);
    if (keepCorners && i < pts.length - 1 && d > 0 && turn(i) > 25 * Math.PI / 180) {
      const q = out[out.length - 1];
      if (Math.hypot(q[0] - x1, q[1] - y1) > 0.5) out.push([x1, y1]);
      carry = 0;
    }
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > 0.5) out.push(last);
  return out;
}
function tangents(pts) {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 2)], b = pts[Math.min(pts.length - 1, i + 2)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  });
}
function runs(arr, pred) {
  const r = []; let s = -1;
  for (let i = 0; i <= arr.length; i++) {
    const ok = i < arr.length && pred(arr[i]);
    if (ok && s < 0) s = i; else if (!ok && s >= 0) { r.push([s, i]); s = -1; }
  }
  return r;
}
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let md = 0, mi = -1;
    // distance to the segment a–b (not the infinite line): a closed loop (a = b) used to count every point as 0 m
    // away and was reduced to one point and dropped (Vienna tram 18's loop to Stadion vanished)
    const [x0, y0] = pts[a], [x1, y1] = pts[b], dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const t = l2 ? Math.max(0, Math.min(1, ((pts[i][0] - x0) * dx + (pts[i][1] - y0) * dy) / l2)) : 0;
      const d = Math.hypot(pts[i][0] - x0 - t * dx, pts[i][1] - y0 - t * dy);
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export function restoreGaps(before, after, tol) {
  const C = 0.002, grid = new Map(), cy = 110540;
  for (const x of after) {
    const ls = new Set(x.s.flatMap(([, l]) => l));
    for (let i = 0; i < x.ll.length; i++) {
      const a = x.ll[i], b = x.ll[Math.min(i + 1, x.ll.length - 1)], n = Math.max(1, Math.ceil(lenM([a, b]) / 30));
      for (let t = 0; t < n; t++) {
        const p = [a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n], key = Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C);
        if (!grid.has(key)) grid.set(key, []); grid.get(key).push([p, ls]);
      }
    }
  }
  const covered = (p, l) => {
    const cx = 111320 * Math.cos(p[0] * Math.PI / 180), i0 = Math.floor(p[0] / C), j0 = Math.floor(p[1] / C);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++)
      for (const [q, ls] of grid.get(i + ',' + j) || []) if (ls.has(l) && Math.hypot((q[0] - p[0]) * cy, (q[1] - p[1]) * cx) < tol) return true;
    return false;
  };
  const extra = [];
  for (const x of before) {
    const smp = [];   // samples every ~25 m along the stroke
    for (let i = 0; i < x.ll.length - 1; i++) {
      const a = x.ll[i], b = x.ll[i + 1], n = Math.max(1, Math.ceil(lenM([a, b]) / 25));
      for (let t = 0; t < n; t++) smp.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]);
    }
    smp.push(x.ll[x.ll.length - 1]);
    for (const [g, ls] of x.s) for (const l of ls) {
      let run = 0, worst = 0;
      for (const p of smp) { if (covered(p, l)) run = 0; else worst = Math.max(worst, ++run); }
      if (worst >= 3) extra.push({ ll: x.ll, s: [[g, [l]]] });   // ≥ ~50 m of it more than tol away from the line
    }
  }
  if (!extra.length) return after;
  // pieces of several lines along the same stretch become one stroke
  const byGeom = new Map();
  for (const e of extra) {
    const key = e.ll.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(';');
    if (!byGeom.has(key)) byGeom.set(key, { ll: e.ll, s: new Map() });
    const m = byGeom.get(key).s; for (const [g, ls] of e.s) { if (!m.has(g)) m.set(g, []); m.get(g).push(...ls); }
  }
  const add = [...byGeom.values()].map(v => ({ ll: v.ll, s: [...v.s] }));
  console.log(`  restored ${add.length} missing stretch(es)`);
  return [...after, ...add];
}

// debug (16.12.2026): the railway strokes of a few problem spots before the merge, after it and after the clean-up,
// written to data/debug/ so they can be looked at without downloading OpenStreetMap again
const DEBUG_BOXES = { 'wien-karlsplatz-tram': [48.198, 16.366, 48.205, 16.378], 'muenchen-hackerbruecke': [48.136, 11.525, 48.146, 11.560], 'stuttgart-hbf': [48.780, 9.175, 48.792, 9.190], 'wien-hbf-bus': [48.181, 16.366, 48.189, 16.382] };
function debugDump(done, cleaned, mergedCopy) {
  try {
    for (const [name, b] of Object.entries(DEBUG_BOXES)) {
      const inBox = x => x.ll.some(p => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
      const pick = arr => arr.filter(inBox).map(x => ({ ll: x.ll.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]), s: x.s }));
      // input strokes from a wider area (1.5 km around): tracks just outside the box take part in the merge too
      const m = 0.015, wide = x => x.ll.some(p => p[0] >= b[0] - m && p[0] <= b[2] + m && p[1] >= b[1] - m * 1.5 && p[1] <= b[3] + m * 1.5);
      const pickWide = arr => arr.filter(wide).map(x => ({ ll: x.ll.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]), s: x.s }));
      const fams = done.filter(([k, f]) => (name.endsWith('-bus') ? f.roads : !f.roads) && f.strokes.some(inBox))
        .map(([k, f]) => ({ family: k, lat0: f.strokes.reduce((t, x) => t + x.ll.reduce((u, p) => u + p[0], 0), 0) / f.strokes.reduce((t, x) => t + x.ll.length, 0), strokes: pickWide(f.strokes), merged: pick(mergedCopy.get(k) || []), cleaned: pick(cleaned.get(k) || []) }));
      if (!fams.length) continue;
      mkdirSync('data/debug', { recursive: true });
      writeFileSync(`data/debug/${name}.json`, JSON.stringify(fams));
    }
  } catch (e) { console.log('debug dump failed: ' + e.message); }
}
