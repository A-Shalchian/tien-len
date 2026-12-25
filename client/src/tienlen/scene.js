import { CanvasTexture, Color, Mesh, MeshStandardMaterial, Plane, PlaneGeometry, Raycaster, SRGBColorSpace, Vector2, Vector3 } from 'three';
import { CardScene, CARD_H, FACE_DOWN, UP, ease, jitter } from '../table/CardScene.js';
import { playSound, buzz } from '../hokm/sound.js';
import { deckLook, drawCloth } from './art.js';
import { SORTS } from './combos.js';
import { CLOTHS, DECKS } from './decks.js';
import { BOMB_MS, CHOP_MS, MOMENT_MS, PLACE_MS, REVEAL_MS, dealStepMs, isBombType } from './timing.js';

const SEATS = { 1: ['mine'], 2: ['mine', 'top'], 3: ['mine', 'right', 'left'], 4: ['mine', 'right', 'top', 'left'] };
const HANDS = ['mine', 'right', 'top', 'left'];
const FROM = { mine: [0, -1], right: [1, 0], top: [0, 1], left: [-1, 0] };
const TABLE = new Plane(UP, 0);
const GOLD = ['#ffd75e', '#e2ad52', '#fff3cf', '#c4281f'];
const FIRE = ['#ff6b2c', '#ffd75e', '#c4281f', '#fff3cf'];
const ICE = ['#bfe9ff', '#ffffff', '#7cc4ee'];
const SWEEP_STEP = 10;
const DRAG_STARTS = 12;
const PLAY_DRAG = 64;

export class TienLenScene extends CardScene {
  constructor(canvas, handlers, { deck, cloth, sort }) {
    super(canvas, handlers, deck);
    this.cloth = cloth;
    this.sort = sort;
    this.you = null;
    this.players = [];
    this.legal = null;
    this.open = false;
    this.drag = null;
    this.lists = { stock: [], mine: [], right: [], top: [], left: [], heap: [], pile: [], hero: [], out: [] };
  }

  look() {
    const { night, ground } = CLOTHS[this.cloth];
    return { background: night, ground, cloth: drawCloth(this.cloth) };
  }

  async init() {
    await super.init();
    if (this.disposed) return;
    this.floor = new Mesh(new PlaneGeometry(90, 60), new MeshStandardMaterial({ color: CLOTHS[this.cloth].night, roughness: 0.95 }));
    this.floor.position.set(0, 0.35, -0.03);
    this.scene.add(this.floor);
    this.wake();
  }

  deckLook() {
    return deckLook(this.deck);
  }

  deckColors() {
    const { suits, trim, accent, main } = DECKS[this.deck];
    return [suits.H, trim, accent, main];
  }

  flipping() {
    return ['stock', 'right', 'top', 'left', 'mine', 'pile'];
  }

  setCloth(id) {
    if (id === this.cloth) return;
    this.cloth = id;
    if (!this.table) return;
    const look = this.look();
    const old = this.table.material.map;
    const map = new CanvasTexture(look.cloth);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = old.anisotropy;
    this.table.material.map = map;
    this.table.material.needsUpdate = true;
    old.dispose();
    this.scene.background = new Color(look.background);
    this.floor?.material.color.set(look.background);
    this.scene.children.find((node) => node.isHemisphereLight).groundColor.set(look.ground);
    playSound('sweep');
    this.burst(new Vector3(0, this.pileY, 0.4), [CLOTHS[id].line, CLOTHS[id].glow], 60, 3.2);
    this.wake();
  }

  handOf(p) {
    const n = this.players.length;
    const at = (this.players.indexOf(p) - this.players.indexOf(this.you) + n) % n;
    return SEATS[n]?.[at] ?? 'out';
  }

  get short() {
    return this.h <= 500;
  }

  get portrait() {
    return this.w < 700 && !this.short;
  }

  resize() {
    super.resize();
    this.placePile();
  }

