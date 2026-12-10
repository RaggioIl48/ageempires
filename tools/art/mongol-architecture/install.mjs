/**
 * Publish the packed Mongol steppe architecture into a game art folder (client/public/art).
 *
 * Called by tools/art/build.mjs after the catalogs are written, and runnable on its own:
 *   node tools/art/mongol-architecture/install.mjs [outDir]
 * Only Mongol map keys, the pilot's own sprites and its credit are added or replaced.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PILOT = fileURLToPath(new URL('../../../art-pilots/mongol-architecture/', import.meta.url));
const read = (root, filename) => JSON.parse(fs.readFileSync(path.join(root, filename), 'utf8'));

export function installMongolArchitecture(out) {
  const pilot = read(PILOT, 'manifest/buildings.pilot.json');
  const pilotCredits = read(PILOT, 'manifest/credits.pilot.json');
  const buildings = read(out, 'buildings.json');
  const credits = read(out, 'credits.json');

  const publish = (exportPath) => {
    const filename = exportPath.slice('exports/'.length);
    fs.mkdirSync(path.dirname(path.join(out, filename)), { recursive: true });
    fs.copyFileSync(path.join(PILOT, exportPath), path.join(out, filename));
    return filename;
  };
  for (const [id, sprite] of Object.entries(pilot.sprites)) {
    buildings.sprites[id] = { ...sprite, file: publish(sprite.file), mask: publish(sprite.mask) };
  }
  for (const key of Object.keys(pilot.map)) {
    if (!key.startsWith('mongols')) throw new Error(`Mongol architecture may only map Mongol keys, got ${key}`);
  }
  Object.assign(buildings.map, pilot.map);
  buildings.credits = [...new Set([...buildings.credits, ...pilot.credits])];
  Object.assign(credits.packs, pilotCredits.packs);
  Object.assign(credits.items, pilotCredits.items);

  fs.writeFileSync(path.join(out, 'buildings.json'), JSON.stringify(buildings));
  fs.writeFileSync(path.join(out, 'credits.json'), JSON.stringify(credits, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../../../client/public/art/', import.meta.url)));
  installMongolArchitecture(out);
  console.log(`Installed Mongol steppe architecture into ${out}`);
}
