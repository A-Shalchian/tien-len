import { useEffect, useState } from 'react';
import { playSound } from '../hokm/sound.js';
import { useLang } from '../i18n/index.jsx';

export function useSecondsLeft(deadline) {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!deadline) {
      setLeft(null);
      return undefined;
    }
    const update = () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 200);
    return () => clearInterval(timer);
  }, [deadline]);
  return left;
}

export function Timer({ deadline, total, mine, urgentAt = 3 }) {
  const { num } = useLang();
  const left = useSecondsLeft(deadline);
  const urgent = left !== null && left <= urgentAt;
  useEffect(() => {
    if (mine && urgent && left > 0) playSound('tick');
  }, [mine, urgent, left]);
  if (left === null) return null;
  const delay = deadline - Date.now() - total;
  return (
    <span className={`hk-timer ${urgent ? 'hk-urgent' : ''}`}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="17" />
        <circle key={deadline} className="hk-timer-run" cx="20" cy="20" r="17" pathLength="1" style={{ animationDuration: `${total}ms`, animationDelay: `${delay}ms` }} />
      </svg>
      <span>{num(Math.min(left, Math.ceil(total / 1000)))}</span>
    </span>
  );
}
