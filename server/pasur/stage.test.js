import test from 'node:test';
import assert from 'node:assert/strict';
import { cellsFor, HAND, isWide, roomFor, spotsOf, stageFor } from '../../client/src/pasur/stage.js';
import { zoomFor } from '../../client/src/hokm/stage.js';

const CARD_H = 1.4;
const SCREENS = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [640, 360], [740, 360], [844, 390], [932, 430], [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]];

const around = (name, x, y, width, height) => ({ name, left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });

function boxes(w, h, players, watching) {
  const { hands, plates, piles, stock, zone, wide } = stageFor(w, h, players, watching);
  const found = [{ name: 'table', ...zone }, around('stock', stock.x, stock.y, stock.card, stock.card * CARD_H)];
  for (const [spot, { x, y, card, step }] of Object.entries(hands)) found.push(around(`hand ${spot}`, x, y, card + step * (HAND - 1), card * CARD_H));
  for (const [spot, { x, y, card }] of Object.entries(piles)) found.push(around(`pile ${spot}`, x, y, card, card * CARD_H));
  for (const [spot, { x, y, at, room }] of Object.entries(plates)) {
    const width = Math.min(room, 104);
    const middle = at === 'middle' ? x : at === 'start' ? x + width / 2 : x - width / 2;
    found.push(around(`plate ${spot}`, middle, y, width, 46));
  }
  if (!watching) found.push({ name: 'tools', left: w - 204, right: w - 10, top: h - 52, bottom: h - 8 });
  found.push(wide ? { name: 'back', left: 8, right: 52, top: 6, bottom: 50 } : { name: 'bar', left: 0, right: w, top: 0, bottom: 52 });
  if (wide) found.push({ name: 'buttons', left: w - 152, right: w - 8, top: 6, bottom: 50 });
  return found;
}

const apart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;

test('no hand, pile, name or button covers another on any screen, and all of them fit', () => {
  const problems = [];
  for (const watching of [false, true]) {
    for (const [sw, sh] of SCREENS) {
      const zoom = watching ? zoomFor(sw, sh, true) : 1;
      const [w, h] = [sw / zoom, sh / zoom];
      for (const players of [2, 3, 4]) {
        const all = boxes(w, h, players, watching);
        const where = `${sw}x${sh} for ${players}${watching ? ' on a TV' : ''}`;
        assert.deepEqual(Object.keys(stageFor(w, h, players, watching).plates).sort(), [...spotsOf(players)].sort());
        all.forEach((a, i) => {
          if (!(a.left >= -1 && a.right <= w + 1 && a.top >= -1 && a.bottom <= h + 1)) problems.push(`${a.name} leaves ${where}`);
          for (const b of all.slice(i + 1)) if (!apart(a, b)) problems.push(`${a.name} covers ${b.name} at ${where}`);
        });
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('table cards fit the middle, never overlap and are big enough to tap', () => {
  for (const [w, h] of SCREENS) {
    for (const players of [2, 3, 4]) {
      const { zone, hands } = stageFor(w, h, players);
      for (const cards of [4, 8, 10, 12, 15]) {
        const { card, cells } = cellsFor(zone, roomFor(cards), hands.mine.card * 1.1);
        const where = `${cards} cards at ${w}x${h} for ${players}`;
        assert.ok(cells.length >= cards);
        assert.ok(card >= (cards > 8 ? 30 : 38), `${where}: ${card}`);
        const placed = cells.map(({ x, y }) => around('card', x, y, card, card * CARD_H * 0.9));
        placed.forEach((a, i) => {
          assert.ok(a.left >= zone.left - 1 && a.right <= zone.right + 1 && a.top >= zone.top - 1 && a.bottom <= zone.bottom + 1, where);
          for (const b of placed.slice(i + 1)) assert.ok(apart(a, b), where);
        });
      }
    }
  }
});

test('phones upright use the tall table and everything else the wide one', () => {
  assert.equal(isWide(390, 844), false);
  assert.equal(isWide(844, 390), true);
  assert.equal(isWide(1440, 900), true);
});
