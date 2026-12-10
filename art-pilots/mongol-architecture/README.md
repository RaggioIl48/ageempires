# Mongol steppe architecture

Original 3D buildings for the Mongols, replacing the European huts and tents (Tribal and Medieval
ages) and the Chinese Yuan pavilions (Industrial and Modern ages) that the Mongols showed before.

## Design

Steppe camps of the 12th-14th centuries, not walled towns:

- **Ger** on every building: felt over a lattice wall (khana), roof poles to a crown ring (toono),
  horse-hair rope bands, a painted door facing the camera side and the roof skirt in the team colour.
- **Ger-tergen**: the khan's ger carried on a wagon platform (Tribal town centre, ordu).
- **Tug standards**: white horse-hair for civil buildings, black for military ones, with a team pennant.
- Building identity comes from the yard: spear racks and dummies (barracks), *sur* leather targets
  (archery range), corral and hitching line with steppe horses (stable), carts and sacks (storehouse),
  felt awnings and caravan wagons (market), open forge (workshop), ovoo cairn with blue *khadag*
  scarves (monastery), raised lookout with a felt roof (tower), palisaded great camp (fortress).

Two tiers, chosen by era:

| Eras | Tier | Look |
| --- | --- | --- |
| 1 (Tribal) | `camp` | weathered tan felt, rope bands, wicker hurdles, small orange doors |
| 2-4 (Medieval on: the Mongol Empire) | `imperial` | white felt with lapis-blue bands and gold beads, timber terraces, palisades, gilded finials |

The team colour sits on the roof skirt, pennants, awnings and door panels (2-20 % of the opaque pixels).

## Pipeline

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python tools/art/mongol-architecture/build.py -- all
```

```powershell
node tools/art/mongol-architecture/pack.mjs
```

```powershell
node tools/art/mongol-architecture/install.mjs
```

```powershell
node tools/art/mongol-architecture/compare.mjs
```

1. `build.py` models each building (`-- <key> <tier> <samples>` renders one), saves the editable
   `.blend` to `source/` and renders the beauty pass and a holdout-occluded team mask with the game's
   isometric camera (`tools/art/roman-revamp/common.py`).
2. `pack.mjs` crops the renders, keeps the anchor on the footprint's ground centre, writes 2x sprites
   (`tiles` = 2 x footprint) to `exports/buildings/` and `manifest/buildings.pilot.json`.
3. `install.mjs` copies the sprites into `client/public/art/buildings/` and adds only `mongols...` map
   keys and the credit. `tools/art/build.mjs` and `tools/art/forts.mjs city` call it, so a full art
   rebuild keeps the camps.
4. `compare.mjs` draws the before/after sheet at the size the game uses (1x) and the team-colour sheet.

`server/test/mongol-architecture-art.test.ts` checks sources, sprite contract, masks, publication and
era mapping.
