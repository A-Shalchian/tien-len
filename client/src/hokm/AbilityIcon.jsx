export const ABILITY_NAMES = { spy: 'Peek', swap: 'Pickpocket', hurry: 'Hurry up', fog: 'Fog' };
export const ABILITY_NOTES = {
  spy: 'See one random card of theirs for 3 seconds.',
  swap: 'Swap one random card with them.',
  hurry: 'Their next move gets 3 seconds.',
  fog: 'Their hand turns face down until they play a card.',
};

const PATHS = {
  spy: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  swap: <path d="M4 8h14m-4-4 4 4-4 4M20 16H6m4-4-4 4 4 4" />,
  hurry: <><circle cx="12" cy="14" r="8" /><path d="M12 14V9.5M9.5 2.5h5M12 2.5V6" /></>,
  fog: <path d="M7 14a4 4 0 1 1 .8-7.9A5 5 0 0 1 17.4 8 3 3 0 0 1 17 14ZM4 18h11m3 0h2M7 21.5h10" />,
};

export default function AbilityIcon({ id }) {
  return <svg className="hk-power-icon" viewBox="0 0 24 24" aria-hidden="true">{PATHS[id]}</svg>;
}
