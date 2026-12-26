import { useEffect, useState } from 'react';
import { getMe } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { unlockSound } from '../hokm/sound.js';
import { savedDeck } from '../hokm/prefs.js';
import OpenTables, { useOpenTables } from '../table/OpenTables.jsx';
import Switch from '../table/Switch.jsx';
import { CHOICES, DEFAULTS, SEAT_CHOICES, cleanOptions } from './options.js';
import { CARD_TEXTS, OPTION_TEXTS, PLUS_TEXT, cardText, endText, howTo, isPlus, nameText } from './texts.js';
import { savedName, savedOptions, savedSize, saveName, saveOptions, saveSize } from './prefs.js';

const HOUSE = ['cards', 'two', 'eight', 'call'];

const changedTexts = (t, options) => HOUSE.filter((name) => options[name] !== DEFAULTS[name])
  .map((name) => `${t(OPTION_TEXTS[name].title)}: ${t(OPTION_TEXTS[name].labels[options[name]])}`);

function Choice({ name, options, onPick }) {
  const { t } = useLang();
  const { title, labels } = OPTION_TEXTS[name];
  return (
    <fieldset className="hk-field hk-targets">
      <legend className="hk-label">{t(title)}</legend>
      {CHOICES[name].map((value) => (
        <button key={value} type="button" aria-pressed={options[name] === value} onClick={() => onPick({ ...options, [name]: value })}>{t(labels[value])}</button>
      ))}
    </fieldset>
  );
}

function Fan() {
  return (
    <div className="hk-fan" aria-hidden="true">
      {['C', 'D', 'S', 'H'].map((suit) => (
        <div key={suit} className="hk-fan-card"><span className={`hk-fan-rank hk-ink-${suit}`}>7</span><SuitIcon suit={suit} /></div>
      ))}
    </div>
  );
}

function Waiting({ waiting, socket, onLeave }) {
  const { t } = useLang();
  const { code, seats, size, options, you, isPublic, tv } = waiting;
  const [copied, setCopied] = useState(false);
  const hosting = you === 0;
  const free = size - seats.length;
  const away = seats.find((s) => s.away);
  const link = `${window.location.origin}/khabis/${code}`;

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: '7 Khabis', text: t('Play 7 Khabis with me'), url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const start = () => {
    unlockSound();
    socket.emit('start');
  };

  let note = isPublic || size === 2 ? t('The game starts when the table is full.') : t('Bots take the free seats.');
  if (!hosting && !isPublic && size > 2) note = t('Waiting for {name} to start', { name: seats[0].name });
  else if (hosting && free === 0) note = t('Everyone is here.');
  if (away) note = t('Waiting for {name} to come back', { name: away.name });

  return (
    <div className="hk-panel hk-waiting">
      {isPlus(options) && <p className="kb-plus"><b>{t('7 Khabis +')}</b> {t(PLUS_TEXT)}</p>}
      <p className="hk-label">{t('Table code')}</p>
      <p className="hk-code">{code}</p>
      {isPublic && <p className="hk-note">{t('Open table')}. {t('Anyone can join from the list')}.</p>}
      <button type="button" className="hk-btn hk-btn-main" onClick={share}>{copied ? t('Link copied') : t('Send the link')}</button>
      <div className="hk-seats">
        <ul>
          {seats.map((s, p) => <li key={p} className={p === you ? 'hk-seat-mine' : ''}>{p === you ? t('You') : s.name}{s.away && <em> {t('away')}</em>}</li>)}
          {Array.from({ length: free }, (_, i) => <li key={`free${i}`} className="hk-seat-free">{t('Free seat')}</li>)}
        </ul>
      </div>
      {hosting && (
        <div className="kb-size">
          <button type="button" className="hk-btn" disabled={size <= Math.max(2, seats.length)} onClick={() => socket.emit('size', { size: size - 1 })} aria-label={t('One seat less')}>-</button>
          <span>{t('{n} players', { n: size })}</span>
          <button type="button" className="hk-btn" disabled={size >= SEAT_CHOICES.at(-1)} onClick={() => socket.emit('size', { size: size + 1 })} aria-label={t('One seat more')}>+</button>
        </div>
      )}
      {hosting && (
        <button type="button" className="hk-btn" disabled={Boolean(away)} onClick={start}>
          {free === 0 ? t('Start') : free === 1 ? t('Start with 1 bot') : t('Start with {n} bots', { n: free })}
        </button>
      )}
      <p className="hk-note" role="status">{note}</p>
      <p className="hk-note">{[endText(t, options), ...changedTexts(t, options)].join(' · ')}</p>
      {!tv?.off && <p className="hk-note">{t('To watch on a TV, open {link} there and type the code.', { link: `${window.location.host}/tv` })}</p>}
      <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{hosting ? t('Close table') : t('Leave table')}</button>
    </div>
  );
}

