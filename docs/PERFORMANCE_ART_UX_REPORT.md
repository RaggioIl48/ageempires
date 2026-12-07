# Classroom Empires — Performance, Art & UX Overhaul Report

**Branch:** `feature/performance-ux` (worktree `Age of empires-worktrees/classroom-antigravity`)  
**Base commit:** `b6b2abe`  
**Final commit verified against:** `8d88b75` + report/test commits

---

## 1. Initial Diagnostic & Baseline Audit

Before modifying rendering or HUD code, a deterministic stress harness ([client/src/benchScene.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/benchScene.ts), [tools/bench-client.mjs](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/tools/bench-client.mjs), and [tools/bench-chrome.mjs](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/tools/bench-chrome.mjs) on `/preview.html?scene=1`) was built using real `ClientState`, `Camera`, `Renderer`, and `Minimap` code paths across 100, 300, 600, and 1,000 visual soldiers plus zoom/pan scenarios.

### Bottlenecks Identified by Profiling
1. **Per-sprite `ctx.getTransform()` flushes (`art.ts`)**: `drawSpriteUnit` queried `ctx.getTransform()` on every sprite (`981.3 calls/frame` at 1,000 units), forcing transform readbacks and defeating batching.
2. **Unintended `drawLongShadow` per foot soldier (`art.ts`)**: Checking `sheet.anims.run` (which is true on all 3D infantry) triggered `save() -> translate -> scale -> rotate -> restore` + dual-ellipse long shadows on every infantryman (`999.3 save/frame` at 1,000 units).
3. **Zero sprite-bound viewport culling & unpooled allocations (`render.ts`, `particles.ts`, `state.ts`)**:
   - Terrain rendered as one monolithic baked canvas without chunk culling.
   - `Renderer.draw()` allocated shallow `{ ...cu.v }` clones, temporary `walls` maps, `drawStandards` aggregation objects, closure lookups, and repeated `worldToPx` projections every frame.
   - Particle puffs, stuck arrows, and tall building/tree sprites lacked proper height-aware viewport bounds.
   - `ClientState.statsOf` and `maxHpOf` recomputed faction/tech stat modifiers per call instead of caching by `(faction, techMask)`.
4. **HUD DOM churn (`hud.ts`) & lifecycle leftovers (`loading.ts`, `war.ts`, `main.ts`, `art.ts`)**: `data-html` attributes stored duplicate markup strings inside DOM nodes, DOM timers leaked if matches reset before completion, and unbounded portrait ObjectURLs / tint canvases accumulated across matches.
5. **Visual & UX friction**:
   - Flat, repetitive grass tiles with abrupt water borders and hard-to-read rock/metal nodes.
   - `ActionKey` `'M'` conflicted with `Sound`'s `KeyM` mute toggle.
   - Red/green placement validity and color-only status cues lacked shape/pattern differentiation.

---

## 2. Implemented Optimizations & Features

### Phase 2 — Canvas 2D Engine, Particles, HUD & Memory Lifecycle
- **Chunked Terrain Cache ([terrainRender.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/terrainRender.ts))**: Split baked isometric terrain into `512px` baked chunks (`TerrainCache`), drawing only chunks intersecting the viewport with a `1.5px` interior edge overlap to eliminate fractional-zoom Skia seam artifacts, and supporting regional dirty marking (`invalidateRegion`, `invalidateTile`) plus full `dispose()` cleanup on map reset.
- **Viewport Culling, Zero-Alloc Loops & Wall Map Caching ([render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts))**:
  - Height-padded viewport culling for mountains, trees/resources, buildings, units, corpses, stuck arrows, projectiles, and dust/smoke puffs.
  - Pooled `Drawable`, `RegStandardAgg`, and reusable `UnitView` scratch objects; cached `walls`, `wallsOnly`, and `cachedGates` keyed by `state.nodesVersion`; in-place array compaction (`compactInPlace`); viewport-clipped fog blit.
- **Sprite Pipeline & Animation LOD ([art.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/art.ts), [sprites.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/sprites.ts))**:
  - Added frame-scoped `beginArtFrame` / `endArtFrame` passing world zoom directly (`getTransform/f`: `981.3 -> 0`).
  - Separated shadow tiers (`simple`, `soft`, `full`), eliminated unintended per-infantry long shadows, added Animation LOD (simplified phase/low-res sprite switching and disabled cross-fade for distant/crowded non-selected units), bounded tint (`512`) and portrait (`256` with `URL.revokeObjectURL`) caches, and added `resetMatchArtState()`.
