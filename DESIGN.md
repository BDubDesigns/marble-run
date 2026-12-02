# Marble Run — Design

## Concept

A low-poly 3D marble run. One big DROP button, one marble, gravity, and
juice. Deliberately LOW-poly and flat-shaded: the style is the abstraction,
so there is nothing to compare against reality. The fun comes from physics
and simple interactions, not from rendering something real.

This game exists because the realistic-3D pencil sharpener never felt right.
Realistic 3D is the hardest thing to fake: everyone knows what a real object
looks like, so every flaw reads. Chunky flat shapes have no such problem.

## Hard rule: 2D plane, one fixed z

All track pieces and the marble live in a 2D plane (x across, y down) at
one exact z depth. The game is rendered in 3D with a slightly angled camera
so you see thickness and depth, but NOTHING varies in z. Think wall-mounted
marble run / vertical pegboard, not a free 3D snake. No banked 3D curves,
no spiral descending in z. A funnel is a flat funnel shape in the XY plane.

## Hard rule: determinism

The same layout must always produce the same result. Fixed-timestep
simulation (1/120 s steps, accumulator, never variable dt), no frame-rate
dependence, no unseeded randomness anywhere in the physics. Marble color is
random per drop, but color never affects the outcome. A player who builds a
layout, runs it, tweaks one piece, and re-runs must get a reproducible
result for the unchanged parts. Run time is counted in sim steps, so it is
identical on every device.

## Game shape

- **Puzzle spine.** Levels: build a track from a limited tray of pieces to
  get the marble from the gate to the catcher. A bit Rube Goldberg.
- **Zen free-build side mode.** No level, no tray limit, just build and
  watch it run.
- **Core loop.** Run the track, watch where the marble falls off or misses,
  place a piece right there, run it again.
- **Infinite free retries.** No attempt limits, no cost per run, no penalty
  for retrying.
- **Stars are time-based.** Star rating comes from the marble's run time
  (gate to catcher, faster run, more stars), NOT from attempt count.
  Attempts never count against the player. This also gives a reason to
  optimize a solved level for a faster line.

## Pieces

- **Starting pieces:** corners, straight tubes, and a piece with a hole
  in it.
- **Unlocks:** new pieces unlock by beating certain levels. Clearing
  Level 1 unlocks Level 2 and its two new pieces (below). The unlock is
  derived from the clear record in the save, never a separate flag: the
  clear persists in localStorage, so the unlock persists with it.
- **Bumper (Slice 3):** a straight-through piece with a boost pad at its
  center. When the marble crosses the pad the sim adds a fixed speed
  boost along its travel direction (BUMPER.boost, capped at
  BUMPER.maxSpeed). A boost never slows the marble: a marble already
  above the cap keeps its speed. The pad is marked with two white
  stripes across the road.
- **Spinner (Slice 3):** a quarter-turn piece (same geometry as a corner)
  with a paddle rotating at a fixed speed (SPINNER.angularSpeed). When
  the marble crosses the paddle pivot it is boosted: a base boost always
  applies, plus a phase bonus when the paddle is aligned with the
  marble's travel direction at contact. The paddle angle is a function
  of RUN time (time since the drop), never global time: the same layout
  always gives the same paddle phase at contact, so live runs agree
  with the headless sim exactly. When idle the paddle rests at angle0,
  so a drop never snaps it.
- **Later unlocks:** cooler Rube Goldberg pieces like a launcher.

## Machine events (Slice 3)

The sim path carries events: contact points (bumper pads, spinner
pivots) at their arc-length position along the path, in chain order.
`buildLevelPath` records them at each machine piece's midpoint.
`simStep` applies an event's boost when the marble crosses it. Events
are part of the deterministic sim: same layout, same events, same
result. `runSim` uses the same `simStep`, so headless timing and live
timing agree.

## The track (Slice 1)

A single fixed track on the pegboard, fully visible in one phone portrait
view:

- Start gate at the top, with a bar that swings open on drop.
- A top slope, a U-turn corner, a mid slope, a second U-turn.
- A flat funnel: the road dips into a V between two wooden wall planks,
  then drops out the neck.
