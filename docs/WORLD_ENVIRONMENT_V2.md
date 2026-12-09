# World Environment 2.0 — Rediseño Artístico de los Mapas

Biblioteca gráfica modular, reproducible en Blender 5.2 Cycles, para transformar el terreno plano de **Classroom Empires** en tres biomas estratégicos (**Montaña y Paso**, **Bosque Templado** y **Estepa Euroasiática**) con paridad isométrica 2:1 exacta (`64×32 px`, `22 px` por nivel de altura) y **cero cambios** sobre la simulación, red, audio o catálogos oficiales.

---

## 1. Resumen Ejecutivo y Auditoría de Entorno

| Concepto | Estado / Resultado | Evidencia |
|---|---|---|
| **Rama y worktree aislados** | `art/world-environment-v2` desde `a73b038` | `.worktrees/world-environment-v2` (sin tocar `main`, `soldados-3d-0ad` ni otros worktrees) |
| **Motor gráfico objetivo** | Canvas 2D isométrico 2:1 (`TILE_W=64`, `TILE_H=32`, `ELEV_PX=22`) | [terrain-contract.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/manifest/terrain-contract.ts) |
| **Blender utilizado** | **Blender 5.2.2 LTS** (Cycles CPU, `Standard`, sol `(-0.35, -0.55, 0.90)`) | [common.py](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/common.py) |
| **Pipeline Node reutilizado** | `img.mjs`, `quantize.mjs`, `importgrid.mjs`, `lo.mjs`, `licenses.mjs` | [pack.mjs](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/pack.mjs) |
| **Engram MCP** | **No conectado en esta sesión** | Verificado al inicio; no se inventaron registros de memoria |
| **Pruebas y tipado** | **16/16 tests Vitest** (`world-environment-v2.test.ts` + `art.test.ts`) y `tsc --noEmit` en `0` | [world-environment-v2.test.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/server/test/world-environment-v2.test.ts) |

---

## 2. Paridad Matemática e Iluminación con el Cliente Actual

El motor actual (`shared/terrain.ts`, `client/src/view.ts`, `client/src/terrainRender.ts`) proyecta cada punto `(x, y)` del mundo con altura interpolada `h = HeightField.at(x, y)` mediante:

```text
px = (x - y) * 32
py = (x + y) * 16 - h * 22
```

Para garantizar que acantilados, rampas, bordes de meseta, cumbres, puentes y caminos en pendiente coincidan al píxel con `HeightField` y con los sprites 3D de unidades y edificios:

- **Proyección ortográfica 2:1 en Blender**: cámara `ORTHO` con `rotation_euler = (60°, 0°, 45°)` y `ortho_scale = res_x / (32 * sqrt(2) * px_scale)`.
- **Constante de elevación vertical**: `HEIGHT_PX = 32 * sqrt(2) * cos(30°) = 39.191836`, por lo que `1` nivel lógico de altura (`22 px`) equivale exactamente a **`ELEV_Z = 22 / 39.191836 = 0.561341` unidades Z en Blender**.
- **Dirección de luz unificada**: sol principal en `Vector((-0.35, -0.55, 0.90)).normalized()` (iluminación superior-izquierda, sombras hacia inferior-derecha) + luz de cielo frío + rim cálido suave, coherente con `tools/art/roman-revamp/common.py`.
- **Materiales sin costuras (4D Torus Mapping)**: todas las texturas de suelo y agua mapean `(u, v)` al toro 4D `(cos(2πu), sin(2πu), cos(2πv), sin(2πv))` sobre `ShaderNodeTexNoise` / `ShaderNodeTexVoronoi` en 4D, eliminando por completo líneas de mosaico y costuras.

---

## 3. Inventario de Recursos por Categoría y Bioma

Total empaquetado: **17 materiales PBR `256×256` sin costuras**, **6 frames de agua animada** (`3` calm + `3` stream) y **70 sprites isométricos `2x`** (con copias `.lo.png` a `1x`) agrupados en **4 atlas**.

