import { useCallback, useEffect, useRef, useState } from 'react';
import { api, signIn } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import { SUIT_PATHS } from '../hokm/cardArt.js';
import { buzz, isMuted, playSound, setMuted, unlockSound } from '../hokm/sound.js';
import { saveDeck, savedDeck } from './prefs.js';
import { Countdown, lasted, useTick } from './time.jsx';
import DeckSheet from './DeckSheet.jsx';

export const DAILY_HINTS = 3;
export const AUTO_GAP = 0.085;
const RESULT_MS = 2600;
const TOAST_MS = 3600;

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4',
  hint: 'M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.2 1.1 2.2h5c0-1 .4-1.6 1.1-2.2A6 6 0 0 0 12 3Z',
  again: 'M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6',
  fresh: 'M12 5v14M5 12h14',
  cards: 'M4 7l8-3 5 13-8 3ZM15 6h5v13h-4',
  sound: 'M4 10v4h4l5 4V6L8 10ZM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  quiet: 'M4 10v4h4l5 4V6L8 10ZM17 10l4 4M21 10l-4 4',
};

export const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Clock({ read, stopped }) {
  const { num } = useLang();
  useTick(!stopped);
  return <span className="sol-clock" role="timer">{num(lasted(read() / 1000))}</span>;
}

function Icon({ d }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

function Result({ game, sent, clock, moves, signedIn, path, onLeave, onNew, onSend }) {
  const { t, num, href } = useLang();
  const daily = game.kind === 'daily';
  const win = sent?.me?.win;
  const time = win && sent.counted ? win.seconds : Math.floor(clock / 1000);
  return (
    <div className="hk-result hk-result-won sol-won" role="dialog" aria-label={t('You won!')}>
      <h2>{t('You won!')}</h2>
      <p className="sol-numbers">
        <span><b>{num(lasted(time))}</b><small>{t('Time')}</small></span>
        <span><b>{num(moves)}</b><small>{t('Moves')}</small></span>
        {win?.place && <span><b>{num(win.place)}</b><small>{t('Place today')}</small></span>}
      </p>
      {game.counts && !sent && <p className="hk-note" role="status">{t('Checking your win...')}</p>}
      {sent?.error && <p className="hk-note" role="alert">{t(sent.error)}</p>}
      {sent?.offline && <button type="button" className="hk-btn hk-btn-main" onClick={onSend}>{t('Send it again')}</button>}
      {sent?.me?.streak > 1 && <p className="hk-note">{t('{n} days in a row', { n: sent.me.streak })}</p>}
      {daily && !game.counts && signedIn && <p className="hk-note">{t('Only your first win of the day counts.')}</p>}
      {daily && <p className="hk-note">{t('Next deal in')} <b dir="ltr"><Countdown endsAt={game.endsAt} /></b></p>}
      {signedIn && <button type="button" className={`hk-btn ${daily ? '' : 'hk-btn-main'}`} onClick={onNew}>{t('Play a random deal')}</button>}
      {!signedIn && daily && <button type="button" className="hk-btn hk-btn-main" onClick={() => signIn(href(path))}>{t('Sign in to count this win')}</button>}
      <button type="button" className={`hk-btn ${daily && signedIn ? 'hk-btn-main' : 'hk-btn-quiet'}`} onClick={onLeave}>{daily ? t('See the leaderboard') : t('Done')}</button>
    </div>
  );
}

export function useShell(table) {
  const [deck, setDeck] = useState(savedDeck);
  const [quiet, setQuiet] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [asking, setAsking] = useState(false);
  const [toast, setToast] = useState(null);
  const [said, setSaid] = useState('');
  const [cursor, setCursor] = useState(null);
  const toastTimer = useRef(0);
  const refs = { stage: useRef(null), cards: useRef([]), slots: useRef([]), marker: useRef(null), cursor: useRef(null), trail: useRef(null) };
  const { stage } = refs;

  useEffect(() => {
    setQuiet(isMuted());
    const hide = () => setCursor(null);
    const element = stage.current;
    element.addEventListener('pointerdown', hide);
    return () => {
      clearTimeout(toastTimer.current);
      element.removeEventListener('pointerdown', hide);
    };
  }, [stage]);

  const tell = useCallback((text) => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  return {
    refs,
    deck,
    quiet,
    sheet,
    asking,
    toast,
    said,
    cursor,
    setSheet,
    setAsking,
    setToast,
    setSaid,
    setCursor,
    tell,
    pickDeck(id) {
      saveDeck(id);
      setDeck(id);
      table.current.setDeck(id);
    },
    toggleSound() {
      setMuted(!quiet);
      setQuiet(!quiet);
      unlockSound();
    },
  };
}

export function useWin({ live, table, keep, path, write }) {
  const [sent, setSent] = useState(null);
  const [shown, setShown] = useState(false);
  const timer = useRef(0);

  const readClock = useCallback(() => {
    const now = live.current;
    if (now.endedMs !== null) return now.endedMs;
    return now.game.startedAt ? Date.now() - now.game.startedAt : now.playedMs;
  }, [live]);

  const send = useCallback(async () => {
    const now = live.current;
    if (!now.game.counts) return;
    setSent(null);
    try {
      const answer = await api(path, { method: 'POST', body: { day: now.game.day, moves: write(now.moves) } });
      setSent(answer);
    } catch (err) {
      setSent({ error: err.message, offline: Boolean(err.offline) });
    }
  }, [live, path, write]);

  const finish = useCallback((delay) => {
    const now = live.current;
    now.endedMs = readClock();
    now.won = true;
    keep();
    send();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      playSound('sol_win');
      buzz([30, 60, 30]);
      table.current?.celebrate();
      timer.current = setTimeout(() => setShown(true), isCalm() ? 300 : RESULT_MS);
    }, delay);
  }, [keep, live, readClock, send, table]);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    setShown(false);
    setSent(null);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { readClock, send, finish, stop, sent, shown };
}

