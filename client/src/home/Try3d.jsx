import { useLang } from '../i18n/index.jsx';
import { DOWNLOAD } from '../utils/game3d.js';
import Clip from './Clip.jsx';
import './game3d.css';

export default function Try3d() {
  const { t, href } = useLang();
  return (
    <section className="hm-more">
      <div className="g3-panel">
        <Clip name="slap" label={t('A player slaps their partner at a card table by a pond')} />
        <div className="g3-copy">
          <h2 className="hm-h2">{t('Try the 3D game')}</h2>
          <p>{t('Sit at the table, play your cards by hand and slap whoever deserves it. Free for Windows.')}</p>
          <div className="hm-actions">
            <a className="hm-btn hm-btn-play" href={DOWNLOAD.url}>{t('Download')}</a>
            <a className="hm-btn" href={href('/3d')}>{t('Learn more')}</a>
          </div>
        </div>
      </div>
    </section>
  );
}
