import { useEffect, useRef, useState } from 'react';
import { DEFAULT_PLACE_POINTS, DEFAULT_PENALTIES } from '../utils/scoring.js';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import './landing.css';

const SEATS = [
  { x: 0, y: 175, r: 0 },
  { x: 215, y: 0, r: 90 },
  { x: 0, y: -175, r: 180 },
  { x: -215, y: 0, r: -90 },
];
const PER_SEAT = 13;
const DEAL_COUNT = SEATS.length * PER_SEAT;
const HAND = [
  ['3', '♠'], ['4', '♠'], ['5', '♦'], ['6', '♣'], ['7', '♥'], ['8', '♠'], ['9', '♦'],
  ['9', '♥'], ['J', '♣'], ['Q', '♦'], ['K', '♠'], ['A', '♥'], ['2', '♥'],
].map(([rank, suit]) => ({ rank, suit }));

const RED_SUITS = new Set(['♦', '♥']);

function deckPose(i) {
  return { x: 0, y: 0, z: i * 0.35, rz: (i % 3) - 1, rx: 0, ry: 0 };
}

function seatPose(i) {
  const seat = SEATS[i % SEATS.length];
  const k = Math.floor(i / SEATS.length);
  const spread = (k - (PER_SEAT - 1) / 2) * 9;
  const rad = (seat.r * Math.PI) / 180;
  return {
    x: seat.x + spread * Math.cos(rad),
    y: seat.y + spread * Math.sin(rad),
    z: k * 0.5,
    rz: seat.r + ((i * 7) % 5) - 2,
    rx: 0,
    ry: 0,
  };
}

function revealPose(k) {
  const offset = k - (PER_SEAT - 1) / 2;
  return {
    x: offset * 25,
    y: 150 + k * 2,
    z: 72 + k * 2,
    rz: offset * 4.5,
    rx: -58,
    ry: 180,
  };
}

