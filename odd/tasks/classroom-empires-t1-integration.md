# Classroom Empires T1 integration
Branch `codex/classroom-empires-t1-integration` from `bffca13`. Local candidate and recovery tag. Verification uses Vitest, TypeScript, Vite and Chrome.

## Specs

- S1 — “Integra primero Codex, después Claude y finalmente Gemini.” “Integra también `a43ea38`” and “Verifica su ascendencia con Git para evitar aplicar cambios duplicados.”
- S2 — “Combina los cambios semánticamente, clave por clave, conservando tanto las asignaciones corregidas por Claude como los nuevos recursos aprobados de Gemini.” “No descargues nuevos recursos visigodos durante T1.”
- S3 — “`civ-art.test.ts`”, “`civ-soldiers.test.ts`”, “`roman-pilot-art.test.ts`”, “La suite completa de pruebas.” “Ejecuta todas las pruebas existentes del proyecto, además de typecheck y build.”
- S4 — “Realiza capturas antes/después de los elementos importantes y comprueba las animaciones, no solamente imágenes estáticas.” “Valida creación de salas, ingreso de estudiantes, envío de órdenes, reconexión y cierre de partidas.”
- S5 — “Crea una versión candidata integrada, identificable mediante commit y etiqueta de recuperación.” “No sustituyas todavía la instalación oficial que funciona ni elimines carpetas durante esta fase.”

## Tasks

- [x] T1 · S1 · inline · `10fd1c8`; all source commits retained.
- [x] T2 · S2–S3 · inline · `46ba4c1`; strict JSON, asset, generator and automated checks passed.
- [x] T3 · S3–S5 · inline, with independent verification · Chrome proof and handoff at `classroom-empires-t1-candidate`. Physical LAN and public checks pending for promotion.

## Log

L1 · Original request and T1 update received on 2026-12-07.



# CLASSROOM EMPIRES — INTEGRACIÓN FINAL T1

Actúa como ingeniero principal de integración de Classroom Empires, especializado en Git, TypeScript, Node.js, Canvas 2D, WebSockets, sprites isométricos y sistemas de arte para videojuegos.

## OBJETIVO

Consolidar las tres entregas terminadas en una versión funcional y visualmente mejorada del juego, sin deteriorar el multijugador online.

La prioridad es integrar correctamente las mejoras y comprobar su funcionamiento dentro de una partida real.

## 1. BASE VERIFICADA

Los tres agentes reportan haber trabajado desde:

- Rama: `integration/classroom-empires-upgrade`
- Commit base: `bffca13`
- Foundations Release: `e7e0a2e`
- Arreglo online e iniciador: `9a94b27`

Verifica Git antes de comenzar. Identifica el repositorio canónico, remoto, HEAD, estado, worktrees y cualquier cambio no confirmado.

No utilices una copia antigua ni sobrescribas cambios locales del usuario.

Crea una rama y worktree independientes para la integración.

## 2. ENTREGAS A INTEGRAR

### A. Codex — FPS y latencia

- Rama: `codex/classroom-empires-t1`
- Commit final: `e717928`
- Commits relevantes: `e40769c` y `e717928`

Contiene indicador FPS/latencia real, ajustes de interfaz, pruebas y `docs/OFFICIAL_VERSION_CLEANUP_PLAN.md`.

Debe mantenerse la opción Settings → FPS & Latency, el comportamiento de F3 y el estado `-- ms · Disconnected` cuando corresponda.

### B. Claude — Civilizaciones

- Rama: `feature/civilization-visuals`
- Commit final: `b50b523`
- Commits: `2f638bc`, `e5e32a4`, `22ed4f8`, `b50b523`

Contiene correcciones de edificios romanos, viviendas germanas y vikingas, unidades y equipamiento, hojas de sprites actualizadas, pruebas y `docs/CIVILIZATIONS_VISUAL_AUDIT.md`.

Claude comprobó el Centro Urbano romano en partida y reportó 584 pruebas aprobadas.

Conserva sus correcciones de datos, armas, facciones y arte que no sean reemplazadas por recursos superiores de Gemini.

### C. Gemini — Renovación visual romana

- Rama: `art/roman-visual-overhaul`
- Commit final: `82746d4`

Contiene cuatro recursos nuevos creados con Blender:

1. Forum & Curia Romana — Centro Urbano.
2. Castrum Legionis — edificio militar.
3. Legionario romano.
4. Triarius veterano.

Incluye archivos `.blend`, sprites, exportaciones, máscaras de equipo, pruebas y documentación.

Revisa `art-pilots/roman-revamp/README.md`, `docs/ROMAN_VISUAL_OVERHAUL_REPORT.md` y los manifiestos antes de conectar los nuevos recursos.

