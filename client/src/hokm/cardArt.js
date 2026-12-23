export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const SUIT_PATHS = {
  S: 'M50 6C54 20 92 38 92 62C92 76 82 84 71 84C63 84 57 80 53 74C54 84 58 91 66 95L34 95C42 91 46 84 47 74C43 80 37 84 29 84C18 84 8 76 8 62C8 38 46 20 50 6Z',
  H: 'M50 90C20 66 6 50 6 32C6 18 17 9 28 9C38 9 46 15 50 25C54 15 62 9 72 9C83 9 94 18 94 32C94 50 80 66 50 90Z',
  C: 'M50 5a21 21 0 0 1 17 33a21 21 0 1 1 -13 35c1 10 5 17 12 22h-32c7 -5 11 -12 12 -22a21 21 0 1 1 -13 -35a21 21 0 0 1 17 -33Z',
  D: 'M50 4C58 22 70 38 84 50C70 62 58 78 50 96C42 78 30 62 16 50C30 38 42 22 50 4Z',
};
export const SUIT_NAMES = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };

const PAPER = '#fdf8ec';
const INK = '#17203a';
const RED = '#c0202c';
const LAPIS = '#12356b';
const LAPIS_DEEP = '#0a1f45';
const TURQUOISE = '#2fb5aa';
const GOLD = '#e9b44c';

const CELL_W = 320;
const CELL_H = 448;
const PAD = 5;
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 7;
export const BACK_CELL = 52;
export const BLANK_CELL = 53;
export const ATLAS_INSET = [PAD / CELL_W, PAD / CELL_H];

export const suitColor = (suit) => (suit === 'H' || suit === 'D' ? RED : INK);
export const cellOf = (card) => SUITS.indexOf(card.suit) * 13 + RANKS.indexOf(card.rank);

function drawSuit(ctx, suit, x, y, size, color = suitColor(suit)) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(SUIT_PATHS[suit]));
  ctx.restore();
}

function star(ctx, x, y, outer, inner, points, turn = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = turn + (i * Math.PI) / points;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

function drawCorner(ctx, card) {
  const wide = card.rank === '10';
  ctx.fillStyle = suitColor(card.suit);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${wide ? 84 : 98}px "Bricolage Grotesque", Georgia, serif`;
  ctx.save();
  ctx.translate(56, 96);
  if (wide) ctx.scale(0.84, 1);
  ctx.fillText(card.rank, 0, 0);
  ctx.restore();
  drawSuit(ctx, card.suit, 56, 142, 62);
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

function crown(ctx, x, y, w, rank) {
  const h = w * 0.55;
  const peaks = { J: 1, Q: 3, K: 5 }[rank];
  ctx.fillStyle = GOLD;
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

function drawCourt(ctx, card) {
  const x = 190;
  const y = 240;
  const color = suitColor(card.suit);
  archPath(ctx, x, y, 204, 344);
  ctx.fillStyle = card.suit === 'H' || card.suit === 'D' ? '#7d1420' : LAPIS;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(233,180,76,0.28)';
  ctx.lineWidth = 2;
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 6; c++) {
      star(ctx, 92 + c * 40, 80 + r * 40, 19, 11, 8, Math.PI / 8);
      ctx.stroke();
    }
  }
  ctx.restore();
  archPath(ctx, x, y, 204, 344);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 6;
  ctx.stroke();
  archPath(ctx, x, y + 3, 182, 314);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y + 42, 78, 0, Math.PI * 2);
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.stroke();
  crown(ctx, x, y - 80, 96, card.rank);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 118px "Bricolage Grotesque", Georgia, serif';
  ctx.fillText(card.rank, x, y + 48);
}

function drawAce(ctx, card) {
  const x = 186;
  const y = 252;
  ctx.strokeStyle = GOLD;
  for (const [outer, inner, width] of [[122, 98, 5], [106, 84, 2]]) {
    star(ctx, x, y, outer, inner, 16);
    ctx.lineWidth = width;
    ctx.stroke();
  }
  drawSuit(ctx, card.suit, x, y, 138);
}

function drawFace(ctx, card) {
  drawCorner(ctx, card);
  if (card.rank === 'A') drawAce(ctx, card);
  else if ('JQK'.includes(card.rank)) drawCourt(ctx, card);
  else drawSuit(ctx, card.suit, 190, 272, 200);
}

function drawBack(ctx) {
  const m = 20;
  const w = CELL_W - m * 2;
  const h = CELL_H - m * 2;
  ctx.fillStyle = LAPIS;
  ctx.fillRect(m, m, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(m, m, w, h);
  ctx.clip();
  const step = 56;
  for (let row = 0; row <= 8; row++) {
    for (let col = 0; col <= 6; col++) {
      const x = CELL_W / 2 + (col - 3) * step;
      const y = CELL_H / 2 + (row - 4) * step;
      star(ctx, x, y, 28, 17, 8, Math.PI / 8);
      ctx.fillStyle = (row + col) % 2 ? TURQUOISE : LAPIS_DEEP;
      ctx.fill();
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      star(ctx, x, y, 9, 5, 8);
      ctx.fillStyle = GOLD;
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 6;
  ctx.strokeRect(m, m, w, h);
}

export async function drawAtlas() {
  await Promise.race([
    document.fonts?.load('800 98px "Bricolage Grotesque"', 'AKQJ1234567890') ?? null,
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * ATLAS_COLS;
  canvas.height = CELL_H * ATLAS_ROWS;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER;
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
      inCell(cellOf(card), () => drawFace(ctx, card));
    }
  }
  inCell(BACK_CELL, () => drawBack(ctx));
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
