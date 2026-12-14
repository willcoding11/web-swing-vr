# WEB SLINGER VR (prototype)

A WebXR web-swinging and combo-fighting prototype inspired by **Untangled** (Rigged Games) and the big Spider-Man
games. It runs in the **Meta Quest Browser** with no install, and has a desktop mode for testing with a mouse and
keyboard. See `DESIGN.md` for the research, mechanics, move list and tuning, and `CRITIQUE.md` for the two
review-and-fix rounds.

```
spidey-vr/
  index.html        the whole game (three.js module + import map)
  vendor/           three.js r187 + addons (GLTF loader, bloom), MIT licence - no internet needed
  assets/           baked buildings (assets/city/<name>/), sky, ground textures; licences in assets/LICENSES.md
  blender/          scripted Blender building kit + designs + bake/export tools (see "Rebuilding the buildings")
  reference/        real NYC photos used for the look critique (not shipped) + compare/ side-by-sides
  serve.ps1         Windows: local web server on port 8080
  serve_https.py    optional: HTTPS on your LAN (for Quest without a cable)
  shots/            screenshots from the automated test runs (final-*.png = showcase shots)
```

All paths are relative, so the folder works from a sub-path such as `https://<user>.github.io/<repo>/`.

## Graphics quality

The start screen has **High / Medium / Low (Quest)**. The choice is remembered (localStorage) and can also be forced
with `?q=high`, `?q=med` or `?q=low` in the URL. Standalone headsets (Quest/Pico browsers) start on **Low**.

| | Low (Quest default) | Medium | High (desktop default) |
|---|---|---|---|
| Building textures / shading | 1k, Lambert | 1k + normal maps, PBR + sky reflections | 2k, PBR + sky reflections |
| Sun shadows | off | 1024 map, 55 m around you | 2048 map, 85 m around you |
| Detailed buildings within | 60 m | 85 m | 110 m |
| Street props drawn within | 75 m | 110 m | 150 m |
| Cars / pedestrians | 40 / 70 | 64 / 130 | 96 / 200 |
| Haze starts / full at | 170 / 560 m | 230 / 760 m | 280 / 900 m |
| Bloom | off | off | on (desktop only, never in VR) |

Showcase scenes for close-up review: `?showcase=props`, `?showcase=cars`, `?showcase=people` (then click Play on Desktop).

## Rebuilding the buildings (optional)

Needs the Blender 4.5 copy that ships with Chief's workbench (`..\..\Chief\ship-design\tools\blender\blender.exe`;
nothing in Chief's folders is modified). From `spidey-vr\`:

```
python blender/city.py render midrise_red --views front34,street   # renders -> blender/renders/<name>/
python blender/city.py bake midrise_red --res 2048                  # bake   -> blender/bake/<name>/
python blender/tools/export_assets.py                               # WebP + GLB -> assets/city/<name>/
```

## Why you need a server (not double-clicking the file)

Browsers block ES modules on `file://`, and **WebXR (the "Enter VR" button) only works on `https://` or on
`http://localhost`**. So serve the folder, then open it in a way that counts as localhost or https.

## Run on the PC (desktop test mode)

1. Install Python 3 if you don't have it (python.org).
2. In this folder, right-click `serve.ps1` > *Run with PowerShell* (or in PowerShell: `.\serve.ps1`).
   If PowerShell refuses to run scripts: `powershell -ExecutionPolicy Bypass -File .\serve.ps1`
3. Open http://localhost:8080 in Chrome/Edge/Firefox and click **Play on Desktop**.

Desktop keys: mouse look (click to lock), **LMB/RMB** (or **Z/X**) = left/right web, **WASD** move, **Space** jump,
**Shift** yank (tap it while holding a building web, then let go of the web = yank-launch; on a thug web = yank him; both webs on a thug: Shift zip kick, G web slam, Shift+A/D throw), **P** pause / progress, **Q/E** punch, **R** uppercut, **G** ground slam, **F** web-shot,
**H** shows the key help again (it is visible for the first 5 s of play).

## Run on the Meta Quest

### Option A - USB cable + adb reverse (easiest, works with plain http)
1. Turn on Developer Mode for the headset (Meta Horizon phone app > Devices > Developer Mode). That needs a free
   Meta developer account.
