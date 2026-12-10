/**
 * Pack the Mongol steppe architecture renders into game sprites and a pilot manifest.
 *
 * Input:  tools/art/mongol-architecture/.work/mongols-<key>-<tier>_{beauty,mask}.png + _meta.json
 *         (written by build.py).
 * Output: art-pilots/mongol-architecture/exports/buildings/ger-mongols-<key>-<tier>.png (+ .team.png)
 *         art-pilots/mongol-architecture/manifest/{buildings,credits}.pilot.json
 *
 * Sprites are 2x (tiles = 2 * footprint), cropped to their alpha bounding box with the anchor kept on
 * the footprint's ground centre, exactly like the Roman pilot. Nothing in client/public/art is touched
 * here: install.mjs publishes the manifest after validation.
 *
 * Usage: node tools/art/mongol-architecture/pack.mjs [--keep-work]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Img } from '../img.mjs';
import { normalizeLicenses } from '../licenses.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const WORK = path.join(HERE, '.work');
const PILOT = path.join(ROOT, 'art-pilots/mongol-architecture');
const EXPORTS = path.join(PILOT, 'exports/buildings');
const MANIFEST = path.join(PILOT, 'manifest');

export const KEYS = [
  'town_center', 'house', 'storehouse', 'barracks', 'archery_range', 'stable', 'tech_center',
  'market', 'workshop', 'monastery', 'ordu', 'tower', 'fortress',
];
export const TIERS = ['camp', 'imperial'];
/** The Tribal Age (era 1) is the steppe camp; from the Medieval Age (the Mongol Empire) on, the imperial ordu. */
export const ERA_TIER = { 1: 'camp', 2: 'imperial', 3: 'imperial', 4: 'imperial' };

export const CREDIT_ID = 'ce:mongol-architecture';
const CREDIT_ITEM = {
  pack: 'ce-mongol-architecture',
  title: 'Classroom Empires Mongol steppe architecture (original 3D renders)',
  authors: ['Classroom Empires Technical Art Team'],
  licenses: ['CC0 1.0'],
  urls: ['https://creativecommons.org/publicdomain/zero/1.0/'],
  notes: 'Procedural gers, ger-tergen wagons, standards, corrals and palisades modelled and rendered with Blender 5.2 Cycles (tools/art/mongol-architecture/build.py).',
};

export const spriteId = (key, tier) => `ger-mongols-${key}-${tier}`;

function evenPad(img) {
  const w = img.w + (img.w % 2);
  const h = img.h + (img.h % 2);
  if (w === img.w && h === img.h) return img;
  const out = new Img(w, h);
  out.draw(img, 0, 0, img.w, img.h, 0, 0);
  return out;
}

function toGrayscaleMask(img) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = g;
  }
}

function teamCoveragePct(mask, beauty) {
  let team = 0;
  let solid = 0;
  for (let i = 3; i < beauty.data.length; i += 4) {
    if (beauty.data[i] > 20) solid++;
    if (mask.data[i] > 20) team++;
  }
  return Math.round((team / Math.max(1, solid)) * 1000) / 10;
}

function packOne(key, tier) {
  const base = path.join(WORK, `mongols-${key}-${tier}`);
  const meta = JSON.parse(fs.readFileSync(`${base}_meta.json`, 'utf8'));
  const beauty = Img.read(`${base}_beauty.png`);
  const mask = Img.read(`${base}_mask.png`);
  const bb = beauty.bbox();
  if (!bb) throw new Error(`Empty render: ${key} ${tier}`);
  const pad = 2;
  const x0 = Math.max(0, bb.x - pad);
  const y0 = Math.max(0, bb.y - pad);
  const w = Math.min(beauty.w - x0, bb.w + pad * 2);
  const h = Math.min(beauty.h - y0, bb.h + pad * 2);
  const b = evenPad(beauty.sub(x0, y0, w, h));
  const m = evenPad(mask.sub(x0, y0, w, h));
  toGrayscaleMask(m);
  const id = spriteId(key, tier);
  const file = `exports/buildings/${id}.png`;
  const maskFile = `exports/buildings/${id}.team.png`;
  b.write(path.join(PILOT, file));
  m.write(path.join(PILOT, maskFile));
  const sprite = {
    file, w: b.w, h: b.h, tiles: meta.tiles,
    ax: Math.round((meta.ox - x0) * 10) / 10,
    ay: Math.round((meta.oy - y0) * 10) / 10,
    mask: maskFile,
  };
  const stats = { bytes: fs.statSync(path.join(PILOT, file)).size, teamPct: teamCoveragePct(m, b) };
  console.log(`  ${id}: ${b.w}x${b.h} tiles=${meta.tiles} anchor=(${sprite.ax}, ${sprite.ay}) ${(stats.bytes / 1024).toFixed(0)} KB team=${stats.teamPct}%`);
  return { id, sprite, stats };
}

export function buildMap() {
  const map = {};
  for (const key of KEYS) {
    map[`mongols/${key}`] = [spriteId(key, 'camp')];
    for (const [era, tier] of Object.entries(ERA_TIER)) map[`mongols@${era}/${key}`] = [spriteId(key, tier)];
  }
  return map;
}

function main() {
  fs.mkdirSync(EXPORTS, { recursive: true });
  fs.mkdirSync(MANIFEST, { recursive: true });
  console.log('Packing Mongol steppe architecture...');
  const sprites = {};
  const stats = {};
  for (const key of KEYS) for (const tier of TIERS) {
    const r = packOne(key, tier);
    sprites[r.id] = r.sprite;
    stats[r.id] = r.stats;
  }
  const buildings = {
    v: 3,
    note: 'Mongol steppe architecture pilot. install.mjs merges it into client/public/art/buildings.json.',
    sprites,
    map: buildMap(),
    credits: [CREDIT_ID],
    stats,
  };
  fs.writeFileSync(path.join(MANIFEST, 'buildings.pilot.json'), JSON.stringify(buildings, null, 2));
  const credits = {
    packs: { [CREDIT_ITEM.pack]: { title: CREDIT_ITEM.title, url: CREDIT_ITEM.urls[0] } },
    items: { [CREDIT_ID]: { ...CREDIT_ITEM, licenses: normalizeLicenses(CREDIT_ITEM.licenses) } },
  };
  fs.writeFileSync(path.join(MANIFEST, 'credits.pilot.json'), JSON.stringify(credits, null, 2));
  if (!process.argv.includes('--keep-work')) fs.rmSync(WORK, { recursive: true, force: true });
  console.log('PACK_DONE');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
