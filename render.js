// render.js — the Three.js scene.
//
// Everything visual lives here: renderer, camera, lights, board,
// track slab geometry, gate, catcher, planks, grid overlay, marble,
// particles, clouds. It knows nothing about levels or the sim except
// through the points and colors it is handed. Tuning numbers come from
// config.js; the palette comes from the same file.

import * as THREE from './three.module.min.js';
import { BOARD, CAMERA, CATCHER, CLOUDS, CLOUD_WRAP_X, CLOUD_WRAP_WIDTH, GATE, LIGHTS, MARBLE, PALETTE, PARTICLES, TRACK } from './config.js';

// Seeded PRNG (mulberry32) for anything visual that wants randomness.
// Physics never uses it; the particle burst seed is the only caller.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- scene ----------

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CAMERA.pixelRatioMax));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.sky);

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 100);
  camera.position.set(...CAMERA.base);
  camera.lookAt(new THREE.Vector3(...CAMERA.look));

  const hemi = new THREE.HemisphereLight(PALETTE.white, PALETTE.hemiGround, LIGHTS.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(PALETTE.white, LIGHTS.sunIntensity);
  sun.position.set(...LIGHTS.sunPos);
  sun.castShadow = true;
  sun.shadow.mapSize.set(LIGHTS.shadowMapSize, LIGHTS.shadowMapSize);
  sun.shadow.camera.left = LIGHTS.shadowLeft;
  sun.shadow.camera.right = LIGHTS.shadowRight;
  sun.shadow.camera.top = LIGHTS.shadowTop;
  sun.shadow.camera.bottom = LIGHTS.shadowBottom;
  sun.shadow.camera.near = LIGHTS.shadowNear;
  sun.shadow.camera.far = LIGHTS.shadowFar;
  sun.shadow.bias = LIGHTS.shadowBias;
  scene.add(sun);

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    // updateStyle must stay true: the canvas style pins the layout box
    // to the viewport, or the canvas renders at buffer size (2x) and
    // only the top-left quarter of the scene is visible.
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // Board and frame.
  const boardMat = new THREE.MeshStandardMaterial({ color: PALETTE.board, roughness: 1, flatShading: true });
  const board = new THREE.Mesh(new THREE.BoxGeometry(BOARD.width, BOARD.height, 0.2), boardMat);
  board.position.set(0, BOARD.y, BOARD.z);
  board.receiveShadow = true;
  scene.add(board);
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD.frameWidth, BOARD.frameHeight, 0.1),
    new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.9, flatShading: true }),
  );
  frame.position.set(0, BOARD.y, BOARD.frameZ);
  scene.add(frame);

  // Peg holes: small dark discs on the board face, on a grid over the
  // whole board. Holes under a track slab are hidden by the slab.
  {
    const holeGeo = new THREE.CircleGeometry(BOARD.pegRadius, 8);
    const holeMat = new THREE.MeshBasicMaterial({ color: PALETTE.peg });
    const cells = [];
    for (let x = BOARD.pegXMin; x <= BOARD.pegXMax + 0.01; x += BOARD.pegSpacing) {
      for (let y = BOARD.pegYMin; y <= BOARD.pegYMax + 0.01; y += BOARD.pegSpacing) {
        cells.push([x, y]);
      }
    }
    const holes = new THREE.InstancedMesh(holeGeo, holeMat, cells.length);
    const m4 = new THREE.Matrix4();
    cells.forEach(([x, y], i) => { m4.makeTranslation(x, y, BOARD.pegZ); holes.setMatrixAt(i, m4); });
    scene.add(holes);
  }

  // Drifting clouds above the board.
  const clouds = makeClouds(scene);

  return { renderer, scene, camera, clouds };
}

