# Classroom Empires T1

Match FPS and latency indicator and official version cleanup plan. Branch `codex/classroom-empires-t1` from `bffca13`. Local commits only · single PR if later approved · Vitest, TypeScript, Vite and Chrome CDP.

## Specs

- S1 — “Crea una rama y worktree independientes desde la base correcta.” Verify worktrees, reference ancestry, launcher target and live revision before implementation.
- S2 — “Debe mostrar los FPS del cliente y la latencia en milisegundos respecto al servidor de la partida.” “Utiliza un promedio estable de FPS y actualiza los indicadores sin afectar perceptiblemente al juego.” Verify a stable sample and real RTT in Chrome.
- S3 — “El indicador debe poder mostrarse u ocultarse mediante una opción o atajo que no entre en conflicto con los controles existentes.” “Todo el texto visible para jugadores debe estar en inglés.”
- S4 — “Para medir la latencia, reutiliza el mecanismo de RTT/heartbeat si ya existe.” “Cuando se pierda la conexión, el indicador debe reflejar ese estado.” Display `-- ms` without a fresh response. Verify reconnection and teacher authorization.
- S5 — “Produce `docs/OFFICIAL_VERSION_CLEANUP_PLAN.md` con un inventario, rutas comprobadas, dependencias, plan de promoción y procedimiento seguro para eliminar instalaciones antiguas.”
- S6 — “Capturas del indicador en funcionamiento.” “Rama, worktree, commit, archivos modificados y handoff de integración.” “No hagas merge a `main`, push, despliegue ni limpieza de carpetas. No cambies los accesos directos todavía.”

## Tasks

- [x] T1 · S1–S4, S6 · inline · Client-only HUD, tests and Chrome evidence · `e40769c`.
- [x] T2 · S5–S6 · inline · Installation inventory, promotion and rollback · documentation work unit that contains this log.

## Log

L1 · Original request

# CLASSROOM EMPIRES — T1 / CODEX

## Indicador FPS, latencia online y control de versiones

Actúa como ingeniero de TypeScript, Canvas 2D, WebSockets y Git. Trabaja sobre Classroom Empires, tomando como referencias `integration/classroom-empires-upgrade`, Foundations Release `e7e0a2e` y el arreglo del iniciador `9a94b27`. Antes de modificar código, identifica el repositorio canónico, su remoto, HEAD, los worktrees y el commit realmente ejecutado. Lee `CLASSROOM_EMPIRES_GUIA_MAESTRA.md` y `docs/REGRESSION_RECOVERY_REPORT.md` si están disponibles. Crea una rama y worktree independientes desde la base correcta. No utilices una copia antigua solo porque esté en una ruta conocida.



**MISIÓN PRINCIPAL:** Implementar dentro del juego un indicador discreto de rendimiento y conexión, similar al utilizado en League of Legends, situado preferentemente en la esquina superior derecha. Debe mostrar los FPS del cliente y la latencia en milisegundos respecto al servidor de la partida. Utiliza un promedio estable de FPS y actualiza los indicadores sin afectar perceptiblemente al juego. El indicador debe poder mostrarse u ocultarse mediante una opción o atajo que no entre en conflicto con los controles existentes. Todo el texto visible para jugadores debe estar en inglés.



Para medir la latencia, reutiliza el mecanismo de RTT/heartbeat si ya existe. Si no existe, evalúa una extensión mínima de telemetría mediante mensajes de aplicación, estrictamente compatible con clientes y servidores anteriores y con pruebas específicas de reconexión y autorización. No alteres el transporte, los puertos, Cloudflare ni la lógica de las partidas. Si no puedes implementar una medición real de manera segura, muestra `-- ms` y documenta el bloqueo; nunca presentes una estimación ficticia como ping real. Cuando se pierda la conexión, el indicador debe reflejar ese estado.



**MISIÓN SECUNDARIA:** Preparar el paso hacia una única versión oficial. Identifica las copias existentes del proyecto, accesos directos, ramas y worktrees; determina cuál ejecuta realmente el juego nuevo y cuáles parecen obsoletos. Produce `docs/OFFICIAL_VERSION_CLEANUP_PLAN.md` con un inventario, rutas comprobadas, dependencias, plan de promoción y procedimiento seguro para eliminar instalaciones antiguas. No borres, muevas ni renombres ninguna carpeta en esta tarea.



**PROTECCIÓN OBLIGATORIA:** Mantén intactos `Classroom Empires.bat`, los accesos directos, Cloudflare Quick Tunnel, puerto 8080, PIN del profesor, autorizaciones, LAN y publicación. El online es prioritario. No realices una auditoría extensa de rendimiento ni migres a PixiJS o Rust.



**Herramientas y plugins:** Git/GitHub, terminal PowerShell, Node.js, Vitest, Engram MCP y Chrome DevTools/Playwright, según disponibilidad. Identifica qué herramientas existen antes de usarlas. Consulta Engram al comenzar y registra conclusiones al terminar, sin almacenar secretos.



**ENTREGABLES:**

- Indicador FPS y ms funcionando dentro de una partida.
- Capturas del indicador en funcionamiento.
- Pruebas de su comportamiento y del online.
- Inventario de instalaciones y plan de limpieza seguro.
- Rama, worktree, commit, archivos modificados y handoff de integración.

No hagas merge a `main`, push, despliegue ni limpieza de carpetas. No cambies los accesos directos todavía.

L2 · The integration branch contains `e7e0a2e` and `9a94b27`. The desktop shortcuts and batch target that worktree. Live port 8080 returned matching revision header and HTML meta for `bffca138132f4cb24ba4aad87ae5d10944cf19a1`. The T1 branch is clean at that base. Baseline focused tests passed 19/19. Reuse the existing application-level ping/pong and FPS meter. Put visibility in game settings and preserve F3. Test Chrome against a separate local server. Approximate authored change forecast is 300 lines, plus screenshot binaries.

L3 · Six indicator tests reproduced the missing behavior and the initial FPS sample overcount. They passed after the client changes. Final verification passed 582 Vitest tests in 66 files, three launcher tests, TypeScript and the production build. An independent scratch run passed 37 focused tests and confirmed later FPS samples, a sustained Auto Quality transition, legacy preference fields and fresh RTT smoothing against the baseline.

L4 · Chrome headless joined a real two-player match using loopback HTTPS/WSS and existing ping/pong messages. It captured `56 FPS · 78 ms`, the disconnected state, and the disabled setting. It confirmed one player ID after reconnect, a fresh RTT only after a new reply, PIN enforcement through the forwarded route, F3 behavior and no overlap with Sacred Hill. There were zero uncaught Chrome exceptions. The public tunnel and second-device LAN checks remain promotion gates.

L5 · The plan records the canonical Git root, the live integration path and bundle hash, other worktrees and clones, the portable package and desktop artifacts, plus promotion and rollback. The desktop batch and both shortcuts matched their initial SHA-256 values. Protected sources matched `bffca13`.

L6 · Risk item 3 applies because the FPS sample also feeds Auto graphics and existing diagnostics. Independent verification passed. Gentle AI preflight returned `immutable_review_transport_unsupported`, with mutation outcome `not_started` and no review receipt. The review mode stayed enabled. T1 and the cleanup plan are local work units for a later integration handoff.
