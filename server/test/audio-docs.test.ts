import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSoundPack } from '../../client/src/audio/packs.ts';

describe('documented example pack', () => {
  it('is a valid, complete voice pack', () => {
    const json = JSON.parse(readFileSync(new URL('../../docs/audio/example-voice-pack.json', import.meta.url), 'utf8'));
    const r = parseSoundPack(json);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
});
