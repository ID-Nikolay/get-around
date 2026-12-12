// Get Around — ski lifts and slopes layer (data/ski/*.json, built by scripts-ski/build-ski.mjs).
// Off by default; drawn from zoom 11, under the transit lines. Uses app.js's globals: map, store, $, esc.
(() => {
  const MINZOOM = 11;
  // slope colours as in Austria and Bavaria: blue easy, red intermediate, black difficult; ski routes orange, dashed
  const SLOPE = { 0: ['#2e7d32', 'Beginner'], 1: ['#1f5fbf', 'Easy (blue)'], 2: ['#d7191c', 'Intermediate (red)'], 3: ['#111', 'Difficult (black)'], 4: ['#111', 'Expert (black)'], 5: ['#f39200', 'Ski route / freeride'], 9: ['#8a8f98', 'Slope'] };
  const LIFT = { cable_car: 'Cable car', gondola: 'Gondola', mixed_lift: 'Gondola & chairlift', chair_lift: 'Chairlift', drag_lift: 'Drag lift', 't-bar': 'T-bar lift', 'j-bar': 'J-bar lift', platter: 'Platter lift', rope_tow: 'Rope tow', magic_carpet: 'Magic carpet', funicular: 'Funicular' };
  const decode = str => { const out = []; let i = 0, lat = 0, lon = 0;
    const next = () => { let b, s = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < str.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); } return out; };

  map.createPane('ski'); map.getPane('ski').style.zIndex = 380;   // below the transit lines (overlay pane 400)
  const renderer = L.canvas({ pane: 'ski', padding: 0.3, tolerance: 6 });
  const group = L.layerGroup();
  let on = store.get('ski', false), manifest = null;
  const loaded = new Map();   // pack id → { slopes: [layers], lifts: [layers] }

  const width = () => { const z = map.getZoom(); return z >= 16 ? 4 : z >= 14 ? 3 : 2; };
  const html = (title, sub) => `<h3>${esc(title)}</h3><div class="grp">${esc(sub)}</div>`;
  function info(title, sub) { const el = $('#info'); if (!el) return; el.innerHTML = `<button class="close" aria-label="Close">×</button>${html(title, sub)}`; el.hidden = false; el.querySelector('.close').onclick = () => { el.hidden = true; }; }

  function draw(id, data) {
    const w = width(), out = { slopes: [], lifts: [] };
    for (const s of data.slopes) {
      const [col, label] = SLOPE[s.d] || SLOPE[9], ll = decode(s.p);
      const lyr = s.a ? L.polygon(ll, { renderer, stroke: false, fillColor: col, fillOpacity: 0.13, interactive: false })
        : L.polyline(ll, { renderer, color: col, weight: w, opacity: 0.85, dashArray: s.d === 5 ? '6 6' : null, lineCap: 'round' })
            .on('click', e => { L.DomEvent.stop(e); info(s.n ? `Slope ${s.n}` : 'Slope', label); });
      group.addLayer(lyr); if (!s.a) out.slopes.push(lyr);
    }
    for (const l of data.lifts) {
      const ll = decode(l.p), label = LIFT[l.t] || 'Lift';
      group.addLayer(L.polyline(ll, { renderer, color: '#fff', weight: w + 2.5, opacity: 0.9, interactive: false }));
      const line = L.polyline(ll, { renderer, color: '#3b3b3b', weight: Math.max(1.5, w - 0.5), dashArray: /drag|bar|platter|rope|carpet/.test(l.t) ? '2 4' : null })
        .on('click', e => { L.DomEvent.stop(e); info(l.n || label, label); });
      group.addLayer(line); out.lifts.push(line);
      for (const p of [ll[0], ll[ll.length - 1]]) group.addLayer(L.circleMarker(p, { renderer, radius: 2.5, color: '#3b3b3b', weight: 1.5, fillColor: '#fff', fillOpacity: 1, interactive: false }));
    }
    loaded.set(id, out);
  }
  async function loadVisible() {
    if (!on || map.getZoom() < MINZOOM) return;
    if (!manifest) { try { manifest = await fetch('data/ski/manifest.json', { cache: 'no-cache' }).then(r => r.json()); } catch { return; } }
    const b = map.getBounds();
    for (const p of manifest.packs) {
      if (loaded.has(p.id) || !b.intersects(L.latLngBounds([p.bbox[0], p.bbox[1]], [p.bbox[2], p.bbox[3]]))) continue;
      loaded.set(p.id, null);
      try { draw(p.id, await fetch(`data/ski/${p.file}`).then(r => r.json())); } catch { loaded.delete(p.id); }
    }
  }
  function update() {
    const show = on && map.getZoom() >= MINZOOM;
    if (show && !map.hasLayer(group)) map.addLayer(group);
    if (!show && map.hasLayer(group)) map.removeLayer(group);
    if (show) { const w = width(); for (const v of loaded.values()) if (v) { v.slopes.forEach(l => l.setStyle({ weight: w })); v.lifts.forEach(l => l.setStyle({ weight: Math.max(1.5, w - 0.5) })); } loadVisible(); }
  }
  map.on('zoomend moveend', update);

  // the layer's entry in the layer list (app.js re-renders the list, so add it back whenever that happens)
  const entry = () => `<li id="ski-layer"><label><input type="checkbox" id="ski-toggle" ${on ? 'checked' : ''}><span class="sw" style="background:linear-gradient(90deg,#1f5fbf 33%,#d7191c 33% 66%,#111 66%)"></span>Ski lifts &amp; slopes</label><span class="count">from zoom ${MINZOOM}</span></li>`;
  function addEntry() {
    const ul = document.getElementById('layers'); if (!ul || document.getElementById('ski-layer')) return;
    ul.insertAdjacentHTML('beforeend', entry());
    document.getElementById('ski-toggle').onchange = e => { on = e.target.checked; store.set('ski', on); update(); };
  }
  new MutationObserver(addEntry).observe(document.getElementById('layers'), { childList: true });
  addEntry(); update();
})();
