# Battle Engine 2.0

Objective: evolve the combat engine toward Total War-style battles without regressions. Branch `feature/battle-engine` (worktree, based on `soldados-3d-0ad` @ e9eed81). Delivery: work-unit commits on the branch only (no push, no merge). Runner: `npx vitest run`, `npx tsc --noEmit`.

## Specs

- S1 Audit (Phase 1): "Determina qué funcionalidades están realmente implementadas, cuáles funcionan parcialmente y cuáles presentan problemas." "Crea pruebas de referencia del comportamiento actual antes de modificar las fórmulas."
- S2 Tactical pause (Phase 2): "Elimina la pausa táctica automática al comenzar batallas." "No elimines otros sistemas de pausa administrativa si existen y cumplen una función diferente." "Si una configuración antigua todavía contiene el campo de pausa táctica, debe poder ignorarse de manera segura sin impedir la creación de partidas."
- S3 Terrain (Phase 3): elevation (archer range, uphill fatigue, defensive advantage, slope vs charge), forests (projectile cover, weaker charges, looser formations), plains, narrow passes. "Centraliza los modificadores tácticos. Evita números mágicos dispersos por el código."
- S4 Combat width (Phase 4): "Los soldados o regimientos sin una posición válida de contacto no deben aplicar daño cuerpo a cuerpo como si estuvieran combatiendo directamente." Efficient, preferably regiment-level.
- S5 Formations (Phase 5): line, column, loose, shield wall with clear trade-offs; Spear Brace requiring "orientación, movimiento limitado y tiempo razonable de organización". "Prioriza primero las cuatro formaciones existentes y Spear Brace."
- S6 Morale/cohesion/fatigue (Phase 6): local numerical inferiority with limited effect; cohesion drops on charge, disorganised movement, multi-angle attack, bad terrain; recovers progressively. "Evita desbandadas automáticas de todo el ejército provocadas por un único evento menor."
- S7 Battle laboratory (Phase 7): reproducible Vitest scenarios with the real engine (12 listed); record duration, casualties, survivors, morale events, damage by type, terrain effects, charge results, sim time. "No manipules los resultados para garantizar que siempre gane el ejército pequeño."
- S8 Performance (Phase 8): avoid all-vs-all scans; measure before/after on comparable scenarios.
- S9 Visual contract: new states (Cohesion, Braced, Disrupted, Exhausted) documented with ranges; backward compatible; no card rebuild.
- S10 Report: `docs/BATTLE_ENGINE_V2_REPORT.md` with diagnosis, changes, formulas, before/after scenarios, cost, visual contracts, limitations.
- S11 Durations (round 2): "Duración de las batallas: actualmente 15–21 segundos resulta demasiado corto. Busca que los enfrentamientos permitan reaccionar, reorganizar tropas, enviar reservas y realizar maniobras." "Escaramuzas: 15–30 segundos." "Enfrentamientos medianos: 30–90 segundos." "Grandes batallas: 1–3 minutos." "Son objetivos orientativos, no tiempos forzados. Equilibra daño, moral, resistencia y fatiga sin limitarte a aumentar la vida."
- S12 Facing: "Flanqueo y retaguardia: corrige el giro instantáneo de los soldados. La orientación del regimiento debe importar y reorganizarse debe tomar tiempo."
- S13 Numbers: "Superioridad numérica: diferencia la presión de los enemigos que realmente pueden combatir de aquellos bloqueados por el terreno o sus propias tropas. Un ejército pequeño bien organizado debe poder resistir a uno tres o cuatro veces mayor en condiciones favorables."
- S14 Reserves: "Reservas y retirada: comprueba que reemplazar regimientos agotados por tropas descansadas y realizar retiradas organizadas sean decisiones estratégicamente útiles."
- S15 Proof: "Utiliza Battle Laboratory para comparar resultados, duración, bajas, moral y rendimiento antes y después. Añade pruebas de regresión y ejecuta la suite con `--maxWorkers=2`, typecheck y build." "No añadas sistemas innecesarios ni modifiques infraestructura online, otras ramas o worktrees. Conserva la pausa administrativa del profesor." "Actualiza el informe existente y realiza los commits finales. Prioriza la diversión, la profundidad estratégica y el rendimiento."
- Constraints: do not touch tunnel/WebSocket/session/online infra, civilizations, art system; do not raise soldiers per regiment.

