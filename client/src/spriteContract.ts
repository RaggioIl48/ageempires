// The sprite contract: the shape of a unit manifest (client/public/art/units.json and the
// experimental override) and the checks that tell whether the renderer can draw it. Pure: used by
// the game (types), the tests and tools/art/check-sheets.ts. Documented in
// docs/UNIT_VISUAL_SYSTEM_V2.md.
import { FACTION_ORDER, UNIT_DEFS, type FactionId, type UnitType } from '../../shared/data.ts';
import { PROJECTILE_LOOKS, projectileFor } from './projectiles.ts';

export interface AnimMeta {
  /** Block corner in the sheet when it is not trimmed (x: first column, y: first row). */
  x?: number;
  y?: number;
  /** Frame cell size; n = frames per direction; d = directions. */
  w: number;
  h: number;
  n: number;
  d: number;
  /** Anchor: the point of the cell drawn on the unit's position (between the feet or hooves). */
  ax: number;
  ay: number;
  /** Natural playback rate (frames per second). */
  fps: number;
  /** Impact frame of an attack or charge (blow, thrust, release); defaults to the middle. */
  hit?: number;
  loop: boolean;
  /** Stride: tiles the body covers in one full cycle (tools/art/stride.mjs). */
  st?: number;
  /** Trimmed atlas (tools/art/trim.mjs): 6 numbers per frame [x, y, w, h, dx, dy]. */
  r?: number[];
  /** Team-colour crops: 6 numbers per frame [x, y, w, h, dx, dy]; empty if none. */
  m: number[];
}

export interface SheetMeta {
  file: string;
  /** Half-resolution copy used at normal size (tools/art/lo.mjs). */
  lo?: string;
  /** World pixels per sheet pixel. */
  scale: number;
  /** Row order: 'oga8' = S, SE, E, NE, N, NW, W, SW · 'lpc4' = N, W, S, E. */
  o: 'lpc4' | 'oga8';
  credits: string[];
  license: string;
  anims: Record<string, AnimMeta>;
  /** First sheet row used by team-colour crops (the tint canvas starts there). */
  maskY: number;
  /** Optional: what this unit throws (see client/src/projectiles.ts). */
  projectile?: string;
}

export interface Manifest {
  v: number;
  sheets: Record<string, SheetMeta>;
  // 'faction/type' (any faction: '*' instead of the faction) → sheet id.
  units: Record<string, string>;
}

export interface SpriteIssue {
  /** error: the renderer would break or draw it wrong · warning: it draws, with a visible gap. */
  level: 'error' | 'warning';
  where: string;
  message: string;
}

export interface ValidateOptions {
  /** Size of an image named by `file`, or null if it does not exist. Enables the bounds checks. */
  imageSize?: (file: string) => [number, number] | null;
  /** Official sheet ids: reusing one in an experimental manifest replaces that sheet. */
  reservedIds?: ReadonlySet<string>;
}

type Report = (level: SpriteIssue['level'], where: string, message: string) => void;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const positive = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v > 0;
const whole = (v: unknown): boolean => positive(v) && Number.isInteger(v);
const WORK = ['chop', 'farm', 'mine', 'build'];

function checkAnim(report: Report, where: string, name: string, a: any, sheet: any, size: [number, number] | null): void {
  if (!isObject(a)) return report('error', where, 'is not an object');
  const an = a as unknown as AnimMeta;
  for (const key of ['w', 'h', 'n', 'd'] as const) if (!whole(an[key])) report('error', where, `${key} must be a positive integer`);
  for (const key of ['ax', 'ay'] as const) if (typeof an[key] !== 'number') report('error', where, `${key} (anchor) must be a number`);
  if (!positive(an.fps)) report('error', where, 'fps must be positive');
  if (sheet.o === 'oga8' && an.d !== 8 && an.d !== 1) report('error', where, 'oga8 sheets need d = 8 (or 1)');
  if (an.hit !== undefined && !(Number.isInteger(an.hit) && an.hit >= 0 && an.hit < an.n)) report('error', where, `hit must be a frame between 0 and ${an.n - 1}`);
  if ((name === 'attack' || name === 'charge') && an.hit === undefined) report('warning', where, 'no hit frame: the blow lands at the middle of the swing');
  if ((name === 'walk' || name === 'run') && !positive(an.st)) report('warning', where, 'no st (stride): the feet may slide, run tools/art/stride.mjs');
  const table = an.n * an.d * 6;
  if (an.r !== undefined && !(Array.isArray(an.r) && an.r.length === table)) report('error', where, `r must hold n*d*6 = ${table} numbers`);
  if (!Array.isArray(an.m) || (an.m.length !== 0 && an.m.length !== table)) return report('error', where, `m must be an empty list or hold n*d*6 = ${table} numbers`);
  if (!an.m.length) report('warning', where, 'no team colour mask: players cannot be told apart by colour');
  if (!size) return;

  const [width, height] = size;
  const outside = (x: number, y: number, w: number, h: number) => x < 0 || y < 0 || x + w > width || y + h > height;
  let frameOut = false;
  if (an.r) {
    for (let k = 0; k + 5 < an.r.length && !frameOut; k += 6) frameOut = outside(an.r[k], an.r[k + 1], an.r[k + 2], an.r[k + 3]);
  } else frameOut = outside(an.x ?? 0, an.y ?? 0, an.n * an.w, an.d * an.h);
  if (frameOut) report('error', where, 'frame outside the image');
  for (let k = 0; k + 5 < an.m.length; k += 6) {
    const [x, y, w, h] = [an.m[k], an.m[k + 1], an.m[k + 2], an.m[k + 3]];
    if (!w || !h) continue;
    if (outside(x, y, w, h)) return report('error', where, 'team colour crop outside the image');
    if (y < Math.floor(sheet.maskY)) return report('error', where, 'team colour crop above maskY');
  }
}

