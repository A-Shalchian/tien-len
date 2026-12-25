import { Mesh, MeshStandardMaterial, Plane, PlaneGeometry, Raycaster, Vector2, Vector3 } from 'three';
import { CardScene, FACE_DOWN, UP, ease, jitter } from '../table/CardScene.js';
import { DECKS } from '../hokm/decks.js';
import { RANKS, SUITS, suitColor } from '../hokm/cardArt.js';
import { playSound, buzz } from '../hokm/sound.js';
import { zoomFor } from '../hokm/stage.js';
import { NIGHT, drawCloth } from './cloth.js';
import { cellsFor, HAND, pileSpot, roomFor, spotOf, stageFor } from './stage.js';
import { sideOf } from './rules.js';
import {
  AGAIN_MS, BURY_MS, CARRY_MS, COUNT_MS, DEAL_STEP_MS, GATHER_MS, isSur, isSweep, LAY_STEP_MS, REACH_MS, REST_MS, SHOW_MS, SUR_MS, SWEEP_MS,
} from './timing.js';

const TABLE = new Plane(UP, 0);
const OTHERS = ['right', 'top', 'left'];
const DRAG_STARTS = 12;
const PLAY_DRAG = 56;
const GOLD = ['#ffd98a', '#f0b86a', '#fff6e2', '#43c9a4'];
const FALLEN = ['#ff8a70', '#c4402c', '#fff6e2'];
const TURN_MS = 240;

const order = ({ rank, suit }) => ((RANKS.indexOf(rank) + 1) % 13) * 4 + SUITS.indexOf(suit);
export const sortHand = (cards) => [...cards].sort((a, b) => order(a) - order(b));
const ids = (cards) => cards.map((c) => (c.face ?? c).id).sort().join();

export class PasurScene extends CardScene {
  constructor(canvas, handlers, deck, { watching = false } = {}) {
    super(canvas, handlers, deck);
    this.watching = watching;
    this.you = 0;
    this.players = 2;
    this.room = 8;
    this.drag = null;
    this.aim = null;
    this.centred = false;
    this.lists = { stock: [], mine: [], right: [], top: [], left: [], table: [], hero: [], pile0: [], pile1: [], pile2: [] };
  }

  look() {
    return { background: NIGHT, ground: '#6fb39f', cloth: drawCloth() };
  }

  async init() {
    await super.init();
    if (this.disposed) return;
    this.floor = new Mesh(new PlaneGeometry(90, 60), new MeshStandardMaterial({ color: NIGHT, roughness: 0.95 }));
    this.floor.position.set(0, 0.35, -0.03);
    this.scene.add(this.floor);
    this.wake();
  }

  deckLook() {
    return DECKS[this.deck];
  }

  deckColors() {
    return Object.values(DECKS[this.deck].suits).concat(DECKS[this.deck].trim);
  }

  flipping() {
    return ['stock', ...OTHERS, 'mine', 'table'];
  }

  zoomFor(w, h) {
    return this.watching ? zoomFor(w, h, true) : 1;
  }

  resize() {
    super.resize();
    this.place();
  }

