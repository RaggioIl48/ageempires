/**
 * World Environment 2.0 — Interactive 3-Biome Comparison Viewer
 *
 * Pure Canvas 2D renderer mirroring Classroom Empires' exact projection:
 *   TILE_W = 64, TILE_H = 32, ELEV_PX = 22
 *   worldToPx(x, y) = { px: (x - y) * 32, py: (x + y) * 16 - heightAt(x, y) * 22 }
 *
 * Compares Legacy v1 terrain (port of client/src/terrainRender.ts + drawMountain)
 * against World Environment 2.0 (seamless PBR material projection + 3D Blender kit).
 */

const TILE_W = 64;
const TILE_H = 32;
const ELEV_PX = 22;
const MAX_LEVEL = 3;
const BAKE_TOP = MAX_LEVEL * ELEV_PX + 8;

const TILE_GRASS = 0;
const TILE_WATER = 1;
const TILE_MOUNTAIN = 2;

const MAP_SIZE = 28;

// ---------- Deterministic Noise & Terrain Helpers ----------

function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm(x, y) {
  return smoothNoise(x, y) * 0.65 + smoothNoise(x * 2.13 + 7.1, y * 2.13 - 3.7) * 0.35;
}

class HeightField {
  constructor(size, levels) {
    this.size = size;
    this.levels = levels;
    const n = size + 1;
    this.corners = new Float32Array(n * n);
    for (let cy = 0; cy <= size; cy++) {
      for (let cx = 0; cx <= size; cx++) {
        let sum = 0;
        let k = 0;
        for (const [tx, ty] of [
          [cx - 1, cy - 1],
          [cx, cy - 1],
          [cx - 1, cy],
          [cx, cy],
        ]) {
          if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
          sum += levels[ty * size + tx];
          k++;
        }
        this.corners[cy * n + cx] = k ? sum / k : 0;
      }
    }
  }

  at(x, y) {
    const s = this.size;
    x = Math.min(s, Math.max(0, x));
    y = Math.min(s, Math.max(0, y));
    const tx = Math.min(s - 1, Math.floor(x));
    const ty = Math.min(s - 1, Math.floor(y));
    const fx = x - tx;
    const fy = y - ty;
    const n = s + 1;
    const c = this.corners;
    const h00 = c[ty * n + tx];
    const h10 = c[ty * n + tx + 1];
    const h01 = c[(ty + 1) * n + tx];
    const h11 = c[(ty + 1) * n + tx + 1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy;
  }

  level(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return 0;
    return this.levels[ty * this.size + tx];
  }
}

function worldToPx(heightField, x, y, extraZ = 0) {
  const h = heightField ? heightField.at(x, y) : 0;
  return {
    px: (x - y) * (TILE_W / 2),
    py: (x + y) * (TILE_H / 2) - (h + extraZ) * ELEV_PX,
  };
}

function worldToPxAtLevel(x, y, level) {
  return {
    px: (x - y) * (TILE_W / 2),
    py: (x + y) * (TILE_H / 2) - level * ELEV_PX,
  };
}

// ---------- Reproducible 28x28 Biome Scenarios ----------

function createEmptyGrid() {
  const n = MAP_SIZE;
  return {
    size: n,
    tiles: new Uint8Array(n * n),
    levels: new Uint8Array(n * n),
    roads: new Uint8Array(n * n), // 1=ne, 2=nw, 3=cross, 4=slope_se, 5=slope_sw
    bridges: [],
    peaks: [],
    boulders: [],
    trees: [],
    decals: [],
    buildings: [],
    units: [],
    tacticalTags: [],
    legacyTrees: [],
  };
}

function buildMountainScenario() {
  const s = createEmptyGrid();
  const n = s.size;
  const idx = (x, y) => y * n + x;

  // Base elevation: twin elevated flanks + strategic central pass plateau (level 1..3)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // High NW bastion plateau (levels 1-2)
      if (x >= 4 && x <= 11 && y >= 5 && y <= 12) s.levels[idx(x, y)] = 2;
      else if (x >= 3 && x <= 12 && y >= 4 && y <= 13) s.levels[idx(x, y)] = 1;

      // Southern overlook ridge (level 1-2)
      if (x >= 16 && x <= 23 && y >= 15 && y <= 23) s.levels[idx(x, y)] = 2;
      else if (x >= 15 && x <= 24 && y >= 14 && y <= 24) s.levels[idx(x, y)] = 1;

      // Flanking alpine ridges (level 3)
      if ((x <= 3 && y >= 15) || (x >= 21 && y <= 6)) s.levels[idx(x, y)] = 3;
      else if ((x <= 5 && y >= 14) || (x >= 19 && y <= 8)) s.levels[idx(x, y)] = Math.max(s.levels[idx(x, y)], 2);
    }
  }

  // Mountain gorge stream cutting diagonally across center-east (water in level 0)
  for (let k = 0; k < n; k++) {
    const wx = Math.round(14 + Math.sin(k * 0.25) * 1.4);
    for (let dx = -1; dx <= 0; dx++) {
      const tx = wx + dx;
      if (tx >= 0 && tx < n) {
        s.tiles[idx(tx, k)] = TILE_WATER;
        s.levels[idx(tx, k)] = 0;
      }
    }
  }

  // Carve pass approach & bridge crossing around y=13
  for (let x = 11; x <= 16; x++) {
    for (let y = 12; y <= 14; y++) {
      if (x === 13 || x === 14) {
        s.tiles[idx(x, y)] = TILE_WATER;
        s.levels[idx(x, y)] = 0;
      } else {
        s.tiles[idx(x, y)] = TILE_GRASS;
        s.levels[idx(x, y)] = x <= 12 && y <= 13 ? 1 : 0;
      }
    }
  }
  // Keep x=12, y=13 as level 0 landing right at bridge west abutment; x=11, y=13 as ramp N1->N0
  s.levels[idx(12, 13)] = 0;
  s.levels[idx(12, 12)] = 1;
  s.levels[idx(12, 14)] = 0;

  // Impassable mountain tiles around flanks
  const peakCoords = [
    [2, 18, 'peak_alpine_0'],
    [3, 22, 'peak_alpine_1'],
    [23, 3, 'peak_alpine_2'],
    [20, 4, 'peak_alpine_0'],
    [6, 23, 'peak_alpine_1'],
    [24, 9, 'peak_alpine_2'],
  ];
  for (const [px, py, sprite] of peakCoords) {
    s.tiles[idx(px, py)] = TILE_MOUNTAIN;
    s.tiles[idx(px + 1, py)] = TILE_MOUNTAIN;
    s.tiles[idx(px, py + 1)] = TILE_MOUNTAIN;
    s.peaks.push({ tx: px, ty: py, sprite });
  }

  // Stone bridge across the alpine gorge stream (spanning x=13..15 at y=13.5)
  s.bridges.push({ tx: 14.0, ty: 13.5, sprite: 'bridge_stone_nw', level: 0.05 });

  // Ascending stone road through the pass along y=13
  for (let x = 9; x <= 20; x++) {
    if (x === 13 || x === 14) continue;
    if (x === 11) s.roads[idx(x, 13)] = 4; // slope_se descending N1 -> N0
    else s.roads[idx(x, 13)] = 2; // nw-se axis along X
  }
  for (let y = 10; y <= 13; y++) s.roads[idx(10, y)] = 1;
  for (let y = 13; y <= 19; y++) s.roads[idx(18, y)] = 1;

  // Boulders & gravel decals
  const boulderSpots = [
    [11, 15, 'boulder_alpine_0'],
    [16, 11, 'boulder_alpine_1'],
    [15, 17, 'boulder_alpine_0'],
    [6, 15, 'boulder_alpine_1'],
    [19, 12, 'boulder_alpine_0'],
    [9, 17, 'boulder_alpine_1'],
  ];
  for (const [tx, ty, sprite] of boulderSpots) s.boulders.push({ tx, ty, sprite });

  for (const [tx, ty] of [[11, 12], [16, 15], [8, 14], [19, 15], [10, 16]]) {
    s.decals.push({ tx, ty, sprite: 'decal_gravel_patch' });
  }

  // Alpine conifers framing the pass without obscuring the bridge/choke
  const treeSpots = [
    [4, 4, 'alpine_fir_tall_0'], [5, 5, 'alpine_fir_tall_1'], [3, 9, 'alpine_fir_med_0'],
    [5, 16, 'alpine_fir_tall_0'], [7, 18, 'alpine_fir_tall_1'], [8, 20, 'alpine_fir_med_0'],
    [10, 21, 'alpine_pine_stunted_0'], [17, 6, 'alpine_fir_tall_0'], [18, 8, 'alpine_fir_tall_1'],
    [16, 9, 'alpine_fir_med_0'], [22, 13, 'alpine_fir_tall_0'], [23, 15, 'alpine_fir_tall_1'],
    [24, 18, 'alpine_fir_med_0'], [12, 6, 'alpine_fir_tall_1'], [11, 7, 'alpine_heather_0'],
    [16, 19, 'alpine_heather_1'], [12, 18, 'alpine_heather_0'], [19, 11, 'alpine_pine_stunted_0'],
  ];
  for (const [tx, ty, sprite] of treeSpots) {
    s.trees.push({ tx, ty, sprite });
    s.legacyTrees.push({ tx, ty, species: 4 });
  }

  // Official reference buildings (Roman mountain fortress overlooking pass)
  s.buildings.push(
    { tx: 6, ty: 7, size: 3, sprite: 'city-romans-town_center', skirt: 'skirt_stone_3x3', label: 'Roman Forum' },
    { tx: 6, ty: 10, size: 2, sprite: 'city-romans-barracks', skirt: 'skirt_dirt_2x2', label: 'Barracks' },
  );

  // Reference units: high-ground archers + legionaries holding the pass + vanguard crossing bridge
  s.units.push(
    { x: 10.2, y: 11.4, sheet: 'romans-archer-3d', dir: 1, selected: true },
    { x: 11.0, y: 11.6, sheet: 'romans-archer-3d', dir: 1, selected: true },
    { x: 10.6, y: 12.4, sheet: 'romans-archer-3d', dir: 1, selected: true },
    { x: 12.1, y: 13.3, sheet: 'pilot-romans-legionary-3d', dir: 1, selected: true },
    { x: 12.6, y: 13.8, sheet: 'pilot-romans-legionary-3d', dir: 1, selected: true },
    { x: 14.0, y: 13.5, sheet: 'pilot-romans-legionary-3d', dir: 1, selected: false, extraZ: 0.24 },
    { x: 17.5, y: 13.4, sheet: 'pilot-romans-legionary-3d', dir: 5, selected: false },
    { x: 18.2, y: 14.1, sheet: 'pilot-romans-legionary-3d', dir: 5, selected: false },
  );

  s.tacticalTags.push(
    { x: 8.5, y: 8.5, text: 'Meseta Alta (N2)', sub: 'Visibilidad dominante' },
    { x: 14.0, y: 13.5, text: 'Puente de Piedra', sub: 'Paso estrecho' },
    { x: 11.5, y: 13.3, text: 'Rampa Ascendente', sub: 'N0 → N1' },
    { x: 3.0, y: 19.0, text: 'Cumbres (N3)', sub: 'Flanco bloqueado' },
  );

  return {
    id: 'mountain',
    title: 'Escenario C — Montaña y Paso Estratégico ("Paso del Águila")',
    desc: 'Desfiladero de altura (N0–N3), acantilados de pizarra, rampa transitable, puente de piedra y posición elevada para Tactical Warfare 2.0.',
    ...s,
    heightField: new HeightField(n, s.levels),
  };
}

