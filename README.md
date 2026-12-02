# Marble Run

A low-poly 3D marble run. Build a track from a tray of pieces, drop a
marble, watch it roll. Puzzle levels with time-based stars, plus a
Practice board (the original fixed track) for just watching it roll.

Level 1: First Gap. Start with corners, straight tubes, and a piece
with a hole in it. The same layout always produces the same result:
fixed-timestep sim, no randomness in the physics. Infinite free
retries, stars by run time, never by attempt count.

## Run locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000 in a browser. No build step. Three.js is
vendored in the repo (`three.module.min.js`, version 0.160.0), so the game
works offline.

Live site: https://bdubdesigns.github.io/marble-run/

## Modules

SSOT and modular, no magic numbers. Each fact lives in exactly one
canonical place:

- `config.js` — tuning constants and the palette.
- `pieces.js` — piece definitions and path geometry.
- `levels.js` — level data, the Practice board, and validation.
- `sim.js` — the deterministic sim (pure math, no THREE, no DOM).
- `render.js` — the Three.js scene.
- `audio.js` — synthesized sounds and haptics.
- `ui.js` — the DOM layer.
- `game.js` — the orchestrator.
- `index.html` — markup and stylesheet only.

Adding a level is adding data in `levels.js`. See DESIGN.md.
