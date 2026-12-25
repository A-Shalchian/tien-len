import { StrictMode } from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import App from './App.jsx';
import { LanguageProvider } from './i18n/index.jsx';
import { loadBook } from './i18n/books.js';
import { splitPath } from './i18n/routes.js';

export async function render(pathname) {
  await loadBook(splitPath(pathname).lang);
  const { prelude } = await prerenderToNodeStream(
    <StrictMode>
      <LanguageProvider pathname={pathname}>
        <App pathname={pathname} />
      </LanguageProvider>
    </StrictMode>,
    { progressiveChunkSize: Number.POSITIVE_INFINITY },
  );
  let html = '';
  for await (const chunk of prelude) html += chunk;
  return html;
}
