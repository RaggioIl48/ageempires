# Multiplayer & Core Systems Overhaul

## Outcome

Students can enter an active match with its original code. The updated client checks the room phase before asking for a name and, when the match is underway, a civilization. The server builds a standard Tribal settlement and sends the existing welcome and full-state messages with the player's fog of war active. Admission leaves the current match, clock, and battle state in place. The teacher can toggle **Allow late join** on a waiting or active room and see connected students, disconnected students, and available seats.

## Stable reference and known incidents

Stable reference `backup/pre-upgrade` at `b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5`. The baseline was run in `classroom-codex` on December 7, 2026. All 465 tests across 51 files, TypeScript, and Vite passed.

At default worker concurrency, the existing atlas crop check in `server/test/art.test.ts:65` reached Vitest's 5-second test deadline on the original tip and the stable reference. Use `npm.cmd test -- --reporter=dot --maxWorkers=2` for comparisons. The first candidate run at two workers passed 479 of 481 tests. Two existing fixed-delay assertions in `server/test/tunnel.test.ts` failed under load. The tunnel source and tests match the stable reference. The isolated rerun passed all 7 tunnel tests. A subsequent full run passed **481 of 481 tests across 51 files** with two workers. Typecheck and production build passed. Coverage includes the original order-ownership test, which now exercises ownership independently of the updated admission rule.

## Placement, balance, and teams

- The original world generator still uses the players present at match start and the original resource template. A preferred late-join location is computed if a seat is available. It reserves no terrain, resources, units, or rights. Anyone can build or move there. Admission rechecks the live map and searches for another candidate if needed.
- The placement check requires a clear Town Center footprint and walkable ring, more than 20 tiles of separation from existing Town Centers, and clearance from troops, active battle circles, and the central objective. Distance fields check access to existing food and wood within 26 walkable steps and stone and metal within 42. The server chooses the lowest combined distance among valid sites when it searches. If no site fits, the player and teacher receive an explanation and no assets or seat are created.
- The server validates and creates a seat synchronously on its existing event loop. Consecutive requests recheck the updated world, including the previous new Town Center and units. Game terrain, resources, existing entities, and battle logic retain their current state.
- Both start paths use the same Town Center and starting unit helpers. `World.addPlayer` supplies the standard stockpile, Tribal era, and initial technologies. The newcomer receives a Town Center, three workers, a scout, and a general. The game keeps its configured time limit, era limit, fog, and diplomacy. A late player receives no time-based bonus. The internal `DEMO_ARMY` and `DEMO_WALLS` fixtures still populate the map only at match start.
- Free diplomacy starts the newcomer at war with the other players, consistent with a non-teamed starting slot. In a locked match, the server assigns the smallest positive team configured by the teacher, counting surviving human and computer seats, including disconnected seats. Ties use the lowest team number. If there is no configured team, the new seat is unteamed. Only the new player's relationship pairs are created.
- A byte-derived fingerprint of terrain, heights, resources, players, units, and buildings matched the base in four original generation cases: `1/small/77`, `3/normal/77`, `10/small/1`, and `16/normal/5`. The existing buried-resource fix remains in place.

## Sessions

Existing room tokens still restore the same player ID and current simulation state. A token supplied for the wrong room or an unknown session fails instead of creating a fresh seat. Names reserve existing active seats but provide no server-side claim to them. If a legitimate token opens a replacement connection, the previous connection loses its room and order permissions before closing. Its tab clears automatic resume. An explicit exit leaves a seat reserved, and the same live connection cannot request another seat under a different name.

A disconnected civilization continues through the normal economy, orders, defense, and damage systems. On return it retains its assets, technologies, and relationships. A defeated player may return with the original token to observe as defeated. That session cannot command units or receive a new settlement.

Room tokens remain bearer credentials. Saved sessions are specific to the browser profile. A fresh browser with a different name and no prior token can request a new seat because the game has no player accounts. A depleted or crowded map can have free seats and no safe sites.

## Final session review

**Risk item 2** classifies changes to credential validation and connection authority as security-sensitive. A seat token is a bearer credential issued by a single room. The room looks up the token before creating any new player. A name and room code identify the requested seat and game. Authorization comes from possession of the valid token. A shared browser profile that stores a valid token is part of that trust boundary.

- Two WebSockets that presented the same valid token together received the same player ID. Only the last accepted socket stayed open. The previous connections closed, while the current player object, balances, unit IDs, building IDs, and available seats matched the state before the replacements.
- A token issued by one room was rejected by a second room before allocating a seat. Tests also cover invalid or malformed tokens, claims made by name without a token, and legitimate return while late join is disabled.
- The regression test reproduced the lobby accepting a pending join on a connection whose session had already been replaced. The replacement now marks the old connection superseded before detaching it. The lobby ignores further input from that connection in every room, including while the close is still pending. A legitimate client can reconnect with a fresh connection and its original valid token.

The final run passed **484 of 484 tests across 51 files** with `--maxWorkers=2`, including 81 lobby, WebSocket, and parser tests in the focused run. The independent review passed all three targeted session regressions in a fresh scratch checkout. TypeScript and the production build passed. The protected-path diff against `backup/pre-upgrade` was empty. A separate comparison matched the tunnel control block in the lobby against the stable reference.

### Receipt review and tunnel timing

