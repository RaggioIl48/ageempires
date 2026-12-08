import { describe, expect, it } from 'vitest';
import { AssetLibrary } from '../../client/src/audio/assets.ts';
import { AudioEngine } from '../../client/src/audio/engine.ts';
import { parseSoundPack, VOICE_ACTIONS } from '../../client/src/audio/packs.ts';
import { SettingsStore } from '../../client/src/audio/settings.ts';
import { VoiceDirector, type Subtitle } from '../../client/src/audio/voices.ts';
import { FakeContext, fakeStorage } from './audio-fake.ts';

const credit = { author: 'Test author', license: 'CC0-1.0' };

const voicePack = (over: Record<string, unknown> = {}) => ({
  schema: 'ce-sound-pack/1',
  id: 'romans-voices',
  kind: 'voice',
  civilization: 'romans',
  language: 'la',
  credits: { rec: credit },
  cues: Object.fromEntries(
    VOICE_ACTIONS.map((a) => [a, [1, 2].map((n) => ({ file: `voices/romans/${a}-${n}.ogg`, credit: 'rec', subtitle: `${a} ${n}` }))]),
  ),
  ...over,
});

const clip = (file: string, extra = {}) => voicePack({ cues: { select: [{ file, credit: 'rec', subtitle: 's', ...extra }] } });