## 3. ORDEN DE INTEGRACIÓN

Integra primero Codex, después Claude y finalmente Gemini.

No realices merges ciegos. Examina los cambios y conflictos de cada rama y conserva sus commits cuando sea posible.

El punto más delicado es el arte romano:

- Claude corrigió la representación de Roma y su correspondencia con las épocas.
- Gemini produjo nuevos edificios y unidades que pueden reemplazar algunos recursos de Claude.
- Debes conservar la funcionalidad corregida por Claude, pero aprovechar los mejores recursos visuales de Gemini.
- Comprueba las épocas apropiadas para cada edificio y evita que el Centro Urbano se vea idéntico durante toda la evolución tecnológica sin una justificación de diseño.
- No sustituyas los modelos existentes de otras civilizaciones accidentalmente.

La integración debe conectar los recursos nuevos al catálogo y al renderizador existente. No basta con copiar archivos.

Revisa específicamente `client/src/art.ts`, los registros de edificios y unidades, el dibujo del Castrum y el tratamiento de escalas, colores de equipo y animaciones.

Gemini documentó posibles limitaciones del pipeline. Realiza únicamente los ajustes mínimos necesarios para incorporar sus recursos correctamente.

Verifica procedencia, licencias y atribuciones antes de incluir los recursos en la distribución oficial.

No descargues en esta integración el centro cívico íbero para los visigodos. Ese recurso queda pendiente de un diseño históricamente adecuado.

## 4. REVISIÓN VISUAL OBLIGATORIA

Ejecuta una partida y verifica:

- Centro Urbano romano en las épocas disponibles.
- Castrum romano.
- Legionario y triario.
- Animaciones de movimiento y ataque en distintas direcciones.
- Colores de equipo.
- Selección, escala y posición de las unidades.
- Viviendas germanas y vikingas.
- Correcciones de soldados realizadas por Claude.
- Indicador FPS y latencia durante la partida.

Comprueba que el juego carga las imágenes reales, sin errores de rutas, máscaras o referencias.

Revisa el lanzador de hachas vikingo: Claude reportó que todavía dispara visualmente una flecha. Corrige ese efecto si puede resolverse de forma aislada y segura; de lo contrario, registra el defecto para la próxima tanda.

Realiza capturas antes/después de los elementos importantes y comprueba las animaciones, no solamente imágenes estáticas.

## 5. PROTECCIÓN ABSOLUTA DEL ONLINE

Preserva:

- `Classroom Empires.bat`.
- Accesos de escritorio.
- Cloudflare Quick Tunnel.
- Puerto 8080.
- HTTP y WebSocket desde el mismo origen.
- PIN del profesor.
- Tokens y permisos de sesión.
- Reconexión de jugadores.
- Acceso LAN y público.
- Administración de partidas.

No reemplaces la infraestructura ni migres a otro servidor.

El servidor actualmente ejecutado fue identificado como `bffca13` por Codex. Verifica qué revisión está sirviendo realmente antes de cambiar algo.

Nunca interrumpas una partida activa para probar la integración. Utiliza un puerto local de pruebas independiente si es necesario.

Valida creación de salas, ingreso de estudiantes, envío de órdenes, reconexión y cierre de partidas.

Comprueba Cloudflare público y, si es posible, una conexión desde otra red. Si alguna prueba no puede realizarse, identifícala explícitamente como pendiente.

## 6. PRUEBAS

Ejecuta todas las pruebas existentes del proyecto, además de typecheck y build.

Los agentes reportaron resultados diferentes porque trabajaron sobre ramas independientes:

- Base: 576 pruebas.
- Codex: 582 pruebas de cliente.
- Claude: 584 pruebas.
- Gemini: 14 pruebas específicas del piloto artístico.

No sumes esos resultados.

Informa el número real de pruebas que aprueba la integración completa y cualquier regresión encontrada.

Verifica también el indicador FPS/latencia y la calidad gráfica automática, dado que ambos pueden compartir mediciones del cliente.

## 7. VERSIÓN OFICIAL Y LIMPIEZA

Quiero conservar una sola instalación principal de Classroom Empires en el computador.

Lee `docs/OFFICIAL_VERSION_CLEANUP_PLAN.md`.

Identifica las copias antiguas, los worktrees y los accesos directos que deben consolidarse.

Crea una versión candidata integrada, identificable mediante commit y etiqueta de recuperación.

No sustituyas todavía la instalación oficial que funciona ni elimines carpetas durante esta fase.

Primero demuestra que el candidato funciona correctamente. Entrega la ruta del candidato y las instrucciones para que pueda probarlo.

Una vez aprobada la versión, la siguiente operación será promoverla a oficial, actualizar los lanzadores y retirar únicamente las copias antiguas verificadas como prescindibles.

