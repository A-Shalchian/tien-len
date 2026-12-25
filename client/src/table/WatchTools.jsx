import { useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { isMuted, playSound, setMuted, unlockSound } from '../hokm/sound.js';

function toggleFullScreen() {
  const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  change?.catch(() => {});
}

export default function WatchTools({ onLeave }) {
  const { t } = useLang();
  const [quiet, setQuiet] = useState(isMuted);

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
    playSound('pop');
  };

  return (
    <span className="hk-tv-tools">
      <button type="button" className="hk-icon" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</svg>
      </button>
      <button type="button" className="hk-icon" onClick={toggleFullScreen} aria-label={t('Full screen')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" /></svg></button>
      <button type="button" className="hk-icon" onClick={onLeave} aria-label={t('Stop watching')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
    </span>
  );
}
