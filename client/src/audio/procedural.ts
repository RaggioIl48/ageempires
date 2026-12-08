// Placeholder music and ambience computed on the client: no files and nothing to licence.
// Every oscillator completes a whole number of cycles per loop, so the loops have no click.

import type { MusicState } from './packs.ts';

export type LoopCue = MusicState | 'day';

const RATE = 22_050;
const SECONDS = 8;

interface Score {
  /** Sustained notes, Hz. */
  pad: readonly number[];
  /** Drum hits per loop (0 = none). */
  beats: number;
  /** Plucked notes, one per step, repeating. */
  line: readonly number[];
  steps: number;
}

const SCORES: Record<MusicState, Score> = {
  peace: { pad: [146.8, 220, 293.7], beats: 0, line: [440, 0, 523, 0, 587, 0, 440, 0], steps: 8 },
  alert: { pad: [146.8, 155.6], beats: 8, line: [294, 0, 311, 0], steps: 16 },
  combat: { pad: [110, 164.8], beats: 16, line: [220, 220, 262, 220, 294, 262], steps: 32 },
};

/** Frequency rounded so it fits the loop exactly. */
const fit = (hz: number): number => Math.round(hz * SECONDS) / SECONDS;
const sine = (hz: number, t: number): number => Math.sin(2 * Math.PI * hz * t);

function music(data: Float32Array, score: Score): void {
  const pad = score.pad.map(fit);
  const step = SECONDS / score.steps;
  for (let i = 0; i < data.length; i++) {
    const t = i / RATE;
    let v = 0;
    for (const hz of pad) v += sine(hz, t) * (0.07 + 0.02 * sine(fit(0.25), t));
    const note = score.line[Math.floor(t / step) % score.line.length]!;
    const since = t % step;
    if (note) v += sine(note, since) * Math.exp(-since * 9) * Math.min(1, since * 200) * 0.14;
    if (score.beats) {
      const b = t % (SECONDS / score.beats);
      v += sine(70 - 30 * Math.min(1, b * 8), b) * Math.exp(-b * 14) * Math.min(1, b * 400) * 0.45;
    }
    data[i] = v;
  }
}

/** Wind with slow gusts and two bird calls. */
function day(data: Float32Array): void {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let low = 0;
  const raw = new Float32Array(data.length + RATE);
  for (let i = 0; i < raw.length; i++) {
    low += (random() - low) * 0.06;
    raw[i] = low;
  }
  for (let i = 0; i < data.length; i++) {
    const t = i / RATE;
    // Blend the extra second into the start so the seam is continuous.
    const mix = i < RATE ? i / RATE : 1;
    let v = (raw[i]! * mix + (i < RATE ? raw[data.length + i]! * (1 - mix) : 0)) * (0.35 + 0.15 * sine(fit(0.25), t));
    for (const at of [2.1, 5.7]) {
      const d = t - at;
      if (d > 0 && d < 0.35) v += sine(2400 + 700 * sine(11, d), d) * Math.sin((Math.PI * d) / 0.35) * 0.05;
    }
    data[i] = v;
  }
}

export function renderLoop(ctx: BaseAudioContext, cue: LoopCue): AudioBuffer {
  const buffer = ctx.createBuffer(1, RATE * SECONDS, RATE);
  const data = buffer.getChannelData(0);
  if (cue === 'day') day(data);
  else music(data, SCORES[cue]);
  return buffer;
}
