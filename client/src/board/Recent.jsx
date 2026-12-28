import { Fragment } from 'react';
import { useLang } from '../i18n/index.jsx';
import { formatDateTime } from '../i18n/describe.js';
import { useTop } from './useTop.js';

function Seat({ player }) {
  const { t } = useLang();
  if (player.kind === 'bot') return <span className="top-nobody">{t('Bot')}</span>;
  if (player.kind === 'guest') return <span className="top-nobody">{t('Guest')}</span>;
  if (player.kind === 'hidden') return <span className="top-nobody">{t('Hidden player')}</span>;
  if (player.kind === 'deleted') return <span className="top-nobody">{t('Deleted player')}</span>;
  const name = <bdi className={player.isMe ? 'top-self' : ''}>{player.name}</bdi>;
  return player.id ? <a href={`/u/${player.id}`} rel="nofollow">{name}</a> : name;
}

function Side({ side }) {
  const { t, num } = useLang();
  return (
    <div className={`top-side ${side.won ? 'top-side-won' : ''}`}>
      <p>{side.players.map((player, i) => <Fragment key={i}>{i > 0 && ' + '}<Seat player={player} /></Fragment>)}</p>
      {side.won && <span className="top-won">{t('Won')}</span>}
      {side.score !== null && <b>{num(side.score)}</b>}
    </div>
  );
}

export default function Recent({ game }) {
  const { t, locale } = useLang();
  const { data, error } = useTop(game && `/top/recent?game=${game}`);
  if (error) return null;
  return (
    <section className="top-recent" aria-labelledby="recent-title">
      <h2 id="recent-title">{t('Recent games')}</h2>
      {!data && <p className="hk-note">{t('Loading...')}</p>}
      {data?.rows.length === 0 && <p className="hk-note">{t('No games yet.')}</p>}
      {data?.rows.length > 0 && (
        <ul>
          {data.rows.map((row, i) => (
            <li key={`${row.at}-${i}`}>
              {row.sides.map((side, p) => <Side key={p} side={side} />)}
              <time dateTime={row.at}>{formatDateTime(locale, row.at, true)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
