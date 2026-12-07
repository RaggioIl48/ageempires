// Strategy scenarios: how long battles of each size last, and whether the player's decisions pay
// (attacking a rear, holding a good position, relieving tired troops, withdrawing in order).
// Same rules as scenarios.ts: real engine, real commands, nothing favours a side.

import { REGIMENT_SIZE, UNIT_DEFS, type UnitType } from '../../../shared/data.ts';
import type { Unit } from '../../src/sim/world.ts';
import { arena, charge, fight, hill, move, mountains, regiment, type Arena, type LabResult } from './battle-lab.ts';

const N = -1, S = 1;

/** One standard regiment of `type` centred on (cx, cy), facing north or south. */
function reg(a: Arena, owner: number, type: UnitType, cx: number, cy: number, fy: number, cols?: number): Unit[] {
  const size = REGIMENT_SIZE[UNIT_DEFS[type].category] ?? 6;
  return regiment(a.world, owner, type, size, cx, cy, 0, fy, cols ?? size);
}

function holdPost(units: Unit[]): void {
  for (const u of units) {
    u.hold = true;
    u.post = { x: u.x, y: u.y };
  }
}

const nearest = (from: Unit[], to: Unit[]): Unit => {
  const alive = to.filter((u) => u.hp > 0 && u.routing === 0);
  const pool = alive.length ? alive : to;
  const cx = from.reduce((s, u) => s + u.x, 0) / from.length, cy = from.reduce((s, u) => s + u.y, 0) / from.length;
  return pool.reduce((b, u) => ((u.x - cx) ** 2 + (u.y - cy) ** 2 < (b.x - cx) ** 2 + (b.y - cy) ** 2 ? u : b));
};

const standing = (a: Arena, us: Unit[]) => us.filter((u) => a.world.units.has(u.id) && u.hp > 0 && u.routing === 0);
const avg = (us: Unit[], f: (u: Unit) => number) => (us.length ? us.reduce((s, u) => s + f(u), 0) / us.length : 0);

/** An army (not a lone regiment) is beaten when only a fifth of it is still fighting. */
export const ARMY_BREAK = 0.2;

/** Size 1 — skirmish: one regiment of swordsmen against one. */
export function skirmishSize(): LabResult {
  const a = arena();
  const blue = reg(a, 1, 'swordsman', 32, 36, N), red = reg(a, 2, 'swordsman', 32, 28, S);
  charge(a, blue, nearest(blue, red));
  charge(a, red, nearest(red, blue));
  return fight(a, 'S1 skirmish 6 v 6', { 1: blue, 2: red }, 300);
}

/** A side's army: a front line, an optional second line (reserve), archers and cavalry. */
function deploy(a: Arena, owner: number, fy: number, lines: number, cx: number, front: number) {
  const back = (d: number) => front - fy * d;
  const line = (types: UnitType[], y: number) => types.map((t, i) => reg(a, owner, t, cx + (i - (types.length - 1) / 2) * 6, y, fy));
  const types: UnitType[] = lines > 1 ? ['spearman', 'swordsman', 'swordsman', 'spearman'] : ['swordsman', 'spearman', 'swordsman'];
  const first = line(types, front);
  const reserve = lines > 1 ? line(['swordsman', 'spearman', 'spearman', 'swordsman'], back(5)) : [];
  const archers = line(lines > 1 ? ['archer', 'archer'] : ['archer'], back(lines > 1 ? 8 : 3));
  const knights = Array.from({ length: lines > 1 ? 2 : 1 }, (_, i) => reg(a, owner, 'knight', cx + (i === 0 ? 1 : -1) * (types.length * 3 + 5), back(3), fy));
  return { first, reserve, archers, knights, all: [...first, ...reserve, ...archers, ...knights].flat() };
}

