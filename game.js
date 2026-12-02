// game.js — the orchestrator.
//
// Wires the modules together: sim (sim.js), rendering (render.js),
// audio (audio.js), UI (ui.js), levels (levels.js), pieces
// (pieces.js), config (config.js). Owns the state machine, the layout,
// the save, and the animation loop. Adding a level is adding data in
// levels.js; this file never hardcodes a level, a piece, or a number
// that belongs in config.

import * as THREE from './three.module.min.js';
import {
  applyPalette, BUMPER, CAMERA, FALL, FEEL, GATE, GRID, MARBLE, PALETTE,
  PARTICLES, PLANK, SAVE_KEY, SIM, SPINNER, TRACK,
} from './config.js';
import { LEVELS, PRACTICE_BOARD, validateAllLevels } from './levels.js';
import {
  PIECE_DEFS, pieceExit, cellCenter, portPoint, cellKey, inGrid,
  expandSegments, resample, sampleCatmullRom,
} from './pieces.js';
import {
  buildLevelPath, buildPracticePath, createRun, simStep, runSim,
  createFall, stepFall, starsForTime,
} from './sim.js';
import {
  createScene, driftClouds, slabMesh, sectionColor, buildGate,
  buildCatcher, buildPlank, buildGridOverlay, createMarble,
  createParticles, clearGroup,
} from './render.js';
import { ensureAudio, setHum, tick, placeBlip, removeThud, chime, haptic } from './audio.js';
import { createUI } from './ui.js';

// ---------- save ----------
let save = { runs: 0, saved: 0, bestMs: 0, lastMs: 0, levels: {} };
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const p = JSON.parse(raw);
    if (p && typeof p === 'object') save = { ...save, ...p, levels: { ...(p.levels || {}) } };
  }
} catch (e) { /* fresh save */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
function fmt(ms) { return (ms / 1000).toFixed(1) + 's'; }

// ---------- boot ----------
applyPalette();
try {
  validateAllLevels();
} catch (e) {
  document.getElementById('error-msg').textContent = 'Level data failed to load: ' + e.message;
  document.getElementById('error-overlay').classList.remove('hidden');
  throw e;
}

const canvas = document.getElementById('scene');
const { renderer, scene, camera, clouds } = createScene(canvas);
const boardGroup = new THREE.Group();
scene.add(boardGroup);
const pieceGroup = new THREE.Group(); // placed pieces only, rebuilt on layout change
boardGroup.add(pieceGroup);
const { group: marbleGroup, material: marbleMat } = createMarble();
scene.add(marbleGroup);
const particles = createParticles(scene);
const marbleQuat = new THREE.Quaternion();
const ZP = new THREE.Vector3(0, 0, 1);

// Fail marker: red ring + X at the point where the marble left the track.
const failMarker = new THREE.Group();
{
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 24),
    new THREE.MeshBasicMaterial({ color: PALETTE.fail, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  failMarker.add(ring);
  const barMat = new THREE.MeshBasicMaterial({ color: PALETTE.fail });
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.02), barMat);
    bar.rotation.z = angle;
    failMarker.add(bar);
  }
  failMarker.position.z = 0.2;
  failMarker.visible = false;
  scene.add(failMarker);
}

// ---------- state ----------
let mode = 'level'; // 'level' | 'practice'
let levelIndex = 0;
let level = LEVELS[levelIndex];
let layout = new Map(); // "col,row" -> { type, rot }
let trayRemaining = { ...level.tray };
let selection = null; // { type, rot } | null
let runState = 'idle'; // idle | rolling | falling | finished
let currentPath = null; // sim path object
let currentComplete = false; // the path reaches the catcher
let fallPoint = null, fallTangent = null;
let run = createRun();
let fall = null;
let nextJoint = 1;
let acc = 0, simTime = 0, shakeT = 0, squashT = 0;
let lastWin = null; // { ms, stars } of the last win, for tests
let lastFall = null; // { x, y } of the last fall point, for tests
const clock = new THREE.Clock();

