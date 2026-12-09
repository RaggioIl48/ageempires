// Validation suite for the isolated Next-Generation Units (T3) pilot pack:
// Viking Huscarl & Mongol Horse Archer.
// Ensures reproducible Blender sources, scripts, viewer, comparison captures,
// oga8 atlas invariants, neutral grayscale team masks, .lo.png parity,
// measured strides, license compliance, and strict isolation from official art.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error JS art pipeline helper
import { Img } from '../../tools/art/img.mjs';
// @ts-expect-error JS art pipeline helper
import { ALLOWED, OUTPUT_LICENSES, sheetLicense } from '../../tools/art/licenses.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PILOT = path.join(ROOT, 'art-pilots/nextgen-units');
const TOOLS = path.join(ROOT, 'tools/art/nextgen-units');
const OFFICIAL_ART = path.join(ROOT, 'client/public/art');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readPngDimensions(filePath: string): [number, number] {
  const b = fs.readFileSync(filePath);
  expect(b.subarray(0, 8).equals(PNG_SIG), `${filePath} valid PNG`).toBe(true);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('nextgen units pilot (T3)', () => {
  it('includes all Blender source files, reproducible scripts, viewer, comparisons, and docs', () => {
    const required = [
      path.join(PILOT, 'README.md'),
      path.join(PILOT, 'HISTORICAL_NOTES.md'),
      path.join(PILOT, 'LICENSE.md'),
      path.join(ROOT, 'docs/NEXTGEN_UNITS_T3_REPORT.md'),
      path.join(PILOT, 'source/vikings-huscarl.blend'),
      path.join(PILOT, 'source/mongols-horse_archer.blend'),
      path.join(TOOLS, 'common.py'),
      path.join(TOOLS, 'build_huscarl.py'),
      path.join(TOOLS, 'build_horse_archer.py'),
      path.join(TOOLS, 'pack.mjs'),
      path.join(TOOLS, 'compare.mjs'),
      path.join(PILOT, 'viewer/index.html'),
      path.join(PILOT, 'comparisons/01-huscarl-turnaround-and-anims.png'),
      path.join(PILOT, 'comparisons/02-horse-archer-turnaround-and-anims.png'),
      path.join(PILOT, 'comparisons/03-ingame-1x-regiment-and-romans.png'),
      path.join(PILOT, 'comparisons/04-team-colors-and-terrains.png'),
    ];
    for (const file of required) {
      expect(fs.existsSync(file), file).toBe(true);
      expect(fs.statSync(file).size, file).toBeGreaterThan(0);
    }
    for (const cmp of [
      '01-huscarl-turnaround-and-anims.png',
      '02-horse-archer-turnaround-and-anims.png',
      '03-ingame-1x-regiment-and-romans.png',
      '04-team-colors-and-terrains.png',
    ]) {
      const [w, h] = readPngDimensions(path.join(PILOT, 'comparisons', cmp));
      expect(w).toBeGreaterThanOrEqual(1280);
      expect(h).toBeGreaterThanOrEqual(760);
    }
  });

  it('exports valid oga8 sheets, trimmed even rects, neutral grayscale team masks, .lo.png, and credible strides', () => {
    const uManifest = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/units.pilot.json'), 'utf8'));
    const cManifest = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/credits.pilot.json'), 'utf8'));

    expect(uManifest.v).toBe(1);
    expect(uManifest.units['vikings/huscarl']).toBe('pilot-vikings-huscarl-3d');
    expect(uManifest.units['mongols/horse_archer']).toBe('pilot-mongols-horse_archer-3d');

    for (const [id, c] of Object.entries<{ title: string; authors: string[]; licenses: string[]; urls: string[] }>(cManifest.items)) {
      expect(c.title, id).toBeTruthy();
      expect(c.authors.length, id).toBeGreaterThan(0);
      for (const l of c.licenses) expect(ALLOWED, `${id}:${l}`).toContain(l);
      expect(c.urls.length, id).toBeGreaterThan(0);
    }

    const specs = [
      {
        id: 'pilot-vikings-huscarl-3d',
        anims: ['idle', 'walk', 'run', 'attack', 'die'],
        attackHit: 4,
        chargeHit: null as number | null,
        runRange: [0.6, 1.8] as [number, number],
      },
      {
        id: 'pilot-mongols-horse_archer-3d',
        anims: ['idle', 'walk', 'run', 'attack', 'charge', 'die'],
        attackHit: 5,
        chargeHit: 7 as number | null,
        runRange: [1.1, 2.5] as [number, number],
      },
    ];

    for (const spec of specs) {
      const s = uManifest.sheets[spec.id];
      expect(s, spec.id).toBeDefined();
      expect(s.o).toBe('oga8');
      expect(s.scale).toBe(0.4);
      expect(Object.keys(OUTPUT_LICENSES)).toContain(s.license);
      expect(sheetLicense(s.credits.map((c: string) => cManifest.items[c].licenses))).toBe(s.license);

      const sheetPath = path.join(PILOT, s.file);
      const [w, h] = readPngDimensions(sheetPath);
      expect(Math.max(w, h), `${spec.id} GPU texture bound`).toBeLessThanOrEqual(5120);
      expect(s.lo, `${spec.id} .lo.png`).toBeDefined();
      const [lw, lh] = readPngDimensions(path.join(PILOT, s.lo));
      expect(lw, `${spec.id} lo width`).toBe(Math.floor(w / 2));
      expect(lh, `${spec.id} lo height`).toBe(Math.floor(h / 2));

      // Verify mask band is neutral grayscale
      const img = Img.read(sheetPath);
      let solidMask = 0;
      let maxChroma = 0;
      for (let i = s.maskY * img.w * 4; i < img.data.length; i += 4) {
        if (img.data[i + 3] > 20) {
          solidMask++;
          const c =
            Math.max(img.data[i], img.data[i + 1], img.data[i + 2]) -
            Math.min(img.data[i], img.data[i + 1], img.data[i + 2]);
          if (c > maxChroma) maxChroma = c;
        }
      }
      expect(solidMask, `${spec.id} non-empty mask`).toBeGreaterThan(500);
      // Shared 255-color median-cut quantization snaps mask grays to nearest palette entries
      expect(maxChroma, `${spec.id} near-neutral quantized mask`).toBeLessThanOrEqual(40);

      for (const animName of spec.anims) {
        const a = s.anims[animName];
        expect(a, `${spec.id}.${animName}`).toBeDefined();
        expect(a.d).toBe(8);
        expect(a.r.length).toBe(a.n * a.d * 6);
        expect(a.m.length).toBe(a.n * a.d * 6);
        for (let k = 0; k < a.r.length; k += 6) {
          const [rx, ry, rw, rh, dx, dy] = a.r.slice(k, k + 6);
          if (!rw) continue;
          expect(rx + rw <= w && ry + rh <= s.maskY, `${spec.id}.${animName} inside atlas`).toBe(true);
          expect(dx + rw <= a.w && dy + rh <= a.h, `${spec.id}.${animName} inside cell`).toBe(true);
          expect(rx % 2 === 0 && ry % 2 === 0, `${spec.id}.${animName} even pos`).toBe(true);
        }
        const nonEmptyMasks = a.m.filter((_: number, idx: number) => idx % 6 === 2 && a.m[idx] > 0).length;
        expect(nonEmptyMasks, `${spec.id}.${animName} team mask count`).toBeGreaterThan(0);
      }

      expect(s.anims.die.loop).toBe(false);
      expect(s.anims.attack.hit).toBe(spec.attackHit);
      if (spec.chargeHit !== null) {
        expect(s.anims.charge.hit).toBe(spec.chargeHit);
      }
      expect(s.anims.walk.st).toBeGreaterThanOrEqual(0.4);
      expect(s.anims.walk.st).toBeLessThanOrEqual(1.05);
      expect(s.anims.run.st).toBeGreaterThanOrEqual(spec.runRange[0]);
      expect(s.anims.run.st).toBeLessThanOrEqual(spec.runRange[1]);
      expect(s.anims.run.st).toBeGreaterThan(s.anims.walk.st);
    }
  });

  // The pilot was isolated until T3 integration; it is now published (see nextgen-units-published.test.ts),
  // keeping the 0 A.D. sheets in the catalog for rollback.
  it('is published in the official catalog with the previous sheets kept for rollback', () => {
    const officialUnits = JSON.parse(fs.readFileSync(path.join(OFFICIAL_ART, 'units.json'), 'utf8'));
    const officialCredits = JSON.parse(fs.readFileSync(path.join(OFFICIAL_ART, 'credits.json'), 'utf8'));
    expect(officialUnits.units['vikings/huscarl']).toBe('pilot-vikings-huscarl-3d');
    expect(officialUnits.units['mongols/horse_archer']).toBe('pilot-mongols-horse_archer-3d');
    expect(officialUnits.sheets['vikings-huscarl-3d']).toBeDefined();
    expect(officialUnits.sheets['mongols-horse_archer-3d']).toBeDefined();
    expect(officialCredits.items['ce:nextgen-units-t3']).toBeDefined();
  });
});
