import { randomInt } from 'crypto';
import { createDeck, shuffle } from '../hokm/engine.js';
import {
  CLUB_POINTS, HAND_CARDS, SUR_POINTS, SUR_STOPS_AT, TABLE_CARDS, TARGETS, capturesOf, pointsOf, roundsIn, sameCards, sideOf, sidesIn,
} from '../../client/src/pasur/rules.js';

export { createDeck, shuffle, TARGETS };

const list = (length, make) => Array.from({ length }, make);
const countRank = (cards, rank) => cards.filter((c) => c.rank === rank).length;

export function createMatch(target = 62, players = 2, surLimit = true) {
  return {
    players,
    target,
    surLimit,
    scores: list(sidesIn(players), () => 0),
    dealer: null,
    phase: 'idle',
    turn: null,
    round: 0,
    hands: list(players, () => []),
    table: [],
    stock: [],
    piles: list(sidesIn(players), () => []),
    surs: null,
    lastTaker: null,
    result: null,
  };
}

export function restoreMatch(saved) {
  return { ...createMatch(saved.target, saved.players, saved.surLimit), ...saved };
}

const needsNewDeal = (cards) => countRank(cards, 'J') > 1 || countRank(cards, 'Q') > 2 || countRank(cards, 'K') > 2;

function layTable(match, deck) {
  let cards = deck;
  const events = [];
  while (needsNewDeal(cards.slice(0, TABLE_CARDS))) {
    events.push({ t: 'table', cards: cards.slice(0, TABLE_CARDS), again: true });
    cards = shuffle(cards);
  }
  match.table = cards.slice(0, TABLE_CARDS);
  match.stock = cards.slice(TABLE_CARDS);
  events.push({ t: 'table', cards: [...match.table] });
  for (let at = match.table.findIndex((c) => c.rank === 'J'); at >= 0; at = match.table.findIndex((c) => c.rank === 'J')) {
    const jack = match.table[at];
    const card = match.stock.shift();
    match.table[at] = card;
    match.stock.splice(randomInt(match.stock.length + 1), 0, jack);
    events.push({ t: 'bury', at, jack, card });
  }
  return events;
}

export const isLastRound = (match) => match.round === roundsIn(match.players);

function dealRound(match) {
  match.round += 1;
  match.hands = list(match.players, () => []);
  for (let i = 0; i < match.players * HAND_CARDS; i++) match.hands[(match.dealer + 1 + i) % match.players].push(match.stock.shift());
  match.turn = (match.dealer + 1) % match.players;
  return { t: 'deal', first: match.turn, round: match.round, last: isLastRound(match), hands: match.hands.map((h) => [...h]) };
}

export function startMatch(match, deck, dealer = randomInt(match.players)) {
  match.scores = match.scores.map(() => 0);
  match.dealer = (dealer + match.players - 1) % match.players;
  return startHand(match, deck);
}

export function startHand(match, deck = shuffle(createDeck()), sameDealer = false) {
  if (!sameDealer) match.dealer = (match.dealer + 1) % match.players;
  Object.assign(match, {
    phase: 'play', round: 0, piles: match.piles.map(() => []), surs: null, lastTaker: null, result: null,
  });
  return [{ t: 'shuffle' }, ...layTable(match, deck), dealRound(match)];
}

function scoreSur(match, side) {
  if (isLastRound(match)) return { missed: 'last' };
  if (match.surLimit && match.scores[side] >= SUR_STOPS_AT) return { missed: 'limit' };
  const { surs } = match;
  if (!surs || surs.side === side) {
    match.surs = { side, count: (surs?.count ?? 0) + 1 };
    return { side, count: match.surs.count };
  }
  const count = surs.count - 1;
  match.surs = count > 0 ? { side: surs.side, count } : null;
  return { side, cancels: surs.side, count };
}

function clubsWinner(counts) {
  const most = Math.max(...counts);
  const leaders = counts.flatMap((n, side) => (n === most ? [side] : []));
  if (leaders.length === 1) return leaders[0];
  return counts.length === 3 && leaders.length === 2 ? [0, 1, 2].find((side) => !leaders.includes(side)) : null;
}

