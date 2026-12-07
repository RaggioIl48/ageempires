// Battle Engine 2.0 — turning takes time.
//
// A soldier's facing (fx, fy) rotates at a limited rate (TURN in shared/tactics.ts): slower while an
// enemy is fighting it in melee. It can only strike what is inside its strike arc, so an attack from
// behind lands for as long as the victim needs to turn — or for as long as it is pinned in front.
// Workers, siege engines and flyers keep turning instantly (they have no flanks to speak of).

import { UNIT_DEFS } from '../../../shared/data.ts';
import { TURN } from '../../../shared/tactics.ts';
import type { Unit } from './world.ts';

const RAD = Math.PI / 180;
const ARC_COS = Math.cos(TURN.strikeArcDeg * RAD);

/** Does turning take time for this unit? (foot soldiers, horsemen and shooters) */
export function turnsSlowly(u: Unit): boolean {
  const c = UNIT_DEFS[u.type].category;
  return c === 'infantry' || c === 'cavalry' || c === 'ranged';
}

/** Rotates the unit's facing towards the direction (dx, dy), at most `dt` seconds' worth. */
export function turnToward(u: Unit, dx: number, dy: number, dt: number, engaged: boolean): void {
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return;
  if (!turnsSlowly(u)) {
    [u.fx, u.fy] = [dx / d, dy / d];
    return;
  }
  const cur = Math.atan2(u.fy, u.fx), want = Math.atan2(dy, dx);
  const delta = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
  const max = (engaged ? TURN.engagedDegPerSec : TURN.freeDegPerSec) * RAD * dt;
  if (Math.abs(delta) <= max) [u.fx, u.fy] = [dx / d, dy / d];
  else {
    const a = cur + Math.sign(delta) * max;
    [u.fx, u.fy] = [Math.cos(a), Math.sin(a)];
  }
}

/** Can the unit strike something at (x, y) the way it is facing now? */
export function inStrikeArc(u: Unit, x: number, y: number): boolean {
  if (!turnsSlowly(u)) return true;
  const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy);
  return d < 1e-6 || (dx * u.fx + dy * u.fy) / d >= ARC_COS;
}
