import { other } from './engine.js';

const LEFT_OUT = ['mist', 'clear'];

const FULL = {
  picked: (match, e) => ({ ...e, abilities: match.abilities.map((own) => own.map((a) => a.id)) }),
  peek: (match, e) => ({ t: e.t, p: e.p, card: match.drawn, ...(match.foresee[e.p] > 0 && match.blind[e.p] === 0 && { next: match.stock[0] }) }),
  chain: (match, e) => ({ t: e.t, p: e.p, cards: match.lock[other(e.p)].ids }),
  play: (match, { slot, ...e }) => e,
  spy: (match, { hand, ...e }) => e,
};

const cardId = (key, value) => (value?.rank && value.suit ? value.id : value);

function encode(match, events) {
  const kept = events.filter((e) => !LEFT_OUT.includes(e.t));
  return JSON.stringify(kept.map((e) => (FULL[e.t] ? FULL[e.t](match, e) : e)), cardId);
}

export const newRecord = () => ({ intro: '[]', hands: [] });

export function recordEvents(record, match, events) {
  if (!events.some((e) => e.t === 'deal')) {
    record.hands.at(-1).push(encode(match, events));
    return;
  }
  const start = events.findLastIndex((e) => e.t === 'ace' || e.t === 'mate') + 1;
  if (start > 0) record.intro = encode(match, events.slice(0, start));
  if (events[0].reset) record.hands.pop();
  record.hands.push([encode(match, events.slice(start))]);
}

export const recordText = ({ intro, hands }) => `{"intro":${intro},"hands":[${hands.map((steps) => `[${steps.join()}]`).join()}]}`;
