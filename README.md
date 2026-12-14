# Get Around

An interactive map of the public transport network — trains, suburban railways (S-Bahn), metros (U-Bahn), light rail (Stadtbahn, Badner Bahn), trams and buses — covering **all of Austria** (all nine states), **Bavaria** and **Baden-Württemberg** (buses downloaded per Regierungsbezirk), the Swiss cantons **St. Gallen** and **Graubünden**, **Liechtenstein**, the Slovak regions **Bratislava** and **Trnava**, the Czech regions **South Moravia** (Brno) and **South Bohemia** (České Budějovice), and the Hungarian counties **Győr-Moson-Sopron** and **Vas**. Baden-Württemberg's bus and tram lines keep their own colours from OpenStreetMap; the Stuttgart Stadtbahn (U1–U34) is shown as U-Bahn, the Karlsruhe Stadtbahn (S1–S81) as S-Bahn. More neighbouring regions: #24.

## What the map shows

- **Stations, lines and interchanges** are marked. A station served by two or more lines is drawn as a bigger black-ringed interchange.
- **Layers** use international names: **Metro** (U-Bahn), **Suburban railway** (S-Bahn) and **Light rail** for Stadtbahn systems (Stuttgart U1–U34, Karlsruhe S1–S81, Heilbronn) and local railways such as the Badner Bahn (there is no separate Lokalbahn layer).
- **More stations as you zoom in.** Zoomed out, only hubs are shown: long-distance train stations and U-Bahn interchanges (zoom 8+). Then come interchanges between rapid modes and REX/CJX stations (11+), all other U-Bahn, S-Bahn, Lokalbahn and train stops (13+), tram stops (14–15+) and bus stops (15–16+). Station names appear one zoom level after their station.
- **Train stations and their bus hubs are one station.** Stops within 300 m whose names differ only by a place qualifier or a station word ("Krems Bahnhof" and "Krems an der Donau", "Gmünd Bahnhof" and "Gmünd NÖ", "Flughafen Wien" and "Flughafen Wien Busterminal") are drawn as one interchange with connectors. The same goes for all stops around a station that carry a station word — "Graz Hauptbahnhof" (trains) with "Hauptbahnhof", "Hauptbahnhof Graz" and "Daungasse/Hauptbahnhof" (trams, buses), "Wels Hauptbahnhof B3", "Bahnhof, Steig 3b" — within 350 m (Hauptbahnhof) or 250 m (Bahnhof).
- **Stations sit on their lines.** Each station is drawn where its lines actually run, big enough to cover every stroke (side-by-side colours included). Lines that cross at a station meet in one circle at the crossing; lines that pass the station apart from each other get separate circles joined by a connector.
- **Metro and commuter lines never split.** OpenStreetMap maps each track separately; for metro, suburban railway, light rail, CAT and intercity/regional rail the parallel tracks are merged into one centre line (`scripts/collapse.mjs`). Buses are drawn once too: both directions of a line (up to 25 m apart) are merged, while bus lines of different colours on the same street stay side by side. Trams keep each direction as mapped.
- **Intercity and regional trains** (Railjet, IC, REX, R, CJX …) are combined: each track is drawn once, and clicking it lists every service that uses it. The **S80** (Hütteldorf – Aspern Nord) is light purple (`SBAHN_COLOURS`). Tracks used by **Railjet or ICE** trains are wine red (`HIGH_SPEED` in `scripts/config.mjs`), the rest dark grey.
- **Suburban railway, metro, light rail, tram and bus lines** are named individually, with small line badges along the lines (U-Bahn and S-Bahn from zoom 10, trams from 14, buses from 16).
- **One colour per local transport system.** Buses and trams take the colour of their system, not each line's own: Wiener Linien buses navy and trams red, each town bus (Stadtbus Mödling, Citybus Baden, LUP St. Pölten, Stadtbus Krems, Stadtbus Wiener Neustadt …) its own colour, regional buses (VOR/Postbus) blue. Long-distance coaches (Flixbus, RegioJet, Vienna Airport Lines) are their own layer, *Long-distance bus*, off by default — their motorway routes would clutter the local network. Systems are recognised by name ("Stadtbus …", "Citybus …"), by operator (Wiener Neustädter Stadtwerke), by a short line number whose route starts and ends in the same town ("Wiener Neustadt Hauptbahnhof ⇒ Wiener Neustadt Zehnergasse" → Stadtbus Wiener Neustadt), or by their OSM `network` tag; lines of different systems are never merged, even with the same number; new ones get a colour automatically. Fixed colours and rules: `SYSTEMS` in `scripts/config.mjs` — add the city systems there when adding a state.
- **Same colour on the same track → one line.** Lines with different colours on the same track are drawn side by side.
- **Lines part where their tracks part.** A line that leaves a bundle (e.g. the S45 leaving the Westbahn at Penzing) follows its own track from where it really separates, and where a line joins a side-by-side bundle its stroke runs straight into its place in it, without a break.
- **Normal service.** The S-Bahn Stammstrecke closure (Sep 2026 – Oct 2027) is ignored: its replacement buses (SV900, SV905, VAB 4, VAB 5, Schienenersatzverkehr) are left out, trams 18 and 62 run their normal routes, and the S-Bahn lines through the Stammstrecke (S1, S2, S3, S4, S7), the CAT and every other train that stopped at Wien Mitte, Rennweg or Quartier Belvedere are taken from OpenStreetMap as it was on 6 Sep 2026, the day before the closure.
- **Planned network.** Lines of a construction project are drawn as they will run when it is finished (`PLANNED` in `scripts/config.mjs`). The **S80 (Verbindungsbahn)** runs Hütteldorf – Meidling – Hauptbahnhof – Aspern Nord as planned for 2036: it is taken from OpenStreetMap as it was before the Hütteldorf – Meidling closure (4 Jul 2026), and the new stops **Wien Hietzinger Hauptstraße** and **Wien Stranzenbergbrücke** are added where those streets cross the line.
- **Planned extensions.** Lines that will be lengthened along existing tracks are drawn as planned (`EXTENSIONS` in `scripts/config.mjs`). The **S45** runs on from Handelskai along the Donauuferbahn to **Praterkai** (ÖBB, 2030s), with the new stops **Wien Mexikoplatz** (at the Reichsbrücke, one interchange with U1 Vorgartenstraße), **Wien Donaumarina** (U2) and Wien Praterkai (S80). The build follows the shortest railway path between the ends and places each new stop where its street crosses the track or next to the station it connects to.
- **U2xU5.** The U-Bahn is drawn as after both stages of U2xU5 (`REROUTES` in `scripts/config.mjs`): the **U2** runs Seestadt – Schottentor – Rathaus – Neubaugasse (U3) – Pilgramgasse (U4) – Reinprechtsdorfer Straße – Matzleinsdorfer Platz – Gußriegelstraße – Wienerberg, the new **U5** Karlsplatz – Museumsquartier – Volkstheater – Rathaus – Frankhplatz – Arne-Karlsson-Park – Michelbeuern-AKH (U6) – Elterleinplatz – Hernals (S45) (both stages). New stretches follow the tunnels mapped in OpenStreetMap (in use or under construction); where none is mapped yet they are drawn straight between the stations.
- **Departures and journey planner.** Clicking a station shows its next departures (real-time delays where available); the *Route* box finds journeys between two addresses or stops, lists the options with lines, changes and times, and draws the chosen one on the map. Both use [Transitous](https://transitous.org) (free for open-source, non-commercial apps; `journey.js` keeps the service in one adapter so it can be swapped, see #22).
- **Ski lifts & slopes** (layer, off by default, from zoom 11): every lift (gondola, chairlift, drag lift …) and downhill slope in Austria, Bavaria and Baden-Württemberg, slopes in blue/red/black, ski routes dashed orange. Built by its own workflow (`scripts-ski/build-ski.mjs`, `.github/workflows/build-ski.yml`, every Tuesday) into `data/ski/`.
- **City Airport Train (CAT)** Wien Mitte – Flughafen Wien is its own line and layer, in CAT green.

## How it works

| Part | What it does |
|---|---|
| `scripts/build-data.mjs` | Downloads the route relations from OpenStreetMap (Overpass API), applies the rules above, writes compact files to `data/` |
| `scripts/collapse.mjs` | Merges the parallel tracks of metro and commuter lines into one centre line |
| `scripts/config.mjs` | Covered states, colours, normal-service exclusions, track-merge distances (`COLLAPSE`) — **add more Austrian states here** |
| `.github/workflows/build-data.yml` | Runs the build on GitHub every Monday (or by hand: *Actions → Build network data → Run workflow*) and commits the new data |
| `index.html`, `app.js`, `style.css` | The map (Leaflet), served by GitHub Pages |

## Expanding to the rest of Austria

Add the state to `STATES` in `scripts/config.mjs` (e.g. `{ code: 'AT-4', id: 'ooe', name: 'Oberösterreich' }`), widen `BBOX`, commit — the workflow rebuilds the data automatically.

## Data

Map data © OpenStreetMap contributors, available under the ODbL. Background map: OpenStreetMap (shown in grey).

## Licence

The code is under the [MIT License](LICENSE). Map and line data © OpenStreetMap contributors (ODbL); departures and journeys via [Transitous](https://transitous.org/sources/) and its data sources.
