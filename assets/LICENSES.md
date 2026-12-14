# Asset licences

Everything in `assets/` and `vendor/` can be redistributed with the game (for example on GitHub Pages).

| Path | What | Source | Licence |
|---|---|---|---|
| `assets/sky/sky_4k.jpg`, `sky_2k.jpg`, `sky_1k.jpg` | Photo sky (tonemapped, resized) | Poly Haven, "Kloofendal 48d Partly Cloudy (Pure Sky)" by Greg Zaal, https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 |
| `assets/ground/asphalt.webp` | Road surface | ambientCG "Asphalt031", https://ambientcg.com/a/Asphalt031 | CC0 |
| `assets/ground/sidewalk.webp` | Sidewalk concrete | ambientCG "Concrete034", https://ambientcg.com/a/Concrete034 | CC0 |
| `assets/city/*/` | Baked building models and textures (model.glb, color / normal / orm .webp) | Made for this project with the scripted Blender workbench in `blender/` (a copy of Chief's ship-design kit plus `blender/lib/citykit.py`). The facade materials are ambientCG photo textures, all CC0: Bricks085, Bricks105, Bricks066, Concrete034, Plaster001 | CC0 inputs; the models are this project's own work |
| `vendor/three.module.js`, `three.core.js`, `vendor/addons/**` | three.js r187 core, plus GLTFLoader, BufferGeometryUtils, SkeletonUtils, EffectComposer / RenderPass / UnrealBloomPass / OutputPass and their shaders | https://github.com/mrdoob/three.js | MIT (`vendor/LICENSE`) |

Street furniture, vehicles, pedestrians and thugs are procedural geometry built in `index.html`. Sounds are
synthesised at runtime.

The photos in `reference/` are **not** game assets. They are Wikimedia Commons pictures used only for
side-by-side comparison. They carry their own licences (some CC BY-SA; see `reference/SOURCES.md`) and should
not be published with the game unless attributed accordingly.
