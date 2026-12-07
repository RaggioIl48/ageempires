// The Battle Engine 2.0 laboratory scenarios. Each returns a LabResult measured on the real engine.
// Layout: Blue (player 1) usually stands south of the centre facing north; Red (player 2) north.
// Nothing here favours either side: results come from the engine's rules only.

import { REGIMENT_SIZE, UNIT_DEFS, type UnitType } from '../../../shared/data.ts';
import type { Unit } from '../../src/sim/world.ts';
import { arena, charge, fight, hill, move, mountains, regiment, type Arena, type LabResult } from './battle-lab.ts';

const N = -1, S = 1; // facing north (y decreasing) or south

/** `regs` standard regiments side by side (centred on cx), facing north or south. */
function army(a: Arena, owner: number, type: UnitType, regs: number, cx: number, cy: number, fy: number, cols?: number): Unit[] {
  const size = REGIMENT_SIZE[UNIT_DEFS[type].category] ?? 6;
  const c = cols ?? size;
  const gap = c * 0.9 + 0.9;
  const out: Unit[] = [];
  for (let i = 0; i < regs; i++) out.push(...regiment(a.world, owner, type, size, cx + (i - (regs - 1) / 2) * gap, cy, 0, fy, c));
  return out;
}

/** Soldiers that keep their post (standing defence). */
function holdPost(units: Unit[]): void {
  for (const u of units) {
    u.hold = true;
    u.post = { x: u.x, y: u.y };
  }
}

const nearest = (from: Unit[], to: Unit[]): Unit => {
  const cx = from.reduce((s, u) => s + u.x, 0) / from.length, cy = from.reduce((s, u) => s + u.y, 0) / from.length;
  return to.reduce((b, u) => ((u.x - cx) ** 2 + (u.y - cy) ** 2 < (b.x - cx) ** 2 + (b.y - cy) ** 2 ? u : b));
};

/** 1. Equal armies on flat ground: 12 swordsmen each, both attack. */
export function equalFlat(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'swordsman', 2, 32, 37, N), red = army(a, 2, 'swordsman', 2, 32, 27, S);
  charge(a, blue, nearest(blue, red));
  charge(a, red, nearest(red, blue));
  return fight(a, '1 equal armies, flat', { 1: blue, 2: red });
}

/** 2. 12 swordsmen against 36 on an open plain. */
export function outnumberedPlain(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'swordsman', 2, 32, 38, N), red = army(a, 2, 'swordsman', 6, 32, 26, S);
  holdPost(blue);
  charge(a, red, nearest(red, blue));
  return fight(a, '2 12 vs 36, open plain', { 1: blue, 2: red });
}

/**
 * 3. The same 12 swordsmen holding a 3-tile gorge (x 31–34, y 28–36) against 36. The defenders
 * fill it wall to wall (4 wide, 3 deep), so the only way past them is through their front.
 */
export function narrowPass(): LabResult {
  const a = arena();
  mountains(a.world, 0, 28, 31, 36);
  mountains(a.world, 34, 28, 64, 36);
  const blue = regiment(a.world, 1, 'swordsman', 12, 32.5, 31, 0, N, 4);
  holdPost(blue);
  const red = army(a, 2, 'swordsman', 6, 32, 20, S);
  charge(a, red, nearest(red, blue));
  return fight(a, '3 12 vs 36, narrow pass', { 1: blue, 2: red });
}

/** 4. Spearmen standing still and facing the charge (braced) against 8 knights. */
export function bracedSpears(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'spearman', 2, 32, 38, N);
  holdPost(blue);
  const red = army(a, 2, 'knight', 2, 32, 22, S);
  charge(a, red, nearest(red, blue));
  return fight(a, '4 braced spears vs cavalry', { 1: blue, 2: red });
}

/** 5. The same spearmen caught on the march (running forward, no time to brace). */
export function disorderedSpears(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'spearman', 2, 32, 38, N);
  const red = army(a, 2, 'knight', 2, 32, 22, S);
  move(a, blue, 32, 18); // marching straight at them
  charge(a, red, nearest(red, blue));
  return fight(a, '5 spears on the march vs cavalry', { 1: blue, 2: red });
}

/** 6. 8 knights charge 12 archers with no infantry screen. */
export function cavalryVsArchers(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'archer', 2, 32, 38, N);
  const red = army(a, 2, 'knight', 2, 32, 20, S);
  charge(a, red, nearest(red, blue));
  return fight(a, '6 cavalry vs unscreened archers', { 1: blue, 2: red });
}

