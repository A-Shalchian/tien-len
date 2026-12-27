import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { reloadOnce } from '../hokm/socket.js';
import { connectTienLen, createFeed } from './socket.js';
import { useChat } from './useChat.js';
import { resultMs } from './timing.js';
import TienLenLobby from './TienLenLobby.jsx';
import SeatAsk from '../table/SeatAsk.jsx';
import { forgetTable, isMyTable, rememberTable } from '../table/myTables.js';
import '../hokm/hokm.css';
import './tienlen.css';

const READ_RESULT_MS = 4500;
const TABLE_GONE = 'That table has closed.';

function codeFromUrl() {
  return globalThis.location?.pathname.match(/^\/tien-len\/([A-Z0-9]{4})$/i)?.[1].toUpperCase() || null;
}

export default function TienLenApp() {
  const { t, href } = useLang();
  const [Table, setTable] = useState(null);
  const [link, setLink] = useState(null);
  const [online, setOnline] = useState(false);
  const [invite, setInvite] = useState(codeFromUrl);
  const [waiting, setWaiting] = useState(null);
  const [first, setFirst] = useState(null);
  const [error, setError] = useState(null);
  const socket = link?.socket ?? null;
  const chat = useChat(socket, first?.data.roomCode ?? waiting?.roomCode);
  const now = useRef({ code: null, seated: false, searching: false });
  const stale = useRef(false);
  const home = useRef('/tien-len');
  home.current = href('/tien-len');

  const showCode = useCallback((code) => {
    if (code) rememberTable(code);
    if (codeFromUrl() !== code) history.pushState({}, '', code ? `/tien-len/${code}` : home.current);
  }, []);

  const reset = useCallback(() => {
    now.current = { code: null, seated: false, searching: false };
    if (stale.current) setTimeout(reloadOnce, 0);
    setWaiting(null);
    setFirst(null);
    setInvite(null);
  }, []);

  useEffect(() => {
    let unmounted = false;
    import('./TienLenTable.jsx').then((module) => {
      if (!unmounted) setTable(() => module.default);
    }).catch((err) => {
      if (!unmounted) setTable(() => { throw err; });
    });
    return () => {
      unmounted = true;
    };
  }, []);

  useEffect(() => {
    if (!Table) return undefined;
    const s = connectTienLen();
    let feed = null;
    let wasPlaying = false;

    const sitDown = (event) => (data) => {
      if (now.current.code === data.roomCode) return;
      feed.detach();
      now.current = { code: data.roomCode, seated: true, searching: false, isFriendly: !(data.start ?? data).ranked };
      setError(null);
      setWaiting(null);
      setFirst({ event, data });
      showCode(data.roomCode);
    };
    const wait = (data) => {
      if (now.current.code) return;
      now.current.seated = true;
      now.current.searching = false;
      setError(null);
      setWaiting(data);
      showCode(data.roomCode);
    };
    const close = (reason) => {
      reset();
      showCode(null);
      setError(reason);
    };

    s.on('game-start', sitDown('game-start'));
    s.on('rejoined', sitDown('rejoined'));
    feed = createFeed(s);

    s.on('connect', () => {
      setOnline(true);
      wasPlaying = Boolean(now.current.code);
      s.emit('rejoin', { playing: now.current.seated, code: codeFromUrl(), mine: isMyTable(codeFromUrl()) });
    });
    s.on('disconnect', () => setOnline(false));
    s.on('outdated', () => {
      if (now.current.code || now.current.searching) stale.current = true;
      else reloadOnce();
    });
    s.on('room-created', wait);
    s.on('player-joined', wait);
    s.on('hand-over', (data) => {
      if (stale.current) setTimeout(reloadOnce, resultMs(data) + READ_RESULT_MS);
    });
    s.on('rejoin-none', ({ searching } = {}) => {
      if (searching || !now.current.seated) return;
      if (wasPlaying) close(TABLE_GONE);
      else {
        now.current.seated = false;
        setWaiting(null);
        setError(TABLE_GONE);
        showCode(null);
      }
    });
    s.on('join-error', (data) => setError(data.error));
    s.on('room-closed', ({ reason }) => close(reason));

    const onBack = () => {
      if (codeFromUrl()) return;
      if (now.current.code) {
        history.pushState({}, '', `/tien-len/${now.current.code}`);
        feed.push('back');
        return;
      }
      if (now.current.seated) {
        s.emit('leave-room');
        forgetTable();
      }
      reset();
    };
    window.addEventListener('popstate', onBack);
    setLink({ socket: s, feed });
    return () => {
      window.removeEventListener('popstate', onBack);
      s.disconnect();
    };
  }, [Table, reset, showCode]);

  const leave = useCallback(() => {
    socket.emit('leave-room');
    if (!now.current.isFriendly) forgetTable();
    reset();
    showCode(null);
  }, [socket, reset, showCode]);

  const onSearching = useCallback((searching) => {
    now.current.searching = searching;
  }, []);

  if (first) {
    return (
      <>
        <Table key={first.data.roomCode} socket={socket} feed={link.feed} first={first} chat={chat} online={online} onLeave={leave} />
        <SeatAsk className="tl-ask" socket={socket} />
      </>
    );
  }
  return (
    <>
      <TienLenLobby
        socket={socket}
        online={online}
        invite={invite}
        waiting={waiting}
        error={error && t(error)}
        onLeave={leave}
        onError={setError}
        onSearching={onSearching}
      />
      <SeatAsk className="tl-ask" socket={socket} />
    </>
  );
}
