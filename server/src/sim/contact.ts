// Battle Engine 2.0 — combat width (contact slots).
//
// Around each soldier there are four contact sectors relative to where it faces: front (0), left
// flank (1), right flank (2) and rear (3). Each sector holds one melee enemy, and a flank or rear
// sector is closed when a comrade stands there shoulder to shoulder or the ground that way cannot be
// stood on. A melee attacker must
// hold a slot on its victim to strike it; without one it deals no melee damage and must find
// another enemy with a free slot, or wait. An attacker holds at most one slot and keeps it (in the
// same sector) while it stays in melee reach of the same victim, so the front line does not flicker
// between attackers when bodies jostle or the victim turns.
//
// The slots of a match persist between steps (one ContactSlots per World). Cost: O(holders) to
// prune per step plus O(1) per claim — no all-against-all scans.

import { CONTACT } from '../../../shared/tactics.ts';
import type { Unit, World } from './world.ts';

export type Sector = 0 | 1 | 2 | 3;

const FRONT_COS = Math.cos((CONTACT.frontHalfAngle * Math.PI) / 180);

/** Unit vector from a soldier towards the middle of one of its flank or rear sectors. */
export function sectorDirection(v: { fx: number; fy: number }, sector: Sector): [number, number] {
  if (sector === 3) return [-v.fx, -v.fy];
  if (sector === 2) return [-v.fy, v.fx];
  if (sector === 1) return [v.fy, -v.fx];
  return [v.fx, v.fy];
}

/** Sector of a victim (facing fx, fy) that an attacker standing at (ax, ay) occupies. */
export function contactSector(v: { x: number; y: number; fx: number; fy: number }, ax: number, ay: number): Sector {
  const dx = ax - v.x, dy = ay - v.y, d = Math.hypot(dx, dy);
  if (d < 1e-6) return 0;
  const dot = (dx * v.fx + dy * v.fy) / d;
  if (dot >= FRONT_COS) return 0;
  if (dot <= -FRONT_COS) return 3;
  // Cross product sign: which side of the facing line the attacker stands on.
  return v.fx * dy - v.fy * dx > 0 ? 2 : 1;
}

export class ContactSlots {
  /** Is that sector of the victim closed by its own side? Set each step by the combat code. */
  cover: (victim: Unit, sector: Sector) => boolean = () => false;
  /** victim id → holder id per sector (0 = free). */
  private bySector = new Map<number, [number, number, number, number]>();
  /** attacker id → [victim id, sector]. */
  private byAttacker = new Map<number, [number, Sector]>();

  /**
   * Drops the slots of attackers that are no longer fighting that victim in melee reach (dead,
   * routing, knocked down, out of reach, or now attacking something else). Once per step.
   */
  prune(world: World, reach: number, fighting: (u: Unit) => boolean): void {
    for (const [aid, [vid]] of this.byAttacker) {
      const a = world.units.get(aid), v = world.units.get(vid);
      if (a && v && a.hp > 0 && v.hp > 0 && fighting(a) && (a.x - v.x) ** 2 + (a.y - v.y) ** 2 <= reach * reach) continue;
      this.releaseId(aid);
    }
  }

  /** Does `attacker` hold (or can it take) a slot on `victim`? Takes it when free, releasing any other. */
  claim(attacker: Unit, victim: Unit): boolean {
    const held = this.byAttacker.get(attacker.id);
    if (held && held[0] === victim.id) return true;
    const s = contactSector(victim, attacker.x, attacker.y);
    let h = this.bySector.get(victim.id);
    if (!h) this.bySector.set(victim.id, (h = [0, 0, 0, 0]));
    if (h[s] !== 0 || this.cover(victim, s)) return false;
    this.releaseId(attacker.id);
    h[s] = attacker.id;
    this.byAttacker.set(attacker.id, [victim.id, s]);
    return true;
  }

  /** Is there room on `victim` for this attacker where it stands (or does it already hold a slot)? */
  free(victim: Unit, attacker: Unit): boolean {
    const held = this.byAttacker.get(attacker.id);
    if (held && held[0] === victim.id) return true;
    const s = contactSector(victim, attacker.x, attacker.y);
    return (this.bySector.get(victim.id)?.[s] ?? 0) === 0 && !this.cover(victim, s);
  }

  /** Melee attackers holding a slot on `victim`. */
  count(victimId: number): number {
    const h = this.bySector.get(victimId);
    return h ? h.filter((x) => x !== 0).length : 0;
  }

  /** Victim on which this attacker holds a slot (0 = none). */
  victimOf(attackerId: number): number {
    return this.byAttacker.get(attackerId)?.[0] ?? 0;
  }

  private releaseId(attackerId: number): void {
    const held = this.byAttacker.get(attackerId);
    if (!held) return;
    const h = this.bySector.get(held[0]);
    if (h) {
      h[held[1]] = 0;
      if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0) this.bySector.delete(held[0]);
    }
    this.byAttacker.delete(attackerId);
  }
}

const slotsByWorld = new WeakMap<World, ContactSlots>();

/** The contact slots of a match (created on first use). */
export function contactSlots(world: World): ContactSlots {
  let s = slotsByWorld.get(world);
  if (!s) slotsByWorld.set(world, (s = new ContactSlots()));
  return s;
}
