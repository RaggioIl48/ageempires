# Battle Engine 2.0 — Report

Branch `feature/battle-engine` (based on `soldados-3d-0ad` @ `e9eed81`). Nothing was pushed, merged or deployed.
Online play (tunnel, WebSocket server, sessions, joining, GitHub Pages client, publishing scripts, LAN, portable build) was not touched.

> A second round of pre-integration adjustments is in section 10; current limitations are in section 11.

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

## 10. Pre-integration adjustments (second round)

Starting point `931246a` (sections 1–9 describe that state; where they disagree with this section, this one is current). Requested: longer battles that leave room to react, no instant turning, pressure only from enemies that can fight, a small well-organised army able to resist 3–4 times its number, and reserves and withdrawals worth using.

### 10.1 Commits

| Commit | What |
|---|---|
| `a5212aa` | Turning takes time; soldiers only strike what they face |
| `9ec354c` | Only enemies that can fight put pressure on morale |
| `c7a04d6` | Formed lines hold their ground; comrades cover flanks |
| `8ca07cb` | Longer melees, flanks closed by terrain, steady shield walls |
| `29f948d` | Ordered withdrawals keep regiments under control |
| `12c052b` | Performance: closed sides checked only when a soldier could be surrounded |
| `ca36073` | Fix: losses still cap morale recovery after a withdrawal |
| next two | Relief regression test and `R3` scenario; this report and lab results |

### 10.2 Rules (parameters in `shared/tactics.ts`)

| Rule | Behaviour |
|---|---|
| Turning (`TURN`) | 120°/s free, 55°/s while engaged; strikes only within ±75° of facing. Workers, siege and flyers turn instantly. A regiment needs time to re-face |
| Pressure (`SITUATION.fightingMemory`) | An enemy counts for local numbers only if adjacent or if it struck in the last 5 s. Men queuing behind their own line or behind terrain do not count |
| Firm line (`LINE`) | Standing infantry holding or on guard, with cohesion ≥ 60, cannot be walked through; the mover is pushed back |
| Covered sides (`CONTACT.coverRadius`, `terrainProbe`) | A flank or rear sector is closed by a comrade there or by impassable ground: no contact slot, no "surrounded". The front is never closed |
| Tempo (`TEMPO.soldierInterval`) | Melee strikes against soldiers take twice as long. Ranged fire and attacks on buildings are unchanged. Health was not raised |
| Casualties (`SITUATION.casualties`) | Morale drain from losses 14 → 11 |
| Shield wall (`SHIELD_WALL_RESOLVE`) | While holding: morale losses ÷ 1.5 (hits only from the front), keeps its front, does not chase |
| Withdrawal (`WITHDRAWAL`) | A move order away from the nearest threat: morale losses ÷ 1.5, no casualty drain (the recovery ceiling still applies), running 20 % faster, walking keeps the front to the enemy. A loose move away disengages instead of turning back |

The teacher's administrative pause is unchanged. No file under `client/`, `server/src/lobby/`, `server/src/net/`, `scripts/`, `.github/`, and neither `shared/protocol.ts` nor `shared/codec.ts`, changed in this round. `Unit.withdrawing` is server-only (not sent to clients).

### 10.3 Results, same laboratory code on both engines

Raw data: `docs/battle-lab/tuning-before.json` (engine `931246a`) and `tuning-after.json`. Cell format: time · winner · Blue alive/start, still fighting, routs/rallies · Red likewise.

