# Classroom Empires T2A audio integration
Branch `codex/classroom-empires-t2a-integration` from `2a46ada`. Local candidate in reviewable commits. Vitest, TypeScript, Vite and isolated Chrome.

## Specs

- S1 — “Crea una nueva rama y worktree de integración desde `2a46ada`. Conserva la instalación oficial actual intacta.” Integrate the verified deliveries at `6b926f2` and `e3199ed`.
- S2 — “Volumen maestro.” “Música.” “Ambiente.” “Efectos.” “Voces de unidades.” “Silencio por categoría.” “Transiciones entre paz, alerta y combate.” “Manejo de reconexión y pestañas inactivas.” Preserve “FPS & Latency” and the existing keyboard controls.
- S3 — “Utiliza preferentemente los bucles OGG si funcionan sin interrupciones; conserva una alternativa compatible cuando corresponda.” “Revisa los niveles de volumen, especialmente los cuernos reportados como aproximadamente 8 dB más fuertes.” “Establece prioridades y límites”. Preserve credits and provenance.
- S4 — “Prueba específicamente ataques realizados desde posiciones ocultas, proyectiles que llegan a zonas visibles, unidades fuera del campo de visión y alertas legítimas.” Respect server visibility and existing authorized alerts.
- S5 — “Integra el soporte técnico para paquetes de voces y subtítulos en inglés, pero mantén las voces romanas reales como pendientes hasta que existan grabaciones y una revisión lingüística suficiente.” Preserve Gemini’s specification.
- S6 — “Ejecuta typecheck, build y la suite completa de pruebas”. “Ejecuta una partida local con dos jugadores y comprueba el sonido durante construcción, movimiento y batalla.” “No des por probada la calidad musical únicamente con análisis numérico: entrega un visor y permite una escucha humana.”
- S7 — “Trabaja en un puerto alternativo y no interrumpas partidas activas.” “No hagas merge a `main`, push ni despliegue. No actualices accesos directos ni elimines worktrees.” Deliver captured evidence, run/listen steps, online status, risks and rollback.

## Tasks

- [x] T1 · S1 · inline · `cba95e8` and `1505b4a` preserve both imports and T1.
- [x] T2 · S3, S5 · bounded writer · `0f8ba07`, `d472be3` · credit, byte, fallback and playback checks passed.
- [x] T3 · S2, S4, S5 · bounded writer and inline seam · `942f5ec`, `37edb46`, `d8120c1` · focused rules, independent source check and match passed.
- [x] T4 · S4, S6, S7 · inline and independent verifier · local verification and evidence at `classroom-empires-t2a-candidate`. Human audition, physical LAN and public WSS remain promotion checks.

## Log

L1 · Original request received 2026-12-07.

# CLASSROOM EMPIRES — INTEGRACIÓN DE AUDIO T2A

Actúa como ingeniero principal de integración de Classroom Empires, especializado en TypeScript, Web Audio API, Canvas 2D, Git y videojuegos multijugador.

## MISIÓN

Integrar el sistema de audio desarrollado por Claude y los recursos sonoros producidos por Gemini sobre la versión candidata T1, conservando todas las mejoras gráficas, el indicador FPS/ms y la infraestructura online.

## 1. BASE Y ENTREGAS

Versión candidata T1:
- Rama: `codex/classroom-empires-t1-integration`
- Commit: `2a46ada`
- Etiqueta local: `classroom-empires-t1-candidate`

Audio de Claude:
- Rama: `feature/audio-core`
- Commit: `6b926f2`
- Documentación: `docs/audio/INTEGRATION.md`, `SOUND_PACKS.md`, `HANDOFF.md`.

Audio de Gemini:
- Rama: `audio-classroom-empires-t2a`
- Commit: `e3199ed`
- Documentación: `audio-pack/HANDOFF.md`, `manifest.json` y `LICENSES.md`.

Verifica estas referencias en Git. No presupongas que las ramas tienen el mismo HEAD o que sus manifiestos son compatibles.

Crea una nueva rama y worktree de integración desde `2a46ada`. Conserva la instalación oficial actual intacta.

## 2. INTEGRAR EL NÚCLEO DE AUDIO

Incorpora el sistema modular de Claude reutilizando el audio existente del juego.

Implementa y conecta:

- Volumen maestro.
- Música.
- Ambiente.
- Efectos.
- Voces de unidades.
- Silencio por categoría.
- Transiciones entre paz, alerta y combate.
- Manejo de reconexión y pestañas inactivas.

Añade los controles correspondientes a Settings sin eliminar la configuración FPS & Latency de Codex.

Conserva los controles y atajos existentes. Comprueba que no haya conflictos con las teclas del juego.

## 3. INCORPORAR EL PAQUETE DE GEMINI

Revisa el paquete de recursos y adapta su manifiesto al contrato de audio de Claude.

Incluye los recursos apropiados de ambiente, combate y música. No reescribas el motor de audio para hacerlo coincidir con el manifiesto experimental de Gemini si es más sencillo adaptar el manifiesto.

Utiliza preferentemente los bucles OGG si funcionan sin interrupciones; conserva una alternativa compatible cuando corresponda.

