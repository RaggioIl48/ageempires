# Classroom Empires T2A audio candidate

This candidate extends T1 `2a46ada` on `codex/classroom-empires-t2a-integration`. It preserves Claude’s audio core `6b926f2` and Gemini’s procedural pack `e3199ed`. The final code tested in Chrome is `d8120c1`. The local tag `classroom-empires-t2a-candidate` adds this handoff and its evidence.

## Listen and play

Run the candidate in its own PowerShell window.

```powershell
Set-Location -LiteralPath 'C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-t2a-integration\Age of empires'
npm.cmd run build
$env:PORT = '18081'
$env:STUDENT_SITE = ''
$env:AUTO_TUNNEL = '0'
npm.cmd start
```

Open [the listening room](http://localhost:18081/audio/listen.html), choose a clip, and press Play. Repeat the forest ambience, Pax in agris and Sub signis to hear the joins. Compare the trimmed battle horn with other effects at the same listening level. The viewer uses the same published assets and per-clip trim as the game. Its controls, decode, and playback were checked in Chrome. Human listening approval is still pending.

For an in-game listen, create a room at [the teacher panel](http://localhost:18081/teacher) and join from two browser windows at [the player entry](http://localhost:18081/). Listen while building, moving infantry and fighting. In Settings, adjust Master Volume, Music, Ambience, Sound Effects and Unit Voices. Each has an independent mute. **M** toggles master mute outside text entry and **F3** remains the diagnostics shortcut. The FPS & Latency preference stays in Settings.

## Audio and credits

- Peace uses Pax in agris, combat uses Sub signis and alert uses Claude’s procedural music. The forest loop plays underneath. Ogg is preferred for all three published loops, with MP3 as decode or fetch fallback. A single mixer keeps the existing procedural effects where the published catalog has no match.
- Recorded effects cover sword clashes, shield blocks, a cavalry charge, body falls, a building collapse and a battle horn. The horn trim is `0.40`, equivalent to −7.96 dB before the channel and master gains. FFmpeg measured −19.4 LUFS and −10.3 dBFS true peak after that trim on the published source, before the rest of the mix. Per-cue aggregation, cooldowns, priority, compressor and voice caps limit overlapping effects.
- All 15 published files match their CC0 sources byte for byte, including fallback encodings. The catalog adapts only the selected cues to the game schema. Gemini’s original package and provenance remain in Git. [Published catalog](../../client/public/audio/packs/t2a.json) · [Original credits](../../audio-pack/LICENSES.md)
- English command subtitles and technical voice-pack support are active. The present sounds for unit commands are labeled as provisional tones. Historical Roman recordings await linguistic review and a recorded performance. [Roman voice specification](../../audio-pack/voices/roman_voices.json)

## Fog of war

Audio processes server-delivered events after applying each match update. The server can send both coordinates of a projectile when either is visible, so the audio listener confirms its chosen endpoint independently using synchronized own and allied sight. Incoming arrows can sound at a confirmed visible arrival. Hidden musket and cannon launches stay silent. Own damage alerts and public battle horns remain playable and centered. The conservative sight calculation can omit effects at uncertain visibility boundaries. Server simulation, protocol, permissions and WebSocket transport are unchanged. [Visibility audit](AUDIT.md)

## Verification

- **Automated** · TypeScript and Vite production build passed. Vitest passed **677 tests in 76 files**, including audio packs and controls, audio lifecycle, fog, network, reconnect, art and civilizations. All **3 launcher tests** passed. A focused RED/GREEN probe verified that an in-flight catalog failure retries after welcome. Another probe covered asset retries and disposal while a preferred fetch was pending.
- **Two-player match** · Chrome on the built client and a second local WebSocket participant played a fog-enabled match against the actual server. UI-issued construction and group movement reached the server. Music and ambience remained active during construction. One group order generated one English movement subtitle. The run observed scheduled crossfades into alert and combat, a recorded combat effect, all five gains and mutes, and one AudioContext. The browser visibility event suspended and resumed the real context. The FPS/ms HUD showed `59 FPS · 61 ms` in the final isolated run, and the Roman Town Center, legionary and triarius resources loaded. The run recorded zero console errors.
- **Reconnect and LAN** · The client returned to the same player after a socket close and fetched the audio file whose first request was deliberately failed by the local test harness. Live RTT resumed. The test covered teacher PIN, room start and close, and confirmed HTTP and WebSocket via this computer’s LAN address.
- **Independent check** · The visibility and lifecycle review confirmed the endpoint and alert rules, the reconnect correction, the 15 source hashes and the unchanged protected files. Native receipt review stopped at preflight because the immutable transport was unavailable.

[Settings](t2a-evidence/settings.png) · [Construction](t2a-evidence/construction.png) · [Movement](t2a-evidence/movement.png) · [Alert](t2a-evidence/alert.png) · [Combat](t2a-evidence/combat.png) · [Disconnected](t2a-evidence/disconnected.png) · [Reconnected](t2a-evidence/reconnected.png) · [Listening room](t2a-evidence/listening-room.png) · [Playback observations](t2a-evidence/playback-observed.json)

## Official version and rollback

The official worktree still points to `bffca13`. The local checks found no listener on its 8080 port and no active Quick Tunnel. T2A made no change to the official worktree, launcher, shortcuts, PIN, tokens, transport or publishing scripts. Public Cloudflare/WSS and LAN from a second physical device require a separate verification session. Promotion also awaits a human listening pass.

To back out of the trial, close only the candidate PowerShell process with Ctrl+C. The verified T1 tag `classroom-empires-t1-candidate` still points to `2a46ada`. If a future promotion fails, restore the pre-promotion revision at the existing official path in the approved window, then verify its build identity and WebSocket before sharing any link. [Official promotion and rollback plan](../OFFICIAL_VERSION_CLEANUP_PLAN.md)
