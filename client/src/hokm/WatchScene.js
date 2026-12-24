import { HokmScene } from './scene.js';
import { FACE_DOWN, jitter } from '../table/CardScene.js';
import { cardAt, stageFor, zoomFor } from './stage.js';

const HANDS = ['mine', 'right', 'theirs', 'left'];
const NARROW_TRICK = [[0, -0.1], [0.6, 0.45], [0, 1], [-0.6, 0.45]];

export class WatchScene extends HokmScene {
  constructor(canvas, handlers, deck, { hokmAt = 'suit', open = false, far = false, bottom = () => 0 } = {}) {
    super(canvas, handlers, deck, hokmAt);
    this.watching = true;
    this.open = open;
    this.far = far;
    this.bottom = bottom;
  }

  zoomFor(w, h) {
    return zoomFor(w, h, this.far);
  }

  resize() {
    super.resize();
    this.stage = null;
  }

  spots() {
    const bottom = this.bottom();
    if (this.stage?.players !== this.players || this.stage.bottom !== bottom) {
      this.stage = { players: this.players, bottom, ...stageFor(this.w, this.h, this.players, bottom) };
    }
    return this.stage;
  }

  listen() {
    this.resizer = new ResizeObserver(() => {
      this.resize();
      this.snapAll();
    });
    this.resizer.observe(this.canvas);
  }

  poseOf(list, i, card) {
    if (!HANDS.includes(list)) return super.poseOf(list, i, card);
    const hand = this.spots().hands[list];
    const { x, y, row } = cardAt(hand, i, this.lists[list].length);
    return this.onScreen(x, y, hand.card, { lift: 0.1 + i * 0.022 + row * 0.05, bendX: 0.1, flip: card.face?.rank ? 0 : FACE_DOWN });
  }

  peekPose(shown, side = 0) {
    const { card, centre } = this.spots();
    const width = Math.min(card * 1.5, this.w * 0.3);
    const lean = this.drawer === this.you ? 0.35 : -0.35;
    return this.onScreen(this.w / 2 + side * width * 0.56, centre + lean * width, width, { lift: 1.4 - side * 0.05, flip: shown ? 0 : FACE_DOWN });
  }

  trickPose(owner, i) {
    if (this.players !== 4 || this.spots().wide) return super.trickPose(owner, i);
    const [x, y] = NARROW_TRICK[this.seatFrom(owner)];
    return this.onTable(x, y, i * 4, { flip: 0, turn: jitter(owner + 5) * 0.07, scale: 0.8 });
  }
}
