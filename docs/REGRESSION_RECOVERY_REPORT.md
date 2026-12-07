# Classroom Empires Foundations regression recovery

The integrated desktop, LAN and public Cloudflare routes now serve the same Foundations build. Chrome displayed the tactical cards, selection and control groups, Command Center, and graphics settings through the local and public URLs. Gameplay, session authorization, and the teacher PIN rules stayed on the integrated code.

## What reproduced the regression

The two original desktop shortcuts still targeted the primary checkout at `C:\Users\Usuario Admin\Documents\Claude projects\Age of empires`. Its client was `/assets/main-DTQ6XsKS.js`, and its HTML had neither the settings control nor the late-join civilization selector. The existing production build in the integration worktree referenced `/assets/main-DaKVkcTN.js` and contained both controls. Running the primary checkout's built client against its corresponding legacy server code in Chrome reproduced the missing menus and older HUD. The legacy client received 30-field unit tuples. Foundations received 33-field tuples and displayed the server's tactical data.

The Git worktree list, branch tracking, status and commit graph confirmed that `e7e0a2e` contains all three feature tips and the stable map-generation fix. The diff from `e7e0a2e` to Online Recovery `d6f9e50` contains two new launcher scripts and documentation. The `client`, `server`, `shared`, Vite config, package manifest and lockfile match between those two commits. The reproduced regression came from serving the old checkout through the retained shortcuts. The URL of the previously reported browser session was unavailable, so the legacy captures are a controlled reproduction from the actual old build found on disk.

An independent failure was reproduced before the fix. The previous routing logic could honor a stale `?server=` value or session-storage host and open its WebSocket on another tunnel. Desktop-served pages now use their own origin, including with the old public hostname in the query. The earlier unmarked Pages client retains its valid `?server=` behavior.

