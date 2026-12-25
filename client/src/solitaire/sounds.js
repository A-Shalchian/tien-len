import { addSounds } from '../hokm/sound.js';

const SCALE = [262, 294, 330, 392, 440, 523, 587, 659, 784, 880, 1047, 1175, 1319];

addSounds(({ swish, tone, chord }) => ({
  sol_lift: (at) => swish(at, { freq: 3000, length: 0.045, gain: 0.08 }),
  sol_place: (at) => {
    tone(at, { freq: 190, to: 90, length: 0.08, gain: 0.16 });
    swish(at, { freq: 1700, length: 0.05, gain: 0.16 });
  },
  sol_deal: (at) => {
    for (let i = 0; i < 26; i++) swish(at + i * 0.045, { freq: 1900 + (i % 4) * 260, length: 0.035, gain: 0.1, q: 1.2 });
  },
  sol_undo: (at) => {
    swish(at, { freq: 1300, length: 0.09, gain: 0.12, q: 0.6 });
    tone(at, { freq: 330, to: 262, length: 0.1, gain: 0.06, type: 'triangle' });
  },
  sol_hint: (at) => chord(at, [659, 880], 0.08, { gain: 0.07, length: 0.3, type: 'triangle' }),
  sol_no: (at) => tone(at, { freq: 180, to: 140, length: 0.09, gain: 0.14, type: 'triangle' }),
  sol_stuck: (at) => chord(at, [392, 330, 262], 0.15, { gain: 0.09, length: 0.4, type: 'triangle' }),
  sol_win: (at) => {
    chord(at, [523, 659, 784, 1047, 1319], 0.09, { gain: 0.12, length: 0.6, type: 'triangle' });
    chord(at + 0.55, [784, 1047, 1319, 1568], 0.02, { gain: 0.08, length: 1.3, type: 'triangle' });
  },
  ...Object.fromEntries(SCALE.map((freq, i) => [`sol_home_${i + 1}`, (at) => {
    tone(at, { freq, length: 0.24, gain: 0.09, type: 'triangle' });
    swish(at, { freq: 2300, length: 0.04, gain: 0.1 });
  }])),
}));
