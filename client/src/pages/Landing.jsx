import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { ArtSheet } from '../home/Art.jsx';
import Tables from '../home/Tables.jsx';
import MoreGames from '../home/MoreGames.jsx';
import Try3d from '../home/Try3d.jsx';
import HowToPlay from '../home/HowToPlay.jsx';
import './landing.css';
import '../home/home.css';

export default function Landing() {
  const { t } = useLang();
  return (
    <div className="lp hm">
      <h1 className="hm-heading">{t('Tiến Lên and Hokm, free card games to play online with friends')}</h1>
      <ArtSheet />
      <Tables />
      <MoreGames />
      <Try3d />
      <HowToPlay />
      <SiteFooter>{t('Made for the games Arash plays with his friends.')}</SiteFooter>
    </div>
  );
}
