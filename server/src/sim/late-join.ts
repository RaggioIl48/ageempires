import { BUILDING_DEFS, STARTING_UNITS, type NodeType } from '../../../shared/data.ts';
import { freeTilesAround, type Point, type World } from './world.ts';

const CITY_DISTANCE = 20;
const MILITARY_DISTANCE = 8;
const BATTLE_MARGIN = 6;
const HILL_DISTANCE = 10;
const RESOURCE_RANGE: Record<NodeType, number> = {
  tree: 26, berries: 26, stone: 42, metal: 42,
};

interface Site {
  center: Point;
  units: Point[];
}

const cardinal = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const;

function distancesToResource(world: World, open: Uint8Array, kind: NodeType, limit: number): Uint8Array {
  const size = world.size;
  const distance = new Uint8Array(open.length).fill(255);
  const queue = new Uint32Array(open.length);
  let tail = 0;
  const visit = (x: number, y: number, steps: number) => {
    if (!world.inBounds(x, y)) return;
    const i = y * size + x;
    if (!open[i] || distance[i] !== 255) return;
    distance[i] = steps;
    queue[tail++] = i;
  };
  for (const node of world.nodes.values()) {
    if (node.type !== kind || node.amount <= 0) continue;
    for (const [dx, dy] of cardinal) visit(node.tx + dx, node.ty + dy, 0);
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], steps = distance[i] + 1;
    if (steps > limit) continue;
    const x = i % size, y = Math.floor(i / size);
    for (const [dx, dy] of cardinal) visit(x + dx, y + dy, steps);
  }
  return distance;
}

/** A preference holds no terrain or resources. Every admission checks the live world. */
export function findLateJoinSite(world: World, preferred?: Point): Site | undefined {
  const size = world.size;
  const townSize = BUILDING_DEFS.town_center.size;
  const open = new Uint8Array(size * size);
  const busy = new Uint8Array(open.length);
  const danger = new Uint8Array(open.length);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (world.isFree(x, y)) open[y * size + x] = 1;
  if (!open.includes(1)) return undefined;

  const markDanger = (x: number, y: number, r: number) => {
    for (let ty = Math.max(0, Math.ceil(y - r)); ty <= Math.min(size - 1, Math.floor(y + r)); ty++)
      for (let tx = Math.max(0, Math.ceil(x - r)); tx <= Math.min(size - 1, Math.floor(x + r)); tx++)
        if ((tx - x) ** 2 + (ty - y) ** 2 <= r * r) danger[ty * size + tx] = 1;
  };
  for (const u of world.units.values()) {
    const x = Math.floor(u.x), y = Math.floor(u.y);
    if (world.inBounds(x, y)) busy[y * size + x] = 1;
    if (u.hp > 0 && u.type !== 'worker') markDanger(u.x, u.y, MILITARY_DISTANCE);
  }
  for (const b of world.battles) markDanger(b.x, b.y, b.r + BATTLE_MARGIN);
  for (const b of world.buildings.values())
    if (b.type === 'town_center') markDanger(b.tx + 1, b.ty + 1, CITY_DISTANCE);
  if (world.hill) markDanger(world.hill.x, world.hill.y, HILL_DISTANCE);

  const resources = (Object.keys(RESOURCE_RANGE) as NodeType[]).map((kind) => {
    const limit = RESOURCE_RANGE[kind];
    return { limit, field: distancesToResource(world, open, kind, limit) };
  });
  const clearance = (x: number, y: number) => {
    if (x < 2 || y < 2 || x + townSize > size || y + townSize > size || danger[y * size + x]) return false;
    // A walkable ring stays connected when the Town Center footprint becomes solid.
    for (let ty = y - 2; ty < y + townSize; ty++)
      for (let tx = x - 2; tx < x + townSize; tx++) {
        const i = ty * size + tx;
        if (!open[i] || busy[i]) return false;
      }
    return true;
  };
  const score = (x: number, y: number) => {
    const index = y * size + x;
    let total = 0;
    for (const { limit, field } of resources) {
      if (field[index] > limit) return Infinity;
      total += field[index];
    }
    return total;
  };

  let best = preferred && Number.isFinite(score(preferred.x, preferred.y)) && clearance(preferred.x, preferred.y)
    ? preferred
    : undefined;
  if (!best) {
    let bestScore = Infinity;
    for (let y = 2; y <= size - townSize; y++)
      for (let x = 2; x <= size - townSize; x++) {
        const cost = score(x, y);
        if (cost >= bestScore || !clearance(x, y)) continue;
        best = { x, y };
        bestScore = cost;
      }
  }
  if (!best) return undefined;

  const { x, y } = best;
  const units = freeTilesAround(world, x, y, STARTING_UNITS.length, (tx, ty) =>
    tx < x - 1 || ty < y - 1 || tx >= x - 1 + townSize || ty >= y - 1 + townSize,
  );
  return units.length === STARTING_UNITS.length ? { center: best, units } : undefined;
}
