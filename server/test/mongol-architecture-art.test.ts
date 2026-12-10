// Validation of the Mongol steppe architecture (art-pilots/mongol-architecture): reproducible sources,
// sprite contract (2x sprites, footprint anchors, neutral team masks) and its narrow activation in the
// published client/public/art catalog. Art only: building statistics are not covered here.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDING_DEFS, type BuildingType } from '../../shared/data.ts';
// @ts-expect-error art tooling in plain JS (no types)
import { resolveBuilding } from '../../tools/art/contact.mjs';
// @ts-expect-error art tooling in plain JS (no types)
import { Img } from '../../tools/art/img.mjs';
// @ts-expect-error art tooling in plain JS (no types)
import { ALLOWED } from '../../tools/art/licenses.mjs';
// @ts-expect-error art tooling in plain JS (no types)
import { ERA_TIER, KEYS, TIERS, buildMap, spriteId } from '../../tools/art/mongol-architecture/pack.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PILOT = path.join(ROOT, 'art-pilots/mongol-architecture');
const TOOLS = path.join(ROOT, 'tools/art/mongol-architecture');
const ART = path.join(ROOT, 'client/public/art');
const pilot = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/buildings.pilot.json'), 'utf8'));
const published = JSON.parse(fs.readFileSync(path.join(ART, 'buildings.json'), 'utf8'));
const credits = JSON.parse(fs.readFileSync(path.join(ART, 'credits.json'), 'utf8'));

type Sprite = { file: string; w: number; h: number; tiles: number; ax: number; ay: number; mask: string };
const ids = (): string[] => (KEYS as string[]).flatMap((k) => (TIERS as string[]).map((t) => spriteId(k, t)));
const sizeOf = (key: string): number => BUILDING_DEFS[key as BuildingType].size;

describe('Mongol steppe architecture', () => {
  it('keeps editable Blender sources, reproducible scripts, docs and the before/after comparison', () => {
    const required = [
      path.join(TOOLS, 'build.py'), path.join(TOOLS, 'pack.mjs'), path.join(TOOLS, 'install.mjs'), path.join(TOOLS, 'compare.mjs'),
      path.join(PILOT, 'README.md'), path.join(PILOT, 'LICENSE.md'),
      path.join(PILOT, 'comparisons/comparison.html'),
      path.join(PILOT, 'comparisons/compare-buildings-1x.png'),
      path.join(PILOT, 'comparisons/compare-teams-1x.png'),
      ...(KEYS as string[]).flatMap((k) => (TIERS as string[]).map((t) => path.join(PILOT, `source/mongols-${k}-${t}.blend`))),
    ];
    for (const file of required) expect(fs.existsSync(file) && fs.statSync(file).size > 0, file).toBe(true);
  });

  it('covers every Mongol civic and military building, camp and imperial', () => {
    for (const key of KEYS as string[]) expect(BUILDING_DEFS[key as BuildingType], key).toBeDefined();
    expect(Object.keys(pilot.sprites).sort()).toEqual(ids().sort());
  });

  it('exports 2x sprites with footprint anchors and neutral team masks inside the picture', () => {
    for (const id of ids()) {
      const sp: Sprite = pilot.sprites[id];
      const key = (KEYS as string[]).find((k) => id === spriteId(k, 'camp') || id === spriteId(k, 'imperial'))!;
      expect(sp.tiles, `${id} tiles`).toBe(2 * sizeOf(key));
      const img = Img.read(path.join(PILOT, sp.file));
      const mask = Img.read(path.join(PILOT, sp.mask));
      expect([img.w, img.h], `${id} size`).toEqual([sp.w, sp.h]);
      expect([mask.w, mask.h], `${id} mask size`).toEqual([sp.w, sp.h]);
      expect(sp.w % 2 + sp.h % 2, `${id} even size`).toBe(0);
      // The anchor is the footprint's ground centre, so most of the footprint's front half
      // (tiles * 16 px tall on the 2x grid) lies below it; the round camp ground stops short of the corner.
      expect(sp.ax > 0 && sp.ax < sp.w && sp.ay > 0 && sp.ay < sp.h, `${id} anchor inside`).toBe(true);
      expect(sp.h - sp.ay, `${id} room for the front half of the footprint`).toBeGreaterThanOrEqual(sp.tiles * 16 * 0.6);
      let team = 0, opaque = 0, outside = 0, chroma = 0;
      for (let i = 0; i < img.data.length; i += 4) {
        if (img.data[i + 3] > 20) opaque++;
        if (mask.data[i + 3] <= 20) continue;
        team++;
        if (img.data[i + 3] === 0) outside++;
        chroma = Math.max(chroma, Math.max(mask.data[i], mask.data[i + 1], mask.data[i + 2]) - Math.min(mask.data[i], mask.data[i + 1], mask.data[i + 2]));
      }
      expect(opaque / (sp.w * sp.h), `${id} not empty`).toBeGreaterThan(0.2);
      expect(team / opaque, `${id} team colour visible`).toBeGreaterThan(0.015);
      expect(team / opaque, `${id} team colour does not swamp the building`).toBeLessThan(0.2);
      expect(outside, `${id} team mask outside the picture`).toBe(0);
      expect(chroma, `${id} mask is grayscale`).toBeLessThanOrEqual(2);
    }
  });

  it('is published byte for byte and shown in every era, camps first and the imperial ordu later', () => {
    for (const id of ids()) {
      const sp: Sprite = published.sprites[id];
      expect(sp, id).toBeDefined();
      const a = fs.readFileSync(path.join(ART, sp.file));
      const b = fs.readFileSync(path.join(PILOT, pilot.sprites[id].file));
      expect(a.equals(b), `${id} published bytes`).toBe(true);
      expect(fs.readFileSync(path.join(ART, sp.mask)).equals(fs.readFileSync(path.join(PILOT, pilot.sprites[id].mask))), `${id} mask`).toBe(true);
    }
    for (const key of KEYS as string[])
      for (const era of [1, 2, 3, 4])
        expect(resolveBuilding(published, 'mongols', key, era), `${key} era ${era}`).toBe(spriteId(key, ERA_TIER[era]));
    expect(pilot.map).toEqual(buildMap());
  });

  it('touches only Mongol map keys and credits a CC0 original work', () => {
    for (const key of Object.keys(pilot.map)) expect(key.startsWith('mongols'), key).toBe(true);
    for (const people of ['romans', 'gauls', 'germans', 'vikings', 'visigoths', 'ostrogoths'])
      for (const era of [1, 2, 3, 4]) expect(String(resolveBuilding(published, people, 'house', era)), `${people} ${era}`).not.toMatch(/^ger-mongols/);
    expect(published.credits).toContain('ce:mongol-architecture');
    const item = credits.items['ce:mongol-architecture'];
    expect(item?.authors?.length).toBeGreaterThan(0);
    for (const l of item.licenses) expect(ALLOWED).toContain(l);
  });

  it('stays light enough to download in a classroom', () => {
    const bytes = ids().reduce((n, id) => n + fs.statSync(path.join(PILOT, pilot.sprites[id].file)).size, 0);
    expect(bytes).toBeLessThan(3 * 1024 * 1024);
    for (const id of ids()) expect(Math.max(pilot.sprites[id].w, pilot.sprites[id].h), id).toBeLessThanOrEqual(1024);
  });
});