function checkSheet(report: Report, id: string, sheet: any, types: UnitType[], options: ValidateOptions): void {
  const where = `sheets.${id}`;
  if (!isObject(sheet)) return report('error', where, 'is not an object');
  const s = sheet as unknown as SheetMeta;
  if (options.reservedIds?.has(id)) report('warning', where, 'replaces the official sheet with the same id');
  if (typeof s.file !== 'string' || !s.file) report('error', where, 'file is missing');
  if (!positive(s.scale)) report('error', where, 'scale must be positive');
  if (s.o !== 'oga8' && s.o !== 'lpc4') report('error', where, "o must be 'oga8' or 'lpc4'");
  if (typeof s.maskY !== 'number' || s.maskY < 0) report('error', where, 'maskY must be 0 or more');
  if (!Array.isArray(s.credits) || !s.credits.length) report('warning', where, 'no credits: required before publishing');
  if (!s.license) report('warning', where, 'no license: required before publishing');
  if (!isObject(s.anims)) return report('error', where, 'anims is missing');

  let size: [number, number] | null = null;
  if (options.imageSize && s.file) {
    size = options.imageSize(s.file);
    if (!size) report('error', where, `image not found: ${s.file}`);
    else if (Math.max(...size) > 8192) report('error', where, 'image larger than the 8192 px texture limit');
    if (s.lo && !options.imageSize(s.lo)) report('error', where, `image not found: ${s.lo}`);
  }

  for (const name of ['idle', 'walk']) if (!s.anims[name]) report('error', where, `missing required animation ${name}`);
  const worker = types.includes('worker');
  const siege = types.some((t) => UNIT_DEFS[t].category === 'siege');
  const cavalry = types.some((t) => UNIT_DEFS[t].category === 'cavalry');
  if (worker) {
    for (const name of WORK) if (!s.anims[name]) report('warning', where, `missing work animation ${name}`);
  } else if (!s.anims.attack) report('warning', where, 'missing attack: the unit stands still while fighting');
  if (!s.anims.die) report('warning', where, 'missing die: the body disappears without falling');
  if (!s.anims.run && !worker && !siege) report('warning', where, 'missing run: running looks like a fast walk');
  if (cavalry && !s.anims.charge) report('warning', where, 'missing charge: riders charge without lowering weapons');

  if (s.projectile !== undefined) {
    const known = (PROJECTILE_LOOKS as readonly string[]).includes(s.projectile);
    const fits = known && types.every((t) => {
      const shot = UNIT_DEFS[t].shot;
      return projectileFor(t, shot === 'bullet' ? 1 : shot === 'shell' ? 2 : 0, s.projectile) === s.projectile;
    });
    if (!fits) report('warning', where, `projectile '${s.projectile}' is ignored (${known ? 'wrong class for this unit' : `use one of ${PROJECTILE_LOOKS.join(', ')}`})`);
  }

  for (const [name, a] of Object.entries(s.anims)) checkAnim(report, `${where}.anims.${name}`, name, a, s, size);
}

/** Every problem the renderer would have with this manifest; empty when it is ready to plug in. */
export function validateSheets(manifest: unknown, options: ValidateOptions = {}): SpriteIssue[] {
  const issues: SpriteIssue[] = [];
  const report: Report = (level, where, message) => void issues.push({ level, where, message });
  if (!isObject(manifest) || manifest.v !== 1 || !isObject(manifest.sheets) || !isObject(manifest.units)) {
    report('error', 'manifest', 'expected { "v": 1, "sheets": { … }, "units": { … } }');
    return issues;
  }
  const sheets = manifest.sheets as Record<string, unknown>;
  const typesOf = new Map<string, UnitType[]>();
  for (const [key, id] of Object.entries(manifest.units as Record<string, string>)) {
    const [faction, type] = key.split('/');
    const where = `units.${key}`;
    if (faction !== '*' && !FACTION_ORDER.includes(faction as FactionId)) report('error', where, `unknown faction '${faction}'`);
    if (!(type in UNIT_DEFS)) report('error', where, `unknown unit type '${type}'`);
    else (typesOf.get(id) ?? typesOf.set(id, []).get(id)!).push(type as UnitType);
    if (!sheets[id]) report('error', where, `sheet '${id}' is not in this manifest`);
  }
  for (const [id, sheet] of Object.entries(sheets)) checkSheet(report, id, sheet, typesOf.get(id) ?? [], options);
  return issues;
}
