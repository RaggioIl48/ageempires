// Tactical Warfare 2.0 — adapter from the official match to the experimental core (INACTIVE).
//
// Nothing in the official server calls this. It shows the one seam an integration would need: a
// read-only snapshot of the world (units, heights, walkable ground) turned into a ScenarioSpec the
// core can run. It reads through a structural view, so the core imports nothing from server/src/sim
// and the official World, protocol and saved data stay untouched.
//
// Mapping:
//   - Soldiers of the same official regiment (`reg`) become one tactical regiment; loose soldiers of
//     one owner and type standing together are grouped the same way.
//   - Men = soldiers; morale, stamina and facing are the group's means; files come from how wide
//     the group stands across its facing; the official shield wall maps to `shield_wall`.
//   - Ground: water, mountains and solid tiles (buildings, resources) are blocked; levels are copied.
//   - Workers and siege engines are left out (the core has no model for them yet).

import { TILE_GRASS, UNIT_DEFS, type UnitType } from '../../../shared/data.ts';
import { FORMATIONS } from './formations.ts';
import type { Rect, RegimentSpec, ScenarioSpec, Side, TFormation, Vec } from './types.ts';

/** The fields the adapter reads from an official unit (a subset of server/src/sim/world.ts Unit). */
export interface UnitView {
  id: number;
  owner: number;
  type: UnitType;
  x: number;
  y: number;
  hp: number;
  fx: number;
  fy: number;
  reg: number;
  morale: number;
  stamina: number;
  routing: number;
  formation: string;
  wall: boolean;
}

/** The fields the adapter reads from the official world. */
export interface WorldView {
  size: number;
  tiles: ArrayLike<number>;
  levels: ArrayLike<number>;
  solid: ArrayLike<number>;
  units: Map<number, UnitView> | Iterable<[number, UnitView]>;
}

export interface AdapterOptions {
  /** Which owners fight on which side; owners not listed are ignored. */
  sides: Record<number, Side>;
  /** The square of map to fight on (defaults to the whole map). */
  area?: Rect;
  defender?: Side;
  maxSeconds?: number;
  name?: string;
}

export interface AdaptedBattle {
  spec: ScenarioSpec;
  /** Official unit id → tactical regiment id, to map results back. */
  regimentOf: Map<number, string>;
  /** Top-left corner of the area in map tiles (scenario coordinates are relative to it). */
  origin: Vec;
}

/** Loose soldiers this close to a group of the same owner and type join it. */
const JOIN_DISTANCE = 3;