No borres respaldos, modificaciones sin confirmar ni archivos únicos.

No hagas push, despliegue público ni merge a `main` sin autorización.

## 8. ENGRAM Y HERRAMIENTAS

Herramientas previstas, previa verificación:

- Git/GitHub.
- PowerShell.
- Node.js y Vitest.
- Chrome/Playwright.
- Pipeline artístico.
- Engram MCP, si está disponible.

Gemini informó que Engram no estaba disponible en su entorno. No bloquees la integración por eso. Utiliza la documentación, Git y los handoffs como fuente principal.

Registra las decisiones importantes en el repositorio y en Engram cuando esté operativo.

## 9. ENTREGABLES

Entrega:

1. Rama y commit final de integración.
2. Los tres commits finales incorporados.
3. Pruebas completas y resultado real.
4. Capturas del Centro Urbano romano, Castrum, unidades y HUD.
5. Confirmación visual de las correcciones de Claude.
6. Estado de LAN, Cloudflare, WebSockets y reconexión.
7. Ruta exacta para ejecutar la versión integrada.
8. Identificación del build realmente servido.
9. Lista de copias antiguas y propuesta de limpieza.
10. Riesgos y pendientes.
11. Procedimiento de reversión.

**Criterio final:** la versión integrada debe ser jugable, más atractiva visualmente, históricamente más coherente y conservar el multijugador funcionando.

No declares el trabajo terminado únicamente porque Git haya integrado las ramas o porque compile.

L2 · 2026-12-07 · User update, quoted

# CLASSROOM EMPIRES — ACTUALIZACIÓN DE INTEGRACIÓN T1

Continúa con la integración que estás realizando. Claude ha entregado una corrección adicional que debe incorporarse junto con las tres entregas originales.

**1. Nueva entrega documental**

- Rama original de Claude: `feature/civilization-visuals` @ `b50b523`.
- Rama adicional: `docs/visigoth-town-center` @ `a43ea38`.
- `a43ea38` es descendiente de `b50b523`.

Integra también `a43ea38`, que registra como pendiente P1 el Centro Urbano visigodo inspirado en Recópolis y la arquitectura hispanovisigoda. Retira de la documentación la propuesta de descargar el centro cívico íbero de 0 A.D.

Puedes incorporar primero la rama T1 de Claude y después ese commit documental. Verifica su ascendencia con Git para evitar aplicar cambios duplicados.

**2. Precaución crítica con los manifiestos de arte**

Claude advierte que estos archivos contienen JSON en una sola línea:

- `client/public/art/units.json`
- `client/public/art/buildings.json`

Si aparecen conflictos entre Claude y Gemini, **no selecciones automáticamente "ours" o "theirs" para el archivo completo**.

Combina los cambios semánticamente, clave por clave, conservando tanto las asignaciones corregidas por Claude como los nuevos recursos aprobados de Gemini.

Valida después que los manifiestos sean JSON correcto, que no existan claves duplicadas o referencias rotas y que todos los recursos requeridos estén disponibles.

Ejecuta especialmente:

- `civ-art.test.ts`
- `civ-soldiers.test.ts`
- `roman-pilot-art.test.ts`
- La suite completa de pruebas.

Verifica además dentro de una partida que los cambios realmente aparecen: Centro Urbano romano, Castrum, legionario, triario y correcciones de las demás civilizaciones.

**3. Mantener el alcance**

No descargues nuevos recursos visigodos durante T1. Esa mejora se hará en una futura tanda artística.

Conserva los commits, las pruebas, la infraestructura online y el procedimiento de promoción segura de la nueva versión oficial.

En el informe final incluye explícitamente `a43ea38` y documenta cómo se resolvió cualquier conflicto de los manifiestos JSON.

L3 · `a43ea38^` is `b50b523`. Codex fast-forwarded and Claude and Gemini were merged in order. Gemini's manifests were standalone, so no Git conflict occurred. Only the six approved Roman aliases changed after Claude. The integration preserved Tribal source art and kept the Gemini forum from Era 2 onward.

L4 · RED recorded a missing Roman Era 2 pilot binding. The art subset passed after activation. The first full run exposed the previous 0 A.D. assertion for the two Roman troops and it was narrowed to the original bank plus the approved override. Final results were 594 Vitest tests, 3 launcher tests, typecheck, Vite build and 591 PNG references. Independent idempotence and immutable source ancestry probes passed.

L5 · Chrome proved active sprite and tint draws, selection, move/run/attack playback in multiple directions, HUD, LAN-address HTTP and WebSocket functionality from the same host, reconnect and teacher close. Official 8080 stayed on `bffca13`. The public tunnel and separate physical LAN client remain pending for promotion. Native review preflight stopped with `immutable_review_transport_unsupported`.
