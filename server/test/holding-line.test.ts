// Battle Engine 2.0 — a formed line holds its ground: enemies cannot walk through it, so only those
// at its front can fight. Numbers queuing behind are blocked by their own front rank.
import { describe, expect, it } from 'vitest';
import type { Unit } from '../src/sim/world.ts';
import { arena, mountains, regiment } from './lab/battle-lab.ts';

/** A 3-tile corridor (x 31..34) held at y = 32 by three swordsmen facing north, 12 enemies above. */
function corridor(hold: boolean) {
  const a = arena();
  const w = a.world;
  mountains(w, 0, 28, 31, 40);
  mountains(w, 34, 28, 64, 40);
  const line = regiment(w, 1, 'swordsman', 3, 32.5, 32, 0, -1, 3);
  const foes = [...regiment(w, 2, 'swordsman', 6, 32.5, 27, 0, 1, 3), ...regiment(w, 2, 'swordsman', 6, 32.5, 25, 0, 1, 3)];
  for (const u of line) {
    u.hp = 5000;
    if (hold) [u.hold, u.post] = [true, { x: u.x, y: u.y }];
  }
  for (const u of foes) u.hp = 5000;
  return { a, w, line, foes };
}

const run = (c: ReturnType<typeof corridor>, steps: number, each?: () => void) => {
  for (let i = 0; i < steps; i++) {
    for (const u of [...c.line, ...c.foes]) u.morale = 100; // only positions and contact are under test
    each?.();
    c.a.game.step();
  }
};

describe('a formed line holds its ground', () => {
  it('enemies marching at it do not get through, even where there is room between two men', () => {
    const c = corridor(true);
    c.a.game.enqueue(2, { kind: 'move', unitIds: c.foes.map((u) => u.id), x: 32.5, y: 38, formation: 'loose' });
    let deepest = 0;
    run(c, 150, () => (deepest = Math.max(deepest, ...c.foes.map((u) => u.y))));
    expect(deepest).toBeLessThan(32.3);
    // The line was not pushed back either (a holding soldier may step forward to meet them).
    for (const u of c.line) expect(u.y).toBeLessThan(32.3);
  });

  it('the column behind cannot get past it: it queues behind its own front rank', () => {
    const c = corridor(true);
    c.a.game.enqueue(2, { kind: 'attack', unitIds: c.foes.map((u) => u.id), targetId: c.line[1].id });
    run(c, 100);
    expect(c.foes.some((u: Unit) => u.lastStrike > 0)).toBe(true);
    expect(c.foes.every((u: Unit) => u.y < Math.max(...c.line.map((v) => v.y)) + 0.1)).toBe(true);
  });

  it('a shield wall keeps its rank: it does not step out to meet an enemy standing close', () => {
    const stepped = (wall: boolean) => {
      const a = arena();
      const w = a.world;
      const man = w.addUnit('swordsman', 1, 32, 32);
      [man.fx, man.fy, man.hold, man.post, man.wall] = [0, -1, true, { x: 32, y: 32 }, wall];
      const foe = w.addUnit('swordsman', 2, 32, 30.3);
      [foe.cooldown, foe.hold, foe.post] = [1e9, true, { x: 32, y: 30.3 }];
      foe.wall = true;
      for (let i = 0; i < 30; i++) a.game.step();
      return Math.abs(man.y - 32);
    };
    expect(stepped(false)).toBeGreaterThan(0.4);
    expect(stepped(true)).toBeLessThan(0.1);
  });
});
