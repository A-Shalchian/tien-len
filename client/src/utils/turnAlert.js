import { useEffect } from 'react';

export const TURN_BUZZ = [60, 50, 60];

export function useTurnTitle(active, text) {
  useEffect(() => {
    if (!active) return undefined;
    const usual = document.title;
    const sync = () => {
      document.title = document.hidden ? text : usual;
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      document.title = usual;
    };
  }, [active, text]);
}
