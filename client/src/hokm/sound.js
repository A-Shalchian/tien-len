const MUTE_KEY = 'tl-muted';

let ctx = null;
let noise = null;
let clockWas = null;
let muted = false;

try {
  muted = localStorage.getItem(MUTE_KEY) === 'true';
} catch {
  muted = false;
}

function audio() {
  if (!ctx) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    ctx = new Context();
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

function swish(at, { freq = 2600, length = 0.07, gain = 0.2, q = 0.8 }) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const volume = ctx.createGain();
  volume.gain.setValueAtTime(gain, at);
  volume.gain.exponentialRampToValueAtTime(0.001, at + length);
  source.connect(filter).connect(volume).connect(ctx.destination);
  source.start(at, Math.random() * 0.3, length + 0.02);
}

function tone(at, { freq, to = freq, length = 0.2, gain = 0.12, type = 'sine' }) {
  const osc = ctx.createOscillator();
  const volume = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  volume.gain.setValueAtTime(gain, at);
  volume.gain.exponentialRampToValueAtTime(0.001, at + length);
  osc.connect(volume).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

const chord = (at, notes, gap, options = {}) => notes.forEach((freq, i) => tone(at + i * gap, { freq, length: 0.5, ...options }));

const SOUNDS = {
  flick: (at) => swish(at, { freq: 2200 + Math.random() * 1200, gain: 0.16 }),
  riffle: (at) => {
    for (let i = 0; i < 26; i++) swish(at + i * 0.016, { freq: 1700 + i * 55, length: 0.022, gain: 0.13, q: 1.4 });
  },
  slam: (at) => {
    tone(at, { freq: 150, to: 55, length: 0.16, gain: 0.3 });
    swish(at, { freq: 1100, length: 0.06, gain: 0.26 });
  },
  cut: (at) => {
    tone(at, { freq: 210, to: 42, length: 0.34, gain: 0.4 });
    swish(at, { freq: 700, length: 0.2, gain: 0.34 });
    chord(at + 0.04, [740, 988], 0.07, { gain: 0.08, type: 'triangle' });
  },
  sweep: (at) => swish(at, { freq: 1300, length: 0.2, gain: 0.12, q: 0.5 }),
  turn: (at) => chord(at, [587, 880], 0.09, { gain: 0.09, length: 0.22 }),
  tick: (at) => tone(at, { freq: 1050, length: 0.05, gain: 0.08, type: 'square' }),
  hakem: (at) => chord(at, [392, 466, 587, 784], 0.1, { gain: 0.12, type: 'triangle' }),
  mate: (at) => {
    chord(at, [392, 494, 587], 0.09, { gain: 0.12, type: 'triangle' });
    chord(at + 0.3, [784, 988, 1175], 0.02, { gain: 0.09, length: 0.9, type: 'triangle' });
  },
  trump: (at) => chord(at, [294, 440, 587, 740], 0.05, { gain: 0.11, length: 0.7, type: 'triangle' }),
  power: (at) => {
    tone(at, { freq: 220, to: 1240, length: 0.32, gain: 0.12, type: 'triangle' });
    chord(at + 0.22, [932, 1245], 0.07, { gain: 0.08, length: 0.3 });
  },
  power_swap: (at) => {
    swish(at, { freq: 900, length: 0.16, gain: 0.2, q: 0.6 });
    swish(at + 0.14, { freq: 1900, length: 0.16, gain: 0.2, q: 0.6 });
    chord(at + 0.26, [659, 554], 0.08, { gain: 0.09, length: 0.18, type: 'triangle' });
  },
  power_rescue: (at) => {
    tone(at, { freq: 180, to: 720, length: 0.36, gain: 0.12, type: 'triangle' });
    for (let i = 0; i < 6; i++) swish(at + i * 0.05, { freq: 900 + i * 320, length: 0.05, gain: 0.08 + i * 0.02 });
    chord(at + 0.36, [784, 1175], 0.07, { gain: 0.09, length: 0.4 });
  },
  power_spy: (at) => chord(at, [880, 1109, 1319, 1760], 0.07, { gain: 0.07, length: 0.6 }),
  power_fog: (at) => {
    swish(at, { freq: 420, length: 0.48, gain: 0.36, q: 0.5 });
    swish(at + 0.3, { freq: 300, length: 0.48, gain: 0.3, q: 0.5 });
    tone(at, { freq: 146, to: 104, length: 1, gain: 0.08 });
  },
  power_hurry: (at) => {
    for (let i = 0; i < 4; i++) tone(at + i * 0.21, { freq: i % 2 ? 940 : 1180, length: 0.05, gain: 0.1, type: 'square' });
    chord(at + 0.84, [1175, 1175], 0.09, { gain: 0.09, length: 0.12, type: 'square' });
  },
  power_foresee: (at) => chord(at, [523, 784, 988, 1319, 1568], 0.09, { gain: 0.07, length: 0.8 }),
  power_blind: (at) => {
    tone(at, { freq: 330, to: 82, length: 0.55, gain: 0.18, type: 'triangle' });
    swish(at + 0.12, { freq: 520, length: 0.3, gain: 0.26, q: 0.5 });
  },
  power_chain: (at) => {
    for (let i = 0; i < 5; i++) {
      swish(at + i * 0.09, { freq: 3400 + (i % 2) * 900, length: 0.05, gain: 0.2, q: 6 });
      tone(at + i * 0.09, { freq: 1480 + (i % 3) * 230, length: 0.07, gain: 0.05, type: 'square' });
    }
    tone(at + 0.5, { freq: 190, to: 90, length: 0.2, gain: 0.28 });
  },
  power_reroll: (at) => {
    for (let i = 0; i < 9; i++) swish(at + i * 0.055 + Math.random() * 0.02, { freq: 1500 + Math.random() * 1600, length: 0.03, gain: 0.22, q: 3 });
    tone(at + 0.56, { freq: 240, to: 160, length: 0.09, gain: 0.2 });
  },
  power_double: (at) => {
    for (const late of [0, 0.16]) chord(at + late, [1319, 1976], 0.05, { gain: 0.09, length: 0.34, type: 'triangle' });
  },
  coins: (at) => chord(at, [1319, 1976, 1319, 1976, 2637], 0.055, { gain: 0.07, length: 0.3, type: 'triangle' }),
  pop: (at) => tone(at, { freq: 420, to: 900, length: 0.09, gain: 0.12 }),
  win: (at) => chord(at, [523, 659, 784, 1047], 0.12, { gain: 0.14 }),
  lose: (at) => chord(at, [440, 392, 330], 0.16, { gain: 0.1 }),
};

export function addSounds(build) {
  Object.assign(SOUNDS, build({ swish, tone, chord }));
}

export function playSound(name) {
  if (muted || !audio() || ctx.state !== 'running') return;
  SOUNDS[name]?.(ctx.currentTime + 0.005);
}

function dropStuckSound() {
  const now = { ctx, wall: performance.now(), audio: ctx?.currentTime };
  const stuck = ctx?.state === 'running' && clockWas?.ctx === ctx && now.wall - clockWas.wall > 500 && now.audio === clockWas.audio;
  clockWas = ctx?.state === 'running' ? now : null;
  if (!stuck) return;
  ctx.close().catch(() => {});
  ctx = null;
  clockWas = null;
}

export function unlockSound() {
  if (muted) return;
  dropStuckSound();
  audio();
}

function wakeSound() {
  if (ctx && !document.hidden) unlockSound();
}

if (typeof document !== 'undefined') {
  for (const event of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(event, unlockSound, { capture: true, passive: true });
  document.addEventListener('visibilitychange', wakeSound);
  window.addEventListener('pageshow', wakeSound);
}

export function isMuted() {
  return muted;
}

export function setMuted(value) {
  muted = value;
  try {
    localStorage.setItem(MUTE_KEY, String(value));
  } catch {
    return;
  }
}

export function buzz(pattern) {
  if (!muted) navigator.vibrate?.(pattern);
}
