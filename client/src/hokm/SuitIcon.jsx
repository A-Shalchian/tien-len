import { SUIT_PATHS, SUIT_NAMES } from './cardArt.js';

export default function SuitIcon({ suit, className = '' }) {
  return (
    <svg className={`hk-suit hk-suit-${suit} ${className}`} viewBox="0 0 100 100" role="img" aria-label={SUIT_NAMES[suit]}>
      <path d={SUIT_PATHS[suit]} />
    </svg>
  );
}
