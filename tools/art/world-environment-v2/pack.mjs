/**
 * Pack, quantize, optimize, and validate World Environment 2.0 assets.
 *
 * Reuses repository art pipeline modules:
 *   - tools/art/img.mjs (Img RGBA reader/writer + indexed PNG compression)
 *   - tools/art/quantize.mjs (median-cut 255-color palette quantization)
 *   - tools/art/importgrid.mjs (shrink 2x -> 1x / .lo.png)
 *   - tools/art/lo.mjs (loName)
 *   - tools/art/licenses.mjs (normalizeLicenses, sheetLicense)
 *
 * Usage:
 *   node tools/art/world-environment-v2/pack.mjs [--keep-work]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Img } from '../img.mjs';
import { shrink } from '../importgrid.mjs';
import { normalizeLicenses, sheetLicense } from '../licenses.mjs';
import { loName } from '../lo.mjs';
import { quantize } from '../quantize.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const WORK = path.join(HERE, '.work');
const OUT = path.join(ROOT, 'art-pilots/world-environment-v2');
const KEEP_WORK = process.argv.includes('--keep-work');

const ELEV_PX = 22;
const HEIGHT_PX = 32 * Math.SQRT2 * Math.cos(Math.PI / 6);
const ELEV_Z = ELEV_PX / HEIGHT_PX;
const MAX_ATLAS_DIM = 2048;

const MATERIAL_ROLES = {
  alpine_grass_a: ['mountain', 'primary'],
  alpine_grass_b: ['mountain', 'variant'],
  slate_rock: ['mountain', 'slope'],
  mountain_path: ['mountain', 'path'],
  valley_soil: ['mountain', 'forest'],
  alpine_frost_scree: ['mountain', 'shore'],
  meadow_grass_a: ['temperate', 'primary'],
  meadow_grass_b: ['temperate', 'variant'],
  forest_floor_a: ['temperate', 'forest'],
  forest_floor_b: ['temperate', 'forest'],
  dirt_path: ['temperate', 'path'],
  mud_bank: ['temperate', 'shore'],
  steppe_grass_a: ['steppe', 'primary'],
  steppe_grass_b: ['steppe', 'variant'],
  dry_earth: ['steppe', 'slope'],
  worn_track: ['steppe', 'path'],
  steppe_scree: ['steppe', 'shore'],
};

const SOURCE_BLEND_FOR_CAT = {
  material: 'source/ground_materials.blend',
  decal: 'source/ground_materials.blend',
  elevation: 'source/elevations_kit.blend',
  peak: 'source/elevations_kit.blend',
  boulder: 'source/elevations_kit.blend',
  vegetation: 'source/vegetation_biomes.blend',
  water: 'source/water_roads_bridges.blend',
  bank: 'source/water_roads_bridges.blend',
  road: 'source/water_roads_bridges.blend',
  bridge: 'source/water_roads_bridges.blend',
  skirt: 'source/water_roads_bridges.blend',
};

function cleanAlphaDust(img, minAlpha = 10) {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] < minAlpha) {
      d[i - 3] = 0;
      d[i - 2] = 0;
      d[i - 1] = 0;
      d[i] = 0;
    }
  }
}

function evenPad(img) {
  const w = img.w + (img.w % 2);
  const h = img.h + (img.h % 2);
  if (w === img.w && h === img.h) return img;
  const out = new Img(w, h);
  out.draw(img, 0, 0, img.w, img.h, 0, 0);
  return out;
}

function cropSprite(workSubdir, id) {
  const pngPath = path.join(WORK, workSubdir, `${id}.png`);
  const metaPath = path.join(WORK, workSubdir, `${id}_meta.json`);
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const raw = Img.read(pngPath);
  cleanAlphaDust(raw, 10);
  const bb = raw.bbox();
  if (!bb) throw new Error(`Empty sprite render: ${workSubdir}/${id}`);

  const pad = 2;
  const x0 = Math.max(0, bb.x - pad);
  const y0 = Math.max(0, bb.y - pad);
  const w = Math.min(raw.w - x0, bb.w + pad * 2);
  const h = Math.min(raw.h - y0, bb.h + pad * 2);

  const cropped = evenPad(raw.sub(x0, y0, w, h));
  const ax = Math.round((meta.ox - x0) * 10) / 10;
  const ay = Math.round((meta.oy - y0) * 10) / 10;
  return { id, img: cropped, ax, ay, meta };
}

/** Shelf-pack cropped sprites into a clean GPU-friendly atlas (even coords, 2px gutter). */
function packAtlas(atlasId, relFile, items) {
  const gutter = 4;
  // Sort tallest first for tight shelf efficiency
  const sorted = [...items].sort((a, b) => b.img.h - a.img.h || b.img.w - a.img.w);
  const maxWidth = 1536;

  let curX = gutter;
  let curY = gutter;
  let shelfH = 0;
  let usedW = 0;
  const placements = [];

  for (const item of sorted) {
    if (curX + item.img.w + gutter > maxWidth) {
      curX = gutter;
      curY += shelfH + gutter;
      // Ensure even row Y so .lo.png divide-by-2 aligns cleanly
      if (curY % 2 !== 0) curY++;
      shelfH = 0;
    }
    if (curX % 2 !== 0) curX++;
    placements.push({ item, x: curX, y: curY });
    curX += item.img.w + gutter;
    usedW = Math.max(usedW, curX);
    shelfH = Math.max(shelfH, item.img.h);
  }

  let atlasW = Math.max(2, usedW);
  let atlasH = Math.max(2, curY + shelfH + gutter);
  if (atlasW % 2 !== 0) atlasW++;
  if (atlasH % 2 !== 0) atlasH++;
  if (atlasW > MAX_ATLAS_DIM || atlasH > MAX_ATLAS_DIM) {
    throw new Error(`Atlas ${atlasId} exceeds ${MAX_ATLAS_DIM}px limit: ${atlasW}x${atlasH}`);
  }

  const sheet = new Img(atlasW, atlasH);
  const spriteDefs = {};
  for (const { item, x, y } of placements) {
    sheet.draw(item.img, 0, 0, item.img.w, item.img.h, x, y);
    spriteDefs[item.id] = {
      id: item.id,
      atlas: atlasId,
      biome: item.meta.biome,
      category: item.meta.category,
      x,
      y,
      w: item.img.w,
      h: item.img.h,
      ax: item.ax,
      ay: item.ay,
      tiles: item.meta.tiles,
      elevLevels: item.meta.elevLevels ?? 0,
      anchorMode: item.meta.anchorMode ?? 'ground_center',
      sourceBlend: SOURCE_BLEND_FOR_CAT[item.meta.category] ?? 'source/elevations_kit.blend',
    };
  }

  const qSheet = quantize(sheet, 255);
  const fullPath = path.join(OUT, relFile);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  qSheet.write(fullPath);

  const loFile = loName(relFile);
  const loSheet = quantize(shrink(qSheet, 2), 255);
  loSheet.write(path.join(OUT, loFile));

  const fullBytes = fs.statSync(fullPath).size;
  const loBytes = fs.statSync(path.join(OUT, loFile)).size;
  console.log(`  atlas ${atlasId}: ${atlasW}x${atlasH} (${(fullBytes / 1024).toFixed(1)} KB) | lo ${loSheet.w}x${loSheet.h} (${(loBytes / 1024).toFixed(1)} KB) | ${items.length} sprites`);

  return {
    atlasDef: { id: atlasId, file: relFile, lo: loFile, w: atlasW, h: atlasH },
    spriteDefs,
    fullBytes,
    loBytes,
    fullPixels: atlasW * atlasH,
    loPixels: loSheet.w * loSheet.h,
  };
}

