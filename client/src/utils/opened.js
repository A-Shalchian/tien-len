import { pageOf } from './pages.js';

let last = null;

function cameFrom() {
  if (performance.getEntriesByType('navigation')[0]?.type !== 'navigate') return undefined;
  if (!URL.canParse(document.referrer)) return undefined;
  const { host, hostname } = new URL(document.referrer);
  return host === window.location.host ? undefined : hostname;
}

function tell(from) {
  const { pathname } = window.location;
  if (pathname === last) return;
  last = pathname;
  const page = pageOf(pathname);
  if (!page) return;
  fetch('/api/opened', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    keepalive: true,
    body: JSON.stringify({ page, from }),
  }).catch(() => {});
}

function start() {
  tell(cameFrom());
  for (const name of ['pushState', 'replaceState']) {
    const original = window.history[name].bind(window.history);
    window.history[name] = (...args) => {
      original(...args);
      tell();
    };
  }
  window.addEventListener('popstate', () => tell());
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    last = null;
    tell();
  });
}

export function countOpenedPages() {
  if (navigator.webdriver) return;
  if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true });
  else start();
}
