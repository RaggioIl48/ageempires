# Classroom Empires T2A: audio core

Isolated, modular client-side audio system. Branch `feature/audio-core` from `bffca13`, worktree `Age of empires-worktrees/audio-core`.
Delivery: local work-unit commits only (no merge, push, deploy or PR). Test runner: `npx vitest run`; types: `npx tsc --noEmit`.

## Specs

- S1 "Primero inspecciona el audio existente." "Determina qué funciona, qué puede reutilizarse y qué hace falta." "No elimines mecanismos actuales sin justificarlo."
- S2 Categories: "Master Volume", "Music", "Ambience", "Sound Effects", "Unit Voices". "Cada categoría tendrá control de volumen independiente y opción de silencio."
- S3 "sonidos cortos, ambientes en bucle, música de fondo, prioridades entre efectos, limitación de sonidos simultáneos y reproducción condicionada por eventos reales del juego."
- S4 "cada civilización tenga su propio paquete de voces, con variantes para seleccionar unidades, moverlas, atacar, mantener posición y retirarse." "Las voces deben corresponder a la civilización, no al idioma del navegador. Los subtítulos podrán aparecer en inglés."
- S5 "transiciones suaves entre música de paz, alerta y combate, sin depender de mensajes de red adicionales."
- S6 "El audio debe funcionar principalmente en el cliente." "No agregues transmisión de música o sonidos por WebSocket."
- S7 "Respeta niebla de guerra y visibilidad: ningún sonido debe revelar información que el jugador no tiene autorización para conocer."
- S8 "Evita reproducir sonidos por cada soldado individual cuando varias unidades ejecuten la misma orden; utiliza agrupación y límites para evitar saturación."
- S9 "Inicializa o reanuda AudioContext de forma compatible, después de una interacción del usuario. Maneja correctamente pausa, cierre, reconexión y pestañas inactivas."
- S10 Isolation: "No modifiques todavía el menú Settings compartido ni conectes todos los eventos del juego". "No modifiques Cloudflare, puerto 8080, PIN, sesiones, reconexión ni infraestructura online." Do not touch Codex's integration or the official version. "No instales dependencias innecesarias."
- S11 Deliverables: "Núcleo modular de audio", "Pruebas automatizadas", "Demostración funcional", "Especificación para paquetes de voces, música y ambiente", "Contrato de integración con los eventos del juego", "Documentación de licencias y manejo de recursos", "Rama, commit y handoff".

## Tasks

Route: all inline (single behavior chain, no parallel units). One independent verifier at the end (risk item 4: async ordering).

- [x] T1 Engine: settings, buses, scheduler (priority/limits), lifecycle. S2 S3 S9. Commit d4a420a
- [x] T2 Assets, pack manifests, civilization voices. S4 S6 S8. Commit 78f33e2
- [x] T3 Game event adapter, fog rules, adaptive music, facade. S3 S5 S6 S7 S8. Commits b1c912f, 9f5fc3a, 0c5e153
- [x] T4 Demo page, verified in a browser. S11. Commit a0caf9c
- [x] T5 Docs: audit, pack spec, integration contract, licences, handoff. S1 S10 S11. Commits 767eeb7, 197c834

## Log

- L1 (2026-12-07) Request (verbatim excerpt of the T2A brief): "Preparar un sistema de audio completo, modular y ligero que permita incorporar sonidos ambientales, voces históricas, música y efectos de batalla." "Implementa el núcleo de audio como módulo independiente, con pruebas y un visor o página de demostración." "No hagas merge, push ni despliegue." The brief explicitly authorizes implementation.
- L2 Baseline at `bffca13`: `tsc --noEmit` clean; vitest 575 passed, 1 failed: `server/test/art.test.ts` atlas test times out at 5000 ms (took 9.5 s). Pre-existing.
- L3 Codex's integration branch (`46ba4c1`) edits `client/index.html`, `debugPanel.ts`, `game.ts`, `graphics.ts`, `main.ts`, `perf.ts`, `settingsPanel.ts`, `style.css`. This branch must not touch any of them, nor `sound.ts`.
- L4 Findings in current audio (`client/src/sound.ts`): synthesized SFX with positional volume/pan, per-kind throttle, 14-voice cap, compressor, M mute (`sound-muted`). A shot is sent when either end is visible (`server/src/net/sync.ts` `visibleEvent`) but is placed at its origin; `gain` events reach every player; `battles` are public.
- L5 RED observed before GREEN for each unit (missing modules, then 3 and 4 failing tests for the later fixes). Final: vitest 644 passed, tsc clean, vite build ok.
- L6 Native review assessment after commits 1-3: medium, review not due (under_budget). Not reassessed as high.
- L7 Independent verifier (risk item 4, async ordering): one blocker, failed recordings not refetched after reconnection. Fixed in 0c5e153; the verifier's probe passes (P1-P3). S1-S8, S10, S11 met.
- L8 Next step: integration after T1, following docs/audio/INTEGRATION.md. Not verified: Safari/mobile, real match, listening judgement.

Risk: item 4 (async asset loading and context resume/suspend ordering).
