// The one class the game talks to. Contract: docs/audio/INTEGRATION.md.
// It only reads what the client already received: no network messages of its own.

import type { FactionId } from '../../../shared/data.ts';
import type { BattleView, Command, GameEvent, MarchView } from '../../../shared/protocol.ts';
import { AssetLibrary, type AssetOptions } from './assets.ts';
import { AudioEngine } from './engine.ts';
import { CUE_RULES, mapGameEvents, type Cue, type Listener } from './gameEvents.ts';
import { bindPageLifecycle } from './lifecycle.ts';
import { deriveSignals, MUSIC_FADE_SEC, MusicDirector } from './music.ts';
import { parseSoundPack, type Clip, type MusicState, type PackResult, type SfxCue, type SoundPack, type VoiceAction } from './packs.ts';
import { renderLoop, type LoopCue } from './procedural.ts';
import { SettingsStore, type SettingsStorage } from './settings.ts';
import { SFX } from './synth.ts';
import { VoiceDirector, type Subtitle } from './voices.ts';

export interface GameAudioOptions {
  /** Folder with the pack files. */
  baseUrl?: string;
  storage?: SettingsStorage | null;
  createContext?: () => AudioContext;
  fetch?: AssetOptions['fetch'];
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => void;
  onSubtitle?: (subtitle: Subtitle) => void;
}

/** What the game knows after applying one server step. */
export interface DeltaFrame {
  events: readonly GameEvent[];
  listener: Listener;
  damaged: boolean;
  marches: readonly MarchView[];
  battles: readonly BattleView[];
  pendingWars: readonly { from: number; to: number }[];
}

export class GameAudio {
  readonly settings: SettingsStore;
  readonly engine: AudioEngine;
  readonly assets: AssetLibrary;
  readonly voices: VoiceDirector;
  private director = new MusicDirector();
  private packs = new Map<string, SoundPack>();
  private loopCache = new Map<LoopCue, AudioBuffer>();
  private inMatch = false;
  private you = 0;
  private musicState: MusicState = 'peace';
  private knownBattles: Set<number> | null = null;
  private selected = new Set<number>();
  private unbind: (() => void) | null = null;
  private lastVariant = new Map<string, number>();
  private options: GameAudioOptions;

  constructor(options: GameAudioOptions = {}) {
    this.options = options;
    this.settings = options.storage === undefined ? new SettingsStore() : new SettingsStore(options.storage);
    this.engine = new AudioEngine({
      settings: this.settings,
      createContext: options.createContext,
      now: options.now,
      setTimer: options.setTimer,
    });
    this.assets = new AssetLibrary({ baseUrl: options.baseUrl ?? 'audio/', context: () => this.engine.context, fetch: options.fetch });
    this.voices = new VoiceDirector({ engine: this.engine, assets: this.assets, now: options.now, onSubtitle: options.onSubtitle });
  }

  /** Autoplay unlock and tab visibility. Returns the unbind function. */
  bind(win: EventTarget = window, doc: EventTarget & { visibilityState: string } = document): () => void {
    this.unbind?.();
    this.unbind = bindPageLifecycle({ unlock: () => this.unlock(), setHidden: (h) => this.engine.setHidden(h) }, win, doc);
    return this.unbind;
  }

  async unlock(): Promise<void> {
    const wasLocked = this.engine.state === 'locked';
    await this.engine.unlock();
    if (!wasLocked || !this.engine.context) return;
    this.applyLoops();
    await this.refresh();
  }

  get music(): MusicState {
    return this.musicState;
  }

  addPack(input: unknown): PackResult {
    const result = parseSoundPack(input);
    if (result.pack) {
      this.packs.set(result.pack.id, result.pack);
      this.voices.register(result.pack);
      void this.refresh();
    }
    return result;
  }

  /** Loads music, ambience, effects and the current civilization's voices. Needs an unlocked context. */
  async preload(): Promise<void> {
    const clips: Clip[] = [];
    for (const pack of this.packs.values()) {
      if (pack.kind !== 'voice') for (const variants of Object.values(pack.cues)) clips.push(...(variants ?? []));
    }
    await Promise.all([...clips.map((clip) => this.loadClip(clip)), this.voices.preload()]);
  }

  private async loadClip(clip: Clip): Promise<void> {
    const primary = await this.assets.load(clip.file);
    if (!primary && clip.fallback && this.engine.state !== 'closed') await this.assets.load(clip.fallback);
  }

  /** Loads whatever is missing and swaps recordings in. Does nothing while locked or once disposed. */
  private async refresh(): Promise<void> {
    if (!this.engine.context || this.engine.state === 'closed') return;
    await this.preload();
    this.applyLoops();
  }

  /** On every `welcome`, including after a reconnection. */
  startMatch(match: { you: number; civilization: FactionId | null }): void {
    this.inMatch = true;
    this.you = match.you;
    this.knownBattles = null;
    this.selected.clear();
    this.director.reset();
    this.musicState = 'peace';
    this.engine.stopOneShots();
    this.engine.setPaused(false);
    this.assets.retryFailed();
    void this.voices.setCivilization(match.civilization);
    this.applyLoops();
    void this.refresh(); // fetches again what failed while disconnected
  }

  /** Leaving the match (back to menus). */
  endMatch(): void {
    this.inMatch = false;
    this.engine.stopOneShots();
    this.engine.stopLoop('music');
    this.engine.stopLoop('ambience');
    void this.voices.setCivilization(null);
  }

