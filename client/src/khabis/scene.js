import { CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial, DoubleSide, Plane, PlaneGeometry, Raycaster, SRGBColorSpace, Shape, ShapeGeometry, Vector2, Vector3 } from 'three';
import { CARD_H, CORNER, CardScene, FACE_DOWN, UP, ease, jitter } from '../table/CardScene.js';
import { playSound, buzz } from '../hokm/sound.js';
import { zoomFor } from '../hokm/stage.js';
import { DECKS } from '../hokm/decks.js';
import { CLOTH, drawCloth, drawRing } from './art.js';
import { SPECIAL_RANKS, deckCount } from './options.js';
import { fanSpot, handSpot, seatAt, stageFor } from './stage.js';
import { sortHand } from './views.js';
import { TAKE_STEP_MS, dealStepMs, drawStepMs, eventMs } from './timing.js';

const TABLE = new Plane(UP, 0);
const FIRE = ['#ff6b2c', '#ffd75e', '#e0342b', '#fff3cf'];
const GOLD = ['#ffd75e', '#f2a03d', '#fff3cf', '#c26bdc'];
const RING_CALM = new Color('#f2a03d');
const RING_HOT = new Color('#ff4a2e');
const PILE_SEEN = 9;
const DRAG_STARTS = 12;
const READ_MS = 480;
const PLAY_DRAG = 60;
const HALO = 0.055;
const HALO_COLOR = '#ffd23f';
const LEGAL_UP = 0.2;
const FROM = { bottom: [0, -1], lowLeft: [-0.9, -0.4], lowRight: [0.9, -0.4], left: [-1, 0], topLeft: [-0.7, 0.7], top: [0, 1], topRight: [0.7, 0.7], right: [1, 0] };

function haloShape() {
  const w = 0.5 + HALO;
  const h = CARD_H / 2 + HALO;
  const r = CORNER + HALO;
  const shape = new Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0);
  shape.lineTo(w, h - r);
  shape.absarc(w - r, h - r, r, 0, Math.PI / 2);
  shape.lineTo(-w + r, h);
  shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(-w, -h + r);
  shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  return shape;
}

export class KhabisScene extends CardScene {
  constructor(canvas, handlers, { deck, players, options, base = 0, watching = false }) {
    super(canvas, handlers, deck);
    this.players = players;
    this.base = base;
    this.watching = watching;
    this.pool = deckCount(players, options) * 52;
    this.legal = null;
    this.picked = null;
    this.drag = null;
    this.open = false;
    this.dir = 1;
    this.turn = null;
    this.places = ['mine', ...Array.from({ length: players - 1 }, (_, i) => `seat${i + 1}`)];
    this.lists = { stock: [], pile: [], hero: [], ...Object.fromEntries(this.places.map((list) => [list, []])) };
  }

  look() {
    return { background: CLOTH.night, ground: CLOTH.ground, cloth: drawCloth() };
  }

  deckLook() {
    return DECKS[this.deck];
  }

  deckColors() {
    return Object.values(DECKS[this.deck].suits).concat(DECKS[this.deck].trim);
  }

  flipping() {
    return ['stock', 'pile', ...this.places];
  }

  async init() {
    await super.init();
    if (this.disposed) return;
    const floor = new Mesh(new PlaneGeometry(90, 60), new MeshStandardMaterial({ color: CLOTH.night, roughness: 0.95 }));
    floor.position.set(0, 0.35, -0.03);
    const map = new CanvasTexture(drawRing());
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    this.ring = new Mesh(new PlaneGeometry(3.2, 3.2), new MeshBasicMaterial({ map, color: RING_CALM, transparent: true, opacity: 0.55, depthWrite: false, side: DoubleSide }));
    this.scene.add(floor, this.ring);
    const outline = new ShapeGeometry(haloShape(), 6);
    const gold = new MeshBasicMaterial({ color: HALO_COLOR, side: DoubleSide });
    for (const card of this.cards) {
      card.halo = new Mesh(outline, gold);
      card.halo.visible = false;
      card.mesh.add(card.halo);
    }
    this.placeRing();
    this.wake();
  }

  zoomFor(w, h) {
    return this.watching ? zoomFor(w, h, true) : 1;
  }

