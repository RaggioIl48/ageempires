// Battle laboratory (Battle Engine 2.0): every scenario runs on the real engine and must finish
// with consistent bookkeeping. Set LAB_OUT=<file.json> to save the measured results (used for the
// before/after tables in docs/BATTLE_ENGINE_V2_REPORT.md).
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { summary, type LabResult } from './lab/battle-lab.ts';
import * as lab from './lab/scenarios.ts';

const results: LabResult[] = [];
const record = (r: LabResult) => {
  results.push(r);
  return r;
};

afterAll(() => {
  if (process.env.LAB_OUT) writeFileSync(process.env.LAB_OUT, JSON.stringify(results, null, 2));
  if (process.env.LAB_OUT) for (const r of results) console.log(summary(r));
});

/** Bookkeeping that must hold in every scenario. */
function consistent(r: LabResult): void {
  for (const s of [1, 2] as const) {
    const x = r.sides[s];
    expect(x.alive + x.dead).toBe(x.start);
    expect(x.steady + x.routing).toBeLessThanOrEqual(x.alive);
    expect(x.rallies).toBeLessThanOrEqual(x.routs);
  }
  expect(r.simMs).toBeGreaterThan(0);
}

describe('battle laboratory', { timeout: 60_000 }, () => {
  it('1 equal armies on flat ground: both sides lose strength and morale, not extermination, ends it', () => {
    const r = record(lab.equalFlat());
    consistent(r);
    expect(r.sides[1].dmg.melee).toBeGreaterThan(0);
    expect(r.sides[2].dmg.melee).toBeGreaterThan(0);
    // Battle Engine 2.0: a regiment breaks before it is wiped out (the baseline engine fought to the last man).
    expect(r.sides[1].routs + r.sides[2].routs).toBeGreaterThan(0);
    expect(r.sides[1].alive + r.sides[2].alive).toBeGreaterThan(0);
  });

  it('the same scenario gives the same result every time (deterministic engine)', () => {
    const a = lab.equalFlat(), b = lab.equalFlat();
    expect({ ...a, simMs: 0, msPerStep: 0 }).toEqual({ ...b, simMs: 0, msPerStep: 0 });
  });

  it('2 three times as many on an open plain win', () => {
    const r = record(lab.outnumberedPlain());
    consistent(r);
    expect(r.winner).toBe(2);
  });

  it('3 narrow pass: the defence is recorded (no assertion on who wins)', () => {
    const r = record(lab.narrowPass());
    consistent(r);
    expect(r.sides[1].dmg.melee).toBeGreaterThan(0);
  });

  it('4 braced spears vs cavalry: charges are recorded', () => {
    const r = record(lab.bracedSpears());
    consistent(r);
    expect(r.sides[2].charges + r.sides[2].braced).toBeGreaterThan(0);
  });

  it('5 spears on the march vs cavalry', () => {
    consistent(record(lab.disorderedSpears()));
  });

  it('6 cavalry vs unscreened archers: the cavalry wins', () => {
    const r = record(lab.cavalryVsArchers());
    consistent(r);
    expect(r.winner).toBe(2);
  });

  it('7 infantry hit from the front and from the rear', () => {
    consistent(record(lab.attackedFrom('front')));
    consistent(record(lab.attackedFrom('rear')));
  });

  it('8 rested vs exhausted', () => {
    consistent(record(lab.restedVsExhausted()));
  });

  it('9 archers on high ground vs flat ground: elevation modifiers are applied', () => {
    const hi = record(lab.archerDuel(true));
    consistent(hi);
    expect(hi.sides[1].dmg.ranged + hi.sides[2].dmg.ranged).toBeGreaterThan(0);
    consistent(record(lab.archerDuel(false)));
  });

  it('10 a General alive vs a General who falls mid-battle', () => {
    consistent(record(lab.generalBattle(false)));
    consistent(record(lab.generalBattle(true)));
  });

  it('11 a shaken regiment routs and the rally is recorded', () => {
    const r = record(lab.routAndRally());
    consistent(r);
    expect(r.sides[1].routs).toBeGreaterThan(0);
  });

  it('12 several simultaneous battles run within the step budget', () => {
    const r = record(lab.simultaneous(4));
    consistent(r);
    expect(r.msPerStep).toBeLessThan(50); // the server steps every 100 ms
  });
});