| Scenario | Before | After |
|---|---|---|
| S1 skirmish 6 v 6 | 16.4 s · Blue · B 6/6, 6, 0/0 · R 6/6, 0, 6/0 | 25.8 s · none · B 6/6, 0, 6/0 · R 6/6, 0, 6/0 |
| S2 medium 28 v 28 | 53.9 s · Blue · B 13/28, 8, 25/6 · R 9/28, 5, 28/6 | 61.2 s · Blue · B 12/28, 7, 23/4 · R 10/28, 5, 22/3 |
| S3 large 68 v 68 | 52.5 s · Blue · B 32/68, 24, 39/1 · R 27/68, 13, 50/1 | 64.2 s · Red · B 29/68, 13, 51/2 · R 35/68, 16, 50/4 |
| H1 second regiment in the rear | 11.2 s · Red · B 6/6, 0, 6/0 · R 12/12, 12, 0/0 | 14.2 s · Red · B 6/6, 0, 6/0 · R 12/12, 12, 0/0 |
| H2 second regiment in the front | 14.3 s · Red · B 5/6, 0, 6/0 · R 12/12, 12, 0/0 | 23.2 s · Red · B 6/6, 0, 6/0 · R 12/12, 12, 0/0 |
| D3 shield wall in a pass vs 3x | 20.4 s · Red · B 8/18, 0, 18/0 · R 52/54, 46, 7/0 | 40.2 s · Red · B 9/18, 0, 18/0 · R 47/54, 16, 37/0 |
| D4 shield wall in a pass vs 4x | 20.2 s · Red · B 8/18, 0, 18/0 · R 70/72, 65, 6/0 | 37.7 s · Red · B 8/18, 0, 18/0 · R 67/72, 53, 18/0 |
| D3 spears in a pass vs 3x | 16.2 s · Red · B 6/18, 0, 16/0 · R 54/54, 53, 1/0 | 22.5 s · Red · B 5/18, 0, 15/0 · R 54/54, 53, 1/0 |
| D3 shield wall in the open vs 3x | 18.3 s · Red · B 6/18, 0, 18/0 · R 52/54, 52, 1/0 | 26.6 s · Red · B 8/18, 0, 18/0 · R 52/54, 51, 1/0 |
| R1 tired regiment relieved | 185.4 s · Red · B 0/12, 0, 7/1 · R 7/12, 7, 6/3 | 130.4 s · Red · B 0/12, 0, 8/2 · R 11/12, 11, 6/6 |
| R2 tired regiment stays | 200 s · none · B 4/12, 4, 8/2 · R 3/12, 3, 10/2 | 49.8 s · Red · B 6/12, 0, 12/0 · R 8/12, 6, 8/2 |
| R3 relieved, then back in rested | 55.5 s · Red · B 11/12, 0, 13/1 · R 9/12, 9, 6/3 | 96.9 s · Blue · B 6/12, 6, 8/2 · R 6/12, 0, 19/7 |

**Durations against the guide targets**

| Size | Target | Before | After |
|---|---|---|---|
| Skirmish (6 v 6) | 15–30 s | 16.4 s | 25.8 s |
| Medium (28 v 28) | 30–90 s | 53.9 s | 61.2 s |
| Large (68 v 68) | 60–180 s | 52.5 s | 64.2 s |

All three are inside the range. The large battle sits near its floor, and durations are sensitive: across the settings tried while tuning it moved between about 55 and 130 s.

**Rear and flank.** A second regiment in the rear now breaks the defender in 14.2 s against 23.2 s from the front. In the classic scenarios, 7a (front) ends in a mutual rout while 7b (rear) is won by the attacker; before this round they were identical.

**Small army against a larger one.** The shield wall in a pass against 3× lasts 40.2 s instead of 20.4 s and routs 37 enemy soldiers instead of 7; against 4×, 37.7 s and 18 routs instead of 20.2 s and 6. The same troops in the open last 26.6 s and rout 1. **It resists, it does not win**: the defender still loses in both cases. Spears against swords remain a bad matchup on purpose (22.5 s).

**Reserves.**

| Tired regiment of 6 | Winner | Time | Veterans alive at 40 s | Red dead (of 12) |
|---|---|---|---|---|
| Stays in the fight | Red | 49.8 s | 1 | 4 |
| Relieved, never returns | Red | 130.4 s | 6 | 1 |
| Relieved, returns rested at 30 s | Blue | 96.9 s | 6 | 6 |

