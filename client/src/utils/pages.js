import { splitPath } from '../i18n/routes.js';

export const PAGES = {
  home: 'Home',
  games: 'All games',
  game3d: '3D game',
  tienlen: 'Tiến Lên',
  hokm: 'Hokm',
  pasur: 'Pasur',
  khabis: '7 Khabis',
  solitaire: 'Solitaire',
  scores: 'Score tracker',
  tv: 'TV',
  rules: 'Rules',
  other: 'Other pages',
};

const GROUPS = [
  [/^\/$/, 'home'],
  [/^\/games$/, 'games'],
  [/^\/3d$/, 'game3d'],
  [/^\/admin(\/|$)/, null],
  [/^\/((tien-len|hokm|pasur|khabis|solitaire|solitaire\/klondike|solitaire\/freecell)\/)?rules$/, 'rules'],
  [/^\/(tien-len|play|room)(\/|$)/, 'tienlen'],
  [/^\/hokm(\/|$)/, 'hokm'],
  [/^\/pasur(\/|$)/, 'pasur'],
  [/^\/khabis(\/|$)/, 'khabis'],
  [/^\/solitaire(\/|$)/, 'solitaire'],
  [/^\/scores(\/|$)/, 'scores'],
  [/^\/tv(\/|$)/, 'tv'],
];

export function pageOf(pathname) {
  const { path } = splitPath(pathname);
  const found = GROUPS.find(([pattern]) => pattern.test(path));
  return found ? found[1] : 'other';
}
