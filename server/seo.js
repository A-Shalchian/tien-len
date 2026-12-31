import { readFileSync, statSync } from 'fs';
import path from 'path';
import { AUTHOR } from '../client/src/utils/site.js';
import { DOWNLOAD } from '../client/src/utils/game3d.js';
import { LANGS, localePath, splitPath } from '../client/src/i18n/routes.js';

const SITE = 'Tiến Lên';
const HOKM = 'Hokm';
const IMAGE = '/og-image.png';
const PASUR = 'Pasur';
const KHABIS = '7 Khabis';
const SOLITAIRE = 'Solitaire';
const KLONDIKE = 'Klondike';
const FREECELL = 'FreeCell';
const MOVED = { '/solitaire/rules': '/solitaire/freecell/rules', '/play': '/tien-len', '/rules': '/tien-len/rules' };
const OLD_ROOM = /^\/room\/([A-Z0-9]{4})$/i;
const BRANDS = {
  hokm: { name: HOKM, image: '/og-hokm.png', alt: 'Hokm title next to a fanned hand of four aces' },
  pasur: { name: PASUR, image: '/og-pasur.png', alt: 'Pasur title next to a 5, a 4 and a 2 that add up to 11' },
  khabis: { name: KHABIS, image: '/og-khabis.png', alt: '7 Khabis title next to the four sevens' },
  solitaire: { name: 'Daily solitaire', image: '/og-solitaire.png', alt: 'Daily solitaire title next to a column of cards from king to ten' },
  klondike: { name: 'Daily Klondike', image: '/og-klondike.png', alt: 'Klondike title next to columns with face-down cards' },
  game3d: { name: 'CardsArash', image: '/og-3d.png', alt: 'A first person view of a slap at a card table by a pond at night' },
  freecell: { name: 'Daily FreeCell', image: '/og-freecell.png', alt: 'FreeCell title next to a column of cards from king to ten' },
};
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
  fa: {
    title: 'حکم و تین لن آنلاین | بازی ورق رایگان با دوستان',
    description: 'حکم آنلاین و تین لن (بازی ورق ویتنامی) را رایگان در مرورگر بازی کن، با دوستان یا با ربات. برای بازی‌های حضوری هم دفتر امتیاز دارد.',
  },
};
const TIENLEN_DESCRIPTION = {
  en: 'Play Tiến Lên (Tien Len), the Vietnamese card game also called Thirteen. Free in your browser for 2 to 4 players, with bots and a score tracker for the table.',
  vi: 'Chơi tiến lên miền Nam online miễn phí ngay trên trình duyệt, cho 2 đến 4 người, có máy chơi cùng khi thiếu người. Kèm công cụ ghi điểm khi ngồi chơi ngoài đời.',
  fa: 'تین لن (Tiến Lên) بازی ورق ویتنامی است که به آن Thirteen هم می‌گویند. رایگان در مرورگر برای ۲ تا ۴ نفر، با ربات و دفتر امتیاز برای بازی حضوری.',
};
const HOKM_DESCRIPTION = {
  en: 'Play Hokm (حکم), the Persian trump card game also called Court Piece or Rang. 1 vs 1 or 2 vs 2, with friends or bots. Free in your browser, no download.',
  vi: 'Chơi Hokm (حکم), game bài Ba Tư có chất chủ. Chơi 1 chọi 1 hoặc 2 chọi 2 với bạn bè hoặc với máy. Miễn phí ngay trên trình duyệt, không cần tải về.',
  fa: 'حکم آنلاین رایگان، دونفره یا چهارنفره. لینک میز را برای دوستانت بفرست یا با ربات بازی کن. در مرورگر گوشی و کامپیوتر، بدون دانلود و بدون ثبت‌نام.',
};
const GAME3D_DESCRIPTION = {
  en: 'Download CardsArash free for Windows: Hokm, Tiến Lên, Pasur and 7 Khabis at a 3D table in first person. Play bots or friends, and slap whoever deserves it.',
  vi: 'Tải CardsArash miễn phí cho Windows: Hokm, Tiến Lên, Pasur và 7 Khabis trên bàn 3D, góc nhìn thứ nhất. Chơi với máy hoặc bạn bè, và tát ai đáng bị tát.',
  fa: 'CardsArash را رایگان برای ویندوز دانلود کن: حکم، پاسور، هفت خبیث و تین لن دور یک میز سه‌بعدی، از چشم خودت. با ربات یا دوستان بازی کن و هر کس حقش بود بزن.',
};
const PASUR_DESCRIPTION = {
  en: 'Play Pasur (پاسور), the Persian card game of making 11, also called Chahar Barg or Haft Khaj. For 2, 3 or 4 players, with friends or bots. Free in your browser.',
  vi: 'Chơi Pasur (پاسور), game bài Ba Tư ghép tổng 11, còn gọi là Chahar Barg. Cho 2, 3 hoặc 4 người, chơi với bạn bè hoặc với máy. Miễn phí ngay trên trình duyệt.',
  fa: 'پاسور آنلاین رایگان (چهار برگ یا هفت خاج)، ۲ نفره، ۳ نفره و ۴ نفره. لینک میز را برای دوستانت بفرست یا با ربات بازی کن. در مرورگر گوشی و کامپیوتر، بدون دانلود.',
};
const KHABIS_DESCRIPTION = {
  en: 'Play 7 Khabis (Haft Khabis, هفت خبیث), the Persian card game for groups. 2 to 8 players, with friends or bots. Free in your browser, no download.',
  vi: 'Chơi 7 Khabis (Haft Khabis, هفت خبیث), game bài Ba Tư cho cả nhóm. 2 đến 8 người, chơi với bạn bè hoặc với máy. Miễn phí ngay trên trình duyệt, không cần tải về.',
  fa: 'هفت خبیث آنلاین رایگان برای ۲ تا ۸ نفر. لینک میز را برای دوستانت بفرست یا با ربات بازی کن. در مرورگر گوشی و کامپیوتر، بدون دانلود و بدون ثبت‌نام.',
};
const SOLITAIRE_DESCRIPTION = {
  en: 'Play free daily solitaire in your browser: Klondike with hidden cards, or FreeCell with every card open. The same deals for everyone, and a leaderboard for each.',
  vi: 'Chơi solitaire miễn phí mỗi ngày ngay trên trình duyệt: Klondike có bài úp hoặc FreeCell mở hết bài. Ai cũng nhận cùng ván, mỗi trò có bảng xếp hạng riêng.',
  fa: 'هر روز سولیتر رایگان در مرورگر: کلوندایک با کارت‌های پنهان یا فری سل با همهٔ کارت‌های رو. دست همه یکی است و هر بازی جدول امتیاز خودش را دارد.',
};
const KLONDIKE_DESCRIPTION = {
  en: 'Play Klondike, the classic solitaire, free in your browser. One daily deal that can always be won, the same for everyone, with a leaderboard. Turn 1 or turn 3.',
  vi: 'Chơi Klondike, trò solitaire kinh điển, miễn phí ngay trên trình duyệt. Mỗi ngày một ván chắc chắn thắng được, ai cũng như ai, có bảng xếp hạng. Lật 1 hoặc 3 lá.',
  fa: 'کلوندایک، همان سولیتر معروف، رایگان در مرورگر. هر روز یک دست که همیشه می‌شود آن را برد، برای همه یکسان، با جدول امتیاز. با رو کردن ۱ یا ۳ کارت.',
};
const FREECELL_DESCRIPTION = {
  en: 'Play a free daily FreeCell solitaire in your browser. Everyone gets the same deal, it can always be won, and the fastest players are on the leaderboard. No download.',
  vi: 'Chơi FreeCell solitaire mỗi ngày miễn phí ngay trên trình duyệt. Ai cũng nhận cùng một ván, ván nào cũng thắng được, và có bảng xếp hạng người nhanh nhất.',
  fa: 'هر روز یک دست فری سل (سولیتر) رایگان در مرورگر. دست همه یکی است، همیشه می‌شود آن را برد و سریع‌ترین‌ها در جدول امتیاز هستند. بدون دانلود.',
};

