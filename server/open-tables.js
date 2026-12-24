const MOST_LISTED = 50;
const LISTED_PER_NETWORK = 3;
const TELL_EVERY_MS = 1000;

export const OPEN_PAUSES = 2;
export const OPEN_PAUSE_MS = 60000;
export const NO_PAUSES_LEFT = 'You have no pauses left here.';
export const CHAT_TOO_FAST = 'Too many messages. Wait a few seconds.';

export function pickListed(rooms) {
  const perNetwork = new Map();
  const listed = [];
  for (const room of rooms) {
    const seen = (room.openedFrom && perNetwork.get(room.openedFrom)) || 0;
    if (seen >= LISTED_PER_NETWORK) continue;
    if (room.openedFrom) perNetwork.set(room.openedFrom, seen + 1);
    listed.push(room);
    if (listed.length === MOST_LISTED) break;
  }
  return listed;
}

export function createAnnouncer(tell, everyMs = TELL_EVERY_MS) {
  let last = -Infinity;
  let timer = null;
  const now = () => {
    timer = null;
    last = Date.now();
    tell();
  };
  return () => {
    if (timer) return;
    const left = last + everyMs - Date.now();
    if (left <= 0) {
      now();
      return;
    }
    timer = setTimeout(now, left);
    timer.unref?.();
  };
}
