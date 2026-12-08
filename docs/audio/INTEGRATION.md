# Integration contract

The completed T2A wiring is described in the [candidate handoff](T2A_CANDIDATE.md).
This contract records the audio-core delivery before it was connected to the T1 client.

The game talks to one class, `GameAudio` (`client/src/audio/gameAudio.ts`). Nothing below is
applied yet: these files belong to the T1 integration. Line numbers refer to `bffca13`.
No protocol or server change is needed for any sound.

## Create

```ts
const audio = new GameAudio({
  baseUrl: `${import.meta.env.BASE_URL}audio/`,
  onSubtitle: (s) => showSubtitle(s.text), // UI to be built
});
audio.bind(); // autoplay unlock + hidden-tab suspension; dispose() unbinds
for (const manifest of manifests) audio.addPack(manifest); // check result.errors
```

## Connection points

| Game moment | Where today | Call |
|---|---|---|
| `welcome` (join and every reconnection) | `game.ts` `handle`, `msg.t === 'welcome'` | `audio.startMatch({ you: state.you, civilization: state.spectator ? null : state.faction(state.you) })` |
| each `d` | `game.ts:195`, replaces `sound.onEvents` | `audio.onDelta(frame)` (below) |
| alert toast | `game.ts:211`, replaces `sound.playAlert` | `audio.onAlert(created.kind)` |
| selection | `game.ts:81` `input.onSelectionChange` | `audio.onSelect(own selected unit ids)` |
| orders | `net.ts` `command()`, the single exit for `input.ts` and `war.ts` | `audio.onOrder(cmd)` when `status === 'online'` |
| teacher pause | `main.ts` `case 'paused'` | `audio.setPaused(msg.paused)` |
| connection lost | the status callback passed to `new Net(…)` in `main.ts`, status `'offline'` | `audio.onDisconnect()` |
| match ended or left | `main.ts` `showEnd` and the exits that set `game.active = false` | `audio.endMatch()` |

Message order on (re)connection is `welcome`, full `d`, then `paused` if applicable, which
matches what `startMatch` and `onDelta` expect.

```ts
audio.onDelta({
  events: state.lastEvents,
  listener: {
    view: { cx: cam.cx, cy: cam.cy, w: cam.width / cam.zoom, h: cam.height / cam.zoom },
    isVisible: (x, y) => {
      if (!state.fog) return true;
      const tx = Math.floor(x), ty = Math.floor(y);
      return tx >= 0 && ty >= 0 && tx < state.size && ty < state.size && state.visible[ty * state.size + tx] === 1;
    },
  },
  damaged: state.lastDamaged.length > 0,
  marches: state.marches,
  battles: state.battles,
  pendingWars: state.pendingWars,
});
```

Use `state.visible` (visible now), **not** `state.seen()` (explored): explored tiles would
leak enemy activity.

## Replacing `sound.ts`

1. Point the Settings "Mute Sound" toggle and the `M` key at
   `audio.settings.setMuted('master', …)`; keep `M` ignoring text fields as today.
2. Add the five sliders and mutes to `settingsPanel.ts` using `CHANNELS`, `CHANNEL_LABELS`
   and `audio.settings` (`get`, `setVolume`, `setMuted`, `subscribe`).
3. Remove the `Sound` import and delete `sound.ts` in the same change, so nothing plays twice.

A saved `sound-muted` flag is honoured the first time.

## Other points

- `server/src/net/server.ts` `MIME` has no audio types. Add `.mp3`, `.ogg`, `.wav`, `.m4a`,
  `.webm` when files are added. Decoding works without it.
- Pack manifests are not discovered automatically: list them in the client or add an index file.
- Files are served with `Cache-Control: no-cache` plus ETag. Rename a file when it changes if
  the online (Pages) copy must refresh at once.
- Online play: audio files travel with the client build, not through the tunnel socket.
- `audio-demo.html` is not a build entry in `vite.config.ts`, so it is not published.

## Rules the integration must keep

1. Call `onOrder` once per command, never once per unit.
2. Pass only the player's **own** units to `onSelect`.
3. Never call a sound from data the screen would not show.
4. Add no network message for audio.
