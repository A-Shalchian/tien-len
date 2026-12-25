import { star } from '../hokm/cardArt.js';

export const NIGHT = '#04231f';
const GOLD = '#f0b86a';
const MINT = '#8fe0c4';

function petal(ctx, x, y, length, width, turn) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(width, -length * 0.3, width * 0.9, -length * 0.8, 0, -length);
  ctx.bezierCurveTo(-width * 0.9, -length * 0.8, -width, -length * 0.3, 0, 0);
  ctx.stroke();
  ctx.restore();
}

export function drawCloth(size = 1536) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const unit = size / 1536;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, '#1c7a69');
  glow.addColorStop(0.36, '#115a4e');
  glow.addColorStop(0.72, '#083a33');
  glow.addColorStop(1, NIGHT);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const step = 104 * unit;
  ctx.lineWidth = 1.7 * unit;
  for (let row = -1; row < 16; row++) {
    for (let col = -1; col < 16; col++) {
      const x = (col + (row % 2 ? 1 : 0.5)) * step;
      const y = (row + 0.5) * step;
      const far = Math.hypot(x - c, y - c) / c;
      if (far > 1 || far < 0.25) continue;
      ctx.strokeStyle = MINT;
      ctx.globalAlpha = 0.16 * (1 - far);
      for (let i = 0; i < 8; i++) petal(ctx, x, y, step * 0.42, step * 0.13, (i * Math.PI) / 4);
      star(ctx, x, y, step * 0.5, step * 0.42, 8, Math.PI / 8);
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 0.34;
  for (const [count, length, width, color, line] of [[16, 250, 34, GOLD, 2.4], [16, 196, 26, MINT, 1.6], [8, 138, 34, GOLD, 2], [8, 78, 18, MINT, 1.6]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = line * unit;
    for (let i = 0; i < count; i++) petal(ctx, c, c, length * unit, width * unit, (i * Math.PI * 2) / count);
  }
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2 * unit;
  for (const r of [262, 272]) {
    ctx.beginPath();
    ctx.arc(c, c, r * unit, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return canvas;
}
