import { useEffect, useState } from 'react';
import { useLang } from '../i18n/index.jsx';

export function useOpenTables(socket, browsing) {
  const [tables, setTables] = useState([]);

  useEffect(() => {
    if (!socket || !browsing) return undefined;
    const watch = () => socket.emit('watch-rooms');
    if (socket.connected) watch();
    socket.on('connect', watch);
    socket.on('room-list', setTables);
    return () => {
      socket.off('connect', watch);
      socket.off('room-list', setTables);
      socket.emit('unwatch-rooms');
    };
  }, [socket, browsing]);

  return tables;
}

export default function OpenTables({ tables, online, detailsOf, tagOf, onJoin }) {
  const { t } = useLang();
  if (tables.length === 0) return <p className="hk-note">{t('No open tables right now.')}</p>;
  return (
    <ul className="hk-rooms">
      {tables.map((table) => (
        <li key={table.code}>
          <span>
            <b>{t("{host}'s room", { host: table.host })}{tagOf?.(table) && <em className="hk-room-tag">{tagOf(table)}</em>}</b>
            <small>{detailsOf(table).filter(Boolean).join(' · ')}</small>
          </span>
          <button type="button" className="hk-btn" disabled={!online} onClick={() => onJoin(table.code)}>{t('Join')}</button>
        </li>
      ))}
    </ul>
  );
}
