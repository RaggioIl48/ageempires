import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AssetLibrary } from '../../client/src/audio/assets.ts';
import { GameAudio } from '../../client/src/audio/gameAudio.ts';
import { parseSoundPack } from '../../client/src/audio/packs.ts';
import { FakeContext } from './audio-fake.ts';

const root = join(import.meta.dirname, '../..');
const audioRoot = join(root, 'client/public/audio');
const credits = { original: { author: 'Classroom Empires', license: 'CC0-1.0' } };
const music = {
  schema: 'ce-sound-pack/1', id: 'test-music', kind: 'music', credits,
  cues: { peace: [{ file: 'peace.ogg', fallback: 'peace.mp3', credit: 'original' }] },
};

describe('local T2A sound pack', () => {
  it('publishes credited original files for the music, ambience and battle cues', () => {
    const bundle: unknown[] = JSON.parse(readFileSync(join(audioRoot, 'packs/t2a.json'), 'utf8'));
    const packs = bundle.map((input) => {
      const result = parseSoundPack(input);
      expect(result.errors).toEqual([]);
      return result.pack!;
    });
    expect(packs.map((p) => p.kind).sort()).toEqual(['ambience', 'music', 'sfx']);
    const musicPack = packs.find((p) => p.kind === 'music')!;
    const ambience = packs.find((p) => p.kind === 'ambience')!;
    const sfx = packs.find((p) => p.kind === 'sfx')!;
    for (const clip of [musicPack.cues.peace![0]!, musicPack.cues.combat![0]!, ambience.cues.day![0]!]) {
      expect(clip.file).toMatch(/\.ogg$/);
      expect(clip.fallback).toMatch(/\.mp3$/);
    }
    for (const cue of ['clash', 'block', 'death', 'horn']) expect(sfx.cues[cue]?.length ?? 0).toBeGreaterThan(0);
    const hornGain = sfx.cues.horn![0]!.gain!;
    expect(20 * Math.log10(hornGain)).toBeCloseTo(-8, 0);
    for (const manifest of packs) {
      for (const clip of Object.values(manifest.cues).flat()) {
        expect(manifest.credits[clip!.credit]?.license).toBe('CC0-1.0');
        for (const file of [clip!.file, clip!.fallback].filter((value): value is string => !!value)) {
          expect(file).toMatch(/^t2a\//);
          const original = join(root, 'audio-pack/assets', file.slice('t2a/'.length));
          expect(readFileSync(join(audioRoot, file)).equals(readFileSync(original)), file).toBe(true);
        }
      }
    }
  });

  it('rejects unsafe alternate paths and out-of-range recording gains', () => {
    for (const override of [{ fallback: '../private.mp3' }, { gain: 1.1 }, { gain: NaN }]) {
      const clip = { ...music.cues.peace[0]!, ...override };
      const result = parseSoundPack({ ...music, cues: { peace: [clip] } });
      expect(result.pack).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('requests the compatible format only when the preferred file cannot decode', async () => {
    const ctx = new FakeContext();
    const requested: string[] = [];
    let oggLength = 0;
    const audio = new GameAudio({
      storage: null,
      createContext: () => ctx.asContext(),
      fetch: async (url) => {
        requested.push(url);
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(url.endsWith('.ogg') ? oggLength : 12) };
      },
    });
    audio.addPack(music);
    audio.startMatch({ you: 1, civilization: 'romans' });
    await audio.unlock();
    await audio.preload();
    await Promise.resolve();
    expect(requested).toEqual(['audio/peace.ogg', 'audio/peace.mp3']);
    expect(audio.engine.loopKey('music')).toBe('peace:peace.mp3');

    oggLength = 32;
    audio.startMatch({ you: 1, civilization: 'romans' });
    await audio.preload();
    await Promise.resolve();
    expect(requested).toEqual(['audio/peace.ogg', 'audio/peace.mp3', 'audio/peace.ogg']);
    expect(audio.engine.loopKey('music')).toBe('peace:peace.ogg');
    await audio.dispose();
  });

  it('applies a recording gain at the effect source', async () => {
    const ctx = new FakeContext();
    const audio = new GameAudio({
      storage: null,
      createContext: () => ctx.asContext(),
      setTimer: () => {},
      fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(12) }),
    });
    audio.addPack({
      schema: 'ce-sound-pack/1', id: 'test-effects', kind: 'sfx', credits,
      cues: { alertCity: [{ file: 'alert.mp3', credit: 'original', gain: 0.4 }] },
    });
    await audio.unlock();
    audio.startMatch({ you: 1, civilization: 'romans' });
    audio.onAlert('city');
    const alert = ctx.sources().find((s) => !s.loop);
    expect(alert?.outputs[0]?.gain.value).toBeCloseTo(0.4);
    await audio.dispose();
  });

  it('does not start the alternate request after disposal while the primary is pending', async () => {
    let requestedPrimary: () => void = () => {};
    let finishPrimary: (bytes: ArrayBuffer) => void = () => {};
    const requested = new Promise<void>((resolve) => { requestedPrimary = resolve; });
    const primary = new Promise<ArrayBuffer>((resolve) => { finishPrimary = resolve; });
    const paths: string[] = [];
    const ctx = new FakeContext();
    const audio = new GameAudio({
      storage: null,
      createContext: () => ctx.asContext(),
      fetch: async (url) => {
        paths.push(url);
        if (!url.endsWith('.ogg')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
        requestedPrimary();
        return { ok: true, arrayBuffer: () => primary };
      },
    });
    audio.addPack(music);
    const unlocking = audio.unlock();
    await requested;
    await audio.dispose();
    finishPrimary(new ArrayBuffer(0));
    await unlocking;
    expect(paths).toEqual(['audio/peace.ogg']);
  });

  it('retries once if an in-flight request from before reconnect fails', async () => {
    let firstResponse: (data: ArrayBuffer) => void = () => {};
    const ctx = new FakeContext();
    const requests: string[] = [];
    const first = new Promise<ArrayBuffer>((resolve) => { firstResponse = resolve; });
    const library = new AssetLibrary({
      baseUrl: 'audio/',
      context: () => ctx.asContext(),
      fetch: async (url) => {
        requests.push(url);
        const bytes = requests.length === 1 ? first : new ArrayBuffer(8);
        return { ok: true, arrayBuffer: async () => bytes };
      },
    });
    const decoded = library.load('peace.ogg');
    library.retryFailed();
    expect(library.load('peace.ogg')).toBe(decoded);
    firstResponse(new ArrayBuffer(0));
    expect((await decoded)?.length).toBe(8);
    expect(requests).toEqual(['audio/peace.ogg', 'audio/peace.ogg']);
  });
});
