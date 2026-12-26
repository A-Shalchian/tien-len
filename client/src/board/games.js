export const TOP_GAMES = [
  { id: 'hokm', name: 'Hokm 1 vs 1', theme: '' },
  { id: 'hokm4', name: 'Hokm 2 vs 2', theme: '' },
  { id: 'tienlen', name: 'Tiến Lên', theme: 'tl-lobby' },
  { id: 'pasur', name: 'Pasur', theme: 'ps-lobby' },
  { id: 'khabis', name: '7 Khabis', theme: 'kb-lobby' },
];

export const winsText = (t, n) => (n === 1 ? t('1 win') : t('{n} wins', { n }));

export function rateText(wins, losses, locale) {
  const games = wins + losses;
  return (games ? wins / games : 0).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 0 });
}
