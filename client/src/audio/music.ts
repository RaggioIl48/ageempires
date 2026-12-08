// Adaptive music: peace, alert and combat, decided from state the client already has.

import type { BattleView, MarchView } from '../../../shared/protocol.ts';
import type { MusicState } from './packs.ts';

export interface SignalInput {
  /** Player id; 0 = spectator (teacher). */
  you: number;
  /** Own units or buildings lost health in this step. */
  damaged: boolean;
  /** Something audible was fought in this step (already filtered by fog). */
  combatSeen: boolean;
  marches: readonly MarchView[];
  battles: readonly BattleView[];
  pendingWars: readonly { from: number; to: number }[];
}

export interface Signals {
  fighting: boolean;
  threatened: boolean;
}

export function deriveSignals(i: SignalInput): Signals {
  const mine = (id: number) => i.you === 0 || id === i.you;
  const inBattle = i.battles.some((b) => mine(b.a) || mine(b.d));
  const fighting = i.damaged || (inBattle && i.combatSeen);
  const threatened =
    fighting ||
    inBattle ||
    i.marches.some((m) => !m.home && mine(m.target)) ||
    i.pendingWars.some((w) => mine(w.to));
  return { fighting, threatened };
}

/** How long each mood lasts after its last signal, so the music does not flicker. */
const COMBAT_HOLD_MS = 8000;
const ALERT_HOLD_MS = 12_000;
/** Fade into each state: combat arrives fast, calm returns slowly. */
export const MUSIC_FADE_SEC: Record<MusicState, number> = { combat: 1.2, alert: 2.5, peace: 5 };

export class MusicDirector {
  private combatUntil = -Infinity;
  private alertUntil = -Infinity;

  update(signals: Signals, nowMs: number): MusicState {
    if (signals.fighting) this.combatUntil = nowMs + COMBAT_HOLD_MS;
    if (signals.fighting || signals.threatened) this.alertUntil = nowMs + ALERT_HOLD_MS;
    return nowMs < this.combatUntil ? 'combat' : nowMs < this.alertUntil ? 'alert' : 'peace';
  }

  reset(): void {
    this.combatUntil = this.alertUntil = -Infinity;
  }
}
