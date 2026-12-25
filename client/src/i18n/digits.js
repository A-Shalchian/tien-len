const LEFT_TO_RIGHT = '\u2066';
const AS_WRITTEN = '\u2068';
const END = '\u2069';
const KEEP_LATIN = new Set(['code', 'rank']);
const NUMBERS_ONLY = /^[\s\d+\-−±×.,:/%]*\d[\s\d+\-−±×.,:/%]*$/;

const ltr = (text) => `${LEFT_TO_RIGHT}${text}${END}`;

export function persianDigits(value) {
  return String(value).replace(/\d/g, (digit) => String.fromCharCode(0x06f0 + Number(digit)));
}

export function persianNumber(value) {
  const text = persianDigits(value);
  return /[^۰-۹]/.test(text) ? ltr(text) : text;
}

export function persianValue(key, value) {
  if (KEEP_LATIN.has(key)) return ltr(value);
  if (NUMBERS_ONLY.test(value)) return persianNumber(value);
  return /[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/.test(value) ? `${AS_WRITTEN}${value}${END}` : String(value);
}

export function keepCardsReadable(line) {
  return line
    .replace(/\[\[(.+?)\]\]/g, (match, text) => ltr(text))
    .replace(/(?:10|[2-9AKQJ])[♠♣♦♥]/g, ltr)
    .replace(/[+\-±]\{\w+\}/g, ltr);
}