- A final slope into a green catcher bowl at the bottom.

Track pieces are chunky low-poly slabs with bright flat colors
(orange, teal, yellow, green, purple, deep orange), side rails that form a
shallow groove, and a pegboard with peg holes behind. Soft shadows,
drifting low-poly clouds. No realistic textures.

## Feel

- The marble rolls on a spline with slope-derived speed: it accelerates
  downhill, bleeds speed uphill, and never clips through the track.
- Juice: rolling hum that follows speed, a tick at every track joint, a
  chime plus particle burst plus haptics plus a tiny camera shake on finish,
  a squash on landing, a swinging gate bar, drifting clouds.
- Sound is all synthesized WebAudio. No audio files.

## HUD

Title MARBLE RUN in a dark pill, high contrast against the sky. Stats:
marbles run, marbles saved, last run time, best run time. Big DROP button
(and tapping the gate works too). Small RESET button for the counters.
Best time and counters persist in localStorage.

## Standing rule: SSOT and modular, no magic numbers (Brandon, Dec 1)

Single source of truth: each fact lives in exactly one canonical
place. Level data in levels.js, piece definitions in pieces.js, tuning
constants in config.js. No duplicated literals across files, no number
that appears in two places. Modular: sim, rendering, levels, pieces,
and UI stay separate. Adding a level is adding data, not touching the
sim. No magic numbers or hardcoded values that should be data: every
threshold, size, speed, and count is a named constant or a data field.
If a literal is found buried in the sim or the UI that belongs in
data, it moves before the slice ships.

Module map:
- `config.js` — tuning constants and the palette. The palette is the
  one canonical set of colors: game.js applies it as CSS variables on
  :root at startup, so the stylesheet and the 3D scene read the same
  values. `css()` derives '#rrggbb' strings from the numbers, so each
  color is still written exactly once.
- `pieces.js` — piece definitions (ports, colors, path shapes) and the
  path geometry they are built from: the segment DSL, arc/line
  expansion, uniform resampling, the Catmull-Rom sampler, and the
  grid/port helpers. Piece path functions take the cell size as a
  parameter (derived half-cell, never a hardcoded 0.5), so a level
  with a different cell size still gets correct geometry.
- `levels.js` — level data and the Practice board, plus validation.
  `validateLevel` throws on any inconsistency (bad ports, broken
  continuity, empty tray, unordered star thresholds), so bad data
  fails loudly at load and can never silently run.
- `sim.js` — the deterministic sim. Pure math, no THREE, no DOM. Only
  ever sees a list of [x, y] points: the chain walk (fixed start +
  placed pieces + fixed end), the fixed-step stepper, the headless
  reference run, the ballistic fall, and star scoring. Machine events
  (bumper pads, spinner pivots) ride on the path as arc positions and
  are applied by the stepper when the marble crosses them.
- `render.js` — the Three.js scene: renderer, board, slab geometry,
  gate, catcher, planks, grid overlay, marble, particles, clouds.
  Knows nothing about levels or the sim except through the points and
  colors it is handed.
- `audio.js` — all synthesized sounds and haptics.
- `ui.js` — the DOM layer: HUD, mode tabs, tray, overlays, toasts.
  Knows nothing about the sim or the scene; game.js calls its methods
  and it calls back through handlers. Includes the level select
  overlay: one row per level, locked rows showing the lock state.
- `game.js` — the orchestrator: state machine, layout, save,
  animation loop, pointer handling. Wires the modules together and
  never hardcodes a level, a piece, or a tuning number. Owns the unlock
  rule (a level unlocks when the previous one is cleared, derived from
  the save) and the spinner paddle animation (angle follows run time).
- `index.html` — markup and stylesheet only, plus the module script
  tag. The stylesheet reads the palette through CSS variables
  (`--c-sky`, `--c-ink`, ...), never its own color literals.

## Level data format (levels.js)

