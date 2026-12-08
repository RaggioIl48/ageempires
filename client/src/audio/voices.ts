// Unit voices. One line per order, never one per soldier. The pack is chosen by civilization.
// Until a civilization has recordings, a short placeholder tone plays and the English subtitle shows.

import type { FactionId } from '../../../shared/data.ts';
import type { AssetLibrary } from './assets.ts';
import type { AudioEngine } from './engine.ts';
import type { Clip, SoundPack, VoiceAction } from './packs.ts';
import { voicePlaceholder } from './synth.ts';
import { PRIORITY } from './types.ts';

export interface Subtitle {
  text: string;
  civilization: FactionId;
  action: VoiceAction;
  /** True when there is no recording yet. */
  placeholder: boolean;
}

export interface VoiceOptions {
  engine: AudioEngine;
  assets: AssetLibrary;
  onSubtitle?: (subtitle: Subtitle) => void;
  rng?: () => number;
  now?: () => number;
}

/** Quiet time before the same kind of line can be spoken again. */
const COOLDOWN_MS: Record<VoiceAction, number> = { select: 900, move: 1200, attack: 1200, hold: 1200, retreat: 1500 };
/** A line cuts off a lower one: orders over selections, retreat over everything. */
const VOICE_PRIORITY: Record<VoiceAction, number> = {
  select: PRIORITY.voice,
  move: PRIORITY.command,
  attack: PRIORITY.command,
  hold: PRIORITY.command,
  retreat: PRIORITY.command + 5,
};
const FALLBACK_SUBTITLES: Record<VoiceAction, string> = {
  select: 'Ready.',
  move: 'Moving out.',
  attack: 'Attack!',
  hold: 'Hold the line!',
  retreat: 'Fall back!',
};

export class VoiceDirector {
  private packs = new Map<FactionId, SoundPack>();
  private civilization: FactionId | null = null;
  private lastAt = new Map<VoiceAction, number>();
  private lastVariant = new Map<VoiceAction, number>();
  private options: VoiceOptions;

  constructor(options: VoiceOptions) {
    this.options = options;
  }

  register(pack: SoundPack): void {
    if (pack.kind === 'voice' && pack.civilization) this.packs.set(pack.civilization, pack);
  }

  /** The player's own civilization (null for spectators). Preloads only its recordings. */
  async setCivilization(civilization: FactionId | null): Promise<void> {
    this.civilization = civilization;
    this.reset();
    await this.preload();
  }

  /** Also call after the first unlock: files cannot be decoded before it. */
  async preload(): Promise<void> {
    const pack = this.civilization ? this.packs.get(this.civilization) : undefined;
    if (!pack) return;
    await Promise.all(Object.values(pack.cues).flatMap((clips) => (clips ?? []).map((c) => this.options.assets.load(c.file))));
  }

  /** Call once per player action, whatever the number of units involved. */
  bark(action: VoiceAction): boolean {
    const civilization = this.civilization;
    if (!civilization) return false;
    const now = this.options.now?.() ?? performance.now();
    const last = this.lastAt.get(action);
    if (last !== undefined && now - last < COOLDOWN_MS[action]) return false;
    this.lastAt.set(action, now);

    const clips = this.packs.get(civilization)?.cues[action];
    const clip = clips?.length ? this.pick(action, clips) : null;
    const buffer = clip ? this.options.assets.get(clip.file) : null;
    if (clip && !buffer) void this.options.assets.load(clip.file);

    this.options.engine.play({
      key: `voice:${action}`,
      category: 'voice',
      priority: VOICE_PRIORITY[action],
      source: buffer ? { kind: 'buffer', buffer } : { kind: 'synth', render: voicePlaceholder(civilization, action) },
    });
    // Subtitles show even with voices muted.
    this.options.onSubtitle?.({
      text: clip?.subtitle ?? FALLBACK_SUBTITLES[action],
      civilization,
      action,
      placeholder: !buffer,
    });
    return true;
  }

  reset(): void {
    this.lastAt.clear();
    this.lastVariant.clear();
  }

  private pick(action: VoiceAction, clips: Clip[]): Clip {
    const rng = this.options.rng ?? Math.random;
    const last = this.lastVariant.get(action);
    const choices = clips.map((_, i) => i).filter((i) => clips.length === 1 || i !== last);
    const index = choices[Math.min(choices.length - 1, Math.floor(rng() * choices.length))]!;
    this.lastVariant.set(action, index);
    return clips[index]!;
  }
}
