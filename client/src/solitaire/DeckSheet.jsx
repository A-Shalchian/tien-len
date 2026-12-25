import { useEffect, useRef } from 'react';
import { useLang } from '../i18n/index.jsx';
import { CARDS } from './rules.js';
import { DECKS, DECK_IDS, paintFace } from './faces.js';

const SAMPLE = [CARDS[6 * 4], CARDS[11 * 4 + 1]];

function Sample({ card, deck }) {
  const ref = useRef(null);
  useEffect(() => paintFace(ref.current, card, deck), [card, deck]);
  return <canvas ref={ref} width="100" height="142" aria-hidden="true" />;
}

export default function DeckSheet({ deck, onPick }) {
  const { t } = useLang();
  return (
    <div className="hk-sheet sol-sheet" role="dialog" aria-label={t('Change cards')}>
      <div className="hk-decks sol-decks">
        {DECK_IDS.map((id) => (
          <button key={id} type="button" aria-pressed={id === deck} onClick={() => onPick(id)}>
            <span className="sol-sample">{SAMPLE.map((card) => <Sample key={card} card={card} deck={id} />)}</span>
            <span>{t(DECKS[id].name)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
