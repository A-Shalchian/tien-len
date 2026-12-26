import { HOME, suitOf } from './rules.js';
import { COLUMNS, DECK, PILES, WASTE, canMove, cardsAt, isColumn, isPile } from './klondike.js';

const IDS = Array.from({ length: 52 }, (_, id) => id);
const HOME_AT = 3;
const FAN = 0.3;

export function createKlondikeLayout(faces) {
  const deckSpot = (at) => ({ x: at.columnX(0), y: at.pad });
  const homeSpot = (at, suit) => ({ x: at.columnX(HOME_AT + suit), y: at.pad });
  const fanned = (state) => (state.draw === 3 ? Math.min(3, state.waste.length) : 1);

  function wasteSpot(at, state, i) {
    const back = Math.max(0, i - (state.waste.length - fanned(state)));
    return { x: at.columnX(1) + back * at.size.w * FAN, y: at.pad };
  }

  function steps(at, { down, up }) {
    const { w, h, H, top } = at.size;
    const space = H - top - h - at.pad;
    const count = Math.max(1, down.length + up.length - 1);
    const small = Math.max(5, w * 0.19);
    if (up.length < 2) return { small: Math.min(small, space / count), big: 0 };
    const big = Math.min(at.wanted, (space - down.length * small) / (up.length - 1));
    return big > small ? { small, big } : { small: Math.min(small, space / count), big: space / count };
  }

  function columnSpot(at, column, place, i) {
    const { small, big } = steps(at, column);
    const { length } = column.down;
    return { x: at.columnX(Number(place)), y: at.size.top + Math.min(i, length) * small + Math.max(0, i - length) * big };
  }

  function lastSpot(at, state, place, up = 0) {
    const column = state.cols[place];
    return columnSpot(at, column, place, Math.max(0, column.down.length + column.up.length - 1 - up));
  }

  return {
    ids: IDS,
    across: 7,
    cardFor: (card) => faces.indexOf(card),
    faceOf: (id) => faces[id],
    cardsAt: (state, from, n) => (from === DECK ? state.stock.slice(-1) : cardsAt(state, from, n)),
    canMove: (state, move) => canMove(faces, state, move),

    slots: (at) => [deckSpot(at), ...[...PILES].map((_, suit) => homeSpot(at, suit)), ...[...COLUMNS].map((place) => ({ x: at.columnX(Number(place)), y: at.size.top }))],

    targets(state, at) {
      const found = {};
      [...COLUMNS].forEach((place) => {
        const column = state.cols[place];
        [...column.down, ...column.up].forEach((id, i) => {
          found[id] = { place, base: 10 + i, down: i < column.down.length, ...columnSpot(at, column, place, i) };
        });
      });
      state.stock.forEach((id, i) => { found[id] = { place: DECK, base: 1 + i, down: true, ...deckSpot(at) }; });
      state.waste.forEach((id, i) => { found[id] = { place: WASTE, base: 1 + i, ...wasteSpot(at, state, i) }; });
      state.home.forEach((pile, suit) => pile.forEach((id, i) => { found[id] = { place: HOME, base: 1 + i, ...homeSpot(at, suit) }; }));
      return found;
    },

    hit(state, at, i, y, x) {
      if (at.onTop(y)) {
        if (i === 0) return { from: DECK, n: 1, tap: true };
        if (i < HOME_AT) {
          const { length } = state.waste;
          return length && x < wasteSpot(at, state, length - 1).x + at.size.w * 1.2 ? { from: WASTE, n: 1, loose: true } : null;
        }
        const suit = i - HOME_AT;
        return state.home[suit]?.length ? { from: PILES[suit], n: 1, loose: true } : null;
      }
      const place = COLUMNS[i];
      const { down, up } = state.cols[i];
      const count = down.length + up.length;
      if (!count || y > lastSpot(at, state, place).y + at.size.h * 1.3) return null;
      let on = count - 1;
      while (on > 0 && y < columnSpot(at, state.cols[i], place, on).y) on -= 1;
      const n = count - on;
      return n > up.length ? { from: place, n: up.length, covered: true } : { from: place, n, loose: true };
    },

    places: (top) => (top ? [...PILES].map((_, suit) => [HOME, HOME_AT + suit]) : [...COLUMNS].map((place, i) => [place, i])),

    instead: () => null,

    resting(state, at, place, id) {
      if (place === HOME) return homeSpot(at, suitOf(faces[id]));
      if (place === WASTE) return state.stock.length ? wasteSpot(at, state, Math.max(0, state.waste.length - 1)) : deckSpot(at);
      return lastSpot(at, state, place);
    },

    cursor(state, at, { place, up = 0 }) {
      if (place === DECK) return deckSpot(at);
      if (place === WASTE) return wasteSpot(at, state, Math.max(0, state.waste.length - 1));
      if (isPile(place)) return homeSpot(at, PILES.indexOf(place));
      return isColumn(place) ? lastSpot(at, state, place, up) : deckSpot(at);
    },

    dealOrder: () => IDS.slice(0, 28),
  };
}

