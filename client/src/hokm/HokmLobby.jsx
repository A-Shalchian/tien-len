import { useEffect, useState } from 'react';
import { getMe } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from './SuitIcon.jsx';
import { unlockSound } from './sound.js';
import AbilityIcon, { ABILITY_NAMES, ABILITY_NOTES } from './AbilityIcon.jsx';
import OpenTables, { useOpenTables } from '../table/OpenTables.jsx';
import Switch from '../table/Switch.jsx';
import { savedDeck, savedChaos, saveChaos, savedTeams, saveTeams } from './prefs.js';

const NAME_KEY = 'hokm-name';
const TARGETS = [3, 5, 7];
const HOW_TO = [
  'Cards go around until someone gets an ace. That player is hakem.',
  'Hakem gets 6 cards, names the hokm suit, then keeps 3. The other player keeps 3 of 6 too.',
  'If either player gets 6 cards with nothing above 10, both hands are dealt again, once per hand.',
  'Take turns at the deck. Take the card and the next one is thrown away. Throw it and the next one is yours.',
  'With 13 cards each, follow suit if you can. Hokm beats every other suit.',
  'First to 7 tricks wins the hand. If the other player gets 0, that is a kot and worth 2 points.',
  'You have 20 seconds a move, then the game picks for you.',
  'Made a mistake? Ask to reset the hand. The other player has to agree.',
];
const TEAM_HOW_TO = [
  "The first ace makes hakem. The other 3 draw on, and the next ace is hakem's partner.",
  'Seats move so partners sit opposite each other. Play goes to the right.',
  'Hakem gets 5 cards and names hokm. Then everyone is dealt 13.',
  'If any player gets 5 cards with nothing above 10, all hands are dealt again, once per hand.',
  'The first side to 7 tricks wins the hand. 7 to 0 is a kot and worth 2 points.',
  'Hakem stays while their side wins. If not, the next player is hakem.',
  'To reset a hand, everyone at the table has to agree. No chaos mode here.',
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
    <div className="hk-fan" aria-hidden="true">
      {['C', 'D', 'S', 'H'].map((suit) => (
        <div key={suit} className="hk-fan-card">
          <span className={`hk-fan-rank hk-ink-${suit}`}>A</span>
          <SuitIcon suit={suit} />
        </div>
      ))}
    </div>
  );
}

function AtTable({ waiting: { seats, you } }) {
  const { t } = useLang();
  return (
    <div className="hk-seats">
      <ul>
        {seats.map((s, p) => <li key={p} className={p === you ? 'hk-seat-mine' : ''}>{p === you ? t('You') : s.name}{s.away && <em> {t('away')}</em>}</li>)}
        {Array.from({ length: 4 - seats.length }, (_, i) => <li key={`free${i}`} className="hk-seat-free">{t('Free seat')}</li>)}
      </ul>
      <p className="hk-note">{t('The cards pick the teams when you start.')}</p>
    </div>
  );
}

function TeamStart({ waiting, onStart }) {
  const { t } = useLang();
  const { seats, you } = waiting;
  const away = seats.find((s) => s.away);
  let note = t('Waiting for {name} to start', { name: seats[0].name });
  if (you === 0) note = seats.length < 4 ? t('Bots take the free seats.') : t('Everyone is here.');
  if (away) note = t('Waiting for {name} to come back', { name: away.name });
  return (
    <>
      {you === 0 && (
        <button type="button" className="hk-btn hk-btn-main" disabled={Boolean(away)} onClick={onStart}>
          {seats.length === 1 ? t('Start with 3 bots') : t('Start')}
        </button>
      )}
      <p className="hk-note" role="status">{note}</p>
    </>
  );
}

