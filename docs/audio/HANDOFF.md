# Handoff: audio core (T2A)

Branch `feature/audio-core`, from `bffca13`. Local commits only: nothing merged, pushed or
deployed. Only new files were added; no existing file changed and no dependency was added.

## What is here

| Path | Content |
|---|---|
| `client/src/audio/` | the module; entry point `gameAudio.ts` |
| `client/audio-demo.html` | demo page (development server only) |
| `server/test/audio-*.ts` | tests and a Web Audio double |
| `docs/audio/` | [audit](AUDIT.md), [pack spec](SOUND_PACKS.md), [integration contract](INTEGRATION.md), [licences](LICENSES_AND_ASSETS.md), example manifest |

## Run

```
npm ci
npx vitest run
npx tsc --noEmit
npm run dev:client      # then open /audio-demo.html
```

## Verified

- `vitest`: 644 passed. `tsc --noEmit`: clean. `vite build`: succeeds.
- Browser (built-in pane): unlock on click, loops audible, mutes silent, fogged events
  silent, music peace/alert/combat and back, hidden tab suspends, voice during pause,
  reconnection. Every procedural recipe renders a signal offline.
- Independent review found one blocker (failed recordings not fetched again after a
  reconnection). Fixed in `0c5e153`; its reproduction now passes.

## Not done or not verified

- The game does not use the module yet: `sound.ts` is untouched. Follow `INTEGRATION.md`
  after T1.
- No recordings of voices, music or ambience. Everything audible is procedural; voices are
  tones with English subtitles.
- Nobody has judged the sound by ear: levels were checked by measurement only.
- Not tried on Safari, phones or tablets, or in a real multiplayer match.
- No Settings sliders, subtitle UI or audio credits screen (integration work).
- A file request still in flight at the moment of a reconnection, which then fails, is only
  retried at the following reconnection.

## Merge notes

No conflicts are expected: all paths are new. The T1 integration edits `game.ts`, `main.ts`
and `settingsPanel.ts`, so re-check the line numbers in `INTEGRATION.md` before applying it.
