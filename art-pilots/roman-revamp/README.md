# Roman Civilization Visual Overhaul — Pilot Package (`art/roman-visual-overhaul`)

Isolated 4-asset technical art pilot for Classroom Empires' **Roman civilization**, built from Foundations Release (`integration/classroom-empires-upgrade`, `bffca13`, containing `e7e0a2e` and `9a94b27`) without altering the official `client/public/art/` catalog, renderer, or game logic.

---

## 1. Historical & Gameplay Typology Rationale

Classroom Empires models the Roman faction around **Era 2 (Medieval / Classical-Imperial Continuity)** mechanics:
- **Faction traits (`shared/data.ts`)**: `Roman engineering` (+30% build speed), `Legion discipline` (-35% morale loss), `+15% infantry HP`, `+1 armor`, and unique building `Castrum` (`size: 3`, shoots arrows like a fort, trains `legionary`, `scorpion`, `triarius`).
- **Selected 4-asset pilot slice**:
  1. `romans/town_center` (`3x3` tiles, Eras 2–4) — **Forum & Curia Romana**: replaces the washed-out 0 A.D. civic centre (whose `.team.png` mask was nearly empty) with an immediately recognizable travertine-and-marble basilica, hexastyle portico, crimson tympanum with golden *Aquila*, ribbed terracotta *imbrex/tegula* roof, colonnaded civic arcade, and prominent team-colored *vexilla* + *velarium*.
  2. `romans/castrum` (`3x3` tiles, Era 2 unique building) — **Castrum Legionis**: currently lacks any sprite in `client/public/art/buildings.json` and falls back to flat Canvas2D boxes in `client/src/sprites.ts`. Replaced with a fortified ashlar-and-timber Roman camp featuring four terracotta-roofed corner *turres*, crenellated walls (*pinnae*), arched *Porta Praetoria* gatehouse, internal *Principia* command hall, curved wall *scuta*, and twin *vexilla*.
  3. `romans/legionary` (Era 2 unique infantry, `oga8`, `scale: 0.4`) — **Imperial Roman Legionary**: articulated steel *lorica segmentata* cuirass, brass *humeralia* fasteners, crested Imperial *galea*, broad steel *gladius*, and upright curved rectangular *scutum* with gilded *umbo* and team-colored field.
  4. `romans/triarius` (Era 2 unique veteran spearman, `oga8`, `scale: 0.4`) — **Veteran Roman Triarius**: distinct from the Legionary at first glance via gilded bronze *lorica squamata*, bronze greaves, tall sweeping plumed helmet, sculpted flowing team-colored *sagum* cloak, curved oval bronze-rimmed shield, and long *hasta* spear with pennant.

---

## 2. Directory Layout

- `art-pilots/roman-revamp/source/` — Editable Blender 5.2 `.blend` source files (`romans-town_center.blend`, `romans-castrum.blend`, `romans-legionary.blend`, `romans-triarius.blend`).
- `art-pilots/roman-revamp/exports/buildings/` — Cropped RGBA PNG + Holdout-occluded neutral grayscale `.team.png` masks (`2x` HiDPI `tiles: 6` and `1x` native `tiles: 3`).
- `art-pilots/roman-revamp/exports/units/` — Packed, trimmed (even-coordinate), 256-color quantized `oga8` sprite sheets (`pilot-romans-legionary-3d.png`, `pilot-romans-triarius-3d.png`) and `.lo.png` half-resolution LOD sheets.
- `art-pilots/roman-revamp/manifest/` — Standalone manifest fragments (`buildings.pilot.json`, `units.pilot.json`, `credits.pilot.json`).
- `art-pilots/roman-revamp/comparisons/` — Standalone Canvas2D isometric comparison test page (`comparison.html`) and real-scale / 2x comparison captures.
- `tools/art/roman-revamp/` — Fully reproducible Blender + Node pipeline (`common.py`, `build_town_center.py`, `build_castrum.py`, `build_units.py`, `pack.mjs`, `compare.mjs`).

---

## 3. Reproducible Build Pipeline

Requirements verified on this workstation:
- **Blender 5.2.2 LTS** (`C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`, headless Cycles CPU)
- **Node.js v24.19.0** (`tools/art/*.mjs` dependencies: `pngjs`, `ws`)
- **Google Chrome** (`C:\Program Files\Google\Chrome\Application\chrome.exe`, optional for automated comparison captures)

```powershell
# 1. Render 2x HiDPI Roman buildings + .blend sources (~10 s total)
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\roman-revamp\build_town_center.py
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\roman-revamp\build_castrum.py

# 2. Render 8-direction animated units (5 anims x 8 dirs = 336 poses each, ~2 min total)
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\roman-revamp\build_units.py -- all

# 3. Pack, trim, quantize, measure strides, build .lo.png, and emit pilot manifests
node tools\art\roman-revamp\pack.mjs

# 4. (Optional) Capture Chrome CDP comparison screenshots on ephemeral port 5187
node tools\art\roman-revamp\compare.mjs

# 5. Validate pilot package invariants + official art suite
npx vitest run server/test/roman-pilot-art.test.ts server/test/art.test.ts --maxWorkers=2
```

---

## 4. T1 catalog integration