| Categoría | Montaña y Paso (`mountain`) | Bosque Templado (`temperate`) | Estepa (`steppe`) | Fuente `.blend` / Script |
|---|---|---|---|---|
| **Suelos PBR (256×256)** | `alpine_grass_a`, `alpine_grass_b`, `slate_rock`, `mountain_path`, `valley_soil`, `alpine_frost_scree` | `meadow_grass_a`, `meadow_grass_b`, `forest_floor_a`, `forest_floor_b`, `dirt_path`, `mud_bank` | `steppe_grass_a`, `steppe_grass_b`, `dry_earth`, `worn_track`, `steppe_scree` | `ground_materials.blend` · [build_materials.py](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/build_materials.py) |
| **Decalcomanías (atlas)** | `decal_gravel_patch` | `decal_fallen_leaves`, `decal_wildflowers` | `decal_dry_cracks` | `ground_materials.blend` |
| **Elevaciones y Rocas (atlas)** | `cliff_se_1`, `cliff_sw_1`, `cliff_prow_1`, `cliff_inner_1`, `cliff_pass_tall`, `plateau_rim_se/sw`, `ramp_se/sw`, `peak_alpine_0..2`, `boulder_alpine_0..1` | `cliff_temp_se_1`, `cliff_temp_sw_1`, `peak_temperate_0`, `boulder_mossy_0..1` | `cliff_steppe_se_1`, `cliff_steppe_sw_1`, `peak_steppe_0`, `boulder_steppe_0..1` | `elevations_kit.blend` · [build_elevations.py](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/build_elevations.py) |
| **Vegetación (atlas)** | `alpine_fir_tall_0..1`, `alpine_fir_med_0`, `alpine_pine_stunted_0`, `alpine_heather_0..1` | `oak_tall_0..1`, `beech_med_0`, `birch_tall_0`, `spruce_tall_0`, `forest_bush_0`, `berry_bush_0`, `fern_cluster_0` | `steppe_elm_0..1`, `steppe_scrub_0..1`, `feather_grass_0..1` | `vegetation_biomes.blend` · [build_vegetation.py](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/build_vegetation.py) |
| **Agua y Orillas** | `water_stream_0..2`, `bank_rocky_se/sw` | `water_stream_0..2`, `bank_grass_se/sw` | `water_calm_0..2`, `bank_sand_se/sw` | `water_roads_bridges.blend` · [build_water_roads.py](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/build_water_roads.py) |
| **Caminos, Puentes y Zócalos** | `road_stone_ne/nw`, `road_stone_slope_se/sw`, `bridge_stone_ne/nw`, `skirt_stone_3x3` | `road_dirt_ne/nw/cross`, `bridge_timber_ne/nw`, `skirt_dirt_2x2` | `road_track_ne/nw`, `skirt_steppe_3x3` | `water_roads_bridges.blend` |

---

## 4. Escenas Comparativas y Visor Interactivo

El visor interactivo permite alternar entre **Antes / Después (divisor arrastrable)**, **Arte Nuevo (v2)**, **Arte Actual (v1)** y **Catálogo completo**, hacer zoom (`0.65×`, `1.0×` real, `1.8×` detalle) y activar etiquetas descriptivas para Tactical Warfare 2.0:

- Visor navegador: [viewer.html](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/viewer.html) + [viewer.js](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/viewer.js)
- Script reproducible de captura CDP (puerto `5191`, sin tocar `8080`): [capture.mjs](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/tools/art/world-environment-v2/capture.mjs)

### Capturas generadas (10 PNGs verificadas)

| Escenario | Antes / Después (1×) | Escena 1× Real | Detalle Ampliado (~1.8×) |
|---|---|---|---|
| **Montaña y Paso Estratégico** | [compare-mountain-before-after-1x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/compare-mountain-before-after-1x.png) | [scene-mountain-1x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/scene-mountain-1x.png) | [scene-mountain-closeup-2x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/scene-mountain-closeup-2x.png) |
| **Bosque Templado** | [compare-temperate-before-after-1x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/compare-temperate-before-after-1x.png) | [scene-temperate-1x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/scene-temperate-1x.png) | [scene-temperate-closeup-2x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/scene-temperate-closeup-2x.png) |
| **Estepa Euroasiática** | [compare-steppe-before-after-1x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/compare-steppe-before-after-1x.png) | [scene-steppe-1x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/scene-steppe-1x.png) | [scene-steppe-closeup-2x.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/scene-steppe-closeup-2x.png) |
| **Catálogo Completo** | — | [catalog-assets-overview.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/comparisons/catalog-assets-overview.png) | — |

---

## 5. Optimización, Presupuesto de Memoria y Niveles de Detalle (LOD)

Todos los atlas y tiles pasan por cuantización de 255 colores (`tools/art/quantize.mjs`) con PNG indexado (`tools/art/img.mjs`) y versiones de media resolución `.lo.png` (`tools/art/importgrid.mjs`).

