// pieces.js — piece definitions and path geometry.
//
// One module owns everything about pieces: the segment DSL a piece path
// is written in, the grid/port helpers, and the piece definitions
// themselves (ports, colors, path shapes). The sim never sees pieces,
// only the [x, y] points these functions expand into. Level data lives
// in levels.js; tuning numbers live in config.js.
//
// Coordinate system: the board is a 2D pegboard plane (x across, y up,
// Three.js convention). Grid cells are `cell` x `cell` world units.
// Cell (col, row) has its center at (originX + col * cell,
// originY - row * cell), so row 0 is the top row. All pieces and the
// marble live at one fixed z.

import { HOLE, PALETTE, SIM } from './config.js';

// ---------- grid and ports ----------

export const PORTS = ['N', 'E', 'S', 'W'];
export const OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E' };

// Direction a marble travels when it exits through a port.
export const PORT_DIR = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };

export function cellCenter(level, col, row) {
  const g = level.grid;
  return [g.originX + col * g.cell, g.originY - row * g.cell];
}

// World point of a port on a cell: the center of that edge.
export function portPoint(level, cell, port) {
  const [cx, cy] = cellCenter(level, cell[0], cell[1]);
  const h = level.grid.cell / 2;
  if (port === 'N') return [cx, cy + h];
  if (port === 'S') return [cx, cy - h];
  if (port === 'E') return [cx + h, cy];
  return [cx - h, cy]; // W
}

export function neighborCell(cell, port) {
  const [c, r] = cell;
  if (port === 'N') return [c, r - 1];
  if (port === 'S') return [c, r + 1];
  if (port === 'E') return [c + 1, r];
  return [c - 1, r]; // W
}

export function cellKey(cell) { return cell[0] + ',' + cell[1]; }

export function inGrid(level, cell) {
  return cell[0] >= 0 && cell[0] < level.grid.cols
    && cell[1] >= 0 && cell[1] < level.grid.rows;
}

// ---------- segment DSL ----------
// A path is a list of segments. Lines are exact, arcs are sampled.
//   { line: [[x1, y1], [x2, y2]] }
//   { arc: { c: [x, y], r, a0, a1, ccw: true|false } }  angles in degrees
// Arc direction: ccw means the angle increases (standard math, y up).
// The tangent of a ccw arc is (-sin a, cos a); of a cw arc, (sin a, -cos a).

const D2R = Math.PI / 180;

function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

function expandArc(seg) {
  const { c, r, a0, a1, ccw } = seg.arc;
  let span = a1 - a0;
  if (ccw && span <= 0) span += 360;
  if (!ccw && span >= 0) span -= 360;
  const steps = Math.max(4, Math.ceil(Math.abs(span) / SIM.arcStepDeg));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = (a0 + (span * i) / steps) * D2R;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}

// Expand a segment list into a polyline (array of [x, y]).
// Consecutive segments share endpoints; the duplicate junction point is
// dropped so the polyline has no zero-length steps.
export function expandSegments(segments) {
  const pts = [];
  for (const seg of segments) {
    let segPts;
    if (seg.line) {
      segPts = [seg.line[0].slice(), seg.line[1].slice()];
    } else if (seg.arc) {
      segPts = expandArc(seg);
    } else {
      throw new Error('bad segment: must have line or arc: ' + JSON.stringify(seg));
    }
    if (pts.length && dist(pts[pts.length - 1], segPts[0]) < 1e-9) segPts.shift();
    pts.push(...segPts);
  }
  return pts;
}

// Reverse a segment list so it is traversed the other way. Lines swap
// endpoints; arcs swap a0/a1 and flip direction.
export function reverseSegments(segments) {
  return segments.slice().reverse().map((seg) => {
    if (seg.line) return { line: [seg.line[1].slice(), seg.line[0].slice()] };
    const a = seg.arc;
    return { arc: { c: a.c.slice(), r: a.r, a0: a.a1, a1: a.a0, ccw: !a.ccw } };
  });
}

