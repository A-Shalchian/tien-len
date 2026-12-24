import { addSounds } from '../hokm/sound.js';

addSounds(({ swish, tone, chord }) => ({
  pass: (at) => {
    tone(at, { freq: 190, to: 120, length: 0.07, gain: 0.2 });
    tone(at + 0.11, { freq: 180, to: 110, length: 0.07, gain: 0.16 });
  },
  fall: (at) => {
    tone(at, { freq: 170, to: 62, length: 0.13, gain: 0.24 });
    swish(at, { freq: 1500, length: 0.06, gain: 0.2 });
  },
  whoosh: (at) => swish(at, { freq: 900, length: 0.42, gain: 0.2, q: 0.6 }),
  chop: (at) => {
    swish(at, { freq: 5200, length: 0.16, gain: 0.3, q: 5 });
    tone(at + 0.05, { freq: 2600, to: 1500, length: 0.22, gain: 0.07, type: 'triangle' });
    tone(at + 0.1, { freq: 190, to: 34, length: 0.5, gain: 0.5 });
    swish(at + 0.1, { freq: 480, length: 0.34, gain: 0.5, q: 0.5 });
    chord(at + 0.34, [466, 370, 277], 0.09, { gain: 0.1, length: 0.3, type: 'sawtooth' });
  },
  bomb: (at) => {
    tone(at, { freq: 150, to: 38, length: 0.42, gain: 0.42 });
    swish(at, { freq: 620, length: 0.26, gain: 0.36, q: 0.5 });
    chord(at + 0.08, [392, 523, 659, 784], 0.05, { gain: 0.1, length: 0.5, type: 'triangle' });
  },
  finish: (at) => chord(at, [523, 659, 784, 1047, 1319], 0.075, { gain: 0.12, length: 0.45, type: 'triangle' }),
  place: (at) => chord(at, [523, 698], 0.09, { gain: 0.1, length: 0.3, type: 'triangle' }),
  gong: (at) => {
    for (const [freq, gain] of [[98, 0.3], [147, 0.16], [233, 0.12], [311, 0.08], [415, 0.05]]) tone(at, { freq, to: freq * 0.985, length: 1.6, gain });
    swish(at, { freq: 1800, length: 0.4, gain: 0.12, q: 0.4 });
    chord(at + 0.35, [523, 659, 784, 1047, 1319, 1568], 0.08, { gain: 0.11, length: 0.6, type: 'triangle' });
  },
  three: (at) => chord(at, [659, 784, 988, 1319, 1568, 1976], 0.06, { gain: 0.09, length: 0.6 }),
  ice: (at) => {
    for (let i = 0; i < 9; i++) tone(at + i * 0.045, { freq: 2100 + ((i * 7) % 5) * 310, length: 0.18, gain: 0.045 });
    swish(at, { freq: 6200, length: 0.5, gain: 0.1, q: 2 });
    tone(at + 0.3, { freq: 220, to: 92, length: 0.6, gain: 0.12, type: 'triangle' });
  },
  coin: (at) => {
    tone(at, { freq: 2350 + Math.random() * 500, length: 0.08, gain: 0.05, type: 'triangle' });
    tone(at + 0.03, { freq: 3300 + Math.random() * 400, length: 0.1, gain: 0.03 });
  },
  stuck: (at) => chord(at, [311, 294, 277, 208], 0.17, { gain: 0.11, length: 0.34, type: 'sawtooth' }),
}));
