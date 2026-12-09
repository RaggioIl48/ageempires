# Tactical Warfare 2.0 — experimental regiment-scale battle core

**Status:** experimental prototype on branch `feature/tactical-warfare-v2`, based on `a73b038`.
**Not active in the official match.** Nothing in `server/src` (outside `server/src/tactical`) or
`client/` imports it; a test enforces that. The WebSocket protocol, saved data, official server,
renderer, audio, Cloudflare Tunnel, port 8080, teacher authorization, sessions and installation are
untouched.

## 1. Why

The reference battle asks whether 30 defenders in a narrow pass on high ground can hold 90
attackers. On the official per-soldier engine (measured in `server/test/lab/pass-30v90.ts`,
results in `docs/tactical-v2/baseline-real-engine.json`) they cannot, and position barely matters:

| Per-soldier engine | Seconds | Winner | Blue (30) dead | Red (90) dead | Red routs | Contacts denied |
|---|---|---|---|---|---|---|
| B1 pass on high ground | 34.3 | Red | 14 | **0** | 0 | 999 |
| B2 open flat ground | 27.7 | Red | 12 | **0** | 0 | — |

Reproduce: `npx vitest run server/test/tactical-baseline.test.ts`. The problems it shows:

1. **Position is nearly irrelevant.** The pass only adds 7 seconds; Red loses nobody either way.
2. **Frontage is not enforced as a front.** Contacts are denied (999) but the men who do fight
   are hit from all sides (Red lands 69 flank and 24 rear hits inside a 5-tile pass): individual
   soldiers slip around each other, so the narrow front never becomes a wall.
3. **Defenders rout piecemeal** (23 routs among 30 men) before their line ever bends.
4. **Cost.** 1.18 ms per 0.1 s step for 120 men (11.8 ms per simulated second).

The per-soldier engine is not wrong; it simulates men, and at that scale a "line" is emergent and
fragile. Tactical Warfare 2.0 asks what happens if the **regiment** is the unit of simulation.

## 2. How to run it

```
npx tsx scripts/tactical.ts list                                  # scenarios and variants
npx tsx scripts/tactical.ts run 30v90 rotate-combined --seed 3 --replay out.html --json out.json
npx tsx scripts/tactical.ts compare 30v90 --seeds 20              # table + what decided seed 1
npx tsx scripts/tactical.ts compare 30v90 --variants rotate-frontal-tired,open-frontal-tired
npx tsx scripts/tactical.ts file my-battle.json --seed 1 --replay my.html   # a ScenarioSpec in JSON
npx tsx scripts/tactical.ts bench --sizes 10,40,160               # cost per simulated second
npx tsx scripts/tactical.ts report --seeds 20                     # docs/tactical-v2/results.md + .json + replays
npx vitest run server/test/tactical/                              # core, scenario, tool and adapter tests
```

A replay (`--replay`) is one self-contained HTML file: terrain (heights shaded, cliffs black),
regiments drawn as their real rectangles with the front edge in white, engaged regiments outlined
in yellow, a time slider, a table of men / morale / stamina / cohesion / state, the event log and
the report. Showcase replays are committed in `docs/tactical-v2/replays/`; `report` writes one for
every variant.

## 3. Architecture

```
server/src/tactical/
  types.ts        ScenarioSpec, orders, triggers, results, replay format
  rules.ts        every new tunable constant, documented (official constants are imported, not copied)
  formations.ts   8 formations: line, column, loose, shield_wall, spear_wall, square, wedge, compact
  terrain.ts      TacticalTerrain over the official HeightField: height, grade, passability, corridor width, line of sight
  regiment.ts     a regiment = rectangle (files × ranks × spacing) + hit-point pool + facing; faces, gaps, overlaps
  battle.ts       TacticalBattle: the fixed-step simulation; runBattle(spec, seed)
  report.ts       explain(): the measured factors that decided a battle, ordered by weight
  scenarios.ts    the 30 v 90 pass and the required scenarios, with variants
  replay-html.ts  the diagnostic replay page
  bench.ts        scaling benchmark
  adapter.ts      INACTIVE: official World snapshot → ScenarioSpec
scripts/tactical.ts  the CLI
```

