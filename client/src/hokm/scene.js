import { Vector3 } from 'three';
import { drawTable, suitColor, SUITS, RANKS } from './cardArt.js';
import { DECKS } from './decks.js';
import { orderHand } from './layout.js';
import { aceStepMs, isReseated, DEAL_STEP_MS, REST_STEP_MS, SPY_MS, TEAM_DEAL_STEP_MS, WEAK_HAND_MS } from './timing.js';
import { teamOf } from './seats.js';
import { playSound, buzz } from './sound.js';
import { CardScene, CARD_H, DECK, FACE_DOWN, ease, jitter, shuffled, turned } from '../table/CardScene.js';

const STOCK = [-0.62, 0.62];
const DISCARD = [0.72, 0.62];
const TEAM_HANDS = ['mine', 'right', 'theirs', 'left'];
const TEAM_TRICK = [[0, -0.14], [0.92, 0.48], [0, 1.12], [-0.92, 0.48]];
const ACE_ROW = 9;
const TEAM_ACES = [[-0.5, -1.35], [1.3, 0.9], [-0.5, 2.25], [-1.6, 0.9]];
const CORNER_CONTROLS = 245;
const TOOLS_TOP = 56;
const GOLD = ['#e9b44c', '#ffe2a0', '#2fb5aa'];
const PARTY = ['#e9b44c', '#2fb5aa', '#c0202c', '#fdf8ec', '#3f7fd0'];

const sortCards = (a, b) => SUITS.indexOf(a.face.suit) - SUITS.indexOf(b.face.suit) || RANKS.indexOf(b.face.rank) - RANKS.indexOf(a.face.rank);

export class HokmScene extends CardScene {
  constructor(canvas, handlers, deck, hokmAt) {
    super(canvas, handlers, deck);
    this.hokmAt = hokmAt;
    this.trump = null;
    this.legal = null;
    this.locked = new Set();
    this.you = 0;
    this.players = 2;
    this.spent = false;
    this.open = false;
    this.watching = false;
    this.lists = { stock: [], discard: [], mine: [], theirs: [], right: [], left: [], peek: [], next: [], trick: [], wonMine: [], wonTheirs: [], shown: [] };
  }

  look() {
    return { background: '#071631', ground: '#8fa9d0', cloth: drawTable() };
  }

  deckLook() {
    return DECKS[this.deck];
  }

  deckColors() {
    return Object.values(DECKS[this.deck].suits).concat(DECKS[this.deck].trim);
  }

  flipping() {
    return ['stock', 'theirs', 'right', 'left', 'mine', 'peek', 'next', 'trick'];
  }

  listen() {
    this.resizer = new ResizeObserver(() => {
      this.resize();
      this.snapAll();
    });
    this.resizer.observe(this.canvas);
    let start = null;
    const down = (e) => {
      start = { x: e.clientX, y: e.clientY, at: performance.now() };
    };
    const up = (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const quick = performance.now() - start.at < 700;
      start = null;
      if (this.lists.peek.length > 0 && quick && Math.abs(dy) > 45 && Math.abs(dy) > Math.abs(dx)) {
        this.handlers.onSwipe?.(dy > 0);
        return;
      }
      const card = this.cardAt(e);
      if (card && Math.abs(dy) < 60) this.handlers.onTap?.(card.face);
    };
    const move = (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hoverAt(e);
    };
    const leave = () => {
      this.pointer = null;
    };
    this.canvas.addEventListener('pointerdown', down);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerleave', leave);
    this.unlisten = () => {
      this.canvas.removeEventListener('pointerdown', down);
      this.canvas.removeEventListener('pointerup', up);
      this.canvas.removeEventListener('pointermove', move);
      this.canvas.removeEventListener('pointerleave', leave);
    };
  }

  canHover(card) {
    return !this.legal || this.legal.has(card.face?.id);
  }

  seatFrom(p) {
    const at = (seat) => this.from?.[seat] ?? seat;
    return (at(p) - at(this.you) + this.players) % this.players;
  }

  handOf(p) {
    if (this.players === 4) return TEAM_HANDS[this.seatFrom(p)];
    return p === this.you ? 'mine' : 'theirs';
  }

  poseOf(list, i, card) {
    const n = this.lists[list].length;
    if (list === 'stock') {
      const [x, y] = this.stockMoved ? STOCK : DECK;
      return this.onTable(x, y, i, { turn: jitter(card.seed) * 0.012 });
    }
    if (list === 'discard') {
      if (this.spent) return this.onTable(-this.halfWidth - 3, 1, i);
      return this.onTable(DISCARD[0] + jitter(i) * 0.05, DISCARD[1] + jitter(i + 60) * 0.05, i, { turn: jitter(i + 9) * 0.22 });
    }
    if (list === 'mine') return this.handPose(i, n, card);
    if (list === 'theirs') return this.theirPose(i, n);
    if (list === 'right' || list === 'left') return this.sidePose(i, n, list === 'right' ? 1 : -1);
    if (list === 'peek') return this.peekPose(Boolean(card.face), this.lists.next.length > 0 ? -1 : 0, Boolean(card.face) && !card.face.rank);
    if (list === 'next') return this.peekPose(true, 1);
    if (list === 'trick') return this.trickPose(card.owner, i);
    if (list === 'wonMine' || list === 'wonTheirs') {
      const mine = list === 'wonMine';
      if (this.players === 4) return this.wonPose(card, i);
      const x = (this.halfWidth > 3.4 ? 3 : this.halfWidth - 0.5) * (mine ? 1 : -1);
      const trick = Math.floor(i / 2);
      return this.onTable(x, (mine ? -0.55 : 1.5) + trick * 0.07 * (mine ? 1 : -1), i, { turn: Math.PI / 2 + jitter(trick) * 0.08, scale: 0.62 });
    }
    return this.acePose(card, i);
  }

