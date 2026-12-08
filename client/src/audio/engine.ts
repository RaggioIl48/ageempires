// The only module that owns an AudioContext.
//
// Graph:  one-shot -> gain -> panner -> bus(sfx|voice) -> master -> compressor -> destination
//         loop     -> gain ----------> bus(music|ambience) -> master
//
// Nothing is created until `unlock()`, which must come from a user gesture.

import { DEFAULT_LIMITS, VoiceScheduler, type SlotLimits, type SlotRequest } from './scheduler.ts';
import type { SettingsStore } from './settings.ts';
import { CATEGORIES, type Channel, type LoopSlot } from './types.ts';

export type SoundSource =
  | { kind: 'buffer'; buffer: AudioBuffer; rate?: number }
  /** Procedural sound: builds nodes into `out` starting at `t` and returns its length in seconds. */
  | { kind: 'synth'; render: (ctx: AudioContext, out: AudioNode, t: number) => number };

export interface PlayRequest extends SlotRequest {
  source: SoundSource;
  gain?: number;
  /** -1 left .. 1 right */
  pan?: number;
}

export interface EngineOptions {
  createContext?: () => AudioContext;
  settings: SettingsStore;
  limits?: SlotLimits;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => void;
}

export type EngineState = 'locked' | 'running' | 'suspended' | 'closed';

/** Volume multiplier applied while the match is paused. */
const PAUSE_DUCK = 0.35;
const DEFAULT_FADE = 2.5;

interface Voice {
  nodes: AudioNode[];
  source: AudioBufferSourceNode | null;
}

interface Loop {
  key: string;
  buffer: AudioBuffer;
  gain: number;
  fadeSec: number;
  node: { source: AudioBufferSourceNode; gain: GainNode } | null;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private buses = new Map<Channel, GainNode>();
  private scheduler: VoiceScheduler;
  private voices = new Map<number, Voice>();
  private loops = new Map<LoopSlot, Loop>();
  private hidden = false;
  private paused = false;
  private closed = false;
  private options: EngineOptions;
  private unsubscribe: () => void;

  constructor(options: EngineOptions) {
    this.options = options;
    this.scheduler = new VoiceScheduler(options.limits ?? DEFAULT_LIMITS);
    this.unsubscribe = options.settings.subscribe(() => this.applyVolumes());
  }

  get state(): EngineState {
    if (this.closed) return 'closed';
    if (!this.ctx) return 'locked';
    return this.ctx.state === 'running' ? 'running' : 'suspended';
  }

  /** The live context, for decoding assets. Null until unlocked. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  get activeVoices(): number {
    return this.voices.size;
  }

  busGain(channel: Channel): number {
    return this.buses.get(channel)?.gain.value ?? 0;
  }

  /** The node every category ends in, for meters. */
  get output(): AudioNode | null {
    return this.buses.get('master') ?? null;
  }

