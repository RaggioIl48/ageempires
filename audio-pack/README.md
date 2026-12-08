# Classroom Empires - Audio Pack v0.1 (T2A / Gemini)

First sound library for Classroom Empires, produced in isolation. **It does not touch the game, server, UI, events or existing `client/src/sound.ts`.** Nothing is wired in; the integrator decides.

## What is here
| Path | Content |
|---|---|
| `assets/ambience/` | 5 seamless loops: forest, river, village, forge, open field |
| `assets/combat/` | 40 effects: sword clash (4), shield (3), swing (2), body fall (3), arrow shot/flyby/hit flesh/hit wood (3 each) + volley, march & run loops, 3 single steps, cavalry gallop loop + charge + snort, building hit wood/stone (3 each) + collapse, horns: alert / retreat / rally |
| `assets/music/` | 2 original themes: `mus_peace_pax_in_agris` (~80 s), `mus_conflict_sub_signis` (~75 s) |
| `voices/roman_voices.json` | Latin command spec (6 orders): text, translation, IPA, source, period, certainty. **No audio: recording pending** (see below) |
| `manifest.json` | Machine-readable index: duration, bytes, sample rate, LUFS, peak, loop flag, licence, provenance, suggested game events |
| `viewer/index.html` | Standalone listener (open directly; no server needed) |
| `src/` | Reproducible generator (`build_pack.py`) |
| `LICENSES.md` | Licences and attributions (everything CC0, generated) |

Every asset ships as `.ogg` (Vorbis) and `.mp3`. Total ~4.2 MiB ogg / ~4 MiB mp3.

## Listen
Open `viewer/index.html` in a modern browser.

## Rebuild
```
python -m venv .venv-audio && .venv-audio/Scripts/pip install -r requirements.txt
.venv-audio/Scripts/python src/build_pack.py     # needs ffmpeg + ffprobe on PATH
```
Output is deterministic (per-asset seeds). `build/` (WAV masters) and `.venv-audio/` are git-ignored; the generator is the source.

## Levels
Ambience beds ≈ -26 dBFS RMS (sit under the game); effects peak at -2 dBFS; music ≈ -19 dBFS RMS. Measured values are in the manifest.

## Honest limitations
- All sound is synthesised, not recorded. It is clean and consistent but less organic than real foley. Treat it as a solid v0.1 placeholder-plus; individual clips may deserve replacement with licensed recordings later.
- I could not audition the audio (no listening device in this session). Levels, durations, loop continuity and file integrity were verified programmatically only. **A human listening pass is required before integration.**
- Loops are seamless in Ogg. MP3 adds encoder padding: prefer Ogg for loops.
- Music is not a reconstruction of ancient Roman music.

## Roman voices - status: specification only
No authorized Latin voice recording tool or validated TTS was available, and the phrases/pronunciation have not been checked by a Latinist, so **no voice files were produced** and none are claimed. `voices/roman_voices.json` documents the six commands (Adsum / Signa ferte / Signa inferte / Consistite / Receptui canite / Ad signa), with certainty grades and direction for a performer. Passage citations still need to be confirmed against primary texts.

## Manifest schema
Claude's playback spec was not found in the repository (searched client/shared/docs). `manifest.json` uses a proposed `classroom-empires/audio-manifest@1` schema; adapt fields as needed. `suggested_events` includes hints mapped to the existing sound kinds (`clash`, `block`, `arrow`, `charge`, `death`, `horn`) plus new ones.
