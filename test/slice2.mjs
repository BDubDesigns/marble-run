// test/slice2.mjs — Slice 2 headless verification.
//
// Run: node test/slice2.mjs  (needs `npm i -D playwright` first)
// Serves the repo over HTTP, loads it at phone portrait size, plays
// Level 1 through the test hooks AND through real canvas taps, and
// checks determinism, win/fail, stars, tray counts, and Practice mode.
// Exits non-zero on any failure. Screenshots go to test/shots/.

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'test', 'shots');
const PORT = 8901;
const URL = `http://127.0.0.1:${PORT}/`;

mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail = '') {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }

async function waitFor(page, fn, timeout = 15000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(fn)) return true;
    await page.waitForTimeout(100);
  }
  throw new Error('timed out waiting for ' + label);
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], {
  stdio: 'ignore',
});
async function serverUp() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(URL); if (r.ok) return; } catch (e) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('http server did not come up');
}

let browser;
function findCachedChromium() {
  // Prefer an already-downloaded Chromium over fetching another one:
  // pick the newest chromium-*/chrome-linux64/chrome in the Playwright cache.
  const cache = path.join(process.env.HOME || '~', '.cache', 'ms-playwright');
  try {
    const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      const p = path.join(cache, d, 'chrome-linux64', 'chrome');
      if (existsSync(p)) return p;
    }
  } catch (e) { /* no cache: fall through to the default launch */ }
  return undefined;
}
async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (e) {
    const exe = findCachedChromium();
    if (!exe) throw e;
    console.log('default launch failed, retrying with cached Chromium: ' + exe);
    return await chromium.launch({ headless: true, executablePath: exe });
  }
}
try {
  await serverUp();
  browser = await launchBrowser();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto(URL, { waitUntil: 'load' });
  await waitFor(page, () => !!window.__marbleRun, 15000, '__marbleRun');
  const mr = (expr) => page.evaluate(expr);

  // 1. Initial state.
  check('boots in level mode', (await mr(`__marbleRun.mode`)) === 'level');
  check('level 1 loaded', (await mr(`__marbleRun.levelId`)) === 'level-1');
  check('tray counts from level data',
    JSON.stringify(await mr(`__marbleRun.trayRemaining`)) === JSON.stringify({ straight: 3, corner: 2, hole: 1 }));
  await page.screenshot({ path: path.join(SHOTS, '01-initial.png') });

  // 2. Rotation cycles through a piece's rotations; hole has one.
  await mr(`__marbleRun.selectTray('corner')`);
  let rots = [];
  for (let i = 0; i < 4; i++) { await mr(`__marbleRun.rotateSelection()`); rots.push((await mr(`__marbleRun.selection`)).rot); }
  check('corner rotates 1,2,3,0', JSON.stringify(rots) === JSON.stringify([1, 2, 3, 0]), rots.join(','));
  await mr(`__marbleRun.selectTray('hole')`);
  await mr(`__marbleRun.rotateSelection()`);
  check('hole has a single rotation', (await mr(`__marbleRun.selection`)).rot === 0);

  // 3. Place the intended solution through the hooks.
  const placed = await mr(`(() => {
    __marbleRun.clearLayout();
    const ok = [
      __marbleRun.placePiece(4, 4, 'corner', 3),
      __marbleRun.placePiece(3, 4, 'straight', 1),
      __marbleRun.placePiece(2, 4, 'hole', 0),
      __marbleRun.placePiece(2, 5, 'straight', 0),
      __marbleRun.placePiece(2, 6, 'straight', 0),
    ];
    return { ok, layout: __marbleRun.layout, tray: __marbleRun.trayRemaining };
  })()`);
  check('intended solution places', placed.ok.every(Boolean) && placed.layout.length === 5, JSON.stringify(placed));
  check('tray counts consumed',
    JSON.stringify(placed.tray) === JSON.stringify({ straight: 0, corner: 1, hole: 0 }));
  await page.screenshot({ path: path.join(SHOTS, '02-placed.png') });

  // 4. Pure-sim determinism + time.
  const sim1 = await mr(`__marbleRun.runSimForLayout()`);
  const sim2 = await mr(`__marbleRun.runSimForLayout()`);
  check('winning layout completes', sim1.complete === true);
  check('pure sim is deterministic', sim1.ms === sim2.ms && sim1.steps === sim2.steps, sim1.ms + 'ms');
  check('intended run is ~1.76s', approx(sim1.ms, 1758, 5), sim1.ms + 'ms');

  // 5. Live win: drop, watch it finish, check the win card.
  const runsBefore = await mr(`__marbleRun.runs`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 15000, 'live win');
  const win1 = await mr(`__marbleRun.lastWin`);
  check('live win earns 3 stars', win1 && win1.stars === 3, JSON.stringify(win1));
  check('live run time matches pure sim', win1 && approx(win1.ms, sim1.ms, 1), (win1 && win1.ms) + 'ms');
  check('runs counter increments', (await mr(`__marbleRun.runs`)) === runsBefore + 1);
  const overlayVisible = await mr(`!document.getElementById('win-overlay').classList.contains('hidden')`);
  check('win overlay shows', overlayVisible);
  const winTime = await mr(`document.getElementById('win-time').textContent`);
  check('win card shows 1.8s', winTime === '1.8s', winTime);
  const winStars = await mr(`document.getElementById('win-stars').textContent`);
  check('win card shows 3 stars', winStars === '★★★', winStars);
  await page.screenshot({ path: path.join(SHOTS, '03-win.png') });

  // 6. REPLAY and re-run: the live run must be bit-identical.
  await page.click('#win-replay');
  check('replay closes the overlay',
    await mr(`document.getElementById('win-overlay').classList.contains('hidden')`));
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 15000, 'second live win');
  const win2 = await mr(`__marbleRun.lastWin`);
  check('second live run is identical', win2 && win2.ms === win1.ms, (win2 && win2.ms) + 'ms vs ' + win1.ms + 'ms');

  // 7. REPLAY closes the overlay; the Practice tab switches mode.
  // (NEXT to Level 2 is covered by the Slice 3 test.)
  await page.click('#win-replay');
  check('replay closes the overlay',
    await mr(`document.getElementById('win-overlay').classList.contains('hidden')`));
  await page.click('#tab-practice');
  check('practice tab switches mode', (await mr(`__marbleRun.mode`)) === 'practice');

  // 8. Practice mode: fixed track, tray hidden, ~2.1s run.
  check('tray hidden in practice',
    await mr(`document.getElementById('tray').classList.contains('hidden')`));
  check('practice hides placed pieces',
    (await mr(`__marbleRun.debug.pieceGroup.children.length`)) === 0);
  const pRunsBefore = await mr(`__marbleRun.runs`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 15000, 'practice finish');
  check('practice run finishes', (await mr(`__marbleRun.runs`)) === pRunsBefore + 1);
  const pMs = await mr(`__marbleRun.lastMs`);
  check('practice run is ~2.1s', approx(pMs, 2100, 150), pMs + 'ms');
  await page.screenshot({ path: path.join(SHOTS, '05-practice.png') });

  // 9. Corner variant also wins (second valid solution).
  await mr(`__marbleRun.setMode('level')`);
  check('returning to level restores placed pieces',
    (await mr(`__marbleRun.debug.pieceGroup.children.length`)) > 0);
  const variant = await mr(`(() => {
    __marbleRun.clearLayout();
    __marbleRun.placePiece(4, 4, 'corner', 3);
    __marbleRun.placePiece(3, 4, 'straight', 1);
    __marbleRun.placePiece(2, 4, 'corner', 1);
    __marbleRun.placePiece(2, 5, 'straight', 0);
    __marbleRun.placePiece(2, 6, 'straight', 0);
    return __marbleRun.runSimForLayout();
  })()`);
  check('corner variant completes', variant.complete === true);
  check('corner variant is ~1.74s', approx(variant.ms, 1742, 5), variant.ms + 'ms');
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 15000, 'variant win');
  check('corner variant earns 3 stars', (await mr(`__marbleRun.lastWin`)).stars === 3);
  await page.click('#win-replay');

  // 10. Empty layout: the marble falls at the gap entry.
  await mr(`__marbleRun.clearLayout()`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.lastFall !== null, 15000, 'fall recorded');
  await waitFor(page, () => __marbleRun.state === 'idle', 15000, 'back to idle after fail');
  const fall = await mr(`__marbleRun.lastFall`);
  check('empty layout falls at the gap entry', fall && approx(fall.x, 2, 0.01) && approx(fall.y, 5, 0.01), JSON.stringify(fall));
  check('fail toast shows',
    await mr(`!document.getElementById('fail-toast').classList.contains('hidden')`));
  await page.screenshot({ path: path.join(SHOTS, '04-fail.png') });

  // 11. Real canvas taps: place by tapping the cell, remove by tapping it again.
  const cell = await mr(`__marbleRun.worldToScreen(2, 4.5)`);
  await mr(`__marbleRun.selectTray('corner')`);
  await mr(`__marbleRun.rotateSelection()`);
  await mr(`__marbleRun.rotateSelection()`);
  await mr(`__marbleRun.rotateSelection()`);
  check('selection is corner rot 3 before tap',
    JSON.stringify(await mr(`__marbleRun.selection`)) === JSON.stringify({ type: 'corner', rot: 3 }));
  await page.mouse.click(cell.x, cell.y);
  await page.waitForTimeout(300);
  const afterTap = await mr(`__marbleRun.layout`);
  check('canvas tap places the piece', afterTap.length === 1 && afterTap[0][0] === '4,4' && afterTap[0][1] === 'corner' && afterTap[0][2] === 3, JSON.stringify(afterTap));
  await page.mouse.click(cell.x, cell.y);
  await page.waitForTimeout(300);
  check('tapping a placed piece removes it', (await mr(`__marbleRun.layout`)).length === 0);
  check('removal refunds the tray', (await mr(`__marbleRun.trayRemaining`)).corner === 2);

  // 12. Tray enforcement: no placing past the count, removal refunds.
  const holeOk = await mr(`(() => {
    const first = __marbleRun.placePiece(2, 4, 'hole', 0);
    const second = __marbleRun.placePiece(2, 5, 'hole', 0);
    const removed = __marbleRun.removeAt(2, 4);
    return { first, second, removed, tray: __marbleRun.trayRemaining };
  })()`);
  check('hole places once, second place refused, removal refunds',
    holeOk.first === true && holeOk.second === false && holeOk.removed === true && holeOk.tray.hole === 1,
    JSON.stringify(holeOk));

  // 13. No console errors, no page errors.
  check('zero console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
  check('zero page errors', pageErrors.length === 0, pageErrors.join(' | '));

  await browser.close();
} catch (e) {
  console.log('FAIL harness error — ' + e.message);
  failures++;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill();
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