**Determinism.** A battle is a pure function of `(ScenarioSpec, seed)`. Time advances in fixed
0.1 s steps (`TICK`); there is no wall clock in the rules (the only non-deterministic field,
`simMs`, is a measurement and is excluded from fingerprints). Randomness is one `createRng(seed)`
stream (the official mulberry32) drawing a luck factor per regiment every second (±15 %).
Regiments are processed in id order; the spatial grid returns neighbours in id order too, so the
optimisation cannot change outcomes. Scripted orders fire on time or on observed state
(stamina / morale / men below, routing, engaged, gone).

**Step order:** luck → visibility (every 5 steps) → scripted orders → movement → contacts →
charges → melee → missiles → army losses → damage bound check → apply damage, morale, fatigue,
cohesion, brace, cavalry cycling → measure participation → replay frame → end check.

**Reused official rules** (imported from `shared/`): unit stats and `damage()` counters,
`FLANK_DAMAGE` 1.25, `REAR_DAMAGE` 1.5, `ROUTING_DAMAGE`, `CHARGE_BONUS`, `SPEAR_BRACE_DAMAGE`,
`ELEV_RANGE_PER_LEVEL`, `elevationDamage` (±15 % per level), `FATIGUE_TIERS`, `TEMPO`, `TURN`,
`BRACE`, `COHESION`, `TERRAIN`, `WITHDRAWAL`, the shield-wall constants, and the line / column /
loose formation effects. New rules live in `rules.ts` and `formations.ts` with a comment each.

## 4. What the core models

### A. Effective front
Each face of a regiment's rectangle (front, left, right, rear) has a usable width, clipped by
impassable ground sampled along it. Enemies touching a face share that width in id order; a
regiment whose share is under half a man's spacing is **queued**: pinned in place, not fighting.
Fighters = men that fit along the touching width × the face's response (front 1, flank 0.5,
rear 0.25, see D). Ranks behind support the fighting rank (+8 % damage and resolve per rank, up to
3); spearmen in a braced formation fight with half of the second rank too. A regiment marching
into a gap narrows its files to the corridor measured just ahead of its front (losing cohesion per
file squeezed) and funnels towards the middle; friends block each other only when the one ahead
is fighting or queued, so a narrow front becomes a real queue while open ground lets surplus
regiments spread to free stretches of the enemy front and wrap its flanks.

### B. Slopes and elevation
Heights are the official `HeightField` (integer levels smoothed between tile corners) — the same
data mapgen produces, so future relief needs no change here. Uphill marching is slower (−45 % per
level per tile of grade, floor 0.6) and costs extra stamina (×(1 + 2·grade)); downhill is slightly
faster (cap 1.15). Grades steeper than 0.35 cost cohesion while moving, and fighting with the
footing sloping up costs cohesion too. Damage uses the official `elevationDamage`. Missile range
grows with height (official constant). Line of sight runs over the height field (cliffs count +3
levels), and woods give cover. Charges downhill hit harder and uphill softer (official charge
slope factor).

### C. Formations
| Formation | For | Advantages | Vulnerabilities | Reform |
|---|---|---|---|---|
| line | all | baseline, full front | flanks | official |
| column | all | faster march | narrow front, worse flanks | official |
| loose | all | half arrow damage | weak in melee | official |
| shield_wall | foot | −20 % melee and much less arrow damage on the front, +50 % resolve | slow, −15 % attack, flanks | 4 s |
| spear_wall | spearmen | braces against charges, second rank fights | very slow, flanks take +25 % | 5 s |
| square | foot | braced on every face, no flank or rear | slowest, arrows +30 %, −20 % attack | 8 s |
| wedge | foot / cavalry | charge ×1.3, narrow | flanks +25 % | official |
| compact | foot | arrows ×0.5 front, steady | slow, −25 % attack | 5 s |

A change is never instant: it takes the reform time (×1.5 when disordered, ×2 and a cohesion hit
when ordered in contact) and the regiment fights at half strength while reforming.

### D. Facing and flanks
Turning takes time: the official per-soldier turn rates scaled for a formed block (×0.375, and
slower for regiments wider than 6 files): an about-face takes about 4 s for a small regiment and
8 s for a 12-file one. A **pinned** regiment does not wheel its whole block: the men on the
attacked face turn about, raising that face's response from 0.5 / 0.25 to 0.75 over 4 s (it never
becomes a full front: no supporting ranks, and flank / rear damage multipliers still apply).
Flank (×1.25) and rear (×1.5) bonuses are the official ones, not inflated.

