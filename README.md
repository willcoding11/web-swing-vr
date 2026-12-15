# spidey-vr2: city layout blockout

This is only the city layout, built from plain flat-coloured boxes. There is no swinging yet. The layout is based on Untangled's map (see LAYOUT.md).

## Layout presets (compare them in the headset)
Three street/height layouts are built from the same seed and the same island, parks, highways, inlet, pier/stadium and landmarks.
Switching rebuilds the city live (about 5-30 ms) and shows a label such as "Layout B: Middle" for about 2 s.
- **A: Open**: round-3 spacing (avenues 44-54 m, blocks 150-220 x 90-110 m) with taller buildings.
- **B: Middle** (default): avenues 35-40 m, side streets 22-26 m, blocks ~140 x 85 m. Downtown cluster of 250-450 m towers,
  midtown 100-200 m, lower 40-90 m edges on water and parks, extra plazas between the clusters.
- **C: Dense**: round 4 exactly as it was (avenues 25-30 m, blocks 110 x 70 m, mostly 80-250 m with ~100 towers of 300-500 m).

Switch with the **left controller X button** in VR, the **P key** on desktop, or open with `?layout=a`, `?layout=b` or `?layout=c`.

## View it
- Desktop: serve this folder over http, e.g. `python -m http.server 8000` here, then open http://localhost:8000/ .
  Click to mouse-look. WASD flies where you look (18 m/s), Q/E go down/up, Shift is fast (x3). P cycles the layout.
  Keys 1-8 jump to views (street, mid, canyon, rooftop, park, fall, aerial, top). `?view=canyon&hud=0` opens a view directly.
- Quest: the page needs https (GitHub Pages works, and so does any https tunnel). Press "Enter VR" (you start at street level, true 1:1 scale).

| VR control | What it does |
|---|---|
| Left stick | Fly where your head looks (look up and push forward to climb). Left/right strafes. 18 m/s. |
| Right stick left/right | Smooth turn, 90 deg/s (eases in and out). Up/down does nothing. |
| Either trigger (hold) | Fast, x3 (54 m/s) |
| Either grip (hold) | Slow, x0.3 (5.4 m/s) for fine positioning |
| A / B (right) | Next / previous viewpoint |
| X (left) | Next layout preset (A, B, C) |

  Starts and stops are smoothed (about 95% of the target speed after 0.25 s, the same when you let go). Your eye never
  goes below 1.7 m above the street. There is no other collision.
- It uses relative paths only (`./vendor/three.module.js`, three r187), so it works under a GitHub Pages subpath.

## Files
- `index.html`: seeded generator (`generate(preset)`) plus hand-placed landmarks. Everything is one InstancedMesh plus the land/water planes (6-8 draw calls).
  Test hooks: `window.__city.setLayout('a')`, `.nextLayout()`, `.anchorCheck(100)`, `.fly` (the fly model: `flyStep`, `FLY`, `state()`).
- `LAYOUT.md`: what Untangled's map looks like, with sources, and the preset numbers. `CRITIQUE.md`: the review rounds.
- `reference/`: Untangled screenshots and video frames, for comparison only and never shipped. `reference/compare/`: side-by-side images.
- `shots/`: headless screenshots (r0..r5). `tools/r5.ps1`: syncs to ForemanBox and runs `tools/r5.mjs` there (street/aerial/top shots
  of every preset, live switching, fly-model checks, and an emulated Quest 3 (IWER) check of the VR controls). Server on port 8199,
  stopped with `fuser -k`. `tools/vmshots.ps1 -Tag rN`: the older per-view shots. `tools/anchors.mjs`: lists street spots with no
  150 m+ building within 60 m.