const PUBLIC_PAGES = {
  '/': {
    data: (origin, lang) => [organization(origin), website(origin), tienLenGame(origin, lang), hokmGame(origin, lang), pasurGame(origin, lang), khabisGame(origin, lang), klondikeGame(origin, lang), freecellGame(origin, lang)],
    ...HOME,
  },
  '/tien-len': {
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
    fa: {
      name: 'بازی آنلاین',
      title: 'تین لن آنلاین رایگان | بازی ورق ویتنامی برای ۲ تا ۴ نفر',
      description: 'یک اتاق تین لن باز کن و لینکش را برای دوستانت بفرست، یا برو سراغ بازی سریع. بازی ورق آنلاین رایگان برای ۲ تا ۴ نفر، با ربات برای جاهای خالی. بدون دانلود.',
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
    fa: {
      name: 'دفتر امتیاز',
      title: 'دفتر امتیاز حکم و تین لن | امتیاز بازی حضوری را نگه دار',
      description: 'وقتی با دوستانت حکم یا تین لن حضوری بازی می‌کنی، امتیازها را اینجا نگه دار. هر دور را ثبت کن و لینکش را بفرست تا همه جمع امتیازها را ببینند.',
    },
  },
  '/tien-len/rules': {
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
    fa: {
      name: 'قوانین تین لن',
      title: 'قوانین تین لن (Tiến Lên) | آموزش بازی ورق ویتنامی',
      description: 'قوانین تین لن به زبان ساده: ترتیب کارت‌ها، ترکیب‌هایی که می‌شود بازی کرد، زدن دو با بمب، برد فوری و معنی واژه‌های ویتنامی مثل heo، chặt و cóng.',
    },
  },
  '/hokm': {
    game: true,
    brand: 'hokm',
    data: (origin, lang) => [website(origin), hokmGame(origin, lang)],
    en: {
      name: HOKM,
      title: 'Play Hokm online (حکم) | Free for 2 or 4 players',
      description: HOKM_DESCRIPTION.en,
    },
    vi: {
      name: HOKM,
      title: 'Chơi Hokm online (حکم) | Game bài Ba Tư cho 2 hoặc 4 người',
      description: HOKM_DESCRIPTION.vi,
    },
    fa: {
      name: 'حکم',
      title: 'بازی حکم آنلاین | رایگان، دونفره و چهارنفره',
      description: HOKM_DESCRIPTION.fa,
    },
  },
  '/hokm/rules': {
    brand: 'hokm',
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
    fa: {
      name: 'قوانین حکم',
      title: 'قوانین حکم | آموزش حکم چهارنفره و دونفره',
      description: 'آموزش بازی حکم برای ۴ نفر و ۲ نفر: حاکم چطور مشخص می‌شود، کارت‌ها چطور پخش می‌شود، دست و خال حکم یعنی چه و کوت چند امتیاز دارد.',
    },
  },
  '/pasur': {
    game: true,
    brand: 'pasur',
    data: (origin, lang) => [website(origin), pasurGame(origin, lang)],
    en: {
      name: PASUR,
      title: 'Play Pasur online (پاسور) | Free for 2 to 4 players',
      description: PASUR_DESCRIPTION.en,
    },
    vi: {
      name: PASUR,
      title: 'Chơi Pasur online (پاسور) | Game bài Ba Tư cho 2 đến 4 người',
      description: PASUR_DESCRIPTION.vi,
    },
    fa: {
      name: 'پاسور',
      title: 'پاسور آنلاین | بازی پاسور ۲، ۳ و ۴ نفره رایگان',
      description: PASUR_DESCRIPTION.fa,
    },
  },
  '/pasur/rules': {
    brand: 'pasur',
    parent: '/pasur',
    en: {
      name: 'Pasur rules',
      title: 'Pasur rules (پاسور) | How to play Chahar Barg, 2 to 4 players',
      description: 'Pasur rules for 2, 3 and 4 players: how to take cards that add up to 11, what kings, queens and jacks do, what a sur is, and how points are counted.',
    },
    vi: {
      name: 'Luật Pasur',
      title: 'Luật chơi Pasur (پاسور) | Cách chơi cho 2 đến 4 người',
      description: 'Luật Pasur cho 2, 3 và 4 người: cách ăn các lá có tổng bằng 11, K, Q và J ăn gì, sur là gì và cách tính điểm.',
    },
    fa: {
      name: 'قوانین پاسور',
      title: 'قوانین پاسور | آموزش پاسور ۲، ۳ و ۴ نفره',
      description: 'آموزش بازی پاسور برای ۲، ۳ و ۴ نفر: چطور کارت‌هایی را که جمعشان ۱۱ می‌شود برداری، شاه و بی‌بی و سرباز چه برمی‌دارند، سور چیست و امتیاز چطور حساب می‌شود.',
    },
  },
  '/khabis': {
    game: true,
    brand: 'khabis',
    data: (origin, lang) => [website(origin), khabisGame(origin, lang)],
    en: {
      name: KHABIS,
      title: 'Play 7 Khabis online (هفت خبیث) | Free for 2 to 8 players',
      description: KHABIS_DESCRIPTION.en,
    },
    vi: {
      name: KHABIS,
      title: 'Chơi 7 Khabis online (هفت خبیث) | Game bài cho 2 đến 8 người',
      description: KHABIS_DESCRIPTION.vi,
    },
    fa: {
      name: 'هفت خبیث',
      title: 'بازی هفت خبیث آنلاین | رایگان، ۲ تا ۸ نفره',
      description: KHABIS_DESCRIPTION.fa,
    },
  },
  '/khabis/rules': {
    brand: 'khabis',
    parent: '/khabis',
    en: {
      name: '7 Khabis rules',
      title: '7 Khabis rules (هفت خبیث) | What every card does',
      description: '7 Khabis (Haft Khabis) rules: what the 7, 2, 8, 10, ace and jack do, when to say "tak barg" (last card), how points are counted, and the house rules you can change.',
    },
    vi: {
      name: 'Luật 7 Khabis',
      title: 'Luật chơi 7 Khabis (هفت خبیث) | Từng lá bài làm gì',
      description: 'Luật 7 Khabis (Haft Khabis): lá 7, 2, 8, 10, A và J làm gì, khi nào phải báo "lá cuối", cách tính điểm và những luật bàn có thể đổi.',
    },
    fa: {
      name: 'قوانین هفت خبیث',
      title: 'قوانین هفت خبیث | آموزش بازی و کار هر کارت',
      description: 'آموزش بازی هفت خبیث: کارت ۷، ۲، ۸، ۱۰، آس و سرباز چه کار می‌کنند، کی باید تک برگ بگویی، امتیازها چطور حساب می‌شود و کدام قانون‌ها را می‌شود عوض کرد.',
    },
  },
  '/solitaire': {
    game: true,
    brand: 'solitaire',
    data: (origin, lang) => [website(origin), klondikeGame(origin, lang), freecellGame(origin, lang)],
    en: {
      name: SOLITAIRE,
      title: 'Daily solitaire | Free Klondike and FreeCell',
      description: SOLITAIRE_DESCRIPTION.en,
    },
    vi: {
      name: SOLITAIRE,
      title: 'Solitaire mỗi ngày | Klondike và FreeCell miễn phí',
      description: SOLITAIRE_DESCRIPTION.vi,
    },
    fa: {
      name: 'سولیتر',
      title: 'سولیتر روزانه | کلوندایک و فری سل رایگان',
      description: SOLITAIRE_DESCRIPTION.fa,
    },
  },
  '/solitaire/klondike': {
    game: true,
    brand: 'klondike',
    parent: '/solitaire',
    data: (origin, lang) => [website(origin), klondikeGame(origin, lang)],
    en: {
      name: KLONDIKE,
      title: 'Klondike solitaire | Free daily deal with a leaderboard',
      description: KLONDIKE_DESCRIPTION.en,
    },
    vi: {
      name: KLONDIKE,
      title: 'Klondike solitaire | Ván mỗi ngày miễn phí có bảng xếp hạng',
      description: KLONDIKE_DESCRIPTION.vi,
    },
    fa: {
      name: 'کلوندایک',
      title: 'کلوندایک | سولیتر معروف، رایگان با جدول امتیاز',
      description: KLONDIKE_DESCRIPTION.fa,
    },
  },
  '/solitaire/klondike/rules': {
    brand: 'klondike',
    parent: '/solitaire/klondike',
    en: {
      name: 'Klondike rules',
      title: 'Klondike rules | How to play classic solitaire',
      description: 'Klondike solitaire rules: how the cards are dealt, which cards you can move, how the deck works with 1 or 3 cards, and how the daily deal, the clock and the streak work.',
    },
    vi: {
      name: 'Luật Klondike',
      title: 'Luật Klondike | Cách chơi solitaire kinh điển',
      description: 'Luật Klondike solitaire: cách chia bài, được chuyển những lá nào, lật bộ bài 1 hoặc 3 lá ra sao, và ván mỗi ngày, đồng hồ, chuỗi ngày thắng hoạt động thế nào.',
    },
    fa: {
      name: 'قوانین کلوندایک',
      title: 'قوانین کلوندایک | آموزش سولیتر معروف',
      description: 'آموزش کلوندایک: کارت‌ها چطور چیده می‌شوند، کدام را می‌شود جابه‌جا کرد، دستهٔ کارت با ۱ یا ۳ کارت چطور کار می‌کند و دست روزانه، ساعت و روزهای پشت سر هم چطور هستند.',
    },
  },
  '/solitaire/freecell': {
    game: true,
    brand: 'freecell',
    parent: '/solitaire',
    data: (origin, lang) => [website(origin), freecellGame(origin, lang)],
    en: {
      name: FREECELL,
      title: 'Daily FreeCell | Free solitaire with a leaderboard',
      description: FREECELL_DESCRIPTION.en,
    },
    vi: {
      name: FREECELL,
      title: 'FreeCell mỗi ngày | Solitaire miễn phí có bảng xếp hạng',
      description: FREECELL_DESCRIPTION.vi,
    },
    fa: {
      name: 'فری سل',
      title: 'فری سل روزانه | سولیتر رایگان با جدول امتیاز',
      description: FREECELL_DESCRIPTION.fa,
    },
  },
  '/solitaire/freecell/rules': {
    brand: 'freecell',
    parent: '/solitaire/freecell',
    en: {
      name: 'FreeCell rules',
      title: 'FreeCell rules | How to play the daily solitaire',
      description: 'FreeCell solitaire rules: what the free cells do, which cards you can move, how many cards move at once, and how the daily deal, the clock and the streak work.',
    },
    vi: {
      name: 'Luật FreeCell',
      title: 'Luật FreeCell | Cách chơi Solitaire mỗi ngày',
      description: 'Luật FreeCell solitaire: ô trống để làm gì, được chuyển những lá nào, chuyển được mấy lá một lúc, và ván mỗi ngày, đồng hồ, chuỗi ngày thắng hoạt động ra sao.',
    },
    fa: {
      name: 'قوانین فری سل',
      title: 'قوانین فری سل | آموزش سولیتر روزانه',
      description: 'آموزش فری سل: خانه‌های خالی به چه درد می‌خورند، کدام کارت‌ها را می‌شود جابه‌جا کرد، چند کارت با هم حرکت می‌کنند و دست روزانه، ساعت و روزهای پشت سر هم چطور کار می‌کنند.',
    },
  },
  '/games': {
    en: {
      name: 'All games',
      title: 'Free online card games | Hokm, Tiến Lên, Pasur, 7 Khabis, Solitaire',
      description: 'Every card game on this site in one place: Hokm, Tiến Lên, Pasur, 7 Khabis and daily Solitaire. Free in your browser, with friends or bots. No download.',
    },
    vi: {
      name: 'Tất cả game',
      title: 'Game bài online miễn phí | Tiến Lên, Hokm, Pasur, 7 Khabis',
      description: 'Tất cả game bài trên trang này: Tiến Lên, Hokm, Pasur, 7 Khabis và Solitaire mỗi ngày. Chơi miễn phí trên trình duyệt với bạn bè hoặc với máy. Không cần tải về.',
    },
    fa: {
      name: 'همهٔ بازی‌ها',
      title: 'بازی ورق آنلاین رایگان | حکم، پاسور، هفت خبیث، تین لن',
      description: 'همهٔ بازی‌های ورق این سایت یک‌جا: حکم، پاسور، هفت خبیث، تین لن و سولیتر روزانه. رایگان در مرورگر، با دوستان یا ربات. بدون دانلود.',
    },
  },
  '/3d': {
    brand: 'game3d',
    data: (origin, lang) => [website(origin), windowsGame(origin, lang)],
    en: {
      name: '3D game',
      title: 'CardsArash | Free 3D Hokm and Tiến Lên for Windows',
      description: GAME3D_DESCRIPTION.en,
    },
    vi: {
      name: 'Game 3D',
      title: 'CardsArash | Hokm và Tiến Lên 3D miễn phí cho Windows',
      description: GAME3D_DESCRIPTION.vi,
    },
    fa: {
      name: 'بازی سه‌بعدی',
      title: 'CardsArash | حکم و پاسور سه‌بعدی رایگان برای ویندوز',
      description: GAME3D_DESCRIPTION.fa,
    },
  },
  '/leaderboard': {
    en: {
      name: 'Leaderboard',
      title: 'Leaderboard | Top Hokm, Tiến Lên, Pasur and 7 Khabis players',
      description: 'See who wins the most at Hokm, Tiến Lên, Pasur and 7 Khabis, this week and of all time. Sign in and play a friend to keep score between you.',
    },
    vi: {
      name: 'Bảng xếp hạng',
      title: 'Bảng xếp hạng | Hokm, Tiến Lên, Pasur và 7 Khabis',
      description: 'Xem ai thắng nhiều nhất ở Hokm, Tiến Lên, Pasur và 7 Khabis, trong tuần này và từ trước đến nay. Đăng nhập rồi chơi với bạn để giữ tỉ số giữa hai người.',
    },
    fa: {
      name: 'جدول برترین‌ها',
      title: 'جدول برترین‌ها | حکم، پاسور، هفت خبیث و تین لن',
      description: 'ببین چه کسی در حکم، پاسور، هفت خبیث و تین لن بیشتر از همه برده، این هفته و از اول تا حالا. وارد شو و با دوستت بازی کن تا حساب بردهایتان بماند.',
    },
  },
  '/tv': {
    game: true,
    en: {
      name: 'Watch on a TV',
      title: 'Watch Tiến Lên, Hokm, Pasur or 7 Khabis on your TV',
      description: 'Put your card game on the big screen. Open this page on the TV, type the table code, and everyone in the room can follow the cards and the score.',
    },
    vi: {
      name: 'Xem trên TV',
      title: 'Xem Tiến Lên, Hokm, Pasur hoặc 7 Khabis trên TV',
      description: 'Đưa ván bài của bạn lên màn hình lớn. Mở trang này trên TV, nhập mã bàn, và cả phòng cùng theo dõi các lá bài đánh ra và tỉ số.',
    },
    fa: {
      name: 'تماشا در تلویزیون',
      title: 'تماشای حکم، پاسور، هفت خبیث یا تین لن در تلویزیون',
      description: 'بازی ورقتان را روی صفحهٔ بزرگ ببین. این صفحه را در تلویزیون باز کن، کد میز را بزن و همهٔ جمع می‌توانند کارت‌ها و امتیاز را دنبال کنند.',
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
    fa: {
      name: 'سیاست حریم خصوصی',
      title: `سیاست حریم خصوصی | ${SITE}`,
      description: 'این سایت چه چیزی دربارهٔ شما نگه می‌دارد، بازیکن‌های دیگر چه می‌بینند و چطور داده‌هایتان را بگیرید یا پاک کنید.',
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
    fa: {
      name: 'شرایط استفاده',
      title: `شرایط استفاده | ${SITE}`,
      description: 'شرایط استفاده از این سایت: حساب کاربری، ژتون‌هایی که ارزش پولی ندارند، دورهمی‌های امتیاز و رفتار درست.',
    },
  },
};

const PRIVATE_PAGES = [
  {
    match: /^\/khabis\/([A-Z0-9]{4})$/i,
    title: (code) => `Join 7 Khabis table ${code.toUpperCase()}`,
    description: "You're invited to a game of 7 Khabis, the Persian card game for groups. Open the link to take a seat. Free in your browser.",
    game: true,
    brand: 'khabis',
  },
  {
    match: /^\/pasur\/([A-Z0-9]{4})$/i,
    title: (code) => `Join Pasur table ${code.toUpperCase()}`,
    description: "You're invited to a game of Pasur, the Persian card game of making 11. Open the link to take a seat. Free in your browser.",
    game: true,
    brand: 'pasur',
  },
  {
    match: /^\/hokm\/([A-Z0-9]{4})$/i,
    title: (code) => `Join Hokm table ${code.toUpperCase()}`,
    description: "You're invited to a game of Hokm, the Persian card game. Open the link to take a seat. Free in your browser.",
    game: true,
    brand: 'hokm',
  },
  {
    match: /^\/tien-len\/([A-Z0-9]{4})$/i,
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
    title: (code) => `Watch table ${code.toUpperCase()}`,
    description: 'Watch this table live on a big screen. Hands stay hidden until the hand is over.',
    game: true,
  },
  {
    match: /^\/hokm\/replay\/[\w-]{16}$/,
    title: 'Hokm match replay',
    description: 'Watch a finished Hokm match card by card, with every hand open. Sign in with Google to watch.',
    game: true,
    brand: 'hokm',
  },
  { match: /^\/app-sign-in$/, title: 'Sign in to CardsArash' },
  { match: /^\/profile$/, title: `Your profile | ${SITE}` },
  { match: /^\/u\/[A-Za-z0-9_-]+$/, title: `Player profile | ${SITE}` },
  { match: /^\/admin$/, title: `Admin | ${SITE}` },
  { match: /^\/admin\/emotes$/, title: `Emote review | ${SITE}` },
];

const NOT_FOUND = {
  en: { title: `Page not found | ${SITE}` },
  vi: { title: `Không tìm thấy trang | ${SITE}`, description: TIENLEN_DESCRIPTION.vi },
  fa: { title: `صفحه پیدا نشد | ${SITE}`, description: TIENLEN_DESCRIPTION.fa },
};

const PRIVATE_PATHS = [
  /^\/app-sign-in$/,
  /^\/profile$/,
  /^\/admin(\/|$)/,
  /^\/u\//,
  /^\/tien-len\/[A-Z0-9]{4}$/i,
  /^\/hokm\/[A-Z0-9]{4}$/i,
  /^\/hokm\/replay\//,
  /^\/pasur\/[A-Z0-9]{4}$/i,
  /^\/khabis\/[A-Z0-9]{4}$/i,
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

function findPage(pathname) {
  const { prefixed, lang, path: base } = splitPath(pathname);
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
  const { lang } = splitPath(pathname);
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
    inLanguage: Object.keys(LANGS),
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
    inLanguage: Object.keys(LANGS),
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
    url: `${origin}/tien-len`,
    description: TIENLEN_DESCRIPTION[lang],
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
    description: HOKM_DESCRIPTION[lang],
    image: `${origin}${BRANDS.hokm.image}`,
    numberOfPlayers: [2, 4].map((value) => ({ '@type': 'QuantitativeValue', value })),
  });
}

function khabisGame(origin, lang) {
  return cardGame(origin, {
    '@id': `${origin}/khabis#game`,
    name: KHABIS,
    alternateName: ['هفت خبیث', 'Haft Khabis', 'Haft Khabees'],
    url: `${origin}/khabis`,
    description: KHABIS_DESCRIPTION[lang],
    image: `${origin}${BRANDS.khabis.image}`,
    numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 8 },
  });
}

function pasurGame(origin, lang) {
  return cardGame(origin, {
    '@id': `${origin}/pasur#game`,
    name: PASUR,
    alternateName: ['پاسور', 'Pasoor', 'Chahar Barg', 'Haft Khaj', 'چهار برگ', 'هفت خاج'],
    url: `${origin}/pasur`,
    description: PASUR_DESCRIPTION[lang],
    image: `${origin}${BRANDS.pasur.image}`,
    numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4 },
  });
}

