# Classroom Empires Online operations

## Teacher and student entry

Open **Classroom Empires** or run `npm run online`. The candidate builds from its Git revision, starts HTTP and game WebSockets on `127.0.0.1:8080`, checks the local build, then starts the owned Cloudflare connector. The teacher panel opens at `http://127.0.0.1:8080/teacher`. Share the room invitation only when the panel reports **Online ready**. The public browser uses the same HTTPS origin for assets and WSS. The game works with its room code and session authentication.

### Startup sequence and recovery

Every start follows the same order, and the console says which step failed and what to try:

1. Close Cloudflare connectors that a previous launcher left running for this port after it was killed (its `node.exe` no longer exists). Connectors owned by a live game are never touched.
2. If the port is free: build this revision, stamp it, start the game server on loopback and check the page, the exact bundle and a WebSocket ping locally.
3. If the port is taken:
   - **This same build is running** — no second server or connector starts. The launcher logs in to it as the local teacher and asks it to keep its single connector on. A tunnel that was off or that stopped with an error is started once. The console prints the verified link and opens the teacher panel.
   - **An older build is running** (typically after an update) — the console names both builds and the process. Type `RESTART` to close the old build (games on it end) and start the installed one; press Enter alone to keep it.
   - **Another program holds the port** — nothing is reused or closed; the message says to close that program or choose another `CE_ORIGIN_PORT`.
4. Start one connector, read its address, and publish the invitation only after HTTPS (build stamp and exact bundle bytes) and a real WSS game ping pass through Cloudflare. Probes resolve the new name through public DNS, so the classroom resolver never caches "does not exist" for it.

While the game runs, the console distinguishes three situations: **reconnecting** (the connector or route is being checked again; the link is withdrawn meanwhile), **public link verified again (same link)** (students reconnect with their session), and **NEW STUDENT LINK** (Cloudflare opened a new Quick Tunnel; the old address no longer works and students must open the new link and join again, because browser sessions do not carry over to a new address).

Closing the launcher window or pressing Enter stops the game server and its connector. A launcher killed from Task Manager cannot clean up; the next start closes the connector it left behind.

The desktop shortcut installer in the candidate creates one icon. Use it on the official checkout only after approval. Keep the existing batch file, shortcuts, worktrees and the recovery revision through the first successful class.

## Named Cloudflare Tunnel

A remotely managed named tunnel needs an authorized Cloudflare account, a delegated domain and a connector token. The candidate accepts this configuration together:

| Setting | Value |
| --- | --- |
| `CE_TUNNEL_ORIGIN` | The approved public HTTPS origin, such as `https://classroom.example.org` |
| `CE_TUNNEL_TOKEN_FILE` | Absolute path to a protected connector token file outside the game checkout |
| `CE_ORIGIN_PORT` | Optional alternate loopback port for isolated tests. The official installation uses 8080. |

1. In the authorized Cloudflare dashboard, create a remotely managed tunnel named for this installation. Select a public hostname on the approved domain and point its HTTP service to `http://127.0.0.1:8080`. HTTPS terminates at Cloudflare.
2. Place that connector's token in the protected local file with access for the launcher user only. Set the two environment values for the launcher. The child reads the token file directly using `--token-file`. Use the launcher as the connector owner.
3. With no active class, start the candidate and confirm that the teacher panel displays the hostname only when the browser build and the WSS game ping pass. Confirm access and reconnection from an independent network before making the candidate official.

A Windows service can run a named connector when policy calls for separate service management. The candidate owns its connector process and can leave the game server running while replacing that process. For this installation leave service installation pending. Running a separate service and the launcher-managed connector together would give two owners. [Cloudflare setup](https://developers.cloudflare.com/tunnel/get-started/) · [Published routes](https://developers.cloudflare.com/cloudflare-one/networks/routes/add-routes/) · [Connector run parameters](https://developers.cloudflare.com/tunnel/reference/run-parameters/)

Without named configuration, the candidate starts an anonymous Quick Tunnel. Use it for temporary verification and fallback. A replaced Quick Tunnel can receive a new hostname. Students can reconnect with their original browser session on the same hostname while the game server remains alive. If the hostname changes, browser storage belongs to the old origin and the new invitation alone cannot transfer the old session. A full game server restart loses live matches because matches are stored in memory. [Quick Tunnel limits](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)

## Failure diagnosis

| Symptom | Check |
| --- | --- |
| Another process occupies 8080 | The launcher reports it: the same build is reused (and its public link restarted if needed), an older build can be replaced by typing `RESTART`, and an unrelated program is left alone with a message. |
| Reopening shows no public link | The running game had its link off (for example it was started with `--no-auto-tunnel`) or had stopped after the restart limit. Reopening **Classroom Empires** now asks the running game to start it and waits for the verified link. |
| Connector never starts | Check the installed `cloudflared --version` and the launcher's status. For a named route, check the dashboard shows a healthy connector and the approved hostname routes to the actual loopback port. |
| Public link stays in preparation | Check DNS propagation, TLS, the expected build and HTTPS routing through Cloudflare. The verification requires the matching build stamp, exact JavaScript bundle bytes and a successful game ping over WSS. Connector output alone does not establish readiness. |
| Public link worked and disappeared | The launcher withdraws the public invitation when readiness is lost, rechecks it and may replace the owned connector with bounded backoff. If recovery exhausts its budget, follow the message in the teacher panel. Keep the game process open when a class is active. |
| Classroom network blocks the connector | Ask the network operator to inspect outgoing Cloudflare Tunnel traffic on port 7844 and the connector's DNS and TLS errors. The game origin remains loopback-only. |
| A student goes offline | The player panel distinguishes browser offline from losing the WebSocket while the browser remains online. A socket close by itself cannot identify whether the origin, connector or transit failed. A closed room is reported by the game. |

The previous implementation could announce a Quick Tunnel URL before the launcher had validated the served revision and WebSocket. Its earlier availability probe accepted HTTP statuses below 500, even when those statuses did not establish that the game was reachable. The project previously recorded DNS negative caching at initial startup and Quick Tunnel rate limits during bursts of image requests. Those historical observations do not establish the cause of a current connection problem. Locally, `cloudflared 2026.9.3` was installed and no Cloudflare Windows service or active connector was detected during the initial inspection. Account, domain, DNS, firewall and antivirus effects were not established by a live public test. [Cloudflare troubleshooting](https://developers.cloudflare.com/tunnel/troubleshooting/) · [Connectivity prechecks](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/troubleshoot-tunnels/connectivity-prechecks/)

## Approval and rollback

The current official installation and desktop shortcuts stay as they are until the candidate passes the approved public verification and the user approves migration. During that window, wait for active rooms to finish, preserve the official release reference and desktop files and measure the official build before and after switching. Install the single candidate shortcut and archive the previous desktop entries once the promoted launcher works. Roll back by stopping that launcher after class and reopening the previous verified release at the same official path. Check the HTTP revision stamp, teacher panel and game connection after restoring it.
