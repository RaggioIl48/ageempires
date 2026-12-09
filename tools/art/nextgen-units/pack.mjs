/**
 * Pack, trim, quantize, stride-measure, and validate the Next-Generation Units (T3) pilot.
 *
 * Reuses Classroom Empires' existing art pipeline modules (img, pack, trim, lo,
 * quantize, stride, licenses) without modifying any official catalogs or scripts.
 *
 * Usage:
 *   node tools/art/nextgen-units/pack.mjs [--unit huscarl|horse_archer|all] [--keep-work]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Img } from '../img.mjs';
import { normalizeLicenses, sheetLicense } from '../licenses.mjs';
import { loName, makeLo, MIN_PX } from '../lo.mjs';
import { packSheet } from '../pack.mjs';
import { quantize } from '../quantize.mjs';
import { GALLOP_PER_TROT, measureStride } from '../stride.mjs';
import { trimSheet } from '../trim.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const WORK = path.join(HERE, '.work');
const PILOT_OUT = path.join(ROOT, 'art-pilots/nextgen-units');
const EXP_UNITS = path.join(PILOT_OUT, 'exports/units');
const MANIFEST_DIR = path.join(PILOT_OUT, 'manifest');

const CREDIT_ID = 'ce:nextgen-units-t3';
const CREDIT_ITEM = {
  pack: 'ce-nextgen-units-t3',
  title: 'Classroom Empires Next-Generation Units Pilot T3 (original 3D assets)',
  authors: ['Classroom Empires Technical Art Team'],
  licenses: ['CC0 1.0'],
  urls: ['https://creativecommons.org/publicdomain/zero/1.0/'],
  notes: 'Original procedural 3D Viking Huscarl and Mongol Horse Archer modeled, rigged, animated, and rendered with Blender 5.2 Cycles.',
};

function toGrayscaleMask(img, startY = 0) {
  const d = img.data;
  const start = startY * img.w * 4;
  for (let i = start; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = g;
  }
}

function maskCoveragePct(img, startY) {
  const d = img.data;
  let solid = 0;
  const pixels = Math.max(1, img.w * (img.h - startY));
  for (let i = startY * img.w * 4 + 3; i < d.length; i += 4) {
    if (d[i] > 20) solid++;
  }
  return Math.round((solid / pixels) * 1000) / 10;
}

function packUnit(folderName) {
  const dir = path.join(WORK, folderName);
  const metaPath = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaPath)) throw new Error(`Missing unit work metadata: ${metaPath}`);
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

  const animsInput = {};
  for (const [animName, info] of Object.entries(meta.anims)) {
    const base = [];
    const mask = [];
    for (let d = 0; d < 8; d++) {
      const rowB = [];
      const rowM = [];
      for (let f = 0; f < info.n; f++) {
        rowB.push(Img.read(path.join(dir, `${animName}_d${d}_f${f}_beauty.png`)));
        rowM.push(Img.read(path.join(dir, `${animName}_d${d}_f${f}_mask.png`)));
      }
      base.push(rowB);
      mask.push(rowM);
    }
    animsInput[animName] = {
      fs: meta.fs,
      dirs: 8,
      n: info.n,
      base,
      mask,
      ax: meta.ax,
      ay: meta.ay,
      fps: info.fps,
      loop: info.loop,
      ...(info.hit !== undefined ? { hit: info.hit } : {}),
    };
  }

  const packed = packSheet(animsInput);
  const lic = sheetLicense([normalizeLicenses(CREDIT_ITEM.licenses)]);
  const rawSheetMeta = {
    file: `exports/units/${meta.id}.png`,
    scale: meta.scale,
    o: 'oga8',
    credits: [CREDIT_ID],
    license: lic,
    ...packed.meta,
  };

  const trimmed = trimSheet(packed.img, rawSheetMeta);
  toGrayscaleMask(trimmed.img, trimmed.meta.maskY);
  const qImg = quantize(trimmed.img);
  const sheetMeta = trimmed.meta;

  const isRider = !!sheetMeta.anims.charge;
  for (const name of ['walk', 'run']) {
    const a = sheetMeta.anims[name];
    if (!a) continue;
    const raw = measureStride(qImg, sheetMeta, a);
    const [lo, hi] = name === 'run' ? (isRider ? [1.1, 2.5] : [0.6, 1.8]) : [0.4, 1.05];
    if (raw !== null && raw >= lo && raw <= hi) {
      a.st = raw;
    } else {
      console.warn(`  ! measureStride out of [${lo}, ${hi}] for ${meta.id}.${name}: raw=${raw}`);
    }
  }
  // Cavalry stride estimation fallback if one gait lacked contact samples
  if (isRider && sheetMeta.anims.run && !sheetMeta.anims.run.st && sheetMeta.anims.walk?.st) {
    sheetMeta.anims.run.st = Math.round(sheetMeta.anims.walk.st * GALLOP_PER_TROT * 1000) / 1000;
  }

  if (Math.max(qImg.w, qImg.h) > 5120) {
    throw new Error(`GPU texture limit exceeded for ${meta.id}: ${qImg.w}x${qImg.h} > 5120`);
  }

  const fullPath = path.join(PILOT_OUT, sheetMeta.file);
  qImg.write(fullPath);

  if (qImg.w * qImg.h >= MIN_PX) {
    const loRel = loName(sheetMeta.file);
    sheetMeta.lo = loRel;
    makeLo(qImg).write(path.join(PILOT_OUT, loRel));
  } else {
    delete sheetMeta.lo;
  }

  const bytes = fs.statSync(fullPath).size;
  const loBytes = sheetMeta.lo ? fs.statSync(path.join(PILOT_OUT, sheetMeta.lo)).size : 0;
  console.log(
    `  unit ${meta.id}: ${qImg.w}x${qImg.h} (${(bytes / 1024).toFixed(0)} KB)` +
      (sheetMeta.lo ? `, lo ${(loBytes / 1024).toFixed(0)} KB` : '') +
      ` | walk.st=${sheetMeta.anims.walk?.st ?? 'n/a'} run.st=${sheetMeta.anims.run?.st ?? 'n/a'}` +
      ` | maskCov=${maskCoveragePct(qImg, sheetMeta.maskY)}% | ${lic}`
  );
  return { id: meta.id, unit: meta.unit, sheetMeta, w: qImg.w, h: qImg.h, bytes, loBytes };
}

function main() {
  fs.mkdirSync(EXP_UNITS, { recursive: true });
  fs.mkdirSync(MANIFEST_DIR, { recursive: true });

  const unitArgIdx = process.argv.indexOf('--unit');
  const unitSel = unitArgIdx !== -1 ? process.argv[unitArgIdx + 1] : 'all';
  const folders = [];
  if (unitSel === 'all' || unitSel === 'huscarl') {
    if (fs.existsSync(path.join(WORK, 'vikings-huscarl/meta.json'))) folders.push('vikings-huscarl');
  }
  if (unitSel === 'all' || unitSel === 'horse_archer') {
    if (fs.existsSync(path.join(WORK, 'mongols-horse_archer/meta.json'))) folders.push('mongols-horse_archer');
  }
  if (folders.length === 0) throw new Error(`No rendered unit work folders found in ${WORK}`);

  console.log('Packing Next-Generation Units pilot (T3)...');
  const unitsManifestPath = path.join(MANIFEST_DIR, 'units.pilot.json');
  const existing = fs.existsSync(unitsManifestPath)
    ? JSON.parse(fs.readFileSync(unitsManifestPath, 'utf8'))
    : { v: 1, note: 'Isolated Next-Generation Units T3 pilot unit manifest (do not overwrite official client/public/art/units.json directly).', sheets: {}, units: {} };

  for (const folder of folders) {
    const res = packUnit(folder);
    existing.sheets[res.id] = res.sheetMeta;
    existing.units[res.unit] = res.id;
  }

  fs.writeFileSync(unitsManifestPath, JSON.stringify(existing, null, 2));

  const creditsManifest = {
    note: 'Original 3D Next-Generation Units pilot assets (T3).',
    packs: {
      'ce-nextgen-units-t3': {
        title: 'Classroom Empires Next-Generation Units Pilot T3',
        url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      },
    },
    items: {
      [CREDIT_ID]: {
        ...CREDIT_ITEM,
        licenses: normalizeLicenses(CREDIT_ITEM.licenses),
      },
    },
  };
  fs.writeFileSync(path.join(MANIFEST_DIR, 'credits.pilot.json'), JSON.stringify(creditsManifest, null, 2));

  if (!process.argv.includes('--keep-work') && fs.existsSync(WORK)) {
    fs.rmSync(WORK, { recursive: true, force: true });
    console.log('Cleaned temporary .work directory.');
  }
  console.log('NEXTGEN_PACK_DONE');
}

main();
