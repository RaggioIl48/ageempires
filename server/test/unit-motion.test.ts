// Unit Visual System 2.0: the legs follow the ground that is actually drawn, the heading does
// not follow noise, and a swing or a new connection never starts from stale state.
// Presentation only: nothing here changes what the server decides.
import { describe, expect, it } from 'vitest';
import { advanceCycle, cycleFrame, stepGait, type Cycle, type Gait } from '../../client/src/unitAnim.ts';
import { animName } from '../../client/src/art.ts';
import { swingStillRecovering } from '../../client/src/attackSync.ts';
import { ClientState } from '../../client/src/state.ts';
import { encodeUnit } from '../../shared/codec.ts';
import type { ServerMessage, UnitView } from '../../shared/protocol.ts';

/** Walks one unit at `speed` tiles/s along x for `ms`, drawing every 16 ms. */
function march(speed: number, ms: number, walking = true): Gait {
  let g: Gait | undefined;
  for (let t = 0; t <= ms; t += 16) g = stepGait(g, (speed * t) / 1000, 0, t, { walking, speed });
  return g!;
}

describe('gait measured on the drawn position', () => {
  it('walks at the speed that is drawn and counts the ground covered', () => {
    const g = march(1.4, 2000);
    expect(g.moving).toBe(true);
    expect(g.speed).toBeCloseTo(1.4, 1);
    expect(g.odometer).toBeCloseTo(2.8, 1);
  });

  it('stops walking when the drawn body stops, even while the server still says "walking"', () => {
    let g = march(1.4, 1000);
    for (let t = 1016; t <= 1600; t += 16) g = stepGait(g, g.x, g.y, t, { walking: true, speed: 1.4 });
    expect(g.moving).toBe(false);
  });

  it('keeps the legs going while the drawn body is still arriving after the server stopped it', () => {
    let g = march(1.4, 1000);
    g = stepGait(g, g.x + 0.022, 0, g.at + 16, { walking: false, speed: 0.7 });
    expect(g.moving).toBe(true);
  });

  it('ignores the small pushes between soldiers that are standing', () => {
    expect(march(0.6, 1500, false).moving).toBe(false);
  });

  it('a unit that appears (first sight, reconnection, back on screen) starts in the server gait, without counting the jump', () => {
    const first = stepGait(undefined, 30, 30, 5000, { walking: true, speed: 1.4 });
    expect(first).toMatchObject({ moving: true, speed: 1.4, odometer: 0 });
    const back = stepGait(march(1.4, 1000), 40, 40, 9000, { walking: false, speed: 0 });
    expect(back.moving).toBe(false);
    expect(back.odometer).toBeCloseTo(1.4, 1);
  });
});

describe('legs advance with the ground, not with the clock', () => {
  const walk = { n: 10, stride: 0.5, fps: 12 };

  it('one stride of ground is exactly one cycle', () => {
    let c: Cycle = advanceCycle(undefined, 0, { ...walk, odometer: 0, seed: 0 });
    for (let i = 1; i <= 50; i++) c = advanceCycle(c, i * 16, { ...walk, odometer: i * 0.01, seed: 0 });
    expect(c.phase).toBeCloseTo(0, 5);
  });

  it('standing still keeps the same frame (no foot sliding in place)', () => {
    let c = advanceCycle(undefined, 600_000, { ...walk, odometer: 3, seed: 0.35 });
    const frame = cycleFrame(c, 10);
    for (let i = 1; i < 30; i++) c = advanceCycle(c, 600_000 + i * 16, { ...walk, odometer: 3, seed: 0.35 });
    expect(cycleFrame(c, 10)).toBe(frame);
  });

  it('a change of cadence late in a match moves at most one frame (the old clock × fps formula jumped)', () => {
    let c = advanceCycle(undefined, 900_000, { n: 10, fps: 12, seed: 0 });
    let prev = cycleFrame(c, 10);
    for (let i = 1; i <= 60; i++) {
      c = advanceCycle(c, 900_000 + i * 16, { n: 10, fps: 12 + (i % 3), seed: 0 });
      const frame = cycleFrame(c, 10);
      expect((frame - prev + 10) % 10).toBeLessThanOrEqual(1);
      prev = frame;
    }
  });

  it('never blurs: the cadence is capped at three times the natural rate', () => {
    let c = advanceCycle(undefined, 0, { ...walk, odometer: 0, seed: 0 });
    c = advanceCycle(c, 16, { ...walk, odometer: 5, seed: 0 });
    expect(c.phase).toBeCloseTo((16 / 1000) * (12 * 3) / 10, 5);
  });

  it('different soldiers are out of step', () => {
    const a = advanceCycle(undefined, 0, { ...walk, odometer: 0, seed: 0.37 });
    const b = advanceCycle(undefined, 0, { ...walk, odometer: 0, seed: 0.74 });
    expect(a.phase).not.toBeCloseTo(b.phase, 2);
  });
});

