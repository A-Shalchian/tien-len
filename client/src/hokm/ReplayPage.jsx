import { useCallback, useEffect, useState } from 'react';
import { api, signIn } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import ConsentGate from '../pages/ConsentGate.jsx';
import Replay from './Replay.jsx';
import './hokm.css';

function leave() {
  window.location.assign('/profile?tab=hokm');
}

export default function ReplayPage({ id }) {
  const { t, href } = useLang();
  const [replay, setReplay] = useState(null);
  const [problem, setProblem] = useState(null);

  const load = useCallback(() => {
    setProblem(null);
    api(`/hokm/replays/${id}`).then(setReplay).catch((err) => setProblem({ text: err.message, ...err.data }));
  }, [id]);
  useEffect(load, [load]);

  if (replay) return <Replay key={id} replay={replay} onLeave={leave} />;
  if (problem?.needsConsent) return <div className="st"><div className="st-inner"><ConsentGate onAccepted={load} /></div></div>;
  return (
    <div className="hk-lobby">
      <div className="hk-title"><h1>{t('Hokm replay')}</h1></div>
      <div className="hk-panel">
        {!problem && <p className="hk-note" role="status">{t('Loading...')}</p>}
        {problem?.signIn && (
          <>
            <p className="hk-note">{t('Sign in to watch this match. Replays are only for people with an account.')}</p>
            <button type="button" className="hk-btn hk-btn-main" onClick={() => signIn().catch((err) => setProblem({ text: err.message }))}>{t('Sign in with Google')}</button>
          </>
        )}
        {problem && !problem.signIn && (
          <>
            <p className="hk-error" role="alert">{t(problem.text)}</p>
            <button type="button" className="hk-btn" onClick={load}>{t('Try again')}</button>
            <a className="hk-btn hk-btn-quiet" href={href('/hokm')}>{t('Play Hokm')}</a>
          </>
        )}
      </div>
    </div>
  );
}
