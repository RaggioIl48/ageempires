# Classroom Empires Online-only candidate
Branch codex/classroom-empires-online-only from a73b038. Local candidate in separate work units. Vitest, TypeScript, Vite and a loopback HTTPS/WSS fixture.

## Specs

- S1 — “Crea una rama y worktree independientes. No alteres la instalación oficial hasta validar la nueva implementación.”
- S2 — “Cloudflare Tunnel como único sistema de acceso multijugador para estudiantes.” “El puerto 8080 debe continuar sirviendo HTTP y WebSockets internamente.”
- S3 — “Cloudflare Tunnel permanente, con nombre y dirección estable.” “Si falta una cuenta, un dominio o una autenticación que requiera intervención del usuario, documenta el paso exacto y conserva el Quick Tunnel funcional como alternativa temporal.”
- S4 — “Muestre el enlace público únicamente cuando el servicio esté preparado.” “Intente recuperarse ante fallos temporales mediante reintentos con límites y espera progresiva.”
- S5 — “Comprueba que las interrupciones temporales del túnel no provocan pérdida innecesaria del puesto del estudiante.” Preserve gameplay, permissions, PIN and fog.
- S6 — “Prueba desde otro dispositivo y, cuando sea posible, otra red independiente.” “Si no puedes realizar una prueba externa, identifícala como pendiente.” “Ejecuta typecheck, build y la suite de pruebas.”
- S7 — “Después de mi aprobación, actualiza la instalación oficial y consolida los accesos directos en uno solo.” Deliver a candidate, diagnostics, operations and rollback.

## Tasks

- [x] T1 · S1 · inline · official verified at `a73b038`; candidate isolated.
- [x] T2 · S3–S5 · delegated · `597ba9e`; ownership, readiness and bounded recovery verified locally.
- [x] T3 · S2, S5 · delegated · `6ecda0a`; validated invitation and connection states.
- [x] T4 · S2, S4, S7 · inline · `dafa75b`, `41f79f0`, `55bd18b`; unified launcher, package, loopback proxy and startup collision recovery.
- [x] T5 · S5–S7 · inline plus independent verifier · candidate verification and handoff in `docs/ONLINE_CANDIDATE.md`.
- [ ] T6 · S3, S6–S7 · pending authorization · public Cloudflare and independent-device verification.
- [ ] T7 · S7 · pending approval · official migration and installed shortcut verification.

## Log

L1 · Original request.

# CLASSROOM EMPIRES — ONLINE DEFINITIVO Y ELIMINACIÓN DEL MODO LAN

Actúa como ingeniero principal de infraestructura, Node.js, WebSockets, Cloudflare Tunnel, Windows y Git.

## OBJETIVO

Quiero que Classroom Empires utilice **Cloudflare Tunnel como único sistema de acceso multijugador para estudiantes**.

El modo de conexión mediante dirección IP local nunca ha sido suficientemente fiable y quiero retirarlo del producto.

La prioridad absoluta es conseguir un acceso online estable, fácil de iniciar y con recuperación automática frente a fallos habituales.

## 1. BASE DE TRABAJO

La última versión oficial confirmada es:

- Rama: `integration/classroom-empires-upgrade`
- Commit: `a73b038`
- Puerto interno: `8080`
- Servidor autoritativo Node.js con WebSockets.
- Iniciador: `Classroom Empires.bat`.

Verifica Git, HEAD, estado local, worktrees y versión realmente servida antes de realizar cualquier modificación.

Preserva las mejoras gráficas, el audio, las civilizaciones, el indicador FPS/latencia y las pruebas existentes.

Crea una rama y worktree independientes. No alteres la instalación oficial hasta validar la nueva implementación.

Consulta Engram como memoria auxiliar, si está disponible.

## 2. ELIMINAR EL MODO LAN DEL PRODUCTO

Retira de la experiencia del usuario:

- La opción de iniciar partidas por IP local.
- Las instrucciones que solicitan compartir direcciones privadas.
- El modo Aula como modalidad de conexión separada.
- Los accesos directos redundantes, una vez aprobado el nuevo sistema.

El objetivo es disponer de **un solo acceso directo: Classroom Empires**, que inicie el modo online.

No elimines la comunicación interna entre el servidor y `cloudflared`.

El puerto 8080 debe continuar sirviendo HTTP y WebSockets internamente. Evalúa restringir su escucha a `127.0.0.1` para evitar exposición LAN, comprobando antes la compatibilidad del iniciador y las herramientas.

Conserva `localhost` para administración interna, pruebas y recuperación. No debe convertirse en una modalidad que los estudiantes necesiten configurar.

## 3. CLOUDFlARE TUNNEL PERMANENTE

Investiga la configuración actual y determina por qué algunas veces falla.

Comprueba:

- Versión de `cloudflared`.
- Método de inicio.
- Gestión de procesos.
- Configuración y credenciales.
- Posibles instancias duplicadas.
- Errores de DNS, TLS, HTTP y WebSockets.
- Disponibilidad del puerto 8080.
- Reinicios y conexiones interrumpidas.
- Posibles problemas de firewall o antivirus.

La solución preferida es un **Cloudflare Tunnel permanente, con nombre y dirección estable**.

Verifica si existe una cuenta Cloudflare y un dominio gestionado que podamos utilizar.

Si están disponibles y se cuenta con la autorización necesaria, configura el túnel permanente siguiendo la documentación oficial.

Si falta una cuenta, un dominio o una autenticación que requiera intervención del usuario, documenta el paso exacto y conserva el Quick Tunnel funcional como alternativa temporal.

No compres dominios, no cambies DNS de otros servicios, no modifiques cuentas ni expongas credenciales sin autorización.

