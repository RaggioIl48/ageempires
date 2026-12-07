// Battle Engine 2.0 — formations with tactical consequences: spear brace needs time, stillness,
// order and facing; the shield wall protects only its front; loose order dodges arrows.
import { describe, expect, it } from 'vitest';
import { BRACE, FORMATION_EFFECTS } from '../../shared/tactics.ts';
import { strike } from '../src/sim/combat.ts';
import { updateProjectiles } from '../src/sim/projectiles.ts';
import type { Unit, World } from '../src/sim/world.ts';
import { arena } from './lab/battle-lab.ts';

/** A spearman at (32, 32) facing north and a knight far away (so nothing fights while time passes). */
function spearAndKnight() {
  const a = arena();
  const w = a.world;
  const spear = w.addUnit('spearman', 1, 32, 32);
  [spear.fx, spear.fy] = [0, -1];
  const knight = w.addUnit('knight', 2, 55, 10);
  return { a, w, spear, knight };
}

/** The knight arrives in front of the spearman and charges it. */
function chargeNow(w: World, knight: Unit, spear: Unit): void {
  [knight.x, knight.y, knight.fx, knight.fy] = [spear.x, spear.y - 0.8, 0, 1];
  knight.lastStrike = -Infinity;
  strike(w, 2, w.statsOf(knight).attack, 'cavalry', knight, { kind: 'unit', unit: spear }, knight);
}

const steps = (a: ReturnType<typeof arena>, n: number) => {
  for (let i = 0; i < n; i++) a.game.step();
};

describe('spear brace', () => {
  it(`spearmen that stood still facing the enemy for ${BRACE.seconds} s are braced: the charge is stopped`, () => {
    const { a, w, spear, knight } = spearAndKnight();
    steps(a, BRACE.seconds * 10 + 2);
    chargeNow(w, knight, spear);
    expect(w.lab!.get('charge.2.braced')).toBe(1);
    expect(w.lab!.get('charge.2.hit') ?? 0).toBe(0);
  });

  it('spearmen on the move are not braced: the charge lands and knocks them down', () => {
    const { a, w, spear, knight } = spearAndKnight();
    steps(a, BRACE.seconds * 10 + 2);
    a.game.enqueue(1, { kind: 'move', unitIds: [spear.id], x: 32, y: 20 });
    steps(a, 3);
    chargeNow(w, knight, spear);
    expect(w.lab!.get('charge.2.hit')).toBe(1);
    expect(w.lab!.get('charge.2.braced') ?? 0).toBe(0);
    expect(spear.down).toBeGreaterThan(0);
  });

  it('spearmen that have only just stopped have not set their spears yet', () => {
    const { a, w, spear, knight } = spearAndKnight();
    steps(a, 5); // half a second
    chargeNow(w, knight, spear);
    expect(w.lab!.get('charge.2.hit')).toBe(1);
  });

  it('spearmen in loose order cannot brace', () => {
    const { a, w, spear, knight } = spearAndKnight();
    spear.formation = 'loose';
    steps(a, BRACE.seconds * 10 + 2);
    chargeNow(w, knight, spear);
    expect(w.lab!.get('charge.2.hit')).toBe(1);
  });

  it('braced spearmen are still caught by a charge in the flank', () => {
    const { a, w, spear, knight } = spearAndKnight();
    steps(a, BRACE.seconds * 10 + 2);
    [knight.x, knight.y, knight.fx, knight.fy] = [spear.x + 0.8, spear.y, -1, 0];
    knight.lastStrike = -Infinity;
    strike(w, 2, w.statsOf(knight).attack, 'cavalry', knight, { kind: 'unit', unit: spear }, knight);
    expect(w.lab!.get('charge.2.hit')).toBe(1);
  });
});

describe('formation trade-offs', () => {
  /** Melee damage a shield-wall (or not) swordsman facing north takes from an attacker at (dx, dy). */
  function meleeTaken(wall: boolean, dx: number, dy: number): number {
    const a = arena();
    const w = a.world;
    const v = w.addUnit('swordsman', 1, 32, 32);
    [v.fx, v.fy, v.wall] = [0, -1, wall];
    const at = w.addUnit('swordsman', 2, 32 + dx, 32 + dy);
    const hp = v.hp;
    strike(w, 2, w.statsOf(at).attack, 'infantry', at, { kind: 'unit', unit: v }, at);
    return hp - v.hp;
  }

  it('the shield wall adds armour towards its front only', () => {
    expect(meleeTaken(true, 0, -0.8)).toBeLessThan(meleeTaken(false, 0, -0.8));
    expect(meleeTaken(true, 0, 0.8)).toBe(meleeTaken(false, 0, 0.8)); // from behind: no help
  });

  /** Arrow damage a warrior (no shield) in a formation takes from an archer 3 tiles away. */
  function arrowTaken(formation: 'line' | 'loose' | 'column'): number {
    const a = arena();
    const w = a.world;
    const v = w.addUnit('warrior', 1, 32, 32);
    v.formation = formation;
    const archer = w.addUnit('archer', 2, 32, 29);
    const hp = v.hp;
    strike(w, 2, w.statsOf(archer).attack, 'ranged', archer, { kind: 'unit', unit: v }, archer);
    for (const p of w.projectiles) p.at = w.tick;
    updateProjectiles(w);
    return hp - v.hp;
  }

  it('loose order takes less arrow damage, a column more', () => {
    const line = arrowTaken('line');
    expect(line).toBeGreaterThan(0);
    expect(arrowTaken('loose')).toBe(Math.max(1, Math.round(line * FORMATION_EFFECTS.loose.rangedTaken)));
    expect(arrowTaken('column')).toBeGreaterThan(line);
  });

  it('a regiment moved in a formation keeps it (until the next move order)', () => {
    const a = arena();
    const w = a.world;
    const men = [0, 1, 2, 3].map((i) => w.addUnit('swordsman', 1, 30 + i, 32));
    a.game.enqueue(1, { kind: 'move', unitIds: men.map((u) => u.id), x: 32, y: 25, formation: 'column' });
    a.game.step();
    expect(men.every((u) => u.formation === 'column')).toBe(true);
    a.game.enqueue(1, { kind: 'move', unitIds: men.map((u) => u.id), x: 32, y: 20, formation: 'loose' });
    a.game.step();
    expect(men.every((u) => u.formation === 'loose')).toBe(true);
  });
});
