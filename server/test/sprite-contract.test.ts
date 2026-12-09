// The sprite contract: what a unit sheet must declare so the renderer draws it without code changes.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateSheets, type SpriteIssue } from '../../client/src/spriteContract.ts';

const ART = path.resolve(import.meta.dirname, '../../client/public/art');
const official = JSON.parse(fs.readFileSync(path.join(ART, 'units.json'), 'utf8'));
const pngSize = (file: string): [number, number] | null => {
  const f = path.join(ART, file);
  if (!fs.existsSync(f)) return null;
  const b = fs.readFileSync(f);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

const anim = (n: number, extra: Record<string, unknown> = {}) => ({ w: 64, h: 96, n, d: 8, ax: 32, ay: 80, fps: 10, loop: true, m: Array(n * 8 * 6).fill(0), ...extra });
const goodSheet = () => ({
  file: 'units/new-axe.png',
  scale: 0.4,
  o: 'oga8',
  maskY: 0,
  credits: ['someone'],
  license: 'CC-BY-4.0',
  projectile: 'axe',
  anims: {
    idle: anim(6),
    walk: anim(10, { st: 0.8 }),
    run: anim(10, { st: 1.4 }),
    attack: anim(8, { hit: 4, loop: false }),
    die: anim(8, { loop: false }),
  },
});
const manifestOf = (sheet: unknown) => ({ v: 1, sheets: { 'vikings-axe-new': sheet }, units: { 'germans/axe_thrower': 'vikings-axe-new' } });

const errors = (issues: SpriteIssue[]) => issues.filter((i) => i.level === 'error').map((i) => `${i.where}: ${i.message}`);
const warnings = (issues: SpriteIssue[]) => issues.filter((i) => i.level === 'warning').map((i) => `${i.where}: ${i.message}`);

describe('sprite contract', () => {
  it('accepts a complete new unit with nothing to report', () => {
    expect(validateSheets(manifestOf(goodSheet()))).toEqual([]);
  });

  it('accepts the whole official manifest, images included, with no errors', () => {
    const used = new Set(Object.values(official.units));
    const inUse = { ...official, sheets: Object.fromEntries(Object.entries(official.sheets).filter(([id]) => used.has(id))) };
    expect(errors(validateSheets(inUse, { imageSize: pngSize }))).toEqual([]);
  });

  it('rejects what would break or misdraw the renderer', () => {
    const s = goodSheet() as any;
    delete s.anims.idle;
    s.anims.walk = anim(10, { d: 4, m: [] });
    s.anims.attack = anim(8, { hit: 8 });
    delete s.anims.die.m;
    s.anims.run.r = [0, 0, 1, 1, 0, 0];
    s.scale = 0;
    const found = errors(validateSheets(manifestOf(s))).join('\n');
    for (const part of ['idle', 'scale', 'anims.walk: oga8', 'anims.attack: hit', 'anims.die: m', 'anims.run: r']) expect(found).toContain(part);
  });

  it('rejects broken unit bindings and an unreadable manifest', () => {
    expect(errors(validateSheets({ v: 2 }))).not.toEqual([]);
    expect(errors(validateSheets(null))).not.toEqual([]);
    const m = manifestOf(goodSheet()) as any;
    m.units = { 'atlanteans/axe_thrower': 'vikings-axe-new', 'germans/dragon': 'vikings-axe-new', '*/archer': 'missing' };
    const found = errors(validateSheets(m)).join('\n');
    for (const part of ['atlanteans', 'dragon', 'missing']) expect(found).toContain(part);
  });

  it('warns about quality gaps without refusing the sheet', () => {
    const s = goodSheet() as any;
    delete s.anims.run;
    delete s.anims.die;
    delete s.anims.walk.st;
    delete s.anims.attack.hit;
    s.anims.idle.m = [];
    s.projectile = 'bullet'; // an axe thrower cannot fire bullets
    const issues = validateSheets(manifestOf(s));
    expect(errors(issues)).toEqual([]);
    const found = warnings(issues).join('\n');
    for (const part of ['run', 'die', 'st', 'hit', 'team colour', 'projectile']) expect(found).toContain(part);
  });

  it('checks that every frame lies inside the image and team crops below maskY', () => {
    const s = goodSheet() as any;
    s.maskY = 100;
    s.anims.idle.r = Array(6 * 8).fill(0).flatMap(() => [500, 0, 64, 96, 0, 0]);
    s.anims.walk.m = Array(10 * 8).fill(0).flatMap(() => [0, 50, 4, 4, 0, 0]);
    const found = errors(validateSheets(manifestOf(s), { imageSize: () => [512, 512] })).join('\n');
    expect(found).toContain('anims.idle: frame outside the image');
    expect(found).toContain('anims.walk: team colour crop above maskY');
    expect(errors(validateSheets(manifestOf(goodSheet()), { imageSize: () => null })).join('\n')).toContain('image not found');
  });

  it('warns when an experimental sheet id would replace an official one', () => {
    const issues = validateSheets(manifestOf(goodSheet()), { reservedIds: new Set(['vikings-axe-new']) });
    expect(warnings(issues).join('\n')).toContain('replaces the official sheet');
  });
});
