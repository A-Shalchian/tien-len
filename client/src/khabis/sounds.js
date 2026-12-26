import { addSounds } from '../hokm/sound.js';

addSounds(({ swish, tone, chord }) => ({
  kb_place: (at) => {
    tone(at, { freq: 170, to: 62, length: 0.13, gain: 0.26 });
    swish(at, { freq: 1500, length: 0.06, gain: 0.22 });
  },
  kb_seven: (at) => {
    tone(at, { freq: 160, to: 50, length: 0.3, gain: 0.36 });
    chord(at + 0.05, [233, 311, 370], 0.06, { gain: 0.1, length: 0.35, type: 'triangle' });
  },
  kb_pass_on: (at) => {
    tone(at, { freq: 190, to: 34, length: 0.55, gain: 0.5 });
    swish(at, { freq: 520, length: 0.34, gain: 0.44, q: 0.5 });
    chord(at + 0.1, [311, 415, 494, 622, 740], 0.075, { gain: 0.1, length: 0.4, type: 'sawtooth' });
  },
  kb_pay: (at) => chord(at, [392, 330, 277, 208], 0.12, { gain: 0.1, length: 0.3, type: 'triangle' }),
  kb_turn: (at) => {
    swish(at, { freq: 800, length: 0.3, gain: 0.2, q: 0.6 });
    swish(at + 0.2, { freq: 2100, length: 0.3, gain: 0.2, q: 0.6 });
    chord(at + 0.1, [494, 659, 494], 0.12, { gain: 0.08, length: 0.22, type: 'triangle' });
  },
  kb_skip: (at) => {
    tone(at, { freq: 660, to: 330, length: 0.16, gain: 0.12, type: 'triangle' });
    tone(at + 0.17, { freq: 260, to: 170, length: 0.16, gain: 0.16 });
  },
  kb_again: (at) => chord(at, [523, 784], 0.08, { gain: 0.1, length: 0.22, type: 'triangle' }),
  kb_suit: (at) => chord(at, [349, 440, 523, 698], 0.055, { gain: 0.1, length: 0.55, type: 'triangle' }),
  kb_last: (at) => {
    chord(at, [784, 988, 1319], 0.08, { gain: 0.12, length: 0.35, type: 'triangle' });
    chord(at + 0.32, [1319, 1319], 0.12, { gain: 0.1, length: 0.16, type: 'triangle' });
  },
  kb_hurry: (at) => {
    chord(at, [988, 988, 1319], 0.09, { gain: 0.16, length: 0.14, type: 'square' });
    for (const beat of [0.4, 0.75, 1.05, 1.3]) tone(at + beat, { freq: 1100, to: 900, length: 0.05, gain: 0.12 });
  },
  kb_chance: (at) => chord(at, [440, 554, 740], 0.07, { gain: 0.13, length: 0.24, type: 'sawtooth' }),
  kb_caught: (at) => {
    tone(at, { freq: 880, to: 220, length: 0.3, gain: 0.14, type: 'sawtooth' });
    tone(at + 0.3, { freq: 160, to: 55, length: 0.25, gain: 0.34 });
  },
  kb_no: (at) => {
    tone(at, { freq: 190, to: 150, length: 0.07, gain: 0.16, type: 'square' });
    tone(at + 0.1, { freq: 160, to: 120, length: 0.09, gain: 0.16, type: 'square' });
  },
  kb_win: (at) => {
    chord(at, [392, 523, 659, 784, 1047, 1319], 0.085, { gain: 0.13, length: 0.5, type: 'triangle' });
    swish(at + 0.4, { freq: 3200, length: 0.5, gain: 0.08, q: 0.6 });
  },
}));
