import { useState } from 'react';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';

const START_CHIPS = 1000;

export default function Leaders() {
  const { t, locale } = useLang();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = (e) => {
    if (!e.currentTarget.open || rows) return;
    setFailed(false);
    api('/leaderboard').then(setRows).catch(() => setFailed(true));
  };

  return (
    <details className="hk-how" onToggle={load}>
      <summary>{t('Tiến Lên chip leaders')}</summary>
      <p>{t("Everyone starts with {n} chips. Online Quick Match games move them. Score tracker sessions are private and don't count.", { n: START_CHIPS.toLocaleString(locale) })}</p>
      {failed && <p role="alert">{t("The leaderboard couldn't load because the server isn't reachable. Try again in a minute.")}</p>}
      {!failed && rows === null && <p>{t('Loading the leaderboard...')}</p>}
      {rows?.length === 0 && <p>{t('Nobody has signed in yet.')}</p>}
      {rows?.length > 0 && (
        <ol className="tl-leaders">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`}>
              <span>{(i + 1).toLocaleString(locale)}</span>
              {r.id ? <a href={`/u/${r.id}`} rel="nofollow"><bdi>{r.name}</bdi></a> : <bdi>{r.name}</bdi>}
              <b>{r.balance.toLocaleString(locale)}</b>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