### Tamaño medido del paquete en disco y VRAM decodificada

| Recurso / Conjunto | Dimensiones | Disco Full | Disco `.lo.png` | VRAM Full (RGBA) | VRAM `.lo.png` |
|---|---|---|---|---|---|
| `atlases/elevations.png` (24 sprites) | `1490×328` (`lo 745×164`) | `100.6 KB` (`102,977 B`) | `30.8 KB` (`31,563 B`) | `1.86 MB` | `0.47 MB` |
| `atlases/roads-bridges.png` (19 sprites) | `1498×188` (`lo 749×94`) | `50.7 KB` (`51,905 B`) | `15.6 KB` (`15,954 B`) | `1.07 MB` | `0.27 MB` |
| `atlases/vegetation.png` (20 sprites) | `1532×208` (`lo 766×104`) | `49.0 KB` (`50,217 B`) | `16.6 KB` (`17,049 B`) | `1.21 MB` | `0.30 MB` |
| `atlases/decals-skirts.png` (7 sprites) | `1468×206` (`lo 734×103`) | `22.8 KB` (`23,360 B`) | `7.8 KB` (`7,946 B`) | `1.15 MB` | `0.29 MB` |
| `materials/` (17 tiles `256×256`) + `water/` (6 frames) | `256×256` (`lo 128×128`) | `1,230.7 KB` (`1,260,249 B`) | `293.6 KB` (`300,665 B`) | `5.75 MB` | `1.44 MB` |
| **Total paquete runtime** | — | **`1,453.8 KB` (`1.42 MB`)** | **`364.4 KB` (`0.36 MB`)** | **`11.06 MB`** | **`2.76 MB`** |

- **Suma total en disco (Full + `.lo.png` juntos)**: `1,818.2 KB` (`1.78 MB`).
- **Recursos más costosos identificados**: `atlases/elevations.png` (`100.6 KB`, dominado por las 5 cumbres `2×2` de montaña) y los 5 materiales PBR con mayor detalle de micro-relieve (`alpine_grass_b` `60.6 KB`, `forest_floor_b` `60.0 KB`, `forest_floor_a` `60.0 KB`, `alpine_frost_scree` `59.6 KB`, `valley_soil` `59.4 KB`).
- **Estrategia de caché**: cargar por bioma únicamente los `5–6` materiales activos del mapa (`~1.5 MB` VRAM) y reutilizar los atlas en `ImageBitmap` + chunks `512×512` existentes en `TerrainCache`.

### Política de LOD recomendada (`lodPolicy` en `terrain-v2.json`)

| Calidad (`graphics.ts`) | Atlas | Materiales | Agua animada | Decals y zócalos | Escala máx. de dibujo |
|---|---|---|---|---|---|
| `low` | `.lo.png` | `.lo.png` (`128×128`) | No (frame `0`) | Desactivados | `0.50` (`1x`) |
| `medium` | `.lo.png` | Full (`256×256`) | Sí (`3–5 fps`) | Activados | `0.65` |
| `high` | Full | Full (`256×256`) | Sí (`3–5 fps`) | Activados | `1.00` |

---

## 6. Contrato de Integración con el Renderizador y con Opus (Tactical Warfare 2.0)

### A. Integración con `client/src/terrainRender.ts` y `client/src/sprites.ts`

Definido formalmente en [terrain-contract.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/manifest/terrain-contract.ts) y [terrain-v2.json](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires/.worktrees/world-environment-v2/art-pilots/world-environment-v2/manifest/terrain-v2.json):

1. **Suelo por chunks sin reescribir el motor**: `TerrainCache.build()` sigue horneando chunks de `512×512`; únicamente sustituye el color procedural plano en `buildTerrainTexture()` por muestreo periódico en coordenadas de mundo sobre los `256×256` PBR del bioma, mezclados por `TerrainRenderContract` (`height`, `slope`, `waterDist`, `forestHint`, `rockyHint`, `roadMask`).
2. **Propiedad visual vs. lógica**: `HeightField` y `shared/data.ts` (`TILE_GRASS`, `TILE_WATER`, `TILE_MOUNTAIN`) permanecen intactos. Todo sprite isométrico `sp` del manifiesto se dibuja a escala `0.5` (`1x`) en `(px - sp.ax * 0.5, py - sp.ay * 0.5, sp.w * 0.5, sp.h * 0.5)`.
3. **Orden de profundidad (`render.ts`)**: los puentes se ordenan con `depth = tx + ty - 0.05` para quedar siempre debajo de las unidades que los cruzan; los zócalos (`skirt_*`) van a `cx + cy - 0.1` debajo del edificio.

