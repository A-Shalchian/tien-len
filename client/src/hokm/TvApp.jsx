import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { connectScreen, reloadOnce } from './socket.js';
import { unlockSound } from './sound.js';
import { useAwake, useIdle } from './useScreen.js';
import './hokm.css';
import './watch.css';
import '../tienlen/tienlen.css';
import '../pasur/pasur.css';
import '../khabis/khabis.css';

const TvTable = lazy(() => import('./TvTable.jsx'));
const TienLenTv = lazy(() => import('../tienlen/TvTable.jsx'));
const PasurTv = lazy(() => import('../pasur/TvTable.jsx'));
const KhabisTv = lazy(() => import('../khabis/TvTable.jsx'));
const QrCode = lazy(() => import('./QrCode.jsx'));

const TABLES = { tienlen: TienLenTv, pasur: PasurTv, khabis: KhabisTv };
const LOOKS = { tienlen: 'tl-lobby', pasur: 'ps-lobby', khabis: 'kb-lobby' };
const LINKS = { tienlen: 'room', pasur: 'pasur', khabis: 'khabis' };

const TV_PATH = /^\/tv\/([A-Z0-9]{4})$/i;
const codeFromUrl = () => globalThis.location?.pathname.match(TV_PATH)?.[1].toUpperCase() || null;

function Seats({ table, idle, onLeave }) {
  const { t } = useLang();
  useAwake();
  const { game, code, seats, size } = table;
  const link = `${window.location.origin}/${LINKS[game] ?? 'hokm'}/${code}`;
  return (
    <div className={`hk-table hk-tv-wait ${LOOKS[game] ?? ''} ${idle ? 'hk-tv-idle' : ''}`}>
      <div className="hk-tv-seats">
        <h1>{t('Waiting for players')}</h1>
        <p className="hk-label">{t('Table code')}</p>
        <p className="hk-code">{code}</p>
        <ul>
          {seats.map((s, p) => <li key={p}>{s.name}{s.away && <em> {t('away')}</em>}</li>)}
          {Array.from({ length: size - seats.length }, (_, i) => <li key={`free${i}`} className="hk-seat-free">{t('Free seat')}</li>)}
        </ul>
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Stop watching')}</button>
      </div>
      <figure>
        <Suspense fallback={<span className="hk-qr" />}><QrCode text={link} label={t('Scan to take a seat')} /></Suspense>
        <figcaption>{t('Scan to take a seat')}</figcaption>
      </figure>
    </div>
  );
}

function Watching(props) {
  useAwake();
  const Table = TABLES[props.first.game] ?? TvTable;
  return <Table {...props} />;
}

export default function TvApp() {
  const { t, href } = useLang();
  const idle = useIdle();
  const [socket, setSocket] = useState(null);
  const [online, setOnline] = useState(false);
  const [typed, setTyped] = useState('');
  const [table, setTable] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(false);
  const code = useRef(null);
  const seen = useRef(null);
  const latest = useRef(null);
  const home = useRef('/tv');
  home.current = href('/tv');

  const showCode = useCallback((next) => {
    code.current = next;
    if (codeFromUrl() !== next) history.replaceState({}, '', next ? `/tv/${next}` : home.current);
  }, []);

  const show = useCallback((next) => {
    seen.current = next;
    setTable(next);
  }, []);

  useEffect(() => {
    code.current = codeFromUrl();
    if (code.current) setAsking(true);
    const s = connectScreen();
    s.on('connect', () => {
      setOnline(true);
      if (code.current) s.emit('watch', { code: code.current });
    });
    s.on('disconnect', () => setOnline(false));
    s.on('outdated', reloadOnce);
    s.on('watch', (update) => {
      latest.current = update;
      setError(null);
      setAsking(false);
      showCode(update.code);
      if (!update.view || !seen.current?.view) show(update);
    });
    s.on('seats', ({ seats }) => {
      if (seen.current && !seen.current.view) show({ ...seen.current, seats });
    });
    s.on('watch-over', ({ reason }) => {
      setAsking(false);
      showCode(null);
      show(null);
      setError(reason);
    });
    setSocket(s);
    return () => s.disconnect();
  }, [show, showCode]);

  const watch = (e) => {
    e.preventDefault();
    const wanted = typed.trim().toUpperCase();
    if (wanted.length < 4) return;
    unlockSound();
    setError(null);
    setAsking(true);
    code.current = wanted;
    socket.emit('watch', { code: wanted });
  };

  const leave = () => {
    socket.emit('unwatch');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    showCode(null);
    show(null);
    setAsking(false);
  };

  if (table?.view) return <Suspense fallback={<div className="hk-table" />}><Watching key={table.code} socket={socket} first={table} latest={latest} online={online} idle={idle} onLeave={leave} /></Suspense>;
  if (table) return <Seats table={table} idle={idle} onLeave={leave} />;
  return (
    <div className="hk-lobby hk-tv-lobby">
      <header className="hk-title">
        <h1>{t('Watch your table on a TV')}</h1>
        <p className="hk-note">{t('Open this page on the big screen and type the table code. Everyone in the room can follow the game.')}</p>
      </header>
      {error && <p className="hk-error" role="alert">{t(error)}</p>}
      <form className="hk-join hk-tv-join" onSubmit={watch}>
        <input
          aria-label={t('Table code')}
          placeholder={t('Table code')}
          value={typed}
          maxLength={4}
          autoCapitalize="characters"
          autoComplete="off"
          autoFocus
          onChange={(e) => setTyped(e.target.value.toUpperCase())}
        />
        <button type="submit" className="hk-btn hk-btn-main" disabled={!online || asking || typed.trim().length < 4}>{asking ? t('Connecting...') : t('Watch')}</button>
      </form>
      <ul className="hk-tv-facts">
        <li>{t('Players find the code under the TV button at their table.')}</li>
        <li>{t('The TV shows the table and the score. Hands stay hidden until the hand is over.')}</li>
        <li>{t('Works for every game here. No account needed.')}</li>
      </ul>
      <a className="hk-rules-link" href={href('/tien-len')}>{t('Play Tiến Lên')}</a>
      <a className="hk-rules-link" href={href('/hokm')}>{t('Play Hokm')}</a>
      <a className="hk-rules-link" href={href('/pasur')}>{t('Play Pasur')}</a>
      <a className="hk-rules-link" href={href('/khabis')}>{t('Play 7 Khabis')}</a>
      <SiteFooter />
    </div>
  );
}