let gateBar = null; // barSwing group of the current gate
let glowRing = null; // glow ring of the current catcher
let gatePoint = null; // [x, y] of the current gate (tap to drop)
let catcherPoint = null; // [x, y] of the current catcher
let spinnerPaddles = []; // rotating paddle groups of placed spinners

// ---------- board builders ----------

function levelInfo() {
  const best = save.levels[level.id];
  return {
    name: 'Level ' + (levelIndex + 1) + ' - ' + level.name,
    stars: level.stars,
    bestMs: best ? best.bestMs : 0,
    bestStars: best ? best.stars : 0,
  };
}

// ---------- unlocks ----------
// A level unlocks when the previous level is cleared. The unlock is
// derived from the clear record in the save (no separate flag): the
// clear persists in localStorage, so the unlock persists with it.
// Level 2 (and the bumper and spinner in its tray) unlock on clearing
// Level 1.
function isLevelUnlocked(i) {
  return i === 0 || !!save.levels[LEVELS[i - 1].id];
}

function levelList() {
  return LEVELS.map((l, i) => {
    const best = save.levels[l.id];
    return {
      index: i,
      name: 'Level ' + (i + 1) + ' - ' + l.name,
      unlocked: isLevelUnlocked(i),
      bestMs: best ? best.bestMs : 0,
      stars: best ? best.stars : 0,
      lockHint: i === 0 ? '' : 'CLEAR LEVEL ' + i + ' TO UNLOCK',
    };
  });
}

function buildPracticeBoard() {
  clearGroup(boardGroup);
  // The practice board has no placed pieces: clear the piece group
  // or the level's pieces stay visible over the practice track.
  clearGroup(pieceGroup);
  spinnerPaddles = [];
  boardGroup.add(pieceGroup);
  const spline = sampleCatmullRom(PRACTICE_BOARD.controlPoints, 600);
  const colors = spline.map((_, i) => sectionColor(PRACTICE_BOARD, i / (spline.length - 1)));
  boardGroup.add(slabMesh(spline, colors));
  for (const p of PRACTICE_BOARD.planks) {
    const plank = buildPlank(p.a, p.b, p.w);
    plank.position.z = PLANK.zOffset;
    boardGroup.add(plank);
  }
  const start = spline[0];
  const tangent = [spline[1][0] - start[0], spline[1][1] - start[1]];
  const gate = buildGate(start, tangent);
  boardGroup.add(gate.group);
  gateBar = gate.barSwing;
  gatePoint = start;
  const end = spline[spline.length - 1];
  const catcher = buildCatcher(end);
  boardGroup.add(catcher.group, catcher.glowRing);
  glowRing = catcher.glowRing;
  catcherPoint = end;
  currentPath = buildPracticePath(PRACTICE_BOARD);
  currentComplete = true;
  fallPoint = null;
  fallTangent = null;
}

function buildLevelBoard() {
  clearGroup(boardGroup);
  boardGroup.add(pieceGroup);
  const startPts = expandSegments(level.fixedStart);
  const startMesh = resample(startPts, TRACK.meshStep);
  boardGroup.add(slabMesh(startMesh, startMesh.map(() => PALETTE.orange)));
  const endPts = expandSegments(level.fixedEnd);
  const endMesh = resample(endPts, TRACK.meshStep);
  boardGroup.add(slabMesh(endMesh, endMesh.map(() => PALETTE.green)));
  boardGroup.add(buildGridOverlay(level, GRID.color, GRID.opacity));
  const gate = buildGate(startPts[0], [0, -1]);
  boardGroup.add(gate.group);
  gateBar = gate.barSwing;
  gatePoint = startPts[0];
  const catcher = buildCatcher([level.catcher.x, level.catcher.y]);
  boardGroup.add(catcher.group, catcher.glowRing);
  glowRing = catcher.glowRing;
  catcherPoint = [level.catcher.x, level.catcher.y];
  rebuildLevelPieces();
}