  handPose(i, n, card) {
    const portrait = this.w < 700;
    const rows = portrait && n > 7 ? 2 : 1;
    const perRow = rows === 2 ? Math.ceil(n / 2) : n;
    const row = rows === 2 && i >= perRow ? 1 : 0;
    const count = rows === 1 ? n : row === 0 ? perRow : n - perRow;
    const at = row === 0 ? i : i - perRow;
    const width = portrait ? Math.min(this.w * (rows === 2 ? 0.2 : 0.23), this.h * 0.125) : Math.min(96, this.h * 0.15);
    const betweenSides = this.players === 4 && !portrait && this.h < 500;
    const room = betweenSides ? Math.min(this.w * 0.72, 860) - 84 : this.w - 20;
    const step = Math.min(width * (n <= 6 ? 0.8 : 0.72), (room - width) / Math.max(1, count - 1));
    const middle = at - (count - 1) / 2;
    const reach = (count - 1) / 2;
    const tight = !portrait && this.w / 2 - reach * step - width / 2 < CORNER_CONTROLS;
    const curve = tight ? 0.4 : rows === 2 ? 0.7 : 1.4;
    const gap = tight ? TOOLS_TOP + curve * reach * reach : this.bottomGap();
    const y = this.h - gap - (width * CARD_H) / 2 - (rows === 2 && row === 0 ? width * 0.86 : 0) + middle * middle * curve;
    const raised = this.selected.has(card.face?.id) ? width * 0.32 : this.hovered === card ? width * 0.14 : 0;
    return this.onScreen(this.w / 2 + middle * step, y - raised, width, {
      lift: 0.1 + row * 0.35 + at * 0.025, turn: -middle * 0.022, bendX: 0.16, flip: card.face?.rank ? 0 : FACE_DOWN,
    });
  }

  bottomGap() {
    return this.w < 700 ? 58 : 34;
  }

  theirPose(i, n) {
    const width = this.w < 700 ? Math.min(46, this.w * 0.12) : 52;
    const middle = i - (n - 1) / 2;
    const step = Math.min(width * 0.46, (this.w * (this.players === 4 ? 0.42 : 0.62)) / Math.max(1, n));
    return this.onScreen(this.w / 2 + middle * step, this.topGap() + width * 0.7 - middle * middle * 0.35, width, {
      lift: i * 0.02, turn: middle * 0.035, flip: FACE_DOWN, bendX: -0.1,
    });
  }

  sidePose(i, n, side) {
    const wide = this.w >= 700;
    const width = wide ? 48 : 38;
    const step = Math.min(width * 0.34, (this.h * 0.2) / Math.max(1, n));
    const middle = i - (n - 1) / 2;
    const x = this.w / 2 + side * (wide ? Math.min(this.w * 0.36, 430) : this.w / 2 - 6);
    return this.onScreen(x, this.h * this.sideAt() + middle * step, width, {
      lift: i * 0.02, turn: side * (Math.PI / 2 + middle * 0.03), flip: FACE_DOWN, bendX: -0.1,
    });
  }

  sideAt() {
    return this.h < 500 ? 0.5 : 0.41;
  }

  wonPose(card, i) {
    const out = this.halfWidth + 3;
    const [x, y] = [[0, -7], [out, 0.4], [0, 9], [-out, 0.4]][card.wonBy ?? 0];
    return this.onTable(x, y, i, { scale: 0.62 });
  }

  topGap() {
    if (this.players === 4 && this.h < 500) return 20;
    return this.h < 620 ? 74 : 104;
  }

  peekPose(mine, side = 0, dark = false) {
    if (mine) {
      const width = Math.min(side ? 140 : 168, this.h * 0.2, side ? this.w * 0.36 : Infinity);
      const buttons = this.w < 700 ? 64 + Math.min(this.w * 0.46, this.h * 0.29) : 60 + Math.min(150, this.h * 0.24);
      const lowest = this.h - buttons - 66 - (width * CARD_H) / 2;
      return this.onScreen(this.w / 2 + side * width * 0.54, Math.min(this.h * 0.44, lowest), width, { lift: 1.4 - side * 0.05, flip: dark ? FACE_DOWN : 0 });
    }
    return this.onScreen(this.w / 2, this.topGap() + 96, 62, { lift: 0.8, flip: FACE_DOWN });
  }

