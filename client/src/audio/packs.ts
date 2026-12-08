// Sound pack manifests ("ce-sound-pack/1"). Spec: docs/audio/SOUND_PACKS.md.
// A manifest is data written by people: validate everything and require a licence for every clip.

import { FACTIONS, type FactionId } from '../../../shared/data.ts';
import { isSafeAudioPath } from './paths.ts';

export const PACK_SCHEMA = 'ce-sound-pack/1';

export const VOICE_ACTIONS = ['select', 'move', 'attack', 'hold', 'retreat'] as const;
export type VoiceAction = (typeof VOICE_ACTIONS)[number];

export const MUSIC_STATES = ['peace', 'alert', 'combat'] as const;
export type MusicState = (typeof MUSIC_STATES)[number];

export const SFX_CUES = ['clash', 'block', 'arrow', 'musket', 'cannon', 'charge', 'death', 'destroyed', 'horn', 'ability', 'rank', 'alertCity', 'alertUnits'] as const;
export type SfxCue = (typeof SFX_CUES)[number];

export const AMBIENCE_CUES = ['day'] as const;

export type PackKind = 'voice' | 'music' | 'ambience' | 'sfx';

const CUES: Record<PackKind, readonly string[]> = { voice: VOICE_ACTIONS, music: MUSIC_STATES, ambience: AMBIENCE_CUES, sfx: SFX_CUES };

/** Only licences that allow classroom use, redistribution and adaptation. */
export const LICENSES = ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0'] as const;

export interface Credit {
  author: string;
  license: (typeof LICENSES)[number];
  /** Where it came from. Required unless the licence is CC0. */
  source?: string;
}

export interface Clip {
  file: string;
  /** Alternate encoding of the same non-voice recording. */
  fallback?: string;
  /** Recording trim, before the category gain. Non-voice clips only. */
  gain?: number;
  /** Key into `credits`. */
  credit: string;
  /** English subtitle. Required for voices. */
  subtitle?: string;
}

export interface SoundPack {
  schema: typeof PACK_SCHEMA;
  id: string;
  kind: PackKind;
  /** Voice packs only. */
  civilization?: FactionId;
  /** Language spoken in the recordings (BCP 47). Chosen by the civilization, never by the browser. */
  language?: string;
  credits: Record<string, Credit>;
  cues: Partial<Record<string, Clip[]>>;
}

export interface PackResult {
  pack: SoundPack | null;
  errors: string[];
  warnings: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export function parseSoundPack(input: unknown): PackResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (): PackResult => ({ pack: null, errors, warnings });

  if (!isRecord(input) || input.schema !== PACK_SCHEMA) {
    errors.push(`schema must be "${PACK_SCHEMA}"`);
    return fail();
  }
  const kind = input.kind as PackKind;
  if (!Object.hasOwn(CUES, kind)) errors.push('kind must be voice, music, ambience or sfx');
  if (!isText(input.id)) errors.push('id is required');
  if (kind === 'voice') {
    if (!isText(input.civilization) || !Object.hasOwn(FACTIONS, input.civilization)) errors.push('civilization must be one of the game factions');
    if (!isText(input.language)) errors.push('language is required for voices');
  }

  const credits = isRecord(input.credits) ? input.credits : {};
  for (const [id, c] of Object.entries(credits)) {
    if (!isRecord(c) || !isText(c.author)) errors.push(`credit ${id}: author is required`);
    else if (!(LICENSES as readonly unknown[]).includes(c.license)) errors.push(`credit ${id}: licence not allowed (use ${LICENSES.join(', ')})`);
    else if (c.license !== 'CC0-1.0' && !isText(c.source)) errors.push(`credit ${id}: source is required for ${c.license}`);
  }

  if (errors.length || !isRecord(input.cues)) {
    if (!isRecord(input.cues)) errors.push('cues is required');
    return fail();
  }

  for (const [cue, clips] of Object.entries(input.cues)) {
    if (!CUES[kind].includes(cue)) {
      errors.push(`unknown cue "${cue}" for a ${kind} pack`);
      continue;
    }
    if (!Array.isArray(clips) || clips.length === 0) {
      errors.push(`cue ${cue}: at least one clip`);
      continue;
    }
    for (const clip of clips) {
      if (!isRecord(clip) || !isText(clip.file) || !isSafeAudioPath(clip.file)) {
        errors.push(`cue ${cue}: file must be a relative ogg/mp3/wav/m4a/webm path`);
        continue;
      }
      if (!isText(clip.credit) || !Object.hasOwn(credits, clip.credit)) errors.push(`cue ${cue}: ${clip.file} has no credit entry`);
      else if (kind === 'voice' && !isText(clip.subtitle)) errors.push(`cue ${cue}: ${clip.file} needs an English subtitle`);
      if (Object.hasOwn(clip, 'fallback') && (kind === 'voice' || !isText(clip.fallback) || !isSafeAudioPath(clip.fallback) || clip.fallback === clip.file)) {
        errors.push(`cue ${cue}: fallback must be a different local audio encoding on a non-voice clip`);
      }
      if (Object.hasOwn(clip, 'gain') && (kind === 'voice' || typeof clip.gain !== 'number' || !Number.isFinite(clip.gain) || clip.gain < 0 || clip.gain > 1)) {
        errors.push(`cue ${cue}: gain must be between 0 and 1 on a non-voice clip`);
      }
    }
  }
  if (errors.length) return fail();

  if (kind === 'voice') {
    const missing = VOICE_ACTIONS.filter((a) => !Object.hasOwn(input.cues as object, a));
    if (missing.length) warnings.push(`missing voice actions: ${missing.join(', ')}`);
  }
  return { pack: input as unknown as SoundPack, errors, warnings };
}