  place() {
    this.stage = stageFor(this.w, this.h, this.players, this.watching);
    const { zone } = this.stage;
    this.grid = cellsFor(zone, this.room, Math.min(132, this.h * 0.2));
    const middle = this.tableAt((zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2);
    this.centre = [middle.x, middle.y];
  }

  tableAt(x, y) {
    this.finder ??= new Raycaster();
    this.finder.setFromCamera(new Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.camera);
    return this.finder.ray.intersectPlane(TABLE, new Vector3()) ?? new Vector3(0, 0.55, 0);
  }

  onSpot(x, y, width, layer, options) {
    const at = this.tableAt(x, y);
    const unit = Math.abs(this.tableAt(x + 50, y).x - this.tableAt(x - 50, y).x) / 100;
    return this.onTable(at.x, at.y, layer, { scale: width * unit, ...options });
  }

  deckAt() {
    return this.centre;
  }

  listOf(p) {
    return spotOf(p, this.you, this.players);
  }

  pileOf(p) {
    return `pile${sideOf(p, this.players)}`;
  }

  cardAt(e) {
    const rect = this.canvas.getBoundingClientRect();
    const point = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    const [hit] = this.raycaster.intersectObjects([...this.lists.mine, ...this.lists.table].map((c) => c.mesh), false);
    return hit?.object.userData.card ?? null;
  }

  listen() {
    this.resizer = new ResizeObserver(() => {
      this.resize();
      this.snapAll();
    });
    this.resizer.observe(this.canvas);
    if (this.watching) return;
    let start = null;
    const inHand = (card) => this.lists.mine.includes(card);
    const down = (e) => {
      if (!e.isPrimary || this.handHeld || this.drag) return;
      const card = this.cardAt(e);
      start = { x: e.clientX, y: e.clientY, card };
      if (card && inHand(card)) this.canvas.setPointerCapture?.(e.pointerId);
    };
    const move = (e) => {
      if (this.handHeld) start = null;
      const dx = start ? e.clientX - start.x : 0;
      const dy = start ? e.clientY - start.y : 0;
      if (start?.card && inHand(start.card)) {
        if (!this.drag && Math.hypot(dx, dy) > DRAG_STARTS && this.handlers.canPlay?.()) this.drag = { card: start.card };
        if (this.drag) {
          Object.assign(this.drag, { dx, dy: Math.min(20, dy) });
          this.followDrag();
        }
        return;
      }
      if (e.pointerType === 'mouse') this.hoverAt(e);
    };
    const drop = (played) => {
      if (played && this.drag.card.face && this.handlers.onTap?.(this.drag.card.face)) this.drag.sent = true;
      else this.letGo();
    };
    const up = (e) => {
      if (!start || this.handHeld) return;
      const { card, y } = start;
      start = null;
      if (this.drag) drop(e.clientY - y < -PLAY_DRAG);
      else if (card?.face && card === this.cardAt(e)) this.handlers[inHand(card) ? 'onTap' : 'onTableCard']?.(card.face);
    };
    const cancel = () => {
      start = null;
      if (this.drag) drop(false);
    };
    const leave = () => {
      this.pointer = null;
      if (this.pointAt(null)) this.layoutHand(140);
    };
    const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel, pointerleave: leave };
    for (const [name, fn] of Object.entries(events)) this.canvas.addEventListener(name, fn);
    this.unlisten = () => {
      for (const [name, fn] of Object.entries(events)) this.canvas.removeEventListener(name, fn);
    };
  }

  canHover(card) {
    return this.lists.mine.includes(card) || Boolean(this.handlers.canTake?.(card.face));
  }

  pointAt(card) {
    const changed = super.pointAt(card);
    if (changed) this.handlers.onHover?.(this.hovered && this.lists.mine.includes(this.hovered) ? this.hovered.face : null);
    return changed;
  }

  letGo() {
    this.drag = null;
    this.layoutHand(260, ease.glide);
  }

  followDrag() {
    const { card } = this.drag;
    const at = this.lists.mine.indexOf(card);
    if (at < 0) return;
    this.stop(card);
    const pose = this.handPose('mine', at, card);
    card.pos.copy(pose.pos);
    card.base.copy(pose.base);
    card.flip = pose.flip;
    card.scale = pose.scale;
    this.apply(card);
    this.wake();
  }

  poseOf(list, i, card) {
    if (list === 'stock') return this.stockPose(i, card);
    if (list === 'table') return this.cellPose(card);
    if (list === 'hero') return this.heroPose(i);
    if (list.startsWith('pile')) return this.pilePose(Number(list[4]), i, card);
    return this.handPose(list, i, card);
  }

  stockPose(i, card) {
    const turn = jitter(card.seed) * 0.012;
    if (this.centred) return this.onTable(...this.centre, i, { turn });
    const { x, y, card: width } = this.stage.stock;
    return this.onSpot(x, y, width, i * 0.6, { turn });
  }

  handPose(list, i, card) {
    const { x, y, card: width, step } = this.stage.hands[list] ?? this.stage.hands.mine;
    const n = this.dealing ? HAND : this.lists[list].length;
    const middle = i - (n - 1) / 2;
    const face = card.face?.rank ? 0 : FACE_DOWN;
    if (list !== 'mine' || this.watching) {
      return this.onScreen(x + middle * step, y + middle * middle * 0.6, width, { lift: 0.1 + i * 0.022, turn: -middle * 0.05, flip: list === 'mine' ? face : FACE_DOWN, bendX: 0.1 });
    }
    const held = this.drag?.card === card;
    const raised = this.selected.has(card.face?.id) ? width * 0.24 : this.hovered === card ? width * 0.11 : 0;
    return this.onScreen(x + middle * step + (held ? this.drag.dx : 0), y - raised + (held ? this.drag.dy : 0) + middle * middle * 1.1, width, {
      lift: 0.1 + i * 0.025 + (held ? 0.8 : 0), turn: -middle * 0.018, bendX: 0.14, flip: face,
    });
  }