function makeClouds(scene) {
  const cloudMat = new THREE.MeshStandardMaterial({ color: PALETTE.white, roughness: 1, flatShading: true });
  const clouds = [];
  for (const c of CLOUDS) {
    const g = new THREE.Group();
    const parts = [[0, 0, 0, 1.0], [1.1, 0.15, 0, 0.75], [-1.05, 0.1, 0, 0.7], [0.4, 0.45, 0, 0.65]];
    for (const [px, py, pz, r] of parts) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), cloudMat);
      m.position.set(px, py, pz); m.scale.y = 0.6; g.add(m);
    }
    g.position.set(c.x, c.y, c.z); g.scale.setScalar(c.s);
    scene.add(g);
    clouds.push({ g, baseX: c.x, speed: c.speed });
  }
  return clouds;
}

export function driftClouds(clouds, simTime) {
  for (const c of clouds) {
    c.g.position.x = c.baseX + c.speed * simTime;
    if (c.g.position.x > CLOUD_WRAP_X) { c.baseX -= CLOUD_WRAP_WIDTH; c.g.position.x = c.baseX + c.speed * simTime; }
  }
}

// ---------- track slab ----------
// One shared vertex-color material for every slab: the color comes
// from the per-vertex colors, so all pieces share one material.
const slabMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0,
});
slabMaterial.userData.shared = true;

// Frames (tangent, in-plane normal) for a polyline, by finite difference.
function frames(points) {
  const tangents = [], normals = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const t = [dx / len, dy / len];
    tangents.push(t);
    normals.push([t[1], -t[0]]);
  }
  return { tangents, normals };
}

