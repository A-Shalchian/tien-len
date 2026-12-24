import { lazy, Suspense, useState } from 'react';
import { useLang } from '../i18n/index.jsx';

const QrCode = lazy(() => import('./QrCode.jsx'));

export const TvIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12.5" rx="2" /><path d="M8 20.5h8" /></svg>;

export default function TvPanel({ code, tv, onSwitch }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/tv/${code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="hk-tv-panel" aria-label={t('Watch on a TV')}>
      <h2>{t('Watch on a TV')}</h2>
      {!tv.off && (
        <div className="hk-tv-how">
          <div>
            <p>{t('Open {link} on the TV and type', { link: `${window.location.host}/tv` })}</p>
            <p className="hk-code">{code}</p>
          </div>
          <Suspense fallback={<span className="hk-qr" />}><QrCode text={link} label={t('QR code for the TV page')} /></Suspense>
        </div>
      )}
      <p className="hk-note">{t('The TV shows no hands until the hand is over. Anyone with the code can watch.')}</p>
      {!tv.off && <button type="button" className="hk-btn" onClick={copy}>{copied ? t('Link copied') : t('Copy the link')}</button>}
      <button type="button" className="hk-switch" role="switch" aria-checked={!tv.off} onClick={() => onSwitch(!tv.off)}>
        <span><b>{t('Let screens watch')}</b><small>{tv.count > 0 ? t('Screens watching: {n}', { n: tv.count }) : t('Nobody is watching')}</small></span>
        <i aria-hidden="true" />
      </button>
    </section>
  );
}
