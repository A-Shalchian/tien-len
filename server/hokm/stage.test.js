import test from 'node:test';
import assert from 'node:assert/strict';
import { cardAt, seatsOf, stageFor, zoomFor } from '../../client/src/hokm/stage.js';

const CARD_H = 1.4;
const FOOT = { narrow: 118, wide: 66, low: 54 };
const SCREENS = [[320, 568], [360, 640], [390, 844], [430, 932], [640, 360], [844, 390], [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080], [3840, 2160]];

function boxes(w, h, players, bottom) {
  const { hands, plates, wide, scoreRoom } = stageFor(w, h, players, bottom);
  const found = Object.entries(hands).map(([name, hand]) => {
    const cards = Array.from({ length: 13 }, (_, i) => cardAt(hand, i, 13));
    return {
      name,
      left: Math.min(...cards.map((c) => c.x)) - hand.card / 2,
      right: Math.max(...cards.map((c) => c.x)) + hand.card / 2,
      top: Math.min(...cards.map((c) => c.y)) - (hand.card * CARD_H) / 2,
      bottom: Math.max(...cards.map((c) => c.y)) + (hand.card * CARD_H) / 2,
    };
  });
  for (const place of seatsOf(players)) {
    const { x, y, at, room } = plates[place];
    const width = Math.min(room, 120);
    found.push({ name: `plate ${place}`, left: at === 'start' ? x : x - width / 2, right: at === 'start' ? x + width : x + width / 2, top: y - 17, bottom: y + 17 });
  }
  if (wide) {
    found.push({ name: 'score', left: 60, right: 60 + scoreRoom, top: 6, bottom: 74 }, { name: 'sound', left: w - 52, right: w - 8, top: 6, bottom: 50 });
    found.push({ name: 'hokm', left: 12, right: 68, top: h - bottom - 74, bottom: h - bottom - 12 });
  }
  return found;
}

const apart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;

test('no hand or name covers another on any screen, and all of them fit', () => {
  for (const far of [false, true]) {
    for (const [sw, sh] of SCREENS) {
      const zoom = zoomFor(sw, sh, far);
      const [w, h] = [sw / zoom, sh / zoom];
      const bottom = far ? 0 : h < 500 ? FOOT.low : w > h * 1.2 ? FOOT.wide : FOOT.narrow;
      for (const players of [2, 4]) {
        const all = boxes(w, h, players, bottom);
        const where = `${sw}x${sh} for ${players}${far ? ' on a TV' : ''}`;
        all.forEach((a, i) => {
          assert.ok(a.left >= -1 && a.right <= w + 1 && a.top >= 0 && a.bottom <= h - bottom + 1, `${a.name} leaves ${where}: ${JSON.stringify(a)}`);
          for (const b of all.slice(i + 1)) assert.ok(apart(a, b), `${a.name} covers ${b.name} at ${where}`);
        });
      }
    }
  }
});

test('every card shows enough to be read', () => {
  for (const [sw, sh] of SCREENS) {
    const { hands } = stageFor(sw, sh, 4, sw > sh ? FOOT.low : FOOT.narrow);
    for (const [name, hand] of Object.entries(hands)) assert.ok(cardAt(hand, 0, 13).step >= 17, `${name} at ${sw}x${sh}: ${cardAt(hand, 0, 13).step}`);
  }
});
