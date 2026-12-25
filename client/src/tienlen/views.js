import { CHAT_KEPT } from '../hokm/chat.js';
import { momentsOf } from './timing.js';

const seatsFrom = (before, { players, nicknames, bots = {}, away = [], idle = [] }) => Object.fromEntries(players.map((id) => {
  const old = before?.[id];
  return [id, { id, name: nicknames?.[id] ?? old?.name ?? 'Player', isBot: bots[id] ?? old?.isBot ?? false, away: away.includes(id), idle: idle.includes(id) }];
}));

const lookOf = ({ roomCode, ranked, deck, cloth, turnMs }) => ({ code: roomCode, ranked, deck, cloth, turnMs });

function dealt(data) {
  return {
    phase: 'play',
    ...lookOf(data),
    you: data.you,
    players: data.players,
    seats: seatsFrom(null, data),
    stake: data.stake,
    hand: data.hand,
    counts: Object.fromEntries(data.players.map((id) => [id, data.hand.length])),
    table: null,
    turn: data.firstPlayer,
    finished: [],
    passed: [],
    balances: data.balances,
    mustPlay3S: Boolean(data.mustPlay3S),
    result: null,
  };
}

function moved(view, data) {
  const played = data.lastPlay;
  let table = null;
  if (data.table?.length > 0) table = { cards: data.table, by: played?.playedBy ?? view.table?.by ?? null };
  return {
    ...view,
    ...lookOf(data),
    phase: 'play',
    seats: seatsFrom(view.seats, { ...data, players: view.players }),
    hand: data.hand,
    counts: { ...view.counts, ...data.opponents, [view.you]: data.hand.length },
    table,
    turn: data.turn,
    finished: data.finished ?? [],
    passed: data.passedPlayers ?? [],
    balances: data.balances,
    mustPlay3S: Boolean(data.mustPlay3S),
    result: null,
  };
}

function ended(view, data) {
  const table = data.last ? { cards: data.last.cards, by: data.last.playedBy } : view.table;
  return {
    ...view,
    phase: 'over',
    seats: Object.fromEntries(view.players.map((id) => [id, { ...view.seats[id], name: data.nicknames?.[id] ?? view.seats[id].name }])),
    hand: data.hands[view.you] ?? [],
    counts: Object.fromEntries(view.players.map((id) => [id, data.hands[id]?.length ?? 0])),
    table,
    turn: null,
    passed: [],
    finished: data.data.instantWin ? [data.data.instantWin] : data.data.order,
    balances: data.balances,
    mustPlay3S: false,
    result: data,
  };
}

export const playEvent = ({ cards, type, playedBy, chop, place }) => ({ t: 'play', p: playedBy, cards, type, chop, place });

export function endEvents(data) {
  const events = data.last ? [playEvent(data.last)] : [];
  for (const moment of momentsOf(data)) {
    if (moment.t === 'instant') events.push({ ...moment, hand: data.hands[moment.p] ?? [] });
  }
  events.push({ t: 'reveal', hands: data.hands });
  events.push(...momentsOf(data).filter((moment) => moment.t !== 'instant'));
  if (Object.values(data.chips).some(Boolean)) events.push({ t: 'chips', chips: data.chips });
  return events;
}

export function readMessage(view, event, data) {
  if (event === 'game-start') {
    const next = dealt(data);
    return { view: next, events: [{ t: 'deal', hand: data.hand, reset: Boolean(data.reset) }], timer: data };
  }
  if (event === 'rejoined') {
    const state = moved(dealt(data.start), data.state);
    const next = data.handOver ? ended(state, data.handOver) : state;
    return { view: next, events: [], timer: data.state, nextHandMs: data.nextHandMs, ready: Boolean(data.ready) };
  }
  if (!view) return null;
  if (event === 'game-state') {
    if (view.phase === 'over') return null;
    const events = [];
    if (data.lastPlay) events.push(playEvent(data.lastPlay));
    if (data.passedBy) events.push({ t: 'pass', p: data.passedBy });
    if (data.newRound || (view.table && !data.table?.length)) events.push({ t: 'clear' });
    return { view: moved(view, data), events, timer: data };
  }
  if (event === 'hand-over') return { view: ended(view, data), events: endEvents(data), nextHandMs: data.nextHandMs };
  return null;
}

export function alertsMe(before, after, events) {
  if (after.phase !== 'play' || after.turn !== after.you || after.seats[after.you].idle) return false;
  return !before || before.turn !== after.you || before.phase !== 'play' || events.some((e) => e.t === 'deal');
}

export function placesOf(view) {
  const n = view.players.length;
  const me = view.players.indexOf(view.you);
  const spots = { 1: ['me'], 2: ['me', 'them'], 3: ['me', 'right', 'left'], 4: ['me', 'right', 'them', 'left'] }[n] ?? [];
  return Object.fromEntries(view.players.map((id, i) => [id, spots[(i - me + n) % n]]));
}

export function mergeChat(list, incoming) {
  const byId = new Map([...list, ...incoming].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-CHAT_KEPT);
}
