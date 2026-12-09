// Presentation-only animation state, measured on what is DRAWN (pure functions, no browser).
//
// The server sends ten states a second and the body is drawn about one step behind them. Legs
// chosen from the newest state run ahead of the body (walking in place, then sliding), and a frame
// computed as `absolute time × speed-dependent rate` jumps every time the speed changes. So the
// gait comes from the drawn position and the walk cycle advances with the ground covered.

/** A hole this long between two draws means the unit was off screen, hidden or just connected. */
const RESET_MS = 250;
/** A displacement this large in one draw is a teleport, not a step. */
const JUMP_TILES = 1.5;
const SMOOTH_MS = 100;
/** The drawn body can still be travelling this long after the server stopped it. */
const ARRIVE_MS = 350;
/** Hysteresis: start walking above the first speed, stop below the second (tiles/s). */
const START_SPEED = 0.35;
const STOP_SPEED = 0.15;
/** Faster than this is movement even without a move order (knocked back, swept along). */
const SHOVE_SPEED = 1.2;
/** The cadence never exceeds this multiple of the animation's natural rate. */
const MAX_CADENCE = 3;

export interface Gait {
  x: number;
  y: number;
  at: number;
  /** Drawn speed, smoothed (tiles/s). */
  speed: number;
  moving: boolean;
  /** Ground covered while drawn (tiles). */
  odometer: number;
  /** Last time the server reported it walking. */
  walkAt: number;
}

/** Updates the gait of one unit with the position about to be drawn. */
export function stepGait(g: Gait | undefined, x: number, y: number, now: number, server: { walking: boolean; speed: number }): Gait {
  if (!g || now - g.at > RESET_MS || Math.hypot(x - g.x, y - g.y) > JUMP_TILES) {
    return { x, y, at: now, speed: server.walking ? server.speed : 0, moving: server.walking, odometer: g?.odometer ?? 0, walkAt: server.walking ? now : -Infinity };
  }
  const dt = now - g.at;
  if (dt <= 0) return g;
  const dist = Math.hypot(x - g.x, y - g.y);
  g.speed += (dist / (dt / 1000) - g.speed) * (1 - Math.exp(-dt / SMOOTH_MS));
  if (server.walking) g.walkAt = now;
  const intended = now - g.walkAt <= ARRIVE_MS || g.speed > SHOVE_SPEED;
  g.moving = intended && g.speed > (g.moving ? STOP_SPEED : START_SPEED);
  g.odometer += dist;
  g.x = x;
  g.y = y;
  g.at = now;
  return g;
}

/** Position inside a looping animation, in cycles (0..1). */
export interface Cycle {
  at: number;
  odometer: number;
  phase: number;
}

export interface CycleStep {
  n: number;
  /** Natural rate when there is no ground to follow (frames/s). */
  fps: number;
  /** Tiles covered in one cycle, and the ground covered so far: both needed to follow the ground. */
  stride?: number;
  odometer?: number;
  /** Starting phase, so neighbours are not in step. */
  seed: number;
}

export function advanceCycle(c: Cycle | undefined, now: number, s: CycleStep): Cycle {
  if (!c) return { at: now, odometer: s.odometer ?? 0, phase: ((s.seed % 1) + 1) % 1 };
  const dt = Math.min(RESET_MS, Math.max(0, now - c.at)) / 1000;
  const cap = (dt * s.fps * MAX_CADENCE) / s.n;
  const inc =
    s.stride && s.odometer !== undefined ? Math.min(cap, Math.max(0, s.odometer - c.odometer) / s.stride) : (dt * s.fps) / s.n;
  c.phase = (c.phase + inc) % 1;
  c.odometer = s.odometer ?? c.odometer;
  c.at = now;
  return c;
}

/** Frame of an `n`-frame animation at this point of the cycle. */
export const cycleFrame = (c: Cycle, n: number): number => Math.floor(c.phase * n + 1e-6) % n;