// Rebuild placed-piece meshes and the sim path from the layout.
// Called on every layout change; cheap (at most a handful of pieces).
// The mesh for each piece uses the entry port the chain actually takes
// through it (a hole piece's shape depends on its entry); a piece the
// chain never reaches uses its first port as the default.
function rebuildLevelPieces() {
  clearGroup(pieceGroup);
  spinnerPaddles = [];
  const built = buildLevelPath(level, layout);
  for (const [key, piece] of layout) {
    const [col, row] = key.split(',').map(Number);
    const [cx, cy] = cellCenter(level, col, row);
    const def = PIECE_DEFS[piece.type];
    const entry = built.entries.get(key) ?? def.rotations[piece.rot].ports[0];
    const pts = expandSegments(def.path(cx, cy, level.grid.cell, piece.rot, entry));
    const meshPts = resample(pts, TRACK.meshStep);
    pieceGroup.add(slabMesh(meshPts, meshPts.map(() => def.color)));
    if (piece.type === 'hole') addHoleDecor(pieceGroup, cx, cy);
    if (piece.type === 'bumper') addBumperDecor(pieceGroup, cx, cy, piece.rot);
    if (piece.type === 'spinner') addSpinnerPaddle(pieceGroup, cx, cy);
  }
  currentPath = built.path;
  currentComplete = built.complete;
  fallPoint = built.fallPoint;
  fallTangent = built.fallTangent;
}

// Hole piece dressing: two wooden planks flanking the drop, peeking
// out above and below the slab, with a dark hole showing between them.
function addHoleDecor(group, cx, cy) {
  const w = 0.7; // wider than the slab so the plank edges show
  const depth = TRACK.zHalf * 2 - 0.02; // just behind the slab face
  const left = buildPlank([cx - 0.5, cy], [cx - 0.25, cy], w, depth);
  const right = buildPlank([cx + 0.25, cy], [cx + 0.5, cy], w, depth);
  group.add(left, right);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16),
    new THREE.MeshBasicMaterial({ color: PALETTE.ink }));
  disc.position.set(cx, cy, -0.13);
  group.add(disc);
}

// Bumper dressing: two white stripes across the road at the boost
// pad, marking where the marble gets its kick. The stripe group
// rotates with the piece so the stripes stay across the road.
function addBumperDecor(group, cx, cy, rot) {
  const g = new THREE.Group();
  g.position.set(cx, cy, BUMPER.stripeZ);
  g.rotation.z = rot * Math.PI / 2;
  const mat = new THREE.MeshBasicMaterial({ color: PALETTE.white });
  for (const off of [-BUMPER.stripeGap, BUMPER.stripeGap]) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(BUMPER.stripeLength, BUMPER.stripeWidth, BUMPER.stripeDepth), mat);
    stripe.position.set(0, off, 0);
    g.add(stripe);
  }
  group.add(g);
}

// Spinner paddle: a bar across the cell on a hub, sweeping just above
// the rails. The group is tracked in spinnerPaddles so animate() can
// rotate it with the run clock (see the determinism note in config.js).
function addSpinnerPaddle(group, cx, cy) {
  const g = new THREE.Group();
  g.position.set(cx, cy, SPINNER.paddleZ);
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(SPINNER.paddleLength, SPINNER.paddleWidth, SPINNER.paddleDepth),
    // White on the blue slab, so the sweeping paddle reads clearly
    // against the piece it sits on.
    new THREE.MeshStandardMaterial({ color: PALETTE.white, roughness: 0.7, flatShading: true }));
  bar.castShadow = true;
  g.add(bar);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(SPINNER.hubRadius, SPINNER.hubRadius, SPINNER.hubDepth, 12),
    new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.8, flatShading: true }));
  hub.rotation.x = Math.PI / 2;
  g.add(hub);
  g.rotation.z = SPINNER.angle0;
  group.add(g);
  spinnerPaddles.push(g);
}

