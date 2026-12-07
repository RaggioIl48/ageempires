# Battle Engine 2.0 — Report

Branch `feature/battle-engine` (based on `soldados-3d-0ad` @ `e9eed81`). Nothing was pushed, merged or deployed.
Online play (tunnel, WebSocket server, sessions, joining, GitHub Pages client, publishing scripts, LAN, portable build) was not touched.

## 1. Commits

| Commit | What |
|---|---|
| `a01bd4f` | Remove the automatic tactical pause (teacher pause kept; old settings ignored safely) |
| `959569a` | Battle laboratory: 12 reproducible scenarios on the real engine + baseline results |
| `19bdf3c` | Combat width (contact slots) and formations with tactical consequences (spear brace, frontal shield wall, line/column/loose trade-offs) |
| `ca3ae2e` | Cohesion, and morale from the local situation (numbers, isolation, routing allies, regiment strength lost) |
| `8f726f6` | Charge slope: cavalry charges gain momentum downhill, lose it uphill |
| `7576200` | Visual contract: cohesion, tactical flags and formation sent to the client |
| `a24e96e` | Performance: situation look every half second, morale charged for the real elapsed time; lab results after |
| `3f3c53c` | Soldiers denied a contact slot wait by the line instead of leaving for a free enemy far away |

## 2. Diagnosis (Phase 1, measured on the baseline engine)

Baseline results are in `docs/battle-lab/before.json` (same scenarios, engine at `959569a`, which is `e9eed81` plus the removed pause and null-checked lab counters).

| Area | Status before | Evidence |
|---|---|---|
| Tactical pause | Implemented, automatic on every battle start | `room.ts` `pauseUntil`/`lastBattles` |
| Morale, rout, rally, shatter | Implemented, but almost never decisive | Equal 12 v 12: fought to 1 survivor, **0 routs** |
| Combat width | Missing: any number of enemies could strike one soldier | Second ranks struck over the first |
| Narrow pass | No advantage: 12 defenders were ground down | 12 v 36 in a 3-tile gorge: stalemate, Blue 2/12 alive after 120 s |
| Spear brace | Partial: any spearman facing the charge stopped it, even while marching | Spears on the march: 9 charges stopped |
| Shield wall | Partial: armour and arrow cover applied from every side | Unit tests (`totalwar.test.ts`) |
| Flank / rear | Implemented (damage and morale multipliers) | Rear attack ≈ front attack in practice (soldiers turn instantly) |
| General | Aura and death penalty implemented, effect not visible | 10a/10b ended identically (Blue 1/12) |
| Elevation, forest cover, fatigue tiers, charge bonus | Implemented and working | 9a high ground: 480 vs 200 ranged damage |

Baseline suite: 456/457 passed; the only failure was `art.test.ts` "atlas recortado" timing out under parallel load (15.7 s vs 5 s, PNG decoding). `tsc --noEmit` clean.

## 3. What changed

### Phase 2 — tactical pause removed
- `server/src/lobby/room.ts`: no automatic pause on battle start; `setPaused(paused)` (teacher pause) kept, orders still queue while paused.
- `shared/protocol.ts`: `battlePause` is `@deprecated`, no longer validated or forwarded; any old value (`0`, `15`, `999`, `-3`, `'x'`, `null`…) is accepted and dropped (`protocol.test.ts`). `paused.secs`/`paused.battle` are `@deprecated` (never sent).
- Client: the lobby select and summary line are gone; the pause banner now only says the teacher paused the game. README row updated.

### Phase 4 — combat width (`server/src/sim/contact.ts`)
- Each soldier has 4 contact sectors relative to its facing: front (±60°), left, right, rear; one enemy per sector (`CONTACT.slotsPerSector`).
- Slots are persistent per match and pruned each step (attacker dead, routing, knocked down, out of reach or no longer attacking): no flicker between strikers.
- A melee strike without a slot deals no damage (`contact.denied`); the soldier tries another enemy in reach with a free slot, otherwise waits. Re-targeting is limited to `CONTACT.retargetRadius` (2 tiles) so a second rank waits by the line.
- Cost: O(1) map lookups per strike; no all-vs-all scan.