No reemplaces una conexión que funciona por una configuración incompleta.

## 4. INICIO Y RECUPERACIÓN AUTOMÁTICA

Quiero que abrir Classroom Empires sea suficiente para preparar una sesión online.

Implementa un iniciador robusto que:

1. Compruebe que el servidor está disponible.
2. Verifique que la compilación corresponde a la versión oficial.
3. Inicie o reutilice correctamente `cloudflared`.
4. Evite ejecutar túneles duplicados.
5. Compruebe la disponibilidad del enlace HTTPS.
6. Verifique el establecimiento de WebSocket seguro.
7. Muestre el enlace público únicamente cuando el servicio esté preparado.
8. Informe claramente de cualquier fallo.
9. Intente recuperarse ante fallos temporales mediante reintentos con límites y espera progresiva.

Evalúa ejecutar `cloudflared` como servicio de Windows cuando sea apropiado, para mejorar su disponibilidad.

No almacenes tokens de túnel, PIN ni credenciales en archivos del repositorio, registros públicos o capturas.

No reinicies procesos durante partidas activas salvo que sea indispensable para recuperar una avería.

## 5. RECONEXIÓN MULTIJUGADOR

El online debe conservar:

- Código de partida.
- Autenticación y PIN del profesor.
- Tokens de sesión.
- Reconexión al jugador original.
- Estado de la civilización.
- Órdenes y partidas activas.
- Autorización del profesor.
- Protección frente a conexiones sustituidas.

Comprueba que las interrupciones temporales del túnel no provocan pérdida innecesaria del puesto del estudiante.

Distingue claramente entre:

- Servidor desconectado.
- Túnel desconectado.
- Internet del jugador desconectado.
- Partida cerrada.
- Reconexión en curso.

No prometas recuperar partidas si el servidor se reinicia y no existe persistencia; documenta esa limitación.

## 6. SEGURIDAD

El acceso público no debe permitir saltarse la autenticación del profesor.

Comprueba permisos de WebSocket, validación de sesiones, aislamiento de salas y restricciones de administración.

Evita que los logs publiquen tokens o credenciales.

Mantén la funcionalidad de niebla de guerra y las correcciones de seguridad de audio.

No introduzcas Cloudflare Access como requisito de inicio de sesión para todos los alumnos sin evaluar primero su compatibilidad con el sistema de códigos de partida.

## 7. PRUEBAS REALES

No des por terminado el trabajo porque el enlace funcione en el computador anfitrión.

Realiza pruebas de:

- Inicio desde el acceso directo.
- Acceso mediante HTTPS.
- Conexión WSS.
- Creación de sala.
- Entrada de estudiantes.
- Movimiento de tropas y combate.
- Reconexión tras interrupción temporal.
- Reinicio controlado del túnel.
- Cierre correcto de la sesión.
- Nuevo inicio sin duplicar procesos.
- Compatibilidad con el indicador de latencia.

Prueba desde otro dispositivo y, cuando sea posible, otra red independiente.

Si no puedes realizar una prueba externa, identifícala como pendiente.

Ejecuta typecheck, build y la suite de pruebas.

## 8. MIGRACIÓN A LA VERSIÓN OFICIAL

Primero entrega una implementación candidata y comprueba que el online funciona.

Conserva un respaldo recuperable y el iniciador anterior hasta validar la sustitución.

Después de mi aprobación, actualiza la instalación oficial y consolida los accesos directos en uno solo.

No elimines versiones ni worktrees que contengan modificaciones únicas o trabajo pendiente.

## 9. HERRAMIENTAS Y PLUGINS

Utiliza previa verificación:

- Git/GitHub.
- Engram MCP.
- PowerShell.
- Node.js y Vitest.
- Cloudflare CLI / `cloudflared`.
- Chrome/Playwright.
- Herramientas de diagnóstico de red y WebSockets.

Apóyate en la documentación oficial de Cloudflare. No instales servicios permanentes ni cambies configuraciones de red sin comprobar permisos y riesgos.

## 10. ENTREGABLES

Entrega:

1. Diagnóstico de los fallos de conectividad existentes.
2. Sistema online simplificado.
3. Plan o configuración validada de túnel permanente.
4. Inicio y recuperación automática.
5. Un único flujo de inicio del juego.
6. Pruebas de acceso externo y reconexión.
7. Confirmación del build y servidor oficial.
8. Documentación de administración.
9. Rama, commit y handoff.
10. Procedimiento de recuperación ante fallos.

No hagas push ni despliegue sin autorización.

**CRITERIO DE ÉXITO:** el profesor abre Classroom Empires, obtiene un enlace online funcional y los estudiantes pueden conectarse sin necesitar conocer direcciones IP locales ni realizar configuraciones de red.

La solución debe priorizar confiabilidad, seguridad y sencillez por encima de añadir nuevas funcionalidades.

L2 · Candidate verification, 2026-12-08.

- `597ba9e`, `6ecda0a`, `dafa75b`, `41f79f0` and `55bd18b` implement and verify the candidate from `a73b038`. The official HTTP build stamp still establishes `a73b038`.
- Typecheck, build, 688 Vitest checks, seven launcher checks and a two-player match through a local HTTPS/WSS proxy passed. Both seats survived a proxy restart.
- The occupied-port probe was red before the startup fix and green afterward. Independent verification repeated the 12-test static/startup suite and confirmed the launcher can receive `EADDRINUSE` with no leaked interval.
- Native candidate preflight stopped with `immutable_review_transport_unsupported` before mutation. No native review receipt was issued. External Cloudflare, second-device and separate-network proof remain pending. Official migration and shortcut consolidation require approval.
