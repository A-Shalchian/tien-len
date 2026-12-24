export const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
export const SUITS = ['S', 'C', 'D', 'H'];

const rankOf = (card) => RANKS.indexOf(card.rank);
const valueOf = (card) => rankOf(card) * 4 + SUITS.indexOf(card.suit);
const byValue = (a, b) => valueOf(a) - valueOf(b);
const LAST_IN_ROW = RANKS.indexOf('A');
const TWOS_NEEDED = { single: 1, pair: 2, triple: 4 };

export const sortByRank = (cards) => [...cards].sort(byValue);

function inRow(cards, each) {
  return cards.every((card, i) => rankOf(card) <= LAST_IN_ROW && rankOf(card) === rankOf(cards[0]) + Math.floor(i / each));
}

export function identify(cards) {
  if (cards.length === 0) return null;
  const sorted = sortByRank(cards);
  const n = sorted.length;
  const high = sorted[n - 1];
  const same = sorted.every((card) => card.rank === high.rank);
  if (same && n <= 4) return { type: ['single', 'pair', 'triple', 'four-of-a-kind'][n - 1], cards: sorted, high };
  if (n >= 3 && inRow(sorted, 1)) return { type: 'sequence', cards: sorted, high };
  if (n >= 6 && n % 2 === 0 && inRow(sorted, 2)) return { type: 'double-sequence', cards: sorted, high };
  return null;
}

function power({ type, cards }) {
  if (type === 'four-of-a-kind') return 2;
  if (type !== 'double-sequence') return 0;
  return cards.length === 6 ? 1 : cards.length / 2 - 1;
}

export function canBeat(play, table) {
  if (!table) return true;
  const mine = power(play);
  const theirs = power(table);
  if (mine && table.high.rank === '2' && TWOS_NEEDED[table.type]) return mine >= TWOS_NEEDED[table.type];
  if (mine && theirs && mine !== theirs) return mine > theirs;
  return play.type === table.type && play.cards.length === table.cards.length && valueOf(play.high) > valueOf(table.high);
}

function shapes(hand) {
  const ranks = RANKS.map((rank) => sortByRank(hand.filter((card) => card.rank === rank)));
  const list = [];
  ranks.forEach((cards, r) => {
    for (let n = 1; n <= cards.length; n++) list.push({ ranks: [r], each: n });
  });
  for (const each of [1, 2]) {
    for (let from = 0; from <= LAST_IN_ROW; from++) {
      for (let to = from; to <= LAST_IN_ROW && ranks[to].length >= each; to++) {
        if (to - from >= 2) list.push({ ranks: Array.from({ length: to - from + 1 }, (_, i) => from + i), each });
      }
    }
  }
  return { ranks, list };
}

export function playable(hand, table, mustPlay3S = false) {
  const { ranks, list } = shapes(hand);
  const usable = new Set();
  for (const shape of list) {
    const best = shape.ranks.flatMap((r) => ranks[r].slice(-shape.each));
    if (!canBeat(identify(best), table)) continue;
    if (mustPlay3S && shape.ranks[0] !== 0) continue;
    const top = shape.ranks.at(-1);
    for (const r of shape.ranks) {
      for (const card of ranks[r]) {
        if (usable.has(card.id)) continue;
        if (r === top) {
          const others = ranks[r].filter((c) => c !== card).slice(-(shape.each - 1) || ranks[r].length);
          const swapped = [...best.filter((c) => rankOf(c) !== r), card, ...others];
          if (!canBeat(identify(swapped), table)) continue;
        }
        usable.add(card.id);
      }
    }
  }
  return usable;
}

export function sortBySets(hand) {
  const left = sortByRank(hand);
  const groups = [];
  const take = (cards) => {
    groups.push(cards);
    for (const card of cards) left.splice(left.indexOf(card), 1);
  };
  const sameRank = (n) => RANKS.map((rank) => left.filter((card) => card.rank === rank)).filter((cards) => cards.length >= n);
  for (const cards of sameRank(4)) take(cards);
  for (const cards of sameRank(3)) take(cards);
  for (let found = true; found;) {
    found = false;
    const singles = RANKS.slice(0, LAST_IN_ROW + 1).map((rank) => left.filter((card) => card.rank === rank));
    let run = [];
    let best = [];
    for (const cards of [...singles, []]) {
      if (cards.length > 0) run.push(cards[0]);
      else {
        if (run.length > best.length) best = run;
        run = [];
      }
    }
    if (best.length >= 3) {
      take(best);
      found = true;
    }
  }
  for (const cards of sameRank(2)) take(cards);
  const loose = [...left];
  return [...loose, ...groups.sort((a, b) => valueOf(a.at(-1)) - valueOf(b.at(-1))).flat()];
}

export const SORTS = {
  rank: sortByRank,
  sets: sortBySets,
  suit: (hand) => [...hand].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || byValue(a, b)),
};
export const SORT_IDS = Object.keys(SORTS);
export const isSort = (id) => SORT_IDS.includes(id);
