import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { ABILITY_NAMES, ABILITY_NOTES } from '../hokm/AbilityIcon.jsx';
import { Section, List } from './Rules.jsx';
import './landing.css';
import './rules.css';

const DEAL = [
  'Each player gets 6 cards. If either has nothing above 10, both hands are dealt again.',
  'Hakem looks at those 6 cards and names the hokm suit.',
  'Hakem keeps 3 cards and throws 3 away. Then the other player does the same.',
  'Take turns at the deck, hakem first. Look at the top card. Take it and the next card is thrown away, or throw it and the next card is yours.',
  'When the deck is empty, both players have 13 cards.',
];

const GLOSSARY = [
  ['Hokm', 'حکم', 'The trump suit, and the name of the game. It means command.'],
  ['Hakem', 'حاکم', 'The player who names hokm. It means ruler.'],
  ['Kot', 'کت', 'Winning a hand 7 tricks to 0.'],
];

export default function HokmRules() {
  const { t, href } = useLang();
  return (
    <div className="lp lp-lapis">
      <article className="lp-page">
        <h1 className="lp-h2 lp-legal-title">{t('How to play Hokm')} <span lang="fa" dir="rtl">حکم</span></h1>
        <p className="lp-lead">
          {t('Hokm is a Persian trick-taking card game with a trump suit. These are the rules for two players, the version you can play here.')}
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

        <Section title={t('How many players and cards does two-player Hokm use?')}>
          <List items={[
            '2 players and one 52-card deck, no jokers.',
            'Ranks, low to high: 2, 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A.',
            'Each player plays with 13 cards. The other 26 are thrown away.',
          ]} />
        </Section>

        <Section title={t('Who is hakem?')}>
          <List items={[
            'At the start of a match, cards go around face up. The first player to get an ace is hakem.',
            'Hakem names the hokm suit and leads the first trick.',
            'The winner of a hand is hakem for the next one.',
          ]} />
        </Section>

        <Section title={t('How do two players get their cards?')}>
          <ol className="lp-list">
            {DEAL.map((step) => <li key={step}>{t(step)}</li>)}
          </ol>
        </Section>

        <Section title={t('How do you win a trick?')}>
          <List items={[
            'Each player plays one card. The winner of the trick leads the next one.',
            "Follow the suit that was led if you can. If you can't, play any card.",
            'The higher card of the led suit wins, unless someone plays hokm.',
            'Hokm beats every other suit. If spades are hokm, the 2♠ beats the A♥.',
          ]} />
        </Section>

        <Section title={t('How do you score in Hokm?')}>
          <List items={[
            'First to 7 tricks wins the hand and gets 1 point.',
            'If the other player has 0 tricks, that is a kot and worth 2 points.',
            'A match is first to 3, 5 or 7 points. You choose before you start.',
          ]} />
        </Section>

        <Section title={t('How is four-player Hokm different?')}>
          <List items={[
            'Four players make two teams. Partners sit across from each other.',
            'The whole deck is dealt, 13 cards each, so nobody draws.',
            'Hakem names hokm after seeing 5 cards.',
            'This site has the two-player game only.',
          ]} />
        </Section>

        <Section title={t('How do you play Hokm online here?')}>
          <List items={[
            'Open a table and send the link to a friend, or play the bot.',
            'It runs in the browser on a phone or computer. No download and no account needed.',
            'You have 10 seconds a move, then the game picks for you.',
          ]} />
        </Section>

        <Section title={t('What is chaos mode?')}>
          <p className="lp-text">
            {t('An extra mode on this site. Each player gets 2 of these 4 abilities every hand and can use each one once.')}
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
                <dt>{term} <span lang="fa" dir="rtl">{persian}</span></dt>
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