### E. Morale, fatigue, cohesion
Morale falls with casualties (shock proportional to the share lost), flank and rear contact,
being outnumbered by the men actually fighting it, routing friends nearby, charges, losing the
general, and the army's losses (a fresh regiment of a beaten army cannot stay calm). It recovers
out of danger, faster near the general. Fatigue tiers are the official ones (speed, attack,
morale), spent marching, running, climbing and fighting, recovered at rest. Cohesion (0–100) is
lost in woods, on steep ground, squeezing, being flanked, running near the enemy, passing through
friends or routers; it multiplies morale losses. Routing regiments flee towards their side's
retreat point, may rally after 8 s with enough distance and morale (and then resume their attack),
and are shattered after a second rout. Reserves that are fresh, an organised withdrawal (walking
back keeps the front to the enemy; running is faster but turns the back) and relief of a tired
line through a fresh one are all orders the scenarios use.

### F. Cavalry and countermeasures
A charge needs momentum (run-up of 4 tiles for full effect); it hits harder into a flank or rear,
and downhill. Braced spears (standing still in spear wall or square) stop a frontal charge: the
riders take the official brace damage scaled by momentum, lose cohesion and morale, and the
impact is lost. Cavalry pulls out of an even frontal melee after 5 s to charge again, but presses
home a blow on a flank or rear or against a wavering enemy. Unprotected archers in loose order are
ridden down; behind a spear wall they shoot the riders as they fail.

### Fog of war
Each side sees an enemy regiment only within sight range and with a clear line over the ground. An
attack on "the nearest enemy" only considers visible ones, so no side reacts to what it cannot see.

## 5. The 30 against 90 — results

20 seeds each (`docs/tactical-v2/results.md`). Blue: 12 swordsmen in shield wall holding the brow
of the pass, 12 in reserve with the general, 6 archers. Red: three regiments of swordsmen, two of
spearmen (15 each) and 15 archers. "Tired" Red starts at 45 stamina (a forced march); "spear-heavy"
Red has 3 spear regiments and 2 of swordsmen.

| Variant | Blue wins | Red wins | Red dead / 90 | Blue dead / 30 |
|---|---|---|---|---|
| **Defender choices** (fresh, balanced Red, frontal assault) | | | | |
| rotate-frontal (line relieved by the reserve) | 0 | 20 | 33.9 | 14.6 |
| static-frontal (no relief) | 0 | 20 | 29.9 | 16.1 |
| spear-reserve-frontal (spearmen as reserve) | 0 | 20 | 23.5 | 15.6 |
| forward-frontal (leaves the pass to meet Red below) | 0 | 20 | 12.7 | 18.0 |
| **Attacker choices** (against rotate) | | | | |
| rotate-archers (shoot first, assault later) | 0 | 20 | 18.1 | 17.0 |
| rotate-flank (two regiments up the goat path, no pinning) | 10 | 10 | 25.8 | 14.4 |
| rotate-combined (pin the pass, then turn the flank) | 0 | 20 | 16.5 | 16.0 |
| **Terrain and condition** | | | | |
| open-frontal (same armies, no pass, no hill) | 0 | 20 | 23.5 | 12.6 |
| rotate-frontal-tired | **19** | 1 | 37.0 | 14.8 |
| open-frontal-tired | 1 | **19** | 23.8 | 10.9 |
| rotate-frontal-spearheavy | **20** | 0 | 42.9 | 13.1 |
| open-frontal-spearheavy | 1 | **19** | 33.3 | 12.6 |

What it shows (no outcome is scripted; every one comes from the rules):

- **Small beats large, under favourable conditions.** In the pass, 30 defenders beat 90 attackers
  who arrive tired (19/20) or with the wrong mix for the fight (20/20). The **same** armies on open
  ground lose 19/20: the position is what turns it around.
- **Numbers still matter.** A fresh, well-composed 90 forces the pass head-on every time, but pays
  ~2.3 men for each defender (34 dead against 24 on open ground: the pass costs +44 %).
- **Defender decisions matter.** Rotating a fresh line in raises Red's cost from 30 to 34;
  leaving the pass to fight forward is a disaster (Red loses only 13).
- **The attacker has better answers than a frontal assault:** wear the line down with arrows first
  (18 dead), or pin it and send two regiments up the goat path (16.5 dead, 20/20 wins). A flank
  march **without** pinning the front is a coin flip (10/20): the defender meets the flankers with
  its reserve while the rest of Red idles.

