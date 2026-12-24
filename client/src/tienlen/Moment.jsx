import { useLang } from '../i18n/index.jsx';
import { placeName, twosText } from '../i18n/describe.js';
import { emoteImage } from '../utils/emotes.js';

export const INSTANT_WINS = { 'four-twos': 'Four 2s', dragon: 'Dragon (3 to A)' };
export const MOMENT_STAYS = { chop: 1650, bomb: 1050, place: 1050 };

const Emote = ({ id }) => <img src={emoteImage(id)} alt="" width="120" height="120" />;

function words(t, moment, name) {
  const { t: kind, p, you } = moment;
  if (kind === 'chop') {
    const twos = twosText(t, moment);
    let line = t("{by} chopped {victim}'s {twos}", { by: name(moment.by), victim: name(moment.victim), twos });
    if (moment.by === you) line = t("You chopped {victim}'s {twos}", { victim: name(moment.victim), twos });
    if (moment.victim === you) line = t('{by} chopped your {twos}', { by: name(moment.by), twos });
    return [t('Chop!'), line];
  }
  if (kind === 'bomb') return [moment.type === 'four-of-a-kind' ? t('Four of a kind!') : t('{n} pairs in a row!', { n: moment.n / 2 }), name(moment.by)];
  if (kind === 'place') {
    const place = placeName(t, moment.place);
    return [p === you ? t('You finished {place}', { place }) : t('{name} finished {place}', { name: name(p), place })];
  }
  if (kind === 'instant') return [t('Instant win!'), `${name(p)}: ${t(INSTANT_WINS[moment.type])}`];
  if (kind === 'three') return [t('3♠ finish!'), t('{name} finished with the 3♠', { name: name(p) })];
  if (kind === 'cong') return [t('Cóng!'), p === you ? t('You never played a card') : t('{name} never played a card (cóng)', { name: name(p) })];
  return [t('Stuck with 2s!'), t('{name} left with {twos}', { name: name(p), twos: twosText(t, moment) })];
}

function Picture({ moment }) {
  if (moment.t === 'chop') return <><i className="tl-slash" aria-hidden="true" /><svg className="tl-cleaver" viewBox="0 0 120 70" aria-hidden="true"><path className="tl-blade" d="M4 8h74v44c-26 0-56-6-74-22Z" /><path className="tl-edge" d="M4 30c18 16 48 22 74 22" /><rect x="78" y="10" width="40" height="13" rx="6" /></svg><Emote id="chat" /></>;
  if (moment.t === 'bomb') return <i className="tl-ring" aria-hidden="true" />;
  if (moment.t === 'place') return moment.place === 1 && <svg className="tl-crown" viewBox="0 0 24 18" aria-hidden="true"><path d="M2 16 1 4l6 5 5-8 5 8 6-5-1 12Z" /></svg>;
  if (moment.t === 'instant') return <><i className="tl-rays" aria-hidden="true" /><Emote id="toitrang" /></>;
  if (moment.t === 'three') return <i className="tl-rays" aria-hidden="true" />;
  if (moment.t === 'cong') return <><i className="tl-frost" aria-hidden="true" /><Emote id="cong" /></>;
  return <Emote id="thoi" />;
}

export default function Moment({ moment, seats, you }) {
  const { t } = useLang();
  const name = (id) => (id === you ? t('You') : seats[id]?.name ?? t('Player'));
  const [title, line] = words(t, { ...moment, you }, name);
  return (
    <div className={`tl-moment tl-moment-${moment.t}`} role="status">
      <Picture moment={moment} />
      <strong>{title}</strong>
      {line && <span className="tl-moment-line">{line}</span>}
    </div>
  );
}
