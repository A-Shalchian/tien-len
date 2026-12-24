import { BACK, CELL_H, CELL_W, diamond, star } from '../hokm/cardArt.js';
import { CLOTHS, DECKS } from './decks.js';

const X = CELL_W / 2;
const Y = CELL_H / 2;
const TAU = Math.PI * 2;

function ring(ctx, x, y, r, width, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function around(count, draw) {
  for (let i = 0; i < count; i++) draw((i / count) * TAU, i);
}

function teeth(ctx, x, y, count, base, tip) {
  around(count, (a) => {
    const half = Math.PI / count;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a - half) * base, y + Math.sin(a - half) * base);
    ctx.lineTo(x + Math.cos(a) * tip, y + Math.sin(a) * tip);
    ctx.lineTo(x + Math.cos(a + half) * base, y + Math.sin(a + half) * base);
    ctx.fill();
  });
}

function bird(ctx, x, y, size, turn) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(1.5, 0.05);
  ctx.quadraticCurveTo(0.8, -0.18, 0.45, 0.02);
  ctx.quadraticCurveTo(0.2, -0.7, -0.35, -0.75);
  ctx.quadraticCurveTo(-0.1, -0.3, -0.15, 0.05);
  ctx.quadraticCurveTo(-0.7, 0.1, -1.25, -0.12);
  ctx.quadraticCurveTo(-0.8, 0.35, -0.15, 0.32);
  ctx.quadraticCurveTo(0.1, 0.75, 0.4, 0.8);
  ctx.quadraticCurveTo(0.3, 0.45, 0.45, 0.25);
  ctx.quadraticCurveTo(0.9, 0.2, 1.5, 0.05);
  ctx.fill();
  ctx.restore();
}

function drumFace(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  star(ctx, x, y, r * 0.3, r * 0.1, 14, -Math.PI / 2);
  ctx.fill();
  for (const at of [0.34, 0.38, 0.54, 0.7, 0.74, 0.96, 1]) ring(ctx, x, y, r * at, r * 0.012, color);
  around(30, (a) => {
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.46, y + Math.sin(a) * r * 0.46, r * 0.026, 0, TAU);
    ctx.fill();
  });
  around(10, (a) => bird(ctx, x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.07, a - Math.PI / 2));
  teeth(ctx, x, y, 48, r * 0.77, r * 0.84);
  teeth(ctx, x, y, 48, r * 0.93, r * 0.87);
}

function petals(ctx, x, y, count, length, width, fill, line, turn = 0) {
  around(count, (a) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + turn);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(width, -length * 0.35, width * 0.8, -length * 0.8, 0, -length);
    ctx.bezierCurveTo(-width * 0.8, -length * 0.8, -width, -length * 0.35, 0, 0);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  });
}

function wave(ctx, x, y, r, color) {
  for (const at of [1, 0.68, 0.36]) {
    ctx.beginPath();
    ctx.arc(x, y, r * at, Math.PI, 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }
}

function blossom(ctx, x, y, r, petal, heart, turn) {
  ctx.fillStyle = petal;
  around(5, (a) => {
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a + turn) * r * 0.55, y + Math.sin(a + turn) * r * 0.55, r * 0.5, r * 0.4, a + turn, 0, TAU);
    ctx.fill();
  });
  ctx.fillStyle = heart;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.22, 0, TAU);
  ctx.fill();
}

function corners(draw) {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) draw(X + sx * (BACK.w / 2 - 14), Y + sy * (BACK.h / 2 - 14), sx, sy);
}

