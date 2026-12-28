import { useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import TopPlayers from '../board/TopPlayers.jsx';
import { CodePopup } from './JoinByCode.jsx';

export default function LobbyLayout({ className = '', fan, title, text, rules, error, online, open, game, play, tables, how, onJoin }) {
  const { t, href } = useLang();
  const [asking, setAsking] = useState(false);
  return (
    <div className={`hk-lobby ${open ? 'hk-wide' : ''} ${className}`}>
      {open && (
        <div className="hk-lobby-bar">
          <button type="button" onClick={() => setAsking(true)}>{t('I have a table code')}</button>
          <a href={href(rules)}>{t('Rules')}</a>
        </div>
      )}
      {open && asking && <CodePopup online={online} error={error} onJoin={onJoin} onClose={() => setAsking(false)} />}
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
        {open && <a className="hk-rules-link" href={href('/tv')}>{t('Watch on a TV')}</a>}
      </div>
      {open && <SiteFooter />}
    </div>
  );
}
