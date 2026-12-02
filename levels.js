// levels.js — level data and the Practice board.
//
// This file is data, not code: adding a level is adding an entry to
// LEVELS, never touching the sim. Piece shapes live in pieces.js,
// tuning numbers live in config.js. Bad data fails loudly at load:
// validateLevel throws on any inconsistency, so a broken level can
// never silently run.
//
// Coordinate system: the board is a 2D pegboard plane (x across, y up).
// Grid cells are `cell` x `cell` world units. Cell (col, row) has its
// center at (originX + col * cell, originY - row * cell), so row 0 is
// the top row. All pieces and the marble live at one fixed z.

import { PALETTE } from './config.js';
import {
  PIECE_DEFS, cellCenter, portPoint, cellKey, inGrid,
  expandSegments, PORTS,
} from './pieces.js';

// ---------- the Practice board (Slice 1 fixed track) ----------
// The Slice 1 demo track, kept as the Practice board. A Catmull-Rom
// spline through these control points, colored by the sections below,
// with two wooden planks flanking the flat funnel.

export const PRACTICE_BOARD = {
  id: 'practice',
  name: 'Practice',
  controlPoints: [
    [0.00, 8.20], // gate
    [1.10, 7.40],
    [1.90, 6.60], // top slope
    [2.00, 5.90], // corner in (right U-turn)
    [1.40, 5.30],
    [0.20, 5.10], // U-turn bottom, heading left
    [-1.20, 4.60],
    [-1.90, 4.00], // mid slope
    [-2.00, 3.30], // corner in (left U-turn)
    [-1.40, 2.80],
    [-0.20, 2.60], // heading right, funnel approach
    [0.50, 2.20], // flat funnel, left wall down
    [1.00, 1.90], // funnel neck (vertex)
    [1.00, 1.20], // exit drop
    [0.90, 0.55],
    [0.90, 0.42], // catcher
  ],
  sections: [
    { from: 0.00, to: 0.20, color: PALETTE.orange }, // top slope
    { from: 0.20, to: 0.38, color: PALETTE.teal }, // first corner
    { from: 0.38, to: 0.56, color: PALETTE.gold }, // mid slope
    { from: 0.56, to: 0.72, color: PALETTE.green }, // second corner
    { from: 0.72, to: 0.88, color: PALETTE.purple }, // flat funnel
    { from: 0.88, to: 1.01, color: PALETTE.deepOrange }, // exit
  ],
  planks: [
    { a: [-0.55, 3.00], b: [1.05, 1.85], w: 0.22 }, // left funnel wall
    { a: [1.00, 1.90], b: [2.05, 2.95], w: 0.22 }, // right funnel wall
  ],
};

// ---------- levels ----------