  resize() {
    super.resize();
    this.stage = stageFor(this.w, this.h, this.players, this.watching);
    const { centre, zone, free } = this.stage;
    const at = this.tableAt(centre.x, centre.y);
    const unit = Math.abs(this.tableAt(centre.x, centre.y - 40).y - this.tableAt(centre.x, centre.y + 40).y) / 80;
    const across = Math.abs(this.tableAt(centre.x + 40, centre.y).x - at.x) / 40;
    this.scaleOf = Math.max(0.5, Math.min(1.3, ((zone.bottom - zone.top) * unit) / 3.1, (free * across) / 2.75));
    this.centre = at;
    this.stockAt = [at.x - 0.6 * this.scaleOf, at.y];
    this.pileAt = [at.x + 0.48 * this.scaleOf, at.y];
    this.placeRing();
    this.handlers.onPlace?.({ stock: this.pixel(this.stockAt), pile: this.pixel(this.pileAt), card: this.scaleOf / across, centre });
  }

  pixel([x, y]) {
    const spot = new Vector3(x, y, 0).project(this.camera);
    return { x: ((spot.x + 1) / 2) * this.w, y: ((1 - spot.y) / 2) * this.h };
  }

  placeRing() {
    if (!this.ring) return;
    this.ring.position.set(this.centre.x, this.centre.y, 0.001);
    this.ring.scale.set(this.scaleOf * this.dir, this.scaleOf, 1);
  }

  tableAt(x, y) {
    this.finder ??= new Raycaster();
    this.finder.setFromCamera(new Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.camera);
    return this.finder.ray.intersectPlane(TABLE, new Vector3()) ?? new Vector3(0, 0.55, 0);
  }

  deckAt() {
    return [this.centre.x, this.centre.y];
  }

  listOf(p) {
    return this.places[seatAt(p, this.base, this.players)];
  }

  seatOf(p) {
    return this.stage.seats[seatAt(p, this.base, this.players)];
  }

  holds(list) {
    return this.places.includes(list);
  }

  listen() {
    this.resizer = new ResizeObserver(() => {
      this.resize();
      this.snapAll();
    });
    this.resizer.observe(this.canvas);
    if (this.watching) return;
    let start = null;
    const lift = (card) => {
      if (this.pointAt(card)) {
        if (card) playSound('flick');
        this.layoutHand(130);
      }
    };
    const down = (e) => {
      if (!e.isPrimary || this.handHeld) return;
      const card = this.cardAt(e);
      if (!card) {
        if (this.pointAt(null)) this.layoutHand(140);
        if (this.isOnStock(e)) this.handlers.onStock?.();
        return;
      }
      start = { x: e.clientX, y: e.clientY, at: performance.now(), card, slid: false };
      this.canvas.setPointerCapture?.(e.pointerId);
      lift(card);
    };
    const move = (e) => {
      if (this.handHeld) start = null;
      if (!start) {
        if (e.pointerType === 'mouse') this.hoverAt(e);
        return;
      }
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (this.drag) {
        Object.assign(this.drag, { dx, dy: Math.min(20, dy) });
        this.followDrag();
        return;
      }
      if (Math.hypot(dx, dy) < DRAG_STARTS) return;
      if (!start.slid && dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.1) {
        this.drag = { card: start.card, dx, dy };
        this.followDrag();
        return;
      }
      start.slid = true;
      const over = this.cardAt(e);
      if (over) {
        start.card = over;
        lift(over);
      }
    };
    const finish = (e, dropped) => {
      if (!start) return;
      const { card, slid, y, at } = start;
      const held = this.drag;
      const dy = e.clientY - y;
      start = null;
      this.drag = null;
      const thrown = held && !dropped && (dy < -PLAY_DRAG || (performance.now() - at < 260 && dy < -30));
      const read = !held && e.pointerType !== 'mouse' && performance.now() - at > READ_MS && SPECIAL_RANKS.includes(card.face?.rank);
      const tapped = !held && !slid && !dropped && !read;
      const done = (thrown || tapped) && card.face && this.handlers.onPlay?.(card.face, thrown);
      if (e.pointerType !== 'mouse' && !slid && !read) this.pointAt(null);
      if (!done) this.layoutHand(240);
    };
    const leave = () => {
      this.pointer = null;
      if (!start && this.pointAt(null)) this.layoutHand(140);
    };
    const events = { pointerdown: down, pointermove: move, pointerup: (e) => finish(e, false), pointercancel: (e) => finish(e, true), pointerleave: leave };
    for (const [name, fn] of Object.entries(events)) this.canvas.addEventListener(name, fn);
    this.unlisten = () => {
      for (const [name, fn] of Object.entries(events)) this.canvas.removeEventListener(name, fn);
    };
  }