// ---------- level loading and mode ----------

function loadLevel(i) {
  levelIndex = i;
  level = LEVELS[levelIndex];
  layout = new Map();
  trayRemaining = { ...level.tray };
  selection = null;
  runState = 'idle';
  marbleGroup.visible = false;
  failMarker.visible = false;
  ui.buildTray(level);
  ui.setTray(trayRemaining, selection);
  buildLevelBoard();
  ui.setMode('level', 'LEVEL ' + (levelIndex + 1));
  ui.refreshHud(save, levelInfo());
  ui.setDrop('DROP', false);
  ui.setHint('TAP A PIECE, TAP A CELL TO PLACE IT');
  ui.hideFail();
}

function setMode(next) {
  mode = next;
  runState = 'idle';
  marbleGroup.visible = false;
  failMarker.visible = false;
  setHum(0);
  if (mode === 'practice') {
    buildPracticeBoard();
    ui.setMode('practice', 'LEVEL ' + (levelIndex + 1));
    ui.refreshHud(save, null);
    ui.setHint('TAP DROP, OR TAP THE GATE');
  } else {
    buildLevelBoard();
    ui.setMode('level', 'LEVEL ' + (levelIndex + 1));
    ui.refreshHud(save, levelInfo());
    ui.setHint('TAP A PIECE, TAP A CELL TO PLACE IT');
  }
  ui.setDrop('DROP', false);
  ui.hideFail();
}

// ---------- placement ----------

function canPlace() {
  return mode === 'level' && runState !== 'rolling' && runState !== 'falling';
}

function afterLayoutChange() {
  rebuildLevelPieces();
  ui.setTray(trayRemaining, selection);
  ui.hideFail();
  failMarker.visible = false;
}

function placeAt(col, row) {
  if (!selection) return false;
  const key = cellKey([col, row]);
  if (layout.has(key)) return false; // occupied: tap removes instead
  if ((trayRemaining[selection.type] ?? 0) <= 0) return false;
  layout.set(key, { type: selection.type, rot: selection.rot });
  trayRemaining[selection.type] -= 1;
  if (trayRemaining[selection.type] <= 0) selection = null;
  placeBlip();
  afterLayoutChange();
  return true;
}

function removeAt(col, row) {
  const key = cellKey([col, row]);
  const piece = layout.get(key);
  if (!piece) return false;
  layout.delete(key);
  trayRemaining[piece.type] = (trayRemaining[piece.type] ?? 0) + 1;
  removeThud();
  afterLayoutChange();
  return true;
}

function clearLayout() {
  if (layout.size === 0) return;
  layout.clear();
  trayRemaining = { ...level.tray };
  selection = null;
  removeThud();
  afterLayoutChange();
}

// Tap a cell on the board: gate drops, placeable cells place/remove.
function handleCellTap(col, row) {
  if (!canPlace()) return;
  const key = cellKey([col, row]);
  if (key === cellKey(level.gate.cell)) { drop(); return; }
  if (!level.placeable.some((c) => c[0] === col && c[1] === row)) return;
  if (layout.has(key)) { removeAt(col, row); return; }
  if (selection) placeAt(col, row);
}

// Canvas pointer: unproject onto the z=0 plane, find the cell, or the gate.
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
canvas.addEventListener('pointerdown', (e) => {
  if (runState === 'rolling' || runState === 'falling') return;
  const r = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const origin = raycaster.ray.origin, dir = raycaster.ray.direction;
  if (Math.abs(dir.z) < 1e-6) return;
  const t = -origin.z / dir.z;
  if (t < 0) return;
  const x = origin.x + dir.x * t;
  const y = origin.y + dir.y * t;
  // Tap the gate to drop (generous radius around the gate point).
  if (gatePoint && Math.hypot(x - gatePoint[0], y - gatePoint[1]) < 0.7) { drop(); return; }
  if (mode !== 'level') return;
  const col = Math.round((x - level.grid.originX) / level.grid.cell);
  const row = Math.round((level.grid.originY - y) / level.grid.cell);
  if (!inGrid(level, [col, row])) return;
  handleCellTap(col, row);
});

