import test from 'node:test';
import assert from 'node:assert/strict';
import { stageFor } from '../../client/src/khabis/stage.js';
import { SEAT_CHOICES } from '../../client/src/khabis/options.js';

const SCREENS = [[360, 640], [375, 667], [390, 760], [430, 932], [768, 1024], [844, 390], [1280, 650], [1536, 730], [1920, 950]];
const boxOf = ({ x, y, room, fan }, plateH) => ({ left: x - Math.min(room, 98) / 2, right: x + Math.min(room, 98) / 2, top: y - plateH / 2, bottom: fan.y });
const cross = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('every seat has its own place on phones, tablets and computers', () => {
  for (const [w, h] of SCREENS) {
    for (const players of SEAT_CHOICES) {
      const { seats, zone } = stageFor(w, h, players);
      const others = seats.slice(1).map((seat) => boxOf(seat, 42));
      assert.equal(others.length, players - 1);
      assert.ok(zone.bottom > zone.top);
      others.forEach((box, i) => {
        assert.ok(box.left >= 0 && box.right <= w && box.top >= 0 && box.bottom <= h, `${players} players on ${w}x${h}`);
        others.slice(i + 1).forEach((next) => assert.ok(!cross(box, next), `${players} players on ${w}x${h}`));
      });
    }
  }
});
