import {
  BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion,
  Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { CARD_H, drawAtlas, cellOf, ATLAS_COLS, ATLAS_ROWS, ATLAS_INSET, BACK_CELL, BLANK_CELL } from '../hokm/cardArt.js';
import { playSound } from '../hokm/sound.js';

export { CARD_H };
export const CORNER = 0.075;
export const LAYER = 0.0046;
export const FOV = 40;
export const TILT = 0.5;
export const UP = new Vector3(0, 0, 1);
export const SIDE = new Vector3(0, 1, 0);
const SHADOW_BELOW = 1.4;
const FRAME_MS = 17;
export const FACE_DOWN = Math.PI;
export const DECK = [0, 0.55];
const CONFETTI = 220;

export const ease = {
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  slam: (t) => t ** 2.4,
  back: (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  glide: (t) => 1 - (1 - t ** 1.5) ** 2.6,
  lift: (t) => ease.back(t ** 1.5),
};

export const jitter = (n) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};
export const shuffled = (cards) => {
  const list = [...cards];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};
export const turned = (angle) => new Quaternion().setFromAxisAngle(UP, angle);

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

export class CardScene {
  constructor(canvas, handlers, deck) {
    this.canvas = canvas;
    this.deck = deck;
    this.playing = false;
    this.handlers = handlers;
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.tweens = new Set();
    this.selected = new Set();
    this.hovered = null;
    this.pointer = null;
    this.handHeld = false;
    this.handWaits = false;
    this.shake = 0;
    this.sparks = [];
    this.disposed = false;
    this.speed = 1;
    this.clock = performance.now();
    this.tickedAt = this.clock;
    this.frame = this.frame.bind(this);
    this.pool = 52;
    this.lists = { stock: [], mine: [] };
  }

  async init() {
    const drawn = this.deck;
    const atlasCanvas = await drawAtlas(this.deckLook());
    if (this.disposed) return;
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene = new Scene();
    const look = this.look();
    this.scene.background = new Color(look.background);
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

    const table = new Mesh(new PlaneGeometry(17, 17), new MeshStandardMaterial({ map: texture(look.cloth), roughness: 0.95 }));
    table.position.set(0, 0.35, -0.01);
    table.receiveShadow = true;
    this.scene.add(table);
    this.table = table;

    this.scene.add(new HemisphereLight('#fff6e4', look.ground, 2.3));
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
    this.cards = Array.from({ length: this.pool }, (_, i) => {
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
    const canvas = await drawAtlas(this.deckLook());
    if (this.disposed || deck !== this.deck) return;
    if (this.playing || this.calm) {
      this.useAtlas(canvas);
      return;
    }
    playSound('riffle');
    const flips = this.flipping().flatMap((list) => this.lists[list].map((card, i) => {
      const pose = this.poseOf(list, i, card);
      card.flip -= Math.PI * 2;
      return this.move(card, pose, { ms: 620, delay: list === 'stock' ? 0 : i * 22, by: ease.inOut, arc: list === 'stock' ? 0 : 0.25 });
    }));
    await this.wait(300);
    if (this.disposed || deck !== this.deck) return;
    this.useAtlas(canvas);
    this.burst(new Vector3(0, 0.4, 0.8), this.deckColors(), 70, 3.4);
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

  now() {
    const at = performance.now();
    this.clock += (at - this.tickedAt) * this.speed;
    this.tickedAt = at;
    return this.clock;
  }

  setSpeed(speed) {
    this.now();
    this.speed = speed;
    this.wake();
  }

  cut() {
    this.tweens.clear();
    this.sparks = [];
    this.shake = 0;
    this.playing = false;
    this.handHeld = false;
    this.handWaits = false;
    for (const card of this.cards) {
      card.tween = null;
      card.uniforms.uDim.value = 0;
      card.uniforms.uGlow.value = 0;
    }
  }

  zoomFor() {
    return 1;
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const zoom = this.zoomFor(w, h);
    this.w = w / zoom;
    this.h = h / zoom;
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

  move(card, to, { ms = 400, delay = 0, arc = 0, spin = 0, twist = 0, by = ease.out, curl = 0, peak = 1, sound = null, light = false } = {}) {
    this.stop(card);
    if (this.calm) {
      ms = Math.min(ms, 160);
      spin = 0;
      twist = 0;
    }
    return new Promise((done) => {
      const from = { pos: card.pos.clone(), base: card.base.clone(), flip: card.flip, scale: card.scale, bendX: card.bendX, bendY: card.bendY };
      const called = this.now();
      let start = null;
      let begun = false;
      const tween = {
        done,
        light,
        step: (now) => {
          start ??= Math.max(called, now - FRAME_MS * this.speed) + delay;
          if (now < start) return false;
          if (!begun) {
            begun = true;
            if (sound) playSound(sound);
          }
          const t = Math.min(1, (now - start) / ms);
          const e = by(t);
          const hump = Math.sin(Math.PI * t ** peak);
          card.pos.lerpVectors(from.pos, to.pos, e);
          card.pos.z += arc * hump;
          card.mesh.castShadow = to.shadow && card.pos.z < SHADOW_BELOW;
          card.base.slerpQuaternions(from.base, to.base, Math.min(1, e));
          if (spin) card.base.multiply(turned(spin * (1 - e)));
          if (twist) card.base.multiply(turned(twist * Math.sin(Math.PI * t ** 1.5) * (1 - t)));
          card.flip = from.flip + (to.flip - from.flip) * Math.min(1, e);
          card.scale = from.scale + (to.scale - from.scale) * e;
          card.bendX = from.bendX + (to.bendX - from.bendX) * e;
          card.bendY = from.bendY + (to.bendY - from.bendY) * e + curl * hump;
          this.apply(card);
          if (t < 1) return false;
          card.tween = null;
          if (this.handWaits && !this.handFlies()) this.easeHand();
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
    const start = this.now();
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
    const end = this.now() + (this.calm ? ms * 0.6 : ms);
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
    const dt = Math.min(0.05, (now - this.last) / 1000) * this.speed;
    this.last = now;
    for (const tween of [...this.tweens]) {
      if (!tween.step(this.now())) continue;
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
    if (this.speed === 0) return;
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

  handFlies() {
    return this.lists.mine.some((card) => card.tween && !card.tween.light);
  }

  layoutHand(ms = 260, by = ease.out) {
    if (this.handHeld) return;
    this.handWaits = this.handFlies();
    if (!this.handWaits) this.settleList('mine', ms, { by, light: true });
  }

  easeHand() {
    if (this.pointer) {
      for (const card of this.lists.mine) card.mesh.updateMatrixWorld();
      this.pointAt(this.cardAt(this.pointer));
    }
    this.layoutHand(240, ease.inOut);
  }

  holdHand() {
    this.handHeld = true;
    this.pointAt(null);
  }

  releaseHand() {
    if (!this.handHeld) return;
    this.handHeld = false;
    this.easeHand();
  }

  canHover() {
    return true;
  }

  pointAt(card) {
    const next = card && this.canHover(card) ? card : null;
    const changed = next !== this.hovered;
    this.hovered = next;
    this.canvas.style.cursor = next ? 'pointer' : '';
    return changed;
  }

  hoverAt({ clientX, clientY }) {
    this.pointer = { clientX, clientY };
    if (!this.handHeld && this.pointAt(this.cardAt(this.pointer))) this.layoutHand(140);
  }

  settleList(list, ms, options = {}) {
    return Promise.all(this.lists[list].map((card, i) => this.move(card, this.poseOf(list, i, card), { ms, ...options })));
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

  deckAt() {
    return DECK;
  }

  async riffle(pace) {
    const deck = this.lists.stock;
    const [x, y] = this.deckAt();
    const half = deck.length / 2;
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
      return this.move(card, this.onTable(x + side * 0.27, y, i), { ms: 170 * pace, delay: ((Math.floor(i / 2) * 390) / half) * pace, by: ease.slam });
    }));
    await Promise.all(mixed.map((card, i) => {
      const side = i % 2 ? 1 : -1;
      return this.move(card, this.onTable(x + side * 0.13, y, i, { z: 0.34, bendX: 1.15 }), { ms: 130 * pace });
    }));
    playSound('flick');
    this.lists.stock = mixed;
    await Promise.all(mixed.map((card, i) => this.move(card, this.poseOf('stock', i, card), { ms: 170 * pace, delay: ((i * 39) / half) * pace, by: ease.slam })));
    this.jolt(0.025);
  }
}
