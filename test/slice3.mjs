// test/slice3.mjs — Slice 3 headless verification.
//
// Run: node test/slice3.mjs  (needs `npm i -D playwright` first)
// Serves the repo over HTTP, loads it at phone portrait size with a
// FRESH profile, and checks: Level 2 locked until Level 1 is cleared,
// the unlock, the bumper and spinner pieces, Level 2 play (win, fail,
// determinism, time-based stars), Level 1 and Practice regressions,
// and the coming-soon card now naming Level 3.
// Exits non-zero on any failure. Screenshots go to test/shots/.
//
// Headless timing: the software-rendered browser runs the sim slower
// than wall time, so live-drop waits are generous (25s).

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'test', 'shots');
const PORT = 8902;
const URL = `http://127.0.0.1:${PORT}/`;

mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail = '') {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }

async function waitFor(page, fn, timeout = 25000, label = 'condition') {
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

  // Fresh profile: clear localStorage before any page script runs.
  await page.addInitScript(() => localStorage.clear());
  await page.goto(URL, { waitUntil: 'load' });
  await waitFor(page, () => !!window.__marbleRun, 15000, '__marbleRun');
  const mr = (expr) => page.evaluate(expr);

  // 1. Fresh profile: Level 1 loaded, starting tray only, Level 2 locked.
  check('boots in level mode', (await mr(`__marbleRun.mode`)) === 'level');
  check('level 1 loaded', (await mr(`__marbleRun.levelId`)) === 'level-1');
  check('level 1 tray is the starting three',
    JSON.stringify(await mr(`__marbleRun.trayRemaining`)) === JSON.stringify({ straight: 3, corner: 2, hole: 1 }));
  check('two levels exist', (await mr(`__marbleRun.levelCount`)) === 2);
  const unlockedFresh = await mr(`__marbleRun.unlockedLevels`);
  check('fresh profile: level 2 locked',
    JSON.stringify(unlockedFresh) === JSON.stringify([{ id: 'level-1', unlocked: true }, { id: 'level-2', unlocked: false }]),
    JSON.stringify(unlockedFresh));
  await page.screenshot({ path: path.join(SHOTS, 's3-01-initial.png') });

  // 2. Level select shows the locked state.
  await page.click('#tab-levels');
  await page.waitForTimeout(300);
  const levelsText = await mr(`document.getElementById('levels-list').innerText`);
  check('level select lists both levels',
    levelsText.includes('LEVEL 1') && levelsText.includes('LEVEL 2'), JSON.stringify(levelsText));
  check('level select shows level 2 locked',
    levelsText.includes('LOCKED') && levelsText.includes('CLEAR LEVEL 1 TO UNLOCK'), JSON.stringify(levelsText));
  const lockedDisabled = await mr(`(() => {
    const rows = [...document.querySelectorAll('.level-row')];
    return rows.map((r) => ({ locked: r.classList.contains('locked'), disabled: r.disabled }));
  })()`);
  check('locked row is disabled', lockedDisabled.length === 2 && lockedDisabled[1].locked && lockedDisabled[1].disabled,
    JSON.stringify(lockedDisabled));
  await page.screenshot({ path: path.join(SHOTS, 's3-02-levels-locked.png') });
  await page.click('#levels-close');

  // 3. Clear Level 1 with the intended solution.
  await mr(`(() => {
    __marbleRun.clearLayout();
    __marbleRun.placePiece(4, 4, 'corner', 3);
    __marbleRun.placePiece(3, 4, 'straight', 1);
    __marbleRun.placePiece(2, 4, 'hole', 0);
    __marbleRun.placePiece(2, 5, 'straight', 0);
    __marbleRun.placePiece(2, 6, 'straight', 0);
  })()`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 25000, 'level 1 live win');
  const win1 = await mr(`__marbleRun.lastWin`);
  check('level 1 win earns 3 stars', win1 && win1.stars === 3, JSON.stringify(win1));
  await page.screenshot({ path: path.join(SHOTS, 's3-03-level1-win.png') });

  // 4. The clear unlocks Level 2.
  const unlockedAfter = await mr(`__marbleRun.unlockedLevels`);
  check('clearing level 1 unlocks level 2',
    unlockedAfter[1] && unlockedAfter[1].unlocked === true, JSON.stringify(unlockedAfter));

  // 5. NEXT goes to Level 2 (not the coming-soon card).
  await page.click('#win-next');
  await page.waitForTimeout(300);
  check('NEXT from level 1 loads level 2', (await mr(`__marbleRun.levelId`)) === 'level-2');
  check('level 2 tray has the new pieces',
    JSON.stringify(await mr(`__marbleRun.trayRemaining`)) === JSON.stringify({ straight: 5, bumper: 1, spinner: 2 }),
    JSON.stringify(await mr(`__marbleRun.trayRemaining`)));
  const trayTypes = await mr(`[...document.querySelectorAll('.tray-btn')].map((b) => b.dataset.type).filter(Boolean)`);
  check('tray shows bumper and spinner buttons',
    trayTypes.includes('bumper') && trayTypes.includes('spinner'), trayTypes.join(','));
  await page.screenshot({ path: path.join(SHOTS, 's3-04-level2-start.png') });

  // 6. Spinner rotation cycles 0,1,2,3,0; bumper has two.
  await mr(`__marbleRun.selectTray('spinner')`);
  const sRots = [];
  for (let i = 0; i < 4; i++) { await mr(`__marbleRun.rotateSelection()`); sRots.push((await mr(`__marbleRun.selection`)).rot); }
  check('spinner rotates 1,2,3,0', JSON.stringify(sRots) === JSON.stringify([1, 2, 3, 0]), sRots.join(','));
  await mr(`__marbleRun.selectTray('bumper')`);
  const bRots = [];
  for (let i = 0; i < 2; i++) { await mr(`__marbleRun.rotateSelection()`); bRots.push((await mr(`__marbleRun.selection`)).rot); }
  check('bumper rotates 1,0', JSON.stringify(bRots) === JSON.stringify([1, 0]), bRots.join(','));

  // 7. Place the intended Level 2 solution.
  const placed = await mr(`(() => {
    __marbleRun.clearLayout();
    const ok = [
      __marbleRun.placePiece(0, 4, 'spinner', 0),
      __marbleRun.placePiece(1, 4, 'straight', 1),
      __marbleRun.placePiece(2, 4, 'bumper', 1),
      __marbleRun.placePiece(3, 4, 'straight', 1),
      __marbleRun.placePiece(4, 4, 'spinner', 2),
      __marbleRun.placePiece(4, 5, 'straight', 0),
      __marbleRun.placePiece(4, 6, 'straight', 0),
    ];
    return { ok, layout: __marbleRun.layout, tray: __marbleRun.trayRemaining };
  })()`);
  check('intended level 2 solution places', placed.ok.every(Boolean) && placed.layout.length === 7, JSON.stringify(placed));
  check('level 2 tray consumed (one spare straight left)',
    JSON.stringify(placed.tray) === JSON.stringify({ straight: 1, bumper: 0, spinner: 0 }));
  await page.screenshot({ path: path.join(SHOTS, 's3-05-level2-placed.png') });

  // 8. Pure-sim determinism + time.
  const sim1 = await mr(`__marbleRun.runSimForLayout()`);
  const sim2 = await mr(`__marbleRun.runSimForLayout()`);
  check('level 2 winning layout completes', sim1.complete === true);
  check('pure sim is deterministic', sim1.ms === sim2.ms && sim1.steps === sim2.steps, sim1.ms + 'ms');
  check('intended run is ~1.82s', approx(sim1.ms, 1816.67, 2), sim1.ms + 'ms');
  const noBumper = await mr(`(() => {
    __marbleRun.clearLayout();
    __marbleRun.placePiece(0, 4, 'spinner', 0);
    __marbleRun.placePiece(1, 4, 'straight', 1);
    __marbleRun.placePiece(2, 4, 'straight', 1);
    __marbleRun.placePiece(3, 4, 'straight', 1);
    __marbleRun.placePiece(4, 4, 'spinner', 2);
    __marbleRun.placePiece(4, 5, 'straight', 0);
    __marbleRun.placePiece(4, 6, 'straight', 0);
    return __marbleRun.runSimForLayout();
  })()`);
  check('no-bumper line is slower (~1.97s)', approx(noBumper.ms, 1966.67, 2), noBumper.ms + 'ms');
  check('no-bumper line earns 2 stars, not 3',
    noBumper.ms > 1950 && noBumper.ms <= 2100, noBumper.ms + 'ms');

  // Restore the intended solution for the live runs.
  await mr(`(() => {
    __marbleRun.clearLayout();
    __marbleRun.placePiece(0, 4, 'spinner', 0);
    __marbleRun.placePiece(1, 4, 'straight', 1);
    __marbleRun.placePiece(2, 4, 'bumper', 1);
    __marbleRun.placePiece(3, 4, 'straight', 1);
    __marbleRun.placePiece(4, 4, 'spinner', 2);
    __marbleRun.placePiece(4, 5, 'straight', 0);
    __marbleRun.placePiece(4, 6, 'straight', 0);
  })()`);

  // 9. Spinner paddles exist and rest at angle0 when idle.
  const paddleIdle = await mr(`(() => {
    const groups = __marbleRun.debug.pieceGroup.children.filter((c) => c.isGroup);
    // Spinner paddles sit at z 0.32; bumper decor groups sit at 0.165.
    const paddles = groups.filter((g) => Math.abs(g.position.z - 0.32) < 0.01);
    return { groups: groups.length, paddles: paddles.length, rot: paddles.map((p) => p.rotation.z) };
  })()`);
  check('two spinner paddles on the board', paddleIdle.paddles === 2, JSON.stringify(paddleIdle));
  check('paddles rest at angle0 when idle', paddleIdle.rot.every((r) => r === 0), JSON.stringify(paddleIdle.rot));

  // 10. Live win: drop, watch it finish, check the win card.
  const runsBefore = await mr(`__marbleRun.runs`);
  await mr(`__marbleRun.drop()`);
  await page.waitForTimeout(800);
  const paddleMidRun = await mr(`(() => {
    const groups = __marbleRun.debug.pieceGroup.children.filter((c) => c.isGroup);
    const paddles = groups.filter((g) => Math.abs(g.position.z - 0.32) < 0.01);
    return paddles.map((p) => p.rotation.z);
  })()`);
  check('paddles rotate during a run', paddleMidRun.some((r) => r > 0.1), JSON.stringify(paddleMidRun));
  await waitFor(page, () => __marbleRun.state === 'finished', 25000, 'level 2 live win');
  const win2 = await mr(`__marbleRun.lastWin`);
  check('level 2 live win earns 3 stars', win2 && win2.stars === 3, JSON.stringify(win2));
  check('live run time matches pure sim', win2 && approx(win2.ms, sim1.ms, 1), (win2 && win2.ms) + 'ms');
  check('runs counter increments', (await mr(`__marbleRun.runs`)) === runsBefore + 1);
  const overlayVisible = await mr(`!document.getElementById('win-overlay').classList.contains('hidden')`);
  check('win overlay shows', overlayVisible);
  const winTime = await mr(`document.getElementById('win-time').textContent`);
  check('win card shows 1.8s', winTime === '1.8s', winTime);
  const winStars = await mr(`document.getElementById('win-stars').textContent`);
  check('win card shows 3 stars', winStars === '★★★', winStars);
  await page.screenshot({ path: path.join(SHOTS, 's3-06-level2-win.png') });

  // 11. REPLAY and re-run: the live run must be bit-identical.
  await page.click('#win-replay');
  check('replay closes the overlay',
    await mr(`document.getElementById('win-overlay').classList.contains('hidden')`));
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 25000, 'second level 2 win');
  const win2b = await mr(`__marbleRun.lastWin`);
  check('second live run is identical', win2b && win2b.ms === win2.ms, (win2b && win2b.ms) + 'ms vs ' + win2.ms + 'ms');

  // 12. NEXT from Level 2: coming-soon now names Level 3.
  await page.click('#win-next');
  const soonTitle = await mr(`document.getElementById('win-title').textContent`);
  check('NEXT from level 2 shows level 3 coming-soon', soonTitle === 'LEVEL 3 IS ON THE WAY', soonTitle);
  await page.click('#win-next');
  check('coming-soon PRACTICE switches mode', (await mr(`__marbleRun.mode`)) === 'practice');

  // 13. Practice mode still works.
  const pRunsBefore = await mr(`__marbleRun.runs`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 25000, 'practice finish');
  check('practice run finishes', (await mr(`__marbleRun.runs`)) === pRunsBefore + 1);
  const pMs = await mr(`__marbleRun.lastMs`);
  check('practice run is ~2.1s', approx(pMs, 2100, 150), pMs + 'ms');
  await page.screenshot({ path: path.join(SHOTS, 's3-07-practice.png') });

  // 14. Back to Level 2 via the level select; empty layout fails.
  await mr(`__marbleRun.setMode('level')`);
  await page.click('#tab-levels');
  await page.waitForTimeout(300);
  const rows = await mr(`[...document.querySelectorAll('.level-row')].map((r) => r.innerText)`);
  check('level select shows level 2 unlocked with stars', rows[1] && rows[1].includes('★★★'), JSON.stringify(rows));
  await page.evaluate(() => {
    [...document.querySelectorAll('.level-row')][1].click();
  });
  await page.waitForTimeout(300);
  check('level select loads level 2', (await mr(`__marbleRun.levelId`)) === 'level-2');
  await mr(`__marbleRun.clearLayout()`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.lastFall !== null, 25000, 'fall recorded');
  await waitFor(page, () => __marbleRun.state === 'idle', 25000, 'back to idle after fail');
  const fall = await mr(`__marbleRun.lastFall`);
  check('empty level 2 layout falls at the gap entry', fall && approx(fall.x, -2, 0.01) && approx(fall.y, 5, 0.01), JSON.stringify(fall));
  check('fail toast shows',
    await mr(`!document.getElementById('fail-toast').classList.contains('hidden')`));
  await page.screenshot({ path: path.join(SHOTS, 's3-08-fail.png') });

  // 15. Level 1 regression: load it, win it again.
  await mr(`__marbleRun.loadLevel(0)`);
  check('level 1 loads again', (await mr(`__marbleRun.levelId`)) === 'level-1');
  await mr(`(() => {
    __marbleRun.clearLayout();
    __marbleRun.placePiece(4, 4, 'corner', 3);
    __marbleRun.placePiece(3, 4, 'straight', 1);
    __marbleRun.placePiece(2, 4, 'hole', 0);
    __marbleRun.placePiece(2, 5, 'straight', 0);
    __marbleRun.placePiece(2, 6, 'straight', 0);
  })()`);
  await mr(`__marbleRun.drop()`);
  await waitFor(page, () => __marbleRun.state === 'finished', 25000, 'level 1 regression win');
  check('level 1 still wins with 3 stars', (await mr(`__marbleRun.lastWin`)).stars === 3);
  await page.click('#win-replay');

  // 16. No console errors, no page errors.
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
