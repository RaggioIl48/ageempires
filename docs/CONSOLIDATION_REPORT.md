# Delivery consolidation — 2026-12-10

Audit of every finished delivery against the official branch `integration/classroom-empires-upgrade`, done before integrating anything, so no finished work is redone.

## Starting point

| Item | Value |
| --- | --- |
| Official installation | `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires` |
| Official HEAD at start | `f319134f238cb0024fac739b7db95f9db1178876` |
| `origin/integration/classroom-empires-upgrade` | `7e18b69` — 18 commits behind the local branch, not diverged |
| Integration worktree | `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-t4-integration\Age of empires` (`codex/classroom-empires-t4-integration`, reused) |
| Official server on 8080 | serves `f319134`, no rooms open, its tunnel on |

## Delivery audit

| Delivery | Branch tip | State before this consolidation | Action |
| --- | --- | --- | --- |
| Hardened Cloudflare launcher | `e51ba8a` (`work/online-tunnel-mongol-art`) | not in the official branch; base = official HEAD | merged `--no-ff` |
| Mongol steppe architecture | `9ad81b5` (same branch) | not in the official branch | merged `--no-ff` |
| World Environment 2.0 | `ca41864` (`art/world-environment-v2`) | ancestor of the official HEAD; assets merged in `bac5859`, drawn in matches by `04e4639` (`client/src/terrainRender.ts` → `client/src/worldEnvironment.ts`) | none |
| Next-gen units (Huscarl, Horse Archer) | `3cda485` (`art/nextgen-units-t3`) | merged in `a3c96a5`, played in matches by `f94f692` | none |
| Civilization visuals | `b50b523` (`feature/civilization-visuals`) | ancestor of the official HEAD | none |
| Roman visual overhaul | `82746d4` (`art/roman-visual-overhaul`) | ancestor of the official HEAD | none |
| Tactical Warfare 2.0 | `0cc5c20` (`feature/tactical-warfare-v2`) | merged in isolation by `ec50a10`; not connected to official combat | kept inactive |

World Environment 2.0's late correction (`build_materials.py`, `viewer.js`, the re-rendered steppe decal and the repacked `decals-skirts` atlases) is in `ca41864`, the tip that the official branch contains. Its worktree has no uncommitted changes.

## What the two merged deliveries add

- **Launcher** (`e51ba8a`): touches the Online surface on purpose, because it is the launcher repair. A busy port is reused: the launcher asks the running server, as the local teacher, to open its single connector and waits for a verified link. A server of another revision is replaced only after confirmation. Connectors orphaned by a killed launcher are closed. HTTPS and WSS are probed through public DNS before the link is announced. No change to `shared/protocol.ts`, `server/src/net/`, `server/src/lobby/` or `client/src/net.ts`.
- **Mongol architecture** (`9ad81b5`): art only. It adds 13 buildings at two tiers: tan felt camp gers in the Tribal Age and a white and blue imperial ordu from the Medieval Age on. Map keys are only `mongols…`, and other peoples are unchanged. The delivery includes the Blender 5.2.2 sources, the pipeline in `tools/art/mongol-architecture/`, the manifest, the CC0 licence, before/after sheets and in-game captures (`art-pilots/mongol-architecture/`).

## Tactical Warfare 2.0 — kept, not active

The regiment core, scenarios, CLI, replays and adapter live in the repository as a laboratory (`docs/TACTICAL_WARFARE_V2.md`). The official combat and the network protocol do not import them. Connecting them is a separate decision. It needs its own plan for the protocol, balance and the classroom test.

## Known limits

- Mongol walls and gates still use the older Han set.
- The imperial ordu's blue trim sits close to the blue team colour.
- The art loads lazily: for the first frames after a building appears, the game draws its fallback shapes until the image arrives. That is not the final art.
- In one isolated test, the first Quick Tunnel connector closed at start and recovered by itself.
- The biome is chosen from the map (`terrainBiome`), so one match shows one biome.
