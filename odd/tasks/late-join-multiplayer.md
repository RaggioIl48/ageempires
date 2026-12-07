# Late join and multiplayer integrity
Objective: admit new players to active rooms and preserve existing seats and online behavior. Branch: feature/multiplayer.
Delivery: local Conventional Commits only. Runner: Vitest, TypeScript and Vite. Baseline: b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5.

## Specs

### S1. Reutilización de la arquitectura existente

Has confirmado que actualmente existe un sistema de reconexión mediante tokens y recuperación del estado completo del jugador.

No reconstruyas ese sistema innecesariamente.

Reutiliza los mecanismos existentes y fortalece aquellos aspectos donde identifiques problemas reales de seguridad, consistencia o experiencia de usuario.

La principal funcionalidad nueva es permitir el ingreso de jugadores que todavía no pertenecen a una partida activa.

### S2. Late Join: comportamiento obligatorio

El código original de una sala debe permanecer válido durante toda la partida.

Un estudiante debe poder abrir el juego, introducir el código e ingresar aunque la partida haya comenzado.

Flujo esperado:

1. El estudiante introduce el código de la sala.
2. El servidor reconoce que existe una partida activa.
3. Se informa al estudiante que ingresará a una partida en progreso.
4. El estudiante introduce su nombre y selecciona su civilización.
5. Si existen equipos fijos, se aplica la política de asignación de equipos.
6. El servidor comprueba que exista capacidad y una posición inicial válida.
7. Se genera su asentamiento inicial.
8. Recibe su identidad y token de sesión.
9. Recibe el estado actualizado de la partida, respetando la niebla de guerra.
10. Comienza a jugar inmediatamente.

La incorporación no debe interrumpir, pausar ni reiniciar la partida.

### S3. Reglas de balance

Los jugadores que ingresan tarde deben comenzar en desventaja respecto a quienes llevan tiempo desarrollando sus civilizaciones.

Utiliza los mismos mecanismos de inicialización de un jugador normal:

- Recursos iniciales estándar.
- Trabajadores iniciales estándar.
- Edificios iniciales estándar.
- Unidades militares iniciales estándar, si existen.
- General inicial, si corresponde.
- Época Tribal.
- Tecnologías iniciales.

No implementes todavía:

- Compensaciones económicas por tiempo transcurrido.
- Tecnologías gratuitas.
- Ejércitos adicionales.
- Invulnerabilidad temporal.
- Bonificaciones de producción.
- Ajustes automáticos según la puntuación del líder.

Respeta las configuraciones y modos existentes que puedan modificar las condiciones iniciales.

Centraliza las reglas para facilitar ajustes posteriores de balance.

### S4. Generación y asignación de posiciones iniciales

Esta es una parte crítica de la implementación.

Inspecciona cuidadosamente el generador actual de mapas y el mecanismo de creación de asentamientos.

La corrección existente de generación de mapas incluida en `b6b2abe` debe conservarse íntegramente.

Evalúa una estrategia de posiciones iniciales reservadas, asignación dinámica o una combinación de ambas.

Prioriza una solución que permita incorporaciones tardías sin reducir innecesariamente la calidad del mapa.

Las posiciones deben:

- Ser transitables.
- Tener suficiente espacio para el asentamiento.
- Tener acceso razonable a recursos básicos.
- Mantener una distancia mínima respecto a ciudades existentes.
- Evitar posiciones ocupadas por edificios o unidades.
- Evitar terrenos inaccesibles.
- Evitar situaciones de aparición inmediatamente dentro de un combate.

No regeneres el mapa.
No desplaces entidades existentes.
No elimines edificios construidos por otros jugadores.
No generes recursos encima de entidades existentes.
No conviertas las posiciones reservadas en zonas invulnerables o inaccesibles para los demás jugadores.

Si una posición originalmente reservada ha sido ocupada, busca otra posición válida.

Si no existe ninguna ubicación apropiada, rechaza la incorporación de forma clara y segura, informando al estudiante y al profesor.

La validación y asignación deben ser atómicas desde la perspectiva del servidor, para impedir que dos estudiantes reciban simultáneamente la misma posición.

### S5. Reconexión y desconexión

Conserva el mecanismo de tokens existente.

Verifica y corrige, únicamente cuando sea necesario, los siguientes comportamientos:

