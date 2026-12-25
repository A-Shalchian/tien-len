import { useLang } from '../i18n/index.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { SUIT_NAMES } from '../hokm/cardArt.js';

export const MOMENT_MS = { seven: 1500, pay: 1300, suit: 1000, last: 1200, caught: 1500, out: 1200, turn: 950, hand: 1700 };

export function momentOf(event, options) {
  if (event.t === 'seven') return event.due > 2 ? event : null;
  if (event.t === 'pay') return event.n > 2 ? event : null;
  if (event.t === 'call') return { t: 'last', p: event.p };
  if (event.t === 'play') return event.left === 1 && options.call === 'off' ? { t: 'last', p: event.p } : null;
  return ['suit', 'caught', 'out', 'turn', 'hand'].includes(event.t) ? event : null;
}

function words(t, m, you, name) {
  const mine = m.p === you;
  if (m.t === 'seven') return [t('Passed on!'), m.to === you ? t('You take {n} cards or play a 7', { n: m.due }) : t('{name} takes {n} cards or plays a 7', { name: name(m.to), n: m.due })];
  if (m.t === 'pay') return [t('+{n} cards', { n: m.n }), mine ? t('You took them all') : t('{name} took them all', { name: name(m.p) })];
  if (m.t === 'last') return [t('Last card!'), mine ? t('You have 1 card left') : t('{name} has 1 card left', { name: name(m.p) })];
  if (m.t === 'caught') return [t('Caught!'), mine ? t('You forgot to say "last card". Take 1.') : t('{name} forgot to say "last card" and takes 1', { name: name(m.p) })];
  if (m.t === 'out') return [t('Out of cards!'), mine ? t('You finished') : t('{name} finished', { name: name(m.p) })];
  if (m.t === 'turn') return [t('Turn around!')];
  if (m.t === 'suit') return [t(SUIT_NAMES[m.suit])];
  return [m.winner === you ? t('You are out of cards!') : t('{name} is out of cards!', { name: name(m.winner) }), m.doubled ? t('Finished on a jack, so points count twice') : null];
}

export default function Moment({ moment, you, name }) {
  const { t, num } = useLang();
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