  trickPose(owner, i) {
    if (this.players === 4) {
      const [x, y] = TEAM_TRICK[this.seatFrom(owner)];
      return this.onTable(x, y, i * 4, { flip: 0, turn: jitter(owner + 5) * 0.07, scale: 0.98 });
    }
    const mine = owner === this.you;
    return this.onTable(mine ? 0.2 : -0.2, mine ? -0.18 : 0.98, i * 4, { flip: 0, turn: mine ? -0.07 : 0.09, scale: 1.12 });
  }

  acePose(card, i) {
    if (this.players === 4) {
      const [x, y] = TEAM_ACES[this.seatFrom(card.owner)];
      const onLeft = this.seatFrom(card.owner) === 3;
      const along = (card.pile % ACE_ROW) * (this.seatFrom(card.owner) === 1 ? -0.1 : 0.1);
      const down = Math.floor(card.pile / ACE_ROW) * 0.22;
      if (card.starred) return this.onTable(x + (onLeft ? 0.35 : 0), y, i, { flip: 0, z: 0.1, scale: 0.98 });
      return this.onTable(x + along, y - down, i, { flip: 0, turn: jitter(i) * 0.06, scale: 0.8 });
    }
    const mine = card.owner === this.you;
    const k = Math.floor(i / 2);
    return this.onTable((k % 9 - 2) * 0.28, (mine ? -1.35 : 2.25) - Math.floor(k / 9) * 0.3, i, { flip: 0, turn: jitter(i) * 0.06 });
  }

  arrange(cards) {
    if (cards.some((card) => !card.face?.rank)) return cards;
    return orderHand([...cards].sort(sortCards), this.trump, this.hokmAt, (card) => card.face);
  }

  restack() {
    const moved = TEAM_HANDS.filter((list) => {
      const cards = this.arrange(this.lists[list]);
      const same = cards.every((card, i) => card === this.lists[list][i]);
      this.lists[list] = cards;
      return !same;
    });
    if (moved.length === 0) return null;
    playSound('flick');
    return Promise.all(moved.map((list) => this.settleList(list, 420, { by: ease.inOut, arc: 0.12 })));
  }

  setHokmAt(place) {
    this.hokmAt = place;
    if (this.cards && !this.playing) this.restack();
  }

  setSelected(ids) {
    this.selected = new Set(ids);
    this.layoutHand(170);
  }

  setLegal(ids) {
    this.legal = ids ? new Set(ids) : null;
    for (const card of this.cards || []) {
      const out = this.locked.has(card.face?.id) || (this.legal && !this.legal.has(card.face?.id));
      this.fade(card, 'uDim', out && this.lists.mine.includes(card) ? 1 : 0);
    }
  }

  setLocked(ids) {
    this.locked = new Set(ids);
    this.setLegal(this.legal);
  }

  sync(view, force = false) {
    this.seat(view);
    const us = teamOf(view.you);
    const { lists } = this;
    const drawing = view.phase === 'draw';
    const shown = view.next ? 1 : 0;
    const piles = view.piles ?? view.tricks;
    this.setLocked(view.locked ?? []);
    const wanted = {
      stock: view.stock - shown, next: shown, discard: view.discards, mine: view.counts[view.you], theirs: 0, right: 0, left: 0,
      peek: drawing ? 1 : 0, trick: view.trick.length, wonMine: piles[us] * this.players, wonTheirs: piles[1 - us] * this.players, shown: 0,
    };
    view.counts.forEach((count, p) => { wanted[this.handOf(p)] = count; });
    this.trump = view.trump;
    const known = view.hands ? view.hands.map((hand, p) => [this.handOf(p), hand]) : view.hand ? [['mine', view.hand]] : [];
    const hands = known.map(([list, hand]) => [list, orderHand(hand, view.trump, this.hokmAt)]);
    const faces = (cards) => cards.map((c) => c.face?.id).join();
    const matches = Object.entries(wanted).every(([list, n]) => lists[list].length === n)
      && hands.every(([list, hand]) => faces(lists[list]) === hand.map((c) => c.id).join());
    if (matches && !force) return;
    for (const card of this.cards) {
      this.stop(card);
      this.setFace(card, null);
    }
    this.stockMoved = this.players === 2;
    this.spent = view.stock === 0 && !drawing;
    let next = 0;
    for (const [list, n] of Object.entries(wanted)) {
      lists[list] = this.cards.slice(next, next + n);
      next += n;
    }
    for (const [list, hand] of hands) lists[list].forEach((card, i) => this.setFace(card, hand[i]));
    lists.trick.forEach((card, i) => {
      card.owner = view.trick[i].p;
      this.setFace(card, view.trick[i].card);
    });
    this.drawer = view.turn;
    if (view.drawn) this.setFace(lists.peek[0], view.drawn);
    if (view.next) this.setFace(lists.next[0], view.next);
    this.snapAll();
  }

  seat(view) {
    this.you = view.you;
    this.players = view.counts.length;
  }

