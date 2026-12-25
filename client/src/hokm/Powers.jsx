import { useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { SUIT_NAMES } from './cardArt.js';
import { playSound } from './sound.js';
import AbilityIcon, { ABILITY_NAMES, ABILITY_NOTES } from './AbilityIcon.jsx';
import SuitIcon from './SuitIcon.jsx';

const PICKS = 2;
export const NEEDS_CARDS = { rescue: 1, reroll: 2 };

const IN_DRAW = 'Use it during the draw.';
const AFTER_DRAW = 'Use it after the draw.';
const WHEN = { rescue: 'Use it during the draw or before your first card.', foresee: IN_DRAW, blind: IN_DRAW };

export function whyNot(ability, view) {
  if (ability.missed) return 'Too late for this hand.';
  if (view.turn !== view.you) return 'Use it on your turn.';
  if (NEEDS_CARDS[ability.id] && view.effects.some((e) => e.id === 'fog')) return 'You cannot see your cards right now.';
  return WHEN[ability.id] || AFTER_DRAW;
}

export function PickPanel({ offers, timer, onPick }) {
  const { t } = useLang();
  const [chosen, setChosen] = useState([]);
  const toggle = (id) => {
    playSound('flick');
    setChosen((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id].slice(-PICKS)));
  };
  return (
    <div className="hk-pick" role="group" aria-label={t('Pick 2 modifiers')}>
      <p className="hk-pick-title"><strong>{t('Pick 2 modifiers')}</strong>{timer}</p>
      <div className="hk-offers">
        {offers.map((id) => (
          <button key={id} type="button" aria-pressed={chosen.includes(id)} onClick={() => toggle(id)}>
            <span><AbilityIcon id={id} /><b>{t(ABILITY_NAMES[id])}</b></span>
            <small>{t(ABILITY_NOTES[id])}</small>
          </button>
        ))}
      </div>
      <button type="button" className="hk-btn hk-btn-main" disabled={chosen.length !== PICKS} onClick={() => onPick(chosen)}>
        {chosen.length === PICKS ? t('Take these 2') : t('{n} of 2 picked', { n: chosen.length })}
      </button>
    </div>
  );
}

export function PowerButtons({ view, myTurn, aim, onPress }) {
  const { t, num } = useLang();
  return (
    <div className="hk-powers" role="group" aria-label={t('Modifiers')}>
      {view.abilities.map((a) => {
        const live = myTurn && a.ready;
        const gone = a.used || a.missed;
        return (
          <button
            key={a.id}
            type="button"
            className={`${gone ? 'hk-spent' : ''} ${live ? 'hk-live' : ''}`}
            disabled={a.used}
            aria-disabled={!live}
            aria-pressed={aim?.id === a.id}
            title={t(ABILITY_NOTES[a.id])}
            onClick={() => onPress(a)}
          >
            <AbilityIcon id={a.id} />
            <span>{t(ABILITY_NAMES[a.id])}</span>
          </button>
        );
      })}
      {view.effects.length > 0 && (
        <ul className="hk-chips">
          {view.effects.map(({ id, left }) => (
            <li key={id} className={id === 'foresee' ? 'hk-chip-good' : ''} aria-label={t('{ability}, {n} left', { ability: t(ABILITY_NAMES[id]), n: left })}>
              <AbilityIcon id={id} />{num(left)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AimPanel({ aim, thrown, picked, onTake, onUse, onCancel }) {
  const { t } = useLang();
  const need = NEEDS_CARDS[aim.id];
  const rescue = aim.id === 'rescue';
  let prompt = t('Tap 2 of your cards to trade');
  if (rescue) prompt = aim.take ? t('Tap one of your cards to throw') : t('Which card do you want back?');
  const ready = picked.length === need && (!rescue || aim.take);
  return (
    <div className="hk-aim" role="group" aria-label={t(ABILITY_NAMES[aim.id])}>
      <p role="status">{prompt}</p>
      {rescue && (
        <div className="hk-thrown">
          {thrown.map((card) => (
            <button key={card.id} type="button" aria-pressed={aim.take === card.id} onClick={() => onTake(card.id)} aria-label={t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) })}>
              <span className={`hk-ink-${card.suit}`}>{card.rank}</span>
              <SuitIcon suit={card.suit} />
            </button>
          ))}
        </div>
      )}
      <div className="hk-choice">
        <button type="button" className="hk-btn" onClick={onCancel}>{t('Cancel')}</button>
        <button type="button" className="hk-btn hk-btn-main" disabled={!ready} onClick={onUse}>{t('Trade')}</button>
      </div>
    </div>
  );
}

export function DoubleBadge({ double }) {
  const { t, num } = useLang();
  if (!double) return null;
  return <p className={`hk-double ${double === true ? 'hk-double-now' : ''}`} role="status"><b>{num('x2')}</b>{double === true ? t('this trick') : t('next trick')}</p>;
}
