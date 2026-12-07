// Battle Engine 2.0 — a formed line holds its ground: enemies cannot walk through it, so only those
// at its front can fight. Numbers queuing behind are blocked by their own front rank.
import { describe, expect, it } from 'vitest';
import { deathMorale, hitMorale, updateMorale } from '../src/sim/morale.ts';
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
    for (const u of c.line) u.cohesion = 100; // a disordered line does let them through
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

  it('a crowd pushing from behind cannot squeeze a man between two of the line', () => {
    const c = corridor(true);
    for (const u of c.line) u.wall = true;
    c.a.game.enqueue(2, { kind: 'attack', unitIds: c.foes.map((u) => u.id), targetId: c.line[0].id });
    let deepest = 0;
    run(c, 300, () => {
      if (c.w.tick % 50 === 0) c.a.game.enqueue(2, { kind: 'attack', unitIds: c.foes.map((u) => u.id), targetId: c.line[c.w.tick % 3].id });
      deepest = Math.max(deepest, ...c.foes.map((u) => u.y));
    });
    expect(deepest).toBeLessThan(32); // the line stands at 32: nobody gets past it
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

describe('a shield wall keeps its front', () => {
  it('it strikes an enemy on the diagonal without turning towards it', () => {
    const a = arena();
    const w = a.world;
    const man = w.addUnit('swordsman', 1, 32, 32);
    [man.fx, man.fy, man.hold, man.post, man.wall, man.hp] = [0, -1, true, { x: 32, y: 32 }, true, 5000];
    const foe = w.addUnit('swordsman', 2, 32.6, 31.55); // about 53 degrees off the front
    [foe.hp, foe.cooldown, foe.hold, foe.post] = [5000, 1e9, true, { x: 32.6, y: 31.55 }];
    for (let i = 0; i < 30; i++) {
      man.morale = 100;
      a.game.step();
    }
    expect(man.lastStrike).toBeGreaterThan(0);
    expect(man.fy).toBeLessThan(-0.99); // still facing the line's front
  });
});

describe('a shield wall holds its nerve', () => {
  /** Morale left after one blow from the given side and one comrade falling beside it. */
  function after(wall: boolean, side: 0 | 2) {
    const a = arena();
    const w = a.world;
    const man = w.addUnit('swordsman', 1, 32, 32);
    [man.hold, man.post, man.wall] = [true, { x: 32, y: 32 }, wall];
    hitMorale(w, man, 10, side, 2, true);
    const hit = 100 - man.morale;
    deathMorale(w, w.addUnit('swordsman', 1, 33, 32));
    return { hit, death: 100 - man.morale - hit };
  }

  it('loses less morale from blows to its front and from comrades falling, not from blows to its back', () => {
    expect(after(true, 0).hit).toBeLessThan(after(false, 0).hit * 0.8);
    expect(after(true, 0).death).toBeLessThan(after(false, 0).death * 0.8);
    expect(after(true, 2).hit).toBeCloseTo(after(false, 2).hit, 5);
  });
});

describe('surrounded means attacked from open sides', () => {
  /** Morale of a soldier after 2 s with enemies in three quadrants around it, nobody striking. */
  function morale(comrades: boolean) {
    const a = arena();
    const w = a.world;
    const me = w.addUnit('swordsman', 1, 32.5, 32.5);
    [me.fx, me.fy, me.morale] = [0, -1, 80];
    if (comrades) for (const x of [31.6, 33.4]) w.addUnit('swordsman', 1, x, 32.5);
    // Two in front and one level with its left shoulder.
    for (const [x, y] of [[32.1, 31.8], [32.9, 31.8], [31.95, 32.65]]) w.addUnit('swordsman', 2, x, y);
    for (let i = 0; i < 20; i++) {
      w.tick++;
      updateMorale(w, 0.1);
    }
    return me.morale;
  }

  it('an enemy level with a shoulder surrounds a lone soldier, not one with comrades on both sides', () => {
    expect(morale(false)).toBeLessThan(80);
    expect(morale(true)).toBeGreaterThanOrEqual(80);
  });
});
