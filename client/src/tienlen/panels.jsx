import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { chopText, placeName, stuckLastText } from '../i18n/describe.js';
import { formatDelta } from '../utils/scoring.js';
import { playSound } from '../hokm/sound.js';
import { Timer, useSecondsLeft } from '../table/Timer.jsx';
import { INSTANT_WINS } from './Moment.jsx';

const COUNT_MS = 900;
const tone = (n) => (n > 0 ? 'tl-up' : n < 0 ? 'tl-down' : '');

function useCount(value) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return undefined;
    }
    const began = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const part = Math.min(1, (now - began) / COUNT_MS);
      setShown(Math.round(start + (value - start) * part));
      if (part < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

export function Plate({ seat, view, place, deadline, gain, showCount, style }) {
  const { t, num } = useLang();
  const { id } = seat;
  const mine = id === view.you;
  const chips = useCount(view.balances[id] ?? 0);
  const active = view.turn === id;
  const finished = view.phase === 'over' && view.result?.data.instantWin ? 0 : view.finished.indexOf(id) + 1;
  const passed = view.passed.includes(id) && !finished;
  const left = view.counts[id];
  let status = null;
  if (seat.away) status = t('away');
  else if (seat.idle) status = t('bot plays');
  else if (seat.isBot) status = t('bot');
  return (
    <div className={`hk-plate hk-plate-${place} tl-plate ${active ? 'hk-active' : ''} ${passed || finished ? 'tl-out' : ''}`} style={style} data-seat={id}>
      <div className="tl-who">
        <span className="hk-name">
          <span>{mine ? t('You') : seat.name}</span>
          {status && <em>{status}</em>}
        </span>
        <span className="tl-row">
          <span className="tl-chips"><i aria-hidden="true" />{num(chips)}</span>
          {!mine && showCount && left > 0 && <span className={`tl-count ${left === 1 ? 'tl-last' : ''}`} role="img" aria-label={t('{n} cards left', { n: left })}>{num(left)}</span>}
        </span>
      </div>
      {active && <Timer deadline={deadline} total={view.turnMs} mine={mine} urgentAt={5} />}
      {finished > 0 && !gain && <b className="tl-tag tl-tag-place">{placeName(t, finished)}</b>}
      {passed && <b className="tl-tag">{t('Passed')}</b>}
      {Boolean(gain) && <b className={`tl-gain ${tone(gain)}`}>{num(formatDelta(gain))}</b>}
    </div>
  );
}

function handEvents(t, data, name) {
  const events = [];
  if (data.threeSpadeWin) events.push(t('{name} finished with the 3♠', { name: name(data.order[0]) }));
  if (data.stuckLast) events.push(stuckLastText(t, { order: data.order.map(name), stuckLast: data.stuckLast }));
  for (const id of data.cong) events.push(t('{name} never played a card (cóng)', { name: name(id) }));
  for (const chop of data.chops) events.push(chopText(t, { ...chop, by: name(chop.by), victim: name(chop.victim) }));
  return events;
}

export const winnerOf = ({ data }) => data.instantWin || data.order[0];

export function Ranks({ view, total }) {
  const { t, num } = useLang();
  const { result, you } = view;
  const { data } = result;
  const name = (id) => (id === you ? t('You') : result.nicknames[id] || t('Player'));
  const winner = winnerOf(result);
  const ids = data.instantWin ? [winner, ...view.players.filter((id) => id !== winner)] : data.order;
  const events = handEvents(t, data, name);
  return (
    <>
      {data.instantWin && <p className="hk-note">{t('Instant win: {type}', { type: t(INSTANT_WINS[result.instantWinType]) })}</p>}
      {total}
      <ol className="tl-ranks">
        {ids.map((id, i) => (
          <li key={id} className={id === you ? 'tl-rank-me' : ''} style={{ '--at': i }}>
            <b>{data.instantWin && i > 0 ? '-' : placeName(t, i + 1)}</b>
            <span>{name(id)}</span>
            <small>{t('{n} pts', { n: formatDelta(result.points[id]) })}</small>
            <em className={tone(result.chips[id])}>{num(formatDelta(result.chips[id]))}</em>
          </li>
        ))}
      </ol>
      {events.length > 0 && <ul className="tl-events">{events.map((e) => <li key={e}>{e}</li>)}</ul>}
    </>
  );
}

export function Result({ view, nextAt, ready, onNext, onLeave }) {
  const { t, num } = useLang();
  const secondsLeft = useSecondsLeft(nextAt);
  const { result, you } = view;
  const winner = winnerOf(result);
  const won = winner === you;
  const mine = result.chips[you] ?? 0;
  const broke = !view.ranked && view.balances[you] <= 0;
  const title = won ? t('You win!') : t('{name} wins', { name: result.nicknames[winner] || t('Player') });
  return (
    <div className={`hk-result tl-result ${won ? 'hk-result-won' : ''}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <Ranks view={view} total={<p className={`tl-total ${tone(mine)}`}>{t('{chips} chips', { chips: formatDelta(mine) })}</p>} />
      {broke && !ready && <p className="hk-note">{t('You are out of chips.')}</p>}
      <button type="button" className="hk-btn hk-btn-main" disabled={ready} onClick={onNext}>
        {ready ? t('Waiting for the others') : broke ? t('Buy back in for 1,000') : t('Next hand')}
        {secondsLeft > 0 && ` (${num(secondsLeft)})`}
      </button>
      <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>
    </div>
  );
}

export function Paused({ paused, you, onResume, onLeave }) {
  const { t, num } = useLang();
  const { until, endsAt } = paused;
  const left = useSecondsLeft(until ?? endsAt);
  useEffect(() => {
    if (until && left > 0) playSound('tick');
  }, [until, left]);
  if (until) return <p className="hk-countdown" key={left} role="status">{left ? num(left) : ''}</p>;
  return (
    <div className="hk-veil">
      <div className="hk-result" role="dialog" aria-label={t('Paused')}>
        <h2>{t('Paused')}</h2>
        <p className="hk-note">{paused.by === you ? t(endsAt ? 'You paused the game.' : 'You paused the game. Take your time.') : t('{name} paused the game', { name: paused.name })}</p>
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
  const voters = Object.values(seats).filter((s) => vote.agreed.includes(s.id) || (!s.isBot && !s.away && !s.idle)).length;
  const title = agreed ? t('Waiting for the others') : t('{name} wants to reset this hand', { name: vote.name });
  return (
    <div className="hk-veil">
      <div className="hk-result hk-vote" role="alertdialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="hk-note">{agreed ? t('{n} of {m} agreed. Everyone has to.', { n: vote.agreed.length, m: voters }) : t('The cards are dealt again. No chips move.')}</p>
        {!agreed && <button type="button" className="hk-btn hk-btn-main" onClick={onAgree}>{t('Reset')}</button>}
        <button type="button" className="hk-btn" onClick={onRefuse}>{agreed ? t('Cancel') : t('Keep playing')}{left !== null && ` (${num(left)})`}</button>
      </div>
    </div>
  );
}

export function Ask({ title, note, yes, no, onYes, onNo, low }) {
  return (
    <div className={`hk-result ${low ? 'hk-vote' : ''}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      {note && <p className="hk-note">{note}</p>}
      <button type="button" className="hk-btn hk-btn-main" onClick={onYes}>{yes}</button>
      {no && <button type="button" className="hk-btn hk-btn-quiet" onClick={onNo}>{no}</button>}
    </div>
  );
}
