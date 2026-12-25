import { CARD_H } from '../hokm/cardArt.js';

const FULL = 13;
const GAP = 10;
const BAR = 56;
const PLATE = 52;
const TAG = 12;
const SPOTS = { 1: ['mine'], 2: ['mine', 'top'], 3: ['mine', 'right', 'left'], 4: ['mine', 'right', 'top', 'left'] };

export const spotsOf = (players) => SPOTS[players] ?? [];

export function stageFor(w, h, players) {
  const wide = w > h * 1.2 && w >= 560;
  const names = spotsOf(players);
  const [top, sides] = [names.includes('top'), names.includes('right')];
  const card = wide ? Math.min(h * 0.105, w * 0.058) : Math.min(w * 0.16, h * 0.085, 66);
  const cardH = card * CARD_H;
  const middle = w / 2;
  const rowRoom = wide ? card * 7.6 : w - 2 * GAP;
  const hands = {};
  const plates = {};
  const row = (y) => ({ x: middle, y, card, room: rowRoom, perRow: FULL, rowStep: 0 });
  const beside = (y) => ({ x: middle + rowRoom / 2 + GAP, y: y + cardH / 2, at: 'start', room: middle - rowRoom / 2 - 2 * GAP });
  const over = (x, y, room) => ({ x, y, at: 'middle', room });

  const mineY = h - cardH - (wide ? GAP : PLATE + GAP);
  hands.mine = row(mineY);
  plates.mine = wide ? beside(mineY) : over(middle, h - PLATE / 2 - 4, w - 2 * GAP);
  let ceiling = wide ? GAP + cardH : BAR;
  if (top) {
    const topY = wide ? GAP : BAR + PLATE + TAG;
    hands.top = row(topY);
    plates.top = wide ? beside(topY) : over(middle, BAR + PLATE / 2, w - 2 * GAP);
    ceiling = topY + cardH;
  }

  const zone = { top: ceiling + GAP, bottom: mineY - GAP, left: GAP, right: w - GAP };
  if (sides) {
    const small = card * (wide ? 0.94 : 0.8);
    const room = wide ? Math.min(small * 3.9, w * 0.25) : middle - 2 * GAP;
    const side = { card: small, room, perRow: 7, rowStep: small * 0.62 };
    const block = PLATE + TAG + small * CARD_H + side.rowStep;
    const from = wide ? Math.max(BAR, (h - block) / 2) : ceiling + GAP;
    const x = room / 2 + GAP;
    for (const [name, at] of [['left', x], ['right', w - x]]) {
      hands[name] = { ...side, x: at, y: from + PLATE + TAG };
      plates[name] = over(at, from + PLATE / 2, room);
    }
    if (wide) Object.assign(zone, { left: room + 2 * GAP, right: w - room - 2 * GAP });
    else zone.top = from + block + GAP;
  }
  return { wide, hands, plates, zone };
}