function buildTemperateScenario() {
  const s = createEmptyGrid();
  const n = s.size;
  const idx = (x, y) => y * n + x;

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // Gentle rolling hillside in NE and SW
      if (Math.hypot(x - 7, y - 8) < 5.5) s.levels[idx(x, y)] = 1;
      if (Math.hypot(x - 7, y - 8) < 2.8) s.levels[idx(x, y)] = 2;
      if (Math.hypot(x - 21, y - 19) < 5.0) s.levels[idx(x, y)] = 1;
    }
  }

  // Winding forest brook (2 tiles wide so zero diagonal checkerboard water diamonds appear)
  for (let k = 0; k < n; k++) {
    const wy = Math.round(13 + Math.sin(k * 0.30) * 1.3);
    for (let dy = 0; dy <= 1; dy++) {
      const ty = wy + dy;
      if (ty >= 0 && ty < n) {
        s.tiles[idx(k, ty)] = TILE_WATER;
        s.levels[idx(k, ty)] = 0;
      }
    }
  }
  s.tiles[idx(13, 13)] = TILE_WATER;
  s.tiles[idx(13, 14)] = TILE_WATER;

  // Timber bridge across brook
  s.bridges.push({ tx: 13.5, ty: 14.0, sprite: 'bridge_timber_ne', level: 0.05 });

  // Winding dirt road
  for (let y = 8; y <= 21; y++) {
    if (y === 13 || y === 14) continue;
    s.roads[idx(13, y)] = 1;
  }
  for (let x = 8; x <= 13; x++) s.roads[idx(x, 10)] = 2;
  s.roads[idx(13, 10)] = 3; // crossroad
  for (let x = 13; x <= 19; x++) s.roads[idx(x, 17)] = 2;

  // Mossy boulders & peak outcrop
  s.tiles[idx(3, 20)] = TILE_MOUNTAIN;
  s.peaks.push({ tx: 3, ty: 20, sprite: 'peak_temperate_0' });
  for (const [tx, ty, sp] of [
    [11, 15, 'boulder_mossy_0'], [16, 11, 'boulder_mossy_1'], [9, 19, 'boulder_mossy_0'], [20, 14, 'boulder_mossy_1'],
  ]) s.boulders.push({ tx, ty, sprite: sp });

  for (const [tx, ty, sp] of [
    [16, 8, 'decal_fallen_leaves'], [18, 9, 'decal_fallen_leaves'], [10, 17, 'decal_fallen_leaves'],
    [8, 12, 'decal_wildflowers'], [15, 16, 'decal_wildflowers'], [19, 19, 'decal_wildflowers'],
  ]) s.decals.push({ tx, ty, sprite: sp });

  // Dense + scattered mixed European forest (oaks, beeches, birches, spruces, berries, ferns)
  const species = [
    'oak_tall_0', 'oak_tall_1', 'beech_med_0', 'birch_tall_0', 'spruce_tall_0',
    'forest_bush_0', 'berry_bush_0', 'fern_cluster_0',
  ];
  const groveCenters = [
    [18, 7], [19, 9], [17, 10], [21, 8], [22, 10], [20, 6], [23, 7],
    [6, 17], [8, 18], [7, 20], [10, 20], [5, 19], [9, 22], [11, 22],
    [16, 21], [19, 22], [22, 20], [15, 6], [4, 12],
  ];
  groveCenters.forEach(([tx, ty], i) => {
    const sp = species[i % 5];
    s.trees.push({ tx, ty, sprite: sp });
    s.legacyTrees.push({ tx, ty, species: i % 8 });
  });
  for (const [tx, ty, sp] of [
    [15, 9, 'berry_bush_0'], [16, 10, 'berry_bush_0'], [9, 16, 'forest_bush_0'],
    [18, 11, 'fern_cluster_0'], [7, 16, 'fern_cluster_0'], [20, 12, 'forest_bush_0'],
  ]) s.trees.push({ tx, ty, sprite: sp });

  s.buildings.push(
    { tx: 6, ty: 7, size: 3, sprite: 'city-gauls-town_center', skirt: 'skirt_dirt_2x2', label: 'Town Center' },
    { tx: 10, ty: 7, size: 2, sprite: 'city-gauls-house', skirt: 'skirt_dirt_2x2', label: 'House' },
  );

  s.units.push(
    { x: 12.6, y: 11.4, sheet: 'gauls-swordsman-3d', dir: 0, selected: true },
    { x: 13.4, y: 11.4, sheet: 'gauls-swordsman-3d', dir: 0, selected: true },
    { x: 13.5, y: 13.5, sheet: 'gauls-swordsman-3d', dir: 0, selected: true, extraZ: 0.08 },
    { x: 14.3, y: 15.8, sheet: 'gauls-swordsman-3d', dir: 7, selected: false },
    { x: 15.0, y: 16.4, sheet: 'romans-archer-3d', dir: 7, selected: false },
  );

  s.tacticalTags.push(
    { x: 19.0, y: 8.5, text: 'Bosque Denso', sub: 'Cobertura visual / hojarasca' },
    { x: 13.5, y: 13.5, text: 'Puente de Madera', sub: 'Cruce de arroyo' },
    { x: 7.0, y: 8.0, text: 'Colina Suave (N2)', sub: 'Asentamiento rural' },
  );

  return {
    id: 'temperate',
    title: 'Escenario A — Bosque Templado ("Bosque de Robledal")',
    desc: 'Praderas verdes, arboleda mixta de robles, hayas, abedules y abetos, suelo forestal con hojarasca, arroyo y puente de madera.',
    ...s,
    heightField: new HeightField(n, s.levels),
  };
}

