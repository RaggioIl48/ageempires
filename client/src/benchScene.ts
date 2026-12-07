// Deterministic synthetic match scene used by preview.html?scene=1 and tools/bench-client.mjs
// to audit client rendering, terrain baking, fog, minimap, and memory across 100..1000 soldiers.

import { encodeBuilding, encodeEvent, encodeUnit } from '../../shared/codec.ts';
import {
  FACTION_ORDER,
  PLAYER_COLORS,
  TILE_GRASS,
  TILE_MOUNTAIN,
  TILE_WATER,
  type FactionId,
  type UnitType,
} from '../../shared/data.ts';
import type { BuildingView, DeltaMessage, GameEvent, PlayerView, ServerMessage, UnitView } from '../../shared/protocol.ts';
import { ClientState } from './state.ts';

export interface BenchSceneOptions {
  units: number;
  mapSize?: number;
  fog?: boolean;
  seed?: number;
}

export interface BenchActorMeta {
  id: number;
  baseX: number;
  baseY: number;
  angle: number;
  moving: boolean;
  ranged: boolean;
}

export interface BenchScene {
  state: ClientState;
  actors: BenchActorMeta[];
  tick: number;
}

function encodeRle(arr: Uint8Array): number[] {
  const out: number[] = [];
  if (arr.length === 0) return out;
  let cur = arr[0];
  let count = 1;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] === cur) count++;
    else {
      out.push(cur, count);
      cur = arr[i];
      count = 1;
    }
  }
  out.push(cur, count);
  return out;
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildBenchScene(opts: BenchSceneOptions): BenchScene {
  const size = opts.mapSize ?? 64;
  const fog = opts.fog !== false;
  const rand = lcg(opts.seed ?? 42);
  const tiles = new Uint8Array(size * size).fill(TILE_GRASS);
  const levels = new Uint8Array(size * size).fill(0);

  const cx = size / 2;
  const cy = size / 2;

  // Deterministic terrain: central hill, outer hills, winding river, mountain ridges.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const distCenter = Math.hypot(x - cx, y - cy);
      if (distCenter < 7) levels[idx] = 3;
      else if (distCenter < 12) levels[idx] = 2;
      else if (distCenter < 17) levels[idx] = 1;

      // Diagonal river on one quadrant (kept clear of center hill)
      const riverLine = x * 0.65 + 8 + Math.sin(x * 0.25) * 2.2;
      if (Math.abs(y - riverLine) < 1.9 && distCenter > 13 && x > 4 && x < size - 4) {
        tiles[idx] = TILE_WATER;
        levels[idx] = 0;
        continue;
      }

      // Corner hills & mountains
      const cornerDist = Math.min(
        Math.hypot(x - 10, y - 10),
        Math.hypot(x - (size - 11), y - 10),
        Math.hypot(x - 10, y - (size - 11)),
        Math.hypot(x - (size - 11), y - (size - 11)),
      );
      if (cornerDist < 6) levels[idx] = Math.max(levels[idx], 2);
      else if (cornerDist < 9) levels[idx] = Math.max(levels[idx], 1);

      if ((x < 5 || x >= size - 5) && (y > size * 0.4 && y < size * 0.6) && rand() < 0.55) {
        tiles[idx] = TILE_MOUNTAIN;
        levels[idx] = 2;
      }
    }
  }

  const players: PlayerView[] = [];
  for (let i = 0; i < 8; i++) {
    const faction: FactionId = FACTION_ORDER[i % FACTION_ORDER.length];
    players.push({
      id: i + 1,
      name: `Player ${i + 1}`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length],
      faction,
      connected: true,
    });
  }

  const nodes: number[] = [];
  let nodeId = 1;
  const occupied = new Set<number>();
  const markOcc = (tx: number, ty: number, s = 1) => {
    for (let dy = 0; dy < s; dy++) {
      for (let dx = 0; dx < s; dx++) occupied.add((ty + dy) * size + (tx + dx));
    }
  };

  // Player cities in a ring around the center
  const buildings: BuildingView[] = [];
  let bId = 1000;
  for (let i = 0; i < 8; i++) {
    const owner = i + 1;
    const ang = (i / 8) * Math.PI * 2;
    const bx = Math.max(4, Math.min(size - 10, Math.round(cx + Math.cos(ang) * (size * 0.32))));
    const by = Math.max(4, Math.min(size - 10, Math.round(cy + Math.sin(ang) * (size * 0.32))));
    buildings.push({ id: bId++, owner, type: 'town_center', tx: bx, ty: by, hp: 2000, progress: 1 });
    markOcc(bx, by, 3);
    const rx = Math.max(2, bx - 4);
    const ry = Math.max(2, by);
    buildings.push({ id: bId++, owner, type: 'barracks', tx: rx, ty: ry, hp: 1200, progress: 1 });
    markOcc(rx, ry, 3);
    const sx = Math.min(size - 4, bx + 4);
    buildings.push({ id: bId++, owner, type: 'house', tx: sx, ty: by, hp: 550, progress: 1 });
    markOcc(sx, by, 2);
    // Wall + gate line
    const wy = Math.min(size - 2, by + 4);
    for (let wx = bx; wx < Math.min(size - 2, bx + 5); wx++) {
      const kind = wx === bx + 2 ? 'gate' : 'wall';
      if (!occupied.has(wy * size + wx) && tiles[wy * size + wx] === TILE_GRASS) {
        buildings.push({ id: bId++, owner, type: kind, tx: wx, ty: wy, hp: 700, progress: 1 });
        markOcc(wx, wy, 1);
      }
    }
  }

  // Forests, berry bushes, stone quarries, metal veins
  for (let i = 0; i < 160; i++) {
    const tx = Math.floor(2 + rand() * (size - 4));
    const ty = Math.floor(2 + rand() * (size - 4));
    const idx = ty * size + tx;
    if (tiles[idx] !== TILE_GRASS || occupied.has(idx)) continue;
    markOcc(tx, ty, 1);
    const kind = i % 10 === 0 ? 2 : i % 10 === 1 ? 3 : i % 10 === 2 ? 1 : 0; // tree=0, berries=1, stone=2, metal=3
    const amount = kind === 0 ? 100 : kind === 1 ? 150 : 400;
    nodes.push(nodeId++, kind, tx, ty, amount);
  }

  const state = new ClientState();
  const welcome: ServerMessage = {
    t: 'welcome',
    you: 1,
    map: {
      size,
      tilesRle: encodeRle(tiles),
      levelsRle: encodeRle(levels),
    },
    players,
    nodes,
    settings: {
      maxPlayers: 8,
      mapSize: 'normal',
      durationMin: 20,
      diplomacy: 'free',
      chat: true,
      fog,
      battlePause: 0,
      maxEra: 2,
      quiz: 'off',
    },
  };
  state.apply(welcome, 0);

  const unitTypes: UnitType[] = ['spearman', 'swordsman', 'archer', 'knight', 'legionary', 'horse_archer'];
  const unitViews: UnitView[] = [];
  const actors: BenchActorMeta[] = [];
  const regSize = 6;
  let uId = 1;
  let rgId = 1;

  for (let i = 0; i < opts.units; i++) {
    if (i > 0 && i % regSize === 0) rgId++;
    const owner = (Math.floor(i / regSize) % 8) + 1;
    const type = unitTypes[Math.floor(i / regSize) % unitTypes.length];
    const regIdx = Math.floor(i / regSize);
    const slot = i % regSize;
    // Place regiments in a visible central battle + surrounding patrols
    const ring = regIdx < Math.ceil((opts.units * 0.6) / regSize) ? 6 + (regIdx % 5) * 2.1 : 13 + (regIdx % 4) * 2.5;
    const baseAng = (regIdx * 0.72) % (Math.PI * 2);
    const rx = Math.max(3, Math.min(size - 3, cx + Math.cos(baseAng) * ring + (slot % 3 - 1) * 0.65));
    const ry = Math.max(3, Math.min(size - 3, cy + Math.sin(baseAng) * ring + (Math.floor(slot / 3) - 0.5) * 0.65));
    const mode = regIdx % 3; // 0 = marching, 1 = attacking, 2 = idle/guard
    const ranged = type === 'archer' || type === 'horse_archer';
    const uv: UnitView = {
      id: uId,
      owner,
      type,
      x: rx,
      y: ry,
      hp: 55,
      state: mode === 1 ? 'attacking' : mode === 0 ? 'moving' : 'idle',
      ...(mode === 0 ? { walk: 1 as const } : {}),
      ...(mode === 1 ? { sk: 1 } : {}),
      fc: (regIdx + slot) % 8,
      rg: rgId,
      ...(mode === 1 ? { morale: 70, st: 75 } : {}),
      ...(type === 'spearman' && mode === 2 ? { sw: 1 as const } : {}),
      ...(ranged ? { am: 80 } : {}),
      ...(regIdx % 5 === 0 ? { rank: 1 + (regIdx % 2) } : {}),
    };
    unitViews.push(uv);
    actors.push({
      id: uId,
      baseX: rx,
      baseY: ry,
      angle: baseAng + Math.PI / 2,
      moving: mode === 0,
      ranged,
    });
    uId++;
  }

  const delta: DeltaMessage = {
    t: 'd',
    k: 1,
    u: unitViews.map(encodeUnit),
    b: buildings.map(encodeBuilding),
    pt: players.flatMap((p) => [p.id, 2, '0']),
    eco: {
      resources: { food: 420, wood: 360, stone: 210, metal: 185 },
      pop: Math.min(60, Math.ceil(opts.units / 8)),
      popCap: 60,
      units: Math.ceil(opts.units / 8),
      unitCap: 300,
      workers: { food: 4, wood: 3, stone: 2, metal: 1, idle: 1, other: 0 },
      perMinute: { food: 180, wood: 140, stone: 85, metal: 70 },
    },
    clk: [320, 1200],
    vic: {
      hill: { x: cx, y: cy, r: 5, holder: 1, contested: 0, need: 300, held: [[1, 45]] },
      defeated: [],
    },
  };
  state.apply(delta, 100);
  // Seed one more delta so interpolation history has 2 points.
  state.apply({ t: 'd', k: 2, p: actors.flatMap((a) => [a.id, Math.round(a.baseX * 100), Math.round(a.baseY * 100)]) }, 200);
  state.updateVision(1000);

  return { state, actors, tick: 2 };
}

