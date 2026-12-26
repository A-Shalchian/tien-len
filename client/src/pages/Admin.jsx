import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import { formatDateTime } from '../i18n/describe.js';
import { goalText } from '../khabis/texts.js';
import { PAGES } from '../utils/pages.js';
import { DayChart, Meter } from './AdminCharts.jsx';
import Players, { Change, Fact } from './AdminPlayers.jsx';
import { ago, lasted, signed, size, REASONS } from './adminText.js';
import './scores.css';
import './admin.css';

const LIVE_MS = 10000;
const OVERVIEW_MS = 60000;
const IDLE_MS = 15 * 60000;

const TABS = { now: 'Now', visits: 'Visits', players: 'Players', games: 'Games', site: 'Site', chips: 'Chips', history: 'History' };

const STATUS = {
  waiting: 'Waiting for players',
  playing: 'Hand in play',
  between: 'Between hands',
  paused: 'Paused',
  over: 'Match over',
};

const BLOCKS = {
  page: 'Pages and files',
  api: 'Page data',
  'sign-in': 'Sign-in',
  invite: 'Invite links',
  connect: 'New game connections',
  open: 'Open game connections',
  rooms: 'Opening and joining rooms',
  codes: 'Wrong room codes',
  events: 'Moves in a game',
  chat: 'Chat with strangers',
  solitaire: 'Solitaire',
  account: 'Daily limit of an account',
  download: 'Downloads of one network',
};

const PLAN = { data: 'Data sent', database: 'Database size', awake: 'Hours awake' };

