import { useEffect, useState } from 'react';
import { signIn } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { TOP_GAMES, rateText, winsText } from './games.js';
import Person from './Person.jsx';
import Recent from './Recent.jsx';
import { useTop } from './useTop.js';
import '../hokm/hokm.css';
import '../tienlen/tienlen.css';
import '../pasur/pasur.css';
import '../khabis/khabis.css';
import './board.css';

const PERIODS = [['week', 'This week'], ['all', 'All time']];
const PEOPLE = [[false, 'All players'], [true, 'Friends']];
const CARDS = { 1: ['A', 'S'], 2: ['2', 'H'], 3: ['3', 'C'] };

function Pick({ label, options, value, onPick }) {
  const { t } = useLang();
  return (
    <div className="top-pick" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={String(id)} type="button" aria-pressed={id === value} onClick={() => onPick(id)}>{t(text)}</button>
      ))}
    </div>
  );
}

function lossesText(t, n) {
  return n === 1 ? t('1 loss') : t('{n} losses', { n });
}

function Podium({ rows }) {
  const { t, locale } = useLang();
  return (
    <ol className={`top-podium top-podium-${rows.length}`}>
      {rows.map((row, i) => {
        const [rank, suit] = CARDS[row.place];
        return (
          <li key={row.id ?? `${row.name}-${i}`} className={row.isMe ? 'top-mine' : ''}>
            <span className="top-corner" aria-hidden="true"><b className={`hk-ink-${suit}`}>{rank}</b><SuitIcon suit={suit} /></span>
            <span className="top-hidden">{t('Place {n}', { n: row.place })}</span>
            <Person row={row} />
            <strong>{winsText(t, row.wins)}</strong>
            <small>{lossesText(t, row.losses)}, {rateText(row.wins, row.losses, locale)}</small>
          </li>
        );
      })}
    </ol>
  );
}

function Standings({ rows, me }) {
  const { t, num, locale } = useLang();
  const apart = me?.place && !me.listed;
  if (rows.length === 0 && !apart) return null;
  const line = (row, who, key) => (
    <tr key={key} className={row.isMe || row === me ? 'top-me' : ''}>
      <td>{num(row.place)}</td>
      <th scope="row">{who}</th>
      <td>{num(row.wins)}</td>
      <td>{num(row.losses)}</td>
      <td>{rateText(row.wins, row.losses, locale)}</td>
    </tr>
  );
  return (
    <table className="top-table">
      <thead>
        <tr>
          <th scope="col"><span className="top-hidden">{t('Place')}</span></th>
          <th scope="col">{t('Player')}</th>
          <th scope="col">{t('Wins')}</th>
          <th scope="col">{t('Losses')}</th>
          <th scope="col">{t('Win rate')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => line(row, <Person row={row} />, row.id ?? `${row.name}-${i}`))}
        {apart && line(me, t('You'), 'me')}
      </tbody>
    </table>
  );
}

function Everyone({ data }) {
  const { t } = useLang();
  const { rows, me } = data;
  if (rows.length === 0 && !me) return <p className="top-empty">{t('Nobody is here yet. Win a game against someone who is signed in and you are first.')}</p>;
  const cards = rows.slice(0, 3);
  return (
    <>
      {cards.length > 0 && <Podium rows={cards} />}
      <Standings rows={rows.slice(3)} me={me && { ...me, listed: rows.some((row) => row.isMe) }} />
      {me?.hidden && <p className="hk-note">{t('You left the leaderboard in your settings, so you have no place here.')}</p>}
    </>
  );
}

function Friends({ rows }) {
  const { t, num } = useLang();
  if (rows.length === 0) return <p className="top-empty">{t('Nobody is here yet. Play a game with a friend while you are both signed in.')}</p>;
  return (
    <ul className="top-friends">
      {rows.map((row, i) => (
        <li key={row.id ?? `${row.name}-${i}`}>
          <Person row={row} />
          {row.won + row.lost > 0 && (
            <p className="top-score">
              <span><b className={row.won >= row.lost ? 'top-ahead' : ''}>{num(row.won)}</b><small>{t('You')}</small></span>
              <span><b className={row.lost >= row.won ? 'top-ahead' : ''}>{num(row.lost)}</b><small>{t('Friend')}</small></span>
            </p>
          )}
          {row.together > 0 && <p className="top-together">{t('Partners: won {won} of {n}', { won: row.togetherWon, n: row.together })}</p>}
        </li>
      ))}
    </ul>
  );
}

function Board({ state, friends }) {
  const { t, href } = useLang();
  const { data, error } = state;
  if (error?.data?.signIn) {
    return (
      <div className="top-empty">
        <p>{t('Sign in to see your score against each friend.')}</p>
        <button type="button" className="hk-btn hk-btn-main" onClick={() => signIn(href('/leaderboard'))}>{t('Sign in with Google')}</button>
      </div>
    );
  }
  if (error) return <p className="top-empty" role="alert">{t("The leaderboard couldn't load because the server isn't reachable. Try again in a minute.")}</p>;
  if (!data) return <p className="top-empty">{t('Loading the leaderboard...')}</p>;
  return friends ? <Friends rows={data.rows} /> : <Everyone data={data} />;
}

export default function TopPage() {
  const { t } = useLang();
  const [game, setGame] = useState(null);
  const [period, setPeriod] = useState('all');
  const [friends, setFriends] = useState(false);
  const shown = TOP_GAMES.find((g) => g.id === game) ?? TOP_GAMES[0];
  const state = useTop(game && `/top${friends ? '/friends' : ''}?game=${game}&period=${period}`);

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('game');
    setGame(TOP_GAMES.some((g) => g.id === asked) ? asked : TOP_GAMES[0].id);
  }, []);

  const pickGame = (id) => {
    setGame(id);
    window.history.replaceState(null, '', `${window.location.pathname}?game=${id}`);
  };

  return (
    <div className={`hk-lobby top-page ${shown.theme}`}>
      <div className="top-inner">
        <h1>{t('Leaderboard')}</h1>
        <nav className="top-games" aria-label={t('Games')}>
          {TOP_GAMES.map(({ id, name }) => (
            <button key={id} type="button" aria-pressed={id === shown.id} onClick={() => pickGame(id)}>{t(name)}</button>
          ))}
        </nav>
        <div className="top-filters">
          <Pick label={t('Players')} options={PEOPLE} value={friends} onPick={setFriends} />
          <Pick label={t('Time')} options={PERIODS} value={period} onPick={setPeriod} />
        </div>
        <section className="top-board" aria-live="polite"><Board state={state} friends={friends} /></section>
        <Recent game={game} />
        <p className="hk-note top-rule">
          {t('A game counts when at least 2 signed-in people play against each other. Bots can fill the other seats.')}
          {shown.id === 'tienlen' && ` ${t('In Tiến Lên every hand is a game.')}`}
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
