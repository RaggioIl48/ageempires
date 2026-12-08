# HANDOFF - Audio pack v0.1 (T2A)

**Branch:** `audio-classroom-empires-t2a` (from `soldados-3d-0ad` @ e9eed81)
**Worktree:** `.worktrees/audio-t2a` (inside the main checkout, git-ignored via `.git/info/exclude`; the sandbox could not create the sibling `Age of empires-worktrees/` directory)
**Not done by design:** merge, push, deploy, any change to game/server/UI/events/`client/src/sound.ts`.

## Deliverables
1. Ambience: 5 loops - done
2. Combat: 40 effects - done
3. Music: 2 original themes - done
4. Roman voices: **spec only, recording PENDING** (no authorized tool, no Latinist validation)
5. `manifest.json` + `LICENSES.md` - done (schema is proposed; Claude's spec not found in repo)
6. Viewer `audio-pack/viewer/index.html` - done
7. Branch + commit + this handoff

## Integrator checklist
- [ ] **Human listening pass** (not auditioned by the author; programmatic checks only).
- [ ] Horns are loud (≈ -11 LUFS vs effects ≈ -21..-26): attenuate ~8 dB in the mixer.
- [ ] Prefer `.ogg` for loops (MP3 has padding gaps).
- [ ] Map `suggested_events` to real game events; existing `Sound` kinds: clash, block, arrow, charge, death, horn.
- [ ] Keep the procedural `sound.ts` as fallback until approved; add per-sound cooldown and voice cap (as `sound.ts` already does) because the effects have 2-4 variants each to rotate.
- [ ] Music tracks end on the tonic and are not loop-cut: crossfade at game level.
- [ ] Voices: Latinist review -> consenting actor -> drop files -> set `recording: ready` -> rebuild.

## Known limits
Synthesised audio (not recorded); bird calls are not real species; music is not an ancient reconstruction.

## Rebuild
See `audio-pack/README.md`. Requires Python venv with numpy+scipy and ffmpeg.
