// Network map editions (#25, #27): a city's metro, suburban railway and light rail, geographic and schematic,
// with a morph between the two. Data: data/network/index.json and data/network/<city>/{geographic,schematic}.json
// (LOOM output, see network/ and .github/workflows/network-maps.yml).
(() => {
  const $ = s => document.querySelector(s);
  const svg = $('#map'), NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const FLAGS = {   // stripes, top to bottom (or left to right with v)
    AT: ['#c8102e', '#ffffff', '#c8102e'], DE: ['#000000', '#dd0000', '#ffce00'], HU: ['#ce2939', '#ffffff', '#477050'],
    SK: ['#ffffff', '#0b4ea2', '#ee1c25'], SI: ['#ffffff', '#005da4', '#ed1c24'], CZ: ['#ffffff', '#d7141a'],
    IT: { v: ['#009246', '#ffffff', '#ce2b37'] }, CH: { cross: '#da291c' }, LI: ['#002b7f', '#ce1126'],
  };
  const LINE_W = 3.4, GAP = 0.4;   // line width and gap between lines on shared track (px in a 1000-wide map)

  const flagSvg = code => {
    const f = FLAGS[code]; if (!f) return '';
    if (f.cross) return `<svg viewBox="0 0 3 2" width="42" height="28"><rect width="3" height="2" fill="${f.cross}"/><rect x="1.3" y=".45" width=".4" height="1.1" fill="#fff"/><rect x=".95" y=".8" width="1.1" height=".4" fill="#fff"/></svg>`;
    const cols = f.v || f, n = cols.length;
    return `<svg viewBox="0 0 ${f.v ? n : 3} ${f.v ? 2 : n}" width="42" height="28" preserveAspectRatio="none">${cols.map((c, i) => f.v ? `<rect x="${i}" width="1" height="2" fill="${c}"/>` : `<rect y="${i}" width="3" height="1" fill="${c}"/>`).join('')}</svg>`;
  };

  // ---------- data → stations and line stretches (station to station) ----------
  // a stretch: one line between two neighbouring stations of that line, as a polyline; found in both layouts by
  // the station ids at its ends, so the morph can move each stretch from its geographic to its schematic shape
  function readLayout(gj) {
    const nodes = new Map(), adj = new Map();
    for (const f of gj.features) if (f.geometry.type === 'Point') {
      const p = f.properties;
      nodes.set(p.id, { id: p.id, xy: f.geometry.coordinates, station: p.station_id || null, label: p.station_label || null,
        notServing: new Set(String(p.not_serving || '').split(',').filter(Boolean)) });
    }
    for (const f of gj.features) if (f.geometry.type === 'LineString') {
      const p = f.properties, e = { from: p.from, to: p.to, ll: f.geometry.coordinates, lines: p.lines.map(l => l.id), info: p.lines };
      for (const n of [p.from, p.to]) { if (!adj.has(n)) adj.set(n, []); adj.get(n).push(e); }
    }
    const lineInfo = new Map();
    for (const es of adj.values()) for (const e of es) e.info.forEach(l => lineInfo.set(l.id, l));
    const serves = (n, line) => n.station && !n.notServing.has(line);
    // walk from every station along every line until the next station of that line
    const stretches = new Map();   // "line|stationA|stationB" → { line, a, b, pts, order }
    for (const start of nodes.values()) {
      if (!start.station) continue;
      for (const e0 of adj.get(start.id) || []) for (const line of e0.lines) {
        if (!serves(start, line)) continue;
        // depth-first through junctions (a line can branch)
        const stack = [[e0, start.id, [], e0.lines.indexOf(line) - (e0.lines.length - 1) / 2]];
        let guard = 0;
        while (stack.length && guard++ < 500) {
          const [e, from, acc, order] = stack.pop();
          const fwd = e.from === from, ll = fwd ? e.ll : e.ll.slice().reverse(), to = fwd ? e.to : e.from;
          const pts = acc.concat(acc.length ? ll.slice(1) : ll), end = nodes.get(to);
          if (!end) continue;
          if (end.station && serves(end, line)) {
            if (end.station === start.station) continue;
            const [a, b] = [start.station, end.station].sort(), key = `${line}|${a}|${b}`;
            if (!stretches.has(key)) stretches.set(key, { line, a, b, pts: start.station === a ? pts : pts.slice().reverse(), order: start.station === a ? order : -order });
            continue;
          }
          if (pts.length > 4000) continue;
          for (const e2 of adj.get(to) || []) if (e2 !== e && e2.lines.includes(line)) stack.push([e2, to, pts, order]);
        }
      }
    }
    const stations = new Map();
    for (const n of nodes.values()) if (n.station && !stations.has(n.station)) stations.set(n.station, { id: n.station, xy: n.xy, label: n.label });
    return { stations, stretches, lineInfo };
  }

  // fit [lon, lat] coordinates into a W×H box (keeping the shape; longitude shortened by cos(latitude))
  function fitter(layouts, W, H, pad) {
    return layouts.map(L => {
      const pts = [...L.stations.values()].map(s => s.xy).concat([...L.stretches.values()].flatMap(s => s.pts));
      const lat0 = pts.reduce((a, p) => a + p[1], 0) / pts.length, k = Math.cos(lat0 * Math.PI / 180);
      const xs = pts.map(p => p[0] * k), ys = pts.map(p => -p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const s = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
      const ox = (W - s * (x1 - x0)) / 2, oy = (H - s * (y1 - y0)) / 2;
      return p => [ox + (p[0] * k - x0) * s, oy + (-p[1] - y0) * s];
    });
  }
  // N points evenly along a polyline
  function resample(pts, n) {
    const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = d[d.length - 1] || 1, out = []; let j = 0;
    for (let i = 0; i < n; i++) {
      const t = total * i / (n - 1); while (j < d.length - 2 && d[j + 1] < t) j++;
      const f = d[j + 1] > d[j] ? (t - d[j]) / (d[j + 1] - d[j]) : 0;
      out.push([pts[j][0] + (pts[j + 1 < pts.length ? j + 1 : j][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1 < pts.length ? j + 1 : j][1] - pts[j][1]) * f]);
    }
    return out;
  }
  // shift a polyline sideways by `by` px (lines side by side on shared track)
  function offset(pts, by) {
    if (!by) return pts;
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [p[0] - dy / l * by, p[1] + dx / l * by];
    });
  }

  // ---------- drawing ----------
  let city = null, model = null, t = 0, playing = false, raf = 0;
  const W = 1000, H = 1000;
  const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

  // the data's geographic layout has its centre enlarged (network/cities.mjs, stretch); undo that here
  function unstretch(L, st) {
    if (!st) return;
    const k = Math.cos(st.centre[0] * Math.PI / 180);
    const back = ([lon, lat]) => {
      const dy = (lat - st.centre[0]) * 110540, dx = (lon - st.centre[1]) * 111320 * k, r = Math.hypot(dx, dy);
      if (r < 1) return [lon, lat];
      const f = Math.pow(r / st.R, 1 / st.power - 1);
      return [st.centre[1] + dx * f / (111320 * k), st.centre[0] + dy * f / 110540];
    };
    for (const s of L.stations.values()) s.xy = back(s.xy);
    for (const s of L.stretches.values()) s.pts = s.pts.map(back);
  }
  function build(geo, sch) {
    const G = readLayout(geo), S = readLayout(sch);
    unstretch(G, city.stretch);
    const [fg, fs] = fitter([G, S], W, H, 40);
    const N = 32, items = [];
    for (const [key, g] of G.stretches) {
      const s = S.stretches.get(key); if (!s) continue;
      const by = g.order * (LINE_W + GAP);
      items.push({ line: g.line, geo: offset(resample(g.pts.map(fg), N), by), sch: offset(resample(s.pts.map(fs), N), s.order * (LINE_W + GAP)) });
    }
    const stations = [];
    for (const [id, g] of G.stations) { const s = S.stations.get(id); if (s) stations.push({ id, label: g.label, geo: fg(g.xy), sch: fs(s.xy), lines: new Set() }); }
    const byId = new Map(stations.map(s => [s.id, s])), ends = new Map();
    for (const [key] of G.stretches) { const [line, a, b] = key.split('|');
      for (const x of [a, b]) { byId.get(x)?.lines.add(line); ends.set(x + '|' + line, (ends.get(x + '|' + line) || 0) + 1); } }
    const prefix = new RegExp('^(' + [city.local, city.name].filter(Boolean).join('|') + ')\\s+(?=\\S)');
    for (const s of stations) {
      s.terminus = [...s.lines].some(l => ends.get(s.id + '|' + l) === 1);
      s.short = (s.label || '').replace(prefix, '');
    }
    return { items, stations, lineInfo: G.lineInfo };
  }

  function draw() {
    const k = ease(t);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.textContent = '';
    const gLines = el('g', { 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }, svg);
    for (const it of model.items) {
      const pts = it.geo.map((p, i) => [p[0] + (it.sch[i][0] - p[0]) * k, p[1] + (it.sch[i][1] - p[1]) * k]);
      el('polyline', { points: pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' '), stroke: '#' + (model.lineInfo.get(it.line)?.color || '888'), 'stroke-width': LINE_W }, gLines);
    }
    const gSt = el('g', {}, svg), gLab = el('g', {}, svg);
    for (const s of model.stations) {
      const p = [s.geo[0] + (s.sch[0] - s.geo[0]) * k, s.geo[1] + (s.sch[1] - s.geo[1]) * k];
      const inter = new Set([...s.lines].map(l => model.lineInfo.get(l)?.label)).size > 1;
      el('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: inter ? 4.6 : 2.4, fill: '#fff', stroke: inter ? '#0d1117' : 'none', 'stroke-width': inter ? 1.6 : 0 }, gSt);
      // line ends always named; interchanges fade in as the map turns schematic (the real centre is too dense)
      const op = s.terminus ? 1 : inter ? Math.max(0, (k - .6) / .4) : 0;
      if (op > 0) { const tx = el('text', { x: (p[0] + 6).toFixed(1), y: (p[1] + 3).toFixed(1), class: 'stn-label', opacity: op.toFixed(2) }, gLab); tx.textContent = s.short; }
    }
    $('#t').value = Math.round(t * 1000);
    $('#geo').classList.toggle('on', t < .5); $('#sch').classList.toggle('on', t >= .5);
    $('#sub').innerHTML = t < .5 ? '<b>Geographic</b> vs schematic' : 'Geographic vs <b>schematic</b>';
  }

  function animateTo(target, ms = 2200) {
    cancelAnimationFrame(raf); const t0 = t, start = performance.now();
    const step = now => { const f = Math.min(1, (now - start) / ms); t = t0 + (target - t0) * f; draw(); if (f < 1) raf = requestAnimationFrame(step); else if (playing) setTimeout(() => playing && animateTo(target ? 0 : 1), 1200); };
    raf = requestAnimationFrame(step);
  }

  async function load(id) {
    const c = city = window.CITIES.find(c => c.id === id) || window.CITIES[0];
    location.hash = c.id; $('#city').value = c.id;
    $('#title').textContent = `${c.name} network`; document.title = `${c.name} network map · Get Around`;
    $('#flag').innerHTML = flagSvg(c.country);
    $('#msg').textContent = 'Loading…'; $('#msg').hidden = false; svg.textContent = '';
    try {
      const [geo, sch] = await Promise.all(['geographic', 'schematic'].map(f => fetch(`data/network/${c.id}/${f}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })));
      if (city !== c) return;
      model = build(geo, sch); $('#msg').hidden = true; draw();
      const seen = new Map(); for (const l of model.lineInfo.values()) if (!seen.has(l.label)) seen.set(l.label, l.color);
      $('#legend').innerHTML = [...seen].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })).map(([lab, col]) => {
        const r = parseInt(col.slice(0, 2), 16), g = parseInt(col.slice(2, 4), 16), b = parseInt(col.slice(4, 6), 16), light = (r * 299 + g * 587 + b * 114) / 1000 > 150;
        return `<span style="background:#${col};color:${light ? '#10223a' : '#fff'}">${lab.replace(/[<>&]/g, '')}</span>`; }).join('');
    } catch { $('#msg').textContent = `No network map for ${c.name} yet.`; }
  }

  $('#geo').onclick = () => { playing = false; $('#play').textContent = '▶ Play'; animateTo(0, 1400); };
  $('#sch').onclick = () => { playing = false; $('#play').textContent = '▶ Play'; animateTo(1, 1400); };
  $('#play').onclick = () => { playing = !playing; $('#play').textContent = playing ? '❚❚ Pause' : '▶ Play'; if (playing) animateTo(t < .5 ? 1 : 0); else cancelAnimationFrame(raf); };
  $('#t').oninput = e => { playing = false; $('#play').textContent = '▶ Play'; cancelAnimationFrame(raf); t = e.target.value / 1000; if (model) draw(); };
  $('#city').onchange = e => load(e.target.value);
  window.addEventListener('hashchange', () => { if (location.hash.slice(1) !== city?.id) load(location.hash.slice(1)); });

  fetch('data/network/index.json').then(r => r.json()).then(list => {
    window.CITIES = list;
    $('#city').innerHTML = list.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    load(location.hash.slice(1));
  }).catch(() => { $('#msg').textContent = 'No network maps yet.'; });
})();
