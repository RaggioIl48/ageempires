// Battle Engine 2.0 — battles last long enough to react: reorganise, send reserves, manoeuvre.
// The ranges are targets for the laboratory's reference battles, not timers: nothing in the engine
// forces a battle to end or to go on.
import { describe, expect, it } from 'vitest';
import { largeSize, mediumSize, skirmishSize } from './lab/strategy.ts';

describe('battle durations', () => {
  it('a skirmish (one regiment each) lasts 15 to 30 seconds', () => {
    const r = skirmishSize();
    // It ends by itself: a side breaks (in a mirror match both regiments may break together).
    expect(Math.min(r.sides[1].steady, r.sides[2].steady)).toBe(0);
    expect(r.seconds).toBeGreaterThanOrEqual(15);
    expect(r.seconds).toBeLessThanOrEqual(30);
  });

  it('a medium battle (28 a side) lasts 30 to 90 seconds', () => {
    const r = mediumSize();
    expect(r.winner).not.toBe(0);
    expect(r.seconds).toBeGreaterThanOrEqual(30);
    expect(r.seconds).toBeLessThanOrEqual(90);
  });

  it('a large battle (68 a side) lasts 1 to 3 minutes', () => {
    const r = largeSize();
    expect(r.winner).not.toBe(0);
    expect(r.seconds).toBeGreaterThanOrEqual(60);
    expect(r.seconds).toBeLessThanOrEqual(180);
  });
});