  cellPose(card, { z = 0, turn = 0, flip = 0 } = {}) {
    const { x, y } = this.grid.cells[card.slot] ?? this.grid.cells.at(-1);
    const raised = this.aim?.strong.has(card.face?.id) ? 0.2 : 0;
    return this.onSpot(x, y, this.grid.card, 1, { flip, z: z + raised, turn: turn + jitter(card.seed) * 0.035 });
  }

  pilePose(side, i, card) {
    const { x, y, card: width } = this.stage.piles[pileSpot(side, this.you, this.players)];
    return this.onSpot(x, y, width, i * 0.6, { turn: jitter(card.seed) * 0.11 });
  }

  heroPose(i) {
    const n = this.lists.hero.length;
    const width = Math.min(128, this.w * 0.25, this.h * 0.19);
    const step = Math.min(width * 0.66, (Math.min(this.w - 24, 860) - width) / Math.max(1, n - 1));
    const middle = i - (n - 1) / 2;
    const { zone } = this.stage;
    return this.onScreen(this.w / 2 + middle * step, zone.top + (zone.bottom - zone.top) * 0.4 + middle * middle * 1.6, width, { lift: 1.5 + i * 0.03, turn: -middle * 0.035, bendX: 0.12 });
  }

  setSelected(list) {
    this.selected = new Set(list);
    if (this.cards) this.layoutHand(150);
  }

  setAim(aim) {
    const before = this.aim;
    this.aim = aim;
    if (!this.cards) return;
    for (const card of this.lists.table) {
      const id = card.face?.id;
      if (Boolean(before?.strong.has(id)) !== Boolean(aim?.strong.has(id))) this.move(card, this.cellPose(card), { ms: 170, by: ease.glide, light: true });
      const strong = aim?.strong.has(id);
      const soft = aim?.soft.has(id);
      this.fade(card, 'uGlow', strong ? 1 : soft ? 0.38 : 0, 140);
      this.fade(card, 'uDim', aim && !strong && !soft ? 0.95 : 0, 140);
    }
  }

  seat(view) {
    const moved = this.players !== view.players || this.you !== view.you;
    this.you = view.you;
    this.players = view.players;
    if (this.cards && moved) this.place();
  }

  freeSlot() {
    const taken = new Set(this.lists.table.map((c) => c.slot));
    let slot = 0;
    while (taken.has(slot)) slot += 1;
    return slot;
  }

  fitTable() {
    const { table } = this.lists;
    const used = Math.max(-1, ...table.map((c) => c.slot)) + 1;
    const room = used > this.room ? roomFor(used) : Math.min(this.room, roomFor(table.length + 2));
    if (room === this.room) return false;
    this.room = room;
    const stray = table.filter((c) => c.slot >= room);
    for (const card of stray) card.slot = Infinity;
    for (const card of stray) card.slot = this.freeSlot();
    this.place();
    return true;
  }

  settleTable(ms = 380, except = null) {
    return Promise.all(this.lists.table.filter((c) => c !== except).map((card) => this.move(card, this.cellPose(card), { ms, by: ease.inOut })));
  }

  sync(view) {
    this.seat(view);
    const { lists } = this;
    const hand = this.watching ? [] : sortHand(view.hand);
    const counts = Object.fromEntries(OTHERS.map((list) => [list, 0]));
    if (this.watching) counts.mine = 0;
    for (let p = 0; p < view.players; p++) if (this.watching || p !== view.you) counts[this.listOf(p)] = view.counts[p];
    const piles = Array.from({ length: 3 }, (_, side) => view.piles[side] ?? 0);
    const same = (this.watching || ids(lists.mine) === ids(hand)) && ids(lists.table) === ids(view.table) && lists.stock.length === view.stock
      && lists.hero.length === 0 && Object.entries(counts).every(([list, n]) => lists[list].length === n) && piles.every((n, side) => lists[`pile${side}`].length === n);
    if (same && !this.centred) return;
    for (const card of this.cards) {
      this.stop(card);
      this.setFace(card, null);
      card.uniforms.uDim.value = 0;
      card.uniforms.uGlow.value = 0;
    }
    this.centred = false;
    this.dealing = false;
    let next = 0;
    const take = (n) => this.cards.slice(next, next += n);
    for (const list of Object.keys(lists)) lists[list] = [];
    lists.mine = take(hand.length);
    for (const [list, n] of Object.entries(counts)) lists[list] = take(n);
    lists.table = take(view.table.length);
    piles.forEach((n, side) => { lists[`pile${side}`] = take(n); });
    lists.stock = take(52);
    lists.mine.forEach((card, i) => hand[i] && this.setFace(card, hand[i]));
    lists.table.forEach((card, i) => {
      this.setFace(card, view.table[i]);
      card.slot = i;
    });
    this.fitTable();
    this.snapAll();
  }