/** Orders a mirrored army battle: lines attack, archers shoot, cavalry rides at the enemy archers. */
function armyBattle(name: string, lines: number, reserveAt: number): LabResult {
  const a = arena(96);
  const blue = deploy(a, 1, N, lines, 48, 56), red = deploy(a, 2, S, lines, 48, 42);
  const order = (mine: typeof blue, foe: typeof blue) => {
    for (const r of mine.first) charge(a, r, nearest(r, foe.first.flat()));
    for (const r of mine.archers) charge(a, r, nearest(r, foe.first.flat()));
  };
  order(blue, red);
  order(red, blue);
  const later = (mine: typeof blue, foe: typeof blue) => {
    for (const r of [...mine.reserve, ...mine.knights]) {
      const men = standing(a, r);
      const foes = standing(a, foe.all);
      if (men.length && foes.length) charge(a, men, nearest(men, foes));
    }
  };
  // Like a player would: every 10 s, soldiers left without anything to do are sent at the enemy.
  const rally = (mine: typeof blue, foe: typeof blue) => {
    const idle = standing(a, mine.all).filter((u) => u.task === null && u.state === 'idle');
    const foes = standing(a, foe.all);
    if (idle.length && foes.length) charge(a, idle, nearest(idle, foes));
  };
  return fight(a, name, { 1: blue.all, 2: red.all }, 300, (tick) => {
    if (tick === reserveAt) {
      later(blue, red);
      later(red, blue);
    } else if (tick > reserveAt && tick % 100 === 0) {
      rally(blue, red);
      rally(red, blue);
    }
  }, true, ARMY_BREAK);
}

/** Size 2 — medium: 28 a side (3 infantry regiments, archers, cavalry). */
export const mediumSize = () => armyBattle('S2 medium 28 v 28', 1, 120);
/** Size 3 — large: 68 a side in two lines with archers and cavalry; reserves committed at 30 s. */
export const largeSize = () => armyBattle('S3 large 68 v 68', 2, 300);

/**
 * Hammer and anvil: 12 holding swordsmen are engaged from the front by 6; another 6 arrive either
 * behind them (`rear`) or on the same front.
 */
export function hammer(rear: boolean): LabResult {
  const a = arena();
  const blue = reg(a, 1, 'swordsman', 32, 34, N);
  holdPost(blue);
  const anvil = reg(a, 2, 'swordsman', 32, 30, S);
  const second = rear ? reg(a, 2, 'swordsman', 32, 41, N) : reg(a, 2, 'swordsman', 32, 25, S);
  charge(a, anvil, nearest(anvil, blue));
  return fight(a, rear ? 'H1 second regiment in the rear' : 'H2 second regiment in the front', { 1: blue, 2: [...anvil, ...second] }, 200, (tick) => {
    if (tick === 40 && standing(a, blue).length) charge(a, second, nearest(second, blue));
  });
}

/**
 * Defence of a 3-tile gorge uphill with 12 infantry and 6 archers against `ratio` times as many
 * swordsmen. `wall`: swordsmen in shield wall (favourable: same troops as the attacker, better
 * ground and order). `spears`: spearmen, the wrong troops against blades (a counter matchup).
 * `open` is the control: the same defenders on flat ground with nothing at their sides.
 */
export function favourableDefence(ratio: 3 | 4, line: 'wall' | 'spears' = 'wall', open = false): LabResult {
  const a = arena();
  if (!open) {
    hill(a.world, 31, 30, 34, 40, 1);
    mountains(a.world, 0, 28, 31, 36);
    mountains(a.world, 34, 28, 64, 36);
  }
  const type: UnitType = line === 'wall' ? 'swordsman' : 'spearman';
  const front = regiment(a.world, 1, type, 6, 32.5, 31, 0, N, 3).concat(regiment(a.world, 1, type, 6, 32.5, 32.8, 0, N, 3));
  for (const u of front) u.wall = line === 'wall';
  const archers = regiment(a.world, 1, 'archer', 6, 32.5, 34.8, 0, N, 3);
  holdPost([...front, ...archers]);
  const blue = [...front, ...archers];
  const red: Unit[] = [];
  const regs = Math.round((blue.length * ratio) / 6);
  const waves: Unit[][] = [];
  for (let i = 0; i < regs; i++) {
    const r = reg(a, 2, 'swordsman', 32 + ((i % 3) - 1) * 5.5, 22 - Math.floor(i / 3) * 3, S);
    waves.push(r);
    red.push(...r);
  }
  const order = () => {
    const foes = standing(a, blue);
    for (const w of waves) {
      const men = standing(a, w).filter((u) => u.task === null);
      if (men.length && foes.length) charge(a, men, nearest(men, foes));
    }
  };
  return fight(a, `D${ratio} ${line === 'wall' ? 'shield wall' : 'spears'} ${open ? 'in the open' : 'in a pass'} vs ${ratio}x`, { 1: blue, 2: red }, 240, (tick) => {
    if (tick % 50 === 0) order();
  });
}

