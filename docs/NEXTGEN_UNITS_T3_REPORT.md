# Next-Generation Units Pilot Report (T3) — Viking Huscarl & Mongol Horse Archer

- **Branch**: `art/nextgen-units-t3`
- **Worktree**: `C:\Users\Usuario Admin\Documents\Claude projects\Age of empires-worktrees\nextgen-units-t3`
- **Verified Base Revision**: `a73b038` (`integration/classroom-empires-upgrade`, tagged `classroom-empires-t2a-candidate` — latest official candidate in Git, ahead of `main` `6924378`, not yet promoted to `main`)
- **Reference Benchmark**: Roman Pilot T1 (`art-pilots/roman-revamp/` — `pilot-romans-legionary-3d`, `pilot-romans-triarius-3d`)

---

## 1. Environment & Tooling Verified

| Tool | Version / Status | Path / Notes |
|---|---|---|
| Blender | `5.2.2 LTS` (Cycles CPU) | `C:\Program Files\Blender Foundation\Blender 5.2\blender.exe` |
| Node.js | `v24.19.0` | Reuses `tools/art/*.mjs` (`img`, `pack`, `trim`, `quantize`, `stride`, `lo`, `licenses`) |
| Google Chrome | Installed (Headless CDP) | `C:\Program Files\Google\Chrome\Application\chrome.exe` (port `5189`) |
| FFmpeg | `9.0.2` | Generated animated preview GIFs from viewer captures |
| Engram MCP / CLI | Unavailable in session | `.engram/config.json` checked; no Engram MCP server attached in runtime |

---

## 2. Produced Assets & Measured Metrics

Both units were modeled from scratch in Blender 5.2 using procedural PBR materials, exact 2:1 orthographic isometric projection (`HEIGHT_PX = 32 * sqrt(2) * cos(30°) ≈ 39.1918`, camera `(60°, 0°, 45°)`), and matching T1 Roman lighting (`KeySun`, `RimSun`, cool sky fill).

| Sheet ID | Unit Key | Full Atlas | `.lo.png` (Half-Res) | Animations (`oga8`, `scale: 0.4`) | Measured `walk.st` | Measured `run.st` | Team Mask Cov. | Source `.blend` |
|---|---|---|---|---|---|---|---|---|
| `pilot-vikings-huscarl-3d` | `vikings/huscarl` | `1946x1862` (`881 KB`) | `973x931` (`277 KB`) | `idle` (6f@4), `walk` (10f@12), `run` (10f@15), `attack` (8f@12, `hit:4`), `die` (8f@10) | `0.692` tiles/cycle | `1.087` tiles/cycle | `33.9%` | `art-pilots/nextgen-units/source/vikings-huscarl.blend` |
| `pilot-mongols-horse_archer-3d` | `mongols/horse_archer` | `2940x2710` (`1849 KB`) | `1470x1355` (`593 KB`) | `idle` (6f@4), `walk` (10f@11), `run` (12f@16), `attack` (8f@12, `hit:5`), `charge` (12f@16, `hit:7`), `die` (8f@10) | `0.707` tiles/cycle | `2.490` tiles/cycle | `21.8%` | `art-pilots/nextgen-units/source/mongols-horse_archer.blend` |

- **GPU Texture Limit**: Both atlases stay well below the `5120px` cap (`1946px` and `2940px`).
- **Stride Parity**: Viking Huscarl matches Roman Legionary/Triarius (`0.692` / `1.087`), and Mongol Horse Archer measures `0.707` (2-beat trot) and `2.490` (4-beat gallop, strictly within `stride.mjs` cavalry bounds `[1.1, 2.5]`).
- **Atlas Invariants**: Even `(x, y)` coordinates on all trimmed rects `r` and team-mask rects `m`; neutral grayscale normalization (`maxChroma <= 2`) before 256-color quantization.

---

## 3. Quality Improvements Over Legacy Units

### A. Viking Huscarl (`vikings/huscarl`)
- **Fixed Legacy Issues**: Replaces the small dark 0 A.D. proxy wearing a bronze Persian conical helmet, red Roman cape, and small one-handed hatchet.
- **New Standard**: Late-Viking iron **nasal conical spangenhelm** (no horns) with chainmail aventail, Voronoi-textured **chainmail hauberk**, wool *winingas* leg wraps, large round painted shield slung diagonally on the back, and a broad **Petersen Type M two-handed Dane axe** driven by 2-bone arm IK so both hands stay locked on the haft throughout the overhead wind-up and diagonal cleave (`hit: 4`).

### B. Mongol Horse Archer (`mongols/horse_archer`)
- **Fixed Legacy Issues**: Replaces the dark low-contrast rider on a stiff horse with faint bow visibility.
- **New Standard**: Compact chestnut-bay Mongolian steppe horse with sculpted barrel, smooth shoulder/knee joints, flowing tail, **2-beat diagonal trot** (`walk`), and **4-beat asymmetric gallop** (`run` & `charge`) calibrated to eliminate hoof skating; rider in lacquered lamellar cuirass, team-colored *deel*, conical Mongol helmet with open-front aventail, birch-bark quiver with white-fletched arrows, and an animated **composite recurve bow** drawn and loosed both stationary (`attack`, `hit: 5`) and **at a full gallop** (`charge`, `hit: 7`).

---

## 4. Visual Validation & Interactive Viewer

- **Interactive Viewer**: [art-pilots/nextgen-units/viewer/index.html](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/nextgen-units-t3/art-pilots/nextgen-units/viewer/index.html)
  - Supports unit switching (Next-Gen T3, Legacy 0 A.D., Roman T1), all animations, 8 directions + auto-rotate, frame-stepping, speed control, `1x`/`2x`/`3x` zoom, 6 team colors, 4 terrain backgrounds, ground-scroll stride verification, and 1× live regiment mode.
- **Captured Comparison Boards** (`art-pilots/nextgen-units/comparisons/`):
  1. `01-huscarl-turnaround-and-anims.png` — 2.0× 8-direction turnaround & all 5 animations vs legacy Huscarl.
  2. `02-horse-archer-turnaround-and-anims.png` — 1.65× 8-direction turnaround & all 6 animations (including `charge`) vs legacy Horse Archer.
  3. `03-ingame-1x-regiment-and-romans.png` — Exact 1× game-scale regiment formation alongside Roman T1 Legionary & Triarius and legacy units.
  4. `04-team-colors-and-terrains.png` — Crimson, Blue, Gold, and Emerald across Meadow, Steppe, Nordic Snow, and Battle Mud at 2× and 1×.
  5. Animated GIF previews: `huscarl-attack-preview.gif` and `horse-archer-charge-preview.gif`.

---

## 5. Coordination with Claude & Isolation Status

- **Strict Isolation**: `client/public/art/`, `client/src/`, `server/src/`, `shared/`, WebSockets, port `8080`, PIN auth, combat rules, economy, and audio remain **100% untouched**.
- **Integration Handoff**: `manifest/units.pilot.json` and `manifest/credits.pilot.json` use the exact schema expected by `client/src/art.ts`. Note that Classroom Empires currently uses a `lighter` flash (`u.hf`) for hit reactions rather than a separate `hurt` animation row; if Claude introduces a `hurt` state in `client/src/art.ts`, both `.blend` rigs can export an 8-direction `hurt` row cleanly.
- **Licensing**: 100% original procedural 3D models (`CC0 1.0` source in `credits.pilot.json`, `CC-BY-SA 4.0` normalized sheet output via `tools/art/licenses.mjs`, zero 0 A.D. derived meshes).
