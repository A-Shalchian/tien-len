import { useLang } from '../i18n/index.jsx';
import { teamOf } from './seats.js';

const TRICKS_TO_WIN = 7;

export const seatingOf = (events) => events.find((e) => e.t === 'mate')?.from ?? null;

export function drawClass(draw, view, p) {
  if (!draw) return '';
  if (draw === 'mate') return p === view.hakem ? 'hk-out' : 'hk-drawing';
  return teamOf(p) === teamOf(view.you) ? 'hk-ours' : 'hk-theirs';
}

export function Pips({ won }) {
  const { t } = useLang();
  return (
    <span className="hk-pips" role="img" aria-label={t('{n} tricks', { n: won })}>
      {Array.from({ length: TRICKS_TO_WIN }, (_, i) => <i key={i} className={i < won ? 'hk-won' : ''} />)}
    </span>
  );
}

export function Crown() {
  const { t } = useLang();
  return <svg className="hk-crown" viewBox="0 0 24 18" role="img" aria-label={t('Hakem')}><path d="M2 16 1 4l6 5 5-8 5 8 6-5-1 12Z" /></svg>;
}
