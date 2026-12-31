import { CONTACT_EMAIL, LEGAL_UPDATED, MIN_AGE } from '../utils/site.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import './landing.css';

export function LegalPage({ title, lead, children }) {
  const { t, locale, href } = useLang();
  const updated = new Date(LEGAL_UPDATED).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return (
    <div className="lp">
      <div className="lp-page">
        <nav className="lp-legal-nav">
          <a className="lp-inline-link" href={href('/privacy')}>{t('Privacy policy')}</a>
          <a className="lp-inline-link" href={href('/terms')}>{t('Terms of use')}</a>
        </nav>
        <h1 className="lp-h2 lp-legal-title">{title}</h1>
        <p className="lp-lead">{lead}</p>
        {children}
        <p className="lp-text lp-muted">{t('Last updated {date}.', { date: updated })}</p>
      </div>
      <SiteFooter />
    </div>
  );
}

function Mail() {
  return <a className="lp-inline-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

export default function Privacy() {
  const { t } = useLang();
  return (
    <LegalPage
      title={t('Privacy policy')}
      lead={t('Tiến Lên is a small, non-commercial site for playing and scoring the card game with friends. This page lists what we store, who can see it and how to get it deleted.')}
    >
      <h2 className="lp-h3">{t('Who runs this site')}</h2>
      <p className="lp-text">
        {t('Tiến Lên is run by one person as a hobby project. For any privacy question or request, email')} <Mail />.
      </p>

      <h2 className="lp-h3">{t('What we collect')}</h2>
      <ul className="lp-list">
        <li>
          <strong>{t('From Google when you sign in:')}</strong>{' '}
          {t('your name, email address, profile photo and Google account ID. We never see or store your Google password. Google also gives us sign-in tokens, which we store encrypted and use only to confirm your sign-in.')}
        </li>
        <li>
          <strong>{t('What you create on the site:')}</strong>{' '}
          {t('your display name and privacy settings, the score sessions you start or join, the player you claim in each session, every game recorded in those sessions, the Quick Match hands you play (your display name, place, points and chips), and your chip history.')}
        </li>
        <li>
          <strong>{t('Hokm matches:')}</strong>{' '}
          {t('if you are signed in, how many Hokm matches you finished.')}
        </li>
        <li>
          <strong>{t('Daily solitaire:')}</strong>{' '}
          {t('if you are signed in, the days you opened the daily deal of Klondike or FreeCell, when you started and won, your time and your number of moves. In Klondike your moves go to the server so it can turn over the next card. We do not store those moves or random deals.')}
        </li>
        <li>
          <strong>{t('Hokm replays:')}</strong>{' '}
          {t('when a Hokm match ends and at least one player was signed in, we store the cards, every move, the score, the date and the name each player used at the table. Chat is never part of a replay. If nobody at the table was signed in, no replay is stored.')}
        </li>
        <li>
          <strong>{t('Game results:')}</strong>{' '}
          {t('when at least 2 signed-in people finish a game against each other, we store the game, the date, who played on which side, the score and who won. Your results are deleted with your account.')}
        </li>
        <li>
          <strong>{t('Sign-in records:')}</strong>{' '}
          {t("for each sign-in we store when it started, when it expires, your IP address and your browser's user agent. These keep your account secure and are deleted when they expire or when you delete your account.")}{' '}
          {t('Signing in to the CardsArash game for Windows makes its own record, marked CardsArash for Windows. Signing out in the game deletes it.')}
        </li>
        <li>
          <strong>{t('Server logs:')}</strong>{' '}
          {t('our host keeps short-lived technical logs of requests, such as IP addresses and error messages, to keep the site running.')}
        </li>
        <li>
          <strong>{t('Visits:')}</strong>{' '}
          {t('we store only daily totals of pages opened, visitors and the websites they came from. To count a visitor once a day, the server mixes your network address and browser with a random key that it keeps only in memory and changes every day. We never store that mix.')}
        </li>
        <li>
          <strong>{t('Site totals and errors:')}</strong>{' '}
          {t('we count games, data sent and blocked requests as daily totals that do not say who. We keep server error messages for 14 days, with emails, IP addresses and typed text removed.')}
        </li>
      </ul>
      <p className="lp-text">
        {t("We don't collect payment details, your location, your contacts, or anything from other Google services.")}
      </p>

      <h2 className="lp-h3">{t('How we use it')}</h2>
      <ul className="lp-list">
        <li>{t('To sign you in and keep you signed in.')}</li>
        <li>{t("To show your name, photo and scores in the sessions you're part of.")}</li>
        <li>{t('To calculate chips and show the public leaderboard and profiles.')}</li>
        <li>{t('To keep the site secure and fix problems.')}</li>
      </ul>
      <p className="lp-text">
        {t('We use your data only to run the features described here. We do not sell it, rent it, use it for ads or share it with data brokers. There are no ads on the site and no analytics or tracking tools from other companies.')}
      </p>

      <h2 className="lp-h3">{t('What other people can see')}</h2>
      <ul className="lp-list">
        <li>
          <strong>{t('Your public profile')}</strong>{' '}
          {t('at /u/your-id shows your display name, photo, join date, chip balance and how many Quick Match hands you played and won. Turn on "Make my profile private" in settings to hide it.')}
        </li>
        <li>
          <strong>{t('The chip leaderboard')}</strong>{' '}
          {t('on the Tiến Lên page shows your display name, photo and chip balance. You can leave it in settings.')}
        </li>
        <li>
          <strong>{t('The game leaderboard')}</strong>{' '}
          {t('shows your display name, photo, wins and losses in games against other signed-in people. The people you played with also see your score against them. The recent games list shows who played each game, who won and the score. You can leave the leaderboard in settings, and then the list hides your name.')}
        </li>
        <li>
          <strong>{t('The daily solitaire leaderboards')}</strong>{' '}
          {t("show your display name, photo, time and moves to everyone for that day, and yesterday's winner. The leaderboard setting takes you off these too.")}
        </li>
        <li>
          <strong>{t('Score tracker sessions are private.')}</strong>{' '}
          {t('Only the leader and people who joined with the invite link can see the players, games and chips in a session. Session games never show on public profiles, and session chips never count toward your chip balance or the leaderboard.')}
        </li>
        <li>
          <strong>{t('The person who runs the site')}</strong>{' '}
          {t('can see your email address, chip history, number of games, when you were last seen and which browser you use on a private admin page, to keep the site running and stop cheating.')}
        </li>
        <li>
          <strong>{t('Tables can be watched.')}</strong>{' '}
          {t('Anyone with the code of a table can watch it on another screen and see the names, the cards on the table, the score or chips and the emotes, but not the chat. Hands show only when a hand is over. Players see when a screen is watching and can turn it off.')}
        </li>
        <li>
          <strong>{t('Hokm replays are listed only for their players.')}</strong>{' '}
          {t('Any player of a match can share its link. Anyone who has the link and is signed in can watch the match and see the names used at the table.')}
        </li>
        <li>{t('Your email address is never shown to other players.')}</li>
      </ul>

      <h2 className="lp-h3">{t('Who stores it')}</h2>
      <p className="lp-text">{t('We use three service providers, and each handles your data only to provide its service:')}</p>
      <ul className="lp-list">
        <li><strong>Neon</strong> {t('hosts the database in the United States (Ohio).')}</li>
        <li><strong>Render</strong> {t('runs the website and server in the United States.')}</li>
        <li><strong>Google</strong> {t('handles sign-in.')}</li>
      </ul>
      <p className="lp-text">
        {t('If you live outside the United States, your data is transferred there. All traffic uses HTTPS, and database connections are encrypted.')}
      </p>

      <h2 className="lp-h3">{t('Cookies')}</h2>
      <p className="lp-text">
        {t("We use one cookie to keep you signed in, plus a short-lived cookie during the Google sign-in step. Both are needed for the site to work. There are no advertising or analytics cookies, so there's no cookie banner.")}
      </p>
      <p className="lp-text">
        {t('If you open a daily solitaire without signing in, one more cookie for that game keeps the time you first opened it, so the clock is right if you sign in later that day. It ends at midnight in Toronto. Your running game and card design are saved only in your browser.')}
      </p>

      <h2 className="lp-h3">{t('How long we keep it')}</h2>
      <p className="lp-text">
        {t("We keep your account data until you delete your account. Sign-in records expire after 60 days. When you delete your account, we erase your account, settings, sign-ins and chip history right away. Games you played stay in other people's sessions under the player name used there, with no link to your account, so their score history stays correct. Our database provider may keep backups for a short time after that before they are overwritten.")}
      </p>
      <p className="lp-text">
        {t("If you delete your account, we keep a small record for 30 days so nobody can delete an account and sign up again to get free chips. It holds a scrambled ID made from your Google account ID, up to 1,000 of your chips (0 if you delete during a Quick Match hand), and when you last claimed daily chips and a refill. It does not hold your name, email or photo. If you sign up again within 30 days, you continue with those chips and we erase the record. If you don't, we erase it after 30 days.")}
      </p>

      <p className="lp-text">
        {t('We delete each Hokm replay after 90 days. If you delete your account, we take your name and the link to your account out of every replay right away, and delete the replays that no other signed-in player has.')}
      </p>

      <p className="lp-text">
        {t('We keep your daily solitaire results until you delete your account. They are erased right away with it.')}
      </p>

      <h2 className="lp-h3">{t('Your choices and rights')}</h2>
      <ul className="lp-list">
        <li><strong>{t('See and download your data:')}</strong> {t('Profile, then Settings, then "Download my data".')}</li>
        <li><strong>{t('Correct it:')}</strong> {t('change your display name and photo setting in Settings.')}</li>
        <li><strong>{t('Limit who sees it:')}</strong> {t('make your profile private or leave the leaderboard.')}</li>
        <li><strong>{t('Delete it:')}</strong> {t('Profile, then Settings, then "Delete account".')}</li>
      </ul>
      <p className="lp-text">
        {t("Depending on where you live, laws such as Canada's PIPEDA, the EU and UK GDPR, or California's CCPA give you these rights and others. For anything the settings don't cover, email")}{' '}
        <Mail />{' '}
        {t("and we'll reply within 30 days. We process your data to provide the service you signed up for and based on the consent you give when you create your account. You can also complain to your local privacy regulator, such as the Office of the Privacy Commissioner of Canada.")}
      </p>

      <h2 className="lp-h3">{t('Children')}</h2>
      <p className="lp-text">
        {t("You must be {age} or older to create an account. We don't knowingly collect data from children under {age}. If you believe a child under {age} has an account, email", { age: MIN_AGE })}{' '}
        <Mail /> {t("and we'll delete it.")}
      </p>

      <h2 className="lp-h3">{t('Changes')}</h2>
      <p className="lp-text">
        {t("If we change this policy, we'll update the date below. If a change affects how your data is used or shared, we'll ask you to accept the new version the next time you sign in.")}
      </p>
    </LegalPage>
  );
}