function collectMetaIds(subdir) {
  const dir = path.join(WORK, subdir);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('_meta.json'))
    .map((f) => f.replace(/_meta\.json$/, ''))
    .sort();
}

function main() {
  if (!fs.existsSync(WORK)) {
    throw new Error(`Missing render work directory: ${WORK}. Run Blender scripts first.`);
  }

  console.log('Packing World Environment 2.0 materials & water tiles...');
  const materials = {};
  let totalMaterialsBytes = 0;
  let totalLoBytes = 0;
  let fullMatPixels = 0;
  let loMatPixels = 0;

  fs.mkdirSync(path.join(OUT, 'materials'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'water'), { recursive: true });

  for (const [id, [biome, role]] of Object.entries(MATERIAL_ROLES)) {
    const src = path.join(WORK, 'materials', `${id}.png`);
    const img = quantize(Img.read(src), 255);
    const rel = `materials/${id}.png`;
    const loRel = loName(rel);
    img.write(path.join(OUT, rel));
    const loImg = quantize(shrink(img, 2), 255);
    loImg.write(path.join(OUT, loRel));

    const fSize = fs.statSync(path.join(OUT, rel)).size;
    const lSize = fs.statSync(path.join(OUT, loRel)).size;
    totalMaterialsBytes += fSize;
    totalLoBytes += lSize;
    fullMatPixels += img.w * img.h;
    loMatPixels += loImg.w * loImg.h;

    materials[id] = {
      id,
      biome,
      role,
      file: rel,
      lo: loRel,
      w: img.w,
      h: img.h,
      seamless: true,
    };
  }

  const waterAnims = {};
  for (const kind of ['water_calm', 'water_stream']) {
    const frames = [];
    const loFrames = [];
    let w = 256;
    let h = 256;
    for (let f = 0; f < 3; f++) {
      const id = `${kind}_${f}`;
      const img = quantize(Img.read(path.join(WORK, 'water_roads', `${id}.png`)), 255);
      w = img.w;
      h = img.h;
      const rel = `water/${id}.png`;
      const loRel = loName(rel);
      img.write(path.join(OUT, rel));
      const loImg = quantize(shrink(img, 2), 255);
      loImg.write(path.join(OUT, loRel));

      totalMaterialsBytes += fs.statSync(path.join(OUT, rel)).size;
      totalLoBytes += fs.statSync(path.join(OUT, loRel)).size;
      fullMatPixels += img.w * img.h;
      loMatPixels += loImg.w * loImg.h;

      frames.push(rel);
      loFrames.push(loRel);
    }
    waterAnims[kind] = { id: kind, fps: kind === 'water_stream' ? 5 : 3, frames, loFrames, w, h };
  }

  console.log('Cropping & packing isometric atlases...');
  const elevItems = collectMetaIds('elevations').map((id) => cropSprite('elevations', id));
  const vegItems = collectMetaIds('vegetation').map((id) => cropSprite('vegetation', id));
  const wrIds = collectMetaIds('water_roads');
  const roadBridgeItems = wrIds.filter((id) => !id.startsWith('skirt_')).map((id) => cropSprite('water_roads', id));
  const decalSkirtItems = [
    ...collectMetaIds('materials').map((id) => cropSprite('materials', id)),
    ...wrIds.filter((id) => id.startsWith('skirt_')).map((id) => cropSprite('water_roads', id)),
  ];

  const packed = [
    packAtlas('elevations', 'atlases/elevations.png', elevItems),
    packAtlas('vegetation', 'atlases/vegetation.png', vegItems),
    packAtlas('roads-bridges', 'atlases/roads-bridges.png', roadBridgeItems),
    packAtlas('decals-skirts', 'atlases/decals-skirts.png', decalSkirtItems),
  ];

  const atlases = {};
  const sprites = {};
  let totalAtlasesBytes = 0;
  let fullAtlasPixels = 0;
  let loAtlasPixels = 0;

  for (const p of packed) {
    atlases[p.atlasDef.id] = p.atlasDef;
    Object.assign(sprites, p.spriteDefs);
    totalAtlasesBytes += p.fullBytes;
    totalLoBytes += p.loBytes;
    fullAtlasPixels += p.fullPixels;
    loAtlasPixels += p.loPixels;
  }

  const totalPackedBytes = totalMaterialsBytes + totalAtlasesBytes + totalLoBytes;
  const manifest = {
    v: 2,
    projection: {
      tileW: 64,
      tileH: 32,
      elevPx: ELEV_PX,
      heightPx: Math.round(HEIGHT_PX * 1_000_000) / 1_000_000,
      elevZ: Math.round(ELEV_Z * 1_000_000) / 1_000_000,
      sunDirection: [-0.35, -0.55, 0.9],
    },
    biomes: {
      mountain: {
        label: 'Mountain Pass',
        primaryGround: ['alpine_grass_a', 'alpine_grass_b', 'valley_soil'],
        slopeMaterial: 'slate_rock',
        pathMaterial: 'mountain_path',
        waterKind: 'water_stream',
        ambientTint: '#dce6f2',
      },
      temperate: {
        label: 'Temperate Forest',
        primaryGround: ['meadow_grass_a', 'meadow_grass_b', 'forest_floor_a'],
        slopeMaterial: 'forest_floor_b',
        pathMaterial: 'dirt_path',
        waterKind: 'water_stream',
        ambientTint: '#eef4e6',
      },
      steppe: {
        label: 'Eurasian Steppe',
        primaryGround: ['steppe_grass_a', 'steppe_grass_b', 'dry_earth'],
        slopeMaterial: 'steppe_scree',
        pathMaterial: 'worn_track',
        waterKind: 'water_calm',
        ambientTint: '#f7efe0',
      },
    },
    materials,
    waterAnims,
    atlases,
    sprites,
    lodPolicy: [
      { quality: 'low', useLoAtlases: true, useLoMaterials: true, animateWater: false, enableGroundDecals: false, enableBuildingSkirts: false, maxDrawScale: 0.5 },
      { quality: 'medium', useLoAtlases: true, useLoMaterials: false, animateWater: true, enableGroundDecals: true, enableBuildingSkirts: true, maxDrawScale: 0.65 },
      { quality: 'high', useLoAtlases: false, useLoMaterials: false, animateWater: true, enableGroundDecals: true, enableBuildingSkirts: true, maxDrawScale: 1.0 },
    ],
    stats: {
      totalPackedBytes,
      totalMaterialsBytes,
      totalAtlasesBytes,
      totalLoBytes,
      decodedFullVramBytes: (fullMatPixels + fullAtlasPixels) * 4,
      decodedLoVramBytes: (loMatPixels + loAtlasPixels) * 4,
    },
  };

  fs.mkdirSync(path.join(OUT, 'manifest'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'manifest/terrain-v2.json'), JSON.stringify(manifest, null, 2));

  const credits = {
    v: 1,
    items: {
      'ce:world-env-v2': {
        pack: 'ce-world-environment-v2',
        title: 'Classroom Empires World Environment 2.0 (original procedural 3D terrain & biome assets)',
        authors: ['Classroom Empires Technical Art Team'],
        licenses: normalizeLicenses(['CC0 1.0']),
        urls: ['https://creativecommons.org/publicdomain/zero/1.0/'],
        notes: 'Original procedural 3D PBR terrain materials, cliffs, peaks, vegetation, water tiles, roads, and bridges modeled and rendered in Blender 5.2 Cycles.',
      },
      'ce:reference-sprites-note': {
        pack: 'ce-official-references',
        title: 'Read-only official reference sprites (buildings, units, legacy trees)',
        authors: ['Unknown Horizons contributors', '0 A.D. / Wildfire Games', 'OpenGameArt contributors'],
        licenses: normalizeLicenses(['CC-BY-SA 3.0', 'GPL 2.0+']),
        urls: ['https://github.com/unknown-horizons/unknown-horizons', 'https://play0ad.com/'],
        notes: 'Referenced read-only from client/public/art/ in comparison scenes; see client/public/art/LICENSE.txt.',
      },
    },
  };
  const outLicense = sheetLicense([credits.items['ce:world-env-v2'].licenses]);
  credits.generatedBundleLicense = outLicense;
  fs.writeFileSync(path.join(OUT, 'manifest/credits.json'), JSON.stringify(credits, null, 2));

  if (!KEEP_WORK) {
    fs.rmSync(WORK, { recursive: true, force: true });
  }

  console.log(`\nManifest written: manifest/terrain-v2.json`);
  console.log(`Total disk footprint: ${(totalPackedBytes / 1024).toFixed(1)} KB (Full=${((totalMaterialsBytes + totalAtlasesBytes) / 1024).toFixed(1)} KB, Lo=${(totalLoBytes / 1024).toFixed(1)} KB)`);
  console.log(`Decoded VRAM: Full=${(manifest.stats.decodedFullVramBytes / 1048576).toFixed(2)} MB | Lo=${(manifest.stats.decodedLoVramBytes / 1048576).toFixed(2)} MB`);
  console.log(`License verified: ${outLicense}`);
}

main();
