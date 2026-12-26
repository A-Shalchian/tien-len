import { CARDS } from './rules.js';
import { RATIO, paintBack, paintFace } from './faces.js';

const STEP = 1 / 120;
const PAD = 5;
const MOVED = 7;
const MAX_CARD = 124;
const KEYS = ['x', 'y', 'r', 's', 'f'];
const FINE = { s: true, f: true };
const SOFT = { x: [250, 27], y: [250, 27], r: [190, 20], s: [320, 28], f: [260, 30] };
const CALM = { x: [1500, 78], y: [1500, 78], r: [1500, 78], s: [1500, 78], f: [1500, 78] };
const DEAL_GAP = 0.022;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function held(i) {
  const pull = 1500 / (1 + i * 0.35);
  return { ...SOFT, x: [pull, 1.85 * Math.sqrt(pull)], y: [pull, 1.85 * Math.sqrt(pull)] };
}
const HELD = Array.from({ length: 13 }, (_, i) => held(i));

export function createTable({ layout, stage, elements, slots, marker, cursor, trail, calm, onMove, onTap, onRefuse, onFly }) {
  const cards = Object.fromEntries(layout.ids.map((id, i) => [id, {
    id,
    el: elements[i],
    face: elements[i].firstElementChild,
    back: elements[i].children[1] ?? null,
    hidden: null,
    down: false,
    pos: { x: 0, y: 0, r: 0, s: 1, f: 0 },
    vel: { x: 0, y: 0, r: 0, s: 0, f: 0 },
    to: { x: 0, y: 0, r: 0, s: 1, f: 0 },
    goal: null,
    wait: 0,
    place: null,
    base: 0,
    hold: -1,
  }]));
  const all = Object.values(cards);
  const size = { w: 0, h: 0, gap: 0, left: 0, top: 0, W: 0, H: 0 };
  let state = null;
  let deck = null;
  let drag = null;
  let locked = true;
  let lifted = 1000;
  let frame = 0;
  let last = 0;
  let owed = 0;
  let party = null;
  let ended = false;
  let hintTimer = 0;
  const timers = new Set();

  const later = (ms) => new Promise((resolve) => {
    const id = setTimeout(() => {
      timers.delete(id);
      resolve(!ended);
    }, ms);
    timers.add(id);
  });

  const columnX = (i) => size.left + i * (size.w + size.gap);
  const wanted = () => Math.max(size.w * 0.55, Math.min(27, size.w * 0.64));
  const at = {
    size,
    pad: PAD,
    columnX,
    get wanted() { return wanted(); },
    stepOf: (count) => (count > 1 ? Math.min(wanted(), (size.H - size.top - size.h - PAD) / (count - 1)) : wanted()),
    onTop: (y) => y < (PAD + size.h + size.top) / 2,
  };

  const isDown = (card) => (card.back && (card.down || !layout.faceOf(card.id)) ? 1 : 0);

  function measure() {
    size.W = stage.clientWidth;
    size.H = stage.clientHeight;
    size.w = Math.floor(Math.min((size.W - PAD * 2) / (layout.across + 0.08 * (layout.across - 1)), size.H / 7.6, MAX_CARD) * 2) / 2;
    size.h = size.w * RATIO;
    size.gap = Math.min(size.w * 0.18, (size.W - PAD * 2 - size.w * layout.across) / (layout.across - 1));
    size.left = (size.W - size.w * layout.across - size.gap * (layout.across - 1)) / 2;
    size.top = PAD + size.h + Math.max(8, size.w * 0.2);
    stage.style.setProperty('--card-w', `${size.w}px`);
    stage.style.setProperty('--card-h', `${size.h}px`);
    layout.slots(at).forEach(({ x, y }, i) => { slots[i].style.transform = `translate(${x}px, ${y}px)`; });
  }

  function paintCard(card) {
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(size.w * ratio);
    const h = Math.round(size.h * ratio);
    for (const canvas of [card.face, card.back]) if (canvas && (canvas.width !== w || canvas.height !== h)) Object.assign(canvas, { width: w, height: h });
    const face = layout.faceOf(card.id);
    if (face) paintFace(card.face, face, deck);
  }

  function paint() {
    all.forEach(paintCard);
    const [first, ...others] = all.map((card) => card.back).filter(Boolean);
    if (!first) return;
    paintBack(first, deck);
    for (const back of others) {
      const ctx = back.getContext('2d');
      ctx.clearRect(0, 0, back.width, back.height);
      ctx.drawImage(first, 0, 0);
    }
  }

  const targets = (next) => layout.targets(next, at);

  function lift(card) {
    lifted += 1;
    card.el.style.zIndex = lifted;
  }

  function draw(card) {
    const { x, y, r, s, f } = card.pos;
    let wide = s;
    if (card.back) {
      const hidden = f > 0.5;
      if (card.hidden !== hidden) {
        card.hidden = hidden;
        card.el.classList.toggle('sol-down', hidden);
      }
      wide *= Math.max(0.02, Math.abs(Math.cos(Math.PI * f)));
    }
    card.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(2)}deg) scale(${wide.toFixed(4)}, ${s.toFixed(4)})`;
  }

  function advance(card) {
    if (card.goal) {
      card.wait -= STEP;
      if (card.wait <= 0) {
        const { moved, ...goal } = card.goal;
        Object.assign(card.to, goal);
        card.goal = null;
        if (moved) {
          lift(card);
          onFly?.(card.id, card.place);
        }
      }
    }
    if (card.hold >= 0 && !calm) card.to.r = clamp(card.vel.x * 0.006, -9, 9);
    const springs = calm ? CALM : card.hold >= 0 ? HELD[card.hold] : SOFT;
    for (const key of KEYS) {
      const [stiffness, damping] = springs[key];
      card.vel[key] += (stiffness * (card.to[key] - card.pos[key]) - damping * card.vel[key]) * STEP;
      card.pos[key] += card.vel[key] * STEP;
    }
  }

  const still = (card) => !card.goal && card.hold < 0
    && KEYS.every((key) => Math.abs(card.to[key] - card.pos[key]) < (FINE[key] ? 0.002 : 0.1) && Math.abs(card.vel[key]) < (FINE[key] ? 0.02 : 2));

  function rest(card) {
    Object.assign(card.pos, card.to);
    for (const key of KEYS) card.vel[key] = 0;
  }

  function tick(now) {
    owed += Math.min(0.05, (now - last) / 1000);
    last = now;
    const moving = all.filter((card) => !still(card));
    for (; owed >= STEP; owed -= STEP) moving.forEach(advance);
    for (const card of moving) {
      if (still(card)) rest(card);
      draw(card);
    }
    if (moving.length) {
      frame = requestAnimationFrame(tick);
      return;
    }
    frame = 0;
    lifted = 1000;
    for (const card of all) card.el.style.zIndex = card.base;
  }

  function wake() {
    if (frame || ended) return;
    last = performance.now();
    owed = STEP;
    frame = requestAnimationFrame(tick);
  }

  function letGo() {
    if (!drag) return;
    for (const card of drag.cards) {
      card.hold = -1;
      card.el.classList.remove('sol-held');
      Object.assign(card.to, { r: 0, s: 1 });
    }
    marker.classList.remove('sol-on');
    drag = null;
  }

  function show(next, { order = [], gap = 0.07, wait = 0 } = {}) {
    letGo();
    clearHint();
    const found = targets(next);
    state = next;
    const queue = [...order];
    const start = (card) => {
      const turn = queue.indexOf(card.id);
      return turn < 0 ? 0 : wait + turn * gap;
    };
    for (const card of [...all].sort((a, b) => found[a.id].base - found[b.id].base)) {
      const { place, base, x, y, down = false } = found[card.id];
      const moved = card.place !== place || Boolean(card.goal?.moved);
      card.place = place;
      card.base = base;
      card.down = down;
      const f = isDown(card);
      const delay = start(card);
      card.goal = null;
      if (delay > 0) {
        card.goal = { x, y, r: 0, s: 1, f, moved };
        card.wait = delay;
      } else {
        Object.assign(card.to, { x, y, r: 0, s: 1, f });
        if (moved) lift(card);
      }
    }
    wake();
  }

  function setAt(next) {
    const found = targets(next);
    state = next;
    for (const card of all) {
      const { place, base, x, y, down = false } = found[card.id];
      Object.assign(card, { place, base, down, goal: null });
      Object.assign(card.to, { x, y, r: 0, s: 1, f: isDown(card) });
      rest(card);
      card.el.style.zIndex = base;
      draw(card);
    }
  }

  async function dealOut(next, fresh, gathered = () => {}) {
    locked = true;
    if (calm) {
      gathered();
      setAt(next);
      locked = false;
      return true;
    }
    const pile = { x: size.W / 2 - size.w / 2, y: size.H + size.h * 0.4, r: 0, s: 1 };
    const away = (card) => Object.assign(card.to, pile, { f: card.back ? 1 : 0 });
    if (fresh) {
      for (const card of all) {
        away(card);
        rest(card);
        draw(card);
      }
    } else {
      all.forEach(away);
      wake();
      if (!(await later(380))) return false;
    }
    gathered();
    all.forEach((card) => { card.place = null; });
    const order = layout.dealOrder(next);
    show(next, { order, gap: DEAL_GAP, wait: 0.05 });
    const alive = await later(1000 * (DEAL_GAP * order.length + 0.3));
    locked = false;
    return alive;
  }

  function pointIn(e) {
    const box = stage.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  const columnAt = (x) => clamp(Math.round((x - size.left - size.w / 2) / (size.w + size.gap)), 0, layout.across - 1);

  function hit({ x, y }) {
    const i = columnAt(x);
    if (Math.abs(x - columnX(i) - size.w / 2) > size.w * 0.75) return null;
    return layout.hit(state, at, i, y, x);
  }

  function under() {
    const { from, n, cards: [first] } = drag;
    const { x, y } = first.to;
    const wide = (left) => Math.max(0, size.w - Math.abs(x - left)) / size.w;
    const places = layout.places(y < size.top - size.h * 0.45).map(([place, i]) => [place, wide(columnX(i))]);
    const near = places.filter(([, share]) => share > 0.22).sort((a, b) => b[1] - a[1]);
    const legal = near.find(([to]) => layout.canMove(state, { from, to, n }));
    if (legal) return { to: legal[0], legal: true };
    const free = near.length ? layout.instead(state, near[0][0], drag) : null;
    if (free) return { to: free, legal: true };
    const other = near.find(([place]) => place !== from);
    return other ? { to: other[0], legal: false } : null;
  }

  function place(element, to, card) {
    const { x, y } = layout.resting(state, at, to, card);
    element.style.transform = `translate(${x}px, ${y}px)`;
  }

  function onDown(e) {
    if (party) {
      endParty();
      return;
    }
    if (locked || drag || e.button > 0) return;
    const found = hit(pointIn(e));
    if (!found) return;
    e.preventDefault();
    const group = [...layout.cardsAt(state, found.from, found.n)].map((id) => cards[id]);
    drag = { ...found, cards: group, pointer: e.pointerId, start: pointIn(e), moved: false };
    stage.setPointerCapture(e.pointerId);
  }

  function pickUp() {
    drag.moved = true;
    clearHint();
    drag.offsets = drag.cards.map(({ to }) => ({ x: to.x - drag.start.x, y: to.y - drag.start.y }));
    drag.cards.forEach((card, i) => {
      card.goal = null;
      card.hold = i;
      card.to.s = calm ? 1 : 1.06;
      card.el.classList.add('sol-held');
      lift(card);
    });
    onFly?.(null, 'lift');
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const point = pointIn(e);
    if (!drag.moved) {
      if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < MOVED) return;
      if (!drag.loose) return;
      pickUp();
    }
    drag.cards.forEach((card, i) => {
      card.to.x = clamp(point.x, 0, size.W) + drag.offsets[i].x;
      card.to.y = clamp(point.y, -20, size.H + 40) + drag.offsets[i].y;
    });
    const over = under();
    marker.classList.toggle('sol-on', Boolean(over?.legal));
    if (over?.legal) place(marker, over.to, drag.cards[0].id);
    wake();
  }

  function putBack() {
    const found = targets(state);
    for (const card of drag.cards) Object.assign(card.to, { x: found[card.id].x, y: found[card.id].y });
    letGo();
    wake();
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const { from, n, moved, loose, tap } = drag;
    if (!moved) {
      drag = null;
      if (loose || tap) onTap(from, n);
      else onRefuse({ from, n, covered: true });
      return;
    }
    const over = under();
    if (over?.legal) {
      onMove({ from, to: over.to, n });
      return;
    }
    putBack();
    if (over) onRefuse({ from, to: over.to, n });
  }

  function onCancel(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (drag.moved) putBack();
    else drag = null;
  }

  function nudge(ids) {
    if (calm) return;
    for (const id of ids) cards[id].vel.x += 260;
    wake();
  }

  function clearHint() {
    clearTimeout(hintTimer);
    marker.classList.remove('sol-on', 'sol-hint-to');
    for (const card of all) card.el.classList.remove('sol-hint');
  }

  function hint({ from, to, n }) {
    clearHint();
    const ids = layout.cardsAt(state, from, n);
    for (const id of ids) cards[id].el.classList.add('sol-hint');
    place(marker, to, ids[0]);
    marker.classList.add('sol-on', 'sol-hint-to');
    hintTimer = setTimeout(clearHint, 3200);
  }

  function point(spot) {
    cursor.classList.toggle('sol-on', Boolean(spot));
    if (!spot) return;
    cursor.classList.toggle('sol-picked', Boolean(spot.picked));
    const { x, y } = layout.cursor(state, at, spot);
    cursor.style.transform = `translate(${x}px, ${y}px)`;
  }

  function endParty() {
    if (!party) return;
    cancelAnimationFrame(party.frame);
    for (const { card } of party.flying) card.el.classList.add('sol-gone');
    party = null;
    trail.classList.add('sol-faded');
  }

  function celebrate() {
    if (calm || ended) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    Object.assign(trail, { width: Math.round(size.W * ratio), height: Math.round(size.H * ratio) });
    trail.classList.remove('sol-faded');
    const ctx = trail.getContext('2d');
    ctx.scale(ratio, ratio);
    const speed = clamp(size.W / 700, 0.6, 1.5);
    const fall = 1500 * clamp(size.H / 700, 0.6, 1.4);
    const floor = size.H - size.h;
    const waiting = [];
    for (let rank = 13; rank >= 1; rank--) for (let suit = 0; suit < 4; suit++) waiting.push(CARDS[(rank - 1) * 4 + suit]);
    const flying = [];
    let next = 0;
    let before = performance.now();
    party = { frame: 0, flying };
    const stamp = (flier) => {
      const { x, y } = flier.card.pos;
      flier.stamped = { x, y };
      ctx.drawImage(flier.card.face, x, y, size.w, size.h);
      ctx.beginPath();
      ctx.roundRect(x, y, size.w, size.h, size.w * 0.1);
      ctx.stroke();
    };
    cancelAnimationFrame(frame);
    frame = 0;
    all.forEach(rest);
    ctx.strokeStyle = 'rgba(20, 30, 14, 0.7)';
    ctx.lineWidth = 1;
    const run = (now) => {
      const passed = Math.min(0.034, (now - before) / 1000);
      before = now;
      next -= passed;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-passed * 2.6)})`;
      ctx.fillRect(0, 0, size.W, size.H);
      ctx.globalCompositeOperation = 'source-over';
      if (next <= 0 && waiting.length) {
        next = 0.12;
        const card = cards[layout.cardFor(waiting.shift())];
        const side = Math.random() < 0.68 ? -1 : 1;
        lift(card);
        flying.push({ card, vx: side * (130 + Math.random() * 330) * speed, vy: -Math.random() * 360, stamped: { ...card.pos } });
      }
      for (let i = flying.length - 1; i >= 0; i--) {
        const flier = flying[i];
        const { pos, el } = flier.card;
        for (let part = 0; part < 4; part++) {
          flier.vy += (fall * passed) / 4;
          pos.x += (flier.vx * passed) / 4;
          pos.y += (flier.vy * passed) / 4;
          if (pos.y > floor && flier.vy > 0) {
            pos.y = floor;
            flier.vy *= -0.8;
          }
          if (Math.hypot(pos.x - flier.stamped.x, pos.y - flier.stamped.y) > size.w * 0.24) stamp(flier);
        }
        Object.assign(flier.card.to, pos);
        draw(flier.card);
        if (pos.x < -size.w || pos.x > size.W) {
          el.classList.add('sol-gone');
          flying.splice(i, 1);
        }
      }
      if (waiting.length || flying.length) party.frame = requestAnimationFrame(run);
      else endParty();
    };
    party.frame = requestAnimationFrame(run);
  }

  function tidy() {
    endParty();
    trail.classList.add('sol-faded');
    for (const card of all) card.el.classList.remove('sol-gone');
  }

  const resize = new ResizeObserver(() => {
    if (!state || (stage.clientWidth === size.W && stage.clientHeight === size.H)) return;
    if (drag?.moved) putBack();
    drag = null;
    endParty();
    measure();
    paint();
    setAt(state);
    clearHint();
    point(null);
  });
  resize.observe(stage);

  const listeners = [['pointerdown', onDown], ['pointermove', onPointerMove], ['pointerup', onUp], ['pointercancel', onCancel]];
  for (const [name, handler] of listeners) stage.addEventListener(name, handler);

  return {
    setDeck(id) {
      deck = id;
      if (!size.w) measure();
      paint();
    },
    setAt(next) {
      setAt(next);
      locked = false;
    },
    lock(on) {
      locked = on;
    },
    get locked() {
      return locked;
    },
    learn(ids) {
      for (const card of ids.map((id) => cards[id])) {
        paintCard(card);
        const f = isDown(card);
        if (card.goal) card.goal.f = f;
        else card.to.f = f;
      }
      wake();
    },
    dealOut,
    show,
    hint,
    clearHint,
    nudge,
    point,
    celebrate,
    tidy,
    destroy() {
      ended = true;
      cancelAnimationFrame(frame);
      endParty();
      clearTimeout(hintTimer);
      timers.forEach(clearTimeout);
      resize.disconnect();
      for (const [name, handler] of listeners) stage.removeEventListener(name, handler);
    },
  };
}
