import { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import SuitIcon from '../hokm/SuitIcon.jsx';
import { streakText } from './SolitaireLobby.jsx';
import { Countdown, lasted } from './time.jsx';
import { VARIANTS } from './variants.js';
import '../hokm/hokm.css';
import './solitaire.css';

const FAN = [['A', 'S'], ['2', 'H'], ['3', 'C'], ['4', 'D']];
const GAMES = Object.values(VARIANTS);

function GameCard({ variant, info }) {
  const { t, num, href } = useLang();
  const mine = info?.me;
  const win = mine?.win;
  const streak = streakText(t, mine?.streak);
  return (
    <li className="sol-card">
      <h2 className="sol-heading">{t(variant.name)}</h2>
      <p className="hk-note">{t(variant.text)}</p>
      {streak && <p className="sol-streak">{streak}</p>}
      {win && (
        <p className="sol-result">
          <span>{t("Today's deal")}</span>
          <b>{num(lasted(win.seconds))}</b>
          {win.place && <span>{t('Place {n}', { n: win.place })}</span>}
        </p>
      )}
      {mine?.opened && !win && <p className="sol-running">{t("Today's deal is open and your clock is running.")}</p>}
      <a className="hk-btn hk-btn-main" href={href(variant.path)}>{t('Play {game}', { game: t(variant.name) })}</a>
      <a className="hk-rules-link" href={href(variant.rules)}>{t('{game} rules', { game: t(variant.name) })}</a>
    </li>
  );
}

export default function SolitaireHome() {
  const { t } = useLang();
  const [infos, setInfos] = useState({});
  const [endsAt, setEndsAt] = useState(null);

  const load = useCallback(() => {
    for (const { id, api: path } of GAMES) {
      api(path).then((info) => {
        setInfos((all) => ({ ...all, [id]: info }));
        setEndsAt(Date.now() + info.endsInMs);
      }).catch(() => {});
    }
  }, []);
  useEffect(load, [load]);

  return (
    <div className="hk-lobby sol-lobby">
      <header className="hk-title">
        <div className="hk-fan" aria-hidden="true">
          {FAN.map(([rank, suit]) => (
            <div key={rank} className="hk-fan-card"><span className={`hk-fan-rank hk-ink-${suit}`}>{rank}</span><SuitIcon suit={suit} /></div>
          ))}
        </div>
        <h1>{t('Solitaire')}</h1>
        <p className="hk-note">{t('Two games with a new deal every day, the same for everyone. Each has its own leaderboard.')}</p>
      </header>
      <ul className="sol-games">{GAMES.map((variant) => <GameCard key={variant.id} variant={variant} info={infos[variant.id]} />)}</ul>
      {endsAt && <p className="sol-next">{t('Next deals in')} <b dir="ltr"><Countdown endsAt={endsAt} onEnd={load} /></b></p>}
      <SiteFooter />
    </div>
  );
}
