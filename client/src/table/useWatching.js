import { useEffect, useRef, useState } from 'react';
import { playSound } from '../hokm/sound.js';

const POP_MS = 3400;
const TOO_FAR_BEHIND = 3;

export function useWatching({ socket, first, latest, ready, show, setSeats, onLook }) {
  const [clock, setClock] = useState(null);
  const [paused, setPaused] = useState(first.paused);
  const [pops, setPops] = useState([]);
  const queue = useRef([]);
  const wake = useRef(() => {});

  useEffect(() => {
    let alive = true;
    let running = false;
    let started = false;
    const look = { deck: first.deck, cloth: first.cloth };
    const timers = new Set();
    const stamp = ({ msLeft, budget }) => (msLeft === null || msLeft === undefined ? null : { deadline: Date.now() + msLeft, budget });
    const changeLook = (name, id) => {
      if (!id || id === look[name]) return;
      look[name] = id;
      onLook(name, id);
    };

    const run = async () => {
      if (running || !started) return;
      running = true;
      while (alive && queue.current.length > 0) {
        const behind = queue.current.length > TOO_FAR_BEHIND;
        const update = behind ? queue.current.at(-1) : queue.current.shift();
        if (behind) queue.current = [];
        setClock(update.clock);
        changeLook('deck', update.deck);
        changeLook('cloth', update.cloth);
        await show(behind ? { ...update, events: [] } : update);
      }
      running = false;
    };
    wake.current = () => {
      started = true;
      run();
    };

    const onWatch = (update) => {
      if (!update.view) return;
      setPaused(update.paused);
      queue.current.push({ ...update, clock: stamp(update) });
      run();
    };
    const onSeats = ({ seats }) => setSeats(seats);
    const onPaused = (pause) => {
      for (const update of queue.current) update.clock = null;
      setClock(null);
      setPaused(pause);
    };
    const onResumed = (data) => {
      setPaused(null);
      const last = queue.current.at(-1);
      if (last) last.clock = stamp(data);
      else setClock(stamp(data));
    };
    const onDeck = ({ deck }) => changeLook('deck', deck);
    const onCloth = ({ cloth }) => changeLook('cloth', cloth);
    const onEmote = ({ p, id }) => {
      const key = `${Date.now()}-${Math.random()}`;
      setPops((list) => [...list.filter((x) => x.p !== p), { key, p, id }]);
      playSound('pop');
      const timer = setTimeout(() => {
        timers.delete(timer);
        setPops((list) => list.filter((x) => x.key !== key));
      }, POP_MS);
      timers.add(timer);
    };
    const listeners = { watch: onWatch, seats: onSeats, paused: onPaused, resumed: onResumed, deck: onDeck, cloth: onCloth, emote: onEmote };
    for (const [event, listener] of Object.entries(listeners)) socket.on(event, listener);
    queue.current = [first, ...(latest.current === first ? [] : [{ ...latest.current, events: [] }])].map((update) => ({ ...update, clock: stamp(update) }));
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      for (const [event, listener] of Object.entries(listeners)) socket.off(event, listener);
    };
  }, [socket]);

  useEffect(() => {
    if (ready) wake.current();
  }, [ready]);

  return { clock: paused ? null : clock, paused, pops };
}
