// Network map editions (#25): which cities, which part of the map, which line types.
// box: [south, west, north, east] — lines are cut at its edge (the suburban network reaches far into the region).
// cats: line types shown — metro, suburban railway, light rail (and the airport train); trams only where none of these.
export const CATS = ['ubahn', 'sbahn', 'lightrail', 'lokalbahn', 'airport'];   // lokalbahn: data built before 14.12.2026
// centre stretch: real network maps enlarge the dense centre. Before LOOM, every point is moved away from the
// centre: distance r → R·(r/R)^power (power < 1 enlarges the centre; R = half the box diagonal). The page undoes it
// for the geographic view. centre: [lat, lon], default the middle of the box.
export function stretch(city) {
  const [S, W, N, E] = city.box, c = city.centre || [(S + N) / 2, (W + E) / 2];
  const k = Math.cos(c[0] * Math.PI / 180), R = Math.hypot((N - S) / 2 * 110540, (E - W) / 2 * 111320 * k);
  return { centre: c, R, power: city.power ?? 0.6 };
}
export const CITIES = [
  { id: 'wien', name: 'Vienna', local: 'Wien', country: 'AT', box: [48.10, 16.17, 48.33, 16.58], centre: [48.2085, 16.3725] },   // Stephansplatz
  { id: 'muenchen', name: 'Munich', local: 'München', country: 'DE', box: [48.03, 11.36, 48.26, 11.75] },
  { id: 'nuernberg', name: 'Nuremberg', local: 'Nürnberg', country: 'DE', box: [49.36, 10.93, 49.52, 11.20] },
  { id: 'stuttgart', name: 'Stuttgart', local: 'Stuttgart', country: 'DE', box: [48.68, 9.05, 48.88, 9.32] },
  { id: 'karlsruhe', name: 'Karlsruhe', local: 'Karlsruhe', country: 'DE', box: [48.95, 8.30, 49.06, 8.52] },
  { id: 'graz', name: 'Graz', local: 'Graz', country: 'AT', box: [46.95, 15.30, 47.15, 15.55] },
  { id: 'linz', name: 'Linz', local: 'Linz', country: 'AT', box: [48.20, 14.18, 48.36, 14.40] },
  { id: 'salzburg', name: 'Salzburg', local: 'Salzburg', country: 'AT', box: [47.70, 12.95, 47.90, 13.15] },
  { id: 'innsbruck', name: 'Innsbruck', local: 'Innsbruck', country: 'AT', box: [47.22, 11.25, 47.32, 11.55] },
];
