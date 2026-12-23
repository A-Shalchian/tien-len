import { useMemo, useState } from 'react';
import { HOKM_TARGETS, MAX_KOT, hokmPoints, hokmSides, hokmTally } from '../utils/hokmScoring.js';
import { useLang } from '../i18n/index.jsx';

export function sideName(t, side) {
  return side.length === 2 ? t('{a} and {b}', { a: side[0], b: side[1] }) : side[0];
}

function useTally(session) {
  return useMemo(() => hokmTally(session), [session]);
}

export function HokmBoard({ session, links }) {
  const { t } = useLang();
  const { sides, score, matches, hands, kots } = useTally(session);
  const rows = [['Matches', matches], ['Hands won', hands], ['Kots', kots]];
  return (
    <section className="st-card hs-board st-o-standings">
      <div className="hs-score">
        {sides.map((side, i) => (
          <div key={i} className={`hs-side hs-side-${i}`}>
            <span className="hs-points">{score[i]}</span>
            {side.map((name) => (
              <span key={name} className="hs-name">
                {name}
                {links[name]?.isMe && <span className="st-small st-muted"> {t('you')}</span>}
                {!links[name]?.isMe && links[name]?.userId && (
                  <a className="st-link st-small" href={`/u/${links[name].userId}`}>{links[name].userName}</a>
                )}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="st-small st-muted hs-target">
        {t('Match to {n} points. A kot is worth {k}.', { n: session.rules.target, k: session.rules.kot })}
      </p>
      <dl className="hs-rows">
        {rows.map(([label, [a, b]]) => (
          <div key={label}><dd>{a}</dd><dt>{t(label)}</dt><dd>{b}</dd></div>
        ))}
      </dl>
    </section>
  );
}

export function RecordHokm({ session, onRecord }) {
  const { t } = useLang();
  const { players, rules, games } = session;
  const { score } = useTally(session);
  const [won, setWon] = useState(null);
  const [kot, setKot] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const sides = hokmSides(players);

  const clear = () => {
    setWon(null);
    setKot(false);
    setError(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRecord({ winners: sides[won], kot });
      clear();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const next = won === null ? null : score.map((n, i) => n + (i === won ? hokmPoints({ kot }, rules) : 0));

  return (
    <section className="st-card st-form">
      <h2 className="st-h2 st-h2-flush">{t('Record hand {n}', { n: games.length + 1 })}</h2>
      <div className="st-label">{t('Who won the hand?')}</div>
      <div className="hs-pick">
        {sides.map((side, i) => (
          <button
            key={i}
            type="button"
            className={`hs-choice hs-side-${i}`}
            aria-pressed={won === i}
            onClick={() => setWon(i)}
          >
            {side.map((name) => <span key={name}>{name}</span>)}
          </button>
        ))}
      </div>
      <label className="st-check st-check-left">
        <input type="checkbox" checked={kot} onChange={(e) => setKot(e.target.checked)} />
        {t('Kot, 7 tricks to 0')}
      </label>
      {next && (
        <p className="hs-next">
          {next[won] >= rules.target
            ? t('This wins the match for {name}, {score}', { name: sideName(t, sides[won]), score: `${next[won]}-${next[1 - won]}` })
            : t('New score {score}', { score: next.join('-') })}
        </p>
      )}
      {error && <p className="st-error">{t(error)}</p>}
      <div className="st-actions">
        <button type="button" className="st-btn" onClick={clear}>{t('Clear')}</button>
        <button type="button" className="st-btn st-btn-primary" disabled={won === null || busy} onClick={save}>
          {t('Save hand')}
        </button>
      </div>
    </section>
  );
}

export function HokmHand({ game, session }) {
  const { t } = useLang();
  const { after } = useTally(session);
  const { score, wonMatch } = after[game.id];
  const points = hokmPoints(game, game.rules || session.rules);
  return (
    <>
      <div className="hs-hand">
        <span>
          {sideName(t, game.winners)} <span className="st-pos">+{points}</span>
          {game.kot && <span className="st-badge">{t('Kot')}</span>}
        </span>
        <span className="hs-hand-score">{score.join('-')}</span>
      </div>
      {wonMatch && <div className="st-small st-muted">{t('Match won')}</div>}
    </>
  );
}

export function HokmRules({ rules, onChange }) {
  const { t } = useLang();
  return (
    <>
      <div className="st-label">{t('Match to')}</div>
      <div className="st-order">
        {HOKM_TARGETS.map((n) => (
          <button
            key={n}
            type="button"
            className={`st-chip ${rules.target === n ? 'st-chip-on' : ''}`}
            aria-pressed={rules.target === n}
            onClick={() => onChange({ ...rules, target: n })}
          >
            {t('{n} points', { n })}
          </button>
        ))}
      </div>
      <label className="st-label">
        {t('Points for a kot')}
        <input
          className="st-input st-num"
          type="number"
          min={1}
          max={MAX_KOT}
          value={rules.kot}
          onChange={(e) => onChange({ ...rules, kot: Math.min(MAX_KOT, Math.max(1, Number(e.target.value) || 1)) })}
        />
      </label>
    </>
  );
}