### Phase 5 — formations (`shared/tactics.ts` `FORMATION_EFFECTS`, `server/src/sim/tactics.ts`)

| Formation | Ranged taken | Melee taken | March fatigue | Max cohesion | Can brace |
|---|---|---|---|---|---|
| Line | ×1 | ×1 | ×1 | 100 | yes |
| Column | ×1.15 | ×1.1 | ×0.8 | 100 | no |
| Loose | ×0.7 | ×1.15 | ×1 | 70 | no |

- The formation is stored on each soldier when its regiment is moved (`moveGroup`) and kept until the next move order.
- **Spear brace**: `brace` fills over `BRACE.seconds` (2 s) while the spearman stands still, is not knocked down or routing, is in a formation that can brace and has cohesion ≥ 60. Only a braced spearman stops a **frontal** charge; flank charges still land. Braced spearmen holding a post no longer step out to meet riders.
- **Shield wall**: extra armour and arrow cover only within ±75° of where the wall faces (`SHIELD_WALL_FRONT`).

### Phase 6 — cohesion and morale (`server/src/sim/tactics.ts`)
- **Cohesion** 0–100 per soldier. Lost on: a charge landing (−30 × slope), trample (−15), melee hit from a flank (−4) or the rear (−8), running near the enemy without attacking (−6/s), moving through woods (−5/s), a new move order with the enemy close (−10). Regained out of melee contact: +8/s still, +3/s marching, up to the formation's maximum (and 70 in a forest). Effects: melee damage taken × (1 + 0.3 × (1 − c/100)), morale loss × (1 + 0.5 × (1 − c/100)). Below 50 the soldier is **Disrupted**.
- **Situation** (every 5 steps per soldier, staggered, through the existing `UnitGrid`, radius 4): morale per second lost from
  - local numbers: `min(3, 1.5 × (enemies/(allies+1) − 1))`, only when outnumbered — a held position stays holdable;
  - isolation (no ally near, enemies near): 3;
  - routing allies near: `min(3, 1 × n)` — one runner cannot start an army-wide cascade (`cohesion-morale.test.ts`);
  - regiment strength lost (dead **and wounded**): `14 × lost share` while in danger; out of danger morale only recovers up to `100 − 50 × lost share`.
  Morale is charged for the time really elapsed since the last look, so results do not depend on the look interval.
- Existing morale rules (hit damage, flank/rear, ally deaths, General aura and death, surround, rally, shatter) are unchanged; low cohesion multiplies their losses.

### Phase 3 — terrain
- Already present and kept: elevation damage and archer range, forest arrow cover, no charges in forests.
- New: charge slope `chargeSlope(levels) = clamp(1 + 0.2 × levels, 0.6, 1.3)` multiplies the charge **bonus** and the cohesion the charge breaks. Forests cap cohesion at 70 and moving through them costs cohesion.
- Water/mud: not implemented — the map only has grass, water (impassable) and mountain tiles; there is no shallow-water or mud tile to attach rules to.
- All new parameters live in `shared/tactics.ts` (`CONTACT`, `FORMATION_EFFECTS`, `BRACE`, `SHIELD_WALL_FRONT`, `COHESION`, `SITUATION`, `TERRAIN`, `TACTICAL_FLAGS`). Older constants stay in `shared/data.ts`.

## 4. Battle laboratory (Phase 7)

`server/test/lab/` builds each scenario on the real `Game`, issues real commands and counts events through `world.lab` (null in real games: one null check per hook). `server/test/battle-lab.test.ts` checks bookkeeping invariants and determinism; `LAB_OUT=<file> npx vitest run server/test/battle-lab.test.ts` saves results. Nothing in the scenarios favours a side; when a result was surprising the engine was investigated, not the scenario tuned.