  isOnStock({ clientX, clientY }) {
    const rect = this.canvas.getBoundingClientRect();
    const at = this.tableAt(clientX - rect.left, clientY - rect.top);
    return Math.abs(at.x - this.stockAt[0]) < 0.55 * this.scaleOf && Math.abs(at.y - this.stockAt[1]) < 0.8 * this.scaleOf;
  }

  followDrag() {
    const { card } = this.drag;
    const i = this.lists.mine.indexOf(card);
    if (i < 0) return;
    this.stop(card);
    const pose = this.poseOf('mine', i, card);
    card.pos.copy(pose.pos);
    card.base.copy(pose.base);
    this.apply(card);
    this.wake();
  }

  poseOf(list, i, card) {
    const n = this.lists[list].length;
    const scale = this.scaleOf;
    if (list === 'stock') return this.onTable(this.stockAt[0], this.stockAt[1], i, { turn: jitter(card.seed) * 0.014, scale: scale * 0.92 });
    if (list === 'pile') return this.pilePose(card, i);
    if (list === 'hero') return this.heroPose(i, n);
    if (list === 'mine' && !this.watching) return this.handPose(i, this.dealing ?? n, card);
    return this.fanPose(this.places.indexOf(list), i, this.dealing ?? n, card);
  }

  pilePose(card, layer) {
    const [dx, dy] = card.from ?? [0, 0];
    const s = this.scaleOf;
    return this.onTable(
      this.pileAt[0] + (dx * 0.05 + jitter(card.seed + 3) * 0.06) * s,
      this.pileAt[1] + (dy * 0.05 + jitter(card.seed + 7) * 0.06) * s,
      layer,
      { flip: 0, turn: jitter(card.seed + 11) * 0.2, scale: s },
    );
  }

  heroPose(i, n) {
    const { centre } = this.stage;
    const width = Math.min(170, this.w * 0.3, this.h * 0.24);
    return this.onScreen(centre.x + (i - (n - 1) / 2) * width * 1.1, centre.y, width, { lift: 1.5 + i * 0.03, flip: 0, bendX: 0.12 });
  }

  handPose(i, n, card) {
    const { card: width } = this.stage.hand;
    const { x, y, off, row, at } = handSpot(this.stage, i, n);
    const held = this.drag?.card === card;
    const up = this.picked && this.picked === card.face?.id ? 0.42 : this.hovered === card ? 0.32 : this.legal?.has(card.face?.id) ? LEGAL_UP : 0;
    return this.onScreen(x + (held ? this.drag.dx : 0), y - up * width + (held ? this.drag.dy : 0), width, {
      lift: 0.1 + row * 0.4 + at * 0.025 + (held ? 0.8 : 0), turn: -off * 0.02, bendX: 0.16, flip: card.face ? 0 : FACE_DOWN,
    });
  }

  fanPose(k, i, n, card) {
    const { fan } = this.stage.seats[k];
    const { x, y, width, off } = fanSpot(fan, i, n, this.open);
    return this.onScreen(x, y, width, { lift: i * 0.02, turn: this.open ? 0 : -off * 0.03, flip: this.open && card.face ? 0 : FACE_DOWN, bendX: -0.1 });
  }

  pointAt(card) {
    const changed = super.pointAt(card);
    if (changed) this.handlers.onLook?.(this.hovered?.face ?? null);
    return changed;
  }

  canHover(card) {
    return Boolean(card.face);
  }

