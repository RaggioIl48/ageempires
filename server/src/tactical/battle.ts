// Tactical Warfare 2.0 — the battle loop of the experimental regiment-scale core.
//
// Each 0.1 s step, in a fixed order: scripted orders → movement (wheeling, slopes, narrowing to the
// ground, queueing behind friends) → contact (who touches which face of whom, and how wide) →
// charges and braced spears → melee → missiles (range, line of sight, woods) → casualties, morale,
// fatigue, cohesion → routs and rallies → end check.
//
// Determinism: the only randomness is a seeded "luck" factor per regiment, drawn once per second
// in id order. Iteration is always in regiment id order and damage is accumulated before it is
// applied, so the result depends on the scenario, its orders and the seed only.

import { CHARGE_BONUS, ELEV_RANGE_PER_LEVEL, FATIGUE_TIERS, FLANK_DAMAGE, REAR_DAMAGE, ROUTING_DAMAGE, SPEAR_BRACE_DAMAGE, type AttackDef } from '../../../shared/data.ts';
import { createRng } from '../../../shared/rng.ts';
import { damage } from '../../../shared/stats.ts';
import { BRACE, COHESION, TEMPO, TERRAIN, TURN, WITHDRAWAL } from '../../../shared/tactics.ts';
import { elevationDamage } from '../../../shared/terrain.ts';
import { FORMATIONS, allowedFormation, defaultFiles } from './formations.ts';
import {
  alive, center, createRegiment, extent, radius, faceSegment, faceToward, gap, men, menOnFace, overlaps, pointDistance, ranks, rule, steady, touchWidth,
  type Regiment,
} from './regiment.ts';
import { explain } from './report.ts';
import {
  CHARGE_RULES, COHESION_RULES, CONTACT_RULES, DEPTH, FACE_ABOUT, FATIGUE_RULES, LUCK, MORALE_RULES, MOVE_RULES, RANGED_RULES, REPLAY_EVERY, RESPONSE, ROUT_RULES, TICK, TURNING,
} from './rules.ts';
import { TacticalTerrain } from './terrain.ts';
import type { BattleResult, Face, Order, RegFrame, Replay, ScenarioSpec, ScriptedOrder, Side, SideStats, Trigger, Vec } from './types.ts';

const RAD = Math.PI / 180;
const STATE_CODE = { ready: 0, moving: 1, engaged: 2, reforming: 3, routing: 4, shattered: 5, destroyed: 6 } as const;
const GRID_CELL = 8, GRID_SLACK = 3;
const KNIFE: AttackDef = { damage: RANGED_RULES.meleeDamage, range: 0, cooldown: 1.5, type: 'melee' };

/** One pair of enemy regiments in melee contact this step. */
interface Contact {
  a: Regiment;
  b: Regiment;
  faceA: Face;
  faceB: Face;
  /** Width (tiles) along which they actually fight after face capacity (0 = queued, pinned only). */
  width: number;
}

const tier = (stamina: number) => FATIGUE_TIERS.find((t) => stamina >= t.min) ?? FATIGUE_TIERS[FATIGUE_TIERS.length - 1];
const chargeSlope = (levelsAbove: number) => Math.min(TERRAIN.chargeMax, Math.max(TERRAIN.chargeMin, 1 + levelsAbove * TERRAIN.chargePerLevel));
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

export interface BattleOptions {
  variant?: string;
  replay?: boolean;
}

export class TacticalBattle {
  readonly regs: Regiment[];
  readonly byKey = new Map<string, Regiment>();
  readonly terrain: TacticalTerrain;
  readonly spec: ScenarioSpec;
  readonly seed: number;
  readonly variant: string;
  tick = 0;
  firstContact = -1;
  contacts: Contact[] = [];
  /** Enemy regiment ids each side can see (refreshed every 5 steps). */
  readonly visible: Record<Side, Set<number>> = { 1: new Set(), 2: new Set() };
  readonly replay: Replay | null;
  /** Largest single-step damage a regiment received, and the bound it was checked against (invariant). */
  maxStepDamageRatio = 0;
  /** Share of each army lost (dead, routing or gone), refreshed every step. */
  readonly armyLoss: Record<Side, number> = { 1: 0, 2: 0 };
  private rng: () => number;
  private luck: number[] = [];
  private pending: (ScriptedOrder & { fired: boolean })[];
  private part: Record<Side, { sum: number; steps: number; peak: number }> = { 1: { sum: 0, steps: 0, peak: 0 }, 2: { sum: 0, steps: 0, peak: 0 } };
  private ended: { winner: 0 | Side; end: 'broken' | 'time' | 'held' } | null = null;
  private simMs = 0;
  private stats: Record<Side, { charges: number; stopped: number }> = { 1: { charges: 0, stopped: 0 }, 2: { charges: 0, stopped: 0 } };

  constructor(spec: ScenarioSpec, seed: number, opts: BattleOptions = {}) {
    this.spec = spec;
    this.seed = seed;
    this.variant = opts.variant ?? 'base';
    this.terrain = TacticalTerrain.fromSpec(spec.terrain);
    this.regs = spec.regiments.map((s, i) => createRegiment(s, i + 1));
    for (const r of this.regs) {
      this.byKey.set(r.key, r);
      this.issue(r, r.order);
    }
    this.rng = createRng(seed);
    this.pending = (spec.orders ?? []).map((o) => ({ ...o, fired: false }));
    this.replay = opts.replay
      ? {
          scenario: spec.name, variant: this.variant, seed, size: spec.terrain.size, ...this.terrain.snapshot(),
          regiments: this.regs.map((r) => ({ id: r.key, side: r.side, type: r.type, formation: r.formation })),
          frames: [], events: [],
        }
      : null;
    this.updateVisibility();
  }

  get time(): number {
    return Math.round(this.tick * TICK * 10) / 10;
  }

  private event(text: string): void {
    this.replay?.events.push({ t: this.time, text });
  }

  // ---------------------------------------------------------------- orders