function buildSteppeScenario() {
  const s = createEmptyGrid();
  const n = s.size;
  const idx = (x, y) => y * n + x;

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // Broad sweeping steppe swell (gentle level 1 plateau, wide open cavalry plain)
      if (Math.hypot(x - 6, y - 10) < 6.2) s.levels[idx(x, y)] = 1;
      if (Math.hypot(x - 21, y - 18) < 5.5) s.levels[idx(x, y)] = 1;
      if (Math.hypot(x - 22, y - 19) < 2.6) s.levels[idx(x, y)] = 2;
    }
  }

  // Small steppe watering hole / oasis pond in SE
  for (let y = 21; y <= 24; y++) {
    for (let x = 8; x <= 11; x++) {
      if (Math.hypot(x - 9.5, y - 22.5) < 2.1) {
        s.tiles[idx(x, y)] = TILE_WATER;
        s.levels[idx(x, y)] = 0;
      }
    }
  }

  // Worn caravan track across open plain
  for (let k = 4; k <= 23; k++) {
    const ty = Math.round(13 + Math.sin(k * 0.22) * 1.1);
    s.roads[idx(k, ty)] = 2;
  }
  for (let y = 10; y <= 14; y++) s.roads[idx(9, y)] = 1;

  // Sandstone crag & steppe boulders
  s.tiles[idx(22, 6)] = TILE_MOUNTAIN;
  s.peaks.push({ tx: 22, ty: 6, sprite: 'peak_steppe_0' });
  for (const [tx, ty, sp] of [
    [19, 8, 'boulder_steppe_0'], [20, 10, 'boulder_steppe_1'], [5, 19, 'boulder_steppe_0'], [15, 20, 'boulder_steppe_1'],
  ]) s.boulders.push({ tx, ty, sprite: sp });

  for (const [tx, ty] of [[12, 11], [15, 15], [18, 13], [11, 18], [20, 16]]) {
    s.decals.push({ tx, ty, sprite: 'decal_dry_cracks' });
  }

  // Sparse wind-bent elms, scrub & feather grass (preserving open cavalry lines)
  for (const [tx, ty, sp] of [
    [4, 7, 'steppe_elm_0'], [12, 20, 'steppe_elm_1'], [18, 5, 'steppe_elm_0'],
    [7, 17, 'steppe_scrub_0'], [14, 9, 'steppe_scrub_1'], [16, 17, 'steppe_scrub_0'],
    [20, 13, 'steppe_scrub_1'], [10, 15, 'feather_grass_0'], [13, 12, 'feather_grass_1'],
    [17, 14, 'feather_grass_0'], [15, 8, 'feather_grass_1'], [8, 20, 'feather_grass_0'],
  ]) {
    s.trees.push({ tx, ty, sprite: sp });
    if (sp.startsWith('steppe_elm')) s.legacyTrees.push({ tx, ty, species: 0 });
  }

  s.buildings.push(
    { tx: 5, ty: 8, size: 3, sprite: 'city-mongols-town_center', skirt: 'skirt_steppe_3x3', label: 'Khan Camp' },
    { tx: 9, ty: 8, size: 2, sprite: 'city-mongols-stable', skirt: 'skirt_dirt_2x2', label: 'Stable' },
  );

  // Cavalry formation sweeping across the open steppe
  s.units.push(
    { x: 13.0, y: 13.2, sheet: 'mongols-keshig-3d', dir: 2, selected: true },
    { x: 13.6, y: 14.3, sheet: 'mongols-keshig-3d', dir: 2, selected: true },
    { x: 14.2, y: 15.4, sheet: 'mongols-keshig-3d', dir: 2, selected: true },
    { x: 15.2, y: 12.8, sheet: 'mongols-horse_archer-3d', dir: 2, selected: true },
    { x: 15.8, y: 13.9, sheet: 'mongols-horse_archer-3d', dir: 2, selected: true },
    { x: 16.4, y: 15.0, sheet: 'mongols-horse_archer-3d', dir: 2, selected: false },
  );

  s.tacticalTags.push(
    { x: 14.5, y: 14.0, text: 'Llanura Abierta', sub: 'Despliegue natural de caballería' },
    { x: 21.5, y: 18.5, text: 'Loma Esteparia (N2)', sub: 'Terreno pedregoso / visibilidad' },
    { x: 9.5, y: 22.5, text: 'Aguada', sub: 'Orilla arenosa' },
  );

  return {
    id: 'steppe',
    title: 'Escenario B — Estepa Euroasiática ("Llanura de la Estepa")',
    desc: 'Pastizales ocres y oliváceos, huellas de tránsito, crestas áridas y vegetación baja que respeta la legibilidad de la caballería.',
    ...s,
    heightField: new HeightField(n, s.levels),
  };
}

// ---------- Asset Loading ----------

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

function getPixels(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
}

async function loadAllAssets() {
  const [manifest, unitsMeta, buildingsMeta] = await Promise.all([
    fetch('../manifest/terrain-v2.json').then((r) => r.json()),
    fetch('../../../client/public/art/units.json').then((r) => r.json()).catch(() => null),
    fetch('../../../client/public/art/buildings.json').then((r) => r.json()).catch(() => null),
  ]);

  const atlases = {};
  for (const [id, def] of Object.entries(manifest.atlases)) {
    atlases[id] = await loadImg(`../${def.file}`);
  }

  const matPixels = {};
  for (const [id, def] of Object.entries(manifest.materials)) {
    const img = await loadImg(`../${def.file}`);
    matPixels[id] = getPixels(img);
  }

  const waterPixels = { water_calm: [], water_stream: [] };
  for (const kind of ['water_calm', 'water_stream']) {
    for (const rel of manifest.waterAnims[kind].frames) {
      const img = await loadImg(`../${rel}`);
      waterPixels[kind].push(getPixels(img));
    }
  }

  const refBuildings = {};
  if (buildingsMeta) {
    const needed = [
      'city-romans-town_center', 'city-romans-barracks',
      'city-gauls-town_center', 'city-gauls-house',
      'city-mongols-town_center', 'city-mongols-stable',
      'tree-maple0-4', 'tree-spruce0-4', 'tree-birch0-4', 'tree-maple1-4', 'tree-spruce1-4',
      'tree-maple2-4', 'tree-tupelo0-4', 'tree-tupelo1-4',
    ];
    await Promise.all(
      needed.map(async (id) => {
        const sp = buildingsMeta.sprites[id];
        if (!sp) return;
        try {
          refBuildings[id] = { meta: sp, img: await loadImg(`../../../client/public/art/${sp.file}`) };
        } catch { /* optional fallback */ }
      }),
    );
  }

  const refUnits = {};
  if (unitsMeta) {
    const needed = [
      'pilot-romans-legionary-3d', 'romans-archer-3d',
      'gauls-swordsman-3d', 'mongols-horse_archer-3d', 'mongols-keshig-3d',
    ];
    await Promise.all(
      needed.map(async (id) => {
        const sh = unitsMeta.sheets[id];
        if (!sh) return;
        try {
          const file = sh.lo || sh.file;
          refUnits[id] = { meta: sh, img: await loadImg(`../../../client/public/art/${file}`), q: sh.lo ? 0.5 : 1.0 };
        } catch { /* optional fallback */ }
      }),
    );
  }

  return { manifest, atlases, matPixels, waterPixels, refBuildings, refUnits };
}