function windowsGame(origin, lang) {
  return cardGame(origin, {
    '@id': `${origin}/3d#game`,
    name: BRANDS.game3d.name,
    url: `${origin}/3d`,
    description: GAME3D_DESCRIPTION[lang],
    image: `${origin}${BRANDS.game3d.image}`,
    gamePlatform: 'Windows',
    operatingSystem: 'Windows',
    downloadUrl: DOWNLOAD.url,
    inLanguage: 'en',
    numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 8 },
  });
}

function solitaireGame(origin, { path: base, brand, names, description }) {
  return cardGame(origin, {
    '@id': `${origin}${base}#game`,
    name: BRANDS[brand].name,
    alternateName: names,
    url: `${origin}${base}`,
    description,
    image: `${origin}${BRANDS[brand].image}`,
    playMode: 'SinglePlayer',
    numberOfPlayers: { '@type': 'QuantitativeValue', value: 1 },
  });
}

const klondikeGame = (origin, lang) => solitaireGame(origin, {
  path: '/solitaire/klondike',
  brand: 'klondike',
  names: ['Klondike', 'Klondike Solitaire', 'Classic Solitaire', 'Patience', 'کلوندایک', 'سولیتر'],
  description: KLONDIKE_DESCRIPTION[lang],
});

const freecellGame = (origin, lang) => solitaireGame(origin, {
  path: '/solitaire/freecell',
  brand: 'freecell',
  names: ['FreeCell', 'FreeCell Solitaire', 'فری سل'],
  description: FREECELL_DESCRIPTION[lang],
});

