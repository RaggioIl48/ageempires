// Checks a unit manifest against the sprite contract before plugging it into the game.
//
// Usage:  npm run check:sheets                                        (official manifest)
//         npm run check:sheets -- client/public/art/experimental/units.json
//
// Image paths are resolved like the game does: relative to client/public/art/.
// Exit code 1 when there is at least one error; warnings never fail the check.
import fs from 'node:fs';
import path from 'node:path';
import { validateSheets, type Manifest } from '../../client/src/spriteContract.ts';

const ART = path.resolve(import.meta.dirname, '../../client/public/art');
const OFFICIAL = path.join(ART, 'units.json');
const target = path.resolve(process.argv[2] ?? OFFICIAL);

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const pngSize = (file: string): [number, number] | null => {
  const full = path.join(ART, file);
  if (!fs.existsSync(full)) return null;
  const head = fs.readFileSync(full).subarray(0, 24);
  return [head.readUInt32BE(16), head.readUInt32BE(20)];
};

let manifest = read(target) as Manifest;
const official = target === path.resolve(OFFICIAL);
if (official && manifest.units && manifest.sheets) {
  // Only the sheets in use: the manifest also keeps older ones that no unit draws.
  const used = new Set(Object.values(manifest.units));
  manifest = { ...manifest, sheets: Object.fromEntries(Object.entries(manifest.sheets).filter(([id]) => used.has(id))) };
}
const reservedIds = official ? undefined : new Set(Object.keys((read(OFFICIAL) as Manifest).sheets));

const issues = validateSheets(manifest, { imageSize: pngSize, reservedIds });
for (const i of issues) console.log(`${i.level.toUpperCase().padEnd(7)} ${i.where}: ${i.message}`);
const errors = issues.filter((i) => i.level === 'error').length;
console.log(`${path.relative(process.cwd(), target)}: ${errors} error(s), ${issues.length - errors} warning(s)`);
process.exitCode = errors ? 1 : 0;
