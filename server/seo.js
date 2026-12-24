import { readFileSync, statSync } from 'fs';
import path from 'path';
import { AUTHOR } from '../client/src/utils/site.js';

const SITE = 'Tiến Lên';
const HOKM = 'Hokm';
const IMAGE = '/og-image.png';
const HOKM_IMAGE = '/og-hokm.png';
const HOKM_IMAGE_ALT = 'Hokm title next to a fanned hand of four aces';
const PERSON_ID = `${AUTHOR.url}#person`;
const ZOOMABLE_VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover';
const GAME_THEME = '#1a1a1a';
const ASSET_CACHE = 'public, max-age=31536000, immutable';

const HOME = {
  en: {
    title: `${SITE} (Tien Len) and ${HOKM} online | Free card games`,
    description: 'Play Tiến Lên (Tien Len, also called Thirteen) and Hokm (حکم, Court Piece) free in your browser. Play with friends or bots, and keep score for games at the table.',
  },
  vi: {
    title: `${SITE} và ${HOKM} online | Chơi bài miễn phí với bạn bè`,
    description: 'Chơi tiến lên miền Nam và Hokm (حکم) online miễn phí ngay trên trình duyệt, với bạn bè hoặc với máy. Kèm công cụ ghi điểm khi ngồi chơi ngoài đời.',
  },
};
const TIENLEN_DESCRIPTION = 'Play Tiến Lên (Tien Len), the Vietnamese card game also called Thirteen. Free in your browser for 2 to 4 players, with bots and a score tracker for the table.';
const HOKM_DESCRIPTION = 'Play Hokm (حکم), the Persian trump card game also called Court Piece or Rang. 1 vs 1 or 2 vs 2, with friends or bots. Free in your browser, no download.';
const HOKM_DESCRIPTION_VI = 'Chơi Hokm (حکم), game bài Ba Tư có chất chủ. Chơi 1 chọi 1 hoặc 2 chọi 2 với bạn bè hoặc với máy. Miễn phí ngay trên trình duyệt, không cần tải về.';
const TIENLEN_DESCRIPTION_VI = 'Chơi tiến lên miền Nam online miễn phí ngay trên trình duyệt, cho 2 đến 4 người, có máy chơi cùng khi thiếu người. Kèm công cụ ghi điểm khi ngồi chơi ngoài đời.';

