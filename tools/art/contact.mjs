// Contact sheet of the building art the game actually shows, for visual audits and
// before/after comparisons. One row per people, one column per building type; the
// resolution order is the same as client/src/art.ts (buildingSprite).
//
// Usage: node tools/art/contact.mjs <era 1-4> <out.png> [buildings.json] [types,...]
// Rows follow FACTION_ORDER. A plain grey cell means "no image: drawn with shapes".

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Img, hexRgb } from './img.mjs';
import { BUILDING_DEFS, FACTION_ORDER } from '../../shared/data.ts';

const ART = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/public/art');
const TYPES = ['town_center', 'house', 'storehouse', 'barracks', 'archery_range', 'stable', 'tech_center', 'market', 'monastery', 'tower', 'fortress'];
const CELL_W = 200;
const CELL_H = 230;
const BASE_Y = 170;
const TEAM = hexRgb('#3b7dd8');

/** Same lookup order as buildingSprite() in client/src/art.ts (first variant). */
export function resolveBuilding(art, faction, type, era) {
  const style = art.styles[faction][era - 1];
  const list = art.map[`${faction}@${era}/${type}`] ?? art.map[`${faction}/${type}`] ?? art.map[`${style}/${type}`] ?? art.map[`*/${type}`];
  return list?.[0];
}

function scaled(img, k) {
  if (k === 1) return img;
  const out = new Img(Math.round(img.w * k), Math.round(img.h * k));
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const s = (Math.min(img.h - 1, Math.floor(y / k)) * img.w + Math.min(img.w - 1, Math.floor(x / k))) * 4;
      out.data.set(img.data.subarray(s, s + 4), (y * out.w + x) * 4);
    }
  return out;
}

function tinted(mask) {
  const out = mask.clone();
  for (let i = 0; i < out.data.length; i += 4) for (let c = 0; c < 3; c++) out.data[i + c] = (out.data[i + c] * TEAM[c]) / 255;
  return out;
}

function fill(img, x0, y0, w, h, [r, g, b]) {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) img.data.set([r, g, b, 255], (y * img.w + x) * 4);
}

export function contactSheet(art, era, types = TYPES) {
  const sheet = new Img(CELL_W * types.length, CELL_H * FACTION_ORDER.length);
  FACTION_ORDER.forEach((faction, row) => {
    types.forEach((type, col) => {
      const x = col * CELL_W, y = row * CELL_H;
      const sp = art.sprites[resolveBuilding(art, faction, type, era)];
      fill(sheet, x, y, CELL_W, CELL_H, (row + col) % 2 ? [104, 138, 78] : [112, 148, 84]);
      if (!sp) {
        fill(sheet, x + 60, y + 90, 80, 60, [128, 128, 128]);
        return;
      }
      const k = Math.min(1, BUILDING_DEFS[type].size / sp.tiles);
      const ax = sp.ax ?? sp.w / 2, ay = sp.ay ?? sp.h - sp.tiles * 16;
      const dx = Math.round(x + CELL_W / 2 - ax * k), dy = Math.round(y + BASE_Y - ay * k);
      const layers = [Img.read(path.join(ART, sp.file))];
      if (sp.mask) layers.push(tinted(Img.read(path.join(ART, sp.mask))));
      for (const layer of layers) {
        const s = scaled(layer, k);
        sheet.draw(s, 0, 0, s.w, s.h, dx, dy);
      }
    });
  });
  return sheet;
}

/** One frame of a unit sheet (south-east view), with its team colour, feet at (px, py). */
function drawUnitFrame(target, units, id, anim, px, py, root) {
  const sheet = units.sheets[id];
  const a = sheet?.anims[anim];
  if (!a) return;
  const img = Img.read(path.join(root, sheet.file));
  const dir = a.d === 8 ? 1 : a.d === 4 ? 2 : 0;
  const frame = anim === 'attack' ? Math.min(a.n - 1, a.hit ?? Math.floor(a.n / 2)) : 0;
  const k = (dir * a.n + frame) * 6;
  const cell = new Img(a.w, a.h);
  if (a.r) cell.draw(img, a.r[k], a.r[k + 1], a.r[k + 2], a.r[k + 3], a.r[k + 4], a.r[k + 5]);
  else cell.draw(img, (a.x ?? 0) + frame * a.w, (a.y ?? 0) + dir * a.h, a.w, a.h, 0, 0);
  if (a.m.length && a.m[k + 2]) {
    const mask = tinted(img.sub(a.m[k], a.m[k + 1], a.m[k + 2], a.m[k + 3]));
    cell.draw(mask, 0, 0, mask.w, mask.h, a.m[k + 4], a.m[k + 5]);
  }
  target.draw(cell, 0, 0, cell.w, cell.h, Math.round(px - a.ax), Math.round(py - a.ay));
}

/**
 * Units sheet: one row per entry, one cell per unit id, idle (left) and attack (right).
 * `rows` is a list of lists of sheet ids.
 */
export function unitSheet(units, rows, root = ART) {
  const w = 270, h = 190;
  const sheet = new Img(w * Math.max(...rows.map((r) => r.length)), h * rows.length);
  rows.forEach((ids, row) => {
    ids.forEach((id, col) => {
      const x = col * w, y = row * h;
      fill(sheet, x, y, w, h, (row + col) % 2 ? [104, 138, 78] : [112, 148, 84]);
      drawUnitFrame(sheet, units, id, 'idle', x + 70, y + 150, root);
      drawUnitFrame(sheet, units, id, 'attack', x + 195, y + 150, root);
    });
  });
  return sheet;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode = '1', out, manifest, extra] = process.argv.slice(2);
  if (!out) throw new Error('usage: node tools/art/contact.mjs <era|units> <out.png> [manifest.json] [types|rows]');
  if (mode === 'units') {
    // Rows: 'id,id;id,id'. The manifest's folder holds the images it names.
    const file = manifest || path.join(ART, 'units.json');
    const units = JSON.parse(fs.readFileSync(file, 'utf8'));
    unitSheet(units, extra.split(';').map((r) => r.split(',')), path.dirname(file)).write(out);
  } else {
    const art = JSON.parse(fs.readFileSync(manifest || path.join(ART, 'buildings.json'), 'utf8'));
    contactSheet(art, Number(mode), extra ? extra.split(',') : TYPES).write(out);
  }
  console.log(out);
}