// Build the chunky flat road for a polyline: a slab in the XY plane
// with side walls and raised rails on the front face forming a shallow
// groove the marble sits in. `points` is [[x, y], ...], `colors` is
// [hex, ...] with one color per point.
export function slabGeometry(points, colors) {
  const { normals } = frames(points);
  const posArr = [], colArr = [];
  const tmp = new THREE.Color();
  function quad(a, b, c, d, color) {
    posArr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    posArr.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (let k = 0; k < 6; k++) colArr.push(color.r, color.g, color.b);
  }
  const at = (p, n, s, z) => [p[0] + n[0] * s, p[1] + n[1] * s, z];
  for (let i = 0; i < points.length - 1; i++) {
    const col = tmp.setHex(colors[i]).clone();
    const colDark = col.clone().multiplyScalar(0.55);
    const colUnder = col.clone().multiplyScalar(0.7);
    const c0 = points[i], c1 = points[i + 1];
    const n0 = normals[i], n1 = normals[i + 1];
    const HW = TRACK.halfWidth, ZH = TRACK.zHalf;
    quad(at(c0, n0, HW, ZH), at(c1, n1, HW, ZH), at(c1, n1, -HW, ZH), at(c0, n0, -HW, ZH), col);
    quad(at(c0, n0, -HW, -ZH), at(c1, n1, -HW, -ZH), at(c1, n1, HW, -ZH), at(c0, n0, HW, -ZH), colUnder);
    quad(at(c0, n0, HW, -ZH), at(c1, n1, HW, -ZH), at(c1, n1, HW, ZH), at(c0, n0, HW, ZH), colDark);
    quad(at(c0, n0, -HW, ZH), at(c1, n1, -HW, ZH), at(c1, n1, -HW, -ZH), at(c0, n0, -HW, -ZH), colDark);
    for (const sgn of [1, -1]) {
      const in0 = TRACK.railIn * sgn, out0 = (TRACK.railIn + TRACK.railWidth) * sgn;
      const rInB0 = at(c0, n0, in0, ZH), rOutB0 = at(c0, n0, out0, ZH);
      const rInB1 = at(c1, n1, in0, ZH), rOutB1 = at(c1, n1, out0, ZH);
      const rInT0 = at(c0, n0, in0, ZH + TRACK.railHeight), rOutT0 = at(c0, n0, out0, ZH + TRACK.railHeight);
      const rInT1 = at(c1, n1, in0, ZH + TRACK.railHeight), rOutT1 = at(c1, n1, out0, ZH + TRACK.railHeight);
      quad(rOutT0, rOutT1, rInT1, rInT0, colDark);
      quad(rOutB0, rOutT0, rOutT1, rOutB1, colDark);
      quad(rInT0, rInB0, rInB1, rInT1, colDark);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
  geo.computeVertexNormals();
  return geo;
}

export function slabMesh(points, colors) {
  const mesh = new THREE.Mesh(slabGeometry(points, colors), slabMaterial);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Section color for a fraction along the Practice track.
export function sectionColor(board, frac) {
  for (const s of board.sections) {
    if (frac >= s.from && frac < s.to) return s.color;
  }
  return board.sections[board.sections.length - 1].color;
}

// ---------- fixtures ----------

// Start gate at `point` [x, y] with `tangent` [x, y] (travel direction).
// Two pegs stick out of the board, a bar across their tips in front of
// the marble. The bar swings open around the track tangent on drop.
// Returns { group, barSwing }.
export function buildGate(point, tangent) {
  const t = [tangent[0], tangent[1]];
  const len = Math.hypot(t[0], t[1]) || 1;
  t[0] /= len; t[1] /= len;
  const n = [t[1], -t[0]];
  const group = new THREE.Group();
  const pegMat = new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.8, flatShading: true });
  for (const sgn of [1, -1]) {
    const peg = new THREE.Mesh(new THREE.BoxGeometry(GATE.pegSize, GATE.pegSize, GATE.pegDepth), pegMat);
    peg.position.set(point[0] + n[0] * GATE.pegOffset * sgn, point[1] + n[1] * GATE.pegOffset * sgn, GATE.pegZ);
    peg.castShadow = true;
    group.add(peg);
  }
  const barPivot = new THREE.Group();
  barPivot.position.set(point[0] + n[0] * GATE.pegOffset, point[1] + n[1] * GATE.pegOffset, GATE.barZ);
  {
    const xAxis = new THREE.Vector3(-n[0], -n[1], 0).normalize();
    const zAxis = new THREE.Vector3(t[0], t[1], 0).normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
    barPivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  }
  const barGeo = new THREE.BoxGeometry(GATE.barLength, GATE.barWidth, GATE.barWidth);
  barGeo.translate(GATE.barLength / 2, 0, 0);
  const bar = new THREE.Mesh(barGeo,
    new THREE.MeshStandardMaterial({ color: PALETTE.accent, roughness: 0.7, flatShading: true }));
  bar.castShadow = true;
  const barSwing = new THREE.Group();
  barSwing.add(bar);
  barPivot.add(barSwing);
  group.add(barPivot);
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(GATE.stripWidth, GATE.stripLength, 0.02),
    new THREE.MeshStandardMaterial({ color: PALETTE.white, roughness: 0.8 }),
  );
  strip.position.set(point[0], point[1], GATE.stripZ);
  strip.rotation.z = Math.atan2(t[1], t[0]);
  group.add(strip);
  return { group, barSwing };
}

