import { useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import TopPlayers from '../board/TopPlayers.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import './cards.css';

const MODES = [
  { id: 'friends', label: 'Friends', note: 'You send them a link', rank: 'A', suit: 'S' },
  { id: 'rooms', label: 'Rooms', note: 'Join other people', rank: 'K', suit: 'H' },
  { id: 'bots', label: 'Bots', note: 'Practice on your own', rank: 'Q', suit: 'C' },
];

export function Pick({ label, options, value, onPick, note, disabled = () => false }) {
  return (
    <div className="md-pick" role="group" aria-label={label}>
      <span className="hk-label">{label}</span>
      <div className="md-options">
        {options.map(([option, text]) => (
          <button key={String(option)} type="button" aria-pressed={option === value} disabled={disabled(option)} onClick={() => onPick(option)}>{text}</button>
        ))}
      </div>
      {note && <p className="hk-note">{note}</p>}
    </div>
  );
}

export function NameField({ value, onChange, max }) {
  const { t } = useLang();
  return (
    <label className="md-pick">
      <span className="hk-label">{t('Your name')}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={max} autoComplete="nickname" placeholder={t('Player')} />
    </label>
  );
}

export function WhoCanJoin({ open, onPick }) {
  const { t } = useLang();
  return (
    <Pick
      label={t('Who can join')}
      options={[[false, t('Only friends')], [true, t('Anyone')]]}
      value={open}
      onPick={onPick}
      note={open ? t('Your table shows in Rooms, and the link works too.') : t('Only people with your link can sit down.')}
    />
  );
}

function Cards({ mode, onMode, count }) {
  const { t } = useLang();
  return (
    <div role="group" aria-labelledby="md-ask">
      <h2 className="hk-heading md-ask" id="md-ask">{t('Who do you want to play with?')}</h2>
      <div className="md-hand">
        {MODES.map(({ id, label, note, rank, suit }) => (
          <button key={id} type="button" className="md-card" aria-pressed={id === mode} onClick={() => onMode(id)}>
            <span className={`md-corner hk-ink-${suit}`} aria-hidden="true">{rank}<SuitIcon suit={suit} /></span>
            <span className="md-dot" aria-hidden="true">
              <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2 7.5 5.5 11 12 3.5" /></svg>
            </span>
            <b>{t(label)}</b>
            <small>{id === 'rooms' && count > 0 ? t('{n} open now', { n: count }) : t(note)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function CodeForm({ online, onJoin }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  if (!open) return <button type="button" className="md-code" onClick={() => setOpen(true)}>{t('I have a table code')}</button>;
  return (
    <form
      className="hk-join"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) onJoin(code.trim());
      }}
    >
      <input
        autoFocus
        aria-label={t('Table code')}
        placeholder={t('Table code')}
        value={code}
        maxLength={4}
        autoCapitalize="characters"
        autoComplete="off"
        onChange={(e) => setCode(e.target.value.toUpperCase())}
      />
      <button type="submit" className="hk-btn" disabled={!online || code.trim().length < 4}>{t('Join')}</button>
    </form>
  );
}

export default function CardLobby({ className = '', title, text, rules, error, online, game, mode, onMode, count, name, settings, rooms, action, onJoin, how, links }) {
  const { t } = useLang();
  return (
    <div className={`hk-lobby hk-wide md-lobby ${className}`}>
      <div className="md-columns">
        <section className="md-play">
          <header className="md-title">
            <h1>{title}</h1>
            <a href={rules}>{t('Rules')}</a>
          </header>
          <p className="hk-note md-about">{text}</p>
          {error && <p className="hk-error" role="alert">{error}</p>}
          <Cards mode={mode} onMode={onMode} count={count} />
          {name}
          {mode === 'rooms' ? <div className="md-rooms">{rooms}</div> : <div className="md-settings">{settings}</div>}
          {action && (
            <div className="md-go">
              <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={action.run}>
                {online ? action.label : t('Connecting...')}
              </button>
            </div>
          )}
          <CodeForm online={online} onJoin={onJoin} />
        </section>
        <TopPlayers game={game} />
      </div>
      <div className="hk-more">
        {how}
        {links.map(([href, label]) => <a key={href} className="hk-rules-link" href={href}>{label}</a>)}
      </div>
      <SiteFooter />
    </div>
  );
}
