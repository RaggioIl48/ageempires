// Procedural sounds: no files, nothing to licence. Used until a pack provides recordings.

import type { FactionId } from '../../../shared/data.ts';
import type { SfxCue, VoiceAction } from './packs.ts';

export type Render = (ctx: AudioContext, out: AudioNode, t: number) => number;

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function noise(ctx: AudioContext): AudioBufferSourceNode {
  let buffer = noiseCache.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buffer);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  return src;
}

/** Short filtered noise (impacts). */
function burst(ctx: AudioContext, out: AudioNode, t: number, dur: number, freq: number, q: number, vol: number): void {
  const src = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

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

const jitter = (): number => 0.9 + Math.random() * 0.2;

/** clash, block, arrow, charge, death, horn and the alerts keep the recipes of `sound.ts`. */
export const SFX: Record<SfxCue, Render> = {
  clash: (ctx, out, t) => {
    const j = jitter();
    burst(ctx, out, t, 0.06, 2600 * j, 6, 0.5);
    for (const f of [1320, 2710, 4130]) tone(ctx, out, t, f * j, 'triangle', 0.12, 0.18);
    return 0.2;
  },
  block: (ctx, out, t) => {
    const j = jitter();
    burst(ctx, out, t, 0.05, 700 * j, 2, 0.6);
    tone(ctx, out, t, 180 * j, 'sine', 0.25, 0.09);
    return 0.1;
  },
  arrow: (ctx, out, t) => {
    const src = noise(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3;
    bp.frequency.setValueAtTime(3200 * jitter(), t);
    bp.frequency.exponentialRampToValueAtTime(700, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    src.connect(bp).connect(g).connect(out);
    src.start(t);
    src.stop(t + 0.26);
    return 0.26;
  },
  musket: (ctx, out, t) => {
    burst(ctx, out, t, 0.09, 1500 * jitter(), 0.7, 0.8);
    burst(ctx, out, t, 0.18, 300, 1, 0.4);
    return 0.2;
  },
  cannon: (ctx, out, t) => {
    burst(ctx, out, t, 0.35, 180 * jitter(), 0.8, 0.9);
    tone(ctx, out, t, 55, 'sine', 0.6, 0.45);
    return 0.47;
  },
  charge: (ctx, out, t) => {
    for (let i = 0; i < 4; i++) burst(ctx, out, t + i * 0.07, 0.06, 140, 1.2, 0.5);
    burst(ctx, out, t + 0.28, 0.12, 900, 1.5, 0.7);
    tone(ctx, out, t + 0.28, 95, 'sine', 0.5, 0.2);
    return 0.5;
  },
  death: (ctx, out, t) => {
    const j = jitter();
    burst(ctx, out, t, 0.12, 260 * j, 1, 0.45);
    tone(ctx, out, t, 110 * j, 'sine', 0.2, 0.16);
    return 0.18;
  },
  destroyed: (ctx, out, t) => {
    for (let i = 0; i < 5; i++) burst(ctx, out, t + i * 0.09, 0.18, (400 - i * 60) * jitter(), 0.8, 0.6);
    return 0.56;
  },
  horn: (ctx, out, t) => {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(196, t);
    o.frequency.linearRampToValueAtTime(220, t + 0.25);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.15);
    g.gain.setValueAtTime(0.35, t + 1.0);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    o.connect(lp).connect(g).connect(out);
    o.start(t);
    o.stop(t + 1.55);
    return 1.55;
  },
  ability: (ctx, out, t) => {
    [392, 494, 587].forEach((f, i) => tone(ctx, out, t + i * 0.08, f, 'triangle', 0.18, 0.3));
    return 0.46;
  },
  rank: (ctx, out, t) => {
    tone(ctx, out, t, 880, 'sine', 0.14, 0.12);
    tone(ctx, out, t + 0.1, 1175, 'sine', 0.14, 0.2);
    return 0.3;
  },
  alertCity: (ctx, out, t) => {
    tone(ctx, out, t, 587, 'triangle', 0.18, 0.14);
    tone(ctx, out, t + 0.14, 440, 'triangle', 0.16, 0.22);
    return 0.36;
  },
  alertUnits: (ctx, out, t) => {
    tone(ctx, out, t, 523, 'sine', 0.1, 0.16);
    return 0.16;
  },
};