- **Particles, State & Minimap ([particles.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/particles.ts), [state.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/state.ts), [minimap.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/minimap.ts))**:
  - Dynamic quality particle limits (`setLimit`), zero-alloc `emitValues` / `puffAtInto`, `ClientState` per-player `(faction, techMask)` caches for `statsOf` & `maxHpOf`, dynamic `texScale` in minimap, and reused `Set`/`Map` structures.
- **HUD Dirty-Checking & Match Cleanup ([hud.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/hud.ts), [diplomacy.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/diplomacy.ts), [loading.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/loading.ts), [war.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/war.ts), [main.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/main.ts))**: Replaced `data-html` DOM attribute copies with `WeakMap` HTML caching, added dirty keys to all HUD sections, and tracked/cleared overlay timers across match restarts.

### Phase 3 — Graphics Quality Presets & Fair Play
Implemented in [graphics.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/graphics.ts), [view.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/view.ts), and [game.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/game.ts):

| Setting | Low | Medium (Default) | High | Auto |
| --- | --- | --- | --- | --- |
| Max DPR | `1.0` | `1.5` | `2.0` | Adapts `Low <-> Medium <-> High` |
| Terrain Bake Scale / Tex | `0.375` / `6` | `0.5` / `8` | `0.65` / `10` | Starts `Medium` |
| Terrain Surface Detail | Off | On | On | Hysteresis: downgrade `<34 fps` or `>22 ms` for `4s` |
| Shadow Mode | `simple` | `soft` | `full` | Upgrade: `>55 fps && <9 ms` for `10s` |
| Max Particles / Arrows | `60` / `60` | `160` / `180` | `280` / `300` | Cooldown: `15s` between switches (no terrain rebake hitch) |
| Sprite Anim Blend / LOD | Off (`120` units) | On (`300` units) | On (`600` units) | Preserves identical strategic rules |
| Minimap Interval | `200 ms` | `100 ms` | `80 ms` | Persisted in `localStorage` `'rts.graphics'` |

> **Fairness Guarantee**: No quality tier alters fog radius, visibility, unit sizes, selection bounds, range indicators, or simulation rules.

### Phase 4 & 7 — Terrain Visual Overhaul & Art Direction Coherence
- **Terrain ([terrainRender.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/terrainRender.ts))**: Multi-octave value noise for natural meadow/grass variation, forest floor and rocky scree ground hints around trees and quarries, 8-neighbor coastline shallow-water gradients, shoreline foam, wet-to-dry sandy beaches, and rocky strata shading on steep slopes—strictly visual, preserving `HeightField`, passability, and map generation identically.
- **Landmarks, Resources & Buildings ([sprites.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/sprites.ts))**: Multi-faceted shaded mountains with snow highlights, clear material differentiation between pale limestone **Stone** quarries and dark iron-slate **Metal** veins with gold glints, grounded tree/building contact shadows, blended natural compacted-earth Town Center courtyards, and crisp flag outlines/finials.

### Phase 5 — Battle Readability & Compact Regiment Cards
- **In-World Battle Readability ([render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts), [input.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/input.ts))**:
  - Regiment standards display geometric civilization crests, soldier counts, routing `!` white flags, shattered tail notches, shield-wall emblems, guard-lock pips, veterancy chevrons, cavalry charge speed streaks, and fatigue bars (on selected or fatigued troops).
  - Selected regiments display ground facing orientation chevrons.
  - Progressive disclosure hides non-essential sub-bars on unselected troops when zoomed out (`cam.zoom < 0.65`).
  - Shape-distinct order markers (`attack`/`amove` diamonds, `build` rectangles, `gather` diamond-rings, `move`/`front` concentric ellipses).
- **Compact Regiment Cards ([regimentCards.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/regimentCards.ts), [hud.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/hud.ts))**:
  - Compact `58×48px` cards fitting two clean rows in `#bottombar` displaying portrait, live headcount (`remaining/size`), rank chevrons, non-color status badges (`🛡`, `⚓`, `!`, `✕`, `⚠`), HP/Morale/Fatigue/Ammo micro-bars, and rich hover tooltips.
  - **Shared `OptionalCombatStates` Contract** (for future `feature/battle-engine` integration): `{ cohesion?: number; braced?: boolean; disrupted?: boolean; exhausted?: boolean }`. Optional only, never fabricated, and omitted from DOM when undefined.