  async play(events, view) {
    this.seat(view);
    this.playing = true;
    for (const event of events) {
      if (this.disposed) return;
      await this[`on_${event.t}`]?.(event, view);
    }
    this.playing = false;
    if (this.disposed) return;
    this.sync(view);
  }

  async on_shuffle() {
    const { lists } = this;
    this.holdHand();
    this.drag = null;
    this.setSelected([]);
    this.setAim(null);
    const loose = this.cards.filter((c) => !lists.stock.includes(c));
    const deck = [...lists.stock, ...loose];
    for (const list of Object.keys(lists)) lists[list] = [];
    lists.stock = deck;
    this.centred = true;
    this.room = 8;
    this.place();
    for (const card of deck) {
      this.fade(card, 'uGlow', 0);
      this.fade(card, 'uDim', 0);
    }
    playSound('sweep');
    await Promise.all(deck.map((card, i) => this.move(card, this.poseOf('stock', i, card), { ms: 320, by: ease.inOut, arc: loose.includes(card) ? 0.3 : 0 })));
    if (this.disposed) return;
    for (const card of deck) this.setFace(card, null);
    if (!this.calm) await this.riffle(0.74);
    if (this.disposed) return;
    this.centred = false;
    await this.settleList('stock', 300, { by: ease.inOut });
  }

  turnOver(card, delay = 0) {
    return this.move(card, this.cellPose(card), { ms: TURN_MS, delay, by: ease.inOut, arc: 0.55, sound: 'flick' });
  }

  async lay(card, face, delay = 0) {
    this.setFace(card, face);
    await this.move(card, this.cellPose(card, { flip: FACE_DOWN }), { ms: 420, delay, arc: 0.5, twist: 1.2, by: ease.glide, sound: 'flick' });
    if (!this.disposed) await this.turnOver(card);
  }

  async on_table({ cards, again }) {
    const { lists } = this;
    const laid = cards.map((face, i) => {
      const card = lists.stock.pop();
      card.slot = i;
      lists.table.push(card);
      return this.lay(card, face, i * LAY_STEP_MS);
    });
    await Promise.all(laid);
    if (!again || this.disposed) return;
    const until = performance.now() + AGAIN_MS * 0.95;
    this.handlers.onMoment?.({ t: 'again', cards });
    playSound('bury');
    await this.wait(560);
    if (this.disposed) return;
    lists.stock.push(...lists.table);
    lists.table = [];
    playSound('riffle');
    await this.settleList('stock', 380, { by: ease.inOut, arc: 0.1 });
    for (const card of lists.stock) this.setFace(card, null);
    await this.wait(Math.max(0, until - performance.now()));
  }

  async on_bury({ at, card: face }) {
    const until = performance.now() + BURY_MS * 0.96;
    const { lists } = this;
    const jack = lists.table.find((c) => c.slot === at);
    if (!jack) return;
    this.handlers.onMoment?.({ t: 'bury' });
    this.fade(jack, 'uGlow', 1, 160);
    playSound('bury');
    await this.wait(420);
    if (this.disposed) return;
    this.fade(jack, 'uGlow', 0, 300);
    const next = lists.stock.pop();
    next.slot = at;
    lists.table = lists.table.map((c) => (c === jack ? next : c));
    lists.stock.splice(Math.floor(lists.stock.length / 2), 0, jack);
    await this.settleList('stock', 420, { by: ease.inOut, arc: 0.12 });
    if (this.disposed) return;
    this.setFace(jack, null);
    await this.lay(next, face);
    await this.wait(Math.max(0, until - performance.now()));
  }

