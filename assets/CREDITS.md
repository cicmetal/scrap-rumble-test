# Asset credits

Every file in this folder is free to use in a commercial game.

| Files | Source | Author | License |
|---|---|---|---|
| `tex/metal_plate_*` | [Poly Haven: Metal Plate](https://polyhaven.com/a/metal_plate) | Poly Haven | CC0 (public domain) |
| `tex/metal_plate_02_*` (colour map turned light cool grey) | [Poly Haven: Metal Plate 02](https://polyhaven.com/a/metal_plate_02) | Poly Haven | CC0 (public domain) |
| `tex/rusty_corrugated_iron_*` | [Poly Haven: Rusty Corrugated Iron](https://polyhaven.com/a/rusty_corrugated_iron) | Poly Haven | CC0 (public domain) |
| `tex/rusty_metal_02_*` | [Poly Haven: Rusty Metal 02](https://polyhaven.com/a/rusty_metal_02) | Poly Haven | CC0 (public domain) |
| `tex/bark_brown_02_*` | [Poly Haven: Bark Brown 02](https://polyhaven.com/a/bark_brown_02) | Rob Tuytel (Poly Haven) | CC0 (public domain) |
| `tex/forest_leaves_02_*` | [Poly Haven: Forest Leaves 02](https://polyhaven.com/a/forest_leaves_02) | Rob Tuytel (Poly Haven) | CC0 (public domain) |
| `tex/leafy_grass_*` | [Poly Haven: Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni (Poly Haven) | CC0 (public domain) |
| `tex/snow_02_*` | [Poly Haven: Snow 02](https://polyhaven.com/a/snow_02) | Rob Tuytel (Poly Haven) | CC0 (public domain) |
| `tex/rock_face_03_*` (colour map turned cool grey) | [Poly Haven: Rock Face 03](https://polyhaven.com/a/rock_face_03) | Dario Barresi, Rico Cilliers (Poly Haven) | CC0 (public domain) |
| `tex/coast_sand_01_*` | [Poly Haven: Coast Sand 01](https://polyhaven.com/a/coast_sand_01) | Poly Haven | CC0 (public domain) |
| `tex/wood_planks_*` | [Poly Haven: Wood Planks](https://polyhaven.com/a/wood_planks) | Poly Haven | CC0 (public domain) |
| `tex/weathered_planks_*` | [Poly Haven: Weathered Planks](https://polyhaven.com/a/weathered_planks) | Poly Haven | CC0 (public domain) |
| `models/jungle.gltf.json`, `models/clockwood.gltf.json`, `models/rescue.gltf.json`, `models/foundry.gltf.json`, `models/shipyard.gltf.json`, `models/powerplant.gltf.json`, `models/flagship.gltf.json`, `models/temple.gltf.json`, `models/digsite.gltf.json`, `models/arcade.gltf.json`, `models/lab.gltf.json`, `models/garden.gltf.json`, `models/mirrors.gltf.json`, `models/magyard.gltf.json`, `models/toybox.gltf.json`, `models/arena.gltf.json`, `models/core.gltf.json` (the power core, `tools/blender/power_core.py`) | made for this game in Blender from code (`tools/blender`) | | owned |
| `fonts/bungee-latin.woff2` | [Google Fonts: Bungee](https://fonts.google.com/specimen/Bungee) | David Jonathan Ross | SIL Open Font License 1.1 |
| `sfx/impactPunch_*` | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | Kenney (kenney.nl) | CC0 (public domain) |
| `sfx/lowFrequency_explosion_*`, `sfx/thrusterFire_*` | [Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds) | Kenney (kenney.nl) | CC0 (public domain) |
| `sfx/mw_*` | [100 CC0 metal and wood SFX](https://opengameart.org/content/100-cc0-metal-and-wood-sfx) | rubberduck (OpenGameArt) | CC0 (public domain) |
| `sfx/bh_*` | [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) | rubberduck (OpenGameArt) | CC0 (public domain) |
| `sfx/sf_*` | [60 CC0 Sci-Fi SFX](https://opengameart.org/content/60-cc0-sci-fi-sfx) | rubberduck (OpenGameArt) | CC0 (public domain) |
| `sfx/rv_*` (resampled to 22 kHz mono, trimmed) | [Robot Voice Pack](https://opengameart.org/content/robot-voice-pack) | Cough-E (OpenGameArt) | CC0 (public domain) |
| `sfx/click_001`, `sfx/confirmation_*`, `sfx/glitch_*` | [Interface Sounds](https://kenney.nl/assets/interface-sounds) | Kenney (kenney.nl) | CC0 (public domain) |
| `sfx/voice_*` | [Voiceover Pack (Fighter)](https://kenney.nl/assets/voiceover-pack-fighter) | Kenney (kenney.nl) | CC0 (public domain) |
| `ui/*` | [UI Pack (Sci-Fi)](https://kenney.nl/assets/ui-pack-sci-fi) | Kenney (kenney.nl) | CC0 (public domain) |
| `models/bots/*` | made for this game in Blender from code (`tools/blender`) | | owned |
| `models/bosses/*`, `models/kingdom.gltf.json` | made for this game in Blender from code (`tools/blender`, the Junk King and his castle: `kingdom.py`) | | owned |
| `fx/*` (lightning, energy field, streaks, glows: the power core and goal effects) | rendered for this game in Blender from code (`tools/blender/fx_textures.py`) | | owned |
| `arenas/*` (the Versus arena cards' pictures) | shot from the game's own 3D view (`tools/arena-pictures.js`) | | owned |
| `music/*` | made by the developer with Suno (Pro plan: commercial use allowed) | | owned |

The models are glTF stored as JSON (`.gltf.json`) so any web host serves them, compressed with gltfpack (meshopt;
meshoptimizer by Arseny Kapoulkine, MIT licence). The game reads them with three.js (MIT) and the meshoptimizer decoder
(MIT), both loaded from the jsDelivr / cdnjs CDNs, not shipped in this folder. Online play uses Poki's networking library
(@poki/netlib, ISC licence), loaded from jsDelivr when somebody opens the online screen.
CC0 needs no credit (Kenney appreciates one). The Open Font License lets the font ship with the game; it only
can't be sold on its own.
