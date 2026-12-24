import { CHIPS_MS } from './timing.js';
import { playSound } from '../hokm/sound.js';

const MOST_COINS = 7;

function transfers(chips) {
  const owed = Object.entries(chips).filter(([, n]) => n < 0).map(([id, n]) => ({ id, left: -n }));
  const due = Object.entries(chips).filter(([, n]) => n > 0).map(([id, n]) => ({ id, left: n }));
  const list = [];
  for (const payer of owed) {
    for (const winner of due) {
      const amount = Math.min(payer.left, winner.left);
      if (amount <= 0) continue;
      payer.left -= amount;
      winner.left -= amount;
      list.push({ from: payer.id, to: winner.id, amount });
    }
  }
  return list;
}

export function flyChips(root, layer, chips, calm) {
  const done = new Promise((resolve) => setTimeout(resolve, CHIPS_MS));
  if (calm || !layer) return done;
  const box = root.getBoundingClientRect();
  const spot = (id) => {
    const rect = root.querySelector(`[data-seat="${CSS.escape(id)}"] .tl-chips i`)?.getBoundingClientRect();
    return rect && [rect.left - box.left, rect.top - box.top];
  };
  const list = transfers(chips);
  const most = Math.max(...list.map((x) => x.amount));
  for (const { from, to, amount } of list) {
    const [a, b] = [spot(from), spot(to)];
    if (!a || !b) continue;
    const coins = Math.max(2, Math.round((MOST_COINS * amount) / most));
    for (let i = 0; i < coins; i++) {
      const coin = document.createElement('i');
      layer.append(coin);
      const bend = (Math.random() - 0.5) * 110;
      const middle = [(a[0] + b[0]) / 2 + bend, (a[1] + b[1]) / 2 - 46 + bend * 0.4];
      const at = ([x, y], scale) => `translate(${x}px, ${y}px) scale(${scale})`;
      coin.animate(
        [{ transform: at(a, 0.5), opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: at(middle, 1.5), offset: 0.5 }, { transform: at(b, 0.9), opacity: 1 }],
        { duration: 680, delay: i * 62, easing: 'ease-in-out', fill: 'both' },
      ).finished.then(() => coin.remove(), () => coin.remove());
    }
  }
  for (let i = 0; i < 6; i++) setTimeout(() => playSound('coin'), 420 + i * 80);
  return done;
}
