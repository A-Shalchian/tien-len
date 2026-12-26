import { DECKS } from './decks.js';

export const CARD_H = 1.4;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const SUIT_PATHS = {
  S: 'M50 6C54 20 92 38 92 62C92 76 82 84 71 84C63 84 57 80 53 74C54 84 58 91 66 95L34 95C42 91 46 84 47 74C43 80 37 84 29 84C18 84 8 76 8 62C8 38 46 20 50 6Z',
  H: 'M50 90C20 66 6 50 6 32C6 18 17 9 28 9C38 9 46 15 50 25C54 15 62 9 72 9C83 9 94 18 94 32C94 50 80 66 50 90Z',
  C: 'M50 5a21 21 0 0 1 17 33a21 21 0 1 1 -13 35c1 10 5 17 12 22h-32c7 -5 11 -12 12 -22a21 21 0 1 1 -13 -35a21 21 0 0 1 17 -33Z',
  D: 'M50 4C58 22 70 38 84 50C70 62 58 78 50 96C42 78 30 62 16 50C30 38 42 22 50 4Z',
};
export const SUIT_NAMES = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };

const TURQUOISE = '#2fb5aa';
const GOLD = '#e9b44c';

export const CELL_W = 320;
export const CELL_H = 448;
const PAD = 5;
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 7;
export const BACK_CELL = 52;
export const BLANK_CELL = 53;
export const ATLAS_INSET = [PAD / CELL_W, PAD / CELL_H];

const deckOf = (deck) => (typeof deck === 'string' ? DECKS[deck] : deck);
export const suitColor = (deckId, suit) => DECKS[deckId].suits[suit];
export const cellOf = (card) => SUITS.indexOf(card.suit) * 13 + RANKS.indexOf(card.rank);

export function drawSuit(ctx, deck, suit, x, y, size) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = deck.suits[suit];
  ctx.fill(new Path2D(SUIT_PATHS[suit]));
  ctx.restore();
}