  setLegal(ids, canDraw = false) {
    const next = ids ? new Set(ids) : null;
    const same = next && this.legal ? next.size === this.legal.size && [...next].every((id) => this.legal.has(id)) : next === this.legal;
    this.legal = next;
    if (!this.cards) return;
    for (const card of this.cards) card.halo.visible = false;
    for (const card of this.lists.mine) {
      const fits = Boolean(next?.has(card.face?.id));
      card.halo.visible = fits;
      card.halo.position.z = -0.008;
      this.fade(card, 'uDim', next && !fits ? 0.85 : 0);
    }
    const top = canDraw && this.lists.stock.at(-1);
    if (top) {
      top.halo.visible = true;
      top.halo.position.z = 0.003;
    }
    this.wake();
    if (!same) this.layoutHand(200);
  }

  setPicked(id) {
    if (this.picked === id) return;
    this.picked = id;
    if (this.cards) this.layoutHand(180);
  }

  refuse(id) {
    playSound('kb_no');
    buzz(30);
    const i = this.lists.mine.findIndex((card) => card.face?.id === id);
    const card = this.lists.mine[i];
    if (!card || this.calm) return;
    const start = this.now();
    this.stop(card);
    const pose = this.poseOf('mine', i, card);
    this.tweens.add({
      done: () => {},
      step: (now) => {
        const t = Math.min(1, (now - start) / 320);
        if (card.tween || !this.lists.mine.includes(card)) return true;
        card.pos.copy(pose.pos);
        card.pos.x += Math.sin(t * Math.PI * 6) * 0.045 * (1 - t);
        this.apply(card);
        return t === 1;
      },
    });
    this.wake();
  }

  seePile() {
    const { pile } = this.lists;
    pile.forEach((card, i) => { card.mesh.visible = i >= pile.length - PILE_SEEN || Boolean(card.tween); });
  }

  showAll() {
    for (const card of this.cards) card.mesh.visible = true;
  }

  turnRing(dir, by = 0, ms = 700) {
    if (!this.ring) return;
    const from = { scale: this.ring.scale.x, spin: this.ring.rotation.z };
    const to = { scale: this.scaleOf * dir, spin: from.spin - by };
    this.dir = dir;
    if (this.calm) {
      this.ring.scale.x = to.scale;
      this.wake();
      return;
    }
    const start = this.now();
    this.ringRun = start;
    this.tweens.add({
      done: () => {},
      step: (now) => {
        if (this.ringRun !== start) return true;
        const t = Math.min(1, (now - start) / ms);
        const e = ease.inOut(t);
        this.ring.scale.x = from.scale + (to.scale - from.scale) * e;
        this.ring.rotation.z = from.spin + (to.spin - from.spin) * e;
        return t === 1;
      },
    });
    this.wake();
  }

  heat(due) {
    if (!this.ring) return;
    this.ring.material.color.copy(due > 0 ? RING_HOT : RING_CALM);
    this.ring.material.opacity = due > 0 ? Math.min(1, 0.7 + due * 0.04) : 0.55;
    this.wake();
  }

  sync(view) {
    const { lists } = this;
    const open = Boolean(view.result);
    const hand = this.watching ? [] : sortHand(view.hand);
    const ids = (cards) => cards.map((c) => (c.face ?? c).id ?? '').join();
    const counts = this.places.map((_, k) => view.counts[(this.base + k) % this.players]);
    const matches = open === this.open && lists.hero.length === 0 && lists.stock.length === view.stock && lists.pile.length === view.played
      && lists.pile.at(-1)?.face?.id === view.pile.at(-1)?.id && this.places.every((list, k) => lists[list].length === counts[k])
      && (this.watching || ids(lists.mine) === ids(hand));
    this.heat(view.due);
    if (this.dir !== view.dir) this.turnRing(view.dir);
    if (matches) {
      this.seePile();
      return;
    }
    for (const card of this.cards) {
      this.stop(card);
      this.setFace(card, null);
      card.uniforms.uDim.value = 0;
      card.uniforms.uGlow.value = 0;
      card.from = null;
    }
    this.open = open;
    this.dealing = null;
    this.drag = null;
    this.handHeld = false;
    let next = 0;
    const take = (n) => this.cards.slice(next, next += n);
    lists.hero = [];
    this.places.forEach((list, k) => { lists[list] = take(counts[k]); });
    lists.pile = take(view.played);
    lists.stock = this.cards.slice(next);
    view.pile.forEach((face, i) => this.setFace(lists.pile[lists.pile.length - view.pile.length + i], face));
    lists.mine.forEach((card, i) => this.setFace(card, hand[i] ?? null));
    if (open) this.places.forEach((list, k) => this.showHand(list, view.result.hands[(this.base + k) % this.players]));
    this.showAll();
    this.snapAll();
    this.seePile();
  }

