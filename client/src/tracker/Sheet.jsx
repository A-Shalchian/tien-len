import { Fragment, useState } from 'react';
import { gameDeltas, formatDelta } from '../utils/scoring.js';
import { gameEvents, placeName } from '../i18n/describe.js';
import { useLang } from '../i18n/index.jsx';
import { TwoTap } from './Parts.jsx';

export function GameDetail({ game, title, onRemove, children }) {
  const { t, locale } = useLang();
  const at = new Date(game.at).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <div className="tk-detail">
      <div>
        <b>{title}</b> <span>{at}</span>
        {game.pending && <span className="tk-pending">{t('Not synced')}</span>}
        <p>{children}</p>
      </div>
      {onRemove && (
        <TwoTap className="tk-undo" ask={t('Tap again to undo')} onConfirm={() => onRemove(game)}>{t('Undo')}</TwoTap>
      )}
    </div>
  );
}

const placeIn = (game, name) => (game.instantWin ? Number(name === game.instantWin) : game.order.indexOf(name) + 1);

export function ScoreSheet({ session, totals, onRemove }) {
  const { t, num } = useLang();
  const [open, setOpen] = useState(null);
  const { players, rules } = session;
  const games = session.games.map((game, i) => ({ game, n: i + 1 })).reverse();
  return (
    <div className="tk-sheet-scroll">
      <table className="tk-sheet">
        <thead>
          <tr>
            <th aria-label={t('Game')} />
            {players.map((p) => <th key={p} scope="col">{p}</th>)}
          </tr>
          <tr className="tk-sheet-total">
            <th scope="row">{t('Total')}</th>
            {players.map((p) => <td key={p}>{num(formatDelta(totals[p]))}</td>)}
          </tr>
        </thead>
        <tbody>
          {games.map(({ game, n }) => {
            const deltas = gameDeltas(game, players, game.rules || rules);
            const events = gameEvents(t, game);
            const shown = open === game.id;
            return (
              <Fragment key={game.id}>
                <tr data-open={shown || undefined} data-pending={game.pending || undefined} onClick={() => setOpen(shown ? null : game.id)}>
                  <th scope="row">
                    <button type="button" aria-expanded={shown} aria-label={t('Game {n}', { n })}>{num(n)}{events.length > 0 && <i>*</i>}</button>
                  </th>
                  {players.map((p) => (
                    <td key={p} data-win={placeIn(game, p) === 1 || undefined}><span>{num(formatDelta(deltas[p]))}</span></td>
                  ))}
                </tr>
                {shown && (
                  <tr className="tk-sheet-detail">
                    <td colSpan={players.length + 1}>
                      <GameDetail game={game} title={t('Game {n}', { n })} onRemove={onRemove}>
                        {!game.instantWin && game.order.map((p, i) => `${placeName(t, i + 1)} \u2068${p}\u2069`).join(t(', '))}
                        {events.map((line) => <span key={line}>{line}</span>)}
                      </GameDetail>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
