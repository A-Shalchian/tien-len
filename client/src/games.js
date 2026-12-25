export const GAMES = [
  {
    id: 'tienlen',
    name: 'Tiến Lên',
    href: '/play',
    rules: '/rules',
    paths: ['/play', '/room', '/rules'],
    ready: true,
    main: true,
    text: 'The Vietnamese race to empty your hand. 2 to 4 players, and the 2 is the highest card.',
    players: '2 to 4 players',
    art: 'drum',
    colors: { back: '#5c1411', deep: '#2a0907', accent: '#d8a44a' },
    cards: [['K', '♠'], ['A', '♥'], ['2', '♥']],
    howTo: [
      'Tiến Lên is a Vietnamese card game for 2 to 4 players. Everyone gets 13 cards, and the first player to play them all wins.',
      "Beat the cards on the table with the same kind of play and the same number of cards, only higher. If you can't or won't, pass. Once you pass you sit out until someone clears the table.",
      'A 2 can be chopped. Four of a kind or three pairs in a row beats a single 2. Four pairs in a row beats a pair of 2s.',
      'This site uses tiến lên miền Nam, the southern rules. In English the game is often called Thirteen or Vietnamese poker, or written Tien Len without the accents.',
    ],
  },
  {
    id: 'hokm',
    name: 'Hokm',
    native: 'حکم',
    href: '/hokm',
    rules: '/hokm/rules',
    paths: ['/hokm'],
    ready: true,
    main: true,
    text: 'The Persian trump game. 1 vs 1 or 2 vs 2, and the first side to 7 tricks wins.',
    players: '2 or 4 players',
    art: 'tile',
    colors: { back: '#12356b', deep: '#071631', accent: '#e9b44c' },
    cards: [['A', '♠'], ['K', '♠'], ['Q', '♠']],
    howTo: [
      'Hakem names the hokm suit and leads the first trick.',
      "Follow the suit that was led if you can. If you can't, play any card.",
      'Hokm beats every other suit. If spades are hokm, the 2♠ beats the A♥.',
      'The first side to 7 tricks wins the hand and gets 1 point. Partners count their tricks together.',
      'It is also called Court Piece, and Rang or Rung in Pakistan and India.',
    ],
  },
  {
    id: 'pasur',
    name: 'Pasur',
    native: 'پاسور',
    href: '/pasur',
    rules: '/pasur/rules',
    paths: ['/pasur'],
    ready: true,
    text: 'Pick up cards from the table that add up to 11. Clubs and jacks are worth chasing.',
    players: '2 to 4 players',
    art: 'scales',
    colors: { back: '#0d4f45', deep: '#04231f', accent: '#f0b86a' },
    cards: [['7', '♣'], ['4', '♦'], ['J', '♣']],
    howTo: [
      'Play a card. If it makes 11 with cards on the table, you take them.',
      'A jack takes everything except kings and queens. A king takes a king and a queen takes a queen.',
      'Clear the table with one card and you get a sur, worth 5 points. A jack does not count.',
      'Most clubs is 7 points, 10♦ is 3, 2♣ is 2, and every ace and jack is 1.',
      'The first side to 62 points wins. It is also called Chahar Barg or Haft Khaj.',
    ],
  },
  {
    id: 'khabis',
    name: '7 Khabis',
    native: 'هفت خبیث',
    href: '/khabis',
    rules: '/khabis/rules',
    paths: ['/khabis'],
    ready: true,
    text: 'Match the suit or the number, and make someone pick up cards with a 7. Fun with a big group.',
    players: '2 to 6 players',
    art: 'seven',
    colors: { back: '#4a1d5c', deep: '#1f0a28', accent: '#f2a03d' },
    cards: [['7', '♠'], ['7', '♥'], ['7', '♦']],
    howTo: [
      'Everyone gets 7 cards. Play a card with the same suit or the same number as the top card.',
      'After a 7, the next player takes 2 cards or plays a 7 and passes it on. Every 7 adds 2 more cards.',
      'A 2 gives someone a card, an 8 plays again, a 10 turns the direction, an ace skips the next player and a jack names the suit.',
      'Say "last card" when you have 1 card left. If someone catches you first, you take 1.',
      'The first player without cards wins the hand.',
    ],
  },
];

export const MAIN_GAMES = GAMES.filter((game) => game.main);
export const OTHER_GAMES = GAMES.filter((game) => !game.main);
export const READY_GAMES = GAMES.filter((game) => game.ready);

export function isGamePath(game, path) {
  return game.paths.some((start) => path === start || path.startsWith(`${start}/`));
}
