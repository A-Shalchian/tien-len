import { useState, useEffect, useCallback, useRef } from 'react';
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
      <Everyone onOpen={onOpen} />
      <DayChart title={t('Signups')} days={data.signups} series={['New accounts']} />
    </>
  );
}

function Everyone({ onOpen }) {
  const { t, locale } = useLang();
  const [query, setQuery] = useState('');
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const latest = useRef(0);
  const n = (value) => value.toLocaleString(locale);

  const load = useCallback((q, shown) => {
    const call = ++latest.current;
    setBusy(true);
    api(`/admin/users?q=${encodeURIComponent(q)}&skip=${shown.length}`)
      .then((page) => {
        if (call !== latest.current) return;
        const known = new Set(shown.map((p) => p.id));
        setList({ q, total: page.total, players: [...shown, ...page.players.filter((p) => !known.has(p.id))], more: page.players.length > 0 });
        setError(null);
      })
      .catch((e) => call === latest.current && setError(e.message))
      .finally(() => call === latest.current && setBusy(false));
  }, []);

  useEffect(() => {
    const id = setTimeout(() => load(query, []), query ? 300 : 0);
    return () => clearTimeout(id);
  }, [query, load]);

  return (
    <section className="st-card dash-block">
      <h2 className="st-strong">{list && !list.q ? t('All players ({n})', { n: n(list.total) }) : t('All players')}</h2>
      <input
        className="st-input"
        type="search"
        value={query}
        placeholder={t('Search by name or email')}
        aria-label={t('Search by name or email')}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && <p className="st-error">{t(error)}</p>}
      {list?.players.length === 0 && <p className="st-muted">{t('No users match.')}</p>}
      {list?.players.length > 0 && (
        <ul className="dash-people">
          {list.players.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => onOpen(u.id)}>
                <span className="dash-person">
                  <strong>{u.name}</strong>
                  <span>{u.email}</span>
                  <span>{t('Joined {date}', { date: formatDateTime(locale, u.joinedAt) })}</span>
                </span>
                <span className="dash-person dash-end">
                  <strong>{t('Games: {n}', { n: n(u.hands + u.hokmMatches) })}</strong>
                  <span>{t('{n} chips', { n: n(u.balance) })}</span>
                  <span>{t('Seen {time}', { time: ago(locale, u.lastSeen) })}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list?.more && list.players.length < list.total && (
        <button type="button" className="st-btn" disabled={busy} onClick={() => load(list.q, list.players)}>
          {t('Show more ({n} left)', { n: n(list.total - list.players.length) })}
        </button>
      )}
      <p className="st-small st-muted">{t('Newest first. Games are Quick Match hands and finished Hokm matches. Seen can be up to a day old.')}</p>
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
          <Fact label={t('Last seen')} value={ago(locale, player.lastSeen)} small />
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
              <span>{[s.browser, s.system].filter(Boolean).join(t(', ')) || t('Unknown device')}</span>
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
