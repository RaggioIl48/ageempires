// Tactical Warfare 2.0 baseline on the real engine (see docs/TACTICAL_WARFARE_V2.md §2).
// Asserts bookkeeping only; the measured outcome is written to TACTICAL_BASELINE_OUT when set.

import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { summary } from './lab/battle-lab.ts';
import { pass30v90 } from './lab/pass-30v90.ts';

describe('30 v 90 on the per-soldier engine', () => {
  it('runs both terrains with consistent bookkeeping', () => {
    const results = [pass30v90(true), pass30v90(false)];
    for (const r of results) {
      for (const s of [1, 2] as const) {
        const side = r.sides[s];
        expect(side.alive + side.dead).toBe(side.start);
        expect(side.alive).toBeGreaterThanOrEqual(0);
        expect(side.steady).toBeLessThanOrEqual(side.alive);
      }
      console.log(summary(r));
    }
    if (process.env.TACTICAL_BASELINE_OUT) writeFileSync(process.env.TACTICAL_BASELINE_OUT, JSON.stringify(results, null, 2));
  }, 120_000);
});
