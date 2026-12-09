// What flies is what was thrown: axes, javelins, bolts and stones instead of one arrow for
// everything. The shot event does not say who fired, so the client matches it with the soldier that
// just struck from that spot; an unseen shooter stays a plain arrow (nothing is revealed).
import { describe, expect, it } from 'vitest';
import { encodeEvent, encodeUnit } from '../../shared/codec.ts';
import type { UnitType } from '../../shared/data.ts';
import type { GameEvent, ServerMessage, UnitView } from '../../shared/protocol.ts';
import { flightArc, projectileFor, sticks, tumbleAngle } from '../../client/src/projectiles.ts';
import { ClientState } from '../../client/src/state.ts';
import { flatGame } from './helpers.ts';

describe('which projectile', () => {
  it.each([
    ['archer', 0, 'arrow'],
    ['axe_thrower', 0, 'axe'],
    ['javelin_rider', 0, 'javelin'],
    ['scorpion', 0, 'bolt'],
    ['rifleman', 1, 'bullet'],
    ['artillery', 2, 'shell'],
    ['mangonel', 2, 'stone'],
    ['trebuchet', 2, 'stone'],
    ['counterweight_trebuchet', 2, 'stone'],
  ] as [UnitType, number, string][])('%s throws a %s-class shot as %s', (type, s, look) => {
    expect(projectileFor(type, s)).toBe(look);
  });

  it('an unknown shooter keeps the generic look of the event', () => {
    expect(projectileFor(undefined, 0)).toBe('arrow');
    expect(projectileFor(undefined, 2)).toBe('shell');
  });

  it('art may declare its own projectile, but cannot turn a bullet into something else', () => {
    expect(projectileFor('archer', 0, 'javelin')).toBe('javelin');
    expect(projectileFor('archer', 0, 'nonsense')).toBe('arrow');
    expect(projectileFor('rifleman', 1, 'axe')).toBe('bullet');
  });

  it('thrown axes tumble in flight; arrows and javelins follow their path', () => {
    expect(tumbleAngle('axe', 0.5, 600, 1)).not.toBeCloseTo(tumbleAngle('axe', 0.75, 600, 1), 1);
    expect(tumbleAngle('arrow', 0.5, 600, 1)).toBe(tumbleAngle('arrow', 0.75, 600, 1));
  });

  it('a bolt flies flatter than a javelin, and a javelin flatter than an arrow', () => {
    expect(flightArc('bolt', 200)).toBeLessThan(flightArc('javelin', 200));
    expect(flightArc('javelin', 200)).toBeLessThan(flightArc('arrow', 200));
  });

  it('stones and shells leave nothing stuck in the ground', () => {
    expect(['arrow', 'javelin', 'bolt', 'axe'].every((l) => sticks(l as never))).toBe(true);
    expect(['bullet', 'shell', 'stone'].some((l) => sticks(l as never))).toBe(false);
  });
});

const welcome = (size = 40): ServerMessage =>
  ({
    t: 'welcome', you: 1,
    map: { size, tilesRle: [0, size * size] },
    players: [], nodes: [],
    settings: { maxPlayers: 2, mapSize: 'small', durationMin: 20, diplomacy: 'free', chat: true, fog: false },
  }) as unknown as ServerMessage;

describe('matching the shot with its shooter', () => {
  const view = (over: Partial<UnitView>): UnitView => ({ id: 1, owner: 2, type: 'axe_thrower', x: 5, y: 5, hp: 50, state: 'attacking', ...over });
  const shot: GameEvent = { k: 'shot', x1: 5, y1: 5, x2: 8, y2: 5, s: 0 };
  const run = (units: UnitView[]) => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    s.apply({ t: 'd', k: 10, u: units.map(encodeUnit), e: [encodeEvent(shot)] }, 1000);
    return s;
  };

  it('uses the soldier that struck from that spot in this step, and turns him toward the target', () => {
    const s = run([view({ sk: 10, fc: 4 })]);
    expect(s.effects[0].look).toBe('axe');
    expect(s.effects[0].by).toEqual({ type: 'axe_thrower', owner: 2 });
    expect(s.units.get(1)!.face).toBeCloseTo(Math.atan2(1.5, 3), 5);
  });

  it('does not guess from a bystander who did not fire', () => {
    expect(run([view({})]).effects[0]).toMatchObject({ look: 'arrow' });
    expect(run([view({})]).effects[0].by).toBeUndefined();
  });

  it('a shooter hidden by the fog stays an unidentified arrow', () => {
    expect(run([]).effects[0]).toMatchObject({ look: 'arrow' });
  });

  it('follows a real server battle: every axe thrown is drawn as an axe', () => {
    const g = flatGame();
    const w = g.world;
    for (const b of [...w.buildings.values()]) w.removeBuilding(b.id);
    w.setRelation(1, 2, 'war');
    const thrower = w.addUnit('axe_thrower', 1, 10.5, 20.5);
    const victim = w.addUnit('spearman', 2, 13.5, 20.5);
    g.enqueue(1, { kind: 'attack', unitIds: [thrower.id], targetId: victim.id });
    const s = new ClientState();
    s.apply(welcome(w.size), 0);
    const looks: string[] = [];
    for (let i = 0; i < 80; i++) {
      g.step();
      const mine = w.events.filter((e) => e.k === 'shot');
      s.apply({ t: 'd', k: w.tick, u: g.unitViews().map(encodeUnit), e: mine.map(encodeEvent) }, w.tick * 100);
      for (const fx of s.effects) if (fx.e.k === 'shot' && fx.t0 === w.tick * 100) looks.push(fx.look!);
    }
    expect(looks.length).toBeGreaterThan(0);
    expect(new Set(looks)).toEqual(new Set(['axe']));
  });

  it('a corpse keeps the angle the soldier was drawn with', () => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    s.apply({ t: 'd', k: 1, u: [encodeUnit(view({}))] }, 100);
    s.units.get(1)!.turn = 2.2;
    s.apply({ t: 'd', k: 2, ur: [1], e: [encodeEvent({ k: 'death', x: 5, y: 5 })] }, 200);
    expect(s.corpses[0].face).toBe(2.2);
  });
});
