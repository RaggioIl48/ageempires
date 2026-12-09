// The next-gen Viking Huscarl and Mongol Horse Archer (art-pilots/nextgen-units) are published in
// the official catalog the game loads (client/public/art), byte for byte, with their credits, and
// they pass the sprite contract (client/src/spriteContract.ts) with no errors.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateSheets } from '../../client/src/spriteContract.ts';
import { UNIT_DEFS } from '../../shared/data.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PILOT = path.join(ROOT, 'art-pilots/nextgen-units');
const OFFICIAL_ART = path.join(ROOT, 'client/public/art');
const read = (root: string, file: string) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

function pngSize(file: string): [number, number] | null {
  const full = path.join(OFFICIAL_ART, file);
  if (!fs.existsSync(full)) return null;
  const b = fs.readFileSync(full);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('next-gen units published in the official catalog', () => {
  const units = read(OFFICIAL_ART, 'units.json');
  const credits = read(OFFICIAL_ART, 'credits.json');
  const pilotUnits = read(PILOT, 'manifest/units.pilot.json');
  const pilotCredits = read(PILOT, 'manifest/credits.pilot.json');

  it('maps the Huscarl and the Horse Archer to the new sheets', () => {
    expect(units.units['vikings/huscarl']).toBe('pilot-vikings-huscarl-3d');
    expect(units.units['mongols/horse_archer']).toBe('pilot-mongols-horse_archer-3d');
  });

  it('publishes the sheets byte for byte with paths relative to the catalog', () => {
    for (const [id, sheet] of Object.entries<{ file: string; lo: string }>(pilotUnits.sheets)) {
      const rel = (f: string) => f.replace(/^exports\//, '');
      expect(units.sheets[id], id).toEqual({ ...sheet, file: rel(sheet.file), lo: rel(sheet.lo) });
      for (const f of [sheet.file, sheet.lo]) {
        expect(fs.readFileSync(path.join(OFFICIAL_ART, rel(f))).equals(fs.readFileSync(path.join(PILOT, f))), f).toBe(true);
      }
    }
  });

  it('keeps the previous sheets in the catalog for rollback and leaves other units untouched', () => {
    expect(units.sheets['vikings-huscarl-3d']).toBeDefined();
    expect(units.sheets['mongols-horse_archer-3d']).toBeDefined();
    expect(units.units['romans/legionary']).toBe('pilot-romans-legionary-3d');
  });

  it('credits the new pack and keeps the Roman pilot credits', () => {
    expect(credits.items['ce:nextgen-units-t3']).toEqual(pilotCredits.items['ce:nextgen-units-t3']);
    expect(credits.packs['ce-nextgen-units-t3']).toEqual(pilotCredits.packs['ce-nextgen-units-t3']);
    expect(credits.items['ce:roman-pilot']).toBeDefined();
  });

  it('passes the sprite contract with no errors', () => {
    const issues = validateSheets(units, { imageSize: pngSize }).filter(
      (i) => i.level === 'error' && /pilot-(vikings-huscarl|mongols-horse_archer)-3d|vikings\/huscarl|mongols\/horse_archer/.test(i.where),
    );
    expect(issues).toEqual([]);
  });

  it('does not change combat stats to fit the art', () => {
    // Values from the official base a73b038; the art pass must not touch them.
    const pick = (t: 'huscarl' | 'horse_archer') => {
      const d = UNIT_DEFS[t] as unknown as Record<string, unknown>;
      return { hp: d.hp, attack: d.attack, range: d.range, speed: d.speed };
    };
    expect(pick('huscarl')).toMatchSnapshot();
    expect(pick('horse_archer')).toMatchSnapshot();
  });
});
