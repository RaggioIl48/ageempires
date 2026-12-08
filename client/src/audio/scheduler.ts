// Decides which one-shot sounds get a slot. Pure bookkeeping: no audio objects.

import type { OneShotCategory } from './types.ts';

export interface SlotRequest {
  /** Identifies the sound for gap and instance limits, e.g. "clash". */
  key: string;
  category: OneShotCategory;
  priority: number;
  minGapMs?: number;
  maxInstances?: number;
}

export interface SlotLimits {
  total: number;
  category: Record<OneShotCategory, number>;
}

/** One unit voice at a time; effects share the rest. */
export const DEFAULT_LIMITS: SlotLimits = { total: 15, category: { sfx: 14, voice: 1 } };

interface Slot {
  id: number;
  key: string;
  category: OneShotCategory;
  priority: number;
}

export interface Admission {
  id: number;
  /** Voices the caller must stop now. */
  evicted: number[];
}

export class VoiceScheduler {
  private slots: Slot[] = []; // oldest first
  private lastStart = new Map<string, number>();
  private nextId = 1;
  private limits: SlotLimits;

  constructor(limits: SlotLimits = DEFAULT_LIMITS) {
    this.limits = limits;
  }

  get active(): number {
    return this.slots.length;
  }

  admit(req: SlotRequest, nowMs: number): Admission | null {
    const last = this.lastStart.get(req.key);
    if (req.minGapMs !== undefined && last !== undefined && nowMs - last < req.minGapMs) return null;
    if (req.maxInstances !== undefined && this.slots.filter((s) => s.key === req.key).length >= req.maxInstances) return null;

    const evicted: number[] = [];
    const sameCategory = this.slots.filter((s) => s.category === req.category);
    let pool: Slot[] | null = null;
    if (sameCategory.length >= this.limits.category[req.category]) pool = sameCategory;
    else if (this.slots.length >= this.limits.total) pool = this.slots;
    if (pool) {
      // Lowest priority; among equals, the oldest. Only a strictly higher priority may take it.
      let victim: Slot | undefined;
      for (const s of pool) if (!victim || s.priority < victim.priority) victim = s;
      if (!victim || victim.priority >= req.priority) return null;
      this.release(victim.id);
      evicted.push(victim.id);
    }

    const id = this.nextId++;
    this.slots.push({ id, key: req.key, category: req.category, priority: req.priority });
    this.lastStart.set(req.key, nowMs);
    return { id, evicted };
  }

  release(id: number): void {
    const i = this.slots.findIndex((s) => s.id === id);
    if (i >= 0) this.slots.splice(i, 1);
  }

  /** Forget everything (new match, reconnect, tab hidden). */
  reset(): void {
    this.slots = [];
    this.lastStart.clear();
  }
}
