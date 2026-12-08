# Official version cleanup plan

Keep `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires` as the single official installation path. Promote the reviewed T1 revision there in a separate approval window. Preserve the current revision and launcher as the rollback route until the promoted build has served a real class successfully.

## Current runtime

Both Desktop shortcuts resolve to `C:\Users\Usuario Admin\Desktop\Classroom Empires.bat`. The aula shortcut passes `--lan` and the online shortcut has no arguments. The batch changes into the integration worktree and runs `node --import tsx scripts/desktop-online.mjs`. That script builds the client from the selected checkout, starts the corresponding server on port 8080 and verifies the revision, served bundle, and game WebSocket before announcing a URL.

On 2026-12-07, the running server answered on `http://127.0.0.1:8080/` with HTTP 200. Both `X-Classroom-Empires-Build` and the HTML build stamp reported `bffca138132f4cb24ba4aad87ae5d10944cf19a1`, and the page referenced `/assets/main-DcEx_w5v.js` (SHA-256 `036598d7e577e8f2149e39f72dfd8624243726b7643067929e395d3f85cdfe34`). That revision is the checked-out integration tip and descends from Foundations `e7e0a2e` and launcher repair `9a94b27`. The earlier recovery report documents the desktop regression and the original public smoke test. [Regression recovery report](REGRESSION_RECOVERY_REPORT.md)

The canonical Git repository is `C:\Users\Usuario Admin\Documents\Claude projects\Age of empires` with local origin `https://github.com/RaggioIl48/ageempires.git`. Its primary checkout was on `soldados-3d-0ad` at `e9eed81` with local changes. The linked Foundations checkout supplies the live game. The branch and remote inventory comes from local Git metadata. Public Cloudflare and GitHub Pages availability were outside this run.

## Inventory

In the table, `P` means the canonical Git root above, `W` is `C:\Users\Usuario Admin\Documents\Claude projects\Age of empires-worktrees`, and `C` is `C:\Users\Usuario Admin\.codex\worktrees`.

| Verified location or reference | Observed version | Role and disposition |
| --- | --- | --- |
| `C\classroom-empires-upgrade\Age of empires` | `integration/classroom-empires-upgrade` @ `bffca13` | Live installation. Keep its path, Node dependencies and launcher. The worktree also contains a local `.atl` directory. |
| `C\classroom-empires-t1\Age of empires` | `codex/classroom-empires-t1`, based on `bffca13` | T1 delivery. Its `node_modules` junction points to the integration checkout and both lockfiles matched. Give the promoted installation its own dependencies. |
| `P` | `soldados-3d-0ad` @ `e9eed81` | Canonical Git metadata, legacy checkout and local edits. All linked worktrees depend on `P\.git`. Keep the root and save local work separately before considering any checkout change. |
| `W\battle-engine`, `W\classroom-antigravity`, `W\classroom-codex` | `feature/battle-engine` @ `efcddfc`, `feature/performance-ux` @ `eea6a36`, `feature/multiplayer` @ `81816d0` | Clean feature worktrees, with their feature tips in Foundations history. Preserve the refs. Review for possible worktree removal only after promotion and a local-content check. |
| `W\civ-visuals`, `W\roman-art-overhaul` | `feature/civilization-visuals` and `art/roman-visual-overhaul`, both @ `bffca13` at inspection | Separate development worktrees. Exclude from cleanup until their owners confirm disposition. |
| `P\.classroom-objectives-pr`, `P\.classroom-regiments-pr` | `feat/opening-objectives` @ `0b1cfa8`, `feat/regiment-readability` @ `f9887ea` | Standalone Git clones for older change reviews. Compare their branch tips and any local-only work against the selected release before retiring them. |
| `P\.classroom-s4-pr`, `P\.classroom-stability-pr` | `fix/construction-action-readability` @ `baf1bdf`, `fix/room-start-map-generation` @ `b6b2abe` | Standalone Git clones. The S4 clone has local untracked review material. Retain until branches and local files are archived or confirmed redundant. |
| `P\dist-portable\ClassroomEmpires` and `P\dist-portable\ClassroomEmpires-portable.zip` | Folder serves `/assets/main-CM-8BGpl.js` in its embedded HTML, without a build stamp. The archive's Git revision is unverified. | Separate portable installation with bundled Node, cloudflared and server/client. Verify any portable distribution in circulation before replacing it. |
| `P\ClassroomEmpires-Browser-Review` | Static HTML reviews for regiments, construction and objectives. | Review artifacts. Preserve with the corresponding historical change if needed. |
| `C:\Users\Usuario Admin\Desktop\Classroom Empires - respaldo d6f9e50` | The archived shortcuts point to `P\Jugar en el aula.bat` and `P\Jugar online.bat`. | Recovery files for the old route. Retain for provenance. |
| `W\pre-upgrade-local-eab1d77c` | Contains a Git bundle with `fix/room-start-map-generation` @ `b6b2abe`, a patch and a test file. | Local recovery archive, separate from the runnable installations. Preserve and verify restore before any cleanup. |