  /** Gives a regiment an order (routing or gone regiments do not listen). */
  issue(r: Regiment, order: Order): void {
    if (!steady(r)) return;
    if (order.kind === 'formation') {
      const f = allowedFormation(r.type, order.formation);
      if (f === r.formation && !r.reformTo) return;
      const pressed = r.step.inContact;
      r.reformTo = f;
      r.reformLeft = FORMATIONS[f].reform * (r.cohesion < COHESION.disrupted ? 1.5 : 1) * (pressed ? 2 : 1);
      if (pressed) r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.reformUnderPressure);
      r.brace = 0;
      return;
    }
    r.order = order;
    r.cycling = null;
    r.path = order.kind === 'move' ? order.to.map((p) => ({ ...p })) : order.kind === 'attack' ? (order.via ?? []).map((p) => ({ ...p })) : order.kind === 'withdraw' ? [{ ...order.to }] : [];
    r.targetKey = order.kind === 'attack' && order.target !== 'nearest' ? order.target : null;
  }

  private triggered(t: Trigger): boolean {
    if ('at' in t) return this.time >= t.at;
    const r = this.byKey.get('of' in t ? t.of : 'routing' in t ? t.routing : 'engaged' in t ? t.engaged : t.gone);
    if (!r) return false;
    if ('staminaBelow' in t) return alive(r) && r.stamina < t.staminaBelow;
    if ('moraleBelow' in t) return alive(r) && r.morale < t.moraleBelow;
    if ('menBelow' in t) return alive(r) && men(r) < t.menBelow;
    if ('routing' in t) return r.state === 'routing';
    if ('engaged' in t) return r.step.inContact;
    return !steady(r);
  }

  private runOrders(): void {
    for (const p of this.pending) {
      if (p.fired || !this.triggered(p.when)) continue;
      p.fired = true;
      if (p.group) for (const q of this.pending) if (q.group === p.group) q.fired = true;
      for (const k of p.to) {
        const r = this.byKey.get(k);
        if (r) this.issue(r, p.order);
      }
      if (p.note) this.event(p.note);
    }
  }

  // ---------------------------------------------------------------- visibility

  private updateVisibility(): void {
    for (const side of [1, 2] as Side[]) {
      const seen = this.visible[side];
      seen.clear();
      const own = this.regs.filter((r) => r.side === side && alive(r) && r.state !== 'shattered');
      for (const e of this.regs) {
        if (e.side === side || !alive(e) || e.state === 'shattered') continue;
        for (const o of own) {
          if (dist(o, e) > RANGED_RULES.sight + extent(e).w / 2) continue;
          if (dist(o, e) < 2 || this.terrain.sight(o, e).clear) {
            seen.add(e.id);
            break;
          }
        }
      }
    }
  }

  /** Nearest enemy this regiment's side can see (steady ones first). */
  private nearestVisible(r: Regiment, steadyOnly = true): Regiment | null {
    let best: Regiment | null = null, bd = Infinity;
    for (const e of this.regs) {
      if (e.side === r.side || !this.visible[r.side].has(e.id) || !alive(e) || e.state === 'shattered') continue;
      if (steadyOnly && !steady(e)) continue;
      const d = dist(r, e);
      if (d < bd) [bd, best] = [d, e];
    }
    return best ?? (steadyOnly ? this.nearestVisible(r, false) : null);
  }

  private nearestEnemyDistance(r: Regiment): number {
    let bd = Infinity;
    for (const e of this.regs) if (e.side !== r.side && steady(e)) bd = Math.min(bd, dist(r, e));
    return bd;
  }

  // ---------------------------------------------------------------- movement

  private turnToward(r: Regiment, dx: number, dy: number, engaged: boolean): number {
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return 0;
    const cur = Math.atan2(r.fy, r.fx), want = Math.atan2(dy, dx);
    const delta = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
    const rate = (engaged ? TURN.engagedDegPerSec : TURN.freeDegPerSec) * TURNING.regimentScale * Math.min(1, TURNING.pivotFiles / Math.max(1, r.files));
    const max = rate * RAD * TICK;
    if (Math.abs(delta) <= max) {
      r.fx = dx / d;
      r.fy = dy / d;
      return 0;
    }
    const a = cur + Math.sign(delta) * max;
    r.fx = Math.cos(a);
    r.fy = Math.sin(a);
    return Math.abs(delta) - max;
  }

  /**
   * Pinned in melee, a regiment holds its ground: the men on a flank or rear in contact turn about
   * (FACE_ABOUT) instead of the whole block wheeling. Only a regiment touched on no face at all —
   * an enemy just out of reach — still wheels towards the strongest one.
   */
  private turnToThreat(r: Regiment): void {
    if (rule(r).allRound) return;
    const f = r.step.faces;
    if (f.front > 0 || f.left > 0 || f.right > 0 || f.rear > 0) {
      for (const k of ['left', 'right', 'rear'] as const) if (f[k] > 0) r.facedAbout[k] = Math.min(FACE_ABOUT.seconds, r.facedAbout[k] + TICK);
      return;
    }
    let best: Regiment | null = null, bn = 0;
    for (const c of this.contacts) {
      const o = c.a === r ? c.b : c.b === r ? c.a : null;
      if (!o || !steady(o)) continue;
      const n = men(o);
      if (n > bn) [bn, best] = [n, o];
    }
    if (best) this.turnToward(r, best.x - r.x, best.y - r.y, true);
  }

  /** Can the regiment stand at its current position (centre and front corners on open ground)? */
  private fits(r: Regiment): boolean {
    const { w, d } = extent(r);
    const t = this.terrain;
    const fl = { x: r.x + r.fx * (d / 2) + r.fy * (w / 2) * 0.9, y: r.y + r.fy * (d / 2) - r.fx * (w / 2) * 0.9 };
    const fr = { x: r.x + r.fx * (d / 2) - r.fy * (w / 2) * 0.9, y: r.y + r.fy * (d / 2) + r.fx * (w / 2) * 0.9 };
    return t.passable(r.x, r.y) && t.passable(fl.x, fl.y) && t.passable(fr.x, fr.y);
  }

  /**
   * Who blocks the regiment where it now stands? An enemy does when the step closes in on it (it
   * stops at contact distance; stepping back out of a fight is always possible).
   * Friends are passed through (at a cost in pace and order, see `crowded`), except a friend that is
   * fighting, or queued behind the fighting, ahead on the way to `goal`: that is the press of men a
   * narrow front creates. The leading regiment always moves on, so friends never gridlock.
   */
  private collides(r: Regiment, goal: Vec | null, from: Vec): Regiment | null {
    const mine = goal ? dist(r, goal) : 0;
    this.crowded = false;
    for (const o of this.near(r.x, r.y, radius(r) + CONTACT_RULES.reach)) {
      if (o === r || !alive(o) || o.state === 'shattered') continue;
      if (o.state === 'routing' || r.state === 'routing') continue; // routers stream through
      if (o.side !== r.side) {
        if (overlaps(r, o, -CONTACT_RULES.reach * 0.5) && Math.hypot(r.x - o.x, r.y - o.y) < Math.hypot(from.x - o.x, from.y - o.y)) return o;
        continue;
      }
      if (!overlaps(r, o, 0.05)) continue;
      const ahead = !goal || dist(o, goal) < mine || (dist(o, goal) === mine && o.id < r.id);
      // A friend pulling back lets fresh men through (passage of lines).
      const press = (o.state === 'engaged' || o.step.inContact || o.blockedFor > 0.3) && o.order.kind !== 'withdraw';
      if (press && ahead) return o;
      this.crowded = true;
    }
    return null;
  }

  // ---------------------------------------------------------------- neighbours

  /**
   * A uniform grid of regiment centres, rebuilt before movement each step, so collision and
   * free-face checks look at neighbours instead of the whole field. Regiments move less than
   * GRID_SLACK tiles within one step, which every query adds to its reach. Results are kept in
   * regiment order, so the simulation stays identical to a full scan.
   */
  private grid = new Map<number, Regiment[]>();
  private gridMax = 0;

  private buildGrid(): void {
    this.grid.clear();
    this.gridMax = 0;
    for (const r of this.regs) {
      if (!alive(r) || r.state === 'shattered') continue;
      const k = Math.floor(r.x / GRID_CELL) * 4096 + Math.floor(r.y / GRID_CELL);
      const cell = this.grid.get(k);
      if (cell) cell.push(r);
      else this.grid.set(k, [r]);
      this.gridMax = Math.max(this.gridMax, radius(r));
    }
  }

  /** Regiments whose centre may lie within `reach` of (x, y) plus the largest regiment radius, in id order. */
  private near(x: number, y: number, reach: number): Regiment[] {
    const R = reach + this.gridMax + GRID_SLACK;
    const out: Regiment[] = [];
    for (let cx = Math.floor((x - R) / GRID_CELL); cx <= Math.floor((x + R) / GRID_CELL); cx++)
      for (let cy = Math.floor((y - R) / GRID_CELL); cy <= Math.floor((y + R) / GRID_CELL); cy++) {
        const cell = this.grid.get(cx * 4096 + cy);
        if (cell) for (const o of cell) out.push(o);
      }
    return out.sort((a, b) => a.id - b.id);
  }

  /** Set by `collides`: the last step went through friends. */
  private crowded = false;

  /** Tries to step the regiment by (dx, dy); narrows its front to the ground; returns the distance moved. */
  private tryStep(r: Regiment, dx: number, dy: number, goal: Vec | null): number {
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return 0;
    const ox = r.x, oy = r.y, of = r.files, oc = r.cohesion;
    // A regiment that wheeled against a cliff no longer fits where it stands: it may step anywhere
    // its centre stays on open ground, and closes on the open middle at full pace, until it fits again.
    const stuck = r.state !== 'routing' && !this.fits(r);
    r.x += dx;
    r.y += dy;
    if (r.state !== 'routing' && !rule(r).allRound) {
      // Fit the frontage to the open ground across the line of march.
      // Measured just ahead of the front rank: the front enters the gap first.
      const s = rule(r).spacing, ahead = extent(r).d / 2 + 0.4;
      const cor = this.terrain.corridor(r.x + r.fx * ahead, r.y + r.fy * ahead, -r.fy, r.fx, r.wantFiles * s + 2);
      const room = Math.max(1, Math.floor((cor.width + 0.01) / s));
      if (room < r.files) {
        r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.squeezePerFile * (r.files - room));
        r.files = room;
      } else if (r.files < r.wantFiles && room > r.files && this.tick % Math.round(1 / (MOVE_RULES.widenPerSec * TICK)) === 0) r.files++;
      // A formation funnelling into a gap closes on its middle (sideways, up to a tile per step).
      const drift = room < r.wantFiles || stuck ? Math.max(-1, Math.min(1, cor.offset)) : Math.max(-0.05, Math.min(0.05, cor.offset));
      r.x += -r.fy * drift;
      r.y += r.fx * drift;
    }
    const open = this.fits(r) || r.state === 'routing' || (stuck && this.terrain.passable(r.x, r.y));
    const blocker = open ? this.collides(r, goal, { x: ox, y: oy }) : r;
    if (blocker !== null || (r.state === 'routing' && !this.terrain.passable(r.x, r.y))) {
      r.x = ox;
      r.y = oy;
      r.files = of;
      r.cohesion = oc;
      return 0;
    }
    return len;
  }

  /** Moves towards a goal, sidestepping a friend or an obstacle; returns the distance moved. */
  private advance(r: Regiment, goal: Vec, speed: number, keepFacing: boolean): number {
    const dx = goal.x - r.x, dy = goal.y - r.y, d = Math.hypot(dx, dy);
    if (d < 0.05) return 0;
    let ux = dx / d, uy = dy / d;
    if (!keepFacing) {
      const left = this.turnToward(r, ux, uy, false);
      if (left > 30 * RAD) return 0; // wheel first, then march
    }
    const grade = this.terrain.grade(r.x, r.y, ux, uy);
    const slope = grade > 0 ? Math.max(MOVE_RULES.uphillMin, 1 - MOVE_RULES.uphillPerGrade * grade) : Math.min(MOVE_RULES.downhillMax, 1 - MOVE_RULES.downhillPerGrade * grade);
    const step = Math.min(d, speed * slope * TICK);
    let moved = this.tryStep(r, ux * step, uy * step, goal);
    if (moved === 0) {
      for (const turn of [35, -35, 70, -70]) {
        const a = turn * RAD, sx = ux * Math.cos(a) - uy * Math.sin(a), sy = ux * Math.sin(a) + uy * Math.cos(a);
        moved = this.tryStep(r, sx * step * 0.7, sy * step * 0.7, goal);
        if (moved > 0) {
          [ux, uy] = [sx, sy];
          break;
        }
      }
    }
    if (moved > 0 && this.crowded && r.state !== 'routing') {
      // Passing through friends: both lose order, and the pace halves.
      r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.throughFriends * TICK);
      const back = moved * 0.5;
      this.tryStep(r, -ux * back, -uy * back, goal);
      moved -= back;
    }
    if (moved > 0) {
      const run = r.state === 'routing' || this.running(r);
      const climb = Math.max(0, grade);
      r.stamina = Math.max(0, r.stamina - moved * (run ? FATIGUE_RULES.runPerTile : FATIGUE_RULES.walkPerTile) * rule(r).fatigue * (1 + FATIGUE_RULES.climbPerGrade * climb));
      if (Math.abs(grade) > COHESION_RULES.steepGrade && r.state !== 'routing') r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.steepPerSec * Math.abs(grade) * TICK);
      if (this.terrain.isForest(r.x, r.y) && r.state !== 'routing') r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.forestPerSec * TICK);
      if (run && r.order.kind !== 'attack' && r.state !== 'routing' && this.nearestEnemyDistance(r) < MORALE_RULES.dangerRadius)
        r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.runNearEnemy * TICK);
      r.blockedFor = 0;
    } else r.blockedFor += TICK;
    return moved;
  }

  private running(r: Regiment): boolean {
    const o = r.order;
    return (o.kind === 'move' || o.kind === 'attack' || o.kind === 'withdraw') && o.run === true;
  }

  private speedOf(r: Regiment): number {
    return r.def.speed * rule(r).speed * tier(r.stamina).speed * (r.cohesion < 30 ? 0.85 : 1) * (this.running(r) || r.state === 'routing' ? 1 : MOVE_RULES.walk);
  }

  private target(r: Regiment): Regiment | null {
    if (r.order.kind !== 'attack') return null;
    let t = r.targetKey ? this.byKey.get(r.targetKey) ?? null : null;
    if (t && (!alive(t) || t.state === 'shattered' || (!steady(t) && r.order.target === 'nearest'))) t = null;
    if (t && !steady(t)) {
      const other = this.nearestVisible(r, true);
      if (other && steady(other)) t = other; // chase routers only when nobody else is left
    }
    if (!t) t = this.nearestVisible(r);
    r.targetKey = t?.key ?? null;
    return t;
  }

  private inRange(r: Regiment, t: Regiment): boolean {
    const up = Math.max(0, this.terrain.heightAt(r.x, r.y) - this.terrain.heightAt(t.x, t.y));
    return pointDistance(t, r.x, r.y) <= r.def.attack.range + up * ELEV_RANGE_PER_LEVEL + extent(r).d / 2;
  }

  private move(r: Regiment, wasInContact: boolean): void {
    if (!alive(r) || r.state === 'shattered') return;
    if (r.state === 'routing') {
      const home = this.spec.retreat[r.side];
      const d = dist(r, home);
      if (d < 2) {
        if (r.shattered) {
          r.state = 'shattered';
          this.event(`${r.key} shattered: left the field`);
        }
        return;
      }
      const ux = (home.x - r.x) / d, uy = (home.y - r.y) / d;
      r.fx = ux;
      r.fy = uy;
      this.advance(r, home, r.def.speed * ROUT_RULES.runSpeed * tier(r.stamina).speed, true);
      // A fleeing mob crashing through its own lines throws them into disorder.
      for (const o of this.regs)
        if (o !== r && o.side === r.side && steady(o) && overlaps(r, o, 0.05)) o.cohesion = Math.max(0, o.cohesion - COHESION_RULES.routersThrough * TICK);
      return;
    }
    if (r.reformTo) {
      r.state = 'reforming';
      r.reformLeft -= TICK;
      r.still = 0;
      if (r.reformLeft <= 0) {
        r.formation = r.reformTo;
        r.reformTo = null;
        r.wantFiles = r.files = defaultFiles(men(r), r.formation);
        r.cohesion = Math.min(r.cohesion, rule(r).cohesionMax);
        this.event(`${r.key} formed ${FORMATIONS[r.formation].label}`);
      }
      return;
    }
    const pinned = wasInContact && r.order.kind !== 'withdraw' && r.cycling === null;
    if (pinned) {
      r.state = 'engaged';
      this.turnToThreat(r);
      r.still += TICK;
      return;
    }
    let goal: Vec | null = null;
    let keepFacing = false;
    if (r.cycling) {
      goal = r.cycling;
      if (dist(r, goal) < 0.6) {
        r.cycling = null;
        r.impacted.clear();
        goal = null;
      }
    } else if (r.path.length) {
      // Reached it — or stuck close to it behind friends who got there first.
      if (dist(r, r.path[0]) < 0.5 || (r.blockedFor > 2 && dist(r, r.path[0]) < 4 && r.path.length > 1)) r.path.shift();
      goal = r.path[0] ?? null;
      if (r.order.kind === 'withdraw' && r.order.run !== true) keepFacing = true;
    }
    if (!goal && r.order.kind === 'attack') {
      const t = this.target(r);
      if (t) {
        if (r.def.attack.type === 'ranged' && this.inRange(r, t) && this.terrain.sight(r, t).clear) goal = null;
        else if (gap(r, t) > CONTACT_RULES.reach * 0.8) goal = this.approach(r, t);
        if (!goal) this.turnToward(r, t.x - r.x, t.y - r.y, false);
      }
    }
    if (!goal) {
      r.state = 'ready';
      r.still += TICK;
      r.runUp = 0;
      if (r.order.kind === 'face') this.turnToward(r, Math.cos(r.order.deg * RAD), Math.sin(r.order.deg * RAD), false);
      else if (r.order.kind !== 'attack') {
        // Holding: face an enemy that comes close outside the front arc.
        const e = this.nearestVisible(r);
        if (e && dist(r, e) < 6) {
          const d = dist(r, e), dot = ((e.x - r.x) * r.fx + (e.y - r.y) * r.fy) / d;
          if (dot < 0.5) this.turnToward(r, e.x - r.x, e.y - r.y, false);
        }
      }
      return;
    }
    r.state = 'moving';
    r.still = 0;
    let speed = this.speedOf(r);
    if (keepFacing) {
      speed *= MOVE_RULES.backstep / MOVE_RULES.walk;
      const e = this.nearestVisible(r);
      if (e) this.turnToward(r, e.x - r.x, e.y - r.y, false);
    }
    const moved = this.advance(r, goal, speed, keepFacing);
    const t = r.order.kind === 'attack' && r.targetKey ? this.byKey.get(r.targetKey) : undefined;
    const towardTarget = t && !r.cycling && (goal.x - r.x) * (t.x - r.x) + (goal.y - r.y) * (t.y - r.y) > 0;
    r.runUp = moved > 0 && this.running(r) && towardTarget ? r.runUp + moved : 0;
  }

  /**
   * Where to close with a target: the nearest stretch of one of its faces that no friend already
   * holds and that stands on open ground. Surplus regiments thus spread along the enemy front and
   * wrap its flanks on an open field, while in a pass (flanks on the cliff) they queue behind the
   * fighting. Faces turned away from the attacker are left for later: it does not walk through the
   * enemy to reach them. With nothing free, it heads for the centre and joins the press.
   */
  private approach(r: Regiment, t: Regiment): Vec {
    const te = extent(t), half = extent(r).d / 2 + 0.3;
    const toR = Math.hypot(r.x - t.x, r.y - t.y) || 1;
    let best: Vec | null = null, bestCost = Infinity;
    for (const f of ['front', 'left', 'right', 'rear'] as Face[]) {
      const seg = faceSegment(t, f);
      // Outward normal of the face.
      let nx = seg.ay, ny = -seg.ax;
      if ((seg.c.x - t.x) * nx + (seg.c.y - t.y) * ny < 0) [nx, ny] = [-nx, -ny];
      if (((r.x - t.x) * nx + (r.y - t.y) * ny) / toR < -0.2) continue;
      const along = f === 'front' || f === 'rear' ? [0, -te.w / 3, te.w / 3] : [0];
      for (const a of along) {
        const p = { x: seg.c.x + seg.ax * a + nx * half, y: seg.c.y + seg.ay * a + ny * half };
        if (!this.terrain.passable(p.x, p.y)) continue;
        let taken = false;
        for (const o of this.near(p.x, p.y, 1))
          if (o !== r && o.side === r.side && steady(o) && Math.hypot(o.x - p.x, o.y - p.y) < radius(o) + 1 && pointDistance(o, p.x, p.y) < 1) {
            taken = true;
            break;
          }
        if (taken) continue;
        const cost = Math.hypot(p.x - r.x, p.y - r.y);
        if (cost < bestCost) [best, bestCost] = [p, cost];
      }
    }
    return best ?? { x: t.x, y: t.y };
  }

  // ---------------------------------------------------------------- contact and combat

  /** A regiment pulling back through a fresh friend is screened by it: the friend takes over the fight. */
  private screened(r: Regiment): boolean {
    if (r.order.kind !== 'withdraw' || r.state === 'routing') return false;
    for (const o of this.regs) if (o !== r && o.side === r.side && steady(o) && o.order.kind !== 'withdraw' && overlaps(r, o, 0.05)) return true;
    return false;
  }

  private findContacts(): Contact[] {
    const out: Contact[] = [];
    const live = this.regs.filter((r) => alive(r) && r.state !== 'shattered' && !this.screened(r));
    const inPlay = new Set(live);
    this.buildGrid();
    for (const a of live)
      for (const b of this.near(a.x, a.y, radius(a) + CONTACT_RULES.reach)) {
        if (b.id <= a.id || !inPlay.has(b)) continue;
        if (a.side === b.side || (a.state === 'routing' && b.state === 'routing')) continue;
        const ea = extent(a), eb = extent(b);
        if (dist(a, b) > (Math.hypot(ea.w, ea.d) + Math.hypot(eb.w, eb.d)) / 2 + CONTACT_RULES.reach) continue;
        if (gap(a, b) > CONTACT_RULES.reach) continue;
        const faceA = faceToward(a, b.x, b.y), faceB = faceToward(b, a.x, a.y);
        const width = Math.max(Math.min(touchWidth(a, b, faceB), touchWidth(b, a, faceA)), Math.min(rule(a).spacing, rule(b).spacing));
        out.push({ a, b, faceA, faceB, width });
      }
    // Face capacity: a face holds only as many fighters as its open length allows (first come, id order).
    const cap = new Map<string, number>();
    const capOf = (r: Regiment, f: Face): number => {
      const k = `${r.id}.${f}`;
      let c = cap.get(k);
      if (c === undefined) {
        const s = faceSegment(r, f);
        c = Math.max(rule(r).spacing, this.terrain.usableWidth(s.c, s.ax, s.ay, s.h));
        cap.set(k, c);
      }
      return c;
    };
    for (const c of out) {
      const w = Math.min(c.width, capOf(c.a, c.faceA), capOf(c.b, c.faceB));
      c.width = w < 0.5 * Math.min(rule(c.a).spacing, rule(c.b).spacing) ? 0 : w;
      cap.set(`${c.a.id}.${c.faceA}`, capOf(c.a, c.faceA) - c.width);
      cap.set(`${c.b.id}.${c.faceB}`, capOf(c.b, c.faceB) - c.width);
    }
    return out;
  }

  private braced(r: Regiment, face: Face): boolean {
    return (
      r.def.weapon === 'spear' && rule(r).brace && r.brace >= 1 && (face === 'front' || rule(r).allRound) && r.cohesion >= BRACE.minCohesion && steady(r) && !r.reformTo
    );
  }

  private fighters(r: Regiment, face: Face, width: number): number {
    return Math.min(menOnFace(r, face), Math.max(1, Math.round(width / rule(r).spacing)));
  }

  private charge(c: Contact): void {
    for (const [x, y, fx, fy] of [[c.a, c.b, c.faceA, c.faceB], [c.b, c.a, c.faceB, c.faceA]] as const) {
      if (!steady(x) || x.impacted.has(y.id) || fx !== 'front' || rule(x).charge <= 0) continue;
      if (x.def.category !== 'cavalry' && x.formation !== 'wedge') continue;
      const momentum = Math.min(1, x.runUp / CHARGE_RULES.runUp);
      x.impacted.add(y.id);
      if (momentum < CHARGE_RULES.minMomentum) continue;
      const n = this.fighters(x, fx, Math.max(c.width, rule(x).spacing));
      if (this.braced(y, fy)) {
        x.step.hpLost += SPEAR_BRACE_DAMAGE * n * momentum;
        x.cohesion = Math.max(0, x.cohesion - CHARGE_RULES.stoppedCohesion);
        x.morale -= CHARGE_RULES.stoppedMorale;
        x.moraleLoss.charge += CHARGE_RULES.stoppedMorale;
        x.runUp = 0;
        this.stats[x.side].stopped++;
        this.event(`${y.key} braced spears stop the charge of ${x.key}`);
        continue;
      }
      const slope = chargeSlope(this.terrain.heightAt(x.x, x.y) - this.terrain.heightAt(y.x, y.y));
      const angle = rule(y).allRound ? 1 : CHARGE_RULES.angle[fy];
      const taken = fy === 'front' ? rule(y).meleeTakenFront : rule(y).meleeTakenSides;
      const hit = damage(x.def.attack, x.def.category, y.def.category, y.def.armor, x.def.bonus, x.def.weapon, y.def.weapon);
      const dmg = n * hit * CHARGE_BONUS * rule(x).charge * momentum * slope * angle * taken * this.luckOf(x);
      y.step.hpLost += dmg;
      x.dealt.charge += dmg;
      if (fy === 'left' || fy === 'right') x.dealt.flank += dmg;
      if (fy === 'rear') x.dealt.rear += dmg;
      y.cohesion = Math.max(0, y.cohesion - COHESION.chargeHit * slope * momentum * rule(x).charge);
      const shock = MORALE_RULES.chargeShock * momentum * slope * angle;
      y.morale -= shock;
      y.moraleLoss.charge += shock;
      x.runUp = 0;
      this.stats[x.side].charges++;
      this.event(`${x.key} charges ${y.key} (${fy}, momentum ${momentum.toFixed(2)}, slope ×${slope.toFixed(2)})`);
    }
  }

  private luckOf(r: Regiment): number {
    return this.luck[r.id] ?? 1;
  }

  private melee(c: Contact): void {
    for (const [x, y, fx, fy] of [[c.a, c.b, c.faceA, c.faceB], [c.b, c.a, c.faceB, c.faceA]] as const) {
      y.step.inContact = true;
      if (!steady(x)) continue;
      x.step.inContact = true;
      if (c.width <= 0) continue; // queued against a full face: pinned, not fighting
      let n = this.fighters(x, fx, c.width);
      const front = fx === 'front' || rule(x).allRound;
      const base = front ? RESPONSE.front : fx === 'rear' ? RESPONSE.rear : RESPONSE.flank;
      const turned = front ? 0 : Math.min(1, x.facedAbout[fx as 'left' | 'right' | 'rear'] / FACE_ABOUT.seconds);
      const response = front ? base : base + (Math.max(base, FACE_ABOUT.max) - base) * turned;
      if (front && x.def.weapon === 'spear' && rule(x).brace && ranks(x) > 1) n *= 1 + DEPTH.spearSecondRank;
      const support = front && !rule(x).allRound ? Math.min(DEPTH.maxSupportRanks, ranks(x) - 1) : 0;
      const atk = x.def.attack.type === 'melee' ? x.def.attack : KNIFE;
      const hit = damage(atk, x.def.category, y.def.category, y.def.armor, x.def.bonus, x.def.weapon, y.def.weapon);
      const dps = hit / atk.cooldown / TEMPO.soldierInterval;
      const faceMult = rule(y).allRound ? 1 : fy === 'rear' ? REAR_DAMAGE : fy === 'front' ? 1 : FLANK_DAMAGE;
      const taken = fy === 'front' || rule(y).allRound ? rule(y).meleeTakenFront : rule(y).meleeTakenSides;
      const cohTaken = 1 + COHESION.meleeTakenAtZero * (1 - y.cohesion / 100);
      const elev = elevationDamage(this.terrain.heightAt(x.x, x.y), this.terrain.heightAt(y.x, y.y));
      const dmg =
        n * response * dps * (1 + DEPTH.supportPerRank * support) * faceMult * taken * cohTaken * (y.state === 'routing' ? ROUTING_DAMAGE : 1) * elev *
        tier(x.stamina).attack * rule(x).attack * (x.reformTo ? 0.5 : 1) * this.luckOf(x) * TICK;
      y.step.hpLost += dmg;
      x.dealt.melee += dmg;
      x.dealt.elevWeighted += dmg * elev;
      if (fy === 'rear' && !rule(y).allRound) x.dealt.rear += dmg;
      else if (fy !== 'front' && !rule(y).allRound) x.dealt.flank += dmg;
      const fought = Math.round(n / (front && x.def.weapon === 'spear' && rule(x).brace && ranks(x) > 1 ? 1 + DEPTH.spearSecondRank : 1));
      x.step.fighters += fought;
      y.step.enemyFighters += fought;
      y.step.faces[fy] += fought;
    }
  }

  private shoot(r: Regiment, engagedBy: Record<Side, Set<number>>): void {
    if (!steady(r) || r.def.attack.type !== 'ranged' || r.step.inContact || r.reformTo || r.ammo <= 0) return;
    if (r.state === 'moving') return; // archers stop to shoot
    let t: Regiment | null = null;
    const ordered = r.order.kind === 'attack' && r.targetKey ? this.byKey.get(r.targetKey) ?? null : null;
    const ok = (e: Regiment) =>
      e.side !== r.side && alive(e) && e.state !== 'shattered' && this.visible[r.side].has(e.id) && !engagedBy[r.side].has(e.id) && this.inRange(r, e) && this.terrain.sight(r, e).clear;
    if (ordered && ok(ordered)) t = ordered;
    else {
      let bd = Infinity;
      for (const e of this.regs)
        if (ok(e)) {
          const d = dist(r, e) + (steady(e) ? 0 : 20);
          if (d < bd) [bd, t] = [d, e];
        }
    }
    if (!t) return;
    const n = men(r);
    const shots = Math.min(r.ammo, (n * TICK) / r.def.attack.cooldown);
    r.ammo -= shots;
    const face = faceToward(t, r.x, r.y);
    const hit = damage(r.def.attack, r.def.category, t.def.category, t.def.armor, r.def.bonus, r.def.weapon, t.def.weapon);
    const elev = elevationDamage(this.terrain.heightAt(r.x, r.y), this.terrain.heightAt(t.x, t.y));
    const range = r.def.attack.range + Math.max(0, this.terrain.heightAt(r.x, r.y) - this.terrain.heightAt(t.x, t.y)) * ELEV_RANGE_PER_LEVEL;
    const falloff = 1 - (1 - RANGED_RULES.longRange) * Math.min(1, pointDistance(t, r.x, r.y) / Math.max(1, range));
    const taken = face === 'front' ? rule(t).rangedTakenFront : rule(t).rangedTakenSides;
    const cover = 1 - RANGED_RULES.forestCover * this.terrain.sight(r, t).woods;
    const dmg = shots * hit * elev * falloff * taken * cover * tier(r.stamina).attack * this.luckOf(r);
    t.step.hpLost += dmg;
    r.dealt.ranged += dmg;
    r.dealt.elevWeighted += dmg * elev;
    r.step.shooting = n;
  }

  // ---------------------------------------------------------------- morale, fatigue, cohesion

  private leaderNear(r: Regiment): boolean {
    for (const o of this.regs) if (o.leader && o.side === r.side && steady(o) && dist(o, r) <= MORALE_RULES.leaderRadius) return true;
    return false;
  }

  private startRout(r: Regiment): void {
    r.state = 'routing';
    r.morale = 0;
    r.cohesion = 0;
    r.brace = 0;
    r.routFor = 0;
    r.routs++;
    r.reformTo = null;
    r.cycling = null;
    r.runUp = 0;
    r.impacted.clear();
    if (r.routs >= ROUT_RULES.shatterAfter) r.shattered = true;
    this.event(`${r.key} routs${r.shattered ? ' (second time: it will not rally)' : ''}`);
    if (r.leader) this.leaderLost(r);
  }

  private leaderLost(r: Regiment): void {
    this.event(`the general of side ${r.side} is lost`);
    for (const o of this.regs) {
      if (o === r || o.side !== r.side || !steady(o) || dist(o, r) > MORALE_RULES.leaderLostRadius) continue;
      o.morale -= MORALE_RULES.leaderLost;
      o.moraleLoss.leader += MORALE_RULES.leaderLost;
      if (o.morale <= 0) this.startRout(o);
    }
  }

  private routingFriends(r: Regiment): number {
    let n = 0;
    for (const o of this.regs) if (o !== r && o.side === r.side && o.state === 'routing' && dist(o, r) <= MORALE_RULES.witnessRadius) n++;
    return n;
  }

  private afterCombat(r: Regiment): void {
    if (r.hp <= 0 || r.state === 'destroyed' || r.state === 'shattered') return;
    const full = r.startMen * r.hpPerMan;
    const lost = Math.min(r.hp, r.step.hpLost);
    r.hp -= lost;
    if (r.hp <= 1e-6) {
      r.hp = 0;
      const was = r.state;
      r.state = 'destroyed';
      this.event(`${r.key} destroyed`);
      if (r.leader && was !== 'routing') this.leaderLost(r);
      return;
    }
    const inContact = r.step.inContact;
    const lostShare = 1 - r.hp / full;
    if (r.state === 'routing') {
      r.routFor += TICK;
      const safe = this.nearestEnemyDistance(r) > MORALE_RULES.dangerRadius;
      r.morale = Math.min(100, r.morale + (safe ? MORALE_RULES.regenRouting : MORALE_RULES.regenDanger) * TICK);
      if (!r.shattered && r.routFor >= ROUT_RULES.minSeconds && r.morale >= ROUT_RULES.rallyMorale && this.nearestEnemyDistance(r) > ROUT_RULES.rallyClear) {
        r.state = 'ready';
        r.rallies++;
        r.cohesion = ROUT_RULES.rallyCohesion;
        r.files = Math.min(r.wantFiles, defaultFiles(men(r), r.formation));
        // Attackers are sent back in (as a player would); everyone else holds where it rallied.
        const back = r.order.kind === 'attack' ? r.order : null;
        this.issue(r, back ? { kind: 'attack', target: 'nearest', via: back.via?.slice(-1) } : { kind: 'hold' });
        const e = this.nearestVisible(r);
        if (e) this.turnToward(r, e.x - r.x, e.y - r.y, false);
        this.event(`${r.key} rallies`);
      }
      return;
    }
    // Morale.
    for (const k of ['left', 'right', 'rear'] as const) if (r.step.faces[k] === 0) r.facedAbout[k] = Math.max(0, r.facedAbout[k] - FACE_ABOUT.fadePerSec * TICK);
    const flanked = r.step.faces.left + r.step.faces.right > 0, rear = r.step.faces.rear > 0;
    const support = rule(r).allRound ? 0 : Math.min(DEPTH.maxSupportRanks, ranks(r) - 1);
    const resolve =
      (r.formation === 'shield_wall' && (flanked || rear) ? 1 : rule(r).resolve) * (1 + DEPTH.resolvePerRank * support) * (this.leaderNear(r) ? MORALE_RULES.leaderResolve : 1) *
      (r.order.kind === 'withdraw' ? WITHDRAWAL.resolve : 1);
    const mult = tier(r.stamina).morale * (1 + COHESION.moraleLossAtZero * (1 - r.cohesion / 100));
    const cas = (lost / full) * MORALE_RULES.casualtyShock;
    const flank = (flanked ? MORALE_RULES.flankPerSec : 0) * TICK + (rear ? MORALE_RULES.rearPerSec : 0) * TICK;
    const ratio = r.step.enemyFighters / Math.max(1, r.step.fighters);
    const outnum = r.step.enemyFighters > 0 && ratio > 1 ? Math.min(MORALE_RULES.outnumberedCap, MORALE_RULES.outnumbered * (ratio - 1)) * TICK : 0;
    const friends = Math.min(MORALE_RULES.routingFriendCap, MORALE_RULES.routingFriend * this.routingFriends(r)) * TICK;
    const armyLoss = this.armyLoss[r.side];
    const safe = this.nearestEnemyDistance(r) > MORALE_RULES.dangerRadius;
    const army = safe ? 0 : MORALE_RULES.armyDrain * Math.max(0, armyLoss - MORALE_RULES.armyFrom) * TICK;
    const k = mult / resolve;
    r.morale -= (cas + flank + outnum + friends + army) * k;
    r.moraleLoss.casualties += cas * k;
    r.moraleLoss.flank += flank * k;
    r.moraleLoss.outnumbered += outnum * k;
    r.moraleLoss.routingFriends += friends * k;
    r.moraleLoss.army += army * k;
    const ceiling = 100 - MORALE_RULES.casualtyCeiling * lostShare - MORALE_RULES.armyCeiling * armyLoss;
    if (r.morale > ceiling) {
      // The army's state sinks in slowly, never faster than the danger drain.
      const sink = Math.min(r.morale - ceiling, MORALE_RULES.regenSafe * TICK);
      r.morale -= sink;
      r.moraleLoss.army += sink;
    }
    if (!inContact) {
      const regen = (safe ? MORALE_RULES.regenSafe : MORALE_RULES.regenDanger) + (this.leaderNear(r) ? MORALE_RULES.leaderRegen : 0);
      if (r.morale < ceiling) r.morale = Math.min(ceiling, r.morale + regen * TICK);
    }
    // Fatigue.
    const m = Math.max(1, men(r));
    if (inContact) r.stamina = Math.max(0, r.stamina - (FATIGUE_RULES.meleePerSec * Math.min(1, r.step.fighters / m) + FATIGUE_RULES.contactPerSec) * TICK);
    else if (r.state !== 'moving') {
      r.stamina = Math.min(100, r.stamina + (safe ? FATIGUE_RULES.restSafe : FATIGUE_RULES.restDanger) * TICK);
    }
    // Cohesion.
    if (inContact) {
      if (flanked) r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.flankPerSec * TICK);
      if (rear) r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.rearPerSec * TICK);
      // Footing: fighting up a steep slope, the ranks cannot keep their order.
      const up = this.terrain.grade(r.x, r.y, r.fx, r.fy);
      if (up > COHESION_RULES.steepGrade) r.cohesion = Math.max(0, r.cohesion - COHESION_RULES.footingPerSec * up * TICK);
    } else r.cohesion += (r.state === 'moving' ? COHESION_RULES.regenMoving : COHESION_RULES.regenStill) * TICK;
    const max = Math.min(rule(r).cohesionMax, this.terrain.isForest(r.x, r.y) ? COHESION_RULES.forestMax : 100);
    if (r.cohesion > max) r.cohesion = max;
    // Brace: spearmen standing still in order set their spears.
    if (r.def.weapon === 'spear' && rule(r).brace && r.still > 0 && r.state !== 'moving' && r.cohesion >= BRACE.minCohesion && !r.reformTo) r.brace = Math.min(1, r.brace + TICK / BRACE.seconds);
    else r.brace = 0;
    // Cavalry pull out of a long, even frontal melee to charge again; a blow on a flank or rear, or a
    // wavering enemy, they press home.
    if (inContact) r.meleeFor += TICK;
    else r.meleeFor = 0;
    if (r.def.category === 'cavalry' && r.order.kind === 'attack' && inContact && r.meleeFor >= CHARGE_RULES.cycleAfter && r.cohesion > 40 && !r.cycling) {
      const t = r.targetKey ? this.byKey.get(r.targetKey) : null;
      if (t && faceToward(t, r.x, r.y) === 'front' && t.morale > CHARGE_RULES.pressMorale) {
        const d = dist(r, t) || 1;
        r.cycling = { x: r.x + ((r.x - t.x) / d) * CHARGE_RULES.cycleDistance, y: r.y + ((r.y - t.y) / d) * CHARGE_RULES.cycleDistance };
        r.meleeFor = 0;
        this.event(`${r.key} pulls out to charge again`);
      }
    }
    if (r.morale <= 0) this.startRout(r);
  }

  // ---------------------------------------------------------------- the step

  step(): void {
    const t0 = performance.now();
    if (this.tick % 10 === 0) for (const r of this.regs) this.luck[r.id] = 1 + LUCK.spread * (2 * this.rng() - 1);
    if (this.tick % 5 === 0) this.updateVisibility();
    this.runOrders();
    const was = new Map(this.regs.map((r) => [r.id, r.step.inContact]));
    this.buildGrid();
    for (const r of this.regs) this.move(r, was.get(r.id) ?? false);
    for (const r of this.regs) r.step = { fighters: 0, shooting: 0, enemyFighters: 0, faces: { front: 0, left: 0, right: 0, rear: 0 }, inContact: false, hpLost: 0 };
    this.contacts = this.findContacts();
    if (this.contacts.length && this.firstContact < 0) this.firstContact = this.time;
    const touching = new Map<number, Set<number>>();
    for (const c of this.contacts) {
      (touching.get(c.a.id) ?? touching.set(c.a.id, new Set()).get(c.a.id)!).add(c.b.id);
      (touching.get(c.b.id) ?? touching.set(c.b.id, new Set()).get(c.b.id)!).add(c.a.id);
    }
    for (const r of this.regs) for (const id of [...r.impacted]) if (!touching.get(r.id)?.has(id)) r.impacted.delete(id);
    for (const c of this.contacts) this.charge(c);
    for (const c of this.contacts) this.melee(c);
    const engagedBy: Record<Side, Set<number>> = { 1: new Set(), 2: new Set() };
    for (const c of this.contacts) {
      engagedBy[c.a.side].add(c.b.id);
      engagedBy[c.b.side].add(c.a.id);
    }
    for (const r of this.regs) this.shoot(r, engagedBy);
    for (const s of [1, 2] as Side[]) this.armyLoss[s] = 1 - this.steadyMen(s) / Math.max(1, this.startMen(s));
    for (const r of this.regs) {
      if (r.step.hpLost > 0) this.checkDamageBound(r);
      this.afterCombat(r);
    }
    this.measure();
    this.tick++;
    if (this.replay && this.tick % REPLAY_EVERY === 0) this.frame();
    this.simMs += performance.now() - t0;
    this.checkEnd();
  }

  /**
   * Invariant: no regiment can lose more in one step than every enemy man fighting it could deal at
   * the most favourable multipliers (charge included). Records the worst ratio seen.
   */
  private checkDamageBound(r: Regiment): void {
    let bound = 0;
    for (const c of this.contacts) {
      const o = c.a === r ? c.b : c.b === r ? c.a : null;
      if (!o) continue;
      const atk = o.def.attack.type === 'melee' ? o.def.attack : KNIFE;
      const hit = damage(atk, o.def.category, r.def.category, r.def.armor, o.def.bonus, o.def.weapon, r.def.weapon);
      const perStep = (menOnFace(o, 'front') * 1.5 * hit / atk.cooldown / TEMPO.soldierInterval) * 1.24 * REAR_DAMAGE * 1.3 * 1.3 * ROUTING_DAMAGE * 1.45 * (1 + LUCK.spread) * TICK;
      const charge = menOnFace(o, 'front') * hit * CHARGE_BONUS * 1.3 * 1.3 * 1.5 * 1.3 * (1 + LUCK.spread);
      bound += perStep + charge + (o.def.category === 'cavalry' ? 0 : SPEAR_BRACE_DAMAGE * menOnFace(r, 'front'));
      if (r.def.category === 'cavalry') bound += SPEAR_BRACE_DAMAGE * menOnFace(r, 'front');
    }
    for (const o of this.regs)
      if (o.side !== r.side && o.def.attack.type === 'ranged' && alive(o)) {
        const hit = damage(o.def.attack, o.def.category, r.def.category, r.def.armor, o.def.bonus, o.def.weapon, r.def.weapon);
        bound += ((men(o) * TICK) / o.def.attack.cooldown) * hit * 1.45 * 1.3 * (1 + LUCK.spread);
      }
    const ratio = bound > 0 ? r.step.hpLost / bound : Infinity;
    if (ratio > this.maxStepDamageRatio) this.maxStepDamageRatio = ratio;
  }

  private measure(): void {
    if (this.firstContact < 0 || this.ended) return;
    for (const side of [1, 2] as Side[]) {
      let fighting = 0, living = 0;
      for (const r of this.regs)
        if (r.side === side && alive(r) && r.state !== 'shattered') {
          living += men(r);
          fighting += Math.min(men(r), r.step.fighters + r.step.shooting);
        }
      const p = this.part[side];
      if (living > 0) {
        p.sum += fighting / living;
        p.steps++;
      }
      p.peak = Math.max(p.peak, fighting);
    }
  }

  private frame(): void {
    const regs: RegFrame[] = [];
    for (const r of this.regs) {
      const e = extent(r);
      regs.push([
        r.id, Math.round(r.x * 100) / 100, Math.round(r.y * 100) / 100, Math.round((Math.atan2(r.fy, r.fx) / RAD) * 10) / 10, men(r), Math.round(r.morale), Math.round(r.stamina),
        Math.round(r.cohesion), STATE_CODE[r.state], Math.round(e.w * 100) / 100, Math.round(e.d * 100) / 100,
      ]);
    }
    this.replay!.frames.push({ t: this.time, regs });
  }

  steadyMen(side: Side): number {
    let n = 0;
    for (const r of this.regs) if (r.side === side && steady(r)) n += men(r);
    return n;
  }

  startMen(side: Side): number {
    return this.regs.filter((r) => r.side === side).reduce((s, r) => s + r.startMen, 0);
  }

  private checkEnd(): void {
    if (this.ended) return;
    const breakAt = this.spec.breakAt ?? 0.2;
    const out = (s: Side) => this.steadyMen(s) <= Math.floor(this.startMen(s) * breakAt);
    const o1 = out(1), o2 = out(2);
    if (o1 || o2) this.ended = { winner: o1 && o2 ? 0 : o1 ? 2 : 1, end: 'broken' };
    else if (this.time >= (this.spec.maxSeconds ?? 300))
      this.ended = this.spec.defender ? { winner: this.spec.defender, end: 'held' } : { winner: 0, end: 'time' };
    if (this.ended)
      this.event(this.ended.end === 'time' ? 'time is up' : this.ended.end === 'held' ? `time is up: side ${this.ended.winner} held its position` : `side ${this.ended.winner || 'none'} holds the field`);
  }

  get done(): boolean {
    return this.ended !== null;
  }

  run(): BattleResult {
    while (!this.ended) this.step();
    if (this.replay) this.frame();
    return this.result();
  }

  result(): BattleResult {
    const side = (s: Side): SideStats => {
      const mine = this.regs.filter((r) => r.side === s);
      const start = mine.reduce((a, r) => a + r.startMen, 0);
      const aliveMen = mine.reduce((a, r) => a + men(r), 0);
      const dealt = { melee: 0, ranged: 0, charge: 0, flank: 0, rear: 0, elevWeighted: 0 };
      const loss = { casualties: 0, flank: 0, outnumbered: 0, routingFriends: 0, charge: 0, leader: 0, army: 0 };
      for (const r of mine) {
        for (const k of Object.keys(dealt) as (keyof typeof dealt)[]) dealt[k] += r.dealt[k];
        for (const k of Object.keys(loss) as (keyof typeof loss)[]) loss[k] += r.moraleLoss[k];
      }
      const living = mine.filter((r) => alive(r) && r.state !== 'shattered');
      const avg = (f: (r: Regiment) => number) => (living.length ? living.reduce((a, r) => a + f(r) * men(r), 0) / Math.max(1, living.reduce((a, r) => a + men(r), 0)) : 0);
      const round = (x: number) => Math.round(x * 10) / 10;
      for (const k of Object.keys(dealt) as (keyof typeof dealt)[]) dealt[k] = round(dealt[k]);
      for (const k of Object.keys(loss) as (keyof typeof loss)[]) loss[k] = round(loss[k]);
      return {
        start,
        alive: aliveMen,
        dead: start - aliveMen,
        steady: this.steadyMen(s),
        routing: mine.filter((r) => r.state === 'routing').reduce((a, r) => a + men(r), 0),
        shattered: mine.filter((r) => r.shattered).length,
        routs: mine.reduce((a, r) => a + r.routs, 0),
        rallies: mine.reduce((a, r) => a + r.rallies, 0),
        chargesLanded: this.stats[s].charges,
        chargesStopped: this.stats[s].stopped,
        dealt,
        participation: Math.round((this.part[s].steps ? this.part[s].sum / this.part[s].steps : 0) * 1000) / 1000,
        peakFighting: this.part[s].peak,
        moraleEnd: Math.round(avg((r) => (steady(r) ? r.morale : 0))),
        staminaEnd: Math.round(avg((r) => r.stamina)),
        cohesionEnd: Math.round(avg((r) => r.cohesion)),
        moraleLoss: loss,
      };
    };
    const res: BattleResult = {
      scenario: this.spec.name,
      variant: this.variant,
      seed: this.seed,
      seconds: this.time,
      winner: this.ended?.winner ?? 0,
      end: this.ended?.end ?? 'time',
      sides: { 1: side(1), 2: side(2) },
      firstContact: this.firstContact,
      steps: this.tick,
      simMs: Math.round(this.simMs * 10) / 10,
      factors: [],
    };
    res.factors = explain(res);
    return res;
  }
}

/** Runs a scenario to the end. */
export function runBattle(spec: ScenarioSpec, seed: number, opts: BattleOptions = {}): BattleResult {
  return new TacticalBattle(spec, seed, opts).run();
}

export { center };
