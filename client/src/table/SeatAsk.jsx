import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import './cards.css';

function ComingBack({ socket, away, asked, error, onClose }) {
  const { t } = useLang();
  const ref = useRef(null);

  useEffect(() => {
    const popup = ref.current;
    popup.showModal();
    return () => popup.close();
  }, []);

  return (
    <dialog ref={ref} className="md-popup" aria-labelledby="seat-ask-title" onCancel={onClose}>
      <div>
        <h2 className="hk-heading" id="seat-ask-title">{asked ? t('Asking the table') : t('Is one of these you?')}</h2>
        <p className="hk-note" role="status">{asked ? t('Waiting for someone to let you in as {name}.', { name: asked }) : t('This game already started. Pick your name and the table can let you back in.')}</p>
        {error && <p className="hk-error" role="alert">{t(error)}</p>}
        {!asked && away.seats.map((seat) => (
          <button key={seat.id} type="button" className="hk-btn" onClick={() => socket.emit('ask-seat', { seat: seat.id })}><bdi>{seat.name}</bdi></button>
        ))}
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onClose}>{asked ? t('Stop asking') : t('None of these')}</button>
      </div>
    </dialog>
  );
}

export default function SeatAsk({ socket, className }) {
  const { t } = useLang();
  const [away, setAway] = useState(null);
  const [asked, setAsked] = useState(null);
  const [error, setError] = useState(null);
  const [guest, setGuest] = useState(null);

  useEffect(() => {
    if (!socket) return undefined;
    const clear = () => {
      setAway(null);
      setAsked(null);
      setError(null);
      setGuest(null);
    };
    const fail = (data) => {
      setAsked(null);
      setError(data.error);
    };
    const events = {
      'seats-away': (data) => {
        clear();
        setAway(data);
      },
      'seat-asked': ({ name }) => {
        setError(null);
        setAsked(name);
      },
      'seat-answer': (data) => (data.yes ? clear() : fail(data)),
      'seat-ask': setGuest,
      'seat-ask-over': ({ id }) => setGuest((now) => (now?.id === id ? null : now)),
      problem: fail,
      'join-error': fail,
      closed: clear,
      'room-closed': clear,
      disconnect: clear,
    };
    for (const [event, handler] of Object.entries(events)) socket.on(event, handler);
    return () => {
      for (const [event, handler] of Object.entries(events)) socket.off(event, handler);
    };
  }, [socket]);

  const close = () => {
    socket.emit('cancel-seat');
    setAway(null);
    setAsked(null);
    setError(null);
  };

  const answer = (yes) => {
    socket.emit('answer-seat', { id: guest.id, yes });
    setGuest(null);
  };

  if (away) return <div className={`hk-ask ${className}`}><ComingBack socket={socket} away={away} asked={asked} error={error} onClose={close} /></div>;
  if (!guest) return null;
  return (
    <div className={`hk-ask ${className} hk-knock`} role="dialog" aria-label={t('{name} wants to come back', { name: guest.name })}>
      <p><b>{t('{name} wants to come back', { name: guest.name })}</b></p>
      <p className="hk-note">{t('They are on another phone or browser. Only say yes if you know it is them, because they will see those cards.')}</p>
      <div>
        <button type="button" className="hk-btn hk-btn-main" onClick={() => answer(true)}>{t('Let them in')}</button>
        <button type="button" className="hk-btn" onClick={() => answer(false)}>{t('No')}</button>
      </div>
    </div>
  );
}