  showHand(list, hand) {
    const faces = sortHand(hand);
    this.lists[list].forEach((card, i) => {
      if (faces[i]) this.setFace(card, faces[i]);
    });
  }

  async play(events, view) {
    this.playing = true;
    this.showAll();
    for (const event of events) {
      if (this.disposed) return;
      this.told = null;
      const until = performance.now() + eventMs(event) * 0.96;
      await this[`on_${event.t}`]?.(event, until, view);
      if (this.disposed) return;
      this.tell(event);
    }
    this.playing = false;
    const moved = view.turn !== null && view.turn !== this.turn;
    this.turn = view.turn;
    this.sync(view);
    if (moved && events.length > 0) this.turnRing(view.dir, (Math.PI * 2 * view.dir) / this.players, 620);
  }

  tell(event) {
    if (this.told === event) return;
    this.told = event;
    this.handlers.onEvent?.(event);
  }

  rest(until) {
    return this.wait(Math.max(0, until - performance.now()));
  }

  pileTop(z = 0.5) {
    return new Vector3(this.pileAt[0], this.pileAt[1], z);
  }

  spotOf(p) {
    const { fan } = this.seatOf(p);
    return this.tableAt(fan.x, fan.y).setZ(0.6);
  }

  async on_shuffle(e) {
    const { lists } = this;
    this.holdHand();
    this.setLegal(null);
    this.picked = null;
    this.drag = null;
    this.open = false;
    this.turn = null;
    this.tell(e);
    this.heat(0);
    if (this.dir !== 1) this.turnRing(1);
    const loose = this.cards.filter((card) => !lists.stock.includes(card));
    const order = [...lists.stock, ...loose];
    for (const list of Object.keys(lists)) lists[list] = [];
    lists.stock = order;
    const [x, y] = this.deckAt();
    if (loose.length > 0) playSound('sweep');
    await Promise.all(order.map((card, i) => {
      this.fade(card, 'uDim', 0);
      this.fade(card, 'uGlow', 0);
      const far = loose.includes(card);
      return this.move(card, this.onTable(x, y, i), { ms: far ? 420 : 300, by: ease.inOut, arc: far ? 0.4 : 0 });
    }));
    for (const card of order) {
      this.setFace(card, null);
      card.from = null;
    }
    if (!this.calm && !this.disposed) await this.riffle(1.05);
  }

  async on_deal(e) {
    const { lists } = this;
    const each = e.hands[0].length ?? e.hands[0];
    const total = each * this.players;
    const step = dealStepMs(total);
    this.dealing = each;
    const moves = [];
    const faces = this.watching ? [] : e.hands[this.base];
    for (let i = 0; i < total; i++) {
      const p = (e.first + i) % this.players;
      const list = this.listOf(p);
      const card = lists.stock.pop();
      const at = lists[list].push(card) - 1;
      if (list === 'mine' && faces.length) this.setFace(card, faces[at]);
      moves.push(this.move(card, this.poseOf(list, at, card), { ms: 430, delay: i * step, arc: 0.55, twist: list === 'mine' ? 1.6 : -1.6, by: ease.glide, curl: 0.45, sound: 'flick' }));
    }
    await Promise.all(moves);
    if (this.disposed) return;
    this.dealing = null;
    this.tell(e);
    if (!this.watching && this.arrange()) {
      playSound('riffle');
      await this.settleList('mine', 420, { by: ease.inOut, arc: 0.2 });
    }
    this.releaseHand();
  }

  arrange() {
    const { mine } = this.lists;
    if (mine.some((card) => !card.face)) return false;
    const byId = new Map(mine.map((card) => [card.face.id, card]));
    const next = sortHand(mine.map((card) => card.face)).map((face) => byId.get(face.id));
    if (next.every((card, i) => card === mine[i])) return false;
    this.lists.mine = next;
    return true;
  }

