import { useLang } from '../i18n/index.jsx';
import { winsText } from './games.js';
import Person from './Person.jsx';
import { useTop } from './useTop.js';
import './board.css';

const SHOWN = 5;

export default function TopPlayers({ game }) {
  const { t, num, href } = useLang();
  const { data, error } = useTop(`/top?game=${game}`);
  const rows = data?.rows.slice(0, SHOWN) ?? [];
  const me = data?.me;
  const apart = me?.place && !rows.some((row) => row.isMe);

  return (
    <section className="hk-card top-players">
      <h2 className="hk-heading">{t('Top players')}</h2>
      {error && <p className="hk-note" role="alert">{t("The leaderboard couldn't load because the server isn't reachable. Try again in a minute.")}</p>}
      {!error && !data && <p className="hk-note">{t('Loading the leaderboard...')}</p>}
      {data && rows.length === 0 && <p className="hk-note">{t('Nobody is here yet. Win a game against someone who is signed in and you are first.')}</p>}
      {rows.length > 0 && (
        <ol className="top-list">
          {rows.map((row, i) => (
            <li key={row.id ?? `${row.name}-${i}`} className={row.isMe ? 'top-me' : ''}>
              <b>{num(row.place)}</b>
              <Person row={row} />
              <strong>{winsText(t, row.wins)}</strong>
            </li>
          ))}
          {apart && (
            <li className="top-me">
              <b>{num(me.place)}</b>
              <span className="top-person"><span>{t('You')}</span></span>
              <strong>{winsText(t, me.wins)}</strong>
            </li>
          )}
        </ol>
      )}
      <a className="top-more" href={`${href('/leaderboard')}?game=${game}`}>{t('See the full leaderboard')}</a>
    </section>
  );
}