## 6. The required scenarios

| # | Scenario | Result (20 seeds) | Reading |
|---|---|---|---|
| 1 | 12 swordsmen v 8 knights, charge front / flank / rear | Blue loses all; dead 6 / 1 / 2 | Through the front the knights must grind; from a flank or the rear the line breaks almost at once. |
| 2 | 12 spearmen v 8 knights: braced / marching / square / braced with riders downhill | 20, 0, 20, 20 wins for Blue | Braced spears or a square stop the charge (4 riders dead, none of theirs); caught in column on the march, the same spears lose. |
| 3 | 20 v 20 swordsmen, defender on a hill / on the flat | hill 20/20, flat 15/20 | High ground saves 3 of 11 defenders' lives. (On the flat the attacker still pays for its 20-tile approach.) |
| 4 | 12 v 36 at a 3-wide bridge / 10-wide ford | bridge: 143 s, Red wins 19/20; ford: 53 s, Blue wins | The bridge holds almost 3× longer but one unrelieved regiment eventually tires out. At the ford, the 12-wide line outfights each Red regiment as it arrives piecemeal — a scenario lesson (Red attacks unco-ordinated), not a property of fords. |
| 5 | 12 spearmen pinned by 12 swordsmen, 6 knights strike front / flank / rear; square v rear | breaks after 44 / 29 / 35 s; square 54 s | A flank attack breaks a defence fastest; a square holds longest. |
| 6 | 15 v 15 swordsmen, Red stamina 100 / 30 / 5 | 9–11 even; tired and exhausted lose 20/20 | Equal armies split their wins; fatigue decides an equal fight. (Tired and exhausted tiers differ little in the official table.) |
| 7 | 12 v 24, fresh line of 12 behind: stay / walk back / run back | Blue wins 12 / 20 / 20 | Pulling a wavering line behind the reserve and bringing it back in wins every time; leaving it to die is a coin flip. |
| 8 | Same without terrain advantage | the `open-*` variants of §5 | The pass is what lets 30 win. |
| 9 | 12 archers v 8 knights, unscreened / behind 12 spears | 0/20 and 20/20 | Archers need a screen. |

## 7. Invariants and tests

`npx vitest run server/test/tactical/` (66 tests; the per-soldier baseline is `server/test/tactical-baseline.test.ts`). The full repository suite passes (744 tests):

- **Determinism:** same scenario and seed → identical result and identical replay; different seeds
  change luck only.
- **Every variant of every scenario**, step by step: hit points, morale, stamina, cohesion never
  negative; men never above the start; formed regiments never stand on impassable ground; alive +
  dead = start; participation in [0, 1]; time within the limit; **no step deals more damage than
  the bound** of all enemy fighters at the most favourable multipliers; the report is not empty.
- **Fog:** an army ordered to attack the nearest enemy does not move when the enemy is behind a
  ridge; it attacks once the ridge is removed.
- **Change takes time:** a formation change completes only after its reform time; an about-face
  is not instant.
- **Scenario comparisons** (6 seeds each, majority thresholds): every claim of §5 and §6 is a test
  that compares two decisions on the same armies — none asserts a scripted winner.
- **Tools:** the replay page is self-contained and cannot be broken out of by event text; the
  benchmark is reproducible.
- **Adapter and isolation:** the adapter groups an official world's soldiers into regiments,
  copies the ground, leaves the world untouched, produces a runnable scenario; **no file in
  `server/src` outside `tactical/` or in `client/` imports the module.**

## 8. Cost (16-player class)

| Regiments | Men | ms per simulated second | Worst 0.1 s step (ms) |
|---|---|---|---|
| 10 | 200 | 1.3 | 1.1 |
| 20 | 400 | 3.4 | 1.7 |
| 40 | 800 | 8.4 | 2.8 |
| 80 | 1 600 | 26 | 5.4 |
| 160 | 3 200 | 71 | 17 |
| 320 | 6 400 | 191 | 35 |

(`npx tsx scripts/tactical.ts bench`; one machine, single thread; numbers vary ±30 % with load.)

- The 30 v 90 costs **0.94 ms per simulated second** in the core against **11.8 ms** in the
  per-soldier engine: ~12× cheaper for the same 120 men.
