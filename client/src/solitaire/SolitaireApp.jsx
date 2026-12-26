import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, getMe } from '../utils/api.js';
import { unlockSound } from '../hokm/sound.js';
import { dropKlondike, savedOpen, saveOpen } from './prefs.js';
import { VARIANTS } from './variants.js';
import SolitaireLobby from './SolitaireLobby.jsx';
import '../hokm/hokm.css';
import './solitaire.css';

const LOAD = {
  freecell: () => import('./SolitaireTable.jsx'),
  klondike: () => import('./KlondikeTable.jsx'),
};
const TABLES = { freecell: lazy(LOAD.freecell), klondike: lazy(LOAD.klondike) };
const CLOSED = 'This deal closed at midnight. There is a new one now.';

const withTimes = (data) => ({ ...data, at: Date.now(), endsAt: Date.now() + data.endsInMs });

export default function SolitaireApp({ variant: name }) {
  const variant = VARIANTS[name];
  const Table = TABLES[name];
  const [me, setMe] = useState(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [game, setGame] = useState(null);
  const [saved, setSaved] = useState({ daily: null, free: null });
  const person = useRef(null);
  const notice = useRef(null);

  const enter = useCallback((next) => {
    variant.save(next);
    saveOpen(next.kind, name);
    if (!history.state?.solitaire) history.pushState({ solitaire: true }, '');
    setGame({ ...next, key: `${next.kind}-${Date.now()}` });
  }, [name, variant]);

  const openDaily = useCallback(async () => {
    const data = withTimes(await api(`${variant.api}/daily`, { method: 'POST', body: {} }));
    const mine = person.current;
    const old = variant.saved('daily');
    const kept = old && variant.isSame(old, data) && (!old.by || old.by === mine) ? old : null;
    const counts = Boolean(data.me && !data.me.win);
    const goOn = kept && (!kept.won || counts);
    return {
      ...(goOn ? kept : { ...variant.daily(data), hints: kept?.hints ?? 0 }),
      by: mine,
      counts,
      startedAt: counts ? data.at - data.me.elapsedMs : null,
      endsAt: data.endsAt,
    };
  }, [variant]);

  const load = useCallback(async () => {
    try {
      const [user, data] = await Promise.all([getMe(), api(variant.api)]);
      person.current = user.user?.id ?? null;
      const daily = variant.saved('daily');
      setMe(user);
      setInfo(withTimes(data));
      setSaved({ daily: daily?.day === data.day && (!daily.by || daily.by === person.current) ? daily : null, free: variant.saved('free') });
      setError(notice.current);
      notice.current = null;
      return { user, data, daily };
    } catch (err) {
      setError(err.message);
      return null;
    }
  }, [variant]);

  useEffect(() => {
    let gone = false;
    const begin = async () => {
      const kind = savedOpen(name);
      const old = kind && variant.saved(kind);
      LOAD[name]().catch(() => {});
      if (old?.kind === 'free' && !old.won) enter(old);
      const loaded = await load();
      if (gone || !loaded) return;
      const { user, data, daily } = loaded;
      const ready = !user.needsConsent;
      const claim = user.user && daily?.won && !daily.by && daily.day === data.day && !data.me?.win;
      const resume = old?.kind === 'daily' && !old.won;
      if (resume && old.day !== data.day) {
        saveOpen(null, name);
        setError(CLOSED);
      } else if (ready && (resume || claim)) {
        try {
          const next = await openDaily();
          if (!gone) enter(next);
        } catch (err) {
          if (!gone) setError(err.message);
        }
      }
    };
    begin();
    return () => {
      gone = true;
    };
  }, [enter, load, name, openDaily, variant]);

  const close = useCallback(() => {
    saveOpen(null, name);
    setGame(null);
    load();
  }, [load, name]);

  useEffect(() => {
    const onBack = () => {
      if (!history.state?.solitaire) close();
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [close]);

  const leave = useCallback(() => {
    if (history.state?.solitaire) history.back();
    else close();
  }, [close]);

  const broken = useCallback((kind, message) => {
    if (kind === 'free') dropKlondike(kind);
    notice.current = message;
    leave();
  }, [leave]);

  const play = useCallback(async (what, draw) => {
    unlockSound();
    setBusy(true);
    setError(null);
    try {
      if (what === 'daily') enter(await openDaily());
      else if (what === 'free' && variant.saved('free')) enter(variant.saved('free'));
      else enter(variant.random(await api(`${variant.api}/deal`, { method: 'POST', body: draw ? { draw } : {} }), draw));
    } catch (err) {
      setError(err.message);
      if (err.data?.signIn || err.data?.needsConsent) load();
      throw err;
    } finally {
      setBusy(false);
    }
  }, [enter, load, openDaily, variant]);

  const start = useCallback((what, draw) => play(what, draw).catch(() => {}), [play]);

  if (game) {
    return (
      <Suspense fallback={<div className="hk-table sol-table" />}>
        <Table game={game} path={variant.path} signedIn={Boolean(me?.user)} onLeave={leave} onNew={play} onBroken={broken} />
      </Suspense>
    );
  }
  return <SolitaireLobby variant={variant} me={me} info={info} error={error} busy={busy} saved={saved} onPlay={start} onReload={load} />;
}