function useWatching() {
  const [watching, setWatching] = useState(true);
  useEffect(() => {
    let timer;
    const wake = () => {
      clearTimeout(timer);
      setWatching(!document.hidden);
      if (!document.hidden) timer = setTimeout(() => setWatching(false), IDLE_MS);
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    wake();
    document.addEventListener('visibilitychange', wake);
    for (const name of events) window.addEventListener(name, wake, { passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      for (const name of events) window.removeEventListener(name, wake);
    };
  }, []);
  return watching;
}

function usePolled(path, ms, watching) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(() => api(path)
    .then((data) => setState({ data, error: null }))
    .catch((e) => setState((old) => ({ data: e.message === 'Not found' ? null : old.data, error: e.message }))), [path]);
  useEffect(() => {
    if (!watching) return undefined;
    load();
    const id = setInterval(load, ms);
    return () => clearInterval(id);
  }, [load, ms, watching]);
  return { ...state, load };
}

function fromHash() {
  const [tab, id] = window.location.hash.slice(1).split('/');
  return { tab: Object.hasOwn(TABS, tab) ? tab : 'now', playerId: (tab === 'players' && id) || null };
}

export default function Admin() {
  const { t } = useLang();
  const watching = useWatching();
  const live = usePolled('/admin/live', LIVE_MS, watching);
  const totals = usePolled('/admin/overview', OVERVIEW_MS, watching);
  const error = live.error || totals.error;

  let body;
  if (error === 'Not found') body = <p className="st-lead">{t('This page is only for admins.')}</p>;
  else if (live.data && totals.data) body = <Dashboard live={live} totals={totals} error={error} watching={watching} />;
  else body = <p className="st-lead">{t(error || 'Loading...')}</p>;

  return (
    <div className="st">
      <div className="st-inner">{body}</div>
    </div>
  );
}

function Dashboard({ live, totals, error, watching }) {
  const { t, locale } = useLang();
  const [{ tab, playerId }, setPlace] = useState(fromHash);
  const now = live.data;
  const all = totals.data;
  const n = (v) => Number(v).toLocaleString(locale);

  const panel = useRef(null);
  const tabs = useRef(null);
  const arrived = useRef(false);

  useEffect(() => {
    if (arrived.current) panel.current.scrollIntoView({ block: 'start' });
    arrived.current = true;
    const strip = tabs.current;
    const on = strip.querySelector('[aria-current]');
    strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2;
  }, [tab, playerId]);

  useEffect(() => {
    const follow = () => setPlace(fromHash());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  const go = (next, id) => { window.location.hash = id ? `${next}/${id}` : next; };
  const openPlayer = (id) => go('players', id);
  const refresh = () => Promise.all([live.load(), totals.load()]);

  const count = (days) => days.reduce((sum, d) => sum + d.counts.reduce((a, b) => a + b, 0), 0);
  const played = (days) => count(all.games.tienlen.days.slice(-days)) + count(all.games.hokm.days.slice(-days)) + count(all.games.pasur.days.slice(-days)) + count(all.games.khabis.days.slice(-days)) + count(all.games.solitaire.days.slice(-days)) + count(all.games.klondike.days.slice(-days));
  const meters = Object.keys(PLAN).map((key) => ({ key, ...all.plan[key], share: all.plan[key].used / all.plan[key].limit }));
  const memory = now.server.memory;
  const tables = tablesOf(now);
  const playing = tables.filter(isPlaying);

  const alerts = [
    ...meters.filter((m) => m.level !== 'ok').map((m) => ({ tab: 'site', level: m.level, text: t('{name} is at {n}% of the free plan', { name: t(PLAN[m.key]), n: Math.floor(m.share * 100) }) })),
    ...(memory.level === 'ok' ? [] : [{ tab: 'site', level: memory.level, text: t('Memory is at {n}%', { n: Math.floor((memory.used / memory.limit) * 100) }) }]),
    ...(all.health.errorsToday ? [{ tab: 'site', level: 'warn', text: t('Server errors in 24 hours: {n}', { n: n(all.health.errorsToday) }) }] : []),
    ...(all.chips.farms.length ? [{ tab: 'chips', level: 'warn', text: t('Possible chip farming: {n}', { n: all.chips.farms.length }) }] : []),
  ];

  return (
    <div className="st-wide dash">
      <header className="dash-head">
        <h1 className="st-title">{t('Admin')}</h1>
        <span className="st-small st-muted">
          {watching ? t('Updated {time}', { time: new Date(now.at).toLocaleTimeString(locale) }) : t('Paused. Tap anywhere to go on.')}
        </span>
        <button className="st-btn st-btn-ghost" onClick={refresh}>{t('Refresh')}</button>
      </header>
      {error && <p className="st-error" role="alert">{t(error)}</p>}

      <div className="dash-tiles">
        <Tile label={t('People online')} value={n(now.connections)} note={t('{n} at a table', { n: n(now.tienlen.people + now.hokm.people + now.pasur.people + now.khabis.people) })} onClick={() => go('now')} />
        <Tile label={t('Games now')} value={n(playing.length)} note={Object.entries(GAME_NAMES).map(([game, name]) => `${t(name)}: ${n(playing.filter((r) => r.game === game).length)}`).join(t(', '))} onClick={() => go('now')} />
        <Tile label={t('Visitors today')} value={n(all.visits.visitors.today)} note={t('{n} pages opened', { n: n(all.visits.views.today) })} onClick={() => go('visits')} />
        <Tile label={t('Games today')} value={n(played(1))} note={t('{n} this week', { n: n(played(7)) })} onClick={() => go('games')} />
        <Tile label={t('Players in total')} value={n(all.players.total)} note={t('{n} active this week', { n: n(all.players.activeWeek) })} onClick={() => go('players')} />
        <Tile label={t('New this week')} value={n(all.players.week)} note={t('{n} in 24 hours', { n: n(all.players.today) })} onClick={() => go('players')} />
      </div>

      {alerts.length > 0 && (
        <ul className="dash-alerts">
          {alerts.map((a) => (
            <li key={a.text}>
              <button type="button" className={`dash-alert dash-${a.level}`} onClick={() => go(a.tab)}>{a.text}</button>
            </li>
          ))}
        </ul>
      )}

      <nav className="dash-tabs" ref={tabs} aria-label={t('Admin')}>
        {Object.entries(TABS).map(([key, label]) => (
          <a key={key} href={`#${key}`} aria-current={tab === key ? 'page' : undefined}>{t(label)}</a>
        ))}
      </nav>

      <div className="dash-panel" ref={panel}>
        {tab === 'now' && <Now tables={tables} queues={now.tienlen.queues} onChanged={refresh} onOpen={openPlayer} />}
        {tab === 'visits' && <Visits visits={all.visits} />}
        {tab === 'players' && <Players data={all.players} playerId={playerId} onOpen={openPlayer} onChanged={totals.load} />}
        {tab === 'games' && <Games games={all.games} />}
        {tab === 'site' && <Site plan={all.plan} health={all.health} server={now.server} />}
        {tab === 'chips' && <Chips chips={all.chips} onOpen={openPlayer} />}
        {tab === 'history' && <History actions={all.actions} onOpen={openPlayer} />}
      </div>
    </div>
  );
}

function Tile({ label, value, note, onClick }) {
  return (
    <button type="button" className="st-card dash-tile" onClick={onClick}>
      <span>{label}</span>
      <strong>{value}</strong>
      <span className="dash-tile-note">{note}</span>
    </button>
  );
}

const GAME_NAMES = { tienlen: 'Tiến Lên', hokm: 'Hokm', pasur: 'Pasur', khabis: '7 Khabis' };
const isPlaying = (room) => room.status === 'playing' || room.status === 'between' || room.status === 'paused';
const peopleAt = (room) => room.players.filter((p) => !p.isBot && !p.away).length;

function tablesOf(live) {
  const named = (game, rooms) => rooms.map((room) => ({ ...room, game }));
  return [...named('tienlen', live.tienlen.rooms), ...named('hokm', live.hokm.rooms), ...named('pasur', live.pasur.rooms), ...named('khabis', live.khabis.rooms)]
    .sort((a, b) => peopleAt(b) - peopleAt(a) || new Date(b.createdAt) - new Date(a.createdAt));
}

function Now({ tables, queues, onChanged, onOpen }) {
  const { t } = useLang();
  const playing = tables.filter(isPlaying);
  const waiting = tables.filter((room) => !isPlaying(room));
  const list = (rooms) => (
    <ul className="dash-tables">
      {rooms.map((room) => <Room key={room.game + room.code} room={room} onClosed={onChanged} onOpen={onOpen} />)}
    </ul>
  );
  return (
    <>
      <div className="dash-two">
        <section className="st-card dash-block">
          <h2 className="st-strong">{t('Playing now')}</h2>
          {playing.length === 0 ? <p className="st-muted">{t('Nobody is playing right now.')}</p> : list(playing)}
        </section>
        <section className="st-card dash-block">
          <h2 className="st-strong">{t('Waiting to play')}</h2>
          {waiting.length + queues.length === 0 && <p className="st-muted">{t('Nobody is waiting.')}</p>}
          {queues.length > 0 && (
            <ul className="dash-rows">
              {queues.map((q) => (
                <li key={`${q.stake}-${q.maxPlayers}`}>
                  <span>
                    <strong>{q.players.map((p) => p.nickname).join(t(', '))}</strong>
                    <span className="st-small st-muted dash-line-note">
                      {[t('Quick Match queue'), t('{n} per point', { n: q.stake }), t('{n} players', { n: q.maxPlayers })].join(t(', '))}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {waiting.length > 0 && list(waiting)}
        </section>
      </div>
      <p className="st-small st-muted">{t('Online means a game page is open. Tap a table to see more or close it.')}</p>
    </>
  );
}

function badgesOf(t, room) {
  if (room.game === 'hokm') {
    return [room.size === 4 ? t('2 vs 2') : t('1 vs 1'), room.chaos && t('Chaos'), room.isPublic && t('Public room'), t('First to {n}', { n: room.target })].filter(Boolean);
  }
  if (room.game === 'pasur') {
    return [t('{n} players', { n: room.size }), room.isPublic && t('Public room'), t('First to {n}', { n: room.target })].filter(Boolean);
  }
  if (room.game === 'khabis') {
    return [t('{n} players', { n: room.size }), room.isPublic && t('Public room'), goalText(t, room.options)].filter(Boolean);
  }
  const kind = room.ranked ? 'Quick Match' : room.isPublic ? 'Public room' : 'Private room';
  return [t(kind), t('{n} per point', { n: room.stake })];
}

function namesOf(t, room) {
  const people = room.players.filter((p) => !p.isBot).map((p) => (p.away ? t('{name} (away)', { name: p.nickname }) : p.nickname));
  const bots = room.players.length - people.length;
  return [...people, ...(bots ? [bots === 1 ? t('1 bot') : t('{n} bots', { n: bots })] : [])].join(t(', '));
}

function Room({ room, onClosed, onOpen }) {
  const { t, locale, num } = useLang();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(null);

  const close = () => {
    if (!confirm) {
      setConfirm(true);
      return;
    }
    api(`/admin/${room.game === 'tienlen' ? 'rooms' : room.game}/${room.code}/close`, { method: 'POST', body: {} })
      .then(onClosed)
      .catch((e) => {
        setError(e.message);
        setConfirm(false);
      });
  };

  return (
    <li>
      <details>
        <summary>
          <span className={`dash-game dash-game-${room.game}`}>{t(GAME_NAMES[room.game])}</span>
          <span className="dash-who">
            <strong>{namesOf(t, room)}</strong>
            <span className="st-small st-muted">
              {[t(STATUS[room.status]), room.scores && num(room.scores.join(' : ')), lasted(t, room.createdAt)].filter(Boolean).join(t(', '))}
            </span>
          </span>
        </summary>
        <div className="dash-room">
          <div className="dash-tags">
            <strong className="dash-code">{room.code}</strong>
            {badgesOf(t, room).map((text) => <span key={text} className="st-badge">{text}</span>)}
          </div>
          <ul className="dash-rows">
            {room.players.map((p, i) => (
              <li key={i}>
                <span className="dash-tags">
                  {p.userId ? <button type="button" className="dash-name" onClick={() => onOpen(p.userId)}>{p.nickname}</button> : p.nickname}
                  {p.isBot && <span className="dash-tag">{t('Bot')}</span>}
                  {p.away && <span className="dash-tag dash-tag-away">{t('Away')}</span>}
                </span>
                {room.game === 'tienlen' && (
                  <span className="st-small st-muted">
                    {[p.cards !== null && t('{n} cards', { n: p.cards }), p.balance !== null && t('{n} chips', { n: p.balance.toLocaleString(locale) })].filter(Boolean).join(t(', '))}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {error && <p className="st-error">{t(error)}</p>}
          <button className="st-btn st-btn-danger" onClick={close} onBlur={() => setConfirm(false)}>
            {confirm ? t('Tap again to close it') : t('Close table')}
          </button>
        </div>
      </details>
    </li>
  );
}

function Periods({ title, first, rows, children }) {
  const { t, locale } = useLang();
  const cell = (v) => v.toLocaleString(locale);
  return (
    <section className="st-card dash-block">
      <h2 className="st-strong">{title}</h2>
      {rows.length === 0 ? <p className="st-muted">{t('Nothing here.')}</p> : (
        <table className="st-table">
          <thead><tr><th className="st-left">{first}</th><th>{t('Today')}</th><th>{t('7 days')}</th><th>{t('30 days')}</th></tr></thead>
          <tbody>
            {rows.map(([label, row]) => (
              <tr key={label}><td className="st-left dash-wrap">{label}</td><td>{cell(row.today)}</td><td>{cell(row.week)}</td><td>{cell(row.month)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {children}
    </section>
  );
}

function Visits({ visits }) {
  const { t, locale } = useLang();
  return (
    <>
      <div className="dash-two">
        <DayChart title={t('Visitors per day')} days={visits.visitorDays} series={['Visitors']} />
        <DayChart title={t('Pages opened per day')} days={visits.viewDays} series={['Pages opened']} />
        <Periods title={t('Visitors by page')} first={t('Page')} rows={[[t('Everyone'), visits.visitors], ...visits.pages.map((p) => [t(PAGES[p.page]), p.visitors])]} />
        <Periods title={t('Pages opened')} first={t('Page')} rows={[[t('Everything'), visits.views], ...visits.pages.map((p) => [t(PAGES[p.page]), p.views])]} />
        <Periods title={t('Where people came from')} first={t('Website')} rows={visits.sources.map((s) => [s.site === 'other' ? t('Other websites') : s.site, s])}>
          <p className="st-small st-muted">{t('Only when a link on another website brought them.')}</p>
        </Periods>
      </div>
      <p className="st-small st-muted">
        {t('A visitor who comes back on another day counts again. Bots and this page are left out. Days start at midnight UTC.')}
        {visits.since && ` ${t('Counted from {date}.', { date: formatDateTime(locale, `${visits.since}T12:00:00`) })}`}
      </p>
    </>
  );
}

function Games({ games }) {
  const { t, locale } = useLang();
  const n = (v) => v.toLocaleString(locale);
  const { tienlen, hokm, pasur, khabis, solitaire, klondike, tracker } = games;
  const sum = (counts) => counts.reduce((a, b) => a + b, 0);
  const rows = [
    [`${t('Tiến Lên')}: ${t('Quick Match')}`, tienlen.totals[0]],
    [`${t('Tiến Lên')}: ${t('Other rooms')}`, tienlen.totals[1]],
    [`${t('Hokm')}: ${t('1 vs 1')}`, hokm.totals[0]],
    [`${t('Hokm')}: ${t('2 vs 2')}`, hokm.totals[1]],
    [`${t('Hokm')}: ${t('Chaos')}`, hokm.totals[2]],
    ...[2, 3, 4].map((size, i) => [`${t('Pasur')}: ${t('{n} players', { n: size })}`, pasur.totals[i]]),
    [t('7 Khabis'), sum(khabis.totals)],
    ...[['Klondike', klondike], ['FreeCell', solitaire]].flatMap(([name, { totals, won }]) => [
      [`${t(name)}: ${t("Today's deal")}`, totals[0]],
      [`${t(name)}: ${t('Random deals')}`, totals[1]],
      [`${t(name)}: ${t('Wins on the leaderboard')}`, won],
    ]),
  ];
  return (
    <>
      <div className="dash-two">
        <DayChart title={t('Tiến Lên hands')} days={tienlen.days} series={['Quick Match', 'Other rooms']} />
        <DayChart title={t('Hokm matches finished')} days={hokm.days} series={['1 vs 1', '2 vs 2', 'Chaos']} />
        <DayChart title={t('Pasur matches finished')} days={pasur.days} series={['2 players', '3 players', '4 players']} />
        <DayChart title={t('7 Khabis matches finished')} days={khabis.days.map((day) => ({ ...day, counts: [sum(day.counts)] }))} series={['All matches']} />
        <DayChart title={t('Klondike deals opened')} days={klondike.days} series={["Today's deal", 'Random deals']} />
        <DayChart title={t('FreeCell deals opened')} days={solitaire.days} series={["Today's deal", 'Random deals']} />
        <DayChart title={t('Score tracker sessions played')} days={tracker.days} series={[t('Tiến Lên'), t('Hokm')]} />
        <section className="st-card dash-block">
          <h2 className="st-strong">{t('All time')}</h2>
          <ul className="dash-rows">
            {rows.map(([label, value]) => (
              <li key={label}><span>{label}</span><strong>{n(value)}</strong></li>
            ))}
          </ul>
          <h3 className="st-strong">{t('Score tracker')}</h3>
          <table className="st-table">
            <thead><tr><th className="st-left">{t('Game')}</th><th>{t('Sessions')}</th><th>{t('Games')}</th><th>{t('This week')}</th></tr></thead>
            <tbody>
              {[[t('Tiến Lên'), tracker.tienlen], [t('Hokm'), tracker.hokm]].map(([label, row]) => (
                <tr key={label}><td className="st-left">{label}</td><td>{n(row.sessions)}</td><td>{n(row.games)}</td><td>{n(row.gamesWeek)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <p className="st-small st-muted">{t('Counts only. Rooms outside Quick Match and Hokm matches are counted from December 24, 2026.')}</p>
    </>
  );
}

function Site({ plan, health, server }) {
  const { t, locale, num } = useLang();
  const n = (v) => v.toLocaleString(locale);
  const hours = (v) => v.toLocaleString(locale, { maximumFractionDigits: 1 });
  const of = (used, limit) => t('{used} of {limit}', { used, limit });
  const blocked = Object.keys(BLOCKS).map((key) => [t(BLOCKS[key]), health.blocked[key] || { today: 0, week: 0, month: 0 }]);
  return (
    <div className="dash-two">
      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Free plan this month')}</h2>
        <Meter
          label={t('Data sent')}
          meter={plan.data}
          value={of(size(locale, plan.data.used), num('5 GB'))}
          note={t('This server only. Other services on the same Render account use the same 5 GB, so the real total can be higher.')}
        />
        <Meter label={t('Database size')} meter={plan.database} value={of(size(locale, plan.database.used), num('1 GB'))} />
        <Meter
          label={t('Hours awake')}
          meter={plan.awake}
          value={of(hours(plan.awake.used), '750')}
          note={t('This server only. Other services on the same Render account use the same 750 hours, so the real total can be higher.')}
        />
        {plan.since && <p className="st-small st-muted">{t('Data and hours are counted from {date}.', { date: formatDateTime(locale, `${plan.since}T12:00:00`) })}</p>}
      </section>

      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Server')}</h2>
        <dl className="dash-facts">
          <Fact label={t('Live commit')} value={server.version || t('Unknown')} small />
          <Fact label={t('Running for')} value={lasted(t, server.startedAt)} note={formatDateTime(locale, server.startedAt, true)} small />
        </dl>
        <Meter label={t('Memory')} meter={server.memory} value={of(num(`${Math.round(server.memory.used / 1048576)} MB`), num('512 MB'))} />
      </section>

      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Server errors')}</h2>
        {health.errors.length === 0 && <p className="st-muted">{t('None in the last 14 days.')}</p>}
        <ul className="dash-errors">
          {health.errors.map((e) => (
            <li key={`${e.message}${e.place}`}>
              <code>{e.message}</code>
              <span className="st-small st-muted">
                {[t('{n}×', { n: n(e.count) }), ago(locale, e.lastAt), e.place, e.version].filter(Boolean).join(t(', '))}
              </span>
            </li>
          ))}
        </ul>
        <p className="st-small st-muted">{t('Kept for 14 days, without names, addresses or anything players typed.')}</p>
      </section>

      <Periods title={t('Blocked by a rate limit')} first={t('Limit')} rows={blocked} />
    </div>
  );
}

function Chips({ chips, onOpen }) {
  const { t, locale } = useLang();
  const n = (v) => v.toLocaleString(locale);
  const name = (p) => <button type="button" className="dash-name" onClick={() => onOpen(p.id)}>{p.name}</button>;
  return (
    <div className="dash-two">
      <section className="st-card dash-block dash-full">
        <h2 className="st-strong">{t('Possible farming')}</h2>
        {chips.farms.length === 0 && <p className="st-muted">{t('Nothing looks odd.')}</p>}
        <ul className="dash-rows">
          {chips.farms.map((f) => (
            <li key={`${f.winner.id}${f.loser.id}`}>
              <span>
                {name(f.loser)} {t('lost to')} {name(f.winner)}
                <span className="st-small st-muted dash-line-note">
                  {t('{lost} of {hands} hands, losing account opened {time}', { lost: f.lost, hands: f.hands, time: ago(locale, f.loser.joinedAt) })}
                </span>
              </span>
              <strong>{t('{n} chips', { n: n(f.chips) })}</strong>
            </li>
          ))}
        </ul>
        <p className="st-small st-muted">
          {t('Pairs with {hands} or more Quick Match hands together in {days} days, where one lost at least {share}% of them and {chips} chips. It can also be bad luck.', { ...chips.rule, share: chips.rule.share * 100 })}
        </p>
      </section>

      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Chips in circulation')}</h2>
        <strong className="dash-big">{n(chips.circulation)}</strong>
        <table className="st-table">
          <thead><tr><th className="st-left">{t('Source')}</th><th>{t('Last 7 days')}</th><th>{t('All time')}</th></tr></thead>
          <tbody>
            {chips.reasons.map((r) => (
              <tr key={r.reason}><td className="st-left">{t(REASONS[r.reason] || r.reason)}</td><td>{signed(locale, r.week)}</td><td>{signed(locale, r.total)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Biggest movers in 7 days')}</h2>
        {chips.movers.length === 0 && <p className="st-muted">{t('No Quick Match hands this week.')}</p>}
        <ul className="dash-rows">
          {chips.movers.map((m) => (
            <li key={m.id}>
              <span>{name(m)} <span className="st-small st-muted">{t('Hands: {n}', { n: n(m.hands) })}</span></span>
              <Change amount={m.change} />
            </li>
          ))}
        </ul>
      </section>

      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Top balances')}</h2>
        <ol className="dash-rows">
          {chips.top.map((u) => <li key={u.id}><span>{name(u)}</span><strong>{n(u.balance)}</strong></li>)}
        </ol>
      </section>
    </div>
  );
}

function History({ actions, onOpen }) {
  const { t, locale } = useLang();
  const describe = (a) => {
    if (a.action === 'chips') {
      return t('{amount} chips for {name}, balance now {balance}', {
        amount: signed(locale, a.details.amount), name: a.targetName || t('a deleted account'), balance: a.details.balance.toLocaleString(locale),
      });
    }
    if (a.action === 'emote') return t('Marked emote {id} as {status}', { id: a.target, status: a.details?.status });
    if (a.action === 'close-khabis') return t('Closed 7 Khabis table {code}', { code: a.target });
    if (a.action === 'close-pasur') return t('Closed Pasur table {code}', { code: a.target });
    return t(a.action === 'close-hokm' ? 'Closed Hokm table {code}' : 'Closed room {code}', { code: a.target });
  };
  return (
    <>
      <a className="st-btn st-btn-primary dash-review" href="/admin/emotes">{t('Review emotes')}</a>
      <section className="st-card dash-block">
        <h2 className="st-strong">{t('Recent admin actions')}</h2>
        {actions.length === 0 && <p className="st-muted">{t('No admin actions yet.')}</p>}
        <ul className="dash-rows">
          {actions.map((a) => (
            <li key={a.id}>
              <span>
                {a.action === 'chips' && a.targetName
                  ? <button type="button" className="dash-name" onClick={() => onOpen(a.target)}>{describe(a)}</button>
                  : describe(a)}
                <span className="st-small st-muted dash-line-note">{a.by}</span>
              </span>
              <span className="dash-when">{formatDateTime(locale, a.at, true)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
