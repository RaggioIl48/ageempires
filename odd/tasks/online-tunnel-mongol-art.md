Objective: restore and harden the Cloudflare startup of the official launcher, then overhaul the Mongol architecture.
Branch: `work/online-tunnel-mongol-art` from official `f319134`. Delivery: two independent commits (online fix, art), merged to `integration/classroom-empires-upgrade` only under the release contract. Runners: `npm test`, `npm run test:launcher`, `npm run typecheck`, `npm run build`, `npm run release:check`.

## Specs

- S1. "recuperar definitivamente el funcionamiento del túnel online" — "Determina exactamente por qué las últimas actualizaciones impidieron abrir el túnel."
- S2. Launcher sequence: "1. Comprobar que la versión correcta está compilada. 2. Iniciar o reutilizar exclusivamente el servidor oficial. 3. Comprobar que responde localmente. 4. Iniciar o reutilizar un único proceso Cloudflare. 5. Obtener la dirección pública. 6. Verificar HTTPS. 7. Verificar WSS mediante una conexión real. 8. Publicar la invitación únicamente después de superar ambas comprobaciones."
- S3. "Si falla cualquier paso, mostrar un mensaje claro indicando la causa y qué acción se puede intentar." "Evita crear túneles duplicados, procesos huérfanos, servidores paralelos y enlaces que todavía no funcionan." "La recuperación debe distinguir entre un servidor que sigue vivo, un túnel desconectado y un túnel que ha cambiado de dirección."
- S4. Automated tests for: "Cloudflare no instalado o no encontrado. Puerto ocupado. Servidor que tarda en arrancar. Túnel que tarda en proporcionar URL. HTTPS disponible pero WSS fallido. Caída del conector. Reinicio del conector. Dirección pública nueva. Cierre normal del juego. Cierre inesperado del iniciador. Reapertura del juego sin procesos duplicados." Plus regression checks so art/simulation/UI changes cannot break online startup.
- S5. Do not change the multiplayer protocol, server authority, PIN or reconnection. Cloudflare is the only connection flow shown. Do not promise browser sessions survive a new Quick Tunnel address.
- S6. Mongol architecture overhaul: "una identidad arquitectónica reconocible" (gers, wooden lattice, felt, ropes, ornate doors, carts, organized camps), no generic fantasy, European castles or indiscriminate Chinese buildings; readable at 1×, same isometric contracts, team colours, age differences; editable sources, manifests, licences, reproducible scripts; before/after comparison; validated before registration.
- S7. Validation: tunnel tests, full suite, typecheck, production build, sprite/atlas validation, performance, real match with teacher and two students, visual check.
- S8. Separate commits `fix(online): restore and harden Cloudflare tunnel startup` and `feat(art): overhaul Mongol civilization architecture`; no force-push, `main` untouched; publication and 8080 replacement only under the contract and current authorization.

## Tasks

- [x] T1 · S1–S5 · inline · launcher reuse/stale/orphan/announcements + tests · 20/20 launcher tests, 825/825 Vitest, typecheck, build; live runs on loopback 18091 (see L4)
- [x] T2 · S6 · inline · Mongol buildings (Blender pipeline), comparison, registration · 13 buildings × 2 tiers (camp era 1, imperial eras 2-4), 6 art tests, before/after sheets (see L5)
- [x] T3 · S7 · inline · full validation and real match · 831/831 Vitest, 20/20 launcher, typecheck, build, check:sheets 0 errors; teacher + 2 students through a public Quick Tunnel on 18095 (see L5)
- [ ] T4 · S8 · inline · commits and report

## Log

### L1 · Original request (2026-12-10)

"CLASSROOM EMPIRES — ONLINE RELIABILITY + MONGOLIAN VISUAL OVERHAUL" (full text pasted by the user in the Claude Code session of 2026-12-10; specs above quote it verbatim).

### L2 · Verified state (2026-12-10)

- Official worktree `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires` on `integration/classroom-empires-upgrade` = `f319134`, clean except `.atl/`. `origin` branch = `7e18b69` (18 commits behind).
- 8080: PID 48124 `node --import tsx scripts/desktop-online.mjs --no-auto-tunnel`, started 2026-12-09 08:50 by an agent through the desktop `.bat`; its console has no window (`MainWindowHandle 0`). Serves `f319134`.
- Its connector PID 14500 started 2026-12-10 10:16 from the teacher panel; HTTPS and WSS through it passed.
- A fresh launch of `f319134` on port 18090 printed a verified link after 18 s: the startup path itself works.
- Killing that launcher left `cloudflared` (PID 37732) running against 18090: an orphan.

### L3 · Root cause

`f319134` added `--no-auto-tunnel`, and the official server was promoted with it from a hidden agent console, so the public link stayed off. Reopening `Classroom Empires.bat` takes the port-busy branch, which only verifies the local build, opens the teacher panel and exits: it never asks the running server to start or recover its tunnel, and it hard-fails when the running build is older than the installed one (every update), with no way to close the hidden server. Code reading also shows the verified mode probes the public link through the system DNS, losing the public-DNS bypass that `linkAlive` added after the 2026-10-20 negative-cache failure.

### L4 · Online fix evidence (2026-12-10, loopback 18091, never 8080)

- Server A started with `--no-auto-tunnel` (the 8080 state). Reopening (B) logged in as the local teacher, started A's single connector and printed a verified link after 21 s. Reopening again (C) reused the same link and connector PID; no second server or connector.
- A connector left with a dead parent was closed by the next start ("Closed 1 Cloudflare connector(s)…"); the 8080 connector (PID 14500) was untouched.
- Killing the live connector: "reconnecting: The connector closed unexpectedly", then "NEW STUDENT LINK" naming the dead old link, after 22 s.
- Enter closed the game and its connector; no `cloudflared` remained for 18091. A foreign program on the port is refused with a clear message.
- `cloudflared` dies when it next writes to a broken pipe, so an orphan of a killed launcher can survive while the tunnel is quiet (observed: PID 37732).

### L5 · Mongol art and real match (2026-12-10, port 18095, never 8080)

- Blender 5.2.2 headless renders 26 sprites from `tools/art/mongol-architecture/build.py`; `pack.mjs` crops and writes the manifest, `install.mjs` merges only `mongols…` keys, `compare.mjs` writes the before/after sheets. `tools/art/build.mjs` and `forts.mjs` reinstall it so regenerating other art cannot drop it.
- Era mapping changed to camp = era 1, imperial = eras 2-4, because the default game ends in the Medieval Age.
- Launcher on 18095 printed a verified public link (first connector: "reconnecting: The connector closed unexpectedly", then recovered by itself). Teacher created a 2-player game; Alumno1 and Alumno2 joined through the public link, both Mongols (blue and red). The Tribal camp, barracks and the Medieval ordu after advancing were checked at the default zoom; anchors match the selection diamond; 56-60 FPS. Captures in `art-pilots/mongol-architecture/comparisons/ingame-*.jpg`.
- Enter closed the server; port 18095 free; only the official connector (PID 14500) remained.
- Not checked: other biomes beyond the default grassland, `release:check`, the public promote step, the 8080 replacement. Mongol walls and gates are still the older Han set.