  async on_open(e) {
    const { lists } = this;
    for (const face of e.buried) {
      const card = lists.stock.pop();
      this.setFace(card, face);
      card.from = [0, 0];
      lists.pile.push(card);
      await this.move(card, this.poseOf('pile', 0, card), { ms: 270, arc: 0.7, by: ease.glide, sound: 'flick' });
      await this.wait(70);
      if (this.disposed) return;
      lists.pile.pop();
      lists.stock.unshift(card);
      lists.stock.forEach((other, i) => {
        if (other !== card) this.move(other, this.poseOf('stock', i, other), { ms: 200, by: ease.inOut });
      });
      await this.move(card, this.poseOf('stock', 0, card), { ms: 230, by: ease.inOut, arc: 0.3 });
      this.setFace(card, null);
    }
    const card = lists.stock.pop();
    this.setFace(card, e.card);
    card.from = [0, 0];
    lists.pile.push(card);
    await this.move(card, this.poseOf('pile', 0, card), { ms: 460, arc: 0.9, by: ease.glide });
    playSound('kb_place');
    this.tell(e);
  }

  takeCard(p, face) {
    const list = this.listOf(p);
    const have = this.lists[list];
    const known = have.find((c) => face && c.face?.id === face.id);
    const card = known ?? have[Math.floor(have.length / 2)];
    this.lists[list] = have.filter((c) => c !== card);
    return { list, card };
  }

  async on_play(e) {
    const { list, card } = this.takeCard(e.p, e.card);
    if (!card) return;
    const { pile } = this.lists;
    const [fx, fy] = FROM[this.seatOf(e.p).name];
    if (e.p === this.base) this.pointAt(null);
    this.drag = null;
    if (this.picked === e.card.id) this.picked = null;
    this.setFace(card, e.card);
    card.from = [fx, fy];
    pile.push(card);
    this.fade(card, 'uDim', 0, 80);
    this.settleList(list, 260, { by: ease.glide, light: true });
    const special = e.card.rank === '7';
    if (special) this.fade(card, 'uGlow', 1, 160);
    await this.move(card, this.poseOf('pile', pile.length - 1, card), {
      ms: 360, arc: special ? 1.3 : 0.85, peak: 1.5, twist: (fx || 0.5) * 1.1, by: ease.slam, curl: -0.4, sound: 'flick',
    });
    if (this.disposed) return;
    playSound('kb_place');
    this.jolt(0.018);
    this.tell(e);
    if (e.left === 1 && !e.more) this.burst(this.spotOf(e.p), GOLD, 26, 2.4);
  }

  async on_suit(e, until) {
    this.tell(e);
    playSound('kb_suit');
    this.burst(this.pileTop(), [DECKS[this.deck].suits[e.suit], '#fff3cf'], 60, 3);
    await this.rest(until);
  }

  async deal(p, cards, { step = 0, from = 'stock' } = {}) {
    const list = this.listOf(p);
    const own = list === 'mine' && !this.watching;
    const moves = cards.map((face, i) => {
      const card = from === 'stock' ? this.lists.stock.pop() : from;
      if (!card) return null;
      if (own && face) this.setFace(card, face);
      this.lists[list] = [...this.lists[list], card];
      return { card, i };
    }).filter(Boolean);
    if (own) this.arrange();
    const fresh = new Set(moves.map(({ card }) => card));
    this.lists[list].forEach((card, i) => {
      if (!fresh.has(card)) this.move(card, this.poseOf(list, i, card), { ms: 300, by: ease.inOut, light: true });
    });
    await Promise.all(moves.map(({ card, i }) => this.move(card, this.poseOf(list, this.lists[list].indexOf(card), card), {
      ms: 440, delay: i * step, arc: 0.5, twist: own ? 1 : -1, by: ease.glide, curl: 0.35, sound: 'flick',
    })));
    if (!own) for (const { card } of moves) this.setFace(card, null);
  }

  blanks({ n, cards }) {
    return cards ?? Array(n).fill(null);
  }

