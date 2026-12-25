import { CARD_H } from '../hokm/cardArt.js';

const GAP = 8;
const BAR = 56;
const PLATE = 46;
const FOOT = 60;
const STRIP = 48;
const TOOLS = 194;
const NAME = 132;
const FAN = 0.42;
const FLAT = 0.9;
const SPOTS = { 2: ['mine', 'top'], 3: ['mine', 'right', 'left'], 4: ['mine', 'right', 'top', 'left'] };
const ROOMS = [8, 12, 15, 18, 24, 32, 40, 52];

export const HAND = 4;
export const spotsOf = (players) => SPOTS[players];
export const spotOf = (p, you, players) => SPOTS[players][(p - you + players) % players];
export const pileSpot = (side, you, players) => (players === 4 ? (side === you % 2 ? 'mine' : 'right') : spotOf(side, you, players));
export const isWide = (w, h) => w > h * 1.2 && w >= 560;

const fanOf = (card) => card * (1 + (HAND - 1) * FAN);
const tall = (card) => card * CARD_H;

function tallStage(w, h, players, watching) {
  const others = SPOTS[players].filter((spot) => spot !== 'mine');
  const order = ['left', 'top', 'right'].filter((spot) => others.includes(spot));
  const column = w / order.length;
  const small = Math.min(36, (column - 3 * GAP) / 3.4, h * 0.06);
  const card = watching ? small * 1.5 : Math.min((w - 34) / 4, h * 0.12, 104);
  const hands = {};
  const plates = {};
  const piles = {};
  order.forEach((spot, i) => {
    const middle = column * (i + 0.5);
    const fan = fanOf(small);
    const y = BAR + PLATE + 6 + tall(small) / 2;
    plates[spot] = { x: middle, y: BAR + PLATE / 2, at: 'middle', room: Math.min(column - GAP, 220) };
    hands[spot] = { x: middle - (small * 0.85 + GAP) / 2, y, card: small, step: small * FAN };
    piles[spot] = { x: middle + (fan + GAP) / 2, y, card: small * 0.85 };
  });
  const handTop = h - FOOT - tall(card);
  const step = watching ? card * FAN : card + 6;
  hands.mine = { x: w / 2, y: handTop + tall(card) / 2, card, step };
  plates.mine = watching ? { x: w / 2, y: h - FOOT / 2, at: 'middle', room: w - 2 * GAP } : { x: GAP + 2, y: h - 8 - PLATE / 2, at: 'start', room: w - TOOLS - 4 * GAP };
  const strip = { y: handTop - GAP - STRIP / 2, height: STRIP, x: w / 2, room: w - 2 * GAP };
  const deck = Math.min(small, STRIP / CARD_H);
  piles.mine = { x: deck / 2 + 12, y: strip.y, card: deck };
  return {
    wide: false, hands, plates, piles, strip,
    stock: { x: w - deck / 2 - 14, y: strip.y, card: deck },
    zone: { top: BAR + PLATE + 6 + tall(small) + GAP + 2, bottom: strip.y - STRIP / 2 - 4, left: GAP, right: w - GAP },
  };
}

function wideStage(w, h, players, watching) {
  const spots = SPOTS[players];
  const [top, sides] = [spots.includes('top'), spots.includes('right')];
  const small = Math.min(h * 0.094, w * 0.054, 58);
  const card = watching ? small * 1.15 : Math.min(h * 0.155, w * 0.087, 112);
  const step = watching ? card * FAN : card + 7;
  const width = card + step * (HAND - 1);
  const middle = watching ? w / 2 : Math.min(w / 2, w - 10 - TOOLS - GAP - width / 2);
  const handTop = h - 12 - tall(card);
  const strip = { y: handTop - 6 - STRIP / 2, height: STRIP, x: middle, room: w * 0.62 };
  const hands = { mine: { x: middle, y: handTop + tall(card) / 2, card, step } };
  const deck = Math.min(small, (h - 12 - PLATE - 6 - strip.y) / CARD_H);
  const low = h - 12 - PLATE - 6 - tall(deck) / 2;
  const plates = { mine: { x: middle - width / 2 - 14, y: h - 12 - PLATE / 2, at: 'end', room: Math.min(240, middle - width / 2 - 14 - GAP) } };
  const pileX = middle - width / 2 - 14 - Math.min(NAME, plates.mine.room) / 2;
  const piles = { mine: { x: pileX, y: low, card: deck } };
  const fan = fanOf(small);
  if (top) {
    const y = GAP + tall(small) / 2;
    hands.top = { x: w / 2, y, card: small, step: small * FAN };
    plates.top = { x: w / 2 + fan / 2 + 10, y: GAP + PLATE / 2, at: 'start', room: w / 2 - fan / 2 - 20 - 156 };
    piles.top = { x: w / 2 - fan / 2 - 12 - small / 2, y, card: small };
  }
  const zone = { top: top ? 2 * GAP + tall(small) : BAR + 4, bottom: strip.y - STRIP / 2 - 4, left: 64, right: w - 64 };
  if (sides) {
    const side = Math.max(fan + small + 5 * GAP, Math.min(210, w * 0.19));
    const block = PLATE + 8 + tall(small);
    const from = Math.max(BAR + 6, (zone.top + zone.bottom - block) / 2);
    const y = from + PLATE + 8 + tall(small) / 2;
    for (const [spot, x] of [['left', side / 2 + GAP], ['right', w - side / 2 - GAP]]) {
      plates[spot] = { x, y: from + PLATE / 2, at: 'middle', room: side };
      hands[spot] = { x: x - (small + GAP) / 2, y, card: small, step: small * FAN };
      piles[spot] = { x: x + (fan + GAP) / 2, y, card: small };
    }
    Object.assign(zone, { left: side + 3 * GAP, right: w - side - 3 * GAP });
  }
  const stockX = watching ? w / 2 + (w / 2 - pileX) : w - 10 - TOOLS / 2;
  return { wide: true, hands, plates, piles, strip, zone, stock: { x: stockX, y: low, card: deck } };
}

export function stageFor(w, h, players, watching = false) {
  return (isWide(w, h) ? wideStage : tallStage)(w, h, players, watching);
}

export const roomFor = (cards) => ROOMS.find((room) => room >= cards) ?? ROOMS.at(-1);

export function cellsFor({ top, bottom, left, right }, room, most) {
  const [w, h] = [right - left, bottom - top];
  let best = { card: 0 };
  for (let cols = 2; cols <= room; cols++) {
    const rows = Math.ceil(room / cols);
    const card = Math.min((w - GAP * (cols - 1)) / cols, (h - GAP * (rows - 1)) / rows / (CARD_H * FLAT), most);
    if (card > best.card + 0.5) best = { card, cols, rows };
  }
  const { card, cols, rows } = best;
  const across = Math.min(card * 1.16, (w - card) / Math.max(1, cols - 1));
  const down = Math.min(card * CARD_H * 1.06, (h - card * CARD_H * FLAT) / Math.max(1, rows - 1));
  const cells = Array.from({ length: cols * rows }, (_, i) => {
    const x = (i % cols) - (cols - 1) / 2;
    const y = Math.floor(i / cols) - (rows - 1) / 2;
    return { x: (left + right) / 2 + x * across, y: (top + bottom) / 2 + y * down, far: Math.hypot(x, y * 1.3) };
  });
  return { card, cells: cells.sort((a, b) => a.far - b.far).slice(0, room) };
}
