// Tactical Warfare 2.0 — types of the experimental regiment-scale battle core.
//
// The core is isolated: nothing in the official match imports it. A battle is a pure function of
// its scenario (armies, terrain, scripted orders) and its seed, advanced in fixed 0.1 s steps.

import type { UnitType } from '../../../shared/data.ts';

export type Side = 1 | 2;

/** Formations of the tactical core (a superset of the official line / column / loose + shield wall). */
export type TFormation = 'line' | 'column' | 'loose' | 'shield_wall' | 'spear_wall' | 'square' | 'wedge' | 'compact';

/** Faces of a regiment's rectangle, relative to where it faces. */
export type Face = 'front' | 'left' | 'right' | 'rear';

export interface Vec {
  x: number;
  y: number;
}

/** A standing order. Waypoints are followed in straight lines (no pathfinding in the core). */
export type Order =
  | { kind: 'hold' }
  | { kind: 'move'; to: Vec[]; run?: boolean }
  /** Attack a regiment by id, or the nearest visible enemy. `via` waypoints are walked first. */
  | { kind: 'attack'; target: string | 'nearest'; via?: Vec[]; run?: boolean }
  /** Ordered withdrawal: walking keeps the front to the enemy; running turns the back but is faster. */
  | { kind: 'withdraw'; to: Vec; run?: boolean }
  | { kind: 'formation'; formation: TFormation }
  | { kind: 'face'; deg: number };

/** When a scripted order fires (checked every step, fires once). */
export type Trigger =
  | { at: number }
  | { staminaBelow: number; of: string }
  | { moraleBelow: number; of: string }
  | { menBelow: number; of: string }
  | { routing: string }
  | { engaged: string }
  | { gone: string };

export interface ScriptedOrder {
  when: Trigger;
  /** Regiment ids that receive the order. */
  to: string[];
  order: Order;
  /** Optional label shown in the replay and the report. */
  note?: string;
  /** Orders sharing a group fire only once between them (alternative triggers for one decision). */
  group?: string;
}

export interface RegimentSpec {
  id: string;
  side: Side;
  type: UnitType;
  men: number;
  x: number;
  y: number;
  /** Facing in degrees: 0 = east (+x), 90 = south (+y), −90 = north. */
  facing: number;
  formation?: TFormation;
  /** Men in the front rank; defaults to a proportionate frontage. */
  files?: number;
  stamina?: number;
  morale?: number;
  /** The army's general rides with this regiment (aura of resolve). */
  leader?: boolean;
  /** Initial standing order (default hold). */
  order?: Order;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TerrainSpec {
  size: number;
  /**
   * Per-tile data (size × size, row-major), as the adapter copies it from a real map. Applied first;
   * the rectangles below are drawn on top.
   */
  tiles?: { levels: number[]; blocked: number[]; forest?: number[] };
  /** Raised ground: integer height levels 0–3, like the official map's levels. */
  hills?: { rect: Rect; level: number }[];
  /** A slope: levels rising linearly from `from` to `to` along x or y across the rectangle. */
  ramps?: { rect: Rect; axis: 'x' | 'y'; from: number; to: number }[];
  /** Impassable ground (mountains, cliffs, water). */
  blocked?: Rect[];
  /** Woods: walkable, but break formations and cover from arrows. */
  forest?: Rect[];
}

export interface ScenarioSpec {
  name: string;
  description: string;
  terrain: TerrainSpec;
  regiments: RegimentSpec[];
  orders?: ScriptedOrder[];
  /** Where each side's routing men run to. */
  retreat: Record<Side, Vec>;
  maxSeconds?: number;
  /**
   * The side holding the position. As in the official city battles (ADR-002), an attack that runs
   * out of time goes home: on time-out the defender wins. Without one, time-out is a draw.
   */
  defender?: Side;
  /** An army is beaten when no more than this share of its men is still steady (default 0.2). */
  breakAt?: number;
}

export type RegState = 'ready' | 'moving' | 'engaged' | 'reforming' | 'routing' | 'shattered' | 'destroyed';

export interface DamageBook {
  melee: number;
  ranged: number;
  charge: number;
  /** Part of melee + charge dealt to an enemy flank / rear. */
  flank: number;
  rear: number;
  /** Damage-weighted sum of the elevation multiplier (divide by melee + ranged for the mean). */
  elevWeighted: number;
}

export interface SideStats {
  start: number;
  alive: number;
  dead: number;
  steady: number;
  routing: number;
  shattered: number;
  routs: number;
  rallies: number;
  chargesLanded: number;
  chargesStopped: number;
  dealt: DamageBook;
  /** Mean share of the side's living men that were fighting (melee contact or shooting). */
  participation: number;
  peakFighting: number;
  moraleEnd: number;
  staminaEnd: number;
  cohesionEnd: number;
  /** Morale points lost by cause, summed over the side's regiments. */
  moraleLoss: Record<'casualties' | 'flank' | 'outnumbered' | 'routingFriends' | 'charge' | 'leader' | 'army', number>;
}

export interface BattleResult {
  scenario: string;
  variant: string;
  seed: number;
  seconds: number;
  winner: 0 | Side;
  /** How the battle ended: an army broke, or time ran out (the defender, if any, held). */
  end: 'broken' | 'time' | 'held';
  sides: Record<Side, SideStats>;
  firstContact: number;
  steps: number;
  /** Simulation cost (ms) — the only non-deterministic field, excluded from fingerprints. */
  simMs: number;
  factors: string[];
}

/** One regiment in a replay frame: compact array, see ReplayFrame. */
export type RegFrame = [id: number, x: number, y: number, facing: number, men: number, morale: number, stamina: number, cohesion: number, state: number, width: number, depth: number];

export interface Replay {
  scenario: string;
  variant: string;
  seed: number;
  size: number;
  heights: number[];
  blocked: number[];
  forest: number[];
  regiments: { id: string; side: Side; type: UnitType; formation: TFormation }[];
  frames: { t: number; regs: RegFrame[] }[];
  events: { t: number; text: string }[];
}