// Finish catcher at the path end `point` [x, y]. The bowl sits just
// below the path end so the marble drops in over the rim.
// Returns { group, glowRing }.
export function buildCatcher(point) {
  const group = new THREE.Group();
  const bowlMat = new THREE.MeshStandardMaterial({ color: PALETTE.green, roughness: 0.8, flatShading: true, side: THREE.DoubleSide });
  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(CATCHER.bowlTopR, CATCHER.bowlBottomR, CATCHER.bowlHeight, 12, 1, true), bowlMat);
  bowl.position.y = CATCHER.bowlY;
  const bowlBottom = new THREE.Mesh(new THREE.CircleGeometry(CATCHER.bowlBottomR, 12),
    new THREE.MeshStandardMaterial({ color: PALETTE.greenDark, roughness: 0.9 }));
  bowlBottom.rotation.x = -Math.PI / 2;
  bowlBottom.position.y = 0.01;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(CATCHER.rimR, CATCHER.rimTube, 8, 16),
    new THREE.MeshStandardMaterial({ color: PALETTE.gold, roughness: 0.7, flatShading: true }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = CATCHER.rimY;
  bowl.castShadow = rim.castShadow = true;
  group.add(bowl, bowlBottom, rim);
  group.position.set(point[0], point[1] - CATCHER.bowlHeight - CATCHER.rimGap, MARBLE.z);
  const glowRing = new THREE.Mesh(new THREE.RingGeometry(CATCHER.glowInner, CATCHER.glowOuter, 24),
    new THREE.MeshBasicMaterial({ color: PALETTE.gold, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
  glowRing.position.set(point[0], point[1], CATCHER.glowZ);
  return { group, glowRing };
}

// A wooden plank from a to b (flat funnel walls, hole-piece planks).
// Depth defaults to the track slab depth; pass a shallower depth when
// the plank sits under a slab and must not z-fight with it.
export function buildPlank(a, b, w, depth = TRACK.zHalf * 2) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(len, w, depth),
    new THREE.MeshStandardMaterial({ color: PALETTE.plank, roughness: 0.85, flatShading: true }),
  );
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0);
  m.rotation.z = Math.atan2(dy, dx);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Grid overlay for level mode: outlines of the placeable cells.
export function buildGridOverlay(level, color, opacity) {
  const positions = [];
  const h = level.grid.cell / 2;
  const z = -0.12;
  for (const cell of level.placeable) {
    const [cx, cy] = [level.grid.originX + cell[0] * level.grid.cell, level.grid.originY - cell[1] * level.grid.cell];
    const corners = [
      [cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h],
    ];
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      positions.push(a[0], a[1], z, b[0], b[1], z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

// ---------- marble ----------

// Sphere in the groove (center z = MARBLE.z), with a white dot and ring
// so the rolling spin is visible.
export function createMarble() {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: MARBLE.colors[0], roughness: 0.25, metalness: 0.05 });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(MARBLE.radius, 24, 18), material);
  ball.castShadow = true;
  group.add(ball);
  const dotMat = new THREE.MeshBasicMaterial({ color: PALETTE.white });
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), dotMat);
  dot.position.set(0.14, 0.1, 0.12);
  group.add(dot);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(MARBLE.radius - 0.005, 0.02, 8, 24), dotMat);
  group.add(ring);
  group.visible = false;
  return { group, material };
}

// ---------- particles ----------

export function createParticles(scene) {
  const geo = new THREE.BoxGeometry(PARTICLES.size, PARTICLES.size, PARTICLES.size);
  const list = [];
  for (let i = 0; i < PARTICLES.count; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: PALETTE.white, transparent: true, opacity: 0 }));
    m.visible = false;
    scene.add(m);
    list.push({ mesh: m, vel: new THREE.Vector3(), life: 0, spin: new THREE.Vector3() });
  }
  function burst(origin, seed) {
    const rnd = mulberry32(seed);
    for (const p of list) {
      p.mesh.visible = true;
      p.mesh.position.copy(origin);
      p.mesh.material.color.setHex(MARBLE.colors[Math.floor(rnd() * MARBLE.colors.length)]);
      p.mesh.material.opacity = 1;
      p.mesh.scale.setScalar(1);
      const a = rnd() * Math.PI * 2;
      const up = PARTICLES.upMin + rnd() * (PARTICLES.upMax - PARTICLES.upMin);
      const out = PARTICLES.outMin + rnd() * (PARTICLES.outMax - PARTICLES.outMin);
      p.vel.set(Math.cos(a) * out, up, Math.sin(a) * out);
      p.spin.set(rnd() * 8, rnd() * 8, rnd() * 8);
      p.life = PARTICLES.life;
    }
  }
  function step(dt) {
    for (const p of list) {
      if (!p.mesh.visible) continue;
      p.life -= dt;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      p.vel.y -= PARTICLES.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.material.opacity = Math.min(1, p.life / 0.4);
    }
  }
  return { list, burst, step };
}

// ---------- group cleanup ----------

export function clearGroup(group) {
  for (const child of [...group.children]) {
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material && !obj.material.userData.shared) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    group.remove(child);
  }
}