// ---------- Legacy v1 Terrain Baker (faithful port of client/src/terrainRender.ts) ----------

function bakeLegacyTerrain(sc, tex = 8, bakeScale = 0.75) {
  const n = sc.size;
  const flatCanvas = document.createElement('canvas');
  flatCanvas.width = flatCanvas.height = n * tex;
  const fCtx = flatCanvas.getContext('2d');
  const fImg = fCtx.createImageData(n * tex, n * tex);
  const d = fImg.data;
  const kindAt = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? -1 : sc.tiles[y * n + x]);

  for (let ty = 0; ty < n; ty++) {
    for (let tx = 0; tx < n; tx++) {
      const kind = sc.tiles[ty * n + tx];
      const waterN = kindAt(tx, ty - 1) === TILE_WATER;
      const waterS = kindAt(tx, ty + 1) === TILE_WATER;
      const waterW = kindAt(tx - 1, ty) === TILE_WATER;
      const waterE = kindAt(tx + 1, ty) === TILE_WATER;
      const landN = !waterN && kindAt(tx, ty - 1) >= 0;
      const landS = !waterS && kindAt(tx, ty + 1) >= 0;
      const landW = !waterW && kindAt(tx - 1, ty) >= 0;
      const landE = !waterE && kindAt(tx + 1, ty) >= 0;

      for (let v = 0; v < tex; v++) {
        const fv = (v + 0.5) / tex;
        for (let u = 0; u < tex; u++) {
          const fu = (u + 0.5) / tex;
          const wx = tx + fu;
          const wy = ty + fv;
          const gx = tx * tex + u;
          const gy = ty * tex + v;
          const r = hash(gx, gy);
          const macro = smoothNoise(wx * 0.22, wy * 0.22);
          const micro = smoothNoise(wx * 0.85, wy * 0.85);
          let rC, gC, bC;
          if (kind === TILE_WATER) {
            let shore = 2;
            if (landN) shore = Math.min(shore, fv);
            if (landS) shore = Math.min(shore, 1 - fv);
            if (landW) shore = Math.min(shore, fu);
            if (landE) shore = Math.min(shore, 1 - fu);
            if (shore < 0.16) { rC = 104 + macro * 14; gC = 172 + macro * 14; bC = 196; }
            else if (shore < 0.55) { const t = (shore - 0.16) / 0.39; rC = 76 * (1 - t) + 42 * t; gC = 144 * (1 - t) + 104 * t; bC = 182 * (1 - t) + 162 * t; }
            else { rC = 34 + macro * 12; gC = 84 + macro * 18; bC = 144 + macro * 18; }
          } else if (kind === TILE_MOUNTAIN) {
            rC = 104 + micro * 18 + r * 14;
            gC = 97 + micro * 18 + r * 12;
            bC = 88 + micro * 18 + r * 10;
          } else {
            let beach = 2;
            if (waterN) beach = Math.min(beach, fv);
            if (waterS) beach = Math.min(beach, 1 - fv);
            if (waterW) beach = Math.min(beach, fu);
            if (waterE) beach = Math.min(beach, 1 - fu);
            const z = sc.heightField.at(wx, wy);
            const gr = 74 + macro * 28 + micro * 12 + r * 8 + z * 11;
            const gg = 124 + macro * 26 + micro * 14 + r * 10 + z * 5;
            const gb = 52 + macro * 14 + micro * 8 + r * 5 + z * 2;
            if (beach < 0.58) {
              const sT = Math.max(0, Math.min(1, 1 - beach / 0.58));
              rC = gr * (1 - sT) + 196 * sT;
              gC = gg * (1 - sT) + 180 * sT;
              bC = gb * (1 - sT) + 126 * sT;
            } else { rC = gr; gC = gg; bC = gb; }
          }
          const i = (gy * n * tex + gx) * 4;
          d[i] = rC; d[i + 1] = gC; d[i + 2] = bC; d[i + 3] = 255;
        }
      }
    }
  }
  fCtx.putImageData(fImg, 0, 0);

  const W = Math.ceil(n * TILE_W * bakeScale);
  const H = Math.ceil((n * TILE_H + BAKE_TOP + 8) * bakeScale);
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const oCtx = out.getContext('2d');
  const oImg = oCtx.createImageData(W, H);
  const td = oImg.data;
  const src = d;
  const T = n * tex;
  const halfW = (n * TILE_W) / 2;
  const hw = (TILE_W / 2 / tex) * bakeScale;
  const hh = (TILE_H / 2 / tex) * bakeScale;

  for (let s = 0; s <= 2 * (T - 1); s++) {
    const gxMin = Math.max(0, s - T + 1);
    const gxMax = Math.min(s, T - 1);
    for (let gx = gxMin; gx <= gxMax; gx++) {
      const gy = s - gx;
      const x = (gx + 0.5) / tex;
      const y = (gy + 0.5) / tex;
      const z = sc.heightField.at(x, y);
      const cx = ((x - y) * (TILE_W / 2) + halfW) * bakeScale;
      const cy = ((x + y) * (TILE_H / 2) - z * ELEV_PX + BAKE_TOP) * bakeScale;
      const gxh = sc.heightField.at(x + 0.5, y) - sc.heightField.at(x - 0.5, y);
      const gyh = sc.heightField.at(x, y + 0.5) - sc.heightField.at(x, y - 0.5);
      const slope = Math.hypot(gxh, gyh);
      let shade = Math.min(1.36, Math.max(0.52, 1 + 0.72 * gxh - 0.48 * gyh)) * (1 + 0.045 * z);
      const drop = Math.max(0, (z - sc.heightField.at(x + 1 / tex, y + 1 / tex)) * ELEV_PX * bakeScale);
      const x0 = Math.max(0, Math.floor(cx - hw));
      const x1 = Math.min(W - 1, Math.ceil(cx + hw));
      const y0 = Math.max(0, Math.floor(cy - hh));
      const y1 = Math.min(H - 1, Math.ceil(cy + hh + drop));
      const si = (gy * T + gx) * 4;
      let r = src[si] * shade;
      let g = src[si + 1] * shade;
      let b = src[si + 2] * shade;
      if (slope > 0.36 && z > 0.08) {
        const rm = Math.min(0.42, (slope - 0.36) * 0.7);
        r = r * (1 - rm) + 124 * shade * rm;
        g = g * (1 - rm) + 114 * shade * rm;
        b = b * (1 - rm) + 92 * shade * rm;
      }
      r = Math.min(255, r); g = Math.min(255, g); b = Math.min(255, b);
      for (let py = y0; py <= y1; py++) {
        const row = py * W;
        for (let px = x0; px <= x1; px++) {
          const i = (row + px) * 4;
          td[i] = r; td[i + 1] = g; td[i + 2] = b; td[i + 3] = 255;
        }
      }
    }
  }
  oCtx.putImageData(oImg, 0, 0);
  return { canvas: out, originX: -halfW, originY: -BAKE_TOP, scale: bakeScale };
}

// ---------- World Environment 2.0 PBR Terrain Baker ----------

function sampleMaterial(pix, u, v) {
  const w = pix.w;
  const h = pix.h;
  const ix = (((Math.floor(u * w) % w) + w) % w);
  const iy = (((Math.floor(v * h) % h) + h) % h);
  const i = (iy * w + ix) * 4;
  return [pix.data[i], pix.data[i + 1], pix.data[i + 2]];
}

