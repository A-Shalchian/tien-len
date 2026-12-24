import {
  BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion,
  Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import {
  drawAtlas, drawTable, cellOf, suitColor, SUITS, RANKS, ATLAS_COLS, ATLAS_ROWS, ATLAS_INSET, BACK_CELL, BLANK_CELL,
} from './cardArt.js';
import { DECKS } from './decks.js';
import { aceStepMs, isReseated, DEAL_STEP_MS, REST_STEP_MS, SPY_MS, TEAM_DEAL_STEP_MS, WEAK_HAND_MS } from './timing.js';
import { teamOf } from './seats.js';
import { playSound, buzz } from './sound.js';

const CARD_H = 1.4;
const CORNER = 0.075;
const LAYER = 0.0046;
const FOV = 40;
const TILT = 0.5;
const UP = new Vector3(0, 0, 1);
const SIDE = new Vector3(0, 1, 0);
const FLAT = new Quaternion();
const FACE_DOWN = Math.PI;
const DECK = [0, 0.55];
const STOCK = [-0.62, 0.62];
const DISCARD = [0.72, 0.62];
const TEAM_HANDS = ['mine', 'right', 'theirs', 'left'];
const TEAM_TRICK = [[0, -0.14], [0.92, 0.48], [0, 1.12], [-0.92, 0.48]];
const ACE_ROW = 9;
const TEAM_ACES = [[-0.5, -1.35], [1.3, 0.9], [-0.5, 2.25], [-1.6, 0.9]];
const CONFETTI = 220;
const GOLD = ['#e9b44c', '#ffe2a0', '#2fb5aa'];
const PARTY = ['#e9b44c', '#2fb5aa', '#c0202c', '#fdf8ec', '#3f7fd0'];

const ease = {
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  slam: (t) => t ** 2.4,
  back: (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
};

const jitter = (n) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};
const shuffled = (cards) => {
  const list = [...cards];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};
const turned = (angle) => new Quaternion().setFromAxisAngle(UP, angle);
const sortCards = (a, b) => SUITS.indexOf(a.face.suit) - SUITS.indexOf(b.face.suit) || RANKS.indexOf(b.face.rank) - RANKS.indexOf(a.face.rank);

function cardGeometry() {
  const cols = 8;
  const rows = [];
  for (let i = 0; i <= 5; i++) rows.push(CORNER * (1 - Math.cos((i / 5) * Math.PI / 2)));
  for (let i = 1; i <= 10; i++) rows.push(CORNER + ((CARD_H - 2 * CORNER) * i) / 10);
  for (let i = 1; i <= 5; i++) rows.push(CARD_H - CORNER + CORNER * Math.sin((i / 5) * Math.PI / 2));
  const positions = [];
  const uvs = [];
  const index = [];
  rows.forEach((v, r) => {
    const edge = Math.min(v, CARD_H - v);
    const inset = edge < CORNER ? CORNER - Math.sqrt(Math.max(0, CORNER ** 2 - (CORNER - edge) ** 2)) : 0;
    const half = 0.5 - inset;
    for (let c = 0; c <= cols; c++) {
      const x = -half + (2 * half * c) / cols;
      positions.push(x, v - CARD_H / 2, 0);
      uvs.push(x + 0.5, v / CARD_H);
      if (r > 0 && c > 0) {
        const d = r * (cols + 1) + c;
        const b = d - cols - 1;
        index.push(b - 1, b, d, b - 1, d, d - 1);
      }
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function cardMaterial(atlas) {
  const uniforms = {
    uAtlas: { value: atlas },
    uFace: { value: BLANK_CELL },
    uBendX: { value: 0 },
    uBendY: { value: 0 },
    uDim: { value: 0 },
    uGlow: { value: 0 },
  };
  const material = new MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uBendX;
        uniform float uBendY;
        varying vec2 vCardUv;`)
      .replace('#include <beginnormal_vertex>', `
        vCardUv = uv;
        vec3 objectNormal = normalize(vec3(-sin(position.x * uBendX), -sin(position.y * uBendY), 1.0));`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        transformed.z += uBendX * position.x * position.x * 0.5 + uBendY * position.y * position.y * 0.5;
        transformed.x *= 1.0 - uBendX * uBendX * position.x * position.x / 6.0;
        transformed.y *= 1.0 - uBendY * uBendY * position.y * position.y / 6.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uAtlas;
        uniform float uFace;
        uniform float uDim;
        uniform float uGlow;
        varying vec2 vCardUv;`)
      .replace('#include <map_fragment>', `
        float cell = gl_FrontFacing ? uFace : ${BACK_CELL.toFixed(1)};
        vec2 cardUv = vec2(gl_FrontFacing ? vCardUv.x : 1.0 - vCardUv.x, 1.0 - vCardUv.y);
        cardUv = mix(vec2(${ATLAS_INSET[0].toFixed(5)}, ${ATLAS_INSET[1].toFixed(5)}), vec2(${(1 - ATLAS_INSET[0]).toFixed(5)}, ${(1 - ATLAS_INSET[1]).toFixed(5)}), cardUv);
        vec2 cellAt = vec2(mod(cell, ${ATLAS_COLS.toFixed(1)}), floor(cell / ${ATLAS_COLS.toFixed(1)}));
        diffuseColor.rgb *= texture2D(uAtlas, (cellAt + cardUv) / vec2(${ATLAS_COLS.toFixed(1)}, ${ATLAS_ROWS.toFixed(1)})).rgb;
        diffuseColor.rgb *= 1.0 - uDim * 0.62;`)
      .replace('#include <emissivemap_fragment>', `
        float rim = smoothstep(0.34, 0.5, max(abs(vCardUv.x - 0.5), abs(vCardUv.y - 0.5)));
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.25) * uGlow * (0.015 + rim * 0.55);`);
  };
  material.customProgramCacheKey = () => 'hokm-card';
  return { material, uniforms };
}

export class HokmScene {
  constructor(canvas, handlers, deck) {
    this.canvas = canvas;
    this.deck = deck;
    this.playing = false;
    this.handlers = handlers;
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.tweens = new Set();
    this.selected = new Set();
    this.legal = null;
    this.locked = new Set();
    this.hovered = null;
    this.shake = 0;
    this.sparks = [];
    this.you = 0;
    this.players = 2;
    this.spent = false;
    this.disposed = false;
    this.frame = this.frame.bind(this);
    this.lists = { stock: [], discard: [], mine: [], theirs: [], right: [], left: [], peek: [], next: [], trick: [], wonMine: [], wonTheirs: [], shown: [] };
  }

  async init() {
    const drawn = this.deck;
    const atlasCanvas = await drawAtlas(drawn);
    if (this.disposed) return;
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene = new Scene();
    this.scene.background = new Color('#071631');
    this.camera = new PerspectiveCamera(FOV, 1, 1, 60);

    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const texture = (source) => {
      const t = new CanvasTexture(source);
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = anisotropy;
      return t;
    };
    const atlas = texture(atlasCanvas);
    atlas.flipY = false;
    this.atlas = atlas;

    const table = new Mesh(new PlaneGeometry(17, 17), new MeshStandardMaterial({ map: texture(drawTable()), roughness: 0.95 }));
    table.position.set(0, 0.35, -0.01);
    table.receiveShadow = true;
    this.scene.add(table);

    this.scene.add(new HemisphereLight('#fff6e4', '#8fa9d0', 2.3));
    const sun = new DirectionalLight('#fff6e6', 2.1);
    sun.position.set(-3, 1.6, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.01;
    sun.shadow.radius = 4;
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 6, bottom: -6, near: 1, far: 20 });
    this.scene.add(sun);

    const geometry = cardGeometry();
    this.cards = Array.from({ length: 52 }, (_, i) => {
      const { material, uniforms } = cardMaterial(atlas);
      const mesh = new Mesh(geometry, material);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return {
        mesh, uniforms, seed: i, face: null, tween: null,
        pos: new Vector3(), base: new Quaternion(), flip: FACE_DOWN, scale: 1, bendX: 0, bendY: 0,
      };
    });
    this.cards.forEach((card) => { card.mesh.userData.card = card; });

    this.confetti = new InstancedMesh(new PlaneGeometry(0.09, 0.055), new MeshBasicMaterial({ side: DoubleSide }), CONFETTI);
    this.confetti.instanceMatrix.setUsage(DynamicDrawUsage);
    this.confetti.frustumCulled = false;
    this.confetti.count = 0;
    this.scene.add(this.confetti);

    this.raycaster = new Raycaster();
    this.lists.stock = [...this.cards];
    this.resize();
    this.snapAll();
    this.listen();
    this.wake();
    if (drawn !== this.deck) this.setDeck(this.deck);
  }

  async setDeck(deck) {
    this.deck = deck;
    if (!this.atlas) return;
    const canvas = await drawAtlas(deck);
    if (this.disposed || deck !== this.deck) return;
    if (this.playing || this.calm) {
      this.useAtlas(canvas);
      return;
    }
    playSound('riffle');
    const flips = ['stock', 'theirs', 'right', 'left', 'mine', 'peek', 'next', 'trick'].flatMap((list) => this.lists[list].map((card, i) => {
      const pose = this.poseOf(list, i, card);
      card.flip -= Math.PI * 2;
      return this.move(card, pose, { ms: 620, delay: list === 'stock' ? 0 : i * 22, by: ease.inOut, arc: list === 'stock' ? 0 : 0.25 });
    }));
    await this.wait(300);
    if (this.disposed || deck !== this.deck) return;
    this.useAtlas(canvas);
    this.burst(new Vector3(0, 0.4, 0.8), Object.values(DECKS[deck].suits).concat(DECKS[deck].trim), 70, 3.4);
    await Promise.all(flips);
  }

  useAtlas(canvas) {
    const old = this.atlas.image;
    this.atlas.image = canvas;
    this.atlas.needsUpdate = true;
    old.width = 0;
    old.height = 0;
    this.wake();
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
      const card = this.cardAt(e);
      const live = card && (!this.legal || this.legal.has(card.face.id)) ? card : null;
      this.canvas.style.cursor = live ? 'pointer' : '';
      if (live === this.hovered) return;
      this.hovered = live;
      this.layoutHand(140);
    };
    this.canvas.addEventListener('pointerdown', down);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointermove', move);
    this.unlisten = () => {
      this.canvas.removeEventListener('pointerdown', down);
      this.canvas.removeEventListener('pointerup', up);
      this.canvas.removeEventListener('pointermove', move);
    };
  }

  dispose() {
    this.disposed = true;
    this.resizer?.disconnect();
    this.unlisten?.();
    if (!this.renderer) return;
    cancelAnimationFrame(this.raf);
    this.scene.traverse((node) => {
      node.geometry?.dispose();
      node.material?.map?.dispose();
      node.material?.dispose();
    });
    this.cards[0].uniforms.uAtlas.value.dispose();
    this.renderer.dispose();
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    const tan = Math.tan((FOV * Math.PI) / 360);
    const aspect = w / h;
    this.reach = Math.max(2.35 / (tan * aspect), 3.9 / tan);
    this.camera.aspect = aspect;
    this.home = new Vector3(0, 0.25 - this.reach * Math.sin(TILT), this.reach * Math.cos(TILT));
    this.camera.position.copy(this.home);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0.25, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.facing = this.camera.quaternion.clone();
    this.halfWidth = this.reach * tan * aspect;
    this.wake();
  }

  onScreen(x, y, width, { lift = 0, turn = 0, flip = 0, bendX = 0, bendY = 0 } = {}) {
    const depth = this.reach * 0.62 - lift;
    const unit = (2 * depth * Math.tan((FOV * Math.PI) / 360)) / this.h;
    const pos = new Vector3((x - this.w / 2) * unit, (this.h / 2 - y) * unit, -depth);
    pos.applyQuaternion(this.facing).add(this.home);
    return { pos, base: this.facing.clone().multiply(turned(turn)), flip, scale: width * unit, bendX, bendY, shadow: false };
  }

  onTable(x, y, layer, { turn = 0, flip = FACE_DOWN, z = 0, base, bendX = 0, scale = 1 } = {}) {
    return { pos: new Vector3(x, y, 0.004 + layer * LAYER + z), base: base || turned(turn), flip, scale, bendX, bendY: 0, shadow: true };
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
    const step = Math.min(width * (n <= 6 ? 0.8 : 0.72), (this.w - width - 20) / Math.max(1, count - 1));
    const middle = at - (count - 1) / 2;
    const bottom = this.h - this.bottomGap() - (width * CARD_H) / 2;
    const y = bottom - (rows === 2 && row === 0 ? width * 0.86 : 0) + middle * middle * (rows === 2 ? 0.7 : 1.4);
    const raised = this.selected.has(card.face?.id) ? width * 0.32 : this.hovered === card ? width * 0.14 : 0;
    return this.onScreen(this.w / 2 + middle * step, y - raised, width, {
      lift: 0.1 + row * 0.35 + at * 0.025, turn: -middle * 0.022, bendX: 0.16, flip: card.face && !card.face.rank ? FACE_DOWN : 0,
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

  apply(card) {
    const { mesh, uniforms } = card;
    mesh.position.copy(card.pos);
    mesh.quaternion.copy(card.base).multiply(new Quaternion().setFromAxisAngle(SIDE, card.flip));
    mesh.scale.setScalar(card.scale);
    uniforms.uBendX.value = card.bendX;
    uniforms.uBendY.value = card.bendY;
  }

  stop(card) {
    if (!card.tween) return;
    this.tweens.delete(card.tween);
    card.tween.done();
    card.tween = null;
  }

  move(card, to, { ms = 400, delay = 0, arc = 0, spin = 0, by = ease.out, curl = 0, sound = null } = {}) {
    this.stop(card);
    if (this.calm) ms = Math.min(ms, 160);
    return new Promise((done) => {
      const from = { pos: card.pos.clone(), base: card.base.clone(), flip: card.flip, scale: card.scale, bendX: card.bendX, bendY: card.bendY };
      const start = performance.now() + delay;
      let begun = false;
      const tween = {
        done,
        step: (now) => {
          if (now < start) return false;
          if (!begun) {
            begun = true;
            card.mesh.castShadow = to.shadow;
            if (sound) playSound(sound);
          }
          const t = Math.min(1, (now - start) / ms);
          const e = by(t);
          const hump = Math.sin(Math.PI * t);
          card.pos.lerpVectors(from.pos, to.pos, e);
          card.pos.z += arc * hump;
          card.base.slerpQuaternions(from.base, to.base, Math.min(1, e));
          if (spin) card.base.multiply(turned(spin * (1 - e)));
          card.flip = from.flip + (to.flip - from.flip) * Math.min(1, e);
          card.scale = from.scale + (to.scale - from.scale) * e;
          card.bendX = from.bendX + (to.bendX - from.bendX) * e;
          card.bendY = from.bendY + (to.bendY - from.bendY) * e + curl * hump;
          this.apply(card);
          if (t < 1) return false;
          card.tween = null;
          return true;
        },
      };
      card.tween = tween;
      this.tweens.add(tween);
      this.wake();
    });
  }

  fade(card, key, value, ms = 180) {
    const uniform = card.uniforms[key];
    const from = uniform.value;
    if (from === value) return;
    const start = performance.now();
    this.tweens.add({
      done: () => {},
      step: (now) => {
        const t = Math.min(1, (now - start) / ms);
        uniform.value = from + (value - from) * t;
        return t === 1;
      },
    });
    this.wake();
  }

  wait(ms) {
    const end = performance.now() + (this.calm ? ms * 0.6 : ms);
    return new Promise((done) => {
      this.tweens.add({ done, step: (now) => now >= end });
      this.wake();
    });
  }

  wake() {
    if (this.raf || this.disposed || !this.cards) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  frame(now) {
    this.raf = null;
    if (this.disposed) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const tween of [...this.tweens]) {
      if (!tween.step(performance.now())) continue;
      this.tweens.delete(tween);
      tween.done();
    }
    this.stepSparks(dt);
    this.camera.position.copy(this.home);
    if (this.shake > 0.002) {
      this.camera.position.x += Math.sin(now * 0.09) * this.shake;
      this.camera.position.y += Math.cos(now * 0.075) * this.shake;
      this.shake *= Math.exp(-dt * 9);
    } else this.shake = 0;
    this.renderer.render(this.scene, this.camera);
    if (this.tweens.size > 0 || this.sparks.length > 0 || this.shake > 0) this.raf = requestAnimationFrame(this.frame);
  }

  jolt(amount) {
    if (!this.calm) this.shake = Math.max(this.shake, amount);
    this.wake();
  }

  burst(at, colors, count = 60, power = 3.2) {
    if (this.calm) return;
    for (let i = 0; i < count && this.sparks.length < CONFETTI; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = power * (0.35 + Math.random() * 0.75);
      this.sparks.push({
        pos: at.clone(),
        v: new Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed, 1 + Math.random() * power * 1.1),
        axis: new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: 5 + Math.random() * 12,
        angle: Math.random() * 6,
        life: 0.9 + Math.random() * 0.8,
        color: new Color(colors[i % colors.length]),
      });
    }
    this.wake();
  }

  stepSparks(dt) {
    if (this.sparks.length === 0 && this.confetti.count === 0) return;
    this.sparks = this.sparks.filter((s) => (s.life -= dt) > 0);
    const matrix = new Matrix4();
    const q = new Quaternion();
    const size = new Vector3();
    this.sparks.forEach((s, i) => {
      s.v.z -= 6.5 * dt;
      s.v.multiplyScalar(1 - 1.4 * dt);
      s.pos.addScaledVector(s.v, dt);
      if (s.pos.z < 0.05) s.pos.z = 0.05;
      s.angle += s.spin * dt;
      size.setScalar(Math.min(1, s.life * 2.5));
      this.confetti.setMatrixAt(i, matrix.compose(s.pos, q.setFromAxisAngle(s.axis, s.angle), size));
      this.confetti.setColorAt(i, s.color);
    });
    this.confetti.count = this.sparks.length;
    this.confetti.instanceMatrix.needsUpdate = true;
    if (this.confetti.instanceColor) this.confetti.instanceColor.needsUpdate = true;
  }

  setFace(card, face) {
    card.face = face;
    card.uniforms.uFace.value = face?.rank ? cellOf(face) : BLANK_CELL;
  }

  cardAt(e) {
    const rect = this.canvas.getBoundingClientRect();
    const point = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    const hits = this.raycaster.intersectObjects(this.lists.mine.map((c) => c.mesh), false);
    return hits[0]?.object.userData.card || null;
  }

  settleList(list, ms, options = {}) {
    return Promise.all(this.lists[list].map((card, i) => this.move(card, this.poseOf(list, i, card), { ms, ...options })));
  }

  layoutHand(ms = 260) {
    return this.settleList('mine', ms);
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

  snapAll() {
    for (const list of Object.keys(this.lists)) {
      this.lists[list].forEach((card, i) => {
        if (card.tween) return;
        const pose = this.poseOf(list, i, card);
        Object.assign(card, { base: pose.base, flip: pose.flip, scale: pose.scale, bendX: pose.bendX, bendY: pose.bendY });
        card.pos.copy(pose.pos);
        card.mesh.castShadow = pose.shadow;
        this.apply(card);
      });
    }
    this.wake();
  }

  sync(view) {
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
    const faces = (cards) => cards.map((c) => c.face?.id).join();
    const matches = Object.entries(wanted).every(([list, n]) => lists[list].length === n)
      && faces(lists.mine) === view.hand.map((c) => c.id).join();
    if (matches) return;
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
    lists.mine.forEach((card, i) => this.setFace(card, view.hand[i]));
    lists.trick.forEach((card, i) => {
      card.owner = view.trick[i].p;
      this.setFace(card, view.trick[i].card);
    });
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

  async riffle(pace) {
    const deck = this.lists.stock;
    const [x, y] = DECK;
    const half = 26;
    const tilt = (side) => new Quaternion().setFromAxisAngle(SIDE, side * 0.24);
    const each = (fn) => Promise.all(deck.map((card, i) => fn(card, i % half, i < half ? -1 : 1, i)));
    playSound('sweep');
    await each((card, k, side) => this.move(card, this.onTable(x + side * 0.66, y, k), { ms: 190 * pace, by: ease.inOut, arc: side > 0 ? 0.25 : 0.08 }));
    await each((card, k, side) => this.move(card, this.onTable(x + side * 0.62, y, k, { z: 0.16, base: tilt(side), bendX: -0.75 }), { ms: 130 * pace }));
    playSound('riffle');
    const mixed = [];
    for (let k = 0; k < half; k++) mixed.push(deck[k], deck[half + k]);
    await Promise.all(mixed.map((card, i) => {
      const side = i % 2 ? 1 : -1;
      return this.move(card, this.onTable(x + side * 0.27, y, i), { ms: 170 * pace, delay: Math.floor(i / 2) * 15 * pace, by: ease.slam });
    }));
    await Promise.all(mixed.map((card, i) => {
      const side = i % 2 ? 1 : -1;
      return this.move(card, this.onTable(x + side * 0.13, y, i, { z: 0.34, bendX: 1.15 }), { ms: 130 * pace });
    }));
    playSound('flick');
    this.lists.stock = mixed;
    await Promise.all(mixed.map((card, i) => this.move(card, this.poseOf('stock', i, card), { ms: 170 * pace, delay: i * 1.5 * pace, by: ease.slam })));
    this.jolt(0.025);
  }

  async on_ace(e) {
    const personAt = (seat) => this.from?.indexOf(seat) ?? seat;
    await this.dealShown(e.cards, (i) => personAt((e.first + i) % this.players));
    const ace = this.lists.shown.at(-1);
    this.handlers.onEffect?.({ t: 'hakem', p: e.hakem });
    playSound('hakem');
    buzz(40);
    this.fade(ace, 'uGlow', 1, 300);
    await this.move(ace, this.heroPose(), { ms: 480, by: ease.back, spin: Math.PI * 2 });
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
      return this.move(card, this.poseOf('shown', shown.length - 1, card), { ms: 330, delay: i * step, arc: 0.7, spin: jitter(i) * 1.5, curl: 0.5, sound: 'flick' });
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
      this.move(crown, this.heroPose(-1), { ms: 480, by: ease.back }),
      this.move(ace, this.heroPose(1), { ms: 480, by: ease.back, spin: Math.PI * 2 }),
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
    const teams = this.players === 4;
    const mine = e.hands[this.you] || Array.from({ length: 5 }, (_, i) => ({ id: `down${i}` }));
    const taken = [0, 0, 0, 0];
    const moves = [];
    const dealt = Array.from({ length: teams ? 20 : 12 }, (_, i) => ({ p: (e.first + i) % this.players, card: this.lists.stock.pop() }));
    for (let p = 0; p < this.players; p++) this.lists[this.handOf(p)] = dealt.filter((d) => d.p === p).map((d) => d.card);
    dealt.forEach(({ p, card }, i) => {
      const k = taken[p]++;
      const own = p === this.you;
      this.setFace(card, own ? mine[k] : null);
      moves.push(this.move(card, this.poseOf(this.handOf(p), k, card), {
        ms: 430, delay: i * (teams ? TEAM_DEAL_STEP_MS : DEAL_STEP_MS), arc: 0.5, spin: own ? 1.6 : -1.6, curl: 0.45, sound: 'flick',
      }));
    });
    await Promise.all(moves);
    if (teams) return;
    this.stockMoved = true;
    await this.settleList('stock', 320, { by: ease.inOut });
  }

  async on_rest(e) {
    const mine = e.hands[this.you];
    const { lists } = this;
    const dealt = Array.from({ length: 32 }, (_, i) => ({ p: (e.first + i) % 4, card: lists.stock.pop() }));
    const known = new Map(lists.mine.filter((c) => c.face?.rank).map((c) => [c.face.id, c]));
    const fresh = [...(known.size > 0 ? [] : lists.mine), ...dealt.filter((d) => d.p === this.you).map((d) => d.card)];
    const held = new Set(lists.mine);
    lists.mine = mine.map((face) => {
      const card = known.get(face.id) || fresh.shift();
      this.setFace(card, face);
      return card;
    });
    for (const { p, card } of dealt) if (p !== this.you) lists[this.handOf(p)].push(card);
    const at = new Map(dealt.map(({ card }, i) => [card, i * REST_STEP_MS]));
    await Promise.all(['mine', 'right', 'theirs', 'left'].flatMap((list) => lists[list].map((card, i) => this.move(card, this.poseOf(list, i, card), {
      ms: 430, delay: at.get(card) ?? 0, arc: held.has(card) ? 0.2 : 0.5, sound: at.has(card) ? 'flick' : null,
    }))));
  }

  toDiscard(card, options = {}) {
    this.lists.discard.push(card);
    const pose = this.poseOf('discard', this.lists.discard.length - 1, card);
    return this.move(card, pose, { ms: 360, arc: 0.45, spin: 2.6, curl: 0.4, sound: 'flick', ...options }).then(() => {
      if (this.lists.discard.includes(card)) this.setFace(card, null);
    });
  }

  async on_keep(e) {
    const mine = e.p === this.you;
    const list = mine ? 'mine' : 'theirs';
    const tossed = mine ? new Set(e.tossed.map((c) => c.id)) : null;
    const out = this.lists[list].filter((card, i) => (mine ? tossed.has(card.face.id) : i % 2 === 0));
    this.lists[list] = this.lists[list].filter((card) => !out.includes(card));
    await Promise.all([...out.map((card, i) => this.toDiscard(card, { delay: i * 90 })), this.settleList(list, 380)]);
  }

  async on_trump(e) {
    this.handlers.onEffect?.({ t: 'trump', p: e.p, suit: e.suit });
    playSound('trump');
    buzz(30);
    await this.wait(240);
    this.burst(new Vector3(0, 0.4, 0.6), [suitColor(this.deck, e.suit), '#e9b44c', '#fdf8ec'], 80, 3.4);
    this.jolt(0.05);
    await this.wait(1050);
  }

  async on_peek(e) {
    const card = this.lists.stock.pop();
    if (!card) return;
    this.lists.peek = [card];
    this.setFace(card, e.card || (e.dark && e.p === this.you ? { id: 'blind' } : null));
    if (e.next) this.showNext(e.next);
    await this.move(card, this.poseOf('peek', 0, card), { ms: 370, arc: 0.4, curl: -0.4, sound: 'flick', by: ease.out });
  }

  showNext(face) {
    const card = this.lists.stock.pop();
    if (!card) return null;
    this.lists.next = [card];
    this.setFace(card, face);
    return this.move(card, this.poseOf('next', 0, card), { ms: 370, delay: 50, arc: 0.4, curl: -0.4, by: ease.out });
  }

  async on_draw(e) {
    const [first] = this.lists.peek;
    this.lists.peek = [];
    const ahead = this.lists.next.pop();
    const second = ahead || this.lists.stock.pop();
    if (!first || !second) return;
    if (e.p !== this.you) {
      const [kept, thrown] = e.take ? [first, second] : [second, first];
      this.lists.theirs.push(kept);
      await Promise.all([
        this.settleList('theirs', 340),
        this.toDiscard(thrown, { delay: e.take ? 200 : 0 }),
      ]);
      return;
    }
    const intoHand = (card) => {
      this.lists.mine = [...this.lists.mine, card].sort(sortCards);
      playSound('flick');
      return this.layoutHand(330);
    };
    if (e.first) this.setFace(first, e.first);
    this.setFace(second, e.next);
    if (ahead) {
      await Promise.all(e.take ? [intoHand(first), this.toDiscard(second)] : [this.toDiscard(first), intoHand(second)]);
      return;
    }
    const leaving = e.take ? intoHand(first) : this.toDiscard(first);
    await this.wait(130);
    await this.move(second, this.peekPose(true), { ms: 290, arc: 0.35, sound: 'flick' });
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
    const card = mine ? cards.find((c) => c.face?.id === (e.slot || e.card.id)) : cards[Math.floor(cards.length / 2)];
    if (!card) return;
    this.lists[list] = cards.filter((c) => c !== card);
    this.hovered = null;
    card.owner = e.p;
    this.lists.trick.push(card);
    this.setFace(card, e.card);
    this.fade(card, 'uDim', 0, 80);
    const cut = next?.t === 'trick' && next.cut;
    playSound('flick');
    this.settleList(list, 260);
    await this.move(card, this.poseOf('trick', this.lists.trick.length - 1, card), {
      ms: cut ? 400 : 320, arc: cut ? 2.2 : 0.9, spin: cut ? Math.PI * 2 : mine ? 0.5 : -0.5, by: ease.slam, curl: -0.5,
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
    const won = e.winner === teamOf(this.you);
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
    if (e.p !== this.you) {
      await this.wait(500);
      await Promise.all(this.lists.mine.map(async (card, i) => {
        const pose = this.poseOf('mine', i, card);
        const up = { ...pose, pos: pose.pos.clone().add(new Vector3(0, 0.14, 0)) };
        await this.move(card, up, { ms: 170, delay: i * 45 });
        await this.move(card, pose, { ms: 220 });
      }));
      return;
    }
    const cards = [...this.lists.theirs];
    cards.forEach((card, i) => this.setFace(card, e.hand[i]));
    await Promise.all(cards.map((card, i) => this.move(card, this.spreadPose(i, cards.length), { ms: 420, delay: i * 26, by: ease.back, curl: -0.3, sound: 'flick' })));
    await new Promise((done) => {
      const end = performance.now() + SPY_MS;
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
    const out = lists.mine.find((c) => c.face?.id === e.lost?.id) || random(lists.mine);
    const into = random(lists.theirs);
    if (!out || !into) return;
    const slot = out.face;
    lists.mine = lists.mine.filter((c) => c !== out);
    const side = this.w * 0.17;
    const width = Math.min(120, this.h * 0.16);
    this.fade(out, 'uGlow', 0.7, 200);
    await this.wait(350);
    this.setFace(into, e.gained || null);
    await Promise.all([
      this.move(out, this.onScreen(this.w / 2 - side, this.h * 0.43, width, { lift: 1.6, flip: e.lost ? 0 : FACE_DOWN }), { ms: 420, spin: -Math.PI, sound: 'flick' }),
      this.move(into, this.onScreen(this.w / 2 + side, this.h * 0.43, width, { lift: 1.7, flip: e.gained ? 0 : FACE_DOWN }), { ms: 420, spin: Math.PI, sound: 'flick' }),
    ]);
    await this.wait(750);
    this.fade(out, 'uGlow', 0, 200);
    lists.theirs = lists.theirs.map((c) => (c === into ? out : c));
    if (e.gained) lists.mine = [...lists.mine, into].sort(sortCards);
    else {
      this.setFace(into, slot);
      lists.mine = [...lists.mine, into].sort((a, b) => Number(a.face.id.slice(3)) - Number(b.face.id.slice(3)));
    }
    playSound('sweep');
    await Promise.all([this.settleList('mine', 420, { by: ease.inOut }), this.settleList('theirs', 420, { by: ease.inOut })]);
    this.setFace(out, null);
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
    await this.settleList(list, ms, { by: ease.back, spin: 0.8 });
  }

  tradePose(i, n, shown) {
    const width = Math.min(120, this.h * 0.16);
    return this.onScreen(this.w / 2 + (i - (n - 1) / 2) * width * 1.1, this.h * 0.43, width, { lift: 1.6 + i * 0.05, flip: shown ? 0 : FACE_DOWN });
  }

  async trade(e, lost, got) {
    this.announce(e);
    const { lists } = this;
    const mine = e.p === this.you;
    const list = mine ? 'mine' : 'theirs';
    const out = mine ? lists.mine.filter((c) => lost.some((face) => face.id === c.face?.id)) : shuffled(lists.theirs).slice(0, e.t === 'reroll' ? 2 : 1);
    const into = lists.discard.splice(-out.length);
    if (into.length < out.length) return;
    lists[list] = lists[list].filter((c) => !out.includes(c));
    into.forEach((card, i) => {
      this.setFace(card, got?.[i] || null);
      this.fade(card, 'uGlow', 0.6, 250);
    });
    await Promise.all([
      ...out.map((card, i) => this.toDiscard(card, { ms: 460, delay: i * 80, spin: e.t === 'reroll' ? Math.PI * 4 : 2.6 })),
      ...into.map((card, i) => this.move(card, this.tradePose(i, into.length, mine), { ms: 480, delay: 160 + i * 90, by: ease.back, spin: e.t === 'reroll' ? Math.PI * 4 : -Math.PI, sound: 'flick' })),
    ]);
    await this.wait(mine ? 520 : 200);
    into.forEach((card) => this.fade(card, 'uGlow', 0, 200));
    lists[list].push(...into);
    if (mine) lists.mine.sort(sortCards);
    playSound('sweep');
    await this.settleList(list, 360, { by: ease.inOut });
  }

  on_rescue(e) {
    return this.trade(e, [e.lost], [e.got]);
  }

  on_reroll(e) {
    return this.trade(e, e.lost, e.got);
  }

  async on_foresee(e) {
    this.announce(e);
    const top = this.lists.stock.slice(-6);
    top.forEach((card) => this.fade(card, 'uGlow', 0.7, 200));
    await Promise.all(top.map(async (card, i) => {
      const pose = this.poseOf('stock', this.lists.stock.indexOf(card), card);
      const up = { ...pose, pos: pose.pos.clone().add(new Vector3((i - 2.5) * 0.16, 0.12, 0.35)) };
      await this.move(card, up, { ms: 260, delay: i * 30 });
      await this.move(card, pose, { ms: 240, by: ease.inOut });
    }));
    top.forEach((card) => this.fade(card, 'uGlow', 0, 200));
    if (!e.next) return;
    const [peek] = this.lists.peek;
    const shown = this.showNext(e.next);
    playSound('flick');
    await Promise.all([shown, peek && this.move(peek, this.poseOf('peek', 0, peek), { ms: 300 })]);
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
    const caught = known.size > 0 ? this.lists.mine.filter((c) => known.has(c.face?.id)) : shuffled(this.lists[list]).slice(0, 2);
    await Promise.all(caught.map(async (card, i) => {
      const pose = this.poseOf(list, this.lists[list].indexOf(card), card);
      const up = { ...pose, pos: pose.pos.clone().add(new Vector3(0, mine ? 0.2 : -0.2, 0.05)) };
      await this.move(card, up, { ms: 200, delay: i * 110 });
      for (const side of [1, -1, 1]) await this.move(card, { ...up, base: up.base.clone().multiply(turned(side * 0.12)) }, { ms: 80 });
      this.fade(card, 'uDim', 1, 160);
      await this.move(card, pose, { ms: 200, by: ease.slam });
      this.jolt(0.05);
    }));
    if (!mine) {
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
    if (e.p !== this.you) return;
    this.lists.mine.forEach((card, i) => this.setFace(card, e.hand[i]));
    playSound('sweep');
    await this.settleList('mine', 420, { by: ease.inOut });
  }
}