const PUBLIC_PAGES = {
  '/': {
    data: (origin, lang) => [organization(origin), website(origin), tienLenGame(origin, lang), hokmGame(origin, lang)],
    ...HOME,
  },
  '/play': {
    game: true,
    data: (origin, lang) => [website(origin), tienLenGame(origin, lang)],
    en: {
      name: 'Play online',
      title: `Play Tien Len online free | ${SITE} for 2 to 4 players`,
      description: `Start a ${SITE} room and send the link to friends, or join Quick Match. Free online card game for 2 to 4 players, with bots for empty seats. No download.`,
    },
    vi: {
      name: 'Chơi online',
      title: `Chơi ${SITE} online | Game bài miễn phí cho 2 đến 4 người`,
      description: 'Tạo phòng rồi gửi link cho bạn bè, hoặc vào Ghép trận nhanh. Tiến lên miền Nam online miễn phí cho 2 đến 4 người, có máy vào chỗ trống. Không cần tải về.',
    },
  },
  '/scores': {
    en: {
      name: 'Score tracker',
      title: `${SITE} and Hokm score tracker | Keep score at the table`,
      description: `Keep score when you play ${SITE} or Hokm at the table. Record each game or hand, and share a link so everyone sees the totals.`,
    },
    vi: {
      name: 'Ghi điểm',
      title: `Ghi điểm ${SITE} và Hokm | Tính điểm khi chơi ngoài đời`,
      description: 'Ghi điểm khi chơi tiến lên hoặc Hokm với bạn bè và gia đình. Lưu từng ván, chặt heo, thối heo, rồi gửi link để cả bàn cùng xem tổng điểm.',
    },
  },
  '/rules': {
    en: {
      name: 'Rules',
      title: `Tien Len rules | How to play ${SITE} (Thirteen)`,
      description: `${SITE} rules in plain English: card ranks, every play you can make, chopping 2s with bombs, instant wins and a glossary of terms like heo, chặt and cóng.`,
    },
    vi: {
      name: 'Luật chơi',
      title: `Luật chơi ${SITE} miền Nam | Cách chơi và thuật ngữ`,
      description: 'Luật tiến lên miền Nam đầy đủ: thứ tự lá bài, các bộ được đánh, chặt heo, tới trắng, thối heo, cóng và giải thích các thuật ngữ thường gặp.',
    },
  },
  '/hokm': {
    game: true,
    hokm: true,
    data: (origin, lang) => [website(origin), hokmGame(origin, lang)],
    en: {
      name: HOKM,
      title: 'Play Hokm online (حکم) | Free for 2 or 4 players',
      description: HOKM_DESCRIPTION,
    },
    vi: {
      name: HOKM,
      title: 'Chơi Hokm online (حکم) | Game bài Ba Tư cho 2 hoặc 4 người',
      description: HOKM_DESCRIPTION_VI,
    },
  },
  '/hokm/rules': {
    hokm: true,
    parent: '/hokm',
    en: {
      name: 'Hokm rules',
      title: 'Hokm rules (حکم) | How to play 4 player and 2 player Hokm',
      description: 'Hokm rules for 4 players and 2 players: who is hakem, how the cards are dealt, how tricks and trumps work, and what a kot is. Also called Court Piece or Rang.',
    },
    vi: {
      name: 'Luật Hokm',
      title: 'Luật chơi Hokm (حکم) | Cách chơi Hokm 4 người và 2 người',
      description: 'Luật Hokm cho 4 người và 2 người: ai là hakem, cách chia bài, cách ăn lượt, chất chủ và kot. Còn gọi là Court Piece hoặc Rang.',
    },
  },
  '/tv': {
    game: true,
    hokm: true,
    parent: '/hokm',
    en: {
      name: 'Watch on a TV',
      title: 'Watch Hokm (حکم) on your TV | Type the table code',
      description: 'Put your Hokm game on the big screen. Open this page on the TV, type the table code, and everyone in the room can follow the cards and the score.',
    },
    vi: {
      name: 'Xem trên TV',
      title: 'Xem Hokm (حکم) trên TV | Nhập mã bàn để xem',
      description: 'Đưa ván Hokm lên màn hình lớn. Mở trang này trên TV, nhập mã bàn, và cả phòng cùng theo dõi các lá bài đánh ra và tỉ số.',
    },
  },
  '/privacy': {
    en: {
      name: 'Privacy policy',
      title: `Privacy policy | ${SITE}`,
      description: `What ${SITE} stores about you, what other players can see, and how to download or delete your data.`,
    },
    vi: {
      name: 'Chính sách quyền riêng tư',
      title: `Chính sách quyền riêng tư | ${SITE}`,
      description: `${SITE} lưu những gì về bạn, người khác thấy được gì, và cách tải về hoặc xóa dữ liệu của bạn.`,
    },
  },
  '/terms': {
    en: {
      name: 'Terms of use',
      title: `Terms of use | ${SITE}`,
      description: `The terms for using ${SITE}. Covers accounts, chips with no money value, score sessions and acceptable use.`,
    },
    vi: {
      name: 'Điều khoản sử dụng',
      title: `Điều khoản sử dụng | ${SITE}`,
      description: `Điều khoản khi dùng ${SITE}. Gồm tài khoản, chip không có giá trị tiền, phiên ghi điểm và quy tắc ứng xử.`,
    },
  },
};

const PRIVATE_PAGES = [
  {
    match: /^\/hokm\/([A-Z0-9]{4})$/i,
    title: (code) => `Join Hokm table ${code.toUpperCase()}`,
    description: "You're invited to a game of Hokm, the Persian card game. Open the link to take a seat. Free in your browser.",
    game: true,
    hokm: true,
  },
  {
    match: /^\/room\/([A-Z0-9]{4})$/i,
    title: (code) => `Join room ${code.toUpperCase()} | ${SITE}`,
    description: `You're invited to a game of ${SITE}, the Vietnamese card game. Open the link to take a seat. Free in your browser.`,
    game: true,
  },
  {
    match: /^\/scores\/join\/[a-f0-9]+$/,
    title: `Join a score tracker session | ${SITE}`,
    description: `You're invited to keep score for a card game at the table. Sign in with Google to join.`,
  },
  { match: /^\/scores\/[a-f0-9]+$/, title: `Score tracker session | ${SITE}` },
  {
    match: /^\/tv\/([A-Z0-9]{4})$/i,
    title: (code) => `Watch Hokm table ${code.toUpperCase()}`,
    description: 'Watch this Hokm table live on a big screen. Hands stay hidden until the hand is over.',
    game: true,
    hokm: true,
  },
  {
    match: /^\/hokm\/replay\/[\w-]{16}$/,
    title: 'Hokm match replay',
    description: 'Watch a finished Hokm match card by card, with every hand open. Sign in with Google to watch.',
    game: true,
    hokm: true,
  },
  { match: /^\/profile$/, title: `Your profile | ${SITE}` },
  { match: /^\/u\/[A-Za-z0-9_-]+$/, title: `Player profile | ${SITE}` },
  { match: /^\/admin$/, title: `Admin | ${SITE}` },
  { match: /^\/admin\/emotes$/, title: `Emote review | ${SITE}` },
];

