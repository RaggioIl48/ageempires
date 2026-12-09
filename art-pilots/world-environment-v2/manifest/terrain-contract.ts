/**
 * Graphic & Visual-Topographic Integration Contract for World Environment 2.0.
 *
 * Purely descriptive / visual interface:
 *   - Does NOT modify logical HeightField, tile walkability, combat, or mapgen.
 *   - Ready for future consumption by client/src/terrainRender.ts & Opus Tactical Warfare 2.0.
 */

export type BiomeId = 'mountain' | 'temperate' | 'steppe';

export type MaterialId =
  | 'alpine_grass_a'
  | 'alpine_grass_b'
  | 'slate_rock'
  | 'mountain_path'
  | 'valley_soil'
  | 'alpine_frost_scree'
  | 'meadow_grass_a'
  | 'meadow_grass_b'
  | 'forest_floor_a'
  | 'forest_floor_b'
  | 'dirt_path'
  | 'mud_bank'
  | 'steppe_grass_a'
  | 'steppe_grass_b'
  | 'dry_earth'
  | 'worn_track'
  | 'steppe_scree';

export type AssetCategory =
  | 'material'
  | 'decal'
  | 'elevation'
  | 'peak'
  | 'boulder'
  | 'vegetation'
  | 'water'
  | 'bank'
  | 'road'
  | 'bridge'
  | 'skirt';

export type AnchorMode = 'ground_center' | 'tile_corner' | 'span_center';

export interface TerrainTileNeighbors {
  n: number;
  s: number;
  e: number;
  w: number;
  ne: number;
  nw: number;
  se: number;
  sw: number;
}

/** Input parameters supplied by the client terrain baker for material selection & blending. */
export interface TerrainRenderContract {
  biome: BiomeId;
  tileX: number;
  tileY: number;
  /** Logical tile kind (0 = grass, 1 = water, 2 = mountain). */
  tileKind: 0 | 1 | 2;
  /** Continuous interpolated height in levels [0..3]. */
  height: number;
  /** Magnitude of height gradient at sample point. */
  slope: number;
  /** Normalized 2D gradient vector pointing uphill. */
  slopeDirX: number;
  slopeDirY: number;
  neighbors: TerrainTileNeighbors;
  /** 0..1 road overlay intensity. */
  roadMask: number;
  /** Distance in tiles to nearest water tile. */
  waterDist: number;
  /** 0..1 proximity weight from tree resource nodes. */
  forestHint: number;
  /** 0..1 proximity weight from stone/metal nodes. */
  rockyHint: number;
}

export interface MaterialDef {
  id: MaterialId;
  biome: BiomeId | 'shared';
  role: 'primary' | 'variant' | 'slope' | 'forest' | 'path' | 'shore';
  file: string;
  lo: string;
  w: number;
  h: number;
  seamless: boolean;
}

export interface WaterAnimDef {
  id: 'water_calm' | 'water_stream';
  fps: number;
  frames: string[];
  loFrames: string[];
  w: number;
  h: number;
}

export interface AtlasDef {
  id: string;
  file: string;
  lo: string;
  w: number;
  h: number;
}

export interface SpriteRectDef {
  id: string;
  atlas: string;
  biome: BiomeId | 'shared';
  category: AssetCategory;
  /** Atlas pixel rectangle (full res; divide by 2 for .lo.png). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Anchor point inside sprite rect matching worldToPx(u, v) at px_scale = 2.0. */
  ax: number;
  ay: number;
  /** Footprint width in tile units at 2x reference scale (1x = tiles / 2 or scale = 0.5). */
  tiles: number;
  /** Logical elevation span in HeightField levels (0 for flat, 1 or 2 for cliffs/ramps). */
  elevLevels: number;
  anchorMode: AnchorMode;
  shadowOffsetPx?: [number, number];
  sourceBlend: string;
}

export interface LodTierBudget {
  quality: 'low' | 'medium' | 'high';
  useLoAtlases: boolean;
  useLoMaterials: boolean;
  animateWater: boolean;
  enableGroundDecals: boolean;
  enableBuildingSkirts: boolean;
  maxDrawScale: number;
}

export interface WorldEnvManifestV2 {
  v: 2;
  projection: {
    tileW: 64;
    tileH: 32;
    elevPx: 22;
    heightPx: number;
    elevZ: number;
    sunDirection: [number, number, number];
  };
  biomes: Record<
    BiomeId,
    {
      label: string;
      primaryGround: MaterialId[];
      slopeMaterial: MaterialId;
      pathMaterial: MaterialId;
      waterKind: 'water_calm' | 'water_stream';
      ambientTint: string;
    }
  >;
  materials: Record<string, MaterialDef>;
  waterAnims: Record<string, WaterAnimDef>;
  atlases: Record<string, AtlasDef>;
  sprites: Record<string, SpriteRectDef>;
  lodPolicy: LodTierBudget[];
  stats: {
    totalPackedBytes: number;
    totalMaterialsBytes: number;
    totalAtlasesBytes: number;
    totalLoBytes: number;
    decodedFullVramBytes: number;
    decodedLoVramBytes: number;
  };
}

/**
 * Purely descriptive visual-topographic metadata exported for Tactical Warfare 2.0 (Opus).
 * Explicitly excludes any combat, morale, speed, or damage modifiers.
 */
export interface TacticalTerrainVisualMeta {
  biome: BiomeId;
  elevationTier: 0 | 1 | 2 | 3;
  slopeClass: 'flat' | 'gentle' | 'steep_ramp' | 'cliff_wall';
  surfaceMaterial: MaterialId;
  visualCover: 'none' | 'light_scrub' | 'dense_canopy' | 'rock_outcrop';
  passageTag: 'open_ground' | 'narrow_pass' | 'ford_or_bridge' | 'blocked_peak';
  isBridgeCrossing: boolean;
  hasHighGroundLip: boolean;
}
