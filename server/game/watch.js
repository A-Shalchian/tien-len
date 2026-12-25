import { endEvents, playEvent } from '../../client/src/tienlen/views.js';

const only = (value, keys) => Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]));
const OPEN_RESULT = ['data', 'instantWinType', 'points', 'chips', 'hands', 'nicknames'];
const HAND = 13;

export function viewForWatchers({ game, lastResult, stake, ranked }, balances = game.balances) {
  const over = game.handOver && lastResult ? lastResult : null;
  const players = [...(over?.players ?? game.players)];
  const hands = over ? over.hands : game.hands;
  return {
    you: null,
    phase: over ? 'over' : 'play',
    players,
    stake,
    ranked,
    hand: [],
    counts: Object.fromEntries(players.map((id) => [id, hands[id].length])),
    table: game.table && { cards: game.table.combo.cards, by: game.table.playedBy },
    turn: game.turn,
    finished: over?.data.instantWin ? [over.data.instantWin] : [...(over?.data.order ?? game.finished)],
    passed: over ? [] : [...game.passed],
    balances: { ...(over?.balances ?? balances) },
    result: over && only(over, OPEN_RESULT),
  };
}

export const dealEvents = (reset) => [{ t: 'deal', hand: Array(HAND).fill(null), reset }];

export function turnEvents({ last, passedBy, newRound }) {
  const events = [];
  if (last) events.push(playEvent(last));
  if (passedBy) events.push({ t: 'pass', p: passedBy });
  if (newRound) events.push({ t: 'clear' });
  return events;
}

export const overEvents = (last, result) => endEvents({ ...only(result, OPEN_RESULT), last });
