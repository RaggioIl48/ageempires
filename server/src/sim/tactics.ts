// Battle Engine 2.0 — formations, spear brace and the soldier's tactical state.
//
// Parameters live in shared/tactics.ts. This module answers questions the combat code asks
// ("is this spearman braced?", "does the shield wall cover that side?", "how much does this
// formation take from arrows?") and keeps the per-soldier state up to date once per step.

import { UNIT_DEFS } from '../../../shared/data.ts';
import { BRACE, COHESION, FORMATION_EFFECTS, SHIELD_WALL_FRONT, type FormationEffect } from '../../../shared/tactics.ts';
import type { Unit, World } from './world.ts';

const WALL_FRONT_COS = Math.cos((SHIELD_WALL_FRONT.halfAngle * Math.PI) / 180);

/** Formation effects of a soldier. */
export const formationOf = (u: Unit): FormationEffect => FORMATION_EFFECTS[u.formation];

/** Spearmen with their spears set against cavalry (see BRACE). */
export const isBraced = (u: Unit): boolean => u.brace >= 1;

/** Is a blow or shot from (x, y) inside the front the soldier's shield wall covers? */
export function wallCovers(u: Unit, x: number, y: number): boolean {
  if (!u.wall) return false;
  const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy);
  return d < 1e-6 || (dx * u.fx + dy * u.fy) / d >= WALL_FRONT_COS;
}

/** Can this soldier brace right now (standing still, in order, not shaken)? */
function canBrace(u: Unit): boolean {
  return (
    UNIT_DEFS[u.type].weapon === 'spear' &&
    u.routing === 0 &&
    u.down === 0 &&
    u.path.length === 0 &&
    formationOf(u).canBrace &&
    u.cohesion >= BRACE.minCohesion
  );
}

/**
 * Once per step: spearmen set their spears after standing still for BRACE.seconds, and lose the
 * brace as soon as they move, fall, rout, break formation or lose cohesion.
 */
export function updateTactics(world: World, dt: number): void {
  for (const u of world.units.values()) {
    if (u.hp <= 0) continue;
    if (canBrace(u)) u.brace = Math.min(1, u.brace + dt / BRACE.seconds);
    else u.brace = 0;
  }
}

/** Disrupted: cohesion below COHESION.disrupted. */
export const isDisrupted = (u: Unit): boolean => u.cohesion < COHESION.disrupted;
