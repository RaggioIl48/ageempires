// Battle Engine 2.0 — terrain: a cavalry charge downhill hits harder, uphill it loses momentum;
// forests cap the order a formation can keep (see cohesion-morale.test.ts).
import { describe, expect, it } from 'vitest';
import { TERRAIN } from '../../shared/tactics.ts';
import { strike } from '../src/sim/combat.ts';
import { chargeSlope } from '../src/sim/tactics.ts';
import { arena, hill } from './lab/battle-lab.ts';

/** A knight charges a swordsman; the knight stands on a hill of `riderLevel`, the swordsman on one of `footLevel`. */
function chargeOn(riderLevel: number, footLevel: number) {
  const a = arena();
  const w = a.world;
  if (riderLevel) hill(w, 20, 20, 32, 31, riderLevel);
  if (footLevel) hill(w, 20, 31, 32, 44, footLevel);
  const v = w.addUnit('swordsman', 1, 26, 32);
  [v.fx, v.fy, v.hp] = [0, -1, 500];
  const k = w.addUnit('knight', 2, 26, 31.2);
  k.lastStrike = -Infinity;
  const hBefore = v.hp;
  strike(w, 2, w.statsOf(k).attack, 'cavalry', k, { kind: 'unit', unit: v }, k);
  return { dmg: hBefore - v.hp, cohesionLost: 100 - v.cohesion, w, diff: w.unitHeight(k) - w.unitHeight(v) };
}

describe('charge slope', () => {
  it('the multiplier grows with the height the rider has over its target, within its limits', () => {
    expect(chargeSlope(0)).toBe(1);
    expect(chargeSlope(1)).toBeCloseTo(1 + TERRAIN.chargePerLevel);
    expect(chargeSlope(-1)).toBeCloseTo(1 - TERRAIN.chargePerLevel);
    expect(chargeSlope(10)).toBe(TERRAIN.chargeMax);
    expect(chargeSlope(-10)).toBe(TERRAIN.chargeMin);
  });

  it('downhill the charge hits harder and breaks more order than on the flat; uphill, less', () => {
    const flat = chargeOn(0, 0);
    const down = chargeOn(1, 0);
    const up = chargeOn(0, 1);
    expect(down.diff).toBeGreaterThan(0);
    expect(up.diff).toBeLessThan(0);
    expect(down.dmg).toBeGreaterThan(flat.dmg);
    expect(up.dmg).toBeLessThan(flat.dmg);
    expect(down.cohesionLost).toBeGreaterThan(flat.cohesionLost);
    expect(up.cohesionLost).toBeLessThan(flat.cohesionLost);
    expect(down.w.lab!.get('terrain.chargeDownhill')).toBe(1);
    expect(up.w.lab!.get('terrain.chargeUphill')).toBe(1);
  });
});
