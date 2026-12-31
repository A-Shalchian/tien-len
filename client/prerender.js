import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { LANGS, localePath, splitPath } from './src/i18n/routes.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const out = path.join(root, 'dist-ssr', 'pages');

const PAGES = {
  '/': null,
  '/tien-len': 'src/tienlen/TienLenApp.jsx',
  '/tien-len/rules': 'src/pages/Rules.jsx',
  '/hokm': 'src/hokm/HokmApp.jsx',
  '/hokm/rules': 'src/pages/HokmRules.jsx',
  '/pasur': 'src/pasur/PasurApp.jsx',
  '/pasur/rules': 'src/pages/PasurRules.jsx',
  '/khabis': 'src/khabis/KhabisApp.jsx',
  '/khabis/rules': 'src/pages/KhabisRules.jsx',
  '/solitaire': 'src/solitaire/SolitaireHome.jsx',
  '/solitaire/klondike': 'src/solitaire/SolitaireApp.jsx',
  '/solitaire/klondike/rules': 'src/pages/KlondikeRules.jsx',
  '/solitaire/freecell': 'src/solitaire/SolitaireApp.jsx',
  '/solitaire/freecell/rules': 'src/pages/FreeCellRules.jsx',
  '/games': 'src/pages/GamesPage.jsx',
  '/3d': 'src/pages/Game3d.jsx',
  '/leaderboard': 'src/board/TopPage.jsx',
  '/tv': 'src/hokm/TvApp.jsx',
  '/privacy': 'src/pages/Privacy.jsx',
  '/terms': 'src/pages/Terms.jsx',
};

const { render } = await import(pathToFileURL(path.join(root, 'dist-ssr', 'server', 'entry-server.js')).href);
const template = readFileSync(path.join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(readFileSync(path.join(dist, '.vite', 'manifest.json'), 'utf8'));

function chunkKey(source) {
  if (manifest[source]) return source;
  const name = path.basename(source).replace(/\.jsx?$/, '');
  const key = Object.keys(manifest).find((k) => manifest[k].isDynamicEntry && manifest[k].name === name);
  if (!key) throw new Error(`No built file for ${source}`);
  return key;
}

const FONTS = {
  fa: { 'bricolage-grotesque': 'lalezar-persian', 'be-vietnam-pro-400': 'vazirmatn-persian' },
};

function withFonts(html, lang) {
  const file = (name) => `/${manifest[`src/assets/fonts/${name}.woff2`].file}`;
  return Object.entries(FONTS[lang] || {}).reduce((page, [from, to]) => page.replace(file(from), file(to)), html);
}

function withImports(key, seen = new Set()) {
  if (seen.has(key) || manifest[key].isEntry) return [];
  seen.add(key);
  return [...(manifest[key].imports || []).flatMap((next) => withImports(next, seen)), key];
}

function chunkLinks(sources) {
  const chunks = [...new Set(sources.flatMap((source) => withImports(chunkKey(source))))].map((key) => manifest[key]);
  const css = [...new Set(chunks.flatMap((chunk) => chunk.css || []))];
  return [
    ...chunks.map((chunk) => `<link rel="modulepreload" crossorigin href="/${chunk.file}">`),
    ...css.map((file) => `<link rel="stylesheet" crossorigin href="/${file}">`),
  ].join('\n  ');
}

for (const [base, source] of Object.entries(PAGES)) {
  for (const pathname of Object.keys(LANGS).map((lang) => localePath(base, lang))) {
    const { lang } = splitPath(pathname);
    const body = await render(pathname);
    const links = chunkLinks([source, lang !== 'en' && `src/i18n/${lang}.js`].filter(Boolean));
    const html = withFonts(template, lang)
      .replace('</head>', links ? `  ${links}\n</head>` : '</head>')
      .replace('<div id="root"></div>', () => `<div id="root" data-prerendered="${pathname}">${body}</div>`);
    const file = path.join(out, `${pathname === '/' ? 'index' : pathname.slice(1)}.html`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, html);
    console.log(`prerendered ${pathname}`);
  }
}
