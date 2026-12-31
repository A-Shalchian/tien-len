import { lazy, Suspense } from 'react';
import Landing from './pages/Landing.jsx';
import NotFound from './pages/NotFound.jsx';
import NavBar from './components/NavBar.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { SITE_NAME } from './utils/site.js';
import { splitPath, isPublicPath } from './i18n/routes.js';

const TienLenApp = lazy(() => import('./tienlen/TienLenApp.jsx'));
const ScoreTracker = lazy(() => import('./pages/ScoreTracker.jsx'));
const Privacy = lazy(() => import('./pages/Privacy.jsx'));
const Terms = lazy(() => import('./pages/Terms.jsx'));
const Rules = lazy(() => import('./pages/Rules.jsx'));
const HokmRules = lazy(() => import('./pages/HokmRules.jsx'));
const PasurRules = lazy(() => import('./pages/PasurRules.jsx'));
const KhabisRules = lazy(() => import('./pages/KhabisRules.jsx'));
const FreeCellRules = lazy(() => import('./pages/FreeCellRules.jsx'));
const KlondikeRules = lazy(() => import('./pages/KlondikeRules.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const AppSignIn = lazy(() => import('./pages/AppSignIn.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const EmoteReview = lazy(() => import('./pages/EmoteReview.jsx'));
const HokmApp = lazy(() => import('./hokm/HokmApp.jsx'));
const PasurApp = lazy(() => import('./pasur/PasurApp.jsx'));
const KhabisApp = lazy(() => import('./khabis/KhabisApp.jsx'));
const SolitaireHome = lazy(() => import('./solitaire/SolitaireHome.jsx'));
const SolitaireApp = lazy(() => import('./solitaire/SolitaireApp.jsx'));
const GamesPage = lazy(() => import('./pages/GamesPage.jsx'));
const Game3d = lazy(() => import('./pages/Game3d.jsx'));
const TvApp = lazy(() => import('./hokm/TvApp.jsx'));
const TopPage = lazy(() => import('./board/TopPage.jsx'));
const ReplayPage = lazy(() => import('./hokm/ReplayPage.jsx'));

const TIENLEN_PATH = /^\/tien-len(\/[A-Z0-9]{4})?$/i;
const HOKM_PATH = /^\/hokm(\/[A-Z0-9]{4})?$/i;
const PASUR_PATH = /^\/pasur(\/[A-Z0-9]{4})?$/i;
const KHABIS_PATH = /^\/khabis(\/[A-Z0-9]{4})?$/i;
const REPLAY_PATH = /^\/hokm\/replay\/([\w-]{16})$/;
const TV_PATH = /^\/tv(\/[A-Z0-9]{4})?$/i;
const SCORES_PATH = /^\/scores(\/join\/[a-f0-9]+|\/[a-f0-9]+)?$/;

function Page({ path }) {
  if (path === '/' || path === '') return <Landing />;
  if (path === '/privacy') return <Privacy />;
  if (path === '/terms') return <Terms />;
  if (path === '/tien-len/rules') return <Rules />;
  if (path === '/hokm/rules') return <HokmRules />;
  if (path === '/pasur/rules') return <PasurRules />;
  if (path === '/khabis/rules') return <KhabisRules />;
  if (path === '/games') return <GamesPage />;
  if (path === '/3d') return <Game3d />;
  if (path === '/leaderboard') return <TopPage />;
  if (path === '/solitaire') return <SolitaireHome />;
  if (path === '/solitaire/klondike') return <SolitaireApp variant="klondike" />;
  if (path === '/solitaire/klondike/rules') return <KlondikeRules />;
  if (path === '/solitaire/freecell') return <SolitaireApp variant="freecell" />;
  if (path === '/solitaire/freecell/rules') return <FreeCellRules />;
  if (SCORES_PATH.test(path)) return <ScoreTracker />;
  if (path === '/profile') return <Profile />;
  if (path === '/app-sign-in') return <AppSignIn />;
  if (path === '/admin') return <Admin />;
  if (path === '/admin/emotes') return <EmoteReview />;
  const profileMatch = path.match(/^\/u\/([A-Za-z0-9_-]+)$/);
  if (profileMatch) return <Profile userId={profileMatch[1]} />;
  if (TIENLEN_PATH.test(path)) return <TienLenApp />;
  if (HOKM_PATH.test(path)) return <HokmApp />;
  if (PASUR_PATH.test(path)) return <PasurApp />;
  if (KHABIS_PATH.test(path)) return <KhabisApp />;
  if (TV_PATH.test(path)) return <TvApp />;
  if (REPLAY_PATH.test(path)) return <ReplayPage id={path.match(REPLAY_PATH)[1]} />;
  return <NotFound />;
}

const DARK_PAGES = ['/games', '/3d', '/leaderboard', '/hokm/rules', '/pasur/rules', '/khabis/rules'];

function navTheme(path) {
  if (path === '/' || SCORES_PATH.test(path)) return 'split';
  return DARK_PAGES.includes(path) || path.startsWith('/solitaire') || TIENLEN_PATH.test(path) || HOKM_PATH.test(path) || PASUR_PATH.test(path) || KHABIS_PATH.test(path) || REPLAY_PATH.test(path) || TV_PATH.test(path) ? 'dark' : 'lacquer';
}

export default function App({ pathname = window.location.pathname }) {
  const { prefixed, path } = splitPath(pathname);
  const known = !prefixed || isPublicPath(path);
  return (
    <div className="app-shell">
      <ErrorBoundary fallback={<nav className="nav"><a className="nav-brand" href="/">{SITE_NAME}</a></nav>}>
        <NavBar path={path} theme={navTheme(path)} />
      </ErrorBoundary>
      <main className="app-main">
        <ErrorBoundary>
          <Suspense fallback={null}>
            {known ? <Page path={path} /> : <NotFound />}
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
}
