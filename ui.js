// ui.js — the DOM layer.
//
// Owns every HTML element: HUD, mode tabs, tray, DROP button, hints,
// win overlay, fail toast, error overlay. It knows nothing about the
// sim or the 3D scene; game.js calls its methods, and it calls back
// through the handlers it is given. Player-facing copy has no em dashes.

import { PIECE_DEFS } from './pieces.js';

// Inline SVG icons for the tray pieces. Chunky and readable at 28px.
const ICONS = {
  straight: '<svg viewBox="0 0 24 24"><rect x="1" y="8" width="22" height="8" rx="3" fill="currentColor"/><rect x="4" y="10.5" width="16" height="3" rx="1.5" fill="#16213A" opacity="0.35"/></svg>',
  corner: '<svg viewBox="0 0 24 24"><path d="M5 21 V11 Q5 4 12 4 H21" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/></svg>',
  hole: '<svg viewBox="0 0 24 24"><rect x="1" y="8" width="22" height="8" rx="3" fill="currentColor"/><circle cx="12" cy="12" r="3.5" fill="#16213A"/></svg>',
  rotate: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M18 3v4h-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  clear: '<svg viewBox="0 0 24 24"><path d="M6 6 L18 18 M18 6 L6 18" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>',
};

const LABELS = { straight: 'TUBE', corner: 'CORNER', hole: 'HOLE' };

function fmt(ms) { return (ms / 1000).toFixed(1) + 's'; }

