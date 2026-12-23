export const HOKM_TARGETS = [3, 5, 7];
export const HOKM_DEFAULTS = { game: 'hokm', target: 7, kot: 2 };
export const MAX_KOT = 9;

export function isHokm(rules) {
  return rules?.game === 'hokm';
}

export function hokmSides(players) {
  const half = players.length / 2;
  return [players.slice(0, half), players.slice(half)];
}

export function hokmPoints(game, rules) {
  return game.kot ? rules.kot : 1;
}

export function hokmDeltas(game, players, rules) {
  return Object.fromEntries(players.map((p) => [p, game.winners.includes(p) ? hokmPoints(game, rules) : 0]));
}

export function hokmTally({ players, rules, games }) {
  const sides = hokmSides(players);
  const tally = { sides, score: [0, 0], matches: [0, 0], hands: [0, 0], kots: [0, 0], after: {} };
  for (const game of games) {
    const played = game.rules || rules;
    const side = sides[0].includes(game.winners[0]) ? 0 : 1;
    tally.score[side] += hokmPoints(game, played);
    tally.hands[side] += 1;
    if (game.kot) tally.kots[side] += 1;
    const wonMatch = tally.score[side] >= played.target;
    tally.after[game.id] = { score: [...tally.score], wonMatch };
    if (wonMatch) {
      tally.matches[side] += 1;
      tally.score = [0, 0];
    }
  }
  return tally;
}
