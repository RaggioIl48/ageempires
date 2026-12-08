// Server events -> sound cues. Pure: decides what is audible, never plays.
//
// Fog of war: a sound is only ever placed on a tile the player can see right now. Events are
// grouped by cue, so sixty swords hitting in the same step are one request, not sixty.

import type { GameEvent } from '../../../shared/protocol.ts';
import { worldToPx } from '../view.ts';
import type { SfxCue } from './packs.ts';
import { PRIORITY } from './types.ts';

export interface Listener {
  /** Camera centre and size in world pixels. */
  view: { cx: number; cy: number; w: number; h: number };
  /** Is this tile visible to the player right now? (always true without fog) */
  isVisible: (x: number, y: number) => boolean;
}

export interface Cue {
  cue: SfxCue;
  gain: number;
  pan: number;
}

export const CUE_RULES: Record<SfxCue, { priority: number; minGapMs: number; maxInstances: number }> = {
  clash: { priority: PRIORITY.combat, minGapMs: 55, maxInstances: 5 },
  block: { priority: PRIORITY.combat, minGapMs: 70, maxInstances: 3 },
  arrow: { priority: PRIORITY.detail, minGapMs: 45, maxInstances: 4 },
  musket: { priority: PRIORITY.combat, minGapMs: 60, maxInstances: 4 },
  cannon: { priority: PRIORITY.impact, minGapMs: 200, maxInstances: 3 },
  charge: { priority: PRIORITY.impact, minGapMs: 250, maxInstances: 2 },
  death: { priority: PRIORITY.detail, minGapMs: 120, maxInstances: 3 },
  destroyed: { priority: PRIORITY.impact, minGapMs: 300, maxInstances: 2 },
  ability: { priority: PRIORITY.command, minGapMs: 500, maxInstances: 1 },
  rank: { priority: PRIORITY.detail, minGapMs: 800, maxInstances: 1 },
  horn: { priority: PRIORITY.horn, minGapMs: 4000, maxInstances: 1 },
  alertCity: { priority: PRIORITY.alert, minGapMs: 4000, maxInstances: 1 },
  alertUnits: { priority: PRIORITY.alert, minGapMs: 4000, maxInstances: 1 },
};

/** Where an event is heard from, or null if the player must not hear it. */
function place(e: GameEvent, listener: Listener): { cue: SfxCue; x: number; y: number; level: number } | null {
  if (e.k === 'gain') return null; // economy: no sound (and the server sends it for every player)
  if (e.k === 'shot') {
    const cue: SfxCue = e.s === 1 ? 'musket' : e.s === 2 ? 'cannon' : 'arrow';
    if (listener.isVisible(e.x1, e.y1)) return { cue, x: e.x1, y: e.y1, level: 0.8 };
    // Shooter in the fog: only an arrow can be heard, and where it lands. Gunfire would reveal them.
    return cue === 'arrow' && listener.isVisible(e.x2, e.y2) ? { cue, x: e.x2, y: e.y2, level: 0.8 } : null;
  }
  if (!listener.isVisible(e.x, e.y)) return null;
  const cue: SfxCue = e.k === 'hit' ? (e.c ? 'charge' : e.b ? 'block' : 'clash') : e.k;
  return { cue, x: e.x, y: e.y, level: e.k === 'death' ? 0.8 : 1 };
}

export function mapGameEvents(events: readonly GameEvent[], listener: Listener): Cue[] {
  const groups = new Map<SfxCue, { cue: Cue; count: number }>();
  const { view } = listener;
  for (const e of events) {
    const at = place(e, listener);
    if (!at) continue;
    const p = worldToPx(at.x, at.y);
    const dx = (p.px - view.cx) / Math.max(1, view.w / 2);
    const dy = (p.py - view.cy) / Math.max(1, view.h / 2);
    const off = Math.hypot(dx, dy);
    if (off > 2.2) continue; // too far from the camera
    const gain = at.level * (off <= 1 ? 1 : Math.max(0, 1 - (off - 1) / 1.2) * 0.6);
    const pan = Math.max(-1, Math.min(1, dx * 0.7));
    const group = groups.get(at.cue);
    if (!group) groups.set(at.cue, { cue: { cue: at.cue, gain, pan }, count: 1 });
    else {
      group.count++;
      if (gain > group.cue.gain) group.cue = { cue: at.cue, gain, pan };
    }
  }
  // A crowd is a little louder than one soldier, never louder than full.
  return [...groups.values()].map(({ cue, count }) => ({ ...cue, gain: Math.min(1, cue.gain * (1 + 0.08 * Math.log2(count))) }));
}
