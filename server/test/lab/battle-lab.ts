// Battle laboratory (Battle Engine 2.0): reproducible battles on the real engine.
//
// An arena is an empty, flat map with one Town Center per side in opposite corners (far from the
// fight, so fleeing troops have a home). Scenarios place regiments in formation, shape the terrain
// (hills, mountains, forests), give real commands through Game.enqueue and run the simulation.
// The engine is deterministic (seeded RNG), so the same scenario always gives the same result.

import { TILE_MOUNTAIN, UNIT_DEFS, type FactionId, type UnitType } from '../../../shared/data.ts';
import { Game } from '../../src/sim/game.ts';
import { isRouting } from '../../src/sim/morale.ts';
import { World, type Unit } from '../../src/sim/world.ts';

export interface Arena {
  game: Game;
  world: World;
}

/** Empty flat arena with the laboratory counters on. */
export function arena(size = 64, factions: [FactionId, FactionId] = ['romans', 'romans']): Arena {
  const w = new World(size);
  w.addPlayer(1, 'Blue', '#2f6fd6', { x: 3, y: 3 }, factions[0]);
  w.addPlayer(2, 'Red', '#d63a2f', { x: size - 4, y: size - 4 }, factions[1]);
  w.addBuilding('town_center', 1, 1, 1);
  w.addBuilding('town_center', 2, size - 4, size - 4);
  w.lab = new Map();
  return { game: new Game(w), world: w };
}

let nextReg = 9000;

/**
 * A regiment in rows of `cols`, centred on (cx, cy) and facing (fx, fy). Spacing matches the
 * formation geometry (0.9 tiles). Returns its soldiers.
 */
export function regiment(w: World, owner: number, type: UnitType, count: number, cx: number, cy: number, fx: number, fy: number, cols = 6): Unit[] {
  const len = Math.hypot(fx, fy) || 1;
  fx /= len;
  fy /= len;
  const rx = -fy, ry = fx, sp = 0.9, reg = nextReg++;
  const out: Unit[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols), k = Math.min(cols, count - row * cols), col = (i % cols) - (k - 1) / 2;
    const u = w.addUnit(type, owner, cx + (rx * col - fx * row) * sp, cy + (ry * col - fy * row) * sp);
    u.fx = fx;
    u.fy = fy;
    if (UNIT_DEFS[type].category !== 'worker' && !UNIT_DEFS[type].hero) u.reg = reg;
    out.push(u);
  }
  return out;
}

/** Raises a rectangle of tiles to a height level. */
export function hill(w: World, x0: number, y0: number, x1: number, y1: number, level: number): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.levels[y * w.size + x] = level;
  w.updateHeights();
}

/** Impassable mountain tiles in a rectangle. */
export function mountains(w: World, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) w.tiles[y * w.size + x] = TILE_MOUNTAIN;
}

/** Trees on every other tile of a rectangle (a walkable wood). */
export function forest(w: World, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) w.addNode('tree', x, y);
}

/** Real player command: attack the nearest enemy of a formation (the engine spreads the attackers). */
export function charge(a: Arena, attackers: Unit[], target: Unit): void {
  a.game.enqueue(attackers[0].owner, { kind: 'attack', unitIds: attackers.map((u) => u.id), targetId: target.id });
}

/** Real player command: move in formation (optionally walking). */
export function move(a: Arena, units: Unit[], x: number, y: number, walk = false): void {
  a.game.enqueue(units[0].owner, { kind: 'move', unitIds: units.map((u) => u.id), x, y, formation: 'line', ...(walk ? { walk: true } : {}) });
}

export interface SideResult {
  start: number;
  alive: number;
  dead: number;
  /** Alive and fighting at the end (not routing). */
  steady: number;
  routing: number;
  routs: number;
  rallies: number;
  dmg: Record<'melee' | 'ranged' | 'charge' | 'trample' | 'splash', number>;
  charges: number;
  braced: number;
  /** Melee hits this side landed on an enemy flank / back. */
  flankHits: number;
  rearHits: number;
}