export function countPiles(piles, surs) {
  const clubs = piles.map((pile) => pile.filter((c) => c.suit === 'C').length);
  const winner = clubsWinner(clubs);
  return piles.map((pile, side) => {
    const has = (id) => pile.some((c) => c.id === id);
    const row = {
      clubs: clubs[side],
      clubPoints: side === winner ? CLUB_POINTS : 0,
      surs: surs?.side === side ? surs.count : 0,
      ten: has('10D') ? 3 : 0,
      two: has('2C') ? 2 : 0,
      aces: countRank(pile, 'A'),
      jacks: countRank(pile, 'J'),
    };
    return { ...row, total: row.clubPoints + row.surs * SUR_POINTS + row.ten + row.two + row.aces + row.jacks };
  });
}

function finishHand(match) {
  const rows = countPiles(match.piles, match.surs);
  match.scores = match.scores.map((score, side) => score + rows[side].total);
  const best = Math.max(...match.scores);
  const leaders = match.scores.filter((score) => score === best).length;
  const matchOver = best >= match.target && leaders === 1;
  match.phase = matchOver ? 'matchOver' : 'handOver';
  match.turn = null;
  match.result = {
    rows, winner: matchOver ? match.scores.indexOf(best) : null, tied: best >= match.target && leaders > 1,
  };
  return { t: 'hand', ...match.result, scores: [...match.scores], matchOver };
}

function play(match, p, id, wanted) {
  const card = match.hands[p].find((c) => c.id === id);
  if (!card) return { error: 'That card is not in your hand' };
  const captures = capturesOf(card, match.table);
  const taken = captures.length > 1 ? captures.find((cards) => sameCards(cards, wanted)) : captures[0];
  if (captures.length > 1 && !taken) return { error: 'Choose which cards to take' };

  const event = { t: 'play', p, card, taken: taken ?? [] };
  match.hands[p] = match.hands[p].filter((c) => c !== card);
  if (taken) {
    const side = sideOf(p, match.players);
    match.table = match.table.filter((c) => !taken.includes(c));
    match.piles[side].push(card, ...taken);
    match.lastTaker = p;
    event.cleared = match.table.length === 0;
    if (event.cleared && card.rank !== 'J') event.sur = scoreSur(match, side);
  } else match.table.push(card);

  const events = [event];
  if (match.hands.some((hand) => hand.length > 0)) {
    match.turn = (p + 1) % match.players;
    return { events };
  }
  if (match.stock.length > 0) {
    events.push(dealRound(match));
    return { events };
  }
  if (match.table.length > 0 && match.lastTaker !== null) {
    events.push({ t: 'rest', p: match.lastTaker, cards: match.table });
    match.piles[sideOf(match.lastTaker, match.players)].push(...match.table);
    match.table = [];
  }
  events.push(finishHand(match));
  return { events };
}

export function act(match, p, action) {
  if (match.phase !== 'play' || match.turn !== p) return { error: 'Not your turn' };
  if (action.type !== 'play' || typeof action.id !== 'string') return { error: 'Too late for that' };
  return play(match, p, action.id, action.take);
}

export function randomAction(match) {
  const hand = match.hands[match.turn];
  const card = hand[randomInt(hand.length)];
  const worth = (cards) => cards.reduce((sum, c) => sum + pointsOf(c) + (c.suit === 'C' ? 1 : 0), 0);
  const [take] = capturesOf(card, match.table).sort((a, b) => worth(b) - worth(a));
  return { type: 'play', id: card.id, take: take?.map((c) => c.id) };
}

export function eventFor(event, viewer) {
  if (event.t !== 'deal') return event;
  return { ...event, hands: event.hands.map((hand, p) => (p === viewer ? hand : null)) };
}

function openView(match) {
  return {
    players: match.players,
    target: match.target,
    surLimit: match.surLimit,
    scores: match.scores,
    dealer: match.dealer,
    phase: match.phase,
    turn: match.turn,
    round: match.round,
    rounds: roundsIn(match.players),
    counts: match.hands.map((h) => h.length),
    table: match.table,
    stock: match.stock.length,
    piles: match.piles.map((pile) => pile.length),
    surs: match.surs,
    result: match.result,
  };
}

export const viewFor = (match, viewer) => ({ you: viewer, ...openView(match), hand: match.hands[viewer] });
export const viewForWatchers = (match) => ({ you: 0, ...openView(match) });
export const eventsForWatchers = (events) => events.map((e) => eventFor(e, null));
