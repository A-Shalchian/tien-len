import { useState } from 'react';
import { gameDeltas, formatDelta, isLegacyRules } from '../utils/scoring.js';
import { placeName } from '../i18n/describe.js';
import { useLang } from '../i18n/index.jsx';
import { PlayerNote, SaveBar, Stepper, Toggle, useRecorder } from './Parts.jsx';

const EMPTY = { order: [], instant: false, instantWin: null, stuckTwos: {}, stuckLast: { black: 0, red: 0 }, threeSpadeWin: false, cong: [], chops: [] };
const FORM_GAMES = 5;

const placeOf = (game, name) => {
  if (game.instantWin) return name === game.instantWin ? 1 : null;
  return game.order.indexOf(name) + 1;
};

function toDraft(entry, order, legacy) {
  const { instantWin, stuckTwos, stuckLast, threeSpadeWin, cong, chops } = entry;
  if (instantWin) return { order: [], instantWin, stuckTwos: {}, threeSpadeWin: false, stuckLast: null, cong: [], chops: [] };
  const winner = order[0];
  return {
    order,
    instantWin: null,
    stuckTwos: Object.fromEntries(Object.entries(stuckTwos).filter(([p, n]) => n > 0 && p !== winner)),
    threeSpadeWin: !legacy && threeSpadeWin,
    stuckLast: legacy || stuckLast.black + stuckLast.red === 0 ? null : stuckLast,
    cong: cong.filter((p) => p !== winner),
    chops: chops.filter((c) => c.by && c.victim && c.by !== c.victim && (legacy || c.black + c.red > 0)),
  };
}

