# spidey-vr2: city layout blockout

This is only the city layout, built from plain flat-coloured boxes. There is no swinging yet. The layout is based on Untangled's map (see LAYOUT.md).

## View it
- Desktop: serve this folder over http, e.g. `python -m http.server 8000` here, then open http://localhost:8000/ .
  Click to mouse-look. WASD flies (20 m/s), Q/E go down/up, Shift is fast (60 m/s). Keys 1-8 jump to views
  (street, mid, canyon, rooftop, park, fall, aerial, top). `?view=canyon&hud=0` opens a view directly.
- Quest: the page needs https (GitHub Pages works, and so does any https tunnel). Press "Enter VR" (you start at street level, true 1:1 scale).
  Left stick flies (20 m/s), right stick X snap-turns and right stick Y goes down/up, grip or trigger flies fast (60 m/s), A/B jump to the next/previous view.
- It uses relative paths only (`./vendor/three.module.js`, three r187), so it works under a GitHub Pages subpath.

## Files
- `index.html`: seeded generator plus hand-placed landmarks. Everything is one InstancedMesh plus the land/water planes (5-8 draw calls).
- `LAYOUT.md`: what Untangled's map looks like, with sources. `CRITIQUE.md`: the review rounds.
- `reference/`: Untangled screenshots and video frames, for comparison only and never shipped. `reference/compare/`: side-by-side images.
- `shots/`: headless screenshots (r0..r4). `tools/vmshots.ps1 -Tag r4`: re-takes them in ForemanBox (server on port 8199, stopped with `fuser -k`).
  `tools/anchors.mjs`: lists street spots with no 150 m+ building within 60 m.
