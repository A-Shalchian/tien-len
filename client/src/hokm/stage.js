import { CARD_H } from './cardArt.js';

const FULL = 13;
const TOP = 56;
const PLATE = 40;
const GAP = 8;
const TOOL = 44;
const SEATS = { 2: ['me', 'them'], 4: ['me', 'right', 'them', 'left'] };

export const seatsOf = (players) => SEATS[players];

export function zoomFor(w, h, far) {
  const zoom = far ? Math.min(w / 1180, h / 664) : Math.min(w / 1700, h / 1000);
  return Math.max(1, zoom);
}

const rowsOf = (perRow) => Math.ceil(FULL / perRow);
const tall = ({ card, perRow, rowStep }) => card * CARD_H + (rowsOf(perRow) - 1) * rowStep;

export function stageFor(w, h, players, bottom = 0) {
  const wide = w > h * 1.2 && w >= 560;
  const card = wide ? Math.min(h * 0.118, w * 0.068) : Math.min(w * 0.165, h * 0.095, 78);
  const cardH = card * CARD_H;
  const middle = w / 2;
  const sides = players === 4;
  const top = wide ? GAP : TOP + PLATE + GAP;
  const floor = h - bottom - (wide ? GAP : PLATE + GAP);
  const rowRoom = wide ? w * (h < 500 ? 0.52 : 0.6) : w - 20;
  const row = (y) => ({ x: middle, y, card, room: rowRoom, perRow: FULL, rowStep: 0 });
  const hands = { theirs: row(top), mine: row(floor - cardH) };
  const plates = wide
    ? {
      them: { x: middle + rowRoom / 2 + 10, y: top + cardH / 2, at: 'start', room: middle - rowRoom / 2 - TOOL - 28 },
      me: { x: middle + rowRoom / 2 + 10, y: floor - cardH / 2, at: 'start', room: middle - rowRoom / 2 - 20 },
    }
    : {
      them: { x: middle, y: TOP + PLATE / 2, at: 'middle', room: w - 20 },
      me: { x: middle, y: h - bottom - PLATE / 2, at: 'middle', room: w - 20 },
    };
  if (sides) {
    const perRow = wide ? 7 : 4;
    const overlap = wide ? 0.62 : 0.56;
    const from = top + cardH + 6;
    const to = floor - cardH - 6;
    const fits = (to - from - PLATE) / (CARD_H + (rowsOf(perRow) - 1) * overlap);
    const small = Math.min(wide ? card * 0.86 : Math.min(card * 0.78, 46), fits);
    const room = wide ? (w - Math.max(210, h * 0.62)) / 2 - 24 : w * 0.3;
    const side = { card: small, room, perRow, rowStep: small * overlap };
    const block = tall(side) + PLATE;
    const y = Math.max(from, (from + to - block) / 2) + PLATE;
    const x = room / 2 + 10;
    hands.left = { ...side, x, y };
    hands.right = { ...side, x: w - x, y };
    plates.left = { x, y: y - PLATE / 2, at: 'middle', room };
    plates.right = { x: w - x, y: y - PLATE / 2, at: 'middle', room };
  }
  return { wide, card, hands, plates, scoreRoom: wide ? middle - rowRoom / 2 - TOOL - 28 : w - 2 * TOOL - 80, centre: (top + cardH + floor - cardH) / 2 };
}

export function cardAt(hand, i, n) {
  const row = Math.floor(i / hand.perRow);
  const count = Math.min(hand.perRow, n - row * hand.perRow);
  const across = Math.min(hand.perRow, n);
  const step = Math.min(hand.card * 0.66, (hand.room - hand.card) / Math.max(1, across - 1));
  return {
    x: hand.x + ((i % hand.perRow) - (count - 1) / 2) * step,
    y: hand.y + (hand.card * CARD_H) / 2 + row * hand.rowStep,
    row,
    step,
  };
}