// Uniform arc-length resampling of a polyline. Returns points spaced
// `step` apart (first and last points kept). The sim indexes the path
// by arc length, so this is what makes the sim deterministic.
export function resample(points, step) {
  if (points.length < 2) throw new Error('resample needs at least 2 points');
  const out = [points[0].slice()];
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    let [x, y] = points[i - 1];
    const [x2, y2] = points[i];
    let segLen = Math.hypot(x2 - x, y2 - y);
    while (acc + segLen >= step) {
      const need = step - acc;
      const t = need / segLen;
      x += (x2 - x) * t;
      y += (y2 - y) * t;
      out.push([x, y]);
      segLen = Math.hypot(x2 - x, y2 - y);
      acc = 0;
    }
    acc += segLen;
  }
  const last = points[points.length - 1];
  if (dist(out[out.length - 1], last) > 1e-9) out.push(last.slice());
  return out;
}

// Centripetal Catmull-Rom spline through control points, sampled to a
// polyline. Pure math, no THREE dependency, so the sim can use it.
// Used for the Practice board's fixed track (Slice 1 spline).
export function sampleCatmullRom(ctrl, samples) {
  if (ctrl.length < 2) throw new Error('Catmull-Rom needs at least 2 control points');
  const pts = [ctrl[0].slice()];
  // Pad the ends by repeating them so the spline starts/ends on the points.
  const p = [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
  const n = ctrl.length - 1;
  for (let i = 0; i < n; i++) {
    const p0 = p[i], p1 = p[i + 1], p2 = p[i + 2], p3 = p[i + 3];
    const segSamples = Math.max(2, Math.round(samples / n));
    for (let j = 1; j <= segSamples; j++) {
      const t = j / segSamples;
      const t2 = t * t, t3 = t2 * t;
      pts.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return pts;
}

// ---------- piece definitions ----------
// Each piece type has rotations. A rotation lists the ports it connects.
// path(cx, cy, cell, rot, entry) returns the segment list in traversal
// order for a marble entering through `entry` (the exit is the other
// port, or 'S' for the hole piece). `cell` is the cell size: the half
// cell is derived from it, never hardcoded, so a level with a different
// cell size still gets correct piece geometry.
//
// Straight tube: a groove straight across the cell.
// Corner: a quarter-circle groove between two adjacent edges.
// Hole piece: a plank with a round hole in the middle. The marble rolls
// to the center hole and drops straight down out the bottom, whichever
// side it came in from. It turns any incoming direction into a downward
// exit, so it is the piece to reach for when a corner's exit geometry
// does not fit. In level 1 it times within a few hundredths of a second
// of a corner, so it is an alternate solution there, not a faster one.

export const PIECE_DEFS = {
  straight: {
    name: 'Straight Tube',
    color: PALETTE.gold,
    rotations: [{ ports: ['N', 'S'] }, { ports: ['E', 'W'] }],
    path(cx, cy, cell, rot, entry) {
      const H = cell / 2;
      let segs;
      if (rot === 0) segs = [{ line: [[cx, cy + H], [cx, cy - H]] }];
      else segs = [{ line: [[cx - H, cy], [cx + H, cy]] }];
      // Canonical direction is N->S / W->E; reverse if entered the other way.
      const first = rot === 0 ? 'N' : 'W';
      return entry === first ? segs : reverseSegments(segs);
    },
  },
  corner: {
    name: 'Corner',
    color: PALETTE.teal,
    rotations: [
      { ports: ['N', 'E'] },
      { ports: ['E', 'S'] },
      { ports: ['S', 'W'] },
      { ports: ['W', 'N'] },
    ],
    path(cx, cy, cell, rot, entry) {
      const H = cell / 2;
      let segs;
      if (rot === 0) segs = [{ arc: { c: [cx + H, cy + H], r: H, a0: 180, a1: 270, ccw: true } }];
      else if (rot === 1) segs = [{ arc: { c: [cx + H, cy - H], r: H, a0: 90, a1: 180, ccw: true } }];
      else if (rot === 2) segs = [{ arc: { c: [cx - H, cy - H], r: H, a0: 0, a1: 90, ccw: true } }];
      else segs = [{ arc: { c: [cx - H, cy + H], r: H, a0: 270, a1: 0, ccw: true } }];
      const first = ['N', 'E', 'S', 'W'][rot];
      return entry === first ? segs : reverseSegments(segs);
    },
  },
  hole: {
    name: 'Hole Piece',
    color: PALETTE.purple,
    // One rotation: entries N, E, W all drop out the bottom (S).
    rotations: [{ ports: ['N', 'E', 'W'], exit: 'S' }],
    path(cx, cy, cell, rot, entry) {
      const H = cell / 2;
      const R = HOLE.dropRadius;
      if (entry === 'N') {
        return [{ line: [[cx, cy + H], [cx, cy - H]] }];
      }
      if (entry === 'E') {
        return [
          { line: [[cx + H, cy], [cx + R, cy]] },
          { arc: { c: [cx + R, cy - R], r: R, a0: 90, a1: 180, ccw: true } },
          { line: [[cx, cy - R], [cx, cy - H]] },
        ];
      }
      // entry W
      return [
        { line: [[cx - H, cy], [cx - R, cy]] },
        { arc: { c: [cx - R, cy - R], r: R, a0: 90, a1: 0, ccw: false } },
        { line: [[cx, cy - R], [cx, cy - H]] },
      ];
    },
  },
  bumper: {
    name: 'Bumper',
    color: PALETTE.pink,
    // Straight through, like a straight tube, but with a boost pad at
    // the center: the sim adds BUMPER.boost when the marble crosses it.
    // Default rotation 0 (N-S, vertical) is the most useful: the marble
    // usually travels downward.
    rotations: [{ ports: ['N', 'S'] }, { ports: ['E', 'W'] }],
    path(cx, cy, cell, rot, entry) {
      const H = cell / 2;
      let segs;
      if (rot === 0) segs = [{ line: [[cx, cy + H], [cx, cy - H]] }];
      else segs = [{ line: [[cx - H, cy], [cx + H, cy]] }];
      // Canonical direction is N->S / W->E; reverse if entered the other way.
      const first = rot === 0 ? 'N' : 'W';
      return entry === first ? segs : reverseSegments(segs);
    },
  },
  spinner: {
    name: 'Spinner',
    color: PALETTE.blue,
    // Quarter-turn, same geometry as a corner, with a paddle rotating
    // at SPINNER.angularSpeed. When the marble crosses the pivot the
    // sim boosts it (base + phase-aligned bonus, see sim.js). Default
    // rotation 0 (N-E) is the most useful: a downward marble turning
    // east, the board's usual left-to-right flow.
    rotations: [
      { ports: ['N', 'E'] },
      { ports: ['E', 'S'] },
      { ports: ['S', 'W'] },
      { ports: ['W', 'N'] },
    ],
    path(cx, cy, cell, rot, entry) {
      const H = cell / 2;
      let segs;
      if (rot === 0) segs = [{ arc: { c: [cx + H, cy + H], r: H, a0: 180, a1: 270, ccw: true } }];
      else if (rot === 1) segs = [{ arc: { c: [cx + H, cy - H], r: H, a0: 90, a1: 180, ccw: true } }];
      else if (rot === 2) segs = [{ arc: { c: [cx - H, cy - H], r: H, a0: 0, a1: 90, ccw: true } }];
      else segs = [{ arc: { c: [cx - H, cy + H], r: H, a0: 270, a1: 0, ccw: true } }];
      const first = ['N', 'E', 'S', 'W'][rot];
      return entry === first ? segs : reverseSegments(segs);
    },
  },
};

export function pieceExit(type, rot, entry) {
  const def = PIECE_DEFS[type];
  if (!def) throw new Error('unknown piece type: ' + type);
  const r = def.rotations[rot];
  if (!r) throw new Error('bad rotation ' + rot + ' for piece ' + type);
  if (r.exit) return r.exit;
  if (!r.ports.includes(entry)) return null;
  return r.ports.find((p) => p !== entry);
}
