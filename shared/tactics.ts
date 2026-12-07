// Battle Engine 2.0 — every tactical modifier added by the new battle engine, in one place.
//
// Older combat constants (flank and rear damage, elevation, fatigue tiers, charge bonus, shield
// wall speed…) stay in data.ts, where the rest of the game already reads them. Everything new lives
// here so balance can be tuned without hunting for magic numbers across the simulation.
// Rates are per second; morale and cohesion run from 0 to 100.

import type { Formation } from './protocol.ts';

/** Combat width: melee contact slots around each soldier (see server/src/sim/contact.ts). */
export const CONTACT = {
  /** Enemies that can fight one soldier in melee from each sector (front, left, right, rear). */
  slotsPerSector: 1,
  /** Half-angle (degrees) of the front sector; the rear sector is the same size, the flanks share the rest. */
  frontHalfAngle: 60,
  /**
   * A soldier with no free slot looks for another enemy only this close (tiles): like a second
   * rank, it waits by the line instead of going around it after someone behind.
   */
  retargetRadius: 2,
  /** A comrade this close (tiles) on a flank or behind closes that sector: shoulder to shoulder. */
  coverRadius: 1.1,
  /** A flank or the rear is also closed if the ground this far (tiles) that way cannot be stood on. */
  terrainProbe: 0.7,
} as const;

/**
 * A formed line holds its ground: a foot soldier standing on its post (holding or guarding) in good
 * order does not give way to enemies, and they cannot come closer than `blockRadius` tiles to it.
 * At the usual 0.9 spacing nobody slips between two such men (a cavalry charge still breaks through).
 */
export const LINE = { blockRadius: 0.65, minCohesion: 60 } as const;

/**
 * Pace of a battle: melee blows aimed at a soldier come this many times slower than the unit's
 * listed attack interval (damage per blow is unchanged). Arrows keep their pace (charging archers
 * must stay as dangerous as before), and buildings, workers and engines are struck at
 * the normal pace, so raids and sieges are not slowed.
 */
export const TEMPO = { soldierInterval: 2 } as const;

/**
 * A shield wall standing on its post holds its nerve: morale losses are divided by this. It does not
 * help against blows to its flanks or back.
 */
export const SHIELD_WALL_RESOLVE = 1.5;

/**
 * An ordered withdrawal (a move order that leads away from the nearest enemy): the soldiers are under
 * control, so their morale losses are divided by `resolve` and they do not brood over their losses,
 * and this lasts after arriving until an enemy reaches them or they get a new order. Walking, they
 * keep their front to the enemy; running, they turn their backs but move at `runSpeed` times their
 * speed (as fast as men in rout), enough to break away.
 */
export const WITHDRAWAL = { resolve: 1.5, runSpeed: 1.2 } as const;

/** What each formation trades (multipliers on the soldier that is in it). */
export interface FormationEffect {
  /** Damage taken from arrows, javelins and bullets. */
  rangedTaken: number;
  /** Damage taken in melee. */
  meleeTaken: number;
  /** Fatigue from marching. */
  fatigue: number;
  /** Highest cohesion the formation can keep. */
  cohesionMax: number;
  /** Spearmen in it can brace against cavalry. */
  canBrace: boolean;
}

export const FORMATION_EFFECTS: Record<Formation, FormationEffect> = {
  /** Balanced: the reference for frontal combat. */
  line: { rangedTaken: 1, meleeTaken: 1, fatigue: 1, cohesionMax: 100, canBrace: true },
  /** Fast and tidy on the march and in narrow places, but a deep, dense target with a 3-man front. */
  column: { rangedTaken: 1.15, meleeTaken: 1.1, fatigue: 0.8, cohesionMax: 100, canBrace: false },
  /** Spread out: arrows miss more, but the men cannot hold together against a determined attack. */
  loose: { rangedTaken: 0.7, meleeTaken: 1.15, fatigue: 1, cohesionMax: 70, canBrace: false },
};

