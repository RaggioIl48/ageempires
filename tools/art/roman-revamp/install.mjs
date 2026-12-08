import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PILOT = fileURLToPath(new URL('../../../art-pilots/roman-revamp/', import.meta.url));
const read = (root, filename) => JSON.parse(fs.readFileSync(path.join(root, filename), 'utf8'));

export function installRomanPilot(out) {
  const pilotBuildings = read(PILOT, 'manifest/buildings.pilot.json');
  const pilotUnits = read(PILOT, 'manifest/units.pilot.json');
  const pilotCredits = read(PILOT, 'manifest/credits.pilot.json');
  const buildings = read(out, 'buildings.json');
  const units = read(out, 'units.json');
  const credits = read(out, 'credits.json');

  const publish = (exportPath) => {
    const filename = exportPath.slice('exports/'.length);
    fs.copyFileSync(path.join(PILOT, exportPath), path.join(out, filename));
    return filename;
  };

  for (const [id, sprite] of Object.entries(pilotBuildings.sprites)) {
    buildings.sprites[id] = { ...sprite, file: publish(sprite.file), mask: publish(sprite.mask) };
  }
  for (const [id, sheet] of Object.entries(pilotUnits.sheets)) {
    units.sheets[id] = { ...sheet, file: publish(sheet.file), lo: publish(sheet.lo) };
  }

  // The pilot starts in Era 2. Keep the existing Roman civic centre in Era 1.
  Object.assign(buildings.map, pilotBuildings.map);
  buildings.credits = [...new Set([...buildings.credits, ...pilotBuildings.credits])];
  Object.assign(units.units, pilotUnits.units);
  Object.assign(credits.packs, pilotCredits.packs);
  Object.assign(credits.items, pilotCredits.items);

  fs.writeFileSync(path.join(out, 'buildings.json'), JSON.stringify(buildings));
  fs.writeFileSync(path.join(out, 'units.json'), JSON.stringify(units));
  fs.writeFileSync(path.join(out, 'credits.json'), JSON.stringify(credits, null, 1));
}
