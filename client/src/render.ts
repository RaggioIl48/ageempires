// Escena con Canvas 2D: terreno en chunks, objetos ordenados de atrás hacia adelante,
// viewport culling por límites reales de sprite, LOD, selección, efectos y niebla de guerra.

import {
  BUILDING_DEFS,
  CREW_BONUS,
  KNOCKDOWN_SECONDS,
  RANK_NAMES,
  RESOURCE_TYPES,
  TICK_MS,
  TILE_MOUNTAIN,
  TILE_WATER,
  type BuildingType,
  type FactionId,
  type Relation,
} from '../../shared/data.ts';
import type { BuildingView, Formation, NodeView, UnitView } from '../../shared/protocol.ts';
import { isUpgraded, strikeIntervalTicks } from '../../shared/stats.ts';
import { TACTICAL_FLAGS } from '../../shared/tactics.ts';
import { artFrameStats, beginArtFrame, drawDyingUnit, endArtFrame, sheetProjectile, type DrawUnit } from './art.ts';
import { stepGait } from './unitAnim.ts';
import { relationMark, showsRoutFlag } from './unitMarks.ts';
import { drawMissile, drawStuck, flightArc, projectileFor, sticks, tumbleAngle, type ProjectileLook } from './projectiles.ts';
import { buildFogIndex, paintFog } from './fogmap.ts';
import { QUALITY_CONFIGS, type QualityConfig } from './graphics.ts';
import { approachAngle } from './motion.ts';
import type { OrderTracker } from './orders.ts';
import { Particles, puffAtInto, type PuffKind, type PuffSample } from './particles.ts';
import {
  UNIT_LOOK,
  buffRing,
  buildingTop,
  chevrons,
  drawBuilding,
  drawConstruction,
  drawMountain,
  drawNode,
  drawUnit,
  ellipse,
  fillFootprint,
  generalBanner,
  hash,
  healthBar,
  line,
  moraleBar,
  outlineFootprint,
  poly,
  RESOURCE_COLORS,
  setEraLookup,
  setGateLookup,
  setWallLookup,
  staminaBar,
  unitTop,
  whiteFlag,
} from './sprites.ts';
import type { ClientState, ClientUnit, Corpse, Effect } from './state.ts';
import { BAKE_TOP, TerrainCache, TEX, bakeTerrain, buildTerrainTexture } from './terrainRender.ts';
import { Camera, ELEV_PX, TILE_H, TILE_W, worldToPx } from './view.ts';

export { RESOURCE_COLORS, shade } from './sprites.ts';
export { TEX, buildTerrainTexture, bakeTerrain };

/** Escala de la imagen de niebla: 1/4 en mapas chicos, menos en los grandes (como mucho ~1600 px de ancho). */
const fogScale = (n: number) => Math.min(0.25, 1600 / (n * 64));
const MAX_RANGE_RINGS = 80;
const SHAKE_MS = 180;
const GATE_OPEN_DIST = 2.6;
const GATE_SWING_MS = 700;
const SHAKE_PX = 2.5;
const RANGE_SEGMENTS = 56;
/** Below this zoom the relation rings would only add noise: the standards still tell the sides apart. */
const MARKS_MIN_ZOOM = 0.65;
const MARKED_RELATIONS: readonly Relation[] = ['war', 'ally', 'peace'];

function ringColor(state: ClientState, owner: number): string {
  const rel = state.relationTo(owner);
  return rel === 'own' ? '#ffffff' : rel === 'ally' ? '#7dff8a' : rel === 'peace' ? '#ffe27a' : '#ff6b6b';
}

export interface FrontPreview {
  a: { x: number; y: number };
  b: { x: number; y: number };
  face: { x: number; y: number };
  spots: { x: number; y: number; rank?: number }[];
  formation?: Formation;
  mode?: 'move' | 'amove';
  running?: boolean;
}

export interface Marker {
  x: number;
  y: number;
  color: string;
  t0: number;
  kind?: 'move' | 'attack' | 'amove' | 'build' | 'gather' | 'rally' | 'front';
}

export interface SceneSelection {
  units: Set<number>;
  building: number | null;
  node: number | null;
}

export interface Ghost {
  type: BuildingType;
  tx: number;
  ty: number;
  ok: boolean;
  line?: { x: number; y: number; ok: boolean }[];
}

interface Drawable {
  depth: number;
  k: 'unit' | 'node' | 'building' | 'mountain' | 'corpse';
  px: number;
  py: number;
  cu?: ClientUnit;
  x: number;
  y: number;
  face: number;
  lift: number;
  n?: NodeView;
  b?: BuildingView;
  c?: Corpse;
  /** Seconds into the death animation (corpses). */
  anim?: number;
  tx: number;
  ty: number;
}

interface RegStandardAgg {
  xs: number;
  ys: number;
  wxSum: number;
  wySum: number;
  top: number;
  n: number;
  hp: number;
  mo: number;
  st: number;
  stCount: number;
  rout: number;
  owner: number;
  chosen: boolean;
  type: UnitView['type'];
  wall: boolean;
  shattered: boolean;
  charging: boolean;
  fighting: boolean;
  guard: boolean;
  rank: number;
  groupNum: number | null;
  fxSum: number;
  fySum: number;
}

export interface RenderStats {
  visibleEntities: number;
  totalEntities: number;
  visibleUnits: number;
  totalUnits: number;
  renderedSprites: number;
  particleCount: number;
  stuckArrows: number;
  terrainChunksDrawn: number;
  terrainChunksTotal: number;
  terrainBakeMs: number;
}

const HURT_MS = 160;
const RECENT_STRIKE_MS = 3000;
const CORPSE_MS = 25_000;
const CORPSE_FADE_S = 3;
const STUCK_MS = 9000;

const EFFECT_MS = { shot: 300, hit: 180, flank: 900, ability: 1100, rank: 1600, death: 900, destroyed: 1200, gain: 1600 } as const;
const SHELL_MS = 600;
/** Thrown stones and shells burst over this last part of their flight. */
const BURST_FROM = 0.8;
const effectMs = (e: { k: keyof typeof EFFECT_MS; s?: number; fl?: number; ms?: number }) =>
  e.k === 'shot' && e.ms ? e.ms : e.k === 'shot' && e.s === 2 ? SHELL_MS : e.k === 'hit' && e.fl ? EFFECT_MS.flank : EFFECT_MS[e.k];

const swingCache = new Map<number, number>();
const FALL_S = 0.45;
const DEATH_PACES = [0.8, 1, 1.25];
const DEATH_LAND_S = 0.55;

export function corpseFall(c: Corpse, age: number): { x: number; y: number; anim: number; landed: boolean } {
  const pace = c.heavy ? 1.45 : DEATH_PACES[c.v.id % DEATH_PACES.length];
  const anim = age * pace;
  const push = c.blow === undefined ? 0 : c.heavy ? 0.48 : 0.12;
  const t = Math.min(1, age / (c.heavy ? 0.35 : 0.5));
  const d = push * (1 - (1 - t) * (1 - t));
  return { x: c.v.x + Math.cos(c.blow ?? 0) * d, y: c.v.y + Math.sin(c.blow ?? 0) * d, anim, landed: anim >= DEATH_LAND_S };
}

export function fallTime(ms: number): number {
  const total = KNOCKDOWN_SECONDS * 1000, down = 380, up = 420;
  if (ms < down) return (ms / down) * FALL_S;
  if (ms > total - up) return Math.max(0, ((total - ms) / up) * FALL_S);
  return FALL_S;
}

const swingMs = (cooldown: number): number => {
  let ms = swingCache.get(cooldown);
  if (ms === undefined) swingCache.set(cooldown, (ms = strikeIntervalTicks(cooldown) * TICK_MS));
  return ms;
};

const TURN_RATE = 10;
const WALL_LIFT = 30;

function compactInPlace<T>(arr: T[], keep: (item: T) => boolean): void {
  let w = 0;
  for (let i = 0; i < arr.length; i++) {
    if (keep(arr[i])) arr[w++] = arr[i];
  }
  arr.length = w;
}

export class Renderer {
  readonly terrainCache = new TerrainCache();
  private lastState: ClientState | null = null;
  private quality: QualityConfig = QUALITY_CONFIGS.medium;

  /** Niebla ya pintada (y de qué versión de lo visible). */
  private fog: HTMLCanvasElement | null = null;
  private fogDrawn = -1;
  private fogIndex: Int32Array | null = null;
  private fogIndexFor: ClientState | null = null;
  private fogImage: ImageData | null = null;
  private lastDraw = 0;

  /** Puertas y murallas cacheadas por nodesVersion. */
  private wallCacheVersion = -1;
  private walls = new Map<number, number>();
  private wallsOnly = new Map<number, number>();
  private cachedGates: BuildingView[] = [];
  private gateOpen = new Map<number, number>();
  private gateWant = new Map<number, boolean>();
  private gatesAt = 0;

  /** Pools reutilizables por cuadro para evitar GC. */
  private drawablePool: Drawable[] = [];
  private drawList: Drawable[] = [];
  private flatList: BuildingView[] = [];
  private regPool: RegStandardAgg[] = [];
  /** Reused per frame: x, y, ring radius of the units of each relation. */
  private relationSpots: Record<Relation, number[]> = { war: [], ally: [], peace: [] };
  private regMap = new Map<number, RegStandardAgg>();
  private rangeRings: { px: number; py: number; rx: number; ry: number }[] = [];
  private puffOut: PuffSample = { x: 0, y: 0, r: 0, a: 0 };
  private unitScratch: DrawUnit ={ id: 0, owner: 0, type: 'worker', x: 0, y: 0, hp: 1, state: 'idle' };

