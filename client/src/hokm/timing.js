export const TURN_MS = 10000;
export const NEXT_HAND_MS = 12000;

export const SHUFFLE_MS = 2500;
export const ACE_FINALE_MS = 2300;
export const DEAL_STEP_MS = 85;

export function aceStepMs(count) {
  return Math.round(Math.min(300, Math.max(90, 3200 / count)));
}

const DURATIONS = {
  shuffle: () => SHUFFLE_MS,
  ace: (e) => e.cards.length * aceStepMs(e.cards.length) + ACE_FINALE_MS,
  deal: () => 12 * DEAL_STEP_MS + 900,
  keep: () => 650,
  trump: () => 1500,
  peek: () => 420,
  draw: () => 1350,
  arrange: () => 700,
  play: () => 480,
  trick: () => 1150,
  hand: () => 600,
};

export function eventMs(event) {
  return DURATIONS[event.t]?.(event) ?? 0;
}

export function animationMs(events) {
  return events.reduce((sum, event) => sum + eventMs(event), 0);
}
