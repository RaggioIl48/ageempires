# Classroom Empires regression recovery
Branch integration/classroom-empires-upgrade · Preserved online baseline d6f9e50 · Node, Vitest and Chrome

## Specs

- S1 — Preserve `e7e0a2e`, the three feature tips, the stable backup, current online Git state, and the desktop launcher copies.
- S2 — “Determina con evidencia la causa raíz de la regresión.” Compare checkouts, running servers, ports, static client and Pages or tunnel responses before edits.
- S3 — “Actualiza el iniciador para que ejecute inequívocamente la versión integrada correcta.” Keep LAN and online functions, verify matching builds and show the revision.
- S4 — “Realiza pruebas reales en Chrome.” Capture original Foundations, reproduced legacy route and recovered local/public application. Rerun the full two-worker suite, types, build, lab and multiplayer checks.
- S5 — “Genera `docs/REGRESSION_RECOVERY_REPORT.md`.” Keep main and original refs and worktrees, with no push or Pages deployment.

## Tasks

- T1 · S1–S2 · Inline · Confirmed and preserved d6f9e50 and the three original desktop files
- T2 · S3 · Inline · Completed in 9a94b27, and verified real desktop routes
- T3 · S4–S5 · Inline · Completed locally and through Cloudflare from the host. See docs/REGRESSION_RECOVERY_REPORT.md for external-network limitations.

## Log

L1 — User request follows verbatim.


# Classroom Empires — CRITICAL REGRESSION RECOVERY

## Problema crítico

Después de recuperar el funcionamiento online y el iniciador de escritorio, han desaparecido prácticamente todas las mejoras visuales y funcionales que estaban presentes en Foundations Release.

El acceso online funciona, pero el resultado visible corresponde aparentemente a una versión anterior del juego.

Esto constituye una regresión crítica. No quiero elegir entre tener las mejoras o tener acceso online. Necesito ambos simultáneamente.

## 1. Referencias que deben conservarse

- Foundations Release integrada: `e7e0a2e`.
- Rama: `integration/classroom-empires-upgrade`.
- Multiplayer: `81816d0`.
- Battle Engine: `efcddfc`.
- Performance & UX: `eea6a36`.
- Respaldo estable: `backup/pre-upgrade`, commit `b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5`.

Antes de realizar modificaciones, conserva también el estado actual de la recuperación online, incluyendo sus cambios locales y la configuración del iniciador de escritorio. No incluyas credenciales ni secretos en commits.

No elimines ninguna rama, worktree, commit o respaldo.

## 2. Auditoría obligatoria

Antes de corregir nada:

- Ejecuta `git worktree list`, `git status`, `git branch -avv`, `git log --graph --oneline --all` y revisa el reflog si es necesario.
- Verifica que `e7e0a2e` todavía existe y conserva las mejoras integradas.
- Verifica los ancestros de las tres ramas originales.
- Identifica todos los cambios realizados durante Online Recovery.
- Compara el estado actual con `e7e0a2e`.
- Identifica la ruta exacta que utiliza el iniciador del escritorio.
- Identifica qué procesos del servidor están ejecutándose y desde qué directorio.
- Comprueba los puertos utilizados por el servidor y el túnel.
- Identifica qué compilación del cliente se sirve localmente, mediante LAN, GitHub Pages y el túnel.
- Comprueba si existe una compilación obsoleta en `client/dist`, problemas de caché o un service worker antiguo, si corresponde.

Determina con evidencia la causa raíz de la regresión.

## 3. Recuperación de Foundations Release

Utiliza `e7e0a2e` como referencia funcional principal.

Si es necesario, crea un nuevo worktree independiente con la rama `integration/foundations-online-recovery`.

Incorpora únicamente los cambios necesarios de Online Recovery sobre la versión que contiene todas las mejoras.

No sustituyas archivos completos de Foundations Release por versiones antiguas para resolver problemas de conectividad.

No utilices reset destructivo, clean destructivo, force push ni rebase de las ramas originales.

Conserva todas las funcionalidades de:

- Multiplayer.
- Battle Engine.
- Performance & UX.
- Generación de mapas.
- Niebla de guerra.
- Command Center.
- Tarjetas e indicadores de unidades.
- HUD.
- Selección y grupos de control.
- Formaciones, moral, flanqueo y retirada.
- Órdenes militares.
- Configuraciones gráficas.
- Economía, construcción y progresión.
- Autorización y reconexión de sesiones.

