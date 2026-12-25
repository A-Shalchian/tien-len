import { useRef, useState } from 'react';
import { READY_GAMES } from '../games.js';
import { useLang } from '../i18n/index.jsx';
import { Fan } from './Art.jsx';
import { gameColors } from './colors.js';

const LAST = READY_GAMES.length - 1;
const DRAG_START = 6;

function Arrow({ label, disabled, onClick, flip }) {
  return (
    <button type="button" className={`hm-arrow ${flip ? 'hm-arrow-back' : ''}`} aria-label={label} disabled={disabled} onClick={onClick}>
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="m8 4 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );
}

export default function HowToPlay() {
  const { t, href, lang } = useLang();
  const [current, setCurrent] = useState(0);
  const track = useRef(null);
  const drag = useRef(null);

  const nearest = () => Math.round(Math.abs(track.current.scrollLeft) / track.current.clientWidth);

  const go = (index) => {
    const slide = track.current.children[Math.min(LAST, Math.max(0, index))];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.current.scrollTo({ left: slide.offsetLeft, behavior: still ? 'instant' : 'smooth' });
  };

  const onKeyDown = (e) => {
    if (e.target !== track.current) return;
    const forward = getComputedStyle(track.current).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    go(current + (e.key === forward ? 1 : -1));
  };

  const onPointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('a')) return;
    drag.current = { x: e.clientX, from: track.current.scrollLeft, index: nearest(), moved: 0 };
  };

  const onPointerMove = (e) => {
    const held = drag.current;
    if (!held) return;
    held.moved = e.clientX - held.x;
    if (!held.on && Math.abs(held.moved) < DRAG_START) return;
    if (!held.on) {
      held.on = true;
      track.current.setPointerCapture(e.pointerId);
      track.current.classList.add('hm-dragging');
    }
    track.current.scrollLeft = held.from - held.moved;
  };

  const onPointerUp = () => {
    const held = drag.current;
    drag.current = null;
    if (!held?.on) return;
    const { clientWidth, scrollLeft } = track.current;
    const progress = Math.abs(scrollLeft) / clientWidth - held.index;
    go(held.index + (Math.abs(progress) > 0.12 ? Math.sign(progress) : 0));
    const settle = () => track.current?.classList.remove('hm-dragging');
    track.current.addEventListener('scrollend', settle, { once: true });
    setTimeout(settle, 600);
  };

  return (
    <section className="hm-howto" id="how-to-play" aria-roledescription="carousel" aria-labelledby="hm-howto-title">
      <div className="hm-howto-head">
        <h2 className="hm-h2" id="hm-howto-title">{t('How to play')}</h2>
        <div className="hm-tabs">
          {READY_GAMES.map((game, i) => (
            <button key={game.id} type="button" className="hm-tab" aria-pressed={i === current} style={gameColors(game)} onClick={() => go(i)}>{t(game.name)}</button>
          ))}
        </div>
        <div className="hm-arrows">
          <Arrow flip label={t('Previous game')} disabled={current === 0} onClick={() => go(current - 1)} />
          <Arrow label={t('Next game')} disabled={current === LAST} onClick={() => go(current + 1)} />
        </div>
      </div>
      <div
        className="hm-track"
        ref={track}
        tabIndex={0}
        role="group"
        aria-label={t('How to play')}
        onScroll={() => setCurrent(nearest())}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {READY_GAMES.map((game) => (
          <article key={game.id} className="hm-slide" style={gameColors(game)}>
            <div className="hm-slide-body">
              <h3>{t('How to play {game}', { game: t(game.name) })}{game.native && lang !== 'fa' && <> <span lang="fa" dir="rtl">{game.native}</span></>}</h3>
              <ul>{game.howTo.map((step) => <li key={step}>{t(step)}</li>)}</ul>
              <a href={href(game.rules)}>{t('Full rules and glossary')}</a>
            </div>
            <Fan cards={game.cards} />
          </article>
        ))}
      </div>
    </section>
  );
}
