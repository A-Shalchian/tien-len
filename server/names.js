export function cleanImage(url) {
  return typeof url === 'string' && url.startsWith('https://lh3.googleusercontent.com/') ? url : null;
}

const HIDDEN = /[\p{Cc}\p{Cs}\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\u{e0000}-\u{e007f}]/gu;
const PILED_MARKS = /(\p{Mn}{4})\p{Mn}+/gu;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

export function stripControls(text) {
  const clean = text.replace(HIDDEN, '').replace(PILED_MARKS, '$1');
  return VISIBLE.test(clean) ? clean : '';
}

export function shortText(text, max) {
  return stripControls(stripControls(String(text ?? '')).trim().slice(0, max));
}

export function cleanName(name) {
  return (typeof name === 'string' && shortText(name, 40)) || 'Player';
}

export function publicName(displayName, googleName) {
  if (typeof displayName === 'string' && displayName.trim()) return cleanName(displayName);
  const parts = cleanName(googleName).split(/\s+/);
  if (parts.length < 2) return parts[0];
  const initial = Array.from(parts[parts.length - 1])[0].toUpperCase();
  return `${parts[0]} ${initial}.`;
}
