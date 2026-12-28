import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import TopPlayers from '../board/TopPlayers.jsx';

export default function LobbyLayout({ className = '', fan, title, text, error, online, open, game, play, tables, how, links }) {
  const { t } = useLang();
  return (
    <div className={`hk-lobby ${open ? 'hk-wide' : ''} ${className}`}>
      <header className="hk-title">
        {fan}
        <div>
          <h1>{title}</h1>
          <p className="hk-note">{text}</p>
        </div>
      </header>
      {error && <p className="hk-error" role="alert">{error}</p>}
      {!online && <p className="hk-note" role="status">{t('Connecting...')}</p>}
      {open && tables && (
        <section className="hk-card hk-open">
          <h2 className="hk-heading">{t('Open tables')}</h2>
          {tables}
        </section>
      )}
      {open ? (
        <div className="hk-columns">
          <div className="hk-column">{play}</div>
          <div className="hk-column"><TopPlayers game={game} /></div>
        </div>
      ) : play}
      <div className="hk-more">
        {how}
        {open && links.map(([href, label]) => <a key={href} className="hk-rules-link" href={href}>{label}</a>)}
      </div>
      {open && <SiteFooter />}
    </div>
  );
}
