// Chunked isometric terrain texture builder and cache.
// Purely visual: never modifies logical tiles, HeightField, or map generation rules.

import { MAX_LEVEL, TILE_MOUNTAIN, TILE_WATER } from '../../shared/data.ts';
import { QUALITY_CONFIGS, type QualityConfig } from './graphics.ts';
import { hash } from './sprites.ts';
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

/** Builds flat per-texel terrain texture (used by minimap and chunk baker). */
export function buildTerrainTexture(state: ClientState, tex = TEX): HTMLCanvasElement {
  const n = state.size;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n * tex;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(n * tex, n * tex);
  const d = img.data;
  const kindAt = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? -1 : state.tile(x, y));

  for (let ty = 0; ty < n; ty++) {
    for (let tx = 0; tx < n; tx++) {
      const kind = state.tile(tx, ty);
      const tileNoise = hash(tx >> 2, ty >> 2) * 0.5 + hash(tx, ty) * 0.5;
      const waterN = kindAt(tx, ty - 1) === TILE_WATER;
      const waterS = kindAt(tx, ty + 1) === TILE_WATER;
      const waterW = kindAt(tx - 1, ty) === TILE_WATER;
      const waterE = kindAt(tx + 1, ty) === TILE_WATER;
      const landN = !waterN && kindAt(tx, ty - 1) >= 0;
      const landS = !waterS && kindAt(tx, ty + 1) >= 0;
      const landW = !waterW && kindAt(tx - 1, ty) >= 0;
      const landE = !waterE && kindAt(tx + 1, ty) >= 0;

      for (let v = 0; v < tex; v++) {
        for (let u = 0; u < tex; u++) {
          const gx = tx * tex + u;
          const gy = ty * tex + v;
          const r = hash(gx, gy);
          let rCol: number;
          let gCol: number;
          let bCol: number;
          if (kind === TILE_WATER) {
            const edge = (landN && v < 2) || (landS && v >= tex - 2) || (landW && u < 2) || (landE && u >= tex - 2);
            if (edge) {
              rCol = 72; gCol = 140; bCol = 186;
            } else if (r > 0.97) {
              rCol = 110; gCol = 165; bCol = 210;
            } else {
              rCol = 44 + tileNoise * 10;
              gCol = 98 + tileNoise * 14;
              bCol = 160 + tileNoise * 12;
            }
          } else if (kind === TILE_MOUNTAIN) {
            rCol = 112 + r * 18;
            gCol = 104 + r * 14;
            bCol = 92 + r * 12;
          } else {
            const beach = (waterN && v < 2) || (waterS && v >= tex - 2) || (waterW && u < 2) || (waterE && u >= tex - 2);
            if (beach) {
              rCol = 196 + r * 12;
              gCol = 182 + r * 10;
              bCol = 124 + r * 10;
            } else {
              const lv = state.height.level(tx, ty);
              rCol = 78 + tileNoise * 26 + r * 10 + lv * 16;
              gCol = 132 + tileNoise * 26 + r * 12 + lv * 7;
              bCol = 56 + tileNoise * 14 + r * 6 + lv * 2;
            }
          }
          const i = (gy * n * tex + gx) * 4;
          d[i] = rCol;
          d[i + 1] = gCol;
          d[i + 2] = bCol;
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
      let shade = Math.min(1.35, Math.max(0.55, 1 + 0.7 * gxh - 0.45 * gyh)) * (1 + 0.04 * z);
      const lvl = Math.round(z);
      const gx2 = h.at(x + 1 / tex, y);
      const gy2 = h.at(x, y + 1 / tex);
      if (Math.round(gx2) !== lvl || Math.round(gy2) !== lvl) shade *= 0.8;
      const drop = Math.max(0, (z - h.at(x + 1 / tex, y + 1 / tex)) * ELEV_PX * bakeScale);

      const x0 = Math.max(0, Math.floor(cx - hw));
      const x1 = Math.min(bw - 1, Math.ceil(cx + hw));
      if (x1 < x0) continue;
      const y0 = Math.max(0, Math.floor(cy - hh));
      const y1 = Math.min(bh - 1, Math.ceil(cy + hh + drop));
      if (y1 < y0) continue;

      const si = (gy * T + gx) * 4;
      const r = Math.min(255, src[si] * shade);
      const g = Math.min(255, src[si + 1] * shade);
      const b = Math.min(255, src[si + 2] * shade);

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
  lastBakeMs = 0;
  lastDrawnChunks = 0;
  totalChunks = 0;

  build(state: ClientState, config: QualityConfig = QUALITY_CONFIGS.medium): void {
    this.dispose();
    const t0 = performance.now();
    this.state = state;
    this.tex = config.terrainTex;
    this.flat = buildTerrainTexture(state, this.tex);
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
    const chunks = this.grid.chunks;
    let drawn = 0;
    ctx.save();
    ctx.imageSmoothingEnabled = smooth;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (c.wx1 < vis.x0 || c.wx0 > vis.x1 || c.wy1 < vis.y0 || c.wy0 > vis.y1) continue;
      if (c.dirty || !c.canvas) this.bakeChunk(c);
      if (c.canvas) {
        ctx.drawImage(c.canvas, c.wx0, c.wy0, c.bw / scale, c.bh / scale);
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
    this.lastDrawnChunks = 0;
    this.totalChunks = 0;
  }
}