export const LEVELS = [
  {
    id: 'level-1',
    name: 'First Gap',
    grid: { cols: 5, rows: 9, originX: -2, originY: 8.5, cell: 1.0 },
    // Tray counts: what the player has to build with. The intended
    // solution uses 3 straights, 1 corner, 1 hole; the extra corner
    // is slack for a first level.
    tray: { straight: 3, corner: 2, hole: 1 },
    gate: { cell: [2, 0], exit: 'S' },
    // Fixed track from the gate to the gap. Gate at (0, 8.5), down the
    // left, across, down the right, ending at the top edge of (4, 4).
    fixedStart: [
      { line: [[0, 8.5], [0, 7.5]] },
      { arc: { c: [0.5, 7.0], r: 0.5, a0: 180, a1: 270, ccw: true } },
      { line: [[0.5, 6.5], [1.5, 6.5]] },
      { arc: { c: [1.5, 6.0], r: 0.5, a0: 90, a1: 0, ccw: false } },
      { line: [[2, 6.0], [2, 5.0]] },
    ],
    gapEntry: { cell: [4, 4], port: 'N' },
    gapExit: { cell: [2, 6], port: 'S' },
    // Fixed track from the gap exit to the catcher. Down out of (2, 6),
    // a corner left, across, into the bowl at (-1.95, 1.5).
    fixedEnd: [
      { arc: { c: [-0.5, 2.0], r: 0.5, a0: 0, a1: 270, ccw: false } },
      { line: [[-0.5, 1.5], [-1.5, 1.5]] },
      { line: [[-1.5, 1.5], [-1.95, 1.5]] },
    ],
    catcher: { x: -1.95, y: 1.5 },
    // Cells the player may fill. The intended solution: (4,4) corner
    // N->W, (3,4) straight, (2,4) hole (enter E, drop S), (2,5) and
    // (2,6) straight. A corner at (2,4) also works and times within
    // 0.02s of the hole, so both are valid 3-star lines.
    placeable: [[4, 4], [3, 4], [2, 4], [2, 5], [2, 6]],
    // Star thresholds in seconds (run time, gate to catcher).
    // Measured: intended solution 1.76s, corner-at-(2,4) variant 1.74s.
    // Level 1 is a teaching level, so 3 stars is generous on purpose.
    stars: { three: 2.0, two: 2.6, one: 3.5 },
  },
  {
    id: 'level-2',
    name: 'Double Trouble',
    grid: { cols: 5, rows: 9, originX: -2, originY: 8.5, cell: 1.0 },
    // Tray counts: the gap needs two turns and a speed boost, and the
    // tray has no corner or hole, so the spinner is the only turning
    // piece available and the bumper is the only way to go faster.
    // The intended solution uses 4 straights, the bumper, and both
    // spinners; the fifth straight is slack, so the player can also
    // build the line without the bumper (slower) or put the bumper on
    // the final drop instead of the row.
    tray: { straight: 5, bumper: 1, spinner: 2 },
    gate: { cell: [2, 0], exit: 'S' },
    // Fixed track from the gate to the gap. Gate at (0, 8.5), down the
    // left side this time, ending at the top edge of (0, 4).
    fixedStart: [
      { line: [[0, 8.5], [0, 7.5]] },
      { arc: { c: [-0.5, 7.5], r: 0.5, a0: 0, a1: 270, ccw: false } },
      { line: [[-0.5, 7.0], [-1.5, 7.0]] },
      { arc: { c: [-1.5, 6.5], r: 0.5, a0: 90, a1: 180, ccw: true } },
      { line: [[-2, 6.5], [-2, 5.0]] },
    ],
    gapEntry: { cell: [0, 4], port: 'N' },
    gapExit: { cell: [4, 6], port: 'S' },
    // Fixed track from the gap exit to the catcher. Down out of (4, 6),
    // a corner left, across, into the bowl at (-1.95, 1.5).
    fixedEnd: [
      { arc: { c: [1.5, 2.0], r: 0.5, a0: 0, a1: 270, ccw: false } },
      { line: [[1.5, 1.5], [-1.5, 1.5]] },
      { line: [[-1.5, 1.5], [-1.95, 1.5]] },
    ],
    catcher: { x: -1.95, y: 1.5 },
    // Cells the player may fill. The intended solution: (0,4) spinner
    // N->E, (1,4) straight, (2,4) bumper, (3,4) straight, (4,4)
    // spinner W->S, (4,5) straight, (4,6) straight. The spinner is
    // required: no corner is in the tray. The bumper is the 3-star
    // line: without it the run is noticeably slower.
    placeable: [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [4, 5], [4, 6]],
    // Star thresholds in seconds (run time, gate to catcher).
    // Measured with runSim: bumper-early 1.79s, intended (bumper
    // mid-row) 1.82s, bumper-late 1.84s, bumper on the first drop
    // 1.88s, bumper on the second drop 1.90s, no-bumper 1.97s.
    // Any bumper placement earns 3 stars; the no-bumper line earns 2.
    // A touch tighter than Level 1.
    stars: { three: 1.95, two: 2.1, one: 2.8 },
  },
];

// ---------- validation: bad data fails loudly ----------

function fail(msg) { throw new Error('level data: ' + msg); }
function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
function isPoint(p) { return Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]); }
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

function validateSegment(seg, where) {
  if (seg.line) {
    if (!isPoint(seg.line[0]) || !isPoint(seg.line[1])) fail(where + ': line needs two points');
  } else if (seg.arc) {
    const a = seg.arc;
    if (!isPoint(a.c) || !isNum(a.r) || a.r <= 0 || !isNum(a.a0) || !isNum(a.a1) || typeof a.ccw !== 'boolean') {
      fail(where + ': arc needs c, r > 0, a0, a1, ccw');
    }
  } else {
    fail(where + ': segment must have line or arc');
  }
}

export function validatePracticeBoard(board) {
  if (!board || typeof board !== 'object') fail('practice board must be an object');
  if (!board.id || typeof board.id !== 'string') fail('practice board needs a string id');
  if (!Array.isArray(board.controlPoints) || board.controlPoints.length < 2
    || !board.controlPoints.every(isPoint)) {
    fail(board.id + ': controlPoints needs at least 2 points');
  }
  if (!Array.isArray(board.sections) || board.sections.length < 1) fail(board.id + ': sections missing');
  let expectFrom = 0;
  for (const s of board.sections) {
    if (!isNum(s.from) || !isNum(s.to) || !(s.to > s.from) || Math.abs(s.from - expectFrom) > 1e-9 || !isNum(s.color)) {
      fail(board.id + ': sections must be contiguous from 0 and carry a color');
    }
    expectFrom = s.to;
  }
  if (expectFrom < 1) fail(board.id + ': sections must cover the whole track to 1');
  if (!Array.isArray(board.planks)) fail(board.id + ': planks must be an array');
  for (const p of board.planks) {
    if (!isPoint(p.a) || !isPoint(p.b) || !isNum(p.w) || p.w <= 0) {
      fail(board.id + ': each plank needs a, b, w > 0');
    }
  }
  return board;
}

