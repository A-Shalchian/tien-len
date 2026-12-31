import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import Clip from '../home/Clip.jsx';
import { DOWNLOAD } from '../utils/game3d.js';
import './landing.css';
import '../home/home.css';
import '../home/game3d.css';

const FACTS = [
  'Hokm, Tiến Lên, Pasur and 7 Khabis, with the same rules as this site.',
  'Play against bots, or with friends using a table code. Friends in a browser can join the same table.',
  'Chat and emotes when you play with friends.',
  'One place to play for now, the pond at night. More are coming.',
];

export default function Game3d() {
  const { t, href, locale } = useLang();
  return (
    <div className="lp hm g3">
      <article className="g3-page">
        <h1 className="hm-title">{t('CardsArash in 3D')}</h1>
        <p className="g3-lead">{t('Our card games at a real table, seen through your own eyes. It is free.')}</p>
        <div className="hm-actions">
          <a className="hm-btn hm-btn-play" href={DOWNLOAD.url}>{t('Download for Windows')}</a>
          <a className="hm-btn" href={href('/games')}>{t('Play in the browser')}</a>
        </div>
        <p className="g3-note">{t('{size} MB. The browser games are 2D and work on phones too.', { size: DOWNLOAD.size.toLocaleString(locale) })}</p>

        <section className="g3-row">
          <Clip name="slap" label={t('A player slaps their partner at a card table by a pond')} />
          <div>
            <h2 className="hm-h2">{t('Slap your friends')}</h2>
            <p>{t('Click a player, then press Slap or Point. You can turn slaps off in the settings.')}</p>
          </div>
        </section>
        <section className="g3-row">
          <Clip name="play" label={t('Four players play tricks of Hokm')} />
          <div>
            <h2 className="hm-h2">{t('What is in it')}</h2>
            <ul>{FACTS.map((line) => <li key={line}>{t(line)}</li>)}</ul>
          </div>
        </section>
        <section className="g3-install">
          <h2 className="hm-h2">{t('How to install it')}</h2>
          <ol>
            <li>{t('Download the file and open it.')}</li>
            <li>{t('Windows may say it does not know this app, because the game is new and not signed yet. Press More info, then Run anyway.')}</li>
            <li>{t('Open CardsArash from the Start menu.')}</li>
          </ol>
        </section>
      </article>
      <SiteFooter />
    </div>
  );
}