function Waiting({ waiting, socket, onLeave }) {
  const { t } = useLang();
  const teams = waiting.size === 4;
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/hokm/${waiting.code}`;
  const away = waiting.seats.find((s) => s.away);

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Hokm', text: t('Play me at Hokm'), url: link });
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
      <button type="button" className={`hk-btn ${teams ? '' : 'hk-btn-main'}`} onClick={share}>{copied ? t('Link copied') : t('Send the link')}</button>
      {teams ? (
        <>
          <AtTable waiting={waiting} />
          <TeamStart waiting={waiting} onStart={() => { unlockSound(); socket.emit('start'); }} />
        </>
      ) : (
        <p className="hk-note" role="status">
          {away ? t('Waiting for {name} to come back', { name: away.name }) : waiting.isPublic ? t('The game starts when the table is full.') : t('The game starts when your friend opens it.')}
        </p>
      )}
      {!waiting.tv?.off && <p className="hk-note">{t('To watch on a TV, open {link} there and type the code.', { link: `${window.location.host}/tv` })}</p>}
      <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{teams && waiting.you > 0 ? t('Leave table') : t('Close table')}</button>
    </div>
  );
}

export default function HokmLobby({ socket, online, invite, waiting, error, onLeave, onError }) {
  const { t, href, lang } = useLang();
  const [name, setName] = useState('');
  const [account, setAccount] = useState(null);
  const [target, setTarget] = useState(7);
  const [chaos, setChaos] = useState(false);
  const [teams, setTeams] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [code, setCode] = useState('');
  const openTables = useOpenTables(socket, !waiting && !invite);

  useEffect(() => {
    setName((typed) => typed || savedName());
    setChaos(savedChaos());
    setTeams(savedTeams());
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

  const create = (bot) => send('create', { target, chaos: chaos && !teams, teams, deck: savedDeck(), bot, isPublic: !bot && isPublic });

  const pickMode = (four) => {
    saveTeams(four);
    setTeams(four);
  };

  const toggleChaos = () => {
    saveChaos(!chaos);
    setChaos(!chaos);
  };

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
        <a className="hk-btn hk-btn-quiet" href={href('/hokm')}>{t('Start my own table')}</a>
      </div>
    );
  } else {
    panel = (
      <div className="hk-panel">
        {nameField}
        <fieldset className="hk-field hk-targets">
          <legend className="hk-label">{t('Players')}</legend>
          <button type="button" aria-pressed={!teams} onClick={() => pickMode(false)}>{t('1 vs 1')}</button>
          <button type="button" aria-pressed={teams} onClick={() => pickMode(true)}>{t('2 vs 2')}</button>
        </fieldset>
        <fieldset className="hk-field hk-targets">
          <legend className="hk-label">{t('First to')}</legend>
          {TARGETS.map((n) => (
            <button key={n} type="button" aria-pressed={target === n} onClick={() => setTarget(n)}>{t('{n} points', { n })}</button>
          ))}
        </fieldset>
        {!teams && (
          <Switch on={chaos} title={t('Chaos mode')} note={t('Pick 2 modifiers before every hand')} onToggle={toggleChaos} />
        )}
        <Switch on={isPublic} title={t('Open table')} note={t('Anyone can join from the list')} onToggle={() => setIsPublic(!isPublic)} />
        <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={() => create(false)}>{teams ? t('Play with friends') : t('Play a friend')}</button>
        <button type="button" className="hk-btn" disabled={!online} onClick={() => create(true)}>{teams ? t('Play with 3 bots') : t('Play the bot')}</button>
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
    <div className="hk-lobby">
      <header className="hk-title">
        <Fan />
        <h1>{t('Hokm')}{lang !== 'fa' && <> <span lang="fa" dir="rtl">حکم</span></>}</h1>
        <p className="hk-note">{t('The Persian trump card game, 1 vs 1 or 2 vs 2. Also called Court Piece or Rang.')}</p>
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
              table.size === 4 ? t('2 vs 2') : t('1 vs 1'),
              t('First to {n}', { n: table.target }),
              table.chaos && t('Chaos mode'),
            ]}
            onJoin={(tableCode) => send('join', { code: tableCode })}
          />
        </section>
      )}
      <details className="hk-how">
        <summary>{t('How to play')}</summary>
        <h2>{t('1 vs 1')}</h2>
        <ol>{HOW_TO.map((line) => <li key={line}>{t(line)}</li>)}</ol>
        <h2>{t('2 vs 2')}</h2>
        <ol>{TEAM_HOW_TO.map((line) => <li key={line}>{t(line)}</li>)}</ol>
        <p>{t('Chaos mode: before hokm is named, you get 4 random modifiers and pick 2. Use each one once, on your turn, before you move.')}</p>
        <ul>
          {Object.keys(ABILITY_NAMES).map((id) => (
            <li key={id}><AbilityIcon id={id} /><span><b>{t(ABILITY_NAMES[id])}.</b> {t(ABILITY_NOTES[id])}</span></li>
          ))}
        </ul>
      </details>
      {!waiting && <a className="hk-rules-link" href={href('/hokm/rules')}>{t('Full Hokm rules')}</a>}
      {!waiting && <a className="hk-rules-link" href={href('/tv')}>{t('Watch on a TV')}</a>}
      {!waiting && <SiteFooter />}
    </div>
  );
}