export function usePlayedTime(live, keep) {
  useEffect(() => {
    let before = Date.now();
    const count = () => {
      const now = Date.now();
      if (!document.hidden && !live.current.won) live.current.playedMs += Math.min(1500, now - before);
      before = now;
    };
    const id = setInterval(count, 500);
    const save = () => {
      if (document.hidden) keep();
    };
    document.addEventListener('visibilitychange', save);
    window.addEventListener('pagehide', keep);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', save);
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, [live, keep]);
}

export function TableShell({
  shell, game, path, slots, cards, backs, readClock, moves, won, stuck, thinking, hints, shown, sent, signedIn,
  onUndo, onHint, onRestart, onLeave, onNew, onSend,
}) {
  const { t } = useLang();
  const { refs, sheet, setSheet, asking, setAsking, quiet, toast } = shell;
  const daily = game.kind === 'daily';
  return (
    <div className="hk-table sol-table">
      <header className="hk-top sol-top">
        <button type="button" className="hk-icon" onClick={onLeave} aria-label={t('Leave the table')}><Icon d={ICONS.back} /></button>
        <div className="sol-facts hk-note">
          <b>{daily ? t("Today's deal") : t('Random deal')}</b>
          <span><Clock read={readClock} stopped={won} /> <i>{moves === 1 ? t('1 move') : t('{n} moves', { n: moves })}</i></span>
        </div>
        <button type="button" className="hk-icon" onClick={shell.toggleSound} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}><Icon d={quiet ? ICONS.quiet : ICONS.sound} /></button>
        <button type="button" className="hk-icon" onClick={() => setSheet(!sheet)} aria-label={t('Change cards')} aria-expanded={sheet}><Icon d={ICONS.cards} /></button>
      </header>

      <div ref={refs.stage} className="sol-stage" role="group" aria-label={t('Cards. Use the arrow keys and Enter to play.')}>
        {slots.map((slot, i) => (
          <div key={i} ref={(el) => { refs.slots.current[i] = el; }} className={`sol-slot ${slot ? 'sol-slot-home' : ''}`}>
            {slot?.suit && <svg viewBox="0 0 100 100" aria-hidden="true"><path d={SUIT_PATHS[slot.suit]} /></svg>}
            {slot?.again && <svg className="sol-slot-again" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.again} /></svg>}
          </div>
        ))}
        {cards.map((card, i) => (
          <div key={card} ref={(el) => { refs.cards.current[i] = el; }} className="sol-piece" aria-hidden="true"><canvas />{backs && <canvas />}</div>
        ))}
        <div ref={refs.marker} className="sol-marker" />
        <div ref={refs.cursor} className="sol-marker sol-cursor" />
        <canvas ref={refs.trail} className="sol-trail sol-faded" aria-hidden="true" />
      </div>
      <p className="sol-said" aria-live="polite">{shell.said}</p>

      <nav className="sol-tools" aria-label={t('Game')}>
        <button type="button" onClick={onUndo} disabled={moves === 0 || won}><Icon d={ICONS.undo} /><span>{t('Undo')}</span></button>
        <button type="button" onClick={onHint} disabled={won || thinking} className={thinking ? 'sol-thinking' : ''}>
          <Icon d={ICONS.hint} /><span>{daily ? t('Hint ({n})', { n: Math.max(0, DAILY_HINTS - hints) }) : t('Hint')}</span>
        </button>
        <button type="button" onClick={() => setAsking(true)} disabled={moves === 0 || won}><Icon d={ICONS.again} /><span>{t('Start again')}</span></button>
        {!daily && <button type="button" onClick={onNew}><Icon d={ICONS.fresh} /><span>{t('New deal')}</span></button>}
      </nav>

      {stuck && !asking && (
        <div className="sol-stuck hk-panel" role="alert">
          <p>{t('No moves left.')}</p>
          <button type="button" className="hk-btn hk-btn-main" onClick={onUndo}>{t('Undo')}</button>
          <button type="button" className="hk-btn" onClick={onRestart}>{t('Start again')}</button>
        </div>
      )}
      {asking && (
        <>
          <button type="button" className="hk-shade sol-shade" onClick={() => setAsking(false)} aria-label={t('Close')} />
          <div className="sol-stuck hk-panel" role="dialog" aria-label={t('Start again')}>
            <p>{game.counts ? t('Put the cards back? Your clock keeps running.') : t('Put the cards back?')}</p>
            <button type="button" className="hk-btn hk-btn-main" onClick={onRestart} autoFocus>{t('Start again')}</button>
            <button type="button" className="hk-btn" onClick={() => setAsking(false)}>{t('Cancel')}</button>
          </div>
        </>
      )}
      {sheet && (
        <>
          <button type="button" className="hk-shade sol-shade" onClick={() => setSheet(false)} aria-label={t('Close')} />
          <DeckSheet deck={shell.deck} onPick={shell.pickDeck} />
        </>
      )}
      {toast && <p className="hk-toast sol-toast" role="status">{toast}</p>}
      {shown && (
        <Result game={game} sent={sent} clock={readClock()} moves={moves} signedIn={signedIn} path={path} onLeave={onLeave} onNew={onNew} onSend={onSend} />
      )}
    </div>
  );
}
