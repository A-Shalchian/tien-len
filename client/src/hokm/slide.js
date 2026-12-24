const MOVING = '.hk-trump, .hk-plate, .hk-powers, .hk-stock, .hk-reset, .hk-double, .hk-tools';
const SLIDE = 'hk-slide';
const nameOf = (el, i, all) => {
  const kind = el.classList[0] === 'hk-icon' ? 'hk-reset' : el.classList[0];
  return `${kind}${all.slice(0, i).filter((x) => x.classList[0] === el.classList[0]).length}`;
};

function parts(table) {
  const all = [...table.querySelectorAll(MOVING)];
  return all.map((el, i) => [nameOf(el, i, all), el]);
}

export const placesIn = (table) => new Map(parts(table).map(([name, el]) => [name, el.getBoundingClientRect()]));

export function slideFrom(before, table) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const [name, el] of parts(table)) {
    for (const running of el.getAnimations()) {
      if (running.id === SLIDE) running.cancel();
      else if (running.animationName === 'hk-pop') running.finish();
    }
    const from = before.get(name);
    if (!from) continue;
    const to = el.getBoundingClientRect();
    const x = from.x + from.width / 2 - to.x - to.width / 2;
    const y = from.y + from.height / 2 - to.y - to.height / 2;
    if (Math.abs(x) + Math.abs(y) < 2) continue;
    const scale = name.startsWith('hk-trump') ? from.height / to.height : 1;
    const slide = el.animate([{ translate: `${x}px ${y}px`, scale }, { translate: '0 0', scale: 1 }], { duration: 420, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' });
    slide.id = SLIDE;
  }
}
