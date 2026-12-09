# Next-Generation Units Pilot (T3) — `art/nextgen-units-t3`

Isolated next-generation character art and animation pilot for Classroom Empires, establishing a new quality standard for military units while maintaining **100% Canvas 2D runtime compatibility** and **visual scale cohesion** with the T1 Roman pilot (`art-pilots/roman-revamp/`).

---

## 1. Units Included

| Unit Key | Sheet ID | Civilization & Role | Key Visual & Animation Highlights |
|---|---|---|---|
| `vikings/huscarl` | `pilot-vikings-huscarl-3d` | Viking Era 2 Heavy Infantry | Iron nasal conical *spangenhelm* (no horns), chainmail *byrnie* hauberk over team-colored wool tunic + shoulder sash, *winingas* leg wraps, large round painted shield slung on back, and long-hafted Petersen Type M **Dane axe** with true two-handed IK cleave (`attack`, `hit: 4`). |
| `mongols/horse_archer` | `pilot-mongols-horse_archer-3d` | Mongol Era 2 Mounted Skirmisher | Anatomically proportioned Mongolian steppe horse with 3-segment articulated legs, 2-beat diagonal trot (`walk`), 4-beat gallop (`run`), stationary draw (`attack`, `hit: 5`), **shoot-on-the-move gallop** (`charge`, `hit: 7`), lamellar cuirass, *deel* coat, conical Mongol helmet + open aventail, birch-bark quiver, and composite recurve bow. |

---

## 2. Directory Layout

- `art-pilots/nextgen-units/source/` — Editable Blender 5.2 `.blend` source files (`vikings-huscarl.blend`, `mongols-horse_archer.blend`).
- `art-pilots/nextgen-units/exports/units/` — Packed, trimmed (even-coordinate), 256-color quantized `oga8` sprite sheets and `.lo.png` half-resolution LOD copies.
- `art-pilots/nextgen-units/manifest/` — Standalone experimental manifests (`units.pilot.json`, `credits.pilot.json`). Official `client/public/art/` is untouched.
- `art-pilots/nextgen-units/viewer/` — Interactive HTML5 Canvas 2D animation viewer (`index.html`) supporting single-unit inspection, 8-direction auto-rotate, terrain & team-color switching, ground-stride motion testing, and 1× live regiment view.
- `art-pilots/nextgen-units/comparisons/` — Automated Chrome CDP comparison PNGs (`01`–`04`) and FFmpeg animated GIF previews.
- `art-pilots/nextgen-units/HISTORICAL_NOTES.md` — Historical reference sheets separating documented facts, accepted reconstructions, and RTS readability decisions.
- `art-pilots/nextgen-units/LICENSE.md` — Provenance and licensing statement (100% original procedural 3D assets).
- `tools/art/nextgen-units/` — Reproducible Blender + Node pipeline (`common.py`, `build_huscarl.py`, `build_horse_archer.py`, `pack.mjs`, `compare.mjs`).

---

## 3. Reproducible Build Pipeline

Verified on Windows 11 with **Blender 5.2.2 LTS** (`Cycles` CPU), **Node.js v24.19.0**, **Google Chrome**, and **FFmpeg 9.0.2**:

```powershell
# 1. Optional fast preview renders (~4 s each)
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\nextgen-units\build_huscarl.py -- --preview
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\nextgen-units\build_horse_archer.py -- --preview

# 2. Full 8-direction renders (Huscarl: 336 poses ~60 s; Horse Archer: 448 poses ~108 s)
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\nextgen-units\build_huscarl.py
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools\art\nextgen-units\build_horse_archer.py

# 3. Pack, trim (even coords), grayscale-normalize masks, quantize, measure strides, build .lo.png
node tools\art\nextgen-units\pack.mjs

# 4. Capture Chrome CDP comparison boards + FFmpeg GIF previews
node tools\art\nextgen-units\compare.mjs

# 5. Run automated validation & official art suite
npx vitest run server/test/nextgen-units-pilot.test.ts server/test/roman-pilot-art.test.ts server/test/art.test.ts --maxWorkers=2
```

---

## 4. Integration Contract for Claude (Zero Renderer Rewrite)

`art-pilots/nextgen-units/manifest/units.pilot.json` follows the exact `Manifest` schema consumed by `client/src/art.ts`:
- Orientation order: `o: "oga8"` (`S, SE, E, NE, N, NW, W, SW`).
- World scale: `scale: 0.4` (matching Roman Legionary & Triarius ~35 px foot-soldier world height).
- Trimmed atlas rectangles `r` and team-mask rectangles `m` at even `(x, y)` coordinates, `maskY` offset for half-res `TINT_SCALE = 0.5` tinting, and `.lo.png` half-resolution sheets.
- Server combat hit sync: `attack.hit = 4` (Huscarl, 8 frames @ 12 fps) and `attack.hit = 5` / `charge.hit = 7` (Horse Archer, 8f @ 12 fps and 12f @ 16 fps).
- Ground stride sync: real measured `walk.st` and `run.st` values in tiles/cycle (`charge` inherits `run.st` automatically in `client/src/art.ts`).

### Technical Notes & Future Pipeline Enhancements
1. **Bowstring & Arrow Projectile Sync**: `Horse Archer` uses `attack.hit = 5` and `charge.hit = 7` so the client spawns arrows right as the bowstring snaps forward; no renderer change is required (`client/src/attackSync.ts` already reads `a.hit`).
2. **Optional Hit-Reaction Animation**: Classroom Empires currently applies a `lighter` flash (`u.hf`) in `client/src/art.ts` on damage instead of a separate `hit` animation row. Because `client/src/art.ts` does not consume a `hurt` state yet, adding an unreferenced row would inflate GPU atlas size without runtime effect. If Claude adds a `hurt` animation contract later, both `.blend` rigs can export an 8-dir `hurt` row cleanly.
3. **Experimental Hot-Override**: Copying `exports/units/*.png` and writing `manifest/units.pilot.json` paths under `client/public/art/experimental/units.json` activates both units immediately in-game via `client/src/art.ts`'s built-in experimental loader without altering official manifests.