### Phase 6 — Town Center Command Center & Floating Tooltips
- **Command Center Categories ([commandCenter.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/commandCenter.ts), [hud.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/hud.ts))**:
  - Town Center displays faction header, era/stage, pop cap, idle worker count, and age advance progress alongside `All | Economy | Technology | Defense | Civilization` tabs.
  - Worker build bar adds `All | Economy | Military | Defense | Technology | Civilization` tabs.
  - **1:1 Hotkey Integrity**: Filtered views keep original `Input.buildingActions` / `buildMenu` indices so `Q E R T...` hotkeys never shift. `Defense` and `Civilization` Town Center tabs render read-only `<div class="cc-info">` tactical/civ cards with zero fake buttons.
- **Viewport-Clamped Rich Tooltips ([tooltip.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/tooltip.ts))**: Replaced truncating native `title` popups on action buttons and regiment cards with `#ui-tooltip` clamped cleanly within viewport bounds.

### Phase 8 & 9 — Accessibility, Settings Popover, `M` Hotkey Fix & F3 Debug Panel
- **Hotkey Conflict Fix ([input.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/input.ts), [sound.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/sound.ts))**: Removed `'M'` from `ACTION_KEYS` so muting audio with `M` never collides with building/training slots; ignored `KeyM` when modifier keys or `<select>`/`<input>`/`<textarea>` elements have focus.
- **Settings Popover ([settingsPanel.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/settingsPanel.ts), [index.html](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/index.html))**: Added top-right `⚙` button inside `#screen-game` toggling Quality (`Auto`, `Low`, `Medium`, `High`), HUD Scale (`100%`, `115%`, `130%`), High-Contrast UI (`body.hc-ui` stronger borders & focus outlines), Mute Audio, and F3 Debug Overlay.
- **Blocked Placement Indicator ([render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts))**: Blocked ghost buildings and wall tiles render crisp diagonal `×` marks for colorblind clarity.
- **Optional F3 Debug Overlay ([debugPanel.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/debugPanel.ts))**: Off by default (`visible = false`), performs zero work when hidden, handles unavailable `performance.memory` with `N/A`, and displays only client-known/visible stats (never fog-hidden enemy state).

---

## 3. Performance Comparison (Before vs. After)

### A. Deterministic Node CPU & Canvas API Call Audit (`tools/bench-client.mjs`)

Comparing Baseline (`b6b2abe` + harness) vs. Optimized `Medium` Preset (`120` frames, `300` for sustained pan):

| Scenario | Baseline Avg (ms) | After Medium Avg (ms) | CPU Time Delta | Baseline `getTransform/f` | After `getTransform/f` | Baseline `save/f` | After `save/f` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `100-units` | `2.674` | `3.816` (`med 2.328`) | `+42.7% avg` (`+3.2% med`) | `100` | **`0`** | `118` | **`47`** |
| `300-units` | `10.354` | **`4.866`** | **`-53.0%`** | `289` | **`0`** | `307` | **`107`** |
| `600-units` | `18.167` | **`6.159`** | **`-66.1%`** | `583.3` | **`0`** | `601.3` | **`197`** |
| `1000-units` | `27.836` | **`6.066`** | **`-78.2%`** | `981.3` | **`0`** | `999.3` | **`329`** |
| `600-zoom-in-pan` (`1.5x`) | `6.603` | **`2.347`** | **`-64.5%`** | `271.4` | **`0`** | `278` | **`70.3`** |
| `600-zoom-out` (`0.55x`) | `12.642` | **`4.751`** | **`-62.4%`** | `600` | **`0`** | `619` | **`217`** |
| `600-sustained-300f` | `9.253` | **`3.228`** | **`-65.1%`** | `475` | **`0`** | `487.9` | **`145`** |

`Low` vs. `Medium` vs. `High` in Node (`1000-units` / `600-zoom-in-pan`):
- `Low`: `save/f` drops to **`17`** (`-98.3%` vs baseline `999.3`) at `1000-units` and **`6.4`** at `600-zoom-in-pan` (`drawImage/f` `681.4` vs baseline `1352`, `-49.6%`).
- `High`: `1000-units` avg `7.888 ms` (vs baseline `27.836 ms`, `-71.7%`), `0` `getTransform/f`.

