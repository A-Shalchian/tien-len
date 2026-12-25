import { addSounds } from '../hokm/sound.js';

addSounds(({ swish, tone, chord }) => ({
  put: (at) => {
    tone(at, { freq: 165, to: 66, length: 0.13, gain: 0.24 });
    swish(at, { freq: 1300, length: 0.06, gain: 0.22 });
  },
  whoosh: (at) => swish(at, { freq: 900, length: 0.42, gain: 0.2, q: 0.6 }),
  match: (at) => chord(at, [587, 880], 0.07, { gain: 0.08, length: 0.28, type: 'triangle' }),
  gather: (at) => {
    for (let i = 0; i < 3; i++) swish(at + i * 0.05, { freq: 1500 + i * 420, length: 0.07, gain: 0.15 });
  },
  sur: (at) => {
    tone(at, { freq: 140, to: 44, length: 0.36, gain: 0.36 });
    swish(at, { freq: 800, length: 0.22, gain: 0.26, q: 0.5 });
    chord(at + 0.06, [523, 659, 784, 1047, 1319], 0.07, { gain: 0.12, length: 0.55, type: 'triangle' });
    for (let i = 0; i < 8; i++) tone(at + 0.42 + i * 0.05, { freq: 2100 + ((i * 5) % 7) * 210, length: 0.16, gain: 0.03 });
  },
  sur_lost: (at) => {
    tone(at, { freq: 130, to: 40, length: 0.4, gain: 0.36 });
    chord(at + 0.06, [440, 370, 311], 0.12, { gain: 0.1, length: 0.36, type: 'triangle' });
  },
  jack: (at) => {
    tone(at, { freq: 210, to: 34, length: 0.48, gain: 0.5 });
    swish(at, { freq: 480, length: 0.3, gain: 0.44, q: 0.5 });
    swish(at + 0.12, { freq: 900, length: 0.5, gain: 0.26, q: 0.6 });
    chord(at + 0.3, [392, 523, 659], 0.06, { gain: 0.09, length: 0.4, type: 'triangle' });
  },
  bury: (at) => tone(at, { freq: 330, to: 165, length: 0.26, gain: 0.12, type: 'triangle' }),
}));
