import { play } from './rules.js';
import { exactKey } from './moves.js';
import { createSearch, keyOf, suggest } from './solver.js';

const LIMIT = 12000;
const SLICE_MS = 9;

export function createHints() {
  const known = new Map();
  let turn = 0;

  return {
    stop() {
      turn += 1;
    },

    async find(state, before) {
      turn += 1;
      const mine = turn;
      const ready = known.get(exactKey(state));
      if (ready) return { move: ready };
      const search = createSearch(state, { limit: LIMIT });
      let result = null;
      while (!result) {
        const until = performance.now() + SLICE_MS;
        while (!result && performance.now() < until) result = search.run(8);
        if (!result) await new Promise((done) => setTimeout(done, 0));
        if (mine !== turn) return null;
      }
      if (result.status === 'lost') return { lost: true };
      if (result.status === 'unknown') return { move: suggest(state, new Set(before.map(keyOf))) };
      let at = state;
      for (const move of result.moves) {
        known.set(exactKey(at), move);
        at = play(at, move).state;
      }
      return { move: result.moves[0] };
    },
  };
}