const NOT_FOUND = {
  en: { title: `Page not found | ${SITE}` },
  vi: { title: `Không tìm thấy trang | ${SITE}`, description: TIENLEN_DESCRIPTION_VI },
};

const PRIVATE_PATHS = [
  /^\/profile$/,
  /^\/admin(\/|$)/,
  /^\/u\//,
  /^\/room\//,
  /^\/hokm\/[A-Z0-9]{4}$/i,
  /^\/hokm\/replay\//,
  /^\/tv\/./,
  /^\/scores\/./,
  /^\/api(\/|$)/,
];

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function siteOrigin(req, fixed) {
  const base = (fixed ?? process.env.BETTER_AUTH_URL)?.trim();
  if (base && URL.canParse(base)) return new URL(base).origin;
  return `${req.protocol}://${req.get('host')}`;
}

function queryString(req) {
  const at = req.url.indexOf('?');
  return at === -1 ? '' : req.url.slice(at);
}

function viPath(base) {
  return base === '/' ? '/vi' : `/vi${base}`;
}

function findPage(pathname) {
  const prefixed = pathname.match(/^\/vi(\/.*)?$/);
  const base = prefixed ? prefixed[1] || '/' : pathname;
  const lang = prefixed ? 'vi' : 'en';
  if (Object.hasOwn(PUBLIC_PAGES, base)) {
    const page = PUBLIC_PAGES[base];
    return { ...page, ...page[lang], lang, base };
  }
  if (prefixed) return null;
  for (const page of PRIVATE_PAGES) {
    const m = pathname.match(page.match);
    if (m) {
      const title = typeof page.title === 'function' ? page.title(...m.slice(1)) : page.title;
      return { ...page, title, lang: 'en', noindex: true };
    }
  }
  return null;
}

function notFoundPage(pathname) {
  const lang = /^\/vi(\/|$)/.test(pathname) ? 'vi' : 'en';
  return { ...NOT_FOUND[lang], lang, noindex: true };
}

function person() {
  return {
    '@type': 'Person',
    '@id': PERSON_ID,
    name: AUTHOR.name,
    jobTitle: AUTHOR.jobTitle,
    url: AUTHOR.url,
    sameAs: [AUTHOR.url, AUTHOR.github, AUTHOR.linkedin],
  };
}

function organization(origin) {
  return {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: SITE,
    url: `${origin}/`,
    logo: { '@type': 'ImageObject', url: `${origin}/icon-512.png`, width: 512, height: 512 },
    founder: { '@id': PERSON_ID },
  };
}

function website(origin) {
  return {
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: SITE,
    alternateName: ['Tien Len', 'Thirteen'],
    url: `${origin}/`,
    inLanguage: ['en', 'vi'],
    author: { '@id': PERSON_ID },
    publisher: { '@id': PERSON_ID },
  };
}

function cardGame(origin, details) {
  return {
    '@type': 'VideoGame',
    genre: 'Card game',
    gamePlatform: 'Web browser',
    applicationCategory: 'GameApplication',
    operatingSystem: 'Any',
    playMode: 'MultiPlayer',
    inLanguage: ['en', 'vi'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    isPartOf: { '@id': `${origin}/#website` },
    author: { '@id': PERSON_ID },
    publisher: { '@id': PERSON_ID },
    ...details,
  };
}

function tienLenGame(origin, lang) {
  return cardGame(origin, {
    '@id': `${origin}/#game`,
    name: SITE,
    alternateName: ['Tien Len', 'Thirteen', 'Vietnamese poker', 'Tiến lên miền Nam'],
    url: `${origin}/play`,
    description: lang === 'vi' ? TIENLEN_DESCRIPTION_VI : TIENLEN_DESCRIPTION,
    image: `${origin}${IMAGE}`,
    numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4 },
  });
}

function hokmGame(origin, lang) {
  return cardGame(origin, {
    '@id': `${origin}/hokm#game`,
    name: HOKM,
    alternateName: ['حکم', 'Court Piece', 'Rang', 'Rung'],
    url: `${origin}/hokm`,
    description: lang === 'vi' ? HOKM_DESCRIPTION_VI : HOKM_DESCRIPTION,
    image: `${origin}${HOKM_IMAGE}`,
    numberOfPlayers: [2, 4].map((value) => ({ '@type': 'QuantitativeValue', value })),
  });
}

