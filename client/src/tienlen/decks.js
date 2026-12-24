const SERIF = '"Bricolage Grotesque", Georgia, serif';

export const DECKS = {
  drum: {
    name: 'Bronze drum', back: 'drum', font: SERIF,
    paper: '#fdf5e3', trim: '#d8a44a', suits: { S: '#241a17', C: '#241a17', H: '#bf1f24', D: '#bf1f24' },
    court: { S: '#3b2320', C: '#3b2320', H: '#8f1a1c', D: '#8f1a1c' }, main: '#8f1a1c', deep: '#5c0f12', accent: '#f1cf86',
  },
  lotus: {
    name: 'Lotus', back: 'lotus', font: SERIF,
    paper: '#fbf7ee', trim: '#d98aa0', suits: { S: '#17463d', C: '#17463d', H: '#cc3a64', D: '#cc3a64' },
    court: { S: '#1d5a4e', C: '#1d5a4e', H: '#a62a51', D: '#a62a51' }, main: '#1d5a4e', deep: '#103a33', accent: '#f3a9bd',
  },
  lacquer: {
    name: 'Black lacquer', back: 'lacquer', font: SERIF,
    paper: '#1d1613', trim: '#dfb45c', suits: { S: '#f3e3bd', C: '#f3e3bd', H: '#ff6f5e', D: '#ff6f5e' },
    court: { S: '#3a2b20', C: '#3a2b20', H: '#6d1916', D: '#6d1916' }, main: '#1d1613', deep: '#0d0908', accent: '#c4452f',
  },
  tet: {
    name: 'Tết', back: 'tet', font: SERIF,
    paper: '#fffaf0', trim: '#f0b429', suits: { S: '#2a2320', C: '#2a2320', H: '#d6201f', D: '#d6201f' },
    court: { S: '#5a3a12', C: '#5a3a12', H: '#b51718', D: '#b51718' }, main: '#cf1f1f', deep: '#9c1214', accent: '#ffd75e',
  },
  porcelain: {
    name: 'Blue porcelain', back: 'porcelain', font: SERIF,
    paper: '#f8fafc', trim: '#7f9fca', suits: { S: '#1c3d78', C: '#1c3d78', H: '#c23a3a', D: '#c23a3a' },
    court: { S: '#28559b', C: '#28559b', H: '#a33434', D: '#a33434' }, main: '#eef3fa', deep: '#28559b', accent: '#5b86c4',
  },
  classic: {
    name: 'Classic', back: 'lattice', font: 'Georgia, "Times New Roman", serif',
    paper: '#ffffff', trim: '#c9a227', suits: { S: '#111111', C: '#111111', H: '#d0121b', D: '#d0121b' },
    court: { S: '#1d2c4f', C: '#1d2c4f', H: '#a3121a', D: '#a3121a' }, main: '#1d4b8f', deep: '#123463', accent: '#ffffff',
  },
};

export const CLOTHS = {
  lacquer: { name: 'Red lacquer', glow: '#a92a20', main: '#7c1a16', edge: '#47100e', night: '#220707', line: '#e2ad52', ground: '#c48d78' },
  jade: { name: 'Jade', glow: '#1f7a5c', main: '#135643', edge: '#0a3329', night: '#051b16', line: '#e6c274', ground: '#86b8a5' },
  night: { name: 'Night market', glow: '#5a3a86', main: '#36215a', edge: '#1d1136', night: '#0f081d', line: '#f0b45c', ground: '#a18fc4' },
  wood: { name: 'Teak', glow: '#a4683a', main: '#734423', edge: '#432612', night: '#1f1108', line: '#f2cf8d', ground: '#c0a184' },
};

export const DECK_IDS = Object.keys(DECKS);
export const CLOTH_IDS = Object.keys(CLOTHS);
export const DEFAULT_DECK = DECK_IDS[0];
export const DEFAULT_CLOTH = CLOTH_IDS[0];
export const isDeck = (id) => DECK_IDS.includes(id);
export const isCloth = (id) => CLOTH_IDS.includes(id);