  async on_deal({ first, hands }) {
    const { lists } = this;
    this.holdHand();
    this.dealing = true;
    const n = this.players;
    const mine = this.watching ? null : sortHand(hands[this.you]);
    const moves = [];
    for (let i = 0; i < n * HAND; i++) {
      const p = (first + i) % n;
      const list = this.listOf(p);
      const card = lists.stock.pop();
      const at = lists[list].push(card) - 1;
      const own = p === this.you && mine;
      this.setFace(card, own ? mine[at] : null);
      moves.push(this.move(card, this.poseOf(list, at, card), {
        ms: 440, delay: i * DEAL_STEP_MS, arc: 0.55, twist: own ? 1.8 : -1.8, by: ease.glide, curl: 0.45, sound: 'flick',
      }));
    }
    await Promise.all(moves);
    this.dealing = false;
    this.releaseHand();
  }

  lift(p, face) {
    const list = this.listOf(p);
    const cards = this.lists[list];
    const card = cards.find((c) => c.face?.id === face.id) ?? cards[Math.floor(cards.length / 2)];
    if (!card) return null;
    this.lists[list] = cards.filter((c) => c !== card);
    if (this.drag?.card === card) this.drag = null;
    if (this.hovered === card) this.pointAt(null);
    this.selected.delete(face.id);
    this.setFace(card, face);
    this.fade(card, 'uDim', 0, 80);
    this.settleList(list, 280, { by: ease.glide, light: true });
    return card;
  }

  async on_play(event) {
    const { p, card: face, taken } = event;
    this.setAim(null);
    const card = this.lift(p, face);
    if (!card) return;
    const twist = p === this.you ? 0.8 : -0.8;
    if (taken.length === 0) {
      card.slot = this.freeSlot();
      this.lists.table.push(card);
      if (this.fitTable()) this.settleTable(380, card);
      playSound('flick');
      await this.move(card, this.cellPose(card), { ms: 380, arc: 0.9, twist, by: ease.slam, curl: -0.4, peak: 1.5 });
      playSound('put');
      this.jolt(0.016);
      return;
    }
    const wanted = new Set(taken.map((c) => c.id));
    const cards = this.lists.table.filter((c) => wanted.has(c.face?.id));
    if (cards.length < taken.length) return;
    if (isSweep(event)) await this.sweep(event, card, cards);
    else await this.capture(event, card, cards, twist);
  }

  async capture(event, card, cards, twist) {
    const until = performance.now() + (REACH_MS + SHOW_MS) * 0.97;
    const { lists } = this;
    const target = cards.reduce((best, c) => (c.slot < best.slot ? c : best));
    card.slot = target.slot;
    for (const c of cards) this.fade(c, 'uGlow', 1, 220);
    playSound('flick');
    const { x, y } = this.grid.cells[target.slot];
    const low = Math.min(y + this.grid.card * 0.34, this.stage.zone.bottom - this.grid.card * 0.5);
    await this.move(card, this.onSpot(x + this.grid.card * 0.2, low, this.grid.card, 8, { flip: 0, z: 0.12, turn: -0.09 }), { ms: REACH_MS, arc: 0.8, twist, by: ease.inOut, curl: -0.3 });
    if (this.disposed) return;
    this.fade(card, 'uGlow', 1, 120);
    playSound('match');
    if (event.sur?.missed) this.handlers.onMoment?.({ t: 'missed', why: event.sur.missed });
    await this.wait(Math.max(0, until - performance.now()));
    if (this.disposed) return;
    lists.table = lists.table.filter((c) => !cards.includes(c));
    if (isSur(event)) await this.sur(event, [card, ...cards]);
    else {
      await this.gather([card, ...cards], this.onSpot(x, y, this.grid.card, 0).pos);
      if (this.disposed) return;
    }
    await this.carry(event.p, [card, ...cards]);
  }

  gather(cards, at) {
    playSound('gather');
    return Promise.all(cards.map((card, i) => this.move(card, this.onTable(at.x + jitter(card.seed) * 0.05, at.y + jitter(card.seed + 3) * 0.05, 8 - Math.min(7, i), {
      flip: 0, z: 0.08, turn: jitter(card.seed + 5) * 0.2, scale: card.scale,
    }), { ms: GATHER_MS, by: ease.inOut })));
  }

  async carry(p, cards) {
    const pile = this.pileOf(p);
    this.lists.hero = [];
    const from = this.lists[pile].push(...cards) - cards.length;
    playSound('sweep');
    const spread = Math.min(18, 110 / cards.length);
    if (this.fitTable()) this.settleTable(CARRY_MS);
    await Promise.all(cards.map((card, i) => {
      this.fade(card, 'uGlow', 0, 260);
      return this.move(card, this.poseOf(pile, from + i, card), { ms: CARRY_MS - 110, delay: i * spread, arc: 0.45, by: ease.inOut });
    }));
    for (const card of cards) this.setFace(card, null);
  }

