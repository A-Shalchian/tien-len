import { useState, useEffect, useCallback } from 'react';
import { api, signIn } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import { formatDateTime } from '../i18n/describe.js';
import { DayChart, BalanceChart } from './AdminCharts.jsx';
import { ago, signed, REASONS } from './adminText.js';

export default function Players({ data, playerId, onOpen, onChanged }) {
  const { t } = useLang();
  if (playerId) return <Player key={playerId} id={playerId} onBack={() => onOpen(null)} onChanged={onChanged} />;
  return (
    <>
      <Search onOpen={onOpen} />
      <DayChart title={t('Signups')} days={data.signups} series={['New accounts']} />
    </>
  );
}

function Search({ onOpen }) {
  const { t, locale } = useLang();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let current = true;
    const id = setTimeout(() => {
      api(`/admin/users?q=${encodeURIComponent(query)}`)
        .then((rows) => {
          if (!current) return;
          setUsers(rows);
          setError(null);
        })
        .catch((e) => current && setError(e.message));
    }, query ? 300 : 0);
    return () => {
      current = false;
      clearTimeout(id);
    };
  }, [query]);

  return (
    <section className="st-card dash-block">
      <input
        className="st-input"
        type="search"
        value={query}
        placeholder={t('Search by name or email')}
        aria-label={t('Search by name or email')}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && <p className="st-error">{t(error)}</p>}
      {users?.length === 0 && <p className="st-muted">{t('No users match.')}</p>}
      {users?.length > 0 && (
        <ul className="dash-people">
          {users.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => onOpen(u.id)}>
                <span className="dash-person">
                  <strong>{u.name}</strong>
                  <span>{u.email}</span>
                </span>
                <span className="dash-person dash-end">
                  <strong>{t('{n} chips', { n: u.balance.toLocaleString(locale) })}</strong>
                  <span>{u.lastSeen ? t('Seen {time}', { time: ago(locale, u.lastSeen) }) : t('Never seen')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {users?.length === 50 && <p className="st-small st-muted">{t('The newest 50. Search to find others.')}</p>}
    </section>
  );
}

function Player({ id, onBack, onChanged }) {
  const { t, locale } = useLang();
  const [player, setPlayer] = useState(null);
  const [error, setError] = useState(null);
  const n = (value) => value.toLocaleString(locale);

  const load = useCallback(() => api(`/admin/users/${encodeURIComponent(id)}`).then(setPlayer).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  const back = <button type="button" className="st-btn st-btn-ghost" onClick={onBack}>{t('All players')}</button>;
  if (!player) return <>{back}<p className={error ? 'st-error' : 'st-muted'}>{t(error || 'Loading...')}</p></>;

  return (
    <>
      {back}
      <section className="st-card dash-block">
        <div>
          <h2 className="st-h2 st-h2-flush">{player.name}</h2>
          <p className="dash-email">{player.email}</p>
        </div>
        <dl className="dash-facts">
          <Fact label={t('Chips')} value={n(player.balance)} />
          <Fact label={t('Quick Match hands')} value={n(player.hands.total)} note={t('{n} won, {week} this week', { n: n(player.hands.wins), week: n(player.hands.week) })} />
          <Fact label={t('Hokm matches')} value={n(player.hokmMatches)} />
          <Fact label={t('Score tracker sessions')} value={n(player.trackerSessions)} />
          <Fact label={t('Joined')} value={formatDateTime(locale, player.joinedAt)} small />
          <Fact label={t('Last seen')} value={player.lastSeen ? ago(locale, player.lastSeen) : t('Never')} small />
        </dl>
        {!player.acceptedTerms && <p className="st-small st-muted">{t('Has not accepted the terms yet.')}</p>}
        <a className="st-link" href={`/u/${player.id}`}>{t('Public profile')}</a>
      </section>

      <AdjustChips player={player} onDone={() => { load(); onChanged(); }} />

      <section className="st-card dash-block">
        <h3 className="st-strong">{t('Chip history')}</h3>
        <BalanceChart entries={player.chipHistory} />
        {player.sources.length > 0 && (
          <ul className="dash-rows">
            {player.sources.map((s) => (
              <li key={s.reason}><span>{t(REASONS[s.reason] || s.reason)}</span><Change amount={s.total} /></li>
            ))}
          </ul>
        )}
        {player.chipHistory.length === 0 && <p className="st-muted">{t('Nothing here.')}</p>}
        {player.chipHistory.length > 0 && (
          <details className="dash-more">
            <summary>{t('Changes ({n})', { n: player.chipHistory.length })}</summary>
            <div className="dash-scroll">
              <table className="st-table">
                <thead><tr><th className="st-left">{t('When')}</th><th className="st-left">{t('Source')}</th><th>{t('Chips')}</th><th>{t('Balance')}</th></tr></thead>
                <tbody>
                  {player.chipHistory.map((e, i) => (
                    <tr key={i}>
                      <td className="st-left dash-when">{formatDateTime(locale, e.at, true)}</td>
                      <td className="st-left">{t(REASONS[e.reason] || e.reason)}</td>
                      <td><Change amount={e.amount} /></td>
                      <td>{n(e.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      <section className="st-card dash-block">
        <h3 className="st-strong">{t('Sign-ins')}</h3>
        {player.signIns.length === 0 && <p className="st-muted">{t('Signed out everywhere.')}</p>}
        <ul className="dash-rows">
          {player.signIns.map((s, i) => (
            <li key={i}>
              <span>{[s.browser, s.system].filter(Boolean).join(', ') || t('Unknown device')}</span>
              <span className="st-small st-muted">{t('Seen {time}', { time: ago(locale, s.lastAt) })}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function Change({ amount }) {
  const { locale } = useLang();
  return <span className={amount < 0 ? 'dash-change st-neg' : 'dash-change st-pos'}>{signed(locale, amount)}</span>;
}

export function Fact({ label, value, note, small }) {
  return (
    <div className={small ? 'dash-fact dash-fact-small' : 'dash-fact'}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note && <dd className="dash-fact-note">{note}</dd>}
    </div>
  );
}

function AdjustChips({ player, onDone }) {
  const { t } = useLang();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const apply = (e) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isInteger(value) || value === 0) {
      setMessage({ error: true, text: 'Enter a whole number, like 500 or -200.' });
      return;
    }
    setBusy(true);
    api('/admin/chips', { method: 'POST', body: { userId: player.id, amount: value } })
      .then(() => {
        setAmount('');
        setMessage({ text: 'Done' });
        onDone();
      })
      .catch((err) => setMessage({ error: true, text: err.message, reauth: Boolean(err.data?.reauth) }))
      .finally(() => setBusy(false));
  };

  return (
    <form className="st-card dash-block" onSubmit={apply}>
      <h3 className="st-strong">{t('Adjust chips')}</h3>
      <div className="dash-adjust">
        <input
          className="st-input"
          value={amount}
          placeholder="+500"
          aria-label={t('Chips to add or remove for {name}', { name: player.name })}
          onChange={(e) => setAmount(e.target.value.trim())}
        />
        <button className="st-btn st-btn-primary" disabled={busy || !amount}>{t('Apply')}</button>
      </div>
      {message && <p className={message.error ? 'st-error' : 'st-pos'} role="status">{t(message.text)}</p>}
      {message?.reauth && (
        <button type="button" className="st-btn" onClick={() => signIn('/admin')}>{t('Sign in again')}</button>
      )}
    </form>
  );
}
