// Tactical Warfare 2.0 — the inactive adapter from an official world, and the isolation guarantee.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TILE_MOUNTAIN } from '../../../shared/data.ts';
import { World } from '../../src/sim/world.ts';
import { worldToScenario } from '../../src/tactical/adapter.ts';
import { runBattle } from '../../src/tactical/battle.ts';

function sampleWorld(): World {
  const w = new World(48);
  w.addPlayer(1, 'Blue', '#00f', { x: 5, y: 5 });
  w.addPlayer(2, 'Red', '#f00', { x: 40, y: 40 });
  for (let x = 0; x < 48; x++) if (x < 18 || x > 24) w.tiles[22 * 48 + x] = TILE_MOUNTAIN; // a ridge with a gap
  for (let i = 0; i < 6; i++) {
    const u = w.addUnit('swordsman', 1, 18 + i, 18);
    u.reg = 7;
    u.fx = 0;
    u.fy = 1;
  }
  for (let i = 0; i < 4; i++) w.addUnit('spearman', 2, 19 + i, 28).fy = -1; // loose soldiers, no regiment
  w.addUnit('worker', 1, 10, 10);
  return w;
}

describe('adapter from an official world (inactive)', () => {
  it('groups soldiers into regiments, copies the ground and leaves the world untouched', () => {
    const w = sampleWorld();
    const before = JSON.stringify([...w.units.values()]);
    const { spec, regimentOf } = worldToScenario(w, { sides: { 1: 1, 2: 2 }, defender: 1 });
    expect(JSON.stringify([...w.units.values()])).toBe(before);

    expect(spec.regiments.map((r) => [r.id, r.side, r.type, r.men])).toEqual([
      ['reg7', 1, 'swordsman', 6],
      [expect.stringMatching(/^p2-spearman-/), 2, 'spearman', 4],
    ]);
    const blue = spec.regiments[0];
    expect(blue.facing).toBeCloseTo(90, 5);
    expect(blue.files).toBe(6);
    expect(regimentOf.size).toBe(10); // the worker is left out
    expect(spec.terrain.tiles!.blocked[22 * 48 + 0]).toBe(1);
    expect(spec.terrain.tiles!.blocked[22 * 48 + 20]).toBe(0);
  });

  it('produces a scenario the core runs to a valid end', () => {
    const { spec } = worldToScenario(sampleWorld(), { sides: { 1: 1, 2: 2 } });
    spec.regiments[1].order = { kind: 'attack', target: 'nearest' };
    const r = runBattle(spec, 1);
    expect(r.firstContact).toBeGreaterThanOrEqual(0);
    expect(r.sides[1].alive + r.sides[1].dead).toBe(6);
  });

  it('crops an area and shifts coordinates to it', () => {
    const { spec, origin } = worldToScenario(sampleWorld(), { sides: { 1: 1, 2: 2 }, area: { x0: 10, y0: 10, x1: 40, y1: 40 } });
    expect(origin).toEqual({ x: 10, y: 10 });
    expect(spec.terrain.size).toBe(30);
    expect(spec.regiments[0].x).toBeCloseTo(20.5 - 10, 5);
  });
});

describe('isolation', () => {
  it('nothing outside the tactical module imports it', () => {
    const root = join(__dirname, '../../src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) {
          if (f !== 'tactical') walk(p);
        } else if (/\.(ts|tsx|js|mjs)$/.test(f) && /from ['"][^'"]*tactical\//.test(readFileSync(p, 'utf8'))) offenders.push(relative(root, p));
      }
    };
    walk(root);
    walk(join(__dirname, '../../../client'));
    expect(offenders).toEqual([]);
  });
});