  async play(events, view) {
    this.seat(view);
    this.setSelected([]);
    this.setLegal(null);
    this.playing = true;
    this.from = events.find((e) => e.t === 'mate')?.from ?? null;
    for (let i = 0; i < events.length; i++) {
      if (this.disposed) return;
      await this[`on_${events[i].t}`]?.(events[i], events[i + 1]);
    }
    this.playing = false;
    this.from = null;
    if (!this.disposed) this.restack();
    if (!this.disposed) this.sync(view);
  }

  async on_shuffle({ weak }) {
    const { lists } = this;
    if (weak) {
      this.handlers.onEffect?.({ t: 'weak', weak });
      playSound('pop');
      await this.wait(WEAK_HAND_MS);
    }
    const loose = this.cards.filter((c) => !lists.stock.includes(c));
    const order = [...lists.stock, ...loose];
    for (const list of Object.keys(lists)) lists[list] = [];
    lists.stock = order;
    this.stockMoved = false;
    this.spent = false;
    this.trump = null;
    for (const card of order) {
      card.owner = null;
      card.starred = false;
      this.fade(card, 'uGlow', 0);
      this.fade(card, 'uDim', 0);
    }
    if (loose.length > 0) playSound('sweep');
    await Promise.all(order.map((card, i) => this.move(card, this.poseOf('stock', i, card), { ms: 300, by: ease.inOut, arc: loose.includes(card) ? 0.3 : 0 })));
    for (const card of order) this.setFace(card, null);
    if (this.calm) return;
    if (!weak) await this.riffle(1);
    await this.riffle(weak ? 0.7 : 0.8);
  }

  async on_ace(e) {
    const personAt = (seat) => this.from?.indexOf(seat) ?? seat;
    await this.dealShown(e.cards, (i) => personAt((e.first + i) % this.players));
    const ace = this.lists.shown.at(-1);
    this.handlers.onEffect?.({ t: 'hakem', p: e.hakem });
    playSound('hakem');
    buzz(40);
    this.fade(ace, 'uGlow', 1, 300);
    await this.move(ace, this.heroPose(), { ms: 480, by: ease.lift, spin: Math.PI * 2 });
    this.burst(new Vector3(0, 0.3, 1.2), GOLD, 90, 3.6);
    this.jolt(0.05);
    await this.wait(1150);
  }

  heroPose(side = 0) {
    const width = Math.min(side ? 150 : 190, this.w * (side ? 0.36 : 0.46), this.h * 0.24);
    return this.onScreen(this.w / 2 + side * width * 0.56, this.h * 0.46, width, { lift: side > 0 ? 1.7 : 1.6, turn: -side * 0.07 });
  }

  dealShown(faces, ownerOf) {
    const step = aceStepMs(faces.length);
    const { shown, stock } = this.lists;
    return Promise.all(faces.map((face, i) => {
      const card = stock.pop();
      card.owner = ownerOf(i);
      card.pile = shown.filter((c) => c.owner === card.owner).length;
      shown.push(card);
      this.setFace(card, face);
      return this.move(card, this.poseOf('shown', shown.length - 1, card), { ms: 330, delay: i * step, arc: 0.7, twist: jitter(i) * 1.8, by: ease.glide, curl: 0.5, sound: 'flick' });
    }));
  }

  async on_mate(e) {
    const { shown } = this.lists;
    const crown = shown.at(-1);
    if (!crown) return;
    crown.starred = true;
    this.handlers.onDraw?.('mate');
    for (const card of shown) if (card !== crown && card.owner === e.hakem) this.fade(card, 'uDim', 1, 300);
    await this.move(crown, this.poseOf('shown', shown.length - 1, crown), { ms: 420, by: ease.inOut, sound: 'flick' });
    await this.wait(280);
    const inDraw = [1, 2, 3].map((k) => e.from.indexOf((e.from[e.hakem] + k) % 4));
    await this.dealShown(e.cards, (i) => inDraw[i % 3]);
    const ace = shown.at(-1);
    ace.starred = true;
    this.fade(ace, 'uGlow', 1, 300);
    this.handlers.onDraw?.('teams');
    playSound('mate');
    buzz(40);
    await Promise.all([
      this.move(crown, this.heroPose(-1), { ms: 480, by: ease.lift }),
      this.move(ace, this.heroPose(1), { ms: 480, by: ease.lift, spin: Math.PI * 2 }),
    ]);
    this.burst(new Vector3(0, 0.3, 1.2), PARTY, 110, 3.8);
    this.jolt(0.05);
    await this.wait(1650);
    const reseated = isReseated(e);
    this.from = null;
    this.handlers.onDraw?.('seated');
    if (reseated) playSound('sweep');
    await this.settleList('shown', reseated ? 750 : 380, { by: ease.inOut, arc: 0.35 });
    if (reseated) await this.wait(300);
    this.handlers.onDraw?.('done');
  }

