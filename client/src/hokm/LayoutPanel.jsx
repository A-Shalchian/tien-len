import { useLang } from '../i18n/index.jsx';
import { LAYOUT, PLACES, isUsual } from './layout.js';

const PARTS = { sign: 'Hokm sign', cards: 'Hokm cards', tools: 'Buttons', powers: 'Modifiers' };
const NAMES = { left: 'Left', middle: 'Middle', right: 'Right', suit: 'By suit' };

export default function LayoutPanel({ layout, chaos, onChange, onClose }) {
  const { t } = useLang();
  const parts = Object.keys(PARTS).filter((part) => chaos || part !== 'powers');
  return (
    <section className="hk-layout" aria-label={t('Layout')} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <header>
        <h2>{t('Layout')}</h2>
        <button type="button" className="hk-layout-back" disabled={isUsual(layout)} onClick={() => onChange(LAYOUT)}>{t('Back to normal')}</button>
        <button type="button" className="hk-layout-close" onClick={onClose} aria-label={t('Close')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </header>
      {parts.map((part) => (
        <div key={part} className="hk-layout-row" role="group" aria-label={t(PARTS[part])}>
          <span>{t(PARTS[part])}</span>
          {PLACES[part].map((place) => (
            <button key={place} type="button" aria-pressed={layout[part] === place} onClick={() => onChange({ ...layout, [part]: place })}>{t(NAMES[place])}</button>
          ))}
        </div>
      ))}
    </section>
  );
}