- Un jugador desconectado conserva su civilización.
- Sus edificios y unidades continúan existiendo.
- La economía continúa funcionando.
- Las órdenes previamente asignadas continúan ejecutándose según las reglas existentes.
- Sus unidades pueden defenderse utilizando el comportamiento automático ya disponible.
- Su civilización puede ser atacada mientras permanece desconectado.
- La reconexión recupera el estado actual, no un estado anterior.
- Los recursos no se duplican.
- Las unidades no se duplican.
- Los edificios no se duplican.
- Las tecnologías no se reinician.
- Los equipos y alianzas se conservan.

Si el mismo token se utiliza para abrir una nueva conexión legítima, define un mecanismo seguro para sustituir la conexión anterior y evitar órdenes simultáneas desde dos sesiones.

No permitas que el nombre del jugador o el código de la sala sean suficientes para recuperar una civilización ajena.

Un jugador eliminado no debe recuperar una civilización destruida ni generar gratuitamente otra mediante reconexión.

Evita que abandonar voluntariamente y volver a ingresar se convierta en un mecanismo para obtener recursos adicionales.

No implementes una IA nueva para sustituir jugadores desconectados.

### S6. Control del profesor

Añade una opción sencilla:

`Allow late join`

Debe estar habilitada por defecto en partidas nuevas y poder modificarse durante una partida activa.

Deshabilitar Late Join debe impedir la incorporación de jugadores nuevos, pero nunca impedir la reconexión legítima de un jugador existente.

Cuando sea compatible con la interfaz actual, muestra:

- Connected players.
- Disconnected players.
- Available player slots.
- Match in progress.
- Late join enabled / disabled.

Reutiliza los mecanismos existentes de administración.

No reconstruyas completamente el panel del profesor.

Toda la interfaz visible debe permanecer en inglés.

### S7. Equipos y diplomacia

Conserva las reglas existentes de diplomacia.

En partidas con alianzas libres, el jugador nuevo comienza con las relaciones iniciales estándar.

En partidas con equipos fijos, implementa una asignación que respete la configuración del profesor y evite aumentar innecesariamente el desequilibrio entre equipos.

No permitas que una incorporación tardía modifique los equipos de jugadores existentes.

Documenta la política utilizada.

### S8. Compatibilidad online y protección de infraestructura

RESTRICCIÓN CRÍTICA:

El sistema online mediante túnel funciona correctamente y debe permanecer intacto.

No modificar:

- Infraestructura de túneles.
- Turn on online play.
- Proveedor del túnel.
- Configuración de GitHub Pages.
- Scripts de despliegue.
- Mecanismos de conexión LAN.
- Configuración de infraestructura.
- Scripts de distribución portable.

Los cambios estrictamente necesarios en mensajes de juego y gestión de sesiones deben ser conservadores y preferiblemente aditivos.

Comprueba la compatibilidad cliente-servidor, especialmente con el cliente actualmente publicado en GitHub Pages.

Si existe una incompatibilidad inevitable, documéntala y prepara una estrategia de publicación coordinada. No modifiques la infraestructura para resolverla.

No publiques, despliegues ni abras un túnel público automáticamente.

### S9. Rendimiento

Mide y compara, cuando sea posible:

- Tiempo de incorporación a partidas activas.
- Tamaño de los snapshots.
- Coste de serialización.
- Tiempo de reconexión.
- Memoria utilizada por las sesiones.
- Incorporación simultánea de jugadores.
- Comportamiento con 16 clientes simulados.

No cambies la frecuencia de simulación ni la lógica de combate.

Evita refactorizaciones generales del protocolo si no existe una mejora demostrable.

### S10. Pruebas obligatorias

Utiliza `--maxWorkers=2` para las comparaciones con la referencia estable.

Añade pruebas automatizadas que cubran:

- Ingreso normal antes de iniciar.
- Ingreso tardío después de iniciar.
- Ingreso durante una batalla.
- Ingreso tardío cuando hay espacio disponible.
- Ingreso cuando la sala está llena.
- Ingreso cuando no existe una posición válida.
- Posición reservada ocupada por otro jugador.
- Incorporaciones simultáneas.
- Desconexión y reconexión.
- Conservación de recursos, unidades y edificios.
- Reconexión con token inválido.
- Conexiones duplicadas.
- Intentos de apropiación de otra civilización.
- Jugadores eliminados que intentan reincorporarse.
- Niebla de guerra durante la sincronización inicial.
- Partidas con equipos fijos.
- Activación y desactivación de Late Join.
- Reconexión legítima con Late Join desactivado.
- Finalización de partida.
- Conexión LAN.
- Compatibilidad con los mecanismos online existentes.

Verifica que las 465 pruebas originales continúan funcionando, salvo pruebas cuyo comportamiento deba actualizarse justificadamente por la nueva funcionalidad.

No elimines pruebas para evitar fallos.