No reconstruyas funcionalidades que ya existen en los commits originales. Recupéralas mediante Git.

## 4. Integración online

Conserva el proveedor de túnel y el mecanismo de conexión que actualmente funcionan.

Garantiza que el servidor integrado y el cliente servido públicamente sean versiones compatibles.

Investiga si GitHub Pages está sirviendo una compilación antigua. Si es indispensable actualizarlo, identifica los archivos y pasos necesarios y solicita autorización antes de realizar el despliegue.

Si la infraestructura existente permite servir directamente el cliente integrado mediante el túnel, verifica esa opción sin eliminar la infraestructura anterior.

Mantén disponibles el acceso local y LAN.

No debilites la autorización de jugadores ni la protección administrativa del profesor para solucionar problemas de conectividad.

## 5. Iniciador de escritorio

Actualiza el iniciador para que ejecute inequívocamente la versión integrada correcta.

Debe:

- Utilizar rutas absolutas.
- Iniciar el servidor correcto.
- Servir una compilación actualizada del cliente.
- Iniciar el túnel funcional.
- Evitar procesos duplicados.
- Mostrar la URL pública de los estudiantes.
- Abrir el panel del profesor.
- Mostrar el identificador de versión o commit ejecutado.
- Permitir un cierre seguro.

Conserva una copia del iniciador que actualmente funciona hasta verificar el nuevo.

## 6. Verificación técnica y visual

Ejecuta la suite completa con `--maxWorkers=2`, typecheck y build.

Compara el resultado con las 574 pruebas aprobadas anteriormente y explica cualquier diferencia.

Repite las pruebas relevantes de Battle Laboratory, multiplayer, reconexión y partidas consecutivas.

Realiza pruebas reales en Chrome.

Obtén capturas comparativas de:

1. Foundations Release original (`e7e0a2e`).
2. La versión online que presentó la regresión.
3. La versión online recuperada.

Comprueba visualmente que las mejoras del HUD, las tarjetas, los indicadores de combate, la selección, el Command Center y las opciones gráficas estén presentes tanto localmente como mediante la URL pública.

Verifica el identificador de compilación del cliente y del servidor para demostrar que no se está mostrando una versión antigua.

Comprueba el acceso público, diferenciando las pruebas desde el equipo anfitrión de las realizadas desde una red externa real.

## 7. Criterios de aceptación

La tarea NO se considera terminada si:

- El túnel funciona, pero las mejoras desaparecen.
- Las mejoras funcionan localmente, pero no online.
- El iniciador utiliza un worktree antiguo.
- El navegador recibe una compilación anterior.
- Se pierden funcionalidades para recuperar la conectividad.
- Se reportan pruebas exitosas sin evidencia visual de la versión correcta.

## 8. Entrega

Genera `docs/REGRESSION_RECOVERY_REPORT.md` con:

- Causa raíz demostrada.
- Commits y archivos afectados.
- Cambios recuperados.
- Resultados de pruebas.
- Evidencia visual comparativa.
- Identificadores de las versiones servidas.
- Ruta absoluta del worktree definitivo.
- Ruta del iniciador del escritorio.
- Dirección local y pública.
- Procedimiento de recuperación.

No modifiques main, no elimines ramas y no hagas push ni despliegues sin autorización.

Ejecuta la recuperación efectiva. No entregues únicamente un diagnóstico o una propuesta. Necesito volver a jugar la versión completa de Foundations Release mediante el túnel y desde el iniciador de mi escritorio.

L2 — All scope refs checked. The old desktop shortcuts point to the primary checkout and its JavaScript /assets/main-DTQ6XsKS.js. The integrated dist loads /assets/main-DaKVkcTN.js. The old public tunnel was offline and Pages returned 404. Preserved Git d6f9e50 and verified all three desktop backup hashes.

L3 — The RED check proved stale tunnel overrides bypassed the correct server. The fixed launcher stamps the client and server, verifies revision, exact JavaScript and WebSocket response and keeps unmarked Pages behavior.
L4 — Observed 576/576 tests, 3/3 launcher checks, typecheck and build. All 30 lab comparisons matched. Chrome captured original, actual legacy client, recovered local and recovered public views. Host LAN and Cloudflare paths matched the exact revision and bundle. Both Windows shortcuts now route to the integrated launcher, and the final public shortcut run was left open with https://jungle-courses-fibre-refused.trycloudflare.com.
