export const ABILITY_NAMES = {
  swap: 'Pickpocket',
  rescue: 'Take back',
  spy: 'Peek',
  fog: 'Fog',
  hurry: 'Hurry up',
  foresee: 'Foresight',
  blind: 'Blindfold',
  chain: 'Chain',
  reroll: 'Reroll',
  double: 'Double up',
};

export const ABILITY_NOTES = {
  swap: 'Swap one random card with them.',
  rescue: 'Trade a card for one of the last 3 you threw.',
  spy: 'See their whole hand for 4 seconds.',
  fog: 'Hides and shuffles their hand for 2 cards.',
  hurry: 'Their next 3 moves get 3 seconds each.',
  foresee: 'See both cards on your next 5 draws.',
  blind: 'Their next 2 draws are face down.',
  chain: 'Locks their 2 best cards for 4 turns.',
  reroll: 'Trade 2 of your cards for 2 random thrown ones.',
  double: 'The trick after this one counts as 2.',
};

const PATHS = {
  swap: <path d="M4 8h14m-4-4 4 4-4 4M20 16H6m4-4-4 4 4 4" />,
  rescue: <><path d="M4 5v5h5" /><path d="M4.6 10a8 8 0 1 1-.4 4" /><path d="M12 8.5v7m-2.8-2.8 2.8 2.8 2.8-2.8" /></>,
  spy: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  fog: <path d="M7 14a4 4 0 1 1 .8-7.9A5 5 0 0 1 17.4 8 3 3 0 0 1 17 14ZM4 18h11m3 0h2M7 21.5h10" />,
  hurry: <><circle cx="12" cy="14" r="8" /><path d="M12 14V9.5M9.5 2.5h5M12 2.5V6" /></>,
  foresee: <><circle cx="12" cy="10" r="7" /><path d="M6 20.5h12M8 17l-1 3.5M16 17l1 3.5M9 9a3.4 3.4 0 0 1 3-2.6" /></>,
  blind: <><path d="M2.5 9.5c6-2 13-2 19 0v5c-6 2-13 2-19 0Z" /><path d="m20.5 14 1.5 5M18 14.7l.5 4.8" /></>,
  chain: <path d="M9.5 14.5 14.5 9.5M8 11l-3 3a3.6 3.6 0 0 0 5 5l3-3M16 13l3-3a3.6 3.6 0 0 0-5-5l-3 3" />,
  reroll: <><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M8.2 8.2v.1m7.6-.1v.1M12 12v.1m-3.8 3.7v.1m7.6-.1v.1" /></>,
  double: <path d="m3 8 7 8m0-8-7 8m10.5-6a3.4 3.4 0 1 1 6.2 2L13.5 18H21" />,
};

export default function AbilityIcon({ id }) {
  return <svg className={`hk-power-icon hk-icon-${id}`} viewBox="0 0 24 24" aria-hidden="true">{PATHS[id]}</svg>;
}