2. Install `adb` (Android platform-tools from developer.android.com, or SideQuest, which bundles it).
3. Plug the Quest into the PC and accept the "Allow USB debugging" prompt in the headset.
4. On the PC: run `.\serve.ps1`, then in another terminal: `adb reverse tcp:8080 tcp:8080`
5. In the headset open the **Meta Quest Browser** and go to **http://localhost:8080**, then press **Enter VR**.
   (Because of `adb reverse`, "localhost" on the Quest is your PC, so WebXR is allowed.)

### Option B - free static hosting (no cable, works anywhere)
Upload the whole folder (including `vendor/`) to any HTTPS static host and open the URL on the Quest:
- **GitHub Pages:** create a repo, push the folder, then Settings > Pages > deploy from the branch. You get `https://<user>.github.io/<repo>/`.
- **Netlify Drop:** drag the folder onto https://app.netlify.com/drop.
(Nothing has been published for you. These are just the steps.)

### Option C - HTTPS on your home network (no cable, no hosting)
1. Make a self-signed certificate once (Git for Windows includes openssl):
   `openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout key.pem -out cert.pem -subj "/CN=spidey-vr"`
2. `python serve_https.py`, then on the Quest open `https://<PC-LAN-IP>:8443` and accept the certificate warning
   (Advanced > Proceed). Allow Python through Windows Firewall on private networks if asked.

## Quest controls

| Input | Action |
|---|---|
| Trigger (hold) | shoot / hold a web from that hand; release to fling |
| Grip | **yank** a webbed thug to you |
| Pull your hand back while webbed | Untangled-style hand-over-hand pull = more speed |
| Yank a webbed hand toward you, then let go | **yank-launch** the way you yanked (both hands = stronger) |
| Both webs on one thug | pull = zip kick, yank down = web slam, apart = swing throw |
| Left wrist to your face | progress panel; **X** pauses |
| Thumbstick click | web-shot (stuns and wraps a thug) |
| Left stick / A | run, steer in the air, climb walls / jump, wall-jump |
| Right stick | snap turn |
| Fast punch / upward swing / both fists down | punch / uppercut launcher / ground slam |

Minimal UI: during play the only HUD is a small combo count while a combo is running (on the left wrist in VR),
one short move-name popup per hit, a subtle aim ring, and a red screen-edge flash when you take damage.

## The city
Seven baked building types: red and tan brick walk-ups, a stucco corner shop, a slim concrete tower, a 1970s office,
an art-deco tower and a glass skyscraper. They are placed with random rotation, height and tint on a 10x10 block grid
and surrounded by low-detail filler blocks out to the haze. The streets have:
- working traffic lights and walk signals on a 24 s cycle
- cars, taxis, SUVs, vans and buses that follow the lanes, turn, queue at red lights and stop for people. Landing on
  a car stops it and bounces you.
- pedestrians who walk the sidewalks, wait for WALK, cross, and run with their hands up when a fight starts
- lamps, trash cans, hydrants, mailboxes, newspaper boxes, benches, bus shelters, subway entrances, trees in pits,
  manholes, storm drains and worn crosswalks.

## Comfort warning
Swinging is fast (up to about 150 km/h). There is no comfort vignette (removed on request). Play standing in a clear space, and stop if you
feel queasy. Punch with your arms, not your whole body, and mind the walls and furniture around you.

## Known limits of the prototype
- Only tested in an emulator (IWER) and in desktop mode. Real Quest feel, haptics and frame rate are unverified (see `CRITIQUE.md`).
- Collisions use simple boxes per building. Rooftop clutter, parapets, street props and pedestrians are visual only.
  Sidewalks are drawn 12 cm high, but physics treats the ground as flat.
- Missions, street crimes and progression: see `MISSIONS.md` (progress is saved in localStorage).
- No hand tracking (controllers only), no multiplayer, no sound files (all sounds are synthesized live).

## Rebuilding the vehicles (optional)

Bodies come from Meshy image-to-3D (reference photos in `reference/cars/`, raw outputs in `assets/meshy_raw/cars/`, not shipped);
`blender/veh.py` scales them to the real dimensions in `blender/designs/vehicles.py`, cuts out the Meshy wheels, adds real-geometry
wheels (`blender/lib/wheelgen.py`), decimates (about 8-10k tris + a 1.1-1.5k LOD1), bakes 1K PBR maps and paints the lamp / glass / paint masks:

```
python blender/veh.py all sedan          # build + tex + render (shots/v2-car-sedan-*.png) + export -> assets/cars/sedan/
python blender/tools/compare_vehicle.py  # reference photo vs render sheets -> reference/cars/compare/
```
