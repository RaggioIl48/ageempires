// Tactical Warfare 2.0 — cost measurement: how the core scales with the number of regiments.
//
// Two armies of `perSide` regiments in battle lines (mixed swordsmen, spearmen and archers) close
// and fight on an open map large enough for them. The simulation is stepped to the end (or a time
// cap) and the cost per simulated second is reported.

import { TacticalBattle } from './battle.ts';
import { TICK } from './rules.ts';
import type { RegimentSpec, ScenarioSpec } from './types.ts';

export interface BenchRow {
  regiments: number;
  men: number;
  /** Mean wall-clock milliseconds to simulate one second of battle. */
  msPerSimSecond: number;
  /** Worst single 0.1 s step, ms. */
  worstStepMs: number;
  simSeconds: number;
  /** Share of real time a 16-player match would spend on this battle at 10 steps/s (1 = all of it). */
  loadAt10Hz: number;
}

export function benchScenario(perSide: number, menPer = 20): ScenarioSpec {
  const cols = Math.ceil(Math.sqrt(perSide * 2));
  const size = Math.max(64, cols * 14 + 40);
  const regs: RegimentSpec[] = [];
  const types = ['swordsman', 'spearman', 'swordsman', 'archer'] as const;
  for (const side of [1, 2] as const)
    for (let i = 0; i < perSide; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      const type = types[i % types.length];
      regs.push({
        id: `${side === 1 ? 'B' : 'R'}${i}`,
        side,
        type,
        men: menPer,
        x: 20 + col * 12,
        y: side === 1 ? size / 2 - 8 - row * 8 : size / 2 + 8 + row * 8,
        facing: side === 1 ? 90 : -90,
        formation: type === 'archer' ? 'loose' : 'line',
        order: { kind: 'attack', target: 'nearest' },
      });
    }
  return {
    name: `bench ${perSide} v ${perSide}`,
    description: 'Battle lines closing on open ground.',
    terrain: { size },
    regiments: regs,
    retreat: { 1: { x: size / 2, y: 1 }, 2: { x: size / 2, y: size - 2 } },
    maxSeconds: 120,
  };
}

export function bench(perSide: number, seed = 1, menPer = 20): BenchRow {
  const b = new TacticalBattle(benchScenario(perSide, menPer), seed);
  let worst = 0;
  const t0 = performance.now();
  while (!b.done) {
    const s = performance.now();
    b.step();
    worst = Math.max(worst, performance.now() - s);
  }
  const total = performance.now() - t0;
  const simSeconds = b.tick * TICK;
  const ms = total / Math.max(TICK, simSeconds);
  return {
    regiments: perSide * 2,
    men: perSide * 2 * menPer,
    msPerSimSecond: Math.round(ms * 100) / 100,
    worstStepMs: Math.round(worst * 100) / 100,
    simSeconds: Math.round(simSeconds * 10) / 10,
    loadAt10Hz: Math.round((ms / 1000) * 1000) / 1000,
  };
}
