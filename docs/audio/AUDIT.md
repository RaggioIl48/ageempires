# Existing audio (inspected at `bffca13`)

All current audio is `client/src/sound.ts`. There are no audio files in the repository.

## What works

| Mechanism | Detail |
|---|---|
| Procedural effects | clash, shield block, arrow, charge, death, battle horn, two alert chimes |
| Positional mix | quieter and panned off screen, silent beyond 2.2 half-screens |
| Anti-saturation | minimum gap per kind, 14 simultaneous voices, compressor |
| Autoplay | context created and resumed on `pointerdown` / `keydown` |
| Mute | `M` key and Settings toggle, persisted in `localStorage['sound-muted']` |
| Alerts | `game.ts` calls `playAlert` when `CombatAlertTracker` raises a toast |

## What is reused

- The recipes for clash, block, arrow, charge, death, horn and alerts (`client/src/audio/synth.ts`).
- The positional formula and per-kind gaps (`client/src/audio/gameEvents.ts`).
- The compressor settings, the 14 effect voices, and the saved mute flag.

## What was missing

- Separate volumes and mutes for music, ambience, effects and voices.
- Music, ambience, loops, recorded files, unit voices.
- Priorities: when full, a horn lost against arrows.
- Hidden-tab suspension, disposal (listeners were never removed), reconnection handling.
- No sound for muskets, cannons, building destruction, abilities or promotions.

## Fog of war: a leak in the current code

The server sends a `shot` when **either** end is visible (`server/src/net/sync.ts`,
`visibleEvent`), and `sound.ts` places it at the origin. An arrow fired from the fog is
panned toward the hidden archer. The new mapper places it where it lands and drops hidden
gunfire. The current game keeps the old behaviour until the integration happens.

Also: `gain` events reach every player; the new mapper ignores them. Battle views are
public to all players, so the horn for any new battle is kept, without position.

## Why `sound.ts` is still there

It is imported by `game.ts` and the Settings panel, both shared with the integration in
progress. Removing it belongs to the integration step (see `INTEGRATION.md`). Until then the
new module is not imported by the game, so nothing plays twice.

One intentional change when it is replaced: the single master level of 0.55 becomes
adjustable channels (default master 80 %, effects 70 %, which is about the same 0.56).