### S11. Coordinación con otros agentes

Claude trabaja simultáneamente en Battle Engine.

Antigravity trabaja en Performance, Art & UX.

No modifiques sus ramas ni worktrees.

No elimines la pausa táctica: Claude está encargado de ello.

No reorganices el HUD general, el centro de mando ni el motor gráfico: Antigravity está encargado de ello.

Limita los cambios de interfaz a ingreso, reconexión y administración de participantes.

Documenta cualquier cambio en archivos compartidos y contratos TypeScript.

### S12. Entrega

Actualiza `docs/MULTIPLAYER_UPGRADE_REPORT.md` con:

- Funcionalidades implementadas.
- Decisiones arquitectónicas.
- Política de asignación de posiciones.
- Política de reconexión.
- Cambios en mensajes compartidos.
- Archivos modificados.
- Pruebas nuevas.
- Resultados reales de las pruebas.
- Mediciones de rendimiento.
- Riesgos de integración.
- Compatibilidad online.
- Limitaciones pendientes.
- Procedimiento de verificación manual.

Realiza commits descriptivos en tu rama.

No hagas merge, push ni deploy.

Tienes autorización para implementar, probar y corregir todas las funcionalidades descritas dentro de tu área de responsabilidad.

Continúa con la implementación efectiva. No te detengas después de la planificación o de la auditoría, salvo que exista un bloqueo técnico real que no puedas resolver sin comprometer la versión estable.

## Tasks
- [x] T1 · S1–S5, S7, S9–S10 · inline · 10 new cases reproduced on baseline. Server admission, placement, and session tests pass. Delivery commit c8bbef468a5268ac1af7ce5bc37e5df758f583e3.
- [x] T2 · S2, S5–S8, S10–S11 · inline · additive discovery, student and teacher UI, legacy and proxy WebSocket tests. Typecheck and build passed. Delivery commit c8bbef468a5268ac1af7ce5bc37e5df758f583e3.
- [x] T3 · S8–S12 · inline · 481/481, types and build; 78/78 independent focused tests, unchanged rejection hashes, and report complete. Delivery commit c8bbef468a5268ac1af7ce5bc37e5df758f583e3. Live online check is owner-run.

## Log
L1 · Original request (verbatim)

# CLASSROOM EMPIRES — LATE JOIN & MULTIPLAYER IMPLEMENTATION

La auditoría inicial es correcta. Continúa ahora con la implementación efectiva de las funcionalidades multijugador.

La referencia estable es `b6b2abe9aea624d0b5a6dea1e2621f9e98e5d6d5`, con 465 pruebas superadas utilizando `--maxWorkers=2`, además del chequeo de tipos y compilación correctos.

Trabaja exclusivamente en `feature/multiplayer`, dentro del worktree `classroom-codex`.

## 1. Reutilización de la arquitectura existente

Has confirmado que actualmente existe un sistema de reconexión mediante tokens y recuperación del estado completo del jugador.

No reconstruyas ese sistema innecesariamente.

Reutiliza los mecanismos existentes y fortalece aquellos aspectos donde identifiques problemas reales de seguridad, consistencia o experiencia de usuario.

La principal funcionalidad nueva es permitir el ingreso de jugadores que todavía no pertenecen a una partida activa.

## 2. Late Join: comportamiento obligatorio

El código original de una sala debe permanecer válido durante toda la partida.

Un estudiante debe poder abrir el juego, introducir el código e ingresar aunque la partida haya comenzado.

Flujo esperado:

1. El estudiante introduce el código de la sala.
2. El servidor reconoce que existe una partida activa.
3. Se informa al estudiante que ingresará a una partida en progreso.
4. El estudiante introduce su nombre y selecciona su civilización.
5. Si existen equipos fijos, se aplica la política de asignación de equipos.
6. El servidor comprueba que exista capacidad y una posición inicial válida.
7. Se genera su asentamiento inicial.
8. Recibe su identidad y token de sesión.
9. Recibe el estado actualizado de la partida, respetando la niebla de guerra.
10. Comienza a jugar inmediatamente.

La incorporación no debe interrumpir, pausar ni reiniciar la partida.

## 3. Reglas de balance

Los jugadores que ingresan tarde deben comenzar en desventaja respecto a quienes llevan tiempo desarrollando sus civilizaciones.

Utiliza los mismos mecanismos de inicialización de un jugador normal:

- Recursos iniciales estándar.
- Trabajadores iniciales estándar.
- Edificios iniciales estándar.
- Unidades militares iniciales estándar, si existen.
- General inicial, si corresponde.
- Época Tribal.
- Tecnologías iniciales.

