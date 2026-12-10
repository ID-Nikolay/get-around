# Get Around

An interactive map of the public transport network — trains, S-Bahn, U-Bahn, Lokalbahn, trams and buses — starting with **Vienna and Lower Austria**, later the rest of Austria.

## What the map shows

- **Stations, lines and interchanges** are marked. A station served by two or more lines is drawn as a bigger black-ringed interchange.
- **Intercity and regional trains** (Railjet, IC, REX, R, CJX …) are combined: each track is drawn once, and clicking it lists every service that uses it.
- **S-Bahn, U-Bahn, Lokalbahn, tram and bus lines** are named individually.
- **Same colour on the same track → one line.** Lines with different colours on the same track are drawn side by side.
- **Normal service.** The S-Bahn Stammstrecke closure (Sep 2026 – Oct 2027) is ignored: its replacement buses (SV900, SV905, VAB 4, VAB 5, Schienenersatzverkehr) are left out, and the S-Bahn lines through the Stammstrecke (S1, S2, S3, S4, S7), the CAT and every other train that stopped at Wien Mitte, Rennweg or Quartier Belvedere are taken from OpenStreetMap as it was on 6 Sep 2026, the day before the closure.
- **City Airport Train (CAT)** Wien Mitte – Flughafen Wien is its own line and layer, in CAT green.

## How it works

| Part | What it does |
|---|---|
| `scripts/build-data.mjs` | Downloads the route relations from OpenStreetMap (Overpass API), applies the rules above, writes compact files to `data/` |
| `scripts/config.mjs` | Covered states, colours, normal-service exclusions — **add more Austrian states here** |
| `.github/workflows/build-data.yml` | Runs the build on GitHub every Monday (or by hand: *Actions → Build network data → Run workflow*) and commits the new data |
| `index.html`, `app.js`, `style.css` | The map (Leaflet), served by GitHub Pages |

## Expanding to the rest of Austria

Add the state to `STATES` in `scripts/config.mjs` (e.g. `{ code: 'AT-4', id: 'ooe', name: 'Oberösterreich' }`), widen `BBOX`, commit — the workflow rebuilds the data automatically.

## Data

Map data © OpenStreetMap contributors, available under the ODbL. Base map © basemap.at (CC BY 4.0).
