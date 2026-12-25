import { useLang } from '../i18n/index.jsx';
import { sideOf } from './rules.js';
import { sideName } from './names.js';

export const MOMENT_STAYS = { sur: 1600, jack: 1500, again: 1100, bury: 1500, rest: 1300, missed: 1500 };

function words(t, moment, seats, you) {
  const { t: kind, p } = moment;
  const mine = p === you;
  const name = seats[p]?.name;
  if (kind === 'jack') return ['', mine ? t('You sweep {n} cards', { n: moment.n }) : t('{name} sweeps {n} cards', { name, n: moment.n })];
  if (kind === 'rest') return [null, mine ? t('The last cards go to you') : t('The last cards go to {name}', { name })];
  if (kind === 'again') return [null, t('Too many picture cards. New deal')];
  if (kind === 'bury') return [null, t('A jack cannot start on the table')];
  if (kind === 'missed') return [null, t(moment.why === 'last' ? 'No surs in the last round' : 'No surs from 50 points')];
  if (moment.cancels === undefined) return [t('Sur!'), mine ? t('You get 5 points') : t('{name} gets 5 points', { name })];
  const ours = you !== null && moment.cancels === sideOf(you, seats.length);
  const loser = sideName(t, { side: moment.cancels, seats, you });
  return [t('Sur!'), ours ? t('It takes one of your surs away') : t('It takes away a sur from {name}', { name: loser })];
}

export default function Moment({ moment, seats, you, stage }) {
  const { t } = useLang();
  const [title, line] = words(t, moment, seats, you);
  const { zone, hands } = stage;
  const top = zone.top + (zone.bottom - zone.top) * (moment.t === 'sur' ? 0.4 : 0.5) + hands.mine.card * 0.9;
  const lost = moment.t === 'sur' && you !== null && sideOf(moment.p, seats.length) !== sideOf(you, seats.length);
  return (
    <div className={`ps-moment ps-moment-${moment.t} ${lost ? 'ps-moment-lost' : ''}`} role="status">
      {moment.t === 'sur' && <i className="ps-rays" style={{ top: zone.top + (zone.bottom - zone.top) * 0.4 }} aria-hidden="true" />}
      {moment.t === 'jack' && <i className="ps-ring" style={{ top: (zone.top + zone.bottom) / 2 }} aria-hidden="true" />}
      <div style={{ top: title === null ? zone.top + (zone.bottom - zone.top) * 0.5 : Math.min(top, zone.bottom - 40) }}>
        {title && <strong>{title}</strong>}
        <span>{line}</span>
      </div>
    </div>
  );
}