No implementes todavía:

- Compensaciones económicas por tiempo transcurrido.
- Tecnologías gratuitas.
- Ejércitos adicionales.
- Invulnerabilidad temporal.
- Bonificaciones de producción.
- Ajustes automáticos según la puntuación del líder.

Respeta las configuraciones y modos existentes que puedan modificar las condiciones iniciales.

Centraliza las reglas para facilitar ajustes posteriores de balance.

## 4. Generación y asignación de posiciones iniciales

Esta es una parte crítica de la implementación.

Inspecciona cuidadosamente el generador actual de mapas y el mecanismo de creación de asentamientos.

La corrección existente de generación de mapas incluida en `b6b2abe` debe conservarse íntegramente.

Evalúa una estrategia de posiciones iniciales reservadas, asignación dinámica o una combinación de ambas.

Prioriza una solución que permita incorporaciones tardías sin reducir innecesariamente la calidad del mapa.

Las posiciones deben:

- Ser transitables.
- Tener suficiente espacio para el asentamiento.
- Tener acceso razonable a recursos básicos.
- Mantener una distancia mínima respecto a ciudades existentes.
- Evitar posiciones ocupadas por edificios o unidades.
- Evitar terrenos inaccesibles.
- Evitar situaciones de aparición inmediatamente dentro de un combate.

No regeneres el mapa.
No desplaces entidades existentes.
No elimines edificios construidos por otros jugadores.
No generes recursos encima de entidades existentes.
No conviertas las posiciones reservadas en zonas invulnerables o inaccesibles para los demás jugadores.

Si una posición originalmente reservada ha sido ocupada, busca otra posición válida.

Si no existe ninguna ubicación apropiada, rechaza la incorporación de forma clara y segura, informando al estudiante y al profesor.

La validación y asignación deben ser atómicas desde la perspectiva del servidor, para impedir que dos estudiantes reciban simultáneamente la misma posición.

## 5. Reconexión y desconexión

Conserva el mecanismo de tokens existente.

Verifica y corrige, únicamente cuando sea necesario, los siguientes comportamientos:

- Un jugador desconectado conserva su civilización.
- Sus edificios y unidades continúan existiendo.
- La economía continúa funcionando.
- Las órdenes previamente asignadas continúan ejecutándose según las reglas existentes.
- Sus unidades pueden defenderse utilizando el comportamiento automático ya disponible.
- Su civilización puede ser atacada mientras permanece desconectado.
- La reconexión recupera el estado actual, no un estado anterior.
- Los recursos no se duplican.
- Las unidades no se duplican.
- Los edificios no se duplican.
- Las tecnologías no se reinician.
- Los equipos y alianzas se conservan.

Si el mismo token se utiliza para abrir una nueva conexión legítima, define un mecanismo seguro para sustituir la conexión anterior y evitar órdenes simultáneas desde dos sesiones.

No permitas que el nombre del jugador o el código de la sala sean suficientes para recuperar una civilización ajena.

Un jugador eliminado no debe recuperar una civilización destruida ni generar gratuitamente otra mediante reconexión.

Evita que abandonar voluntariamente y volver a ingresar se convierta en un mecanismo para obtener recursos adicionales.

No implementes una IA nueva para sustituir jugadores desconectados.

## 6. Control del profesor

Añade una opción sencilla:

`Allow late join`

Debe estar habilitada por defecto en partidas nuevas y poder modificarse durante una partida activa.

Deshabilitar Late Join debe impedir la incorporación de jugadores nuevos, pero nunca impedir la reconexión legítima de un jugador existente.

Cuando sea compatible con la interfaz actual, muestra:

- Connected players.
- Disconnected players.
- Available player slots.
- Match in progress.
- Late join enabled / disabled.

Reutiliza los mecanismos existentes de administración.

No reconstruyas completamente el panel del profesor.

Toda la interfaz visible debe permanecer en inglés.

## 7. Equipos y diplomacia

Conserva las reglas existentes de diplomacia.

En partidas con alianzas libres, el jugador nuevo comienza con las relaciones iniciales estándar.

En partidas con equipos fijos, implementa una asignación que respete la configuración del profesor y evite aumentar innecesariamente el desequilibrio entre equipos.

No permitas que una incorporación tardía modifique los equipos de jugadores existentes.

Documenta la política utilizada.

## 8. Compatibilidad online y protección de infraestructura

RESTRICCIÓN CRÍTICA:

El sistema online mediante túnel funciona correctamente y debe permanecer intacto.

No modificar:

- Infraestructura de túneles.
- Turn on online play.
- Proveedor del túnel.
- Configuración de GitHub Pages.
- Scripts de despliegue.
- Mecanismos de conexión LAN.
- Configuración de infraestructura.
- Scripts de distribución portable.

Los cambios estrictamente necesarios en mensajes de juego y gestión de sesiones deben ser conservadores y preferiblemente aditivos.

Comprueba la compatibilidad cliente-servidor, especialmente con el cliente actualmente publicado en GitHub Pages.

Si existe una incompatibilidad inevitable, documéntala y prepara una estrategia de publicación coordinada. No modifiques la infraestructura para resolverla.

No publiques, despliegues ni abras un túnel público automáticamente.

## 9. Rendimiento

Mide y compara, cuando sea posible:

- Tiempo de incorporación a partidas activas.
- Tamaño de los snapshots.
- Coste de serialización.
- Tiempo de reconexión.
- Memoria utilizada por las sesiones.
- Incorporación simultánea de jugadores.
- Comportamiento con 16 clientes simulados.

No cambies la frecuencia de simulación ni la lógica de combate.

Evita refactorizaciones generales del protocolo si no existe una mejora demostrable.

## 10. Pruebas obligatorias

Utiliza `--maxWorkers=2` para las comparaciones con la referencia estable.

Añade pruebas automatizadas que cubran:

- Ingreso normal antes de iniciar.
- Ingreso tardío después de iniciar.
- Ingreso durante una batalla.
- Ingreso tardío cuando hay espacio disponible.
- Ingreso cuando la sala está llena.
- Ingreso cuando no existe una posición válida.
- Posición reservada ocupada por otro jugador.
- Incorporaciones simultáneas.
- Desconexión y reconexión.
- Conservación de recursos, unidades y edificios.
- Reconexión con token inválido.
- Conexiones duplicadas.
- Intentos de apropiación de otra civilización.
- Jugadores eliminados que intentan reincorporarse.
- Niebla de guerra durante la sincronización inicial.
- Partidas con equipos fijos.
- Activación y desactivación de Late Join.
- Reconexión legítima con Late Join desactivado.
- Finalización de partida.
- Conexión LAN.
- Compatibilidad con los mecanismos online existentes.

Verifica que las 465 pruebas originales continúan funcionando, salvo pruebas cuyo comportamiento deba actualizarse justificadamente por la nueva funcionalidad.

No elimines pruebas para evitar fallos.

## 11. Coordinación con otros agentes

Claude trabaja simultáneamente en Battle Engine.

Antigravity trabaja en Performance, Art & UX.

No modifiques sus ramas ni worktrees.

No elimines la pausa táctica: Claude está encargado de ello.

No reorganices el HUD general, el centro de mando ni el motor gráfico: Antigravity está encargado de ello.

Limita los cambios de interfaz a ingreso, reconexión y administración de participantes.

Documenta cualquier cambio en archivos compartidos y contratos TypeScript.

## 12. Entrega

Actualiza `docs/MULTIPLAYER_UPGRADE_REPORT.md` con:

- Funcionalidades implementadas.
- Decisiones arquitectónicas.
- Política de asignación de posiciones.
- Política de reconexión.
- Cambios en mensajes compartidos.
- Archivos modificados.
- Pruebas nuevas.
- Resultados reales de las pruebas.
- Mediciones de rendimiento.
- Riesgos de integración.
- Compatibilidad online.
- Limitaciones pendientes.
- Procedimiento de verificación manual.

Realiza commits descriptivos en tu rama.

No hagas merge, push ni deploy.

Tienes autorización para implementar, probar y corregir todas las funcionalidades descritas dentro de tu área de responsabilidad.

Continúa con la implementación efectiva. No te detengas después de la planificación o de la auditoría, salvo que exista un bloqueo técnico real que no puedas resolver sin comprometer la versión estable.

L2 · 2026-12-07. Baseline 465/465; red 10/10; candidate full 481/481 after an isolated 7/7 tunnel rerun. Typecheck and build passed. Four original map fingerprints match. Independent verification of risk item 2 is in progress.

L3 · 2026-12-07. Independent risk item 2 verification passed 78/78 in a fresh scratch checkout; rejected admissions left room state, simulation, and seat count hashes unchanged. Browser and external Pages/tunnel checks remain pending. Scoped protected paths match the stable commit.

L4 · 2026-12-07. Implementation committed at c8bbef468a5268ac1af7ce5bc37e5df758f583e3. The high-risk receipt-review preflight returned immutable_review_transport_unsupported, mutation not started. Receipt mode stayed enabled. Source changes and independent evidence are complete.