| Scenario | Before: winner · Blue alive · Red alive · time | After: winner · Blue alive · Red alive · time |
|---|---|---|
| 1 equal armies, flat | Blue · 1/12 · 0/12 · 23.2 s | Blue · 12/12 (4 routs) · 12/12 (12 routs) · 17.4 s |
| 2 12 vs 36, open plain | Red · 1/12 (2 routs) · 36/36 · 17.7 s | Red · 8/12 (12 routs) · 36/36 · 16.7 s |
| 3 12 vs 36, narrow pass | none · 2/12 (1 rout) · 35/36 · 120 s | Red · 6/12 (10 routs) · 35/36 (4 routs) · 20.6 s |
| 4 braced spears vs cavalry | Blue · 12/12 · 0/8 · 13.2 s | Blue · 12/12 · 8/8 (8 routs) · 13.8 s |
| 5 spears on the march vs cavalry | none · 9/12 · 1/8 · 120 s | Red · 7/12 (12 routs) · 8/8 · 19.6 s |
| 6 cavalry vs unscreened archers | Red · 0/12 · 8/8 · 19.5 s | Red · 1/12 (8 routs) · 8/8 · 16.2 s |
| 7a infantry hit from the front | Red · 0/12 · 1/12 · 23.4 s | Blue · 12/12 (6 routs) · 12/12 (12 routs) · 17.4 s |
| 7b infantry hit from the rear | Red · 0/12 (1 rout) · 3/12 · 23.4 s | Blue · 12/12 (6 routs) · 12/12 (12 routs) · 17.4 s |
| 8 rested (Blue) vs exhausted (Red) | Blue · 12/12 · 0/12 · 23.9 s | Blue · 12/12 · 12/12 (12 routs) · 16.7 s |
| 9a archers on high ground (Blue) | Blue · 12/12 · 0/12 · 10.9 s | unchanged |
| 9b archers on flat ground | none · 0/12 · 0/12 · 17.5 s | unchanged |
| 10a General alive | Blue · 1/12 · 0/12 (1 rout) · 32.2 s | Red · 10/12 (11 routs) · 12/12 · 17.1 s |
| 10b General falls at 6 s | Blue · 1/12 · 0/12 (1 rout) · 35.4 s | Red · 11/12 (12 routs) · 12/12 · 15.1 s |
| 11 rout and rally (Blue shaken) | Red · 0/12 (12 routs, 1 rally) · 24/24 · 120 s | Red · 0/12 (13 routs, 1 rally) · 24/24 · 120 s |
| 12 4 simultaneous battles | none · 39/72 · 7/64 · 120 s | none · 37/72 · 22/64 · 120 s |

Deaths across all scenarios: 315 before, 155 after. Battles are decided by routs in 15–21 s instead of fights to the last man.

Reading the results honestly:
- **Equal fights** (1, 7a, 7b) are mirror matches: every soldier pairs 1-to-1 and damage is deterministic, so the winner is decided by tiny asymmetries (processing order, spacing at contact). Treat them as controls, not balance evidence.
- **7a vs 7b**: hitting from the rear still changes nothing, because soldiers turn instantly to face whoever strikes them (pre-existing). Contact sectors and flank/rear multipliers work (unit tests), but a regiment attacked from behind is not yet caught facing the wrong way.
- **10a vs 10b**: the General's aura is small next to the geometry of a mirror match (his side also arrives slightly unevenly at the line). The death penalty shows (12 vs 11 routs, less damage dealt), but this scenario does not isolate the aura well; the same was true before.
- **Narrow pass**: width now limits who can fight (565 denied strikes, 4 Red routs), but the 12 defenders still break: the local-numbers morale counts enemies within 4 tiles even when they queue behind their own front rank.
- **Braced spears**: the riders now break and flee (8 routs) instead of dying to the last; **spears on the march** are caught (11 charges land, 0 stopped) instead of stopping 9 charges.

## 5. Performance (Phase 8)

Same machine, baseline checkout and new branch run alternately (7 runs each, `perf.test.ts` scenario: 800 units of 8 players in one melee, 100 measured steps per run).

| | Median of medians | Best run |
|---|---|---|
| Baseline | 5.52 ms/step | 4.01 ms |
| Battle Engine 2.0 | 6.61 ms/step | 5.00 ms |

About +1 ms per step (+20 %) in the worst case the suite measures, against a 100 ms step budget; the tick rate is unchanged. Most of it is the situation look (`look`, ~7 % of the step in a CPU profile), already reduced by looking every 5 steps instead of 3. Lab `msPerStep` values are in the JSON files but are too short and noisy to compare.