  async on_deal(e) {
    this.holdHand();
    const teams = this.players === 4;
    const hands = e.hands.map((hand, p) => hand || (teams && p === this.you ? Array.from({ length: 5 }, (_, i) => ({ id: `down${i}` })) : []));
    const taken = [0, 0, 0, 0];
    const moves = [];
    const dealt = Array.from({ length: teams ? 20 : 12 }, (_, i) => ({ p: (e.first + i) % this.players, card: this.lists.stock.pop() }));
    for (let p = 0; p < this.players; p++) this.lists[this.handOf(p)] = dealt.filter((d) => d.p === p).map((d) => d.card);
    dealt.forEach(({ p, card }, i) => {
      const k = taken[p]++;
      const own = p === this.you;
      this.setFace(card, hands[p][k] ?? null);
      moves.push(this.move(card, this.poseOf(this.handOf(p), k, card), {
        ms: 430, delay: i * (teams ? TEAM_DEAL_STEP_MS : DEAL_STEP_MS), arc: 0.5, twist: own ? 1.8 : -1.8, by: ease.glide, curl: 0.45, sound: 'flick',
      }));
    });
    await Promise.all(moves);
    this.releaseHand();
    if (teams) return;
    this.stockMoved = true;
    await this.settleList('stock', 320, { by: ease.inOut });
  }

  async on_rest(e) {
    this.holdHand();
    const { lists } = this;
    const dealt = Array.from({ length: 32 }, (_, i) => ({ p: (e.first + i) % 4, card: lists.stock.pop() }));
    const held = new Set(TEAM_HANDS.flatMap((list) => lists[list]));
    e.hands.forEach((hand, p) => {
      const list = this.handOf(p);
      const got = dealt.filter((d) => d.p === p).map((d) => d.card);
      if (!hand) {
        lists[list].push(...got);
        return;
      }
      const known = new Map(lists[list].filter((c) => c.face?.rank).map((c) => [c.face.id, c]));
      const fresh = [...(known.size > 0 ? [] : lists[list]), ...got];
      lists[list] = orderHand(hand, this.trump, this.hokmAt).map((face) => {
        const card = known.get(face.id) || fresh.shift();
        this.setFace(card, face);
        return card;
      });
    });
    const at = new Map(dealt.map(({ card }, i) => [card, i * REST_STEP_MS]));
    await Promise.all(['mine', 'right', 'theirs', 'left'].flatMap((list) => lists[list].map((card, i) => this.move(card, this.poseOf(list, i, card), {
      ms: 430, delay: at.get(card) ?? 0, arc: held.has(card) ? 0.2 : 0.5, by: held.has(card) ? ease.inOut : ease.glide, sound: at.has(card) ? 'flick' : null,
    }))));
    this.releaseHand();
  }

  toDiscard(card, options = {}) {
    this.lists.discard.push(card);
    const pose = this.poseOf('discard', this.lists.discard.length - 1, card);
    return this.move(card, pose, { ms: 360, arc: 0.45, twist: 2.6, by: ease.glide, curl: 0.4, sound: 'flick', ...options }).then(() => {
      if (this.lists.discard.includes(card)) this.setFace(card, null);
    });
  }

  async on_keep(e) {
    const list = this.handOf(e.p);
    const tossed = e.tossed && new Set(e.tossed.map((c) => c.id));
    const out = this.lists[list].filter((card, i) => (tossed ? tossed.has(card.face?.id) : i % 2 === 0));
    this.lists[list] = this.lists[list].filter((card) => !out.includes(card));
    await Promise.all([...out.map((card, i) => this.toDiscard(card, { delay: i * 90 })), this.settleList(list, 380, { by: ease.glide })]);
  }

  async on_trump(e) {
    this.handlers.onEffect?.({ t: 'trump', p: e.p, suit: e.suit });
    playSound('trump');
    buzz(30);
    this.trump = e.suit;
    await this.wait(240);
    this.restack();
    this.burst(new Vector3(0, 0.4, 0.6), [suitColor(this.deck, e.suit), '#e9b44c', '#fdf8ec'], 80, 3.4);
    this.jolt(0.05);
    await this.wait(1050);
  }

  async on_peek(e) {
    const card = this.lists.stock.pop();
    if (!card) return;
    this.drawer = e.p;
    this.lists.peek = [card];
    this.setFace(card, e.card || (e.dark && e.p === this.you ? { id: 'blind' } : null));
    if (e.next) this.showNext(e.next);
    await this.move(card, this.poseOf('peek', 0, card), { ms: 370, arc: 0.4, curl: -0.4, sound: 'flick', by: ease.glide });
  }

  showNext(face) {
    const card = this.lists.stock.pop();
    if (!card) return null;
    this.lists.next = [card];
    this.setFace(card, face);
    return this.move(card, this.poseOf('next', 0, card), { ms: 370, delay: 50, arc: 0.4, curl: -0.4, by: ease.glide });
  }

