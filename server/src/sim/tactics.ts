// Battle Engine 2.0 — formations, spear brace, cohesion and morale from the local situation.
//
// Parameters live in shared/tactics.ts. This module answers questions the combat code asks
// ("is this spearman braced?", "does the shield wall cover that side?", "how much does this
// formation take from arrows?") and keeps each soldier's tactical state up to date:
//
// - Situation (every SITUATION_EVERY steps, staggered by unit id, through the UnitGrid): who is
//   around the soldier within SITUATION.radius — enemies that can fight, allies, routing allies — and whether it
//   is in melee contact, in danger or in a forest. Morale drains from local numbers (capped),
//   isolation, routing allies (capped) and its regiment's casualties (dead and wounded) apply here.
// - Cohesion (every step, from the stored situation): lost running near the enemy or moving
//   through woods, regained out of contact up to what the formation (and the terrain) can keep.
// - Brace (every step): spearmen set their spears after standing still for BRACE.seconds.

import { TICK_RATE, UNIT_DEFS } from '../../../shared/data.ts';
import { trainCount } from '../../../shared/stats.ts';
import { BRACE, COHESION, FORMATION_EFFECTS, SHIELD_WALL_FRONT, SHIELD_WALL_RESOLVE, SITUATION, WITHDRAWAL, TACTICAL_FLAGS, TERRAIN, type FormationEffect } from '../../../shared/tactics.ts';
import { UnitGrid } from './combat.ts';
import { isEnemy } from './diplomacy.ts';
import { fatigueOf, tires } from './fatigue.ts';
import { hasMorale, startRout } from './morale.ts';
import { inForest } from './projectiles.ts';
import type { Unit, World } from './world.ts';

const WALL_FRONT_COS = Math.cos((SHIELD_WALL_FRONT.halfAngle * Math.PI) / 180);
/** Steps between two looks at a soldier's surroundings (staggered by id). */
const SITUATION_EVERY = 5;
/** Distance (tiles) at which an enemy counts as "in melee contact" for cohesion. */
const CONTACT_RADIUS = 1.2;

const DANGER = 1, CONTACT = 2, FOREST = 4;

/** Formation effects of a soldier. */
export const formationOf = (u: Unit): FormationEffect => FORMATION_EFFECTS[u.formation];

/** Spearmen with their spears set against cavalry (see BRACE). */
export const isBraced = (u: Unit): boolean => u.brace >= 1;

/** Disrupted: cohesion below COHESION.disrupted. */
export const isDisrupted = (u: Unit): boolean => u.cohesion < COHESION.disrupted;

/** Morale resolve: a shield wall on its post (against what comes from the front) or an ordered withdrawal. */
export const steadiness = (u: Unit, front = true): number =>
  u.withdrawing ? WITHDRAWAL.resolve : front && u.wall && (u.hold || u.guard) ? SHIELD_WALL_RESOLVE : 1;

/** Is a blow or shot from (x, y) inside the front the soldier's shield wall covers? */
export function wallCovers(u: Unit, x: number, y: number): boolean {
  if (!u.wall) return false;
  const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy);
  return d < 1e-6 || (dx * u.fx + dy * u.fy) / d >= WALL_FRONT_COS;
}

/** Tactical flags for the client (TACTICAL_FLAGS): braced, disrupted, exhausted. */
export function tacticalFlags(u: Unit): number {
  let f = 0;
  if (isBraced(u)) f |= TACTICAL_FLAGS.braced;
  if (isDisrupted(u)) f |= TACTICAL_FLAGS.disrupted;
  if (tires(u) && fatigueOf(u.stamina).name === 'Exhausted') f |= TACTICAL_FLAGS.exhausted;
  return f;
}

/** Multiplier on melee damage taken and on morale lost, from low cohesion. */
export const cohesionMeleeTaken = (u: Unit): number => 1 + COHESION.meleeTakenAtZero * (1 - u.cohesion / 100);
export const cohesionMoraleLoss = (u: Unit): number => 1 + COHESION.moraleLossAtZero * (1 - u.cohesion / 100);