Network (`net.test.ts`, 16 bot students for 30 s, uncompressed JSON): baseline 1.03–1.32 KB/s per student, new 0.52–1.46 KB/s (limit 40). Cohesion is sent in steps of 10 so it does not resend units every step.

## 6. Visual contract (for the client cards)

Three optional fields are appended to the unit tuple (`shared/codec.ts`, indices 30–32) and exposed on `UnitView`. A tuple from before (30 fields) still decodes with none of them; a client that ignores them keeps working.

| `UnitView` field | Tuple | Range / values | Absent means |
|---|---|---|---|
| `co` Cohesion | 30 | 0–90 in steps of 10 | 100 (perfect order) |
| `tf` Tactical flags | 31 | bit mask `TACTICAL_FLAGS`: `braced` 1, `disrupted` 2, `exhausted` 4 | none |
| `fm` Formation | 32 | `'column'` or `'loose'` | `'line'` |

- **Braced**: spears set (`brace` = 1); a frontal charge will be stopped.
- **Disrupted**: cohesion < 50 (`COHESION.disrupted`).
- **Exhausted**: lowest fatigue tier (`FATIGUE_TIERS` 'Exhausted', stamina < 20); also derivable from the existing `st`.
Formation tooltips in the HUD now describe the trade-offs. No card was rebuilt.

## 7. Contracts and files that other branches may also touch

- `shared/protocol.ts` — `battlePause` deprecated (still accepted), `paused` fields deprecated, `UnitView.co/tf/fm` added.
- `shared/codec.ts` — unit tuple grows from 30 to 33 numbers (decoding stays backward compatible).
- `server/src/lobby/room.ts` — battle pause removed (`setPaused` signature simplified to `(paused: boolean)`).
- `server/src/sim/world.ts` — `Unit` gains `formation`, `brace`, `cohesion`; `World` gains `lab`.
- `client/index.html`, `client/src/screens.ts`, `client/src/main.ts`, `client/src/hud.ts` — pause option removed, pause banner and formation tooltips reworded.
- Legacy tests changed on purpose: `lobby.test.ts` (battle-pause test now asserts battles never pause), `cavalry.test.ts`, `counters.test.ts`, `totalwar.test.ts` (brace needs time; shield wall is frontal), `battle-lab.test.ts` scenario 1 (asserts a rout ends it, not deaths).

## 8. Test results (final run)

- `npx tsc --noEmit`: clean.
- `npx vitest run` (last run): **501/502 passed**. The only failure is `art.test.ts` "atlas recortado" timing out (PNG decoding under parallel load), the same failure as on the baseline; it passes alone (10/10). In earlier full runs on this loaded machine `net.test.ts` "full class of 16" (4.6 s vs 5 s) and `perf.test.ts` 800 units also timed out once each; both pass alone (3/3 and 4/4) and passed in the last run. 457 → 502 tests. New files: `battle-lab` (13), `combat-width` (5), `formations-v2` (8), `cohesion-morale` (11), `terrain-v2` (2), `battle-view` (4); plus legacy-setting cases in `protocol.test.ts`.

## 9. Manual verification (in the game)

1. Start a match from the teacher screen: the lobby no longer offers "Tactical pause when a battle starts".
2. Send a regiment against an enemy: the game never pauses. Press the teacher pause: the banner says the teacher paused it; orders given meanwhile start on resume.
3. Stop a spear regiment in **Line** facing enemy cavalry and wait 2 s, then let the riders charge: they bounce off and flee. Repeat while the spears are walking: the charge lands.
4. Fight two equal regiments: one side breaks and runs well before it is wiped out.
5. Move a regiment in **Loose** under archer fire: it takes visibly less arrow damage than in **Line**; hover the formation buttons to read the trade-offs.

## 10. Limitations and pending work

- Rear attacks: soldiers still turn instantly to face a striker; a turn rate would make rear charges decisive.
- Local-numbers morale counts enemies that cannot reach (narrow pass); counting only enemies in the front sector or with a free contact slot would make passes holdable.
- Organised vs disorderly retreat is not distinguished (a rout is a rout; a move order away is a normal march).
- No water/mud rules (no such tiles on the map).
- Optional cavalry wedge not implemented.
- Soldiers per regiment unchanged, as required.