/** 7a/7b. 12 swordsmen standing still, attacked by 12 from the front (a) or from behind (b). */
export function attackedFrom(side: 'front' | 'rear'): LabResult {
  const a = arena();
  const blue = army(a, 1, 'swordsman', 2, 32, 34, side === 'front' ? S : N);
  holdPost(blue);
  const red = army(a, 2, 'swordsman', 2, 32, 40, N);
  charge(a, red, nearest(red, blue));
  return fight(a, side === 'front' ? '7a infantry hit from the front' : '7b infantry hit from the rear', { 1: blue, 2: red });
}

/** 8. Rested (stamina 100) against exhausted (stamina 5) swordsmen, 12 each. */
export function restedVsExhausted(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'swordsman', 2, 32, 37, N), red = army(a, 2, 'swordsman', 2, 32, 27, S);
  for (const u of red) u.stamina = 5;
  charge(a, blue, nearest(blue, red));
  charge(a, red, nearest(red, blue));
  return fight(a, '8 rested (Blue) vs exhausted (Red)', { 1: blue, 2: red });
}

/** 9a/9b. Archer duel, 12 each: Blue on a level-2 hill (a) or both on flat ground (b). */
export function archerDuel(high: boolean): LabResult {
  const a = arena();
  if (high) hill(a.world, 20, 34, 44, 44, 2);
  const blue = army(a, 1, 'archer', 2, 32, 38, N), red = army(a, 2, 'archer', 2, 32, 30, S);
  charge(a, blue, nearest(blue, red));
  charge(a, red, nearest(red, blue));
  return fight(a, high ? '9a archers on high ground (Blue)' : '9b archers on flat ground', { 1: blue, 2: red }, 90);
}

/** 10a/10b. 12 swordsmen + General against 12; the General survives (a) or falls at 6 s (b). */
export function generalBattle(falls: boolean): LabResult {
  const a = arena();
  const blue = army(a, 1, 'swordsman', 2, 32, 37, N), red = army(a, 2, 'swordsman', 2, 32, 27, S);
  const gen = a.world.addUnit('general', 1, 32, 39.5);
  gen.fx = 0;
  gen.fy = -1;
  charge(a, blue, nearest(blue, red));
  charge(a, red, nearest(red, blue));
  return fight(a, falls ? '10b General falls at 6 s' : '10a General alive', { 1: blue, 2: red }, 120, (tick) => {
    if (falls && tick === 60 && gen.hp > 0) gen.hp = 0;
  });
}

/**
 * 11. Routing and rallying: 12 shaken swordsmen (morale 20) meet 24 fresh ones, flee home, and
 * have two minutes to rally once safe.
 */
export function routAndRally(): LabResult {
  const a = arena();
  const blue = army(a, 1, 'swordsman', 2, 32, 37, N), red = army(a, 2, 'swordsman', 4, 32, 27, S);
  for (const u of blue) u.morale = 20;
  holdPost(blue);
  charge(a, red, nearest(red, blue));
  return fight(a, '11 rout and rally (Blue shaken)', { 1: blue, 2: red }, 120, undefined, false);
}

/** 12. Four separate 12-vs-12 battles at the same time on a 96-tile map (load test). */
export function simultaneous(count = 4): LabResult {
  const a = arena(96);
  const all: Record<1 | 2, Unit[]> = { 1: [], 2: [] };
  for (let i = 0; i < count; i++) {
    const cx = 18 + (i % 2) * 60, cy = 30 + Math.floor(i / 2) * 36;
    const blue = army(a, 1, 'swordsman', 2, cx, cy + 5, N), red = army(a, 2, 'spearman', 2, cx, cy - 5, S);
    const archers = army(a, 1, 'archer', 1, cx, cy + 8, N), knights = army(a, 2, 'knight', 1, cx + 8, cy - 6, S);
    charge(a, blue, nearest(blue, red));
    charge(a, red, nearest(red, blue));
    charge(a, archers, nearest(archers, red));
    charge(a, knights, nearest(knights, archers));
    all[1].push(...blue, ...archers);
    all[2].push(...red, ...knights);
  }
  return fight(a, `12 ${count} simultaneous battles`, all, 120);
}

/** Every scenario, in report order. */
export function allScenarios(): LabResult[] {
  return [
    equalFlat(),
    outnumberedPlain(),
    narrowPass(),
    bracedSpears(),
    disorderedSpears(),
    cavalryVsArchers(),
    attackedFrom('front'),
    attackedFrom('rear'),
    restedVsExhausted(),
    archerDuel(true),
    archerDuel(false),
    generalBattle(false),
    generalBattle(true),
    routAndRally(),
    simultaneous(4),
  ];
}
