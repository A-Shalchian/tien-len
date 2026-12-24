export const RESUME_MS = 3000;
export const RESET_VOTE_MS = 20000;
export const NOTICE_MS = 2600;

export const SHUFFLE_MS = 1700;
export const CHOP_MS = 1900;
export const BOMB_MS = 1150;
export const PLACE_MS = 1000;
export const LAST_PLAY_MS = 750;
export const REVEAL_MS = 1100;
export const MOMENT_MS = 1700;
export const CHIPS_MS = 1300;

export const dealStepMs = (cards) => Math.round(Math.max(32, Math.min(58, 1700 / cards)));
export const dealMs = (players) => SHUFFLE_MS + players * 13 * dealStepMs(players * 13) + 900;

export const isBombType = (type) => type === 'four-of-a-kind' || type === 'double-sequence';

export function playMs({ chop, type, place }) {
  let ms = 0;
  if (chop) ms += CHOP_MS;
  else if (isBombType(type)) ms += BOMB_MS;
  if (place) ms += PLACE_MS;
  return ms;
}

export function momentsOf({ data, instantWinType }) {
  if (data.instantWin) return [{ t: 'instant', p: data.instantWin, type: instantWinType }];
  const moments = [];
  if (data.threeSpadeWin) moments.push({ t: 'three', p: data.order[0] });
  for (const p of data.cong) moments.push({ t: 'cong', p });
  if (data.stuckLast) moments.push({ t: 'stuck', p: data.order.at(-1), ...data.stuckLast });
  return moments;
}

export function resultMs(result) {
  return (result.last ? LAST_PLAY_MS + playMs(result.last) : 0) + REVEAL_MS + momentsOf(result).length * MOMENT_MS + CHIPS_MS;
}
