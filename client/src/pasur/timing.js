export const TURN_MS = 20000;
export const IDLE_TURN_MS = 5000;
export const NEXT_HAND_MS = 15000;
export const RESUME_MS = 3000;
export const RESET_VOTE_MS = 20000;

export const SHUFFLE_MS = 1600;
export const LAY_STEP_MS = 130;
export const LAY_MS = 900;
export const AGAIN_MS = 1100;
export const BURY_MS = 1700;
export const DEAL_STEP_MS = 70;
export const DROP_MS = 460;
export const REACH_MS = 400;
export const SHOW_MS = 380;
export const GATHER_MS = 220;
export const CARRY_MS = 420;
export const SUR_MS = 1300;
export const SWEEP_MS = 900;
export const REST_MS = 1300;
export const COUNT_MS = 700;

export const TAKE_MS = REACH_MS + SHOW_MS + GATHER_MS + CARRY_MS;

export const isSur = (event) => event.sur?.count >= 0;
export const isSweep = ({ card, taken }) => card.rank === 'J' && taken.length > 1;

function playMs(event) {
  if (event.taken.length === 0) return DROP_MS;
  if (isSur(event)) return TAKE_MS + SUR_MS;
  return TAKE_MS + (isSweep(event) ? SWEEP_MS : 0);
}

const DURATIONS = {
  shuffle: () => SHUFFLE_MS,
  table: ({ again }) => LAY_MS + (again ? AGAIN_MS : 0),
  bury: () => BURY_MS,
  deal: ({ hands }) => hands.length * 4 * DEAL_STEP_MS + 600,
  play: playMs,
  rest: () => REST_MS,
  hand: () => COUNT_MS,
};

export const eventMs = (event) => DURATIONS[event.t]?.(event) ?? 0;
export const animationMs = (events) => events.reduce((sum, event) => sum + eventMs(event), 0);
