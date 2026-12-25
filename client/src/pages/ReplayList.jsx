import { useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import { formatDateTime } from '../i18n/describe.js';

const teamOf = (p) => p % 2;

function Match({ match }) {
  const { t, num, locale } = useLang();
  const { seats, scores, you } = match;
  const nameOf = (p) => (p === you ? t('You') : seats[p].name || t('Deleted player'));
  const us = teamOf(you);
  const side = (team) => seats.map((_, p) => p).filter((p) => teamOf(p) === team).sort((a, b) => (b === you) - (a === you)).map(nameOf).join(' + ');
  const kind = [seats.length === 4 ? t('2 vs 2') : t('1 vs 1'), match.chaos && t('Chaos'), t('first to {n}', { n: match.target })].filter(Boolean).join(t(', '));
  return (
    <li className="st-card st-game">
      <div className="st-game-head">
        <span className={`st-strong ${scores[us] > scores[1 - us] ? 'st-pos' : 'st-neg'}`}>{scores[us] > scores[1 - us] ? t('Won') : t('Lost')}</span>
        <span className="st-badge">{kind}</span>
        <span className="st-small st-muted">{formatDateTime(locale, match.at, true)}</span>
      </div>
      <table className="st-table pf-game-table">
        <tbody>
          {[us, 1 - us].map((team) => (
            <tr key={team} className={team === us ? 'pf-target' : ''}>
              <td className="st-left">{side(team)}</td>
              <td className="st-strong">{num(scores[team])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <a className="st-btn pf-btn-link" href={`/hokm/replay/${match.id}`}>{t('Watch the replay')}</a>
    </li>
  );
}

export default function ReplayList() {
  const { t } = useLang();
  const [matches, setMatches] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api('/hokm/replays').then(setMatches).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="st-error">{t(error)}</p>;
  if (!matches) return <p className="st-muted">{t('Loading...')}</p>;
  if (!matches.length) return <p className="st-lead">{t('No Hokm replays yet. Finish a match while you are signed in and it shows up here.')}</p>;
  return (
    <>
      <p className="st-lead">{t('Only you see this list. Open a replay to share its link. Replays are deleted after 90 days.')}</p>
      <ul className="pf-session-grid">
        {matches.map((match) => <Match key={match.id} match={match} />)}
      </ul>
    </>
  );
}
