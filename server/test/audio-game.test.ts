import { describe, expect, it } from 'vitest';
import type { BattleView, GameEvent, MarchView } from '../../shared/protocol.ts';
import { GameAudio, type DeltaFrame } from '../../client/src/audio/gameAudio.ts';
import { mapGameEvents, type Listener } from '../../client/src/audio/gameEvents.ts';
import { deriveSignals, MusicDirector, type SignalInput } from '../../client/src/audio/music.ts';
import { renderLoop } from '../../client/src/audio/procedural.ts';
import { worldToPx } from '../../client/src/view.ts';
import { FakeContext, fakeStorage } from './audio-fake.ts';

const centre = worldToPx(10, 10);
const listener = (visible: (x: number, y: number) => boolean = () => true): Listener => ({
  view: { cx: centre.px, cy: centre.py, w: 1200, h: 800 },
  isVisible: visible,
});

describe('game events to sound cues', () => {
  it('plays one cue per kind however many events arrive together', () => {
    const events: GameEvent[] = Array.from({ length: 60 }, () => ({ k: 'hit', x: 10, y: 10 }));
    events.push({ k: 'death', x: 10, y: 10 }, { k: 'death', x: 10.5, y: 10 });
    const cues = mapGameEvents(events, listener());
    expect(cues.map((c) => c.cue).sort()).toEqual(['clash', 'death']);
    expect(cues.every((c) => c.gain <= 1)).toBe(true);
  });

  it('maps charge, shield block, every projectile and the other events', () => {
    const events: GameEvent[] = [
      { k: 'hit', x: 10, y: 10, c: 1 },
      { k: 'hit', x: 10, y: 10, b: 1 },
      { k: 'shot', x1: 10, y1: 10, x2: 11, y2: 10 },
      { k: 'shot', x1: 10, y1: 10, x2: 11, y2: 10, s: 1 },
      { k: 'shot', x1: 10, y1: 10, x2: 11, y2: 10, s: 2 },
      { k: 'destroyed', x: 10, y: 10, size: 3 },
      { k: 'ability', x: 10, y: 10, a: 1, r: 5 },
      { k: 'rank', x: 10, y: 10, r: 1 },
    ];
    expect(mapGameEvents(events, listener()).map((c) => c.cue).sort()).toEqual(
      ['ability', 'arrow', 'block', 'cannon', 'charge', 'destroyed', 'musket', 'rank'],
    );
  });

  it('never sounds an event in a place the player cannot see', () => {
    const events: GameEvent[] = [
      { k: 'hit', x: 10, y: 10 },
      { k: 'death', x: 10, y: 10 },
      { k: 'destroyed', x: 10, y: 10, size: 3 },
      { k: 'ability', x: 10, y: 10, a: 2, r: 4 },
      { k: 'gain', x: 10, y: 10, o: 2, r: 0, n: 5 },
    ];
    expect(mapGameEvents(events, listener(() => false))).toEqual([]);
  });

  it('places an arrow from the fog where it lands, so the archer is not revealed', () => {
    const shot: GameEvent = { k: 'shot', x1: 2, y1: 18, x2: 10, y2: 10 };
    const seesTarget = (x: number) => x > 5;
    const [fromFog] = mapGameEvents([shot], listener(seesTarget));
    const [atTarget] = mapGameEvents([{ k: 'shot', x1: 10, y1: 10, x2: 10, y2: 10 }], listener());
    expect(fromFog).toEqual(atTarget);
    expect(mapGameEvents([{ ...shot, s: 1 }], listener(seesTarget))).toEqual([]);
    expect(mapGameEvents([{ ...shot, s: 2 }], listener(seesTarget))).toEqual([]);
  });

  it('is quieter off screen, panned to its side, and silent far away', () => {
    const near = mapGameEvents([{ k: 'hit', x: 10, y: 10 }], listener())[0]!;
    const side = mapGameEvents([{ k: 'hit', x: 22, y: -2 }], listener())[0]!;
    expect(near.pan).toBeCloseTo(0);
    expect(side.pan).toBeGreaterThan(0);
    expect(side.gain).toBeLessThan(near.gain);
    expect(mapGameEvents([{ k: 'hit', x: 200, y: 10 }], listener())).toEqual([]);
  });
});

