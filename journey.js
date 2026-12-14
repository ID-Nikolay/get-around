// Get Around — departures and journey planner (#19–#21), via the Transitous journey-planning service.
// Transitous (https://transitous.org): community-run MOTIS 2 API, free for open-source, non-commercial apps, best effort.
// In a browser the Referer header stands in for a User-Agent; contact and the sources link are on the page (see index.html).
// Everything that talks to the service is in `api` below, so it can be swapped (e.g. for VAO, see issue #22).
// Uses app.js's globals: map, lines, cats, esc, $, isLight, openInfo, showStation.
(() => {
  // ---------- service adapter ----------
  const BASE = 'https://api.transitous.org/api';
  const get = async (path, params, retry = 1) => {
    const u = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
    try {
      const r = await fetch(u, { headers: { Accept: 'application/json' } });
      if (r.status >= 500 && retry) throw new Error(`HTTP ${r.status}`);   // a busy server: one more try below
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { final: true });
      return r.json();
    } catch (e) {
      if (!retry || e.final) throw e;
      await new Promise(res => setTimeout(res, 1500));
      return get(path, params, retry - 1);
    }
  };
  // fallback when Transitous is down or finds nothing (#22): the same trip in Google Maps (documented URL, any country)
  const elsewhere = (from, to) => from && to
    ? ` <a href="https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}&travelmode=transit" target="_blank" rel="noopener">Try this trip in Google Maps</a>.` : '';
  const api = {
    // next departures at a station (by position: the stop there and the stops the service considers the same station)
    departures: (lat, lon, n = 14) => get('/v6/stoptimes', { center: `${lat},${lon}`, radius: 200, exactRadius: false, n, language: 'de' }),
    // addresses, places and stops by name, near the map's centre
    geocode: (text, near) => get('/v1/geocode', { text, language: 'de', place: near ? `${near.lat},${near.lng}` : null, placeBias: near ? 3 : null, numResults: 6 }),
    // journeys from A to B (lat,lon) leaving at / arriving by `time` (ISO)
    plan: (from, to, time, arriveBy) => get('/v6/plan', { fromPlace: `${from.lat},${from.lon}`, toPlace: `${to.lat},${to.lon}`, time, arriveBy: arriveBy ? 'true' : 'false', language: 'de' }),
  };

  // ---------- helpers ----------
  const hhmm = iso => iso ? new Date(iso).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '';
  const mins = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
  const late = (real, sched) => { if (!real || !sched) return 0; return Math.round((new Date(real) - new Date(sched)) / 60000); };
  const MODE = { SUBWAY: 'ubahn', TRAM: 'tram', BUS: 'bus', COACH: 'coach', RAIL: 'rail', HIGHSPEED_RAIL: 'rail', SUBURBAN: 'sbahn', REGIONAL_RAIL: 'rail', REGIONAL_FAST_RAIL: 'rail', LONG_DISTANCE: 'rail', NIGHT_RAIL: 'rail', FERRY: 'ferry', FUNICULAR: 'rail', AERIAL_LIFT: 'rail' };
  const MODE_DE = { WALK: 'Fußweg', SUBWAY: 'U-Bahn', TRAM: 'Straßenbahn', BUS: 'Bus', COACH: 'Fernbus', RAIL: 'Zug', HIGHSPEED_RAIL: 'Zug', SUBURBAN: 'S-Bahn', REGIONAL_RAIL: 'Zug', REGIONAL_FAST_RAIL: 'Zug', LONG_DISTANCE: 'Zug', NIGHT_RAIL: 'Nachtzug', FERRY: 'Schiff', FUNICULAR: 'Standseilbahn', AERIAL_LIFT: 'Seilbahn' };
  // the map's colour for a line the service names, if the map knows it (same number, same kind); else the service's colour
  function lineColour(name, mode, fallback) {
    const r = String(name || '').trim(), c = MODE[mode];
    const hit = lines.find(l => l.r === r && (l.c === c || (c === 'rail' && (l.c === 'sbahn' || l.c === 'rail')) || (mode === 'SUBURBAN' && l.c === 'sbahn')))
      || lines.find(l => l.r === r && l.c === 'lightrail' && /^(SUBWAY|TRAM|SUBURBAN|RAIL|REGIONAL_RAIL)$/.test(mode));   // Stadtbahn lines come as any of these
    if (hit) return hit.col;
    if (/^S\s?\d/.test(r)) return lines.find(l => l.c === 'sbahn' && l.r === r.replace(/\s/g, ''))?.col || '#0a74b9';
    return fallback ? '#' + String(fallback).replace('#', '') : (cats[c]?.colour || '#555');
  }
  const chip = (name, mode, col) => { const bg = lineColour(name, mode, col), fg = isLight(bg) ? '#10223a' : '#fff';
    return `<span class="jr-chip ${esc(MODE[mode] || '')}" style="background:${esc(bg)};color:${fg}">${esc(name || MODE_DE[mode] || '')}</span>`; };
  function decodePolyline(str, precision = 6) {
    const f = 10 ** precision, out = []; let i = 0, lat = 0, lon = 0;
    const next = () => { let b, s = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < str.length) { lat += next(); lon += next(); out.push([lat / f, lon / f]); }
    return out;
  }
  const SOURCES = '<p class="jr-src">Times: <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous and its data sources</a></p>';

  // ---------- departures in the station panel (#20) ----------
  const showStationMap = showStation;
  showStation = function (s) {   // eslint-disable-line no-global-assign
    showStationMap(s);
    const box = document.createElement('div'); box.className = 'jr-deps'; box.innerHTML = '<div class="grp">Next departures</div><p class="jr-wait">Loading…</p>';
    $('#info').appendChild(box);
    api.departures(s.a, s.o).then(d => {
      if (!document.body.contains(box)) return;
      const rows = (d.stopTimes || []).filter(t => !t.cancelled && !t.tripCancelled).slice(0, 12);
      if (!rows.length) { box.innerHTML = '<div class="grp">Next departures</div><p class="jr-wait">No departures found.</p>' + SOURCES; return; }
      box.innerHTML = '<div class="grp">Next departures</div><table class="jr-table">' + rows.map(t => {
        const p = t.place || {}, dl = late(p.departure, p.scheduledDeparture);
        return `<tr><td class="t">${hhmm(p.scheduledDeparture || p.departure)}${t.realTime ? (dl > 0 ? ` <b class="late">+${dl}</b>` : ' <b class="ok">●</b>') : ''}</td><td>${chip(t.routeShortName || t.displayName, t.mode, t.routeColor)}</td><td class="h">${esc(t.headsign || t.tripTo?.name || '')}</td><td class="tr">${esc(p.track || p.scheduledTrack || '')}</td></tr>`;
      }).join('') + '</table>' + SOURCES;
    }).catch(() => { if (document.body.contains(box)) box.innerHTML = '<div class="grp">Next departures</div><p class="jr-wait">Departures are not available right now.</p>'; });
  };

  // ---------- journey planner (#21) ----------
  const panel = document.createElement('section');
  panel.className = 'journey';
  panel.innerHTML = `<h2>Route</h2>
    <div class="jr-field"><input id="jr-from" type="search" placeholder="From: address or stop" autocomplete="off" aria-label="From"><ul class="results" hidden></ul></div>
    <div class="jr-field"><input id="jr-to" type="search" placeholder="To: address or stop" autocomplete="off" aria-label="To"><ul class="results" hidden></ul></div>
    <div class="jr-when"><select id="jr-arr" aria-label="Depart or arrive"><option value="0">Depart</option><option value="1">Arrive by</option></select>
      <input id="jr-time" type="datetime-local" aria-label="Time"><button id="jr-go" type="button">Find route</button></div>
    <div id="jr-out" aria-live="polite"></div>`;
  document.querySelector('#panel .body').insertBefore(panel, document.querySelector('#focus').nextSibling);
  const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  $('#jr-time').value = nowLocal();
  const chosen = { from: null, to: null };

  // address search with suggestions
  for (const key of ['from', 'to']) {
    const input = $(`#jr-${key}`), ul = input.nextElementSibling; let timer, items = [];
    input.addEventListener('input', () => {
      chosen[key] = null; clearTimeout(timer);
      const q = input.value.trim(); if (q.length < 3) { ul.hidden = true; return; }
      timer = setTimeout(async () => {
        try { items = (await api.geocode(q, map.getCenter())) || []; } catch { items = []; }
        if (input.value.trim() !== q) return;
        ul.innerHTML = items.map((m, k) => `<li role="option" data-k="${k}"><span>${esc(m.name)}</span><span class="kind">${esc([m.areas?.find(a => a.default)?.name || m.areas?.find(a => a.adminLevel >= 6 && a.adminLevel <= 8)?.name, m.type === 'STOP' ? 'Stop' : m.type === 'ADDRESS' ? 'Address' : 'Place'].filter(Boolean).join(' · '))}</span></li>`).join('');
        ul.hidden = !items.length;
        ul.querySelectorAll('li').forEach(li => li.onclick = () => { const m = items[+li.dataset.k]; chosen[key] = { lat: m.lat, lon: m.lon, name: m.name }; input.value = m.name; ul.hidden = true; });
      }, 300);
    });
    input.addEventListener('blur', () => setTimeout(() => { ul.hidden = true; }, 200));
  }

  // the chosen journey on the map
  map.createPane('journey'); map.getPane('journey').style.zIndex = 650;
  const route = L.layerGroup().addTo(map);
  let plans = [];
  function drawItinerary(it) {
    route.clearLayers();
    const all = [];
    for (const leg of it.legs) {
      const ll = leg.legGeometry?.points ? decodePolyline(leg.legGeometry.points, leg.legGeometry.precision || 6) : [[leg.from.lat, leg.from.lon], [leg.to.lat, leg.to.lon]];
      all.push(...ll);
      if (leg.mode === 'WALK') route.addLayer(L.polyline(ll, { pane: 'journey', color: '#10223a', weight: 4, opacity: 0.8, dashArray: '2 8', lineCap: 'round' }));
      else {
        const col = lineColour(leg.routeShortName || leg.displayName, leg.mode, leg.routeColor);
        route.addLayer(L.polyline(ll, { pane: 'journey', color: '#fff', weight: 10, opacity: 0.95 }));
        route.addLayer(L.polyline(ll, { pane: 'journey', color: col, weight: 6 }));
      }
    }
    const ends = it.legs.flatMap(l => [l.from, l.to]);
    for (const p of [ends[0], ...it.legs.filter(l => l.mode !== 'WALK').flatMap(l => [l.from, l.to]), ends[ends.length - 1]])
      route.addLayer(L.circleMarker([p.lat, p.lon], { pane: 'journey', radius: 5, color: '#10223a', weight: 2.5, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(esc(p.name), { direction: 'top' }));
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [40, 40], maxZoom: 16 });
  }
  function showDetail(k) {
    const it = plans[k]; drawItinerary(it);
    const legs = it.legs.map(l => l.mode === 'WALK'
      ? `<li class="walk"><span class="t">${hhmm(l.startTime)}</span><span>Walk ${mins(l.duration)}${l.distance ? ` (${Math.round(l.distance)} m)` : ''} to ${esc(l.to.name)}</span></li>`
      : `<li><span class="t">${hhmm(l.startTime)}</span><span>${chip(l.routeShortName || l.displayName, l.mode, l.routeColor)} <b>${esc(l.from.name)}</b>${l.from.track ? ` · Gleis/Steig ${esc(l.from.track)}` : ''}<br><small>→ ${esc(l.headsign || l.tripTo?.name || '')}</small><br>${hhmm(l.endTime)} <b>${esc(l.to.name)}</b>${l.to.track ? ` · ${esc(l.to.track)}` : ''}</span></li>`).join('');
    $('#jr-out').querySelectorAll('.jr-it').forEach((b, i) => b.classList.toggle('on', i === k));
    const d = $('#jr-detail'); d.innerHTML = `<ol class="jr-legs">${legs}</ol>`;
  }
  $('#jr-go').onclick = async () => {
    const out = $('#jr-out');
    if (!chosen.from || !chosen.to) { out.innerHTML = '<p class="jr-wait">Pick a start and a destination from the suggestions.</p>'; return; }
    out.innerHTML = '<p class="jr-wait">Searching…</p>';
    try {
      const time = new Date($('#jr-time').value || Date.now()).toISOString();
      const res = await api.plan(chosen.from, chosen.to, time, $('#jr-arr').value === '1');
      plans = (res.itineraries || []).slice(0, 5);
      if (!plans.length) { out.innerHTML = `<p class="jr-wait">No connection found.${elsewhere(chosen.from, chosen.to)}</p>` + SOURCES; route.clearLayers(); return; }
      out.innerHTML = plans.map((it, k) => `<button type="button" class="jr-it" data-k="${k}"><span class="tt">${hhmm(it.startTime)} – ${hhmm(it.endTime)}</span><span class="du">${mins(it.duration)} · ${it.transfers} change${it.transfers === 1 ? '' : 's'}</span><span class="legs">${it.legs.filter(l => l.mode !== 'WALK').map(l => chip(l.routeShortName || l.displayName, l.mode, l.routeColor)).join('')}</span></button>`).join('')
        + '<div id="jr-detail"></div>' + SOURCES;
      out.querySelectorAll('.jr-it').forEach(b => b.onclick = () => showDetail(+b.dataset.k));
      showDetail(0);
    } catch { out.innerHTML = `<p class="jr-wait">The journey planner is not available right now — please try again later.${elsewhere(chosen.from, chosen.to)}</p>`; }
  };
})();