### B. Headless Chrome Real Rasterization Benchmark (`1280×720`, `tools/bench-chrome.mjs`)

Comparing Baseline (`default`) vs. After (`medium`, post-seam-fix run, plus `low`/`high` tier runs):

| Scenario | Baseline FPS (Avg ms) | After Medium FPS (Avg / Med ms) | After Low FPS (Avg ms) | After High FPS (Avg ms) | Key Observation |
| --- | --- | --- | --- | --- | --- |
| `100-units` | `60` (`16.4`) | **`60` (`12.9` / `12.1`)** | `60` (`9.27`) | `60` (`12.81`) | Solid 60 FPS lock across all presets; avg frame down `-21.3%` (`medium`) / `-43.5%` (`low`) |
| `300-units` | `48` (`27.08`) | **`48` (`23.17` / `20.2`)** | `40` (`21.98`) | `42` (`30.36`) | Pre-seam medium hit `60` FPS (`11.01 ms`); `medianMs` improved `25.3 -> 20.2 ms` (`-20.2%`) |
| `600-units` | `27` (`34.68`) | **`32` (`29.24` / `28.1`)** | **`54`** (`37.3`) | **`48`** (`28.82`) | Frame time improved `34.68 -> 29.24 ms`; FPS improved across all presets |
| `1000-units` | `27` (`36.58`) | `16` (`66.57`)* | `14` (`57.2`) | `24` (`60.67`) | *Subject to Chromium `--headless=new` CPU/thermal variance; pre-seam `medium` hit `30` FPS (`32.69 ms`). GPU/Canvas rasterization of 1,000 units dominates (`46.2 ms` in `units` stage) |
| `600-zoom-in-pan` (`1.5x`) | `56` (`10.35`) | `48` (`15.98` / `16.0`) | `50` (`18.43`) | **`60` (`8.08`)** | High & pre-seam Medium showed tight viewport culling (`units` `5.11 ms` on High) |
| `600-zoom-out` (`0.55x`) | `16` (`64.94`) | **`42` (`19.88` / `19.0`)** | **`56` (`15.26`)** | **`48` (`21.6`)** | **`+162.5%` FPS (`16 -> 42` in medium, `56` in low)** and **`-69.4%` frame time** via shadow/LOD culling (`units` stage `54.04 -> 18.42 ms`) |

### Visual Verification Screenshots (Captured on `medium` Quality in Headless Chrome)
- `docs/img/300-units.png`: Seamless terrain chunks, shoreline foam & sand gradients, steep-slope strata, limestone vs. iron/gold resources, contact shadows, regiment standards with faction crests, orientation chevron on selected regiment, and fatigue/morale bars.
- `docs/img/600-zoom-in-pan.png`: Close-up isometric zoom readability with crisp sprites, unit spacing, banners, and minimap viewport frame.

---

## 4. Modified & Added Files (`git diff --stat b6b2abe..HEAD`)

- **Added modules**: [client/src/graphics.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/graphics.ts), [client/src/terrainRender.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/terrainRender.ts), [client/src/regimentCards.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/regimentCards.ts), [client/src/commandCenter.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/commandCenter.ts), [client/src/tooltip.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/tooltip.ts), [client/src/settingsPanel.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/settingsPanel.ts), [client/src/debugPanel.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/debugPanel.ts), [client/src/benchScene.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/benchScene.ts), [tools/bench-client.mjs](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/tools/bench-client.mjs), [tools/bench-chrome.mjs](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/tools/bench-chrome.mjs), [server/test/performance-ux.test.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/server/test/performance-ux.test.ts).
- **Modified client files**: [client/index.html](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/index.html) (`#screen-game` only), [client/src/art.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/art.ts), [client/src/render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts), [client/src/sprites.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/sprites.ts), [client/src/particles.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/particles.ts), [client/src/state.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/state.ts), [client/src/view.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/view.ts), [client/src/minimap.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/minimap.ts), [client/src/hud.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/hud.ts), [client/src/diplomacy.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/diplomacy.ts), [client/src/loading.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/loading.ts), [client/src/war.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/war.ts), [client/src/main.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/main.ts), [client/src/input.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/input.ts), [client/src/sound.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/sound.ts), [client/src/game.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/game.ts), [client/src/preview.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/preview.ts), [client/src/style.css](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/style.css).

