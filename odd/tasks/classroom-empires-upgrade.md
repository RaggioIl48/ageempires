# Classroom Empires Foundations Release
Branch integration/classroom-empires-upgrade · Ordered local merges · Vitest, TypeScript, Vite

## Specs

- S1 — “Crea cuarto worktree independiente integration/classroom-empires-upgrade desde respaldo; integra en ese orden sin rebase ni modificar ramas originales o main.”
- S2 — “Conserva corrección de mapas, resuelve conflictos en room.ts, protocol.ts, codec.ts, HUD, combate, selección y órdenes; verifica datos reales del servidor y reconexión.”
- S3 — “Después de cada integración ejecuta suite --maxWorkers=2, typecheck y build.”
- S4 — “Ejecuta todas las pruebas conjuntas solicitadas (ingreso tardío, reconexión, autorización exclusiva, mapas, niebla, pausa profesor, formaciones, moral, flanqueo, retirada, terreno, grupos, órdenes, alertas, selección, Command Center, construcción, economía, progresión, gráficos, partidas sucesivas), Battle Laboratory, benchmarks gráficos y 16 clientes simulados en condiciones equivalentes a referencias.”
- S5 — “Mantén intactos túnel, LAN, GitHub Pages, infraestructura y scripts de despliegue, verifica diff protegido y compatibilidad con cliente publicado; no push/deploy/túneles públicos.”
- S6 — “Genera docs/INTEGRATION_REPORT.md con evidencia real, conflictos, resultados, rendimiento, riesgos y limitaciones.”

## Tasks

- T1 · S1–S3 · Inline · Complete in 3b93856 · 484/484, typecheck and build passed
- T2 · S1–S3 · Inline · Complete in 6a931bf · 556/556, typecheck and build passed
- T3 · S1–S3 · Inline · Complete in a6671fa · RED reproduced stale formation, 574/574, typecheck and build passed
- T4 · S4–S6 · Inline · Local verification complete · See docs/INTEGRATION_REPORT.md for evidence and external verification limits

## Log

L1 — Ejecuta la integración efectiva de Classroom Empires Foundations Release en el repositorio local del usuario. Lee los tres informes técnicos, verifica ramas y commits feature/multiplayer 81816d0, feature/battle-engine efcddfc y feature/performance-ux eea6a36, ancestros y respaldo protegido backup/pre-upgrade b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5. Crea cuarto worktree independiente integration/classroom-empires-upgrade desde respaldo; integra en ese orden sin rebase ni modificar ramas originales o main. Conserva corrección de mapas, resuelve conflictos en room.ts, protocol.ts, codec.ts, HUD, combate, selección y órdenes; verifica datos reales del servidor y reconexión. Después de cada integración ejecuta suite --maxWorkers=2, typecheck y build. Ejecuta todas las pruebas conjuntas solicitadas (ingreso tardío, reconexión, autorización exclusiva, mapas, niebla, pausa profesor, formaciones, moral, flanqueo, retirada, terreno, grupos, órdenes, alertas, selección, Command Center, construcción, economía, progresión, gráficos, partidas sucesivas), Battle Laboratory, benchmarks gráficos y 16 clientes simulados en condiciones equivalentes a referencias. Corrige regresiones demostradas sin rebalanceo ni ampliar alcance. Mantén intactos túnel, LAN, GitHub Pages, infraestructura y scripts de despliegue, verifica diff protegido y compatibilidad con cliente publicado; no push/deploy/túneles públicos. Genera docs/INTEGRATION_REPORT.md con evidencia real, conflictos, resultados, rendimiento, riesgos y limitaciones. Entrega RC ejecutable con ruta absoluta, comando exacto de arranque, dirección local, procedimiento de prueba externa del túnel sin ejecutarla y vuelta a versión estable. No elimines ramas ni worktrees existentes. No te limites a planificar.

L2 — Verified four inputs and read technical reports. Battle Engine diverged one commit before the map fix. Other branches directly descend from the backup. Existing lockfile matches all source tips.

L3 — Integrated and verified 3b93856, then 6a931bf. Resolved room.ts by preserving the defeated-player order guard and teacher-only pause.
L4 — Integrated and verified a6671fa. Fixed the orphaned pause timer and wired the card and charge indicators to authoritative snapshots. Verified the unchanged legacy tuple prefix and independent decoder probes.
L5 — Final checks passed for four stable-map fingerprints, 30 battle laboratory cases, local Chrome/legacy smoke, production startup, protected path diff, and five rooms with 16 simulated connections and 80 reconnections per compared revision. Native immutable review transport was unavailable. Pages returned HTTP 404 and the public tunnel was left for the owner. All merge ancestry is recorded in the integration report.