const march = (over: Partial<MarchView>): MarchView => ({ id: 1, owner: 2, target: 1, n: 5, left: 10, home: false, ...over });
const battle = (over: Partial<BattleView>): BattleView => ({ id: 1, a: 2, d: 3, x: 5, y: 5, r: 8, left: 60, as: 1, ds: 1, a0: 1, d0: 1, al: 0, dl: 0, ...over });
const calm: SignalInput = { you: 1, damaged: false, combatSeen: false, marches: [], battles: [], pendingWars: [] };

describe('music signals', () => {
  it('reacts only to what involves the player', () => {
    expect(deriveSignals(calm)).toEqual({ fighting: false, threatened: false });
    // Other people's war, even if a fight is on screen: no change of music.
    expect(deriveSignals({ ...calm, combatSeen: true, battles: [battle({})], marches: [march({ target: 3 })], pendingWars: [{ from: 2, to: 3 }] }))
      .toEqual({ fighting: false, threatened: false });
    expect(deriveSignals({ ...calm, marches: [march({})] }).threatened).toBe(true);
    expect(deriveSignals({ ...calm, marches: [march({ owner: 1, home: true })] }).threatened).toBe(false);
    expect(deriveSignals({ ...calm, pendingWars: [{ from: 2, to: 1 }] }).threatened).toBe(true);
    expect(deriveSignals({ ...calm, battles: [battle({ a: 1 })] })).toEqual({ fighting: false, threatened: true });
    expect(deriveSignals({ ...calm, battles: [battle({ d: 1 })], combatSeen: true }).fighting).toBe(true);
    expect(deriveSignals({ ...calm, damaged: true }).fighting).toBe(true);
  });

  it('a spectator hears the war of the whole map', () => {
    expect(deriveSignals({ ...calm, you: 0, battles: [battle({})], combatSeen: true })).toEqual({ fighting: true, threatened: true });
  });

  it('steps down from combat through alert to peace without flickering', () => {
    const m = new MusicDirector();
    const idle = { fighting: false, threatened: false };
    expect(m.update(idle, 0)).toBe('peace');
    expect(m.update({ fighting: false, threatened: true }, 1000)).toBe('alert');
    expect(m.update({ fighting: true, threatened: true }, 2000)).toBe('combat');
    expect(m.update(idle, 6000)).toBe('combat');
    expect(m.update(idle, 11_000)).toBe('alert');
    expect(m.update(idle, 30_000)).toBe('peace');
    m.update({ fighting: true, threatened: true }, 31_000);
    m.reset();
    expect(m.update(idle, 31_001)).toBe('peace');
  });
});

describe('procedural loops', () => {
  it('renders audible, bounded and seamless loops', () => {
    const ctx = new FakeContext();
    for (const cue of ['peace', 'alert', 'combat', 'day'] as const) {
      const data = renderLoop(ctx.asContext(), cue).getChannelData(0);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeGreaterThan(0.02);
      expect(peak).toBeLessThanOrEqual(1);
      expect(Math.abs(data[0]! - data[data.length - 1]!)).toBeLessThan(0.1);
    }
  });
});

