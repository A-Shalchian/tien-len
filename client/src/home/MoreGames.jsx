import { OTHER_GAMES } from '../games.js';
import { useLang } from '../i18n/index.jsx';
import { Art, Fan } from './Art.jsx';
import { gameColors } from './colors.js';

function Tile({ game }) {
  const { t, href, lang } = useLang();
  return (
    <article className={`hm-tile ${game.ready ? 'hm-tile-ready' : ''}`} style={gameColors(game)}>
      <Art name={game.art} className="hm-tile-art" />
      <Fan cards={game.cards} />
      <div className="hm-tile-copy">
        <h3>{t(game.name)}{lang !== 'fa' && <> <span lang="fa" dir="rtl">{game.native}</span></>}</h3>
        <p>{t(game.text)}</p>
        <p className="hm-tile-foot">
          <span>{t(game.players)}</span>
          {game.ready
            ? <a className="hm-btn hm-btn-play" href={href(game.href)}>{t('Play {game}', { game: t(game.name) })}</a>
            : <span className="hm-soon">{t('Coming soon')}</span>}
        </p>
      </div>
    </article>
  );
}

export default function MoreGames() {
  const { t } = useLang();
  return (
    <section className="hm-more">
      <h2 className="hm-h2">{t('Other card games')}</h2>
      <div className="hm-tiles">
        {OTHER_GAMES.map((game) => <Tile key={game.id} game={game} />)}
      </div>
    </section>
  );
}
