// Procedural sounds: no files, nothing to licence. Used until a pack provides recordings.

import type { FactionId } from '../../../shared/data.ts';
import type { VoiceAction } from './packs.ts';

export type Render = (ctx: AudioContext, out: AudioNode, t: number) => number;

/** Short decaying tone. */
function tone(ctx: AudioContext, out: AudioNode, t: number, freq: number, type: OscillatorType, vol: number, dur: number): void {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Pitch of each civilization's placeholder, so they can be told apart by ear. */
const CIV_PITCH: Record<FactionId, number> = {
  romans: 220,
  mongols: 165,
  gauls: 247,
  germans: 147,
  visigoths: 196,
  ostrogoths: 175,
  vikings: 131,
};
const ACTION_SHAPE: Record<VoiceAction, readonly number[]> = {
  select: [1, 1.26],
  move: [1, 1.12, 1.26],
  attack: [1.5, 1.5, 2],
  hold: [1, 1],
  retreat: [1.5, 1.12, 0.84],
};

/** Not speech: a recognisable blip standing in for a line that has not been recorded. */
export function voicePlaceholder(civilization: FactionId, action: VoiceAction): Render {
  return (ctx, out, t) => {
    const base = CIV_PITCH[civilization];
    ACTION_SHAPE[action].forEach((ratio, i) => tone(ctx, out, t + i * 0.11, base * ratio, 'sawtooth', 0.12, 0.1));
    return ACTION_SHAPE[action].length * 0.11 + 0.05;
  };
}
