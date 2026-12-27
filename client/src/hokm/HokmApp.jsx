import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { connectHokm, reloadOnce } from './socket.js';
import { useChat } from './useChat.js';
import HokmLobby from './HokmLobby.jsx';
import SeatAsk from '../table/SeatAsk.jsx';
import { forgetTable, isMyTable, rememberTable } from '../table/myTables.js';
import './hokm.css';

function codeFromUrl() {
  return globalThis.location?.pathname.match(/^\/hokm\/([A-Z0-9]{4})$/i)?.[1].toUpperCase() || null;
}

const REFRESH_AFTER_HAND_MS = 4500;

export default function HokmApp() {
  const { t, href } = useLang();
  const [Table, setTable] = useState(null);
  const [socket, setSocket] = useState(null);
  const [online, setOnline] = useState(false);
  const [invite, setInvite] = useState(codeFromUrl);
  const [waiting, setWaiting] = useState(null);
  const [first, setFirst] = useState(null);
  const [error, setError] = useState(null);
  const chat = useChat(socket);
  const playing = useRef(false);
  const stale = useRef(false);
  const home = useRef('/hokm');
  home.current = href('/hokm');

  const showCode = useCallback((code) => {
    if (code) rememberTable(code);
    if (codeFromUrl() !== code) history.pushState({}, '', code ? `/hokm/${code}` : home.current);
  }, []);

  const reset = useCallback(() => {
    playing.current = false;
    if (stale.current) setTimeout(reloadOnce, 0);
    setWaiting(null);
    setFirst(null);
    setInvite(null);
  }, []);

  useEffect(() => {
    let unmounted = false;
    import('./HokmTable.jsx').then((module) => {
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
    const s = connectHokm();
    s.on('connect', () => {
      setOnline(true);
      s.emit('rejoin', { playing: playing.current, code: codeFromUrl(), mine: isMyTable(codeFromUrl()) });
    });
    s.on('disconnect', () => setOnline(false));
    s.on('outdated', () => {
      if (playing.current) stale.current = true;
      else reloadOnce();
    });
    s.on('waiting', (data) => {
      setError(null);
      setWaiting(data);
      showCode(data.code);
    });
    s.on('update', (data) => {
      if (stale.current && data.view.result) setTimeout(reloadOnce, REFRESH_AFTER_HAND_MS);
      if (playing.current) return;
      playing.current = true;
      setError(null);
      setWaiting(null);
      setFirst(data);
      showCode(data.code);
    });
    s.on('rejoin-none', () => {
      if (!playing.current) {
        setWaiting(null);
        return;
      }
      reset();
      showCode(null);
      setError('That table has closed.');
    });
    s.on('problem', (data) => setError(data.error));
    s.on('closed', ({ reason }) => {
      reset();
      showCode(null);
      setError(reason);
    });
    const onBack = () => {
      if (codeFromUrl()) return;
      s.emit('leave');
      if (!playing.current) forgetTable();
      reset();
    };
    window.addEventListener('popstate', onBack);
    setSocket(s);
    return () => {
      window.removeEventListener('popstate', onBack);
      s.disconnect();
    };
  }, [Table, reset, showCode]);

  const leave = useCallback(() => {
    socket.emit('leave');
    if (!playing.current) forgetTable();
    reset();
    showCode(null);
  }, [socket, reset, showCode]);

  if (first) {
    return (
      <>
        <Table key={first.code} socket={socket} first={first} chat={chat} online={online} onLeave={leave} />
        <SeatAsk className="hk-ask" socket={socket} />
      </>
    );
  }
  return (
    <>
      <HokmLobby
        socket={socket}
        online={online}
        invite={invite}
        waiting={waiting}
        error={error && t(error)}
        onLeave={leave}
        onError={setError}
      />
      <SeatAsk className="hk-ask" socket={socket} />
    </>
  );
}
