# Classroom Empires T1 integration

Local candidate on `codex/classroom-empires-t1-integration`, tagged `classroom-empires-t1-candidate`. The tested production code is `46ba4c1`. The tag includes this report and the match captures.

## Integrated revisions

| Delivery | Preserved final commit |
| --- | --- |
| Codex FPS and latency | `e717928`, including `e40769c` |
| Claude civilization visuals | `b50b523`, including `2f638bc`, `e5e32a4` and `22ed4f8` |
| Claude Visigoth Town Center note | `a43ea38`, direct child of `b50b523` |
| Gemini Roman art pilot | `82746d4` |

All descend from `bffca13`, which includes Foundations `e7e0a2e` and the online launcher fix `9a94b27`. The canonical checkout is the Git root under `Documents/Claude projects/Age of empires`, with local origin `https://github.com/RaggioIl48/ageempires.git`. Its legacy branch and local edits were left in place.

## Art catalog integration

Git merged the source branches without a manifest conflict. Claude edited the live catalogs and Gemini supplied fragments under `art-pilots/roman-revamp/manifest`. The integration applies the fragments by key and retains the other values.

- `buildings.json` adds four sprite entries and their team masks. It maps `romans@2/town_center`, `romans@3/town_center` and `romans@4/town_center` to Forum & Curia Romana and maps `romans/castrum` to Castrum Legionis. Era 1 keeps Claude's Roman Town Center. The forum carries through the later eras as the same city's civic building. Era-specific later Roman sets remain pending.
- `units.json` adds two sheets and their half-resolution versions. Only `romans/legionary` and `romans/triarius` switch from the existing 0 A.D. sheets to the pilot.
- `credits.json` adds `ce:roman-pilot` and its pack. The pilot sources and exports declare CC0 and the combined unit sheets carry their declared CC-BY-SA 4.0 license. Existing credits are preserved. [Pilot licensing](../../art-pilots/roman-revamp/LICENSE.md)
- The standard generator reapplies the packaged pilot after writing the catalogs. An independent offline check applied the installer twice and matched all three manifests and twelve PNGs against the candidate. The strict validator rejected duplicate keys and checked aliases, masks, sheet variants, wall and tree references, credits and PNG signatures across 591 referenced files. Claude's mappings outside the six approved Roman aliases match exactly.

The [civilization audit](../CIVILIZATIONS_VISUAL_AUDIT.md) records a P1 Visigoth Town Center inspired by sixth- and seventh-century Recópolis and Hispano-Visigothic architecture. The proposed Iberian civic centre download was dropped. T1 added no Visigoth assets. The German `axe_thrower` still displays an arrow in flight. That rendering event carries a generic shot style without the attacking unit type, so the projectile remains P2.

## Match and automated verification

The full Vitest run passed 594 tests across 69 files. The focused art run passed 22 tests across `civ-art.test.ts`, `civ-soldiers.test.ts`, `roman-pilot-art.test.ts` and `art.test.ts`. TypeScript, the Vite production build and all 3 desktop launcher tests passed.

Chrome ran a match through the production client and real game server on an isolated port. The comparison used the same map seed and fixture placements for the official baseline and candidate. The fixture advanced the ages through the normal match synchronization and sent move and attack commands through the game WebSocket. The main Canvas drew the four Roman resources, team tints, German and Viking houses, the Roman warrior, German axemen, Viking Huscarl and Ulfhednar. The HUD confirmed legionary and triarius selection. The observed atlas frames covered walk, run and attack in multiple directions for both units. Chrome recorded zero uncaught errors or failed required art requests.

- **Baseline** · [Tribal](before-era1.png) · [Medieval](before-era2.png)
- **Candidate** · [Tribal](candidate-era1.png) · [Medieval](candidate-era2.png) · [Industrial](candidate-era3.png) · [Modern](candidate-era4.png)
- **Units** · [Selection](candidate-selection.png) · [Movement](candidate-move.png) · [Combat](candidate-combat.png) · [Close-up](candidate-infantry-closeup.png)
- **HUD** · [Automatic graphics and F3](candidate-auto-quality.png) · [Settings hides the indicator](candidate-settings.png) · [Disconnected](candidate-disconnected.png) · [Reconnected](candidate-reconnected.png)

The real match verified teacher PIN enforcement on a simulated proxy connection, creation, joins, commands, reconnect to the same player ID and teacher close. The existing same-origin HTTP and WebSocket responded on this computer's LAN interface. The HUD showed `38 FPS · 85 ms`, cleared latency to `-- ms · Disconnected` and reported fresh RTT after reconnection. F3 and the automatic graphics preset worked in the same session. Server, protocol, launcher, dependency lockfile and deployment files match the base. The installed native receipt-review transport was unavailable, so no native receipt was issued.

## Run the candidate locally

Open PowerShell in the candidate folder.

```powershell
Set-Location -LiteralPath 'C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-t1-integration\Age of empires'
npm.cmd run build
$env:PORT = '18080'
$env:STUDENT_SITE = ''
$env:AUTO_TUNNEL = '0'
npm.cmd start
```

Open `http://localhost:18080/teacher` to create a room. Join it at `http://localhost:18080/` from a second browser window and choose Romans. The terminal displays the teacher PIN. Configure a four-era room to explore the full progression. Stop the test server with Ctrl+C in its own terminal.

## Official installation, promotion and rollback

The official installation on port 8080 still identified itself as `bffca138132f4cb24ba4aad87ae5d10944cf19a1` before and after testing. Both desktop shortcuts resolve to `Classroom Empires.bat`, with `--lan` for the classroom shortcut. The current check found no active Cloudflare Quick Tunnel. A public Cloudflare/WSS run from another network and a match from a second physical LAN device remain pending for the approval window.

The [official version cleanup plan](../OFFICIAL_VERSION_CLEANUP_PLAN.md) retains the official worktree at `.codex/worktrees/classroom-empires-upgrade/Age of empires`. The older standalone copies were found under the canonical checkout as `.classroom-objectives-pr` (`0b1cfa8`), `.classroom-regiments-pr` (`f9887ea`), `.classroom-s4-pr` (`baf1bdf`, three untracked/modified paths reported) and `.classroom-stability-pr` (`b6b2abe`). Review them alongside the portable folder and ZIP, static browser reviews, linked feature worktrees and desktop backup during consolidation. Keep the canonical Git root and the preserved recovery refs. The inventory alone grants no removal.

Promote only in an approved window after the active class ends. Record the launcher and shortcut targets, preserve `bffca13` and its lockfile, advance the official worktree to the tagged candidate, then validate aula and public use from their respective devices. If a check fails, stop the promoted process safely, restore the known-good revision at the same official path and relaunch. Confirm the `bffca13` build stamp and working WebSocket before sharing any URL. Local recovery refs also include `backup/online-recovery-d6f9e50` and `backup/pre-upgrade`. Nothing was promoted or removed during T1.
