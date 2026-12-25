import { FACE_DOWN } from '../table/CardScene.js';
import { cardAt, zoomFor } from '../hokm/stage.js';
import { TienLenScene } from './scene.js';
import { stageFor } from './stage.js';

export class WatchScene extends TienLenScene {
  constructor(...args) {
    super(...args);
    this.watching = true;
  }

  zoomFor(w, h) {
    return zoomFor(w, h, true);
  }

  resize() {
    this.stage = null;
    super.resize();
  }

  seat(view) {
    const before = this.players.length;
    super.seat(view);
    if (this.cards && before !== this.players.length) this.placePile();
  }

  spots() {
    const n = this.players.length;
    if (this.stage?.n !== n) this.stage = { n, ...stageFor(this.w, this.h, n) };
    return this.stage;
  }

  middle() {
    return this.spots().zone;
  }

  listen() {
    this.resizer = new ResizeObserver(() => {
      this.resize();
      this.snapAll();
    });
    this.resizer.observe(this.canvas);
  }

  poseOf(list, i, card) {
    const hand = this.spots().hands[list];
    if (!hand) return super.poseOf(list, i, card);
    const { x, y, row } = cardAt(hand, i, this.dealing ?? this.lists[list].length);
    return this.onScreen(x, y, hand.card, { lift: 0.1 + i * 0.022 + row * 0.05, bendX: 0.1, flip: card.face?.rank ? 0 : FACE_DOWN });
  }

  rowStep(n, scale) {
    const { left, right } = this.spots().zone;
    const room = (right - left) * this.pileUnit - scale * 1.3;
    return Math.min(super.rowStep(n, scale), room / Math.max(1, n - 1));
  }

  spotOf(list) {
    const { hands } = this.spots();
    const hand = hands[list];
    return hand ? this.tableAt(hand.x, hand.y + hand.card / 2).setZ(0.6) : super.spotOf(list);
  }
}