function structuredData(page, origin) {
  return { '@context': 'https://schema.org', '@graph': [person(), ...page.data(origin, page.lang)] };
}

function breadcrumbs(page, origin) {
  const localUrl = (base) => origin + (page.lang === 'vi' ? viPath(base) : base);
  const trail = [
    [SITE, '/'],
    ...(page.parent ? [[PUBLIC_PAGES[page.parent][page.lang].name, page.parent]] : []),
    [page.name, page.base],
  ];
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, base], i) => ({ '@type': 'ListItem', position: i + 1, name, item: localUrl(base) })),
  };
}

function jsonLd(data) {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

function headTags(page, origin, pathname) {
  const url = `${origin}${pathname}`;
  const image = escapeHtml(origin + (page.hokm ? HOKM_IMAGE : IMAGE));
  const description = page.description || TIENLEN_DESCRIPTION;
  const tags = [
    `<title>${escapeHtml(page.title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    page.noindex
      ? '<meta name="robots" content="noindex" />'
      : `<link rel="canonical" href="${escapeHtml(url)}" />\n  <meta name="robots" content="max-image-preview:large" />`,
  ];
  if (page.base) {
    const en = escapeHtml(origin + page.base);
    const vi = escapeHtml(origin + viPath(page.base));
    tags.push(
      `<link rel="alternate" hreflang="en" href="${en}" />`,
      `<link rel="alternate" hreflang="vi" href="${vi}" />`,
      `<link rel="alternate" hreflang="x-default" href="${en}" />`,
    );
  }
  tags.push(
    `<meta property="og:title" content="${escapeHtml(page.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta name="twitter:image" content="${image}" />`,
  );
  if (page.name) tags.push(jsonLd(breadcrumbs(page, origin)));
  if (page.data) tags.push(jsonLd(structuredData(page, origin)));
  return tags.join('\n  ');
}

function renderPage(template, page, origin, pathname) {
  let html = template
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace(/<title>[\s\S]*?<\/title>/, () => headTags(page, origin, pathname));
  if (page.game) {
    html = html.replace(/<meta name="theme-color" content="[^"]*"/, `<meta name="theme-color" content="${GAME_THEME}"`);
  } else {
    html = html.replace(/<meta name="viewport" content="[^"]*"/, `<meta name="viewport" content="${ZOOMABLE_VIEWPORT}"`);
  }
  if (page.hokm) {
    html = html
      .replace(/<meta property="og:site_name" content="[^"]*"/, `<meta property="og:site_name" content="${HOKM}"`)
      .replace(/<meta property="og:image:alt" content="[^"]*"/, `<meta property="og:image:alt" content="${HOKM_IMAGE_ALT}"`);
  }
  if (page.lang === 'vi') {
    html = html
      .replace(/<html lang="[^"]*"/, '<html lang="vi"')
      .replace('<meta property="og:locale" content="en_US" />', '<meta property="og:locale" content="vi_VN" />')
      .replace('<meta property="og:locale:alternate" content="vi_VN" />', '<meta property="og:locale:alternate" content="en_US" />');
  }
  return html;
}

const AI_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended',
];

function robotsTxt(origin) {
  const ai = AI_CRAWLERS.map((bot) => `User-agent: ${bot}`).join('\n');
  return `${ai}\nAllow: /\nDisallow: /admin\n\nUser-agent: *\nAllow: /\nDisallow: /admin\n\nSitemap: ${origin}/sitemap.xml\n`;
}

