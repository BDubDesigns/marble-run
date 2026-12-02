// config.js — single source of truth for tuning constants.
//
// Standing rule (Brandon, Dec 1): SSOT and modular, no magic numbers.
// Each fact lives in exactly one canonical place: level data in levels.js,
// piece definitions in pieces.js, tuning constants here. No duplicated
// literals across files, no number that appears in two places. If a
// literal belongs in data, it lives in data; if it tunes how the game
// feels, it lives here. The sim, renderer, pieces, and UI all import
// from this file and never hardcode a tuning number of their own.
//
// Palette: the colors below are the one canonical palette. game.js
// applies them as CSS variables on :root at startup, so the stylesheet
// and the 3D scene read the same values. css() derives the '#rrggbb'
// string from the number, so the color is still written exactly once.

// ---------- palette ----------
export const PALETTE = {
  sky: 0xBFE6FF,
  ink: 0x16213A,
  board: 0xFFF1CF,
  peg: 0xC9B892,
  accent: 0xFF6B1A,
  accentDark: 0xC24E00,
  gold: 0xFFC93C,
  green: 0x22C55E,
  greenDark: 0x16A34A,
  teal: 0x12B5A5,
  purple: 0x8B5CF6,
  orange: 0xFF7A29,
  deepOrange: 0xF97316,
  amber: 0xF59E0B,
  emerald: 0x10B981,
  violet: 0xA855F7,
  pink: 0xEC4899,
  cyan: 0x06B6D4,
  red: 0xEF4444,
  blue: 0x3B82F6,
  white: 0xFFFFFF,
  hemiGround: 0xFFE9C4,
  plank: 0xB45309,
  fail: 0xEF4444,
};

export function css(hex) {
  return '#' + hex.toString(16).padStart(6, '0');
}

// Apply the palette as CSS variables on :root so the stylesheet reads
// the same colors as the 3D scene. Called once at startup by game.js.
export function applyPalette() {
  const root = document.documentElement.style;
  for (const [name, value] of Object.entries(PALETTE)) {
    root.setProperty('--c-' + name, css(value));
  }
}

// ---------- deterministic sim ----------
export const SIM = {
  fixedDt: 1 / 120, // fixed timestep; the sim never sees variable dt
  gravity: 9.8,
  frictionMu: 0.02, // rolling friction, as a fraction of gravity
  minSpeed: 0.12, // the marble never fully stops on a flat
  startSpeed: 0.6, // speed at the gate when dropped
  slopeLookahead: 0.15, // arc distance used to sample the slope ahead
  maxSteps: 20000, // guard against an unbounded run
  pathStep: 0.02, // uniform arc-length spacing of the sim path
  arcStepDeg: 5, // pre-sampling step for arcs before resampling
};

// ---------- marble ----------
export const MARBLE = {
  radius: 0.22,
  z: 0.15, // center z: sits in the groove on the track's front face
  colors: [
    PALETTE.red, PALETTE.blue, PALETTE.amber, PALETTE.emerald,
    PALETTE.violet, PALETTE.pink, PALETTE.cyan, PALETTE.deepOrange,
  ],
};

// ---------- track slab and rails ----------
export const TRACK = {
  halfWidth: 0.31, // slab half-width across the road
  zHalf: 0.15, // slab half-thickness in z (front face at +0.15)
  railIn: 0.20, // groove half-width: inner edge of each rail
  railWidth: 0.07,
  railHeight: 0.15, // how far the rails rise off the front face
  meshStep: 0.05, // resampling spacing for piece meshes
};

// ---------- board ----------
export const BOARD = {
  width: 5.4,
  height: 10.3,
  y: 4.15,
  z: -0.25,
  frameWidth: 5.7,
  frameHeight: 10.6,
  frameZ: -0.38,
  pegRadius: 0.035,
  pegSpacing: 0.5,
  pegSkipRadius: 0.6, // no peg holes this close to the track
  pegZ: -0.14,
  pegXMin: -2.5,
  pegXMax: 2.5,
  pegYMin: -0.8,
  pegYMax: 9.1,
};

// ---------- camera and lights ----------
export const CAMERA = {
  fov: 42,
  // Framed so the whole track fits between the HUD rows on a phone:
  // the gate (y 8.5) clears the top HUD and the catcher bowl clears
  // the tray at the bottom. Base sits 0.6 above the look point for
  // the slight angle that shows the track's thickness.
  base: [1.0, 5.4, 19.3],
  look: [0, 4.8, 0],
  pixelRatioMax: 2,
};

export const LIGHTS = {
  hemiIntensity: 1.05,
  sunIntensity: 1.35,
  sunPos: [5, 12, 8],
  shadowMapSize: 2048,
  shadowLeft: -6,
  shadowRight: 6,
  shadowTop: 11,
  shadowBottom: -3,
  shadowNear: 1,
  shadowFar: 40,
  shadowBias: -0.0005,
};

// ---------- clouds (scene dressing) ----------
export const CLOUDS = [
  { x: -4.5, y: 10.2, z: -4, s: 0.9, speed: 0.12 },
  { x: 4.8, y: 11.0, z: -5, s: 1.1, speed: 0.16 },
  { x: 0.5, y: 11.8, z: -7, s: 0.8, speed: 0.09 },
];
export const CLOUD_WRAP_X = 9; // drift past this, wrap to the other side
export const CLOUD_WRAP_WIDTH = 18;