function structuredData(page, origin) {
  return { '@context': 'https://schema.org', '@graph': [person(), ...page.data(origin, page.lang)] };
}

function parentsOf(page) {
  if (!page.parent) return [];
  const parent = PUBLIC_PAGES[page.parent];
  return [...parentsOf(parent), page.parent];
}

function breadcrumbs(page, origin) {
  const localUrl = (base) => origin + localePath(base, page.lang);
  const trail = [
    [SITE, '/'],
    ...parentsOf(page).map((base) => [PUBLIC_PAGES[base][page.lang].name, base]),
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
  const image = escapeHtml(origin + (BRANDS[page.brand]?.image ?? IMAGE));
  const description = page.description || TIENLEN_DESCRIPTION[page.lang];
  const tags = [
    `<title>${escapeHtml(page.title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    page.noindex
      ? '<meta name="robots" content="noindex" />'
      : `<link rel="canonical" href="${escapeHtml(url)}" />\n  <meta name="robots" content="max-image-preview:large" />`,
  ];
  if (page.base) {
    const link = (code, lang) => `<link rel="alternate" hreflang="${code}" href="${escapeHtml(origin + localePath(page.base, lang))}" />`;
    tags.push(...Object.keys(LANGS).map((lang) => link(lang, lang)), link('x-default', 'en'));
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

const ogLocale = (locale) => locale.replace('-', '_');

function renderPage(template, page, origin, pathname) {
  let html = template
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace(/<title>[\s\S]*?<\/title>/, () => headTags(page, origin, pathname));
  if (page.game) {
    html = html.replace(/<meta name="theme-color" content="[^"]*"/, `<meta name="theme-color" content="${GAME_THEME}"`);
  } else {
    html = html.replace(/<meta name="viewport" content="[^"]*"/, `<meta name="viewport" content="${ZOOMABLE_VIEWPORT}"`);
  }
  if (page.brand) {
    const { name, alt } = BRANDS[page.brand];
    html = html
      .replace(/<meta property="og:site_name" content="[^"]*"/, `<meta property="og:site_name" content="${name}"`)
      .replace(/<meta property="og:image:alt" content="[^"]*"/, `<meta property="og:image:alt" content="${alt}"`);
  }
  if (page.lang !== 'en') {
    const { dir, locale } = LANGS[page.lang];
    const others = Object.keys(LANGS).filter((lang) => lang !== page.lang);
    html = html
      .replace(/<html lang="[^"]*"/, `<html lang="${page.lang}" dir="${dir}"`)
      .replace(/<meta property="og:locale" content="[^"]*"/, `<meta property="og:locale" content="${ogLocale(locale)}"`)
      .replace(/(\s*<meta property="og:locale:alternate" content="[^"]*" \/>)+/, others.map((lang) => `\n  <meta property="og:locale:alternate" content="${ogLocale(LANGS[lang].locale)}" />`).join(''));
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
    `> Free online ${SITE} (Tien Len, also called Thirteen), the Vietnamese card game, for 2 to 4 players in the browser. It also has ${HOKM} (حکم, Court Piece, Rang), 1 vs 1 or 2 vs 2, ${PASUR} (پاسور, Chahar Barg, Haft Khaj) for 2 to 4 players, ${KHABIS} (هفت خبیث, Haft Khabis) for 2 to 8 players, daily Klondike and FreeCell solitaire with leaderboards, and a score tracker for games played in person. The site is in English, Vietnamese and Persian.`,
    '',
    `Made by [${AUTHOR.name}](${AUTHOR.url}). [GitHub](${AUTHOR.github}), [LinkedIn](${AUTHOR.linkedin}).`,
    '',
    '## Pages',
    '',
    link('Home', '/', 'all games and how to play each one in short'),
    link('Rules', '/tien-len/rules', 'full rules of tiến lên miền Nam, our house scoring rules and a glossary of Vietnamese terms'),
    link('Play online', '/tien-len', 'create or join a room, play Quick Match, play against bots, or see the chip leaderboard'),
    link('Play Hokm', '/hokm', 'the Persian trump card game, 1 vs 1 or 2 vs 2, with friends or bots'),
    link('Hokm rules', '/hokm/rules', 'rules for 4 player and 2 player Hokm with a glossary of Persian terms'),
    link('Play Pasur', '/pasur', 'the Persian card game of making 11, for 2, 3 or 4 players, with friends or bots'),
    link('Pasur rules', '/pasur/rules', 'rules for 2, 3 and 4 players, how surs work and how points are counted'),
    link('Play 7 Khabis', '/khabis', 'the Persian card game for groups of 2 to 8, with friends or bots'),
    link('7 Khabis rules', '/khabis/rules', 'what every card does, tak barg (the last card call), points and house rules'),
    link('Solitaire', '/solitaire', 'pick Klondike or FreeCell'),
    link('Play Klondike', '/solitaire/klondike', 'the classic solitaire with hidden cards, the same deal for everyone each day, with a leaderboard by time'),
    link('Klondike rules', '/solitaire/klondike/rules', 'how to move cards, how the deck works, and how the daily deal works'),
    link('Play FreeCell', '/solitaire/freecell', 'solitaire with every card open, the same deal for everyone each day, with a leaderboard by time'),
    link('FreeCell rules', '/solitaire/freecell/rules', 'what the free cells do, how many cards move at once, and how the daily deal works'),
    link('All games', '/games', 'every game on the site on one page'),
    link('3D game for Windows', '/3d', 'CardsArash, a free download with Hokm, Tiến Lên, Pasur and 7 Khabis at a 3D table'),
    link('Leaderboard', '/leaderboard', 'who wins the most at Hokm, Tiến Lên, Pasur and 7 Khabis, this week and of all time'),
    link('Watch on a TV', '/tv', 'type a table code to show a live game on a big screen'),
    link('Score tracker', '/scores', 'keep score for Tiến Lên or Hokm played at the table'),
    link('Privacy policy', '/privacy'),
    link('Terms of use', '/terms'),
    '',
    '## Tiếng Việt',
    '',
    link('Trang chủ', '/vi'),
    link('Luật chơi', '/vi/tien-len/rules'),
    link('Chơi online', '/vi/tien-len'),
    link('Chơi Hokm', '/vi/hokm'),
    link('Luật Hokm', '/vi/hokm/rules'),
    link('Chơi Pasur', '/vi/pasur'),
    link('Luật Pasur', '/vi/pasur/rules'),
    link('Chơi 7 Khabis', '/vi/khabis'),
    link('Luật 7 Khabis', '/vi/khabis/rules'),
    link('Chơi Solitaire mỗi ngày', '/vi/solitaire'),
    link('Chơi Klondike', '/vi/solitaire/klondike'),
    link('Luật Klondike', '/vi/solitaire/klondike/rules'),
    link('Chơi FreeCell', '/vi/solitaire/freecell'),
    link('Luật FreeCell', '/vi/solitaire/freecell/rules'),
    link('Tất cả game', '/vi/games'),
    link('Game 3D cho Windows', '/vi/3d'),
    link('Bảng xếp hạng', '/vi/leaderboard'),
    link('Xem trên TV', '/vi/tv'),
    link('Ghi điểm', '/vi/scores'),
    '',
    '## فارسی',
    '',
    link('خانه', '/fa'),
    link('بازی حکم', '/fa/hokm'),
    link('قوانین حکم', '/fa/hokm/rules'),
    link('بازی پاسور', '/fa/pasur'),
    link('قوانین پاسور', '/fa/pasur/rules'),
    link('بازی هفت خبیث', '/fa/khabis'),
    link('قوانین هفت خبیث', '/fa/khabis/rules'),
    link('سولیتر روزانه', '/fa/solitaire'),
    link('بازی کلوندایک', '/fa/solitaire/klondike'),
    link('قوانین کلوندایک', '/fa/solitaire/klondike/rules'),
    link('بازی فری سل', '/fa/solitaire/freecell'),
    link('قوانین فری سل', '/fa/solitaire/freecell/rules'),
    link('بازی تین لن', '/fa/tien-len'),
    link('قوانین تین لن', '/fa/tien-len/rules'),
    link('همهٔ بازی‌ها', '/fa/games'),
    link('بازی سه‌بعدی برای ویندوز', '/fa/3d'),
    link('جدول برترین‌ها', '/fa/leaderboard'),
    link('تماشا در تلویزیون', '/fa/tv'),
    link('دفتر امتیاز', '/fa/scores'),
    '',
  ].join('\n');
}

function sitemapXml(origin) {
  const paths = Object.keys(PUBLIC_PAGES).flatMap((base) => Object.keys(LANGS).map((lang) => localePath(base, lang)));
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
    const asked = splitPath(pathname);
    if (Object.hasOwn(MOVED, asked.path)) return res.redirect(301, localePath(MOVED[asked.path], asked.lang) + queryString(req));
    if (OLD_ROOM.test(pathname)) return res.redirect(301, pathname.replace(/^\/room/i, '/tien-len') + queryString(req));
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
