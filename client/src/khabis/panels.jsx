import { useEffect, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { SUITS, SUIT_NAMES } from '../hokm/cardArt.js';
import { buzz, playSound } from '../hokm/sound.js';
import { Timer, useSecondsLeft } from '../table/Timer.jsx';
import { seatAt } from './stage.js';
import { CARD_TEXTS, PLAIN_RANKS, cardText } from './texts.js';
import { CALL_SAFE_MS } from './timing.js';
import { othersIn, suitCounts } from './views.js';

export function Plate({ p, seat, view, spot, clock, target, onPick }) {
  const { t, num } = useLang();
  const mine = p === view.you;
  const active = view.turn === p && view.phase === 'play';
  const left = view.counts[p];
  const out = view.out.indexOf(p) + 1;
  const live = view.phase === 'play' && !out;
  const points = view.options.end !== 'last';
  let status = null;
  if (seat.away) status = t('away');
  else if (seat.idle) status = t('bot plays');
  else if (seat.isBot && !points) status = t('bot');
  const Tag = target ? 'button' : 'div';
  return (
    <Tag
      {...(target && { type: 'button', onClick: () => onPick(p) })}
      className={`kb-plate kb-at-${spot.name} ${active ? 'kb-active' : ''} ${target ? 'kb-target' : ''} ${out ? 'kb-gone' : ''} ${live && left === 1 ? 'kb-alone' : ''}`}
      style={{ left: spot.x, top: spot.y, maxWidth: spot.room }}
    >
      <span className="kb-who">
        <span className="kb-name">{mine ? t('You') : seat.name}</span>
        <span className="kb-row">
          {live && <span className="kb-count" role="img" aria-label={t('{n} cards left', { n: left })}>{num(left)}</span>}
          {status && <em>{status}</em>}
          {points && !status && <span className="kb-points">{t('{n} pts', { n: view.scores[p] })}</span>}
        </span>
      </span>
      {active && clock && <Timer deadline={clock.deadline} total={clock.budget} mine={mine} urgentAt={5} />}
      {out > 0 && <b className="kb-tag kb-tag-out">{t('Out: {n}', { n: out })}</b>}
    </Tag>
  );
}

export function Centre({ view, place }) {
  const { t, num } = useLang();
  if (!place || !['play', 'intro'].includes(view.phase)) return null;
  const { stock, pile, card } = place;
  const middle = (stock.x + pile.x) / 2;
  return (
    <>
      {view.suit && view.pile.at(-1)?.rank === 'J' && (
        <span className="kb-suit" key={view.suit} style={{ left: pile.x + card * 0.5, top: pile.y - card * 0.62 }} role="img" aria-label={t('Suit: {suit}', { suit: t(SUIT_NAMES[view.suit]) })}>
          <SuitIcon suit={view.suit} />
        </span>
      )}
      {view.due > 0 && (
        <span className="kb-due" key={`due${view.due}`} style={{ left: middle, top: pile.y + card * 0.82, '--heat': Math.min(1, view.due / 14) }} role="status" aria-label={t('{n} cards to take', { n: view.due })}>{num(`+${view.due}`)}</span>
      )}
    </>
  );
}

export function CardList({ options, playing }) {
  const { t } = useLang();
  return (
    <div className="hk-how">
      <h2>{t('What the cards do')}</h2>
      <ul className="kb-cards">
        {CARD_TEXTS.map(([rank]) => <li key={rank}><b>{rank}</b><span>{t(cardText(rank, options, playing))}</span></li>)}
      </ul>
      <p className="hk-note"><span dir="ltr">{PLAIN_RANKS.join(' ')}</span>: {t('Nothing special.')}</p>
    </div>
  );
}

export function TakBarg({ safeAt, onCall }) {
  const { t } = useLang();
  const [late, setLate] = useState(() => Date.now() >= safeAt);
  const [gone] = useState(() => Math.max(0, CALL_SAFE_MS - Math.max(0, safeAt - Date.now())));

  useEffect(() => {
    playSound('kb_hurry');
    buzz([90, 50, 90]);
  }, []);

  useEffect(() => {
    const left = safeAt - Date.now();
    setLate(left <= 0);
    if (left <= 0) return undefined;
    const timer = setTimeout(() => setLate(true), left);
    return () => clearTimeout(timer);
  }, [safeAt]);

  return (
    <button type="button" className={`kb-tak ${late ? 'kb-tak-late' : ''}`} onClick={onCall}>
      <strong>{t('Tak barg!')}</strong>
      <span>{late ? t('Quick, they can catch you now') : t('This is your last card. Tap now')}</span>
      {!late && <i aria-hidden="true" style={{ '--gone': `${-gone}ms`, '--time': `${CALL_SAFE_MS}ms` }} />}
    </button>
  );
}

export function CatchButton({ name, onCatch }) {
  const { t } = useLang();
  useEffect(() => {
    playSound('kb_chance');
    buzz(70);
  }, []);
  return (
    <button type="button" className="kb-tak kb-tak-catch" onClick={onCatch}>
      <strong>{t('Catch {name}!', { name })}</strong>
      <span>{t('Did not say "tak barg" on the last card')}</span>
    </button>
  );
}

export function SuitPicker({ hand, without, onPick, onClose }) {
  const { t, num } = useLang();
  const counts = suitCounts(hand, without);
  return (
    <>
      <button type="button" className="kb-shade" onClick={onClose} aria-label={t('Close')} />
      <div className="kb-picker" role="dialog" aria-label={t('Pick a suit')}>
        <p>{t('Pick a suit')}</p>
        <div className="kb-suits">
          {SUITS.map((suit) => (
            <button key={suit} type="button" onClick={() => onPick(suit)} aria-label={t('{suit}, you have {n}', { suit: t(SUIT_NAMES[suit]), n: counts[suit] })}>
              <SuitIcon suit={suit} />
              <b>{num(counts[suit])}</b>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function TargetPicker({ view, seats, pair, onPick, onClose }) {
  const { t, num } = useLang();
  const title = pair ? t('Who takes 2 cards?') : t('Who takes a card?');
  const near = othersIn(view).sort((a, b) => seatAt(a, view.you, view.players) - seatAt(b, view.you, view.players));
  return (
    <div className="kb-picker kb-targets" role="dialog" aria-label={title}>
      <p>{title}</p>
      <div>
        {near.map((p) => (
          <button key={p} type="button" onClick={() => onPick(p)}><span>{seats[p].name}</span><b>{num(view.counts[p])}</b></button>
        ))}
      </div>
      <button type="button" className="kb-back" onClick={onClose}>{t('Not this card')}</button>
    </div>
  );
}

export function Ranks({ view, seats }) {
  const { t, num } = useLang();
  const { order, points, before } = view.result;
  return (
    <ol className="kb-ranks">
      {order.map((p, i) => (
        <li key={p} className={p === view.you ? 'kb-rank-me' : ''} style={{ '--at': i }}>
          <b>{num(i + 1)}</b>
          <span>{p === view.you ? t('You') : seats[p].name}</span>
          {points && <small>{num(`${before[p]} + ${points[p]}`)}</small>}
          {points && <em>{num(view.scores[p])}</em>}
        </li>
      ))}
    </ol>
  );
}

export function titleOf(t, view, seats) {
  const { winner, order, matchOver } = view.result;
  const best = matchOver ? order[0] : winner;
  if (matchOver) return best === view.you ? t('You win the game!') : t('{name} wins the game', { name: seats[best].name });
  return best === view.you ? t('You win this hand!') : t('{name} wins this hand', { name: seats[best].name });
}

export function ResultNote({ view }) {
  const { t } = useLang();
  const { doubled, points } = view.result;
  if (!points) return null;
  return <p className="hk-note">{doubled ? t('Finished on a jack, so points count twice') : t('Fewest points is best')}</p>;
}

export function Result({ view, seats, nextAt, ready, onNext, onLeave }) {
  const { t, num } = useLang();
  const left = useSecondsLeft(nextAt);
  const { matchOver, winner, order } = view.result;
  const won = (matchOver ? order[0] : winner) === view.you;
  const title = titleOf(t, view, seats);
  return (
    <div className={`hk-result kb-result ${won ? 'hk-result-won' : ''}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <ResultNote view={view} />
      <Ranks view={view} seats={seats} />
      <button type="button" className="hk-btn hk-btn-main" disabled={ready} onClick={onNext}>
        {ready ? t('Waiting for the others') : matchOver ? t('Play again') : t('Next hand')}
        {left > 0 && ` (${num(left)})`}
      </button>
      <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>
    </div>
  );
}

export function Paused({ paused, you, seats, onResume, onLeave }) {
  const { t, num } = useLang();
  const { until, endsAt, by } = paused;
  const left = useSecondsLeft(until ?? endsAt);
  useEffect(() => {
    if (until && left > 0) playSound('tick');
  }, [until, left]);
  if (until) return <p className="hk-countdown" key={left} role="status">{left ? num(left) : ''}</p>;
  return (
    <div className="hk-veil">
      <div className="hk-result" role="dialog" aria-label={t('Paused')}>
        <h2>{t('Paused')}</h2>
        <p className="hk-note">{by === you ? t(endsAt ? 'You paused the game.' : 'You paused the game. Take your time.') : t('{name} paused the game', { name: seats[by].name })}</p>
        {left !== null && <p className="hk-note">{t('The game goes on in {n} seconds.', { n: left })}</p>}
        <button type="button" className="hk-btn hk-btn-main" onClick={onResume}>{t('Resume')}</button>
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>
      </div>
    </div>
  );
}

export function ResetVote({ vote, seats, you, onAgree, onRefuse }) {
  const { t, num } = useLang();
  const left = useSecondsLeft(vote.endsAt);
  const agreed = vote.agreed.includes(you);
  const voters = seats.filter((s, p) => vote.agreed.includes(p) || (!s.isBot && !s.away && !s.idle)).length;
  const title = agreed ? t('Waiting for the others') : t('{name} wants to reset this hand', { name: seats[vote.by].name });
  return (
    <div className="hk-veil">
      <div className="hk-result hk-vote" role="alertdialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="hk-note">{agreed ? t('{n} of {m} agreed. Everyone has to.', { n: vote.agreed.length, m: voters }) : t('The cards are dealt again. The score stays.')}</p>
        {!agreed && <button type="button" className="hk-btn hk-btn-main" onClick={onAgree}>{t('Reset')}</button>}
        <button type="button" className="hk-btn" onClick={onRefuse}>{agreed ? t('Cancel') : t('Keep playing')}{left !== null && ` (${num(left)})`}</button>
      </div>
    </div>
  );
}
