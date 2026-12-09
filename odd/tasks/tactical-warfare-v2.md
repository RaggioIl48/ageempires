# Tactical Warfare 2.0 (T4)

Objective: an isolated, deterministic regiment-scale tactical core where position, formation, composition, reserves and morale change battle outcomes without making numbers irrelevant. Not activated in the official match.
Branch: `feature/tactical-warfare-v2` from `a73b038` (worktree `Age of empires-worktrees/tactical-warfare-v2`). Delivery: local work-unit commits, no push/merge. Runner: `npx vitest run`.

## Specs

- S1 Base and isolation: own branch and worktree from a confirmed clean base; do not touch other agents' worktrees, the official install or online infrastructure (Cloudflare Tunnel, `Classroom Empires.bat`, port 8080, teacher authorization, sessions/reconnection, audio, official renderer). Do not start or stop the official server.
- S2 Inspect current combat (regiments, damage/armor, melee, ranged, counters, formations, facing, elevation, morale, fatigue, retreat, flanking, cavalry, navigation, collisions, multiplayer sync); do not rebuild what works; document problems with reproducible scenarios.
- S3 Reference scenario "30 contra 90": defender 30 soldiers, good defensive position, organized infantry, elevation advantage, narrow pass that limits the front; attacker 90 soldiers, 3:1, inferior start, must advance. Defenders can resist and, in favourable conditions, win; the attacker must also have a winning strategy ("rodear la posición, atacar desde varias direcciones, desgastar con proyectiles o forzar una retirada"). Not scripted for a side.
- S4 Tactical systems: A effective front; B slopes and elevation (speed up/down, climbing fatigue, cohesion loss on difficult ground, defensive advantage, line of sight, uphill vs downhill charges, works with real height data, plan for future relief); C formations line/column/loose/shield wall + controlled new ones (spear wall, defensive square, wedge, compact defensive) with advantages, vulnerabilities and reorganization time, no instant changes; D orientation and flanking with turning time, no excessive bonuses; E morale, fatigue and cohesion interplay incl. casualties, flanking, local superiority, leadership, retreat, regroup, reserves; F cavalry and countermeasures (braced spears stop frontal charges; speed, space, angle and state matter; unprotected archers vulnerable, prepared defensive formation can resist).
- S5 Architecture: keep authoritative server and efficiency; regiment-scale representation; deterministic over initial state, orders, seeds and tick sequence; no wall-clock or graphics dependency; no WebSocket protocol or persisted-data changes; experimental module with explicit adapters and tests, not active in the official match.
- S6 Scenarios with known seeds: 30 v 90 plus (1) infantry vs cavalry open field, (2) braced spears vs frontal charge, (3) attack on high ground, (4) bridge/narrow pass, (5) flanking a defensive formation, (6) fatigued vs rested, (7) organized retreat and regroup, (8) same fight without terrain advantage. Record casualties, duration, morale, fatigue, effective participation, result; compare tactical decision variants; invariants (no impossible damage, reproducible, non-negative forces, units blocked correctly, no access to hidden enemy information).
- S7 Comparison tool without an online match: CLI defining armies, positions, terrain, formations, orientation, orders, seed; comparable results and a report explaining the deciding factors; visual replay when practical.
- S8 Performance viable for up to 16 players; measure cost and growth; document any Rust/Wasm opportunity without migrating.
- S9 Autonomous delivery: small coherent commits; no merge to `main` or official branch, no push, no deploy; do not delete others' branches/backups/worktrees.
- S10 Deliverables documented in `docs/TACTICAL_WARFARE_V2.md` with explicit done / partial / pending lists.

## Tasks

- [ ] T1 Real-engine baseline: 30 v 90 pass scenario in the existing lab (test-only) — S2, S3 — inline
- [ ] T2 Tactical core: terrain, formations, regiments, contact faces, combat, morale/fatigue/cohesion, charge/brace, ranged/LoS — S4, S5 — inline
- [ ] T3 Scenarios + invariants + determinism tests — S3, S6 — inline
- [ ] T4 CLI comparison tool, report and HTML replay — S7 — inline
- [ ] T5 World adapter (explicit, inactive) + performance benchmark — S5, S8 — inline
- [ ] T6 `docs/TACTICAL_WARFARE_V2.md` + handoff — S10 — inline

Route evidence: one sequential author, units depend on each other (core → scenarios → tool), so no Writer trigger reason; all inline.

## Log

- L1 (2026-12-08) User request: "CLASSROOM EMPIRES — T4 / OPUS 5.5 TACTICAL WARFARE 2.0 — COMBATE ESTRATÉGICO DE NUEVA GENERACIÓN" (full prompt in conversation; specs above quote its requirements).
- L2 Git: `integration/classroom-empires-upgrade` still at `a73b038`; another agent works on `integration/t3-online-units`. Worktree created at `a73b038`. `CLASSROOM_EMPIRES_GUIA_MAESTRA.md` not found in any worktree.
- L3 Audit: per-soldier engine already has contact slots (combat width), facing/turn rates, cohesion, brace, formations line/column/loose + shield wall flag, situation morale, fatigue tiers, withdrawal, uphill speed, elevation damage, charge slope. Its own report (docs/BATTLE_ENGINE_V2_REPORT.md §11): "A favourable defence resists 3–4× but does not reliably win".
