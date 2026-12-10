/**
 * Before/after comparison of the Mongol buildings, at the size the game draws them (1x).
 *
 * "Before" resolves each building with the game's lookup order (faction@era/type -> faction/type ->
 * style/type -> any/type) on a baseline buildings.json (default: the committed one in Git HEAD),
 * "after" uses the pilot manifest. Team masks are tinted with a team colour, sprites sit on a
 * steppe-grass background.
 *
 * Usage: node tools/art/mongol-architecture/compare.mjs [baseline-buildings.json]
 * Output: art-pilots/mongol-architecture/comparisons/{compare-buildings-1x.png, compare-teams-1x.png, comparison.html}
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Img } from '../img.mjs';
import { ERA_TIER, KEYS, spriteId } from './pack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const ART = path.join(ROOT, 'client/public/art');
const PILOT = path.join(ROOT, 'art-pilots/mongol-architecture');
const OUT = path.join(PILOT, 'comparisons');
const SIZE = { town_center: 3, house: 2, storehouse: 2, barracks: 3, archery_range: 3, stable: 3, tech_center: 3, market: 3, workshop: 3, monastery: 3, ordu: 3, tower: 2, fortress: 4 };
const TEAMS = { red: [201, 42, 42], blue: [46, 96, 214], yellow: [222, 184, 40], green: [52, 160, 72] };
const GRASS = [112, 128, 74];
const CELL_W = 300;
const CELL_H = 210;

const baseline = process.argv[2]
  ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  : JSON.parse(execFileSync('git', ['show', 'HEAD:client/public/art/buildings.json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
const pilot = JSON.parse(fs.readFileSync(path.join(PILOT, 'manifest/buildings.pilot.json'), 'utf8'));

function beforeSprite(key, era) {
  const style = baseline.styles?.mongols?.[era - 1];
  for (const k of [`mongols@${era}/${key}`, `mongols/${key}`, style && `${style}/${key}`, `*/${key}`]) {
    const ids = k && baseline.map[k];
    if (ids?.length) return { id: ids[0], sp: baseline.sprites[ids[0]], root: ART };
  }
  return null;
}

function afterSprite(key, era) {
  const id = spriteId(key, ERA_TIER[era]);
  return { id, sp: pilot.sprites[id], root: PILOT };
}

/** Draw a sprite like the game does: scale = min(1, size / tiles), anchor on the footprint centre. */
function drawSprite(dst, entry, key, cx, cy, team) {
  if (!entry?.sp) {
    // No sprite: the game draws a flat placeholder. Show a grey footprint diamond.
    const s = SIZE[key] * 16;
    for (let y = -s; y <= s; y++) for (let x = -2 * s; x <= 2 * s; x++) {
      if (Math.abs(x) / 2 + Math.abs(y) > s) continue;
      dst.blend(cx + x, cy + y, [150, 150, 150, 200]);
    }
    return;
  }
  const { sp, root } = entry;
  const img = Img.read(path.join(root, sp.file));
  const mask = sp.mask ? Img.read(path.join(root, sp.mask)) : null;
  const scale = Math.min(1, SIZE[key] / sp.tiles);
  const w = Math.round(sp.w * scale);
  const h = Math.round(sp.h * scale);
  const ax = sp.ax ?? sp.w / 2, ay = sp.ay ?? sp.h - sp.tiles * 16;
  const x0 = Math.round(cx - ax * scale);
  const y0 = Math.round(cy - ay * scale);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Box-filter downscale (the browser draws with smoothing).
    const sx0 = Math.floor(x / scale), sy0 = Math.floor(y / scale);
    const n = Math.max(1, Math.round(1 / scale));
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const sx = Math.min(sp.w - 1, sx0 + i), sy = Math.min(sp.h - 1, sy0 + j);
      const k = (sy * img.w + sx) * 4;
      const pa = img.data[k + 3] / 255;
      let pr = img.data[k], pg = img.data[k + 1], pb = img.data[k + 2];
      if (mask && sx < mask.w && sy < mask.h) {
        const mk = (sy * mask.w + sx) * 4;
        const ma = mask.data[mk + 3] / 255;
        if (ma) {
          const l = mask.data[mk] / 255;
          pr = pr * (1 - ma) + Math.min(255, team[0] * l * 1.25) * ma;
          pg = pg * (1 - ma) + Math.min(255, team[1] * l * 1.25) * ma;
          pb = pb * (1 - ma) + Math.min(255, team[2] * l * 1.25) * ma;
        }
      }
      r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
    }
    if (!a) continue;
    dst.blend(x0 + x, y0 + y, [r / a, g / a, b / a, (a / (n * n)) * 255]);
  }
}

class Canvas {
  constructor(w, h, bg) {
    this.img = new Img(w, h);
    for (let i = 0; i < this.img.data.length; i += 4) this.img.data.set([...bg, 255], i);
  }
  blend(x, y, [r, g, b, a]) {
    const { img } = this;
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
    const k = (y * img.w + x) * 4, t = a / 255;
    img.data[k] = img.data[k] * (1 - t) + r * t;
    img.data[k + 1] = img.data[k + 1] * (1 - t) + g * t;
    img.data[k + 2] = img.data[k + 2] * (1 - t) + b * t;
  }
  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.blend(x + i, y + j, [...c, 255]);
  }
}

function sheetBeforeAfter() {
  // Columns: before era 1, after era 1, before era 2, before eras 3-4, after eras 2-4.
  const cols = [[beforeSprite, 1], [afterSprite, 1], [beforeSprite, 2], [beforeSprite, 3], [afterSprite, 2]];
  const c = new Canvas(cols.length * CELL_W, KEYS.length * CELL_H, GRASS);
  const rows = [];
  KEYS.forEach((key, r) => {
    const row = { key, cells: [] };
    cols.forEach(([fn, era], col) => {
      const e = fn(key, era);
      row.cells.push(e?.sp ? e.id : 'none (placeholder)');
      if (col === 2 || col === 4) c.rect(col * CELL_W - 2, r * CELL_H, 4, CELL_H, [60, 60, 50]);
      drawSprite(c, e, key, col * CELL_W + CELL_W / 2, r * CELL_H + Math.round(CELL_H * 0.66), TEAMS.red);
    });
    rows.push(row);
  });
  c.img.write(path.join(OUT, 'compare-buildings-1x.png'));
  return rows;
}

function sheetTeams() {
  const keys = ['town_center', 'house', 'barracks', 'stable', 'fortress'];
  const teams = Object.values(TEAMS);
  const c = new Canvas(keys.length * CELL_W, teams.length * 2 * CELL_H, [150, 132, 92]);
  teams.forEach((team, t) => keys.forEach((key, k) => [1, 2].forEach((era, e) => {
    drawSprite(c, afterSprite(key, era), key, k * CELL_W + CELL_W / 2, (t * 2 + e) * CELL_H + Math.round(CELL_H * 0.66), team);
  })));
  c.img.write(path.join(OUT, 'compare-teams-1x.png'));
}

function html(rows) {
  const head = '<tr><th>Building</th><th>Before, Tribal Age</th><th>After, Tribal Age (camp)</th><th>Before, Medieval Age</th><th>Before, Industrial and Modern</th><th>After, Medieval Age on (imperial ordu)</th></tr>';
  const body = rows.map((r) => `<tr><td>${r.key}</td>${r.cells.map((c) => `<td><code>${c}</code></td>`).join('')}</tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Mongol architecture: before and after</title>
<style>body{font:14px system-ui;margin:24px;background:#222;color:#eee}img{max-width:100%;image-rendering:auto}td,th{padding:2px 8px;border-bottom:1px solid #444;text-align:left}</style>
<h1>Mongol architecture: before and after (1x, red team)</h1>
<p>Columns: before Tribal Age, after Tribal Age (steppe camp), before Medieval Age, before Industrial and Modern ages, after Medieval Age on (imperial ordu). Rows in this order:</p>
<table>${head}${body}</table>
<p><img src="compare-buildings-1x.png" alt="Before and after sheet"></p>
<h2>Team colours (red, blue, yellow, green; camp then imperial rows)</h2>
<p><img src="compare-teams-1x.png" alt="Team colour sheet"></p>
`;
}

fs.mkdirSync(OUT, { recursive: true });
const rows = sheetBeforeAfter();
sheetTeams();
fs.writeFileSync(path.join(OUT, 'comparison.html'), html(rows));
console.log(rows.map((r) => `${r.key}: ${r.cells.join(' | ')}`).join('\n'));
