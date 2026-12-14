// writes data/network/index.json: the cities whose network maps have been built (for network.html's city picker)
import fs from 'node:fs';
import path from 'node:path';
import { CITIES, stretch } from './cities.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const built = CITIES.filter(c => ['geographic', 'schematic'].every(f => fs.existsSync(path.join(ROOT, 'data/network', c.id, f + '.json'))))
  .map(c => ({ id: c.id, name: c.name, local: c.local, country: c.country, stretch: stretch(c) }));
fs.writeFileSync(path.join(ROOT, 'data/network/index.json'), JSON.stringify(built, null, 1) + '\n');
console.log(`network maps: ${built.map(c => c.id).join(', ') || 'none'}`);