function toTransform({ x, y, z, rz, rx, ry }) {
  return `translate3d(${x}px, ${y}px, ${z}px) rotateX(${rx}deg) rotateZ(${rz}deg) rotateY(${ry}deg)`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function PlayingCard({ rank, suit, className = '' }) {
  return (
    <span className={`lp-face ${RED_SUITS.has(suit) ? 'lp-red' : ''} ${className}`}>
      <span className="lp-corner">{rank}<br />{suit}</span>
      <span className="lp-pip">{suit}</span>
      <span className="lp-corner lp-corner-flip">{rank}<br />{suit}</span>
    </span>
  );
}

function DealingTable() {
  const cardRefs = useRef([]);

  useEffect(() => {
    const cards = cardRefs.current;
    const poses = cards.map((_, i) => deckPose(i));
    const place = (i, pose) => {
      poses[i] = pose;
      cards[i].style.transform = toTransform(pose);
    };
    const handIndex = (k) => k * SEATS.length;
    const setLive = () => {
      for (let k = 0; k < PER_SEAT; k++) cards[handIndex(k)].classList.add('lp-live');
    };

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (let i = 0; i < DEAL_COUNT; i++) place(i, seatPose(i));
      for (let k = 0; k < PER_SEAT; k++) place(handIndex(k), revealPose(k));
      setLive();
      return undefined;
    }

    let cancelled = false;
    const running = [];

    const move = (i, to, options) => {
      const frames = [{ transform: toTransform(poses[i]) }, { transform: toTransform(to) }];
      const animation = cards[i].animate(frames, { fill: 'forwards', ...options });
      running.push(animation);
      poses[i] = to;
      return animation.finished.then(() => {
        if (!cancelled) cards[i].style.transform = toTransform(to);
      });
    };

    const deal = async () => {
      for (let i = 0; i < DEAL_COUNT; i++) place(i, deckPose(i));
      await wait(700);
      if (cancelled) return;

      const deals = [];
      for (let n = 0; n < DEAL_COUNT; n++) {
        const i = DEAL_COUNT - 1 - n;
        deals.push(move(i, seatPose(i), { duration: 520, delay: n * 76, easing: 'cubic-bezier(.22,.8,.3,1)' }));
      }
      await Promise.all(deals);
      if (cancelled) return;
      await wait(350);

      await Promise.all(Array.from({ length: PER_SEAT }, (_, k) => (
        move(handIndex(k), revealPose(k), { duration: 700, delay: k * 40, easing: 'cubic-bezier(.3,1.3,.5,1)' })
      )));
      if (cancelled) return;
      running.forEach((a) => a.cancel());
      setLive();
    };

    deal();
    return () => {
      cancelled = true;
      running.forEach((a) => a.cancel());
    };
  }, []);

  const drag = useRef(null);

  const onPointerDown = (e) => {
    const card = e.currentTarget;
    if (!card.classList.contains('lp-live')) return;
    e.preventDefault();
    const inner = card.firstChild;
    inner.style.transition = 'none';
    inner.style.transform = 'none';
    const center = () => {
      const r = inner.getBoundingClientRect();
      return [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    };
    const [bx, by] = center();
    inner.style.transform = 'translate3d(100px, 0, 0)';
    const [xx, xy] = center();
    inner.style.transform = 'translate3d(0, 100px, 0)';
    const [yx, yy] = center();
    const a = (xx - bx) / 100;
    const c = (xy - by) / 100;
    const b = (yx - bx) / 100;
    const d = (yy - by) / 100;
    const det = a * d - b * c || 1;
    drag.current = {
      inner,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      tilt: 0,
      inv: [d / det, -b / det, -c / det, a / det],
    };
    inner.style.transform = 'translate3d(0, 0, -40px)';
    card.classList.add('lp-dragging');
    card.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    e.preventDefault();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const lx = d.inv[0] * dx + d.inv[1] * dy;
    const ly = d.inv[2] * dx + d.inv[3] * dy;
    d.tilt = Math.max(-16, Math.min(16, d.tilt * 0.8 + (e.clientX - d.lastX) * 0.9));
    d.lastX = e.clientX;
    d.inner.style.transform = `translate3d(${lx}px, ${ly}px, -40px) rotateZ(${d.tilt}deg)`;
  };

  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    e.currentTarget.classList.remove('lp-dragging');
    const from = d.inner.style.transform;
    const back = d.inner.animate([
      { transform: from },
      { transform: 'translate3d(0, -10px, -40px)', offset: 0.7 },
      { transform: 'translate3d(0, 0, 0)' },
    ], { duration: 520, easing: 'cubic-bezier(0.25, 0.9, 0.3, 1)' });
    d.inner.style.transform = '';
    back.finished.then(() => { d.inner.style.transition = ''; });
  };

  return (
    <div className="lp-stage" aria-hidden="true">
      <div className="lp-table">
        <div className="lp-felt" />
        {Array.from({ length: DEAL_COUNT }, (_, i) => {
          const handCard = i % SEATS.length === 0 ? HAND[i / SEATS.length] : null;
          return (
            <div
              key={i}
              className="lp-card"
              ref={(el) => { cardRefs.current[i] = el; }}
              onPointerDown={handCard ? onPointerDown : undefined}
              onPointerMove={handCard ? onPointerMove : undefined}
              onPointerUp={handCard ? onPointerUp : undefined}
              onPointerCancel={handCard ? onPointerUp : undefined}
            >
              <div className="lp-card-inner">
                <span className="lp-back" />
                {handCard
                  ? <PlayingCard {...handCard} className="lp-front" />
                  : <span className="lp-face lp-front lp-blank" />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MiniHand({ cards }) {
  return (
    <span className="lp-mini-hand">
      {cards.map(([rank, suit], i) => (
        <PlayingCard key={i} rank={rank} suit={suit} className="lp-mini" />
      ))}
    </span>
  );
}

const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const START_CHIPS = 1000;

const PLAYS = [
  { name: 'Single', cards: [['K', '♥']] },
  { name: 'Pair', cards: [['7', '♠'], ['7', '♦']] },
  { name: 'Triple', cards: [['9', '♣'], ['9', '♦'], ['9', '♥']] },
  { name: 'Straight, 3 or more in a row', cards: [['5', '♦'], ['6', '♠'], ['7', '♣']] },
  { name: 'Double straight, 3 or more pairs in a row', cards: [['4', '♠'], ['4', '♥'], ['5', '♣'], ['5', '♦'], ['6', '♠'], ['6', '♥']] },
];

function HowToPlay() {
  const { t, href } = useLang();
  return (
    <section className="lp-section" id="how-to-play">
      <h2 className="lp-h2">{t('How to play')}</h2>
      <p className="lp-lead">
        {t('Tiến Lên is a Vietnamese card game for 2 to 4 players. Everyone gets 13 cards, and the first player to play them all wins.')}
      </p>
      <p className="lp-text">
        {t('This site uses tiến lên miền Nam, the southern rules. In English the game is often called Thirteen or Vietnamese poker, or written Tien Len without the accents.')}
      </p>

      <div className="lp-ladder" role="img" aria-label={t('Card ranks from lowest to highest: {list}', { list: RANKS.join(', ') })}>
        {RANKS.map((rank) => (
          <PlayingCard key={rank} rank={rank} suit={rank === '2' ? '♥' : '♠'} className="lp-mini" />
        ))}
      </div>
      <div className="lp-ladder-ends">
        <span>{t('3 is the lowest')}</span>
        <span>{t('2 is the highest')}</span>
      </div>
      <p className="lp-text">
        {t('When ranks tie, the suit decides: spades, then clubs, then diamonds, then hearts.')}
      </p>

      <h3 className="lp-h3">{t('What you can play')}</h3>
      <ul className="lp-plays">
        {PLAYS.map((play) => (
          <li key={play.name}>
            <MiniHand cards={play.cards} />
            <span>{t(play.name)}</span>
          </li>
        ))}
      </ul>
      <p className="lp-text">
        {t("Beat the cards on the table with the same kind of play and the same number of cards, only higher. If you can't or won't, pass. Once you pass you sit out until someone clears the table.")}
      </p>

      <h3 className="lp-h3">{t('Chops')}</h3>
      <p className="lp-text">
        {t('A 2 can be chopped. Four of a kind or three pairs in a row beats a single 2. Four pairs in a row beats a pair of 2s.')}
      </p>

      <h3 className="lp-h3">{t('Who starts')}</h3>
      <p className="lp-text">
        {t('Whoever holds the 3♠ leads the first game. After that, the last winner leads.')}
      </p>
      <p className="lp-text">
        <a className="lp-inline-link" href={href('/rules')}>{t('Full rules and glossary')}</a>
      </p>
    </section>
  );
}

function HouseRules() {
  const { t } = useLang();
  const place = DEFAULT_PLACE_POINTS[3];
  const p = DEFAULT_PENALTIES;
  const rows = [
    ['Finish 1st, 2nd, 3rd', place.map((v) => (v > 0 ? `+${v}` : v)).join('  ')],
    ['Chop a black 2', `±${p.chopBlack}`],
    ['Chop a red 2', `±${p.chopRed}`],
    ['Last place stuck with a black 2', `±${p.stuckBlack}`],
    ['Last place stuck with a red 2', `±${p.stuckRed}`],
    ['Win with the 3♠ as your last card', `+${p.threeSpadeWin}`],
    ['Cóng, you never played a card', `-${p.cong}`],
    ['Instant win', `+${p.instantWin}`],
  ];
  return (
    <section className="lp-section" id="house-rules">
      <h2 className="lp-h2">{t('Our house rules')}</h2>
      <p className="lp-lead">
        {t('How we score games at the table. ± means one player gains what the other loses.')}
      </p>
      <dl className="lp-ledger">
        {rows.map(([label, value]) => (
          <div key={label} className="lp-ledger-row">
            <dt>{t(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="lp-text lp-muted">{t('You can change every value when you start a session in the score tracker.')}</p>
    </section>
  );
}

function OtherGame() {
  const { t, href } = useLang();
  return (
    <section className="lp-section" id="hokm">
      <h2 className="lp-h2">Hokm <span lang="fa" dir="rtl">حکم</span></h2>
      <p className="lp-lead">{t('A Persian trump card game, 1 vs 1 or 2 vs 2. Play with friends or bots.')}</p>
      <nav className="lp-ctas">
        <a className="lp-btn" href={href('/hokm')}>{t('Play Hokm')}</a>
        <a className="lp-btn lp-btn-quiet" href={href('/hokm/rules')}>{t('Hokm rules')}</a>
      </nav>
    </section>
  );
}

function Leaderboard() {
  const { t, locale, href } = useLang();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api('/leaderboard').then(setRows).catch(() => setFailed(true));
  }, []);

  return (
    <section className="lp-section" id="leaderboard">
      <h2 className="lp-h2">{t('Chip leaders')}</h2>
      <p className="lp-lead">{t("Everyone starts with {n} chips. Online Quick Match games move them. Score tracker sessions are private and don't count.", { n: START_CHIPS.toLocaleString(locale) })}</p>
      {failed && <p className="lp-text">{t("The leaderboard couldn't load because the server isn't reachable. Try again in a minute.")}</p>}
      {!failed && rows === null && <p className="lp-text lp-muted">{t('Loading the leaderboard...')}</p>}
      {rows?.length === 0 && (
        <p className="lp-text">
          {t('Nobody has signed in yet.')} <a className="lp-inline-link" href={href('/scores')}>{t('Sign in')}</a> {t('to get your first {n} chips.', { n: START_CHIPS.toLocaleString(locale) })}
        </p>
      )}
      {rows?.length > 0 && (
        <ol className="lp-board">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`} className={i === 0 ? 'lp-board-first' : ''}>
              <span className="lp-board-pos">{i + 1}</span>
              <span className="lp-board-name">
                {r.id ? <a className="lp-board-link" href={`/u/${r.id}`} rel="nofollow">{r.name}</a> : r.name}
              </span>
              <span className="lp-board-stat" />
              <span className="lp-board-pts">{r.balance.toLocaleString(locale)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function Landing() {
  const { t, href } = useLang();
  return (
    <div className="lp">
      <header className="lp-hero">
        <DealingTable />
        <div className="lp-hero-copy">
          <h1 className="lp-title">Tiến Lên</h1>
          <p className="lp-tagline">
            {t('The Vietnamese card game. Play online with friends, or keep score when you play at the table.')}
          </p>
          <nav className="lp-ctas">
            <a className="lp-btn lp-btn-gold" href={href('/play')}>{t('Play online')}</a>
            <a className="lp-btn" href={href('/scores')}>{t('Keep score')}</a>
            <a className="lp-btn lp-btn-quiet" href="#how-to-play">{t('How to play')}</a>
          </nav>
        </div>
      </header>

      <div className="lp-body">
        <HowToPlay />
        <HouseRules />
        <OtherGame />
        <Leaderboard />
      </div>

      <SiteFooter>{t('Made for our games with Vy and Thư.')}</SiteFooter>
    </div>
  );
}
