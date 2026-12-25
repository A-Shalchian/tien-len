import { useEffect, useState } from 'react';
import { getMe } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { unlockSound } from '../hokm/sound.js';
import { savedDeck } from '../hokm/prefs.js';
import OpenTables, { useOpenTables } from '../table/OpenTables.jsx';
import Switch from '../table/Switch.jsx';
import { TARGETS } from './rules.js';

const NAME_KEY = 'hokm-name';
const FAN = [['5', 'D'], ['4', 'S'], ['2', 'C']];
const SIZES = [2, 3, 4];
export const HOW_TO = [
  'Everyone gets 4 cards and 4 go face up on the table. When hands are empty, 4 more are dealt.',
  'Play one card. If it makes 11 with cards on the table, you take them all.',
  'An ace is 1. A king takes one king and a queen takes one queen.',
  'A jack takes everything except kings and queens.',
  'If your card takes nothing, it stays on the table.',
  'Take the last card on the table and that is a sur, worth 5 points. Not with a jack, and not in the last round.',
  'If the other side has a sur, yours takes one of theirs away instead.',
  'Most clubs is 7 points, 10♦ is 3, 2♣ is 2, and every ace and jack is 1.',
  'With 4 players, partners sit opposite each other and count together.',
];

function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

function Fan() {
  return (
    <div className="hk-fan ps-fan" aria-hidden="true">
      {FAN.map(([rank, suit]) => (
        <div key={suit} className="hk-fan-card">
          <span className={`hk-fan-rank hk-ink-${suit}`}>{rank}</span>
          <SuitIcon suit={suit} />
        </div>
      ))}
    </div>
  );
}

function AtTable({ waiting: { seats, you, size, partner }, onPartner }) {
  const { t } = useLang();
  const choosing = size === 4 && you === 0 && seats.length > 2;
  return (
    <div className="hk-seats">
      <ul>
        {seats.map((s, p) => {
          const paired = size === 4 && seats.length > 1 && p === partner;
          const label = <>{p === you ? t('You') : s.name}{s.away && <em> {t('away')}</em>}{paired && <em> {you === 0 ? t('partner') : t('with {name}', { name: seats[0].name })}</em>}</>;
          return (
            <li key={p} className={`${p === you ? 'hk-seat-mine' : ''} ${paired ? 'ps-paired' : ''}`}>
              {choosing && p > 0 ? <button type="button" aria-pressed={paired} onClick={() => onPartner(p)}>{label}</button> : label}
            </li>
          );
        })}
        {Array.from({ length: size - seats.length }, (_, i) => <li key={`free${i}`} className="hk-seat-free">{t('Free seat')}</li>)}
      </ul>
      {choosing && <p className="hk-note">{t('Tap a name to make them your partner.')}</p>}
    </div>
  );
}

function Start({ waiting: { seats, you, size }, onStart }) {
  const { t } = useLang();
  const away = seats.find((s) => s.away);
  let note = t('Waiting for {name} to start', { name: seats[0].name });
  if (you === 0) note = seats.length < size ? t('Bots take the free seats.') : t('Everyone is here.');
  if (away) note = t('Waiting for {name} to come back', { name: away.name });
  return (
    <>
      {you === 0 && (
        <button type="button" className="hk-btn hk-btn-main" disabled={Boolean(away)} onClick={onStart}>
          {seats.length === 1 ? t('Start with {n} bots', { n: size - 1 }) : t('Start')}
        </button>
      )}
      <p className="hk-note" role="status">{note}</p>
    </>
  );
}

