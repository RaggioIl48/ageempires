// Tactical Warfare 2.0 — a regiment: the logical entity of the core.
//
// A regiment is a rectangle of men: `files` wide, `ranks` deep, `spacing` apart, facing (fx, fy).
// Its strength is a pool of hit points (men = ⌈hp / hp per man⌉), so wounds and casualties both
// count. There is no per-soldier physics: frontage, faces and contact are computed on the rectangle.

import { UNIT_DEFS, type UnitDef } from '../../../shared/data.ts';
import { allowedFormation, defaultFiles, FORMATIONS, type FormationRule } from './formations.ts';
import { RANGED_RULES } from './rules.ts';
import type { DamageBook, Face, Order, RegimentSpec, RegState, Side, SideStats, TFormation, Vec } from './types.ts';

export interface Regiment {
  key: string;
  id: number;
  side: Side;
  type: RegimentSpec['type'];
  def: UnitDef;
  hpPerMan: number;
  startMen: number;
  hp: number;
  x: number;
  y: number;
  fx: number;
  fy: number;
  formation: TFormation;
  /** Formation being formed and seconds left (null = none). */
  reformTo: TFormation | null;
  reformLeft: number;
  /** Frontage the regiment wants, and the one the ground allows right now. */
  wantFiles: number;
  files: number;
  morale: number;
  stamina: number;
  cohesion: number;
  state: RegState;
  order: Order;
  /** Remaining waypoints of the current order. */
  path: Vec[];
  targetKey: string | null;
  leader: boolean;
  /** Seconds standing still (spear brace) and brace level 0..1. */
  still: number;
  brace: number;
  /** Tiles run in a straight charge towards an enemy (momentum). */
  runUp: number;
  /** Enemies this regiment has already charged in the current contact. */
  impacted: Set<number>;
  /** Seconds in melee (cavalry cycling) and whether it is pulling out to charge again. */
  meleeFor: number;
  cycling: Vec | null;
  routFor: number;
  routs: number;
  rallies: number;
  shattered: boolean;
  /** Arrows left for the whole regiment. */
  ammo: number;
  /** Seconds blocked by a friend (queueing). */
  blockedFor: number;
  /** Seconds the men on each non-front face have had to turn about (see FACE_ABOUT). */
  facedAbout: Record<'left' | 'right' | 'rear', number>;
  /** Scratch of the current step (reset each step). */
  step: {
    fighters: number;
    shooting: number;
    enemyFighters: number;
    faces: Record<Face, number>;
    inContact: boolean;
    hpLost: number;
  };
  /** Book-keeping for the report. */
  dealt: DamageBook;
  moraleLoss: SideStats['moraleLoss'];
}

export const emptyBook = (): DamageBook => ({ melee: 0, ranged: 0, charge: 0, flank: 0, rear: 0, elevWeighted: 0 });
export const emptyMoraleLoss = (): SideStats['moraleLoss'] => ({ casualties: 0, flank: 0, outnumbered: 0, routingFriends: 0, charge: 0, leader: 0, army: 0 });

const RAD = Math.PI / 180;

export function createRegiment(spec: RegimentSpec, id: number): Regiment {
  const def = UNIT_DEFS[spec.type];
  const formation = allowedFormation(spec.type, spec.formation ?? 'line');
  const files = Math.max(1, Math.min(spec.men, spec.files ?? defaultFiles(spec.men, formation)));
  return {
    key: spec.id,
    id,
    side: spec.side,
    type: spec.type,
    def,
    hpPerMan: def.hp,
    startMen: spec.men,
    hp: def.hp * spec.men,
    x: spec.x,
    y: spec.y,
    fx: Math.cos(spec.facing * RAD),
    fy: Math.sin(spec.facing * RAD),
    formation,
    reformTo: null,
    reformLeft: 0,
    wantFiles: files,
    files,
    morale: spec.morale ?? 100,
    stamina: spec.stamina ?? 100,
    cohesion: Math.min(100, FORMATIONS[formation].cohesionMax),
    state: 'ready',
    order: spec.order ?? { kind: 'hold' },
    path: [],
    targetKey: null,
    leader: spec.leader ?? false,
    still: 0,
    brace: 0,
    runUp: 0,
    impacted: new Set(),
    meleeFor: 0,
    cycling: null,
    routFor: 0,
    routs: 0,
    rallies: 0,
    shattered: false,
    ammo: def.attack.type === 'ranged' ? RANGED_RULES.ammo * spec.men : 0,
    blockedFor: 0,
    facedAbout: { left: 0, right: 0, rear: 0 },
    step: { fighters: 0, shooting: 0, enemyFighters: 0, faces: { front: 0, left: 0, right: 0, rear: 0 }, inContact: false, hpLost: 0 },
    dealt: emptyBook(),
    moraleLoss: emptyMoraleLoss(),
  };
}

export const rule = (r: Regiment): FormationRule => FORMATIONS[r.formation];
export const men = (r: Regiment): number => (r.hp <= 0 ? 0 : Math.ceil(r.hp / r.hpPerMan - 1e-9));
export const alive = (r: Regiment): boolean => r.hp > 0 && r.state !== 'destroyed';
/** On the field and fighting: not routing, not gone. */
export const steady = (r: Regiment): boolean => alive(r) && r.state !== 'routing' && r.state !== 'shattered';
export const ranks = (r: Regiment): number => Math.max(1, Math.ceil(men(r) / Math.max(1, r.files)));

