import { useLang } from '../i18n/index.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { SUIT_NAMES } from '../hokm/cardArt.js';

export const MOMENT_MS = { seven: 1500, pay: 1300, suit: 1000, last: 1500, caught: 1500, out: 1200, turn: 1200, hand: 1700, small: 2000 };

const small = (event, rank) => ({ ...event, t: 'small', of: event.t, rank });

export function momentOf(event, options) {
  if (event.t === 'seven') return event.due > 2 ? event : small(event, '7');
  if (event.t === 'draw') return event.n > 1 ? small(event, '+') : null;
  if (event.t === 'skip') return small(event, 'A');
  if (event.t === 'again') return small(event, '8');
  if (event.t === 'give') return event.n > 0 ? small(event, '2') : null;
  if (event.t === 'pay') return event.n > 2 ? event : null;
  if (event.t === 'call') return { t: 'last', p: event.p, said: true };
  if (event.t === 'play') return event.left === 1 && !event.more && options.call === 'off' ? { t: 'last', p: event.p } : null;
  return ['suit', 'caught', 'out', 'turn', 'hand'].includes(event.t) ? event : null;
}

function news(t, m, you, name) {
  if (m.of === 'seven') return m.to === you ? t('You take {n} cards or play a 7', { n: m.due }) : t('{name} takes {n} cards or plays a 7', { name: name(m.to), n: m.due });
  if (m.of === 'draw' && m.plays) return m.p === you ? t('You took {n} cards until one fit', { n: m.n }) : t('{name} took {n} cards until one fit', { name: name(m.p), n: m.n });
  if (m.of === 'draw') return m.p === you ? t('You took {n} cards', { n: m.n }) : t('{name} took {n} cards', { name: name(m.p), n: m.n });
  if (m.of === 'skip') return m.skipped === you ? t('You miss a turn') : t('{name} misses a turn', { name: name(m.skipped) });
  if (m.of === 'again') return m.p === you ? t('You play again') : t('{name} plays again', { name: name(m.p) });
  if (m.from === 'deck' && m.n > 1) return m.to === you ? t('You take {n} cards', { n: m.n }) : t('{name} takes {n} cards', { name: name(m.to), n: m.n });
  if (m.from === 'deck') return m.to === you ? t('You take 1 card') : t('{name} takes 1 card', { name: name(m.to) });
  if (m.to === you) return t('{name} gives you 1 card', { name: name(m.p) });
  return m.p === you ? t('You give {name} 1 card', { name: name(m.to) }) : t('{name} gives {other} 1 card', { name: name(m.p), other: name(m.to) });
}

function words(t, m, you, name) {
  const mine = m.p === you;
  if (m.t === 'seven') return [t(m.double ? 'Two 7s!' : 'Passed on!'), m.to === you ? t('You take {n} cards or play a 7', { n: m.due }) : t('{name} takes {n} cards or plays a 7', { name: name(m.to), n: m.due })];
  if (m.t === 'pay') return [t('+{n} cards', { n: m.n }), mine ? t('You took them all') : t('{name} took them all', { name: name(m.p) })];
  if (m.t === 'last') return [t(m.said ? 'Tak barg!' : 'Last card!'), mine ? t('You have 1 card left') : t('{name} has 1 card left', { name: name(m.p) })];
  if (m.t === 'caught') return [t('Caught!'), mine ? t('You forgot to say "tak barg". Take 1.') : m.by === you ? t('You caught {name}. They take 1 card.', { name: name(m.p) }) : t('{name} forgot to say "tak barg" and takes 1', { name: name(m.p) })];
  if (m.t === 'out') return [t('Out of cards!'), mine ? t('You finished') : t('{name} finished', { name: name(m.p) })];
  if (m.t === 'turn') return [t('Turn around!'), m.two ? t('With 2 players that changes nothing') : null];
  if (m.t === 'suit') return [t(SUIT_NAMES[m.suit]), mine ? null : t('{name} picked the suit', { name: name(m.p) })];
  return [m.winner === you ? t('You are out of cards!') : t('{name} is out of cards!', { name: name(m.winner) }), m.doubled ? t('Finished on a jack, so points count twice') : null];
}

export default function Moment({ moment, you, name, place }) {
  const { t, num } = useLang();
  if (moment.t === 'small') {
    if (!place) return null;
    return <p className="kb-news" role="status" style={{ top: place.pile.y - place.card * 1.02 }}><b>{moment.rank}</b><span>{news(t, moment, you, name)}</span></p>;
  }
  const [title, line] = words(t, moment, you, name);
  return (
    <div className={`kb-moment kb-moment-${moment.t}`} role="status" style={{ '--heat': Math.min(1, (moment.due ?? moment.n ?? 0) / 14) }}>
      {['seven', 'pay'].includes(moment.t) && <i className="kb-blast" aria-hidden="true" />}
      {moment.t === 'seven' && <b className="kb-huge">{num(`+${moment.due}`)}</b>}
      {moment.t === 'last' && <b className="kb-one" aria-hidden="true">{num(1)}</b>}
      {moment.t === 'suit' && <SuitIcon suit={moment.suit} />}
      {moment.t === 'turn' && <svg className="kb-around" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11a8 8 0 0 1 14-5l2 2M20 3v5h-5M20 13a8 8 0 0 1-14 5l-2-2M4 21v-5h5" /></svg>}
      <strong>{title}</strong>
      {line && <span className="kb-line">{line}</span>}
    </div>
  );
}