function Waiting({ waiting, socket, onLeave }) {
  const { t } = useLang();
  const group = waiting.size > 2;
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/pasur/${waiting.code}`;
  const away = waiting.seats.find((s) => s.away);

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: t('Pasur'), text: t('Play me at Pasur'), url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="hk-panel hk-waiting">
      <p className="hk-label">{t('Table code')}</p>
      <p className="hk-code">{waiting.code}</p>
      {waiting.isPublic && <p className="hk-note">{t('Open table')}. {t('Anyone can join from the list')}.</p>}
      <button type="button" className={`hk-btn ${group ? '' : 'hk-btn-main'}`} onClick={share}>{copied ? t('Link copied') : t('Send the link')}</button>
      {group ? (
        <>
          <AtTable waiting={waiting} onPartner={(seat) => socket.emit('partner', { seat })} />
          <Start waiting={waiting} onStart={() => { unlockSound(); socket.emit('start'); }} />
        </>
      ) : (
        <p className="hk-note" role="status">
          {away ? t('Waiting for {name} to come back', { name: away.name }) : waiting.isPublic ? t('The game starts when the table is full.') : t('The game starts when your friend opens it.')}
        </p>
      )}
      {!waiting.tv?.off && <p className="hk-note">{t('To watch on a TV, open {link} there and type the code.', { link: `${window.location.host}/tv` })}</p>}
      <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{group && waiting.you > 0 ? t('Leave table') : t('Close table')}</button>
    </div>
  );
}

export default function PasurLobby({ socket, online, invite, waiting, error, onLeave, onError }) {
  const { t, num, href, lang } = useLang();
  const [name, setName] = useState('');
  const [account, setAccount] = useState(null);
  const [target, setTarget] = useState(TARGETS[0]);
  const [players, setPlayers] = useState(2);
  const [surLimit, setSurLimit] = useState(true);
  const [isPublic, setIsPublic] = useState(false);
  const [code, setCode] = useState('');
  const openTables = useOpenTables(socket, !waiting && !invite);

  useEffect(() => {
    setName((typed) => typed || savedName());
    getMe().then((me) => setAccount(me.user ? me.profile?.name || me.user.name : null)).catch(() => {});
  }, []);

  const send = (event, data) => {
    const nickname = (account || name).trim();
    try {
      if (!account) localStorage.setItem(NAME_KEY, nickname);
    } catch {
      onError(null);
    }
    onError(null);
    unlockSound();
    socket.emit(event, { nickname, ...data });
  };

  const create = (bot) => send('create', { target, players, surLimit, deck: savedDeck(), bot, isPublic: !bot && isPublic });

  const nameField = account ? (
    <p className="hk-note">{t('Playing as {name}', { name: account })}</p>
  ) : (
    <label className="hk-field">
      <span className="hk-label">{t('Your name')}</span>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} autoComplete="nickname" placeholder={t('Player')} />
    </label>
  );

  let panel;
  if (waiting) panel = <Waiting waiting={waiting} socket={socket} onLeave={onLeave} />;
  else if (invite) {
    panel = (
      <div className="hk-panel">
        <p className="hk-invite">{t("You're invited to table {code}", { code: invite })}</p>
        {nameField}
        <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={() => send('join', { code: invite })}>{t('Sit down')}</button>
        <a className="hk-btn hk-btn-quiet" href={href('/pasur')}>{t('Start my own table')}</a>
      </div>
    );
  } else {
    panel = (
      <div className="hk-panel">
        {nameField}
        <fieldset className="hk-field hk-targets">
          <legend className="hk-label">{t('Players')}</legend>
          {SIZES.map((n) => (
            <button key={n} type="button" aria-pressed={players === n} onClick={() => setPlayers(n)}>{n === 4 ? t('2 vs 2') : num(n)}</button>
          ))}
        </fieldset>
        <fieldset className="hk-field hk-targets">
          <legend className="hk-label">{t('First to')}</legend>
          {TARGETS.map((n) => (
            <button key={n} type="button" aria-pressed={target === n} onClick={() => setTarget(n)}>{t('{n} points', { n })}</button>
          ))}
        </fieldset>
        <Switch on={surLimit} title={t('No surs from 50 points')} note={t('A side with 50 or more gets no points for a sur')} onToggle={() => setSurLimit(!surLimit)} />
        <Switch on={isPublic} title={t('Open table')} note={t('Anyone can join from the list')} onToggle={() => setIsPublic(!isPublic)} />
        <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={() => create(false)}>{players > 2 ? t('Play with friends') : t('Play a friend')}</button>
        <button type="button" className="hk-btn" disabled={!online} onClick={() => create(true)}>{players > 2 ? t('Play with {n} bots', { n: players - 1 }) : t('Play the bot')}</button>
        <form
          className="hk-join"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) send('join', { code: code.trim() });
          }}
        >
          <input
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
      </div>
    );
  }

  return (
    <div className="hk-lobby ps-lobby">
      <header className="hk-title">
        <Fan />
        <h1>{t('Pasur')}{lang !== 'fa' && <> <span lang="fa" dir="rtl">پاسور</span></>}</h1>
        <p className="hk-note">{t('The Persian game of making 11, for 2, 3 or 4 players. Also called Chahar Barg or Haft Khaj.')}</p>
      </header>
      {error && <p className="hk-error" role="alert">{error}</p>}
      {!online && <p className="hk-note" role="status">{t('Connecting...')}</p>}
      {panel}
      {!waiting && !invite && (
        <section className="hk-panel hk-open">
          <h2>{t('Open tables')}</h2>
          <OpenTables
            tables={openTables}
            online={online}
            detailsOf={(table) => [
              t('{players}/{max} players', { players: table.players, max: table.size }),
              table.size === 4 && t('2 vs 2'),
              t('First to {n}', { n: table.target }),
            ]}
            onJoin={(tableCode) => send('join', { code: tableCode })}
          />
        </section>
      )}
      <details className="hk-how">
        <summary>{t('How to play')}</summary>
        <ol>{HOW_TO.map((line) => <li key={line}>{t(line)}</li>)}</ol>
      </details>
      {!waiting && <a className="hk-rules-link" href={href('/pasur/rules')}>{t('Full Pasur rules')}</a>}
      {!waiting && <a className="hk-rules-link" href={href('/tv')}>{t('Watch on a TV')}</a>}
      {!waiting && <SiteFooter />}
    </div>
  );
}