export function validateLevel(level) {
  if (!level || typeof level !== 'object') fail('level must be an object');
  if (!level.id || typeof level.id !== 'string') fail('level needs a string id');
  if (!level.name || typeof level.name !== 'string') fail(level.id + ': needs a name');
  const g = level.grid;
  if (!g || !Number.isInteger(g.cols) || g.cols < 1 || !Number.isInteger(g.rows) || g.rows < 1
    || !isNum(g.cell) || g.cell <= 0 || !isNum(g.originX) || !isNum(g.originY)) {
    fail(level.id + ': grid needs cols/rows >= 1, cell > 0, originX/originY');
  }
  if (!level.tray || typeof level.tray !== 'object') fail(level.id + ': tray missing');
  let trayTotal = 0;
  for (const [type, n] of Object.entries(level.tray)) {
    if (!PIECE_DEFS[type]) fail(level.id + ': tray has unknown piece type ' + type);
    if (!Number.isInteger(n) || n < 0) fail(level.id + ': tray count for ' + type + ' must be a non-negative integer');
    trayTotal += n;
  }
  if (trayTotal < 1) fail(level.id + ': tray is empty');
  if (!level.gate || !Array.isArray(level.gate.cell) || !inGrid(level, level.gate.cell)
    || !PORTS.includes(level.gate.exit)) {
    fail(level.id + ': gate needs an in-grid cell and a valid exit port');
  }
  for (const key of ['fixedStart', 'fixedEnd']) {
    if (!Array.isArray(level[key]) || level[key].length < 1) fail(level.id + ': ' + key + ' must be a non-empty segment list');
    level[key].forEach((s, i) => validateSegment(s, level.id + ' ' + key + '[' + i + ']'));
  }
  for (const key of ['gapEntry', 'gapExit']) {
    const ge = level[key];
    if (!ge || !Array.isArray(ge.cell) || !inGrid(level, ge.cell) || !PORTS.includes(ge.port)) {
      fail(level.id + ': ' + key + ' needs an in-grid cell and a valid port');
    }
  }
  if (!Array.isArray(level.placeable) || level.placeable.length < 1) fail(level.id + ': placeable must be a non-empty cell list');
  const placeSet = new Set();
  for (const cell of level.placeable) {
    if (!Array.isArray(cell) || !inGrid(level, cell)) fail(level.id + ': placeable cell out of grid: ' + JSON.stringify(cell));
    const k = cellKey(cell);
    if (placeSet.has(k)) fail(level.id + ': duplicate placeable cell ' + k);
    placeSet.add(k);
  }
  if (!placeSet.has(cellKey(level.gapEntry.cell))) fail(level.id + ': gapEntry cell must be placeable');
  if (!placeSet.has(cellKey(level.gapExit.cell))) fail(level.id + ': gapExit cell must be placeable');
  if (!level.catcher || !isNum(level.catcher.x) || !isNum(level.catcher.y)) {
    fail(level.id + ': catcher needs x and y');
  }
  const st = level.stars;
  if (!st || !isNum(st.three) || !isNum(st.two) || !isNum(st.one)
    || !(st.three > 0 && st.three < st.two && st.two < st.one)) {
    fail(level.id + ': stars needs 0 < three < two < one');
  }
  // Continuity: the fixed paths must actually join up with the gate,
  // the gap ports, and the catcher. Expand and check endpoints.
  const startPts = expandSegments(level.fixedStart);
  const endPts = expandSegments(level.fixedEnd);
  const gateCenter = cellCenter(level, level.gate.cell[0], level.gate.cell[1]);
  if (dist(startPts[0], gateCenter) > 1e-6) fail(level.id + ': fixedStart must start at the gate cell center');
  const entryPt = portPoint(level, level.gapEntry.cell, level.gapEntry.port);
  if (dist(startPts[startPts.length - 1], entryPt) > 1e-6) {
    fail(level.id + ': fixedStart must end at the gapEntry port');
  }
  const exitPt = portPoint(level, level.gapExit.cell, level.gapExit.port);
  if (dist(endPts[0], exitPt) > 1e-6) fail(level.id + ': fixedEnd must start at the gapExit port');
  if (dist(endPts[endPts.length - 1], [level.catcher.x, level.catcher.y]) > 1e-6) {
    fail(level.id + ': fixedEnd must end at the catcher');
  }
  return level;
}

export function validateAllLevels() {
  validatePracticeBoard(PRACTICE_BOARD);
  LEVELS.forEach(validateLevel);
  const ids = new Set([PRACTICE_BOARD.id]);
  for (const l of LEVELS) {
    if (ids.has(l.id)) throw new Error('level data: duplicate level id ' + l.id);
    ids.add(l.id);
  }
}
