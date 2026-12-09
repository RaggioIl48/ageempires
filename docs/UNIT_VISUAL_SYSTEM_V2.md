# Unit Visual System 2.0

Presentation-only upgrade of how soldiers move, fight and read on the battlefield, plus the sprite
contract new unit art plugs into. Branch `feature/unit-visual-system-v2`, based on `a73b038` (the
official version after the T2A promotion). Nothing is merged, pushed or deployed.

**The server is untouched.** `git diff a73b038 --name-only` lists no file under `server/src`, `shared`,
`scripts`, `client/public/art`, no `.bat`, and none of the network, tunnel or audio code. Damage,
statistics, combat results, the protocol and the fog of war are exactly as they were.

## What the player sees now

| Before | Now |
| --- | --- |
| Legs changed phase every time the speed changed: the walk "jumped" and feet slid. | The walk cycle is accumulated, never recomputed from the clock, and driven by the ground actually drawn, so planted feet stay planted. |
| The gait followed the newest server tick while the body is drawn one tick behind, so the legs started and stopped before the body did. | The gait is derived from the drawn position, with hysteresis (starts at 0.35 tiles/s, stops at 0.15) and a short arrival ease. |
| Soldiers jittered their heading on every step and in crowds. | The heading is averaged over two steps only when they agree within 60°; a real turn is followed at once. |
| Every missile was an arrow; stone engines exploded like cannons. | Thrown axes tumble, javelins and bolts fly flat, stones are grey rocks with dust, shells and bullets are unchanged. Each one sticks (or not) where it lands. |
| A shot did not turn the archer toward the target. | A ranged soldier that just fired turns to his target (only when the shot can be matched to a visible shooter within 0.6 tiles). |
| Weapons stayed raised after a fight, and the swing was cut short when the target died. | Stale hit timers are dropped and the follow-through is finished before returning to idle. |
| Bodies were drawn under every unit while still falling, at a snapped angle. | Falling bodies sort by depth with the living and keep the angle they were drawn at; landed ones go to the ground layer. |
| Foot soldiers at high quality got the long shadow of a horse. | Only riders get it; everyone gets a darker contact core under the feet. |
| Nothing told an enemy soldier from an ally at normal zoom except a tiny banner. | Another player's soldiers carry a thin ground ring (solid red = enemy, dashed green = ally, dotted yellow = peace); the regiment standard is edged the same way. Hidden at far zoom and for the watching teacher. |
| The selection ring was one thin line that could get lost on light ground. | It has a dark under-stroke. The facing chevron of a selected regiment too. |
| A routing regiment waved one white flag per soldier. | The regiment banner already turns white; only one soldier in four waves his own (all of them when alone or selected). |
| The interpolation clock (`drawClock`) survived a reconnect, so the first frames after it could be drawn against a stale timeline. | `welcome` resets it, with the gait and the swing timers. |

Morale and fatigue were already shown on the regiment standard (bars, the wavering pulse, the low
stamina `!`, the white banner). They stay as they were: more marks would only add clutter.

## How it works

All of it lives in the client.

- `client/src/unitAnim.ts`: `stepGait` (moving or not, speed, odometer from the drawn position),
  `advanceCycle` and `cycleFrame` (the accumulated walk/run/charge cycle, distance-driven when the
  sheet declares a stride, time-driven otherwise, never faster than 3× its natural cadence).
- `client/src/motion.ts`: `headingDelta`. `client/src/attackSync.ts`: `swingStillRecovering`.
- `client/src/state.ts`: matches a shot with its shooter, steady headings, corpse face, reconnect reset.
- `client/src/projectiles.ts`: `projectileFor`, `flightArc`, `tumbleAngle`, `sticks`, drawing of each look.
- `client/src/unitMarks.ts`: `relationMark`, `shadowStyle`, `showsRoutFlag` (pure rules).
- `client/src/render.ts` and `client/src/art.ts`: where they are applied. Ground rings are batched
  into one stroked path per relation, never one per soldier.

### Fog of war

Nothing here can reveal a hidden enemy. Rings and flags are drawn only for units the server sent
(the server already filters them by vision). A shot is matched to a shooter only among units the
client knows; an unseen shooter, a tower, or an ambiguous match keeps the generic arrow, and the
shooter is never guessed.