Relieving alone saves the veterans and buys time, but does not improve the fight: those men are simply not on the field. It pays when they go back in. Return times of 20, 25, 27.5, 30, 32.5, 35, 40, 45 and 60 s all cost Red 6–7 dead, but Blue won only at 30 s and drew at 32.5 s. Timing matters a lot and the outcome is fragile. On the previous engine, returning them at 30 s lost the battle in 55.5 s.

**Withdrawal** (shaken, tired regiment with friends 11 tiles behind; state 25 s after the order)

| Order | Before: alive · fighting · morale · stamina | After: alive · fighting · morale · stamina |
|---|---|---|
| Stay | 1 · 0 · 18 · 8 | 6 · 0 · 12 · 20 |
| Walk back | 0 · 0 · 0 · 0 | 6 · 6 · 46 · 53 |
| Run back | 1 · 0 · 22 · 5 | 6 · 6 · 43 · 69 |

Walking keeps the front (0 hits on flank or back); running recovers more stamina but takes 7. Without friends to fall back on, a pursuer of equal speed still catches the regiment.

### 10.4 Classic lab scenarios (`after.json`, end of first round → now)

| Scenario | Before | After |
|---|---|---|
| 1 equal armies, flat | 17.4 s · Blue · B 12/12, 8, 4/0 · R 12/12, 0, 12/0 | 26.5 s · none · B 12/12, 0, 12/0 · R 12/12, 0, 12/0 |
| 2 12 vs 36, open plain | 16.7 s · Red · B 8/12, 0, 12/0 · R 36/36, 36, 0/0 | 21.6 s · Red · B 8/12, 0, 12/0 · R 36/36, 36, 0/0 |
| 3 12 vs 36, narrow pass | 20.6 s · Red · B 6/12, 0, 10/0 · R 35/36, 32, 4/0 | 32.2 s · Red · B 4/12, 0, 10/0 · R 36/36, 35, 1/0 |
| 4 braced spears vs cavalry | 13.8 s · Blue · B 12/12, 12, 0/0 · R 8/8, 0, 8/0 | 18.5 s · Blue · B 12/12, 12, 0/0 · R 8/8, 0, 8/0 |
| 5 spears on the march vs cavalry | 19.6 s · Red · B 7/12, 0, 12/0 · R 8/8, 8, 0/0 | 25.1 s · Red · B 9/12, 0, 10/0 · R 8/8, 7, 1/0 |
| 6 cavalry vs unscreened archers | 16.2 s · Red · B 1/12, 0, 8/0 · R 8/8, 8, 0/0 | 18.9 s · Red · B 2/12, 0, 2/0 · R 8/8, 8, 0/0 |
| 7a infantry hit from the front | 17.4 s · Blue · B 12/12, 6, 6/0 · R 12/12, 0, 12/0 | 26.8 s · none · B 12/12, 0, 12/0 · R 12/12, 0, 12/0 |
| 7b infantry hit from the rear | 17.4 s · Blue · B 12/12, 6, 6/0 · R 12/12, 0, 12/0 | 25.1 s · Red · B 12/12, 0, 12/0 · R 12/12, 12, 0/0 |
| 8 rested (Blue) vs exhausted (Red) | 16.7 s · Blue · B 12/12, 12, 0/0 · R 12/12, 0, 12/0 | 25.7 s · Blue · B 12/12, 12, 0/0 · R 12/12, 0, 12/0 |
| 9a archers on high ground (Blue) | 10.9 s · Blue · B 12/12, 12, 0/0 · R 0/12, 0, 0/0 | 10.9 s · Blue · B 12/12, 12, 0/0 · R 0/12, 0, 0/0 |
| 9b archers on flat ground | 17.5 s · none · B 0/12, 0, 0/0 · R 0/12, 0, 0/0 | 17.5 s · none · B 0/12, 0, 0/0 · R 0/12, 0, 0/0 |
| 10a General alive | 17.1 s · Red · B 10/12, 0, 11/0 · R 12/12, 12, 0/0 | 29.9 s · Blue · B 12/12, 1, 11/0 · R 12/12, 0, 12/0 |
| 10b General falls at 6 s | 15.1 s · Red · B 11/12, 0, 12/0 · R 12/12, 12, 0/0 | 26.1 s · Red · B 12/12, 0, 12/0 · R 12/12, 12, 0/0 |
| 11 rout and rally (Blue shaken) | 120 s · Red · B 0/12, 0, 13/1 · R 24/24, 24, 0/0 | 120 s · Red · B 0/12, 0, 16/5 · R 24/24, 24, 0/0 |
| 12 4 simultaneous battles | 120 s · none · B 37/72, 37, 38/14 · R 22/64, 22, 74/49 | 120 s · none · B 39/72, 39, 29/2 · R 9/64, 8, 50/16 |

