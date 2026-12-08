// Validation suite for the isolated Roman civilization visual overhaul pilot pack.
// Ensures reproducible sources, exports, team masks, oga8 sheets, strides, licenses,
// comparison captures, and narrow activation in the official client/public/art catalog.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error JS art pipeline helper
import { Img } from '../../tools/art/img.mjs';
// @ts-expect-error JS art pipeline helper
import { ALLOWED, OUTPUT_LICENSES, sheetLicense } from '../../tools/art/licenses.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PILOT = path.join(ROOT, 'art-pilots/roman-revamp');
const TOOLS = path.join(ROOT, 'tools/art/roman-revamp');
const OFFICIAL_ART = path.join(ROOT, 'client/public/art');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readPngDimensions(filePath: string): [number, number] {
  const b = fs.readFileSync(filePath);
  expect(b.subarray(0, 8).equals(PNG_SIG), `${filePath} valid PNG`).toBe(true);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('roman visual overhaul pilot', () => {
  it('includes all Blender source files, reproducible scripts, comparison captures, and docs', () => {
    const required = [
      path.join(PILOT, 'README.md'),
      path.join(PILOT, 'LICENSE.md'),
      path.join(ROOT, 'docs/ROMAN_VISUAL_OVERHAUL_REPORT.md'),
      path.join(PILOT, 'source/romans-town_center.blend'),
      path.join(PILOT, 'source/romans-castrum.blend'),
      path.join(PILOT, 'source/romans-legionary.blend'),
      path.join(PILOT, 'source/romans-triarius.blend'),
      path.join(TOOLS, 'common.py'),
      path.join(TOOLS, 'build_town_center.py'),
      path.join(TOOLS, 'build_castrum.py'),
      path.join(TOOLS, 'build_units.py'),
      path.join(TOOLS, 'pack.mjs'),
      path.join(TOOLS, 'compare.mjs'),
      path.join(PILOT, 'comparisons/comparison.html'),
      path.join(PILOT, 'comparisons/compare-1x-in-game-scene.png'),
      path.join(PILOT, 'comparisons/compare-buildings-closeup.png'),
      path.join(PILOT, 'comparisons/compare-units-8dir-sheet.png'),
    ];
    for (const file of required) {
      expect(fs.existsSync(file), file).toBe(true);
      expect(fs.statSync(file).size, file).toBeGreaterThan(0);
    }
    for (const cmp of ['compare-1x-in-game-scene.png', 'compare-buildings-closeup.png', 'compare-units-8dir-sheet.png']) {
      const [w, h] = readPngDimensions(path.join(PILOT, 'comparisons', cmp));
      expect(w).toBe(1280);
      expect(h).toBeGreaterThanOrEqual(760);
    }
  });

  it('exports valid 2x and 1x Roman buildings with accurate anchors and non-empty neutral team masks', () => {
    const bManifest = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/buildings.pilot.json'), 'utf8'));
    expect(bManifest.v).toBe(3);
    expect(bManifest.map['romans@2/town_center']).toEqual(['pilot-romans-town_center']);
    expect(bManifest.map['romans/castrum']).toEqual(['pilot-romans-castrum']);

    for (const id of [
      'pilot-romans-town_center',
      'pilot-romans-town_center-1x',
      'pilot-romans-castrum',
      'pilot-romans-castrum-1x',
    ]) {
      const sp = bManifest.sprites[id];
      expect(sp, id).toBeDefined();
      const [w, h] = readPngDimensions(path.join(PILOT, sp.file));
      expect(w, id).toBe(sp.w);
      expect(h, id).toBe(sp.h);
      expect(sp.ax, id).toBeGreaterThan(0);
      expect(sp.ax, id).toBeLessThan(sp.w);
      expect(sp.ay, id).toBeGreaterThan(0);
      expect(sp.ay, id).toBeLessThan(sp.h);

      const [mw, mh] = readPngDimensions(path.join(PILOT, sp.mask));
      expect(mw, `${id} mask width`).toBe(sp.w);
      expect(mh, `${id} mask height`).toBe(sp.h);

      const maskImg = Img.read(path.join(PILOT, sp.mask));
      let solid = 0;
      let maxChroma = 0;
      for (let i = 0; i < maskImg.data.length; i += 4) {
        if (maskImg.data[i + 3] > 20) {
          solid++;
          const c = Math.max(maskImg.data[i], maskImg.data[i + 1], maskImg.data[i + 2]) - Math.min(maskImg.data[i], maskImg.data[i + 1], maskImg.data[i + 2]);
          if (c > maxChroma) maxChroma = c;
        }
      }
      expect(solid / (maskImg.w * maskImg.h), `${id} team mask coverage`).toBeGreaterThan(0.02);
      expect(maxChroma, `${id} mask neutral grayscale`).toBeLessThanOrEqual(2);
    }
  });

  it('exports valid oga8 Roman unit sheets, trimmed even rects, team masks, .lo.png, and credible strides', () => {
    const uManifest = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/units.pilot.json'), 'utf8'));
    const cManifest = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/credits.pilot.json'), 'utf8'));

    expect(uManifest.v).toBe(1);
    expect(uManifest.units['romans/legionary']).toBe('pilot-romans-legionary-3d');
    expect(uManifest.units['romans/triarius']).toBe('pilot-romans-triarius-3d');

    for (const [id, c] of Object.entries<{ title: string; authors: string[]; licenses: string[]; urls: string[] }>(cManifest.items)) {
      expect(c.title, id).toBeTruthy();
      expect(c.authors.length, id).toBeGreaterThan(0);
      for (const l of c.licenses) expect(ALLOWED, `${id}:${l}`).toContain(l);
      expect(c.urls.length, id).toBeGreaterThan(0);
    }

    for (const id of ['pilot-romans-legionary-3d', 'pilot-romans-triarius-3d']) {
      const s = uManifest.sheets[id];
      expect(s, id).toBeDefined();
      expect(s.o).toBe('oga8');
      expect(s.scale).toBe(0.4);
      expect(Object.keys(OUTPUT_LICENSES)).toContain(s.license);
      expect(sheetLicense(s.credits.map((c: string) => cManifest.items[c].licenses))).toBe(s.license);

      const [w, h] = readPngDimensions(path.join(PILOT, s.file));
      expect(Math.max(w, h), `${id} GPU texture bound`).toBeLessThanOrEqual(5120);
      expect(s.lo, `${id} .lo.png`).toBeDefined();
      const [lw, lh] = readPngDimensions(path.join(PILOT, s.lo));
      expect(lw, `${id} lo width`).toBe(Math.floor(w / 2));
      expect(lh, `${id} lo height`).toBe(Math.floor(h / 2));

      for (const animName of ['idle', 'walk', 'run', 'attack', 'die']) {
        const a = s.anims[animName];
        expect(a, `${id}.${animName}`).toBeDefined();
        expect(a.d).toBe(8);
        expect(a.r.length).toBe(a.n * a.d * 6);
        expect(a.m.length).toBe(a.n * a.d * 6);
        for (let k = 0; k < a.r.length; k += 6) {
          const [rx, ry, rw, rh, dx, dy] = a.r.slice(k, k + 6);
          if (!rw) continue;
          expect(rx + rw <= w && ry + rh <= s.maskY, `${id}.${animName} inside atlas`).toBe(true);
          expect(dx + rw <= a.w && dy + rh <= a.h, `${id}.${animName} inside cell`).toBe(true);
          expect(rx % 2 === 0 && ry % 2 === 0, `${id}.${animName} even pos`).toBe(true);
        }
        const nonEmptyMasks = a.m.filter((_: number, idx: number) => idx % 6 === 2 && a.m[idx] > 0).length;
        expect(nonEmptyMasks, `${id}.${animName} team mask count`).toBeGreaterThan(0);
      }

      expect(s.anims.attack.hit).toBe(4);
      expect(s.anims.walk.st).toBeGreaterThanOrEqual(0.4);
      expect(s.anims.walk.st).toBeLessThanOrEqual(1.05);
      expect(s.anims.run.st).toBeGreaterThanOrEqual(0.6);
      expect(s.anims.run.st).toBeLessThanOrEqual(1.8);
      expect(s.anims.run.st).toBeGreaterThan(s.anims.walk.st);
    }
  });

  it('publishes the approved Roman resources with their renderer metadata and credits', () => {
    const read = (root: string, file: string) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    const buildings = read(OFFICIAL_ART, 'buildings.json');
    const units = read(OFFICIAL_ART, 'units.json');
    const credits = read(OFFICIAL_ART, 'credits.json');
    const pilotBuildings = read(PILOT, 'manifest/buildings.pilot.json');
    const pilotUnits = read(PILOT, 'manifest/units.pilot.json');
    const pilotCredits = read(PILOT, 'manifest/credits.pilot.json');

    expect(buildings.map['romans@1/town_center']).toEqual(['city-romans-town_center']);
    for (const [key, ids] of Object.entries(pilotBuildings.map)) expect(buildings.map[key], key).toEqual(ids);
    for (const [key, id] of Object.entries(pilotUnits.units)) expect(units.units[key], key).toBe(id);
    expect(credits.items['ce:roman-pilot']).toEqual(pilotCredits.items['ce:roman-pilot']);
    expect(credits.packs['ce-roman-pilot']).toEqual(pilotCredits.packs['ce-roman-pilot']);
    expect(buildings.credits.filter((id: string) => id === 'ce:roman-pilot')).toHaveLength(1);

    const publishedFile = (file: string) => {
      const relative = file.replace(/^exports\//, '');
      const source = fs.readFileSync(path.join(PILOT, file));
      expect(fs.readFileSync(path.join(OFFICIAL_ART, relative)).equals(source), relative).toBe(true);
      return relative;
    };
    for (const [id, sp] of Object.entries<{ file: string; mask: string }>(pilotBuildings.sprites)) {
      expect(buildings.sprites[id], id).toEqual({ ...sp, file: publishedFile(sp.file), mask: publishedFile(sp.mask) });
    }
    for (const [id, sheet] of Object.entries<{ file: string; lo: string }>(pilotUnits.sheets)) {
      expect(units.sheets[id], id).toEqual({ ...sheet, file: publishedFile(sheet.file), lo: publishedFile(sheet.lo) });
    }
  });
});