  /** Lookups fijos (sin asignar cierres en cada cuadro). */
  private activeState: ClientState | null = null;
  private readonly eraLookup = (id: number) => (this.activeState ? this.activeState.eraOf(id) : 1);
  private readonly wallLookup = (tx: number, ty: number, owner: number) => this.walls.get(ty * 100_000 + tx) === owner;
  private readonly gateLookup = (id: number) => this.gateOpen.get(id) ?? 0;

  /** Polvo y humo (con tope fijo por calidad). */
  readonly particles = new Particles();
  private puffImg: Partial<Record<PuffKind, HTMLCanvasElement>> = {};
  private dustBudget = 0;
  private shakeAt = -Infinity;
  private dustSeen = 0;
  private dustScale = 1;
  private mountains: { tx: number; ty: number; px: number; py: number }[] = [];
  private stuck: { x: number; y: number; ang: number; t0: number; look: ProjectileLook }[] = [];

  readonly timings: Record<string, number> = {};
  readonly stats: RenderStats = {
    visibleEntities: 0,
    totalEntities: 0,
    visibleUnits: 0,
    totalUnits: 0,
    renderedSprites: 0,
    particleCount: 0,
    stuckArrows: 0,
    terrainChunksDrawn: 0,
    terrainChunksTotal: 0,
    terrainBakeMs: 0,
  };
  private markAt = 0;

  setQuality(config: QualityConfig, rebakeTerrain = false): void {
    const terrainChanged =
      config.terrainTex !== this.quality.terrainTex ||
      config.terrainBakeScale !== this.quality.terrainBakeScale ||
      config.terrainDetails !== this.quality.terrainDetails;
    this.quality = config;
    this.particles.setLimit(config.maxParticles);
    if (this.stuck.length > config.maxStuckArrows) {
      this.stuck.splice(0, this.stuck.length - config.maxStuckArrows);
    }
    if (rebakeTerrain && terrainChanged && this.lastState) {
      this.terrainCache.build(this.lastState, this.quality);
      this.stats.terrainBakeMs = this.terrainCache.lastBakeMs;
      this.stats.terrainChunksTotal = this.terrainCache.totalChunks;
    }
  }

  /** Llamar al recibir un mapa nuevo. */
  setMap(state: ClientState): void {
    this.lastState = state;
    this.particles.clear();
    this.stuck.length = 0;
    this.gateOpen.clear();
    this.gateWant.clear();
    this.walls.clear();
    this.wallsOnly.clear();
    this.cachedGates.length = 0;
    this.wallCacheVersion = -1;
    this.fogIndex = null;
    this.fogIndexFor = null;
    this.fogImage = null;
    this.fogDrawn = -1;
    if (this.fog) {
      this.fog.width = 0;
      this.fog.height = 0;
      this.fog = null;
    }
    this.terrainCache.build(state, this.quality);
    this.stats.terrainBakeMs = this.terrainCache.lastBakeMs;
    this.stats.terrainChunksTotal = this.terrainCache.totalChunks;
    this.mountains = [];
    for (let ty = 0; ty < state.size; ty++) {
      for (let tx = 0; tx < state.size; tx++) {
        if (state.tile(tx, ty) === TILE_MOUNTAIN) {
          const p = worldToPx(tx + 0.5, ty + 0.5);
          this.mountains.push({ tx, ty, px: p.px, py: p.py });
        }
      }
    }
  }

  get terrainTexture(): HTMLCanvasElement | null {
    return this.terrainCache.flat;
  }

  private syncWallCache(state: ClientState): void {
    if (this.wallCacheVersion === state.nodesVersion) return;
    this.wallCacheVersion = state.nodesVersion;
    this.walls.clear();
    this.wallsOnly.clear();
    this.cachedGates.length = 0;
    for (const b of state.buildings.values()) {
      if (b.type === 'wall' || b.type === 'gate') {
        const key = b.ty * 100_000 + b.tx;
        this.walls.set(key, b.owner);
        if (b.type === 'wall') this.wallsOnly.set(key, b.owner);
        else this.cachedGates.push(b);
      }
    }
  }

  private updateGates(state: ClientState, now: number): void {
    const dt = Math.min(0.2, Math.max(0, (now - this.gatesAt) / 1000));
    this.gatesAt = now;
    if (!this.cachedGates.length) {
      if (this.gateOpen.size) this.gateOpen.clear();
      return;
    }
    this.gateWant.clear();
    let readyCount = 0;
    for (let i = 0; i < this.cachedGates.length; i++) {
      const g = this.cachedGates[i];
      if (g.progress >= 1) {
        this.gateWant.set(g.id, false);
        readyCount++;
      }
    }
    if (readyCount > 0) {
      const dist2 = GATE_OPEN_DIST * GATE_OPEN_DIST;
      for (const cu of state.units.values()) {
        const v = cu.v;
        if (v.hp <= 0) continue;
        for (let i = 0; i < this.cachedGates.length; i++) {
          const g = this.cachedGates[i];
          if (g.progress < 1 || this.gateWant.get(g.id)) continue;
          const dx = v.x - (g.tx + 0.5);
          const dy = v.y - (g.ty + 0.5);
          if (dx * dx + dy * dy > dist2) continue;
          if (v.owner === g.owner || state.relation(v.owner, g.owner) === 'ally') this.gateWant.set(g.id, true);
        }
      }
    }
    const step = dt / (GATE_SWING_MS / 1000);
    for (const [id, open] of this.gateWant) {
      const cur = this.gateOpen.get(id) ?? 0;
      this.gateOpen.set(id, open ? Math.min(1, cur + step) : Math.max(0, cur - step * 0.6));
    }
    for (const id of this.gateOpen.keys()) if (!this.gateWant.has(id)) this.gateOpen.delete(id);
  }

  private drawFog(ctx: CanvasRenderingContext2D, state: ClientState, vis: { x0: number; y0: number; x1: number; y1: number }): void {
    const n = state.size;
    const FOG_BAKE = fogScale(n);
    const W = Math.ceil(n * TILE_W * FOG_BAKE);
    const H = Math.ceil((n * TILE_H + BAKE_TOP + 8) * FOG_BAKE);
    if (!this.fog || this.fog.width !== W || this.fog.height !== H) {
      this.fog = document.createElement('canvas');
      this.fog.width = W;
      this.fog.height = H;
      this.fogDrawn = -1;
    }
    if (!this.fogIndex || this.fogIndexFor !== state || this.fogIndex.length !== W * H) {
      this.fogIndex = buildFogIndex(n, W, H, (x, y) => {
        const p = worldToPx(x, y);
        return [(p.px + (n * TILE_W) / 2) * FOG_BAKE, (p.py + BAKE_TOP) * FOG_BAKE];
      });
      this.fogIndexFor = state;
      this.fogImage = new ImageData(W, H);
      const d = this.fogImage.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 8;
        d[i + 1] = 10;
        d[i + 2] = 16;
      }
      this.fogDrawn = -1;
    }
    if (this.fogDrawn !== state.fogVersion) {
      this.fogDrawn = state.fogVersion;
      paintFog(this.fogIndex, state.fogLevel, this.fogImage!.data);
      this.fog.getContext('2d')!.putImageData(this.fogImage!, 0, 0);
    }

