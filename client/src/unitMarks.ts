// Which discreet marks a unit carries on the battlefield (pure rules, no browser).
import type { Relation } from '../../shared/data.ts';
import type { ShadowMode } from './graphics.ts';

export interface GroundMark {
  color: string;
  /** Line dash: relations differ in shape too, because players pick their own colours. */
  dash: number[];
}

const MARKS: Record<Relation, GroundMark> = {
  war: { color: 'rgba(255, 86, 74, 0.85)', dash: [] },
  ally: { color: 'rgba(120, 232, 140, 0.8)', dash: [3.5, 2.5] },
  peace: { color: 'rgba(255, 222, 110, 0.75)', dash: [1.2, 2.8] },
};

/** Ground ring of another player's unit. Own units and the watching teacher get none. */
export function relationMark(relation: Relation | 'own', spectator: boolean): GroundMark | null {
  return spectator || relation === 'own' ? null : MARKS[relation];
}

/** Riders cast the long shadow of a horse (unless shadows are simple); everyone else a round one. */
export function shadowStyle(mode: ShadowMode, rider: boolean): 'round' | 'long' {
  return rider && mode !== 'simple' ? 'long' : 'round';
}

/** A routing regiment already flies a white standard: only one soldier in four waves his own flag. */
export function showsRoutFlag(id: number, regiment: number | undefined, chosen: boolean): boolean {
  return !regiment || chosen || id % 4 === 0;
}