Deaths across the 15 scenarios: 155 → 161, so battles are longer without being bloodier.

### 10.5 Laboratory changes in this round

The 12 classic scenarios are unchanged. `server/test/lab/strategy.ts` is new, and these choices shape its results:

- The favourable defence uses swordsmen in shield wall. The first version used spearmen, which is the wrong troop against blades; it is kept as a separate scenario, with an open-field control.
- Army battles end when only 20 % of a side still fights, and idle soldiers are re-ordered every 10 s after the reserves go in.
- Relief counts veterans at 40 s, because later numbers depend on the whole fight.
- All three withdrawal modes have the same friendly regiment holding behind.
- The arena puts Blue's town centre to the north-west, so routed Blue soldiers flee through the enemy. Survivor counts after a rout are pessimistic for Blue.

### 10.6 Performance

800 units in one melee (the `perf.test.ts` scenario), `931246a` and the final code run alternately, 4 pairs of 5 runs each: median of medians **5.28 → 5.83 ms per step (about +10 %)**, against a 100 ms budget. The cumulative cost against the original engine was not measured directly; combined with section 5 it is roughly a third.

### 10.7 Tests

- `npx vitest run --maxWorkers=2`: **529/529 passed**, 62 files.
- `npx tsc --noEmit`: clean. `npm run build`: succeeded.
- New files: `turning`, `holding-line`, `battle-duration`, `battle-defence`, `battle-reserves`; new cases in `combat-width` and `cohesion-morale`.
- Existing tests changed on purpose: outnumbering cases now require the enemies to be fighting; "two soldiers alone" runs longer (slower strikes); one `phase2` building attack starts already facing its target.
- Not run: a match in the browser, and an independent review.

### 10.8 Manual verification

1. Attack a regiment from behind: it takes visible time to turn round, and an engaged one keeps its front.
2. Put a swordsman regiment in shield wall in a mountain pass with archers behind and send three regiments: the line holds noticeably longer than in the open.
3. With a tired regiment fighting, move it back and send a fresh one in; send the first back after about half a minute.
4. Move a shaken regiment away from the enemy toward friends: it stays under control instead of routing.

## 11. Limitations and pending work

- A favourable defence resists 3–4× but does not reliably win.
- Mirror skirmishes can end with both regiments routing; playtest whether that reads well.
- The benefit of a relief depends heavily on when the veterans return.
- Ranged fire and buildings kept their pace, so archers contribute more in long melees (limited by ammunition) and healing is relatively stronger.
- The casualty ceiling only binds firmly when more than about 36 % of a regiment is lost: below that, safe recovery (4 per second) outpaces the sink back to the ceiling.
- Balance with the computer opponent and with real students has not been playtested.
- No water or mud rules (no such tiles on the map). Optional cavalry wedge not implemented. Soldiers per regiment unchanged.
