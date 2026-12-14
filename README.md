# spidey-vr2: city layout blockout

This is only the city layout, built from plain flat-coloured boxes. There is no swinging yet. The layout is based on Untangled's map (see LAYOUT.md).

## View it
- Desktop: serve this folder over http, e.g. `python -m http.server 8000` here, then open http://localhost:8000/ .
  Click to mouse-look. WASD flies, Q/E go down/up, Shift is fast. Keys 1-7 jump to views
  (top, aerial, fall, canyon, street, park, rooftop). `?view=canyon&hud=0` opens a view directly.
- Quest: the page needs https (GitHub Pages works, and so does any https tunnel). Press "Enter VR".
  Left stick flies, right stick X snap-turns and right stick Y goes down/up, grip or trigger flies fast, A/B jump to the next/previous view.
- It uses relative paths only (`./vendor/three.module.js`, three r187), so it works under a GitHub Pages subpath.

## Files
- `index.html`: seeded generator plus hand-placed landmarks. Everything is one InstancedMesh plus the land/water planes (5 draw calls).
- `LAYOUT.md`: what Untangled's map looks like, with sources. `CRITIQUE.md`: the review rounds.
- `reference/`: Untangled screenshots and video frames, for comparison only and never shipped. `reference/compare/`: side-by-side images.
- `shots/`: headless screenshots (r0..r3). `tools/vmshots.ps1`: re-takes them in ForemanBox.
