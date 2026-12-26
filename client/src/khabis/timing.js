export const TURN_MS = 20000;
export const NEXT_HAND_MS = 20000;
export const RESUME_MS = 3000;
export const RESET_VOTE_MS = 20000;
export const CALL_SAFE_MS = 1500;
export const CATCH_MS = 2000;
export const MISSES_ALLOWED = 2;

export const SHUFFLE_MS = 2300;
export const BURY_MS = 620;
export const SEVEN_MS = 760;
export const BIG_SEVEN_MS = 1500;
export const TAKE_STEP_MS = 130;

export const drawStepMs = (n) => Math.min(230, Math.round(3400 / Math.max(1, n - 1)));
export const dealStepMs = (count) => Math.min(70, Math.round(1900 / count));

const DURATIONS = {
  shuffle: () => SHUFFLE_MS,
  deal: ({ hands }) => {
    const count = hands.reduce((sum, hand) => sum + (hand.length ?? hand), 0);
    return count * dealStepMs(count) + 950;
  },
  open: ({ buried }) => 700 + buried.length * BURY_MS,
  play: () => 520,
  suit: () => 950,
  give: () => 900,
  seven: ({ due }) => (due > 2 ? BIG_SEVEN_MS : SEVEN_MS),
  pay: ({ n }) => 700 + n * TAKE_STEP_MS,
  draw: ({ n }) => 620 + Math.max(0, n - 1) * drawStepMs(n),
  turn: () => 950,
  skip: () => 750,
  again: () => 380,
  refill: () => 1100,
  out: () => 1100,
  call: () => 1100,
  caught: () => 1400,
  hand: () => 1700,
};

export const eventMs = (event) => DURATIONS[event.t]?.(event) ?? 0;
export const animationMs = (events) => events.reduce((sum, event) => sum + eventMs(event), 0);
