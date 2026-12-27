import { SUITS } from '../hokm/cardArt.js';

const RANK_ORDER = ['3', '4', '5', '6', '9', 'Q', 'K', '10', 'A', '8', '2', '7', 'J'];
const suitOrder = { S: 0, H: 1, C: 2, D: 3 };

export const sortHand = (cards) => [...cards].sort((a, b) => (a.rank === 'J') - (b.rank === 'J')
  || suitOrder[a.suit] - suitOrder[b.suit]
  || RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank)
  || a.id.localeCompare(b.id));

export const inPlay = ({ players, out }) => Array.from({ length: players }, (_, p) => p).filter((p) => !out.includes(p));
export const othersIn = (view) => inPlay(view).filter((p) => p !== view.you);

export const matesOf = (view, card) => view.hand.filter((c) => c.id !== card.id && c.rank === card.rank
  && (view.legal.includes(card.id) || view.legal.includes(c.id)));

export const endsHand = (view, card, playing = 1) => view.hand.length === playing
  && (card.rank !== '8' || view.options.eight === 'win')
  && (view.options.end !== 'last' || inPlay(view).length === 2);

export function litCards(view, myTurn, first = null) {
  if (!myTurn) return [null, false];
  return [first ? [first.id, ...matesOf(view, first).map((c) => c.id)] : view.legal, view.canDraw];
}

export function whyNot(view, card) {
  if (view.legal.includes(card.id)) return null;
  if (view.due > 0) return 'Play a 7 or take the cards';
  return view.drawn ? 'Play the card you just drew' : 'Match the suit or the number';
}

export const suitCounts = (hand, without) => Object.fromEntries(SUITS.map((suit) => [suit, hand.filter((c) => c.suit === suit && c.id !== without && c.rank !== 'J').length]));

const added = (counts, p, n) => counts.map((count, q) => (q === p ? count + n : count));

const ASIDES = ['call', 'caught', 'safe'];
export const isAside = (events) => events.length > 0 && events.every((e) => ASIDES.includes(e.t));

const CHANGES = {
  shuffle: (v) => ({ phase: 'intro', turn: null, due: 0, dir: 1, suit: null, again: false, silent: [], out: [], result: null, legal: [], canDraw: false, counts: v.counts.map(() => 0) }),
  deal: (v, { hands }) => ({ counts: hands.map((hand) => hand.length ?? hand) }),
  open: (v, { card }) => ({ suit: card.suit, pile: [card] }),
  play: (v, { p, card, left }) => ({ counts: v.counts.map((count, q) => (q === p ? left : count)), pile: [...v.pile.slice(-5), card], suit: card.rank === 'J' ? null : card.suit, again: false, drew: false }),
  suit: (v, { suit }) => ({ suit }),
  give: (v, { p, to, from, n }) => ({ counts: added(from === 'hand' ? added(v.counts, p, -n) : v.counts, to, n) }),
  seven: (v, { due, to }) => ({ due, turn: to }),
  pay: (v, { p, n }) => ({ due: 0, counts: added(v.counts, p, n) }),
  draw: (v, { p, n }) => ({ counts: added(v.counts, p, n) }),
  turn: (v, { dir }) => ({ dir }),
  out: (v, { p }) => ({ out: v.out.includes(p) ? v.out : [...v.out, p] }),
  call: (v, { p }) => ({ silent: v.silent.filter((q) => q !== p) }),
  safe: (v, { p }) => ({ silent: v.silent.filter((q) => q !== p) }),
  caught: (v, { p, n }) => ({ silent: v.silent.filter((q) => q !== p), counts: added(v.counts, p, n) }),
  hand: () => ({ phase: 'ending', turn: null, due: 0, silent: [] }),
};

export const applyEvent = (view, event) => (CHANGES[event.t] ? { ...view, ...CHANGES[event.t](view, event) } : view);
export const applyAll = (view, events) => events.reduce(applyEvent, view);
