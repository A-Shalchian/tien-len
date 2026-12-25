import { useLang } from '../i18n/index.jsx';
import { SUIT_NAMES } from '../hokm/cardArt.js';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { Timer, useSecondsLeft } from '../table/Timer.jsx';
import { SUR_POINTS, sideOf, sidesIn } from './rules.js';
import { partnerOf, sideName } from './names.js';
import { TURN_MS } from './timing.js';

const SHIFT = { start: '0', middle: '-50%', end: '-100%' };
const ROWS = [
  ['Most clubs', (row) => row.clubPoints, (row) => row.clubs],
  ['10♦', (row) => row.ten],
  ['2♣', (row) => row.two],
  ['Aces', (row) => row.aces],
  ['Jacks', (row) => row.jacks],
  ['Surs', (row) => row.surs * SUR_POINTS, (row) => row.surs],
];

export const cardName = (card, t) => t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) });

export function Plate({ seat, view, p, spot, watching, deadline, budget }) {
  const { t, num } = useLang();
  const mine = !watching && p === view.you;
  const active = view.turn === p;
  const side = sideOf(p, view.players);
  const teams = view.players === 4;
  const surs = view.surs?.side === side ? view.surs.count : 0;
  const { x, y, at, room } = spot;
  const narrow = room < 150;
  let status = null;
  if (seat.away) status = t('away');
  else if (teams && !watching && !narrow && p === partnerOf(view.you)) status = t('partner');
  const team = teams ? (side === (watching ? 0 : sideOf(view.you, 4)) ? 'ps-ours' : 'ps-theirs') : '';
  return (
    <div className={`hk-plate ps-plate ${active ? 'hk-active' : ''} ${team} ${narrow ? 'ps-narrow' : ''}`} style={{ left: x, top: y, maxWidth: room, transform: `translate(${SHIFT[at]}, -50%)` }}>
      <div className="ps-who">
        <span className="hk-name"><span>{mine ? t('You') : seat.name}</span>{status && <em>{status}</em>}</span>
        <span className="ps-row">
          <b role="img" aria-label={t('{n} points', { n: view.scores[side] })}>{num(view.scores[side])}</b>
          {surs > 0 && <span className="ps-surs" key={surs}>{narrow ? num(`+${surs * SUR_POINTS}`) : surs === 1 ? t('1 sur') : t('{n} surs', { n: surs })}</span>}
        </span>
      </div>
      {active && <Timer deadline={deadline} total={budget || TURN_MS} mine={mine} urgentAt={5} />}
    </div>
  );
}

export function MiniCard({ card }) {
  return <span className="ps-mini"><b className={`hk-ink-${card.suit}`}>{card.rank}</b><SuitIcon suit={card.suit} /></span>;
}

export function Count({ view, seats, you }) {
  const { t, num } = useLang();
  const { rows } = view.result;
  const sides = Array.from({ length: sidesIn(view.players) }, (_, side) => side);
  const best = Math.max(...rows.map((row) => row.total));
  if (you !== null) sides.sort((a, b) => (b === sideOf(you, view.players)) - (a === sideOf(you, view.players)));
  return (
    <table className="ps-count">
      <thead>
        <tr><td />{sides.map((side) => <th key={side} scope="col"><span>{sideName(t, { side, seats, you })}</span></th>)}</tr>
      </thead>
      <tbody>
        {ROWS.map(([name, points, amount], i) => (
          <tr key={name} style={{ '--at': i }}>
            <th scope="row">{t(name)}</th>
            {sides.map((side) => {
              const got = points(rows[side]);
              const many = amount?.(rows[side]);
              return <td key={side} className={got > 0 ? 'ps-got' : ''}>{many > 0 && <small>{num(many)}</small>}{num(got)}</td>;
            })}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr style={{ '--at': 6 }}><th scope="row">{t('This hand')}</th>{sides.map((side) => <td key={side} className={rows[side].total === best ? 'ps-best' : ''}>{num(`+${rows[side].total}`)}</td>)}</tr>
        <tr style={{ '--at': 7 }}><th scope="row">{t('Score')}</th>{sides.map((side) => <td key={side}>{num(view.scores[side])}</td>)}</tr>
      </tfoot>
    </table>
  );
}

export function resultTitle(t, { view, seats, you }) {
  const { result, players } = view;
  if (view.phase === 'matchOver') {
    if (you !== null && result.winner === sideOf(you, players)) return players === 4 ? t('Your team won the match') : t('You won the match');
    if (players === 4) return t('{name} won the match', { name: t('{a} and {b}', { a: seats[result.winner].name, b: seats[result.winner + 2].name }) });
    return t('{name} won the match', { name: seats[result.winner].name });
  }
  return result.tied ? t('Tied at the top. One more hand') : t('Points in this hand');
}

export function Result({ view, seats, deadline, onReady, onLeave }) {
  const { t, num } = useLang();
  const left = useSecondsLeft(deadline);
  const over = view.phase === 'matchOver';
  const won = over && view.result.winner === sideOf(view.you, view.players);
  const title = resultTitle(t, { view, seats, you: view.you });
  const { ready } = seats[view.you];
  return (
    <div className={`hk-result ps-result ${won ? 'hk-result-won' : ''}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <Count view={view} seats={seats} you={view.you} />
      <button type="button" className="hk-btn hk-btn-main" disabled={ready} onClick={onReady}>
        {ready ? t('Waiting for the others') : over ? t('Play again') : t('Next hand')}
        {left !== null && !over && ` (${num(left)})`}
      </button>
      {over && <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>}
    </div>
  );
}

export function ResetVote({ vote, seats, you, onAgree, onRefuse }) {
  const { t, num } = useLang();
  const left = useSecondsLeft(vote.endsAt);
  const mine = vote.agreed.includes(you);
  const { name } = seats[vote.by];
  const title = mine ? t('Waiting for the others') : t('{name} wants to reset this hand', { name });
  const voters = seats.filter((s, p) => vote.agreed.includes(p) || (!s.isBot && !s.away)).length;
  return (
    <div className="hk-veil">
      <div className="hk-result hk-vote" role="alertdialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="hk-note">{mine ? t('{n} of {m} agreed. Everyone has to.', { n: vote.agreed.length, m: voters }) : t('The cards are dealt again. The score stays.')}</p>
        {!mine && <button type="button" className="hk-btn hk-btn-main" onClick={onAgree}>{t('Reset')}</button>}
        <button type="button" className="hk-btn" onClick={onRefuse}>{mine ? t('Cancel') : t('Keep playing')}{left !== null && ` (${num(left)})`}</button>
      </div>
    </div>
  );
}
