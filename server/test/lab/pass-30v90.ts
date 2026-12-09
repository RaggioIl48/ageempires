// Tactical Warfare 2.0 baseline: the "30 against 90" reference battle on the real per-soldier engine.
//
// Blue (30: 24 swordsmen + 6 spearmen) holds the upper mouth of a 4-tile pass on level-2 ground,
// facing south. Red (90 swordsmen, 15 regiments) starts on the plain below and attacks. The same
// armies are also run on open flat ground. Nothing favours a side; the result comes from the engine.

import type { Unit } from '../../src/sim/world.ts';
import { arena, charge, fight, hill, mountains, regiment, type LabResult } from './battle-lab.ts';

const S = 1, N = -1;

function holdPost(units: Unit[]): void {
  for (const u of units) {
    u.hold = true;
    u.post = { x: u.x, y: u.y };
  }
}

/** 15 regiments of 6 swordsmen in three lines of five, centred on (cx, cy), facing north. */
function horde(a: ReturnType<typeof arena>, cx: number, cy: number): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < 15; i++) {
    const col = i % 5, row = Math.floor(i / 5);
    out.push(...regiment(a.world, 2, 'swordsman', 6, cx + (col - 2) * 6.3, cy + row * 3, 0, N, 6));
  }
  return out;
}

export function pass30v90(withPass: boolean): LabResult {
  const a = arena(64);
  if (withPass) {
    hill(a.world, 0, 0, 64, 30, 2); // the plateau the defenders hold
    mountains(a.world, 0, 26, 30, 38); // the pass: x 30–34, y 26–38
    mountains(a.world, 34, 26, 64, 38);
  }
  const front = regiment(a.world, 1, 'swordsman', 12, 32, 27, 0, S, 4);
  const second = regiment(a.world, 1, 'swordsman', 12, 32, 23.5, 0, S, 4);
  const spears = regiment(a.world, 1, 'spearman', 6, 32, 20.5, 0, S, 3);
  const blue = [...front, ...second, ...spears];
  holdPost(blue);
  const red = horde(a, 32, 44);
  charge(a, red, front[0]);
  return fight(a, withPass ? 'B1 30 v 90, pass on high ground' : 'B2 30 v 90, open flat ground', { 1: blue, 2: red }, 240, undefined, true, 0.2);
}