  async on_draw(e) {
    const [first] = this.lists.peek;
    this.lists.peek = [];
    const ahead = this.lists.next.pop();
    const second = ahead || this.lists.stock.pop();
    if (!first || !second) return;
    const list = this.handOf(e.p);
    if (!e.next) {
      const [kept, thrown] = e.take ? [first, second] : [second, first];
      this.lists[list].push(kept);
      await Promise.all([
        this.settleList(list, 340, { by: ease.glide }),
        this.toDiscard(thrown, { delay: e.take ? 200 : 0 }),
      ]);
      return;
    }
    const intoHand = (card) => {
      this.lists[list] = this.arrange([...this.lists[list], card]);
      playSound('flick');
      return this.settleList(list, 330, { by: ease.glide });
    };
    if (e.first) this.setFace(first, e.first);
    this.setFace(second, e.next);
    if (ahead) {
      await Promise.all(e.take ? [intoHand(first), this.toDiscard(second)] : [this.toDiscard(first), intoHand(second)]);
      return;
    }
    const leaving = e.take ? intoHand(first) : this.toDiscard(first);
    await this.wait(130);
    await this.move(second, this.peekPose(true), { ms: 290, arc: 0.35, by: ease.glide, sound: 'flick' });
    await this.wait(e.take ? 430 : 380);
    await Promise.all([leaving, e.take ? this.toDiscard(second) : intoHand(second)]);
  }

  async on_arrange() {
    playSound('sweep');
    this.spent = true;
    await this.settleList('discard', 520, { by: ease.inOut, arc: 0.2 });
  }

  async on_play(e, next) {
    const mine = e.p === this.you;
    const list = this.handOf(e.p);
    const cards = this.lists[list];
    const card = cards.find((c) => c.face?.id === (e.slot || e.card.id)) || cards[Math.floor(cards.length / 2)];
    if (!card) return;
    this.lists[list] = cards.filter((c) => c !== card);
    this.hovered = null;
    card.owner = e.p;
    this.lists.trick.push(card);
    this.setFace(card, e.card);
    this.fade(card, 'uDim', 0, 80);
    const cut = next?.t === 'trick' && next.cut;
    playSound('flick');
    this.settleList(list, 260, { by: ease.glide });
    await this.move(card, this.poseOf('trick', this.lists.trick.length - 1, card), {
      ms: cut ? 400 : 320, arc: cut ? 2.2 : 0.9, spin: cut ? Math.PI * 2 : 0, twist: cut ? 0 : mine ? 0.8 : -0.8, by: ease.slam, curl: -0.5, peak: 1.5,
    });
    playSound(cut ? 'cut' : 'slam');
    this.jolt(cut ? 0.14 : 0.03);
    if (!cut) return;
    buzz([20, 30, 40]);
    this.burst(card.pos.clone().setZ(0.2), [suitColor(this.deck, e.card.suit), '#e9b44c', '#fdf8ec'], 60, 3);
  }

  async on_trick(e) {
    const pile = teamOf(e.winner) === teamOf(this.you) ? 'wonMine' : 'wonTheirs';
    const best = this.lists.trick.find((c) => c.owner === e.winner);
    if (best) this.fade(best, 'uGlow', 0.8, 160);
    await this.wait(560);
    const cards = this.lists.trick;
    this.lists.trick = [];
    playSound('sweep');
    if (e.worth > 1) {
      playSound('coins');
      this.burst(new Vector3(0, 0.4, 0.5), GOLD, 90, 3.8);
      this.jolt(0.05);
    }
    await Promise.all(cards.map((card, i) => {
      card.wonBy = this.seatFrom(e.winner);
      this.lists[pile].push(card);
      this.fade(card, 'uGlow', 0, 260);
      return this.move(card, this.poseOf(pile, this.lists[pile].length - 1, card), { ms: 400, delay: i * 60, arc: 0.5, by: ease.inOut });
    }));
    for (const card of cards) this.setFace(card, null);
  }

  async on_hand(e) {
    const won = this.watching || e.winner === teamOf(this.you);
    this.handlers.onEffect?.(e);
    playSound(won ? 'win' : 'lose');
    if (won) {
      buzz([30, 50, 30, 50, 80]);
      this.burst(new Vector3(-0.9, 0.4, 0.8), PARTY, 100, 4);
      this.burst(new Vector3(0.9, 0.4, 0.8), PARTY, 100, 4);
    }
    if (e.kot) {
      this.jolt(0.16);
      for (let i = 0; won && i < 3; i++) {
        await this.wait(330);
        this.burst(new Vector3(jitter(i + 3) * 1.4, 0.6 + jitter(i) * 0.8, 0.8), PARTY, 60, 4);
      }
      await this.wait(won ? 860 : 1850);
      return;
    }
    await this.wait(550);
  }

  announce(e) {
    this.handlers.onEffect?.({ t: 'power', id: e.t, p: e.p });
    playSound(`power_${e.t}`);
    buzz(30);
  }

