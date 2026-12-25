import { star } from '../hokm/cardArt.js';

export const CLOTH = { glow: '#7a3390', main: '#4a1d5c', edge: '#2c1038', night: '#16061d', line: '#f2a03d', ground: '#2a0f36' };
const TAU = Math.PI * 2;

export function drawCloth(size = 1536) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, CLOTH.glow);
  glow.addColorStop(0.34, CLOTH.main);
  glow.addColorStop(0.7, CLOTH.edge);
  glow.addColorStop(1, CLOTH.night);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const step = size / 17;
  ctx.strokeStyle = CLOTH.line;
  ctx.lineWidth = size / 800;
  for (let row = 0; row < 20; row++) {
    for (let col = 0; col < 18; col++) {
      const x = (col + (row % 2) / 2) * step;
      const y = row * step * 0.87;
      const far = Math.hypot(x - c, y - c) / c;
      if (far > 1 || far < 0.3) continue;
      ctx.globalAlpha = 0.17 * (1 - far);
      star(ctx, x, y, step * 0.4, step * 0.2, 7, -Math.PI / 2 + (row + col) * 0.5);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  return canvas;
}

export function drawRing(size = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const r = size * 0.45;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = size * 0.006;
  ctx.globalAlpha = 0.5;
  for (const at of [1, 0.88]) {
    ctx.beginPath();
    ctx.arc(c, c, r * at, 0, TAU);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const arrows = 14;
  for (let i = 0; i < arrows; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / arrows) * TAU);
    ctx.translate(0, -r * 0.94);
    const s = size * 0.022;
    ctx.beginPath();
    ctx.moveTo(-s * 1.3, -s);
    ctx.lineTo(-s * 0.1, -s);
    ctx.lineTo(s * 1.5, 0);
    ctx.lineTo(-s * 0.1, s);
    ctx.lineTo(-s * 1.3, s);
    ctx.lineTo(s * 0.3, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  return canvas;
}
