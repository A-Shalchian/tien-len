import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { signIn } from '../utils/api.js';

export default function SignInPopup({ title, text, returnTo, onClose }) {
  const { t } = useLang();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const popup = ref.current;
    popup.showModal();
    return () => popup.close();
  }, []);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(returnTo);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="md-popup" aria-labelledby="md-popup-title" onCancel={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div>
        <h2 className="hk-heading" id="md-popup-title">{title}</h2>
        <p className="hk-note">{text}</p>
        {error && <p className="hk-error" role="alert">{t(error)}</p>}
        <button type="button" className="hk-btn hk-btn-main" disabled={busy} onClick={go}>{t('Sign in with Google')}</button>
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onClose}>{t('Not now')}</button>
      </div>
    </dialog>
  );
}
