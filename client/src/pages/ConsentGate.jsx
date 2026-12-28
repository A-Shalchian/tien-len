import { useState } from 'react';
import { api, signOut } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import './scores.css';

export default function ConsentGate({ onAccepted, onLater }) {
  const { t, href } = useLang();
  const [over13, setOver13] = useState(false);
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/me/accept', { method: 'POST', body: { over13, agree } });
      onAccepted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const [policyBefore, policyAfter] = t('The {link} explains what is public and how to download or delete your data.').split('{link}');

  return (
    <section className="st-card st-form">
      <h1 className="st-title st-title-inline" id="consent-title">{t('One step before you play')}</h1>
      <p className="st-muted">
        {t('Your account stores your Google name, email and photo, the sessions you join, and your chip history.')}{' '}
        {policyBefore}<a className="st-link" href={href('/privacy')} target="_blank" rel="noreferrer">{t('privacy policy')}</a>{policyAfter}
      </p>
      {onLater && <p>{t("Until you accept, your games don't count on the leaderboard.")}</p>}
      <label className="st-check st-check-left">
        <input type="checkbox" checked={over13} onChange={(e) => setOver13(e.target.checked)} />
        {t('I am 13 or older')}
      </label>
      <label className="st-check st-check-left">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>
          {t('I agree to the')} <a className="st-link" href={href('/terms')} target="_blank" rel="noreferrer">{t('terms')}</a>{' '}
          {t('and the')} <a className="st-link" href={href('/privacy')} target="_blank" rel="noreferrer">{t('privacy policy')}</a>
        </span>
      </label>
      {error && <p className="st-error">{t(error)}</p>}
      <div className="st-actions">
        {onLater
          ? <button className="st-btn" onClick={onLater}>{t('Not now')}</button>
          : <button className="st-btn" onClick={signOut}>{t('Sign out')}</button>}
        <button className="st-btn st-btn-primary" disabled={!over13 || !agree || busy} onClick={accept}>{t('Continue')}</button>
      </div>
    </section>
  );
}