// ---------- drop, finish, fail ----------

function drop() {
  if (runState === 'rolling' || runState === 'falling') return;
  if (!currentPath) return;
  ensureAudio();
  // Random color per drop. Color never affects the outcome.
  marbleMat.color.setHex(MARBLE.colors[Math.floor(Math.random() * MARBLE.colors.length)]);
  run = createRun();
  nextJoint = 1;
  runState = 'rolling';
  marbleGroup.visible = true;
  marbleGroup.scale.setScalar(1);
  const start = currentPath.posAt(0);
  marbleGroup.position.set(start[0], start[1], MARBLE.z);
  marbleQuat.identity();
  marbleGroup.quaternion.copy(marbleQuat);
  failMarker.visible = false;
  ui.hideFail();
  ui.setDrop('ROLLING', true);
  // A run counts when the marble is released, win or fall. Only a
  // caught marble counts as saved.
  save.runs += 1;
  persist();
  ui.refreshHud(save, mode === 'level' ? levelInfo() : null);
}

function finishRun() {
  runState = 'finished';
  const ms = run.steps * SIM.fixedDt * 1000; // deterministic: counted in sim steps
  save.saved += 1; save.lastMs = ms;
  if (!save.bestMs || ms < save.bestMs) save.bestMs = ms;
  let stars = 0, isNewBest = false;
  if (mode === 'level') {
    stars = starsForTime(level, ms);
    const prev = save.levels[level.id];
    if (!prev || ms < prev.bestMs) {
      save.levels[level.id] = { bestMs: ms, stars };
      isNewBest = true;
    }
    lastWin = { ms, stars };
  } else {
    lastWin = { ms, stars: 0 };
  }
  persist();
  ui.refreshHud(save, mode === 'level' ? levelInfo() : null);
  chime(); haptic();
  particles.burst(marbleGroup.position.clone(), (save.runs * PARTICLES.seedHash) >>> 0);
  shakeT = FEEL.shakeTime;
  squashT = FEEL.squashTime;
  setHum(0);
  ui.setDrop('DROP AGAIN', false);
  if (mode === 'level') {
    const best = save.levels[level.id];
    ui.showWin({ ms, stars, bestMs: best.bestMs, isNewBest });
  }
  setTimeout(() => {
    if (runState === 'finished') { runState = 'idle'; ui.setDrop('DROP', false); }
  }, FEEL.finishIdleDelayMs);
}

function startFall() {
  runState = 'falling';
  fall = createFall(fallPoint, fallTangent, run.v);
  setHum(0);
}

function failRun() {
  runState = 'idle';
  fall = null;
  lastFall = { x: fallPoint[0], y: fallPoint[1] };
  marbleGroup.visible = false;
  failMarker.position.set(fallPoint[0], fallPoint[1], 0.2);
  failMarker.visible = true;
  ui.showFail('THE MARBLE FELL OFF. PLACE A PIECE WHERE IT DROPPED AND RUN IT AGAIN.');
  ui.setDrop('DROP', false);
  setHum(0);
}

// ---------- tray selection ----------

function selectTray(type) {
  if (selection && selection.type === type) { rotateSelection(); return; }
  if ((trayRemaining[type] ?? 0) <= 0) return;
  selection = { type, rot: 0 };
  ui.setTray(trayRemaining, selection);
}

function rotateSelection() {
  if (!selection) return;
  const def = PIECE_DEFS[selection.type];
  selection.rot = (selection.rot + 1) % def.rotations.length;
  ui.setTray(trayRemaining, selection);
}

