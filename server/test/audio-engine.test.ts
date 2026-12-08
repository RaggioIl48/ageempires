import { describe, expect, it } from 'vitest';
import { AudioEngine, type PlayRequest } from '../../client/src/audio/engine.ts';
import { bindPageLifecycle } from '../../client/src/audio/lifecycle.ts';
import { VoiceScheduler } from '../../client/src/audio/scheduler.ts';
import { SettingsStore, SETTINGS_KEY } from '../../client/src/audio/settings.ts';
import { FakeContext, FakeNode, fakeStorage } from './audio-fake.ts';

const beep = (over: Partial<PlayRequest> = {}): PlayRequest => ({
  key: 'beep',
  category: 'sfx',
  priority: 1,
  source: { kind: 'synth', render: () => 1 },
  ...over,
});

function setup(storage = fakeStorage()) {
  const ctx = new FakeContext();
  let created = 0;
  const timers: (() => void)[] = [];
  const settings = new SettingsStore(storage);
  const engine = new AudioEngine({
    createContext: () => {
      created++;
      return ctx.asContext();
    },
    settings,
    now: () => ctx.currentTime * 1000,
    setTimer: (fn) => void timers.push(fn),
  });
  return { ctx, engine, settings, storage, timers, created: () => created };
}

const gainOf = (engine: AudioEngine, channel: Parameters<AudioEngine['busGain']>[0]) => engine.busGain(channel);

describe('audio settings', () => {
  it('keeps an independent volume and mute per channel and persists them', () => {
    const storage = fakeStorage();
    const a = new SettingsStore(storage);
    a.setVolume('music', 0.2);
    a.setMuted('voice', true);
    const b = new SettingsStore(storage);
    expect(b.get().music).toEqual({ volume: 0.2, muted: false });
    expect(b.get().voice.muted).toBe(true);
    expect(b.get().sfx.muted).toBe(false);
  });

  it('clamps volumes and ignores corrupt stored data', () => {
    const s = new SettingsStore(fakeStorage({ [SETTINGS_KEY]: '{not json' }));
    s.setVolume('master', 7);
    s.setVolume('sfx', -1);
    s.setVolume('music', Number.NaN);
    expect(s.get().master.volume).toBe(1);
    expect(s.get().sfx.volume).toBe(0);
    expect(Number.isFinite(s.get().music.volume)).toBe(true);
  });

  it('respects the mute saved by the current game (sound-muted)', () => {
    expect(new SettingsStore(fakeStorage({ 'sound-muted': '1' })).get().master.muted).toBe(true);
  });

  it('works without storage', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    const s = new SettingsStore(broken);
    expect(() => s.setVolume('sfx', 0.3)).not.toThrow();
    expect(s.get().sfx.volume).toBe(0.3);
  });
});

describe('voice scheduler', () => {
  const req = (key: string, priority: number, extra = {}) => ({ key, category: 'sfx' as const, priority, ...extra });

  it('enforces a minimum gap and a maximum of instances per sound', () => {
    const s = new VoiceScheduler({ total: 10, category: { sfx: 10, voice: 2 } });
    expect(s.admit(req('clash', 1, { minGapMs: 100 }), 0)).not.toBeNull();
    expect(s.admit(req('clash', 1, { minGapMs: 100 }), 50)).toBeNull();
    expect(s.admit(req('horn', 1, { maxInstances: 1 }), 50)).not.toBeNull();
    expect(s.admit(req('horn', 1, { maxInstances: 1 }), 500)).toBeNull();
  });

  it('when full, a higher priority evicts the oldest lowest one; equal or lower is rejected', () => {
    const s = new VoiceScheduler({ total: 2, category: { sfx: 2, voice: 2 } });
    const first = s.admit(req('a', 1), 0)!;
    s.admit(req('b', 1), 1);
    expect(s.admit(req('c', 1), 2)).toBeNull();
    const high = s.admit(req('d', 5), 3)!;
    expect(high.evicted).toEqual([first.id]);
    expect(s.active).toBe(2);
  });

  it('limits each category on its own', () => {
    const s = new VoiceScheduler({ total: 10, category: { sfx: 1, voice: 1 } });
    s.admit(req('a', 1), 0);
    expect(s.admit(req('b', 1), 1)).toBeNull();
    expect(s.admit({ key: 'v', category: 'voice', priority: 1 }, 1)).not.toBeNull();
  });

  it('a released voice frees its slot', () => {
    const s = new VoiceScheduler({ total: 1, category: { sfx: 1, voice: 1 } });
    const a = s.admit(req('a', 1), 0)!;
    s.release(a.id);
    expect(s.admit(req('b', 1), 1)).not.toBeNull();
  });
});

