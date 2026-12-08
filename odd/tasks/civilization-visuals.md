# Classroom Empires T1: historical fidelity of the seven civilizations
Branch feature/civilization-visuals, from bffca13 (contains e7e0a2e and 9a94b27) · single-pr, local commits only · Vitest, TypeScript, Vite

## Specs

- S1 — “Mejorar la correspondencia entre cada civilización y sus edificios, soldados, generales, armas y características visuales. Revisa las siete facciones: Romanos, Mongoles, Galos, Germanos, Visigodos, Ostrogodos y Vikingos. Determina qué recursos actuales representan adecuadamente su cultura y periodo histórico, cuáles son sustitutos genéricos y cuáles resultan claramente anacrónicos. Analiza también las diferencias entre épocas.”
- S2 — “Empieza por los errores más evidentes, especialmente el Centro Urbano romano representado con arquitectura medieval de madera. Revisa también las unidades que utilizan sustitutos de otras culturas. Corrige las asignaciones cuando ya exista un recurso compatible, apropiado y con licencia válida.”
- S3 — “Conserva el equilibrio militar y las estadísticas existentes.” “No reemplaces un edificio por otro de peor calidad solo para corregir su apariencia cultural.”
- S4 — “Crea `docs/CIVILIZATIONS_VISUAL_AUDIT.md` con una matriz de civilizaciones, épocas, edificios, unidades, recursos utilizados, licencias y prioridades de reemplazo. Incluye una propuesta clara de dirección artística para cada facción, respetando un estilo isométrico común, siluetas reconocibles y legibilidad durante las batallas. Clasifica las mejoras entre las que pueden implementarse ahora con los recursos existentes y las que requieren nuevos modelos o sprites.”
- S5 — “Gemini desarrollará un paquete visual romano independiente. No edites sus nuevos archivos ni intentes integrar recursos que todavía no han sido entregados.”
- S6 — “No alteres Canvas 2D, WebSockets, servidor, reglas de combate, Cloudflare, el iniciador ni las autorizaciones. No modifiques sprites existentes sin necesidad. Verifica compatibilidad de licencias y conserva los créditos requeridos.”
- S7 — “Usa referencias históricas fiables para justificar los cambios más importantes.”
- S8 — “ENTREGABLES: Matriz de las siete civilizaciones, correcciones comprobables dentro del juego, comparaciones visuales, recursos pendientes, estado de licencias, pruebas, rama, commit y handoff.” “No hagas merge, push ni despliegue. No modifiques la versión oficial ni los archivos del otro agente.”

## Tasks

- T1 · S2, S3, S6 · inline · buildings: reassign existing sprites (generator + manifest + test) · done · 2f638bc
- T2 · S2, S3, S6 · inline · units: re-render only mismatched sheets from cached 0 A.D. models · done · e5e32a4
- T3 · S1, S4, S7 · inline · audit document, references, before/after images · done · 22ed4f8
- T4 · S8 · inline · in-game check, full tests, handoff · done · this commit

## Log

L1 — User request (2026-12-07), verbatim specs quoted above. Role: “diseñador de juegos de estrategia histórica e ingeniero de TypeScript”.
L2 — Baseline at bffca13: 576/576 tests (65 files, --maxWorkers=2), typecheck clean. gentle-ai CLI not on PATH, so no native review assessment.
L3 — No downloads: renders use only the 0 A.D. cache already present in the main checkout (read-only). Anything not cached is listed as pending.
L4 — tools/art/contact.mjs (audit sheets) was written before this file; recorded here for honesty.
L5 — T1: RED 7 failed / 1 passed; GREEN for the 3 building tests after `forts.mjs city romans|germans|vikings` with downloads blocked. Only the germans/vikings house PNGs changed on disk. Checked on a contact sheet.
L6 — T2: RED 5 failed (recipes), GREEN 18/18 art tests. 13 sheets re-rendered with downloads blocked; frame counts, hit frames and unit mapping unchanged. Rejected after looking: kush_axe_twohanded (reads as a spear) and the Gaulish javelinist body for the Viking archer (trouser texture not cached).
L7 — T3: docs/CIVILIZATIONS_VISUAL_AUDIT.md + docs/img/civ-audit. Matrix extracted from the manifests and recipes, not from memory. References read as search summaries only (stated in the doc).
L8 — T4: 584/584 tests (67 files), typecheck and vite build clean. Own server on port 8095 (8080 was in use, left untouched): Roman Town Center seen in the Tribal age, no console errors, 31 touched images load, viewer checked for huscarl and Viking knight. Germans and Vikings houses checked on contact sheets only. Differential: 13 of 81 recipes changed, exactly the re-rendered ones. Risk: none (art, art tooling, tests and docs). No merge, push or deploy.
L9 — Pending: Visigoth town centre needs a 0 A.D. download (ask first); axe projectile needs a render change; new models listed in the audit.
L10 — User (2026-12-07), verbatim: “Claude, no descargues por ahora el centro cívico íbero para los visigodos. Prefiero que el Centro Urbano visigodo tenga una identidad histórica propia, inspirada en construcciones de los siglos VI–VII, especialmente Recópolis y la arquitectura hispanovisigoda. Registra esta necesidad en la auditoría como recurso pendiente para una próxima entrega artística. Conserva tus commits actuales y no modifiques más la rama T1.” Supersedes the download item of L9. Recorded on docs/visigoth-town-center so that feature/civilization-visuals stays at b50b523.
