# Classroom Empires Online candidate

The candidate is on `codex/classroom-empires-online-only`. Functionally verified source is `55bd18b550f920d5be5f7d9d1697d474343e89a1`, based on `a73b03823c3ce9efb5cb2c5795900064baaf5623`. The official process returned HTTP 200 with the latter revision in `X-Classroom-Empires-Build` at `127.0.0.1:8080` during candidate verification. The local tag `classroom-empires-t2a-candidate` resolves to that official recovery revision.

## Verified locally

- `npm run typecheck` and `npm run build` passed. Vitest passed 688 tests in 77 files. The separate launcher suite passed seven tests.
- The candidate batch launcher reused the running build on reopening. The occupied-port regression reproduced `EADDRINUSE` and verified that the competing instance creates no simulation interval. An independent run passed all 12 server static and startup tests.
- A local TLS proxy verified the revision, exact `/assets/main-DDI9UqOm.js` bundle and game WSS ping. A remote-style teacher connection had to pass the PIN gate. Two students joined, moved troops, fought, and reconnected to their original seats after a proxy restart at the same origin. The match ended and the latency ping worked.
- The portable generator completed and packaged the shared launcher and shortcut installer. The production checkout, deployed shortcuts and Git remotes were left alone.
- Art, audio, shared protocol, room/session code and simulation sources match the official baseline. Network, fog and permissions tests passed.

## Pending public and official checks

- A public candidate test needs an authorized Cloudflare endpoint. The Quick Tunnel can serve an isolated origin at `127.0.0.1:18082`. Verify the expected build and WSS, then repeat the match and reconnection from a second device on a separate network. A local TLS pass cannot establish Cloudflare edge, DNS or classroom-network behavior.
- Permanent setup requires an approved Cloudflare account, hostname and protected local connector token file. Validate a connector restart under the same hostname while the game remains open. A changed Quick Tunnel hostname cannot read the old origin's browser storage. Restarting the game server loses its in-memory match state.
- After approval, verify the installed Windows shortcut, consolidate the desktop entries and record the served revision. Keep the prior launcher and the official recovery reference until the promoted version has passed its checks.

See [Online operations](JUGAR_ONLINE.md) for the connectivity diagnosis, named tunnel configuration, publisher readiness checks and rollback.