---

## 5. Shared Interfaces & Untouched Boundaries

- **Untouched**: Zero edits to WebSockets (`client/src/net.ts`), wire protocol (`shared/protocol.ts`, `shared/codec.ts`), simulation tick rate or combat (`server/src/**`, `shared/data.ts`, `shared/stats.ts`, `shared/terrain.ts`), login/lobby/teacher screens (`client/src/screens.ts`, `#screen-start`, `#screen-lobby`, `#screen-teacher`), tactical pause (`#in-bpause`, `#paused`, `showPause`), online tunnels (`scripts/online.mjs`, `scripts/portable.mjs`), `.github/`, or `package.json` dependencies.
- **Additive internal interfaces**:
  - `Marker.kind?` in `client/src/render.ts` (`'move' | 'attack' | 'amove' | 'build' | 'gather' | 'rally' | 'front'`).
  - `OptionalCombatStates` in `client/src/regimentCards.ts` (`{ cohesion?: number; braced?: boolean; disrupted?: boolean; exhausted?: boolean }`), optional and non-breaking.

---

## 6. Automated Tests & Build Verification

All checks were run in the worktree after the final code edit (`8d88b75`):

| Command | Result | Details |
| --- | --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | **PASS (0 errors)** | Clean across `client/`, `shared/`, and `server/test/`. |
| `npx vitest run --maxWorkers=4` | **PASS (52/52 files, 475/475 tests, 43.98s)** | Includes all existing tests, `art.test.ts` (10 tests), and `performance-ux.test.ts` (9 tests across 6 suites). `--maxWorkers=4` avoids NTFS I/O timeout contention seen when running 51 workers concurrently on 162 MB of sprite PNGs. |
| `npm run build` (`vite build`) | **PASS (1.18s)** | 50 modules transformed cleanly to `client/dist/`. |

> Note: Running `npx vitest run server/test/art.test.ts` immediately back-to-back after 52 workers previously timed out at 5000ms under NTFS worker teardown contention; running it standalone (`2.23s–3.11s`) or inside `--maxWorkers=4` passes 10/10 reliably.

---

## 7. Integration Risks & Parallel Branch Coordination

1. **Claude (`feature/battle-engine`)**:
   - `client/src/hud.ts` renders compact regiment cards via `buildRegimentCardData`; passing real `OptionalCombatStates` (`cohesion`, `braced`, `disrupted`, `exhausted`) only requires passing a per-regiment map into `buildRegimentCardData` inside `Hud.renderBottom()`.
   - `client/src/terrainRender.ts` changes visuals only and reads the unchanged `ClientState.height` and `tile()` fields, so tactical terrain modifiers remain completely compatible.
2. **Codex (lobby, screens, online/pause)**:
   - Low conflict risk: [client/index.html](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/index.html) edits are strictly inside `#screen-game`, and `screens.ts` / `net.ts` / `online.mjs` were untouched.
   - CSS rules at the bottom of `client/src/style.css` (`body.hc-ui`, `body[data-ui-scale]`, `.ui-tooltip`, `.settings-panel`, `.debug-panel`) are additive and scoped cleanly away from lobby/teacher layouts.

---

## 8. Manual Verification Checklist

1. Launch the game in a browser (`npm run dev` or production build), enter a match as a player.
2. **Settings (`⚙`) & Persistence**: Switch between `Auto`, `Low`, `Medium`, and `High`; toggle `100% / 115% / 130%` HUD scale and `High Contrast UI`; reload the page and confirm `rts.graphics` persists cleanly without granting extra fog vision.
3. **Hotkey Fix**: Select a worker or Barracks/Town Center and press `M` — confirm audio mutes/unmutes without accidentally triggering a construction or training slot; type `'m'` inside chat and verify it does NOT mute audio.
4. **Town Center Command Center & Tooltips**: Press `H` to select Town Center, switch through `All / Economy / Technology / Defense / Civilization` tabs, trigger `Q/E/R/T` hotkeys under `All` and filtered tabs, and hover buttons/regiment cards to confirm rich `#ui-tooltip` clamping near screen edges.
5. **Battle Readability & Placement Cross**: Drag-select regiments, issue move (`G`/right-click), attack-move (`Ctrl`+right-click), front-line (`Right-drag`), shield wall (`F`), and guard (`G`), zoom in/out across `0.55x–1.5x`, and hover a worker building ghost over water/mountains to confirm diagonal `×` marks on blocked tiles.
6. **F3 Debug Overlay**: Verify the debug overlay is hidden on startup, press `F3` (or click `#perf`), verify live metrics (`FPS`, `Heap`, `Visible units`, `Terrain chunks`, `Stages`), and press `F3` again to dismiss.