// Place a piece directly (used by tests): respects tray counts.
function placePiece(col, row, type, rot) {
  if ((trayRemaining[type] ?? 0) <= 0) return false;
  selection = { type, rot: rot % PIECE_DEFS[type].rotations.length };
  return placeAt(col, row);
}

// ---------- animate: fixed-step sim, variable render ----------

// Deterministic wobble for the finish camera shake (no Math.random).
function detNoise(t) {
  const x = Math.sin(t * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);

  // Fixed-step accumulator: the sim never sees variable dt.
  acc += dt;
  while (acc >= SIM.fixedDt) {
    acc -= SIM.fixedDt;
    simTime += SIM.fixedDt;
    if (runState === 'rolling') {
      const done = simStep(currentPath, run);
      if (run.s >= nextJoint) { if (run.v > SIM.startSpeed) tick(); nextJoint += 1; }
      const s = Math.min(run.s, currentPath.totalLen);
      const p = currentPath.posAt(s);
      const t = currentPath.tangentAt(s);
      const axis = new THREE.Vector3().crossVectors(ZP, new THREE.Vector3(t[0], t[1], 0)).normalize();
      const dq = new THREE.Quaternion().setFromAxisAngle(axis, (run.v / MARBLE.radius) * SIM.fixedDt);
      marbleQuat.premultiply(dq);
      marbleGroup.quaternion.copy(marbleQuat);
      if (done) {
        run.s = currentPath.totalLen;
        const end = currentPath.posAt(currentPath.totalLen);
        marbleGroup.position.set(end[0], end[1], MARBLE.z);
        if (currentComplete) finishRun();
        else startFall();
      } else {
        marbleGroup.position.set(p[0], p[1], MARBLE.z);
        setHum(run.v);
        ui.setDrop('ROLLING ' + (run.steps * SIM.fixedDt).toFixed(1) + 's', true);
      }
    } else if (runState === 'falling' && fall) {
      stepFall(fall);
      marbleGroup.position.set(fall.x, fall.y, MARBLE.z);
      if (fall.y < FALL.failY || Math.abs(fall.x) > FALL.failX) failRun();
    }
  }

  // Clouds drift on sim time (deterministic, frame-rate independent).
  driftClouds(clouds, simTime);

  // Spinner paddles: angle follows RUN time (steps since the drop),
  // never global time, so the paddle phase at contact is the same for
  // every drop of the same layout (the sim event uses the same clock).
  // Idle: paddles rest at angle0, so a drop never snaps the paddle.
  const paddleTime = runState === 'idle' ? 0 : run.steps * SIM.fixedDt;
  for (const p of spinnerPaddles) {
    p.rotation.z = SPINNER.angle0 + SPINNER.angularSpeed * paddleTime;
  }

  // Gate bar swing: opens fast on drop, holds, settles back.
  if (gateBar && (runState === 'rolling' || runState === 'finished')) {
    const barT = run.steps * SIM.fixedDt;
    if (barT < GATE.settleTime) {
      const rise = Math.min(barT / GATE.openTime, 1);
      const fall = barT > GATE.holdTime
        ? Math.max(0, 1 - (barT - GATE.holdTime) / (GATE.settleTime - GATE.holdTime)) : 1;
      gateBar.rotation.z = GATE.swingAngle * rise * fall;
    } else {
      gateBar.rotation.z = 0;
    }
  } else if (gateBar) {
    gateBar.rotation.z = 0;
  }

  // Squash on finish.
  if (squashT > 0) {
    squashT -= dt;
    const k = Math.max(0, squashT / FEEL.squashTime);
    marbleGroup.scale.set(1 + FEEL.squashWide * k, 1 - FEEL.squashFlat * k, 1 + FEEL.squashWide * k);
    if (squashT <= 0) marbleGroup.scale.setScalar(1);
  }

  particles.step(dt);

  // Finish glow pulse (driven by sim time).
  if (glowRing) {
    glowRing.material.opacity = runState === 'finished'
      ? 0.55 * Math.max(0, 1 - (simTime % 1)) : 0;
  }

  // Camera shake on finish (deterministic noise).
  if (shakeT > 0) {
    shakeT -= dt;
    const k = shakeT / FEEL.shakeTime;
    camera.position.set(
      CAMERA.base[0] + (detNoise(simTime * 91.7) - 0.5) * FEEL.shakeAmp * k,
      CAMERA.base[1] + (detNoise(simTime * 47.3) - 0.5) * FEEL.shakeAmp * k,
      CAMERA.base[2],
    );
  } else {
    camera.position.set(...CAMERA.base);
  }
  camera.lookAt(new THREE.Vector3(...CAMERA.look));

  renderer.render(scene, camera);
}

