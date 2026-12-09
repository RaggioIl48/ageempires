import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTerrainTexture } from '../../client/src/terrainRender.ts';
import type { ClientState } from '../../client/src/state.ts';
import { TILE_GRASS, TILE_MOUNTAIN, TILE_WATER } from '../../shared/data.ts';
import { HeightField } from '../../shared/terrain.ts';

afterEach(() => vi.unstubAllGlobals());

describe('live terrain texture', () => {
  it('projects the approved biome ground, rock, water and paths without changing logical terrain', () => {
    let pixels: Uint8ClampedArray = new Uint8ClampedArray();
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({
          createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: ({ data }: { data: Uint8ClampedArray }) => { pixels = data; },
        }),
      }),
    });
    const size = 20;
    const tex = 8;
    const tiles = new Uint8Array(size ** 2).fill(TILE_GRASS);
    tiles[size + 1] = TILE_WATER;
    tiles[3 * size + 3] = TILE_MOUNTAIN;
    const levels = new Uint8Array(size ** 2);
    levels[3 * size + 3] = 3;
    const state = {
      size, tiles, nodes: new Map(), height: new HeightField(size, levels),
      tile: (x: number, y: number) => tiles[y * size + x],
    } as unknown as ClientState;
    const swatch = (r: number, g: number, b: number) => ({
      width: 1, height: 1, data: new Uint8ClampedArray([r, g, b, 255]),
    });
    const ground = swatch(15, 195, 25);
    const materials = {
      primary: [ground, ground], forest: ground, slope: swatch(230, 20, 180),
      path: swatch(250, 20, 20), shore: swatch(210, 180, 90), water: swatch(10, 210, 250),
    };
    const before = tiles.slice();
    const beforeHeights = levels.slice();
    buildTerrainTexture(state, tex, true);
    const original = pixels;
    buildTerrainTexture(state, tex, true, materials);

    const sample = (x: number, y: number, data = pixels) => {
      const offset = ((y * tex + 4) * size * tex + x * tex + 4) * 4;
      return Array.from(data.subarray(offset, offset + 4));
    };
    expect(sample(5, 5)[1]).toBeGreaterThan(sample(5, 5, original)[1] + 15);
    expect(sample(3, 3)[0]).toBeGreaterThan(sample(3, 3, original)[0] + 40);
    expect(sample(1, 1)[2]).toBeGreaterThan(sample(1, 1, original)[2] + 20);
    expect(pixels.some((value, i) => i % 4 === 0 && value > 185 && pixels[i + 1] < 90
      && pixels[i + 2] < 75)).toBe(true);
    expect(tiles).toEqual(before);
    expect(levels).toEqual(beforeHeights);
  });
});