/** Spear brace: spearmen standing still, in order and facing the enemy stop a cavalry charge. */
export const BRACE = {
  /** Seconds standing still (not moving, not knocked down) to set the spears. */
  seconds: 2,
  /** Minimum cohesion to stay braced. */
  minCohesion: 60,
} as const;

/** Shield wall: its extra armour and arrow cover only work towards the front. */
export const SHIELD_WALL_FRONT = {
  /** Half-angle (degrees) around where the wall faces that it protects. */
  halfAngle: 75,
} as const;

/** Cohesion: how well a regiment holds its order (see server/src/sim/tactics.ts). */
export const COHESION = {
  /** Lost when a cavalry charge lands on the soldier / when it is trampled by one. */
  chargeHit: 30,
  trampled: 15,
  /** Lost per melee hit from a flank / from behind (attacked from several angles). */
  flankHit: 4,
  rearHit: 8,
  /** Lost per second running (not walking) within reach of the enemy (disorganised movement). */
  runNearEnemy: 6,
  /** Lost per second while moving through a forest (lines break among the trees). */
  forestMove: 5,
  /** Lost once when ordered to re-form (a new move order) with the enemy close (reorganising under pressure). */
  reformUnderPressure: 10,
  /** Recovered per second out of melee contact, standing / marching in order. */
  regenStill: 8,
  regenMoving: 3,
  /** Below this the soldier is Disrupted. */
  disrupted: 50,
  /** At cohesion 0, melee damage taken and morale lost are multiplied by (1 + these). */
  meleeTakenAtZero: 0.3,
  moraleLossAtZero: 0.5,
} as const;

/** Morale from the local situation, checked every few steps (see server/src/sim/tactics.ts). */
export const SITUATION = {
  /** Radius (tiles) of the "local" fight: who is around this soldier. */
  radius: 4,
  /**
   * Only enemies that can fight press on morale: those adjacent, or who struck or shot in the last
   * `fightingMemory` seconds. Men queuing behind their own line or behind terrain do not count.
   */
  fightingMemory: 5,
  /** Morale per second lost for each extra such enemy per ally nearby (local numbers)… */
  outnumbered: 1.5,
  /** …but never more than this per second (a strong position must stay holdable). */
  outnumberedCap: 3,
  /** Morale per second lost per routing ally in the radius, at most `routingCap`. */
  routingAlly: 1,
  routingCap: 3,
  /** Morale per second lost when no ally is within the radius and enemies are (isolated). */
  isolated: 3,
  /** Regiment casualties: per second, `casualties × lost share` while in danger… */
  casualties: 11,
  /** …and the highest morale it can recover to is 100 − `casualtyCeiling × lost share`. */
  casualtyCeiling: 50,
} as const;

/**
 * Visual contract (UnitView.tf): bit flags with the soldier's tactical state, for the client's
 * badges and cards. Absent = none of them. Cohesion itself travels as UnitView.co (0–100).
 */
export const TACTICAL_FLAGS = {
  /** Spearmen with their spears set: a frontal charge is stopped (see BRACE). */
  braced: 1,
  /** Cohesion below COHESION.disrupted: takes more melee damage and loses more morale. */
  disrupted: 2,
  /** In the lowest fatigue tier ('Exhausted' in FATIGUE_TIERS). */
  exhausted: 4,
  /** A rider is still passing through the line after a confirmed charge. */
  charging: 8,
} as const;

/** Turning: facing changes take time (see server/src/sim/facing.ts). Degrees per second. */
export const TURN = {
  /** Not being fought in melee. */
  freeDegPerSec: 120,
  /** With an enemy fighting it in melee. */
  engagedDegPerSec: 55,
  /** A soldier can only strike what is within this angle of where it faces. */
  strikeArcDeg: 75,
} as const;

/** Terrain and tactical physics. */
export const TERRAIN = {
  /** Charge bonus multiplier per level the rider is above (+) or below (−) its target. */
  chargePerLevel: 0.2,
  /** Limits of that multiplier (downhill at most, uphill at least). */
  chargeMax: 1.3,
  chargeMin: 0.6,
  /** In a forest the highest cohesion a formation can keep. */
  forestCohesionMax: 70,
} as const;
