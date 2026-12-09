// Tactical Warfare 2.0 — formations: what each one trades, and how long it takes to form.
//
// The first three mirror shared/tactics.ts FORMATION_EFFECTS (line, column, loose); the shield
// wall mirrors the official SHIELD_WALL_* constants. Four new ones (spear wall, square, wedge,
// compact) are only available in the tactical core. Nothing is free: every advantage has a cost in
// speed, frontage, exposure to arrows or reorganisation time.

import { UNIT_DEFS, SHIELD_WALL_RANGED, SHIELD_WALL_SPEED, type UnitType } from '../../../shared/data.ts';
import { FORMATION_EFFECTS } from '../../../shared/tactics.ts';
import type { TFormation } from './types.ts';

export interface FormationRule {
  label: string;
  /** Distance between men (tiles). */
  spacing: number;
  /** Frontage relative to the default; `fixedFiles` overrides it. */
  filesFactor: number;
  fixedFiles?: number;
  speed: number;
  /** Damage taken in melee on the front face / on the other faces. */
  meleeTakenFront: number;
  meleeTakenSides: number;
  /** Damage taken from missiles arriving through the front / the other faces. */
  rangedTakenFront: number;
  rangedTakenSides: number;
  /** Damage dealt in melee. */
  attack: number;
  /** Charge impact (0 = cannot charge in it). */
  charge: number;
  /** Spearmen in it can brace against cavalry; with allRound on every face. */
  brace: boolean;
  /** No flank or rear: every face is a front (square). */
  allRound: boolean;
  /** Seconds to form it from another formation (× 1.5 if disrupted, × 2 with an enemy in contact). */
  reform: number;
  cohesionMax: number;
  fatigue: number;
  /** Morale losses are divided by this (towards the front only for the shield wall). */
  resolve: number;
  /** Only these unit kinds can adopt it (undefined = everyone that fights in formation). */
  onlyFor?: (type: UnitType) => boolean;
  /** One line for the report: what it is good for and what it costs. */
  trade: string;
}

const isSpear = (t: UnitType) => UNIT_DEFS[t].weapon === 'spear';
const isFoot = (t: UnitType) => UNIT_DEFS[t].category === 'infantry';
const L = FORMATION_EFFECTS;

export const FORMATIONS: Record<TFormation, FormationRule> = {
  line: {
    label: 'Line', spacing: 0.9, filesFactor: 1, speed: 1,
    meleeTakenFront: L.line.meleeTaken, meleeTakenSides: L.line.meleeTaken, rangedTakenFront: L.line.rangedTaken, rangedTakenSides: L.line.rangedTaken,
    attack: 1, charge: 1, brace: true, allRound: false, reform: 3, cohesionMax: L.line.cohesionMax, fatigue: L.line.fatigue, resolve: 1,
    trade: 'Reference: full frontage, open flanks.',
  },
  column: {
    label: 'Column', spacing: 0.9, filesFactor: 1, fixedFiles: 3, speed: 1.1,
    meleeTakenFront: L.column.meleeTaken, meleeTakenSides: L.column.meleeTaken, rangedTakenFront: L.column.rangedTaken, rangedTakenSides: L.column.rangedTaken,
    attack: 0.9, charge: 0.8, brace: false, allRound: false, reform: 3, cohesionMax: L.column.cohesionMax, fatigue: L.column.fatigue, resolve: 1,
    trade: 'Fast, tidy in narrow ground; a deep target with a 3-man front.',
  },
  loose: {
    label: 'Loose', spacing: 1.5, filesFactor: 1, speed: 1,
    meleeTakenFront: L.loose.meleeTaken, meleeTakenSides: L.loose.meleeTaken, rangedTakenFront: L.loose.rangedTaken, rangedTakenSides: L.loose.rangedTaken,
    attack: 0.9, charge: 0.9, brace: false, allRound: false, reform: 3, cohesionMax: L.loose.cohesionMax, fatigue: L.loose.fatigue, resolve: 0.9,
    trade: 'Arrows miss more; cannot hold a determined attack.',
  },
  shield_wall: {
    label: 'Shield wall', spacing: 0.8, filesFactor: 1, speed: SHIELD_WALL_SPEED,
    meleeTakenFront: 0.8, meleeTakenSides: 1, rangedTakenFront: SHIELD_WALL_RANGED, rangedTakenSides: 1,
    attack: 0.85, charge: 0, brace: false, allRound: false, reform: 4, cohesionMax: 100, fatigue: 1.2, resolve: 1.5,
    onlyFor: isFoot,
    trade: 'Front shrugs off arrows and blows; slow, and only the front is covered.',
  },
  spear_wall: {
    label: 'Spear wall', spacing: 0.75, filesFactor: 1.1, speed: 0.4,
    meleeTakenFront: 0.9, meleeTakenSides: 1.25, rangedTakenFront: 1, rangedTakenSides: 1,
    attack: 1, charge: 0, brace: true, allRound: false, reform: 5, cohesionMax: 100, fatigue: 1.2, resolve: 1.3,
    onlyFor: isSpear,
    trade: 'Two ranks of points: stops charges and holds a front; rigid and weak on its flanks.',
  },
  square: {
    label: 'Square', spacing: 0.9, filesFactor: 1, speed: 0.3,
    meleeTakenFront: 1, meleeTakenSides: 1, rangedTakenFront: 1.3, rangedTakenSides: 1.3,
    attack: 0.8, charge: 0, brace: true, allRound: true, reform: 8, cohesionMax: 100, fatigue: 1.2, resolve: 1.3,
    onlyFor: isFoot,
    trade: 'No flank or rear (spears brace on every side); a quarter of the men per face, an arrow magnet, crawls.',
  },
  wedge: {
    label: 'Wedge', spacing: 0.9, filesFactor: 0.5, speed: 1.05,
    meleeTakenFront: 1.1, meleeTakenSides: 1.25, rangedTakenFront: 1.1, rangedTakenSides: 1.1,
    attack: 1, charge: 1.3, brace: false, allRound: false, reform: 5, cohesionMax: 100, fatigue: 1, resolve: 1,
    trade: 'A narrow point that hits harder and breaks order; its sides are exposed.',
  },
  compact: {
    label: 'Compact', spacing: 0.7, filesFactor: 0.7, speed: 0.6,
    meleeTakenFront: 0.85, meleeTakenSides: 0.95, rangedTakenFront: 0.5, rangedTakenSides: 0.7,
    attack: 0.75, charge: 0, brace: false, allRound: false, reform: 5, cohesionMax: 100, fatigue: 1.1, resolve: 1.3,
    onlyFor: isFoot,
    trade: 'Tight block that survives arrows and pressure; fights and moves poorly.',
  },
};

/** The formation a unit type can really adopt (falls back to line). */
export function allowedFormation(type: UnitType, f: TFormation): TFormation {
  const r = FORMATIONS[f];
  if (r.onlyFor && !r.onlyFor(type)) return 'line';
  if (UNIT_DEFS[type].category === 'cavalry' && (f === 'square' || f === 'spear_wall' || f === 'shield_wall' || f === 'compact')) return 'line';
  return f;
}

/** Default frontage: a proportionate line, as shared/formation.ts chooses it, scaled by the formation. */
export function defaultFiles(men: number, f: TFormation): number {
  const r = FORMATIONS[f];
  if (r.fixedFiles) return Math.min(men, r.fixedFiles);
  if (r.allRound) return Math.max(1, Math.ceil(men / 4));
  return Math.max(1, Math.min(men, Math.round(Math.max(3, Math.ceil(Math.sqrt(men * 2.5))) * r.filesFactor)));
}
