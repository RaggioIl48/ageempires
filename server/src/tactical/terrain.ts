// Tactical Warfare 2.0 — the ground a battle is fought on.
//
// Heights reuse the official HeightField (shared/terrain.ts): integer levels 0–3 per tile, smoothed
// between corners, exactly what the server and the client already use. So any future relief made
// by mapgen (more levels, ramps, cliffs) feeds the core without changes here: it only reads
// `heightAt`, `passable` and `isForest`.

import { HeightField } from '../../../shared/terrain.ts';
import { CONTACT_RULES, RANGED_RULES } from './rules.ts';
import type { Rect, TerrainSpec, Vec } from './types.ts';

/** Height (levels) that impassable ground counts as when it stands between two lines of sight. */
const CLIFF = 3;

export class TacticalTerrain {
  readonly field: HeightField;

  constructor(
    readonly size: number,
    levels: Uint8Array,
    readonly blocked: Uint8Array,
    readonly forest: Uint8Array,
  ) {
    this.field = new HeightField(size, levels);
  }

  static fromSpec(spec: TerrainSpec): TacticalTerrain {
    const n = spec.size, levels = new Uint8Array(n * n), blocked = new Uint8Array(n * n), forest = new Uint8Array(n * n);
    const each = (r: Rect, f: (i: number, x: number, y: number) => void) => {
      for (let y = Math.max(0, Math.floor(r.y0)); y < Math.min(n, Math.ceil(r.y1)); y++)
        for (let x = Math.max(0, Math.floor(r.x0)); x < Math.min(n, Math.ceil(r.x1)); x++) f(y * n + x, x, y);
    };
    if (spec.tiles)
      for (let i = 0; i < n * n; i++) {
        levels[i] = spec.tiles.levels[i] ?? 0;
        blocked[i] = spec.tiles.blocked[i] ? 1 : 0;
        forest[i] = spec.tiles.forest?.[i] ? 1 : 0;
      }
    for (const h of spec.hills ?? []) each(h.rect, (i) => (levels[i] = h.level));
    for (const r of spec.ramps ?? []) {
      const span = r.axis === 'x' ? r.rect.x1 - r.rect.x0 - 1 : r.rect.y1 - r.rect.y0 - 1;
      each(r.rect, (i, x, y) => {
        const t = span <= 0 ? 1 : ((r.axis === 'x' ? x - r.rect.x0 : y - r.rect.y0) / span);
        levels[i] = Math.round(r.from + (r.to - r.from) * t);
      });
    }
    for (const r of spec.blocked ?? []) each(r, (i) => (blocked[i] = 1));
    for (const r of spec.forest ?? []) each(r, (i) => (forest[i] = 1));
    return new TacticalTerrain(n, levels, blocked, forest);
  }

  heightAt(x: number, y: number): number {
    return this.field.at(x, y);
  }

  private tile(x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return -1;
    return ty * this.size + tx;
  }

  passable(x: number, y: number): boolean {
    const i = this.tile(x, y);
    return i >= 0 && this.blocked[i] === 0;
  }

  isForest(x: number, y: number): boolean {
    const i = this.tile(x, y);
    return i >= 0 && this.forest[i] === 1;
  }

  /** Slope along a unit direction (levels per tile; positive = uphill). */
  grade(x: number, y: number, dx: number, dy: number): number {
    const look = 0.5;
    return (this.heightAt(x + dx * look, y + dy * look) - this.heightAt(x, y)) / look;
  }

  /** Share of a segment (centre c, unit axis a, half-length h) that stands on passable ground, × its length. */
  usableWidth(c: Vec, ax: number, ay: number, h: number): number {
    if (h <= 0) return 0;
    const step = CONTACT_RULES.sampleStep;
    const n = Math.max(1, Math.round((2 * h) / step));
    let ok = 0;
    for (let i = 0; i < n; i++) {
      const t = -h + (i + 0.5) * ((2 * h) / n);
      if (this.passable(c.x + ax * t, c.y + ay * t)) ok++;
    }
    return (ok / n) * 2 * h;
  }

  /**
   * Open ground across a direction: from (x, y) along the unit axis (ax, ay) both ways, until the
   * ground is blocked or `max/2` each side. Returns the width and the offset of its middle.
   */
  corridor(x: number, y: number, ax: number, ay: number, max: number): { width: number; offset: number } {
    const step = CONTACT_RULES.sampleStep, half = max / 2;
    let left = 0, right = 0;
    while (left < half && this.passable(x - ax * (left + step), y - ay * (left + step))) left += step;
    while (right < half && this.passable(x + ax * (right + step), y + ay * (right + step))) right += step;
    return { width: left + right + step, offset: (right - left) / 2 };
  }

  /**
   * Can an eye at `a` see `b`? Ground (or a cliff) rising above the straight line between the two
   * eyes blocks it. Returns the share of woods crossed too, for arrow cover.
   */
  sight(a: Vec, b: Vec): { clear: boolean; woods: number } {
    const ha = this.heightAt(a.x, a.y) + RANGED_RULES.eye, hb = this.heightAt(b.x, b.y) + RANGED_RULES.eye;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(d / 0.5));
    let woods = 0;
    for (let i = 1; i < n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      const ground = this.passable(x, y) ? this.heightAt(x, y) : this.heightAt(x, y) + CLIFF;
      if (ground > ha + (hb - ha) * t) return { clear: false, woods: 0 };
      if (this.isForest(x, y)) woods++;
    }
    return { clear: true, woods: n > 1 ? woods / (n - 1) : 0 };
  }

  /** Raw per-tile data for replays. */
  snapshot(): { heights: number[]; blocked: number[]; forest: number[] } {
    const heights: number[] = [];
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) heights.push(this.field.level(x, y));
    return { heights, blocked: [...this.blocked], forest: [...this.forest] };
  }
}