### B. Interfaz visual-topográfica para Opus (Tactical Warfare 2.0)

`TacticalTerrainVisualMeta` expone únicamente descriptores visuales y topográficos neutros para que el módulo táctico de Opus lea el entorno sin que el arte imponga bonificaciones de combate:

- `elevationTier`: `0 | 1 | 2 | 3`
- `slopeClass`: `'flat' | 'gentle' | 'steep_ramp' | 'cliff_wall'`
- `surfaceMaterial`: `MaterialId`
- `visualCover`: `'none' | 'light_scrub' | 'dense_canopy' | 'rock_outcrop'`
- `passageTag`: `'open_ground' | 'narrow_pass' | 'ford_or_bridge' | 'blocked_peak'`
- `isBridgeCrossing`: `boolean`
- `hasHighGroundLip`: `boolean`

---

## 7. Pruebas de Exportación, Licencias y Reproducibilidad

- **Licencias (`manifest/credits.json`)**:
  - Todo el arte nuevo de terreno, elevaciones, vegetación, agua, caminos y puentes es **obra original `CC0 1.0`** generada proceduralmente con Blender 5.2 Cycles.
  - Verificado con `tools/art/licenses.mjs` (`ALLOWED`, `OUTPUT_LICENSES`, `sheetLicense` → **`CC-BY-SA 4.0`** compatible con el paquete del juego).
  - Los sprites oficiales de edificios, unidades y árboles antiguos usados solo como referencia en las capturas conservan sus créditos originales en `client/public/art/LICENSE.txt`.
- **Validación automatizada**:
  - `npx vitest run server/test/world-environment-v2.test.ts server/test/art.test.ts` → **16/16 pruebas aprobadas** (esquema del manifiesto, cobertura de los 3 biomas, paridad exacta `floor(w/2)×floor(h/2)` de `.lo.png`, límites `<= 2048 px`, rectángulos de atlas válidos, presupuesto de VRAM/disco, licencias y 10 capturas PNG presentes).
  - `npm run typecheck` → **0 errores**.
- **Reproducción completa desde cero**:
  1. `blender --background --python-exit-code 1 --python tools/art/world-environment-v2/build_materials.py`
  2. `blender --background --python-exit-code 1 --python tools/art/world-environment-v2/build_elevations.py`
  3. `blender --background --python-exit-code 1 --python tools/art/world-environment-v2/build_water_roads.py`
  4. `blender --background --python-exit-code 1 --python tools/art/world-environment-v2/build_vegetation.py`
  5. `node tools/art/world-environment-v2/pack.mjs`
  6. `node tools/art/world-environment-v2/capture.mjs`

---

## 8. Handoff y Estado de Rama

- **Rama**: `art/world-environment-v2` (creada desde `a73b038` en `.worktrees/world-environment-v2`).
- **Archivos oficiales modificados**: **ninguno** (`client/public/art/`, `client/src/`, `server/src/`, `shared/`, `scripts/`, lanzadores, puerto `8080`, red y audio permanecen intactos).
- **Siguiente paso sugerido tras revisión**:
  1. Revisar las capturas y abrir `viewer.html` desde un servidor local estático para inspeccionar los 3 biomas.
  2. Cuando se apruebe la integración, conectar `TerrainCache` en `client/src/terrainRender.ts` contra `terrain-contract.ts` y exponer `TacticalTerrainVisualMeta` hacia el módulo de Opus.

## T4 match renderer

The match client samples the approved ground, path, rocky slope, shoreline and water materials in the existing terrain chunks. It uses the approved peak and tree atlases in the depth-sorted draw list. The biome is chosen from the received tiles and elevation levels, so the teacher and students see the same palette when they reconnect. Trees shrink as wood is gathered. The minimap refreshes after the new ground texture is ready.

Trails are decorative and end before adjacent obstacles. Water uses the first frame of the corresponding biome animation. Navigation, terrain generation, elevation projection and combat still follow the authoritative map. Bridge art remains available in the art pilot and requires a map with authoritative crossing data before it can appear in matches.

Low quality loads half-resolution materials and atlases. Medium uses full-resolution materials and half-resolution atlases. High uses full resolution for both. If the new assets fail to load, the existing procedural ground and sprites continue to render.
