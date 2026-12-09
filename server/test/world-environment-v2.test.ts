// Validation suite for World Environment 2.0 pilot assets, manifests, atlases, and licenses.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error JS art pipeline module
import { ALLOWED, OUTPUT_LICENSES, sheetLicense } from '../../tools/art/licenses.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PILOT = path.join(ROOT, 'art-pilots/world-environment-v2');
const MANIFEST_PATH = path.join(PILOT, 'manifest/terrain-v2.json');
const CREDITS_PATH = path.join(PILOT, 'manifest/credits.json');

function pngSize(absPath: string): [number, number] {
  const b = fs.readFileSync(absPath);
  expect(b.subarray(1, 4).toString('ascii'), absPath).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('World Environment 2.0 assets & manifest', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const credits = JSON.parse(fs.readFileSync(CREDITS_PATH, 'utf8'));

  it('uses exact projection parity with client/src/view.ts and shared/terrain.ts', () => {
    expect(manifest.v).toBe(2);
    expect(manifest.projection.tileW).toBe(64);
    expect(manifest.projection.tileH).toBe(32);
    expect(manifest.projection.elevPx).toBe(22);
    expect(manifest.projection.elevZ).toBeCloseTo(22 / (32 * Math.SQRT2 * Math.cos(Math.PI / 6)), 4);
  });

  it('covers all three reference biomes with ground, slope, path, water, elevations and vegetation', () => {
    const sprites = Object.values<{ biome: string; category: string }>(manifest.sprites);
    for (const biome of ['mountain', 'temperate', 'steppe'] as const) {
      expect(manifest.biomes[biome]).toBeDefined();
      const mats = Object.values<{ biome: string }>(manifest.materials).filter((m) => m.biome === biome);
      expect(mats.length, `${biome} materials`).toBeGreaterThanOrEqual(5);
      expect(sprites.filter((s) => s.biome === biome && s.category === 'vegetation').length, `${biome} veg`).toBeGreaterThanOrEqual(6);
      expect(sprites.filter((s) => s.biome === biome && s.category === 'boulder').length, `${biome} boulders`).toBeGreaterThanOrEqual(2);
      expect(sprites.filter((s) => s.biome === biome && s.category === 'elevation').length, `${biome} cliffs`).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps every material and animated water frame on disk with half-res .lo.png copies', () => {
    for (const [id, m] of Object.entries<{ file: string; lo: string; w: number; h: number }>(manifest.materials)) {
      const fullPath = path.join(PILOT, m.file);
      const loPath = path.join(PILOT, m.lo);
      expect(fs.existsSync(fullPath), fullPath).toBe(true);
      expect(fs.existsSync(loPath), loPath).toBe(true);
      const [w, h] = pngSize(fullPath);
      const [lw, lh] = pngSize(loPath);
      expect([w, h], id).toEqual([m.w, m.h]);
      expect([lw, lh], `${id}.lo`).toEqual([Math.floor(w / 2), Math.floor(h / 2)]);
    }

    for (const [id, wa] of Object.entries<{ frames: string[]; loFrames: string[]; w: number; h: number }>(manifest.waterAnims)) {
      expect(wa.frames.length, id).toBe(3);
      expect(wa.loFrames.length, id).toBe(3);
      for (let i = 0; i < wa.frames.length; i++) {
        expect(fs.existsSync(path.join(PILOT, wa.frames[i]))).toBe(true);
        expect(fs.existsSync(path.join(PILOT, wa.loFrames[i]))).toBe(true);
      }
    }
  });

  it('keeps every packed atlas <= 2048px with valid .lo.png and bounded sprite rects', () => {
    for (const [id, a] of Object.entries<{ file: string; lo: string; w: number; h: number }>(manifest.atlases)) {
      const fullPath = path.join(PILOT, a.file);
      const loPath = path.join(PILOT, a.lo);
      expect(fs.existsSync(fullPath), fullPath).toBe(true);
      expect(fs.existsSync(loPath), loPath).toBe(true);
      const [w, h] = pngSize(fullPath);
      const [lw, lh] = pngSize(loPath);
      expect(Math.max(w, h), id).toBeLessThanOrEqual(2048);
      expect([w, h], id).toEqual([a.w, a.h]);
      expect([lw, lh], `${id}.lo`).toEqual([Math.floor(w / 2), Math.floor(h / 2)]);
    }

    for (const [id, sp] of Object.entries<{ atlas: string; x: number; y: number; w: number; h: number; ax: number; ay: number; sourceBlend: string }>(manifest.sprites)) {
      const atlas = manifest.atlases[sp.atlas];
      expect(atlas, id).toBeDefined();
      expect(sp.x, id).toBeGreaterThanOrEqual(0);
      expect(sp.y, id).toBeGreaterThanOrEqual(0);
      expect(sp.x + sp.w, id).toBeLessThanOrEqual(atlas.w);
      expect(sp.y + sp.h, id).toBeLessThanOrEqual(atlas.h);
      expect(Number.isFinite(sp.ax) && Number.isFinite(sp.ay), id).toBe(true);
      expect(fs.existsSync(path.join(PILOT, sp.sourceBlend)), `${id} blend`).toBe(true);
    }
  });

  it('stays well within disk and decoded GPU VRAM budgets', () => {
    expect(manifest.stats.totalPackedBytes).toBeLessThan(12 * 1024 * 1024);
    expect(manifest.stats.decodedFullVramBytes).toBeLessThan(40 * 1024 * 1024);
    expect(manifest.stats.decodedLoVramBytes).toBeLessThan(12 * 1024 * 1024);
  });

  it('passes open-license compatibility checks and includes all comparison captures', () => {
    for (const [id, c] of Object.entries<{ title: string; authors: string[]; licenses: string[]; urls: string[] }>(credits.items)) {
      expect(c.title, id).toBeTruthy();
      expect(c.authors.length, id).toBeGreaterThan(0);
      for (const l of c.licenses) expect(ALLOWED, `${id}: ${l}`).toContain(l);
      expect(c.urls.length, id).toBeGreaterThan(0);
    }
    expect(Object.keys(OUTPUT_LICENSES)).toContain(credits.generatedBundleLicense);
    expect(sheetLicense([credits.items['ce:world-env-v2'].licenses])).toBe(credits.generatedBundleLicense);

    const expectedCaptures = [
      'compare-mountain-before-after-1x.png',
      'compare-temperate-before-after-1x.png',
      'compare-steppe-before-after-1x.png',
      'scene-mountain-1x.png',
      'scene-mountain-closeup-2x.png',
      'scene-temperate-1x.png',
      'scene-temperate-closeup-2x.png',
      'scene-steppe-1x.png',
      'scene-steppe-closeup-2x.png',
      'catalog-assets-overview.png',
    ];
    for (const file of expectedCaptures) {
      const p = path.join(PILOT, 'comparisons', file);
      expect(fs.existsSync(p), file).toBe(true);
      expect(fs.statSync(p).size, file).toBeGreaterThan(10_000);
    }
  });
});
