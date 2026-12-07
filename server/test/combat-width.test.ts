// Battle Engine 2.0 — combat width: a soldier can only be fought in melee by one enemy per side
// (front, left flank, right flank, rear). Attackers without a free contact slot deal no melee damage.
import { describe, expect, it } from 'vitest';
import { contactSector, contactSlots } from '../src/sim/contact.ts';
import { arena, mountains } from './lab/battle-lab.ts';

/** A tough victim at (32, 32) facing north, with `n` attackers in a ring at `r` tiles. */
function ring(n: number, r = 0.7, order = true) {
  const a = arena();
  const w = a.world;
  const victim = w.addUnit('swordsman', 1, 32, 32);
  victim.fx = 0;
  victim.fy = -1;
  victim.hp = 5000;
  victim.hold = true;
  victim.post = { x: 32, y: 32 };
  const attackers = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2;
    const u = w.addUnit('swordsman', 2, 32 + Math.cos(ang) * r, 32 + Math.sin(ang) * r);
    attackers.push(u);
  }
  if (order) a.game.enqueue(2, { kind: 'attack', unitIds: attackers.map((u) => u.id), targetId: victim.id });
  return { a, w, victim, attackers };
}

describe('combat width (contact slots)', () => {
  it('sectors: front, left flank, right flank and rear relative to where the victim faces', () => {
    const v = { x: 0, y: 0, fx: 0, fy: -1 };
    expect(contactSector(v, 0, -1)).toBe(0); // in front
    expect(contactSector(v, 1, 0)).not.toBe(contactSector(v, -1, 0)); // the two flanks differ
    expect([1, 2]).toContain(contactSector(v, 1, 0));
    expect([1, 2]).toContain(contactSector(v, -1, 0));
    expect(contactSector(v, 0, 1)).toBe(3); // behind
  });

  it('a soldier surrounded by 8 can be struck by at most 4 at once; the others deal no melee damage', () => {
    const { a, w, attackers } = ring(8);
    for (let i = 0; i < 25; i++) a.game.step(); // 2.5 s: several attack cycles
    const strikers = attackers.filter((u) => u.lastStrike > 0);
    expect(strikers.length).toBeLessThanOrEqual(4);
    expect(strikers.length).toBeGreaterThanOrEqual(2);
    expect(w.lab!.get('contact.denied') ?? 0).toBeGreaterThan(0);
  });

  it('comrades shoulder to shoulder close those sides: nobody can fight the soldier from there', () => {
    const most = (comrades: [number, number][]) => {
      const { a, w, victim } = ring(8);
      for (const [x, y] of comrades) {
        const c = w.addUnit('swordsman', 1, x, y);
        [c.fx, c.fy, c.hp, c.cooldown, c.hold, c.post] = [0, -1, 5000, 1e9, true, { x, y }];
      }
      let max = 0;
      for (let i = 0; i < 30; i++) {
        victim.morale = 100;
        a.game.step();
        max = Math.max(max, contactSlots(w).count(victim.id));
      }
      return max;
    };
    expect(most([[31.1, 32], [32.9, 32]])).toBeLessThanOrEqual(2); // front and rear only
    expect(most([[31.1, 32], [32.9, 32], [32, 32.9]])).toBeLessThanOrEqual(1); // front only
  });

  it('terrain closes a flank: no enemy can fight a soldier from the side where the mountain is', () => {
    const most = (walled: boolean) => {
      const a = arena();
      const w = a.world;
      if (walled) {
        mountains(w, 31, 30, 32, 35);
        mountains(w, 33, 30, 34, 35);
      }
      const v = w.addUnit('swordsman', 1, 32.5, 32.5);
      [v.fx, v.fy, v.hp, v.hold, v.post, v.cooldown] = [0, -1, 5000, true, { x: 32.5, y: 32.5 }, 1e9];
      const foes = [[32.5, 31.8], [32.05, 32.38], [32.95, 32.38]].map(([x, y]) => w.addUnit('swordsman', 2, x, y));
      a.game.enqueue(2, { kind: 'attack', unitIds: foes.map((u) => u.id), targetId: v.id });
      let max = 0;
      for (let i = 0; i < 20; i++) {
        v.morale = 100;
        a.game.step();
        max = Math.max(max, contactSlots(w).count(v.id));
      }
      return max;
    };
    expect(most(false)).toBe(3);
    expect(most(true)).toBe(1);
  });

  it('an attacker keeps its slot while it stays in contact (no flickering between attackers)', () => {
    const { a, attackers } = ring(6);
    for (let i = 0; i < 10; i++) a.game.step();
    const first = new Set(attackers.filter((u) => u.lastStrike > 0).map((u) => u.id));
    for (let i = 0; i < 40; i++) a.game.step();
    const later = new Set(attackers.filter((u) => u.lastStrike > 0).map((u) => u.id));
    expect(later).toEqual(first);
  });

  it('an attacker with no room to fight waits by its victim: it does not leave for a free enemy further away', () => {
    const { a, w, attackers } = ring(8, 0.7, false); // no order: they pick their targets themselves
    for (let i = 0; i < 5; i++) a.game.step(); // everyone engages the soldier in the middle
    const lone = w.addUnit('swordsman', 1, 32, 37); // then a free enemy shows up 5 tiles away
    [lone.hold, lone.post, lone.cooldown] = [true, { x: 32, y: 37 }, 1e9];
    let wentAway = 0;
    for (let i = 0; i < 40; i++) {
      a.game.step();
      wentAway += attackers.filter((u) => u.task?.kind === 'attack' && u.task.targetId === lone.id).length;
    }
    expect(w.lab!.get('contact.denied') ?? 0).toBeGreaterThan(0);
    expect(wentAway).toBe(0);
  });

  it('two soldiers alone still fight normally (one front slot each)', () => {
    const a = arena();
    const w = a.world;
    const b = w.addUnit('swordsman', 1, 32, 32);
    const r = w.addUnit('swordsman', 2, 32, 31.3);
    a.game.enqueue(2, { kind: 'attack', unitIds: [r.id], targetId: b.id });
    for (let i = 0; i < 60; i++) a.game.step(); // blows between soldiers are paced (TEMPO)
    expect(b.hp).toBeLessThan(70);
    expect(r.hp).toBeLessThan(70); // the victim answers back
  });
});