export function star(ctx, x, y, outer, inner, points, turn = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = turn + (i * Math.PI) / points;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

function drawCorner(ctx, deck, card) {
  const wide = card.rank === '10';
  ctx.fillStyle = deck.suits[card.suit];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${wide ? 84 : 98}px ${deck.font}`;
  ctx.save();
  ctx.translate(56, 96);
  if (wide) ctx.scale(0.84, 1);
  ctx.fillText(card.rank, 0, 0);
  ctx.restore();
  drawSuit(ctx, deck, card.suit, 56, 142, 62);
}

function archPath(ctx, x, y, w, h) {
  const top = y - h / 2;
  const bottom = y + h / 2;
  const left = x - w / 2;
  const right = x + w / 2;
  const shoulder = top + h * 0.3;
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(left, shoulder);
  ctx.bezierCurveTo(left, top + h * 0.12, x - w * 0.16, top + h * 0.12, x, top);
  ctx.bezierCurveTo(x + w * 0.16, top + h * 0.12, right, top + h * 0.12, right, shoulder);
  ctx.lineTo(right, bottom);
  ctx.closePath();
}

export function crown(ctx, deck, x, y, w, rank) {
  const h = w * 0.55;
  const peaks = { J: 1, Q: 3, K: 5 }[rank];
  ctx.fillStyle = deck.trim;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y + h / 2);
  for (let i = 0; i < peaks; i++) {
    const step = w / peaks;
    ctx.lineTo(x - w / 2 + step * i, y - h * 0.05);
    ctx.lineTo(x - w / 2 + step * (i + 0.5), y - h / 2);
  }
  ctx.lineTo(x + w / 2, y - h * 0.05);
  ctx.lineTo(x + w / 2, y + h / 2);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < peaks; i++) {
    ctx.beginPath();
    ctx.arc(x - w / 2 + (w / peaks) * (i + 0.5), y - h / 2 - 5, 7, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCourt(ctx, deck, card) {
  const x = 190;
  const y = 240;
  archPath(ctx, x, y, 204, 344);
  ctx.fillStyle = deck.court[card.suit];
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = deck.trim;
  ctx.lineWidth = 2;
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 6; c++) {
      star(ctx, 92 + c * 40, 80 + r * 40, 19, 11, 8, Math.PI / 8);
      ctx.stroke();
    }
  }
  ctx.restore();
  archPath(ctx, x, y, 204, 344);
  ctx.strokeStyle = deck.trim;
  ctx.lineWidth = 6;
  ctx.stroke();
  archPath(ctx, x, y + 3, 182, 314);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y + 42, 78, 0, Math.PI * 2);
  ctx.fillStyle = deck.paper;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.stroke();
  crown(ctx, deck, x, y - 80, 96, card.rank);
  ctx.fillStyle = deck.suits[card.suit];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 118px ${deck.font}`;
  ctx.fillText(card.rank, x, y + 48);
}

function drawAce(ctx, deck, card) {
  const x = 186;
  const y = 252;
  ctx.strokeStyle = deck.trim;
  for (const [outer, inner, width] of [[122, 98, 5], [106, 84, 2]]) {
    star(ctx, x, y, outer, inner, 16);
    ctx.lineWidth = width;
    ctx.stroke();
  }
  drawSuit(ctx, deck, card.suit, x, y, 138);
}

function drawFace(ctx, deck, card) {
  drawCorner(ctx, deck, card);
  if (card.rank === 'A') drawAce(ctx, deck, card);
  else if ('JQK'.includes(card.rank)) drawCourt(ctx, deck, card);
  else drawSuit(ctx, deck, card.suit, 190, 272, 200);
}

export const BACK = { m: 20, w: CELL_W - 40, h: CELL_H - 40 };

export function roundedBox(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function diamond(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.moveTo(x, y - ry);
  ctx.lineTo(x + rx, y);
  ctx.lineTo(x, y + ry);
  ctx.lineTo(x - rx, y);
  ctx.closePath();
}

const BACKS = {
  stars(ctx, deck) {
    const step = 56;
    for (let row = 0; row <= 8; row++) {
      for (let col = 0; col <= 6; col++) {
        const x = CELL_W / 2 + (col - 3) * step;
        const y = CELL_H / 2 + (row - 4) * step;
        star(ctx, x, y, 28, 17, 8, Math.PI / 8);
        ctx.fillStyle = (row + col) % 2 ? deck.accent : deck.deep;
        ctx.fill();
        ctx.strokeStyle = deck.trim;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        star(ctx, x, y, 9, 5, 8);
        ctx.fillStyle = deck.trim;
        ctx.fill();
      }
    }
  },
  carpet(ctx, deck) {
    const { m, w, h } = BACK;
    const x = CELL_W / 2;
    const y = CELL_H / 2;
    ctx.fillStyle = deck.deep;
    ctx.fillRect(m, m, w, h);
    ctx.fillStyle = deck.accent;
    for (let i = 0; i < 9; i++) for (const side of [m + 22, CELL_W - m - 22]) { diamond(ctx, side, m + 22 + i * 45.5, 9, 14); ctx.fill(); }
    for (let i = 1; i < 6; i++) for (const side of [m + 22, CELL_H - m - 22]) { diamond(ctx, m + 22 + i * 39.3, side, 13, 9); ctx.fill(); }
    ctx.fillStyle = deck.main;
    ctx.fillRect(m + 44, m + 44, w - 88, h - 88);
    ctx.save();
    ctx.beginPath();
    ctx.rect(m + 44, m + 44, w - 88, h - 88);
    ctx.clip();
    for (const [cx, cy] of [[m + 44, m + 44], [CELL_W - m - 44, m + 44], [m + 44, CELL_H - m - 44], [CELL_W - m - 44, CELL_H - m - 44]]) {
      star(ctx, cx, cy, 74, 60, 12);
      ctx.fillStyle = deck.deep;
      ctx.fill();
      ctx.strokeStyle = deck.trim;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
    for (const [rx, ry, fill] of [[82, 130, deck.trim], [74, 119, deck.deep], [54, 86, deck.accent], [46, 75, deck.main]]) {
      diamond(ctx, x, y, rx, ry);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    star(ctx, x, y, 30, 17, 8);
    ctx.fillStyle = deck.trim;
    ctx.fill();
    star(ctx, x, y, 13, 7, 8);
    ctx.fillStyle = deck.deep;
    ctx.fill();
    ctx.strokeStyle = deck.trim;
    ctx.lineWidth = 4;
    ctx.strokeRect(m + 44, m + 44, w - 88, h - 88);
  },
  neon(ctx, deck) {
    const { m, w, h } = BACK;
    const floor = CELL_H * 0.56;
    ctx.fillStyle = deck.deep;
    ctx.fillRect(m, m, w, h);
    ctx.fillStyle = deck.trim;
    ctx.beginPath();
    ctx.arc(CELL_W / 2, floor - 40, 82, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = deck.deep;
    for (let i = 0; i < 6; i++) ctx.fillRect(m, floor - 60 + i * 17, w, 3 + i * 1.7);
    ctx.fillRect(m, floor, w, h);
    ctx.strokeStyle = deck.glow;
    ctx.lineWidth = 3;
    for (let i = -9; i <= 9; i++) {
      ctx.beginPath();
      ctx.moveTo(CELL_W / 2 + i * 17, floor);
      ctx.lineTo(CELL_W / 2 + i * 62, CELL_H);
      ctx.stroke();
    }
    ctx.strokeStyle = deck.accent;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(m, floor + 5.2 * i * i);
      ctx.lineTo(CELL_W - m, floor + 5.2 * i * i);
      ctx.stroke();
    }
    ctx.fillStyle = deck.accent;
    for (let i = 0; i < 16; i++) ctx.fillRect(m + 14 + ((i * 83) % (w - 28)), m + 14 + ((i * 37) % 96), 4, 4);
  },
  lattice(ctx, deck) {
    const { m, w, h } = BACK;
    ctx.fillStyle = deck.accent;
    ctx.fillRect(m, m, w, h);
    ctx.fillStyle = deck.main;
    ctx.fillRect(m + 12, m + 12, w - 24, h - 24);
    ctx.save();
    ctx.beginPath();
    ctx.rect(m + 12, m + 12, w - 24, h - 24);
    ctx.clip();
    for (let row = 0; row < 18; row++) {
      for (let col = 0; col < 12; col++) {
        const x = m + 12 + col * 25.6 + (row % 2) * 12.8;
        const y = m + 12 + row * 24;
        diamond(ctx, x, y, 10.5, 19);
        ctx.strokeStyle = deck.accent;
        ctx.lineWidth = 2.6;
        ctx.stroke();
        diamond(ctx, x, y, 3.6, 6.5);
        ctx.fillStyle = deck.accent;
        ctx.fill();
      }
    }
    ctx.restore();
  },
  anar(ctx, deck) {
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 4; col++) {
        const x = 42 + col * 78 + (row % 2 ? 39 : 0);
        const y = 62 + row * 68;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(((row * 5 + col * 3) % 7 - 3) * 0.14);
        ctx.fillStyle = deck.trim;
        for (const lean of [-0.42, 0, 0.42]) {
          ctx.save();
          ctx.rotate(lean);
          diamond(ctx, 0, -27, 5, 11);
          ctx.fill();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, 0, 23, 0, Math.PI * 2);
        ctx.fillStyle = deck.accent;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(3, 2, 11, 14, 0.3, 0, Math.PI * 2);
        ctx.fillStyle = '#fbe3d4';
        ctx.fill();
        ctx.fillStyle = '#9c1739';
        for (const [sx, sy] of [[0, -6], [7, -4], [-2, 2], [5, 3], [0, 10], [8, 9]]) {
          ctx.beginPath();
          ctx.arc(sx, sy, 2.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        ctx.save();
        ctx.translate(x + 39, y + 4);
        ctx.rotate(0.7);
        ctx.beginPath();
        ctx.ellipse(0, 0, 6, 15, 0, 0, Math.PI * 2);
        ctx.fillStyle = deck.deep;
        ctx.fill();
        ctx.restore();
      }
    }
  },
  stripes(ctx, deck) {
    const { m, w, h } = BACK;
    const colors = SUITS.map((suit) => deck.suits[suit]);
    ctx.save();
    ctx.translate(CELL_W / 2, CELL_H / 2);
    ctx.rotate(-Math.PI / 4);
    for (let i = -12; i < 12; i++) {
      ctx.fillStyle = colors[(i + 12) % 4];
      ctx.fillRect(i * 34, -CELL_H, 34, CELL_H * 2);
    }
    ctx.restore();
    ctx.fillStyle = deck.paper;
    ctx.beginPath();
    roundedBox(ctx, m + w / 2 - 74, m + h / 2 - 74, 148, 148, 26);
    ctx.fill();
    SUITS.forEach((suit, i) => drawSuit(ctx, deck, suit, CELL_W / 2 + (i % 2 ? 32 : -32), CELL_H / 2 + (i > 1 ? 32 : -32), 50));
  },
};

export function drawBack(ctx, deck) {
  const { m, w, h } = BACK;
  ctx.save();
  ctx.beginPath();
  ctx.rect(m, m, w, h);
  ctx.clip();
  ctx.fillStyle = deck.main;
  ctx.fillRect(m, m, w, h);
  const paint = typeof deck.back === 'function' ? deck.back : BACKS[deck.back];
  paint(ctx, deck);
  ctx.restore();
  ctx.strokeStyle = deck.trim;
  ctx.lineWidth = 6;
  ctx.strokeRect(m, m, w, h);
}

export function drawPreview(canvas, choice) {
  const deck = deckOf(choice);
  const ctx = canvas.getContext('2d');
  const gap = 20;
  const scale = canvas.width / (CELL_W * 2 + gap);
  const paint = (x, draw) => {
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(x, 0);
    ctx.beginPath();
    roundedBox(ctx, 0, 0, CELL_W, CELL_H, 26);
    ctx.fillStyle = deck.paper;
    ctx.fill();
    ctx.clip();
    draw();
    ctx.restore();
  };
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  paint(0, () => drawBack(ctx, deck));
  paint(CELL_W + gap, () => drawFace(ctx, deck, { suit: 'H', rank: 'Q' }));
}

export async function drawAtlas(choice) {
  const deck = deckOf(choice);
  await Promise.race([
    document.fonts?.load('800 98px "Bricolage Grotesque"', 'AKQJ1234567890') ?? null,
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * ATLAS_COLS;
  canvas.height = CELL_H * ATLAS_ROWS;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = deck.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const inCell = (cell, draw) => {
    ctx.save();
    ctx.translate((cell % ATLAS_COLS) * CELL_W, Math.floor(cell / ATLAS_COLS) * CELL_H);
    draw();
    ctx.restore();
  };
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const card = { suit, rank };
      inCell(cellOf(card), () => drawFace(ctx, deck, card));
    }
  }
  inCell(BACK_CELL, () => drawBack(ctx, deck));
  return canvas;
}

export function drawTable(size = 1536) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, '#1d5b86');
  glow.addColorStop(0.35, '#143f6d');
  glow.addColorStop(0.72, '#0b2348');
  glow.addColorStop(1, '#071631');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const step = size / 18;
  ctx.lineWidth = size / 900;
  for (let row = -1; row < 19; row++) {
    for (let col = -1; col < 19; col++) {
      const x = (col + 0.5) * step;
      const y = (row + 0.5) * step;
      const far = Math.hypot(x - c, y - c) / c;
      if (far > 1) continue;
      ctx.strokeStyle = `rgba(110,214,205,${0.17 * (1 - far)})`;
      star(ctx, x, y, step * 0.54, step * 0.36, 8, Math.PI / 8);
      ctx.stroke();
    }
  }

  const medallion = size * 0.17;
  const y = c - size * 0.018;
  star(ctx, c, y, medallion, medallion * 0.86, 16);
  ctx.fillStyle = 'rgba(8,28,60,0.82)';
  ctx.fill();
  const rings = [[1, 0.86, 16, GOLD, 3], [0.9, 0.76, 16, TURQUOISE, 1.6], [0.7, 0.5, 8, GOLD, 2], [0.5, 0.34, 8, TURQUOISE, 1.6], [0.26, 0.17, 8, GOLD, 2]];
  ctx.globalAlpha = 0.62;
  for (const [outer, inner, points, color, width] of rings) {
    star(ctx, c, y, medallion * outer, medallion * inner, points);
    ctx.strokeStyle = color;
    ctx.lineWidth = (width * size) / 1536;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return canvas;
}