## Tasks

| ID | Specs | Route | Status | Commit |
|----|-------|-------|--------|--------|
| T1 | S1 | inline | done | report §2 |
| T2 | S2 | inline | done | a01bd4f |
| T3 | S7 (baseline) | inline | done | 959569a |
| T4 | S4 | inline | done | 19bdf3c, 3f3c53c |
| T5 | S5 | inline | done | 19bdf3c |
| T6 | S3 | inline | done | 8f726f6 |
| T7 | S6 | inline | done | ca3ae2e |
| T8 | S8, S10, S9 | inline | done | 7576200, a24e96e, report |
| T9 | S12 | inline | done | a5212aa |
| T10 | S13 | inline | done | 9ec354c, c7a04d6, 8ca07cb |
| T11 | S11 | inline | done | 8ca07cb |
| T12 | S14 | inline | done (relief pays only if veterans return; timing fragile) | 29f948d, ca36073, relief test commit |
| T13 | S15 | inline | done; browser run and independent verifier pending | 12c052b, report commit |

## Log

- L1 (2026-12-07) User request: CLASSROOM EMPIRES — GLOBAL DEVELOPMENT RULES + BATTLE ENGINE 2.0 (pasted prompt, see S1–S10).
- L2 Baseline: `vitest run` 456/457 pass; the only failure is `server/test/art.test.ts` "atlas recortado" timing out (15.7 s vs 5 s limit, PNG decode under parallel load) — environmental, unrelated to combat. `tsc --noEmit` clean.
- L3 Route: all tasks inline (one coherent engine, shared files `combat.ts`/`morale.ts`; no writer trigger).
- L4 Equal fights ended in extermination because casualty pressure counted only the dead; damage spreads evenly so nobody died until ~18 s. Casualties now use regiment strength lost (dead and wounded), SITUATION.casualties 14: battles end in routs (deaths across the lab 315 → 155).
- L5 Performance (800 units, 7 interleaved runs vs baseline checkout): 5.52 → 6.61 ms/step median; situation look moved from every 3 to every 5 steps, morale charged for real elapsed time.
- L6 Scenario 10 (General) investigated: mirror-match geometry dominates the aura (same before); documented, scenario not tuned. Found and fixed: denied soldiers re-targeted with full sight radius (CONTACT.retargetRadius 2).
- L7 Final: tsc clean; vitest 501/502 (only the baseline art timeout). Report at docs/BATTLE_ENGINE_V2_REPORT.md. No push, no merge.
- L8 (2026-12-07) User request (round 2): "Continúa trabajando en `feature/battle-engine`. Antes de la integración, realiza estos últimos ajustes:" followed by items 1–4 and the closing instructions quoted verbatim in S11–S15.
- L9 Defence collapse had several causes: porous line, own troops opening flank slots, terrain flanks, squeezing past the end man, false "surrounded". Each fixed with a test. Favourable defence still loses, it only resists (about 40 s).
- L10 Relief alone saves veterans (6 vs 1) but does not improve the fight; returning them rested at 30 s wins, other times only raise enemy losses. Recorded as a limitation, not tuned away.
- L11 Found during verification: a withdrawn regiment could recover to full morale despite losses (RED 100 vs ceiling 75); fixed in ca36073.
- L12 Final: vitest 529/529 (`--maxWorkers=2`), tsc clean, build ok. Performance 800 units 5.28 → 5.83 ms/step (+10 %). RDD status unknown (gentle-ai not on PATH). No push, no merge.
- Risk: item 3 (shared combat, movement and morale behaviour used by every unit). Independent verifier not run; pending the user's decision.