Revisa los niveles de volumen, especialmente los cuernos reportados como aproximadamente 8 dB más fuertes. Atenúalos según una comprobación auditiva, evitando saturación y picos molestos.

No actives automáticamente todos los efectos simultáneos. Establece prioridades y límites para que el audio siga siendo agradable durante grandes batallas.

Conserva las licencias, los créditos y la procedencia de los archivos.

## 4. CORREGIR LA FILTRACIÓN DE INFORMACIÓN POR AUDIO

Claude identificó un problema importante de niebla de guerra: algunos efectos permiten localizar unidades enemigas que deberían permanecer ocultas.

La integración debe impedir que el sistema de sonido revele información no autorizada por las reglas de visibilidad del servidor.

Prueba específicamente ataques realizados desde posiciones ocultas, proyectiles que llegan a zonas visibles, unidades fuera del campo de visión y alertas legítimas.

No implementes la corrección ocultando arbitrariamente todas las alertas: deben conservarse las señales que el jugador tiene derecho a recibir.

La reproducción de audio debe derivar de eventos autorizados y visibles, sin introducir cambios inseguros en WebSockets ni en la simulación autoritativa.

## 5. VOCES HISTÓRICAS

No presentes los tonos provisionales como voces históricas.

Integra el soporte técnico para paquetes de voces y subtítulos en inglés, pero mantén las voces romanas reales como pendientes hasta que existan grabaciones y una revisión lingüística suficiente.

No generes traducciones latinas improvisadas ni clones voces reales.

La especificación entregada por Gemini debe conservarse para una tarea posterior.

## 6. PRUEBAS

Ejecuta typecheck, build y la suite completa de pruebas, incluyendo los tests de audio, arte, civilizaciones, interfaz, reconexión y visibilidad.

Verifica:

- Que los recursos se carguen correctamente.
- Que los archivos fallidos vuelvan a solicitarse después de reconectar cuando corresponda.
- Que los silencios y volúmenes funcionen.
- Que las transiciones musicales sean suaves.
- Que los efectos ocultos no filtren información.
- Que no se reproduzcan múltiples voces por una sola orden masiva.
- Que no existan errores de consola.
- Que el FPS/ms y los gráficos de T1 sigan funcionando.

Ejecuta una partida local con dos jugadores y comprueba el sonido durante construcción, movimiento y batalla.

No des por probada la calidad musical únicamente con análisis numérico: entrega un visor y permite una escucha humana.

## 7. INFRAESTRUCTURA PROTEGIDA

No modifiques:

- `Classroom Empires.bat`.
- Cloudflare Quick Tunnel.
- Puerto 8080 de la instalación oficial.
- PIN del profesor.
- Tokens, autorizaciones o reconexión.
- Accesos directos.
- Scripts de publicación.

Trabaja en un puerto alternativo y no interrumpas partidas activas.

## 8. HERRAMIENTAS

Utiliza Git/GitHub, PowerShell, Node.js, Vitest, Chrome/Playwright, herramientas de audio y Engram MCP según disponibilidad.

Consulta Engram como memoria auxiliar y registra decisiones importantes en documentación versionada. No incluyas secretos.

## 9. ENTREGABLES

Entrega una nueva versión candidata con:

1. Rama y commit final.
2. Sistema sonoro integrado.
3. Música, ambientes y efectos conectados al juego.
4. Controles de sonido en Settings.
5. Créditos y manifiesto válido.
6. Corrección verificada de niebla de guerra.
7. Pruebas automatizadas y manuales.
8. Capturas y procedimiento para escuchar la versión.
9. Estado de LAN, reconexión y online.
10. Riesgos, pendientes y rollback.

No hagas merge a `main`, push ni despliegue. No actualices accesos directos ni elimines worktrees.

La versión será promovida a oficial únicamente después de comprobar la jugabilidad, escuchar el audio y validar el online.

L2 · 2026-12-08 · “continua con la tarea”

L3 · Two imports were merged with no conflict. Gemini’s parent e9eed81 is already an ancestor of T1, so the merge introduces only the original audio-pack commit. All source history is retained. The work is split into local commits, with no PR or delivery action.

L4 · The catalog publishes 15 original files. The engine defers alternate encodings until a primary failure, and a regression test pinned an unwanted alternate fetch after disposal. The independent verifier found a catalog-in-flight retry gap, observed RED and fixed in d8120c1. Browser rehearsal observed a failed effect retried on welcome.

L5 · Fog regression used current synchronized positions and a conservative proof. Native review stopped at immutable_review_transport_unsupported with no transaction. Independent review confirmed 65 protected files matched T1 and confirmed the source hashes and centered alert policy.

L6 · Typecheck, build, 677 Vitest tests and 3 launcher tests passed. Final Chrome proof at d8120c1 verified the two-player path, categorized gains, single group subtitle, OGG loops, alert/combat fades, LAN, reconnect, ROMAN T1 art and zero console errors. The approved scope is the local candidate. Human audition, a second physical LAN device and public Cloudflare/WSS remain pending for promotion.
