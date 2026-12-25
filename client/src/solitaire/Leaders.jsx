import { useLang } from '../i18n/index.jsx';
import { lasted } from './time.jsx';

function Person({ row }) {
  const face = row.image
    ? <img src={row.image} alt="" width="32" height="32" referrerPolicy="no-referrer" />
    : <i aria-hidden="true">{[...row.name][0]}</i>;
  const name = <bdi>{row.name}</bdi>;
  return (
    <>
      {face}
      {row.id ? <a href={`/u/${row.id}`} rel="nofollow">{name}</a> : <span>{name}</span>}
    </>
  );
}

export default function Leaders({ info }) {
  const { t, num } = useLang();
  const { board, yesterday, me } = info;
  const listed = board.some((row) => row.isMe);
  const result = (row) => (
    <strong>
      <b>{num(lasted(row.seconds))}</b>
      <small>{t('{n} moves', { n: row.moves })}</small>
    </strong>
  );
  return (
    <section className="sol-card">
      <h2 className="sol-heading">{t("Today's leaderboard")}</h2>
      {board.length === 0 && <p className="hk-note">{t('Nobody has finished it yet. You could be first.')}</p>}
      {board.length > 0 && (
        <ol className="sol-board">
          {board.map((row, i) => (
            <li key={`${row.name}-${i}`} className={row.isMe ? 'sol-me' : ''}>
              <em>{num(i + 1)}</em>
              <Person row={row} />
              {result(row)}
            </li>
          ))}
          {me?.win?.place && !listed && (
            <li className="sol-me sol-apart">
              <em>{num(me.win.place)}</em>
              <span>{t('You')}</span>
              {result(me.win)}
            </li>
          )}
        </ol>
      )}
      {me?.hidden && <p className="hk-note">{t('You left the leaderboard in your settings, so you have no place here.')}</p>}
      {yesterday && (
        <div className="sol-yesterday">
          <p className="hk-label">{t("Yesterday's winner")}</p>
          <p className="sol-winner"><Person row={yesterday} />{result(yesterday)}</p>
        </div>
      )}
    </section>
  );
}
