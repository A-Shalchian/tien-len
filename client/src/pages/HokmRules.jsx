import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { ABILITY_NAMES, ABILITY_NOTES } from '../hokm/AbilityIcon.jsx';
import { Section, List } from './Rules.jsx';
import './landing.css';
import './rules.css';

const TEAM_DEAL = [
  "The cards pick the teams. After the first ace makes hakem, the other 3 players draw on. The next ace is hakem's partner.",
  'Partners sit opposite each other and play goes to the right.',
  'Each player gets 5 cards. If anyone has nothing above 10, all hands are dealt again, once per hand.',
  'Hakem looks at those 5 cards and names the hokm suit. The others wait to see theirs.',
  'The rest of the deck is dealt, 13 cards each. Nobody draws or throws cards away.',
];

const DEAL = [
  'Each player gets 6 cards. If either has nothing above 10, both hands are dealt again, once per hand.',
  'Hakem looks at those 6 cards and names the hokm suit.',
  'Hakem keeps 3 cards and throws 3 away. Then the other player does the same.',
  'Take turns at the deck, hakem first. Look at the top card. Take it and the next card is thrown away, or throw it and the next card is yours.',
  'When the deck is empty, both players have 13 cards. The other 26 are out of the hand.',
];

const GLOSSARY = [
  ['Hokm', 'حکم', 'The trump suit, and the name of the game. It means command.'],
  ['Hakem', 'حاکم', 'The player who names hokm. It means ruler.'],
  ['Kot', 'کوت', 'Winning a hand 7 tricks to 0.'],
];

export default function HokmRules() {
  const { t, href, lang } = useLang();
  return (
    <div className="lp lp-lapis">
      <article className="lp-page">
        <h1 className="lp-h2 lp-legal-title">{t('How to play Hokm')}{lang !== 'fa' && <> <span lang="fa" dir="rtl">حکم</span></>}</h1>
        <p className="lp-lead">
          {t('Hokm is a Persian trick-taking card game with a trump suit. These are the rules for four players (2 vs 2) and two players (1 vs 1). You can play both here.')}
        </p>
        <p className="lp-text">
          <a className="lp-btn lp-btn-gold" href={href('/hokm')}>{t('Play Hokm')}</a>
        </p>

        <Section title={t('What is Hokm?')}>
          <List items={[
            'A popular card game in Iran, usually for four players in two teams.',
            'It is also called Court Piece, and Rang or Rung in Pakistan and India.',
            'Hokm means command. It is also the name of the trump suit.',
          ]} />
        </Section>

        <Section title={t('How many players and cards does Hokm use?')}>
          <List items={[
            '2 or 4 players and one 52-card deck, no jokers.',
            'Ranks, low to high: 2, 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A.',
            'Each player plays a hand with 13 cards.',
          ]} />
        </Section>

        <Section title={t('Who is hakem?')}>
          <List items={[
            'At the start of a match, cards go around face up. The first player to get an ace is hakem.',
            'Hakem names the hokm suit and leads the first trick.',
            'Hakem stays hakem while their side wins. If they lose a hand, the next player is hakem.',
          ]} />
        </Section>

        <Section title={t('How do you deal four-player Hokm?')}>
          <ol className="lp-list">
            {TEAM_DEAL.map((step) => <li key={step}>{t(step)}</li>)}
          </ol>
        </Section>

        <Section title={t('How do you deal two-player Hokm?')}>
          <ol className="lp-list">
            {DEAL.map((step) => <li key={step}>{t(step)}</li>)}
          </ol>
        </Section>

        <Section title={t('How do you win a trick?')}>
          <List items={[
            'Each player plays one card. The winner of the trick leads the next one.',
            "Follow the suit that was led if you can. If you can't, play any card.",
            'The highest card of the led suit wins, unless someone plays hokm. Then the highest hokm wins.',
            'Hokm beats every other suit. If spades are hokm, the 2♠ beats the A♥.',
          ]} />
        </Section>

        <Section title={t('How do you score in Hokm?')}>
          <List items={[
            'The first side to 7 tricks wins the hand and gets 1 point. Partners count their tricks together.',
            'If the other side has 0 tricks, that is a kot and worth 2 points.',
            'A match is first to 3, 5 or 7 points. You choose before you start.',
          ]} />
        </Section>

        <Section title={t('How do you play Hokm online here?')}>
          <List items={[
            '1 vs 1: send the link to a friend, or play the bot.',
            '2 vs 2: send the link to up to 3 friends, then start. Bots take the free seats.',
            'It runs in the browser on a phone or computer. No download and no account needed.',
            'You have 20 seconds a move, then the game picks for you.',
          ]} />
        </Section>

        <Section title={t('What is chaos mode?')}>
          <p className="lp-text">
            {t('An extra mode on this site, for 1 vs 1 only. Before hokm is named, each player gets 4 random modifiers from this list and picks 2. You can use each one once, on your turn, before you move.')}
          </p>
          <ul className="lp-list">
            {Object.keys(ABILITY_NAMES).map((id) => (
              <li key={id}><strong>{t(ABILITY_NAMES[id])}.</strong> {t(ABILITY_NOTES[id])}</li>
            ))}
          </ul>
        </Section>

        <Section title={t('Glossary')}>
          <dl className="rl-glossary">
            {GLOSSARY.map(([term, persian, meaning]) => (
              <div key={term}>
                <dt>{lang === 'fa' ? persian : <>{term} <span lang="fa" dir="rtl">{persian}</span></>}</dt>
                <dd>{t(meaning)}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </article>
      <SiteFooter />
    </div>
  );
}
