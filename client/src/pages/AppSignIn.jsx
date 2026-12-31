import { useCallback, useEffect, useState } from 'react';
import { api, getMe, signIn, signOut } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import ConsentGate from './ConsentGate.jsx';
import './scores.css';

const SECRET = /^[\w-]{43}$/;

function readLink(search) {
  const words = new URLSearchParams(search);
  const [challenge, state, port] = ['challenge', 'state', 'port'].map((name) => words.get(name) ?? '');
  const isGood = SECRET.test(challenge) && SECRET.test(state) && /^\d{4,5}$/.test(port) && Number(port) >= 1024 && Number(port) <= 65535;
  return { isDone: words.has('done'), link: isGood ? { challenge, state, port } : null };
}

function Ask({ link, me, onAccepted }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = (job) => async () => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const approve = async () => {
    const { code } = await api('/auth/app/approve', { method: 'POST', body: { challenge: link.challenge } });
    window.location.replace(`http://127.0.0.1:${link.port}/?${new URLSearchParams({ code, state: link.state })}`);
  };

  if (me.user && me.needsConsent) return <ConsentGate onAccepted={onAccepted} />;
  return (
    <section className="st-card st-form">
      <h1 className="st-title st-title-inline">{t('Sign in to CardsArash')}</h1>
      {me.user ? (
        <>
          <p>{t('The CardsArash game on this PC will use this account:')}</p>
          <p className="st-strong"><bdi>{me.user.name}</bdi><br /><bdi className="st-muted">{me.user.email}</bdi></p>
          <p className="st-muted">{t('Only continue if you just pressed Sign in inside the game. If a link brought you here, close this page.')}</p>
        </>
      ) : <p>{t('Sign in with Google here first. Then your games in CardsArash against other signed-in players count for your account and the leaderboard.')}</p>}
      {error && <p className="st-error" role="alert">{t(error)}</p>}
      <div className="st-actions">
        {me.user ? (
          <>
            <button className="st-btn" disabled={busy} onClick={run(signOut)}>{t('Use another account')}</button>
            <button className="st-btn st-btn-primary" disabled={busy} onClick={run(approve)}>{t('Sign in to CardsArash')}</button>
          </>
        ) : <button className="st-btn st-btn-primary" disabled={busy} onClick={run(() => signIn(window.location.pathname + window.location.search))}>{t('Sign in with Google')}</button>}
      </div>
    </section>
  );
}

export default function AppSignIn() {
  const { t } = useLang();
  const [{ isDone, link }] = useState(() => readLink(window.location.search));
  const [me, setMe] = useState(undefined);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    getMe().then(setMe).catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    if (link && !isDone) load();
  }, [link, isDone, load]);

  let body;
  if (isDone || !link) {
    body = (
      <section className="st-card st-form">
        <h1 className="st-title st-title-inline">{isDone ? t('You can go back to the game') : t('Start in the game')}</h1>
        <p>{isDone ? t('CardsArash has your answer. You can close this page.') : t('This page only works when you press Sign in inside CardsArash.')}</p>
      </section>
    );
  } else if (error) body = <p className="st-error" role="alert">{t(error)}</p>;
  else if (!me) body = <p className="st-muted">{t('Loading...')}</p>;
  else body = <Ask link={link} me={me} onAccepted={load} />;
  return <div className="st"><div className="st-inner">{body}</div></div>;
}
