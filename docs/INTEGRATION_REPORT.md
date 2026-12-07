# Classroom Empires Foundations Release integration

The local release candidate is on `integration/classroom-empires-upgrade`. Source revision `a6671fa522c8f8309f49c01ac3b21b1ec29b3a63` passed 574 tests, typecheck, a production build, and a Chrome smoke test. The published Pages URL returned HTTP 404 on December 7, 2026. A local build from the same tracked client inputs as the Pages source ref joined, received state, paused and reconnected against the candidate.

## Run the candidate

The later online recovery added the physical desktop launcher and verified the same-origin Cloudflare route. Use the launcher for online play and see [the recovery report](ONLINE_RECOVERY_REPORT.md) for the live test evidence and the confirmed Pages deployment failure. The PowerShell steps below remain available for a local-only start.

The independent Windows worktree already contains the build in `client/dist` and dependencies matching the lockfile. Run from PowerShell.

```powershell
Set-Location -LiteralPath 'C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires'
$env:PORT = '8081'
$env:AUTO_TUNNEL = '0'
$env:STATIC_DIR = 'client/dist'
node --import tsx server/src/index.ts
```

Open [the student page](http://127.0.0.1:8081/) or [the teacher panel](http://127.0.0.1:8081/teacher). The smoke test used this production entry point and got HTTP 200 for both pages and their JS bundle. Stop the foreground process with Ctrl+C. After source changes, run `npm.cmd run build` to refresh the client.

## Merges and checks

| Ordered merge | Verified source tip | Merge commit | Tests with two workers | Typecheck | Build |
| --- | --- | --- | --- | --- | --- |
| Multiplayer | `81816d05ed28ca79c5862bf48ae3ac1970765bfe` | `3b93856` | 484/484, 51 files | Pass | Pass |
| Battle Engine | `efcddfc07ddec96b455415736825688a1668b03d` | `6a931bf` | 556/556, 62 files | Pass | Pass |
| Performance & UX | `eea6a36ac5dae4e51570a1f498b3563a76e40f22` | `a6671fa` | 574/574, 64 files | Pass | Pass |

Each stage ran `npm.cmd test -- --reporter=dot --maxWorkers=2`, `npm.cmd run typecheck` and `npm.cmd run build`. The branch started at `backup/pre-upgrade` (`b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5`). Multiplayer and Performance & UX descend from it. Battle Engine branches from the backup's parent, `e9eed81`. Each merge commit has the preceding candidate as its first parent and the named source tip as its second parent. The three source worktrees were clean before and after integration. The primary checkout retained its pre-existing tracked edits. `main` still points to `69243781d9927bc3ce938e1528356557a79c3230`.

Source reports read before resolving the integration were [Multiplayer](MULTIPLAYER_UPGRADE_REPORT.md), [Battle Engine](BATTLE_ENGINE_V2_REPORT.md) and [Performance & UX](PERFORMANCE_ART_UX_REPORT.md).

- The only textual conflict was `server/src/lobby/room.ts`. The resolution kept the defeated-player command guard and the teacher-pause queue behavior. A battle starts without stopping simulation. Legacy `battlePause` settings are accepted and ignored.
- The automatic UX merge brought back two references to the removed tactical-pause timer in `client/src/main.ts`. Typecheck caught them. The fix retained the overlay cleanup.
- The regiment card initially displayed the client's next-command formation and omitted the server's tactical fields. A failing snapshot test reproduced the gap. Cards now read formation and cohesion from the received tuple. Braced, disrupted and exhausted badges use server flags. Old tuples keep those fields unknown. Cavalry charge streaks use the server's active charge-through state, and the compact low-stamina cue describes stamina.
- The third stage's first run also found an unavailable temporary path for the lab export and exposed the need to keep the shared decoder's return shape stable. Snapshot capability is now tracked in client state. The final run verified both the unchanged decoder round-trip and the updated client-state comparison.

## Joint verification

| Area | Observed proof |
| --- | --- |
| Late entry, exclusive session control and fog | The lobby test admitted a new civilization with standard assets during an active battle, filtered hidden enemy units, then reconnected to the same seat and snapshot without resetting the battle. Local WebSocket tests covered simultaneous reconnects, room-bound credentials and legacy admission through forwarded headers. |
| Map generation | The stable resource-reachability test passed, including 10 players on a small map with seed 1. The four checks below matched the stable output for terrain, heights, resource nodes, player start state, buildings and units. |
| Teacher pause and automatic combat | Lobby tests covered queued commands resuming after teacher pause and automatic combat continuing. Chrome showed the teacher-pause overlay before and after reconnect, then removed it on resume. |
| Formations, morale, flanks, withdrawal and terrain | The battle suite exercised brace, shield-wall facing, combat width, turning, morale, routs, rally, reserves and terrain. The laboratory repeated the scenario data recorded below. |
| Army controls and alerts | `army-control.test.ts` covered groups, military-first selection, idle regiments, order previews, combat-alert tracking and onboarding. `battle-view.test.ts`, `sync.test.ts` and `performance-ux.test.ts` covered tactical flags, full and incremental snapshots, charge expiry and card updates. |
| Construction, economy and progression | Chrome opened the Command Center's Defense and Technology tabs and the worker's construction menu. The suite exercised building, harvest, population, research, era limits and progression. |
| Graphics and successive matches | Chrome changed Auto, Low, High and Medium, applied 130% UI scale and high contrast, reconnected and entered a new room after the first ended. Preferences persisted and Chrome reported no uncaught page errors. |

The observed SHA-256 fingerprints of the projected map and starting state matched the stable revision in all four cases.

| Players / size / seed | Matching SHA-256 |
| --- | --- |
| 1 / small / 77 | `38e2c698ab238688ba8d8d969e3e25e8815440ac0ce3a8c47982dbff248a79e1` |
| 3 / normal / 77 | `632040cb5c23d433a7d66079adead4df0c091ac3fed4db7d799efe18028d67c2` |
| 10 / small / 1 | `b6c005f4f6e939a24eed8ef11a85a2d34c0f75138c0fa1cd0ceea2c121e660cc` |
| 16 / normal / 5 | `0851eb87fa6f97bfecf3029190200b72f4a6afc581cfd62cad6749f6a6948ea8` |

The server still runs issued orders after a reconnect. The local selection, control groups and order-preview trails reset on a fresh welcome. The wire format sends unit state and movement updates and carries no full waypoint-preview history. The client therefore starts with fresh server views and an empty local preview.

## Battle Laboratory

`LAB_OUT` exported 15 classic cases. The same `strategyScenarios()` fixture reran 12 tactical battles and three withdrawal variants. Result data matched [the classic reference](battle-lab/after.json) and [the tuning reference](battle-lab/tuning-after.json) after excluding wall-clock measurements. Simulated durations, outcomes, casualties, damage, routs and rallies remained identical.

The 6v6, 28v28 and 68v68 cases took 25.8 s, 61.2 s and 64.2 s. A rear attack broke the defender in 14.2 s versus 23.2 s from the front. Walking back kept six soldiers fighting at 46 morale and 53 stamina, with zero flank or rear hits. The simulation rules and balance parameters match the Battle Engine branch.

## Graphics benchmarks

Ran `node tools/bench-client.mjs --quality=medium --json` and `node tools/bench-chrome.mjs --quality=medium` sequentially on Windows, Node 24.19.0 and Chrome 158.0.8127.89. The stable baseline used the pre-optimization fixture from `ac205ff`, the same approach used by the UX report. Chrome used 1280×720. Node timings are CPU-side with Canvas API mocks. Chrome timings include rasterization.

| Scenario | Node avg ms, stable / UX / RC | Chrome FPS, stable / UX / RC | Chrome avg ms, stable / UX / RC |
| --- | ---: | ---: | ---: |
| 100 units | 1.25 / 1.29 / 1.50 | 52 / 60 / 60 | 22.61 / 8.85 / 6.25 |
| 300 units | 2.79 / 1.52 / 2.04 | 60 / 60 / 60 | 14.13 / 11.40 / 8.60 |
| 600 units | 4.29 / 2.54 / 3.75 | 36 / 22 / 60 | 50.32 / 53.86 / 14.28 |
| 1,000 units | 10.28 / 4.43 / 5.36 | 19 / 31 / 43 | 64.64 / 31.91 / 20.97 |
| 600 units, zoom-in pan | 3.06 / 1.38 / 1.87 | 60 / 60 / 60 | 9.42 / 11.22 / 12.45 |
| 600 units, zoom-out | 4.86 / 3.02 / 3.74 | 58 / 39 / 60 | 17.29 / 24.62 / 13.71 |
| 600 units, sustained pan | 3.98 / 1.94 / 2.57 | — | — |

The UX column is a new run from `feature/performance-ux` at `eea6a36` with the same presets and fixture. The UX report’s historical post-polish run recorded 50 FPS at 600 units and 42 FPS at 1,000 units. The 22 FPS in the new UX 600-unit pass and 60 FPS in the RC pass illustrate the variation in headless Chrome across independent launches.

Three additional alternating CPU runs from UX and RC reproduced a modest difference at 600 units. The median of run averages was 2.57 ms for UX and 3.13 ms for RC. At 1,000 units the same figures were 4.91 and 4.29 ms, with the faster revision varying across runs. The 600-unit result is a remaining performance cost in the synthetic CPU benchmark. The Chrome measurements and the stable comparison provide the rasterization and release-baseline context.

The candidate recorded zero `getTransform()` calls per measured frame in every Node scenario. The stable case recorded 583.3 calls per frame at 600 units and 981.3 at 1,000 units. The 600-unit zoom-in pan averaged 9.42 ms on stable and 12.45 ms on the candidate in Chrome, with both at 60 FPS. These are single passes on this host. They establish the observed cost, and hardware and scheduling variance still apply.

## Server and network benchmarks

The local WebSocket probe used five 16-student rooms per revision, deterministic seed 5, 300 ticks per room and gather orders every 50 ticks. It excluded initial synchronization from steady-state byte counts. It then reconnected all 16 students in each room and checked that each client received the original player ID and a fresh snapshot. Reconnect duration here measures local wire time from sending `join` to receiving the first delta. Multiplayer's report measured in-process time up to serialization, so its 0.987 ms median is a different metric.

| Metric | Stable | Multiplayer `81816d0` | Candidate |
| --- | ---: | ---: | ---: |
| Completed rooms / players per room / reconnects | 5 / 16 / 80 | 5 / 16 / 80 | 5 / 16 / 80 |
| Tick median / p95, ms including sync | 0.46 / 1.19 | 0.51 / 1.55 | 0.82 / 3.02 |
| Reconnect median / p95, ms on loopback | 10.17 / 14.45 | 10.10 / 17.55 | 16.21 / 24.77 |
| Median welcome + initial delta, bytes | 62,453 | 62,453 | 63,077 |
| Mean uncompressed KiB/s/student during play | 1.62 | 1.42 | 0.89 |
| Observed per-student range, KiB/s | 1.23–1.92 | 0.25–1.76 | 0.07–1.57 |

The candidate stayed below the 40 KiB/s test ceiling. CPU and reconnect latency were higher in this run, while the initial payload grew by 624 bytes. The variable send and flush timing in the accelerated socket scenario affects the throughput sample, so the workload is shown alongside the repository's in-process synchronization benchmark.

The repository's stock `node --import tsx scripts/bench.ts` additionally measured 800 workers and 16 synchronization streams under sustained gathering. Stable to candidate, simulation average went from 2.28 to 2.11 ms, p99 from 6.02 to 6.24 ms, and initial order dispatch from 32.4 to 43.4 ms. Synchronization averaged 4.53 vs 4.13 ms/tick. Uncompressed traffic was 79.8 vs 85.4 KiB/s/student. The compressed estimate was 19.7 vs 19.8 KiB/s/student. Both delivered 93,720 resources in the last simulated minute. The step budget is 100 ms.

## Protected paths and compatibility

The diff against `backup/pre-upgrade` was empty for `.github`, `scripts`, the HTTP/WebSocket server and tunnel implementation, `server/src/index.ts`, `client/src/net.ts`, tunnel tests, launchers, Render configuration, package files and Vite configuration. The tunnel dispatch cases in the lobby also match the backup. The work stayed on local Git and loopback test connections, with no push, deployment or public tunnel.

The 33-field unit tuple preserves its first 30 fields. An independent executable probe verified that the old decoder reads the new tuple as the same legacy unit view and the new decoder reads both formats. The client inputs match between the backup and the local `origin/soldados-3d-0ad` Pages source snapshot at `e9eed81`. Chrome ran its local production build against the candidate server and completed legacy join, snapshots, teacher pause and reconnection with no uncaught error. The live Pages artifact remains unverified after HTTP 404.

## External tunnel verification

The integration phase left this check pending. The subsequent online recovery verified the integrated client and WebSocket through a real Cloudflare Quick Tunnel from the host, as well as teacher PIN enforcement, late entry and session replacement. The [online recovery report](ONLINE_RECOVERY_REPORT.md) records the results and the cause of the Pages 404.

For a check from a separate network, start the desktop launcher, create a room, and have a student on mobile data or another connection open the generated student URL. Verify entry, disconnect and rejoin with the same browser profile, and check teacher pause. Use the current Quick Tunnel URL shown by the launcher.

## Return to the stable version

Stop the candidate with Ctrl+C. Use the backup commit in a separate local checkout. The launch below leaves the release candidate and source worktrees available. Choose the target path only if it does not already exist. The rollback copies the candidate's installed dependencies because both revisions have the same lockfile.

```powershell
Set-Location -LiteralPath 'C:\Users\Usuario Admin\Documents\Claude projects\Age of empires'
$stable = Join-Path (Split-Path (Get-Location).Path) 'Age of empires-worktrees\foundations-stable'
git worktree add --detach $stable b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5
if ($LASTEXITCODE -ne 0) { throw 'Could not create the stable worktree.' }
Set-Location -LiteralPath $stable
$rc = 'C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires'
robocopy "$rc\node_modules" "$stable\node_modules" /E /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw 'Could not copy the local dependencies.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Could not build the stable client.' }
$env:PORT = '8081'
$env:AUTO_TUNNEL = '0'
$env:STATIC_DIR = 'client/dist'
node --import tsx server/src/index.ts
```

Rooms live in the server process. A restart requires creating a new room and sharing its new code.

## Risks and limits

Session authority and the shared wire format are sensitive integration points. Local session, socket, snapshot and legacy-decoder checks passed. The native immutable review preflight returned `immutable_review_transport_unsupported` before starting a review. No receipt was issued. The independent committed-object and codec checks were available and passed. The later online recovery verified the public tunnel from the host. The live Pages client, access from a separate external network, internet latency, and machine-to-machine LAN play remain unverified. Benchmark timings are local observations, and the tactical balance limitations in the source battle report still apply.
