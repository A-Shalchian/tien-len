import { persianDigits, persianNumber, persianValue } from './digits.js';

const LOADERS = {
  vi: () => import('./vi.js'),
  fa: () => import('./fa.js'),
};
const books = {};

export async function loadBook(lang) {
  if (LOADERS[lang] && !books[lang]) books[lang] = await LOADERS[lang]();
}

export function showNumber(lang, value) {
  return lang === 'fa' ? persianNumber(value) : String(value);
}

function fill(lang, text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, key) => {
    if (!(key in vars)) return match;
    return lang === 'fa' ? persianValue(key, vars[key]) : String(vars[key]);
  });
}

function fromPattern(lang, text, [pattern, line]) {
  const [, ...found] = text.match(pattern);
  return line.replace(/\$(\d)/g, (match, n) => (lang === 'fa' && /^-?\d+$/.test(found[n - 1]) ? persianDigits(found[n - 1]) : found[n - 1]));
}

export function translate(lang, text, vars) {
  if (typeof text !== 'string') return text;
  const book = books[lang];
  if (!book) return fill(lang, text, vars);
  const line = book.default[text];
  if (line !== undefined) return fill(lang, line, vars);
  const known = book.patterns.find(([pattern]) => pattern.test(text));
  return known ? fromPattern(lang, text, known) : fill(lang, text, vars);
}