// ---------- UI wiring ----------

const ui = createUI({
  onDrop: drop,
  onReset: () => {
    save = { runs: 0, saved: 0, bestMs: 0, lastMs: 0, levels: {} };
    persist();
    ui.refreshHud(save, mode === 'level' ? levelInfo() : null);
    ui.setDrop('DROP', false);
  },
  onMode: setMode,
  onTrayButton: selectTray,
  onRotate: rotateSelection,
  onClear: () => { if (mode === 'level') clearLayout(); },
  onReplay: () => { runState = 'idle'; ui.setDrop('DROP', false); },
  onNext: () => {
    if (levelIndex + 1 < LEVELS.length) loadLevel(levelIndex + 1);
    else ui.showComingSoon(LEVELS.length + 1);
  },
  onPractice: () => setMode('practice'),
  onLevels: () => ui.showLevels(levelList(), (i) => {
    if (isLevelUnlocked(i)) { ui.hideLevels(); loadLevel(i); }
  }),
});

// ---------- boot ----------

loadLevel(0);
animate();

// ---------- test hooks ----------
window.__marbleRun = {
  get mode() { return mode; },
  get levelIndex() { return levelIndex; },
  get state() { return runState; },
  get runs() { return save.runs; },
  get saved() { return save.saved; },
  get bestMs() { return save.bestMs; },
  get lastMs() { return save.lastMs; },
  get totalLen() { return currentPath ? currentPath.totalLen : 0; },
  get sPos() { return run.s; },
  get steps() { return run.steps; },
  get complete() { return currentComplete; },
  get layout() { return [...layout.entries()].map(([k, v]) => [k, v.type, v.rot]); },
  get trayRemaining() { return { ...trayRemaining }; },
  get selection() { return selection ? { ...selection } : null; },
  get lastWin() { return lastWin ? { ...lastWin } : null; },
  get lastFall() { return lastFall ? { ...lastFall } : null; },
  get levelId() { return level.id; },
  get levelCount() { return LEVELS.length; },
  get unlockedLevels() { return LEVELS.map((l, i) => ({ id: l.id, unlocked: isLevelUnlocked(i) })); },
  get levelList() { return levelList(); },
  drop,
  setMode,
  loadLevel,
  placeAt,
  removeAt,
  clearLayout,
  placePiece,
  selectTray,
  rotateSelection,
  runSim: () => runSim(currentPath),
  runSimForLayout: () => {
    const built = buildLevelPath(level, layout);
    const r = runSim(built.path);
    return { complete: built.complete, steps: r.steps, ms: r.ms, fallPoint: built.fallPoint };
  },
  // Project a board-plane world point to client (screen) coordinates,
  // so tests can tap real canvas cells like a finger would.
  worldToScreen: (x, y) => {
    const v = new THREE.Vector3(x, y, 0).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width + r.left, y: ((1 - v.y) / 2) * r.height + r.top };
  },
  debug: {
    camera, scene, renderer, boardGroup, pieceGroup, marbleGroup,
    get gatePoint() { return gatePoint; },
    get catcherPoint() { return catcherPoint; },
    get path() { return currentPath; },
  },
};