  async on_give(e, until) {
    if (e.from === 'deck') await this.deal(e.to, this.blanks(e));
    else {
      const { list, card } = this.takeCard(e.p, e.cards?.[0]);
      this.settleList(list, 260, { by: ease.glide, light: true });
      if (card) await this.deal(e.to, this.blanks(e), { from: card });
    }
    this.tell(e);
    await this.rest(until);
  }

  async on_seven(e, until) {
    const big = e.due > 2;
    this.tell(e);
    this.heat(e.due);
    playSound(big ? 'kb_pass_on' : 'kb_seven');
    this.jolt(Math.min(0.14, 0.03 + e.due * 0.012));
    if (big) buzz([70, 40, 110]);
    this.burst(this.pileTop(), FIRE, Math.min(170, 30 + e.due * 14), 2.8 + Math.min(2, e.due * 0.2));
    const top = this.lists.pile.at(-1);
    if (top) this.fade(top, 'uGlow', 0, 900);
    await this.rest(until);
  }

  async on_pay(e, until) {
    playSound('kb_pay');
    if (e.p === this.base && !this.watching) buzz([40, 30, 40, 30, 90]);
    await this.deal(e.p, this.blanks(e), { step: TAKE_STEP_MS });
    this.heat(0);
    this.tell(e);
    await this.rest(until);
  }

  async on_draw(e, until) {
    await this.deal(e.p, this.blanks(e), { step: drawStepMs(e.n) });
    this.tell(e);
    await this.rest(until);
  }

  async on_turn(e, until) {
    this.tell(e);
    playSound('kb_turn');
    this.turnRing(e.dir, Math.PI * e.dir, 780);
    await this.rest(until);
  }

  async on_skip(e, until) {
    this.tell(e);
    playSound('kb_skip');
    await this.rest(until);
  }

  async on_again(e, until) {
    this.tell(e);
    playSound('kb_again');
    await this.rest(until);
  }

  async on_refill(e, until) {
    const { lists } = this;
    const back = lists.pile.slice(0, -1);
    lists.pile = lists.pile.slice(-1);
    lists.stock = [...back, ...lists.stock];
    playSound('sweep');
    lists.stock.forEach((card, i) => {
      if (!back.includes(card)) this.move(card, this.poseOf('stock', i, card), { ms: 300, by: ease.inOut });
    });
    this.move(lists.pile[0], this.poseOf('pile', 0, lists.pile[0]), { ms: 420, delay: 180, by: ease.inOut });
    await Promise.all(back.map((card, i) => this.move(card, this.poseOf('stock', i, card), { ms: 480, delay: ((back.length - i) * 240) / back.length, by: ease.inOut, arc: 0.6 })));
    if (this.disposed) return;
    for (const card of back) this.setFace(card, null);
    playSound('riffle');
    this.tell(e);
    await this.rest(until);
  }

  async on_out(e, until) {
    this.tell(e);
    playSound('kb_last');
    this.burst(this.spotOf(e.p), GOLD, 90, 3.6);
    await this.rest(until);
  }

  async on_call(e, until) {
    this.tell(e);
    playSound('kb_last');
    this.burst(this.spotOf(e.p), GOLD, 60, 3);
    await this.rest(until);
  }

  async on_caught(e, until) {
    this.tell(e);
    playSound('kb_caught');
    buzz([60, 40, 60]);
    await this.wait(420);
    if (this.disposed) return;
    await this.deal(e.p, this.blanks(e));
    await this.rest(until);
  }

  async on_hand(e, until) {
    this.setLegal(null);
    this.tell(e);
    playSound('kb_win');
    this.burst(this.spotOf(e.winner), GOLD, 150, 4.2);
    this.open = true;
    const moves = [];
    this.places.forEach((list, k) => {
      if (k === 0 && !this.watching) return;
      this.showHand(list, e.hands[(this.base + k) % this.players]);
      this.lists[list].forEach((card, i) => moves.push(this.move(card, this.poseOf(list, i, card), { ms: 480, delay: 120 + i * 24, by: ease.inOut, arc: 0.35, sound: i % 3 ? null : 'flick' })));
    });
    await Promise.all(moves);
    await this.rest(until);
  }
}