  async on_spy(e) {
    this.announce(e);
    if (!e.hand) {
      const list = this.handOf(1 - e.p);
      await this.wait(500);
      await Promise.all(this.lists[list].map(async (card, i) => {
        const pose = this.poseOf(list, i, card);
        const up = { ...pose, pos: pose.pos.clone().add(new Vector3(0, 0.14, 0)) };
        await this.move(card, up, { ms: 170, delay: i * 45, by: ease.inOut });
        await this.move(card, pose, { ms: 220, by: ease.inOut });
      }));
      return;
    }
    const cards = [...this.lists.theirs];
    cards.forEach((card, i) => this.setFace(card, e.hand[i]));
    await Promise.all(cards.map((card, i) => this.move(card, this.spreadPose(i, cards.length), { ms: 420, delay: i * 26, by: ease.lift, curl: -0.3, sound: 'flick' })));
    await new Promise((done) => {
      const end = this.now() + SPY_MS;
      this.tweens.add({ done, step: (now) => now >= end });
      this.wake();
    });
    playSound('sweep');
    await this.settleList('theirs', 380, { by: ease.inOut });
    cards.forEach((card) => this.setFace(card, null));
  }

  spreadPose(i, n) {
    const perRow = n > 7 && this.w < 700 ? Math.ceil(n / 2) : n;
    const row = Math.floor(i / perRow);
    const count = row === 0 ? perRow : n - perRow;
    const width = Math.min(86, this.h * 0.12);
    const step = Math.min(width * 0.86, (this.w - width - 24) / Math.max(1, count - 1));
    const top = this.h < 500 ? 0.42 : 0.4;
    return this.onScreen(this.w / 2 + ((i % perRow) - (count - 1) / 2) * step, this.h * top + row * width * 1.18, width, { lift: 1.6 + row * 0.12 + (i % perRow) * 0.02 });
  }

  async on_swap(e) {
    this.announce(e);
    const { lists } = this;
    const random = (list) => list[Math.floor(Math.random() * list.length)];
    const lost = e.lost ?? e.cards?.[this.you];
    const gained = e.gained ?? e.cards?.[1 - this.you];
    const held = (list, face) => lists[list].find((c) => face && c.face?.id === face.id) || random(lists[list]);
    const out = held('mine', lost);
    const into = held('theirs', gained);
    if (!out || !into) return;
    const slot = out.face;
    lists.mine = lists.mine.filter((c) => c !== out);
    const side = this.w * 0.17;
    const width = Math.min(120, this.h * 0.16);
    this.fade(out, 'uGlow', 0.7, 200);
    await this.wait(350);
    this.setFace(into, gained || null);
    await Promise.all([
      this.move(out, this.onScreen(this.w / 2 - side, this.h * 0.43, width, { lift: 1.6, flip: lost ? 0 : FACE_DOWN }), { ms: 420, twist: -2.6, by: ease.glide, sound: 'flick' }),
      this.move(into, this.onScreen(this.w / 2 + side, this.h * 0.43, width, { lift: 1.7, flip: gained ? 0 : FACE_DOWN }), { ms: 420, twist: 2.6, by: ease.glide, sound: 'flick' }),
    ]);
    await this.wait(750);
    this.fade(out, 'uGlow', 0, 200);
    lists.theirs = this.arrange(lists.theirs.map((c) => (c === into ? out : c)));
    if (gained) lists.mine = this.arrange([...lists.mine, into]);
    else if (!slot) lists.mine = [...lists.mine, into];
    else {
      this.setFace(into, slot);
      lists.mine = [...lists.mine, into].sort((a, b) => Number(a.face.id.slice(3)) - Number(b.face.id.slice(3)));
    }
    playSound('sweep');
    await Promise.all([this.settleList('mine', 420, { by: ease.inOut }), this.settleList('theirs', 420, { by: ease.inOut })]);
    if (!e.cards) this.setFace(out, null);
  }

  async on_hurry(e) {
    this.announce(e);
    for (let i = 0; i < 4; i++) {
      this.jolt(0.03);
      await this.wait(210);
    }
  }

  async on_fog(e) {
    this.announce(e);
    await this.wait(200);
    if (this.open) return;
    await this.blur(e.p === this.you ? 'theirs' : 'mine', 420);
  }

  async on_mist(e) {
    playSound('riffle');
    await this.blur(e.p === this.you ? 'mine' : 'theirs', 200);
  }

  async blur(list, ms) {
    const cards = shuffled(this.lists[list]);
    const y = list === 'mine' ? this.h * 0.8 : this.topGap() + 40;
    const width = list === 'mine' ? 76 : 48;
    await Promise.all(cards.map((card, i) => this.move(card, this.onScreen(this.w / 2, y, width, { lift: 0.3 + i * 0.02, flip: FACE_DOWN }), { ms, delay: i * 10, by: ease.inOut })));
    this.lists[list] = cards;
    if (list === 'mine') cards.forEach((card, i) => this.setFace(card, { id: `fog${i}` }));
    playSound('riffle');
    await this.settleList(list, ms, { by: ease.lift, twist: 1.2 });
  }

  tradePose(i, n, shown) {
    const width = Math.min(120, this.h * 0.16);
    return this.onScreen(this.w / 2 + (i - (n - 1) / 2) * width * 1.1, this.h * 0.43, width, { lift: 1.6 + i * 0.05, flip: shown ? 0 : FACE_DOWN });
  }

