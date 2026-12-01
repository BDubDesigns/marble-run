# Marble Run

A low-poly 3D marble run. Tap DROP, watch a marble roll down a chunky
flat-shaded track with a banked curve and a spiral funnel, and land in the
catcher. Best time is saved on your device.

## Run locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000 in a browser. No build step. Three.js is
vendored in the repo (`three.module.min.js`, version 0.160.0), so the game
works offline.

Live site: https://bdubdesigns.github.io/marble-run/
