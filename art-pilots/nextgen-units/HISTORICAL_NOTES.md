# Historical & Artistic Reference Sheets — Next-Generation Units (T3)

This document separates **documented historical facts**, **accepted academic reconstructions**, and **RTS artistic/readability decisions** for both pilot units. The two civilizations belong to distinct periods and regions and share zero equipment meshes or templates.

---

## 1. Viking Huscarl (`vikings/huscarl`) — Late Viking Age Heavy Infantry

**Period & Context**: Late 10th to 11th century Scandinavia and Anglo-Danish England (e.g., royal retinues of Sweyn Forkbeard, Cnut the Great, Harald Hardrada, and Harold Godwinson at Stamford Bridge and Hastings, 1066).

### Documented Historical Facts
- **Role**: *Húskarlar* ("house-men") were professional, paid household retainers and bodyguards of Scandinavian and Anglo-Danish kings and jarls, forming the disciplined heavy-infantry core of the shieldwall.
- **Primary Weapon — Broadaxe / Dane Axe**: Contemporary chronicles and the **Bayeux Tapestry** (c. 1070s) repeatedly depict huscarls wielding long-hafted two-handed broadaxes (Petersen Type M / Type L), capable of cleaving shields, mail, and cavalry mounts.
- **Helmet**: Conical iron **nasal helm** (such as the **Wenceslas / St. Wenceslas helmet**, Prague, and Bayeux Tapestry depictions), sometimes constructed as a **spangenhelm** with iron frame bands and brow/nasal guard. **No horns** were ever worn in combat.
- **Armor**: Knee-length riveted iron **mail hauberk (*byrnie*)** worn over a padded/wool tunic, with short or mid-length mail sleeves and a split hem for marching.

### Accepted Reconstructions
- **Shield Carriage with Two-Handed Axe**: Because swinging a long-hafted Dane axe requires both hands, huscarls either slung their large round lime/oak plank shield (with domed iron *umbo* boss and rawhide rim) over their back on a leather *guige* strap when advancing with the axe, or carried it on the forearm prior to engaging.
- **Legwear & Footwear**: Heavy wool trousers, woven wool calf-wraps (*winingas*), leather belt with iron/bronze fittings and utility pouch, and leather turnshoes / ankle boots.
- **Grooming & Dress**: Full beard/mustache; wool cloak or mantle fastened with bronze ring brooches.

### RTS Artistic & Readability Decisions
- **Broadened Dane Axe Blade & Shaft Thickness**: The Petersen Type M crescent blade and ash shaft are slightly heroized in thickness so the axe silhouette and two-handed overhead cleave remain unmistakable at 1× game zoom (`~35 px` figure height).
- **Slung Back Round Shield**: Placing the large round painted shield diagonally on the back preserves the iconic round-shield silhouette from side/rear angles while leaving both arms free for an authentic **two-handed diagonal axe cleave** (`attack`, `hit: 4`).
- **Team Color Placement**: Boldly integrated on the wool tunic skirt, forearm sleeves, diagonal shoulder sash, and painted round shield face — keeping metal armor and wood/leather realistic without turning the soldier into a monochrome plastic figure.

---

## 2. Mongol Horse Archer (`mongols/horse_archer`) — 12th–13th c. Steppe Cavalry

**Period & Context**: Late 12th to 13th century Mongol Empire (campaigns of Temüjin / Genghis Khan, Subutai, and Batu Khan across the Eurasian steppe).

### Documented Historical Facts
- **Mount — Mongolian Steppe Horse**: Compact, stocky, deep-chested steppe pony (~1.30–1.40m at the withers), prized for extreme endurance, thick neck/coat, and sure-footed agility.
- **Primary Weapon — Mongol Composite Recurve Bow**: Asymmetric reflex-recurve bow built from horn belly, wooden core, sinew backing, and rigid angled wooden *siyah* levers at the tips.
- **Archery Tack**: **Bowcase (*gorytos*)** on the left hip and a **quiver (*saadak*)** on the right hip holding arrows fletched with bird feathers (often carried points-up or fletching-up depending on quiver design; Mongol *qor* / open-top box quivers commonly displayed fletched ends upward for rapid draw).
- **Armor & Helmet**: **Lamellar cuirass** made of laced rectangular iron or hardened lacquered-leather plates over a belted **deel** (overlapping steppe wrap-coat), paired with a **conical iron Mongol helmet** featuring an upturned brow brim/fur trim, finial spike with horsehair tuft, and padded/lamellar neck and cheek guards (*aventail*).
- **Tactics**: Mounted skirmishing and **shooting at a full gallop** (including the famous *Parthian shot* and encirclement maneuvers).

### Accepted Reconstructions
- **Horse Tack**: High-cantle and high-pommel wooden Mongol saddle, leather girth, iron stirrups (enabling the archer to stand/absorb gallop shock while aiming), leather bridle with bit rings, and a protective **felt/wool shabrack (saddle blanket)** draped over the flanks.
- **Clothing**: Fur-trimmed *deel* collar and cuffs, sash waist-belt, leather riding boots seated forward in the stirrups.

### RTS Artistic & Readability Decisions
- **Articulated 3-Segment Horse Limbs & True Gaits**: Instead of sliding a rigid horse statue, all four legs use 3-segment articulation with a **2-beat diagonal trot** (`walk`) and a **4-beat asymmetric gallop** (`run` & `charge`), calibrated via `stride.mjs` so hoof stances track ground motion.
- **Shooting on the Move (`charge` animation)**: Dedicated 12-frame galloping archery cycle (`hit: 7`) compatible with `client/src/art.ts` `firingOnTheMove`, showing the rider twisting slightly to draw and loose the recurve bow while the horse is in mid-gallop.
- **Contrasting Bow Tips & Fletching**: Pale birch *siyah* tips and crisp white arrow fletching ensure the bow draw and arrow release read cleanly at 1× game scale against darker lamellar armor and steppe terrain.
- **Team Color Placement**: Integrated into the draped saddle shabrack, *deel* wrap skirt/lapel/sleeves, and helmet crest tuft so faction ownership reads instantly from every one of the 8 isometric angles.