export interface LabResult {
  name: string;
  seconds: number;
  /** 1 or 2 when the other side has no steady soldier left; 0 when time ran out. */
  winner: 0 | 1 | 2;
  sides: Record<1 | 2, SideResult>;
  terrain: { forestCover: number; elevUp: number; elevDown: number };
  blocked: number;
  contactDenied: number;
  /** Simulation time (ms): total and average per step. */
  simMs: number;
  msPerStep: number;
}

const soldier = (u: Unit) => !['worker'].includes(UNIT_DEFS[u.type].category);

/**
 * Runs until one side has no steady soldier left (all dead or routing) or `maxSeconds` pass.
 * `each` runs before every step (for scripted events such as a General falling).
 * With `breakAt` an army is beaten when no more than that share of it is still steady (a broken army
 * with a few rallied stragglers does not keep the battle open).
 */
export function fight(a: Arena, name: string, sides: Record<1 | 2, Unit[]>, maxSeconds = 120, each?: (tick: number) => void, untilDecided = true, breakAt = 0): LabResult {
  const w = a.world;
  const ids: Record<1 | 2, Set<number>> = { 1: new Set(sides[1].map((u) => u.id)), 2: new Set(sides[2].map((u) => u.id)) };
  const steady = (s: 1 | 2) => [...ids[s]].filter((id) => {
    const u = w.units.get(id);
    return u && u.hp > 0 && soldier(u) && !isRouting(u);
  }).length;
  let steps = 0, ms = 0, winner: 0 | 1 | 2 = 0;
  for (; steps < maxSeconds * 10; steps++) {
    each?.(w.tick);
    const t0 = performance.now();
    a.game.step();
    ms += performance.now() - t0;
    const s1 = steady(1), s2 = steady(2);
    const out1 = s1 <= Math.floor(ids[1].size * breakAt), out2 = s2 <= Math.floor(ids[2].size * breakAt);
    if (untilDecided && (out1 || out2)) {
      winner = !out1 ? 1 : !out2 ? 2 : 0;
      steps++;
      break;
    }
  }
  if (!untilDecided) {
    const s1 = steady(1), s2 = steady(2);
    winner = s1 > 0 && s2 === 0 ? 1 : s2 > 0 && s1 === 0 ? 2 : 0;
  }
  const c = (k: string) => w.lab?.get(k) ?? 0;
  const side = (s: 1 | 2): SideResult => {
    const alive = [...ids[s]].map((id) => w.units.get(id)).filter((u): u is Unit => !!u && u.hp > 0);
    return {
      start: ids[s].size,
      alive: alive.length,
      dead: ids[s].size - alive.length,
      steady: steady(s),
      routing: alive.filter(isRouting).length,
      routs: c(`rout.${s}`),
      rallies: c(`rally.${s}`),
      dmg: { melee: c(`dmg.${s}.melee`), ranged: c(`dmg.${s}.ranged`), charge: c(`dmg.${s}.charge`), trample: c(`dmg.${s}.trample`), splash: c(`dmg.${s}.splash`) },
      charges: c(`charge.${s}.hit`),
      braced: c(`charge.${s}.braced`),
      flankHits: c(`hit.${s}.flank`),
      rearHits: c(`hit.${s}.rear`),
    };
  };
  return {
    name,
    seconds: steps / 10,
    winner,
    sides: { 1: side(1), 2: side(2) },
    terrain: { forestCover: c('terrain.forestCover'), elevUp: c('terrain.elevUp'), elevDown: c('terrain.elevDown') },
    blocked: c('ranged.blocked'),
    contactDenied: c('contact.denied'),
    simMs: Math.round(ms * 10) / 10,
    msPerStep: Math.round((ms / Math.max(1, steps)) * 1000) / 1000,
  };
}

/** One-line summary (for the report table). */
export function summary(r: LabResult): string {
  const s = (x: SideResult) => `${x.alive}/${x.start} alive (${x.routing} routing), ${x.routs} routs, ${x.rallies} rallies`;
  return `${r.name}: ${r.seconds}s, winner ${r.winner || 'none'} | Blue ${s(r.sides[1])} | Red ${s(r.sides[2])} | ${r.msPerStep} ms/step`;
}
