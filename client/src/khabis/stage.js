import { CARD_H } from '../hokm/cardArt.js';

const AROUND = {
  2: ['top'],
  3: ['topLeft', 'topRight'],
  4: ['left', 'top', 'right'],
  5: ['left', 'topLeft', 'topRight', 'right'],
  6: ['left', 'topLeft', 'top', 'topRight', 'right'],
  7: ['lowLeft', 'left', 'topLeft', 'topRight', 'right', 'lowRight'],
  8: ['lowLeft', 'left', 'topLeft', 'top', 'topRight', 'right', 'lowRight'],
};

export const spotNames = (players) => ['bottom', ...AROUND[players]];
export const seatAt = (p, base, players) => (p - base + players) % players;

const ROW_OVERLAP = 0.8;
const ONE_ROW = 8;
const LEFT = ['left', 'lowLeft'];
const RIGHT = ['right', 'lowRight'];
const LOW = ['lowLeft', 'lowRight'];

function shapeOf(w, h) {
  if (h <= 500 && w > h) return 'short';
  return w < 700 ? 'tall' : 'wide';
}

const SIZES = {
  tall: (w, h) => ({ card: Math.min(w * 0.19, h * 0.115, 96), gap: 60, mini: Math.min(34, w * 0.088), plateH: 46, topY: 82, edge: 54, prompt: 90 }),
  short: (w, h) => ({ card: Math.min(76, h * 0.2), gap: 10, mini: 26, plateH: 42, topY: 28, edge: 76, prompt: 34 }),
  wide: (w, h) => ({ card: Math.min(112, h * 0.15), gap: 62, mini: Math.min(54, h * 0.07), plateH: 54, topY: 42, edge: w / 2 - Math.min(w * 0.38, 540), prompt: 88 }),
};

function acrossTop(shape, w, three) {
  const middle = w / 2;
  const half = shape === 'tall' ? w * (three ? 0.33 : 0.25) : shape === 'short' ? 150 : Math.min(w * (three ? 0.24 : 0.17), 340);
  return { top: middle, topLeft: middle - half, topRight: middle + half };
}

export function stageFor(w, h, players, watching = false) {
  const shape = shapeOf(w, h);
  const size = SIZES[shape](w, h);
  const { card, gap, plateH, topY, edge } = size;
  const mini = watching && shape === 'wide' ? size.mini * 1.1 : size.mini;
  const miniH = mini * CARD_H;
  const names = spotNames(players);
  const three = names.includes('topLeft') && names.includes('top');
  const xs = acrossTop(shape, w, three);
  const sided = names.includes('left');
  const paired = names.includes('lowLeft');
  const rows = shape === 'tall' ? 2 : 1;
  const handH = card * CARD_H + (rows - 1) * card * ROW_OVERLAP;
  const ceiling = topY + plateH / 2 + miniH + 10;
  const floor = watching ? h - plateH - miniH - 24 : h - gap - handH - size.prompt;
  const sideY = ceiling + plateH / 2 + 2;
  const sideEnd = sideY + plateH / 2 + miniH + 8;
  const below = shape === 'tall' && sided && !paired && floor - sideEnd >= 190;
  const zone = { top: below ? sideEnd : ceiling, bottom: Math.max(floor, ceiling + 80) };
  const centre = { x: w / 2, y: (zone.top + zone.bottom) / 2 };
  const roomOf = (name) => {
    if (shape === 'tall') return LEFT.includes(name) || RIGHT.includes(name) ? 98 : Math.min(150, three ? w / 3 - 10 : w / 2 - 14);
    return shape === 'short' ? 132 : 196;
  };
  const pairGap = plateH + miniH + (shape === 'short' ? 4 : 14);
  const upperY = Math.max(sideY, centre.y - miniH / 2 - 6 - (paired ? pairGap / 2 : 0));
  const seats = names.map((name) => {
    const room = roomOf(name);
    if (name === 'bottom') {
      const y = h - plateH / 2 - 10;
      const plate = shape === 'short' && !watching ? { x: 74, y: h - 82, room: 132 } : { x: w / 2, y, room: Math.min(300, w - 20) };
      return { name, ...plate, fan: { x: w / 2, y: y - plateH / 2 - miniH / 2 - 4, card: mini, room: Math.min(300, w - 40) } };
    }
    const side = LEFT.includes(name) || RIGHT.includes(name);
    const x = !side ? xs[name] : LEFT.includes(name) ? edge : w - edge;
    const y = !side ? topY : below ? sideY : upperY + (LOW.includes(name) ? pairGap : 0);
    return { name, x, y, room, fan: { x, y: y + plateH / 2 + miniH / 2 + 2, card: mini, room: room - 6 } };
  });
  const free = shape === 'tall' && sided && !below ? w - 200 : shape === 'tall' ? w - 40 : w * 0.5;
  return {
    shape, seats, zone, centre, free,
    hand: { card, gap, middle: w / 2, floor: h - gap, room: shape === 'short' ? w - 290 : Math.min(w - 20, 1060), rows },
    actions: { bottom: gap + handH + 8 },
  };
}

export function handSpot({ hand, shape }, i, n) {
  const rows = hand.rows === 2 && n > ONE_ROW ? 2 : 1;
  const first = rows === 2 ? Math.ceil(n / 2) : n;
  const row = i >= first ? 1 : 0;
  const count = rows === 1 ? n : row === 0 ? first : n - first;
  const at = row === 0 ? i : i - first;
  const step = Math.min(hand.card * (count <= 6 ? 0.8 : 0.7), (hand.room - hand.card) / Math.max(1, count - 1));
  const off = at - (count - 1) / 2;
  const curve = shape === 'short' ? 0.2 : count > 12 ? 0.25 : 0.9;
  const y = hand.floor - (hand.card * CARD_H) / 2 - (rows === 2 && row === 0 ? hand.card * ROW_OVERLAP : 0) + off * off * curve;
  return { x: hand.middle + off * step, y, off, row, at, step };
}

export function fanSpot({ x, y, card, room }, i, n, open = false) {
  const width = open ? card * 1.12 : card;
  const step = Math.min(width * (open ? 0.6 : 0.4), (room - width) / Math.max(1, n - 1));
  const off = i - (n - 1) / 2;
  return { x: x + off * step, y: y + (open ? card * 0.08 : Math.min(6, off * off * 0.3)), width, off };
}
