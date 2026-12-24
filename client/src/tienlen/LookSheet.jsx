import { useEffect, useRef } from 'react';
import { useLang } from '../i18n/index.jsx';
import { drawPreview } from '../hokm/cardArt.js';
import { deckLook, drawClothPreview } from './art.js';
import { CLOTHS, CLOTH_IDS, DECKS, DECK_IDS } from './decks.js';

function Preview({ draw, id, width, height }) {
  const ref = useRef(null);
  useEffect(() => {
    draw(ref.current, id);
  }, [draw, id]);
  return <canvas ref={ref} width={width} height={height} aria-hidden="true" />;
}

const drawDeck = (canvas, id) => drawPreview(canvas, deckLook(id));

export default function LookSheet({ deck, cloth, onDeck, onCloth }) {
  const { t } = useLang();
  return (
    <>
      <p className="hk-note">{t('Changes the table for everyone here.')}</p>
      <div className="hk-decks" role="group" aria-label={t('Cards')}>
        {DECK_IDS.map((id) => (
          <button key={id} type="button" aria-pressed={id === deck} onClick={() => onDeck(id)}>
            <Preview draw={drawDeck} id={id} width="264" height="180" />
            <span>{t(DECKS[id].name)}</span>
          </button>
        ))}
      </div>
      <div className="hk-decks tl-cloths" role="group" aria-label={t('Table cloth')}>
        {CLOTH_IDS.map((id) => (
          <button key={id} type="button" aria-pressed={id === cloth} onClick={() => onCloth(id)}>
            <Preview draw={drawClothPreview} id={id} width="268" height="184" />
            <span>{t(CLOTHS[id].name)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
