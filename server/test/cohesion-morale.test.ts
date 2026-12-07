// Battle Engine 2.0 — cohesion (how well a soldier keeps its place in the formation) and morale
// from the local situation: casualties, local numbers (with a cap), routing allies and isolation.
import { describe, expect, it } from 'vitest';
import { COHESION, SITUATION, TERRAIN } from '../../shared/tactics.ts';
import { strike } from '../src/sim/combat.ts';
import { startRout } from '../src/sim/morale.ts';
import { updateTactics } from '../src/sim/tactics.ts';
import type { Unit, World } from '../src/sim/world.ts';
import { arena, forest, mountains, regiment } from './lab/battle-lab.ts';

/** Advances only the tactical layer (no combat, no regular morale regeneration). `fighting` struck just now. */
function tactics(w: World, seconds: number, fighting: Unit[] = []): void {
  for (let i = 0; i < seconds * 10; i++) {
    w.tick++;
    for (const u of fighting) u.lastStrike = w.tick;
    updateTactics(w, 0.1);
  }
}

/** Freezes soldiers in place (no fighting) so only the situation acts on them. */
const still = (us: Unit[]) => us.forEach((u) => ((u.cooldown = 1e9), (u.hold = true), (u.post = { x: u.x, y: u.y })));

describe('cohesion', () => {
  it('a cavalry charge that lands breaks the cohesion of the soldier it hits', () => {
    const a = arena();
    const w = a.world;
    const v = w.addUnit('swordsman', 1, 32, 32);
    [v.fx, v.fy] = [0, -1];
    const k = w.addUnit('knight', 2, 32, 31.2);
    k.lastStrike = -Infinity;
    strike(w, 2, w.statsOf(k).attack, 'cavalry', k, { kind: 'unit', unit: v }, k);
    expect(v.cohesion).toBe(100 - COHESION.chargeHit);
  });

  it('melee hits from a flank or from behind cost cohesion; from the front they do not', () => {
    const hitFrom = (dx: number, dy: number) => {
      const a = arena();
      const w = a.world;
      const v = w.addUnit('swordsman', 1, 32, 32);
      [v.fx, v.fy, v.hp] = [0, -1, 500];
      const at = w.addUnit('swordsman', 2, 32 + dx, 32 + dy);
      strike(w, 2, w.statsOf(at).attack, 'infantry', at, { kind: 'unit', unit: v }, at);
      return 100 - v.cohesion;
    };
    expect(hitFrom(0, -0.8)).toBe(0);
    expect(hitFrom(0.8, 0)).toBe(COHESION.flankHit);
    expect(hitFrom(0, 0.8)).toBe(COHESION.rearHit);
  });

  it('cohesion comes back out of contact, up to what the formation can keep', () => {
    const a = arena();
    const w = a.world;
    const line = w.addUnit('swordsman', 1, 20, 20);
    const loose = w.addUnit('swordsman', 1, 24, 20);
    loose.formation = 'loose';
    line.cohesion = loose.cohesion = 20;
    tactics(w, 3);
    expect(line.cohesion).toBeCloseTo(20 + 3 * COHESION.regenStill, 0);
    tactics(w, 20);
    expect(line.cohesion).toBe(100);
    expect(loose.cohesion).toBe(70);
  });

  it('running close to the enemy (not to attack) disorganises the formation', () => {
    const a = arena();
    const w = a.world;
    const u = w.addUnit('swordsman', 1, 32, 32);
    still([w.addUnit('swordsman', 2, 32, 29)]);
    u.path = [{ x: 40, y: 32 }];
    u.state = 'moving';
    tactics(w, 1);
    expect(u.cohesion).toBeLessThan(100);
    expect(u.cohesion).toBeCloseTo(100 - COHESION.runNearEnemy, 0);
  });

  it('moving through a forest breaks the lines, and in the woods a formation keeps less order', () => {
    const a = arena();
    const w = a.world;
    forest(w, 28, 28, 40, 40);
    const u = w.addUnit('swordsman', 1, 33.5, 33.5);
    u.path = [{ x: 37.5, y: 33.5 }];
    u.state = 'moving';
    tactics(w, 1);
    expect(u.cohesion).toBeLessThan(100);
    u.path = [];
    tactics(w, 30);
    expect(u.cohesion).toBe(TERRAIN.forestCohesionMax);
  });

  it('a disrupted soldier takes more melee damage', () => {
    const taken = (cohesion: number) => {
      const a = arena();
      const w = a.world;
      const v = w.addUnit('swordsman', 1, 32, 32);
      [v.fx, v.fy, v.hp, v.cohesion] = [0, -1, 500, cohesion];
      const at = w.addUnit('swordsman', 2, 32, 31.2);
      strike(w, 2, w.statsOf(at).attack, 'infantry', at, { kind: 'unit', unit: v }, at);
      return 500 - v.hp;
    };
    expect(taken(0)).toBeGreaterThan(taken(100));
  });
});