describe('sound pack manifests', () => {
  it('accepts a complete civilization voice pack', () => {
    const r = parseSoundPack(voicePack());
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.pack!.cues.retreat).toHaveLength(2);
  });

  it('reports the voice actions a partial pack is missing', () => {
    const r = parseSoundPack(clip('a.ogg'));
    expect(r.pack).not.toBeNull();
    expect(r.warnings.join(' ')).toContain('retreat');
  });

  it.each([
    ['remote file', clip('https://example.com/a.ogg')],
    ['parent folder', clip('../a.ogg')],
    ['absolute path', clip('/etc/a.ogg')],
    ['unknown format', clip('a.exe')],
    ['clip without credit', clip('a.ogg', { credit: 'nobody' })],
    ['voice without subtitle', clip('a.ogg', { subtitle: '' })],
    ['unknown civilization', voicePack({ civilization: 'atlanteans' })],
    ['unknown cue', voicePack({ cues: { dance: [] } })],
    ['non-commercial licence', voicePack({ credits: { rec: { author: 'x', license: 'CC-BY-NC-4.0' } } })],
    ['attribution licence without source', voicePack({ credits: { rec: { author: 'x', license: 'CC-BY-4.0' } } })],
    ['wrong schema', voicePack({ schema: 'other/9' })],
    ['not an object', 'nope'],
  ])('rejects: %s', (_name, input) => {
    const r = parseSoundPack(input);
    expect(r.pack).toBeNull();
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('accepts music and ambience packs', () => {
    for (const [kind, cue] of [['music', 'combat'], ['ambience', 'day'], ['sfx', 'clash']] as const) {
      const r = parseSoundPack({ schema: 'ce-sound-pack/1', id: kind, kind, credits: { c: credit }, cues: { [cue]: [{ file: 'x.mp3', credit: 'c' }] } });
      expect(r.errors).toEqual([]);
    }
  });
});

describe('asset library', () => {
  function library(files: Record<string, number>) {
    const ctx = new FakeContext();
    const requested: string[] = [];
    let ready = true;
    const assets = new AssetLibrary({
      baseUrl: 'audio/',
      context: () => (ready ? ctx.asContext() : null),
      fetch: async (url: string) => {
        requested.push(url);
        const size = files[url];
        return { ok: size !== undefined, arrayBuffer: async () => new ArrayBuffer(size ?? 0) };
      },
    });
    return { assets, requested, ctx, setReady: (r: boolean) => void (ready = r) };
  }

  it('loads once, even when asked twice at the same time', async () => {
    const { assets, requested } = library({ 'audio/a.ogg': 8 });
    expect(assets.get('a.ogg')).toBeNull();
    const [x, y] = await Promise.all([assets.load('a.ogg'), assets.load('a.ogg')]);
    expect(x).toBe(y);
    expect(assets.get('a.ogg')).toBe(x);
    expect(requested).toEqual(['audio/a.ogg']);
  });

  it('remembers failures instead of retrying on every sound, until asked to retry', async () => {
    const { assets, requested } = library({ 'audio/broken.ogg': 0 });
    expect(await assets.load('missing.ogg')).toBeNull();
    expect(await assets.load('missing.ogg')).toBeNull();
    expect(await assets.load('broken.ogg')).toBeNull();
    expect(requested).toHaveLength(2);
    assets.retryFailed();
    await assets.load('missing.ogg');
    expect(requested).toHaveLength(3);
  });

  it('waits for the audio context and never fetches unsafe paths', async () => {
    const { assets, requested, setReady } = library({ 'audio/a.ogg': 8 });
    setReady(false);
    expect(await assets.load('a.ogg')).toBeNull();
    setReady(true);
    expect(await assets.load('a.ogg')).not.toBeNull();
    expect(await assets.load('https://evil.example/x.ogg')).toBeNull();
    expect(await assets.load('../x.ogg')).toBeNull();
    expect(requested).toEqual(['audio/a.ogg']);
  });

  it('forgets a load that finishes after clear()', async () => {
    const { assets } = library({ 'audio/a.ogg': 8 });
    const pending = assets.load('a.ogg');
    assets.clear();
    expect(await pending).toBeNull();
    expect(assets.get('a.ogg')).toBeNull();
  });
});

describe('unit voices', () => {
  async function director() {
    const ctx = new FakeContext();
    const engine = new AudioEngine({
      createContext: () => ctx.asContext(),
      settings: new SettingsStore(fakeStorage()),
      now: () => time,
      setTimer: () => {},
    });
    let time = 0;
    await engine.unlock();
    const requested: string[] = [];
    const assets = new AssetLibrary({
      baseUrl: '',
      context: () => ctx.asContext(),
      fetch: async (url: string) => {
        requested.push(url);
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(url.includes('romans') ? 100 : 200) };
      },
    });
    const subtitles: Subtitle[] = [];
    const voices = new VoiceDirector({
      engine,
      assets,
      rng: () => 0,
      now: () => time,
      onSubtitle: (s) => subtitles.push(s),
    });
    voices.register(parseSoundPack(voicePack()).pack!);
    voices.register(
      parseSoundPack(voicePack({ id: 'v', civilization: 'vikings', language: 'non', cues: { select: [{ file: 'voices/vikings/s.ogg', credit: 'rec', subtitle: 'Aye' }] } })).pack!,
    );
    return { voices, engine, subtitles, requested, ctx, advance: (ms: number) => void (time += ms) };
  }

  it('speaks once for an order, however many units receive it', async () => {
    const { voices, subtitles, advance } = await director();
    await voices.setCivilization('romans');
    for (let i = 0; i < 40; i++) voices.bark('move');
    expect(subtitles).toHaveLength(1);
    advance(2000);
    voices.bark('move');
    expect(subtitles).toHaveLength(2);
  });

  it('never repeats the same variant twice in a row', async () => {
    const { voices, subtitles, advance } = await director();
    await voices.setCivilization('romans');
    for (let i = 0; i < 4; i++) {
      voices.bark('attack');
      advance(5000);
    }
    expect(subtitles.map((s) => s.text)).toEqual(['attack 1', 'attack 2', 'attack 1', 'attack 2']);
  });

  it('uses the pack of the civilization, preloading only that one', async () => {
    const { voices, subtitles, requested, ctx } = await director();
    await voices.setCivilization('vikings');
    expect(requested).toEqual(['voices/vikings/s.ogg']);
    voices.bark('select');
    expect(subtitles[0]).toEqual({ text: 'Aye', civilization: 'vikings', action: 'select', placeholder: false });
    expect((ctx.sources().at(-1)!.buffer as { length: number }).length).toBe(200);
  });

  it('falls back to a placeholder with an English subtitle when there is no recording', async () => {
    const { voices, subtitles, ctx } = await director();
    await voices.setCivilization('mongols');
    voices.bark('retreat');
    expect(subtitles[0]).toMatchObject({ civilization: 'mongols', placeholder: true });
    expect(subtitles[0]!.text).toMatch(/fall back/i);
    expect(ctx.nodes.some((n) => n.kind === 'oscillator')).toBe(true);
  });

  it('an order cuts off a selection line, and a selection never cuts off an order', async () => {
    const { voices, engine, ctx, advance } = await director();
    await voices.setCivilization('romans');
    voices.bark('select');
    const select = ctx.sources().at(-1)!;
    advance(100);
    voices.bark('attack');
    expect(select.stoppedAt).not.toBeNull();
    const attack = ctx.sources().at(-1)!;
    advance(2000);
    voices.bark('select');
    expect(attack.stoppedAt).toBeNull();
    expect(engine.activeVoices).toBe(1);
  });

  it('says nothing without a civilization (spectator)', async () => {
    const { voices, subtitles } = await director();
    voices.bark('select');
    expect(subtitles).toEqual([]);
  });

  it('a slow preload of a previous civilization does not take over', async () => {
    const { voices, subtitles } = await director();
    const first = voices.setCivilization('romans');
    const second = voices.setCivilization('vikings');
    await Promise.all([first, second]);
    voices.bark('select');
    expect(subtitles[0]!.civilization).toBe('vikings');
  });
});
