# Asset licences

Everything in `assets/` and `vendor/` can be redistributed with the game (for example on GitHub Pages).

| Path | What | Source | Licence |
|---|---|---|---|
| `assets/sky/sky_4k.jpg`, `sky_2k.jpg`, `sky_1k.jpg` | Photo sky (tonemapped, resized) | Poly Haven, "Kloofendal 48d Partly Cloudy (Pure Sky)" by Greg Zaal, https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 |
| `assets/ground/asphalt.webp` | Road surface | ambientCG "Asphalt031", https://ambientcg.com/a/Asphalt031 | CC0 |
| `assets/ground/sidewalk.webp` | Sidewalk concrete | ambientCG "Concrete034", https://ambientcg.com/a/Concrete034 | CC0 |
| `assets/city/*/` | Baked building models and textures (model.glb, color / normal / orm .webp) | Made for this project with the scripted Blender workbench in `blender/` (a copy of Chief's ship-design kit plus `blender/lib/citykit.py`). The facade materials are ambientCG photo textures, all CC0: Bricks085, Bricks105, Bricks066, Concrete034, Plaster001 | CC0 inputs; the models are this project's own work |
| `assets/people/body_m.glb`, `body_f.glb`, `*_lod1.glb`, `hand_src.glb` | People bodies (male / female, proportions corrected toward average adults), hair meshes, skin detail / normal textures, and animation clips (idle, walk, jog, sprint, punches, hits, knockback, death, get-up, kneel, phone, talk, fold-arms, carry ...) retargeted onto them | Quaternius "Universal Base Characters" (Standard, free), "Universal Animation Library" and "Universal Animation Library 2" (Standard), https://quaternius.com ; built by `tools/people/build_people.mjs` (an adapted copy of the Private Multiplayer Shooter's `tools/build_character.mjs`, same project owner); licence texts in `tools/people/src/*/License*.txt` | CC0 |
| `js/people/outfits.js`, `bodyfit.js`, `cosmetics.js` | Clothing kit (garments cut from the body and pushed out, runtime-generated) | Copied from the Private Multiplayer Shooter project (same owner), with spidey-vr changes; `js/people/items.js` adds the NYC items (NYPD uniform / cap / duty belt, ski mask, hood-up hoodie, striped burglar shirt, gloves, loot sack, bags, skirts ...) | Project's own code |
| `vendor/addons/libs/meshopt_decoder.module.js` | meshoptimizer decoder (for the compressed people GLBs) | https://github.com/zeux/meshoptimizer via three.js | MIT |
| `vendor/three.module.js`, `three.core.js`, `vendor/addons/**` | three.js r187 core, plus GLTFLoader, BufferGeometryUtils, SkeletonUtils, EffectComposer / RenderPass / UnrealBloomPass / OutputPass and their shaders | https://github.com/mrdoob/three.js | MIT (`vendor/LICENSE`) |

Street furniture and the far-away pedestrian figures are procedural geometry built in `index.html`. Sounds are
synthesised at runtime.

The photos in `reference/` are **not** game assets. They are Wikimedia Commons pictures used only for
side-by-side comparison. They carry their own licences (some CC BY-SA; see `reference/SOURCES.md`) and should
not be published with the game unless attributed accordingly.

**Meshy AI (not shipped).** `assets/meshy_raw/` holds Meshy text-to-3D / rigging / animation outputs from an early
people test (later replaced by the Quaternius route at the user's request). Assets generated with the user's paid
Meshy plan are owned by the paying user under Meshy's terms. They are not used by the game and should not be
published with it; `assets/meshy_raw/log.tsv` lists every task and its credits.
