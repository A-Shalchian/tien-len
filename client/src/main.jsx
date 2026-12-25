import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.jsx';
import { LanguageProvider, markPage, pickLang } from './i18n/index.jsx';
import { loadBook } from './i18n/books.js';
import { countOpenedPages } from './utils/opened.js';
import './fonts.css';
import './styles.css';
import './rtl.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

countOpenedPages();

const container = document.getElementById('root');
const app = (
  <StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </StrictMode>
);

const lang = pickLang(window.location.pathname);
markPage(lang);

loadBook(lang).catch(() => {}).then(() => {
  if (container.dataset.prerendered === window.location.pathname) hydrateRoot(container, app);
  else createRoot(container).render(app);
});
