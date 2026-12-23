export const DECKS = {
  isfahan: {
    name: 'Isfahan', back: 'stars', font: '"Bricolage Grotesque", Georgia, serif',
    paper: '#fdf8ec', trim: '#e9b44c', suits: { S: '#17203a', C: '#17203a', H: '#c0202c', D: '#c0202c' },
    court: { S: '#12356b', C: '#12356b', H: '#7d1420', D: '#7d1420' }, main: '#12356b', deep: '#0a1f45', accent: '#2fb5aa',
  },
  carpet: {
    name: 'Carpet', back: 'carpet', font: '"Bricolage Grotesque", Georgia, serif',
    paper: '#f6e9d0', trim: '#d9a441', suits: { S: '#2b2118', C: '#2b2118', H: '#a01f24', D: '#a01f24' },
    court: { S: '#1f4a3d', C: '#1f4a3d', H: '#8a1c22', D: '#8a1c22' }, main: '#8a1c22', deep: '#1c2b4a', accent: '#f0d9a8',
  },
  neon: {
    name: 'Neon', back: 'neon', font: '"Bricolage Grotesque", system-ui, sans-serif',
    paper: '#17152b', trim: '#ffd84d', suits: { S: '#5fe9ff', C: '#5fe9ff', H: '#ff5c9a', D: '#ff5c9a' },
    court: { S: '#113a55', C: '#113a55', H: '#551238', D: '#551238' }, main: '#17152b', deep: '#0b0a18', accent: '#5fe9ff', glow: '#ff5c9a',
  },
  classic: {
    name: 'Classic', back: 'lattice', font: 'Georgia, "Times New Roman", serif',
    paper: '#ffffff', trim: '#c9a227', suits: { S: '#111111', C: '#111111', H: '#d0121b', D: '#d0121b' },
    court: { S: '#1d2c4f', C: '#1d2c4f', H: '#a3121a', D: '#a3121a' }, main: '#b3151d', deep: '#7f0c13', accent: '#ffffff',
  },
  anar: {
    name: 'Anar', back: 'anar', font: '"Bricolage Grotesque", Georgia, serif',
    paper: '#f1f5df', trim: '#d98a3d', suits: { S: '#1f4a2c', C: '#1f4a2c', H: '#c4214a', D: '#c4214a' },
    court: { S: '#2f6b41', C: '#2f6b41', H: '#9c1739', D: '#9c1739' }, main: '#2f6b41', deep: '#1f4a2c', accent: '#d42a55',
  },
  fourcolor: {
    name: 'Four colors', back: 'stripes', font: '"Bricolage Grotesque", system-ui, sans-serif',
    paper: '#fbfbf8', trim: '#f2b632', suits: { S: '#15171c', C: '#128049', H: '#d3202e', D: '#1c62cf' },
    court: { S: '#2b2f3a', C: '#0f6a3d', H: '#a91724', D: '#164ea6' }, main: '#15171c', deep: '#1c62cf', accent: '#d3202e',
  },
};

export const DECK_IDS = Object.keys(DECKS);
export const DEFAULT_DECK = DECK_IDS[0];
export const isDeck = (id) => typeof id === 'string' && Object.hasOwn(DECKS, id);
