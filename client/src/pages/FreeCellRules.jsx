import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { Section, List } from './Rules.jsx';
import './landing.css';
import './rules.css';

export default function FreeCellRules() {
  const { t, href } = useLang();
  return (
    <div className="lp lp-moss">
      <article className="lp-page">
        <h1 className="lp-h2 lp-legal-title">{t('How to play FreeCell solitaire')}</h1>
        <p className="lp-lead">
          {t('FreeCell is a solitaire where every card is face up from the start, so you win by thinking, not by luck. Here everyone gets the same deal every day.')}
        </p>
        <p className="lp-text">
          <a className="lp-btn lp-btn-gold" href={href('/solitaire/freecell')}>{t("Play today's deal")}</a>
        </p>

        <Section title={t('What is the goal?')}>
          <List items={[
            'Move all 52 cards to the four piles at the top right.',
            'Each pile is one suit and goes up from the ace to the king.',
          ]} />
        </Section>

        <Section title={t('How is it set up?')}>
          <List items={[
            'All 52 cards lie face up in 8 columns. Four columns have 7 cards and four have 6.',
            'At the top left are 4 free cells. Each one holds a single card.',
          ]} />
        </Section>

        <Section title={t('What can you move?')}>
          <List items={[
            'The last card of a column or a card in a cell.',
            'In a column, a card goes on a card one higher in the other color. A black 9 goes on a red 10.',
            'Any card can go in an empty cell or an empty column.',
            'A card on a finished pile stays there.',
          ]} />
        </Section>

        <Section title={t('How many cards can you move at once?')}>
          <p className="lp-text">{t('Cards that are already in order can move together. The empty cells and columns decide how many.')}</p>
          <List items={[
            'Take the number of empty cells and add 1.',
            'Double it for every empty column. The column you move to does not count.',
            '3 empty cells and no empty column: 4 cards. 3 empty cells and 1 empty column: 8 cards.',
          ]} />
        </Section>

        <Section title={t('How do you play here?')}>
          <List items={[
            'Tap a card to send it to a good place, or drag it where you want.',
            'Cards that no other card needs go to the piles on their own.',
            'Undo as often as you like. Moves you take back do not count.',
            "You get 3 hints for today's deal, and as many as you like in random deals.",
            'On a keyboard, move with the arrow keys and pick up and put down with Enter. U is undo and H is a hint.',
          ]} />
        </Section>

        <Section title={t('How does the daily deal work?')}>
          <List items={[
            'Everyone in the world gets the same deal. A new one starts at midnight in Toronto.',
            'The server solves every daily deal first, so it can always be won.',
            'Signed in, your clock starts when you open the deal. It keeps running if you start again, undo or close the page.',
            'Only your first win of the day counts. The fastest win is first, and with the same time fewer moves is better.',
            'Win every day to grow your streak.',
            'Without an account you can play the daily deal, but you get no place on the leaderboard.',
          ]} />
        </Section>

        <p className="lp-text"><a href={href('/solitaire/klondike/rules')}>{t('{game} rules', { game: t('Klondike') })}</a></p>
      </article>
      <SiteFooter />
    </div>
  );
}