export function stepBenchScene(scene: BenchScene, now: number): void {
  scene.tick++;
  const p: number[] = [];
  const e: GameEvent[] = [];
  const t = scene.tick * 0.1;
  for (let i = 0; i < scene.actors.length; i++) {
    const a = scene.actors[i];
    if (!a.moving) continue;
    const x = a.baseX + Math.cos(a.angle + t * 0.35) * 1.4;
    const y = a.baseY + Math.sin(a.angle + t * 0.35) * 1.4;
    p.push(a.id, Math.round(x * 100), Math.round(y * 100));
  }
  // Emit a bounded stream of combat effects so projectiles/hits/dust stay active
  if (scene.tick % 2 === 0 && scene.actors.length >= 4) {
    const stride = Math.max(1, Math.floor(scene.actors.length / 8));
    for (let i = 0; i < scene.actors.length; i += stride) {
      const a = scene.actors[i];
      if (a.ranged) {
        e.push({ k: 'shot', x1: a.baseX, y1: a.baseY, x2: a.baseX + 2.5, y2: a.baseY + 1.5 });
      } else {
        e.push({ k: 'hit', x: a.baseX + 0.4, y: a.baseY + 0.3, ...(i % 3 === 0 ? { c: 1 as const } : {}) });
      }
      if (e.length >= 8) break;
    }
  }
  scene.state.apply(
    {
      t: 'd',
      k: scene.tick,
      p,
      ...(e.length ? { e: e.map(encodeEvent) } : {}),
    },
    now,
  );
  scene.state.updateVision(now);
}
