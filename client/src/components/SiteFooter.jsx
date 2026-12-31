import { AUTHOR } from '../utils/site.js';
import { READY_GAMES } from '../games.js';
import { useLang } from '../i18n/index.jsx';

export default function SiteFooter({ children }) {
  const { t, href } = useLang();
  return (
    <footer className="site-footer">
      {children && <p>{children}</p>}
      <p>
        {t('Made by')} <a href={AUTHOR.url} rel="me author">{AUTHOR.name}</a>
        <a href={AUTHOR.github} rel="me">GitHub</a>
        <a href={AUTHOR.linkedin} rel="me">LinkedIn</a>
      </p>
      <p>
        {READY_GAMES.map((game) => <a key={game.id} href={href(game.rules)}>{t('{game} rules', { game: t(game.name) })}</a>)}
        <a href={href('/games')}>{t('All games')}</a>
        <a href={href('/3d')}>{t('3D game')}</a>
        <a href={href('/leaderboard')}>{t('Leaderboard')}</a>
        <a href={href('/scores')}>{t('Score tracker')}</a>
        <a href={href('/privacy')}>{t('Privacy')}</a>
        <a href={href('/terms')}>{t('Terms')}</a>
      </p>
    </footer>
  );
}
