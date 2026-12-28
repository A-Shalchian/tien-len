import { useState } from 'react';
import { useLang } from '../i18n/index.jsx';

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
