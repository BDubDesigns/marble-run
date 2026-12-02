// audio.js — all synthesized sounds, no audio files.
//
// The rolling hum follows the marble's speed, a tick sounds at every
// track joint, a chime plays on a finish. Placement has its own blip
// and removal its own thud so the player hears what just happened.
// Haptics are a thin wrapper over navigator.vibrate.

import { AUDIO } from './config.js';

let audioCtx = null, humGain = null, humFilter = null;

export function ensureAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const len = audioCtx.sampleRate * 1;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = audioCtx.createBufferSource();
    src.buffer = buf; src.loop = true;
    humFilter = audioCtx.createBiquadFilter();
    humFilter.type = 'bandpass';
    humFilter.frequency.value = AUDIO.humNoiseFreq;
    humFilter.Q.value = AUDIO.humQ;
    humGain = audioCtx.createGain();
    humGain.gain.value = 0;
    src.connect(humFilter); humFilter.connect(humGain); humGain.connect(audioCtx.destination);
    src.start();
  } catch (e) { audioCtx = null; }
}

export function setHum(speed) {
  if (!audioCtx || !humGain) return;
  const g = Math.min(speed / 14, 1) * AUDIO.humMaxGain;
  humGain.gain.setTargetAtTime(g, audioCtx.currentTime, 0.08);
  humFilter.frequency.setTargetAtTime(AUDIO.humBaseFreq + speed * AUDIO.humFreqPerSpeed, audioCtx.currentTime, 0.1);
}

function blip(freq, gain, length, type = 'square') {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(t); o.stop(t + length + 0.01);
}

export function tick() { blip(AUDIO.tickFreq, AUDIO.tickGain, AUDIO.tickLength); }
export function placeBlip() { blip(AUDIO.blipFreq, AUDIO.blipGain, AUDIO.blipLength, 'sine'); }
export function removeThud() { blip(AUDIO.thudFreq, AUDIO.thudGain, AUDIO.thudLength, 'sine'); }

export function chime() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  AUDIO.chimeFreqs.forEach((f, i) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    const start = t + i * AUDIO.chimeGap;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(AUDIO.chimeGain, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + AUDIO.chimeDecay);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(start); o.stop(start + AUDIO.chimeDecay + 0.05);
  });
}

export function haptic(ms = AUDIO.hapticMs) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* no haptics */ }
}