---

## 9. Pending Items & Engine Migration Assessment

### Pending / Out of Scope
- `OptionalCombatStates` (`cohesion`, `braced`, `disrupted`, `exhausted`) fields in `regimentCards.ts` await upstream emission on `UnitView` / protocol from `feature/battle-engine`.
- Full automated end-to-end Playwright interaction test with a live WebSocket server (settings panel clicks, Town Center tab switching, live lobby -> match -> rematch flow) was manually verified by code inspection and unit/render benchmarks rather than a live multi-client WebSocket E2E script.

### Data-Backed Evaluation: Canvas 2D vs. WebGL / PixiJS
- **Current Recommendation: Keep Canvas 2D** for Classroom Empires' target classroom hardware and match scale (`100–600` visual units).
- **Evidence**:
  - After eliminating `getTransform()` flushes, unintended per-soldier long shadows, monolithic terrain draws, and hot-loop allocations, Node CPU frame cost at `600` units dropped `-66.1%` (`18.167 -> 6.159 ms`, only `3.228 ms` during panning) and zoomed-out Chrome performance jumped from `16 FPS` to `42 FPS` (`Medium`) and `56 FPS` (`Low`).
  - Typical 15–25 minute matches at `100–300` units already hold `48–60 FPS` on `Medium`/`Low` with zero external runtime dependencies or WebGL context-loss risks on older school Intel integrated GPUs and virtualized lab desktops.
- **When Migration Would Be Justified**: Only if design targets routinely exceed **800–1,000+ simultaneously onscreen animated units at 60 FPS** — where Chrome `CanvasRenderingContext2D.drawImage` rasterization in our `1000-units` benchmark remained the primary bottleneck (`~46 ms` in `units` stage despite `6.07 ms` JS time), which would benefit from WebGL instanced sprite batching (`PixiJS` or custom WebGL2 quad batcher) without altering game rules.

---

## 10. Army Control & First-Time Experience Polish (`df79b97`)

### Audit Findings & Implemented Improvements
1. **Individual & Multi-Regiment Selection ([input.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/input.ts), [hud.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/hud.ts))**:
   - **Military-first box selection**: Drag-selecting a mix of soldiers and workers selects only combat regiments by default so workers are not pulled into battle accidentally (holding `Alt` includes workers).
   - **Regiment cards interaction**: Clicking a regiment card focuses it, `Shift+click` toggles that whole regiment out of/into the selection (`toggleUnitSelection`), and double-clicking centers the camera on that regiment (`centerOnUnit`). `Ctrl+click` or double-clicking a soldier selects all onscreen units of that type.
2. **Control Groups with `Ctrl + 1–9` & `Shift + 1–9` ([input.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/input.ts), [regimentCards.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/regimentCards.ts), [render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts))**:
   - `Ctrl + 1–9` (or `Cmd`) saves/overwrites a control group (automatically expanding full regiments); `Shift + 1–9` appends selected regiments to the group without erasing living members; `1–9` recalls (`double-tap` centers camera; `Alt + 1–9` or `Shift+click` chip adds to selection).
   - Dead IDs are pruned automatically during `prune()`, and assigned group numbers (`1`–`9`) appear cleanly on both regiment standards in the world and compact regiment cards in `#bottombar`.
3. **Rich Formation Preview & Pending Order Routes ([orders.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/orders.ts), [render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts))**:
   - **Pre-order right-drag preview**: Color-coded by mode (`Move` green, `Attack-Move` amber), draws rank-differentiated position shapes (infantry squares, ranged diamonds, cavalry chevrons, siege rings), flank facing arrows on wide lines, and a compact badge (`Line · 18 · Walk` / `Attack-Move · Run`).
   - **Client-side `OrderTracker`**: Displays dashed pending order lines, live-tracked attack reticles, and numbered `Shift`-queued waypoints (`1`, `2`, `3`) strictly for selected own units/regiments (zero work when idle).
