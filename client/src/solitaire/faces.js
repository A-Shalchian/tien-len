import { BACK, crown, drawBack, drawSuit, roundedBox, star } from '../hokm/cardArt.js';
import { DECKS as PERSIAN } from '../hokm/decks.js';
import { deckLook } from '../tienlen/art.js';
import { DECKS as VIETNAMESE } from '../tienlen/decks.js';
import { nameOf } from './moves.js';

const { classic: extra, ...others } = VIETNAMESE;
export const DECKS = { ...PERSIAN, ...others };
export const DECK_IDS = Object.keys(DECKS);
export const DEFAULT_DECK = 'isfahan';
export const RATIO = 1.42;

const W = 100;
const H = W * RATIO;

function drawRank(ctx, deck, rank) {
  const wide = rank === '10';
  ctx.save();
  ctx.translate(wide ? 5 : 7, 39);
  if (wide) ctx.scale(0.8, 1);
  ctx.font = `800 46px ${deck.font}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(rank, 0, 0);
  ctx.restore();
}

function drawCourt(ctx, deck, { rank, suit }) {
  ctx.beginPath();
  roundedBox(ctx, 11, 53, 78, 80, 10);
  ctx.fillStyle = deck.court[suit];
  ctx.fill();
  ctx.strokeStyle = deck.trim;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.save();
  ctx.translate(50, 73);
  ctx.scale(0.5, 0.5);
  crown(ctx, deck, 0, 0, 92, rank);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(50, 107, 20, 0, Math.PI * 2);
  ctx.fillStyle = deck.paper;
  ctx.fill();
  drawSuit(ctx, deck, suit, 50, 107.5, 27);
}

function drawAce(ctx, deck, suit) {
  ctx.strokeStyle = deck.trim;
  ctx.lineWidth = 2.5;
  star(ctx, 50, 94, 43, 35, 16);
  ctx.stroke();
  drawSuit(ctx, deck, suit, 50, 94, 50);
}

export function paintFace(canvas, card, deckId) {
  const deck = DECKS[deckId];
  const ctx = canvas.getContext('2d');
  const { rank, suit } = nameOf(card);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.beginPath();
  roundedBox(ctx, 0, 0, W, H, 10);
  ctx.fillStyle = deck.paper;
  ctx.fill();
  ctx.fillStyle = deck.suits[suit];
  drawRank(ctx, deck, rank);
  drawSuit(ctx, deck, suit, 78, 23, 33);
  if (rank === 'A') drawAce(ctx, deck, suit);
  else if ('JQK'.includes(rank)) drawCourt(ctx, deck, { rank, suit });
  else drawSuit(ctx, deck, suit, 50, 95, 64);
}

export function paintBack(canvas, deckId) {
  const deck = deckId in others ? deckLook(deckId) : DECKS[deckId];
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  roundedBox(ctx, 0, 0, W, H, 10);
  ctx.fillStyle = deck.paper;
  ctx.fill();
  ctx.beginPath();
  roundedBox(ctx, 5, 5, W - 10, H - 10, 6);
  ctx.clip();
  ctx.translate(5, 5);
  ctx.scale((W - 10) / BACK.w, (H - 10) / BACK.h);
  ctx.translate(-BACK.m, -BACK.m);
  drawBack(ctx, deck);
  ctx.restore();
}

export function fontsReady() {
  return Promise.race([
    document.fonts?.load('800 50px "Bricolage Grotesque"', 'AKQJ1234567890') ?? null,
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]).catch(() => {});
}
