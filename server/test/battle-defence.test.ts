// Battle Engine 2.0 — a small, well organised army can resist one three or four times its size when
// the conditions favour it (narrow ground, height, a shield wall), and not otherwise.
import { describe, expect, it } from 'vitest';
import { favourableDefence } from './lab/strategy.ts';

describe('favourable defence', () => {
  const pass3 = favourableDefence(3);
  const pass4 = favourableDefence(4);
  const open3 = favourableDefence(3, 'wall', true);

  it('against three times its number in a pass, a shield wall holds long and takes a heavy toll', () => {
    expect(pass3.seconds).toBeGreaterThanOrEqual(35);
    // It puts far more enemies to flight than it has men.
    expect(pass3.sides[2].routs).toBeGreaterThanOrEqual(pass3.sides[1].start);
  });

  it('against four times its number it still resists (it is not guaranteed to win)', () => {
    expect(pass4.seconds).toBeGreaterThanOrEqual(30);
    expect(pass4.sides[2].routs).toBeGreaterThanOrEqual(10);
  });

  it('the same troops in the open, with nothing guarding their sides, do much worse', () => {
    expect(open3.winner).toBe(2);
    expect(open3.sides[2].routs).toBeLessThan(pass3.sides[2].routs / 2);
  });
});
