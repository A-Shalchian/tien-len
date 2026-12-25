import { useEffect, useMemo, useState } from 'react';
import { hokmPoints, hokmSides, hokmTally } from '../utils/hokmScoring.js';
import { useLang } from '../i18n/index.jsx';
import { PlayerNote, SaveBar, Toggle, useRecorder } from './Parts.jsx';
import { GameDetail } from './Sheet.jsx';

const WIN_MS = 3200;

function sideName(t, side) {
  return side.length === 2 ? t('{a} and {b}', { a: side[0], b: side[1] }) : side[0];
}

function MatchWon({ win, onClose }) {
  const { t } = useLang();
  useEffect(() => {
    const timer = setTimeout(onClose, WIN_MS);
    return () => clearTimeout(timer);
  }, [onClose]);
  return (
    <button type="button" className={`tk-won tk-side-${win.side}`} onClick={onClose}>
      <span className="tk-won-name">{win.names.map((name) => <span key={name}>{name}</span>)}</span>
      <span>{t('won the match {score}', { score: win.score })}</span>
    </button>
  );
}

export function HokmBoard({ session, links, canRecord, onRecord }) {
  const { t, num } = useLang();
  const { rules } = session;
  const { sides, score } = useMemo(() => hokmTally(session), [session]);
  const [won, setWon] = useState(null);
  const [kot, setKot] = useState(false);
  const [win, setWin] = useState(null);
  const clear = () => {
    setWon(null);
    setKot(false);
    recorder.setError(null);
  };
  const recorder = useRecorder(onRecord, () => clear());

  const points = hokmPoints({ kot }, rules);
  const next = won === null ? score : score.map((n, i) => n + (i === won ? points : 0));
  const winsMatch = won !== null && next[won] >= rules.target;

  const save = async () => {
    const finished = winsMatch && { side: won, names: sides[won], score: `${next[won]}-${next[1 - won]}` };
    if (await recorder.save({ winners: sides[won], kot }) && finished) setWin(finished);
  };

  return (
    <section className="tk-duel" aria-label={t('Score')}>
      <div className="tk-halves">
        {sides.map((side, i) => {
          const Half = canRecord ? 'button' : 'div';
          return (
            <div key={i} className={`tk-half tk-side-${i}`} data-won={won === i || undefined} data-lost={won === 1 - i || undefined}>
              <Half {...(canRecord && { type: 'button', 'aria-pressed': won === i, onClick: () => setWon(won === i ? null : i) })} className="tk-half-tap">
                <span className="tk-half-names">{side.map((name) => <span key={name}>{name}</span>)}</span>
                <span className="tk-big" key={score[i]}>{num(score[i])}</span>
                <span className="tk-slots" aria-hidden="true">
                  {Array.from({ length: rules.target }, (_, n) => (
                    <i key={n} data-on={n < score[i] || undefined} data-next={(n >= score[i] && n < next[i]) || undefined} />
                  ))}
                </span>
              </Half>
              <span className="tk-half-links">
                {side.map((name) => <PlayerNote key={name} link={links[name]} />)}
              </span>
            </div>
          );
        })}
        {win && <MatchWon win={win} onClose={() => setWin(null)} />}
      </div>
      {canRecord && won === null && (
        <p className="tk-prompt">{t('Tap the side that won the hand')}</p>
      )}
      {won !== null && (
        <SaveBar busy={recorder.busy} label={t('Save hand')} onSave={save} onClear={clear}>
          <Toggle on={kot} onChange={setKot}>{t('Kot, 7 to 0')}</Toggle>
          <b>{winsMatch ? t('Wins the match {score}', { score: `${next[won]}-${next[1 - won]}` }) : num(`+${points}`)}</b>
        </SaveBar>
      )}
      {recorder.error && <p className="tk-error" role="alert">{t(recorder.error)}</p>}
    </section>
  );
}

function byMatch(games, after) {
  const matches = [[]];
  games.forEach((game, i) => {
    matches.at(-1).push({ game, n: i + 1 });
    if (after[game.id].wonMatch) matches.push([]);
  });
  if (matches.at(-1).length === 0) matches.pop();
  return matches;
}

export function HokmSheet({ session, onRemove }) {
  const { t, num } = useLang();
  const { sides, after } = useMemo(() => hokmTally(session), [session]);
  const [open, setOpen] = useState(null);
  const matches = byMatch(session.games, after).map((hands, i) => ({ hands, n: i + 1 })).reverse();
  return (
    <ol className="tk-matches">
      {matches.map(({ hands, n }) => {
        const { score, wonMatch } = after[hands.at(-1).game.id];
        const winner = score[0] > score[1] ? 0 : 1;
        const shown = hands.find(({ game }) => game.id === open);
        return (
          <li key={n}>
            <div className="tk-match-head">
              <h3>{t('Match {n}', { n })}</h3>
              <span>{wonMatch ? t('{name} won', { name: sideName(t, sides[winner]) }) : t('Being played')}</span>
              <b><i className="tk-ink-0">{num(score[0])}</i>-<i className="tk-ink-1">{num(score[1])}</i></b>
            </div>
            <div className="tk-hands">
              {hands.map(({ game, n: hand }) => {
                const side = sides[0].includes(game.winners[0]) ? 0 : 1;
                const label = t('Hand {n}, {name}', { n: hand, name: sideName(t, sides[side]) }) + (game.kot ? `, ${t('Kot')}` : '');
                return (
                  <button
                    key={game.id}
                    type="button"
                    className={`tk-hand tk-side-${side}`}
                    data-kot={game.kot || undefined}
                    data-pending={game.pending || undefined}
                    aria-label={label}
                    aria-expanded={open === game.id}
                    onClick={() => setOpen(open === game.id ? null : game.id)}
                  >
                    {game.kot ? t('Kot') : ''}
                  </button>
                );
              })}
            </div>
            {shown && (
              <GameDetail key={open} game={shown.game} title={t('Hand {n}', { n: shown.n })} onRemove={onRemove}>
                {sideName(t, shown.game.winners)} {num(`+${hokmPoints(shown.game, shown.game.rules || session.rules)}`)}
                {shown.game.kot && `, ${t('Kot')}`}
              </GameDetail>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function HokmStats({ session }) {
  const { t, num } = useLang();
  const { sides, matches, hands, kots } = useMemo(() => hokmTally(session), [session]);
  return (
    <table className="tk-table">
      <thead>
        <tr><th />{sides.map((side, i) => <th key={i}>{side.join(t(', '))}</th>)}</tr>
      </thead>
      <tbody>
        {[['Matches', matches], ['Hands won', hands], ['Kots', kots]].map(([label, values]) => (
          <tr key={label}><th scope="row">{t(label)}</th><td>{num(values[0])}</td><td>{num(values[1])}</td></tr>
        ))}
      </tbody>
    </table>
  );
}
