# Sound packs: voices, music, ambience and effects (`ce-sound-pack/1`)

A pack is one JSON manifest plus local audio files. Without packs the game uses procedural
sounds, so every pack is optional. The validator is `client/src/audio/packs.ts`.

## Location

```
client/public/audio/
  packs/romans-voices.json
  voices/romans/select-1.mp3
  music/peace-1.mp3
```

Clip paths are relative to `client/public/audio/`. Absolute paths, `..`, URLs, `?`, `#` and
`%` are rejected: the game never fetches sound from another site.

## Manifest

| Field | Rule |
|---|---|
| `schema` | `"ce-sound-pack/1"` |
| `id` | unique; a pack with the same id replaces the previous one |
| `kind` | `voice`, `music`, `ambience` or `sfx` |
| `civilization` | voice packs: `romans`, `mongols`, `gauls`, `germans`, `visigoths`, `ostrogoths`, `vikings` |
| `language` | voice packs: BCP 47 tag of what is spoken |
| `credits` | id -> `{ author, license, source }` (see `LICENSES_AND_ASSETS.md`) |
| `cues` | cue name -> list of `{ file, credit, subtitle?, fallback?, gain? }` |

Non-voice clips can include a different safe relative `fallback` file for the same recording
when fetching or decoding the preferred encoding fails. A linear `gain` between 0 and 1
sets their recording trim before the category volume. Both fields are optional.

Complete example: [`example-voice-pack.json`](example-voice-pack.json).

## Cue names

| Kind | Cues |
|---|---|
| voice | `select`, `move`, `attack`, `hold`, `retreat` |
| music | `peace`, `alert`, `combat` |
| ambience | `day` |
| sfx | `clash`, `block`, `arrow`, `musket`, `cannon`, `charge`, `death`, `destroyed`, `horn`, `ability`, `rank`, `alertCity`, `alertUnits` |

## Voices

- The civilization of the **player** selects the pack. The browser language is never read.
- 2 to 4 variants per action; the same variant never plays twice in a row.
- Every clip needs an English subtitle (a translation of what is said). Subtitles are
  delivered even when voices are muted.
- A pack may be partial: missing actions are reported as warnings and use the placeholder.
- One line at a time. An order cuts off a selection line; retreat cuts off any line. A second
  order given while another order is being spoken shows its subtitle without audio.
- Only the player's civilization is downloaded.

Historical accuracy: several of these languages (Gaulish, Gothic, early Germanic) are only
partly attested. Have each script reviewed, and record in the credit `source` or in a note
beside the script what is reconstructed. Latin for Romans and Old Norse for Vikings are
better documented. No lines have been written or recorded yet.

## Technical targets

| Kind | Length | Channels | Loudness (approx.) | Size per file |
|---|---|---|---|---|
| voice | 0.4 to 1.5 s | mono | -16 LUFS | under 40 KB |
| sfx | under 1.5 s | mono (panned by the game) | -18 LUFS | under 40 KB |
| ambience | 20 to 60 s, seamless loop | mono or stereo | -28 LUFS | under 600 KB |
| music | 30 to 90 s, seamless loop | stereo | -23 LUFS | under 1.5 MB |

Format: MP3 plays everywhere. Ogg and WebM do not play in some Safari versions. MP3 adds a
short silence at the edges, so check loops by ear; use WAV or AAC (`.m4a`) if a seam is
audible. Whole-set budget suggestion: under 8 MB, for classroom Wi-Fi.

## Music behaviour

| State | Enters when | Leaves | Fade in |
|---|---|---|---|
| combat | your units or buildings are hurt, or fighting is heard in a battle you are part of | 8 s after the last signal | 1.2 s |
| alert | a march or declared war targets you, or you are in a battle | 12 s after the last signal | 2.5 s |
| peace | nothing of the above | | 5 s |

Spectators (teacher) react to the whole map. With several recordings for one state, the
first loaded track is used.

## Published T2A bundle

The game loads the array of three manifests at `client/public/audio/packs/t2a.json`.
Open `/audio/listen.html` on the candidate server to audition the files with their recording
trims. The viewer starts playback only after you choose a recording and press Play.

The peace and combat tracks and the forest ambience prefer Ogg with the matching MP3 as
a compatibility fallback. The alert state uses the existing procedural loop. The battle
pack adds a selection of collision, charge, defeat, collapse and horn effects. Existing
procedural effects cover other cues. The engine keeps its per-cue cooldowns and voice
limits. No historical voice recording is bundled. Gemini's [Roman voice specification](../../audio-pack/voices/roman_voices.json)
remains available for linguistic review and future recordings.

The supplied MP3 battle horn measured −11.5 LUFS with a −2.4 dBFS true peak. Its 0.40
recording multiplier measured −19.4 LUFS and −10.3 dBFS before other mixer levels.
The shipped bytes match the original CC0 recordings. These levels are a starting point
for listening review, including loop seams and the balance during crowded battles.