/**
 * Slope of a cavalry charge: multiplies the charge bonus (and the order it breaks) by how many
 * levels the rider is above (+) or below (−) its target, within TERRAIN.chargeMin..chargeMax.
 */
export function chargeSlope(levelsAbove: number): number {
  return Math.min(TERRAIN.chargeMax, Math.max(TERRAIN.chargeMin, 1 + levelsAbove * TERRAIN.chargePerLevel));
}

/** Takes cohesion away (never below 0). */
export function shake(u: Unit, amount: number): void {
  u.cohesion = Math.max(0, u.cohesion - amount);
}

/** Soldiers that keep a formation (and so have cohesion that matters). */
const ordered = (u: Unit): boolean => {
  const c = UNIT_DEFS[u.type].category;
  return c === 'infantry' || c === 'cavalry' || c === 'ranged';
};

/** Last look at each soldier's surroundings, per match: tick × LOOK_TICK + flags (DANGER | CONTACT | FOREST). */
const LOOK_TICK = 8;
const seenByWorld = new WeakMap<World, Map<number, number>>();

/** Is the enemy within SITUATION.radius of this soldier (as of its last look)? */
export function inDanger(world: World, u: Unit): boolean {
  return (((seenByWorld.get(world)?.get(u.id) ?? 0) % LOOK_TICK) & DANGER) !== 0;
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

/** Hit points left per regiment (for casualties: the dead and the wounded). */
function regimentStrength(world: World): Map<number, number> {
  const m = new Map<number, number>();
  for (const u of world.units.values()) if (u.reg && u.hp > 0) m.set(u.reg, (m.get(u.reg) ?? 0) + u.hp);
  return m;
}

/**
 * Share of its regiment's strength this soldier's regiment has lost: 0 = intact, 0.5 = half of the
 * hit points of a full regiment are gone (half the men fell, or all of them are badly wounded).
 */
function lostShare(world: World, u: Unit, strength: Map<number, number>): number {
  if (!u.reg) return 0;
  const nominal = trainCount(u.type);
  if (nominal <= 1) return 0;
  return Math.max(0, 1 - (strength.get(u.reg) ?? 0) / (nominal * world.statsOf(u).hp));
}

/**
 * Looks around one soldier: stores its flags and applies the morale of its local situation for the
 * `secs` seconds since its last look.
 */
function look(world: World, grid: UnitGrid, u: Unit, seen: Map<number, number>, alive: Map<number, number>, secs: number): void {
  let enemies = 0, allies = 0, routing = 0, flags = 0; // enemies = those who can actually fight
  let threat: Unit | null = null, threatD2 = Infinity;
  const since = world.tick - SITUATION.fightingMemory * TICK_RATE;
  for (const o of grid.near(u.x, u.y, SITUATION.radius)) {
    if (o === u || !ordered(o)) continue;
    const d2 = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
    if (isEnemy(world, u.owner, o.owner)) {
      if (o.routing > 0) continue; // a fleeing enemy is no threat
      flags |= DANGER;
      if (d2 < threatD2) [threat, threatD2] = [o, d2];
      const adjacent = d2 <= CONTACT_RADIUS * CONTACT_RADIUS;
      if (adjacent) flags |= CONTACT;
      if (adjacent || o.lastStrike >= since) enemies++;
    } else if (o.owner === u.owner || world.relation(u.owner, o.owner) === 'ally') {
      if (o.routing > 0) routing++;
      else allies++;
    }
  }
  if (inForest(world, u.x, u.y)) flags |= FOREST;
  seen.set(u.id, world.tick * LOOK_TICK + flags);
  const rested = u.withdrawing && u.path.length === 0 && u.task === null && !(flags & CONTACT);
  u.withdrawing = (threat !== null && leadsAway(u, threat)) || rested;
  if (!hasMorale(u) || u.routing > 0) return;
  let loss = 0;
  // Local numbers: only when clearly outnumbered, and capped (a good position must stay holdable).
  const ratio = enemies / (allies + 1);
  if (ratio > 1) loss += Math.min(SITUATION.outnumberedCap, SITUATION.outnumbered * (ratio - 1));
  if (enemies > 0 && allies === 0) loss += SITUATION.isolated;
  loss += Math.min(SITUATION.routingCap, SITUATION.routingAlly * routing);
  const share = lostShare(world, u, alive);
  const ceiling = 100 - SITUATION.casualtyCeiling * share;
  // Pulling out under orders, it does not brood over its losses (but they still cap its recovery).
  const brooding = (flags & DANGER) !== 0 && !u.withdrawing;
  if (share > 0 && (brooding || u.morale > ceiling)) {
    const drain = SITUATION.casualties * share * secs;
    // Otherwise it only sinks back to the ceiling its losses allow.
    u.morale = brooding ? u.morale - drain / steadiness(u) : Math.max(ceiling, u.morale - drain);
  }
  u.morale -= (loss * secs) / steadiness(u);
  if (u.morale <= 0) startRout(world, u);
}

/** Is it under a plain move order that takes it away from that enemy? */
function leadsAway(u: Unit, enemy: Unit): boolean {
  const to = u.path[u.path.length - 1];
  if (u.state !== 'moving' || u.task !== null || u.amove !== null || !to) return false;
  return (to.x - u.x) * (enemy.x - u.x) + (to.y - u.y) * (enemy.y - u.y) < 0;
}

/** Cohesion for one step, from the soldier's last look at its surroundings. */
function updateCohesion(u: Unit, flags: number, dt: number): void {
  if (u.routing > 0) {
    u.cohesion = 0; // a routing mob has no formation
    return;
  }
  const forest = (flags & FOREST) !== 0;
  const max = Math.min(formationOf(u).cohesionMax, forest ? TERRAIN.forestCohesionMax : 100);
  const moving = u.path.length > 0;
  let loss = 0;
  // Disorganised movement: running near the enemy without charging it, or pushing through woods.
  if (moving && !u.walking && flags & DANGER && u.task?.kind !== 'attack') loss += COHESION.runNearEnemy;
  if (moving && forest) loss += COHESION.forestMove;
  if (loss > 0) u.cohesion = Math.max(0, u.cohesion - loss * dt);
  else if (!(flags & CONTACT)) u.cohesion += (moving ? COHESION.regenMoving : COHESION.regenStill) * dt;
  if (u.cohesion > max) u.cohesion = max;
}

/** Once per step (after movement): surroundings, morale from the situation, cohesion and brace. */
export function updateTactics(world: World, dt: number): void {
  let seen = seenByWorld.get(world);
  if (!seen) seenByWorld.set(world, (seen = new Map()));
  if (seen.size > world.units.size * 2 + 100) for (const id of seen.keys()) if (!world.units.has(id)) seen.delete(id);
  let grid: UnitGrid | null = null;
  let alive: Map<number, number> | null = null;
  for (const u of world.units.values()) {
    if (u.hp <= 0) continue;
    if (ordered(u)) {
      let last = seen.get(u.id);
      if (last === undefined || (world.tick + u.id) % SITUATION_EVERY === 0) {
        grid ??= new UnitGrid(world);
        alive ??= regimentStrength(world);
        // Morale for the time really elapsed since the last look (one step for the very first one).
        const secs = last === undefined ? dt : (world.tick - Math.floor(last / LOOK_TICK)) * dt;
        look(world, grid, u, seen, alive, secs);
        last = seen.get(u.id)!;
      }
      updateCohesion(u, last % LOOK_TICK, dt);
    }
    if (u.withdrawing && (u.task !== null || u.routing > 0)) u.withdrawing = false;
    if (canBrace(u)) u.brace = Math.min(1, u.brace + dt / BRACE.seconds);
    else u.brace = 0;
  }
}
