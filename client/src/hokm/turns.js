const hasMove = (view) => view.turn === view.you;

export function isNewTurn(before, view, events) {
  if (!hasMove(view)) return false;
  if (!before) return events.length > 0;
  return !hasMove(before) || events.some((e) => e.t === 'deal');
}
