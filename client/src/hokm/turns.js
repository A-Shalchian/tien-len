export const hasMove = (view) => view.turn === view.you || (view.phase === 'pick' && view.offers.length > 0);

export function isNewTurn(before, view, events) {
  if (!hasMove(view)) return false;
  if (!before) return events.length > 0;
  return !hasMove(before) || events.some((e) => e.t === 'deal' || e.t === 'picked');
}
