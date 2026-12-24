import { useEffect, useState } from 'react';
import { savedSeen, saveSeen } from '../hokm/prefs.js';

const BUBBLE_MS = 6000;

export function useNews({ messages }, code, you, open) {
  const [seen, setSeen] = useState(() => savedSeen(code));
  const [shown, setShown] = useState(0);
  const last = messages.at(-1)?.id ?? 0;
  const unread = open ? [] : messages.filter((m) => m.p !== you && m.id > seen);
  const news = unread.at(-1);

  useEffect(() => {
    if (!open || last === 0) return;
    setSeen(last);
    saveSeen(code, last);
  }, [open, last, code]);

  useEffect(() => {
    if (!news) return undefined;
    const timer = setTimeout(() => setShown(news.id), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [news?.id]);

  return { unread: unread.length, bubble: news && news.id > shown ? news : null };
}
