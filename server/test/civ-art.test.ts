// Historical fidelity of each people's buildings (docs/CIVILIZATIONS_VISUAL_AUDIT.md):
// which building picture each one shows. Art only: statistics are not covered here.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error art tooling in plain JS (no types)
import { resolveBuilding } from '../../tools/art/contact.mjs';
// @ts-expect-error art tooling in plain JS (no types)
import { cityMap } from '../../tools/art/forts.mjs';

const ART = path.resolve(import.meta.dirname, '../../client/public/art');
const buildings = JSON.parse(fs.readFileSync(path.join(ART, 'buildings.json'), 'utf8'));

const ERAS = [1, 2, 3, 4];
const CIVIC = ['town_center', 'house', 'storehouse', 'barracks', 'archery_range', 'stable', 'market', 'tech_center'];
const shown = (faction: string, type: string, era: number): string => resolveBuilding(buildings, faction, type, era);
const bytes = (id: string): Buffer => fs.readFileSync(path.join(ART, buildings.sprites[id].file));

describe('civilization buildings', () => {
  it('Romans show Roman architecture in every age, the Tribal one included', () => {
    for (const era of ERAS) for (const type of CIVIC) {
      const expected = type === 'town_center' && era > 1 ? 'pilot-romans-town_center' : `city-romans-${type}`;
      expect(shown('romans', type, era), `${type} era ${era}`).toBe(expected);
    }
  });

  it('Germans and Vikings live in rectangular timber houses, not Celtic roundhouses', () => {
    for (const era of [1, 2])
      for (const faction of ['germans', 'vikings']) {
        const id = shown(faction, 'house', era);
        expect(bytes(id).equals(bytes('city-gauls-house')), `${faction} era ${era}: ${id}`).toBe(true);
      }
  });

  it('the published manifest matches the city table of the generator', () => {
    for (const [key, ids] of Object.entries<string[]>(cityMap())) {
      // Era 2 onward uses the Roman pilot overlay asserted above and in roman-pilot-art.test.ts.
      if (/^romans@[234]\/town_center$/.test(key)) continue;
      // Mongol camps replace the Yuan city renders; asserted in mongol-architecture-art.test.ts.
      if (key.startsWith('mongols')) continue;
      expect(buildings.map[key], key).toEqual(ids);
    }
    for (const key of Object.keys(buildings.map).filter((k) => buildings.map[k][0].startsWith('city-')))
      expect(cityMap()[key], `stale entry ${key}`).toBeDefined();
  });
});
