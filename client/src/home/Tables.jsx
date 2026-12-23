import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { createCardTable } from './cardTable.js';
import { Art, ArtSheet, Suit } from './Art.jsx';

const GAMES = [
  {
    id: 'tienlen',
    art: 'drum',
    ranks: ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'],
    suits: ['♠', '♣', '♦', '♥'],
    bySuit: false,
  },
  {
    id: 'hokm',
    art: 'tile',
    ranks: ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'],
    suits: ['♠', '♥', '♣', '♦'],
    bySuit: true,
  },
];

const FIRST_CARDS = [
  ['J', '♣'], ['Q', '♦'], ['K', '♠'], ['A', '♥'], ['2', '♥'],
  ['A', '♠'], ['K', '♠'], ['Q', '♥'], ['J', '♠'], ['10', '♦'],
];
const HAND_SIZE = 5;
const RED = new Set(['♦', '♥']);

function randomCards() {
  const { ranks, suits } = GAMES[0];
  const pack = ranks.flatMap((rank) => suits.map((suit) => [rank, suit]));
  for (let i = pack.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pack[i], pack[j]] = [pack[j], pack[i]];
  }
  return GAMES.flatMap(({ ranks: order, suits: suitOrder, bySuit }, g) => {
    const value = ([rank, suit]) => (bySuit
      ? suitOrder.indexOf(suit) * 13 + order.indexOf(rank)
      : order.indexOf(rank) * 4 + suitOrder.indexOf(suit));
    return pack.slice(g * HAND_SIZE, (g + 1) * HAND_SIZE).sort((a, b) => value(a) - value(b));
  });
}

function Card({ face: [rank, suit], game, cardRef }) {
  return (
    <div className="hm-card" ref={cardRef}>
      <div className="hm-card-turn">
        <div className={`hm-face ${RED.has(suit) ? 'hm-red' : ''}`}>
          <span className="hm-corner">{rank}<Suit suit={suit} /></span>
          <span className="hm-pip"><Suit suit={suit} /></span>
          <span className="hm-corner hm-corner-end">{rank}<Suit suit={suit} /></span>
        </div>
        <div className={`hm-back hm-${game.id}`}><Art name={game.art} /></div>
      </div>
    </div>
  );
}

function Half({ game, title, text, play, playHref, rulesHref, spotRef, artRef }) {
  const { t } = useLang();
  return (
    <section className={`hm-half hm-${game.id}`}>
      <div className="hm-art" ref={artRef}><Art name={game.art} /></div>
      <div className="hm-spot" ref={spotRef} />
      <div className="hm-copy">
        <h2 className="hm-title">{title}</h2>
        <p>{text}</p>
        <div className="hm-actions">
          <a className="hm-btn hm-btn-play" href={playHref}>{play}</a>
          <a className="hm-btn" href={rulesHref}>{t('Learn the rules')}</a>
        </div>
      </div>
    </section>
  );
}

export default function Tables() {
  const { t, href } = useLang();
  const [faces, setFaces] = useState(FIRST_CARDS);
  const stage = useRef(null);
  const deck = useRef(null);
  const table = useRef(null);
  const cards = useRef([]);
  const spots = useRef([]);
  const art = useRef([]);

  useEffect(() => {
    table.current = createCardTable({
      stage: stage.current,
      spots: spots.current,
      deck: deck.current,
      keepClear: [...stage.current.parentElement.querySelectorAll('.hm-copy > *, .hm-deal')],
      cardElements: cards.current,
      art: art.current,
      newFaces: () => setFaces(randomCards()),
      reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    return () => table.current.destroy();
  }, []);

  return (
    <div className="hm-tables">
      <ArtSheet />
      <Half
        game={GAMES[0]}
        title="Tiến Lên"
        text={t('The Vietnamese race to empty your hand. 2 to 4 players, and the 2 is the highest card.')}
        play={t('Play Tiến Lên')}
        playHref={href('/play')}
        rulesHref={href('/rules')}
        spotRef={(el) => { spots.current[0] = el; }}
        artRef={(el) => { art.current[0] = el; }}
      />
      <Half
        game={GAMES[1]}
        title={<>Hokm <span lang="fa" dir="rtl">حکم</span></>}
        text={t('The Persian trump game. 1 vs 1 or 2 vs 2, and the first side to 7 tricks wins.')}
        play={t('Play Hokm')}
        playHref={href('/hokm')}
        rulesHref={href('/hokm/rules')}
        spotRef={(el) => { spots.current[1] = el; }}
        artRef={(el) => { art.current[1] = el; }}
      />
      <div className="hm-stage" ref={stage} aria-hidden="true">
        {faces.map((face, i) => (
          <Card
            key={i}
            face={face}
            game={GAMES[Math.floor(i / HAND_SIZE)]}
            cardRef={(el) => { cards.current[i] = el; }}
          />
        ))}
      </div>
      <div className="hm-seam">
        <button type="button" className="hm-deal" onClick={() => table.current?.redeal()}>
          <span className="hm-deck" ref={deck}>
            <span className="hm-back hm-tienlen"><Art name="drum" /></span>
            <span className="hm-back hm-hokm"><Art name="tile" /></span>
          </span>
          <span className="hm-deal-label">{t('Deal again')}</span>
        </button>
      </div>
    </div>
  );
}
