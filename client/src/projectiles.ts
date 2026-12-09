// How each shot looks in the air and where it lands. Presentation only: the server decides who is
// hit and when (the flight time comes with the event).
import type { UnitType } from '../../shared/data.ts';

export const PROJECTILE_LOOKS = ['arrow', 'javelin', 'axe', 'bolt', 'bullet', 'shell', 'stone'] as const;
export type ProjectileLook = (typeof PROJECTILE_LOOKS)[number];

const BY_TYPE: Partial<Record<UnitType, ProjectileLook>> = {
  axe_thrower: 'axe',
  javelin_rider: 'javelin',
  scorpion: 'bolt',
  mangonel: 'stone',
  trebuchet: 'stone',
  counterweight_trebuchet: 'stone',
};

/**
 * Look of a shot. `s` is the event's class (0 = missile, 1 = bullet, 2 = shell), `declared` what the
 * unit's sprite sheet asks for. A declared look must stay inside the event's class.
 */
export function projectileFor(type: UnitType | undefined, s: number | undefined, declared?: string): ProjectileLook {
  if (s === 1) return 'bullet';
  const heavy = s === 2;
  const fits = (l: string | undefined): l is ProjectileLook =>
    !!l && (PROJECTILE_LOOKS as readonly string[]).includes(l) && l !== 'bullet' && (heavy ? l === 'shell' || l === 'stone' : l !== 'shell' && l !== 'stone');
  if (fits(declared)) return declared;
  const byType = type ? BY_TYPE[type] : undefined;
  return fits(byType) ? byType : heavy ? 'shell' : 'arrow';
}

/** Height of the flight arc (px) for a shot covering `dist` px on screen. */
export function flightArc(look: ProjectileLook, dist: number): number {
  switch (look) {
    case 'bolt':
      return Math.min(14, 3 + dist * 0.04);
    case 'javelin':
      return Math.min(38, 8 + dist * 0.14);
    case 'axe':
      return Math.min(40, 10 + dist * 0.16);
    case 'stone':
      return Math.min(90, 34 + dist * 0.24);
    case 'shell':
      return Math.min(70, 24 + dist * 0.18);
    default:
      return Math.min(60, 10 + dist * 0.22);
  }
}

/** Orientation drawn at `age` (0..1) of a flight of `ms`: thrown axes turn end over end. */
export function tumbleAngle(look: ProjectileLook, age: number, ms: number, pathAngle: number): number {
  if (look !== 'axe') return pathAngle;
  const turns = Math.max(1, Math.round(ms / 240));
  return pathAngle + (Math.cos(pathAngle) < 0 ? -1 : 1) * age * turns * Math.PI * 2;
}

/** Does it stay stuck where it falls? */
export const sticks = (look: ProjectileLook): boolean => look === 'arrow' || look === 'javelin' || look === 'bolt' || look === 'axe';

function stroke(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** A missile in the air with its tip at (x, y), pointing along `ang`. */
export function drawMissile(ctx: CanvasRenderingContext2D, look: ProjectileLook, x: number, y: number, ang: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  if (look === 'axe') {
    // Haft through the centre, iron head on one side of its end: readable while it spins.
    stroke(ctx, x - c * 4, y - s * 4, x + c * 4, y + s * 4, '#6b4a2a', 1.8);
    ctx.fillStyle = '#cfd5da';
    ctx.strokeStyle = '#3f454b';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x + c * 4.5, y + s * 4.5);
    ctx.lineTo(x + c * 4 - s * 4.5, y + s * 4 + c * 4.5);
    ctx.lineTo(x + c * 0.5 - s * 3.5, y + s * 0.5 + c * 3.5);
    ctx.lineTo(x + c * 2, y + s * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }
  const length = look === 'javelin' ? 12 : look === 'bolt' ? 8 : 7;
  stroke(ctx, x - c * length, y - s * length, x, y, look === 'javelin' ? '#6b4a2a' : '#3b2a1a', look === 'bolt' ? 2.2 : 1.5);
  if (look === 'javelin' || look === 'bolt') stroke(ctx, x - c * 3, y - s * 3, x + c * 1.5, y + s * 1.5, '#d7dde2', look === 'bolt' ? 2.2 : 1.8);
}

/** A missile left in the ground, entering at (x, y) from direction `ang` (on the map). */
export function drawStuck(ctx: CanvasRenderingContext2D, look: ProjectileLook, x: number, y: number, ang: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  if (look === 'axe') {
    // The blade bitten into the ground as a wedge, the haft leaning back out of it.
    stroke(ctx, x, y - 2, x - c * 4.5, y - 7 - s * 2, '#6b4a2a', 1.6);
    ctx.fillStyle = '#c3cad0';
    ctx.strokeStyle = '#3f454b';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x - 3, y - 3.5);
    ctx.lineTo(x + 2.5, y - 2.5);
    ctx.lineTo(x + 0.5, y + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }
  const k = look === 'javelin' ? 2 : look === 'bolt' ? 1.3 : 1;
  const dx = c * 4 * k, dy = s * 2 * k;
  stroke(ctx, x, y, x - dx, y - 4 * k - dy, look === 'javelin' ? '#6b4a2a' : '#4a3420', look === 'bolt' ? 1.8 : 1);
  if (look === 'arrow') {
    ctx.fillStyle = '#e8e1cc';
    ctx.fillRect(x - dx - 1, y - 5 - dy, 2, 1.5);
  }
}
