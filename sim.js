// sim.js — the deterministic simulation.
//
// Pure math, no THREE, no DOM. The sim only ever sees a list of
// [x, y] points. The same layout always produces the same result:
// fixed timestep (SIM.fixedDt), no frame-rate dependence, no unseeded
// randomness anywhere in the physics. Run time is counted in sim
// steps, so it is identical on every device.
//
// A path is a resampled polyline: makePath() resamples it at uniform
// arc length (SIM.pathStep) and precomputes per-point tangents, so
// posAt/tangentAt are O(1) index lookups. The marble is a point `s`
// along the path with a speed `v`; simStep advances it one fixed step.

import { BUMPER, SIM, SPINNER } from './config.js';
import {
  PIECE_DEFS, pieceExit, expandSegments, resample, sampleCatmullRom,
  cellCenter, portPoint, neighborCell, cellKey, OPPOSITE,
} from './pieces.js';

// ---------- path ----------

export function makePath(points) {
  const sampled = resample(points, SIM.pathStep);
  const n = sampled.length - 1;
  let totalLen = 0;
  for (let i = 1; i < sampled.length; i++) {
    totalLen += Math.hypot(sampled[i][0] - sampled[i - 1][0], sampled[i][1] - sampled[i - 1][1]);
  }
  const ds = totalLen / Math.max(1, n);
  // Per-point tangents by finite difference (ends use one-sided).
  const tangents = [];
  for (let i = 0; i < sampled.length; i++) {
    const a = sampled[Math.max(0, i - 1)];
    const b = sampled[Math.min(sampled.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    tangents.push([dx / len, dy / len]);
  }
  return {
    points: sampled,
    tangents,
    totalLen,
    ds,
    count: sampled.length,
    events: [], // machine contact points, filled in by buildLevelPath
    posAt(s) {
      const i = Math.min(Math.floor(s / ds), n - 1);
      const f = (s - i * ds) / ds;
      return [
        sampled[i][0] + (sampled[i + 1][0] - sampled[i][0]) * f,
        sampled[i][1] + (sampled[i + 1][1] - sampled[i][1]) * f,
      ];
    },
    tangentAt(s) {
      const i = Math.min(Math.floor(s / ds), n - 1);
      const f = (s - i * ds) / ds;
      const t0 = tangents[i], t1 = tangents[i + 1];
      const tx = t0[0] + (t1[0] - t0[0]) * f;
      const ty = t0[1] + (t1[1] - t0[1]) * f;
      const len = Math.hypot(tx, ty) || 1;
      return [tx / len, ty / len];
    },
  };
}

// Practice board: Catmull-Rom spline through the control points.
export function buildPracticePath(board) {
  const spline = sampleCatmullRom(board.controlPoints, 600);
  return makePath(spline);
}

// ---------- level path: the chain walk ----------
// Builds the full run path for a level from the fixed start, the
// player's placed pieces, and the fixed end. Returns:
//   { path, complete, fallPoint, fallTangent, events }
// `layout` is a Map from "col,row" to { type, rot }.
// complete is true only if the chain reaches the gapExit port, in
// which case the path ends at the catcher. Otherwise the path ends
// where the marble would leave the track, and fallPoint/fallTangent
// say where and in which direction (for the ballistic fall).
// `events` are machine contact points (bumper pads, spinner pivots)
// at their arc-length position along the path, in chain order, so the
// sim can apply the boost when the marble crosses them. The position
// is the piece's midpoint by raw arc length; resampling preserves arc
// length to within a chord error of ~0.01, so the event fires at the
// piece's center for practical purposes, and deterministically.

function polylineLen(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return len;
}

export function buildLevelPath(level, layout) {
  const points = expandSegments(level.fixedStart);
  let arcLen = polylineLen(points);
  const events = [];
  let cell = level.gapEntry.cell.slice();
  let entry = level.gapEntry.port;
  const visited = new Set();
  const entries = new Map(); // cell key -> entry port the chain used
  let complete = false;
  for (let guard = 0; guard < 100; guard++) {
    const key = cellKey(cell);
    if (visited.has(key)) break; // loop: the chain ends here
    visited.add(key);
    const piece = layout.get(key);
    if (!piece) break; // empty cell: the chain ends here
    entries.set(key, entry);
    const [cx, cy] = cellCenter(level, cell[0], cell[1]);
    const segs = PIECE_DEFS[piece.type].path(cx, cy, level.grid.cell, piece.rot, entry);
    const piecePts = expandSegments(segs);
    const pieceLen = polylineLen(piecePts);
    if (piece.type === 'bumper' || piece.type === 'spinner') {
      events.push({ s: arcLen + pieceLen / 2, type: piece.type, cell: cell.slice() });
    }
    points.push(...piecePts.slice(1));
    arcLen += pieceLen;
    const exit = pieceExit(piece.type, piece.rot, entry);
    if (exit === null) break; // piece has no port facing the entry
    if (key === cellKey(level.gapExit.cell) && exit === level.gapExit.port) {
      points.push(...expandSegments(level.fixedEnd).slice(1));
      complete = true;
      break;
    }
    const next = neighborCell(cell, exit);
    if (!level.placeable.some((c) => c[0] === next[0] && c[1] === next[1])) break;
    cell = next;
    entry = OPPOSITE[exit];
  }
  const path = makePath(points);
  path.events = events;
  const fallPoint = path.posAt(path.totalLen);
  const fallTangent = path.tangentAt(path.totalLen);
  return { path, complete, fallPoint, fallTangent, entries, events };
}

// ---------- fixed-step sim ----------

export function createRun() {
  return { s: 0, v: SIM.startSpeed, steps: 0, eventIdx: 0 };
}

// A boost never slows the marble: it raises speed toward the cap,
// and leaves a marble already above the cap alone.
function applyBoost(run, boost, maxSpeed) {
  run.v = Math.max(run.v, Math.min(run.v + boost, maxSpeed));
}

// Apply a machine event when the marble crosses it. The spinner's
// paddle angle is a function of RUN time (steps since the drop), so
// the same layout always gives the same paddle phase at contact and
// live runs agree with the headless sim exactly.
function applyEvent(path, run, event) {
  if (event.type === 'bumper') {
    applyBoost(run, BUMPER.boost, BUMPER.maxSpeed);
  } else if (event.type === 'spinner') {
    const t = run.steps * SIM.fixedDt;
    const theta = SPINNER.angle0 + SPINNER.angularSpeed * t;
    const tan = path.tangentAt(event.s);
    const phi = Math.atan2(tan[1], tan[0]);
    // The paddle is a bar, symmetric under a half turn: alignment is
    // the absolute cosine of the angle between paddle and travel.
    const align = Math.abs(Math.cos(theta - phi));
    applyBoost(run, SPINNER.baseBoost + SPINNER.phaseBoost * align, SPINNER.maxSpeed);
  }
}

// Advance one fixed step. Returns true when the marble reached the
// end of the path. The slope ahead sets the acceleration: downhill
// speeds up, uphill bleeds speed, rolling friction always drags.
// Machine events the marble crossed this step apply their boost.
export function simStep(path, run) {
  const a = path.posAt(run.s);
  const b = path.posAt(Math.min(run.s + SIM.slopeLookahead, path.totalLen));
  const dhds = (b[1] - a[1]) / SIM.slopeLookahead; // negative when descending
  const accel = SIM.gravity * (-dhds) - SIM.frictionMu * SIM.gravity;
  run.v = Math.max(SIM.minSpeed, run.v + accel * SIM.fixedDt);
  run.s += run.v * SIM.fixedDt;
  run.steps += 1;
  const events = path.events || [];
  while (run.eventIdx < events.length && events[run.eventIdx].s <= run.s) {
    applyEvent(path, run, events[run.eventIdx]);
    run.eventIdx += 1;
  }
  return run.s >= path.totalLen;
}

// Headless reference run: pure sim, no rendering. Used by tests to
// prove determinism (two calls must agree exactly) and to measure
// star thresholds. Returns steps, milliseconds, and the end point.
export function runSim(path) {
  const run = createRun();
  let guard = 0;
  while (!simStep(path, run) && guard++ < SIM.maxSteps) { /* fixed steps only */ }
  return { steps: run.steps, ms: run.steps * SIM.fixedDt * 1000, end: path.posAt(path.totalLen) };
}

// ---------- ballistic fall ----------
// When the marble leaves the end of an incomplete path it free-falls
// with its current velocity. Also fixed-step and deterministic.

export function createFall(point, tangent, speed) {
  return { x: point[0], y: point[1], vx: tangent[0] * speed, vy: tangent[1] * speed };
}

export function stepFall(fall) {
  fall.vy -= SIM.gravity * SIM.fixedDt;
  fall.x += fall.vx * SIM.fixedDt;
  fall.y += fall.vy * SIM.fixedDt;
  return fall;
}

// ---------- stars ----------

export function starsForTime(level, ms) {
  const seconds = ms / 1000;
  if (seconds <= level.stars.three) return 3;
  if (seconds <= level.stars.two) return 2;
  return 1;
}
