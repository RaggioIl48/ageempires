// Battle Engine 2.0 — reserves and withdrawal are decisions worth taking: relieving a tired regiment
// saves its veterans, and pulling out in order keeps more men under control than staying to break.
import { describe, expect, it } from 'vitest';
import { arena } from './lab/battle-lab.ts';
import { relief, withdraw } from './lab/strategy.ts';

describe('relieving tired troops', () => {
  const relieved = relief(true);
  const stayed = relief(false);

  it('saves the tired regiment, which would otherwise be wiped out', () => {
    expect(relieved.veterans).toBeGreaterThanOrEqual(4);
    expect(stayed.veterans).toBeLessThanOrEqual(2);
  });
});

describe('an ordered withdrawal', () => {
  const stay = withdraw('stay');

  it('walking back keeps its front to the enemy and keeps more men under control than staying', () => {
    const walk = withdraw('walk');
    expect(walk.steady).toBeGreaterThan(stay.steady);
    expect(walk.routs).toBeLessThan(stay.routs);
    expect(walk.alive).toBeGreaterThanOrEqual(4);
  });

  it('running back also saves more than staying', () => {
    const run = withdraw('run');
    expect(run.steady).toBeGreaterThan(stay.steady);
    expect(run.alive).toBeGreaterThanOrEqual(3);
  });
});

describe('a plain move order away from the enemy', () => {
  /** A swordsman with an enemy at its elbow is ordered to move (loose) towards `y`. */
  function ordered(y: number) {
    const a = arena();
    const w = a.world;
    const man = w.addUnit('swordsman', 1, 32, 32);
    [man.fx, man.fy] = [0, -1];
    const foe = w.addUnit('swordsman', 2, 32, 31.2);
    [foe.cooldown, foe.hold, foe.post] = [1e9, true, { x: 32, y: 31.2 }];
    a.game.enqueue(1, { kind: 'move', unitIds: [man.id], x: 32, y, formation: 'loose' });
    for (let i = 0; i < 30; i++) a.game.step();
    return man;
  }

  it('disengages: it does not turn back to fight the enemy it was told to leave', () => {
    const man = ordered(44);
    expect(man.task).toBeNull();
    expect(man.y).toBeGreaterThan(34);
  });

  it('still engages an enemy in its way', () => {
    const man = ordered(20);
    expect(man.task?.kind).toBe('attack');
  });
});