export default function KhabisLobby({ socket, online, invite, waiting, error, onLeave, onError }) {
  const { t, num, href, lang } = useLang();
  const [name, setName] = useState('');
  const [account, setAccount] = useState(null);
  const [size, setSize] = useState(4);
  const [options, setOptions] = useState(cleanOptions);
  const [isPublic, setIsPublic] = useState(false);
  const [code, setCode] = useState('');
  const openTables = useOpenTables(socket, !waiting && !invite);

  useEffect(() => {
    setName((typed) => typed || savedName());
    setSize(savedSize());
    setOptions(savedOptions());
    getMe().then((me) => setAccount(me.user ? me.profile?.name || me.user.name : null)).catch(() => {});
  }, []);

  const send = (event, data) => {
    const nickname = (account || name).trim();
    if (!account && nickname) saveName(nickname);
    onError(null);
    unlockSound();
    socket.emit(event, { nickname, ...data });
  };
  const create = (bots) => send('create', { size, options, bots, deck: savedDeck(), isPublic: !bots && isPublic });
  const pickSize = (n) => {
    setSize(n);
    saveSize(n);
  };
  const pickOptions = (next) => {
    setOptions(next);
    saveOptions(next);
  };
  const changed = HOUSE.filter((option) => options[option] !== DEFAULTS[option]).length;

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
        <a className="hk-btn hk-btn-quiet" href={href('/khabis')}>{t('Start my own table')}</a>
      </div>
    );
  } else {
    panel = (
      <div className="hk-panel">
        {nameField}
        <fieldset className="hk-field hk-targets kb-seats">
          <legend className="hk-label">{t('Players')}</legend>
          {SEAT_CHOICES.map((n) => <button key={n} type="button" aria-pressed={size === n} onClick={() => pickSize(n)}>{num(n)}</button>)}
        </fieldset>
        <Choice name="end" options={options} onPick={pickOptions} />
        <Switch on={isPlus(options)} title={t('7 Khabis +')} note={t(PLUS_TEXT)} onToggle={() => pickOptions({ ...options, plus: isPlus(options) ? 'off' : 'on' })} />
        <details className="kb-house">
          <summary>{t('House rules')}<small>{changed === 0 ? t('Usual') : t('{n} changed', { n: changed })}</small></summary>
          {HOUSE.map((option) => <Choice key={option} name={option} options={options} onPick={pickOptions} />)}
        </details>
        <Switch on={isPublic} title={t('Open table')} note={t('Anyone can join from the list')} onToggle={() => setIsPublic(!isPublic)} />
        <button type="button" className="hk-btn hk-btn-main" disabled={!online} onClick={() => create(false)}>{t('Play with friends')}</button>
        <button type="button" className="hk-btn" disabled={!online} onClick={() => create(true)}>{size === 2 ? t('Play the bot') : t('Play with {n} bots', { n: size - 1 })}</button>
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
    <div className="hk-lobby kb-lobby">
      <header className="hk-title">
        <Fan />
        <h1>{t('7 Khabis')}{lang !== 'fa' && <> <span lang="fa" dir="rtl">هفت خبیث</span></>}</h1>
        <p className="hk-note">{t('The Persian card game for groups. Match the suit or the number, and watch out for the 7s. 2 to 6 players.')}</p>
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
            tagOf={(table) => nameText(t, table.options)}
            detailsOf={(table) => [t('{players}/{max} players', { players: table.players, max: table.size }), endText(t, table.options), ...changedTexts(t, table.options)]}
            onJoin={(tableCode) => send('join', { code: tableCode })}
          />
        </section>
      )}
      <details className="hk-how">
        <summary>{t('How to play')}</summary>
        <ol>{howTo(waiting?.options ?? options).map((line) => <li key={line}>{t(line)}</li>)}</ol>
        <h2>{t('Special cards')}</h2>
        <ul className="kb-cards">{CARD_TEXTS.map(([rank]) => <li key={rank}><b>{rank}</b><span>{t(cardText(rank, waiting?.options ?? options))}</span></li>)}</ul>
      </details>
      {!waiting && <a className="hk-rules-link" href={href('/khabis/rules')}>{t('Full 7 Khabis rules')}</a>}
      {!waiting && <a className="hk-rules-link" href={href('/tv')}>{t('Watch on a TV')}</a>}
      {!waiting && <SiteFooter />}
    </div>
  );
}