  async sur({ p, card, sur }, cards) {
    const until = performance.now() + (SUR_MS + GATHER_MS) * 0.96;
    const mine = !this.watching && sideOf(p, this.players) === sideOf(this.you, this.players);
    const good = mine || this.watching;
    this.lists.hero = [...cards].reverse();
    playSound('whoosh');
    const rise = Promise.all(this.lists.hero.map((c, i) => this.move(c, this.poseOf('hero', i, c), { ms: 380, delay: i * 30, by: ease.lift })));
    await this.wait(200);
    if (this.disposed) return;
    this.handlers.onMoment?.({ t: 'sur', p, ...sur });
    playSound(good ? 'sur' : 'sur_lost');
    this.jolt(0.07);
    buzz(mine ? [50, 40, 110] : 60);
    this.burst(new Vector3(...this.centre, 0.9), good ? [...GOLD, suitColor(this.deck, card.suit)] : FALLEN, good ? 150 : 70, good ? 4.4 : 3);
    await rise;
    await this.wait(Math.max(0, until - performance.now()));
  }

  async sweep({ p, card: face, taken }, card, cards) {
    const until = performance.now() + (REACH_MS + SHOW_MS + SWEEP_MS + GATHER_MS) * 0.97;
    const { lists } = this;
    const [cx, cy] = this.centre;
    lists.hero = [card];
    playSound('whoosh');
    await this.move(card, this.poseOf('hero', 0, card), { ms: 380, by: ease.lift });
    if (this.disposed) return;
    this.fade(card, 'uGlow', 1, 120);
    for (const c of cards) this.fade(c, 'uGlow', 0.7, 200);
    await this.wait(240);
    if (this.disposed) return;
    lists.hero = [];
    lists.table = lists.table.filter((c) => !cards.includes(c));
    const { zone } = this.stage;
    const down = this.onSpot((zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2, this.grid.card * 1.12, 14, { flip: 0, z: 0.1, turn: -0.06 });
    await this.move(card, down, { ms: 170, by: ease.slam });
    if (this.disposed) return;
    this.handlers.onMoment?.({ t: 'jack', p, n: taken.length });
    playSound('jack');
    buzz([70, 30, 90]);
    this.jolt(0.12);
    this.burst(new Vector3(cx, cy, 0.4), [...GOLD, suitColor(this.deck, face.suit)], 110, 4.2);
    if (!this.calm) {
      await Promise.all(cards.map((c) => {
        const out = c.pos.clone().sub(new Vector3(cx, cy, 0)).setZ(0).normalize().multiplyScalar(0.16);
        return this.move(c, { ...this.cellPose(c), pos: c.pos.clone().add(out).setZ(0.28) }, { ms: 170, by: ease.out });
      }));
    }
    if (this.disposed) return;
    playSound('gather');
    await Promise.all(cards.map((c, i) => this.move(c, this.onTable(cx + jitter(c.seed) * 0.09, cy + jitter(c.seed + 3) * 0.09, Math.min(12, i + 1), {
      flip: 0, turn: jitter(c.seed + 5) * 0.4, scale: c.scale,
    }), { ms: 360, delay: Math.min(160, i * 26), by: ease.inOut, arc: 0.25, twist: 1.1 })));
    await this.wait(Math.max(0, until - performance.now()));
    if (!this.disposed) await this.carry(p, [card, ...cards]);
  }

  async on_rest({ p, cards }) {
    const until = performance.now() + (REST_MS - CARRY_MS) * 0.96;
    const wanted = new Set(cards.map((c) => c.id));
    const rest = this.lists.table.filter((c) => wanted.has(c.face?.id));
    if (rest.length === 0) return;
    this.handlers.onMoment?.({ t: 'rest', p, n: rest.length });
    for (const card of rest) this.fade(card, 'uGlow', 0.8, 200);
    await this.wait(420);
    if (this.disposed) return;
    this.lists.table = this.lists.table.filter((c) => !rest.includes(c));
    await this.gather(rest, new Vector3(...this.centre, 0));
    await this.wait(Math.max(0, until - performance.now()));
    if (!this.disposed) await this.carry(p, rest);
  }

  async on_hand() {
    await this.wait(COUNT_MS * 0.8);
  }

  party() {
    for (const side of [-1, 0, 1]) this.burst(this.tableAt(this.w * (0.5 + side * 0.3), this.h * 0.35).setZ(1), GOLD, 60, 4);
  }
}
