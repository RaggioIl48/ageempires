# Roman Civilization Visual Overhaul Pilot Report (T1)

- **Branch**: `art/roman-visual-overhaul`
- **Worktree**: `C:\Users\Usuario Admin\Documents\Claude projects\Age of empires-worktrees\roman-art-overhaul`
- **Base revision**: `integration/classroom-empires-upgrade` (`bffca138132f4cb24ba4aad87ae5d10944cf19a1`)
- **Verified base ancestors**: `e7e0a2e` (Foundations benchmark fix) and `9a94b27` (Foundations desktop client origin fix)

---

## 1. Environment & Tooling Inventory

| Tool | Status | Path / Notes |
|---|---|---|
| Blender | Installed (`5.2.2 LTS`) | `C:\Program Files\Blender Foundation\Blender 5.2\blender.exe` (Cycles CPU + NumPy 2.3.4) |
| Node.js | Installed (`v24.19.0`) | `C:\Program Files\nodejs\node.exe` (`pngjs`, `ws`, `vitest`, `tsc`, `vite`) |
| Google Chrome | Installed | `C:\Program Files\Google\Chrome\Application\chrome.exe` (headless CDP screenshots on port `5187`) |
| Engram MCP / CLI | **Unavailable in runtime** | `.engram/config.json` specifies `{"project_name": "ageempires"}`; neither `engram` binary nor Engram MCP server is attached in this session |

---

## 2. Pilot Asset Inventory & Measured Metrics

All assets were modeled procedurally in Blender 5.2, rendered with exact 2:1 orthographic isometric projection parity (`HEIGHT_PX = 32 * sqrt(2) * cos(30°) ≈ 39.1918`, camera `(60°, 0°, 45°)`), and packed via Classroom Empires' existing JS modules (`pack.mjs`, `trim.mjs`, `quantize.mjs`, `stride.mjs`, `lo.mjs`, `licenses.mjs`).

### Buildings (`3x3` isometric tiles)

| Asset ID | Role | 2x HiDPI (`tiles: 6`) | 1x Native (`tiles: 3`) | Anchor `(ax, ay)` (2x) | Team Mask Coverage | Source `.blend` |
|---|---|---|---|---|---|---|
| `pilot-romans-town_center` | Forum & Curia Romana (`romans@2..4/town_center`) | `368x304` (`140,514 B`) | `184x152` (`40,356 B`) | `(184, 209.6)` | `3.9%` (`14,931 B` mask) | `art-pilots/roman-revamp/source/romans-town_center.blend` |
| `pilot-romans-castrum` | Castrum Legionis (`romans/castrum`) | `382x310` (`143,112 B`) | `191x155` (`40,033 B`) | `(191, 216.6)` | `2.9%` (`13,662 B` mask) | `art-pilots/roman-revamp/source/romans-castrum.blend` |

### Infantry Units (`oga8`, 8 directions × 5 animations, `scale: 0.4`, `attack.hit = 4`)

| Sheet ID | Unit Key | Full Atlas | `.lo.png` (Half-Res) | Measured `walk.st` | Measured `run.st` | Source `.blend` |
|---|---|---|---|---|---|---|
| `pilot-romans-legionary-3d` | `romans/legionary` | `1906x1824` (`881,807 B`) | `953x912` (`283,325 B`) | `0.692` tiles/cycle | `1.087` tiles/cycle | `art-pilots/roman-revamp/source/romans-legionary.blend` |
| `pilot-romans-triarius-3d` | `romans/triarius` | `2592x2468` (`1,070,822 B`) | `1296x1234` (`346,961 B`) | `0.692` tiles/cycle | `1.087` tiles/cycle | `art-pilots/roman-revamp/source/romans-triarius.blend` |

- **Animations included per unit**: `idle` (6f @ 4 fps, loop), `walk` (10f @ 12 fps, loop), `run` (10f @ 15 fps, loop), `attack` (8f @ 12 fps, `hit: 4`, loop), `die` (8f @ 10 fps, `loop: false`).
- **Atlas invariants**: All trimmed frame rects `r` and team mask rects `m` reside at even `(x, y)` coordinates inside sheet and cell bounds, with neutral grayscale normalization prior to 256-color quantization.

---

## 3. Comparison Scene Captures

Generated via `node tools/art/roman-revamp/compare.mjs` (local HTTP on ephemeral port `5187` + headless Chrome CDP):
1. [compare-1x-in-game-scene.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/roman-art-overhaul/art-pilots/roman-revamp/comparisons/compare-1x-in-game-scene.png) — 1:1 exact world-scale diorama (`1280x760`) comparing official Romans vs pilot Romans in Crimson (`#c92a2a`) and Blue (`#2f6fd6`).
2. [compare-buildings-closeup.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/roman-art-overhaul/art-pilots/roman-revamp/comparisons/compare-buildings-closeup.png) — 2× architectural inspection (`1280x880`) showing Crimson/Blue team tinting, raw `.team.png` masks, and `3x3` isometric tile diamond grounding.
3. [compare-units-8dir-sheet.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/roman-art-overhaul/art-pilots/roman-revamp/comparisons/compare-units-8dir-sheet.png) — 2.2× 8-direction turnaround (`S, SE, E, NE, N, NW, W, SW`) and `walk/run/attack/die` comparison (`1280x980`).

---

## 4. Pipeline Limitations & Non-Rewrite Recommendations

Documented in detail in [art-pilots/roman-revamp/README.md](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/roman-art-overhaul/art-pilots/roman-revamp/README.md#L64-L82):
- Software rasterizer `raster.mjs` lacks specular/rim lighting → Cycles PBR offline renders bridge the gap cleanly.
- `client/src/art.ts` lacks `experimental/buildings.json` override and explicit `SpriteDef.scale` → ~12-line optional extension proposed (zero renderer rewrite).
- `tools/art/forts.mjs` omits unique faction buildings (`castrum`), leaving `romans/castrum` on Canvas2D fallback → solved immediately by adding `romans/castrum` to `buildings.json`.
- Official `city-romans-town_center.team.png` is nearly empty → solved via Holdout-occluded mask rendering.
- Shared 255-color palette in `quantize.mjs` → mitigated by grayscale-normalizing masks before quantization.

---

## 5. Verification & Isolation Status

- `client/public/art/`, `client/src/`, `server/src/`, `shared/`, `scripts/`, `.github/`, port `8080`, WebSockets, PIN, and launcher scripts remain **100% untouched**.
- Validated by `server/test/roman-pilot-art.test.ts` alongside official `server/test/art.test.ts` and `npm run typecheck`.