/**
 * Relief: 6 tired Blue swordsmen are fighting 6 fresh Red ones, with 6 fresh Blue behind.
 * `relieve` walks the tired regiment out when the reserve goes in; otherwise it stays in the fight.
 * `veterans`: how many of the tired regiment are alive 40 s into the battle (the relief itself);
 * what happens later depends on the whole fight.
 * `returnAt` (tick, 0 = never) sends the rested veterans back in, as a player rotating troops would.
 */
export function relief(relieve: boolean, returnAt = 0): LabResult & { veterans: number } {
  const a = arena();
  const tired = reg(a, 1, 'swordsman', 32, 33, N), fresh = reg(a, 1, 'swordsman', 32, 37, N);
  const red = reg(a, 2, 'swordsman', 32, 31.4, S), redMore = reg(a, 2, 'swordsman', 32, 25, S);
  for (const u of tired) [u.stamina, u.morale] = [25, 60];
  holdPost(fresh);
  charge(a, tired, nearest(tired, red));
  charge(a, red, nearest(red, tired));
  const living = () => tired.filter((u) => a.world.units.has(u.id) && u.hp > 0).length;
  let veterans = -1;
  const name = !relieve ? 'R2 tired regiment stays' : returnAt ? 'R3 relieved, then back in rested' : 'R1 tired regiment relieved';
  const r = fight(a, name, { 1: [...tired, ...fresh], 2: [...red, ...redMore] }, 200, (tick) => {
    if (tick === 400) veterans = living();
    if (tick === 20) {
      if (relieve && standing(a, tired).length) move(a, standing(a, tired), 32, 43, true);
      charge(a, fresh, nearest(fresh, red));
    }
    if (returnAt && tick === returnAt) {
      const men = standing(a, tired), foes = standing(a, [...red, ...redMore]);
      if (men.length && foes.length) charge(a, men, nearest(men, foes));
    }
    if (tick === 150) {
      if (standing(a, redMore).length && standing(a, [...tired, ...fresh]).length) charge(a, redMore, nearest(redMore, [...tired, ...fresh]));
    }
  });
  return { ...r, veterans: veterans < 0 ? living() : veterans };
}

export interface WithdrawResult {
  mode: 'stay' | 'walk' | 'run';
  alive: number;
  /** Alive and under control (not routing) 25 s after the order. */
  steady: number;
  routs: number;
  /** Average morale and stamina of the survivors 25 s after the order. */
  morale: number;
  stamina: number;
  /** Hits taken on the flank or back. */
  turnedHits: number;
}

/**
 * A shaken, tired regiment in contact with a fresh one, with a friendly regiment holding 11 tiles
 * behind it: stay, walk back or run back to it. Same troops in all three; only the order changes.
 * The figures are those of the shaken regiment.
 */
export function withdraw(mode: 'stay' | 'walk' | 'run'): WithdrawResult {
  const a = arena();
  const blue = reg(a, 1, 'swordsman', 32, 33, N), red = reg(a, 2, 'swordsman', 32, 31.4, S);
  for (const u of blue) [u.stamina, u.morale] = [40, 55];
  holdPost(reg(a, 1, 'swordsman', 32, 44, N));
  charge(a, blue, nearest(blue, red));
  charge(a, red, nearest(red, blue));
  for (let t = 0; t < 270; t++) {
    if (t === 20 && mode !== 'stay') move(a, standing(a, blue), 32, 46, mode === 'walk');
    a.game.step();
  }
  const alive = blue.filter((u) => a.world.units.has(u.id) && u.hp > 0);
  return {
    mode,
    alive: alive.length,
    steady: alive.filter((u) => u.routing === 0).length,
    routs: blue.reduce((s, u) => s + u.routs, 0),
    morale: Math.round(avg(alive, (u) => u.morale)),
    stamina: Math.round(avg(alive, (u) => u.stamina)),
    turnedHits: (a.world.lab!.get('hit.2.flank') ?? 0) + (a.world.lab!.get('hit.2.rear') ?? 0),
  };
}

/** Every strategy scenario, in report order. */
export function strategyScenarios() {
  return {
    battles: [skirmishSize(), mediumSize(), largeSize(), hammer(true), hammer(false), favourableDefence(3), favourableDefence(4), favourableDefence(3, 'spears'), favourableDefence(3, 'wall', true), relief(true), relief(false), relief(true, 300)],
    withdrawals: [withdraw('stay'), withdraw('walk'), withdraw('run')],
  };
}
