import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { Section, List } from './Rules.jsx';
import './landing.css';
import './rules.css';

export default function KlondikeRules() {
  const { t, href } = useLang();
  return (
    <div className="lp lp-moss">
      <article className="lp-page">
        <h1 className="lp-h2 lp-legal-title">{t('How to play Klondike solitaire')}</h1>
        <p className="lp-lead">
          {t('Klondike is the solitaire most people know. Part of the cards lie face down, and you win by turning them over. Here everyone gets the same deal every day.')}
        </p>
        <p className="lp-text">
          <a className="lp-btn lp-btn-gold" href={href('/solitaire/klondike')}>{t("Play today's deal")}</a>
        </p>

        <Section title={t('What is the goal?')}>
          <List items={[
            'Move all 52 cards to the four piles at the top right.',
            'Each pile is one suit and goes up from the ace to the king.',
          ]} />
        </Section>

        <Section title={t('How is it set up?')}>
          <List items={[
            'There are 7 columns. The first has 1 card, the second has 2, and the last has 7.',
            'Only the last card of each column is face up.',
            'The other 24 cards are the deck at the top left.',
          ]} />
        </Section>

        <Section title={t('What can you move?')}>
          <List items={[
            'In a column, a card goes on a card one higher in the other color. A black 9 goes on a red 10.',
            'Cards that are already in order can move together, as many as you like.',
            'When you move the last open card of a column, the card under it turns over.',
            'Only a king, alone or with the cards on it, goes in an empty column.',
            'You can take the top card of a finished pile back to a column.',
          ]} />
        </Section>

        <Section title={t('How does the deck work?')}>
          <List items={[
            "In today's deal you turn over 1 card at a time. In random deals you choose 1 or 3.",
            'Only the top card you turned over can be played.',
            'When the deck is empty, tap it to go through it again. There is no limit.',
          ]} />
        </Section>

        <Section title={t('How do you play here?')}>
          <List items={[
            'Tap a card to send it to a good place, or drag it where you want.',
            'Once every card is face up and you have seen the whole deck, the rest plays itself.',
            'Turning a card from the deck counts as a move, and so does turning the deck back.',
            'Undo as often as you like. Moves you take back do not count.',
            "You get 3 hints for today's deal, and as many as you like in random deals. A hint only uses cards you have seen.",
            'On a keyboard, move with the arrow keys and pick up and put down with Enter. D turns a card from the deck, U is undo and H is a hint.',
          ]} />
        </Section>

        <Section title={t('How does the daily deal work?')}>
          <List items={[
            'Everyone in the world gets the same deal. A new one starts at midnight in Toronto.',
            'The server solves every daily deal first, so it can always be won. Random deals are not checked, and some cannot be won.',
            'Face-down cards stay on the server until you turn them over, so nobody can look ahead.',
            'Signed in, your clock starts when you open the deal. It keeps running if you start again, undo or close the page.',
            'Only your first win of the day counts. The fastest win is first, and with the same time fewer moves is better.',
            'Win every day to grow your streak.',
            'Without an account you can play the daily deal, but you get no place on the leaderboard.',
          ]} />
        </Section>

        <p className="lp-text"><a href={href('/solitaire/freecell/rules')}>{t('{game} rules', { game: t('FreeCell') })}</a></p>
      </article>
      <SiteFooter />
    </div>
  );
}
