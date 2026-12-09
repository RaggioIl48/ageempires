# Classroom Empires T4 integration
Branch `codex/classroom-empires-t4-integration` | base `7e18b6903d77e1fb3bb4d6bdb565f6390b8ba3d7`
Local integration with original delivery histories, no PR requested | npm scripts, Vitest, isolated browser matches

## Specs

- S1. “Integra sus materiales, vegetación, caminos, agua y elevaciones, conectando los recursos aprobados al renderizador real del juego.”
- S2. “Comprueba los tres biomas —montaña, bosque templado y estepa— durante partidas, a escala normal. No basta con copiar los atlas o visualizar una demo independiente.” “Preserva la compatibilidad con las alturas, navegación y generación procedural existentes. Mide el rendimiento en calidad alta y baja.”
- S3. “Incorpora el laboratorio táctico, sus escenarios, pruebas, herramientas y documentación.” “**No actives todavía el motor táctico en las partidas oficiales.** El servidor autoritativo, las reglas de combate y el protocolo de red deben permanecer intactos. Conserva las pruebas que verifican el aislamiento.”
- S4. “Integra los cambios de `AGENTS.md` y `docs/ONLINE_RELEASE_CONTRACT.md`.” “Verifica que toda entrega futura aprobada tenga un procedimiento seguro de sincronización con `origin`, sin force-push, y que se comprueben por separado el SHA remoto y la versión realmente servida en `8080`.”
- S5. “Conserva las mejoras online, los nuevos vikingos y mongoles, los romanos, el sonido y los indicadores FPS/latencia.” “Ejecuta typecheck, build, suite completa, pruebas del iniciador y `npm run release:check`.”
- S6. “Verifica profesor, dos estudiantes, reconexión, niebla de guerra, combate, audio y nuevas escenas de terreno.” “Entrega capturas antes/después, métricas de rendimiento y una explicación de qué mejoras están efectivamente activas y cuáles siguen experimentales.”
- S7. “Si todo pasa, prepara la promoción segura a `integration/classroom-empires-upgrade`, con referencia de recuperación. No interrumpas una partida activa.” “No hagas push ni despliegue remoto sin autorización vigente y comprobaciones previas. No modifiques `main`.”

## Tasks

- [x] T1 · S4 · Inline · `dfbda14` merges the exact synchronization delivery. Both contract files match `748d6ef9` byte for byte.
- [x] T2 · S3 · Inline · `ec50a10` merges the verified laboratory tip. Focused tests include the production import isolation check. Authoritative simulation, lobby and protocol match the base.
- [ ] T3 · S1–S2 · Inline with read-only renderer mapping · `bac5859` merges approved art. Renderer regression passed after wiring, with match captures and evidence pending.
- [ ] T4 · S2, S5–S6 · Inline with runtime evidence · Run checks and capture comparable matches.
- [ ] T5 · S7 · Inline · Prepare candidate and recovery reference, respecting promotion and publication conditions.

## Log

### L1 · Original request

# CLASSROOM EMPIRES — INICIAR INTEGRACIÓN T4

Inicia la integración T4 utilizando como base la última revisión oficial verificada de `integration/classroom-empires-upgrade`, conocida como `7e18b69`.



Debes incorporar tres entregas:



**1. World Environment 2.0 — Gemini Neon**

- Rama: `art/world-environment-v2`.
- Commit: `ca41864`.

Integra sus materiales, vegetación, caminos, agua y elevaciones, conectando los recursos aprobados al renderizador real del juego.



Comprueba los tres biomas —montaña, bosque templado y estepa— durante partidas, a escala normal. No basta con copiar los atlas o visualizar una demo independiente.



Preserva la compatibilidad con las alturas, navegación y generación procedural existentes. Mide el rendimiento en calidad alta y baja.



**2. Tactical Warfare 2.0 — Claude Opus**

- Rama: `feature/tactical-warfare-v2`.
- Verifica el SHA final mediante Git.

Incorpora el laboratorio táctico, sus escenarios, pruebas, herramientas y documentación.



**No actives todavía el motor táctico en las partidas oficiales.** El servidor autoritativo, las reglas de combate y el protocolo de red deben permanecer intactos. Conserva las pruebas que verifican el aislamiento.



**3. Contrato permanente de sincronización con GitHub — Codex**

- Rama: `codex/classroom-empires-github-sync`.
- Commit: `748d6ef9c43001cb0a22cb95ef927599f39cf69d`.

Integra los cambios de `AGENTS.md` y `docs/ONLINE_RELEASE_CONTRACT.md`.



Verifica que toda entrega futura aprobada tenga un procedimiento seguro de sincronización con `origin`, sin force-push, y que se comprueben por separado el SHA remoto y la versión realmente servida en `8080`.

## Protección de la instalación oficial

Trabaja inicialmente en una rama y worktree independientes. No interrumpas partidas ni reinicies el servidor oficial durante las pruebas.



Conserva las mejoras online, los nuevos vikingos y mongoles, los romanos, el sonido y los indicadores FPS/latencia.



Ejecuta typecheck, build, suite completa, pruebas del iniciador y `npm run release:check`.



Verifica profesor, dos estudiantes, reconexión, niebla de guerra, combate, audio y nuevas escenas de terreno.



Entrega capturas antes/después, métricas de rendimiento y una explicación de qué mejoras están efectivamente activas y cuáles siguen experimentales.



Si todo pasa, prepara la promoción segura a `integration/classroom-empires-upgrade`, con referencia de recuperación. No interrumpas una partida activa.



No hagas push ni despliegue remoto sin autorización vigente y comprobaciones previas. No modifiques `main`.



La integración debe terminar con una versión oficial verificable, no con otra copia permanente desconectada del juego principal.

### L2 · Verified inputs

Local official branch and cached origin reference both resolve to `7e18b6903d77e1fb3bb4d6bdb565f6390b8ba3d7`. The art tip is `ca41864b75eb3e74fd2de3a0f92191fba587b3e1`, the tactical tip is `0cc5c201ac270fe7e05c768aa85639a5e40b2b9a`, and the synchronization tip is `748d6ef9c43001cb0a22cb95ef927599f39cf69d`. Art and tactical branch from `a73b038`. Keep original incoming commit boundaries even where imported history exceeds 400 lines. Forecast for authored integration code and tests is several hundred lines. Publication is outside the current authorization.

### L3 · Isolated base and integration checks

The baseline suite passed 750 tests in 84 files. The three delivery merges applied without conflicts. The seven focused laboratory and asset files passed 78 tests. The renderer regression failed before wiring, then passed with the biome assets connected. The local official worktree HEAD, HTTP response header and HTML build stamp on 8080 all returned `7e18b6903d77e1fb3bb4d6bdb565f6390b8ba3d7`. Only the isolated candidate was built and run.
