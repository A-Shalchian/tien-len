const STEP = 1 / 120;
const MAX_SPEED = 3000;
const THROW_SPEED = 650;
const TUMBLE_SPEED = 1500;
const HOLD_MS = 130;
const KEYS = ['x', 'y', 'r', 's', 'f', 'tx', 'ty'];

const SOFT = { x: [170, 21], y: [170, 21], r: [150, 17], s: [260, 22], f: [90, 15], tx: [220, 20], ty: [220, 20] };
const HELD = { ...SOFT, x: [900, 52], y: [900, 52], r: [140, 16] };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const nearestTurn = (from, turn) => turn + Math.round((from - turn) / 360) * 360;

export function createCardTable({ stage, spots, deck, keepClear, cardElements, art, newFaces, reduced }) {
  const cards = cardElements.map((el, id) => ({
    id,
    el,
    inner: el.firstElementChild,
    pos: { x: 0, y: 0, r: 0, s: 1, f: 180, tx: 0, ty: 0 },
    vel: { x: 0, y: 0, r: 0, s: 0, f: 0, tx: 0, ty: 0 },
    to: { x: 0, y: 0, r: 0, s: 1, f: 180, tx: 0, ty: 0 },
    mode: 'spring',
    wait: 0,
    then: null,
  }));
  const hands = spots.map(() => []);
  const scroller = stage.closest('.lp');
  const area = { w: 0, h: 0 };
  const size = { w: 100, h: 142 };
  let places = [];
  let blocked = [];
  let deckPlace = { x: 0, y: 0, r: 0, s: 1 };
  let hovered = null;
  let held = null;
  let gap = null;
  let busy = true;
  let top = 100;
  let frame = 0;
  let last = 0;
  let owed = 0;
  let timers = [];
  let ended = false;

  const later = (ms) => new Promise((resolve) => {
    timers.push(setTimeout(resolve, ms));
  });

  const raise = (card) => {
    top += 1;
    card.el.style.zIndex = top;
  };

  function measure() {
    const base = stage.getBoundingClientRect();
    area.w = base.width;
    area.h = base.height;
    size.w = cards[0].el.offsetWidth;
    size.h = cards[0].el.offsetHeight;
    places = spots.map((spot) => {
      const box = spot.getBoundingClientRect();
      return { x: box.left - base.left + box.width / 2, y: box.top - base.top + box.height / 2, w: box.width };
    });
    blocked = keepClear.map((el) => {
      const box = el.getBoundingClientRect();
      const left = box.left - base.left;
      const upper = box.top - base.top;
      return { left, top: upper, right: left + box.width, bottom: upper + box.height };
    });
    const box = deck.getBoundingClientRect();
    deckPlace = {
      x: box.left - base.left + box.width / 2,
      y: box.top - base.top + box.height / 2,
      r: box.width > box.height ? 90 : 0,
      s: Math.min(box.width, box.height) / size.w,
    };
  }

  function layout() {
    hands.forEach((hand, h) => {
      const open = gap?.hand === h ? gap.index : -1;
      const count = hand.length + (open >= 0 ? 1 : 0);
      if (!count) return;
      const place = places[h];
      const step = count > 1 ? Math.min(size.w * 0.48, (place.w - size.w * 1.15) / (count - 1)) : 0;
      const turn = count > 1 ? Math.min(11, 48 / (count - 1)) : 0;
      const middle = (count - 1) / 2;
      const over = hand.findIndex((id) => id === hovered);
      hand.forEach((id, i) => {
        const card = cards[id];
        const offset = (open >= 0 && i >= open ? i + 1 : i) - middle;
        const lifted = i === over;
        const aside = over >= 0 && !lifted ? Math.sign(i - over) * size.w * 0.13 : 0;
        card.to.x = place.x + offset * step + aside;
        card.to.y = place.y + Math.abs(offset) ** 1.8 * size.w * 0.035 * (turn / 11) - (lifted ? size.w * 0.2 : 0);
        card.to.r = offset * turn * (lifted ? 0.5 : 1);
        card.to.s = lifted ? 1.09 : 1;
      });
    });
  }

  function stackHand(hand) {
    hand.forEach((id) => raise(cards[id]));
  }

  function handAt(x, y) {
    const h = places.findIndex((p) => Math.abs(x - p.x) < p.w / 2 + size.w * 0.2 && Math.abs(y - p.y) < size.h * 0.85);
    if (h < 0) return null;
    const index = hands[h].filter((id) => cards[id].to.x < x).length;
    return { hand: h, index };
  }

  function join(card, spot) {
    card.mode = 'spring';
    card.pos.r -= nearestTurn(card.pos.r, 0);
    hands[spot.hand].splice(spot.index, 0, card.id);
    stackHand(hands[spot.hand]);
    layout();
  }

  function covers(x, y) {
    const w = size.w * 0.46;
    const h = size.h * 0.46;
    return blocked.some((box) => x + w > box.left && x - w < box.right && y + h > box.top && y - h < box.bottom);
  }

  function rest(card) {
    const x = clamp(card.pos.x, size.w / 2, area.w - size.w / 2);
    const y = clamp(card.pos.y, size.h / 2, area.h - size.h / 2);
    if (covers(x, y)) {
      const far = places.map((place) => Math.hypot(place.x - x, place.y - y));
      const hand = far.indexOf(Math.min(...far));
      Object.assign(card.to, { s: 1, tx: 0, ty: 0 });
      join(card, { hand, index: hands[hand].filter((id) => cards[id].to.x < x).length });
      return;
    }
    card.mode = 'spring';
    card.pos.r -= nearestTurn(card.pos.r, 0);
    Object.assign(card.to, {
      x,
      y,
      r: card.pos.r,
      s: 1,
      tx: 0,
      ty: 0,
    });
  }

  function release(card) {
    for (const hand of hands) {
      const at = hand.indexOf(card.id);
      if (at >= 0) hand.splice(at, 1);
    }
  }

  function bump(card, speed) {
    for (const other of cards) {
      if (other === card || other.mode === 'drag' || other.wait > 0) continue;
      const dx = other.pos.x - card.pos.x;
      const dy = other.pos.y - card.pos.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (distance > size.w * 0.75) continue;
      const push = Math.min(speed, 1400) * 7 * STEP;
      other.vel.x += (dx / distance) * push;
      other.vel.y += (dy / distance) * push;
      other.vel.r += card.vel.x * 0.05 * STEP * 60;
      if (other.mode === 'spring' && !hands.some((hand) => hand.includes(other.id))) {
        other.mode = 'free';
      }
    }
  }

  function glide(card) {
    const { pos, vel } = card;
    const slow = Math.exp(-2.1 * STEP);
    vel.x *= slow;
    vel.y *= slow;
    vel.r *= slow;
    pos.x += vel.x * STEP;
    pos.y += vel.y * STEP;
    pos.r += vel.r * STEP;
    for (const [axis, half, end] of [['x', size.w / 2, area.w], ['y', size.h / 2, area.h]]) {
      if ((pos[axis] < half && vel[axis] < 0) || (pos[axis] > end - half && vel[axis] > 0)) {
        pos[axis] = clamp(pos[axis], half, end - half);
        vel[axis] *= -0.62;
        vel.r *= -0.8;
      }
    }
    const speed = Math.hypot(vel.x, vel.y);
    if (speed > 120) bump(card, speed);
    if (speed < 45) {
      const spot = handAt(pos.x, pos.y);
      if (spot) join(card, spot);
      else rest(card);
    }
  }

  function advance(card) {
    if (card.wait > 0) {
      card.wait -= STEP;
      if (card.wait > 0) return;
      card.then?.();
      card.then = null;
    }
    const springs = card.mode === 'drag' ? HELD : SOFT;
    const free = card.mode === 'free';
    if (free) glide(card);
    if (card.mode === 'drag') {
      card.to.ty = clamp(card.vel.x * 0.022, -32, 32);
      card.to.tx = clamp(card.vel.y * -0.022, -32, 32);
      card.to.r = clamp(card.vel.x * 0.012, -18, 18);
    }
    for (const key of KEYS) {
      if (free && (key === 'x' || key === 'y' || key === 'r')) continue;
      const [stiffness, damping] = springs[key];
      card.vel[key] += (stiffness * (card.to[key] - card.pos[key]) - damping * card.vel[key]) * STEP;
      card.pos[key] += card.vel[key] * STEP;
    }
  }

  function settled(card) {
    if (card.mode !== 'spring' || card.wait > 0) return false;
    return KEYS.every((key) => {
      const near = key === 's' ? 0.002 : 0.08;
      return Math.abs(card.to[key] - card.pos[key]) < near && Math.abs(card.vel[key]) < near * 12;
    });
  }

  function draw(card) {
    const { x, y, r, s, f, tx, ty } = card.pos;
    const scale = s + Math.abs(Math.sin((f * Math.PI) / 180)) * 0.12;
    card.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -50%) rotate(${r.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    card.inner.style.transform = `rotateX(${tx.toFixed(2)}deg) rotateY(${(f + ty).toFixed(2)}deg)`;
  }

  function snap(card) {
    Object.assign(card.pos, card.to);
    for (const key of KEYS) card.vel[key] = 0;
  }

  function tick(now) {
    owed += Math.min(0.05, (now - last) / 1000);
    last = now;
    for (; owed >= STEP; owed -= STEP) cards.forEach(advance);
    let moving = false;
    for (const card of cards) {
      if (settled(card)) snap(card);
      else moving = true;
      draw(card);
    }
    frame = moving ? requestAnimationFrame(tick) : 0;
  }

  function wake() {
    if (frame || ended) return;
    last = performance.now();
    owed = STEP;
    frame = requestAnimationFrame(tick);
  }

  function spin(rate) {
    for (const el of art) {
      for (const animation of el.getAnimations()) animation.updatePlaybackRate(rate);
    }
  }

  function collect() {
    hands.forEach((hand) => { hand.length = 0; });
    cards.forEach((card, i) => {
      card.mode = 'spring';
      card.wait = 0.001 + i * 0.022;
      card.then = () => {
        card.pos.r -= nearestTurn(card.pos.r, 0);
        Object.assign(card.to, { ...deckPlace, tx: 0, ty: 0, f: nearestTurn(card.pos.f, 180) });
      };
    });
    wake();
  }

  async function riffle() {
    for (let round = 0; round < 2; round++) {
      cards.forEach((card, i) => {
        const side = i % 2 ? 1 : -1;
        card.to.x = deckPlace.x + side * size.w * 0.75;
        card.to.r = deckPlace.r + side * 10;
      });
      wake();
      await later(190);
      if (ended) return;
      cards.forEach((card) => {
        card.to.x = deckPlace.x;
        card.to.r = deckPlace.r;
        raise(card);
      });
      wake();
      await later(170);
      if (ended) return;
    }
  }

  function dealOut() {
    const each = cards.length / hands.length;
    hands.forEach((hand, h) => {
      hand.length = 0;
      for (let i = 0; i < each; i++) hand.push(h * each + i);
    });
    const targets = cards.map((card) => ({ ...card.to }));
    layout();
    cards.forEach((card) => {
      const goal = { ...card.to, f: nearestTurn(card.pos.f, 180) + 180, tx: 0, ty: 0 };
      Object.assign(card.to, targets[card.id]);
      const h = Math.floor(card.id / each);
      const order = (card.id % each) * hands.length + h;
      card.wait = 0.001 + order * 0.085;
      card.then = () => {
        raise(card);
        Object.assign(card.to, goal);
        card.vel.y -= 520;
        card.vel.r += (h ? 1 : -1) * 380;
      };
    });
    wake();
  }

  function place() {
    hands.forEach((hand, h) => {
      const each = cards.length / hands.length;
      hand.length = 0;
      for (let i = 0; i < each; i++) hand.push(h * each + i);
      stackHand(hand);
    });
    layout();
    cards.forEach((card) => {
      card.mode = 'spring';
      Object.assign(card.to, { f: 0, tx: 0, ty: 0 });
      snap(card);
      draw(card);
    });
  }

  async function open() {
    measure();
    if (reduced) {
      place();
      stage.classList.add('hm-ready');
      busy = false;
      return;
    }
    cards.forEach((card) => {
      Object.assign(card.to, { ...deckPlace, f: 180, tx: 0, ty: 0 });
      snap(card);
      draw(card);
    });
    stage.classList.add('hm-ready');
    await later(350);
    if (ended) return;
    measure();
    dealOut();
    await later(1500);
    if (ended) return;
    busy = false;
    layout();
    wake();
  }

  async function redeal() {
    if (busy) return;
    busy = true;
    hovered = null;
    if (held) drop();
    if (reduced) {
      newFaces();
      place();
      busy = false;
      return;
    }
    deck.classList.add('hm-shuffling');
    spin(14);
    collect();
    await later(620);
    if (ended) return;
    await riffle();
    if (ended) return;
    newFaces();
    await later(60);
    if (ended) return;
    deck.classList.remove('hm-shuffling');
    spin(1);
    dealOut();
    await later(1500);
    if (ended) return;
    busy = false;
    layout();
    wake();
  }

  function pointIn(e) {
    const base = stage.getBoundingClientRect();
    return { x: e.clientX - base.left, y: e.clientY - base.top };
  }

  function cardFrom(e) {
    const el = e.target.closest?.('.hm-card');
    return el ? cards[cardElements.indexOf(el)] : null;
  }

  function onDown(e) {
    const card = cardFrom(e);
    if (!card || busy || held || e.button > 0) return;
    e.preventDefault();
    const point = pointIn(e);
    const from = hands.findIndex((hand) => hand.includes(card.id));
    held = {
      card,
      pointer: e.pointerId,
      dx: card.pos.x - point.x,
      dy: card.pos.y - point.y,
      startX: e.clientX,
      startY: e.clientY,
      startedAt: performance.now(),
      moved: false,
      home: from < 0 ? null : { hand: from, index: hands[from].indexOf(card.id) },
    };
    hovered = null;
    release(card);
    gap = held.home;
    card.mode = 'drag';
    Object.assign(card.to, { x: card.pos.x, y: card.pos.y, s: 1.16 });
    raise(card);
    card.el.setPointerCapture(e.pointerId);
    card.el.classList.add('hm-held');
    layout();
    wake();
  }

  function tilt(card, point) {
    const across = clamp((point.x - card.pos.x) / (size.w / 2), -1, 1);
    const down = clamp((point.y - card.pos.y) / (size.h / 2), -1, 1);
    card.to.ty = across * 20;
    card.to.tx = down * -16;
    card.el.style.setProperty('--shine', `${50 + across * 45}%`);
  }

  function onMove(e) {
    const point = pointIn(e);
    if (!held) {
      if (e.pointerType !== 'mouse' || busy || hovered === null) return;
      tilt(cards[hovered], point);
      wake();
      return;
    }
    if (e.pointerId !== held.pointer) return;
    if (Math.hypot(e.clientX - held.startX, e.clientY - held.startY) > 6) held.moved = true;
    const { card } = held;
    card.to.x = clamp(point.x + held.dx, 0, area.w);
    card.to.y = clamp(point.y + held.dy, 0, area.h);
    if (held.moved) {
      gap = handAt(card.to.x, card.to.y);
      layout();
    }
    wake();
  }

  function drop() {
    const { card, moved, home, startedAt } = held;
    const spot = gap;
    held = null;
    gap = null;
    card.el.classList.remove('hm-held');
    Object.assign(card.to, { s: 1, tx: 0, ty: 0 });
    if (!moved) {
      if (home) join(card, home);
      else rest(card);
      if (performance.now() - startedAt < 400) {
        card.to.f = nearestTurn(card.to.f, 0) + (Math.abs(card.to.f % 360) === 180 ? 0 : 180);
        if (!reduced) card.vel.y -= 420;
      }
      wake();
      return;
    }
    const speed = Math.hypot(card.vel.x, card.vel.y);
    if (speed > THROW_SPEED && !reduced) {
      const cap = Math.min(1, MAX_SPEED / speed);
      card.vel.x *= cap;
      card.vel.y *= cap;
      card.vel.r = clamp(card.vel.x * 0.5, -900, 900);
      card.mode = 'free';
      if (speed > TUMBLE_SPEED) card.to.f += card.vel.x < 0 ? -360 : 360;
    } else if (spot) join(card, spot);
    else rest(card);
    layout();
    wake();
  }

  function onUp(e) {
    if (held && e.pointerId === held.pointer) drop();
  }

  function onCancel(e) {
    if (!held || e.pointerId !== held.pointer) return;
    const { card, home } = held;
    held = null;
    gap = null;
    card.el.classList.remove('hm-held');
    Object.assign(card.to, { s: 1, tx: 0, ty: 0 });
    if (home) join(card, home);
    else rest(card);
    wake();
  }

  function onTouchMove(e) {
    if (!held || !e.cancelable) return;
    if (!held.grabbed) {
      const { clientX, clientY } = e.touches[0];
      const atTop = clientY > held.startY && scroller.scrollTop <= 0;
      const across = Math.abs(clientX - held.startX);
      const down = Math.abs(clientY - held.startY);
      held.grabbed = atTop || across > down || performance.now() - held.startedAt > HOLD_MS;
    }
    if (held.grabbed) e.preventDefault();
  }

  function onOver(e) {
    if (e.pointerType !== 'mouse' || busy || held) return;
    const card = cardFrom(e);
    const next = card ? card.id : null;
    if (next === hovered) return;
    if (hovered !== null) Object.assign(cards[hovered].to, { tx: 0, ty: 0, s: 1 });
    hovered = next;
    if (card && !hands.some((hand) => hand.includes(card.id))) card.to.s = 1.07;
    layout();
    wake();
  }

  function onLeave(e) {
    if (e.pointerType === 'mouse' && !stage.contains(e.relatedTarget)) onOver({ pointerType: 'mouse', target: stage });
  }

  let sized = false;
  const resize = new ResizeObserver(() => {
    if (!sized) {
      sized = true;
      return;
    }
    measure();
    if (busy) return;
    const inHands = new Set(hands.flat());
    for (const card of cards) {
      if (inHands.has(card.id) || card.mode !== 'spring') continue;
      rest(card);
    }
    layout();
    wake();
  });
  resize.observe(stage);

  const listeners = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onCancel],
    ['pointerover', onOver],
    ['pointerout', onLeave],
  ];
  for (const [name, handler] of listeners) stage.addEventListener(name, handler);
  stage.addEventListener('touchmove', onTouchMove, { passive: false });
  open();

  return {
    redeal,
    destroy() {
      ended = true;
      timers.forEach(clearTimeout);
      timers = [];
      cancelAnimationFrame(frame);
      resize.disconnect();
      for (const [name, handler] of listeners) stage.removeEventListener(name, handler);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.classList.remove('hm-ready');
      deck.classList.remove('hm-shuffling');
    },
  };
}
