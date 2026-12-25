import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, getMe } from '../utils/api.js';
import { unlockSound } from '../hokm/sound.js';
import { savedGame, savedOpen, saveGame, saveOpen } from './prefs.js';
import SolitaireLobby from './SolitaireLobby.jsx';
import '../hokm/hokm.css';
import './solitaire.css';

const loadTable = () => import('./SolitaireTable.jsx');
const SolitaireTable = lazy(loadTable);
const CLOSED = 'This deal closed at midnight. There is a new one now.';

const withTimes = (data) => ({ ...data, at: Date.now(), endsAt: Date.now() + data.endsInMs });
const fresh = (kind, deal, day) => ({ kind, deal, day, moves: '', hints: 0, playedMs: 0, won: false, by: null });

export default function SolitaireApp() {
  const [me, setMe] = useState(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [game, setGame] = useState(null);
  const [saved, setSaved] = useState({ daily: null, free: null });
  const person = useRef(null);

  const enter = useCallback((next) => {
    saveGame(next);
    saveOpen(next.kind);
    if (!history.state?.solitaire) history.pushState({ solitaire: true }, '');
    setGame({ ...next, key: `${next.kind}-${Date.now()}` });
  }, []);

  const openDaily = useCallback(async () => {
    const data = withTimes(await api('/solitaire/daily', { method: 'POST', body: {} }));
    const mine = person.current;
    const old = savedGame('daily');
    const kept = old && old.deal === data.deal && old.day === data.day && (!old.by || old.by === mine) ? old : null;
    const counts = Boolean(data.me && !data.me.win);
    const goOn = kept && (!kept.won || counts);
    return {
      ...(goOn ? kept : { ...fresh('daily', data.deal, data.day), hints: kept?.hints ?? 0 }),
      by: mine,
      counts,
      startedAt: counts ? data.at - data.me.elapsedMs : null,
      endsAt: data.endsAt,
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const [user, data] = await Promise.all([getMe(), api('/solitaire')]);
      person.current = user.user?.id ?? null;
      const daily = savedGame('daily');
      setMe(user);
      setInfo(withTimes(data));
      setSaved({ daily: daily?.day === data.day && (!daily.by || daily.by === person.current) ? daily : null, free: savedGame('free') });
      setError(null);
      return { user, data, daily };
    } catch (err) {
      setError(err.message);
      return null;
    }
  }, []);

  useEffect(() => {
    let gone = false;
    const begin = async () => {
      const kind = savedOpen();
      const old = kind && savedGame(kind);
      loadTable().catch(() => {});
      if (old?.kind === 'free' && !old.won) enter(old);
      const loaded = await load();
      if (gone || !loaded) return;
      const { user, data, daily } = loaded;
      const ready = !user.needsConsent;
      const claim = user.user && daily?.won && !daily.by && daily.day === data.day && !data.me?.win;
      const resume = old?.kind === 'daily' && !old.won;
      if (resume && old.day !== data.day) {
        saveOpen(null);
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
  }, [enter, load, openDaily]);

  const close = useCallback(() => {
    saveOpen(null);
    setGame(null);
    load();
  }, [load]);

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

  const play = useCallback(async (what) => {
    unlockSound();
    setBusy(true);
    setError(null);
    try {
      if (what === 'daily') enter(await openDaily());
      else if (what === 'free' && savedGame('free')) enter(savedGame('free'));
      else enter(fresh('free', (await api('/solitaire/deal', { method: 'POST', body: {} })).deal));
    } catch (err) {
      setError(err.message);
      if (err.data?.signIn || err.data?.needsConsent) load();
      throw err;
    } finally {
      setBusy(false);
    }
  }, [enter, load, openDaily]);

  const start = useCallback((what) => play(what).catch(() => {}), [play]);

  if (game) {
    return (
      <Suspense fallback={<div className="hk-table sol-table" />}>
        <SolitaireTable game={game} signedIn={Boolean(me?.user)} onLeave={leave} onNew={play} />
      </Suspense>
    );
  }
  return <SolitaireLobby me={me} info={info} error={error} busy={busy} saved={saved} onPlay={start} onReload={load} />;
}
