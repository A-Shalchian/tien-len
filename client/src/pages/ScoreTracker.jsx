import { useState, useEffect, useCallback, useMemo } from 'react';
import { DEFAULT_PLACE_POINTS, DEFAULT_PENALTIES, sessionStats, isLegacyRules } from '../utils/scoring.js';
import { HOKM_DEFAULTS, isHokm } from '../utils/hokmScoring.js';
import { api, getMe, signIn } from '../utils/api.js';
import { cached, remember, queuedGames, setQueuedGames, newClientId } from '../utils/offline.js';
import { useLang } from '../i18n/index.jsx';
import { rulesText, formatDateTime } from '../i18n/describe.js';
import { Art, ArtSheet } from '../home/Art.jsx';
import { PointsChart, HeadToHead } from '../tracker/Charts.jsx';
import { HokmBoard, HokmSheet, HokmStats } from '../tracker/Hokm.jsx';
import { TienLenBoard, TienLenStats } from '../tracker/TienLen.jsx';
import { ScoreSheet } from '../tracker/Sheet.jsx';
import { ChipRate, Choices, HokmRules, PointValues, TwoTap } from '../tracker/Parts.jsx';
import ConsentGate from './ConsentGate.jsx';
import '../tracker/tracker.css';

const GAMES = [
  { id: 'tienlen', name: 'Tiến Lên', art: 'drum' },
  { id: 'hokm', name: 'Hokm', art: 'tile' },
];

function parseRoute() {
  const path = window.location.pathname;
  const join = path.match(/^\/scores\/join\/([a-f0-9]+)$/);
  if (join) return { view: 'join', code: join[1] };
  const session = path.match(/^\/scores\/([a-f0-9]+)$/);
  if (session) return { view: 'session', id: session[1] };
  return { view: 'list' };
}

export default function ScoreTracker() {
  const { t, href } = useLang();
  const [route, setRoute] = useState(parseRoute);
  const [me, setMe] = useState(undefined);

  const loadMe = useCallback(() => {
    getMe()
      .then((m) => setMe(m.user ? remember('me', m) : m))
      .catch(() => {
        const saved = cached('me');
        setMe(saved ? { ...saved, offline: true } : { user: null, offline: true });
      });
  }, []);

  useEffect(loadMe, [loadMe]);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const open = useCallback((id) => {
    history.pushState({}, '', id ? `/scores/${id}` : href('/scores'));
    setRoute(parseRoute());
  }, [href]);

  if (me?.needsConsent) {
    return (
      <div className="st">
        <div className="st-inner"><ConsentGate onAccepted={loadMe} /></div>
      </div>
    );
  }

  let body;
  if (me === undefined) body = <Message>{t('Loading...')}</Message>;
  else if (!me.user) body = <SignInCard offline={me.offline} joining={route.view === 'join'} />;
  else if (route.view === 'join') body = <JoinView code={route.code} onJoined={open} />;
  else if (route.view === 'session') body = <SessionView id={route.id} onBack={() => open(null)} />;
  else body = <SessionList onOpen={open} />;

  return (
    <div className="tk">
      <ArtSheet />
      {body}
    </div>
  );
}

function Panel({ children }) {
  return <div className="tk-page tk-narrow"><section className="tk-panel">{children}</section></div>;
}

function Message({ children, error }) {
  return <div className="tk-page"><p className={error ? 'tk-error' : 'tk-hint'}>{children}</p></div>;
}

function SignInCard({ offline, joining }) {
  const { t } = useLang();
  const [error, setError] = useState(null);
  const start = () => signIn().catch((e) => setError(e.message));
  if (offline) return <Message error>{t("The server isn't reachable right now. Check your connection and reload the page.")}</Message>;
  return (
    <Panel>
      <h1>{t('Score tracker')}</h1>
      <p>
        {joining
          ? t('Sign in with Google to join this session.')
          : t('Sign in with Google to start a session, invite your table and keep score.')}
      </p>
      {error && <p className="tk-error" role="alert">{t(error)}</p>}
      <button type="button" className="tk-btn tk-btn-main" onClick={start}>{t('Sign in with Google')}</button>
    </Panel>
  );
}

