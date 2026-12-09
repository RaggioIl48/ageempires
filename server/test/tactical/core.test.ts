// Tactical Warfare 2.0 — invariants of the experimental regiment core.
//
// Determinism (same scenario + seed → same battle), conservation of men, a bound on damage per
// step, terrain that blocks, formations and turns that take time, and fog: an army never reacts to
// an enemy it cannot see.

import { describe, expect, it } from 'vitest';
import { runBattle, TacticalBattle } from '../../src/tactical/battle.ts';
import { men } from '../../src/tactical/regiment.ts';
import { SCENARIOS } from '../../src/tactical/scenarios.ts';
import type { BattleResult, RegimentSpec, ScenarioSpec } from '../../src/tactical/types.ts';

const fingerprint = (r: BattleResult) => JSON.stringify({ ...r, simMs: 0 });

const duel = (regiments: RegimentSpec[], extra: Partial<ScenarioSpec> = {}): ScenarioSpec => ({
  name: 'test',
  description: 'test',
  terrain: { size: 64 },
  regiments,
  retreat: { 1: { x: 32, y: 1 }, 2: { x: 32, y: 63 } },
  maxSeconds: 60,
  ...extra,
});

describe('tactical core: determinism', { timeout: 60_000 }, () => {
  it('replays the same battle from the same scenario and seed', () => {
    const spec = () => SCENARIOS['30v90'].variants['rotate-combined']();
    const a = new TacticalBattle(spec(), 7, { replay: true });
    const b = new TacticalBattle(spec(), 7, { replay: true });
    const ra = a.run(), rb = b.run();
    expect(fingerprint(ra)).toBe(fingerprint(rb));
    expect(JSON.stringify(a.replay)).toBe(JSON.stringify(b.replay));
  });

  it('lets the seed change the luck of a fight, not its rules', () => {
    const spec = SCENARIOS.fatigue.variants.rested;
    const prints = new Set([1, 2, 3, 4, 5].map((s) => fingerprint(runBattle(spec(), s))));
    expect(prints.size).toBeGreaterThan(1);
  });
});

describe('tactical core: invariants over every scenario', { timeout: 60_000 }, () => {
  for (const [name, entry] of Object.entries(SCENARIOS))
    for (const [variant, make] of Object.entries(entry.variants))
      it(`${name} / ${variant}`, () => {
        const b = new TacticalBattle(make(), 1);
        const spec = b.spec;
        while (!b.done) {
          b.step();
          for (const r of b.regs) {
            expect(r.hp).toBeGreaterThanOrEqual(0);
            expect(men(r)).toBeLessThanOrEqual(r.startMen);
            expect(r.morale).toBeGreaterThanOrEqual(0);
            expect(r.stamina).toBeGreaterThanOrEqual(0);
            expect(r.cohesion).toBeGreaterThanOrEqual(0);
            // Formed regiments never stand on impassable ground (routers may brush a cliff edge).
            if (r.state !== 'destroyed' && r.state !== 'routing' && r.state !== 'shattered') expect(b.terrain.passable(r.x, r.y)).toBe(true);
          }
        }
        const res = b.result();
        for (const s of [1, 2] as const) {
          const S = res.sides[s];
          expect(S.alive + S.dead).toBe(S.start);
          expect(S.alive).toBeGreaterThanOrEqual(0);
          expect(S.steady).toBeLessThanOrEqual(S.alive);
          expect(S.participation).toBeGreaterThanOrEqual(0);
          expect(S.participation).toBeLessThanOrEqual(1);
        }
        expect(res.seconds).toBeLessThanOrEqual((spec.maxSeconds ?? 300) + 0.1);
        expect(b.maxStepDamageRatio).toBeLessThanOrEqual(1);
        expect(res.factors.length).toBeGreaterThan(0);
      });
});

describe('tactical core: fog of war', { timeout: 60_000 }, () => {
  const wall = { x0: 20, y0: 28, x1: 44, y1: 30 };
  const armies = (): RegimentSpec[] => [
    { id: 'B', side: 1, type: 'swordsman', men: 10, x: 32, y: 24, facing: 90 },
    { id: 'R', side: 2, type: 'swordsman', men: 10, x: 32, y: 34, facing: -90, order: { kind: 'attack', target: 'nearest' } },
  ];

  it('an army ordered to attack the nearest enemy does not react to one hidden behind a ridge', () => {
    const b = new TacticalBattle(duel(armies(), { terrain: { size: 64, blocked: [wall] } }), 1);
    while (!b.done) b.step();
    const red = b.regs.find((r) => r.key === 'R')!;
    expect(b.firstContact).toBe(-1);
    expect(red.y).toBeCloseTo(34, 5);
  });

  it('the same army attacks once the ridge is gone', () => {
    const b = new TacticalBattle(duel(armies()), 1);
    while (!b.done) b.step();
    expect(b.firstContact).toBeGreaterThanOrEqual(0);
  });
});

describe('tactical core: change takes time', { timeout: 60_000 }, () => {
  it('a formation change completes only after its reform time', () => {
    const b = new TacticalBattle(duel([{ id: 'B', side: 1, type: 'spearman', men: 12, x: 32, y: 20, facing: 90 }]), 1);
    const r = b.regs[0];
    b.issue(r, { kind: 'formation', formation: 'square' });
    for (let i = 0; i < 10; i++) b.step();
    expect(r.formation).toBe('line');
    for (let i = 0; i < 100 && r.formation !== 'square'; i++) b.step();
    expect(r.formation).toBe('square');
    expect(b.time).toBeGreaterThan(5);
  });

  it('a regiment does not about-face instantly', () => {
    const b = new TacticalBattle(duel([{ id: 'B', side: 1, type: 'swordsman', men: 12, x: 32, y: 20, facing: 90, order: { kind: 'face', deg: -90 } }]), 1);
    const r = b.regs[0];
    for (let i = 0; i < 10; i++) b.step();
    expect(r.fy).toBeGreaterThan(-0.99); // still turning after 1 s
    for (let i = 0; i < 100; i++) b.step();
    expect(r.fy).toBeCloseTo(-1, 3);
  });
});
