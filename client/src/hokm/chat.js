export const MAX_CHAT_CHARS = 1500;
export const CHAT_KEPT = 100;

const PICTURE = String.raw`\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:[\u{E0020}-\u{E007E}]+\u{E007F})?`;
const EMOJI = String.raw`(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|${PICTURE}(?:\u200D${PICTURE})*)`;
const BIG = new RegExp(String.raw`^${EMOJI}(?:\s*${EMOJI})?$`, 'u');

export const isBigEmoji = (text) => BIG.test(text.trim());

const LOOKS_EMPTY = /^[\s\p{Cc}\p{Cf}\p{M}\u115f\u1160\u2800\u3164\uffa0]*$/u;

export function cleanChat(text) {
  if (typeof text !== 'string') return '';
  const clean = text.slice(0, MAX_CHAT_CHARS).replace(/[\0\ud800-\udfff]/gu, '').replace(/(\p{Mn}{4})\p{Mn}+/gu, '$1').trim();
  return LOOKS_EMPTY.test(clean) ? '' : clean;
}
