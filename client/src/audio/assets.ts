// Loads and decodes local audio files once. Playback never waits for it: callers use `get()`
// and fall back to a procedural sound, so nothing ever plays late.

import { isSafeAudioPath } from './paths.ts';

export interface AssetOptions {
  /** Folder the pack paths are relative to, ending in "/". */
  baseUrl: string;
  context: () => BaseAudioContext | null;
  fetch?: (url: string) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }>;
}

export class AssetLibrary {
  private cache = new Map<string, AudioBuffer | null>(); // null = failed
  private pending = new Map<string, Promise<AudioBuffer | null>>();
  private generation = 0;
  private retryRevision = 0;
  private options: AssetOptions;

  constructor(options: AssetOptions) {
    this.options = options;
  }

  get(path: string): AudioBuffer | null {
    return this.cache.get(path) ?? null;
  }

  load(path: string): Promise<AudioBuffer | null> {
    const cached = this.cache.get(path);
    if (cached !== undefined) return Promise.resolve(cached);
    const running = this.pending.get(path);
    if (running) return running;
    const context = this.options.context();
    // Not cached: it can be asked again once audio is unlocked.
    if (!context || !isSafeAudioPath(path)) return Promise.resolve(null);

    const generation = this.generation;
    const retryRevision = this.retryRevision;
    const job: Promise<AudioBuffer | null> = Promise.resolve().then(async () => {
      let buffer: AudioBuffer | null = null;
      try {
        const get = this.options.fetch ?? ((url: string) => fetch(url));
        const response = await get(this.options.baseUrl + path);
        if (response.ok) buffer = await context.decodeAudioData(await response.arrayBuffer());
      } catch {
        buffer = null;
      }
      if (generation !== this.generation) return null;
      this.pending.delete(path);
      if (!buffer && retryRevision < this.retryRevision) return this.load(path);
      this.cache.set(path, buffer);
      return buffer;
    });
    this.pending.set(path, job);
    return job;
  }

  /** After a reconnection: a file that failed because the network dropped gets another chance. */
  retryFailed(): void {
    this.retryRevision++;
    for (const [path, buffer] of this.cache) if (!buffer) this.cache.delete(path);
  }

  clear(): void {
    this.generation++;
    this.cache.clear();
    this.pending.clear();
  }
}
