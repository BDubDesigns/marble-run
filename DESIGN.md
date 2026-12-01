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
- **Unlocks:** new pieces unlock by beating certain levels.
- **Later unlocks:** cooler Rube Goldberg pieces like a launcher.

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

## Slice plan

- **Slice 1 (this one):** core prototype. Fixed track, drop, roll, finish,
  HUD, sounds, save, determinism. Nothing else.
- **Slice 2:** placeable track pieces (the starting set: corners, straight
  tubes, hole piece) and levels, with the time-based star system.
- **Slice 3:** more pieces and simple machines.
- **Later:** launcher and other Rube Goldberg unlocks, marble skins, sound
  toggle, zen free-build mode.

## Standing rule

Brandon's phone playtest is the only feel verdict. Headless screenshots
and automated checks can catch breakage, but they cannot say whether the
roll feels good. If his phone disagrees with the tests, his phone wins.