function bakeV2Terrain(sc, assets, waterFrame = 0, bakeScale = 1.0) {
  const n = sc.size;
  const tex = 14; // High-detail sampling for crisp PBR micro-relief
  const T = n * tex;
  const { matPixels, waterPixels, manifest } = assets;
  const biomeCfg = manifest.biomes[sc.id];

  const mPrimA = matPixels[biomeCfg.primaryGround[0]];
  const mPrimB = matPixels[biomeCfg.primaryGround[1]];
  const mForest = matPixels[biomeCfg.primaryGround[2]];
  const mSlope = matPixels[biomeCfg.slopeMaterial];
  const mPath = matPixels[biomeCfg.pathMaterial];
  const mWater = waterPixels[biomeCfg.waterKind][waterFrame % 3];
  const mShore = matPixels[sc.id === 'mountain' ? 'alpine_frost_scree' : sc.id === 'temperate' ? 'mud_bank' : 'dry_earth'];

  // Distance-like soft hints for trees, roads, and water
  const treeHint = new Float32Array(n * n);
  for (const t of sc.trees) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = Math.floor(t.tx) + dx;
        const ty = Math.floor(t.ty) + dy;
        if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
        const dist = Math.hypot(dx, dy);
        const w = Math.max(0, 1 - dist / 2.6);
        const ii = ty * n + tx;
        if (w > treeHint[ii]) treeHint[ii] = w;
      }
    }
  }

  const W = Math.ceil(n * TILE_W * bakeScale);
  const H = Math.ceil((n * TILE_H + BAKE_TOP + 8) * bakeScale);
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(W, H);
  const td = img.data;
  const halfW = (n * TILE_W) / 2;
  const hw = (TILE_W / 2 / tex) * bakeScale * 1.15;
  const hh = (TILE_H / 2 / tex) * bakeScale * 1.15;

  const isWater = (tx, ty) => tx >= 0 && ty >= 0 && tx < n && ty < n && sc.tiles[ty * n + tx] === TILE_WATER;

  for (let s = 0; s <= 2 * (T - 1); s++) {
    const gxMin = Math.max(0, s - T + 1);
    const gxMax = Math.min(s, T - 1);
    for (let gx = gxMin; gx <= gxMax; gx++) {
      const gy = s - gx;
      const x = (gx + 0.5) / tex;
      const y = (gy + 0.5) / tex;
      const tx = Math.min(n - 1, Math.floor(x));
      const ty = Math.min(n - 1, Math.floor(y));
      const tileKind = sc.tiles[ty * n + tx];
      const z = sc.heightField.at(x, y);

      // Seamless world-space UV tiling every 2.5 tiles (warped slightly by low-freq noise to kill any grid)
      const warp = fbm(x * 0.14, y * 0.14) * 0.18;
      const u = x / 2.5 + warp;
      const v = y / 2.5 - warp * 0.7;

      let r, g, b;

      if (tileKind === TILE_WATER) {
        const [wr, wg, wb] = sampleMaterial(mWater, x / 2.0, y / 2.0);
        // Check shoreline distance for shallow turquoise water transition
        let minShore = 1.5;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (!isWater(tx + ox, ty + oy)) {
              const cx = Math.min(tx + ox + 1, Math.max(tx + ox, x));
              const cy = Math.min(ty + oy + 1, Math.max(ty + oy, y));
              minShore = Math.min(minShore, Math.hypot(x - cx, y - cy));
            }
          }
        }
        const shallow = Math.max(0, Math.min(1, 1 - minShore / 0.55));
        r = wr * (1 - shallow * 0.35) + 115 * shallow * 0.35;
        g = wg * (1 - shallow * 0.35) + 172 * shallow * 0.35;
        b = wb * (1 - shallow * 0.25) + 185 * shallow * 0.25;
      } else {
        const blendAB = fbm(x * 0.24 + 3.2, y * 0.24 - 1.9);
        const [ar, ag, ab] = sampleMaterial(mPrimA, u, v);
        const [br, bg, bb] = sampleMaterial(mPrimB, u + 0.37, v + 0.19);
        r = ar * (1 - blendAB) + br * blendAB;
        g = ag * (1 - blendAB) + bg * blendAB;
        b = ab * (1 - blendAB) + bb * blendAB;

        // Forest floor / organic biome patch under groves
        const fh = treeHint[ty * n + tx] * (0.55 + 0.45 * fbm(x * 0.55, y * 0.55));
        if (fh > 0.05) {
          const [fr, fg, fb] = sampleMaterial(mForest, u, v);
          const ft = Math.min(0.85, fh);
          r = r * (1 - ft) + fr * ft;
          g = g * (1 - ft) + fg * ft;
          b = b * (1 - ft) + fb * ft;
        }

        // Road trail integration in ground material
        if (sc.roads[ty * n + tx] > 0) {
          const [pr, pg, pb] = sampleMaterial(mPath, u, v);
          const distCenter = Math.min(Math.abs((x - tx) - 0.5), Math.abs((y - ty) - 0.5));
          const pt = Math.max(0, Math.min(0.82, (0.48 - distCenter) * 2.2));
          r = r * (1 - pt) + pr * pt;
          g = g * (1 - pt) + pg * pt;
          b = b * (1 - pt) + pb * pt;
        }

        // Shoreline wet sand / mud / scree transition
        let minWater = 1.5;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (isWater(tx + ox, ty + oy)) {
              const cx = Math.min(tx + ox + 1, Math.max(tx + ox, x));
              const cy = Math.min(ty + oy + 1, Math.max(ty + oy, y));
              minWater = Math.min(minWater, Math.hypot(x - cx, y - cy));
            }
          }
        }
        if (minWater < 0.72) {
          const [sr, sg, sb] = sampleMaterial(mShore, u, v);
          const st = Math.max(0, Math.min(1, 1 - minWater / 0.72));
          const wet = minWater < 0.16 ? 0.80 : 1.0;
          r = r * (1 - st) + sr * wet * st;
          g = g * (1 - st) + sg * wet * st;
          b = b * (1 - st) + sb * wet * st;
        }

        // Steep slope rock strata + directional lighting matching Blender sun (-0.35, -0.55, 0.90)
        const gxh = sc.heightField.at(x + 0.45, y) - sc.heightField.at(x - 0.45, y);
        const gyh = sc.heightField.at(x, y + 0.45) - sc.heightField.at(x, y - 0.45);
        const slope = Math.hypot(gxh, gyh);

        if (slope > 0.24 || tileKind === TILE_MOUNTAIN) {
          const [rr, rg, rb] = sampleMaterial(mSlope, u, v);
          const rm = tileKind === TILE_MOUNTAIN ? 0.90 : Math.min(0.88, (slope - 0.24) * 1.65);
          r = r * (1 - rm) + rr * rm;
          g = g * (1 - rm) + rg * rm;
          b = b * (1 - rm) + rb * rm;
        }

        // Smooth directional relief + subtle plateau crest highlight + valley AO
        const sunShade = Math.min(1.26, Math.max(0.62, 1.0 + 0.65 * gxh - 0.46 * gyh));
        const elevLift = 0.96 + z * 0.045;
        const ao = slope > 0.28 && z < 0.8 ? 0.88 : 1.0;
        const mult = sunShade * elevLift * ao;
        r = Math.min(255, r * mult);
        g = Math.min(255, g * mult);
        b = Math.min(255, b * mult);
      }

      const cx = ((x - y) * (TILE_W / 2) + halfW) * bakeScale;
      const cy = ((x + y) * (TILE_H / 2) - z * ELEV_PX + BAKE_TOP) * bakeScale;
      const drop = Math.max(0, (z - sc.heightField.at(x + 1 / tex, y + 1 / tex)) * ELEV_PX * bakeScale);

      const x0 = Math.max(0, Math.floor(cx - hw));
      const x1 = Math.min(W - 1, Math.ceil(cx + hw));
      const y0 = Math.max(0, Math.floor(cy - hh));
      const y1 = Math.min(H - 1, Math.ceil(cy + hh + drop));

      for (let py = y0; py <= y1; py++) {
        const row = py * W;
        for (let px = x0; px <= x1; px++) {
          const i = (row + px) * 4;
          td[i] = r; td[i + 1] = g; td[i + 2] = b; td[i + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: out, originX: -halfW, originY: -BAKE_TOP, scale: bakeScale };
}

// ---------- Scene Draw Helpers ----------

function drawV2Sprite(ctx, assets, spriteId, px, py, scale = 0.5) {
  const sp = assets.manifest.sprites[spriteId];
  if (!sp) return;
  const atlas = assets.atlases[sp.atlas];
  if (!atlas) return;
  ctx.drawImage(
    atlas,
    sp.x, sp.y, sp.w, sp.h,
    px - sp.ax * scale, py - sp.ay * scale, sp.w * scale, sp.h * scale,
  );
}

function drawLegacyMountain(ctx, x, y, r) {
  const h = 24 + r * 18;
  const ax = x + (r - 0.5) * 10;
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath(); ctx.ellipse(x + 4, y + 3, 30, 14, 0, 0, Math.PI * 2); ctx.fill();
  const poly = (pts, fill) => {
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  };
  poly([x - 32, y, ax, y - h, x, y + 16], '#978e7f');
  poly([ax, y - h, x + 32, y, x, y + 16], '#665f54');
  poly([x - 22, y + 2, ax - 3, y - h * 0.72, x - 3, y + 13], '#a69d8e');
  if (r > 0.55) {
    poly([ax, y - h, ax - 8, y - h + 10, ax + 1, y - h + 7], '#f3f6f8');
    poly([ax, y - h, ax + 1, y - h + 7, ax + 7, y - h + 9], '#cfd8e0');
  }
}

function drawRefUnit(ctx, assets, u, px, py, showRing) {
  if (showRing) {
    ctx.strokeStyle = u.selected ? '#ffffff' : '#7dff8a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(px, py + 1, 10.5, 5.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Subtle contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(px + 2, py + 1, 8, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  const ref = assets.refUnits[u.sheet];
  if (!ref) return;
  const idle = ref.meta.anims.idle;
  const sc = ref.meta.scale ?? 0.4;
  const q = ref.q;
  const fIdx = (u.dir ?? 1) * idle.n;
  if (idle.r) {
    const i = fIdx * 6;
    const [rx, ry, rw, rh, dx, dy] = idle.r.slice(i, i + 6);
    ctx.drawImage(
      ref.img,
      rx * q, ry * q, rw * q, rh * q,
      px - (idle.ax - dx) * sc, py - (idle.ay - dy) * sc, rw * sc, rh * sc,
    );
  }
}

function drawRefBuilding(ctx, assets, b, px, py) {
  const ref = assets.refBuildings[b.sprite];
  if (!ref) return;
  const sp = ref.meta;
  const k = Math.min(1, b.size / sp.tiles);
  const ax = sp.ax ?? sp.w / 2;
  const ay = sp.ay ?? sp.h - sp.tiles * 16;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(px + 5, py + 4, b.size * 20, b.size * 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.drawImage(ref.img, px - ax * k, py - ay * k, sp.w * k, sp.h * k);
}

/** Collect automatic cliff/rim/road/ramp props along elevation & path transitions in v2. */
function buildAutoTerrainProps(sc) {
  const n = sc.size;
  const hf = sc.heightField;
  const props = [];

  for (let ty = 1; ty < n - 1; ty++) {
    for (let tx = 1; tx < n - 1; tx++) {
      const h = hf.level(tx, ty);
      const hE = hf.level(tx + 1, ty);
      const hS = hf.level(tx, ty + 1);
      const isRoad = sc.roads[ty * n + tx] > 0;
      const touchesWater =
        sc.tiles[ty * n + (tx + 1)] === TILE_WATER ||
        sc.tiles[(ty + 1) * n + tx] === TILE_WATER ||
        sc.tiles[ty * n + tx] === TILE_WATER;

      // Architectural rock cliffs only on straight escarpments in Mountain Pass (never sawtooth round hills)
      if (sc.id === 'mountain' && !isRoad && !touchesWater) {
        if (h - hE >= 1 && h - hS >= 1) {
          props.push({
            depth: tx + ty + 0.92,
            fn: (ctx, assets) => {
              const p = worldToPxAtLevel(tx + 0.68, ty + 0.68, Math.min(hE, hS));
              drawV2Sprite(ctx, assets, 'cliff_prow_1', p.px, p.py);
            },
          });
        } else {
          if (h - hE >= 1) {
            const sprite = h - hE >= 2 ? 'cliff_pass_tall' : 'cliff_se_1';
            props.push({
              depth: tx + ty + 0.88,
              fn: (ctx, assets) => {
                const p = worldToPxAtLevel(tx + 0.72, ty + 0.5, hE);
                drawV2Sprite(ctx, assets, sprite, p.px, p.py);
              },
            });
          }
          if (h - hS >= 1) {
            props.push({
              depth: tx + ty + 0.88,
              fn: (ctx, assets) => {
                const p = worldToPxAtLevel(tx + 0.5, ty + 0.72, hS);
                drawV2Sprite(ctx, assets, 'cliff_sw_1', p.px, p.py);
              },
            });
          }
        }
      }

      // Walkable ramp on mountain slope road
      if (sc.roads[ty * n + tx] === 4) {
        props.push({
          depth: tx + ty + 0.6,
          fn: (ctx, assets) => {
            const p = worldToPxAtLevel(tx + 0.5, ty + 0.5, Math.min(h, hE));
            drawV2Sprite(ctx, assets, 'ramp_se', p.px, p.py);
            drawV2Sprite(ctx, assets, 'road_stone_slope_se', p.px, p.py);
          },
        });
      } else if (sc.roads[ty * n + tx] > 0) {
        const rk = sc.roads[ty * n + tx];
        const rName = sc.id === 'mountain'
          ? (rk === 1 ? 'road_stone_ne' : 'road_stone_nw')
          : sc.id === 'temperate'
            ? (rk === 3 ? 'road_dirt_cross' : rk === 1 ? 'road_dirt_ne' : 'road_dirt_nw')
            : (rk === 1 ? 'road_track_ne' : 'road_track_nw');
        props.push({
          depth: tx + ty + 0.15,
          fn: (ctx, assets) => {
            const p = worldToPx(hf, tx + 0.5, ty + 0.5);
            drawV2Sprite(ctx, assets, rName, p.px, p.py);
          },
        });
      }
    }
  }
  return props;
}

function renderScenarioPass(ctx, sc, assets, isV2, opts, waterFrame) {
  const hf = sc.heightField;
  if (isV2) sc._v2Cache ??= {};
  const baked = isV2
    ? (sc._v2Cache[waterFrame] ??= bakeV2Terrain(sc, assets, waterFrame, 1.0))
    : (sc._v1Cache ??= bakeLegacyTerrain(sc, 8, 0.75));

  ctx.save();
  ctx.imageSmoothingEnabled = isV2;
  ctx.drawImage(
    baked.canvas,
    baked.originX,
    baked.originY,
    baked.canvas.width / baked.scale,
    baked.canvas.height / baked.scale,
  );
  ctx.restore();

  const drawables = [];

  if (isV2) {
    // Auto terrain cliffs, ramps, roads, banks
    for (const p of (sc._autoProps ??= buildAutoTerrainProps(sc))) drawables.push(p);

    // Ground decals
    for (const dec of sc.decals) {
      drawables.push({
        depth: dec.tx + dec.ty + 0.1,
        fn: (c) => {
          const p = worldToPx(hf, dec.tx + 0.5, dec.ty + 0.5);
          drawV2Sprite(c, assets, dec.sprite, p.px, p.py);
        },
      });
    }

    // Bridges (draw beneath units crossing over them)
    for (const br of sc.bridges) {
      drawables.push({
        depth: br.tx + br.ty - 0.05,
        fn: (c) => {
          const p = worldToPxAtLevel(br.tx, br.ty, br.level);
          drawV2Sprite(c, assets, br.sprite, p.px, p.py);
        },
      });
    }

    // Boulders
    for (const b of sc.boulders) {
      drawables.push({
        depth: b.tx + b.ty + 1.0,
        fn: (c) => {
          const p = worldToPx(hf, b.tx + 0.5, b.ty + 0.5);
          c.fillStyle = 'rgba(0,0,0,0.22)';
          c.beginPath(); c.ellipse(p.px + 5, p.py + 3, 14, 6.5, 0, 0, Math.PI * 2); c.fill();
          drawV2Sprite(c, assets, b.sprite, p.px, p.py);
        },
      });
    }

    // Peaks
    for (const pk of sc.peaks) {
      drawables.push({
        depth: pk.tx + pk.ty + 1.6,
        fn: (c) => {
          const p = worldToPx(hf, pk.tx + 0.8, pk.ty + 0.8);
          c.fillStyle = 'rgba(0,0,0,0.26)';
          c.beginPath(); c.ellipse(p.px + 10, p.py + 5, 42, 18, 0, 0, Math.PI * 2); c.fill();
          drawV2Sprite(c, assets, pk.sprite, p.px, p.py);
        },
      });
    }

    // Biome vegetation with directional drop shadow (lower-right)
    for (const t of sc.trees) {
      drawables.push({
        depth: t.tx + t.ty + 1.05,
        fn: (c) => {
          const p = worldToPx(hf, t.tx + 0.5, t.ty + 0.5);
          const isSmall = t.sprite.includes('bush') || t.sprite.includes('heather') || t.sprite.includes('fern') || t.sprite.includes('scrub') || t.sprite.includes('feather');
          c.fillStyle = 'rgba(10, 14, 8, 0.24)';
          c.beginPath();
          c.ellipse(p.px + (isSmall ? 3 : 8), p.py + (isSmall ? 2 : 3), isSmall ? 10 : 18, isSmall ? 4.5 : 8, 0.22, 0, Math.PI * 2);
          c.fill();
          drawV2Sprite(c, assets, t.sprite, p.px, p.py);
        },
      });
    }
  } else {
    // Legacy v1 mountains & UH trees
    for (const pk of sc.peaks) {
      drawables.push({
        depth: pk.tx + pk.ty + 1.5,
        fn: (c) => {
          const p = worldToPx(hf, pk.tx + 0.8, pk.ty + 0.8);
          drawLegacyMountain(c, p.px, p.py, hash(pk.tx, pk.ty));
        },
      });
    }
    const legacyIds = [
      'tree-maple0-4', 'tree-maple1-4', 'tree-maple2-4', 'tree-birch0-4',
      'tree-spruce0-4', 'tree-spruce1-4', 'tree-tupelo0-4', 'tree-tupelo1-4',
    ];
    for (const lt of sc.legacyTrees) {
      drawables.push({
        depth: lt.tx + lt.ty + 1.05,
        fn: (c) => {
          const p = worldToPx(hf, lt.tx + 0.5, lt.ty + 0.5);
          const id = legacyIds[lt.species % legacyIds.length];
          const ref = assets.refBuildings[id];
          if (ref) {
            const k = 0.78;
            const w = ref.img.width * k;
            const h = ref.img.height * k;
            c.fillStyle = 'rgba(12,18,8,0.24)';
            c.beginPath(); c.ellipse(p.px + 4, p.py + 2, 13, 5.5, 0, 0, Math.PI * 2); c.fill();
            c.drawImage(ref.img, p.px - w / 2, p.py + 16 * k - h, w, h);
          }
        },
      });
    }
  }

  // Reference buildings & units (rendered in both v1 and v2 for fair gameplay legibility comparison)
  if (opts.units) {
    for (const b of sc.buildings) {
      const cx = b.tx + b.size / 2;
      const cy = b.ty + b.size / 2;
      if (isV2 && b.skirt) {
        drawables.push({
          depth: cx + cy - 0.1,
          fn: (c) => {
            const p = worldToPx(hf, cx, cy);
            drawV2Sprite(c, assets, b.skirt, p.px, p.py);
          },
        });
      }
      drawables.push({
        depth: b.tx + b.ty + b.size,
        fn: (c) => {
          const p = worldToPx(hf, cx, cy);
          drawRefBuilding(c, assets, b, p.px, p.py);
        },
      });
    }

    for (const u of sc.units) {
      drawables.push({
        depth: u.x + u.y + 0.45,
        fn: (c) => {
          const p = worldToPx(hf, u.x, u.y, u.extraZ ?? 0);
          drawRefUnit(c, assets, u, p.px, p.py, opts.rings);
        },
      });
    }
  }

  drawables.sort((a, b) => a.depth - b.depth);
  for (let i = 0; i < drawables.length; i++) drawables[i].fn(ctx, assets);

  if (isV2 && opts.tactical) {
    ctx.save();
    ctx.font = '600 11px system-ui, sans-serif';
    for (const tag of sc.tacticalTags) {
      const p = worldToPx(hf, tag.x, tag.y, 0.35);
      const tw = Math.max(ctx.measureText(tag.text).width, ctx.measureText(tag.sub).width) + 16;
      ctx.fillStyle = 'rgba(12, 18, 26, 0.85)';
      ctx.strokeStyle = '#e0a83d';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(p.px - tw / 2, p.py - 32, tw, 30, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f3d078';
      ctx.textAlign = 'center';
      ctx.fillText(tag.text, p.px, p.py - 18);
      ctx.fillStyle = '#c2d1e0';
      ctx.font = '500 9.5px system-ui, sans-serif';
      ctx.fillText(tag.sub, p.px, p.py - 7);
      ctx.font = '600 11px system-ui, sans-serif';
    }
    ctx.restore();
  }
}

// ---------- Asset Catalog Renderer ----------

function renderCatalog(ctx, w, h, assets) {
  ctx.fillStyle = '#10161d';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#e0a83d';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('WORLD ENVIRONMENT 2.0 — BIBLIOTECA COMPLETA DE RECURSOS (BLENDER 5.2 CYCLES)', 24, 30);
  ctx.fillStyle = '#93a4b5';
  ctx.font = '12px system-ui, sans-serif';
  const st = assets.manifest.stats;
  ctx.fillText(
    `17 materiales PBR 256×256 sin costuras · 6 frames agua animada · 70 sprites isométricos en 4 atlas · Disco total: ${(st.totalPackedBytes / 1024).toFixed(1)} KB · VRAM Full: ${(st.decodedFullVramBytes / 1048576).toFixed(2)} MB / Lo: ${(st.decodedLoVramBytes / 1048576).toFixed(2)} MB`,
    24, 50,
  );

  // Row 1: 17 seamless materials + 2 water samples
  let x = 24;
  let y = 70;
  ctx.fillStyle = '#d4e0ec';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText('MATERIALES PBR SIN COSTURAS (3 BIOMAS) + AGUA', x, y);
  y += 10;

  const matKeys = Object.keys(assets.manifest.materials);
  const swatchSize = 54;
  for (let i = 0; i < matKeys.length; i++) {
    const id = matKeys[i];
    const pix = assets.matPixels[id];
    const c = document.createElement('canvas');
    c.width = pix.w; c.height = pix.h;
    const pctx = c.getContext('2d');
    pctx.putImageData(new ImageData(new Uint8ClampedArray(pix.data), pix.w, pix.h), 0, 0);
    ctx.drawImage(c, x, y, swatchSize, swatchSize);
    ctx.strokeStyle = '#334150';
    ctx.strokeRect(x, y, swatchSize, swatchSize);
    ctx.fillStyle = '#b6c5d4';
    ctx.font = '9.5px system-ui, sans-serif';
    ctx.fillText(id.replace(/_/g, ' ').slice(0, 11), x, y + swatchSize + 12);
    x += swatchSize + 9;
  }
  for (const [label, pix] of [['water calm', assets.waterPixels.water_calm[0]], ['stream f0', assets.waterPixels.water_stream[0]], ['stream f1', assets.waterPixels.water_stream[1]]]) {
    const c = document.createElement('canvas');
    c.width = pix.w; c.height = pix.h;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pix.data), pix.w, pix.h), 0, 0);
    ctx.drawImage(c, x, y, swatchSize, swatchSize);
    ctx.strokeStyle = '#4aa3df';
    ctx.strokeRect(x, y, swatchSize, swatchSize);
    ctx.fillStyle = '#8ac8f0';
    ctx.font = '9.5px system-ui, sans-serif';
    ctx.fillText(label, x, y + swatchSize + 12);
    x += swatchSize + 9;
  }

  // Row 2..5: Atlas showcases
  y += swatchSize + 36;
  const atlasSpecs = [
    ['elevations', 'ELEVACIONES: ACANTILADOS, RAMPAS, BORDES DE MESETA, CUMBRES Y ROCAS', 0.44],
    ['vegetation', 'VEGETACIÓN POR BIOMA: BOSQUE TEMPLADO, MONTAÑA Y ESTEPA', 0.50],
    ['roads-bridges', 'CAMINOS PLANOS Y EN PENDIENTE, ORILLAS Y PUENTES ARQUEADOS', 0.48],
    ['decals-skirts', 'DECALCOMANÍAS ORGÁNICAS Y ZÓCALOS DE INTEGRACIÓN DE EDIFICIOS', 0.45],
  ];

  for (const [id, title, scale] of atlasSpecs) {
    const img = assets.atlases[id];
    ctx.fillStyle = '#d4e0ec';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText(`${title} (${img.width}×${img.height})`, 24, y);
    y += 8;
    const dw = Math.min(w - 48, img.width * scale);
    const dh = img.height * (dw / img.width);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(24, y, dw, dh);
    ctx.drawImage(img, 24, y, dw, dh);
    ctx.strokeStyle = '#25313d';
    ctx.strokeRect(24, y, dw, dh);
    y += dh + 24;
  }
}

// ---------- Main Boot & Interaction Loop ----------

async function boot() {
  const params = new URLSearchParams(location.search);
  const state = {
    biome: params.get('biome') || 'mountain',
    mode: params.get('mode') || 'split',
    zoom: parseFloat(params.get('zoom') || '1.0'),
    units: params.get('units') !== '0',
    rings: params.get('rings') !== '0',
    tactical: params.get('tactical') === '1',
    animate: params.get('animate') !== '0',
    splitRatio: parseFloat(params.get('split') || '0.5'),
    camX: 0,
    camY: 0,
  };

  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  const toolbar = document.getElementById('toolbar');
  const hudInfo = document.getElementById('hudInfo');
  if (params.get('embed') === '1') {
    toolbar.style.display = 'none';
    hudInfo.style.display = 'none';
  }

  const assets = await loadAllAssets();
  const scenarios = {
    mountain: buildMountainScenario(),
    temperate: buildTemperateScenario(),
    steppe: buildSteppeScenario(),
  };

  function centerOnScenario() {
    const sc = scenarios[state.biome];
    const c = worldToPx(sc.heightField, 13.5, 13.2, 0.5);
    state.camX = c.px;
    state.camY = c.py;
  }
  centerOnScenario();

  function syncUi() {
    document.querySelectorAll('#biomeBtns button').forEach((b) => b.classList.toggle('active', b.dataset.biome === state.biome));
    document.querySelectorAll('#modeBtns button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
    document.querySelectorAll('#zoomBtns button').forEach((b) => b.classList.toggle('active', Math.abs(parseFloat(b.dataset.zoom) - state.zoom) < 0.05));
    document.getElementById('chkUnits').checked = state.units;
    document.getElementById('chkRings').checked = state.rings;
    document.getElementById('chkTactical').checked = state.tactical;
    document.getElementById('chkAnim').checked = state.animate;

    const sc = scenarios[state.biome];
    document.getElementById('hudTitle').textContent = sc.title;
    document.getElementById('hudDesc').textContent = sc.desc;
    const st = assets.manifest.stats;
    document.getElementById('statsPill').textContent =
      `Zoom ${state.zoom.toFixed(2)}× · 70 sprites · 17 mat PBR · ${(st.totalPackedBytes / 1024).toFixed(0)} KB`;
  }
  syncUi();

  document.getElementById('biomeBtns').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.biome = btn.dataset.biome;
    centerOnScenario();
    syncUi();
  });
  document.getElementById('modeBtns').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.mode = btn.dataset.mode;
    syncUi();
  });
  document.getElementById('zoomBtns').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.zoom = parseFloat(btn.dataset.zoom);
    syncUi();
  });
  document.getElementById('chkUnits').addEventListener('change', (e) => { state.units = e.target.checked; });
  document.getElementById('chkRings').addEventListener('change', (e) => { state.rings = e.target.checked; });
  document.getElementById('chkTactical').addEventListener('change', (e) => { state.tactical = e.target.checked; });
  document.getElementById('chkAnim').addEventListener('change', (e) => { state.animate = e.target.checked; });

  let dragMode = null;
  let lastX = 0;
  let lastY = 0;
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    if (state.mode === 'split' && Math.abs(sx - rect.width * state.splitRatio) < 16) {
      dragMode = 'split';
    } else {
      dragMode = 'pan';
    }
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragMode) return;
    if (dragMode === 'split') {
      const rect = canvas.getBoundingClientRect();
      state.splitRatio = Math.min(0.92, Math.max(0.08, (e.clientX - rect.left) / rect.width));
    } else {
      state.camX -= (e.clientX - lastX) / state.zoom;
      state.camY -= (e.clientY - lastY) / state.zoom;
    }
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('mouseup', () => { dragMode = null; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const f = e.deltaY < 0 ? 1.12 : 0.89;
    state.zoom = Math.min(2.6, Math.max(0.45, state.zoom * f));
    syncUi();
  }, { passive: false });

  function drawFrame(nowMs) {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b1015';
    ctx.fillRect(0, 0, cw, ch);

    if (state.mode === 'catalog') {
      renderCatalog(ctx, cw, ch, assets);
      window.__WE2_READY = true;
      return;
    }

    const sc = scenarios[state.biome];
    const waterFrame = state.animate ? Math.floor(nowMs / 240) % 3 : 0;

    const applyCamera = (c) => {
      c.translate(cw / 2, ch / 2);
      c.scale(state.zoom, state.zoom);
      c.translate(-state.camX, -state.camY);
    };

    if (state.mode === 'v1' || state.mode === 'v2') {
      ctx.save();
      applyCamera(ctx);
      renderScenarioPass(ctx, sc, assets, state.mode === 'v2', state, waterFrame);
      ctx.restore();
    } else {
      const splitX = Math.round(cw * state.splitRatio);
      // Left: Legacy v1
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, splitX, ch); ctx.clip();
      applyCamera(ctx);
      renderScenarioPass(ctx, sc, assets, false, state, waterFrame);
      ctx.restore();

      // Right: World Env 2.0
      ctx.save();
      ctx.beginPath(); ctx.rect(splitX, 0, cw - splitX, ch); ctx.clip();
      applyCamera(ctx);
      renderScenarioPass(ctx, sc, assets, true, state, waterFrame);
      ctx.restore();

      // Divider & comparison badges
      ctx.fillStyle = '#e0a83d';
      ctx.fillRect(splitX - 1.5, 0, 3, ch);
      ctx.beginPath();
      ctx.arc(splitX, ch / 2, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#171f27';
      ctx.fill();
      ctx.strokeStyle = '#e0a83d';
      ctx.lineWidth = 2;
      ctx.stroke();

      const drawBadge = (bx, by, txt, col) => {
        ctx.font = '700 12px system-ui, sans-serif';
        const tw = ctx.measureText(txt).width + 20;
        ctx.fillStyle = 'rgba(15, 20, 25, 0.88)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.roundRect(bx, by, tw, 26, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(txt, bx + 10, by + 17);
      };
      drawBadge(14, 14, 'ANTES — Terreno actual (v1)', '#9fb0c2');
      drawBadge(Math.max(splitX + 14, cw - 255), 14, 'DESPUÉS — World Environment 2.0', '#e0a83d');
    }

    window.__WE2_READY = true;
  }

  const loop = (t) => {
    drawFrame(t);
    if (params.get('static') !== '1') requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

boot().catch((err) => {
  console.error(err);
  window.__WE2_ERROR = String(err);
});
