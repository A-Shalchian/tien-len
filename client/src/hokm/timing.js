export const TURN_MS = 20000;
export const NEXT_HAND_MS = 12000;
export const HURRY_MS = 3000;
export const PICK_MS = 15000;
export const RESUME_MS = 3000;
export const SPY_MS = 4000;
export const RESET_VOTE_MS = 20000;

export const SHUFFLE_MS = 2500;
export const WEAK_HAND_MS = 1100;
export const RESHUFFLE_MS = WEAK_HAND_MS + 1200;
export const ACE_FINALE_MS = 2300;
export const MATE_OPENING_MS = 700;
export const MATE_FINALE_MS = 2600;
export const RESEAT_MS = 1100;
export const DEAL_STEP_MS = 85;
export const TEAM_DEAL_STEP_MS = 60;
export const REST_STEP_MS = 38;

export function aceStepMs(count) {
  return Math.round(Math.min(300, Math.max(90, 3200 / count)));
}

export const isReseated = ({ from }) => from.some((seat, p) => seat !== p);

const DURATIONS = {
  shuffle: (e) => (e.weak ? RESHUFFLE_MS : SHUFFLE_MS),
  ace: (e) => e.cards.length * aceStepMs(e.cards.length) + ACE_FINALE_MS,
  mate: (e) => MATE_OPENING_MS + e.cards.length * aceStepMs(e.cards.length) + MATE_FINALE_MS + (isReseated(e) ? RESEAT_MS : 0),
  deal: (e) => (e.hands.length === 4 ? 20 * TEAM_DEAL_STEP_MS : 12 * DEAL_STEP_MS) + 900,
  rest: () => 32 * REST_STEP_MS + 1000,
  keep: () => 650,
  trump: () => 1500,
  peek: () => 420,
  draw: () => 1350,
  arrange: () => 700,
  play: () => 480,
  trick: () => 1150,
  hand: (e) => (e.kot ? 1900 : 600),
  picked: () => 0,
  spy: () => SPY_MS + 1300,
  swap: () => 2100,
  hurry: () => 1100,
  fog: () => 1500,
  mist: () => 700,
  clear: () => 450,
  rescue: () => 1700,
  reroll: () => 1900,
  foresee: () => 1200,
  blind: () => 1300,
  chain: () => 1400,
  double: () => 1200,
};

export function eventMs(event) {
  return DURATIONS[event.t]?.(event) ?? 0;
}

export function animationMs(events) {
  return events.reduce((sum, event) => sum + eventMs(event), 0);
}
