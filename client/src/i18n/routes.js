export const LANGS = {
  en: { name: 'English', short: 'EN', locale: 'en-US', dir: 'ltr' },
  vi: { name: 'Tiếng Việt', short: 'VI', locale: 'vi-VN', dir: 'ltr' },
  fa: { name: 'فارسی', short: 'فا', locale: 'fa-IR', dir: 'rtl' },
};

export const PREFIXED = Object.keys(LANGS).filter((code) => code !== 'en');

export const PUBLIC_PATHS = ['/', '/tien-len', '/scores', '/tien-len/rules', '/hokm', '/hokm/rules', '/pasur', '/pasur/rules', '/khabis', '/khabis/rules', '/solitaire', '/solitaire/klondike', '/solitaire/klondike/rules', '/solitaire/freecell', '/solitaire/freecell/rules', '/games', '/3d', '/leaderboard', '/tv', '/privacy', '/terms'];

const PREFIX = new RegExp(`^/(${PREFIXED.join('|')})(/.*)?$`);

export function splitPath(pathname) {
  const match = pathname.match(PREFIX);
  return match
    ? { prefixed: true, lang: match[1], path: match[2] || '/' }
    : { prefixed: false, lang: 'en', path: pathname };
}

export function isPublicPath(path) {
  return PUBLIC_PATHS.includes(path);
}

export function langFromUrl(pathname) {
  const { lang, path } = splitPath(pathname);
  return isPublicPath(path) ? lang : null;
}

export function localePath(path, lang) {
  if (lang === 'en' || !isPublicPath(path)) return path;
  return path === '/' ? `/${lang}` : `/${lang}${path}`;
}