  async trade(e, lost, got) {
    this.announce(e);
    const { lists } = this;
    const shown = Boolean(got[0]);
    const list = this.handOf(e.p);
    const out = shown ? lists[list].filter((c) => lost.some((face) => face.id === c.face?.id)) : shuffled(lists[list]).slice(0, e.t === 'reroll' ? 2 : 1);
    const into = lists.discard.splice(-out.length);
    if (into.length < out.length) return;
    lists[list] = lists[list].filter((c) => !out.includes(c));
    into.forEach((card, i) => {
      this.setFace(card, got[i] || null);
      this.fade(card, 'uGlow', 0.6, 250);
    });
    await Promise.all([
      ...out.map((card, i) => this.toDiscard(card, { ms: 460, delay: i * 80, ...(e.t === 'reroll' && { spin: Math.PI * 4, twist: 0 }) })),
      ...into.map((card, i) => this.move(card, this.tradePose(i, into.length, shown), { ms: 480, delay: 160 + i * 90, by: ease.lift, ...(e.t === 'reroll' ? { spin: Math.PI * 4 } : { twist: -2.6 }), sound: 'flick' })),
    ]);
    await this.wait(shown ? 520 : 200);
    into.forEach((card) => this.fade(card, 'uGlow', 0, 200));
    lists[list].push(...into);
    lists[list] = this.arrange(lists[list]);
    playSound('sweep');
    await this.settleList(list, 360, { by: ease.inOut });
  }

  on_rescue(e) {
    return this.trade(e, [e.lost], [e.got]);
  }

  on_reroll(e) {
    return this.trade(e, e.lost ?? [], e.got ?? []);
  }

  async on_foresee(e) {
    this.announce(e);
    const top = this.lists.stock.slice(-6);
    top.forEach((card) => this.fade(card, 'uGlow', 0.7, 200));
    await Promise.all(top.map(async (card, i) => {
      const pose = this.poseOf('stock', this.lists.stock.indexOf(card), card);
      const up = { ...pose, pos: pose.pos.clone().add(new Vector3((i - 2.5) * 0.16, 0.12, 0.35)) };
      await this.move(card, up, { ms: 260, delay: i * 30, by: ease.glide });
      await this.move(card, pose, { ms: 240, by: ease.inOut });
    }));
    top.forEach((card) => this.fade(card, 'uGlow', 0, 200));
    if (!e.next) return;
    const [peek] = this.lists.peek;
    const shown = this.showNext(e.next);
    playSound('flick');
    await Promise.all([shown, peek && this.move(peek, this.poseOf('peek', 0, peek), { ms: 300, by: ease.glide })]);
  }

  async on_blind(e) {
    this.announce(e);
    const deck = this.lists.stock;
    deck.forEach((card) => this.fade(card, 'uDim', 1, 260));
    await Promise.all(deck.map((card, i) => this.move(card, { ...this.poseOf('stock', i, card), base: turned(Math.PI + jitter(card.seed) * 0.012) }, { ms: 520, delay: (i % 8) * 12, by: ease.inOut, arc: 0.5 })));
    this.jolt(0.04);
    await this.wait(300);
    deck.forEach((card, i) => {
      this.fade(card, 'uDim', 0, 300);
      card.base = this.poseOf('stock', i, card).base;
    });
  }

  async on_chain(e) {
    this.announce(e);
    const mine = e.p !== this.you;
    const list = mine ? 'mine' : 'theirs';
    const known = new Set(e.cards?.map((c) => c.id));
    const caught = known.size > 0 ? this.lists[list].filter((c) => known.has(c.face?.id)) : shuffled(this.lists[list]).slice(0, 2);
    await Promise.all(caught.map(async (card, i) => {
      const pose = this.poseOf(list, this.lists[list].indexOf(card), card);
      const up = { ...pose, pos: pose.pos.clone().add(new Vector3(0, mine ? 0.2 : -0.2, 0.05)) };
      await this.move(card, up, { ms: 200, delay: i * 110, by: ease.glide });
      for (const side of [1, -1, 1]) await this.move(card, { ...up, base: up.base.clone().multiply(turned(side * 0.12)) }, { ms: 80 });
      this.fade(card, 'uDim', 1, 160);
      await this.move(card, pose, { ms: 200, by: ease.slam });
      this.jolt(0.05);
    }));
    if (!mine || this.watching) {
      await this.wait(200);
      caught.forEach((card) => this.fade(card, 'uDim', 0, 260));
    }
  }

  async on_double(e) {
    this.announce(e);
    await this.wait(260);
    this.burst(new Vector3(0, 0.4, 0.5), GOLD, 70, 3.2);
    this.jolt(0.05);
    await this.wait(750);
  }

  async on_clear(e) {
    if (e.p !== this.you || !e.hand) return;
    const hand = orderHand(e.hand, this.trump, this.hokmAt);
    this.lists.mine.forEach((card, i) => this.setFace(card, hand[i]));
    playSound('sweep');
    await this.settleList('mine', 420, { by: ease.inOut });
  }
}