The receipt review preflight returned `immutable_review_transport_unsupported` before opening an immutable review transaction. That result describes an unavailable review transport. It grants no receipt or verdict about the multiplayer code. Local regression tests and independent verification are separate evidence.

The earlier tunnel failures were in tests using a fake tunnel process and fixed waits of 60 ms and 120 ms. In that run, assertions observed incomplete timer-driven state transitions. In the final session review, all seven tunnel tests passed in isolation and again in the full suite. The tunnel source, tests, configuration, and control block match the stable reference. The real external tunnel remains an owner-run check.

## Contracts and files

| Surface | Changes |
| --- | --- |
| `shared/protocol.ts` | Add `roomLookup` and `roomLookupResult`, teacher-only `setLateJoin`, and `lateJoinNotice`. Optional `join.faction`, `RoomSettings.allowLateJoin`, `RoomView.slotsAvailable`, and session-error `reason`. Reject malformed supplied tokens at parsing. Existing `joined`, `welcome`, `d`, and tokenless or token-bearing legacy join shapes stay compatible. |
| `server/src/lobby/lobby.ts` and `room.ts` | Room lookup, atomic admission, teacher controls, session ownership, relationship setup, and fog refresh before synchronization. |
| `server/src/sim/late-join.ts`, `starting-settlement.ts` and `mapgen.ts` | Live-site validation and shared starting settlement. |
| `client/index.html`, `client/src/screens.ts` and `main.ts` | Code-first student entry, civilization picker, session messages and teacher controls. |
| `server/test/lobby.test.ts`, `net.test.ts` and `protocol.test.ts` | Admission, combat, occupied or unavailable sites, connection ownership, state preservation, invalid tokens, diplomacy, room controls, legacy wire messages, and local WebSocket coverage. |
| `odd/tasks/late-join-multiplayer.md` | Scoped requirements and implementation log. |

## Compatibility and integration

The independent focused run passed all 78 lobby, WebSocket, and parser tests. Its state hash was unchanged after malformed-token, unknown-token, and no-site rejections. The regression suite exercises the legacy join, welcome, and snapshot sequence over local WebSocket, including a proxied connection with forwarded headers and a match growing from 14 to 16 players. Legacy clients can enter with their existing form and receive the server's default civilization for a new seat. The new client falls back to ordinary join if an older server ignores the room lookup. The new teacher controls appear when the server sends the added room capability.

Pages compatibility evidence covers the legacy wire format locally. Verification with the current live Pages bundle and a real external tunnel remains an owner-run check. Coordinate publication of the client and server to expose the complete flow and validate both with an external student first. The baseline diff is empty for tunnel implementation, server transport entry point, LAN/portable launchers, package/build configuration, Pages workflow, deployment files, and battle simulation. The shared protocol, room lifecycle, and client entry screens are integration points for the other feature branches. Keep the existing tactical pause behavior in this branch.

The native receipt review stopped before opening a transaction with `immutable_review_transport_unsupported`. The independent verification and test results above are the available proof.

## Performance

Local Node.js 24 measurements used five fog-enabled rooms per scenario, deterministic seed 5, and 80 reconnects per revision. Durations include synchronous server work up to encoding the welcome and snapshot. Byte counts are uncompressed JSON. The heap figure is the median approximate retained increase from 16 reattached local sessions after GC.

| Metric | Stable b6b2abe | Candidate |
| --- | ---: | ---: |
| Reconnect median / p95 | 0.835 / 1.419 ms | 0.987 / 2.066 ms |
| Reconnect initial payload / serialization median | 56,003 B / 0.292 ms | 56,003 B / 0.326 ms |
| Late join acceptance, rooms growing from 14 to 16 | 0 of 10 | 10 of 10 |
| Late join median / p95 | N/A | 17.991 / 24.291 ms |
| Late join initial payload / serialization median | N/A | 49,491 B / 0.317 ms |
| 16-client simulation median / p95 tick | 5.655 / 8.096 ms | 5.101 / 11.178 ms |
| Approximate retained heap for 16 reattached sessions | 38.242 KiB | 39.141 KiB |

Simulation timing varied on the shared host. Treat the recorded values as observations from this run. These are local CPU and payload figures. End-to-end internet latency, school hardware, and memory under sustained churn remain unmeasured.

## Manual verification

1. In `classroom-codex`, build with `npm.cmd run build` and start the local game with `npm.cmd start`. Open the teacher panel and create a room for four with two starting students. For a LAN check, use a separate device on the same network and the student address displayed by the existing launcher.
2. Start the match and create a battle. In a separate browser profile, enter the same code. Check the **Match in progress** notice, choose a civilization and join. Verify the new player starts in Tribal with standard assets, and that the match and battle continue.
3. Disconnect a student with an order in progress. Reconnect in the same profile and check the current units, stockpile, technology, and alliances. Reopen the same saved session from another tab and confirm that only the replacement tab can issue commands.
4. Disable **Allow late join** in the teacher panel. Try a fresh student and a known disconnected student. The first should see the disabled notice, and the second should recover their seat. Enable the option again and check the slot counts.
5. End the game. Verify that a new name cannot enter the ended room and a returning participant sees results. Start a second room and check that its code and sessions are separate.
6. For an owner-run online check, use **Turn on online play** from the existing teacher panel. Have one external student use the currently published link. Verify ordinary join, late entry, and reconnection. Record the served client revision and repeat with the coordinated client version when available.
