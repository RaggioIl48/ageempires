// Chunked isometric terrain texture builder and cache.
// Purely visual: never modifies logical tiles, HeightField, or map generation rules.

import { MAX_LEVEL, TILE_MOUNTAIN, TILE_WATER } from '../../shared/data.ts';
import { QUALITY_CONFIGS, type QualityConfig } from './graphics.ts';
import { hash } from './sprites.ts';
import { loadWorldEnvironment, terrainBiome, type TerrainMaterials, type WorldEnvironment } from './worldEnvironment.ts';
import type { ClientState } from './state.ts';
import { ELEV_PX, TILE_H, TILE_W } from './view.ts';

/** Texels per tile side for default terrain texture (used by minimap transform). */
export const TEX = 8;
/** Default baked scale (baked px per world px). */
export const BAKE = 0.5;
/** Visual chunk dimension in baked pixels. */
export const TERRAIN_CHUNK_PX = 512;
export const BAKE_TOP = MAX_LEVEL * ELEV_PX + 8;

export interface TerrainChunkMeta {
  cx: number;
  cy: number;
  /** Baked pixel rectangle inside the full terrain space. */
  bx: number;
  by: number;
  bw: number;
  bh: number;
  /** World pixel rectangle for viewport culling & drawing. */
  wx0: number;
  wy0: number;
  wx1: number;
  wy1: number;
  dirty: boolean;
  canvas: HTMLCanvasElement | null;
}

export interface ChunkGridSpec {
  mapSize: number;
  bakeScale: number;
  originX: number;
  originY: number;
  bakedW: number;
  bakedH: number;
  cols: number;
  rows: number;
  chunkPx: number;
  chunks: TerrainChunkMeta[];
}

export function computeChunkGrid(mapSize: number, bakeScale: number, chunkPx = TERRAIN_CHUNK_PX): ChunkGridSpec {
  const originX = -(mapSize * TILE_W) / 2;
  const originY = -BAKE_TOP;
  const bakedW = Math.max(1, Math.ceil(mapSize * TILE_W * bakeScale));
  const bakedH = Math.max(1, Math.ceil((mapSize * TILE_H + BAKE_TOP + 8) * bakeScale));
  const cols = Math.max(1, Math.ceil(bakedW / chunkPx));
  const rows = Math.max(1, Math.ceil(bakedH / chunkPx));
  const chunks: TerrainChunkMeta[] = [];
  for (let cy = 0; cy < rows; cy++) {
    const by = cy * chunkPx;
    const bh = Math.min(chunkPx, bakedH - by);
    for (let cx = 0; cx < cols; cx++) {
      const bx = cx * chunkPx;
      const bw = Math.min(chunkPx, bakedW - bx);
      chunks.push({
        cx,
        cy,
        bx,
        by,
        bw,
        bh,
        wx0: originX + bx / bakeScale,
        wy0: originY + by / bakeScale,
        wx1: originX + (bx + bw) / bakeScale,
        wy1: originY + (by + bh) / bakeScale,
        dirty: true,
        canvas: null,
      });
    }
  }
  return { mapSize, bakeScale, originX, originY, bakedW, bakedH, cols, rows, chunkPx, chunks };
}

export function chunksInRect(chunks: readonly TerrainChunkMeta[], x0: number, y0: number, x1: number, y1: number): TerrainChunkMeta[] {
  const out: TerrainChunkMeta[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (c.wx1 >= x0 && c.wx0 <= x1 && c.wy1 >= y0 && c.wy0 <= y1) out.push(c);
  }
  return out;
}

export function markDirtyChunksForWorldRect(chunks: readonly TerrainChunkMeta[], wx0: number, wy0: number, wx1: number, wy1: number): number {
  let marked = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (c.wx1 >= wx0 && c.wx0 <= wx1 && c.wy1 >= wy0 && c.wy0 <= wy1) {
      c.dirty = true;
      marked++;
    }
  }
  return marked;
}

function smoothNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Builds flat per-texel terrain texture (used by minimap and chunk baker). */
export function buildTerrainTexture(
  state: ClientState, tex = TEX, details = true, materials?: TerrainMaterials,
): HTMLCanvasElement {
  const n = state.size;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n * tex;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(n * tex, n * tex);
  const d = img.data;
  const kindAt = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? -1 : state.tile(x, y));

  // Purely visual ground hints from initial resource deposits (forest floor & rocky scree).
  const forestHint = new Float32Array(n * n);
  const rockyHint = new Float32Array(n * n);
  for (const node of state.nodes.values()) {
    const rad = node.type === 'tree' ? 1 : 1;
    const target = node.type === 'tree' ? forestHint : node.type === 'stone' || node.type === 'metal' ? rockyHint : null;
    if (!target) continue;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const tx = node.tx + dx;
        const ty = node.ty + dy;
        if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
        const w = dx === 0 && dy === 0 ? 1 : 0.45;
        const idx = ty * n + tx;
        if (w > target[idx]) target[idx] = w;
      }
    }
  }

  for (let ty = 0; ty < n; ty++) {
    for (let tx = 0; tx < n; tx++) {
      const kind = state.tile(tx, ty);
      const waterN = kindAt(tx, ty - 1) === TILE_WATER;
      const waterS = kindAt(tx, ty + 1) === TILE_WATER;
      const waterW = kindAt(tx - 1, ty) === TILE_WATER;
      const waterE = kindAt(tx + 1, ty) === TILE_WATER;
      const waterNW = kindAt(tx - 1, ty - 1) === TILE_WATER;
      const waterNE = kindAt(tx + 1, ty - 1) === TILE_WATER;
      const waterSW = kindAt(tx - 1, ty + 1) === TILE_WATER;
      const waterSE = kindAt(tx + 1, ty + 1) === TILE_WATER;

      const landN = !waterN && kindAt(tx, ty - 1) >= 0;
      const landS = !waterS && kindAt(tx, ty + 1) >= 0;
      const landW = !waterW && kindAt(tx - 1, ty) >= 0;
      const landE = !waterE && kindAt(tx + 1, ty) >= 0;
      const landNW = kindAt(tx - 1, ty - 1) !== TILE_WATER && kindAt(tx - 1, ty - 1) >= 0;
      const landNE = kindAt(tx + 1, ty - 1) !== TILE_WATER && kindAt(tx + 1, ty - 1) >= 0;
      const landSW = kindAt(tx - 1, ty + 1) !== TILE_WATER && kindAt(tx - 1, ty + 1) >= 0;
      const landSE = kindAt(tx + 1, ty + 1) !== TILE_WATER && kindAt(tx + 1, ty + 1) >= 0;

      const fHint = forestHint[ty * n + tx];
      const rHint = rockyHint[ty * n + tx];
      // Cosmetic trails stay off obstacle tiles and end before a blocked edge.
      const roadTile = materials && kind !== TILE_WATER && kind !== TILE_MOUNTAIN &&
        landN && landS && landW && landE &&
        kindAt(tx - 1, ty) !== TILE_MOUNTAIN && kindAt(tx + 1, ty) !== TILE_MOUNTAIN &&
        kindAt(tx, ty - 1) !== TILE_MOUNTAIN && kindAt(tx, ty + 1) !== TILE_MOUNTAIN;

      for (let v = 0; v < tex; v++) {
        const fv = (v + 0.5) / tex;
        for (let u = 0; u < tex; u++) {
          const fu = (u + 0.5) / tex;
          const wx = tx + fu;
          const wy = ty + fv;
          const gx = tx * tex + u;
          const gy = ty * tex + v;
          const r = hash(gx, gy);
          const macro = smoothNoise(wx * 0.22, wy * 0.22);
          const micro = details ? smoothNoise(wx * 0.85, wy * 0.85) : 0.5;
          let rCol: number;
          let gCol: number;
          let bCol: number;
          let edge = 2;
          let elevation = 0;

          if (kind === TILE_WATER) {
            let shoreDist = 2;
            if (landN) shoreDist = Math.min(shoreDist, fv);
            if (landS) shoreDist = Math.min(shoreDist, 1 - fv);
            if (landW) shoreDist = Math.min(shoreDist, fu);
            if (landE) shoreDist = Math.min(shoreDist, 1 - fu);
            if (landNW) shoreDist = Math.min(shoreDist, Math.hypot(fu, fv));
            if (landNE) shoreDist = Math.min(shoreDist, Math.hypot(1 - fu, fv));
            if (landSW) shoreDist = Math.min(shoreDist, Math.hypot(fu, 1 - fv));
            if (landSE) shoreDist = Math.min(shoreDist, Math.hypot(1 - fu, 1 - fv));

            edge = shoreDist;
            if (shoreDist < 0.16) {
              // Soft shoreline foam & sunlit shallow sand shelf
              const foam = details && r > 0.68 ? 22 : 0;
              rCol = 98 + foam + macro * 14;
              gCol = 166 + foam + macro * 14;
              bCol = 192 + foam + macro * 10;
            } else if (shoreDist < 0.55) {
              const t = (shoreDist - 0.16) / 0.39;
              rCol = 76 * (1 - t) + 42 * t + macro * 10;
              gCol = 144 * (1 - t) + 104 * t + macro * 14;
              bCol = 182 * (1 - t) + 162 * t + macro * 10;
            } else {
              const ripple = details ? (micro - 0.5) * 14 : 0;
              rCol = 34 + macro * 12 + ripple * 0.5;
              gCol = 84 + macro * 18 + ripple * 0.8;
              bCol = 144 + macro * 18 + ripple;
              if (details && r > 0.978) {
                rCol += 44;
                gCol += 42;
                bCol += 32;
              }
            }
          } else if (kind === TILE_MOUNTAIN) {
            const vein = micro * 18;
            rCol = 104 + vein + r * 14;
            gCol = 97 + vein + r * 12;
            bCol = 88 + vein + r * 10;
          } else {
            let beachDist = 2;
            if (waterN) beachDist = Math.min(beachDist, fv);
            if (waterS) beachDist = Math.min(beachDist, 1 - fv);
            if (waterW) beachDist = Math.min(beachDist, fu);
            if (waterE) beachDist = Math.min(beachDist, 1 - fu);
            if (waterNW) beachDist = Math.min(beachDist, Math.hypot(fu, fv));
            if (waterNE) beachDist = Math.min(beachDist, Math.hypot(1 - fu, fv));
            if (waterSW) beachDist = Math.min(beachDist, Math.hypot(fu, 1 - fv));
            if (waterSE) beachDist = Math.min(beachDist, Math.hypot(1 - fu, 1 - fv));

            edge = beachDist;
            const z = state.height.at(wx, wy);
            elevation = z;
            // Rich historical meadow palette: lush olive-green valleys, warmer dry grass on hills
            let gr = 74 + macro * 28 + micro * 12 + r * 8 + z * 11;
            let gg = 124 + macro * 26 + micro * 14 + r * 10 + z * 5;
            let gb = 52 + macro * 14 + micro * 8 + r * 5 + z * 2;

            if (fHint > 0) {
              const ft = fHint * (0.45 + micro * 0.4);
              gr = gr * (1 - ft) + (68 + r * 10) * ft;
              gg = gg * (1 - ft) + (102 + r * 10) * ft;
              gb = gb * (1 - ft) + (44 + r * 6) * ft;
            }
            if (rHint > 0) {
              const rt = rHint * 0.38;
              gr = gr * (1 - rt) + (122 + r * 12) * rt;
              gg = gg * (1 - rt) + (116 + r * 10) * rt;
              gb = gb * (1 - rt) + (98 + r * 8) * rt;
            }

            if (beachDist < 0.58) {
              const wet = beachDist < 0.14 ? 0.84 : 1;
              const sandT = Math.max(0, Math.min(1, 1 - beachDist / 0.58));
              const sr = (196 + r * 12) * wet;
              const sg = (180 + r * 10) * wet;
              const sb = (126 + r * 10) * wet;
              rCol = gr * (1 - sandT) + sr * sandT;
              gCol = gg * (1 - sandT) + sg * sandT;
              bCol = gb * (1 - sandT) + sb * sandT;
            } else {
              rCol = gr;
              gCol = gg;
              bCol = gb;
            }
          }

          if (materials) {
            let swatch = materials.primary[macro >= 0.48 ? 1 : 0];
            let mix = 0.78;
            if (kind === TILE_WATER) {
              swatch = materials.water;
              mix *= Math.min(1, 0.42 + edge);
            } else if (kind === TILE_MOUNTAIN || rHint > 0.8 || elevation > 1.85) {
              swatch = materials.slope;
            } else if (edge < 0.42) {
              swatch = materials.shore;
              mix *= 1 - edge;
            } else if (fHint > 0.4) {
              swatch = materials.forest;
            }
            if (roadTile) {
              const trail = Math.min(
                Math.abs(wx - n * 0.52 - 3 * Math.sin(wy * 0.10)),
                Math.abs(wy - n * 0.48 - 3 * Math.sin(wx * 0.10)),
              );
              if (trail < 0.38) {
                swatch = materials.path;
                mix *= Math.min(1, (0.38 - trail) / 0.12);
              }
            }
            // Periodic sampling follows world coordinates across every chunk boundary.
            const sx = Math.floor(wx * swatch.width / 4) % swatch.width;
            const sy = Math.floor(wy * swatch.height / 4) % swatch.height;
            const sample = (sy * swatch.width + sx) * 4;
            rCol += (swatch.data[sample] - rCol) * mix;
            gCol += (swatch.data[sample + 1] - gCol) * mix;
            bCol += (swatch.data[sample + 2] - bCol) * mix;
          }

          const i = (gy * n * tex + gx) * 4;
          d[i] = Math.max(0, Math.min(255, rCol));
          d[i + 1] = Math.max(0, Math.min(255, gCol));
          d[i + 2] = Math.max(0, Math.min(255, bCol));
          d[i + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function bakeRangeIntoImageData(
  state: ClientState,
  src: Uint8ClampedArray,
  tex: number,
  bakeScale: number,
  targetData: Uint8ClampedArray,
  bxOffset: number,
  byOffset: number,
  bw: number,
  bh: number,
): void {
  const n = state.size;
  const T = n * tex;
  const h = state.height;
  const halfWorldW = (n * TILE_W) / 2;
  const hw = (TILE_W / 2 / tex) * bakeScale;
  const hh = (TILE_H / 2 / tex) * bakeScale;

  // Tight world-px rectangle of this chunk (expanded for texel splat + hill drop)
  const padPx = TILE_W / tex + 4;
  const wx0 = bxOffset / bakeScale - halfWorldW - padPx;
  const wx1 = (bxOffset + bw) / bakeScale - halfWorldW + padPx;
  const wy0 = byOffset / bakeScale - BAKE_TOP - padPx;
  const wy1 = (byOffset + bh) / bakeScale - BAKE_TOP + padPx;

  const sMin = Math.max(0, Math.floor((wy0 / (TILE_H / 2)) * tex - 2));
  const sMax = Math.min(2 * (T - 1), Math.ceil(((wy1 + MAX_LEVEL * ELEV_PX) / (TILE_H / 2)) * tex));
  const dMin = Math.floor((wx0 / (TILE_W / 2)) * tex - 1);
  const dMax = Math.ceil((wx1 / (TILE_W / 2)) * tex + 1);

  for (let s = sMin; s <= sMax; s++) {
    const gxMin = Math.max(0, s - T + 1, Math.ceil((s + dMin) / 2));
    const gxMax = Math.min(s, T - 1, Math.floor((s + dMax) / 2));
    for (let gx = gxMin; gx <= gxMax; gx++) {
      const gy = s - gx;
      const x = (gx + 0.5) / tex;
      const y = (gy + 0.5) / tex;
      const z = h.at(x, y);
      const cx = ((x - y) * (TILE_W / 2) + halfWorldW) * bakeScale - bxOffset;
      const cy = ((x + y) * (TILE_H / 2) - z * ELEV_PX + BAKE_TOP) * bakeScale - byOffset;

      const gxh = h.at(x + 0.5, y) - h.at(x - 0.5, y);
      const gyh = h.at(x, y + 0.5) - h.at(x, y - 0.5);
      const slope = Math.hypot(gxh, gyh);
      let shade = Math.min(1.36, Math.max(0.52, 1 + 0.72 * gxh - 0.48 * gyh)) * (1 + 0.045 * z);
      const lvl = Math.round(z);
      const gx2 = h.at(x + 1 / tex, y);
      const gy2 = h.at(x, y + 1 / tex);
      if (Math.round(gx2) !== lvl || Math.round(gy2) !== lvl) shade *= 0.78;
      const drop = Math.max(0, (z - h.at(x + 1 / tex, y + 1 / tex)) * ELEV_PX * bakeScale);

      const x0 = Math.max(0, Math.floor(cx - hw));
      const x1 = Math.min(bw - 1, Math.ceil(cx + hw));
      if (x1 < x0) continue;
      const y0 = Math.max(0, Math.floor(cy - hh));
      const y1 = Math.min(bh - 1, Math.ceil(cy + hh + drop));
      if (y1 < y0) continue;

      const si = (gy * T + gx) * 4;
      let r = src[si] * shade;
      let g = src[si + 1] * shade;
      let b = src[si + 2] * shade;
      // Steep slope rocky strata tint for clear elevation/ramp reading
      if (slope > 0.36 && z > 0.08) {
        const rockMix = Math.min(0.42, (slope - 0.36) * 0.7);
        r = r * (1 - rockMix) + 124 * shade * rockMix;
        g = g * (1 - rockMix) + 114 * shade * rockMix;
        b = b * (1 - rockMix) + 92 * shade * rockMix;
      }
      r = Math.min(255, r);
      g = Math.min(255, g);
      b = Math.min(255, b);

      for (let py = y0; py <= y1; py++) {
        const row = py * bw;
        for (let px = x0; px <= x1; px++) {
          const i = (row + px) * 4;
          targetData[i] = r;
          targetData[i + 1] = g;
          targetData[i + 2] = b;
          targetData[i + 3] = 255;
        }
      }
    }
  }
}

/** Legacy full-canvas bake helper kept for compatibility. */
export function bakeTerrain(state: ClientState, flat: HTMLCanvasElement, bakeScale = BAKE): HTMLCanvasElement {
  const n = state.size;
  const tex = Math.max(1, Math.round(flat.width / Math.max(1, n)));
  const src = flat.getContext('2d')!.getImageData(0, 0, n * tex, n * tex).data;
  const W = Math.ceil(n * TILE_W * bakeScale);
  const H = Math.ceil((n * TILE_H + BAKE_TOP + 8) * bakeScale);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  bakeRangeIntoImageData(state, src, tex, bakeScale, img.data, 0, 0, W, H);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Chunked terrain cache: pre-bakes visual chunks and draws only those visible to the camera. */
export class TerrainCache {
  flat: HTMLCanvasElement | null = null;
  private flatData: Uint8ClampedArray | null = null;
  private state: ClientState | null = null;
  private grid: ChunkGridSpec | null = null;
  private tex = TEX;
  environment: WorldEnvironment | null = null;
  lastBakeMs = 0;
  lastDrawnChunks = 0;
  totalChunks = 0;

  build(state: ClientState, config: QualityConfig = QUALITY_CONFIGS.medium): void {
    this.bake(state, config, null);
    const pendingGrid = this.grid;
    const biome = terrainBiome(state.tiles, state.height.levels);
    void loadWorldEnvironment(biome, config.level).then((environment) => {
      // A different map, graphics preset or disposal supersedes this request.
      if (environment && this.grid === pendingGrid) this.bake(state, config, environment);
    });
  }

  private bake(state: ClientState, config: QualityConfig, environment: WorldEnvironment | null): void {
    this.dispose();
    const t0 = performance.now();
    this.state = state;
    this.environment = environment;
    this.tex = config.terrainTex;
    this.flat = buildTerrainTexture(state, this.tex, config.terrainDetails, environment?.materials);
    const flatCtx = this.flat.getContext('2d')!;
    this.flatData = flatCtx.getImageData(0, 0, this.flat.width, this.flat.height).data;
    this.grid = computeChunkGrid(state.size, config.terrainBakeScale, TERRAIN_CHUNK_PX);
    this.totalChunks = this.grid.chunks.length;
    for (let i = 0; i < this.grid.chunks.length; i++) {
      this.bakeChunk(this.grid.chunks[i]);
    }
    this.lastBakeMs = performance.now() - t0;
  }

  private bakeChunk(c: TerrainChunkMeta): void {
    if (!this.state || !this.flatData || !this.grid) return;
    if (!c.canvas) {
      c.canvas = document.createElement('canvas');
      c.canvas.width = c.bw;
      c.canvas.height = c.bh;
    }
    const ctx = c.canvas.getContext('2d')!;
    const img = ctx.createImageData(c.bw, c.bh);
    bakeRangeIntoImageData(this.state, this.flatData, this.tex, this.grid.bakeScale, img.data, c.bx, c.by, c.bw, c.bh);
    ctx.putImageData(img, 0, 0);
    c.dirty = false;
  }

  /** Marks only chunks overlapping the world-px rectangle dirty (re-baked lazily on next draw). */
  invalidateRegion(wx0: number, wy0: number, wx1: number, wy1: number): number {
    if (!this.grid) return 0;
    return markDirtyChunksForWorldRect(this.grid.chunks, wx0, wy0, wx1, wy1);
  }

  /** Marks chunks covering tile (tx, ty) dirty. */
  invalidateTile(tx: number, ty: number): number {
    const px = (tx - ty) * (TILE_W / 2);
    const py = (tx + ty) * (TILE_H / 2) - BAKE_TOP;
    return this.invalidateRegion(px - TILE_W, py - TILE_H, px + TILE_W, py + TILE_H + BAKE_TOP);
  }

  draw(ctx: CanvasRenderingContext2D, vis: { x0: number; y0: number; x1: number; y1: number }, smooth: boolean): void {
    if (!this.grid) return;
    const scale = this.grid.bakeScale;
    const { cols, rows, chunks } = this.grid;
    let drawn = 0;
    ctx.save();
    ctx.imageSmoothingEnabled = smooth;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (c.wx1 < vis.x0 || c.wx0 > vis.x1 || c.wy1 < vis.y0 || c.wy0 > vis.y1) continue;
      if (c.dirty || !c.canvas) this.bakeChunk(c);
      if (c.canvas) {
        // Overlap interior chunk edges by 1.5px to prevent Skia fractional-zoom seam bleeding
        const w = c.bw / scale + (c.cx + 1 < cols ? 1.5 : 0);
        const h = c.bh / scale + (c.cy + 1 < rows ? 1.5 : 0);
        ctx.drawImage(c.canvas, c.wx0, c.wy0, w, h);
        drawn++;
      }
    }
    ctx.restore();
    this.lastDrawnChunks = drawn;
  }

  dispose(): void {
    if (this.grid) {
      for (const c of this.grid.chunks) {
        if (c.canvas) {
          c.canvas.width = 0;
          c.canvas.height = 0;
          c.canvas = null;
        }
      }
      this.grid = null;
    }
    if (this.flat) {
      this.flat.width = 0;
      this.flat.height = 0;
      this.flat = null;
    }
    this.flatData = null;
    this.state = null;
    this.environment = null;
    this.lastDrawnChunks = 0;
    this.totalChunks = 0;
  }
}
