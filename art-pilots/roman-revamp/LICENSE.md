# Licensing & Attribution — Roman Visual Overhaul Pilot

All 3D models, materials, animations, scripts, rendered sprite sheets, and comparison scenes created in this pilot package (`tools/art/roman-revamp/` and `art-pilots/roman-revamp/`) are **100% original procedural works** created specifically for Classroom Empires.

- **Third-party assets included**: None. Zero external textures, models, rigs, or AI-generated images of uncertain provenance are used in the pilot exports.
- **Pilot Source & Export License**: **CC0 1.0 Universal (Public Domain Dedication)** (`https://creativecommons.org/publicdomain/zero/1.0/`).
- **Compatibility with Classroom Empires**:
  - Compatible with the repository's CC0 codebase (`LICENSE`).
  - Compatible with `client/public/art/` combined sprite-sheet distribution (`CC-BY-SA 4.0` via `tools/art/licenses.mjs`, which accepts `CC0` in `ALLOWED` and `OUTPUT_LICENSES`).

## Official `credits.json` Entry for Integration

```json
{
  "packs": {
    "ce-roman-pilot": {
      "title": "Classroom Empires Roman Visual Overhaul Pilot",
      "url": "https://creativecommons.org/publicdomain/zero/1.0/"
    }
  },
  "items": {
    "ce:roman-pilot": {
      "pack": "ce-roman-pilot",
      "title": "Classroom Empires Roman Overhaul Pilot (original 3D assets)",
      "authors": ["Classroom Empires Technical Art Team"],
      "licenses": ["CC0"],
      "urls": ["https://creativecommons.org/publicdomain/zero/1.0/"],
      "notes": "Original procedural 3D Roman buildings and animated 8-direction soldiers modeled and rendered with Blender 5.2 Cycles."
    }
  }
}
```

Note: The comparison artifacts (`comparison.html` and screenshots in `comparisons/`) reference existing official assets from `client/public/art/` side-by-side solely for visual evaluation; those official assets retain their existing `CC-BY-SA 3.0` / `CC-BY-SA 4.0` attributions documented in `client/public/art/LICENSE.txt` and `client/public/art/credits.json`.
