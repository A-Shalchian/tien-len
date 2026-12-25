import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { Section, List } from './Rules.jsx';
import './landing.css';
import './rules.css';

const DEAL = [
  'Everyone gets 4 cards face down, and 4 cards go face up on the table.',
  'A jack cannot start on the table. It goes back into the deck and another card takes its place.',
  'Two jacks, three queens or three kings on the table means a new deal.',
  'When all hands are empty, everyone gets 4 more cards. No more cards go to the table.',
];

const POINTS = [
  ['Most clubs', 7],
  ['10♦', 3],
  ['2♣', 2],
  ['Each ace', 1],
  ['Each jack', 1],
  ['Each sur', 5],
];

const GLOSSARY = [
  ['Pasur', 'پاسور', 'The name of the game. In Iran it is also a word for playing cards.'],
  ['Chahar Barg', 'چهار برگ', 'Another name for the game. It means four cards.'],
  ['Haft Khaj', 'هفت خاج', 'Another name for the game. It means seven clubs.'],
  ['Sur', 'سور', 'Clearing the table with one card.'],
];

export default function PasurRules() {
  const { t, href, lang } = useLang();
  return (
    <div className="lp lp-pasur">
      <article className="lp-page">
        <h1 className="lp-h2 lp-legal-title">{t('How to play Pasur')}{lang !== 'fa' && <> <span lang="fa" dir="rtl">پاسور</span></>}</h1>
        <p className="lp-lead">
          {t('Pasur is a Persian card game where you pick up cards that add up to 11. These are the rules for two, three and four players. You can play all of them here.')}
        </p>
        <p className="lp-text">
          <a className="lp-btn lp-btn-gold" href={href('/pasur')}>{t('Play Pasur')}</a>
        </p>

        <Section title={t('How many players and cards does Pasur use?')}>
          <List items={[
            '2, 3 or 4 players and one 52-card deck, no jokers.',
            'With 4 players there are two teams. Partners sit opposite each other and put their cards in one pile.',
            'One hand is 6 rounds for 2 players, 4 rounds for 3 and 3 rounds for 4.',
          ]} />
        </Section>

        <Section title={t('How do you deal Pasur?')}>
          <ol className="lp-list">
            {DEAL.map((step) => <li key={step}>{t(step)}</li>)}
          </ol>
        </Section>

        <Section title={t('How do you take cards?')}>
          <List items={[
            'On your turn, play one card. Play goes to the right.',
            'An ace is 1. Cards from 2 to 10 count as their number. If your card and cards on the table add up to 11, you take them.',
            'A 7 takes a 4, or a 3 and an ace, or two 2s.',
            'If there is more than one way to make 11, you choose one.',
            'A king takes one king. A queen takes one queen.',
            'A jack takes every card on the table except kings and queens.',
            'If your card can take something, it has to. If not, it stays on the table.',
            'After the last card of the hand, whoever took cards last gets what is left on the table.',
          ]} />
        </Section>

        <Section title={t('What is a sur?')}>
          <List items={[
            'Take every card on the table with one card and that is a sur, worth 5 points.',
            'A jack never makes a sur.',
            'There are no surs in the last round of a hand.',
            'If another side already has surs in this hand, your sur takes one of theirs away and you get none.',
            'A side with 50 points or more gets nothing for a sur and takes none away. You can turn this rule off before you start.',
          ]} />
        </Section>

        <Section title={t('How do you score in Pasur?')}>
          <ul className="lp-list">
            {POINTS.map(([name, points]) => <li key={name}>{t(name)}: <strong>{points === 1 ? t('1 point') : t('{n} points', { n: points })}</strong></li>)}
          </ul>
          <List items={[
            'With 3 players, if two of them tie for most clubs, the third player gets the 7 points.',
            'The first side to 62 wins. You can also play to 100.',
            'If two sides pass the target in the same hand, the higher score wins. If they are level, play another hand.',
          ]} />
        </Section>

        <Section title={t('How do you play Pasur online here?')}>
          <List items={[
            'Send the link to friends, open your table to everyone, or play bots. Bots take the free seats.',
            'It runs in the browser on a phone or computer. No download and no account needed.',
            'You have 20 seconds a move, then the game picks for you.',
          ]} />
        </Section>

        <Section title={t('Which rules differ from place to place?')}>
          <List items={[
            'Some people play to 100 or 104, and some count a sur as 10 points.',
            'Some people ignore the 50 point rule.',
            'Some people do not count a sur when a king takes a king or a queen takes a queen. Here it counts.',
          ]} />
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
