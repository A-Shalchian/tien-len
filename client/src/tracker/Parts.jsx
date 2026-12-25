import { useState } from 'react';
import { DEFAULT_PENALTIES } from '../utils/scoring.js';
import { HOKM_TARGETS, MAX_KOT } from '../utils/hokmScoring.js';
import { placeName } from '../i18n/describe.js';
import { useLang } from '../i18n/index.jsx';

const PENALTY_LABELS = {
  chopBlack: 'Chop black 2',
  chopRed: 'Chop red 2',
  stuckBlack: 'Black 2 left',
  stuckRed: 'Red 2 left',
  cong: 'Cóng (minus)',
  threeSpadeWin: '3♠ win bonus',
  instantWin: 'Instant win',
};

export function Stepper({ label, value, max, onChange }) {
  const { num } = useLang();
  return (
    <div className="tk-stepper" role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" aria-label={`${label} -1`} disabled={value === 0} onClick={() => onChange(value - 1)}>-</button>
      <output>{num(value)}</output>
      <button type="button" aria-label={`${label} +1`} disabled={value === max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

export function Toggle({ on, onChange, children }) {
  return (
    <button type="button" className="tk-toggle" aria-pressed={on} onClick={() => onChange(!on)}>{children}</button>
  );
}

export function Choices({ label, options, value, onChange }) {
  return (
    <div className="tk-field" role="group" aria-label={label}>
      <span className="tk-label">{label}</span>
      <div className="tk-choices">
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

export function TwoTap({ className = 'tk-btn', ask, disabled, onConfirm, children }) {
  const [armed, setArmed] = useState(false);
  const tap = () => {
    setArmed(!armed);
    if (armed) onConfirm();
  };
  return (
    <button type="button" className={className} disabled={disabled} onBlur={() => setArmed(false)} onClick={tap}>
      {armed ? ask : children}
    </button>
  );
}

function NumberField({ label, value, min, max, onChange }) {
  const [text, setText] = useState(String(value));
  const change = (e) => {
    setText(e.target.value);
    const n = Number(e.target.value);
    if (e.target.value !== '' && Number.isInteger(n)) onChange(Math.min(max ?? n, Math.max(min ?? n, n)));
  };
  return (
    <label className="tk-number">
      <span>{label}</span>
      <input type="number" min={min} max={max} value={text} onChange={change} onBlur={() => setText(String(value))} />
    </label>
  );
}

export function HokmRules({ rules, onChange }) {
  const { t } = useLang();
  return (
    <>
      <Choices
        label={t('Match to')}
        options={HOKM_TARGETS.map((n) => [n, t('{n} points', { n })])}
        value={rules.target}
        onChange={(target) => onChange({ ...rules, target })}
      />
      <div className="tk-numbers">
        <NumberField label={t('Points for a kot')} value={rules.kot} min={1} max={MAX_KOT} onChange={(kot) => onChange({ ...rules, kot })} />
      </div>
    </>
  );
}

export function ChipRate({ value, onChange }) {
  const { t } = useLang();
  return (
    <div className="tk-field">
      <div className="tk-numbers">
        <NumberField label={t('Chips per point')} value={value} min={0} max={1000} onChange={onChange} />
      </div>
      <p className="tk-hint">{t('Use 0 to only track points. These chips stay in this session.')}</p>
    </div>
  );
}

export function PointValues({ rules, legacy, onChange }) {
  const { t } = useLang();
  return (
    <div className="tk-numbers">
      {rules.place.map((v, i) => (
        <NumberField
          key={i}
          label={t('Finish {place}', { place: placeName(t, i + 1) })}
          value={v}
          onChange={(n) => onChange({ ...rules, place: rules.place.map((x, j) => (j === i ? n : x)) })}
        />
      ))}
      {!legacy && Object.keys(DEFAULT_PENALTIES).map((key) => (
        <NumberField
          key={key}
          label={t(PENALTY_LABELS[key])}
          value={rules[key] ?? DEFAULT_PENALTIES[key]}
          min={0}
          onChange={(n) => onChange({ ...rules, [key]: n })}
        />
      ))}
    </div>
  );
}

export function SaveBar({ children, busy, disabled, label, onSave, onClear }) {
  const { t } = useLang();
  return (
    <div className="tk-savebar">
      <div className="tk-savebar-text">{children}</div>
      <button type="button" className="tk-btn tk-btn-quiet" onClick={onClear}>{t('Clear')}</button>
      <button type="button" className="tk-btn tk-btn-main" disabled={disabled || busy} onClick={onSave}>{label}</button>
    </div>
  );
}

export function useRecorder(onRecord, clear) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async (draft) => {
    setBusy(true);
    setError(null);
    try {
      await onRecord(draft);
      clear();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error, setError };
}

export function PlayerNote({ link }) {
  const { t } = useLang();
  if (link?.isMe) return <span className="tk-note">{t('you')}</span>;
  if (link?.userId) return <a className="tk-note" href={`/u/${link.userId}`}>{link.userName}</a>;
  return null;
}