```js
{
  id: 'level-1',
  name: 'First Gap',
  grid: { cols: 5, rows: 9, originX: -2, originY: 8.5, cell: 1.0 },
  tray: { straight: 3, corner: 2, hole: 1 },   // piece counts
  gate: { cell: [2, 0], exit: 'S' },
  fixedStart: [ /* segment list: gate to gapEntry port */ ],
  gapEntry: { cell: [4, 4], port: 'N' },
  gapExit: { cell: [2, 6], port: 'S' },
  fixedEnd: [ /* segment list: gapExit port to catcher */ ],
  catcher: { x: -1.95, y: 1.5 },
  placeable: [[4, 4], [3, 4], [2, 4], [2, 5], [2, 6]],
  stars: { three: 2.0, two: 2.6, one: 3.5 },   // seconds, run time
}
```

Segments are `{ line: [[x1, y1], [x2, y2]] }` or
`{ arc: { c: [x, y], r, a0, a1, ccw } }` (angles in degrees, y up).
Validation checks continuity: fixedStart starts at the gate cell
center and ends at the gapEntry port, fixedEnd starts at the gapExit
port and ends at the catcher.

## Placement interaction (Slice 2)

- The tray at the bottom holds the level's starting pieces with
  counts. Tap a tray piece to select it; tap the selected piece again
  (or the ROTATE button) to rotate it 90 degrees. The icon rotates
  with the selection.
- Tap an empty placeable cell to place the selected piece there; it
  snaps cleanly to the grid. Tap a placed piece to remove it (the
  count goes back to the tray). CLEAR removes every placed piece.
- The grid overlay outlines the placeable cells. Tapping the gate
  drops a marble, as on the Practice board.
- Placement is locked while a marble is rolling or falling.
- A run that leaves the track free-falls ballistically (fixed-step,
  same gravity) and fails when it leaves the board. A red marker
  stays at the point where the marble left the track, so the player
  can place a piece right there and run it again. Infinite free
  retries: no cost, no penalty, attempts never counted.
- Win: the marble reaches the catcher. The win card shows the run
  time and the stars earned (from the level's thresholds) and offers
  REPLAY (same layout, tweak and re-run) and NEXT (next level, or a
  coming-soon card when there is none yet).

## Levels and unlocks (Slice 3)

- **Level select.** The LEVELS tab opens a level list: one row per
  level, showing its best time and stars when cleared. A level that is
  not unlocked yet shows a locked state with what clears it, and cannot
  be tapped.
- **Unlock rule.** Level 1 is always open. Each later level unlocks
  when the previous level is cleared. Clearing Level 1 unlocks Level 2
  and its two new pieces (bumper, spinner), which appear in Level 2's
  tray. The unlock is derived from the clear record, never stored
  separately.
- **Level 2: Double Trouble.** The fixed track goes down the left side
  this time. The gap needs two turns and a speed boost, and the tray
  has no corner or hole, so the spinner is the only turning piece
  available and the bumper is the fast line. Intended solution: (0,4)
  spinner, (1,4) straight, (2,4) bumper, (3,4) straight, (4,4)
  spinner, (4,5) straight, (4,6) straight. Measured with runSim:
  bumper-early 1.79s, intended 1.82s, bumper-late 1.84s, no-bumper
  1.97s. Any bumper placement earns 3 stars; the no-bumper line earns 2.

## Slice plan

- **Slice 1:** core prototype. Fixed track, drop, roll, finish,
  HUD, sounds, save, determinism. Nothing else.
- **Slice 2:** placeable track pieces (the starting set: corners, straight
  tubes, hole piece) and levels, with the time-based star system.
  Level 1: First Gap. Practice board kept as a mode tab.
- **Slice 3:** Level 2 (Double Trouble) plus two new pieces, bumper and
  spinner, with the first unlock (Level 1 clear unlocks Level 2) and a
  level select showing the locked state.
- **Later:** launcher and other Rube Goldberg unlocks, marble skins, sound
  toggle, zen free-build mode.

## Standing rule

Brandon's phone playtest is the only feel verdict. Headless screenshots
and automated checks can catch breakage, but they cannot say whether the
roll feels good. If his phone disagrees with the tests, his phone wins.