describe('morale from the local situation', () => {
  /** One Blue swordsman at (32, 32) with `allies` friends and `foes` enemies around it, nobody fighting. */
  function situation(allies: number, foes: number) {
    const a = arena();
    const w = a.world;
    const me = w.addUnit('swordsman', 1, 32, 32);
    const friends = [];
    for (let i = 0; i < allies; i++) friends.push(w.addUnit('swordsman', 1, 31 + (i % 3), 33.2 + Math.floor(i / 3) * 0.6));
    const enemies = [];
    for (let i = 0; i < foes; i++) enemies.push(w.addUnit('swordsman', 2, 30 + (i % 5) * 0.9, 29.5 - Math.floor(i / 5) * 0.8));
    still([me, ...friends, ...enemies]);
    return { w, me, enemies };
  }

  it('even numbers nearby cost no morale', () => {
    const { w, me } = situation(3, 4);
    tactics(w, 3);
    expect(me.morale).toBe(100);
  });

  it('being outnumbered locally costs morale, but never more than the cap per second', () => {
    const three = situation(2, 9); // 9 against 3
    tactics(three.w, 2, three.enemies);
    const ten = situation(2, 30); // 30 against 3: far worse, but the drain is capped
    tactics(ten.w, 2, ten.enemies);
    expect(three.me.morale).toBeLessThan(100);
    expect(100 - ten.me.morale).toBeLessThanOrEqual(2 * SITUATION.outnumberedCap + 0.01);
  });

  it('enemies who cannot fight yet (queuing behind their own line, or behind a mountain) are no pressure', () => {
    const queue = situation(2, 30); // 30 enemies near, none of them fighting
    for (const e of queue.enemies) [e.x, e.y] = [e.x, e.y - 0.6]; // none adjacent
    tactics(queue.w, 3);
    expect(queue.me.morale).toBe(100);
    const walled = situation(0, 0);
    mountains(walled.w, 28, 30, 37, 31);
    for (let i = 0; i < 6; i++) still([walled.w.addUnit('swordsman', 2, 30.5 + i, 29.3)]);
    tactics(walled.w, 3);
    expect(walled.me.morale).toBe(100);
  });

  it('a soldier with no friend nearby and enemies close feels isolated', () => {
    const alone = situation(0, 1);
    tactics(alone.w, 2, alone.enemies);
    // Morale is charged at each look (every half second), so up to one look interval may not be charged yet.
    const lost = 100 - alone.me.morale;
    expect(lost).toBeLessThanOrEqual(2 * SITUATION.isolated + 0.01);
    expect(lost).toBeGreaterThanOrEqual(1.5 * SITUATION.isolated - 0.01);
  });

  it('a regiment that has lost half its men keeps losing morale near the enemy, and cannot fully recover', () => {
    const a = arena();
    const w = a.world;
    const reg = regiment(w, 1, 'swordsman', 6, 32, 34, 0, -1);
    for (const u of reg.slice(3)) w.units.delete(u.id); // 3 of 6 fell
    const foes = regiment(w, 2, 'swordsman', 3, 32, 31, 0, 1);
    still([...reg.slice(0, 3), ...foes]);
    tactics(w, 2);
    expect(reg[0].morale).toBeLessThan(100);
    // Safe again: it rallies only up to the ceiling its losses allow.
    for (const f of foes) w.units.delete(f.id);
    reg[0].morale = 100;
    tactics(w, 10);
    expect(reg[0].morale).toBeLessThanOrEqual(100 - SITUATION.casualtyCeiling * 0.5 + 0.01);
  });

  it('a regiment that has withdrawn is not rested back past what its losses allow', () => {
    const a = arena();
    const w = a.world;
    const reg = regiment(w, 1, 'swordsman', 6, 32, 34, 0, -1);
    for (const u of reg.slice(3)) w.units.delete(u.id); // 3 of 6 fell
    reg[0].withdrawing = true; // pulled out, now standing safe
    for (let i = 0; i < 300; i++) a.game.step(); // 30 s of rest, with normal morale recovery
    expect(reg[0].withdrawing).toBe(true);
    // The ceiling is applied at each look (half a second), so up to 2 points of recovery sit on top of it.
    expect(reg[0].morale).toBeLessThanOrEqual(100 - SITUATION.casualtyCeiling * 0.5 + 2.01);
  });

  it('one soldier running away does not make a whole army flee', () => {
    const a = arena();
    const w = a.world;
    const army = [...regiment(w, 1, 'swordsman', 6, 30, 32, 0, -1), ...regiment(w, 1, 'spearman', 6, 36, 32, 0, -1)];
    const foes = regiment(w, 2, 'swordsman', 6, 33, 29, 0, 1);
    still([...army, ...foes]);
    startRout(w, army[0]);
    tactics(w, 5);
    const routing = army.filter((u) => u.routing > 0).length;
    expect(routing).toBe(1);
    expect(Math.min(...army.slice(1).map((u) => u.morale))).toBeGreaterThan(50);
  });
});
