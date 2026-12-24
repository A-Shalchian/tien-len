import { useEffect, useState } from 'react';

const IDLE_MS = 4000;

export function useAwake() {
  useEffect(() => {
    let lock = null;
    let done = false;
    const keep = async () => {
      if (document.hidden || !navigator.wakeLock || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (done) lock.release();
      } catch {
        lock = null;
      }
    };
    keep();
    document.addEventListener('visibilitychange', keep);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', keep);
      lock?.release();
    };
  }, []);
}

export function useIdle() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer;
    const stir = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    stir();
    const events = ['pointermove', 'pointerdown', 'keydown'];
    for (const event of events) window.addEventListener(event, stir);
    return () => {
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, stir);
    };
  }, []);
  return idle;
}