export function createUI(handlers) {
  const el = {
    subtitle: document.getElementById('subtitle'),
    chipStars: document.getElementById('chip-stars'),
    statRuns: document.getElementById('stat-runs'),
    statSaved: document.getElementById('stat-saved'),
    statLast: document.getElementById('stat-last'),
    statBest: document.getElementById('stat-best'),
    tabLevel: document.getElementById('tab-level'),
    tabPractice: document.getElementById('tab-practice'),
    resetBtn: document.getElementById('reset-btn'),
    tray: document.getElementById('tray'),
    dropBtn: document.getElementById('drop-btn'),
    hint: document.getElementById('hint'),
    failToast: document.getElementById('fail-toast'),
    overlay: document.getElementById('win-overlay'),
    winTitle: document.getElementById('win-title'),
    winTime: document.getElementById('win-time'),
    winStars: document.getElementById('win-stars'),
    winSub: document.getElementById('win-sub'),
    winReplay: document.getElementById('win-replay'),
    winNext: document.getElementById('win-next'),
    errorOverlay: document.getElementById('error-overlay'),
    errorMsg: document.getElementById('error-msg'),
  };

  let overlayMode = 'win'; // 'win' | 'soon'
  let trayButtons = {};

  el.resetBtn.addEventListener('click', handlers.onReset);
  el.dropBtn.addEventListener('click', handlers.onDrop);
  el.tabLevel.addEventListener('click', () => handlers.onMode('level'));
  el.tabPractice.addEventListener('click', () => handlers.onMode('practice'));
  el.winReplay.addEventListener('click', () => { hideOverlay(); handlers.onReplay(); });
  el.winNext.addEventListener('click', () => {
    hideOverlay();
    if (overlayMode === 'soon') handlers.onPractice();
    else handlers.onNext();
  });

  function hideOverlay() { el.overlay.classList.add('hidden'); }

  function buildTray(level) {
    el.tray.innerHTML = '';
    trayButtons = {};
    for (const type of Object.keys(level.tray)) {
      const def = PIECE_DEFS[type];
      const btn = document.createElement('button');
      btn.className = 'tray-btn';
      btn.dataset.type = type;
      btn.style.color = '#' + def.color.toString(16).padStart(6, '0');
      btn.innerHTML = '<span class="tray-icon">' + ICONS[type] + '</span>'
        + '<span class="tray-label">' + (LABELS[type] || def.name.toUpperCase()) + '</span>'
        + '<span class="tray-count"></span>';
      btn.addEventListener('click', () => handlers.onTrayButton(type));
      el.tray.appendChild(btn);
      trayButtons[type] = btn;
    }
    const rotBtn = document.createElement('button');
    rotBtn.className = 'tray-btn tray-tool';
    rotBtn.innerHTML = '<span class="tray-icon">' + ICONS.rotate + '</span><span class="tray-label">ROTATE</span>';
    rotBtn.addEventListener('click', handlers.onRotate);
    el.tray.appendChild(rotBtn);
    const clearBtn = document.createElement('button');
    clearBtn.className = 'tray-btn tray-tool';
    clearBtn.innerHTML = '<span class="tray-icon">' + ICONS.clear + '</span><span class="tray-label">CLEAR</span>';
    clearBtn.addEventListener('click', handlers.onClear);
    el.tray.appendChild(clearBtn);
  }

  function setTray(counts, selection) {
    for (const [type, btn] of Object.entries(trayButtons)) {
      const n = counts[type] ?? 0;
      btn.querySelector('.tray-count').textContent = n;
      btn.classList.toggle('empty', n <= 0);
      const selected = selection && selection.type === type;
      btn.classList.toggle('selected', !!selected);
      const icon = btn.querySelector('.tray-icon');
      icon.style.transform = selected ? 'rotate(' + selection.rot * 90 + 'deg)' : 'rotate(0deg)';
    }
  }

  function setMode(mode, levelLabel) {
    el.tabLevel.classList.toggle('active', mode === 'level');
    el.tabPractice.classList.toggle('active', mode === 'practice');
    el.tabLevel.textContent = levelLabel;
    el.tray.classList.toggle('hidden', mode !== 'level');
  }

  function refreshHud(save, levelInfo) {
    el.statRuns.textContent = save.runs;
    el.statSaved.textContent = save.saved;
    el.statLast.textContent = save.lastMs ? fmt(save.lastMs) : '--';
    el.statBest.textContent = save.bestMs ? fmt(save.bestMs) : '--';
    if (levelInfo) {
      el.subtitle.textContent = levelInfo.name.toUpperCase();
      el.chipStars.classList.remove('hidden');
      const st = levelInfo.stars;
      el.chipStars.innerHTML = '3★ ≤ ' + st.three.toFixed(1) + 's&nbsp;&nbsp;2★ ≤ ' + st.two.toFixed(1) + 's&nbsp;&nbsp;1★ ≤ ' + st.one.toFixed(1) + 's'
        + (levelInfo.bestMs ? '&nbsp;&nbsp;BEST ' + fmt(levelInfo.bestMs) + ' ' + '★'.repeat(levelInfo.bestStars) : '');
    } else {
      el.subtitle.textContent = 'DROP IT. WATCH IT ROLL.';
      el.chipStars.classList.add('hidden');
    }
  }

  function setDrop(text, disabled) {
    el.dropBtn.textContent = text;
    el.dropBtn.disabled = !!disabled;
  }

  function setHint(text) { el.hint.textContent = text; }

  function showWin({ ms, stars, bestMs, isNewBest }) {
    overlayMode = 'win';
    el.winTitle.textContent = 'LEVEL CLEAR!';
    el.winTime.textContent = fmt(ms);
    el.winStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    el.winSub.textContent = (isNewBest ? 'NEW BEST! ' : 'Best ') + fmt(bestMs);
    el.winNext.textContent = 'NEXT';
    el.overlay.classList.remove('hidden');
  }

  function showComingSoon() {
    overlayMode = 'soon';
    el.winTitle.textContent = 'LEVEL 2 IS ON THE WAY';
    el.winTime.textContent = '';
    el.winStars.textContent = '';
    el.winSub.textContent = 'More levels are coming. For now, try the Practice board.';
    el.winNext.textContent = 'PRACTICE';
    el.overlay.classList.remove('hidden');
  }

  function showFail(text) {
    el.failToast.textContent = text;
    el.failToast.classList.remove('hidden');
  }

  function hideFail() { el.failToast.classList.add('hidden'); }

  function showError(msg) {
    el.errorMsg.textContent = msg;
    el.errorOverlay.classList.remove('hidden');
  }

  return {
    buildTray, setTray, setMode, refreshHud, setDrop, setHint,
    showWin, showComingSoon, hideOverlay, showFail, hideFail, showError,
  };
}
