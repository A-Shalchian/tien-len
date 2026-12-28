import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import './cards.css';

export function CodeForm({ online, onJoin }) {
  const { t } = useLang();
  const [code, setCode] = useState('');
  return (
    <form
      className="hk-join"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) onJoin(code.trim());
      }}
    >
      <input
        aria-label={t('Table code')}
        placeholder={t('Table code')}
        value={code}
        maxLength={4}
        autoCapitalize="characters"
        autoComplete="off"
        onChange={(e) => setCode(e.target.value.toUpperCase())}
      />
      <button type="submit" className="hk-btn" disabled={!online || code.trim().length < 4}>{t('Join')}</button>
    </form>
  );
}

export function CodePopup({ online, error, onJoin, onClose }) {
  const { t } = useLang();
  const ref = useRef(null);

  useEffect(() => {
    const popup = ref.current;
    popup.showModal();
    return () => popup.close();
  }, []);

  return (
    <dialog ref={ref} className="md-popup" aria-labelledby="code-title" onCancel={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div>
        <h2 className="hk-heading" id="code-title">{t('Enter your table code')}</h2>
        <p className="hk-note">{t('The 4 letters and numbers your friend sees on their table.')}</p>
        {error && <p className="hk-error" role="alert">{error}</p>}
        <CodeForm online={online} onJoin={onJoin} />
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onClose}>{t('Not now')}</button>
      </div>
    </dialog>
  );
}
