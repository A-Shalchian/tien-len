import { useLang } from '../i18n/index.jsx';
import { signIn } from '../utils/api.js';
import ConsentGate from '../pages/ConsentGate.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import Leaders from './Leaders.jsx';
import { Countdown, lasted, useTick } from './time.jsx';

const FAN = [['A', 'S'], ['2', 'H'], ['3', 'C'], ['4', 'D']];

function Running({ startedAt }) {
  const { t, num } = useLang();
  useTick();
  return <p className="sol-running">{t('Your clock is running: {time}', { time: num(lasted((Date.now() - startedAt) / 1000)) })}</p>;
}

export function streakText(t, n) {
  if (!n) return null;
  return n === 1 ? t('1 day in a row') : t('{n} days in a row', { n });
}

function Today({ variant, me, info, daily, busy, onPlay, onNewDay }) {
  const { t, num, locale, href } = useLang();
  const mine = info.me;
  const win = mine?.win;
  const started = daily && !daily.won;
  const date = new Date(`${info.day}T00:00:00Z`).toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  let label = 'Play';
  if (win) label = started ? 'Continue' : 'Play it again';
  else if (started || mine?.opened) label = 'Continue';
  const streak = streakText(t, mine?.streak);
  return (
    <section className="sol-card sol-today">
      <h2 className="sol-heading">{t("Today's deal")}</h2>
      <p className="sol-date">{date}</p>
      {streak && <p className="sol-streak"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 4 6 6.5 6 12a6 6 0 0 1-12 0c0-2.5 1-4 2.5-5.5.3 1.8 1 2.7 2 3C10 8.5 10 5 12 2Z" /></svg>{streak}</p>}
      {win && (
        <p className="sol-result">
          <b>{num(lasted(win.seconds))}</b>
          <span>{t('{n} moves', { n: win.moves })}</span>
          {win.place && <span>{t('Place {n}', { n: win.place })}</span>}
        </p>
      )}
      {!win && mine?.opened && <Running startedAt={info.at - mine.elapsedMs} />}
      <button type="button" className="hk-btn hk-btn-main" disabled={busy} onClick={() => onPlay('daily')}>{t(label)}</button>
      {me?.user && !win && !mine?.opened && <p className="hk-note">{t('Your clock starts when you open it and does not stop until you win.')}</p>}
      {me && !me.user && (
        <>
          <p className="hk-note">{t('Sign in before you play to get a place on the leaderboard.')}</p>
          <button type="button" className="hk-btn" onClick={() => signIn(href(variant.path))}>{t('Sign in with Google')}</button>
        </>
      )}
      <p className="sol-next">{t('Next deal in')} <b dir="ltr"><Countdown endsAt={info.endsAt} onEnd={onNewDay} /></b></p>
    </section>
  );
}

function Free({ variant, me, free, busy, onPlay }) {
  const { t, href } = useLang();
  const started = free && !free.won;
  return (
    <section className="sol-card">
      <h2 className="sol-heading">{t('Random deals')}</h2>
      <p className="hk-note">{t('Play as many as you like. They never count for the leaderboard.')}{variant.draws && ` ${t('Some of them cannot be won.')}`}</p>
      {me?.user ? (
        <>
          {started && <button type="button" className="hk-btn hk-btn-main" disabled={busy} onClick={() => onPlay('free')}>{t('Continue')}</button>}
          {variant.draws ? (
            <div className="sol-draws">
              <button type="button" className="hk-btn" disabled={busy} onClick={() => onPlay('new', 1)}>{t('New deal, turn 1 card')}</button>
              <button type="button" className="hk-btn" disabled={busy} onClick={() => onPlay('new', 3)}>{t('New deal, turn 3 cards')}</button>
            </div>
          ) : <button type="button" className="hk-btn" disabled={busy} onClick={() => onPlay('new')}>{t('New deal')}</button>}
        </>
      ) : (
        <button type="button" className="hk-btn" disabled={!me} onClick={() => signIn(href(variant.path))}>{t('Sign in with Google')}</button>
      )}
    </section>
  );
}

export default function SolitaireLobby({ variant, me, info, error, busy, saved, onPlay, onReload }) {
  const { t, href } = useLang();
  return (
    <div className="hk-lobby sol-lobby">
      <header className="hk-title">
        <div className="hk-fan" aria-hidden="true">
          {FAN.map(([rank, suit]) => (
            <div key={rank} className="hk-fan-card"><span className={`hk-fan-rank hk-ink-${suit}`}>{rank}</span><SuitIcon suit={suit} /></div>
          ))}
        </div>
        <h1>{t(variant.name)}</h1>
        <p className="hk-note">{t(variant.lead)}</p>
        <a className="hk-rules-link" href={href('/solitaire')}>{t('All solitaire games')}</a>
      </header>
      {error && <p className="hk-error" role="alert">{t(error)}</p>}
      <div className="sol-panels">
        <div className="hk-panel">
          {me?.needsConsent ? <ConsentGate onAccepted={onReload} /> : (
            <>
              {info ? <Today variant={variant} me={me} info={info} daily={saved.daily} busy={busy} onPlay={onPlay} onNewDay={onReload} /> : (
                <section className="sol-card sol-today">
                  <h2 className="sol-heading">{t("Today's deal")}</h2>
                  {error
                    ? <button type="button" className="hk-btn" onClick={onReload}>{t('Try again')}</button>
                    : <p className="hk-note">{t('Loading...')}</p>}
                </section>
              )}
              <Free variant={variant} me={me} free={saved.free} busy={busy} onPlay={onPlay} />
            </>
          )}
        </div>
        <div className="hk-panel">
          {info && <Leaders info={info} />}
          <section className="sol-card">
            <h2 className="sol-heading">{t('How to play')}</h2>
            <ol className="sol-how">{variant.howTo.map((line) => <li key={line}>{t(line)}</li>)}</ol>
            <a className="hk-rules-link" href={href(variant.rules)}>{t('All the rules')}</a>
          </section>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