function llmsTxt(origin) {
  const link = (name, p, note) => `- [${name}](${origin}${p})${note ? `: ${note}` : ''}`;
  return [
    `# ${SITE}`,
    '',
    `> Free online ${SITE} (Tien Len, also called Thirteen), the Vietnamese card game, for 2 to 4 players in the browser. It also has ${HOKM} (حکم, Court Piece, Rang), 1 vs 1 or 2 vs 2, and a score tracker for games played in person. The site is in English and Vietnamese.`,
    '',
    `Made by [${AUTHOR.name}](${AUTHOR.url}). [GitHub](${AUTHOR.github}), [LinkedIn](${AUTHOR.linkedin}).`,
    '',
    '## Pages',
    '',
    link('Home', '/', 'both games, how to play each one in short, and the Tiến Lên chip leaderboard'),
    link('Rules', '/rules', 'full rules of tiến lên miền Nam, our house scoring rules and a glossary of Vietnamese terms'),
    link('Play online', '/play', 'create or join a room, play Quick Match, or play against bots'),
    link('Play Hokm', '/hokm', 'the Persian trump card game, 1 vs 1 or 2 vs 2, with friends or bots'),
    link('Hokm rules', '/hokm/rules', 'rules for 4 player and 2 player Hokm with a glossary of Persian terms'),
    link('Watch Hokm on a TV', '/tv', 'type a table code to show a live Hokm game on a big screen'),
    link('Score tracker', '/scores', 'keep score for Tiến Lên or Hokm played at the table'),
    link('Privacy policy', '/privacy'),
    link('Terms of use', '/terms'),
    '',
    '## Tiếng Việt',
    '',
    link('Trang chủ', '/vi'),
    link('Luật chơi', '/vi/rules'),
    link('Chơi online', '/vi/play'),
    link('Chơi Hokm', '/vi/hokm'),
    link('Luật Hokm', '/vi/hokm/rules'),
    link('Xem Hokm trên TV', '/vi/tv'),
    link('Ghi điểm', '/vi/scores'),
    '',
  ].join('\n');
}

function sitemapXml(origin) {
  const paths = Object.keys(PUBLIC_PAGES).flatMap((base) => [base, viPath(base)]);
  const urls = paths.map((p) => `  <url>\n    <loc>${escapeHtml(origin + p)}</loc>\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function isFile(root, pathname) {
  try {
    const full = path.join(root, decodeURIComponent(pathname));
    return full.startsWith(root + path.sep) && statSync(full).isFile();
  } catch {
    return false;
  }
}

export function createSeo(clientDist, { origin, pagesDir } = {}) {
  const root = path.resolve(clientDist);
  const indexFile = path.join(root, 'index.html');
  const pages = path.resolve(pagesDir ?? path.join(root, '..', 'dist-ssr', 'pages'));
  const templates = new Map();

  const readTemplate = (file) => {
    try {
      const { mtimeMs } = statSync(file);
      const cached = templates.get(file);
      if (cached?.mtime === mtimeMs) return cached;
      const entry = { mtime: mtimeMs, html: readFileSync(file, 'utf8') };
      templates.set(file, entry);
      return entry;
    } catch {
      templates.delete(file);
      return null;
    }
  };

  const loadTemplate = (page, pathname) => {
    const shell = readTemplate(indexFile);
    if (!shell || !page?.base) return shell?.html ?? null;
    const prerendered = readTemplate(path.join(pages, `${pathname === '/' ? 'index' : pathname.slice(1)}.html`));
    return prerendered && prerendered.mtime >= shell.mtime ? prerendered.html : shell.html;
  };

  return (req, res, next) => {
    const pathname = req.path;
    if (PRIVATE_PATHS.some((re) => re.test(pathname))) res.set('X-Robots-Tag', 'noindex');
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (/^\/(api|socket\.io)(\/|$)/.test(pathname)) return next();

    const clean = `/${pathname.split('/').filter(Boolean).join('/')}`;
    if (clean !== pathname) return res.redirect(301, clean + queryString(req));
    if (pathname === '/index.html') return res.redirect(301, `/${queryString(req)}`);

    const site = siteOrigin(req, origin);
    if (pathname === '/robots.txt') {
      return res.set('Cache-Control', 'public, max-age=3600').type('text/plain').send(robotsTxt(site));
    }
    if (pathname === '/llms.txt') {
      return res.set('Cache-Control', 'public, max-age=3600').type('text/plain').send(llmsTxt(site));
    }
    if (pathname === '/sitemap.xml') {
      return res.set('Cache-Control', 'public, max-age=3600').type('application/xml').send(sitemapXml(site));
    }

    if (pathname.split('/').some((part) => part.startsWith('.'))) {
      return res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found');
    }

    const page = findPage(pathname);
    if (!page && path.extname(pathname)) {
      if (!isFile(root, pathname)) return res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found');
      if (pathname.startsWith('/assets/')) res.set('Cache-Control', ASSET_CACHE);
      if (pathname === '/sw.js') res.set('Cache-Control', 'no-cache');
      return next();
    }

    const html = loadTemplate(page, pathname);
    if (!html) return next();
    if (!page) res.set('X-Robots-Tag', 'noindex');
    res.set('Cache-Control', 'no-cache');
    return res.status(page ? 200 : 404).type('html').send(renderPage(html, page || notFoundPage(pathname), site, pathname));
  };
}