function JoinView({ code, onJoined }) {
  const { t } = useLang();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/join/${code}`).then(setInvite).catch((e) => setError(e.message));
  }, [code]);

  const join = async (claim) => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await api(`/join/${code}`, { method: 'POST', body: { claim } });
      onJoined(id);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (error && !invite) return <Message error>{t(error)}</Message>;
  if (!invite) return <Message>{t('Loading invite...')}</Message>;

  if (invite.joined && invite.claimed) {
    return (
      <Panel>
        <h1>{invite.name}</h1>
        <p>{t("You're already in this session.")}</p>
        <button type="button" className="tk-btn tk-btn-main" onClick={() => onJoined(invite.id)}>{t('Open session')}</button>
      </Panel>
    );
  }

  return (
    <Panel>
      <h1>{invite.name}</h1>
      <p>{t('{name} invited you. Which player are you?', { name: invite.leaderName })}</p>
      {invite.openPlayers.length > 0 ? (
        <div className="tk-claims">
          {invite.openPlayers.map((p) => (
            <button key={p} type="button" className="tk-btn" disabled={busy} onClick={() => join(p)}>{p}</button>
          ))}
        </div>
      ) : (
        <p>{t('Every seat is taken.')}</p>
      )}
      <p className="tk-hint">{t("Picking a player links your account to it, so this session's games show up on your profile.")}</p>
      {error && <p className="tk-error" role="alert">{t(error)}</p>}
      <button type="button" className="tk-btn tk-btn-quiet" disabled={busy} onClick={() => join(null)}>{t('Just watch')}</button>
    </Panel>
  );
}

function countText(t, { game, gameCount }) {
  const unit = game === 'hokm' ? 'hand' : 'game';
  return t(gameCount === 1 ? `{n} ${unit}` : `{n} ${unit}s`, { n: gameCount });
}

function SessionList({ onOpen }) {
  const { t, locale } = useLang();
  const [sessions, setSessions] = useState(null);
  const [creating, setCreating] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api('/sessions')
      .then((list) => setSessions(remember('sessions', list)))
      .catch((e) => {
        const saved = cached('sessions');
        if (e.offline && saved) setSessions(saved);
        else setError(e.message);
      });
  }, []);

  if (creating) return <NewSession game={creating} onCancel={() => setCreating(null)} onCreated={(s) => onOpen(s.id)} />;

  return (
    <>
      <div className="tk-starts">
        <h1 className="tk-sr">{t('Score tracker')}</h1>
        {GAMES.map((game) => (
          <button key={game.id} type="button" className={`tk-start tk-${game.id}`} onClick={() => setCreating(game.id)}>
            <span className="tk-start-art"><Art name={game.art} /></span>
            <span className="tk-start-name">{t(game.name)}</span>
            <span className="tk-start-go">{t('New session')}</span>
          </button>
        ))}
      </div>
      <div className="tk-page">
        <h2>{t('Your sessions')}</h2>
        {error && <p className="tk-error" role="alert">{t(error)}</p>}
        {sessions === null && !error && <p className="tk-hint">{t('Loading...')}</p>}
        {sessions?.length === 0 && <p className="tk-hint">{t('No sessions yet. Pick a game above, or open an invite link.')}</p>}
        <ul className="tk-sessions">
          {sessions?.map((s) => (
            <li key={s.id}>
              <button type="button" className={`tk-session tk-${s.game || 'tienlen'}`} onClick={() => onOpen(s.id)}>
                <span className="tk-session-name">{s.name}</span>
                <span>{s.players.join(t(', '))}</span>
                <span className="tk-session-foot">
                  <b>{t(s.game === 'hokm' ? 'Hokm' : 'Tiến Lên')}</b>
                  <span>{countText(t, s)}</span>
                  <span>{formatDateTime(locale, s.createdAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function NameField({ index, value, mine, onChange, onMine }) {
  const { t } = useLang();
  const label = t('Player {n}', { n: index + 1 });
  return (
    <div className="tk-player">
      <input aria-label={label} placeholder={label} value={value} maxLength={20} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      <button type="button" aria-pressed={mine} aria-label={t("{name}: that's me", { name: value.trim() || label })} onClick={onMine}>{t('Me')}</button>
    </div>
  );
}

function NewSession({ game, onCancel, onCreated }) {
  const { t } = useLang();
  const hokm = game === 'hokm';
  const [name, setName] = useState('');
  const [count, setCount] = useState(hokm ? 4 : 3);
  const [me, setMe] = useState(0);
  const [chipRate, setChipRate] = useState(10);
  const [players, setPlayers] = useState(['', '', '', '']);
  const [hokmRules, setHokmRules] = useState(HOKM_DEFAULTS);
  const [penalties, setPenalties] = useState(DEFAULT_PENALTIES);
  const [place, setPlace] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const filled = players.slice(0, count).map((p) => p.trim()).filter(Boolean);
  const pointRules = { ...penalties, place: place?.length === count ? place : DEFAULT_PLACE_POINTS[count] };
  const changePoints = ({ place: points, ...rest }) => {
    setPlace(points);
    setPenalties(rest);
  };
  const pickCount = (n) => {
    setCount(n);
    if (me >= n) setMe(0);
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await api('/sessions', {
        method: 'POST',
        body: { name, players: filled, me, chipRate: hokm ? 0 : chipRate, rules: hokm ? hokmRules : pointRules },
      }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const field = (i) => (
    <NameField
      key={i}
      index={i}
      value={players[i]}
      mine={me === i}
      onChange={(value) => setPlayers(players.map((p, j) => (j === i ? value : p)))}
      onMine={() => setMe(me === i ? -1 : i)}
    />
  );
  const seats = [0, 1, 2, 3].slice(0, count);

  return (
    <div className={`tk-table-of tk-${game}`}>
      <form className="tk-page tk-narrow tk-new" onSubmit={submit}>
        <h1>{t(hokm ? 'New Hokm session' : 'New Tiến Lên session')}</h1>
        <Choices
          label={t('Number of players')}
          options={hokm ? [[2, t('1 vs 1')], [4, t('2 vs 2')]] : [2, 3, 4].map((n) => [n, t('{n} players', { n })])}
          value={count}
          onChange={pickCount}
        />
        {hokm ? (
          <div className="tk-halves tk-seats">
            {[seats.slice(0, count / 2), seats.slice(count / 2)].map((side, i) => (
              <div key={i} className={`tk-half tk-side-${i}`}>{side.map(field)}</div>
            ))}
          </div>
        ) : <div className="tk-players">{seats.map(field)}</div>}
        <label className="tk-field">
          <span className="tk-label">{t('Session name')}</span>
          <input value={name} maxLength={40} placeholder={t('Friday night')} onChange={(e) => setName(e.target.value)} />
        </label>
        {hokm ? <HokmRules rules={hokmRules} onChange={setHokmRules} /> : (
          <>
            <ChipRate value={chipRate} onChange={setChipRate} />
            <details className="tk-more">
              <summary>{t('Point values')}</summary>
              <PointValues key={count} rules={pointRules} onChange={changePoints} />
            </details>
          </>
        )}
        {error && <p className="tk-error" role="alert">{t(error)}</p>}
        <div className="tk-actions">
          <button type="button" className="tk-btn tk-btn-quiet" onClick={onCancel}>{t('Cancel')}</button>
          <button type="submit" className="tk-btn tk-btn-main" disabled={busy || filled.length < count}>{t('Start session')}</button>
        </div>
      </form>
    </div>
  );
}

function SessionView({ id, onBack }) {
  const { t } = useLang();
  const [serverSession, setServerSession] = useState(() => cached(`session:${id}`));
  const [pending, setPending] = useState(() => queuedGames(id));
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState(null);

  const setSession = useCallback((s) => setServerSession(remember(`session:${id}`, s)), [id]);

  const sync = useCallback(async () => {
    for (const game of queuedGames(id)) {
      try {
        setSession(await api(`/sessions/${id}/games`, { method: 'POST', body: game }));
      } catch (err) {
        if (err.offline) {
          setOffline(true);
          break;
        }
        setError({ sync: err.message });
      }
      setQueuedGames(id, queuedGames(id).filter((g) => g.clientId !== game.clientId));
    }
    setPending(queuedGames(id));
  }, [id, setSession]);

  useEffect(() => {
    setServerSession(cached(`session:${id}`));
    setPending(queuedGames(id));
    api(`/sessions/${id}`)
      .then((s) => {
        setSession(s);
        setOffline(false);
        sync();
      })
      .catch((e) => {
        if (e.offline && cached(`session:${id}`)) setOffline(true);
        else setError(e.message);
      });
  }, [id, setSession, sync]);

  useEffect(() => {
    const onOnline = () => {
      setOffline(false);
      sync();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [sync]);

  const session = useMemo(() => serverSession && {
    ...serverSession,
    games: [
      ...serverSession.games,
      ...pending.map((g) => ({ ...g, id: g.clientId, at: g.playedAt, rules: serverSession.rules, pending: true })),
    ],
  }, [serverSession, pending]);

  const hokm = Boolean(session) && isHokm(session.rules);
  const standings = useMemo(() => (session && !isHokm(session.rules) ? sessionStats(session) : []), [session]);
  const links = useMemo(() => Object.fromEntries((session?.links || []).map((l) => [l.name, l])), [session]);

  const recordGame = async (draft) => {
    const game = { ...draft, clientId: newClientId(), playedAt: new Date().toISOString() };
    try {
      setSession(await api(`/sessions/${id}/games`, { method: 'POST', body: game }));
    } catch (err) {
      if (!err.offline) throw err;
      setQueuedGames(id, [...queuedGames(id), game]);
      setPending(queuedGames(id));
      setOffline(true);
    }
  };

  const deleteSession = async () => {
    try {
      await api(`/sessions/${id}`, { method: 'DELETE' });
      onBack();
    } catch (err) {
      setError(err.message);
    }
  };

  const removeGame = async (game) => {
    if (game.pending) {
      setQueuedGames(id, queuedGames(id).filter((g) => g.clientId !== game.clientId));
      setPending(queuedGames(id));
      return;
    }
    try {
      setSession(await api(`/sessions/${id}/games/${game.id}`, { method: 'DELETE' }));
    } catch (err) {
      setError(err.message);
    }
  };

  const errorText = error && (typeof error === 'string'
    ? t(error)
    : t("A game saved offline couldn't sync: {error}", { error: t(error.sync) }));

  if (!session) {
    return (
      <div className="tk-page">
        <button type="button" className="tk-back" onClick={onBack}>{t('All sessions')}</button>
        <p className={error ? 'tk-error' : 'tk-hint'}>{errorText || t('Loading...')}</p>
      </div>
    );
  }

  const isLeader = session.role === 'leader';
  const { games, rules } = session;
  const remove = isLeader ? removeGame : null;
  const board = { session, links, canRecord: isLeader, onRecord: recordGame };

  return (
    <div className={`tk-table-of tk-${hokm ? 'hokm' : 'tienlen'}`}>
      <div className="tk-page">
        <header className="tk-head">
          <button type="button" className="tk-back" onClick={onBack}>{t('All sessions')}</button>
          <h1>{session.name}</h1>
          {!isLeader && <p className="tk-hint">{t('{name} keeps the score.', { name: session.leaderName })}</p>}
        </header>
        {offline && <p className="tk-notice">{t("You're offline. Games you record stay on this phone and sync when you're back online.")}</p>}
        {pending.length > 0 && !offline && (
          <p className="tk-notice">{t(pending.length === 1 ? 'Syncing {n} saved game...' : 'Syncing {n} saved games...', { n: pending.length })}</p>
        )}
        {error && <p className="tk-error" role="alert">{errorText}</p>}

        <div className="tk-columns">
          <div className="tk-main">
            {hokm ? <HokmBoard {...board} /> : <TienLenBoard {...board} standings={standings} />}
            <section className="tk-paper">
              <h2>{t('Score sheet')}</h2>
              {games.length === 0 && <p>{t(hokm ? 'No hands yet.' : 'No games yet.')}</p>}
              {games.length > 0 && (hokm
                ? <HokmSheet session={session} onRemove={remove} />
                : <ScoreSheet session={session} totals={Object.fromEntries(standings.map((s) => [s.name, s.total]))} onRemove={remove} />)}
              <p className="tk-rules">
                {hokm
                  ? t('Match to {n} points. A kot is worth {k}.', { n: rules.target, k: rules.kot })
                  : rulesText(t, rules)}
                {session.chipRate > 0 && ` · ${t('{n} chips per point', { n: session.chipRate })}`}
              </p>
            </section>
          </div>
          <aside className="tk-aside">
            {games.length > 0 && (
              <section>
                <h2>{t('Numbers so far')}</h2>
                {hokm ? <HokmStats session={session} /> : <TienLenStats standings={standings} />}
              </section>
            )}
            {!hokm && games.length >= 2 && <PointsChart session={session} />}
            {!hokm && games.length >= 2 && session.players.length > 2 && <HeadToHead session={session} />}
            {isLeader && <Invite session={serverSession} offline={offline} onChanged={setSession} />}
            {isLeader && !offline && <Settings session={serverSession} hokm={hokm} onSaved={setSession} onDelete={deleteSession} />}
          </aside>
        </div>
      </div>
    </div>
  );
}

function Invite({ session, offline, onChanged }) {
  const { t, locale } = useLang();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const link = `${window.location.origin}/scores/join/${session.inviteCode}`;
  const members = session.members || [];

  const act = async (request) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await request());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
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
    <details className="tk-more" open={session.games.length === 0 || undefined}>
      <summary>{t('Invite players')}</summary>
      <div className="tk-invite">
        <input aria-label={t('Invite link')} readOnly value={link} onFocus={(e) => e.target.select()} />
        <button type="button" className="tk-btn tk-btn-main" onClick={copy}>{copied ? t('Copied') : t('Copy')}</button>
      </div>
      <p className="tk-hint">{t('People who open it sign in with Google, pick their player, and can then view this session.')}</p>
      {members.length > 0 && (
        <ul className="tk-members">
          {members.map((m) => (
            <li key={m.userId}>
              <span>
                <b>{m.name}</b>
                <span className="tk-hint">
                  {m.player ? t('Plays as {name}', { name: m.player }) : t('Viewer')}, {t('joined {date}', { date: formatDateTime(locale, m.joinedAt) })}
                </span>
              </span>
              {!offline && (
                <TwoTap className="tk-undo" ask={t('Tap again to remove')} disabled={busy} onConfirm={() => act(() => api(`/sessions/${session.id}/members/${m.userId}`, { method: 'DELETE' }))}>
                  {t('Remove')}
                </TwoTap>
              )}
            </li>
          ))}
        </ul>
      )}
      {members.length > 0 && <p className="tk-hint">{t('Removed people lose access and their player link. Their past games stay.')}</p>}
      {!offline && (
        <TwoTap className="tk-undo" ask={t('Tap again. The old link stops working.')} disabled={busy} onConfirm={() => act(() => api(`/sessions/${session.id}/invite`, { method: 'POST', body: {} }))}>
          {t('Make a new link')}
        </TwoTap>
      )}
      {error && <p className="tk-error" role="alert">{t(error)}</p>}
    </details>
  );
}

function Settings({ session, hokm, onSaved, onDelete }) {
  const { t } = useLang();
  const [name, setName] = useState(session.name);
  const [chipRate, setChipRate] = useState(session.chipRate);
  const [rules, setRules] = useState(session.rules);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);

  const save = async () => {
    setStatus('busy');
    setError(null);
    try {
      onSaved(await api(`/sessions/${session.id}`, { method: 'PATCH', body: { name, chipRate, rules } }));
      setStatus('saved');
      setTimeout(() => setStatus(null), 2000);
    } catch (err) {
      setError(err.message);
      setStatus(null);
    }
  };

  return (
    <details className="tk-more">
      <summary>{t('Session settings')}</summary>
      <label className="tk-field">
        <span className="tk-label">{t('Session name')}</span>
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </label>
      {hokm ? <HokmRules rules={rules} onChange={setRules} /> : (
        <>
          <ChipRate value={chipRate} onChange={setChipRate} />
          <PointValues rules={rules} legacy={isLegacyRules(session.rules)} onChange={setRules} />
        </>
      )}
      <p className="tk-hint">{t('New values count from the next game. Past games keep theirs.')}</p>
      {error && <p className="tk-error" role="alert">{t(error)}</p>}
      <div className="tk-actions">
        <TwoTap className="tk-undo" ask={t('Tap again to delete this session')} onConfirm={onDelete}>{t('Delete session')}</TwoTap>
        <button type="button" className="tk-btn tk-btn-main" disabled={status === 'busy'} onClick={save}>{status === 'saved' ? t('Saved') : t('Save settings')}</button>
      </div>
    </details>
  );
}