    // Clip fog blit to the visible world rectangle.
    const ox = -(n * TILE_W) / 2;
    const oy = -BAKE_TOP;
    const fullW = W / FOG_BAKE;
    const fullH = H / FOG_BAKE;
    const dx0 = Math.max(ox, vis.x0);
    const dy0 = Math.max(oy, vis.y0);
    const dx1 = Math.min(ox + fullW, vis.x1);
    const dy1 = Math.min(oy + fullH, vis.y1);
    if (dx1 <= dx0 || dy1 <= dy0) return;
    const sx = Math.max(0, (dx0 - ox) * FOG_BAKE);
    const sy = Math.max(0, (dy0 - oy) * FOG_BAKE);
    const sw = Math.min(W - sx, (dx1 - dx0) * FOG_BAKE);
    const sh = Math.min(H - sy, (dy1 - dy0) * FOG_BAKE);
    if (sw <= 0 || sh <= 0) return;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fog, sx, sy, sw, sh, dx0, dy0, dx1 - dx0, dy1 - dy0);
    ctx.restore();
  }

  private allocDrawable(idx: number): Drawable {
    let d = this.drawablePool[idx];
    if (!d) {
      d = { depth: 0, k: 'unit', px: 0, py: 0, x: 0, y: 0, face: 0, lift: 0, tx: 0, ty: 0 };
      this.drawablePool.push(d);
    }
    return d;
  }

  private unitScratchFrom(cu: ClientUnit, state: ClientState, now: number): DrawUnit {
    const v = cu.v;
    const s = this.unitScratch;
    s.id = v.id;
    s.owner = v.owner;
    s.type = v.type;
    s.x = v.x;
    s.y = v.y;
    s.hp = v.hp;
    s.state = v.state;
    s.walk = (cu.gait ? cu.gait.moving : cu.moving) ? 1 : undefined;
    s.od = cu.gait?.odometer;
    s.task = v.task;
    s.carryType = v.carryType;
    s.carryAmount = v.carryAmount;
    s.targetId = v.targetId;
    s.crew = v.crew;
    s.morale = v.morale;
    s.rout = v.rout;
    s.buff = v.buff;
    s.cd = v.cd;
    s.rank = v.rank;
    s.guard = v.guard;
    s.st = v.st;
    s.cl = v.cl;
    s.dk = v.dk;
    s.fc = v.fc;
    s.sk = v.sk;
    s.rg = v.rg;
    s.am = v.am;
    s.dn = v.dn;
    s.sw = v.sw;
    s.sh = v.sh;
    s.sp = cu.gait ? cu.gait.speed : cu.speed;
    s.hf = cu.hurtAt !== undefined && now - cu.hurtAt < HURT_MS ? 1 - (now - cu.hurtAt) / HURT_MS : undefined;
    if (v.state === 'attacking' || (cu.hitAt !== undefined && now - cu.hitAt < RECENT_STRIKE_MS)) {
      s.ha = cu.hitAt;
      s.cool = swingMs(state.statsOf(v.owner, v.type).attack.cooldown);
    } else {
      s.ha = undefined;
      s.cool = undefined;
    }
    return s;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    dpr: number,
    cam: Camera,
    state: ClientState,
    sel: SceneSelection,
    markers: Marker[],
    ghost: Ghost | null,
    now: number,
    front: FrontPreview | null = null,
    orders: OrderTracker | null = null,
    groupOf: ((id: number) => number | null) | null = null,
  ): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, cam.width, cam.height);
    if (!this.terrainCache.flat) return;

    this.activeState = state;
    setEraLookup(this.eraLookup);
    this.syncWallCache(state);
    setWallLookup(this.wallLookup);
    this.updateGates(state, now);
    setGateLookup(this.gateLookup);

    const z = cam.zoom * dpr;
    const shake = Math.max(0, 1 - (now - this.shakeAt) / SHAKE_MS) * SHAKE_PX * dpr;
    const sx = shake ? (Math.random() - 0.5) * 2 * shake : 0;
    const sy = shake ? (Math.random() - 0.5) * 2 * shake : 0;
    ctx.setTransform(z, 0, 0, z, dpr * (cam.width / 2) - cam.cx * z + sx, dpr * (cam.height / 2) - cam.cy * z + sy);

    const halfW = cam.width / (2 * cam.zoom);
    const halfH = cam.height / (2 * cam.zoom);
    const vis = { x0: cam.cx - halfW, y0: cam.cy - halfH, x1: cam.cx + halfW, y1: cam.cy + halfH };

    this.mark();
    this.terrainCache.draw(ctx, cam.visiblePx(32), this.quality.smoothTerrain);
    this.stats.terrainBakeMs = this.terrainCache.lastBakeMs;
    this.stats.terrainChunksDrawn = this.terrainCache.lastDrawnChunks;
    this.stats.terrainChunksTotal = this.terrainCache.totalChunks;
    this.mark('terrain');

    const list = this.drawList;
    const flat = this.flatList;
    list.length = 0;
    flat.length = 0;
    let poolIdx = 0;

    for (let i = 0; i < this.mountains.length; i++) {
      const m = this.mountains[i];
      if (m.px + 34 < vis.x0 || m.px - 34 > vis.x1 || m.py + 18 < vis.y0 || m.py - 46 > vis.y1) continue;
      const d = this.allocDrawable(poolIdx++);
      d.depth = m.tx + m.ty + 1;
      d.k = 'mountain';
      d.px = m.px;
      d.py = m.py;
      d.tx = m.tx;
      d.ty = m.ty;
      list.push(d);
    }

    for (const n of state.nodes.values()) {
      if (!state.seen(n.tx + 0.5, n.ty + 0.5)) continue;
      const p = worldToPx(n.tx + 0.5, n.ty + 0.5);
      const topPad = n.type === 'tree' ? 110 : 28;
      const sidePad = n.type === 'tree' ? 34 : 22;
      if (p.px + sidePad < vis.x0 || p.px - sidePad > vis.x1 || p.py + 20 < vis.y0 || p.py - topPad > vis.y1) continue;
      const d = this.allocDrawable(poolIdx++);
      d.depth = n.tx + n.ty + 1;
      d.k = 'node';
      d.px = p.px;
      d.py = p.py;
      d.n = n;
      list.push(d);
    }

    for (const b of state.buildings.values()) {
      const s = BUILDING_DEFS[b.type].size;
      const c = worldToPx(b.tx + s / 2, b.ty + s / 2);
      const halfSpanX = s * (TILE_W / 2) + 28;
      const halfSpanY = s * (TILE_H / 2) + 12;
      const topH = b.type === 'farm' ? 24 : 175;
      if (c.px + halfSpanX < vis.x0 || c.px - halfSpanX > vis.x1 || c.py + halfSpanY < vis.y0 || c.py - topH > vis.y1) continue;
      if (b.type === 'farm') flat.push(b);
      else {
        const d = this.allocDrawable(poolIdx++);
        d.depth = b.tx + b.ty + s;
        d.k = 'building';
        d.px = c.px;
        d.py = c.py;
        d.b = b;
        list.push(d);
      }
    }

    this.dustBudget = this.quality.dustPerFrame;
    this.dustScale = Math.max(1, this.dustSeen / 25);
    this.dustSeen = 0;
    const turnStep = Math.min(0.1, Math.max(0, (now - this.lastDraw) / 1000)) * TURN_RATE;
    this.lastDraw = now;
    let visibleUnits = 0;

    for (const cu of state.units.values()) {
      cu.turn = cu.turn === undefined ? cu.face : approachAngle(cu.turn, cu.face, turnStep);
      const p = state.unitPos(cu, now);
      const w = worldToPx(p.x, p.y);
      const flying = state.statsOf(cu.v.owner, cu.v.type).flies;
      const wallOwner = this.wallsOnly.get(Math.floor(p.y) * 100_000 + Math.floor(p.x));
      const lift = wallOwner === undefined ? 0 : cu.v.cl ? WALL_LIFT / 2 : WALL_LIFT;
      const py = w.py - lift;
      const topPad = flying ? 95 : 64;
      const visible = !(w.px + 32 < vis.x0 || w.px - 32 > vis.x1 || py + 16 < vis.y0 || py - topPad > vis.y1);
      if (cu.v.dn && cu.downAt === undefined && visible) {
        this.particles.burst(w.px, w.py, 5, 'dust', now, 0.8);
      }
      if (cu.v.dn) cu.downAt ??= now;
      else cu.downAt = undefined;
      if (!visible) continue;

      cu.gait = stepGait(cu.gait, p.x, p.y, now, { walking: cu.v.walk === 1 || !!cu.moving, speed: cu.speed ?? 0 });
      this.dustFrom(cu, state, w.px, w.py, now);
      visibleUnits++;
      const d = this.allocDrawable(poolIdx++);
      d.depth = p.x + p.y + (flying ? 10_000 : 0) + (lift ? 0.9 : 0);
      d.k = 'unit';
      d.px = w.px;
      d.py = py;
      d.cu = cu;
      d.x = p.x;
      d.y = p.y;
      d.face = cu.turn!;
      d.lift = lift;
      list.push(d);
    }

    compactInPlace(state.corpses, (c) => now - c.t0 < CORPSE_MS);
    for (let i = 0; i < state.corpses.length; i++) {
      const c = state.corpses[i];
      const fall = corpseFall(c, (now - c.t0) / 1000);
      if (fall.landed) continue;
      const p = worldToPx(fall.x, fall.y);
      if (p.px + 30 < vis.x0 || p.px - 30 > vis.x1 || p.py + 16 < vis.y0 || p.py - 56 > vis.y1) continue;
      const d = this.allocDrawable(poolIdx++);
      d.depth = fall.x + fall.y;
      d.k = 'corpse';
      d.px = p.px;
      d.py = p.py;
      d.c = c;
      d.anim = fall.anim;
      list.push(d);
    }

    list.sort((a, b) => a.depth - b.depth);
    beginArtFrame(z, cam.zoom, this.quality, visibleUnits);

    for (let i = 0; i < flat.length; i++) {
      const b = flat[i];
      if (b.progress < 1) drawConstruction(ctx, b, state.color(b.owner), state.faction(b.owner));
      else drawBuilding(ctx, b, state.color(b.owner), state.faction(b.owner));
    }

    this.drawRelationMarks(ctx, state, list, sel, cam.zoom);
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.k === 'unit' && sel.units.has(d.cu!.v.id)) {
        const r = UNIT_LOOK[d.cu!.v.type].ring;
        ellipse(ctx, d.px, d.py, r, r / 2, null, 'rgba(0,0,0,0.55)', 3.2); // reads on any ground
        ellipse(ctx, d.px, d.py, r, r / 2, null, ringColor(state, d.cu!.v.owner), 1.5);
      } else if (d.k === 'node' && sel.node === d.n!.id) {
        outlineFootprint(ctx, d.n!.tx, d.n!.ty, 1, '#ffe27a');
      }
    }
    if (sel.building !== null) {
      const b = state.buildings.get(sel.building);
      if (b) outlineFootprint(ctx, b.tx, b.ty, BUILDING_DEFS[b.type].size, ringColor(state, b.owner));
    }

    this.mark('ground');
    if (state.fog) this.drawFog(ctx, state, vis);
    this.mark('fog');

    this.drawRanges(ctx, state, list, sel, now);
    if (orders && sel.units.size > 0) this.drawPendingOrders(ctx, state, orders, sel, now);

    if (front) {
      const amove = front.mode === 'amove';
      const baseCol = amove ? 'rgba(255,168,76,0.92)' : 'rgba(125,255,138,0.92)';
      const fillCol = amove ? 'rgba(255,168,76,0.34)' : 'rgba(125,255,138,0.34)';
      const a = worldToPx(front.a.x, front.a.y), b = worldToPx(front.b.x, front.b.y);
      ctx.strokeStyle = baseCol;
      ctx.lineWidth = front.running ? 2.6 : 2;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
      ctx.stroke();

      for (let i = 0; i < front.spots.length; i++) {
        const s = front.spots[i];
        const p = worldToPx(s.x, s.y);
        if (s.rank === 1) {
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = baseCol;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.px, p.py - 3);
          ctx.lineTo(p.px + 5, p.py);
          ctx.lineTo(p.px, p.py + 3);
          ctx.lineTo(p.px - 5, p.py);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (s.rank === -1 || s.rank === -2) {
          ellipse(ctx, p.px, p.py, 5.5, 2.8, fillCol, '#ffe27a', 1.1);
        } else if (s.rank === 2) {
          ellipse(ctx, p.px, p.py, 6.5, 3.2, fillCol, baseCol, 1.3);
        } else {
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = baseCol;
          ctx.lineWidth = 1;
          ctx.fillRect(p.px - 4.2, p.py - 2.2, 8.4, 4.4);
          ctx.strokeRect(p.px - 4.2, p.py - 2.2, 8.4, 4.4);
        }
      }

      const drawArrow = (wx: number, wy: number, len: number) => {
        const m = worldToPx(wx, wy), t = worldToPx(wx + front.face.x * len, wy + front.face.y * len);
        const ang = Math.atan2(t.py - m.py, t.px - m.px);
        ctx.strokeStyle = baseCol;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.px, m.py);
        ctx.lineTo(t.px, t.py);
        ctx.lineTo(t.px - Math.cos(ang - 0.5) * 9, t.py - Math.sin(ang - 0.5) * 9);
        ctx.moveTo(t.px, t.py);
        ctx.lineTo(t.px - Math.cos(ang + 0.5) * 9, t.py - Math.sin(ang + 0.5) * 9);
        ctx.stroke();
        return t;
      };

      const mx = (front.a.x + front.b.x) / 2, my = (front.a.y + front.b.y) / 2;
      const tip = drawArrow(mx, my, 2.5);
      const widthTiles = Math.hypot(front.b.x - front.a.x, front.b.y - front.a.y);
      if (widthTiles >= 6) {
        drawArrow(front.a.x + (front.b.x - front.a.x) * 0.2, front.a.y + (front.b.y - front.a.y) * 0.2, 1.5);
        drawArrow(front.a.x + (front.b.x - front.a.x) * 0.8, front.a.y + (front.b.y - front.a.y) * 0.8, 1.5);
      }

      const formName = front.formation === 'column' ? 'Column' : 'Line';
      const label = `${amove ? 'Attack-Move · ' : ''}${formName} · ${front.spots.length}${front.running ? ' · Run' : ' · Walk'}`;
      ctx.font = 'bold 10px system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const lx = tip.px - tw / 2 - 5;
      const ly = tip.py - 20;
      ctx.fillStyle = 'rgba(14, 11, 8, 0.85)';
      ctx.fillRect(lx, ly, tw + 10, 15);
      ctx.strokeStyle = baseCol;
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, ly, tw + 10, 15);
      ctx.fillStyle = '#f6efe0';
      ctx.fillText(label, lx + 5, ly + 11);
    }

    const hill = state.victory.hill;
    if (hill) {
      const p = worldToPx(hill.x, hill.y);
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -now / 90;
      const col = hill.contested ? '#ff6b5b' : hill.holder ? state.color(hill.holder) : '#f0c14b';
      ellipse(ctx, p.px, p.py, hill.r * 32 * Math.SQRT2, hill.r * 16 * Math.SQRT2, null, col, 2.5);
      ctx.restore();
      line(ctx, p.px, p.py, p.px, p.py - 34, '#5a4a3a', 2);
      poly(ctx, [p.px, p.py - 34, p.px + 16, p.py - 30, p.px, p.py - 25], hill.holder ? state.color(hill.holder) : '#f0c14b');
    }

    for (const b of state.battles) {
      const p = worldToPx(b.x, b.y);
      ctx.save();
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -now / 60;
      ellipse(ctx, p.px, p.py, b.r * 32 * Math.SQRT2, b.r * 16 * Math.SQRT2, null, 'rgba(230,60,50,0.75)', 3);
      ctx.restore();
    }

    for (let i = 0; i < state.corpses.length; i++) {
      const c = state.corpses[i];
      const age = (now - c.t0) / 1000;
      const fall = corpseFall(c, age);
      const p = worldToPx(fall.x, fall.y);
      if (p.px + 30 < vis.x0 || p.px - 30 > vis.x1 || p.py + 16 < vis.y0 || p.py - 56 > vis.y1) continue;
      if (!c.dusted && fall.landed) {
        c.dusted = true;
        this.particles.burst(p.px, p.py, c.heavy ? 7 : 3, 'dust', now, c.heavy ? 1.1 : 0.55);
      }
      if (!fall.landed) continue; // still falling: drawn in depth order with the living
      ctx.globalAlpha = Math.min(1, (CORPSE_MS / 1000 - age) / CORPSE_FADE_S);
      drawDyingUnit(ctx, c.v, p.px, p.py, state.color(c.v.owner), state.faction(c.v.owner), c.face, fall.anim);
      ctx.globalAlpha = 1;
    }
    this.drawStuckArrows(ctx, now, vis);
    this.drawPuffs(ctx, now, 'dust', vis);

    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      switch (d.k) {
        case 'corpse': {
          const c = d.c!;
          drawDyingUnit(ctx, c.v, d.px, d.py, state.color(c.v.owner), state.faction(c.v.owner), c.face, d.anim!);
          break;
        }
        case 'mountain': {
          const variant = hash(d.tx, d.ty);
          const environment = this.terrainCache.environment;
          if (environment) environment.drawPeak(ctx, d.px, d.py, variant);
          else drawMountain(ctx, d.px, d.py, variant);
          break;
        }
        case 'node': {
          const node = d.n!;
          const environment = this.terrainCache.environment;
          if (environment && node.type === 'tree') {
            environment.drawTree(ctx, d.px, d.py, hash(node.tx, node.ty), node.amount);
          } else drawNode(ctx, node, d.px, d.py);
          break;
        }
        case 'building': {
          const b = d.b!;
          const color = state.color(b.owner);
          if (b.progress < 1) drawConstruction(ctx, b, color, state.faction(b.owner));
          else drawBuilding(ctx, b, color, state.faction(b.owner));
          break;
        }
        case 'unit': {
          const cu = d.cu!;
          const uv = this.unitScratchFrom(cu, state, now);
          const owner = uv.owner;
          const color = state.color(owner);
          const faction = state.faction(owner);
          if (uv.buff) buffRing(ctx, d.px, d.py, uv.buff, UNIT_LOOK[uv.type].ring + 2, now);
          if (uv.dn && drawDyingUnit(ctx, uv, d.px, d.py, color, faction, d.face, fallTime(now - (cu.downAt ?? now)))) break;
          drawUnit(ctx, uv, d.px, d.py, color, now, faction, isUpgraded(uv.type, state.techsOf(owner)), d.face, sel.units.has(uv.id));
          break;
        }
      }
    }

    this.mark('units');
    this.drawStandards(ctx, state, list, sel, now, cam.zoom, groupOf);

    const zoomFar = cam.zoom < 0.65;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.k === 'unit') {
        const u = d.cu!.v;
        const chosen = sel.units.has(u.id);
        const far = zoomFar || (!!u.rg && !chosen);
        const max = state.statsOf(u.owner, u.type).hp;
        const topOffset = unitTop(u.type, state.faction(u.owner));
        if (chosen || (u.hp < max && (!zoomFar || !u.rg))) {
          healthBar(ctx, d.px, d.py - topOffset - 4, u.hp / max);
        }
        const topY = d.py - topOffset;
        if (u.st !== undefined && !u.rout && ((chosen && u.st < 70) || (!far && u.st < 25))) {
          staminaBar(ctx, d.px, topY + 2, u.st / 100);
        }
        if (u.morale !== undefined && !u.rout && (chosen || (!far && u.morale < 45))) {
          moraleBar(ctx, d.px, topY - 0.5, u.morale / 100);
        }
        if (u.rout && showsRoutFlag(u.id, u.rg, chosen)) whiteFlag(ctx, d.px, topY - 6, now + u.id * 97);
        if (u.rank && (chosen || !far)) chevrons(ctx, d.px - 13, topY - 1, u.rank);
        if (u.type === 'general') generalBanner(ctx, d.px + 9, topY + 6, state.color(u.owner), now + u.id * 31);
      } else if (d.k === 'building') {
        const b = d.b!;
        const max = state.maxHpOf(b);
        if (b.progress >= 1 && (b.hp < max || sel.building === b.id)) {
          const s = BUILDING_DEFS[b.type].size;
          healthBar(ctx, d.px, d.py - buildingTop(b, state.faction(b.owner)) - 4, b.hp / max, 16 + s * 10);
        } else if (b.progress < 1) {
          ctx.fillStyle = '#0d1b2a';
          ctx.fillRect(d.px - 15, d.py - 12, 30, 4);
          ctx.fillStyle = '#5ab0ff';
          ctx.fillRect(d.px - 15, d.py - 12, 30 * b.progress, 4);
        }
      }
    }
    for (let i = 0; i < flat.length; i++) {
      const b = flat[i];
      if (b.progress < 1) {
        const c = worldToPx(b.tx + 1.5, b.ty + 1.5);
        ctx.fillStyle = '#0d1b2a';
        ctx.fillRect(c.px - 15, c.py - 4, 30, 4);
        ctx.fillStyle = '#5ab0ff';
        ctx.fillRect(c.px - 15, c.py - 4, 30 * b.progress, 4);
      }
    }

    if (sel.building !== null) {
      const b = state.buildings.get(sel.building);
      if (b?.rally && b.owner === state.you) {
        const s = BUILDING_DEFS[b.type].size;
        const from = worldToPx(b.tx + s / 2, b.ty + s / 2), to = worldToPx(b.rally.x, b.rally.y);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(from.px, from.py);
        ctx.lineTo(to.px, to.py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#3a3a3a';
        ctx.fillRect(to.px - 1, to.py - 16, 2, 16);
        ctx.fillStyle = state.color(state.you);
        ctx.fillRect(to.px + 1, to.py - 16, 10, 7);
      }
    }

    this.mark('bars');
    this.drawEffects(ctx, state, now, vis);
    this.drawPuffs(ctx, now, 'smoke', vis);
    this.mark('effects');

    const drawBlockedCross = (tx: number, ty: number, size: number) => {
      const top = worldToPx(tx, ty);
      const right = worldToPx(tx + size, ty);
      const bottom = worldToPx(tx + size, ty + size);
      const left = worldToPx(tx, ty + size);
      ctx.strokeStyle = 'rgba(255,235,235,0.92)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(top.px, top.py);
      ctx.lineTo(bottom.px, bottom.py);
      ctx.moveTo(right.px, right.py);
      ctx.lineTo(left.px, left.py);
      ctx.stroke();
    };

    if (ghost?.line) {
      for (const t of ghost.line) {
        fillFootprint(ctx, t.x, t.y, 1, t.ok ? 'rgba(80,220,110,0.35)' : 'rgba(230,60,60,0.4)');
        if (!t.ok) {
          drawBlockedCross(t.x, t.y, 1);
          continue;
        }
        ctx.globalAlpha = 0.55;
        drawBuilding(ctx, { id: 0, owner: state.you, type: 'wall', tx: t.x, ty: t.y, hp: 1, progress: 1 }, state.color(state.you), state.faction(state.you));
        ctx.globalAlpha = 1;
      }
    } else if (ghost) {
      const s = BUILDING_DEFS[ghost.type].size;
      fillFootprint(ctx, ghost.tx, ghost.ty, s, ghost.ok ? 'rgba(80,220,110,0.35)' : 'rgba(230,60,60,0.4)');
      outlineFootprint(ctx, ghost.tx, ghost.ty, s, ghost.ok ? '#7dff8a' : '#ff6b6b', 2);
      if (!ghost.ok) drawBlockedCross(ghost.tx, ghost.ty, s);
      ctx.globalAlpha = 0.55;
      drawBuilding(
        ctx,
        { id: 0, owner: state.you, type: ghost.type, tx: ghost.tx, ty: ghost.ty, hp: 1, progress: 1, stock: BUILDING_DEFS[ghost.type].field?.amount },
        state.color(state.you),
        state.faction(state.you),
      );
      ctx.globalAlpha = 1;
    }

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const age = (now - m.t0) / 600;
      if (age >= 1) continue;
      const p = worldToPx(m.x, m.y);
      ctx.globalAlpha = 1 - age;
      if (m.kind === 'attack' || m.kind === 'amove') {
        const rx = 5 + age * 9;
        const ry = 2.8 + age * 4.8;
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.px, p.py - ry);
        ctx.lineTo(p.px + rx, p.py);
        ctx.lineTo(p.px, p.py + ry);
        ctx.lineTo(p.px - rx, p.py);
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = m.color;
        ctx.fillRect(p.px - 1.5, p.py - 1.5, 3, 3);
      } else if (m.kind === 'build') {
        const r = 6 + age * 8;
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(p.px - r, p.py - r * 0.52, r * 2, r * 1.04);
      } else if (m.kind === 'gather') {
        ellipse(ctx, p.px, p.py, 5 + age * 9, 2.5 + age * 4.5, null, m.color, 2);
        ctx.fillStyle = m.color;
        ctx.fillRect(p.px - 1.5, p.py - 1.5, 3, 3);
      } else {
        ellipse(ctx, p.px, p.py, 6 + age * 10, 3 + age * 5, null, m.color, 2);
        ellipse(ctx, p.px, p.py, Math.max(1.5, 3 + age * 4), Math.max(0.8, 1.5 + age * 2), null, m.color, 1);
      }
      ctx.globalAlpha = 1;
    }

    endArtFrame();
    this.stats.visibleUnits = visibleUnits;
    this.stats.totalUnits = state.units.size;
    this.stats.visibleEntities = list.length + flat.length;
    this.stats.totalEntities = state.units.size + state.buildings.size + state.nodes.size + this.mountains.length;
    this.stats.renderedSprites = artFrameStats.spritesDrawn + artFrameStats.buildingDraws;
    this.stats.particleCount = this.particles.activeCount(now);
    this.stats.stuckArrows = this.stuck.length;
  }

  private mark(name?: string): void {
    const t = performance.now();
    if (name) this.timings[name] = (this.timings[name] ?? 0) * 0.9 + (t - this.markAt) * 0.1;
    this.markAt = t;
  }

  private dustFrom(cu: ClientUnit, state: ClientState, px: number, py: number, now: number): void {
    if (!cu.moving || !cu.speed || this.dustBudget <= 0) return;
    const st = state.statsOf(cu.v.owner, cu.v.type);
    if (st.flies) return;
    const mounted = st.category === 'cavalry' || st.category === 'armor' || st.category === 'siege';
    const base = mounted ? (cu.speed > 1.6 ? 90 : 0) : cu.v.walk !== 1 && cu.speed > 1.3 ? 260 : 0;
    if (!base) return;
    this.dustSeen++;
    if (now - (cu.dustAt ?? 0) < base * this.dustScale) return;
    cu.dustAt = now;
    this.dustBudget--;
    const f = cu.turn ?? cu.face;
    const size = mounted ? 1 : 0.6;
    this.particles.emitValues(
      px - Math.cos(f) * 7 * size + (Math.random() - 0.5) * 6,
      py - Math.sin(f) * 4 * size,
      1,
      -Math.cos(f) * 10 + (Math.random() - 0.5) * 8,
      -Math.sin(f) * 5,
      6 * size,
      2.5 * size,
      (7 + Math.random() * 4) * size,
      now,
      650 + Math.random() * 350,
      0.32 * (mounted ? 1 : 0.8),
      'dust',
    );
  }

  private puffSprite(kind: PuffKind): HTMLCanvasElement {
    let c = this.puffImg[kind];
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(16, 16, 1, 16, 16, 16);
    const rgb = kind === 'dust' ? '176,152,116' : '205,203,198';
    grad.addColorStop(0, `rgba(${rgb},1)`);
    grad.addColorStop(0.6, `rgba(${rgb},0.55)`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    this.puffImg[kind] = c;
    return c;
  }

  private drawRanges(ctx: CanvasRenderingContext2D, state: ClientState, list: Drawable[], sel: { units: Set<number> }, now: number): void {
    const rings = this.rangeRings;
    rings.length = 0;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.k !== 'unit') continue;
      const u = d.cu!.v;
      if (!sel.units.has(u.id) || rings.length >= MAX_RANGE_RINGS) continue;
      const attack = state.statsOf(u.owner, u.type).attack;
      if (attack.type !== 'ranged') continue;
      rings.push({ px: d.px, py: d.py, rx: attack.range * (TILE_W / 2) * Math.SQRT2, ry: attack.range * (TILE_H / 2) * Math.SQRT2 });
    }
    if (!rings.length) return;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      ctx.moveTo(r.px + r.rx, r.py);
      ctx.ellipse(r.px, r.py, r.rx, r.ry, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = 'rgba(255,226,122,0.09)';
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      let open = false;
      for (let k = 0; k <= RANGE_SEGMENTS; k++) {
        const a = (k / RANGE_SEGMENTS) * Math.PI * 2;
        const x = r.px + Math.cos(a) * r.rx;
        const y = r.py + Math.sin(a) * r.ry;
        let inside = false;
        for (let j = 0; j < rings.length && !inside; j++) {
          if (j === i) continue;
          const o = rings[j], dx = (x - o.px) / o.rx, dy = (y - o.py) / o.ry;
          inside = dx * dx + dy * dy < 0.995;
        }
        if (inside) open = false;
        else if (open) ctx.lineTo(x, y);
        else {
          ctx.moveTo(x, y);
          open = true;
        }
      }
    }
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -now / 80;
    ctx.strokeStyle = 'rgba(255,226,122,0.85)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  private drawPuffs(ctx: CanvasRenderingContext2D, now: number, kind: PuffKind, vis: { x0: number; y0: number; x1: number; y1: number }): void {
    const img = this.puffSprite(kind);
    const pool = this.particles.pool;
    const out = this.puffOut;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.alive || p.kind !== kind) continue;
      if (now - p.t0 >= p.life) {
        p.alive = false;
        continue;
      }
      puffAtInto(p, now, out);
      if (out.a <= 0.01) continue;
      if (out.x + out.r < vis.x0 || out.x - out.r > vis.x1 || out.y + out.r < vis.y0 || out.y - out.r > vis.y1) continue;
      ctx.globalAlpha = out.a;
      ctx.drawImage(img, out.x - out.r, out.y - out.r, out.r * 2, out.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  private drawPendingOrders(
    ctx: CanvasRenderingContext2D,
    state: ClientState,
    orders: OrderTracker,
    sel: { units: Set<number> },
    now: number,
  ): void {
    const routes = orders.getRegimentRoutes(sel.units, state);
    if (routes.length === 0) return;
    ctx.save();
    ctx.font = 'bold 9px system-ui, sans-serif';
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i];
      let prev = worldToPx(r.anchorX, r.anchorY);
      const multi = r.waypoints.length > 1;
      for (let k = 0; k < r.waypoints.length; k++) {
        const wp = r.waypoints[k];
        const next = worldToPx(wp.x, wp.y);
        const col =
          wp.kind === 'attack'
            ? 'rgba(255, 92, 92, 0.85)'
            : wp.kind === 'amove'
              ? 'rgba(255, 168, 76, 0.85)'
              : wp.kind === 'gather'
                ? 'rgba(255, 226, 122, 0.85)'
                : wp.kind === 'build'
                  ? 'rgba(90, 176, 255, 0.85)'
                  : 'rgba(125, 255, 138, 0.78)';
        ctx.strokeStyle = col;
        ctx.lineWidth = k === 0 ? 1.5 : 1.1;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -(now / 80);
        ctx.beginPath();
        ctx.moveTo(prev.px, prev.py);
        ctx.lineTo(next.px, next.py);
        ctx.stroke();
        ctx.setLineDash([]);

        if (wp.kind === 'attack') {
          ellipse(ctx, next.px, next.py, 7, 3.5, null, col, 1.5);
          line(ctx, next.px - 5, next.py, next.px + 5, next.py, col, 1.2);
          line(ctx, next.px, next.py - 3, next.px, next.py + 3, col, 1.2);
        } else if (wp.kind === 'amove') {
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(next.px, next.py - 4);
          ctx.lineTo(next.px + 6, next.py);
          ctx.lineTo(next.px, next.py + 4);
          ctx.lineTo(next.px - 6, next.py);
          ctx.closePath();
          ctx.stroke();
        } else {
          ellipse(ctx, next.px, next.py, 4.5, 2.3, null, col, 1.3);
        }

        if (wp.spots && wp.spots.length > 0 && k === r.waypoints.length - 1) {
          for (let sIdx = 0; sIdx < wp.spots.length; sIdx++) {
            const sp = worldToPx(wp.spots[sIdx].x, wp.spots[sIdx].y);
            ctx.fillStyle = 'rgba(125,255,138,0.28)';
            ctx.fillRect(sp.px - 2, sp.py - 1, 4, 2);
          }
        }

        if (multi) {
          ctx.fillStyle = 'rgba(14,11,8,0.85)';
          ctx.fillRect(next.px + 5, next.py - 11, 10, 11);
          ctx.fillStyle = '#f6efe0';
          ctx.fillText(String(k + 1), next.px + 7, next.py - 2.5);
        }
        prev = next;
      }
    }
    ctx.restore();
  }

  private drawFactionCrest(ctx: CanvasRenderingContext2D, x: number, y: number, faction: FactionId): void {
    ctx.fillStyle = '#ffe999';
    ctx.strokeStyle = '#ffe999';
    ctx.lineWidth = 0.9;
    switch (faction) {
      case 'romans':
        // Aquila diamond
        ctx.beginPath();
        ctx.moveTo(x, y - 2.4);
        ctx.lineTo(x + 2, y);
        ctx.lineTo(x, y + 2.4);
        ctx.lineTo(x - 2, y);
        ctx.closePath();
        ctx.fill();
        break;
      case 'mongols':
        // Crescent bow
        ctx.beginPath();
        ctx.arc(x + 0.6, y, 2.1, Math.PI * 0.45, Math.PI * 1.55);
        ctx.stroke();
        break;
      case 'gauls':
        // Three-dot triskelion
        ctx.fillRect(x - 0.7, y - 2, 1.4, 1.4);
        ctx.fillRect(x - 1.8, y + 0.5, 1.4, 1.4);
        ctx.fillRect(x + 0.4, y + 0.5, 1.4, 1.4);
        break;
      case 'germans':
        // War cross
        ctx.fillRect(x - 0.6, y - 2.2, 1.2, 4.4);
        ctx.fillRect(x - 2, y - 0.6, 4, 1.2);
        break;
      case 'visigoths':
        // Crown 3-point
        ctx.beginPath();
        ctx.moveTo(x - 2, y + 1.5);
        ctx.lineTo(x - 2, y - 1.2);
        ctx.lineTo(x, y);
        ctx.lineTo(x + 2, y - 1.2);
        ctx.lineTo(x + 2, y + 1.5);
        ctx.closePath();
        ctx.fill();
        break;
      case 'ostrogoths':
        // Lance point
        ctx.beginPath();
        ctx.moveTo(x, y - 2.6);
        ctx.lineTo(x + 1.8, y + 1.8);
        ctx.lineTo(x - 1.8, y + 1.8);
        ctx.closePath();
        ctx.fill();
        break;
      case 'vikings':
        // Twin rune chevron
        ctx.beginPath();
        ctx.moveTo(x - 1.6, y - 2);
        ctx.lineTo(x + 1.4, y);
        ctx.lineTo(x - 1.6, y + 2);
        ctx.stroke();
        break;
    }
  }

  /** Ground rings that tell whose soldier is whose: one stroked path per relation, never per unit. */
  private drawRelationMarks(
    ctx: CanvasRenderingContext2D,
    state: ClientState,
    list: Drawable[],
    sel: { units: Set<number> },
    zoom: number,
  ): void {
    if (state.spectator || zoom < MARKS_MIN_ZOOM) return;
    const spots = this.relationSpots;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.k !== 'unit') continue;
      const u = d.cu!.v;
      if (u.dn || sel.units.has(u.id)) continue; // the selection ring already says whose he is
      const rel = state.relationTo(u.owner);
      if (rel !== 'own') spots[rel].push(d.px, d.py, UNIT_LOOK[u.type].ring);
    }
    for (const rel of MARKED_RELATIONS) {
      const s = spots[rel];
      const mark = relationMark(rel, false);
      if (!s.length || !mark) continue;
      ctx.setLineDash(mark.dash);
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < s.length; i += 3) {
        const x = s[i], y = s[i + 1], r = s[i + 2];
        ctx.moveTo(x + r, y);
        ctx.ellipse(x, y, r, r / 2, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
      s.length = 0;
    }
    ctx.setLineDash([]);
  }

  private drawStandards(
    ctx: CanvasRenderingContext2D,
    state: ClientState,
    list: Drawable[],
    sel: { units: Set<number> },
    now: number,
    zoom: number,
    groupOf: ((id: number) => number | null) | null = null,
  ): void {
    this.regMap.clear();
    let poolIdx = 0;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.k !== 'unit') continue;
      const cu = d.cu!;
      const u = cu.v;
      if (!u.rg) continue;
      const rg = u.rg;
      const top = d.py - unitTop(u.type, state.faction(u.owner));
      let r = this.regMap.get(rg);
      if (!r) {
        r = this.regPool[poolIdx];
        if (!r) {
          r = {
            xs: 0, ys: 0, wxSum: 0, wySum: 0, top: Infinity, n: 0, hp: 0, mo: 0, st: 0, stCount: 0,
            rout: 0, owner: u.owner, chosen: false, type: u.type, wall: false,
            shattered: false, charging: false, fighting: false, guard: false, rank: 0, groupNum: null, fxSum: 0, fySum: 0,
          };
          this.regPool.push(r);
        } else {
          r.xs = 0; r.ys = 0; r.wxSum = 0; r.wySum = 0; r.top = Infinity; r.n = 0; r.hp = 0; r.mo = 0; r.st = 0; r.stCount = 0;
          r.rout = 0; r.owner = u.owner; r.chosen = false; r.type = u.type; r.wall = false;
          r.shattered = false; r.charging = false; r.fighting = false; r.guard = false; r.rank = 0; r.groupNum = null; r.fxSum = 0; r.fySum = 0;
        }
        poolIdx++;
        this.regMap.set(rg, r);
      }
      if (u.sw) r.wall = true;
      if (u.sh) r.shattered = true;
      if (u.guard) r.guard = true;
      if (u.rank && u.rank > r.rank) r.rank = u.rank;
      if (u.state === 'attacking') r.fighting = true;
      if ((u.tf ?? 0) & TACTICAL_FLAGS.charging) r.charging = true;
      if (groupOf && u.owner === state.you) {
        const g = groupOf(u.id);
        if (g !== null && (r.groupNum === null || g < r.groupNum)) r.groupNum = g;
      }
      r.xs += d.px;
      r.ys += d.py;
      r.wxSum += d.x;
      r.wySum += d.y;
      r.fxSum += Math.cos(d.face);
      r.fySum += Math.sin(d.face);
      r.top = Math.min(r.top, top);
      r.n++;
      r.hp += u.hp / state.statsOf(u.owner, u.type).hp;
      r.mo += (u.morale ?? 100) / 100;
      if (u.st !== undefined) {
        r.st += u.st / 100;
        r.stCount++;
      }
      if (u.rout) r.rout++;
      if (sel.units.has(u.id)) r.chosen = true;
    }

    const detailZoom = zoom >= 0.65;

    // Facing chevron on selected regiments so troop orientation is unmistakable
    for (const r of this.regMap.values()) {
      if (r.n < 2 || !r.chosen) continue;
      const fLen = Math.hypot(r.fxSum, r.fySum);
      if (fLen < 0.05) continue;
      const wx = r.wxSum / r.n;
      const wy = r.wySum / r.n;
      const fx = r.fxSum / fLen;
      const fy = r.fySum / fLen;
      const c = worldToPx(wx, wy);
      const tip = worldToPx(wx + fx * 1.45, wy + fy * 1.45);
      const dx = tip.px - c.px;
      const dy = tip.py - c.py;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;
      ctx.beginPath();
      ctx.moveTo(tip.px - ux * 5 + px * 5, tip.py - uy * 5 + py * 3.5);
      ctx.lineTo(tip.px, tip.py);
      ctx.lineTo(tip.px - ux * 5 - px * 5, tip.py - uy * 5 - py * 3.5);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = 3.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 226, 122, 0.95)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.font = 'bold 7px system-ui, sans-serif';
    for (const r of this.regMap.values()) {
      if (r.n < 2) continue;
      const showDetails = r.chosen || detailZoom;
      const x = r.xs / r.n, y = r.top - 10;
      const color = state.color(r.owner);
      const faction = state.faction(r.owner);
      const routing = r.rout * 2 >= r.n;
      ctx.fillStyle = '#3b2a1a';
      ctx.fillRect(x - 0.75, y - 16, 1.5, 18);
      const wave = Math.sin(now / 260 + r.xs) * 1.2;
      ctx.fillStyle = routing ? '#f4f1e8' : color;
      ctx.beginPath();
      ctx.moveTo(x + 0.75, y - 16);
      ctx.lineTo(x + 17, y - 15 + wave);
      ctx.lineTo(x + 17, y - 7 + wave);
      ctx.lineTo(x + 0.75, y - 8);
      ctx.closePath();
      ctx.fill();
      // Another player's standard is edged like their ground rings (enemy, ally or at peace).
      const mark = r.chosen ? null : relationMark(state.relationTo(r.owner), state.spectator);
      ctx.strokeStyle = r.chosen ? '#ffffff' : mark ? mark.color : 'rgba(0,0,0,0.6)';
      ctx.lineWidth = r.chosen || mark ? 1.3 : 0.8;
      if (mark) ctx.setLineDash(mark.dash);
      ctx.stroke();
      if (mark) ctx.setLineDash([]);

      if (showDetails && !routing) {
        // Faction crest stripe along pole edge
        ctx.fillStyle = 'rgba(18, 14, 10, 0.55)';
        ctx.fillRect(x + 0.8, y - 15.6, 5.5, 7.6);
        this.drawFactionCrest(ctx, x + 3.5, y - 11.8, faction);
      }

      ctx.fillStyle = routing ? '#b02020' : '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(routing ? `${r.n}!` : String(r.n), showDetails && !routing ? x + 11.5 : x + 9, y - 9.3 + wave * 0.5);
      ctx.textAlign = 'start';

      const hpFrac = Math.max(0, Math.min(1, r.hp / r.n));
      const moFrac = Math.max(0, Math.min(1, r.mo / r.n));
      const wavering = !routing && moFrac < 0.45;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x - 8, y + 3, 18, 2.2);
      ctx.fillRect(x - 8, y + 6, 18, 2.2);
      ctx.fillStyle = '#3fb04f';
      ctx.fillRect(x - 8, y + 3, 18 * hpFrac, 2.2);
      ctx.fillStyle = wavering ? '#ff9f43' : '#5ab0ff';
      ctx.fillRect(x - 8, y + 6, 18 * moFrac, 2.2);

      if (wavering && showDetails) {
        const pulse = 0.55 + 0.45 * Math.sin(now / 160);
        ctx.strokeStyle = `rgba(255, 168, 68, ${pulse})`;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x - 0.5, y - 17, 19, 10.5);
      }

      if (r.stCount > 0 && (r.chosen || (detailZoom && r.st / r.stCount < 0.65))) {
        const stFrac = Math.max(0, Math.min(1, r.st / r.stCount));
        const lowStamina = stFrac < 0.25;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x - 8, y + 9, 18, 1.8);
        ctx.fillStyle = lowStamina ? '#ff7b3b' : '#e8c547';
        ctx.fillRect(x - 8, y + 9, 18 * stFrac, 1.8);
        if (lowStamina && showDetails) {
          ctx.fillStyle = '#ff7b3b';
          ctx.fillText('!', x + 11.5, y + 11.2);
        }
      }

      if (r.groupNum !== null) {
        ctx.fillStyle = '#18120c';
        ctx.fillRect(x - 9.5, y - 16.5, 7, 8);
        ctx.strokeStyle = '#f0c14b';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(x - 9.5, y - 16.5, 7, 8);
        ctx.fillStyle = '#ffe27a';
        ctx.textAlign = 'center';
        ctx.fillText(String(r.groupNum), x - 6, y - 10);
        ctx.textAlign = 'start';
      }

      if (showDetails && r.rank > 0) {
        const ranks = Math.min(3, r.rank);
        ctx.strokeStyle = '#f0c14b';
        ctx.lineWidth = 1.2;
        for (let k = 0; k < ranks; k++) {
          const cy = y - 15 - k * 2.5;
          ctx.beginPath();
          ctx.moveTo(x - 3, cy);
          ctx.lineTo(x, cy - 2);
          ctx.lineTo(x + 3, cy);
          ctx.stroke();
        }
      }

      if (r.wall && showDetails) {
        ctx.fillStyle = '#c9a24a';
        ctx.strokeStyle = '#3b2a1a';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.ellipse(x - 5.5, y - 10, 3, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (r.guard && (r.chosen || zoom >= 0.72)) {
        // Hold-position lock pip beside pole
        ctx.fillStyle = '#78b8f0';
        ctx.strokeStyle = '#14181e';
        ctx.lineWidth = 0.7;
        ctx.fillRect(x - 7, y - 4, 4, 4);
        ctx.strokeRect(x - 7, y - 4, 4, 4);
      }
      if (r.fighting && showDetails && !routing) {
        // Crossed-blades spark beside flag indicating active melee/combat engagement
        ctx.strokeStyle = '#ff6b5b';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x + 19, y - 5);
        ctx.lineTo(x + 23, y - 1);
        ctx.moveTo(x + 23, y - 5);
        ctx.lineTo(x + 19, y - 1);
        ctx.stroke();
      }
      if (r.charging && showDetails) {
        // Double speed streaks ahead of banner cloth
        ctx.strokeStyle = '#ffe27a';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x + 19, y - 13.5 + wave);
        ctx.lineTo(x + 21.5, y - 11.5 + wave);
        ctx.lineTo(x + 19, y - 9.5 + wave);
        ctx.moveTo(x + 22, y - 13.5 + wave);
        ctx.lineTo(x + 24.5, y - 11.5 + wave);
        ctx.lineTo(x + 22, y - 9.5 + wave);
        ctx.stroke();
      }
      if (routing && showDetails) {
        // Retreat double-chevron tail marker
        ctx.strokeStyle = '#ff6b5b';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x + 21, y - 13.5 + wave);
        ctx.lineTo(x + 18.5, y - 11.5 + wave);
        ctx.lineTo(x + 21, y - 9.5 + wave);
        ctx.stroke();
      }
      if (r.shattered) {
        ctx.fillStyle = 'rgba(30,20,10,0.88)';
        ctx.beginPath();
        ctx.moveTo(x + 17, y - 15 + wave);
        ctx.lineTo(x + 11, y - 11 + wave);
        ctx.lineTo(x + 17, y - 7 + wave);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  /** Look of a shot: the shooter's sheet may declare its own projectile. */
  private shotLook(state: ClientState, fx: Effect): ProjectileLook {
    if (!fx.by || fx.e.k !== 'shot') return fx.look ?? projectileFor(undefined, fx.e.k === 'shot' ? fx.e.s : 0);
    return projectileFor(fx.by.type, fx.e.s, sheetProjectile(state.faction(fx.by.owner), fx.by.type));
  }

  private drawStuckArrows(ctx: CanvasRenderingContext2D, now: number, vis: { x0: number; y0: number; x1: number; y1: number }): void {
    if (!this.stuck.length) return;
    compactInPlace(this.stuck, (a) => now - a.t0 < STUCK_MS);
    for (let i = 0; i < this.stuck.length; i++) {
      const a = this.stuck[i];
      const p = worldToPx(a.x, a.y);
      if (p.px + 12 < vis.x0 || p.px - 12 > vis.x1 || p.py + 6 < vis.y0 || p.py - 16 > vis.y1) continue;
      ctx.globalAlpha = Math.min(1, (STUCK_MS - (now - a.t0)) / 1500);
      drawStuck(ctx, a.look, p.px, p.py, a.ang);
    }
    ctx.globalAlpha = 1;
  }

  private drawEffects(ctx: CanvasRenderingContext2D, state: ClientState, now: number, vis: { x0: number; y0: number; x1: number; y1: number }): void {
    const maxStuck = this.quality.maxStuckArrows;
    for (let i = 0; i < state.effects.length; i++) {
      const fx = state.effects[i];
      const { e, t0 } = fx;
      if (e.k === 'shot' && now - t0 >= effectMs(e) && sticks(this.shotLook(state, fx))) {
        this.stuck.push({ x: e.x2 + (Math.random() - 0.5) * 0.5, y: e.y2 + (Math.random() - 0.5) * 0.5, ang: Math.atan2(e.y2 - e.y1, e.x2 - e.x1), t0: now, look: this.shotLook(state, fx) });
      }
    }
    if (this.stuck.length > maxStuck) {
      this.stuck.splice(0, this.stuck.length - maxStuck);
    }
    compactInPlace(state.effects, ({ e, t0 }) => now - t0 < effectMs(e));

    const inVis = (px: number, py: number, pad = 60) =>
      px + pad >= vis.x0 && px - pad <= vis.x1 && py + pad >= vis.y0 && py - pad <= vis.y1;

    for (let i = 0; i < state.effects.length; i++) {
      const item = state.effects[i];
      const { e, t0 } = item;
      const age = (now - t0) / effectMs(e);
      switch (e.k) {
        case 'shot': {
          const a = worldToPx(e.x1, e.y1), b = worldToPx(e.x2, e.y2);
          if (Math.max(a.px, b.px) + 20 < vis.x0 || Math.min(a.px, b.px) - 20 > vis.x1 || Math.max(a.py, b.py) + 20 < vis.y0 || Math.min(a.py, b.py) - 90 > vis.y1) break;
          if (e.s === 1) {
            const x = a.px + (b.px - a.px) * age, y = a.py - 14 + (b.py - a.py) * age;
            const ang = Math.atan2(b.py - a.py, b.px - a.px);
            ctx.strokeStyle = '#ffe27a';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x - Math.cos(ang) * 6, y - Math.sin(ang) * 6);
            ctx.lineTo(x, y);
            ctx.stroke();
            break;
          }
          const look = this.shotLook(state, item);
          if (look === 'shell' || look === 'stone') {
            if (age < BURST_FROM) {
              const k = age / BURST_FROM;
              const arc = flightArc(look, Math.hypot(b.px - a.px, b.py - a.py));
              const gx = a.px + (b.px - a.px) * k, gy = a.py + (b.py - a.py) * k;
              ctx.globalAlpha = 0.18 + 0.2 * k;
              ellipse(ctx, gx, gy, 3, 1.5, '#000');
              ctx.globalAlpha = 1;
              const y = a.py - 16 + (b.py - 10 - (a.py - 16)) * k - Math.sin(k * Math.PI) * arc;
              if (look === 'stone') {
                ellipse(ctx, gx, y, 3.4, 3, '#8d877c', '#4b463f', 0.8);
              } else ellipse(ctx, gx, y, 2.5, 2.5, '#2b2b2b');
            } else {
              if (!item.fx) {
                item.fx = true;
                // A stone throws up earth; a shell explodes.
                if (look === 'shell') this.particles.burst(b.px, b.py, 7, 'smoke', now, 1.1);
                this.particles.burst(b.px, b.py, look === 'stone' ? 9 : 5, 'dust', now, look === 'stone' ? 1.2 : 0.9);
              }
              if (look === 'shell') {
                const k = (age - BURST_FROM) / (1 - BURST_FROM);
                ctx.globalAlpha = 1 - k;
                ellipse(ctx, b.px, b.py - 8, 6 + k * 10, 4 + k * 7, '#ff9f43');
                ellipse(ctx, b.px, b.py - 8, 3 + k * 5, 2 + k * 4, '#ffe27a');
                ctx.globalAlpha = 1;
              }
            }
            break;
          }
          const arc = flightArc(look, Math.hypot(b.px - a.px, b.py - a.py));
          const x = a.px + (b.px - a.px) * age, y = a.py - 30 + (b.py - 12 - (a.py - 30)) * age - Math.sin(age * Math.PI) * arc;
          ctx.globalAlpha = 0.22;
          ctx.fillStyle = '#000';
          ctx.fillRect(x - 3, a.py + (b.py - a.py) * age - 0.5, 6, 1);
          ctx.globalAlpha = 1;
          const path = Math.atan2(b.py - 12 - (a.py - 30) - Math.cos(age * Math.PI) * Math.PI * arc, b.px - a.px);
          drawMissile(ctx, look, x, y, tumbleAngle(look, age, effectMs(e), path));
          break;
        }
        case 'hit': {
          const p = worldToPx(e.x, e.y);
          if (!inVis(p.px, p.py, 40)) break;
          if (e.c && !item.fx) {
            item.fx = true;
            this.shakeAt = now;
            this.particles.burst(p.px, p.py, 6, 'dust', now, 0.8);
          }
          const spark = (now - t0) / EFFECT_MS.hit;
          if (spark < 1) {
            ctx.globalAlpha = 1 - spark;
            ctx.fillStyle = e.c ? '#ffb347' : e.b ? '#ffffff' : '#fff3b0';
            const n = e.c ? 8 : 4, spread = e.c ? 10 : 5, sz = e.c ? 3 : 2;
            for (let j = 0; j < n; j++) {
              const ang = j * ((Math.PI * 2) / n) + 0.4;
              ctx.fillRect(p.px + Math.cos(ang) * spread * (0.5 + spark) - 1, p.py - 14 + Math.sin(ang) * spread * (0.5 + spark) - 1, sz, sz);
            }
            ctx.globalAlpha = 1;
          }
          if (e.fl) {
            const a2 = age;
            ctx.globalAlpha = 1 - a2;
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(0,0,0,0.75)';
            const text = e.fl === 2 ? 'Rear!' : 'Flank!';
            ctx.strokeText(text, p.px, p.py - 34 - a2 * 14);
            ctx.fillStyle = e.fl === 2 ? '#ff6b5b' : '#ffb347';
            ctx.fillText(text, p.px, p.py - 34 - a2 * 14);
            ctx.textAlign = 'start';
            ctx.globalAlpha = 1;
          }
          break;
        }
        case 'rank': {
          const p = worldToPx(e.x, e.y);
          if (!inVis(p.px, p.py, 50)) break;
          const y = p.py - 40 - age * 22;
          ctx.globalAlpha = Math.min(1, (1 - age) * 2);
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          const text = `▲ ${RANK_NAMES[e.r] ?? 'Veteran'}!`;
          ctx.strokeText(text, p.px, y);
          ctx.fillStyle = '#f0c14b';
          ctx.fillText(text, p.px, y);
          ctx.textAlign = 'start';
          ctx.globalAlpha = 1;
          break;
        }
        case 'ability': {
          const p = worldToPx(e.x, e.y);
          const r = e.r * 32 * Math.SQRT2 * (0.25 + age * 0.75);
          if (!inVis(p.px, p.py, r + 20)) break;
          ctx.globalAlpha = 1 - age;
          ctx.strokeStyle = e.a === 1 ? '#ffc83c' : '#6eb4ff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(p.px, p.py, r, r / 2, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          const text = e.a === 1 ? 'Inspire!' : 'Hold the line!';
          ctx.strokeText(text, p.px, p.py - 44 - age * 12);
          ctx.fillStyle = e.a === 1 ? '#ffd76a' : '#9fd0ff';
          ctx.fillText(text, p.px, p.py - 44 - age * 12);
          ctx.textAlign = 'start';
          ctx.globalAlpha = 1;
          break;
        }
        case 'death': {
          const p = worldToPx(e.x, e.y);
          if (!inVis(p.px, p.py, 24)) break;
          ctx.globalAlpha = 0.8 * (1 - age);
          ellipse(ctx, p.px, p.py - 4 - age * 10, 6 + age * 8, 4 + age * 5, '#9a9a9a');
          ctx.globalAlpha = 1;
          break;
        }
        case 'gain': {
          if (e.o !== state.you) break;
          const p = worldToPx(e.x, e.y);
          if (!inVis(p.px, p.py, 40)) break;
          const y = p.py - 30 - age * 26;
          ctx.globalAlpha = Math.min(1, (1 - age) * 2);
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          const text = `+${e.n} ×${CREW_BONUS}`;
          ctx.strokeText(text, p.px, y);
          const r = RESOURCE_TYPES[e.r];
          ctx.fillStyle = r === 'wood' ? '#e0a860' : r === 'metal' ? '#b8d0ea' : RESOURCE_COLORS[r];
          ctx.fillText(text, p.px, y);
          ctx.textAlign = 'start';
          ctx.globalAlpha = 1;
          break;
        }
        case 'destroyed': {
          const p = worldToPx(e.x, e.y);
          if (!inVis(p.px, p.py, 80)) break;
          if (!item.fx) {
            item.fx = true;
            this.particles.burst(p.px, p.py - 6, 12, 'dust', now, 1.6 + e.size * 0.3);
          }
          ctx.globalAlpha = 0.7 * (1 - age);
          for (let j = 0; j < 5; j++) {
            const ang = (j / 5) * Math.PI * 2;
            const r = 8 + age * 14 * e.size;
            ellipse(ctx, p.px + Math.cos(ang) * r, p.py - 10 - age * 20 + Math.sin(ang) * r * 0.5, 10 + age * 10, 7 + age * 7, '#7d6a55');
          }
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
  }
}