The T1 candidate applies the pilot with `tools/art/roman-revamp/install.mjs` after the standard art
generator writes its catalogs. The installer copies the packaged exports, adds their credits and
updates only the six approved Roman aliases. Era 1 keeps the Roman civic centre from 0 A.D.
Forum & Curia Romana appears from Era 2 onwards. The Castrum and both infantry types use the
existing building and unit renderers.

### Original pilot handoff

Once Claude completes the cross-civilization historical review and approves visual integration:

1. **Copy final sprites** (keeping filenames clean or renaming without `pilot-`):
   - Copy `art-pilots/roman-revamp/exports/buildings/*.png` → `client/public/art/buildings/`
   - Copy `art-pilots/roman-revamp/exports/units/*.png` → `client/public/art/units/`
2. **Merge `credits.json`**:
   - Add `packs["ce-roman-pilot"]` and `items["ce:roman-pilot"]` from `art-pilots/roman-revamp/manifest/credits.pilot.json` into `client/public/art/credits.json`.
   - Note: `tools/art/licenses.mjs` normalizes `CC0` sources into combined sheet license `CC-BY-SA 4.0` when `sheetLicense()` runs; keep `credits.pilot.json` entry intact so `server/test/art.test.ts` passes all license checks.
3. **Merge `buildings.json`**:
   - Merge `sprites` from `art-pilots/roman-revamp/manifest/buildings.pilot.json` into `client/public/art/buildings.json` (rewriting paths from `exports/buildings/...` to `buildings/...`).
   - Update `map`:
     - `romans@2/town_center`, `romans@3/town_center`, `romans@4/town_center` → `["pilot-romans-town_center"]` (uses 2x `tiles: 6` sprite cleanly via existing `Math.min(1, size / sp.tiles)` in `client/src/art.ts`, or `pilot-romans-town_center-1x` for half bandwidth).
     - `romans/castrum` → `["pilot-romans-castrum"]` (automatically replaces the Canvas2D procedural fallback in `client/src/sprites.ts` because `artOf()` checks `buildingSprite()` before falling back!).
4. **Merge `units.json`**:
   - Merge `sheets` from `art-pilots/roman-revamp/manifest/units.pilot.json` into `client/public/art/units.json` (rewriting `exports/units/...` to `units/...`).
   - Point `units["romans/legionary"]` → `"pilot-romans-legionary-3d"` and `units["romans/triarius"]` → `"pilot-romans-triarius-3d"`.
5. **Re-run verification**:
   - `npx vitest run server/test/art.test.ts --maxWorkers=2`
   - `npm run typecheck`
   - `npm run build`

---

## 5. Art System Limitations Found & Minimal Non-Rewrite Proposals

During production, five concrete limitations in the existing art pipeline were identified and documented without modifying the renderer or official pipeline:

1. **Software rasterizer (`tools/art/raster.mjs`) lacks specular highlights, rim lighting, and cast shadows**:
   - *Impact*: Metallic armor, bronze crests, and classical stonework look flat compared to PBR materials, reducing silhouette separation at 1× game scale.
   - *Minimal fix*: Keep Cycles offline rendering (`tools/art/roman-revamp/common.py`) for revamped hero assets, or add a ~15-line Blinn-Phong specular + rim-light term inside `raster.mjs` without altering client rendering.
2. **Client `art.ts` has no `experimental/buildings.json` override and ties resolution scale to `sp.tiles`**:
   - *Impact*: `client/src/art.ts` supports `experimental/units.json` hot-override for units, but not for buildings; additionally, `placeSprite` derives scale from `Math.min(1, size / sp.tiles)`, forcing 2× HiDPI 3×3 buildings to declare `tiles: 6` (`yard` check `sp.tiles < size` stays safe, though `sp.tiles` conflates footprint and DPI).
   - *Minimal fix*: Add optional `scale?: number` on `SpriteDef` (`k = Math.min(1, size / sp.tiles) * (sp.scale ?? 1)`) and load `experimental/buildings.json` alongside `experimental/units.json` (~12 lines in `client/src/art.ts`, zero renderer rewrite).
3. **`tools/art/forts.mjs` does not generate unique faction buildings (`castrum`, `ordu`, `nemeton`, etc.)**:
   - *Impact*: `castrum` had no entry in `buildings.json` and rendered as a flat beige box via `sprites.ts` fallback.
   - *Minimal fix*: `client/src/art.ts` already queries `${faction}/${type}` in `buildingArt.map` before falling back — simply registering `romans/castrum` in `buildings.json` activates full sprite rendering with zero client code changes.
4. **Existing `city-romans-town_center.team.png` has near-zero visible player color**:
   - *Impact*: The 0 A.D. Roman civic centre has almost no player-colored geometry, making team ownership hard to read at a glance.
   - *Minimal fix*: Use a Holdout-occluded mask render pass (`render_beauty_and_mask` in `common.py`) over prominent Roman *vexilla*, banners, awnings, and shields, followed by neutral grayscale normalization in `pack.mjs`.
5. **Global 255-color quantization (`tools/art/quantize.mjs`) shares palette entries between RGB frames and grayscale team masks**:
   - *Impact*: Warm/cool lighting tints on mask pixels can steal palette slots or introduce slight chroma drift when multiplied by team colors.
   - *Minimal fix*: Normalize mask regions (`y >= maskY`) to pure neutral grayscale `(lum, lum, lum)` prior to `quantize()`, as implemented in `tools/art/roman-revamp/pack.mjs`.
