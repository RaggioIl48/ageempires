# Classroom Empires Online operations

## Teacher and student entry

Open **Classroom Empires** or run `npm run online`. The candidate builds from its Git revision, starts HTTP and game WebSockets on `127.0.0.1:8080`, checks the local build, then starts the owned Cloudflare connector. The teacher panel opens at `http://127.0.0.1:8080/teacher`. Share the room invitation only when the panel reports **Online ready**. The public browser uses the same HTTPS origin for assets and WSS. The game works with its room code and session authentication.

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
| Another process occupies 8080 | Confirm which executable owns the loopback listener. An already running matching release opens its teacher panel. An unrelated or stale release needs an operator decision after the current class ends. |
| Connector never starts | Check the installed `cloudflared --version` and the launcher's status. For a named route, check the dashboard shows a healthy connector and the approved hostname routes to the actual loopback port. |
| Public link stays in preparation | Check DNS propagation, TLS, the expected build and HTTPS routing through Cloudflare. The verification requires the matching build stamp, exact JavaScript bundle bytes and a successful game ping over WSS. Connector output alone does not establish readiness. |
| Public link worked and disappeared | The launcher withdraws the public invitation when readiness is lost, rechecks it and may replace the owned connector with bounded backoff. If recovery exhausts its budget, follow the message in the teacher panel. Keep the game process open when a class is active. |
| Classroom network blocks the connector | Ask the network operator to inspect outgoing Cloudflare Tunnel traffic on port 7844 and the connector's DNS and TLS errors. The game origin remains loopback-only. |
| A student goes offline | The player panel distinguishes browser offline from losing the WebSocket while the browser remains online. A socket close by itself cannot identify whether the origin, connector or transit failed. A closed room is reported by the game. |

The previous implementation could announce a Quick Tunnel URL before the launcher had validated the served revision and WebSocket. Its earlier availability probe accepted HTTP statuses below 500, even when those statuses did not establish that the game was reachable. The project previously recorded DNS negative caching at initial startup and Quick Tunnel rate limits during bursts of image requests. Those historical observations do not establish the cause of a current connection problem. Locally, `cloudflared 2026.9.3` was installed and no Cloudflare Windows service or active connector was detected during the initial inspection. Account, domain, DNS, firewall and antivirus effects were not established by a live public test. [Cloudflare troubleshooting](https://developers.cloudflare.com/tunnel/troubleshooting/) · [Connectivity prechecks](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/troubleshoot-tunnels/connectivity-prechecks/)

## Approval and rollback

The current official installation and desktop shortcuts stay as they are until the candidate passes the approved public verification and the user approves migration. During that window, wait for active rooms to finish, preserve the official release reference and desktop files and measure the official build before and after switching. Install the single candidate shortcut and archive the previous desktop entries once the promoted launcher works. Roll back by stopping that launcher after class and reopening the previous verified release at the same official path. Check the HTTP revision stamp, teacher panel and game connection after restoring it.
