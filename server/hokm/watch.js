const PUBLIC_FIELDS = {
  shuffle: ['weak', 'reset'],
  ace: ['first', 'cards', 'hakem'],
  mate: ['hakem', 'mate', 'cards', 'from'],
  deal: ['first'],
  picked: [],
  trump: ['p', 'suit'],
  rest: ['first'],
  keep: ['p'],
  arrange: [],
  peek: ['p'],
  draw: ['p', 'take'],
  play: ['p', 'card'],
  trick: ['winner', 'cut', 'tricks', 'worth'],
  hand: ['winner', 'hakem', 'points', 'kot', 'tricks', 'matchOver'],
};
const CLOSED_HANDS = ['deal', 'rest'];
const NOT_SHOWN = ['mist', 'clear'];

const only = (value, keys) => Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]));

function openEvent(event, match) {
  const shown = { t: event.t, ...only(event, PUBLIC_FIELDS[event.t] ?? ['p']) };
  if (CLOSED_HANDS.includes(event.t)) shown.hands = match.hands.map(() => null);
  if (event.t === 'hand') shown.hands = match.hands;
  return shown;
}

export const eventsForWatchers = (match, events) => events.filter((e) => !NOT_SHOWN.includes(e.t)).map((e) => openEvent(e, match));

export function viewForWatchers(match) {
  const over = Boolean(match.result);
  return {
    you: 0,
    ...only(match, ['target', 'scores', 'phase', 'turn', 'trump', 'trick', 'tricks', 'piles', 'chaos', 'double', 'result']),
    hakem: over ? match.result.hakem : match.hakem,
    counts: match.hands.map((hand) => hand.length),
    stock: match.stock.length,
    discards: match.discards.length,
    abilities: match.abilities.map((own) => own.filter((a) => over || a.used).map(({ id, used }) => ({ id, used: Boolean(used) }))),
    ...(over && { hands: match.hands }),
  };
}