  placePile() {
    const { top, bottom } = this.middle();
    const y = (top + bottom) / 2;
    this.pileY = this.tableAt(this.w / 2, y).y;
    const unit = Math.abs(this.tableAt(this.w / 2, y - 50).y - this.tableAt(this.w / 2, y + 50).y) / 100;
    this.pileUnit = unit;
    this.pileScale = Math.max(0.62, Math.min(this.portrait ? 1 : 1.12, ((bottom - top) * unit) / (CARD_H * 1.24)));
  }

  middle() {
    const faced = this.players.length !== 3;
    if (this.short) return { top: faced ? 74 : 34, bottom: this.h - this.handHeight() - 24 };
    const top = (faced ? this.topGap() + 62 : 118);
    return { top, bottom: this.h - this.buttonsAt() - 60 };
  }

  buttonsAt() {
    return this.w < 700 ? 80 + Math.min(this.w * 0.46, this.h * 0.29) : 78 + Math.min(150, this.h * 0.24);
  }

  handHeight() {
    return this.cardWidth(13) * CARD_H + 10;
  }

  tableAt(x, y) {
    this.finder ??= new Raycaster();
    this.finder.setFromCamera(new Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.camera);
    return this.finder.ray.intersectPlane(TABLE, new Vector3()) ?? new Vector3(0, 0.55, 0);
  }

  deckAt() {
    return [0, this.pileY];
  }

