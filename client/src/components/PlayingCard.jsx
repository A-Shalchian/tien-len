const RED_SUITS = new Set(['♦', '♥']);

export function PlayingCard({ rank, suit, className = '' }) {
  return (
    <span className={`lp-face ${RED_SUITS.has(suit) ? 'lp-red' : ''} ${className}`}>
      <span className="lp-corner">{rank}<br />{suit}</span>
      <span className="lp-pip">{suit}</span>
    </span>
  );
}

export function MiniHand({ cards }) {
  return (
    <span className="lp-mini-hand">
      {cards.map(([rank, suit], i) => (
        <PlayingCard key={i} rank={rank} suit={suit} className="lp-mini" />
      ))}
    </span>
  );
}
