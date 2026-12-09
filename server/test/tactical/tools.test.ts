// Tactical Warfare 2.0 — the diagnostic tools: replay page and cost benchmark.

import { describe, expect, it } from 'vitest';
import { TacticalBattle } from '../../src/tactical/battle.ts';
import { bench, benchScenario } from '../../src/tactical/bench.ts';
import { replayHtml } from '../../src/tactical/replay-html.ts';
import { SCENARIOS } from '../../src/tactical/scenarios.ts';

describe('replay page', () => {
  it('embeds the whole replay and the report in one self-contained page', () => {
    const b = new TacticalBattle(SCENARIOS.bridge.variants.bridge(), 1, { variant: 'bridge', replay: true });
    const res = b.run();
    const html = replayHtml(b.replay!, res);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain(res.factors[0].replace(/</g, '&lt;').slice(0, 20));
    expect(b.replay!.frames.length).toBeGreaterThan(10);
    expect(html).not.toMatch(/<(link|img)\b|src=|https?:/);
    // Only the page's own script element closes.
    expect(html.match(/<\/script>/g)!.length).toBe(1);
  });

  it('cannot be broken out of by a regiment or event text', () => {
    const b = new TacticalBattle(SCENARIOS.bridge.variants.bridge(), 1, { replay: true });
    const res = b.run();
    b.replay!.events.push({ t: 1, text: '</script><script>alert(1)</script>' });
    expect(replayHtml(b.replay!, res).match(/<\/script>/g)!.length).toBe(1);
  });
});

describe('cost benchmark', () => {
  it('builds the same field every time and measures it', () => {
    expect(JSON.stringify(benchScenario(6))).toBe(JSON.stringify(benchScenario(6)));
    const row = bench(4);
    expect(row.regiments).toBe(8);
    expect(row.men).toBe(160);
    expect(row.simSeconds).toBeGreaterThan(0);
    expect(row.msPerSimSecond).toBeGreaterThan(0);
  });
});
