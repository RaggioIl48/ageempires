// Battle Engine 2.0 — turning takes time: a soldier attacked from behind cannot strike back until
// it has turned round, an engaged soldier turns slower, and a regiment does not re-face instantly.
import { describe, expect, it } from 'vitest';
import { TURN } from '../../shared/tactics.ts';
import type { Unit } from '../src/sim/world.ts';
import { arena } from './lab/battle-lab.ts';

type A = ReturnType<typeof arena>;
const steps = (a: A, n: number) => {
  for (let i = 0; i < n; i++) a.game.step();
};
/** Degrees between where the soldier faces and the point (x, y). */
const off = (u: Unit, x: number, y: number) => {
  const dx = x - u.x, dy = y - u.y;
  return (Math.acos(Math.max(-1, Math.min(1, (u.fx * dx + u.fy * dy) / Math.hypot(dx, dy)))) * 180) / Math.PI;
};

/** A swordsman at (32, 32) facing north and an enemy right behind it, ordered to attack. */
function ambush() {
  const a = arena();
  const v = a.world.addUnit('swordsman', 1, 32, 32);
  [v.fx, v.fy, v.hp] = [0, -1, 5000];
  const foe = a.world.addUnit('swordsman', 2, 32, 32.8);
  [foe.fx, foe.fy, foe.hp] = [0, -1, 5000];
  a.game.enqueue(2, { kind: 'attack', unitIds: [foe.id], targetId: v.id });
  return { a, v, foe };
}

describe('turning takes time', () => {
  it('a soldier attacked from behind does not face its attacker at once, nor strike back before it does', () => {
    const { a, v, foe } = ambush();
    steps(a, 8); // 0.8 s: it has been hit, but 180° takes longer
    expect(foe.lastStrike).toBeGreaterThan(0);
    expect(off(v, foe.x, foe.y)).toBeGreaterThan(TURN.strikeArcDeg);
    expect(v.lastStrike).toBe(-Infinity);
  });

  it('after turning round it fights back', () => {
    const { a, v, foe } = ambush();
    steps(a, 60);
    expect(off(v, foe.x, foe.y)).toBeLessThanOrEqual(TURN.strikeArcDeg);
    expect(v.lastStrike).toBeGreaterThan(0);
  });

  it('a soldier already engaged in front keeps its front: the enemy behind keeps hitting its back', () => {
    const a = arena();
    const w = a.world;
    const v = w.addUnit('swordsman', 1, 32, 32);
    [v.fx, v.fy, v.hp] = [0, -1, 5000];
    const front = w.addUnit('swordsman', 2, 32, 31.2);
    [front.fx, front.fy, front.hp] = [0, 1, 5000];
    a.game.enqueue(1, { kind: 'attack', unitIds: [v.id], targetId: front.id });
    a.game.enqueue(2, { kind: 'attack', unitIds: [front.id], targetId: v.id });
    steps(a, 20);
    const back = w.addUnit('swordsman', 2, 32, 32.8);
    [back.fx, back.fy, back.hp] = [0, -1, 5000];
    a.game.enqueue(2, { kind: 'attack', unitIds: [back.id], targetId: v.id });
    for (let i = 0; i < 60; i++) {
      v.morale = 100; // blows in the back would break it: here only its facing is under test
      a.game.step();
    }
    expect(off(v, front.x, front.y)).toBeLessThan(TURN.strikeArcDeg);
    expect(w.lab!.get('hit.2.rear') ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('re-forming to face the other way takes time', () => {
    const a = arena();
    const w = a.world;
    const men = [0, 1, 2, 3].map((i) => {
      const u = w.addUnit('swordsman', 1, 30.65 + i * 0.9, 32);
      [u.fx, u.fy] = [0, -1];
      return u;
    });
    a.game.enqueue(1, { kind: 'move', unitIds: men.map((u) => u.id), x: 32, y: 32, formation: 'line', front: { fx: 0, fy: 1, width: 4 } });
    steps(a, 4);
    expect(men.every((u) => u.fy < 0.9)).toBe(true); // not yet facing south
    steps(a, 60);
    expect(men.every((u) => u.fy > 0.9)).toBe(true);
  });
});