export function worldToScenario(world: WorldView, opts: AdapterOptions): AdaptedBattle {
  const area = opts.area ?? { x0: 0, y0: 0, x1: world.size, y1: world.size };
  const x0 = Math.max(0, Math.floor(area.x0)), y0 = Math.max(0, Math.floor(area.y0));
  const size = Math.max(1, Math.min(world.size - x0, world.size - y0, Math.ceil(Math.max(area.x1 - x0, area.y1 - y0))));

  // Ground.
  const levels: number[] = [], blocked: number[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y0 + y) * world.size + (x0 + x);
      levels.push(world.levels[i] ?? 0);
      blocked.push(world.tiles[i] !== TILE_GRASS || world.solid[i] ? 1 : 0);
    }

  // Soldiers → groups.
  const groups: { key: string; owner: number; type: UnitType; units: UnitView[] }[] = [];
  const byReg = new Map<number, (typeof groups)[number]>();
  const units = [...(world.units instanceof Map ? world.units.values() : [...world.units].map(([, u]) => u))].sort((a, b) => a.id - b.id);
  for (const u of units) {
    const side = opts.sides[u.owner];
    const def = UNIT_DEFS[u.type];
    if (!side || !def || u.hp <= 0 || def.category === 'worker' || def.category === 'siege') continue;
    if (u.x < x0 || u.y < y0 || u.x >= x0 + size || u.y >= y0 + size) continue;
    let g = u.reg > 0 ? byReg.get(u.reg) : groups.find((g) => !g.key.startsWith('reg') && g.owner === u.owner && g.type === u.type && near(g.units, u));
    if (!g) {
      g = { key: u.reg > 0 ? `reg${u.reg}` : `p${u.owner}-${u.type}-${u.id}`, owner: u.owner, type: u.type, units: [] };
      groups.push(g);
      if (u.reg > 0) byReg.set(u.reg, g);
    }
    g.units.push(u);
  }

  const regimentOf = new Map<number, string>();
  const regiments: RegimentSpec[] = groups.map((g) => {
    const n = g.units.length;
    const mean = (f: (u: UnitView) => number) => g.units.reduce((a, u) => a + f(u), 0) / n;
    const cx = mean((u) => u.x), cy = mean((u) => u.y);
    let fx = mean((u) => u.fx), fy = mean((u) => u.fy);
    if (Math.hypot(fx, fy) < 1e-6) [fx, fy] = [0, 1];
    const formation = toFormation(g.units);
    // How wide the group stands across its facing → men in the front rank.
    const across = g.units.map((u) => (u.x - cx) * -fy + (u.y - cy) * fx);
    const width = Math.max(...across) - Math.min(...across);
    const files = Math.max(1, Math.min(n, Math.round(width / FORMATIONS[formation].spacing) + 1));
    for (const u of g.units) regimentOf.set(u.id, g.key);
    return {
      id: g.key,
      side: opts.sides[g.owner],
      type: g.type,
      men: n,
      x: cx - x0,
      y: cy - y0,
      facing: (Math.atan2(fy, fx) * 180) / Math.PI,
      formation,
      files,
      morale: Math.round(mean((u) => (u.routing > 0 ? 0 : u.morale))),
      stamina: Math.round(mean((u) => u.stamina)),
      order: { kind: 'hold' },
    };
  });

  return {
    spec: {
      name: opts.name ?? 'adapted battle',
      description: 'A battle taken from a snapshot of an official match.',
      terrain: { size, tiles: { levels, blocked } },
      regiments,
      retreat: retreatPoints(regiments, size),
      maxSeconds: opts.maxSeconds ?? 300,
      defender: opts.defender,
    },
    regimentOf,
    origin: { x: x0, y: y0 },
  };
}

function near(units: UnitView[], u: UnitView): boolean {
  return units.some((o) => Math.hypot(o.x - u.x, o.y - u.y) <= JOIN_DISTANCE);
}

function toFormation(units: UnitView[]): TFormation {
  if (units.filter((u) => u.wall).length * 2 > units.length) return 'shield_wall';
  const f = units[0].formation;
  return f === 'column' || f === 'loose' ? f : 'line';
}

/** Each side runs away from the other: from its centre, straight away from the enemy's, to the map edge. */
function retreatPoints(regs: RegimentSpec[], size: number): Record<Side, Vec> {
  const centre = (s: Side) => {
    const mine = regs.filter((r) => r.side === s);
    if (!mine.length) return { x: size / 2, y: s === 1 ? 0 : size };
    return { x: mine.reduce((a, r) => a + r.x, 0) / mine.length, y: mine.reduce((a, r) => a + r.y, 0) / mine.length };
  };
  const a = centre(1), b = centre(2);
  const away = (p: Vec, q: Vec): Vec => {
    let dx = p.x - q.x, dy = p.y - q.y;
    const d = Math.hypot(dx, dy) || 1;
    [dx, dy] = [dx / d, dy / d];
    // Walk to the edge of the square.
    const t = Math.min(dx > 0 ? (size - 1 - p.x) / dx : dx < 0 ? -p.x / dx : Infinity, dy > 0 ? (size - 1 - p.y) / dy : dy < 0 ? -p.y / dy : Infinity);
    return { x: Math.max(0, Math.min(size - 1, p.x + dx * t)), y: Math.max(0, Math.min(size - 1, p.y + dy * t)) };
  };
  return { 1: away(a, b), 2: away(b, a) };
}
