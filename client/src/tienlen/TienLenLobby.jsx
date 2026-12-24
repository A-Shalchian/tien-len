import { useCallback, useEffect, useState } from 'react';
import { getMe, signIn } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import ConsentGate from '../pages/ConsentGate.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { unlockSound } from '../hokm/sound.js';
import { saveName, savePlayers, savedCloth, savedDeck, savedName, savedPlayers } from './prefs.js';

const STAKES = [5, 10, 25, 50, 100, 250];
const ROOM_STAKES = [1, 5, 10, 25, 50, 100];
const STAKES_TO_PLAY = 10;
const NAME_CHARS = 12;
const FAN = [['3', 'S'], ['K', 'H'], ['A', 'C'], ['2', 'H']];

const HOW_TO = [
  'Everyone gets 13 cards. The 3♠ starts the first hand.',
  'Beat the cards on the table with the same kind of play, only higher. Or pass.',
  'You can play one card, a pair, three or four of a kind, or 3 and more in a row.',
  'The 2 is the highest card. Suits go ♠ ♣ ♦ ♥, hearts highest.',
  'Four of a kind or 3 pairs in a row chops a 2.',
  'First to run out of cards wins. Get rid of your 2s in time.',
  'You have 25 seconds a turn.',
];

const CHIP_RULES = [
  ['Start', '1,000 chips when you sign up'],
  ['Daily', 'Claim 100 chips a day from your account menu'],
  ['Refill', 'Under 100 chips? Claim 1,000 once a week'],
  ['Scoring', 'Same points as the score tracker: places, chops, 2s left, 3♠ finish, cóng'],
  ['Stake', 'Each point is worth the stake. Every hand adds up to zero'],
  ['Table', 'You need 10× the stake to sit down'],
  ['Leaving', 'A bot finishes your hand and you keep the result'],
];

function Choice({ legend, options, value, onPick, disabled = () => false, label = String }) {
  return (
    <fieldset className="hk-field hk-targets">
      <legend className="hk-label">{legend}</legend>
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={option === value} disabled={disabled(option)} onClick={() => onPick(option)}>{label(option)}</button>
      ))}
    </fieldset>
  );
}

function Switch({ on, title, note, onToggle }) {
  return (
    <button type="button" className="hk-switch" role="switch" aria-checked={on} onClick={onToggle}>
      <span><b>{title}</b>{note && <small>{note}</small>}</span>
      <i aria-hidden="true" />
    </button>
  );
}