/** Width (along the front) and depth of the rectangle. A square is as deep as it is wide. */
export function extent(r: Regiment): { w: number; d: number } {
  const s = rule(r).spacing;
  if (rule(r).allRound) {
    const side = Math.max(2, Math.ceil(men(r) / 4)) * s;
    return { w: side, d: side };
  }
  return { w: Math.max(1, r.files) * s, d: ranks(r) * s };
}

/** Radius of the circle around the rectangle (broad phase of the geometric tests). */
export function radius(r: Regiment): number {
  const { w, d } = extent(r);
  return Math.hypot(w, d) / 2;
}

/** A point in the regiment's own frame: f forward, r to its right. */
export function local(r: Regiment, x: number, y: number): { f: number; r: number } {
  const dx = x - r.x, dy = y - r.y;
  return { f: dx * r.fx + dy * r.fy, r: dx * -r.fy + dy * r.fx };
}

export function toWorld(r: Regiment, f: number, s: number): Vec {
  return { x: r.x + r.fx * f - r.fy * s, y: r.y + r.fy * f + r.fx * s };
}

/** Distance from a point to the regiment's rectangle (0 inside). */
export function pointDistance(r: Regiment, x: number, y: number): number {
  const { w, d } = extent(r);
  const p = local(r, x, y);
  const ef = Math.max(0, Math.abs(p.f) - d / 2), er = Math.max(0, Math.abs(p.r) - w / 2);
  return Math.hypot(ef, er);
}

export function corners(r: Regiment): Vec[] {
  const { w, d } = extent(r);
  return [toWorld(r, d / 2, -w / 2), toWorld(r, d / 2, w / 2), toWorld(r, -d / 2, w / 2), toWorld(r, -d / 2, -w / 2)];
}

/** Corners and face middles: enough samples to measure the gap between two rectangles. */
function outline(r: Regiment): Vec[] {
  const c = corners(r);
  return [...c, ...c.map((p, i) => ({ x: (p.x + c[(i + 1) % 4].x) / 2, y: (p.y + c[(i + 1) % 4].y) / 2 }))];
}

/** Do two rectangles overlap (separating axis test), shrunk by `margin`? */
export function overlaps(a: Regiment, b: Regiment, margin = 0): boolean {
  // Broad phase: circles apart means rectangles apart.
  // A negative margin widens the test, so the circles get that much slack.
  if (Math.hypot(a.x - b.x, a.y - b.y) > radius(a) + radius(b) + Math.max(0, -margin)) return false;
  for (const r of [a, b])
    for (const [ax, ay] of [[r.fx, r.fy], [-r.fy, r.fx]] as const) {
      const pa = project(a, ax, ay), pb = project(b, ax, ay);
      if (pa[1] - margin <= pb[0] || pb[1] - margin <= pa[0]) return false;
    }
  return true;
}

function project(r: Regiment, ax: number, ay: number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const p of corners(r)) {
    const v = p.x * ax + p.y * ay;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** Gap between two rectangles (0 when they touch or overlap). */
export function gap(a: Regiment, b: Regiment): number {
  if (overlaps(a, b)) return 0;
  let best = Infinity;
  for (const p of outline(a)) best = Math.min(best, pointDistance(b, p.x, p.y));
  for (const p of outline(b)) best = Math.min(best, pointDistance(a, p.x, p.y));
  return best;
}

/** Which face of `r` a point faces. On a square every face counts as front. */
export function faceToward(r: Regiment, x: number, y: number): Face {
  if (rule(r).allRound) return 'front';
  const { w, d } = extent(r);
  const p = local(r, x, y);
  const ef = Math.abs(p.f) - d / 2, er = Math.abs(p.r) - w / 2;
  if (ef >= er) return p.f >= 0 ? 'front' : 'rear';
  return p.r >= 0 ? 'right' : 'left';
}

/** The face as a segment: middle point, unit axis along it, half-length. */
export function faceSegment(r: Regiment, face: Face): { c: Vec; ax: number; ay: number; h: number } {
  const { w, d } = extent(r);
  const rx = -r.fy, ry = r.fx;
  if (face === 'front') return { c: toWorld(r, d / 2, 0), ax: rx, ay: ry, h: w / 2 };
  if (face === 'rear') return { c: toWorld(r, -d / 2, 0), ax: rx, ay: ry, h: w / 2 };
  return { c: toWorld(r, 0, face === 'right' ? w / 2 : -w / 2), ax: r.fx, ay: r.fy, h: d / 2 };
}

/**
 * Width along which `a` touches face `face` of `b`: the overlap of `a`'s projection on that face's
 * axis with the face itself.
 */
export function touchWidth(a: Regiment, b: Regiment, face: Face): number {
  const seg = faceSegment(b, face);
  const c0 = seg.c.x * seg.ax + seg.c.y * seg.ay;
  const [lo, hi] = project(a, seg.ax, seg.ay);
  return Math.max(0, Math.min(hi, c0 + seg.h) - Math.max(lo, c0 - seg.h));
}

/** Men that can stand along a face (front/rear: a rank; flanks: a file of ranks). */
export function menOnFace(r: Regiment, face: Face): number {
  if (rule(r).allRound) return Math.max(1, Math.ceil(men(r) / 4));
  return face === 'front' || face === 'rear' ? Math.min(men(r), r.files) : ranks(r);
}

export const center = (r: Regiment): Vec => ({ x: r.x, y: r.y });
export const frontPoint = (r: Regiment): Vec => toWorld(r, extent(r).d / 2, 0);