  /** Call from a user gesture. Safe to call on every click. */
  async unlock(): Promise<void> {
    if (this.closed) return;
    if (!this.ctx) {
      try {
        const create = this.options.createContext ?? (() => new AudioContext());
        this.ctx = create();
        this.buildGraph(this.ctx);
      } catch {
        this.ctx = null; // no Web Audio: the game stays silent but works
        return;
      }
    }
    if (this.hidden) return;
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        return; // blocked until another gesture
      }
    }
    this.startPendingLoops();
  }

  play(req: PlayRequest): boolean {
    const ctx = this.ctx;
    if (!ctx || this.closed || this.hidden || ctx.state !== 'running') return false;
    if (this.paused && req.category === 'sfx') return false;
    const s = this.options.settings.get();
    const gain = req.gain ?? 1;
    if (s.master.muted || s[req.category].muted || gain <= 0.02) return false;
    const admission = this.scheduler.admit(req, this.now());
    if (!admission) return false;
    for (const id of admission.evicted) this.dropVoice(id);

    const { id } = admission;
    const out = ctx.createGain();
    out.gain.value = gain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, req.pan ?? 0));
    out.connect(panner).connect(this.buses.get(req.category)!);
    const voice: Voice = { nodes: [out, panner], source: null };
    this.voices.set(id, voice);
    const done = () => {
      this.scheduler.release(id);
      this.dropVoice(id);
    };

    try {
      if (req.source.kind === 'buffer') {
        const src = ctx.createBufferSource();
        src.buffer = req.source.buffer;
        src.playbackRate.value = req.source.rate ?? 1;
        src.connect(out);
        src.onended = done;
        voice.source = src;
        src.start();
      } else {
        const seconds = req.source.render(ctx, out, ctx.currentTime);
        this.setTimer(done, seconds * 1000 + 50);
      }
    } catch {
      done();
      return false;
    }
    return true;
  }

  /** Starts (or crossfades to) a loop. The same key keeps playing untouched. */
  loop(slot: LoopSlot, key: string, buffer: AudioBuffer, opts: { gain?: number; fadeSec?: number } = {}): void {
    if (this.closed) return;
    const current = this.loops.get(slot);
    if (current?.key === key) return;
    const next: Loop = { key, buffer, gain: opts.gain ?? 1, fadeSec: opts.fadeSec ?? DEFAULT_FADE, node: null };
    // While hidden the context clock is frozen: swap without scheduling, or loops would pile up.
    if (current) this.fadeOut(current, this.hidden ? 0 : next.fadeSec);
    this.loops.set(slot, next);
    if (this.ctx && !this.hidden) this.startLoop(slot, next);
  }

  stopLoop(slot: LoopSlot, fadeSec = DEFAULT_FADE): void {
    const current = this.loops.get(slot);
    if (!current) return;
    this.fadeOut(current, fadeSec);
    this.loops.delete(slot);
  }

  loopKey(slot: LoopSlot): string | null {
    return this.loops.get(slot)?.key ?? null;
  }

  stopOneShots(): void {
    for (const id of [...this.voices.keys()]) this.dropVoice(id);
    this.scheduler.reset();
  }

  /** Tab hidden: silence and stop spending CPU. */
  async setHidden(hidden: boolean): Promise<void> {
    this.hidden = hidden;
    if (!this.ctx || this.closed) return;
    try {
      if (hidden) {
        this.stopOneShots();
        await this.ctx.suspend();
      } else {
        await this.ctx.resume();
        this.startPendingLoops();
      }
    } catch {
      /* the next gesture retries */
    }
  }

  /** Match paused by the teacher: no effects, quieter music and ambience. Orders still get a voice. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.stopOneShots();
    this.applyVolumes();
  }

  async dispose(): Promise<void> {
    if (this.closed) return;
    this.stopOneShots();
    this.closed = true;
    this.unsubscribe();
    for (const loop of this.loops.values()) this.fadeOut(loop, 0);
    this.loops.clear();
    try {
      await this.ctx?.close();
    } catch {
      /* already closed */
    }
    this.buses.clear();
  }

  private buildGraph(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    const master = ctx.createGain();
    master.connect(comp);
    this.buses.set('master', master);
    for (const c of CATEGORIES) {
      const g = ctx.createGain();
      g.connect(master);
      this.buses.set(c, g);
    }
    this.applyVolumes();
  }

  private applyVolumes(): void {
    const s = this.options.settings.get();
    for (const [channel, node] of this.buses) {
      const duck = this.paused && (channel === 'music' || channel === 'ambience') ? PAUSE_DUCK : 1;
      node.gain.value = s[channel].muted ? 0 : s[channel].volume * duck;
    }
  }

  /** Re-checks state because callers arrive here after an await. */
  private startPendingLoops(): void {
    if (this.hidden || this.closed) return;
    for (const [slot, loop] of this.loops) if (!loop.node) this.startLoop(slot, loop);
  }

  private startLoop(slot: LoopSlot, loop: Loop): void {
    const ctx = this.ctx;
    const bus = this.buses.get(slot);
    if (!ctx || !bus) return;
    const source = ctx.createBufferSource();
    source.buffer = loop.buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(loop.fadeSec > 0 ? 0 : loop.gain, ctx.currentTime);
    if (loop.fadeSec > 0) gain.gain.linearRampToValueAtTime(loop.gain, ctx.currentTime + loop.fadeSec);
    source.connect(gain).connect(bus);
    source.start();
    loop.node = { source, gain };
  }

  private fadeOut(loop: Loop, fadeSec: number): void {
    const node = loop.node;
    if (!node || !this.ctx) return;
    const t = this.ctx.currentTime;
    node.gain.gain.cancelScheduledValues(t);
    node.gain.gain.setValueAtTime(node.gain.gain.value, t);
    node.gain.gain.linearRampToValueAtTime(0, t + fadeSec);
    node.source.onended = () => node.gain.disconnect();
    node.source.stop(t + fadeSec);
    loop.node = null;
  }

  private dropVoice(id: number): void {
    const voice = this.voices.get(id);
    if (!voice) return;
    this.voices.delete(id);
    if (voice.source) {
      voice.source.onended = null;
      try {
        voice.source.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const n of voice.nodes) n.disconnect();
  }

  private now(): number {
    return this.options.now?.() ?? performance.now();
  }

  private setTimer(fn: () => void, ms: number): void {
    if (this.options.setTimer) this.options.setTimer(fn, ms);
    else setTimeout(fn, ms);
  }
}