function Waiting({ waiting, socket, onLeave }) {
  const { t } = useLang();
  const { seats, you, host, maxPlayers, roomCode, stake } = waiting;
  const [copied, setCopied] = useState(false);
  const hosting = you === host;
  const free = maxPlayers - seats.length;
  const away = seats.find((s) => s.away);
  const hostName = seats.find((s) => s.id === host)?.name;

  const share = async () => {
    const url = `${window.location.origin}/room/${roomCode}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Tiến Lên', text: t('Play Tiến Lên with me'), url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const start = (bots) => {
    unlockSound();
    socket.emit('start-game', { bots });
  };

  let note = t('The game starts when the table is full.');
  if (away) note = t('Waiting for {name} to come back', { name: away.name });
  else if (!hosting) note = t('Waiting for {name} to start', { name: hostName });

  return (
    <div className="hk-panel hk-waiting tl-waiting">
      <p className="hk-label">{t('Table code')}</p>
      <p className="hk-code">{roomCode}</p>
      <button type="button" className="hk-btn hk-btn-main" onClick={share}>{copied ? t('Link copied') : t('Send the link')}</button>
      <ul className="tl-chairs">
        {seats.map((s) => (
          <li key={s.id} className={s.id === you ? 'tl-chair-mine' : ''}>
            <b>{s.id === you ? t('You') : s.name}</b>
            <small>{s.away ? t('away') : s.id === host ? t('host') : t('ready')}</small>
          </li>
        ))}
        {Array.from({ length: free }, (_, i) => <li key={`free${i}`} className="tl-chair-free">{t('Free seat')}</li>)}
      </ul>
      <p className="hk-note">{t('{stake} chips per point', { stake })}</p>
      {hosting && seats.length > 1 && free > 0 && (
        <button type="button" className="hk-btn" disabled={Boolean(away)} onClick={() => start(false)}>{t('Start with {n} players', { n: seats.length })}</button>
      )}
      {hosting && free > 0 && (
        <button type="button" className="hk-btn" disabled={Boolean(away)} onClick={() => start(true)}>{t('Fill the seats with bots')}</button>
      )}
      <p className="hk-note" role="status">{note}</p>
      <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{hosting ? t('Close table') : t('Leave table')}</button>
    </div>
  );
}

function Searching({ queue, stake, players, onCancel }) {
  const { t } = useLang();
  const needed = queue?.needed ?? players;
  const here = queue?.position ?? 0;
  return (
    <div className="hk-panel hk-waiting">
      <h2 className="tl-heading">{t('Finding Match')}</h2>
      <div className="tl-seeking" role="img" aria-label={t('{position} / {needed} players', { position: here, needed })}>
        {Array.from({ length: needed }, (_, i) => <i key={i} className={i < here ? 'tl-found' : ''} style={{ '--at': i }} />)}
      </div>
      <p className="hk-note" role="status">{queue ? t('{position} / {needed} players', { position: here, needed }) : t('Searching...')}</p>
      <p className="hk-note">{t('{stake} chips per point', { stake })}</p>
      <button type="button" className="hk-btn" onClick={onCancel}>{t('Cancel')}</button>
    </div>
  );
}

export default function TienLenLobby({ socket, online, invite, waiting, error, onLeave, onError, onSearching }) {
  const { t, href } = useLang();
  const [me, setMe] = useState(undefined);
  const [typed, setTyped] = useState('');
  const [players, setPlayers] = useState(4);
  const [stake, setStake] = useState(10);
  const [isPublic, setIsPublic] = useState(false);
  const [code, setCode] = useState('');
  const [matchStake, setMatchStake] = useState(10);
  const [matchPlayers, setMatchPlayers] = useState(4);
  const [searching, setSearching] = useState(false);
  const [queue, setQueue] = useState(null);
  const [openRooms, setOpenRooms] = useState([]);

  const loadMe = useCallback(() => {
    getMe().then(setMe).catch(() => setMe({ user: null }));
  }, []);

  useEffect(() => {
    setTyped((now) => now || savedName());
    setPlayers(savedPlayers());
    loadMe();
  }, [loadMe]);

  useEffect(() => {
    const onChips = (e) => setMe((now) => (now?.user ? { ...now, ...e.detail } : now));
    window.addEventListener('chips-changed', onChips);
    return () => window.removeEventListener('chips-changed', onChips);
  }, []);

  const search = useCallback((on) => {
    setSearching(on);
    setQueue(null);
    onSearching(on);
  }, [onSearching]);

  useEffect(() => {
    if (!socket) return undefined;
    const stop = () => search(false);
    const onMatchError = ({ error: text, needsLogin, needsConsent }) => {
      stop();
      onError(text);
      if (needsLogin || needsConsent) loadMe();
    };
    socket.on('match-queued', setQueue);
    socket.on('match-cancelled', stop);
    socket.on('match-error', onMatchError);
    return () => {
      socket.off('match-queued', setQueue);
      socket.off('match-cancelled', stop);
      socket.off('match-error', onMatchError);
    };
  }, [socket, search, onError, loadMe]);

  const browsing = !waiting && !searching && !invite;

  useEffect(() => {
    if (!socket || !browsing) return undefined;
    const watch = () => socket.emit('watch-rooms');
    if (socket.connected) watch();
    socket.on('connect', watch);
    socket.on('room-list', setOpenRooms);
    return () => {
      socket.off('connect', watch);
      socket.off('room-list', setOpenRooms);
      socket.emit('unwatch-rooms');
    };
  }, [socket, browsing]);

  useEffect(() => {
    if (!searching) return undefined;
    const again = () => socket.emit('find-match', { bet: matchStake, maxPlayers: matchPlayers });
    socket.on('connect', again);
    return () => socket.off('connect', again);
  }, [socket, searching, matchStake, matchPlayers]);

  const signedIn = Boolean(me?.user);
  const account = signedIn ? (me.profile?.name || me.user.name || '').slice(0, 20) : null;
  const name = (account ?? typed).trim() || t('Player');
  const balance = me?.balance ?? 0;
  const [profileBefore, profileAfter] = t('Signed in. Change your name on your {link}.').split('{link}');

  const send = (event, data) => {
    if (!account && typed.trim()) saveName(typed.trim());
    onError(null);
    unlockSound();
    socket.emit(event, { nickname: name, ...data });
  };

  const create = (start) => send('create-room', { stake, maxPlayers: players, isPublic: !start && isPublic, start, deck: savedDeck(), cloth: savedCloth() });
  const join = (roomCode) => send('join-room', { roomCode });

  const pickPlayers = (n) => {
    setPlayers(n);
    savePlayers(n);
  };

  const findMatch = () => {
    onError(null);
    unlockSound();
    search(true);
    socket.emit('find-match', { bet: matchStake, maxPlayers: matchPlayers });
  };

  const cancelMatch = () => {
    socket.emit('cancel-match');
    search(false);
  };

  const nameField = account ? (
    <p className="hk-note">
      {t('Playing as {name}', { name: account })}. {profileBefore}<a className="tl-link" href="/profile?tab=settings">{t('profile')}</a>{profileAfter}
    </p>
  ) : (
    <label className="hk-field">
      <span className="hk-label">{t('Your name')}</span>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={NAME_CHARS} autoComplete="nickname" placeholder={t('Player')} />
    </label>
  );

  const quickMatch = () => {
    if (me === undefined) return <p className="hk-note">{t('Loading your account...')}</p>;
    if (!signedIn) {
      return (
        <>
          <p className="hk-note">{t('Quick Match bets the chips saved to your account. Sign in to play.')}</p>
          <button type="button" className="hk-btn" onClick={() => signIn(href('/play'))}>{t('Sign in with Google')}</button>
        </>
      );
    }
    if (me.needsConsent) return <ConsentGate onAccepted={loadMe} />;
    const short = matchStake * STAKES_TO_PLAY > balance;
    return (
      <>
        <p className="tl-balance">{t('Your chips')} <span className="tl-chips"><i aria-hidden="true" />{balance}</span></p>
        <Choice legend={t('Players')} options={[2, 3, 4]} value={matchPlayers} onPick={setMatchPlayers} />
        <Choice legend={t('Chips per point')} options={STAKES} value={matchStake} onPick={setMatchStake} disabled={(n) => n * STAKES_TO_PLAY > balance} />
        {short && <p className="hk-note">{t('You need {chips} chips for this stake. Pick a smaller one.', { chips: matchStake * STAKES_TO_PLAY })}</p>}
        <button type="button" className="hk-btn hk-btn-main" disabled={!online || short} onClick={findMatch}>{t('Find Match')}</button>
      </>
    );
  };

  let body;
  if (waiting) body = <Waiting waiting={waiting} socket={socket} onLeave={onLeave} />;
  else if (searching) body = <Searching queue={queue} stake={matchStake} players={matchPlayers} onCancel={cancelMatch} />;
  else if (invite) {
    body = (
      <div className="hk-panel">
        <p className="hk-invite">{t("You're invited to table {code}", { code: invite })}</p>
        {nameField}
        <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={() => join(invite)}>{t('Sit down')}</button>
        <a className="hk-btn hk-btn-quiet" href={href('/play')}>{t('Start my own table')}</a>
      </div>
    );
  } else {
    body = (
      <div className="tl-panels">
        <section className="hk-panel tl-card">
          {nameField}
          <Choice legend={t('Players')} options={[2, 3, 4]} value={players} onPick={pickPlayers} />
          <Choice legend={t('Practice chips per point')} options={ROOM_STAKES} value={stake} onPick={setStake} />
          <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={() => create(false)}>{t('Play with friends')}</button>
          <button type="button" className="hk-btn" disabled={!online} onClick={() => create(true)}>{t('Play with bots')}</button>
          <Switch on={isPublic} title={t('Open table')} note={t('Anyone can join from the list')} onToggle={() => setIsPublic(!isPublic)} />
          <form
            className="hk-join"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) join(code.trim());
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
        </section>
        <div className="hk-panel tl-side">
          <section className="tl-card">
            <h2 className="tl-heading">{t('Quick Match')}</h2>
            {quickMatch()}
          </section>
          <section className="tl-card">
            <h2 className="tl-heading">{t('Open tables')}</h2>
            {openRooms.length === 0 ? <p className="hk-note">{t('No open tables right now.')}</p> : (
              <ul className="tl-rooms">
                {openRooms.map((r) => (
                  <li key={r.code}>
                    <span>
                      <b>{t("{host}'s room", { host: r.host })}</b>
                      <small>{t('{players}/{max} players', { players: r.players, max: r.maxPlayers })} · {t('{stake} per point', { stake: r.stake })}</small>
                    </span>
                    <button type="button" className="hk-btn" disabled={!online} onClick={() => join(r.code)}>{t('Join')}</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="hk-lobby tl-lobby">
      <header className="hk-title">
        <div className="hk-fan" aria-hidden="true">
          {FAN.map(([rank, suit]) => (
            <div key={rank} className="hk-fan-card">
              <span className={`hk-fan-rank hk-ink-${suit}`}>{rank}</span>
              <SuitIcon suit={suit} />
            </div>
          ))}
        </div>
        <h1>Tiến Lên</h1>
        <p className="hk-note">{t('The Vietnamese card game, for 2 to 4 players. Also called Thirteen.')}</p>
      </header>
      {error && <p className="hk-error" role="alert">{error}</p>}
      {!online && <p className="hk-note" role="status">{t('Connecting...')}</p>}
      {body}
      <details className="hk-how">
        <summary>{t('How to play')}</summary>
        <ol>{HOW_TO.map((line) => <li key={line}>{t(line)}</li>)}</ol>
      </details>
      <details className="hk-how">
        <summary>{t('How chips work')}</summary>
        <dl className="tl-rules">{CHIP_RULES.map(([label, text]) => <div key={label}><dt>{t(label)}</dt><dd>{t(text)}</dd></div>)}</dl>
        <p>{t('Rooms use practice chips. Nothing is saved.')}</p>
      </details>
      {browsing && <a className="hk-rules-link" href={href('/rules')}>{t('Full Tiến Lên rules')}</a>}
      {browsing && <SiteFooter />}
    </div>
  );
}