describe('GameAudio facade', () => {
  async function game(packs: Record<string, number> = {}) {
    const ctx = new FakeContext();
    let time = 0;
    const requested: string[] = [];
    const subtitles: string[] = [];
    const audio = new GameAudio({
      storage: fakeStorage(),
      createContext: () => ctx.asContext(),
      now: () => time,
      setTimer: () => {},
      onSubtitle: (s) => subtitles.push(`${s.civilization}:${s.action}`),
      fetch: async (url: string) => {
        requested.push(url);
        return { ok: url in packs, arrayBuffer: async () => new ArrayBuffer(packs[url] ?? 0) };
      },
    });
    await audio.unlock();
    audio.startMatch({ you: 1, civilization: 'romans' });
    const frame = (over: Partial<DeltaFrame> = {}): DeltaFrame => ({
      events: [], listener: listener(), damaged: false, marches: [], battles: [], pendingWars: [], ...over,
    });
    return { audio, ctx, frame, requested, subtitles, advance: (ms: number) => void (time += ms) };
  }
  const oscillators = (ctx: FakeContext) => ctx.nodes.filter((n) => n.kind === 'oscillator').length;

  it('starts peace music and ambience with the match and stops them when it ends', async () => {
    const { audio } = await game();
    expect(audio.engine.loopKey('music')).toContain('peace');
    expect(audio.engine.loopKey('ambience')).toContain('day');
    audio.endMatch();
    expect(audio.engine.loopKey('music')).toBeNull();
    expect(audio.engine.loopKey('ambience')).toBeNull();
  });

  it('changes music from the game state it already receives', async () => {
    const { audio, frame, advance } = await game();
    audio.onDelta(frame({ marches: [march({})] }));
    expect(audio.engine.loopKey('music')).toContain('alert');
    audio.onDelta(frame({ damaged: true }));
    expect(audio.engine.loopKey('music')).toContain('combat');
    advance(60_000);
    audio.onDelta(frame());
    expect(audio.engine.loopKey('music')).toContain('peace');
  });

  it('sounds the horn for a new battle, not for the ones already running when joining', async () => {
    const { audio, ctx, frame, advance } = await game();
    audio.onDelta(frame({ battles: [battle({ id: 1 })] }));
    expect(oscillators(ctx)).toBe(0);
    advance(10_000);
    audio.onDelta(frame({ battles: [battle({ id: 1 }), battle({ id: 2 })] }));
    expect(oscillators(ctx)).toBeGreaterThan(0);
    const after = oscillators(ctx);
    advance(10_000);
    audio.startMatch({ you: 1, civilization: 'romans' }); // reconnection
    audio.onDelta(frame({ battles: [battle({ id: 1 }), battle({ id: 2 })] }));
    expect(oscillators(ctx)).toBe(after);
  });

  it('turns orders into a single voice line of the right kind', async () => {
    const { audio, subtitles, advance } = await game();
    const ids = Array.from({ length: 30 }, (_, i) => i + 1);
    audio.onSelect(ids);
    audio.onSelect([]);
    const commands = [
      { kind: 'move', unitIds: ids, x: 1, y: 1 },
      { kind: 'move', unitIds: ids, x: 1, y: 1, amove: true },
      { kind: 'stance', unitIds: ids, guard: true },
      { kind: 'retreat', battleId: 1 },
      { kind: 'stance', unitIds: ids, guard: false },
      { kind: 'train', buildingId: 1, unit: 'worker' },
    ] as const;
    for (const c of commands) {
      advance(3000);
      audio.onOrder(c as never);
    }
    expect(subtitles).toEqual(['romans:select', 'romans:move', 'romans:attack', 'romans:hold', 'romans:retreat']);
  });

  it('speaks when units are added to the selection, not when it only shrinks or repeats', async () => {
    const { audio, subtitles, advance } = await game();
    const step = (ids: number[]) => {
      advance(3000);
      audio.onSelect(ids);
    };
    step([1, 2, 3]);
    step([1, 2, 3]); // unrelated refresh of the same selection
    step([1, 2]); // one of them died
    expect(subtitles).toHaveLength(1);
    step([4]);
    step([]);
    step([4]); // selected again after clearing
    expect(subtitles).toHaveLength(3);
  });

  it('gives a spectator no unit voices', async () => {
    const { audio, subtitles } = await game();
    audio.startMatch({ you: 0, civilization: null });
    audio.onSelect([1, 2, 3]);
    expect(subtitles).toEqual([]);
  });

  it('survives pause and disconnection: effects stop, music calms down', async () => {
    const { audio, ctx, frame } = await game();
    audio.onDelta(frame({ damaged: true, events: [{ k: 'hit', x: 10, y: 10 }] }));
    expect(audio.engine.activeVoices).toBeGreaterThan(0);
    audio.setPaused(true);
    expect(audio.engine.activeVoices).toBe(0);
    const before = oscillators(ctx);
    audio.onDelta(frame({ events: [{ k: 'death', x: 10, y: 10 }] }));
    expect(oscillators(ctx)).toBe(before);
    audio.setPaused(false);
    audio.onDisconnect();
    expect(audio.engine.activeVoices).toBe(0);
    expect(audio.engine.loopKey('music')).toContain('peace');
  });

  it('uses pack recordings once loaded, and rejects invalid packs', async () => {
    const { audio, frame, ctx, advance } = await game({ 'audio/m.ogg': 64, 'audio/clash.ogg': 32 });
    expect(audio.addPack({ schema: 'nope' }).errors.length).toBeGreaterThan(0);
    const credits = { c: { author: 'x', license: 'CC0-1.0' } };
    audio.addPack({ schema: 'ce-sound-pack/1', id: 'm', kind: 'music', credits, cues: { peace: [{ file: 'm.ogg', credit: 'c' }] } });
    audio.addPack({ schema: 'ce-sound-pack/1', id: 's', kind: 'sfx', credits, cues: { clash: [{ file: 'clash.ogg', credit: 'c' }] } });
    await audio.preload();
    audio.onDelta(frame());
    expect(audio.engine.loopKey('music')).toContain('m.ogg');
    advance(1000);
    audio.onDelta(frame({ events: [{ k: 'hit', x: 10, y: 10 }] }));
    expect((ctx.sources().at(-1)!.buffer as { length: number }).length).toBe(32);
  });

  it('does not stack music while the tab is hidden', async () => {
    const { audio, ctx, frame, advance } = await game();
    await audio.engine.setHidden(true);
    const started = ctx.sources().filter((s) => s.loop && s.started).length;
    audio.onDelta(frame({ damaged: true }));
    advance(60_000);
    audio.onDelta(frame());
    audio.onDelta(frame({ damaged: true }));
    expect(ctx.sources().filter((s) => s.loop && s.started)).toHaveLength(started);
    await audio.engine.setHidden(false);
    expect(ctx.sources().filter((s) => s.loop && s.started)).toHaveLength(started + 1);
  });

  const musicPack = {
    schema: 'ce-sound-pack/1', id: 'm', kind: 'music',
    credits: { c: { author: 'x', license: 'CC0-1.0' } },
    cues: { peace: [{ file: 'm.ogg', credit: 'c' }] },
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('fetches again after a reconnection the files that failed while the network was down', async () => {
    const files: Record<string, number> = {};
    const { audio, requested } = await game(files);
    audio.addPack(musicPack);
    await audio.preload();
    expect(audio.engine.loopKey('music')).toContain('procedural');
    files['audio/m.ogg'] = 64; // the network is back
    audio.onDisconnect();
    audio.startMatch({ you: 1, civilization: 'romans' });
    await settle();
    expect(requested).toHaveLength(2);
    expect(audio.engine.loopKey('music')).toContain('m.ogg');
  });

  it('loads a pack added after sound was already enabled', async () => {
    const { audio } = await game({ 'audio/m.ogg': 64 });
    audio.addPack(musicPack);
    await settle();
    expect(audio.engine.loopKey('music')).toContain('m.ogg');
  });

  it('fetches nothing if disposed while the first unlock is still pending', async () => {
    const ctx = new FakeContext();
    const requested: string[] = [];
    const audio = new GameAudio({
      storage: fakeStorage(),
      createContext: () => ctx.asContext(),
      fetch: async (url: string) => {
        requested.push(url);
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
      },
    });
    audio.addPack(musicPack);
    const unlocking = audio.unlock();
    await audio.dispose();
    await unlocking;
    expect(requested).toEqual([]);
  });

  it('dispose also removes the page listeners added by bind', async () => {
    const { audio } = await game();
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    let calls = 0;
    audio.bind(win, doc);
    audio.unlock = async () => void calls++;
    win.dispatchEvent(new Event('pointerdown'));
    await audio.dispose();
    win.dispatchEvent(new Event('pointerdown'));
    expect(calls).toBe(1);
  });

  it('dispose releases everything', async () => {
    const { audio, ctx } = await game();
    await audio.dispose();
    expect(ctx.state).toBe('closed');
    expect(() => audio.onSelect([1])).not.toThrow();
  });
});