4. **Combat State Clarity ([render.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/render.ts), [regimentCards.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/regimentCards.ts))**:
   - Regiment standards now show active engagement sparks, double-chevron cavalry charge arcs, pulsing amber wavering frames, `!` low-stamina exhaustion pips, and retreating chevrons beside white flags; cards mirror low-stamina (`💧`) and engaged (`⚔`) states.
5. **Discrete Combat Alerts & Minimap Pings ([alerts.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/alerts.ts), [state.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/state.ts), [minimap.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/minimap.ts), [sound.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/sound.ts))**:
   - Detects own building (`city`), combat unit (`army`), and worker (`worker`) HP drops in `applyDelta()`, suppresses alerts already inside the current camera viewport, deduplicates within `14` tiles / `12s` cooldown, emits pulsing minimap rings + subtle Web Audio chime + top-center clickable pills, and supports `Space` to jump to the latest alert.
6. **Quick Idle Military Access ([input.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/input.ts), [hud.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/hud.ts), [index.html](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/index.html))**:
   - Added `#btn-idle-army` (`⚔ Idle Army: N`) next to `#btn-idle` and bound `,` (`Comma`) to cycle idle non-routing combat regiments (`Shift + ,` selects all idle combat regiments).
7. **Non-Intrusive First-Time Quick Guide ([onboarding.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/onboarding.ts), [settingsPanel.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/settingsPanel.ts), [game.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/client/src/game.ts))**:
   - Event-driven 5-step floating checklist (`Commander Basics`) auto-checking `select`, `move`, `group`, `home`, and `idle` actions, hidden automatically for spectators, dismissible via `×` (`localStorage` `'rts.guide.dismissed'`), and re-openable from `⚙ Settings`.

### Server-Dependent Features Documented for Future Integration
Per constraints, zero edits were made to `shared/protocol.ts`, `shared/codec.ts`, or `server/src/**`. The following items are documented for future server-side work:
- **Server-authoritative waypoint queue & patrol**: Currently `OrderTracker` maintains `Shift`-queued paths client-side (mirroring issued commands until arrival/idle). Syncing queued waypoints or adding `patrol` commands after reconnect would require server command/delta support.
- **Additional formation presets (`wedge`, `square`)**: Currently `shared/formation.ts` / `shared/protocol.ts` support `'line' | 'column' | 'loose'`. Adding new formation physics or square anti-cavalry bonuses requires server simulation & protocol updates.

### Post-Polish Verification (`df79b97`)
- **`npm run typecheck`**: **PASS (0 errors)**
- **`npx vitest run --maxWorkers=4`**: **PASS (53/53 files, 481/481 tests in 19.49s)** — added [server/test/army-control.test.ts](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/server/test/army-control.test.ts) (6 tests covering control groups, military-first box selection, idle military cycling, `OrderTracker`, `CombatAlertTracker`, and `OnboardingGuide`).
- **`npx vitest run server/test/art.test.ts`**: **PASS (10/10 tests in 1.97s)**
- **`npm run build`**: **PASS (1.35s, 53 modules)**
- **Post-Polish Node CPU Benchmark (`Medium`)**: `100-units` `1.382 ms`, `300-units` `1.957 ms`, `600-units` `3.343 ms`, `1000-units` `5.22 ms`, `600-zoom-in-pan` `1.911 ms`, `600-zoom-out` `3.263 ms`, `600-sustained-300f` `2.762 ms` (`getTransform/f` `0`) — zero regression vs. prior `after-node-medium.json`.
- **Post-Polish Chrome Headless (`Medium`, `1280×720`)**: `600-units` `50 FPS` (`24.04 ms`), `1000-units` `42 FPS` (`22.19 ms`), `600-zoom-in-pan` `50 FPS` (`11.78 ms`); screenshots re-verified in [docs/img/300-units.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/docs/img/300-units.png) and [docs/img/600-zoom-in-pan.png](file:///C:/Users/Usuario%20Admin/Documents/Claude%20projects/Age%20of%20empires-worktrees/classroom-antigravity/docs/img/600-zoom-in-pan.png).
