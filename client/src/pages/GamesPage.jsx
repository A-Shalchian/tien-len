import { READY_GAMES } from '../games.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import './games.css';

const FACES = { tienlen: ['2', '♥'], hokm: ['A', '♠'], pasur: ['J', '♣'], khabis: ['7', '♥'], solitaire: ['K', '♠'] };
const MORE = [['/leaderboard', 'Leaderboard'], ['/scores', 'Score tracker'], ['/tv', 'Watch on a TV']];

function Tile({ game }) {
  const { t, href, lang } = useLang();
  const [rank, suit] = FACES[game.id];
  return (
    <a className={`gm-tile gm-${game.id}`} href={href(game.href)} style={{ '--gm-back': game.colors.back, '--gm-accent': game.colors.accent }}>
      <span className={`gm-card ${suit === '♥' ? 'gm-red' : ''}`} aria-hidden="true" dir="ltr">
        <b>{rank}</b>
        <span>{`${suit}\uFE0E`}</span>
        <i>{`${suit}\uFE0E`}</i>
      </span>
      <span className="gm-name">
        {t(game.name)}
        {game.native && lang !== 'fa' && <span lang="fa" dir="rtl">{game.native}</span>}
      </span>
      <span>{t(game.players)}</span>
    </a>
  );
}

export default function GamesPage() {
  const { t, href } = useLang();
  return (
    <div className="gm-page">
      <div className="gm-inner">
        <h1>{t('All games')}</h1>
        <div className="gm-tiles">{READY_GAMES.map((game) => <Tile key={game.id} game={game} />)}</div>
        <div className="gm-more">{MORE.map(([path, label]) => <a key={path} href={href(path)}>{t(label)}</a>)}</div>
      </div>
      <SiteFooter />
    </div>
  );
}
