export const MAX_CHAT_CHARS = 1500;
export const CHAT_KEPT = 100;

const PICTURE = String.raw`\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:[\u{E0020}-\u{E007E}]+\u{E007F})?`;
const EMOJI = String.raw`(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|${PICTURE}(?:\u200D${PICTURE})*)`;
const BIG = new RegExp(String.raw`^${EMOJI}(?:\s*${EMOJI})?$`, 'u');

export const isBigEmoji = (text) => BIG.test(text.trim());

export const cleanChat = (text) => (typeof text === 'string' ? text.slice(0, MAX_CHAT_CHARS).replace(/[\0\ud800-\udfff]/gu, '').trim() : '');
