import { teamOf } from './seats.js';
import { RANKS, SUITS } from './cardArt.js';

const CARD = /^(10|[2-9JQKA])([SHCD])$/;
const POWERS = ['swap', 'rescue', 'spy', 'fog', 'hurry', 'foresee', 'blind', 'chain', 'reroll', 'double'];
const inHand = (a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || RANKS.indexOf(b.rank) - RANKS.indexOf(a.rank);
const sorted = (cards) => [...cards].sort(inHand);
const other = (p) => 1 - p;

function withCards(value) {
  if (Array.isArray(value)) return value.map(withCards);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, withCards(v)]));
  const card = typeof value === 'string' && value.match(CARD);
  return card ? { id: value, rank: card[1], suit: card[2] } : value;
}

const change = (list, p, value) => list.map((old, i) => (i === p ? value : old));
const trade = (now, p, lost, got) => change(now.hands, p, sorted([...now.hands[p].filter((c) => !lost.some((l) => l.id === c.id)), ...got]));

const APPLY = {
  ace: (now, e) => ({ hakem: e.hakem }),
  deal: (now, e) => ({
    hakem: e.first,
    turn: now.chaos ? null : e.first,
    phase: now.chaos ? 'pick' : 'trump',
    hands: e.hands,
    stock: 52 - e.hands.flat().length,
    discards: 0,
    drawn: null,
    next: null,
    trump: null,
    trick: [],
    tricks: [0, 0],
    piles: [0, 0],
    abilities: e.hands.map(() => []),
    double: false,
    result: null,
  }),
  picked: (now, e) => ({ abilities: e.abilities.map((ids) => ids.map((id) => ({ id, used: false }))), phase: 'trump', turn: now.hakem }),
  trump: (now, e) => ({ trump: e.suit, phase: now.hands.length === 4 ? 'play' : 'keep' }),
  rest: (now, e) => ({ hands: e.hands, stock: 0 }),
  keep: (now, e) => ({ hands: change(now.hands, e.p, e.kept), discards: now.discards + e.tossed.length, turn: other(e.p) }),
  peek: (now, e) => ({ phase: 'draw', turn: e.p, drawn: e.card, next: e.next ?? null, stock: now.stock - 1 }),
  draw: (now, e) => ({
    hands: change(now.hands, e.p, sorted([...now.hands[e.p], e.take ? now.drawn : e.next])),
    stock: now.stock - 1,
    discards: now.discards + 1,
    drawn: null,
    next: null,
  }),
  arrange: (now) => ({ phase: 'play', turn: now.hakem }),
  play: (now, e) => ({
    hands: change(now.hands, e.p, now.hands[e.p].filter((c) => c.id !== e.card.id)),
    trick: [...now.trick, { p: e.p, card: e.card }],
    turn: (e.p + 1) % now.hands.length,
  }),
  trick: (now, e) => ({
    tricks: e.tricks,
    piles: change(now.piles, teamOf(e.winner), now.piles[teamOf(e.winner)] + 1),
    trick: [],
    turn: e.winner,
    double: now.double === 'next',
  }),
  hand: (now, e) => ({
    scores: change(now.scores, e.winner, now.scores[e.winner] + e.points),
    result: { winner: e.winner, points: e.points, kot: e.kot, tricks: e.tricks },
    phase: e.matchOver ? 'matchOver' : 'handOver',
    turn: null,
  }),
  swap: (now, e) => ({ hands: now.hands.map((hand, p) => trade(now, p, [e.cards[p]], [e.cards[other(p)]])[p]) }),
  rescue: (now, e) => ({ hands: trade(now, e.p, [e.lost], [e.got]) }),
  reroll: (now, e) => ({ hands: trade(now, e.p, e.lost, e.got) }),
  foresee: (now, e) => ({ next: e.next ?? null }),
  double: () => ({ double: 'next' }),
};

function useUp(abilities, { t, p }) {
  return change(abilities, p, abilities[p].map((a) => (a.id === t ? { ...a, used: true } : a)));
}

function after(state, events) {
  return events.reduce((now, e) => {
    const next = { ...now, ...APPLY[e.t]?.(now, e) };
    if (POWERS.includes(e.t)) next.abilities = useUp(next.abilities, e);
    return next;
  }, state);
}

const viewOf = (state) => ({ ...state, hand: state.hands[state.you], counts: state.hands.map((hand) => hand.length) });

function readFirst({ players, target, chaos, match }, you) {
  const { intro, hands } = withCards(match);
  let state = {
    you, target, chaos, phase: 'intro', turn: null, hakem: null, trump: null, drawn: null, next: null, trick: [], tricks: [0, 0], piles: [0, 0], scores: [0, 0],
    hands: Array.from({ length: players }, () => []), abilities: Array.from({ length: players }, () => []), stock: 52, discards: 0, double: false, result: null,
  };
  const start = viewOf(state);
  const steps = hands.flatMap((moves, hand) => moves.map((move, i) => {
    const events = hand === 0 && i === 0 ? [...intro, ...move] : move;
    state = after(state, events);
    return { hand, events, view: viewOf(state) };
  }));
  return { start, steps };
}

const READERS = { 1: readFirst };

export function readReplay(replay, you = 0) {
  const read = READERS[replay.version];
  if (!read) throw new Error('Refresh the page to watch this replay.');
  return read(replay, you);
}
