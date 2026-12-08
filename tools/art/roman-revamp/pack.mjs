/**
 * Pack and validate the isolated Roman visual overhaul pilot assets.
 *
 * Reuses the repository's existing art pipeline modules (img, pack, trim, lo,
 * quantize, stride, licenses, importgrid) without modifying any official catalog
 * or pipeline scripts.
 *
 * Usage:
 *   node tools/art/roman-revamp/pack.mjs [--keep-work]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Img } from '../img.mjs';
import { shrink } from '../importgrid.mjs';
import { normalizeLicenses, sheetLicense } from '../licenses.mjs';
import { loName, makeLo, MIN_PX } from '../lo.mjs';
import { packSheet } from '../pack.mjs';
import { quantize } from '../quantize.mjs';
import { measureStride } from '../stride.mjs';
import { trimSheet } from '../trim.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const WORK = path.join(HERE, '.work');
const PILOT_OUT = path.join(ROOT, 'art-pilots/roman-revamp');
const EXP_BUILDINGS = path.join(PILOT_OUT, 'exports/buildings');
const EXP_UNITS = path.join(PILOT_OUT, 'exports/units');
const MANIFEST_DIR = path.join(PILOT_OUT, 'manifest');

const OGA8 = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'];

const CREDIT_ID = 'ce:roman-pilot';
const CREDIT_ITEM = {
  pack: 'ce-roman-pilot',
  title: 'Classroom Empires Roman Overhaul Pilot (original 3D assets)',
  authors: ['Classroom Empires Technical Art Team'],
  licenses: ['CC0 1.0'],
  urls: ['https://creativecommons.org/publicdomain/zero/1.0/'],
  notes: 'Original procedural 3D Roman buildings and animated 8-direction soldiers modeled and rendered with Blender 5.2 Cycles.',
};

function evenPad(img) {
  const w = img.w + (img.w % 2);
  const h = img.h + (img.h % 2);
  if (w === img.w && h === img.h) return img;
  const out = new Img(w, h);
  out.draw(img, 0, 0, img.w, img.h, 0, 0);
  return out;
}

function toGrayscaleMask(img, startY = 0) {
  const d = img.data;
  const start = startY * img.w * 4;
  for (let i = start; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = g;
  }
}

function teamCoveragePct(maskImg) {
  let solid = 0;
  const total = maskImg.w * maskImg.h;
  for (let i = 3; i < maskImg.data.length; i += 4) {
    if (maskImg.data[i] > 20) solid++;
  }
  return Math.round((solid / Math.max(1, total)) * 1000) / 10;
}

function packBuilding(key) {
  const metaPath = path.join(WORK, `romans-${key}_meta.json`);
  const beautyPath = path.join(WORK, `romans-${key}_beauty.png`);
  const maskPath = path.join(WORK, `romans-${key}_mask.png`);
  if (!fs.existsSync(metaPath)) throw new Error(`Missing building work metadata: ${metaPath}`);

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const beauty = Img.read(beautyPath);
  const mask = Img.read(maskPath);
  const bb = beauty.bbox();
  if (!bb) throw new Error(`Empty building render: ${key}`);

  const pad = 2;
  const x0 = Math.max(0, bb.x - pad);
  const y0 = Math.max(0, bb.y - pad);
  const w = Math.min(beauty.w - x0, bb.w + pad * 2);
  const h = Math.min(beauty.h - y0, bb.h + pad * 2);

  const b2 = evenPad(beauty.sub(x0, y0, w, h));
  const m2 = evenPad(mask.sub(x0, y0, w, h));
  toGrayscaleMask(m2);
  const ax2 = Math.round((meta.ox - x0) * 10) / 10;
  const ay2 = Math.round((meta.oy - y0) * 10) / 10;

  const id2 = `pilot-romans-${key}`;
  const file2 = `exports/buildings/${id2}.png`;
  const maskFile2 = `exports/buildings/${id2}.team.png`;
  b2.write(path.join(PILOT_OUT, file2));
  m2.write(path.join(PILOT_OUT, maskFile2));

  // Also generate 1x native sprite (tiles: 3) for standard resolution parity
  const b1 = shrink(b2, 2);
  const m1 = shrink(m2, 2);
  const id1 = `pilot-romans-${key}-1x`;
  const file1 = `exports/buildings/${id1}.png`;
  const maskFile1 = `exports/buildings/${id1}.team.png`;
  b1.write(path.join(PILOT_OUT, file1));
  m1.write(path.join(PILOT_OUT, maskFile1));

  const maskPct = teamCoveragePct(m2);
  console.log(`  building ${id2}: ${b2.w}x${b2.h} (2x, tiles=6) | ${b1.w}x${b1.h} (1x, tiles=3) | teamMask=${maskPct}%`);
  return {
    id2,
    id1,
    sprite2: { file: file2, w: b2.w, h: b2.h, tiles: meta.tiles_2x, ax: ax2, ay: ay2, mask: maskFile2 },
    sprite1: { file: file1, w: b1.w, h: b1.h, tiles: meta.tiles_1x, ax: Math.round((ax2 / 2) * 10) / 10, ay: Math.round((ay2 / 2) * 10) / 10, mask: maskFile1 },
    stats: { bytes2x: fs.statSync(path.join(PILOT_OUT, file2)).size, bytes1x: fs.statSync(path.join(PILOT_OUT, file1)).size, maskPct },
  };
}

function packUnit(unitKey) {
  const dir = path.join(WORK, `romans-${unitKey}`);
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
        const b = Img.read(path.join(dir, `${animName}_d${d}_f${f}_beauty.png`));
        const m = Img.read(path.join(dir, `${animName}_d${d}_f${f}_mask.png`));
        rowB.push(b);
        rowM.push(m);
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

  // Trim every cell & mask to even coordinates with 2px gap (matches trim.mjs invariants)
  const trimmed = trimSheet(packed.img, rawSheetMeta);
  toGrayscaleMask(trimmed.img, trimmed.meta.maskY);
  const qImg = quantize(trimmed.img);
  const sheetMeta = trimmed.meta;

  // Measure real walk & run stride in tiles/cycle
  for (const name of ['walk', 'run']) {
    const a = sheetMeta.anims[name];
    if (!a) continue;
    const st = measureStride(qImg, sheetMeta, a);
    if (st !== null) a.st = st;
    else console.warn(`  ⚠ measureStride returned null for ${meta.id} ${name}`);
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
    ` | walk.st=${sheetMeta.anims.walk?.st ?? 'n/a'} run.st=${sheetMeta.anims.run?.st ?? 'n/a'} | ${lic}`
  );
  return { id: meta.id, unit: meta.unit, sheetMeta, w: qImg.w, h: qImg.h, bytes, loBytes };
}

function main() {
  fs.mkdirSync(EXP_BUILDINGS, { recursive: true });
  fs.mkdirSync(EXP_UNITS, { recursive: true });
  fs.mkdirSync(MANIFEST_DIR, { recursive: true });

  console.log('Packing Roman visual overhaul pilot...');
  const tc = packBuilding('town_center');
  const castrum = packBuilding('castrum');

  const buildingsManifest = {
    v: 3,
    note: 'Isolated Roman overhaul pilot manifest (do not overwrite official client/public/art/buildings.json directly).',
    styles: { romans: ['timber', 'stone', 'stone', 'stone'] },
    sprites: {
      [tc.id2]: tc.sprite2,
      [tc.id1]: tc.sprite1,
      [castrum.id2]: castrum.sprite2,
      [castrum.id1]: castrum.sprite1,
    },
    map: {
      'romans@2/town_center': [tc.id2],
      'romans@3/town_center': [tc.id2],
      'romans@4/town_center': [tc.id2],
      'romans/castrum': [castrum.id2],
    },
    credits: [CREDIT_ID],
  };
  fs.writeFileSync(path.join(MANIFEST_DIR, 'buildings.pilot.json'), JSON.stringify(buildingsManifest, null, 2));

  const leg = packUnit('legionary');
  const tri = packUnit('triarius');

  const unitsManifest = {
    v: 1,
    note: 'Isolated Roman overhaul pilot unit manifest.',
    sheets: {
      [leg.id]: leg.sheetMeta,
      [tri.id]: tri.sheetMeta,
    },
    units: {
      [leg.unit]: leg.id,
      [tri.unit]: tri.id,
    },
  };
  fs.writeFileSync(path.join(MANIFEST_DIR, 'units.pilot.json'), JSON.stringify(unitsManifest, null, 2));

  const creditsManifest = {
    note: 'Original 3D pilot assets generated for the Roman civilization visual overhaul.',
    packs: {
      'ce-roman-pilot': {
        title: 'Classroom Empires Roman Visual Overhaul Pilot',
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
  console.log('PACK_DONE');
}

main();
