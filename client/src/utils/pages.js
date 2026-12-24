import { splitPath } from '../i18n/routes.js';

export const PAGES = {
  home: 'Home',
  tienlen: 'Tiến Lên',
  hokm: 'Hokm',
  scores: 'Score tracker',
  tv: 'TV',
  rules: 'Rules',
  other: 'Other pages',
};

const GROUPS = [
  [/^\/$/, 'home'],
  [/^\/admin(\/|$)/, null],
  [/^\/(hokm\/)?rules$/, 'rules'],
  [/^\/(play|room)(\/|$)/, 'tienlen'],
  [/^\/hokm(\/|$)/, 'hokm'],
  [/^\/scores(\/|$)/, 'scores'],
  [/^\/tv(\/|$)/, 'tv'],
];

export function pageOf(pathname) {
  const { path } = splitPath(pathname);
  const found = GROUPS.find(([pattern]) => pattern.test(path));
  return found ? found[1] : 'other';
}
