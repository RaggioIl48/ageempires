// Per-channel volume and mute, persisted locally. The future Settings menu only talks to this store.

import { CHANNELS, type Channel } from './types.ts';

export interface ChannelSettings {
  volume: number; // 0..1
  muted: boolean;
}
export type AudioSettings = Record<Channel, ChannelSettings>;

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const SETTINGS_KEY = 'ce-audio-v1';
/** Mute flag written by the current `sound.ts`; honoured until the integration replaces it. */
const LEGACY_MUTE_KEY = 'sound-muted';

const DEFAULT_VOLUME: Record<Channel, number> = { master: 0.8, music: 0.45, ambience: 0.5, sfx: 0.7, voice: 0.9 };

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

export class SettingsStore {
  private value: AudioSettings;
  private listeners = new Set<() => void>();
  private storage: SettingsStorage | null;

  constructor(storage: SettingsStorage | null = browserStorage()) {
    this.storage = storage;
    this.value = this.load();
  }

  get(): Readonly<AudioSettings> {
    return this.value;
  }

  setVolume(channel: Channel, volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.update(channel, { volume: clamp(volume) });
  }

  setMuted(channel: Channel, muted: boolean): void {
    this.update(channel, { muted });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private update(channel: Channel, patch: Partial<ChannelSettings>): void {
    this.value = { ...this.value, [channel]: { ...this.value[channel], ...patch } };
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      /* no storage: the choice lasts for this session */
    }
    for (const l of this.listeners) l();
  }

  private load(): AudioSettings {
    let saved: Partial<Record<Channel, Partial<ChannelSettings>>> = {};
    let legacyMuted = false;
    try {
      const raw = this.storage?.getItem(SETTINGS_KEY);
      if (raw) saved = JSON.parse(raw) ?? {};
      else legacyMuted = this.storage?.getItem(LEGACY_MUTE_KEY) === '1';
    } catch {
      /* missing or corrupt: defaults */
    }
    const out = {} as AudioSettings;
    for (const c of CHANNELS) {
      const s = saved[c];
      out[c] = {
        volume: typeof s?.volume === 'number' && Number.isFinite(s.volume) ? clamp(s.volume) : DEFAULT_VOLUME[c],
        muted: typeof s?.muted === 'boolean' ? s.muted : c === 'master' && legacyMuted,
      };
    }
    return out;
  }
}

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
