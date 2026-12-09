import manifest from '../../art-pilots/world-environment-v2/manifest/terrain-v2.json';
import type { ResolvedQuality } from './graphics.ts';

const assetRoot = '../../art-pilots/world-environment-v2/';
const urls = import.meta.glob<string>(
  [
    '../../art-pilots/world-environment-v2/materials/*.png',
    '../../art-pilots/world-environment-v2/water/*_0*.png',
    '../../art-pilots/world-environment-v2/atlases/{elevations,vegetation}*.png',
  ],
  { eager: true, query: '?url', import: 'default' },
);

export type TerrainBiome = keyof typeof manifest.biomes;
const biomes: readonly TerrainBiome[] = ['mountain', 'temperate', 'steppe'];

/** Choose one visual palette from the same immutable map data on every seat and reconnect. */
export function terrainBiome(tiles: Uint8Array, levels: Uint8Array): TerrainBiome {
  let hash = 2166136261;
  for (let i = 0; i < tiles.length; i++) {
    hash = Math.imul(hash ^ (tiles[i] | (levels[i] << 4)), 16777619);
  }
  return biomes[(hash >>> 0) % biomes.length];
}

export interface TerrainSwatch {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface TerrainMaterials {
  primary: readonly TerrainSwatch[];
  forest: TerrainSwatch;
  slope: TerrainSwatch;
  shore: TerrainSwatch;
  path: TerrainSwatch;
  water: TerrainSwatch;
}

type SpriteId = keyof typeof manifest.sprites;
const peaks: Record<TerrainBiome, readonly SpriteId[]> = {
  mountain: ['peak_alpine_0', 'peak_alpine_1', 'peak_alpine_2'],
  temperate: ['peak_temperate_0'],
  steppe: ['peak_steppe_0'],
};
const trees: Record<TerrainBiome, readonly SpriteId[]> = {
  mountain: ['alpine_fir_tall_0', 'alpine_fir_tall_1', 'alpine_fir_med_0', 'alpine_pine_stunted_0'],
  temperate: ['oak_tall_0', 'oak_tall_1', 'beech_med_0', 'birch_tall_0', 'spruce_tall_0'],
  steppe: ['steppe_elm_0', 'steppe_elm_1'],
};
const shores: Record<TerrainBiome, keyof typeof manifest.materials> = {
  mountain: 'alpine_frost_scree',
  temperate: 'mud_bank',
  steppe: 'steppe_scree',
};

function loadImage(path: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = urls[assetRoot + path];
  return img.decode().then(() => img);
}

async function loadSwatch(path: string): Promise<TerrainSwatch> {
  const img = await loadImage(path);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export class WorldEnvironment {
  constructor(
    readonly materials: TerrainMaterials,
    private readonly biome: TerrainBiome,
    private readonly elevations: HTMLImageElement,
    private readonly vegetation: HTMLImageElement,
    private readonly atlasScale: number,
  ) {}

  drawPeak(ctx: CanvasRenderingContext2D, x: number, y: number, variant: number): void {
    const choices = peaks[this.biome];
    const sprite = manifest.sprites[choices[Math.floor(variant * choices.length)]];
    // Each match mountain draw corresponds to one logical, blocked tile.
    this.drawSprite(ctx, this.elevations, sprite, x, y, 0.5 / sprite.tiles);
  }

  drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, variant: number, amount: number): void {
    const choices = trees[this.biome];
    const sprite = manifest.sprites[choices[Math.floor(variant * choices.length)]];
    const scale = amount >= 55 ? 0.5 : amount >= 25 ? 0.42 : 0.34;
    this.drawSprite(ctx, this.vegetation, sprite, x, y, scale);
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    image: HTMLImageElement,
    sprite: typeof manifest.sprites[SpriteId],
    x: number,
    y: number,
    scale: number,
  ): void {
    const a = this.atlasScale;
    ctx.drawImage(image, sprite.x * a, sprite.y * a, sprite.w * a, sprite.h * a,
      x - sprite.ax * scale, y - sprite.ay * scale, sprite.w * scale, sprite.h * scale);
  }
}

const packages = new Map<string, Promise<WorldEnvironment | null>>();

export function loadWorldEnvironment(biome: TerrainBiome, quality: ResolvedQuality): Promise<WorldEnvironment | null> {
  const key = `${biome}/${quality}`;
  const cached = packages.get(key);
  if (cached) return cached;

  const definition = manifest.biomes[biome];
  const [ground, variant, forest] = definition.primaryGround as (keyof typeof manifest.materials)[];
  const slope = definition.slopeMaterial as keyof typeof manifest.materials;
  const path = definition.pathMaterial as keyof typeof manifest.materials;
  const water = manifest.waterAnims[definition.waterKind as keyof typeof manifest.waterAnims];
  const materialFile = quality === 'low' ? 'lo' : 'file';
  const atlasFile = quality === 'high' ? 'file' : 'lo';
  const material = (id: keyof typeof manifest.materials) => loadSwatch(manifest.materials[id][materialFile]);
  const loading = Promise.all([
    material(ground), material(variant), material(forest), material(slope), material(shores[biome]), material(path),
    loadSwatch((quality === 'low' ? water.loFrames : water.frames)[0]),
    loadImage(manifest.atlases.elevations[atlasFile]), loadImage(manifest.atlases.vegetation[atlasFile]),
  ]).then(([a, b, forest, slope, shore, path, water, elevations, vegetation]) => new WorldEnvironment(
    { primary: [a, b], forest, slope, shore, path, water }, biome, elevations, vegetation,
    atlasFile === 'lo' ? 0.5 : 1,
  )).catch(() => {
    packages.delete(key);
    return null;
  });
  packages.set(key, loading);
  return loading;
}