describe('audio engine', () => {
  it('creates no AudioContext until unlocked, and plays nothing before that', async () => {
    const { engine, created } = setup();
    expect(engine.state).toBe('locked');
    expect(engine.play(beep())).toBe(false);
    expect(created()).toBe(0);
    await engine.unlock();
    await engine.unlock();
    expect(created()).toBe(1);
    expect(engine.state).toBe('running');
    expect(engine.play(beep())).toBe(true);
  });

  it('routes each category through its own bus into master', async () => {
    const { ctx, engine, settings } = setup();
    await engine.unlock();
    settings.setVolume('master', 0.5);
    settings.setVolume('sfx', 0.25);
    settings.setMuted('music', true);
    expect(gainOf(engine, 'master')).toBe(0.5);
    expect(gainOf(engine, 'sfx')).toBe(0.25);
    expect(gainOf(engine, 'music')).toBe(0);
    expect(gainOf(engine, 'voice')).toBeGreaterThan(0);
    settings.setMuted('master', true);
    expect(gainOf(engine, 'master')).toBe(0);
    settings.setMuted('master', false);
    expect(engine.play(beep())).toBe(true);
    const panner = ctx.nodes.filter((n) => n.kind === 'panner').at(-1)!;
    expect(panner.reaches(ctx.destination)).toBe(true);
  });

  it('does not spend voices on a muted category', async () => {
    const { engine, settings } = setup();
    await engine.unlock();
    settings.setMuted('sfx', true);
    expect(engine.play(beep())).toBe(false);
    expect(engine.activeVoices).toBe(0);
  });

  it('releases a voice when it ends', async () => {
    const { engine, timers } = setup();
    await engine.unlock();
    engine.play(beep());
    expect(engine.activeVoices).toBe(1);
    timers.shift()!();
    expect(engine.activeVoices).toBe(0);
  });

  it('crossfades loops, keeps the same loop running, and starts loops requested while locked', async () => {
    const { ctx, engine } = setup();
    const one = ctx.createBuffer(1, 10, 8000) as unknown as AudioBuffer;
    const two = ctx.createBuffer(1, 20, 8000) as unknown as AudioBuffer;
    engine.loop('music', 'peace', one);
    expect(ctx.sources()).toHaveLength(0);
    await engine.unlock();
    expect(ctx.sources()).toHaveLength(1);
    expect(ctx.sources()[0]!.loop).toBe(true);
    engine.loop('music', 'peace', one);
    expect(ctx.sources()).toHaveLength(1);
    engine.loop('music', 'combat', two, { fadeSec: 2 });
    const [old, next] = ctx.sources() as [FakeNode, FakeNode];
    expect(old.stoppedAt).toBe(2);
    expect(next.started).toBe(true);
    expect(engine.loopKey('music')).toBe('combat');
    engine.stopLoop('music', 0);
    expect(engine.loopKey('music')).toBeNull();
  });

  it('suspends while the tab is hidden and resumes when it comes back', async () => {
    const { ctx, engine } = setup();
    await engine.unlock();
    engine.play(beep());
    await engine.setHidden(true);
    expect(ctx.state).toBe('suspended');
    expect(engine.activeVoices).toBe(0);
    expect(engine.play(beep())).toBe(false);
    await engine.unlock(); // a stray gesture while hidden must not wake it
    expect(ctx.state).toBe('suspended');
    await engine.setHidden(false);
    expect(ctx.state).toBe('running');
  });

  it('game pause stops effects and lowers music, and restores it afterwards', async () => {
    const { engine } = setup();
    await engine.unlock();
    const before = engine.busGain('music');
    engine.play(beep());
    engine.setPaused(true);
    expect(engine.activeVoices).toBe(0);
    expect(engine.play(beep())).toBe(false);
    expect(engine.busGain('music')).toBeLessThan(before);
    // Orders are still given during the teacher pause: their voice answers.
    expect(engine.play(beep({ key: 'voice', category: 'voice' }))).toBe(true);
    engine.setPaused(false);
    expect(engine.busGain('music')).toBe(before);
    expect(engine.play(beep())).toBe(true);
  });

  it('dispose closes the context and is final', async () => {
    const { ctx, engine, created } = setup();
    await engine.unlock();
    engine.play(beep());
    await engine.dispose();
    expect(ctx.state).toBe('closed');
    expect(engine.state).toBe('closed');
    await engine.unlock();
    expect(created()).toBe(1);
    expect(engine.play(beep())).toBe(false);
  });

  it('survives a browser without Web Audio', async () => {
    const engine = new AudioEngine({
      createContext: () => { throw new Error('no AudioContext'); },
      settings: new SettingsStore(fakeStorage()),
    });
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.state).toBe('locked');
    expect(engine.play(beep())).toBe(false);
  });
});

describe('page lifecycle', () => {
  it('unlocks on a gesture, follows tab visibility, and unbinds completely', () => {
    const calls: string[] = [];
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const target = {
      unlock: async () => void calls.push('unlock'),
      setHidden: async (h: boolean) => void calls.push(`hidden:${h}`),
    };
    const unbind = bindPageLifecycle(target, win, doc);
    win.dispatchEvent(new Event('pointerdown'));
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(new Event('pageshow'));
    expect(calls).toEqual(['unlock', 'hidden:true', 'hidden:true', 'hidden:true']);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(calls.at(-1)).toBe('hidden:false');
    unbind();
    const n = calls.length;
    win.dispatchEvent(new Event('keydown'));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(calls).toHaveLength(n);
  });
});