const BACKS = {
  drum(ctx, deck) {
    ctx.fillStyle = deck.deep;
    ctx.fillRect(BACK.m + 12, BACK.m + 12, BACK.w - 24, BACK.h - 24);
    ctx.strokeStyle = deck.trim;
    ctx.lineWidth = 2;
    ctx.strokeRect(BACK.m + 12, BACK.m + 12, BACK.w - 24, BACK.h - 24);
    drumFace(ctx, X, Y, 122, deck.accent);
    corners((x, y) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(BACK.m + 14, BACK.m + 14, BACK.w - 28, BACK.h - 28);
      ctx.clip();
      for (const r of [62, 50, 38]) ring(ctx, x, y, r, 2.4, deck.trim);
      ctx.fillStyle = deck.trim;
      star(ctx, x, y, 30, 10, 12);
      ctx.fill();
      ctx.restore();
    });
  },
  lotus(ctx, deck) {
    for (let row = 0; row < 14; row++) for (let col = -1; col < 8; col++) wave(ctx, 20 + col * 48 + (row % 2) * 24, 40 + row * 32, 24, 'rgba(255,255,255,0.13)');
    ctx.fillStyle = deck.deep;
    ctx.beginPath();
    ctx.arc(X, Y, 128, 0, TAU);
    ctx.fill();
    ring(ctx, X, Y, 128, 4, deck.trim);
    petals(ctx, X, Y, 12, 118, 26, '#e87f9d', '#fbd5de');
    petals(ctx, X, Y, 12, 88, 22, deck.accent, '#fff1f4', Math.PI / 12);
    petals(ctx, X, Y, 8, 58, 17, '#fde3e9', '#ffffff');
    ctx.fillStyle = '#f0c257';
    ctx.beginPath();
    ctx.arc(X, Y, 20, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#9b6d1c';
    around(7, (a) => {
      ctx.beginPath();
      ctx.arc(X + Math.cos(a) * 11, Y + Math.sin(a) * 11, 2.6, 0, TAU);
      ctx.fill();
    });
  },
  lacquer(ctx, deck) {
    ctx.strokeStyle = deck.trim;
    ctx.lineWidth = 3;
    ctx.strokeRect(BACK.m + 14, BACK.m + 14, BACK.w - 28, BACK.h - 28);
    const stems = [[86, 0.02], [140, -0.05], [208, 0.06], [252, -0.03]];
    stems.forEach(([x, lean], i) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(BACK.m + 16, BACK.m + 16, BACK.w - 32, BACK.h - 32);
      ctx.clip();
      ctx.translate(x, CELL_H);
      ctx.rotate(lean);
      ctx.fillStyle = i % 2 ? '#a87f35' : deck.trim;
      for (let y = 0; y < 8; y++) ctx.fillRect(-7, -y * 58 - 56, 14, 53);
      for (let y = 1; y < 8; y++) {
        for (const side of y % 2 ? [1] : [-1, 1]) {
          for (const drop of [0.35, 0.8]) {
            ctx.save();
            ctx.translate(side * 7, -y * 58);
            ctx.rotate(side * drop);
            ctx.beginPath();
            ctx.ellipse(side * 27, 0, 26, 6, 0, 0, TAU);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      ctx.restore();
    });
    ctx.fillStyle = deck.accent;
    ctx.beginPath();
    ctx.arc(214, 122, 44, 0, TAU);
    ctx.fill();
    ctx.fillStyle = deck.trim;
    bird(ctx, 150, 170, 26, -0.25);
    bird(ctx, 108, 118, 19, -0.15);
  },
  tet(ctx, deck) {
    ctx.fillStyle = deck.deep;
    for (let row = 0; row < 9; row++) for (let col = 0; col < 6; col++) { diamond(ctx, 30 + col * 56 + (row % 2) * 28, 34 + row * 48, 18, 18); ctx.fill(); }
    ctx.strokeStyle = '#6b3b1c';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, 408);
    ctx.quadraticCurveTo(118, 330, 142, 236);
    ctx.quadraticCurveTo(160, 160, 270, 74);
    ctx.stroke();
    ctx.lineWidth = 5;
    for (const [x, y, tx, ty] of [[130, 280, 232, 300], [150, 212, 74, 150], [186, 156, 176, 70], [104, 336, 74, 262]]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo((x + tx) / 2, y - 6, tx, ty);
      ctx.stroke();
    }
    for (const [x, y, r] of [[142, 236, 38], [232, 300, 33], [74, 150, 34], [176, 74, 30], [262, 82, 34], [74, 262, 26], [188, 168, 26], [106, 338, 30], [214, 216, 20], [122, 104, 18]]) {
      blossom(ctx, x, y, r, deck.accent, '#c4381d', x * 0.07);
    }
  },
  porcelain(ctx, deck) {
    ctx.strokeStyle = deck.deep;
    ctx.lineWidth = 4;
    ctx.strokeRect(BACK.m + 13, BACK.m + 13, BACK.w - 26, BACK.h - 26);
    ctx.lineWidth = 1.6;
    ctx.strokeRect(BACK.m + 21, BACK.m + 21, BACK.w - 42, BACK.h - 42);
    for (let col = 0; col < 7; col++) for (let row = 0; row < 3; row++) wave(ctx, 58 + col * 34, 402 - row * 15, 17, deck.accent);
    for (const [r, width] of [[106, 5], [98, 1.6]]) ring(ctx, X, 196, r, width, deck.deep);
    petals(ctx, X, 196, 16, 92, 15, '#dbe6f5', deck.accent);
    petals(ctx, X, 196, 8, 62, 18, deck.accent, '#f8fafc', Math.PI / 8);
    ctx.fillStyle = deck.deep;
    star(ctx, X, 196, 26, 12, 8);
    ctx.fill();
    bird(ctx, 92, 338, 22, -0.2);
    bird(ctx, 214, 330, 22, 0.1);
    for (const x of [66, 254]) blossom(ctx, x, 66, 18, deck.accent, deck.deep, 0.3);
  },
};

export function deckLook(id) {
  const deck = DECKS[id];
  return BACKS[deck.back] ? { ...deck, back: BACKS[deck.back] } : deck;
}

export function drawCloth(id, size = 1536) {
  const cloth = CLOTHS[id];
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, cloth.glow);
  glow.addColorStop(0.34, cloth.main);
  glow.addColorStop(0.7, cloth.edge);
  glow.addColorStop(1, cloth.night);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const unit = size / 1536;
  const step = 46 * unit;
  for (let row = 0; row * step * 0.5 < size + step; row++) {
    for (let col = -1; col * step < size + step; col++) {
      const x = col * step + (row % 2) * step * 0.5;
      const y = row * step * 0.5;
      const far = Math.hypot(x - c, y - c) / c;
      if (far > 1 || far < 0.2) continue;
      ctx.globalAlpha = 0.13 * (1 - far);
      for (const r of [0.5, 0.32, 0.15]) {
        ctx.beginPath();
        ctx.arc(x, y, step * r, Math.PI, 0);
        ctx.strokeStyle = cloth.line;
        ctx.lineWidth = 2 * unit;
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = cloth.night;
  ctx.beginPath();
  ctx.arc(c, c, 262 * unit, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.5;
  drumFace(ctx, c, c, 252 * unit, cloth.line);
  ctx.globalAlpha = 1;
  return canvas;
}

export function drawClothPreview(canvas, id) {
  const cloth = drawCloth(id, 384);
  canvas.getContext('2d').drawImage(cloth, 58, 100, 268, 184, 0, 0, canvas.width, canvas.height);
  cloth.width = 0;
}
