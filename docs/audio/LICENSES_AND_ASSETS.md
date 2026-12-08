# Licences and asset handling

## Current state

This branch adds **no audio files**. Effects, placeholder music, ambience and voice tones are
computed in the browser by code in this repository, which is released under CC0 1.0 (`LICENSE`).

## Allowed licences

| Licence | Obligations |
|---|---|
| CC0-1.0 | none; still record author and origin |
| CC-BY-3.0 / 4.0 | credit author, link source and licence, say if changed |
| CC-BY-SA-3.0 / 4.0 | as above, and adaptations keep the same licence |

Rejected by the validator: non-commercial (NC), no-derivatives (ND), "royalty free" sites
with their own terms, and anything without a stated licence. Never use audio extracted from
commercial games. AI-generated audio needs the provider's terms checked first; do not label
it CC0 without that.

## Adding a file

1. Confirm the licence on the original page.
2. Put the file under `client/public/audio/`.
3. Add its credit to the pack manifest (`source` is mandatory except for CC0).
4. Add the same entry to `client/public/audio/CREDITS.txt`, with what was changed (trim,
   loudness, format).
5. Show these credits in the in-game credits screen (`client/src/credits.ts`). Required
   before publishing any CC-BY or CC-BY-SA file; not built yet.

## Recorded voices

- Get written permission from each performer to publish under the chosen licence.
- For minors (students), written consent of a parent or guardian and the school is needed
  first; do not store their names in the manifest without it. Adult performers avoid this.

## Resource handling

- Files are fetched from the game's own origin only, decoded once and cached in memory.
- A failed file is not retried until the next reconnection; the procedural sound covers it.
- Playback never waits for a download, so nothing sounds late.
- Only the player's voice pack is loaded. Music, ambience and effects load after the first
  gesture. Decoded audio uses about 10 MB per stereo minute: keep music loops short.