function ChopRow({ chop, players, legacy, onChange, onRemove }) {
  const { t } = useLang();
  const pick = (field, label, names) => (
    <select aria-label={label} value={chop[field]} onChange={(e) => onChange({ ...chop, [field]: e.target.value })}>
      <option value="">{label}</option>
      {names.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
  return (
    <div className="tk-chop">
      <div className="tk-chop-who">
        {pick('by', t('Chopper'), players)}
        <span>{t('chopped')}</span>
        {pick('victim', t('Victim'), players.filter((p) => p !== chop.by))}
        <button type="button" className="tk-x" aria-label={t('Remove')} onClick={onRemove}>×</button>
      </div>
      {!legacy && (
        <div className="tk-steppers">
          <Stepper label={t('Black 2s')} value={chop.black} max={2} onChange={(black) => onChange({ ...chop, black })} />
          <Stepper label={t('Red 2s')} value={chop.red} max={2} onChange={(red) => onChange({ ...chop, red })} />
        </div>
      )}
    </div>
  );
}

function Extras({ entry, order, players, legacy, onChange }) {
  const { t } = useLang();
  const [winner] = order;
  const last = order.at(-1);
  const losers = players.filter((p) => p !== winner);
  const set = (patch) => onChange({ ...entry, ...patch });
  const setChop = (i, chop) => set({ chops: entry.chops.map((c, j) => (j === i ? chop : c)) });
  return (
    <div className="tk-extras">
      <h2>{t('Anything special?')}</h2>
      <div className="tk-toggles">
        {!legacy && (
          <Toggle on={entry.threeSpadeWin} onChange={(on) => set({ threeSpadeWin: on })}>{t('{name} finished with the 3♠', { name: winner })}</Toggle>
        )}
        {losers.map((p) => (
          <Toggle key={p} on={entry.cong.includes(p)} onChange={(on) => set({ cong: on ? [...entry.cong, p] : entry.cong.filter((c) => c !== p) })}>
            {t('{name} cóng', { name: p })}
          </Toggle>
        ))}
        <button type="button" className="tk-toggle" onClick={() => set({ chops: [...entry.chops, legacy ? { by: '', victim: '', count: 1 } : { by: '', victim: '', black: 1, red: 0 }] })}>
          {t('Add chop')}
        </button>
      </div>
      {!legacy && (
        <div className="tk-steppers">
          <span>{t('2s left with {name}', { name: last })}</span>
          <Stepper label={t('Black')} value={entry.stuckLast.black} max={2} onChange={(black) => set({ stuckLast: { ...entry.stuckLast, black } })} />
          <Stepper label={t('Red')} value={entry.stuckLast.red} max={2} onChange={(red) => set({ stuckLast: { ...entry.stuckLast, red } })} />
        </div>
      )}
      {legacy && (
        <div className="tk-steppers">
          {losers.map((p) => (
            <Stepper key={p} label={t('2s left with {name}', { name: p })} value={entry.stuckTwos[p] || 0} max={4} onChange={(n) => set({ stuckTwos: { ...entry.stuckTwos, [p]: n } })} />
          ))}
        </div>
      )}
      {entry.chops.map((chop, i) => (
        <ChopRow
          key={i}
          chop={chop}
          players={players}
          legacy={legacy}
          onChange={(c) => setChop(i, c)}
          onRemove={() => set({ chops: entry.chops.filter((_, j) => j !== i) })}
        />
      ))}
    </div>
  );
}

export function TienLenBoard({ session, standings, links, canRecord, onRecord }) {
  const { t, num } = useLang();
  const { players, rules, games } = session;
  const legacy = isLegacyRules(rules);
  const [entry, setEntry] = useState(EMPTY);
  const clear = () => {
    setEntry(EMPTY);
    recorder.setError(null);
  };
  const recorder = useRecorder(onRecord, () => clear());

  const { order, instant, instantWin } = entry;
  const full = order.length === players.length - 1 ? [...order, players.find((p) => !order.includes(p))] : order;
  const complete = instant ? Boolean(instantWin) : full.length === players.length;
  const started = instant || order.length > 0;
  const draft = complete ? toDraft(entry, full, legacy) : null;
  const deltas = draft && gameDeltas(draft, players, rules);
  const recent = games.slice(-FORM_GAMES);

  const tap = (name) => {
    if (instant) {
      setEntry({ ...entry, instantWin: instantWin === name ? null : name });
      return;
    }
    const at = full.indexOf(name);
    setEntry({ ...entry, order: at === -1 ? [...order, name] : full.slice(0, at) });
  };
  const placeNow = (name) => (instant ? Number(name === instantWin) : full.indexOf(name) + 1);

  let prompt = t('Tap players in the order they finished');
  if (instant) prompt = t('Tap who won instantly');
  else if (order.length > 0) prompt = t('Who finished {place}?', { place: placeName(t, order.length + 1) });

  return (
    <section className="tk-board" aria-label={t('Score')}>
      <ol className="tk-rows">
        {standings.map((s) => {
          const Row = canRecord ? 'button' : 'div';
          const place = placeNow(s.name);
          const chips = links[s.name]?.chips;
          return (
            <li key={s.name} data-place={place || undefined}>
              <Row className="tk-row" {...(canRecord && { type: 'button', 'aria-pressed': place > 0, onClick: () => tap(s.name) })}>
                <span className="tk-place">{place > 0 && <b key={place}>{num(instant ? '★' : place)}</b>}</span>
                <span className="tk-who">
                  <span className="tk-name">{s.name}</span>
                  {recent.length > 0 && (
                    <span className="tk-form" role="img" aria-label={t('Last games: {list}', { list: recent.map((g) => placeOf(g, s.name) || '-').join(t(', ')) })}>
                      {recent.map((g) => {
                        const at = placeOf(g, s.name);
                        return <i key={g.id} data-first={at === 1 || undefined}>{num(at || '-')}</i>;
                      })}
                    </span>
                  )}
                </span>
                <span className="tk-total">
                  <b key={s.total}>{num(formatDelta(s.total))}</b>
                  {deltas
                    ? <span className="tk-delta">{num(formatDelta(deltas[s.name]))}</span>
                    : session.chipRate > 0 && Number.isFinite(chips) && <span>{t('{n} chips', { n: formatDelta(chips) })}</span>}
                </span>
              </Row>
              <PlayerNote link={links[s.name]} />
            </li>
          );
        })}
      </ol>
      {canRecord && !complete && (
        <div className="tk-prompt-row">
          <p className="tk-prompt" aria-live="polite">{prompt}</p>
          <Toggle on={instant} onChange={(on) => setEntry({ ...EMPTY, instant: on })}>{t('Instant win (tới trắng)')}</Toggle>
        </div>
      )}
      {complete && !instant && <Extras entry={entry} order={full} players={players} legacy={legacy} onChange={setEntry} />}
      {recorder.error && <p className="tk-error" role="alert">{t(recorder.error)}</p>}
      {started && (
        <SaveBar busy={recorder.busy} disabled={!complete} label={t('Save game')} onSave={() => recorder.save(draft)} onClear={clear}>
          {complete && <b>{instant ? t('Instant win: {name}', { name: instantWin }) : t('{name} won', { name: full[0] })}</b>}
        </SaveBar>
      )}
    </section>
  );
}

export function TienLenStats({ standings }) {
  const { t, num } = useLang();
  return (
    <table className="tk-table">
      <thead>
        <tr><th />{['Wins', 'Last', 'Avg'].map((label) => <th key={label}>{t(label)}</th>)}</tr>
      </thead>
      <tbody>
        {standings.map((p) => (
          <tr key={p.name}>
            <th scope="row">{p.name}</th>
            <td>{num(p.wins)}</td>
            <td>{num(p.last)}</td>
            <td>{num(p.avgPlace === null ? '-' : p.avgPlace.toFixed(1))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
