// Tactical Warfare 2.0 — what the scenarios must show, measured over several seeds.
//
// No test scripts a winner. Each compares two decisions on the same armies and asserts the
// direction of the difference (who wins more often, who loses more men, who breaks sooner): the
// properties the design asks for. Thresholds are majorities, so a single lucky seed cannot flip them.

import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/tactical/battle.ts';
import { SCENARIOS } from '../../src/tactical/scenarios.ts';
import type { BattleResult, Side } from '../../src/tactical/types.ts';

const SEEDS = [1, 2, 3, 4, 5, 6];

function sample(scenario: string, variant: string) {
  const runs: BattleResult[] = SEEDS.map((s) => runBattle(SCENARIOS[scenario].variants[variant](), s));
  const n = runs.length;
  return {
    wins: (side: Side) => runs.filter((r) => r.winner === side).length,
    dead: (side: Side) => runs.reduce((a, r) => a + r.sides[side].dead, 0) / n,
    seconds: runs.reduce((a, r) => a + r.seconds, 0) / n,
  };
}

const MAJORITY = Math.ceil(SEEDS.length * 0.75);
const BLUE = 1, RED = 2;

describe('30 against 90 in the pass', { timeout: 60_000 }, () => {
  it('a tired attacker loses in the pass but wins the same fight on open ground', () => {
    expect(sample('30v90', 'rotate-frontal-tired').wins(BLUE)).toBeGreaterThanOrEqual(MAJORITY);
    expect(sample('30v90', 'open-frontal-tired').wins(RED)).toBeGreaterThanOrEqual(MAJORITY);
  });

  it('an attacker heavy in spears loses in the pass but wins on open ground', () => {
    expect(sample('30v90', 'rotate-frontal-spearheavy').wins(BLUE)).toBeGreaterThanOrEqual(MAJORITY);
    expect(sample('30v90', 'open-frontal-spearheavy').wins(RED)).toBeGreaterThanOrEqual(MAJORITY);
  });

  it('numbers still count: a fresh, balanced 90 forces the pass head-on', () => {
    expect(sample('30v90', 'rotate-frontal').wins(RED)).toBeGreaterThanOrEqual(MAJORITY);
  });

  it('the pass costs the attacker far more than open ground', () => {
    expect(sample('30v90', 'rotate-frontal').dead(RED)).toBeGreaterThan(sample('30v90', 'open-frontal').dead(RED) * 1.2);
  });

  it('a defender who leaves the pass to fight forward loses it cheaply', () => {
    expect(sample('30v90', 'forward-frontal').dead(RED)).toBeLessThan(sample('30v90', 'rotate-frontal').dead(RED) * 0.6);
  });

  it('rotating fresh men into the line costs the attacker more than a static line', () => {
    expect(sample('30v90', 'rotate-frontal').dead(RED)).toBeGreaterThan(sample('30v90', 'static-frontal').dead(RED));
  });

  it('the attacker has cheaper strategies than a frontal assault: missiles first, or pin and turn the flank', () => {
    const frontal = sample('30v90', 'rotate-frontal').dead(RED);
    expect(sample('30v90', 'rotate-archers').dead(RED)).toBeLessThan(frontal * 0.7);
    const combined = sample('30v90', 'rotate-combined');
    expect(combined.wins(RED)).toBeGreaterThanOrEqual(MAJORITY);
    expect(combined.dead(RED)).toBeLessThan(frontal * 0.7);
  });

  it('a flank march without pinning the front is no sure thing', () => {
    expect(sample('30v90', 'rotate-flank').wins(RED)).toBeLessThan(sample('30v90', 'rotate-combined').wins(RED));
  });
});

describe('the required scenarios', { timeout: 60_000 }, () => {
  it('1. cavalry breaks infantry faster from a flank or the rear than through its front', () => {
    const front = sample('infantry-cavalry', 'front');
    expect(sample('infantry-cavalry', 'rear').dead(BLUE)).toBeLessThan(front.dead(BLUE));
    expect(sample('infantry-cavalry', 'flank').dead(BLUE)).toBeLessThan(front.dead(BLUE));
  });

  it('2. braced spears stop a frontal charge; the same spears caught marching do not', () => {
    expect(sample('spears-charge', 'braced').wins(BLUE)).toBe(SEEDS.length);
    expect(sample('spears-charge', 'marching').wins(RED)).toBeGreaterThanOrEqual(MAJORITY);
    expect(sample('spears-charge', 'square').wins(BLUE)).toBe(SEEDS.length);
  });

  it('3. high ground saves the defender men', () => {
    expect(sample('high-ground', 'hill').dead(BLUE)).toBeLessThan(sample('high-ground', 'flat').dead(BLUE));
  });

  it('4. a narrow bridge holds out longer than a wide ford', () => {
    expect(sample('bridge', 'bridge').seconds).toBeGreaterThan(sample('bridge', 'ford').seconds * 1.5);
  });

  it('5. a defence breaks sooner when struck in the flank; a square holds longer against the rear', () => {
    expect(sample('flank-defence', 'flank').seconds).toBeLessThan(sample('flank-defence', 'front').seconds);
    expect(sample('flank-defence', 'square-rear').seconds).toBeGreaterThan(sample('flank-defence', 'rear').seconds);
  });

  it('6. equal rested armies split their wins; fatigue decides an otherwise equal fight', () => {
    const rested = sample('fatigue', 'rested');
    expect(rested.wins(BLUE)).toBeGreaterThan(0);
    expect(rested.wins(RED)).toBeGreaterThan(0);
    expect(sample('fatigue', 'tired').wins(BLUE)).toBeGreaterThanOrEqual(MAJORITY);
  });

  it('7. pulling a wavering line back behind a reserve wins more often than leaving it to die', () => {
    expect(sample('retreat', 'walk').wins(BLUE)).toBeGreaterThan(sample('retreat', 'stay').wins(BLUE));
  });

  it('9. archers caught by cavalry need a screen', () => {
    expect(sample('archers-cavalry', 'unscreened').wins(RED)).toBe(SEEDS.length);
    expect(sample('archers-cavalry', 'screened').wins(BLUE)).toBe(SEEDS.length);
  });
});