Rollback refs are `backup/online-recovery-d6f9e50` @ `d6f9e50` and `backup/pre-upgrade` @ `b6b2abe`. Local `main` was `6924378`. The local snapshots of `origin/main` and `origin/soldados-3d-0ad` were `f4186f4` and `e9eed81`. Compare with the current remote only when separately authorized. The requested master guide was unavailable in the project, sibling development area and Desktop search.

## Dependencies and promotion

1. Preserve the running launcher and both shortcuts, record their hashes and targets, and save the known-good `bffca13` ref locally. Keep the preserved recovery branches. Avoid switching the serving worktree while a class is active.
2. Review T1 from base `bffca13`. Prepare the intended release revision in an independent worktree with Node.js 20 or newer and dependencies installed from the checked-in lockfile. Compare it with the current integration tip and resolve any parallel changes before scheduling the switch. The launcher needs `node_modules\tsx`. The online mode also needs the existing `cloudflared` executable and Cloudflare connectivity.
3. Run `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd test -- --reporter=dot --maxWorkers=2` and `node --import tsx --test scripts/desktop-online.test.mjs`. Rehearse a match on isolated loopback first. Verify FPS and RTT, Settings visibility, F3, disconnect and return to the same seat.
4. During a separately approved maintenance window, record the last good revision and close the running launcher from its own window after class. Verify port 8080 is free. Check that the official worktree has no local source edits, then advance it to the rehearsed descendant revision through the approved Git workflow. The current shortcut targets and the batch's internal path already point there. Start aula mode and join from a second LAN device to verify the build stamp, WebSocket and reconnect. Then close aula mode and run online. From an external device, verify the public HTML, hashed entry, WSS and teacher PIN on the newly printed Quick Tunnel URL before sharing it.
5. After both paths pass, record the shortcut targets, arguments and verified release revision. Use the newly printed Quick Tunnel URL for each class. Keep the rollback ref and launcher through the first successful class. If a release check fails, stop the candidate when safe and restore the last-good source and its lockfile at the same official path through the approved rollback procedure. Confirm the build stamp before sharing the new URL.

## Removal procedure after promotion

- Re-inventory the resolved shortcut targets, Git worktrees, standalone clones, package copies and runtime processes. Check taskbar/Start menu shortcuts, class materials and portable copies separately. Find junctions before removing dependencies. A folder referenced by a launcher, worktree, dependency link or backup is still in use.
- Run `git worktree list --porcelain`, `git status --porcelain -uall` and `git branch -avv` in the applicable repositories. Inspect ignored local files separately, including test data and review artifacts. Preserve branch tips and uncommitted work in verified backups. Restore or inspect the backups from a separate location before marking a checkout removable.
- Get approval for the exact absolute paths. Remove clean registered worktrees through Git without forcing. Retire standalone clones and portable artifacts individually after validating their backups. Retain the canonical Git root, the active installation and the rollback route. Avoid recursive bulk cleanup.
- Recheck both desktop targets and repeat the live identity, match, reconnect, LAN and public checks after any removal. Stop removal if the verified release or rollback path changes.

## T1 validation and handoff

The indicator uses the existing application `ping`/`pong` and rendered-frame samples. It is visible by default in the upper-right HUD. A player can hide it under **Settings → FPS & Latency**. The preference is stored per browser origin. The display refreshes at most twice per second during ordinary frames, clears RTT on connection loss, and shows `-- ms` until a fresh matching reply. The previous F3 diagnostic remains available.

The Chrome run used a real two-player match over a temporary loopback TLS proxy. The proxy delayed actual server `pong` messages by 55 ms so the RTT was visible at a glance. It checked the teacher PIN through the forwarded route, the return to the same player ID, a clean RTT placeholder while reconnecting, the position above Sacred Hill and the saved preference. [Connected](t1-performance/connected.png) · [Disconnected](t1-performance/disconnected.png) · [Settings off](t1-performance/settings-hidden.png)

The final candidate passed 582 Vitest tests in 66 files, all three launcher tests, TypeScript, and the production build. The saved Chrome run showed `56 FPS · 78 ms`, then `-- ms · Disconnected`, a placeholder on reconnection and a fresh RTT after play resumed. Chrome recorded zero uncaught errors.

For integration, compare `integration/classroom-empires-upgrade...codex/classroom-empires-t1`. The production edits are browser client files. The shared protocol, server source, launcher scripts, deployment files and dependency lockfile match the base.
