const TURN = Math.PI * 2;
const n = (value) => Number(value.toFixed(1));
const xy = (r, turn) => [n(r * Math.sin(turn * TURN)), n(-r * Math.cos(turn * TURN))];
const at = (r, turn) => xy(r, turn).join(' ');
const each = (count, draw) => Array.from({ length: count }, (_, i) => draw(i / count, 1 / count)).join('');
const shape = (points) => `M${points.join('L')}Z`;
const circle = (r, x = 0, y = 0) => `M${n(x + r)} ${y}A${r} ${r} 0 1 1 ${n(x - r)} ${y}A${r} ${r} 0 1 1 ${n(x + r)} ${y}Z`;

function star(points, outer, inner, x = 0, y = 0) {
  return shape(Array.from({ length: points * 2 }, (_, i) => {
    const [px, py] = xy(i % 2 ? inner : outer, i / (points * 2));
    return `${n(x + px)} ${n(y + py)}`;
  }));
}

const teeth = (count, base, tip) => each(count, (t, gap) => shape([at(base, t), at(tip, t + gap / 2), at(base, t + gap)]));
const dots = (count, r, size) => each(count, (t) => circle(size, ...xy(r, t)));
const square = (r, turn) => shape([0, 0.25, 0.5, 0.75].map((t) => at(r, turn + t)));
const eight = (r) => square(r, 0) + square(r, 0.125);
const starRing = (r, outer, inner) => each(8, (t, gap) => star(8, outer, inner, ...xy(r, t + gap / 2)));

const DRUM = {
  fill: star(14, 30, 11) + teeth(56, 70, 77) + teeth(72, 90, 84),
  line: [33, 36, 50, 53, 67, 80, 93, 97].map((r) => circle(r)).join('') + dots(24, 43, 4.4) + dots(36, 60, 3.6),
};

const TILE = {
  fill: star(8, 20, 15.3) + each(8, (t) => shape([at(37, t), at(50, t + 0.032), at(66, t), at(50, t - 0.032)])) + starRing(57, 9, 6.6),
  line: eight(28) + eight(36) + eight(72) + eight(80) + starRing(82, 8, 6) + shape(Array.from({ length: 16 }, (_, i) => at(97, (i + 0.5) / 16))),
};

const SCALES = {
  fill: dots(7, 14, 3) + each(7, (t, gap) => star(4, 7, 3, ...xy(30, t + gap / 2))),
  line: [14, 30, 46, 62, 78, 94].map((r, i) => {
    const count = 7 + i * 7;
    const size = n((r * Math.PI) / count * 1.12);
    return each(count, (t, gap) => circle(size, ...xy(r, t + (i % 2 ? gap / 2 : 0))));
  }).join(''),
};

const SEVEN = {
  fill: star(7, 26, 10) + each(7, (t) => star(7, 11, 4.4, ...xy(62, t))) + teeth(49, 88, 96),
  line: [36, 42, 80, 84].map((r) => star(7, r, r * 0.62)).join('') + dots(21, 74, 2.6) + circle(86) + circle(98),
};

const CELLS = {
  fill: each(4, (t) => shape([at(16, t), at(34, t + 0.07), at(50, t), at(34, t - 0.07)])) + each(8, (t, gap) => star(4, 9, 4, ...xy(66, t + gap / 2))) + teeth(52, 88, 95),
  line: circle(12) + each(8, (t) => circle(13, ...xy(66, t))) + [54, 57, 79, 82, 98].map((r) => circle(r)).join('') + dots(32, 85, 1.8),
};

const SUITS = {
  '♠': 'M12 1C9 6 2 9.5 2 15a4.7 4.7 0 0 0 8.6 2.7C10.4 20 9.5 21.5 8 23h8c-1.5-1.5-2.4-3-2.6-5.3A4.7 4.7 0 0 0 22 15C22 9.5 15 6 12 1Z',
  '♥': 'M12 22C6 16.5 1.5 13 1.5 7.8A5.3 5.3 0 0 1 12 5.5a5.3 5.3 0 0 1 10.5 2.3C22.5 13 18 16.5 12 22Z',
  '♦': 'M12 1 21 12 12 23 3 12Z',
  '♣': 'M12 1.5a4.8 4.8 0 0 0-4.3 7A4.9 4.9 0 1 0 10.7 16C10.6 19.5 9.7 21.3 8 23h8c-1.7-1.7-2.6-3.5-2.7-7a4.9 4.9 0 1 0 3-7.5 4.8 4.8 0 0 0-4.3-7Z',
};
const SUIT_IDS = { '♠': 'hm-spade', '♥': 'hm-heart', '♦': 'hm-diamond', '♣': 'hm-club' };

function Pattern({ id, art }) {
  return (
    <symbol id={id} viewBox="-100 -100 200 200">
      <path d={art.fill} fill="currentColor" />
      <path d={art.line} fill="none" stroke="currentColor" />
    </symbol>
  );
}

export function ArtSheet() {
  return (
    <svg className="hm-sheet" aria-hidden="true">
      <Pattern id="hm-drum" art={DRUM} />
      <Pattern id="hm-tile" art={TILE} />
      <Pattern id="hm-scales" art={SCALES} />
      <Pattern id="hm-seven" art={SEVEN} />
      <Pattern id="hm-cells" art={CELLS} />
      {Object.entries(SUITS).map(([suit, d]) => (
        <symbol key={suit} id={SUIT_IDS[suit]} viewBox="0 0 24 24"><path d={d} fill="currentColor" /></symbol>
      ))}
    </svg>
  );
}

export function Art({ name, className }) {
  return <svg className={className} aria-hidden="true"><use href={`#hm-${name}`} /></svg>;
}

const RED = new Set(['♦', '♥']);

export function CardFace({ face: [rank, suit] }) {
  return (
    <div className={`hm-face ${RED.has(suit) ? 'hm-red' : ''}`}>
      <span className="hm-corner">{rank}<Suit suit={suit} /></span>
      <span className="hm-pip"><Suit suit={suit} /></span>
      <span className="hm-corner hm-corner-end">{rank}<Suit suit={suit} /></span>
    </div>
  );
}

export function Fan({ cards }) {
  return (
    <div className="hm-fan" aria-hidden="true">
      {cards.map((face) => <div key={face.join('')} className="hm-fan-card"><CardFace face={face} /></div>)}
    </div>
  );
}

export function Suit({ suit }) {
  return <svg aria-hidden="true"><use href={`#${SUIT_IDS[suit]}`} /></svg>;
}