// ---------- start gate ----------
export const GATE = {
  pegSize: 0.09,
  pegOffset: 0.45, // pegs sit this far either side of the track center
  pegZ: 0.135,
  pegDepth: 0.57,
  barLength: 0.95,
  barWidth: 0.08,
  barZ: 0.42,
  swingAngle: 1.9, // radians the bar swings open
  openTime: 0.25, // seconds to swing open
  holdTime: 0.6, // bar stays open until this run time
  settleTime: 1.0, // bar is back by this run time
  stripWidth: 0.18,
  stripLength: 0.66,
  stripZ: 0.16,
};

// ---------- finish catcher ----------
export const CATCHER = {
  bowlTopR: 0.52,
  bowlBottomR: 0.4,
  bowlHeight: 0.34,
  bowlY: 0.17,
  rimR: 0.52,
  rimTube: 0.05,
  rimY: 0.34,
  glowInner: 0.55,
  glowOuter: 0.75,
  glowZ: 0.16,
  rimGap: 0.06, // path end sits this far above the bowl rim
};

// ---------- particles ----------
export const PARTICLES = {
  count: 30,
  size: 0.09,
  life: 0.9,
  gravity: 6.5,
  upMin: 1.5,
  upMax: 4.0, // up speed range: upMin + random * (upMax - upMin)
  outMin: 0.8,
  outMax: 2.6,
  seedHash: 2654435761, // golden-ratio hash: burst seed from the run count
};

// ---------- audio (all synthesized, no files) ----------
export const AUDIO = {
  tickFreq: 1350,
  tickGain: 0.045,
  tickLength: 0.035,
  blipFreq: 880, // placement blip
  blipGain: 0.06,
  blipLength: 0.06,
  thudFreq: 220, // removal thud
  thudGain: 0.08,
  thudLength: 0.08,
  chimeFreqs: [659.25, 987.77],
  chimeGap: 0.09,
  chimeGain: 0.22,
  chimeDecay: 0.55,
  humBaseFreq: 220,
  humFreqPerSpeed: 55,
  humMaxGain: 0.05,
  humQ: 0.8,
  humNoiseFreq: 320,
  hapticMs: 40,
};

// ---------- feel ----------
export const FEEL = {
  shakeTime: 0.35,
  shakeAmp: 0.09,
  squashTime: 0.18,
  squashWide: 0.25, // scale x/z up by this at full squash
  squashFlat: 0.3, // scale y down by this at full squash
  finishIdleDelayMs: 2500, // DROP button returns to DROP after a finish
};

// ---------- ballistic fall (marble leaves the track) ----------
export const FALL = {
  failY: -1.2, // below this the marble is off the board: run failed
  failX: 3.2,
};

// ---------- grid overlay (level mode) ----------
export const GRID = {
  color: 0x16213A,
  opacity: 0.28,
};

// ---------- planks (funnel walls) ----------
// Practice-board planks sit at the same depth as the track slab, so
// their front faces would be coplanar with the slab's and z-fight
// where they cross it. This offset pulls them just behind the slab.
export const PLANK = {
  zOffset: -0.02,
};

// ---------- hole piece ----------
export const HOLE = {
  dropRadius: 0.15, // tight turn radius where the marble drops through
};

// ---------- bumper ----------
// A straight-through piece with a boost pad at its center. When the
// marble crosses the pad the sim adds a fixed speed boost along its
// travel direction. The boost never slows the marble: if the marble
// is already faster than the cap, its speed is left alone.
export const BUMPER = {
  boost: 4.0, // speed added at the pad
  maxSpeed: 18, // boost never raises speed above this (natural runs peak ~16)
  stripeLength: 0.38, // white pad stripes across the road (fit the groove)
  stripeWidth: 0.07,
  stripeGap: 0.12, // stripes sit this far either side of the pad center
  stripeZ: 0.165, // just above the slab face
  stripeDepth: 0.02,
};

// ---------- spinner ----------
// A quarter-turn piece (same geometry as a corner) with a paddle that
// rotates at a fixed speed. When the marble crosses the paddle pivot
// it is boosted: a base boost always applies, plus a phase bonus when
// the paddle is aligned with the marble's travel direction at contact.
// The paddle angle is a function of RUN time (time since the drop),
// never global time: the same layout always gives the same paddle
// phase at contact, so live runs agree with the headless sim exactly.
// When idle the paddle rests at angle0.
export const SPINNER = {
  angle0: 0, // paddle angle at the moment of the drop (radians)
  angularSpeed: 2.4, // radians per second, fixed rotation
  baseBoost: 0.8, // always applied on contact
  phaseBoost: 1.6, // extra when the paddle is aligned with travel
  maxSpeed: 18, // boost never raises speed above this (natural runs peak ~16)
  paddleLength: 0.85, // bar length across the cell
  paddleWidth: 0.14,
  paddleDepth: 0.08,
  paddleZ: 0.32, // sweeps just above the rails
  hubRadius: 0.11,
  hubDepth: 0.12,
};

// ---------- save ----------
export const SAVE_KEY = 'marble-run-save-v1';
