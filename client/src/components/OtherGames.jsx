import { OTHER_GAMES, isGamePath } from '../games.js';
import { useLang } from '../i18n/index.jsx';
import Caret from './Caret.jsx';
import { useDropdown } from './useDropdown.js';

function GameRow({ game }) {
  const { t, href } = useLang();
  const [rank, suit] = game.cards[0];
  const row = (
    <>
      <span className="nav-game-card" style={{ background: game.colors.back, color: game.colors.accent }} aria-hidden="true" dir="ltr">{rank}{suit}</span>
      <span className="nav-game-name">
        {t(game.name)}
        <small>{t(game.ready ? game.players : 'Coming soon')}</small>
      </span>
    </>
  );
  return game.ready
    ? <a className="nav-menu-item nav-game" href={href(game.href)}>{row}</a>
    : <span className="nav-menu-item nav-game nav-game-soon">{row}</span>;
}

export default function OtherGames({ path }) {
  const { t, href } = useLang();
  const { open, setOpen, ref } = useDropdown();
  const active = path === '/games' || OTHER_GAMES.some((game) => isGamePath(game, path));
  return (
    <div className="nav-more" ref={ref}>
      <button type="button" className={`nav-link nav-more-btn ${active ? 'nav-on' : ''}`} aria-expanded={open} aria-label={t('Other games')} onClick={() => setOpen(!open)}>
        <span className="nav-wide">{t('Other games')}</span>
        <span className="nav-narrow">{t('More')}</span>
        <Caret open={open} />
      </button>
      <ul className="nav-menu nav-menu-games" hidden={!open}>
        <li><a className="nav-menu-item" href={href('/games')}>{t('All games')}</a></li>
        {OTHER_GAMES.map((game) => <li key={game.id}><GameRow game={game} /></li>)}
        <li className="nav-tight"><a className="nav-menu-item" href={href('/3d')}>{t('3D game')}</a></li>
        <li className="nav-tight"><a className="nav-menu-item" href={href('/leaderboard')}>{t('Leaderboard')}</a></li>
      </ul>
    </div>
  );
}