- 16 players fielding 10 regiments of 20 each (160 regiments, 3 200 men) fighting at once would
  take ~7 % of one core — and in a real match not every regiment is in contact at once.
- Growth is between linear and quadratic: a uniform spatial grid bounds collision, free-face and
  contact queries to neighbours (320 regiments: 695 → 191 ms). Remaining all-pairs work:
  visibility (every 5 steps) and the nearest-enemy distance; both can use the same grid.

**Rust / WebAssembly.** Not needed at these sizes; there is no hot loop that JavaScript handles
badly. If it ever is, the core is a good candidate: no DOM, no I/O, plain arrays, a fixed step.
The one real hazard is **determinism across engines**: the core uses `Math.hypot`, `atan2`, `cos`,
`sin`, whose last bits are not specified by ECMAScript and differ between V8 and a Rust libm. A
port that must replay identically on server and client would need fixed-point geometry or a
shared deterministic math library on both sides. Until then, the server stays the only authority
(as it is now), and the client never re-simulates.

## 9. Integration plan (not done — each step needs a decision)

1. **Shadow mode.** Behind a server flag (default off), when an official battle starts, snapshot
   it with `worldToScenario` and run the core alongside, logging both outcomes. No protocol or
   gameplay change; gives real-match data to tune against.
2. **Teacher-only lab.** Expose `scripts/tactical.ts` scenarios to the teacher (replay pages
   already work offline) for class discussion of tactics, separate from matches.
3. **Authoritative regiments.** Only if 1–2 convince: let the core drive regiments in the
   official match. This would need (a) per-regiment orders in the protocol (formation, face,
   withdraw, attack via waypoints) — a protocol change to plan with the client; (b) mapping
   results back to soldiers (`regimentOf` gives the mapping; casualties remove men from the
   regiment, positions follow its rectangle); (c) a migration story for saved matches. Each is a
   high-risk change on its own.

## 10. Status

### Done
- Baseline of the per-soldier engine for the 30 v 90 (committed test and JSON).
- Regiment core: effective front and face capacity, queueing in gaps, envelopment on open ground,
  slopes and elevation on the official height field, 8 formations with reform times, timed turns
  and facing about, flanks and rear, morale (8 causes), fatigue, cohesion, rout / rally / shatter,
  reserves, relief, organised withdrawal, cavalry charges, cycling and braced spears, missiles with
  ammunition, range, line of sight and cover, fog of war, leader aura.
- Deterministic fixed-step simulation with a seeded RNG; explicit damage bound.
- The 30 v 90 with 14 variants; scenarios 1–7 and 9 (and 8 through the open-ground variants).
- 66 tests: invariants, comparisons over seeds, tools, adapter, isolation.
- CLI (list, run, compare, file, bench, report), self-contained HTML replay, results report.
- Benchmark and two exact optimisations (circle broad phase, spatial grid).
- Inactive adapter from an official world snapshot.

### Partial
- **Fatigue tiers:** tired (30) and exhausted (5) behave alike because the official tiers differ
  little below 20; a steeper curve is a design decision.
- **Formations `wedge` and `compact`** exist and are tested by the invariant sweep, but no scenario
  compares them yet.
- **Terrain fit** checks the centre and front corners: a deep column's rear can overhang a cliff
  edge for a moment while wheeling (visible in replays; no effect on combat).
- **Scenario 4** shows the bridge buying time, but the ford result depends on Red attacking
  piecemeal; a co-ordinated assault variant is missing.
- **Adapter:** groups soldiers and copies the ground; wounds (partial hit points) and orders are
  not carried over, and results are not mapped back.

### Pending
- Shadow mode, teacher lab, authoritative integration (§9) — none started, by design.
- Siege, buildings and walls in the core.
- Grid for visibility and nearest-enemy queries (next cost step).
- More levels of relief from mapgen (the core already reads any level the height field holds).
- Tuning against real classroom matches.

## 11. Handoff

- Worktree: `Age of empires-worktrees/tactical-warfare-v2`, branch `feature/tactical-warfare-v2`
  from `a73b038`. Not merged, not pushed, nothing deployed.
- Feature log: `odd/tasks/tactical-warfare-v2.md`.
- Reproduce everything: `npx vitest run server/test/tactical/` and
  `npx tsx scripts/tactical.ts report --seeds 20`.
