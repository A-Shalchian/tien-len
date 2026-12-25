import { useEffect, useState } from 'react';
import { useLang } from '../i18n/index.jsx';

export function lasted(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

export function useTick(on = true) {
  const [, setAt] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setAt((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [on]);
}

export function Countdown({ endsAt, onEnd }) {
  const { num } = useLang();
  const left = Math.max(0, endsAt - Date.now());
  useTick();
  const over = left === 0;
  useEffect(() => {
    if (over) onEnd?.();
  }, [over, onEnd]);
  return num(lasted(Math.ceil(left / 1000)));
}
