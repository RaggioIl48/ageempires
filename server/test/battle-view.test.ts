// Battle Engine 2.0 — visual contract: what the client receives about each soldier's tactical state
// (cohesion, braced, disrupted, exhausted, formation). Every field is optional and appended at the
// end of the unit tuple, so older clients and older recordings keep decoding.
import { describe, expect, it } from 'vitest';
import { decodeUnit, encodeUnit } from '../../shared/codec.ts';
import { TACTICAL_FLAGS } from '../../shared/tactics.ts';
import type { UnitView } from '../../shared/protocol.ts';
import { arena } from './lab/battle-lab.ts';

const viewOf = (a: ReturnType<typeof arena>, id: number): UnitView => decodeUnit(encodeUnit(a.game.unitViews().find((v) => v.id === id)!));

describe('tactical state in the unit view', () => {
  it('a fresh soldier in line sends nothing extra (100 cohesion, no flags, line)', () => {
    const a = arena();
    const u = a.world.addUnit('swordsman', 1, 30, 30);
    const v = viewOf(a, u.id);
    expect(v.co).toBeUndefined();
    expect(v.tf).toBeUndefined();
    expect(v.fm).toBeUndefined();
  });

  it('cohesion goes out in steps of 10 (0–100) and flags the disrupted', () => {
    const a = arena();
    const u = a.world.addUnit('swordsman', 1, 30, 30);
    u.cohesion = 47;
    const v = viewOf(a, u.id);
    expect(v.co).toBe(40);
    expect(v.tf! & TACTICAL_FLAGS.disrupted).toBeTruthy();
  });

  it('braced spearmen, exhausted soldiers and the formation are reported', () => {
    const a = arena();
    const s = a.world.addUnit('spearman', 1, 30, 30);
    s.brace = 1;
    const t = a.world.addUnit('swordsman', 1, 34, 30);
    t.stamina = 10;
    t.formation = 'loose';
    const vs = viewOf(a, s.id), vt = viewOf(a, t.id);
    expect(vs.tf).toBe(TACTICAL_FLAGS.braced);
    expect(vt.tf! & TACTICAL_FLAGS.exhausted).toBeTruthy();
    expect(vt.tf! & TACTICAL_FLAGS.braced).toBeFalsy();
    expect(vt.fm).toBe('loose');
  });

  it('a tuple from before Battle Engine 2.0 (30 fields) still decodes, with no tactical state', () => {
    const old = encodeUnit({ id: 7, owner: 1, type: 'spearman', x: 2, y: 3, hp: 50, state: 'idle', sw: 1 }).slice(0, 30);
    const v = decodeUnit(old);
    expect(v.sw).toBe(1);
    expect(v.co).toBeUndefined();
    expect(v.tf).toBeUndefined();
    expect(v.fm).toBeUndefined();
  });

  it('reports charge-through only while the server rider is passing through', () => {
    const a = arena();
    const rider = a.world.addUnit('knight', 1, 30, 30);
    expect(viewOf(a, rider.id).tf).toBeUndefined();
    rider.passUntil = a.world.tick + 1;
    expect(viewOf(a, rider.id).tf).toBe(TACTICAL_FLAGS.charging);
    a.world.tick++;
    expect(viewOf(a, rider.id).tf).toBeUndefined();
  });
});
