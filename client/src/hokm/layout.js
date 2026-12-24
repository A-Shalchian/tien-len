export const LAYOUT = { sign: 'right', cards: 'suit', tools: 'right', powers: 'left' };

export const PLACES = {
  sign: ['left', 'middle', 'right'],
  cards: ['left', 'suit', 'right'],
  tools: ['left', 'right'],
  powers: ['left', 'right'],
};

export function readLayout(text) {
  let saved = null;
  try {
    saved = JSON.parse(text);
  } catch {
    return LAYOUT;
  }
  return Object.fromEntries(Object.entries(PLACES).map(([part, places]) => [part, places.includes(saved?.[part]) ? saved[part] : LAYOUT[part]]));
}

export const isUsual = (layout) => Object.keys(LAYOUT).every((part) => layout[part] === LAYOUT[part]);

const own = (card) => card;

export function orderHand(hand, trump, place, faceOf = own) {
  if (place === 'suit' || !trump || hand.some((card) => !faceOf(card)?.rank)) return hand;
  const hokm = hand.filter((card) => faceOf(card).suit === trump);
  const rest = hand.filter((card) => faceOf(card).suit !== trump);
  return place === 'left' ? [...hokm, ...rest] : [...rest, ...hokm];
}
