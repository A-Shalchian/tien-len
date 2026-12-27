import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { CARD_TEXTS, PLAIN_RANKS } from '../khabis/texts.js';
import { Section, List } from './Rules.jsx';
import './landing.css';
import './rules.css';

export default function KhabisRules() {
  const { t, href, lang } = useLang();
  return (
    <div className="lp lp-plum">
      <article className="lp-page">
        <h1 className="lp-h2 lp-legal-title">{t('How to play 7 Khabis')}{lang !== 'fa' && <> <span lang="fa" dir="rtl" className="rl-whole">هفت خبیث</span></>}</h1>
        <p className="lp-lead">
          {t('7 Khabis (Haft Khabis, the wicked seven) is a Persian card game for a group. Get rid of your cards first, and use the special cards to stop the others.')}
        </p>
        <p className="lp-text">
          <a className="lp-btn lp-btn-gold" href={href('/khabis')}>{t('Play 7 Khabis')}</a>
        </p>

        <Section title={t('What does every card do?')}>
          <dl className="rl-cards">
            {CARD_TEXTS.map(([rank, line]) => (
              <div key={rank}>
                <dt>{rank}</dt>
                <dd>{t(line)}</dd>
              </div>
            ))}
            <div>
              <dt className="rl-cards-many">{PLAIN_RANKS.join(' ')}</dt>
              <dd>{t('Nothing special.')}</dd>
            </div>
          </dl>
        </Section>

        <Section title={t('How do you start?')}>
          <List items={[
            '2 to 8 players. One 52-card deck without jokers, or two decks with 6 players or more.',
            'Everyone gets 7 cards. The next card goes face up on the table.',
            'If that first card is a special card, it goes back into the deck and another one is turned.',
            'A random player starts the first hand. After that, the winner of the last hand starts.',
          ]} />
        </Section>

        <Section title={t('What card can you play?')}>
          <List items={[
            'One card with the same suit or the same number as the top card.',
            'A jack goes on any card, unless a 7 is waiting.',
            'Two cards with the same number can go together. One of them has to fit the top card.',
            'Both cards count. Two 7s add 4 cards, two aces skip 2 players, and two 2s give 2 cards to one player.',
            'Nothing fits? Take 1 card. If it fits, you play it. If not, the turn is over.',
          ]} />
        </Section>

        <Section title={t('What is 7 Khabis +?')}>
          <List items={[
            'A switch you can turn on when you start a table.',
            'When nothing fits, you keep taking cards until one fits. Then you play that card.',
            'With 4 players or more, two decks are used.',
            'A waiting 7 works as usual: play a 7, or take the cards and lose the turn.',
            'When the deck runs out, the played cards are shuffled back in. If there are no cards left to take, the turn is over.',
          ]} />
        </Section>

        <Section title={t('How does the 7 work?')}>
          <List items={[
            'The first 7 makes the next player take 2 cards and lose the turn.',
            'With a 7 of your own you can pass it on. The next player then faces 4 cards, then 6, and so on.',
            'Only a 7 can answer a 7.',
          ]} />
        </Section>

        <Section title={t('What is tak barg?')}>
          <List items={[
            '"Tak barg" means "one card". You say it when you have 1 card left.',
            'A big "Tak barg!" button comes up. For 1.5 seconds nobody can catch you.',
            'After that everyone else gets a button to catch you. The first one to tap it makes you take 1 card. You can still save yourself by tapping first.',
            'The chance to catch you ends with the next move, but it is always open for at least 2 seconds.',
            'If you play your last card before anyone catches you, nothing happens.',
          ]} />
        </Section>

        <Section title={t('How do you score?')}>
          <List items={[
            'The first player without cards wins the hand. The others count the cards they still hold.',
            '2 to 10 count as their number, but a 7 counts 0. J is 20, Q is 3, K is 4 and A is 11.',
            'If the winner finishes on a jack, everyone else counts double.',
            'The game ends when someone reaches 100 points. The lowest score wins.',
          ]} />
        </Section>

        <Section title={t('What can you change?')}>
          <p className="lp-text">{t('Families play this game in many ways. You can pick these before you open a table.')}</p>
          <List items={[
            'The game ends at 100 points, at 200 points, or when one player is left. In the last one there are no points: whoever runs out of cards is out, and the last player with cards loses.',
            '5 cards at the start instead of 7.',
            'A 2 gives a card from your own hand, without the other player choosing it.',
            'You can finish on an 8.',
            'No tak barg.',
          ]} />
        </Section>
      </article>
      <SiteFooter />
    </div>
  );
}