At the start of the audit there was no Classroom Empires Node or Cloudflare process listening for a game on ports 8080 or 8081. The other Vite listeners on 5199, 5287 and 5300 did not return Classroom Empires HTML. The old Quick Tunnel link returned HTTP 530 and the Pages URL returned HTTP 404. Neither served an older client during this audit. The server revalidates HTML and gives hashed assets immutable caching. The source contained no service-worker registration, and Chrome reported no service-worker controller on the four captured routes. [GitHub Pages workflow and deployment rejection](https://github.com/RaggioIl48/ageempires/actions/runs/41969009258/job/127052714816)

## Preserved snapshots

| Reference | Verified commit |
| --- | --- |
| Foundations Release | `e7e0a2edcf5e4980188265aedc889776ce5466ff` |
| Online Recovery, newly preserved as `backup/online-recovery-d6f9e50` | `d6f9e506495b8dab6c9a5ef24af3b240bacb3c45` |
| Multiplayer | `81816d05ed28ca79c5862bf48ae3ac1970765bfe` |
| Battle Engine | `efcddfc07ddec96b455415736825688a1668b03d` |
| Performance & UX | `eea6a36ac5dae4e51570a1f498b3563a76e40f22` |
| Stable backup | `b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5` |
| Local main | `69243781d9927bc3ce938e1528356557a79c3230` |

Before changing the desktop, all three original launcher files were copied byte for byte to `C:\Users\Usuario Admin\Desktop\Classroom Empires - respaldo d6f9e50`. The primary checkout, its original batch scripts, and all source worktrees were preserved.

## Fix and release identity

The code change is `9a94b276cdeeeea242abce2d6823eb7d7415031b`, descended from both Foundations and Online Recovery. The working branch remains `integration/classroom-empires-upgrade` at `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires`.

- Both desktop shortcuts now target `C:\Users\Usuario Admin\Desktop\Classroom Empires.bat`. **Classroom Empires (online)** starts Cloudflare. **Classroom Empires (aula)** passes `--lan` and starts without an automatic tunnel.
- `scripts/desktop-online.mjs` checks Git ancestry, prints the release revision, compiles to a fresh temporary directory, and checks the exact HTML, version, bundle bytes, and WebSocket handshake before displaying the public address.
- `client/src/net.ts` binds a stamped page's WebSocket to its serving origin. `server/src/net/server.ts` adds the optional HTTP `X-Classroom-Empires-Build` header. It does not change the WebSocket message format or credentials.
- No simulation, map generation, fog, HUD, formation, unit-card, progression, session authorization, tunnel-provider or deployment code was replaced. The source diff outside the launcher and tests is limited to the client-origin rule and the HTTP header.

The Chrome captures and localhost, LAN and public checks agreed on the source revision above, client entry `/assets/main-DcEx_w5v.js`, and JavaScript SHA-256 `036598d7e577e8f2149e39f72dfd8624243726b7643067929e395d3f85cdfe34`. The console revision, HTML metadata and HTTP header agreed. The browser used `ws://127.0.0.1:8080/ws` locally and its actual Cloudflare host over WSS online. Restarting after documentation-only commits can print a newer Git revision with the same game code.

## Chrome comparison

Captured from real games in Chrome headless at 1536×900. The legacy and original cases used the same map seed and demonstration army configuration. The recovered launcher used normal map generation with the same demonstration army setup for these temporary tests. Each capture uses the actual game UI. No UI elements were drawn or added to the images.

| Exact route | Army selection, cards and tactical indicators | Town Center and graphics settings |
| --- | --- | --- |
| Foundations `e7e0a2e`, local | [Original army](regression-recovery/original-army.png) | [Original Town Center](regression-recovery/original-town.png) |
| Legacy desktop route reproduced, local | [Legacy army](regression-recovery/legacy-army.png) | [Legacy Town Center](regression-recovery/legacy-town.png) |
| Recovered launcher, localhost | [Recovered local army](regression-recovery/recovered-local-army.png) | [Recovered local Town Center](regression-recovery/recovered-local-town.png) |
| Recovered launcher, public Cloudflare address | [Recovered online army](regression-recovery/recovered-online-army.png) | [Recovered online Town Center](regression-recovery/recovered-online-town.png) |

The public capture shows selected troops, regiment cohesion badges, saved group 1 and the three formation buttons. The second public capture shows the Defense tab of Command Center with the Graphics Quality and HUD Scale settings. The old route shows basic recruitment controls with no Command Center tabs or graphics settings.

## Test results

| Check | Result |
| --- | --- |
| `npm.cmd test -- --reporter=dot --maxWorkers=2` | 576/576 tests in 65 files. The increase from 574 is the two WebSocket-origin regressions covering stamped direct use and legacy Pages behavior. |
| `node --import tsx --test scripts/desktop-online.test.mjs` | 3/3. The added case verifies that a matching bundle with a missing or mismatched server identity is rejected. |
| Typecheck and production build | Both passed. |
| Battle Laboratory | 15 classic scenarios, 12 strategy scenarios and three withdrawals matched the original recorded results, excluding wall-clock CPU times. |
| Browser, multiplayer and reconnect | Two successive real rooms on the recovered launcher, one on the local route and another through public Cloudflare. Each showed the correct UI, reconnected to the same player ID, admitted a late student, rejected an invalid session token, and reached the results screen without uncaught Chrome errors. |
| Local, LAN and public | The client bundle, server header and real game ping matched on loopback, the physical Wi-Fi IP, and the Cloudflare HTTPS/WSS path, all tested from the host. Public teacher login without a PIN was rejected. The independent web reader could not open the ephemeral URL. A separate external or LAN device was unavailable. |
| Desktop lifecycle | The online mode opened a public link, duplicate launch exited before opening another server, and both online and LAN runs stopped cleanly and released port 8080. The LAN-only launch reported the tunnel off. |
| Independent source check | Nine offline assertions passed for stamped and unmarked routing. The protected code diff and launcher syntax check passed. Native immutable review stopped before starting because the environment did not provide the required transport. |

## Start, share and recover

Double-click **Classroom Empires (online)** or **Classroom Empires.bat**. Use the teacher panel at [http://127.0.0.1:8080/teacher](http://127.0.0.1:8080/teacher). Students in the same Wi-Fi use the LAN address printed by the launcher, which was [http://172.16.2.255:8080/](http://172.16.2.255:8080/) during these tests. Outside the network, share the current URL on the **ESTUDIANTES POR INTERNET** line.

The updated **Classroom Empires (online)** shortcut was opened after the test runs and left running without demonstration settings. At handoff, it served the same revision and bundle at [https://jungle-courses-fibre-refused.trycloudflare.com](https://jungle-courses-fibre-refused.trycloudflare.com). The link changes when Cloudflare opens another tunnel.

- Press Enter or Ctrl+C in the launcher window to shut down. If port 8080 is occupied, stop the existing game from its own window before opening the corrected launcher. Check for the **Foundations** revision line before sharing a link.
- If a browser still displays an old game, open the newly printed URL rather than a bookmarked tunnel or the Pages link. In an open class window, note the current room code before disconnecting so students can rejoin the same room while the server remains up.
- If Cloudflare cannot confirm the public address, the teacher panel and LAN remain available. Retry from the existing teacher panel on the host. The Pages site still requires separate authorization to push and adjust the deployment environment. Direct tunnel play already delivers the integrated client.
- The desktop backup is for inspection or recovery. The Git branch `backup/online-recovery-d6f9e50` preserves the previous source. If rollback is specifically needed, make a separate detached worktree at that ref and use a copy of the backed-up launcher pointed at it. The stable `backup/pre-upgrade` remains available.

No branch, worktree, or backup was removed. There was no push, deployment, or change to the Pages settings.
