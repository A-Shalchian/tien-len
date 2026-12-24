import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const out = path.join(root, 'dist-ssr', 'pages');

const PAGES = {
  '/': null,
  '/play': 'src/tienlen/TienLenApp.jsx',
  '/rules': 'src/pages/Rules.jsx',
  '/hokm': 'src/hokm/HokmApp.jsx',
  '/hokm/rules': 'src/pages/HokmRules.jsx',
  '/tv': 'src/hokm/TvApp.jsx',
  '/privacy': 'src/pages/Privacy.jsx',
  '/terms': 'src/pages/Terms.jsx',
};

const { render } = await import(pathToFileURL(path.join(root, 'dist-ssr', 'server', 'entry-server.js')).href);
const template = readFileSync(path.join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(readFileSync(path.join(dist, '.vite', 'manifest.json'), 'utf8'));

function chunkKey(source) {
  if (manifest[source]) return source;
  const name = path.basename(source, '.jsx');
  const key = Object.keys(manifest).find((k) => manifest[k].isDynamicEntry && manifest[k].name === name);
  if (!key) throw new Error(`No built file for ${source}`);
  return key;
}

function withImports(key, seen = new Set()) {
  if (seen.has(key) || manifest[key].isEntry) return [];
  seen.add(key);
  return [...(manifest[key].imports || []).flatMap((next) => withImports(next, seen)), key];
}

function chunkLinks(source) {
  if (!source) return '';
  const chunks = withImports(chunkKey(source)).map((key) => manifest[key]);
  const css = [...new Set(chunks.flatMap((chunk) => chunk.css || []))];
  return [
    ...chunks.map((chunk) => `<link rel="modulepreload" crossorigin href="/${chunk.file}">`),
    ...css.map((file) => `<link rel="stylesheet" crossorigin href="/${file}">`),
  ].join('\n  ');
}

for (const [base, source] of Object.entries(PAGES)) {
  for (const pathname of [base, base === '/' ? '/vi' : `/vi${base}`]) {
    const body = await render(pathname);
    const links = chunkLinks(source);
    const html = template
      .replace('</head>', links ? `  ${links}\n</head>` : '</head>')
      .replace('<div id="root"></div>', () => `<div id="root" data-prerendered="${pathname}">${body}</div>`);
    const file = path.join(out, `${pathname === '/' ? 'index' : pathname.slice(1)}.html`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, html);
    console.log(`prerendered ${pathname}`);
  }
}