  listen() {
    this.resizer = new ResizeObserver(() => {
      this.resize();
      this.snapAll();
    });
    this.resizer.observe(this.canvas);
    let start = null;

    const pick = (card, on) => {
      if (!card?.face?.rank || this.selected.has(card.face.id) === on) return;
      const next = new Set(this.selected);
      if (on) next.add(card.face.id);
      else next.delete(card.face.id);
      playSound('flick');
      this.setSelected(next);
      this.handlers.onSelect?.([...next]);
    };
    const down = (e) => {
      if (!e.isPrimary || this.handHeld) return;
      const card = this.cardAt(e);
      start = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, at: performance.now(), card, mode: null };
      if (card) this.canvas.setPointerCapture?.(e.pointerId);
    };
    const begin = (dx, dy) => {
      if (Math.abs(dy) > Math.abs(dx) * 1.1 && dy < 0 && this.handlers.canDrag?.()) {
        start.mode = 'drag';
        const ids = this.handlers.onLift?.(start.card.face.id) ?? [start.card.face.id];
        this.setSelected(ids);
        this.drag = { ids: new Set(ids), dx: 0, dy: 0 };
        return;
      }
      if (Math.abs(dx) < Math.abs(dy)) {
        start.mode = 'none';
        return;
      }
      start.mode = 'sweep';
      start.on = !this.selected.has(start.card.face?.id);
      pick(start.card, start.on);
    };
    const move = (e) => {
      if (this.handHeld) start = null;
      if (start?.card) {
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!start.mode && Math.hypot(dx, dy) > DRAG_STARTS) begin(dx, dy);
        if (start.mode === 'sweep') {
          const far = Math.hypot(e.clientX - start.lastX, e.clientY - start.lastY);
          const steps = Math.max(1, Math.ceil(far / SWEEP_STEP));
          for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            pick(this.cardAt({ clientX: start.lastX + (e.clientX - start.lastX) * t, clientY: start.lastY + (e.clientY - start.lastY) * t }), start.on);
          }
        } else if (start.mode === 'drag' && this.drag) {
          Object.assign(this.drag, { dx, dy: Math.min(20, dy) });
          this.followDrag();
        }
        start.lastX = e.clientX;
        start.lastY = e.clientY;
        return;
      }
      if (e.pointerType !== 'mouse') return;
      this.hoverAt(e);
    };
    const drop = (played) => {
      const ids = this.drag ? [...this.drag.ids] : [];
      this.drag = null;
      if (!played || !this.handlers.onPlay?.(ids)) this.layoutHand(260);
    };
    const up = (e) => {
      if (!start || this.handHeld) return;
      const { mode, card, y, at } = start;
      const dy = e.clientY - y;
      const quick = performance.now() - at < 260;
      start = null;
      if (mode === 'drag') drop(dy < -PLAY_DRAG || (quick && dy < -34));
      else if (!mode && card) pick(card, !this.selected.has(card.face?.id));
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

  followDrag() {
    this.lists.mine.forEach((card, i) => {
      if (!this.drag.ids.has(card.face?.id)) return;
      this.stop(card);
      const pose = this.poseOf('mine', i, card);
      card.pos.copy(pose.pos);
      card.base.copy(pose.base);
      this.apply(card);
    });
    this.wake();
  }

  poseOf(list, i, card) {
    const n = this.lists[list].length;
    if (list === 'stock') return this.onTable(0, this.pileY, i, { turn: jitter(card.seed) * 0.012 });
    if (list === 'mine') return this.handPose(i, this.dealing ?? n, card);
    if (list === 'top') return this.topPose(i, this.dealing ?? n);
    if (list === 'right' || list === 'left') return this.sidePose(i, this.dealing ?? n, list === 'right' ? 1 : -1);
    if (list === 'pile') return this.pilePose(card, this.lists.heap.length + i);
    if (list === 'heap') return this.heapPose(card, i);
    if (list === 'hero') return this.heroPose(i, n);
    return this.onTable(-this.halfWidth - 4, this.pileY, i, { flip: FACE_DOWN });
  }

  cardWidth(n) {
    if (this.short) return Math.min(76, this.h * 0.2);
    if (this.portrait) return Math.min(this.w * (n > 7 ? 0.2 : 0.22), this.h * 0.125, 104);
    return Math.min(116, this.h * 0.16);
  }

  handPose(i, n, card) {
    const rows = this.portrait && n > 7 ? 2 : 1;
    const perRow = rows === 2 ? Math.ceil(n / 2) : n;
    const row = rows === 2 && i >= perRow ? 1 : 0;
    const count = rows === 1 ? n : row === 0 ? perRow : n - perRow;
    const at = row === 0 ? i : i - perRow;
    const width = this.cardWidth(n);
    const room = this.short ? this.w - 268 : Math.min(this.w - 20, 1040);
    const step = Math.min(width * (n <= 6 ? 0.8 : 0.72), (room - width) / Math.max(1, count - 1));
    const middle = at - (count - 1) / 2;
    const curve = this.short ? 0.3 : rows === 2 ? 0.7 : 1.1;
    const gap = this.short ? 12 : this.w < 700 ? 58 : 66;
    const y = this.h - gap - (width * CARD_H) / 2 - (rows === 2 && row === 0 ? width * 0.86 : 0) + middle * middle * curve;
    const held = this.drag?.ids.has(card.face?.id);
    const raised = this.selected.has(card.face?.id) ? width * 0.32 : this.hovered === card ? width * 0.14 : 0;
    return this.onScreen(this.w / 2 + middle * step + (held ? this.drag.dx : 0), y - raised + (held ? this.drag.dy : 0), width, {
      lift: 0.1 + row * 0.35 + at * 0.025 + (held ? 0.8 : 0), turn: -middle * 0.022, bendX: 0.16, flip: card.face?.rank ? 0 : FACE_DOWN,
    });
  }

  topGap() {
    if (this.short) return 14;
    return this.h < 620 ? 74 : 104;
  }

  topPose(i, n) {
    const width = (this.w < 700 || this.short ? Math.min(46, this.w * 0.12) : 56) * (this.open ? 1.3 : 1);
    const middle = i - (n - 1) / 2;
    const step = Math.min(width * (this.open ? 0.62 : 0.46), (this.w * (this.open ? 0.8 : 0.42) - width) / Math.max(1, n - 1));
    return this.onScreen(this.w / 2 + middle * step, this.topGap() + width * 0.7 - middle * middle * 0.35, width, {
      lift: i * 0.02, turn: middle * 0.03, flip: this.open ? 0 : FACE_DOWN, bendX: -0.1,
    });
  }

  sideSpot(side) {
    if (this.short) return [this.w / 2 + side * Math.min(this.w * 0.31, 330), this.h * 0.38];
    if (this.w >= 700) return [this.w / 2 + side * Math.min(this.w * 0.38, 470), this.h * 0.4];
    return [this.w / 2 + side * (this.w / 2 - (this.open ? 32 : 8)), this.sideY()];
  }

  sideY() {
    return Math.max(250, this.h * 0.41);
  }

  sidePose(i, n, side) {
    const width = (this.w >= 700 && !this.short ? 52 : 40) * (this.open ? 1.12 : 1);
    const step = Math.min(width * (this.open ? 0.56 : 0.36), (this.h * (this.open ? 0.34 : 0.2)) / Math.max(1, n));
    const middle = i - (n - 1) / 2;
    const [x, y] = this.sideSpot(side);
    return this.onScreen(x, y + middle * step, width, {
      lift: i * 0.02, turn: this.open ? 0 : side * (Math.PI / 2 + middle * 0.03), flip: this.open ? 0 : FACE_DOWN, bendX: -0.1,
    });
  }

  rowStep(n, scale) {
    const room = 2 * Math.min(this.halfWidth, 3.4) - 0.5 - scale;
    return Math.min(0.64 * scale, room / Math.max(1, n - 1));
  }

  pilePose(card, layer) {
    const { i, n, dx, dy, turn } = card.slot;
    const scale = this.pileScale;
    const along = (i - (n - 1) / 2) * this.rowStep(n, scale);
    return this.onTable(dx + along * Math.cos(turn), this.pileY + dy + along * Math.sin(turn), layer + 1, { flip: 0, turn: turn + jitter(card.seed) * 0.02, scale });
  }

  heapPose(card, layer) {
    const { i, n, seed } = card.slot;
    const scale = this.pileScale * 0.86;
    const turn = jitter(seed) * 0.34;
    const along = (i - (n - 1) / 2) * this.rowStep(n, scale) * 0.7;
    return this.onTable(
      jitter(seed + 3) * 0.3 + along * Math.cos(turn),
      this.pileY + 0.5 * scale + jitter(seed + 7) * 0.16 + along * Math.sin(turn),
      layer,
      { flip: 0, turn: turn + jitter(card.seed) * 0.05, scale },
    );
  }

  heroPose(i, n) {
    const width = Math.min(n > 8 ? 92 : 124, this.w * (n > 4 ? 0.2 : 0.26), this.h * 0.2);
    const step = Math.min(width * 0.62, (Math.min(this.w - 24, 900) - width) / Math.max(1, n - 1));
    const middle = i - (n - 1) / 2;
    const curve = n > 8 ? 0.8 : 1.6;
    return this.onScreen(this.w / 2 + middle * step, this.h * (this.short ? 0.46 : 0.44) + middle * middle * curve, width, {
      lift: 1.5 + i * 0.03, turn: -middle * 0.025, flip: 0, bendX: 0.12,
    });
  }

  arrange() {
    const { mine } = this.lists;
    if (mine.some((card) => !card.face?.rank)) return false;
    const byId = new Map(mine.map((card) => [card.face.id, card]));
    const next = SORTS[this.sort](mine.map((card) => card.face)).map((face) => byId.get(face.id));
    if (next.every((card, i) => card === mine[i])) return false;
    this.lists.mine = next;
    return true;
  }

  setSort(id) {
    this.sort = id;
    if (!this.cards || this.playing || !this.arrange()) return;
    playSound('riffle');
    this.settleList('mine', 460, { by: ease.inOut, arc: 0.18 });
  }

  setSelected(ids) {
    this.selected = new Set(ids);
    if (this.cards) this.layoutHand(150);
  }

  setLegal(ids) {
    this.legal = ids ? new Set(ids) : null;
    for (const card of this.cards || []) {
      if (this.lists.mine.includes(card)) this.fade(card, 'uDim', this.legal && !this.legal.has(card.face?.id) ? 0.75 : 0);
    }
  }

  seat(view) {
    const faced = this.players.length !== 3;
    this.you = view.you;
    this.players = view.players;
    if (this.cards && faced !== (this.players.length !== 3)) this.placePile();
  }

  setDown(card, cards, i, seed, hand) {
    const [fx, fy] = FROM[hand] ?? [0, 0];
    this.setFace(card, cards[i]);
    card.slot = { i, n: cards.length, seed, dx: fx * 0.12 + jitter(seed) * 0.08, dy: fy * 0.08, turn: jitter(seed + 1) * 0.07 };
  }

  sync(view) {
    this.seat(view);
    const { lists } = this;
    const hand = this.watching ? [] : SORTS[this.sort](view.hand);
    const table = view.table?.cards ?? [];
    const ids = (cards) => cards.map((c) => (c.face ?? c).id).join();
    const seats = Object.fromEntries(HANDS.slice(1).map((list) => [list, 0]));
    for (const p of view.players) if (p !== view.you) seats[this.handOf(p)] = view.counts[p];
    const open = view.phase === 'over';
    const matches = (this.watching || ids(lists.mine) === ids(hand)) && ids(lists.pile) === ids(table) && lists.stock.length === 0 && lists.hero.length === 0
      && open === this.open && Object.entries(seats).every(([list, n]) => lists[list].length === n);
    if (matches) return;
    for (const card of this.cards) {
      this.stop(card);
      this.setFace(card, null);
      card.uniforms.uDim.value = 0;
      card.uniforms.uGlow.value = 0;
    }
    this.open = open;
    this.dealing = null;
    let next = 0;
    const take = (n) => this.cards.slice(next, next += n);
    for (const list of Object.keys(lists)) lists[list] = [];
    lists.mine = take(hand.length);
    for (const [list, n] of Object.entries(seats)) lists[list] = take(n);
    lists.pile = take(table.length);
    lists.out = take(52);
    lists.mine.forEach((card, i) => this.setFace(card, hand[i]));
    lists.pile.forEach((card, i) => this.setDown(card, table, i, i ? lists.pile[0].slot.seed : table.length, this.handOf(view.table.by)));
    if (open) for (const p of view.players) if (p !== view.you) lists[this.handOf(p)].forEach((card, i) => this.setFace(card, view.result.hands[p]?.[i] ?? null));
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
    if (this.arrange()) this.settleList('mine', 420, { by: ease.inOut, arc: 0.12 });
    this.sync(view);
  }

  async on_deal(e, view) {
    const { lists } = this;
    this.holdHand();
    this.setSelected([]);
    this.legal = null;
    this.drag = null;
    this.open = false;
    const loose = this.cards.filter((c) => !lists.stock.includes(c) && !lists.out.includes(c));
    const order = [...lists.stock, ...lists.out, ...loose];
    for (const list of Object.keys(lists)) lists[list] = [];
    lists.stock = order;
    for (const card of order) {
      this.fade(card, 'uGlow', 0);
      this.fade(card, 'uDim', 0);
    }
    playSound('sweep');
    await Promise.all(order.map((card, i) => this.move(card, this.poseOf('stock', i, card), { ms: 320, delay: loose.length > 0 ? 0 : i * 2, by: ease.inOut, arc: loose.includes(card) ? 0.3 : 0 })));
    for (const card of order) this.setFace(card, null);
    if (!this.calm) await this.riffle(0.82);
    if (this.disposed) return;

    const n = view.players.length;
    const each = e.hand.length;
    const step = dealStepMs(n * each);
    const from = view.players.indexOf(view.you) + 1;
    this.dealing = each;
    const moves = [];
    for (let k = 0; k < each * n; k++) {
      const list = this.handOf(view.players[(from + k) % n]);
      const card = lists.stock.pop();
      const at = lists[list].push(card) - 1;
      if (list === 'mine') this.setFace(card, e.hand[(at * 5 + 3) % each]);
      moves.push(this.move(card, this.poseOf(list, at, card), {
        ms: 440, delay: k * step, arc: 0.55, twist: list === 'mine' ? 1.8 : -1.8, by: ease.glide, curl: 0.45, sound: 'flick',
      }));
    }
    await Promise.all(moves);
    if (this.disposed) return;
    this.dealing = null;
    const spare = lists.stock;
    lists.stock = [];
    lists.out = spare;
    const away = spare.length > 0 ? this.settleList('out', 420, { by: ease.inOut }) : null;
    if (this.arrange()) {
      playSound('riffle');
      await this.settleList('mine', 460, { by: ease.inOut, arc: 0.2 });
    }
    await away;
    this.releaseHand();
  }

  takeFrom(p, cards) {
    const list = this.handOf(p);
    const have = this.lists[list];
    const out = p === this.you && !this.watching
      ? cards.map((face) => have.find((c) => c.face?.id === face.id))
      : cards.map((_, i) => have[Math.max(0, Math.floor((have.length - cards.length) / 2)) + i]);
    const taken = out.filter(Boolean);
    this.lists[list] = have.filter((c) => !taken.includes(c));
    return { list, taken };
  }

  async on_play(e) {
    const { lists } = this;
    const { list, taken } = this.takeFrom(e.p, e.cards);
    if (taken.length < e.cards.length) return;
    if (list === 'mine') {
      this.selected = new Set([...this.selected].filter((id) => !e.cards.some((c) => c.id === id)));
      this.drag = null;
    }
    this.hovered = null;
    this.count = (this.count ?? 0) + 1;
    taken.forEach((card, i) => {
      this.setDown(card, e.cards, i, this.count, list);
      this.fade(card, 'uDim', 0, 80);
    });
    const beaten = lists.pile;
    this.settleList(list, 280, { by: ease.glide });
    if (e.chop) await this.chop(e, taken, beaten);
    else if (isBombType(e.type)) await this.bomb(e, taken, beaten);
    else {
      this.bury(beaten, { ms: 300 });
      lists.pile = taken;
      const big = taken.length > 1;
      await Promise.all(taken.map((card, i) => this.move(card, this.poseOf('pile', i, card), {
        ms: 330, delay: i * Math.min(38, 260 / taken.length), arc: 0.85, peak: 1.5, twist: (FROM[list]?.[0] || 0.5) * 1.1, by: ease.slam, curl: -0.4, sound: 'flick',
      })));
      playSound(big ? 'slam' : 'fall');
      this.jolt(Math.min(0.05, 0.012 + taken.length * 0.006));
    }
    if (e.place && !this.disposed) await this.finish(e, list);
  }

  bury(cards, options) {
    if (cards.length === 0) return Promise.resolve();
    const { lists } = this;
    lists.heap.push(...cards);
    lists.pile = [];
    const from = lists.heap.length - cards.length;
    return Promise.all(cards.map((card, i) => {
      this.fade(card, 'uDim', 0.7, 260);
      this.fade(card, 'uGlow', 0, 260);
      return this.move(card, this.poseOf('heap', from + i, card), { by: ease.glide, ...options });
    }));
  }

  async rise(taken) {
    this.lists.hero = taken;
    for (const card of taken) this.fade(card, 'uGlow', 1, 240);
    await Promise.all(taken.map((card, i) => this.move(card, this.poseOf('hero', i, card), { ms: 330, delay: i * 26, by: ease.lift, sound: 'flick' })));
  }

  async slamDown(taken, sound, power) {
    this.lists.hero = [];
    this.lists.pile = taken;
    await Promise.all(taken.map((card, i) => this.move(card, this.poseOf('pile', i, card), { ms: 170, by: ease.slam })));
    if (this.disposed) return;
    playSound(sound);
    this.jolt(power);
  }

  async chop(e, taken, beaten) {
    const until = performance.now() + CHOP_MS * 0.96;
    playSound('whoosh');
    await this.rise(taken);
    for (const card of beaten) this.fade(card, 'uGlow', 0.7, 160);
    await this.wait(210);
    if (this.disposed) return;
    this.handlers.onMoment?.({ t: 'chop', ...e.chop });
    await this.wait(120);
    this.bury(beaten, { ms: 620, arc: 1.7, spin: Math.PI * 2 });
    await this.slamDown(taken, 'chop', 0.13);
    buzz([90, 40, 140]);
    this.burst(new Vector3(0, this.pileY, 0.5), FIRE, 130, 4.4);
    for (const card of taken) this.fade(card, 'uGlow', 0, 900);
    await this.wait(Math.max(0, until - performance.now()));
  }

  async bomb(e, taken, beaten) {
    const until = performance.now() + BOMB_MS * 0.96;
    playSound('whoosh');
    await this.rise(taken);
    await this.wait(130);
    if (this.disposed) return;
    this.handlers.onMoment?.({ t: 'bomb', by: e.p, type: e.type, n: e.cards.length });
    this.bury(beaten, { ms: 420, arc: 0.6 });
    await this.slamDown(taken, 'bomb', 0.08);
    buzz(60);
    this.burst(new Vector3(0, this.pileY, 0.5), GOLD, 80, 3.6);
    for (const card of taken) this.fade(card, 'uGlow', 0, 700);
    await this.wait(Math.max(0, until - performance.now()));
  }

  spotOf(list) {
    const [x, y] = list === 'mine' ? [this.w / 2, this.h - 90]
      : list === 'top' ? [this.w / 2, this.topGap() + 30]
        : this.sideSpot(list === 'right' ? 1 : -1);
    return this.tableAt(x, y).setZ(0.6);
  }

  async finish(e, list) {
    this.handlers.onMoment?.({ t: 'place', p: e.p, place: e.place });
    playSound(e.place === 1 ? 'finish' : 'place');
    if (e.place === 1) {
      this.burst(this.spotOf(list), GOLD, 110, 3.8);
      buzz(40);
    } else this.burst(this.spotOf(list), GOLD, 34, 2.6);
    await this.wait(PLACE_MS * 0.94);
  }

  async on_pass() {
    playSound('pass');
    await this.wait(170);
  }

  async on_clear() {
    const { lists } = this;
    const gone = [...lists.heap, ...lists.pile];
    if (gone.length === 0) return;
    await this.wait(260);
    if (this.disposed) return;
    lists.heap = [];
    lists.pile = [];
    lists.out.push(...gone);
    playSound('sweep');
    const x = -this.halfWidth - 2.4;
    await Promise.all(gone.map((card, i) => this.move(card, this.onTable(x + jitter(card.seed) * 0.4, this.pileY + jitter(card.seed + 5) * 0.4, i, { flip: FACE_DOWN, turn: jitter(card.seed + 9) }), {
      ms: 430, delay: Math.min(150, i * 7), by: ease.inOut, arc: 0.3, twist: 1.2,
    })));
    for (const card of gone) card.uniforms.uDim.value = 0;
  }

  async on_reveal({ hands }, view) {
    const { lists } = this;
    this.setSelected([]);
    this.setLegal(null);
    this.open = true;
    let k = 0;
    const moves = [];
    for (const p of view.players) {
      const list = this.handOf(p);
      if (p === this.you) continue;
      lists[list].forEach((card, i) => {
        this.setFace(card, hands[p]?.[i] ?? null);
        moves.push(this.move(card, this.poseOf(list, i, card), { ms: 430, delay: 90 + Math.min(260, k++ * 22), by: ease.inOut, arc: 0.4, sound: i % 3 ? null : 'flick' }));
      });
    }
    await Promise.all([...moves, this.wait(moves.length > 0 ? REVEAL_MS * 0.94 : 200)]);
  }

  async on_instant(e) {
    const until = performance.now() + MOMENT_MS * 0.97;
    const list = this.handOf(e.p);
    const cards = this.lists[list];
    this.lists[list] = [];
    this.lists.hero = cards;
    cards.forEach((card, i) => {
      if (e.hand[i]) this.setFace(card, e.hand[i]);
      this.fade(card, 'uGlow', e.type !== 'four-twos' || e.hand[i]?.rank === '2' ? 1 : 0, 400);
    });
    this.handlers.onMoment?.(e);
    playSound('gong');
    buzz([60, 40, 60, 40, 160]);
    this.jolt(0.07);
    await Promise.all(cards.map((card, i) => this.move(card, this.poseOf('hero', i, card), { ms: 460, delay: i * 24, by: ease.back, arc: 0.3 })));
    this.burst(new Vector3(0, this.pileY, 1), GOLD, 170, 4.6);
    await this.wait(Math.max(0, until - performance.now()));
    if (this.disposed) return;
    this.lists.hero = [];
    this.lists[list] = cards;
    for (const card of cards) this.fade(card, 'uGlow', 0, 300);
    await this.settleList(list, 320, { by: ease.inOut });
  }

  async on_three(e) {
    const until = performance.now() + MOMENT_MS * 0.97;
    const { pile, heap, out } = this.lists;
    const card = [...pile, ...heap, ...out].find((c) => c.face?.id === '3S') ?? out.at(-1) ?? pile.at(-1);
    const away = out.includes(card);
    this.handlers.onMoment?.(e);
    playSound('three');
    buzz(50);
    if (card) {
      this.setFace(card, { id: '3S', rank: '3', suit: 'S' });
      card.uniforms.uDim.value = 0;
      this.fade(card, 'uGlow', 1, 260);
      const width = Math.min(190, this.w * 0.42, this.h * 0.26);
      await this.move(card, this.onScreen(this.w / 2, this.h * 0.46, width, { lift: 1.7 }), { ms: 460, by: ease.back, spin: Math.PI * 2 });
      this.burst(new Vector3(0, this.pileY, 1.1), [...GOLD, '#241a17'], 120, 4);
      await this.wait(Math.max(0, until - performance.now() - 300));
      if (this.disposed) return;
      this.fade(card, 'uGlow', 0, 260);
      if (away) await this.move(card, this.poseOf('out', out.indexOf(card), card), { ms: 380, by: ease.inOut });
      else await this.settleList(pile.includes(card) ? 'pile' : 'heap', 280, { by: ease.inOut });
    } else await this.wait(MOMENT_MS * 0.9);
  }

  async on_cong(e) {
    const until = performance.now() + MOMENT_MS * 0.97;
    const list = this.handOf(e.p);
    this.handlers.onMoment?.(e);
    playSound('ice');
    this.lists[list].forEach((card, i) => {
      const pose = this.poseOf(list, i, card);
      this.fade(card, 'uDim', 0.45, 500);
      if (!this.calm) this.move(card, { ...pose, pos: pose.pos.clone().add(new Vector3(jitter(i) * 0.04, jitter(i + 4) * 0.04, 0)) }, { ms: 60 }).then(() => this.move(card, pose, { ms: 260 }));
    });
    this.burst(this.spotOf(list), ICE, 90, 3.2);
    await this.wait(Math.max(0, until - performance.now()));
  }

  async on_stuck(e) {
    const until = performance.now() + MOMENT_MS * 0.97;
    const list = this.handOf(e.p);
    const all = this.lists[list];
    const twos = all.filter((card) => card.face?.rank === '2');
    this.handlers.onMoment?.(e);
    playSound('stuck');
    this.lists[list] = all.filter((card) => !twos.includes(card));
    this.lists.hero = twos;
    for (const card of twos) this.fade(card, 'uGlow', 1, 260);
    await Promise.all(twos.map((card, i) => this.move(card, this.poseOf('hero', i, card), { ms: 440, delay: i * 70, by: ease.back, sound: 'flick' })));
    this.jolt(0.04);
    await this.wait(Math.max(0, until - performance.now() - 300));
    if (this.disposed) return;
    this.lists.hero = [];
    this.lists[list] = all;
    for (const card of twos) this.fade(card, 'uGlow', 0, 260);
    await this.settleList(list, 280, { by: ease.inOut });
  }

  async on_chips(e) {
    await this.handlers.onChips?.(e.chips);
  }
}
