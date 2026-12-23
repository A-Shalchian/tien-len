import { useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import Tables from '../home/Tables.jsx';
import './landing.css';
import '../home/home.css';

const START_CHIPS = 1000;

const SCORE_SHEET = [
  ['Finish 1st of 4', '+3'],
  ['Chop a red 2', '+2'],
  ['Win with the 3♠ as your last card', '+2'],
];

const HOKM_SHEET = [
  ['Win the hand', '+1'],
  ['Kot, 7 tricks to 0', '+2'],
  ['Match to', '3, 5, 7'],
];

const HOW_TO = [
  {
    id: 'tienlen',
    title: 'How to play Tiến Lên',
    rules: '/rules',
    steps: [
      'Tiến Lên is a Vietnamese card game for 2 to 4 players. Everyone gets 13 cards, and the first player to play them all wins.',
      "Beat the cards on the table with the same kind of play and the same number of cards, only higher. If you can't or won't, pass. Once you pass you sit out until someone clears the table.",
      'A 2 can be chopped. Four of a kind or three pairs in a row beats a single 2. Four pairs in a row beats a pair of 2s.',
      'This site uses tiến lên miền Nam, the southern rules. In English the game is often called Thirteen or Vietnamese poker, or written Tien Len without the accents.',
    ],
  },
  {
    id: 'hokm',
    title: 'How to play Hokm',
    rules: '/hokm/rules',
    steps: [
      'Hakem names the hokm suit and leads the first trick.',
      "Follow the suit that was led if you can. If you can't, play any card.",
      'Hokm beats every other suit. If spades are hokm, the 2♠ beats the A♥.',
      'The first side to 7 tricks wins the hand and gets 1 point. Partners count their tricks together.',
      'It is also called Court Piece, and Rang or Rung in Pakistan and India.',
    ],
  },
];

function ScoreSection() {
  const { t, href } = useLang();
  return (
    <section className="hm-score">
      <div className="hm-score-copy">
        <h2>{t('Playing with real cards?')}</h2>
        <p>{t('Deal either game at the table and let your phone keep score.')}</p>
        <a className="hm-btn hm-btn-light" href={href('/scores')}>{t('Open the score tracker')}</a>
      </div>
      <div className="hm-sheets">
        <div className="hm-pad hm-tienlen">
          <h3>Tiến Lên</h3>
          <dl>
            {SCORE_SHEET.map(([label, value]) => (
              <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </div>
        <div className="hm-pad hm-hokm">
          <h3>Hokm</h3>
          <dl>
            {HOKM_SHEET.map(([label, value]) => (
              <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

function HowTo() {
  const { t, href } = useLang();
  return (
    <div className="hm-howto" id="how-to-play">
      {HOW_TO.map((game) => (
        <section key={game.id} className={`hm-${game.id}`}>
          <h2>{t(game.title)}</h2>
          <ul>{game.steps.map((step) => <li key={step}>{t(step)}</li>)}</ul>
          <a href={href(game.rules)}>{t('Full rules and glossary')}</a>
        </section>
      ))}
    </div>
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
    <section className="lp-section hm-leaders" id="leaderboard">
      <h2 className="lp-h2">{t('Tiến Lên chip leaders')}</h2>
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
  const { t } = useLang();
  return (
    <div className="lp hm">
      <h1 className="hm-heading">{t('Tiến Lên and Hokm, free card games to play online with friends')}</h1>
      <Tables />
      <ScoreSection />
      <HowTo />
      <Leaderboard />
      <SiteFooter>{t('Made for our games with Vy and Thư.')}</SiteFooter>
    </div>
  );
}
