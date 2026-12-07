# Classroom Empires online recovery

Double-click [Classroom Empires.bat](<C:/Users/Usuario Admin/Desktop/Classroom Empires.bat>) on Windows. The launcher uses the integrated worktree, starts the original Cloudflare Quick Tunnel, and displays the student address after loading the current JavaScript bundle and receiving a game WebSocket response over HTTPS. Keep the launcher window open while students play. Press Enter or Ctrl+C there to stop the game server and its tunnel.

## Addresses

| Audience | Address |
| --- | --- |
| Teacher on this computer | [http://127.0.0.1:8080/teacher](http://127.0.0.1:8080/teacher) |
| Student on this computer | [http://127.0.0.1:8080/](http://127.0.0.1:8080/) |
| Students on the same Wi-Fi during testing | [http://172.16.2.255:8080/](http://172.16.2.255:8080/) |
| Students on the internet | Copy **ESTUDIANTES POR INTERNET** from the launcher window. The hostname changes each time the Quick Tunnel opens. |

The final handoff launch was left running after verification. Its public link at handoff was [https://tender-farms-sciences-depth.trycloudflare.com](https://tender-farms-sciences-depth.trycloudflare.com). It will expire when that launcher closes or Cloudflare replaces the hostname.

## What the original desktop shortcuts did

The two existing shortcuts, **Classroom Empires (aula)** and **Classroom Empires (online)**, point to `Jugar en el aula.bat` and `Jugar online.bat` in the primary checkout. The first calls `scripts/classroom.mjs`. The second calls `scripts/online.mjs`, which adds `--online` before running the same classroom script. The original launcher tries ports starting at 8080, checks for duplicates, opens the teacher page, and starts the existing server with `AUTO_TUNNEL=1` in online mode. The shortcuts and their target files were preserved.

The existing server uses `cloudflared tunnel --no-autoupdate --url http://localhost:<port>`, with a random `trycloudflare.com` hostname and no account token for a Quick Tunnel. The public link uses HTTPS/WSS on TCP 443 for `/` and `/ws`. Cloudflared makes an outbound connection to Cloudflare over port 7844, using QUIC (UDP) or HTTP/2 (TCP). The launcher uses the installed `cloudflared` 2026.9.3 through the existing tunnel code. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [Cloudflare port requirements](https://developers.cloudflare.com/tunnel/configuration/#firewall-rules)

Previously, online mode advertised a GitHub Pages address with `?server=<tunnel hostname>`. Pages served the game and assets while Cloudflare carried the match WebSocket. The new desktop launcher advertises the direct Quick Tunnel URL. That origin serves both the student client and the same-origin game WebSocket. Vite builds a fresh private temporary directory at each launch and the game server serves only that directory. The launcher removes it on a normal stop, so a previous HTML page or a different checkout's JavaScript cannot satisfy startup verification.

## Confirmed cause of HTTP 404

The GitHub repository is public. The published project URL returned GitHub Pages' *Site not found*. The public Actions history shows one Pages run, on `soldados-3d-0ad` at `e9eed81`. The build and artifact upload succeeded. The deployment job failed before its first step. Its annotation states that the `github-pages` environment protection rules do not allow `soldados-3d-0ad` to deploy. The deployment record has no environment URL and ends in failure. [Pages workflow run](https://github.com/RaggioIl48/ageempires/actions/runs/41969009258), [Rejected deploy job](https://github.com/RaggioIl48/ageempires/actions/runs/41969009258/job/127052714816)

Restoring CDN delivery would require separate authorization to push the tested integration branch, then a repository administrator allowing that branch in **Settings → Environments → github-pages → Deployment branches and tags**. An authorized maintainer would run the existing **Pages** workflow on that exact revision and verify the project URL and its asset prefix before using the Pages link with the candidate server. That would leave `main` untouched. The direct tunnel provides online play without waiting for a Pages deployment.

## What was verified

| Check | Observed result |
| --- | --- |
| Actual desktop batch entry point | Invoked the physical desktop file. It started the integrated server, ran the existing browser opener for the teacher URL and served the teacher page with HTTP 200. Native browser-tab observation was unavailable in this chat. |
| Local HTTP and WebSocket | Student HTML and compiled JavaScript loaded on loopback. The game WebSocket answered a ping and the local teacher signed in without a PIN as before. |
| LAN IP, reached from the host | Loaded HTML and exactly the same JavaScript at `172.16.2.255:8080`. Its WebSocket completed a full match flow. A separate LAN device was unavailable. |
| Cloudflare HTTPS and WSS, reached from the host | The public page and bundle matched the local build. The public socket completed a second match on the same server. A public attempt at teacher login without a PIN was rejected. |
| Room creation, joining and synchronization | Both matches started with a local player and a player on the tested route. The initial delta had the expected 33-field unit tuples. A Viking student joined late and received a full snapshot under fog of war. |
| Sessions and reconnection | An invalid room token was rejected. Connecting with the legitimate token restored the same player ID and closed the replaced connection. Teacher pause and resume worked on both paths. |
| Stop and relaunch | Both test runs shut down cleanly via the launcher's Enter path and released port 8080. A concurrently invoked desktop file exited before starting a duplicate server. The second run acquired a different public hostname. |
| Independent external network | Two external web retrieval attempts could not reach the ephemeral URLs through the available reader. This environment had no separate external or LAN test device. The successful public test traversed Cloudflare from the game host. |
| Regression checks | Launcher checks 2/2. Game suite with `--maxWorkers=2` 574/574 across 64 files. Typecheck and production build passed. Independent verification confirmed the protected diff and passed syntax checks on both new scripts from a Git archive. Native immutable review was unavailable here. |

The first two public hosts were `custody-sand-aggregate-inch.trycloudflare.com` and `governing-cas-host-domains.trycloudflare.com`. They were retired when the test runs stopped. If the launcher is stopped during Cloudflare's initial health check, the existing short confirmation wait can keep the console visible briefly after the server and tunnel have closed.

The Pages artifact remains unavailable for a live browser test. The integration phase already verified a local production build of its source against the RC server, including the legacy join, full state, teacher pause and reconnect. The recovery added a separate real HTTPS/WSS test of the integrated client and server through Cloudflare. The student bundle matched the local build byte for byte. The server's teacher PIN check, forwarded-header check, session authorization, message codec and game mechanics remain unchanged.

## Recovery

- **Port 8080 is already in use.** Return to the existing launcher window. If another application owns the port, close it before starting Classroom Empires. The launcher avoids a second server and uses a fixed port so the teacher and LAN addresses stay predictable.
- **The teacher page works but the public URL is missing.** Keep the local session open and retry **Turn on online play** from the teacher panel. Check that `cloudflared` is installed and the network allows outbound access to Cloudflare. Share the newly verified URL from the launcher window.
- **A student uses an old link or receives a Cloudflare error.** Have them open the current address instead of an old Pages URL, past quick link, or saved game code. If the game server itself restarted, create a new room and share its new code.
- **LAN works on the host but a student device cannot connect.** Use the currently printed LAN address from a device on the same Wi-Fi or cable network. Check Windows Firewall access for Node.js on the intended LAN profile and whether the Wi-Fi isolates clients. The recovery did not alter firewall or router settings.
- **The integrated folder or dependencies are missing.** Restore the same integration worktree and install the locked Node dependencies there before running the desktop file again. The file shows an error rather than falling through to the original checkout.

The work did not publish to Pages, change its settings, modify `main`, or remove the backup, original desktop shortcuts, branches or worktrees.
