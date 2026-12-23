import { useEffect, useRef } from 'react';
import { useLang } from '../i18n/index.jsx';
import { DECKS, DECK_IDS } from './decks.js';
import { drawPreview } from './cardArt.js';

function Preview({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    drawPreview(ref.current, id);
  }, [id]);
  return <canvas ref={ref} width="264" height="180" aria-hidden="true" />;
}

export default function DeckPicker({ deck, onPick }) {
  const { t } = useLang();
  return (
    <div className="hk-decks">
      {DECK_IDS.map((id) => (
        <button key={id} type="button" aria-pressed={id === deck} onClick={() => onPick(id)}>
          <Preview id={id} />
          <span>{t(DECKS[id].name)}</span>
        </button>
      ))}
    </div>
  );
}