  onDisconnect(): void {
    this.engine.stopOneShots();
    this.director.reset();
    this.musicState = 'peace';
    this.knownBattles = null;
    this.applyLoops();
  }

  setPaused(paused: boolean): void {
    this.engine.setPaused(paused);
  }

  /** Once per applied `d` message. */
  onDelta(frame: DeltaFrame): void {
    if (!this.inMatch) return;
    const cues = mapGameEvents(frame.events, frame.listener);
    for (const cue of cues) this.playCue(cue);

    // Battles are public (everyone gets them), so the horn reveals nothing. It has no position.
    const known = this.knownBattles;
    if (known && frame.battles.some((b) => !known.has(b.id))) this.playCue({ cue: 'horn', gain: 0.7, pan: 0 });
    this.knownBattles = new Set(frame.battles.map((b) => b.id));

    const signals = deriveSignals({
      you: this.you,
      damaged: frame.damaged,
      combatSeen: cues.some((c) => c.cue !== 'rank' && c.cue !== 'ability'),
      marches: frame.marches,
      battles: frame.battles,
      pendingWars: frame.pendingWars,
    });
    this.musicState = this.director.update(signals, this.options.now?.() ?? performance.now());
    this.applyLoops();
  }

  /** When the combat alert tracker raises a toast. */
  onAlert(kind: 'city' | 'army' | 'worker'): void {
    if (this.inMatch) this.playCue({ cue: kind === 'city' ? 'alertCity' : 'alertUnits', gain: 1, pan: 0 });
  }

  /**
   * The player's own selected unit ids, on every selection refresh. Speaks only when a unit is
   * added: a death shrinking the selection, or a redraw of the same one, stays silent.
   */
  onSelect(ids: readonly number[]): void {
    const added = ids.some((id) => !this.selected.has(id));
    this.selected = new Set(ids);
    if (added) this.voices.bark('select');
  }

  /** The player sent a command. */
  onOrder(command: Command): void {
    const action = voiceFor(command);
    if (action) this.voices.bark(action);
  }

  async dispose(): Promise<void> {
    this.inMatch = false;
    this.unbind?.();
    this.unbind = null;
    this.assets.clear();
    this.loopCache.clear();
    await this.engine.dispose();
  }

  private playCue({ cue, gain, pan }: Cue): void {
    const buffer = this.packBuffer('sfx', cue);
    this.engine.play({
      ...CUE_RULES[cue],
      key: cue,
      category: 'sfx',
      gain: gain * (buffer?.gain ?? 1),
      pan,
      source: buffer ? { kind: 'buffer', buffer: buffer.buffer, rate: 0.94 + Math.random() * 0.12 } : { kind: 'synth', render: SFX[cue as SfxCue] },
    });
  }

  /** A loaded recording for a cue, avoiding the variant used last time. */
  private packBuffer(kind: 'music' | 'ambience' | 'sfx', cue: string): { file: string; buffer: AudioBuffer; gain: number } | null {
    const loaded: { file: string; buffer: AudioBuffer; gain: number }[] = [];
    for (const pack of this.packs.values()) {
      if (pack.kind !== kind) continue;
      for (const clip of pack.cues[cue] ?? []) {
        const file = clip.fallback && !this.assets.get(clip.file) ? clip.fallback : clip.file;
        const buffer = this.assets.get(file);
        if (buffer) loaded.push({ file, buffer, gain: clip.gain ?? 1 });
      }
    }
    if (loaded.length < 2) return loaded[0] ?? null;
    // Loops stay on one track; only short effects rotate.
    if (kind !== 'sfx') return loaded[0]!;
    const key = `${kind}:${cue}`;
    const next = ((this.lastVariant.get(key) ?? -1) + 1) % loaded.length;
    this.lastVariant.set(key, next);
    return loaded[next]!;
  }

  private applyLoops(): void {
    if (!this.inMatch) return;
    this.applyLoop('music', this.musicState, MUSIC_FADE_SEC[this.musicState]);
    this.applyLoop('ambience', 'day', 3);
  }

  private applyLoop(slot: 'music' | 'ambience', cue: LoopCue, fadeSec: number): void {
    const recorded = this.packBuffer(slot, cue);
    const key = `${cue}:${recorded?.file ?? 'procedural'}`;
    if (this.engine.loopKey(slot) === key) return;
    let buffer = recorded?.buffer;
    if (!buffer) {
      const ctx = this.engine.context;
      if (!ctx) return; // still locked: unlock() comes back here
      buffer = this.loopCache.get(cue) ?? renderLoop(ctx, cue);
      this.loopCache.set(cue, buffer);
    }
    this.engine.loop(slot, key, buffer, { fadeSec, gain: recorded?.gain });
  }
}

/** Which line an order deserves. One order = one line, however many units it names. */
export function voiceFor(command: Command): VoiceAction | null {
  switch (command.kind) {
    case 'move':
      return command.amove ? 'attack' : 'move';
    case 'attack':
    case 'march':
      return 'attack';
    case 'stance':
      return command.guard ? 'hold' : null;
    case 'shieldwall':
      return command.on ? 'hold' : null;
    case 'stop':
      return 'hold';
    case 'retreat':
      return 'retreat';
    default:
      return null;
  }
}