describe('a swing finishes before the soldier relaxes', () => {
  const t = { n: 8, fps: 12, hit: 4, cooldownMs: 1500 };
  const sheet = { anims: { idle: {}, walk: {}, run: {}, attack: { n: 8, fps: 12, hit: 4 } } } as never;
  const unit = (over: Partial<UnitView>): UnitView => ({ id: 1, owner: 1, type: 'spearman', x: 0, y: 0, hp: 10, state: 'idle', ...over });

  it('is recovering right after the impact and not later', () => {
    expect(swingStillRecovering(1100, 1000, t)).toBe(true);
    expect(swingStillRecovering(1800, 1000, t)).toBe(false);
    expect(swingStillRecovering(900, 1000, t)).toBe(false);
    expect(swingStillRecovering(1100, undefined, t)).toBe(false);
  });

  it('keeps the attack animation through the recovery when the target just fell', () => {
    expect(animName(unit({ ha: 1000, cool: 1500 }), 1100, sheet)).toBe('attack');
    expect(animName(unit({ ha: 1000, cool: 1500 }), 1900, sheet)).toBe('idle');
  });

  it('walking wins over an unfinished swing', () => {
    expect(animName(unit({ walk: 1, sp: 0.8, ha: 1000, cool: 1500 }), 1100, sheet)).toBe('walk');
  });
});

describe('client state: heading, new fights and reconnection', () => {
  const welcome = (): ServerMessage => ({
    t: 'welcome', you: 1,
    map: { size: 20, tilesRle: [0, 400] },
    players: [], nodes: [],
    settings: { maxPlayers: 2, mapSize: 'small', durationMin: 20, diplomacy: 'free', chat: true, fog: false },
  }) as unknown as ServerMessage;
  const view = (over: Partial<UnitView>): UnitView => ({ id: 1, owner: 1, type: 'spearman', x: 5, y: 5, hp: 50, state: 'idle', ...over });
  const delta = (s: ClientState, k: number, ...units: UnitView[]) => s.apply({ t: 'd', k, u: units.map(encodeUnit) }, k * 100);
  /** Screen angle of a direction on the map (isometric 2:1). */
  const screen = (dx: number, dy: number) => Math.atan2((dx + dy) * 0.5, dx - dy);

  it('a marching soldier does not turn for a one-tick sideways nudge', () => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    for (let k = 1; k <= 5; k++) delta(s, k, view({ x: 5 + k * 0.14, walk: 1, state: 'moving' }));
    delta(s, 6, view({ x: 5 + 6 * 0.14, y: 5.12, walk: 1, state: 'moving' }));
    expect(Math.abs(s.units.get(1)!.face - screen(1, 0))).toBeLessThan(0.45);
  });

  it('a soldier locked with a blocker looks where the server turned him, not at the far target', () => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    delta(s, 1, view({ id: 2, owner: 2, x: 15, y: 5 }), view({ state: 'attacking', targetId: 2, fc: 2 }));
    expect(s.units.get(1)!.face).toBeCloseTo(screen(0, 1), 5);
  });

  it('a soldier in reach of its target still looks exactly at it', () => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    delta(s, 1, view({ id: 2, owner: 2, x: 5.7, y: 5.3 }), view({ state: 'attacking', targetId: 2, fc: 2 }));
    expect(s.units.get(1)!.face).toBeCloseTo(screen(0.7, 0.3), 5);
  });

  it('forgets the last hit once the server stops reporting it (the next fight starts on guard)', () => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    delta(s, 10, view({ state: 'attacking', sk: 10 }));
    expect(s.units.get(1)!.hitAt).toBeDefined();
    delta(s, 200, view({ state: 'idle' }));
    expect(s.units.get(1)!.hitAt).toBeUndefined();
  });

  it('a new welcome restarts the drawing clock, so a restarted match is not drawn in the past', () => {
    const s = new ClientState();
    s.apply(welcome(), 0);
    for (let k = 500; k < 505; k++) delta(s, k, view({}));
    s.apply(welcome(), 50_500);
    s.apply({ t: 'd', k: 3, u: [encodeUnit(view({}))] }, 50_501);
    expect(s.drawClock.k).toBe(3);
  });
});
