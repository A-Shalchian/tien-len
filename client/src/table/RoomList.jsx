import { useLang } from '../i18n/index.jsx';

function Room({ room, seats: [taken, size], tags, online, onJoin }) {
  const { t } = useLang();
  const free = size - taken;
  return (
    <li className="rm-room">
      <span className="rm-face" aria-hidden="true">{room.host.trim().slice(0, 1).toUpperCase()}</span>
      <div className="rm-about">
        <b>{t("{host}'s room", { host: room.host })}</b>
        <span className="rm-seats">
          <span aria-hidden="true">{Array.from({ length: size }, (_, i) => <i key={i} className={i < taken ? 'rm-taken' : ''} />)}</span>
          {free === 1 ? t('1 seat left') : t('{n} seats left', { n: free })}
        </span>
      </div>
      <button type="button" className="hk-btn hk-btn-main" disabled={!online} aria-label={t("Join {host}'s room", { host: room.host })} onClick={() => onJoin(room.code)}>{t('Join')}</button>
      <ul className="rm-tags">{tags.filter(Boolean).map((tag) => <li key={tag}>{tag}</li>)}</ul>
    </li>
  );
}

export default function RoomList({ rooms, online, seatsOf, tagsOf, onJoin, onOpen }) {
  const { t } = useLang();
  if (rooms.length === 0) {
    return (
      <div className="rm-empty">
        <h2 className="hk-heading">{t('No rooms are open right now')}</h2>
        <p className="hk-note">{t('Open one and anyone can join you.')}</p>
        <button type="button" className="hk-btn hk-btn-main" onClick={onOpen}>{t('Open my own room')}</button>
      </div>
    );
  }
  return (
    <section>
      <header className="rm-head">
        <h2 className="hk-heading">{t('Open rooms')}</h2>
        <button type="button" className="hk-btn" onClick={onOpen}>{t('Open my own')}</button>
      </header>
      <ul className="rm-list">
        {rooms.map((room) => <Room key={room.code} room={room} seats={seatsOf(room)} tags={tagsOf(room)} online={online} onJoin={onJoin} />)}
      </ul>
    </section>
  );
}