## Sprite contract

New unit art plugs in through a manifest, without touching the renderer. The shape is
`client/src/spriteContract.ts` (`Manifest`, `SheetMeta`, `AnimMeta`); the checks are `validateSheets`.

```jsonc
{
  "v": 1,
  "sheets": {
    "vikings-berserker-3d": {
      "file": "units/vikings-berserker-3d.png", "lo": "units/vikings-berserker-3d.lo.png", // lo: optional half-size copy
      "scale": 0.4,        // world px per sheet px
      "o": "oga8",         // row order S, SE, E, NE, N, NW, W, SW ('lpc4' = N, W, S, E)
      "maskY": 1080,       // first sheet row used by team-colour crops
      "credits": ["…"], "license": "CC-BY-4.0",
      "projectile": "axe", // optional: arrow | javelin | axe | bolt | bullet | shell | stone
      "anims": { "idle": { … }, "walk": { … }, "run": { … }, "attack": { … }, "die": { … } }
    }
  },
  "units": { "vikings/axe_thrower": "vikings-berserker-3d" }   // 'faction/type', or '*/type' for any faction
}
```

Each animation: `w`, `h` (cell), `n` (frames per direction), `d` (8 for `oga8`), `ax`, `ay`
(anchor: the point of the cell drawn on the unit's position, between the feet), `fps`, `loop`;
optional `hit` (the frame where the blow, thrust or release lands: required for a good `attack` and
`charge`), `st` (stride in tiles per cycle, from `tools/art/stride.mjs`: keeps the feet from sliding),
`r` (trimmed atlas, 6 numbers per frame) and `m` (team-colour crops, 6 numbers per frame, empty if none).

Animation names the renderer uses: `idle`, `walk` (required); `run` (infantry sprint and gallop),
`attack`, `die`; `charge` (riders striking at a gallop); `chop`, `farm`, `mine`, `build` (workers).
An animation that is missing falls back to `idle`: the unit never disappears, but it does look
wrong, which the checker reports as a warning.

Check a manifest before plugging it in:

```powershell
npm run check:sheets                                          # the official manifest
npm run check:sheets -- client/public/art/experimental/units.json
```

Errors (exit code 1) are what would break or misdraw the renderer: missing `idle` or `walk`, bad `scale`,
`oga8` with `d` other than 8 or 1, `hit` outside the animation, `r` or `m` of the wrong length, frames or
team crops outside the image or above `maskY`, images missing or over 8192 px, unknown faction or unit,
a unit bound to a sheet that is not in the manifest. Warnings are visible gaps: no `die`, `run`, `charge`
(cavalry), `st` or `hit`, no team colour mask, no credits or licence, a `projectile` the unit cannot use,
or an id that would replace an official sheet.

### Plugging in Gemini's units without replacing the official art

`art/experimental/units.json` (same shape, git-ignored) is read by `loadArt()` and wins over the
official sheet for the units it names, only if its image has loaded; if the image fails, the official
sheet is used. So new units can be tried live and the official manifests stay as they are until the
art is approved. Use ids that do not exist in `units.json`, or the checker warns that you are replacing a sheet.
`units` must be present, even if empty.

The official manifest passes with **0 errors**. Its warnings are the known gaps of the old art:
siege engines and vehicles have no `die` or `st`, the war chariot no `run`, the Germanic axe thrower
walk has no `st`.

## Before / after demo

`client/anim-demo.html` runs the real server simulation in the page and feeds the real client state
through the real sync code, so two versions of the client see exactly the same battle. Scenes:
`soldier` (eight directions, walk and run, new order mid-stride), `ranged`, `battle` (regiments and an
ally), `retreat`, `groups` (several groups at normal zoom), `reconnect` (3 s without connection, then
welcome and snapshot). `?quality=low|medium|high|cycle` exercises the graphics tiers, including the
automatic switch.

```powershell
node tools/anim-compare.mjs                       # both versions side by side: http://127.0.0.1:5182/anim-compare.html
node tools/anim-compare.mjs --capture=docs/unit-visuals-v2     # screenshots, videos, frame times
node tools/anim-compare.mjs --bench=5 --capture=docs/unit-visuals-v2   # drawing cost, alternating rounds
```

The baseline (`a73b038`, or `--baseline=<commit>`) is extracted with `git archive` into
`.anim-baseline/` and removed on exit. Ports 5181, 5182, never 8080. Evidence: `docs/unit-visuals-v2/`
(side-by-side JPEGs, left = before, right = after; the `.webm` videos are regenerated, not committed).

## Verification

- **Tests:** 80 files, 725 tests pass (the baseline had 677 in 76 files; +48 in four new files:
  `unit-motion`, `unit-projectiles`, `unit-marks`, `sprite-contract`). `tsc --noEmit` is clean and
  `vite build` succeeds. The contract test also runs the checker against the whole official manifest.
  One flake was seen and recorded: `tunnel.test.ts` once failed on a timing assertion, and
  `net.test.ts` ("through a tunnel/proxy… the teacher PIN IS required") once failed in a full run;
  both passed alone (3 times) and in the next full runs. This branch changes nothing under `server`
  or `shared`, so they are load-sensitive tests, not regressions of this work.
- **Live match (not the demo):** a real server on port 8095 (`DEMO_ARMY=4`), one student in headless
  Chrome through the real join screen, another over WebSocket, fog of war on. The armies advanced,
  made contact and fought for about 25 s at 60 FPS with no console error and no server error;
  rings appear only on enemy units that are in sight, the Sacred Hill and the fog render as before,
  and reloading the page mid-battle put the student back in the game (`live-match-*.jpg`).
  Port 8080 and the running official game were not touched.
- **Before/after scenes:** six scenes, side by side, all coherent after the change (`*.jpg`).
  The axes, javelins and bolts are readable at game zoom, the sides tell apart at normal zoom, and
  the reconnect scene resumes cleanly after 3 s without connection.
- **Drawing cost** (`frame-cost.json`; 600 consecutive frames per run, 5 alternating runs, median; CPU
  side only, headless Chrome on one development machine):

| Scene | Quality | Before | After |
| --- | --- | --- | --- |
| battle, 65 units | high | 2.5 ms | 2.2 ms |
| battle, 65 units | low | 0.6 ms | 0.9 ms |
| groups, 90 units | high | 2.5 ms | 2.7 ms |
| groups, 90 units | low | 1.9 ms | 2.0 ms |
| ranged, 28 units | high | 0.5 ms | 0.5 ms |
| ranged, 28 units | low | 0.4 ms | 0.5 ms |

  At high quality the difference is inside the noise (-12 % to +8 %). **Registered regression:** at the
  low tier the new ground rings and the extra stroke on selected units cost about 0.1 to 0.3 ms per
  frame (a few percent of a 16.7 ms frame); it is not perceptible, but it is real. The first
  wall-clock benchmark (`tools/bench-chrome.mjs`, `preview.html?scene=1`) varied by 2x between runs of
  the *same* build on this machine, so it could not show anything and its numbers are not quoted.
  Rasterization time (the GPU side) is not measured by this method.
- **Not verified:** automatic graphics quality switching in a long live match (the demo's
  `quality=cycle` mode switches tiers every 4 s and draws without errors, but only the demo ran it);
  low-end school hardware; the video files were recorded but not watched.

## Known limits and risks

- A horse archer that shoots while galloping keeps facing its movement direction: it needs a sprite
  that turns the torso.
- Units whose sheet declares no stride (a few vehicles and one Germanic walk) use a time-driven cycle:
  stable, but not tied to the ground.
- A shot from a tower or an unseen shooter stays a generic arrow, on purpose (fog of war).
- Ground rings add one stroked path per relation per frame; at far zoom (< 0.65) they are skipped.
- The animation viewer (`client/anim-demo.html`, `anim-compare.html`) is development-only: it is not
  in the Vite build inputs and is not published.
- Not checked: low-end school hardware. The measurements are from one development machine.

Risk: none of items 1 to 5 (client only; the optional `projectile` field is additive). Item 6 applies in part:
the look of the result is checked with captures and a live match, not with pixel tests.
