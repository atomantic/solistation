// Frost on the cryo pods. The surveyor's lid carries a live density map that a
// hand (or time) wipes clear; the crew's lids share one picture of old ice.
import * as THREE from 'three';
import { Builder, noGlow } from './builder.js';
import { rng, clamp } from './util.js';

const W = 320, H = 384, PX = 200; // pixels per metre of glass
const COLS = 10, ROWS = 12, CELL = 32;
const BRUSH = 0.17; // metres
const TAU = Math.PI * 2;

function sheet() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  return { canvas, ctx: canvas.getContext('2d') };
}

// Ice ferns growing in from the rim.
function ferns(ctx, r, n, style) {
  ctx.strokeStyle = style;
  ctx.lineCap = 'round';
  const grow = (x, y, a, len, depth) => {
    const steps = Math.max(3, Math.round(len / 9));
    for (let i = 0; i < steps; i++) {
      const nx = x + Math.cos(a) * 9, ny = y + Math.sin(a) * 9;
      ctx.lineWidth = (depth === 0 ? 2.6 : depth === 1 ? 1.5 : 0.9) * (1 - 0.6 * i / steps);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      if (depth < 2) for (const s of [-1, 1]) grow(nx, ny, a + s * r.range(0.8, 1.1), len * 0.42 * (1 - i / steps), depth + 1);
      x = nx;
      y = ny;
      a += r.range(-0.12, 0.12);
    }
  };
  for (let i = 0; i < n; i++) {
    const p = r.next() * 2 * (W + H), side = p < W ? 0 : p < W + H ? 1 : p < 2 * W + H ? 2 : 3;
    const [x, y] = [[p, 0], [W, p - W], [p - W - H, H], [0, p - 2 * W - H]][side];
    grow(x, y, [1, 2, 3, 0][side] * Math.PI / 2 + r.range(-0.7, 0.7), r.range(50, 130), 0);
  }
}

function soft(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(0,0,0,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

// The gleam that says "glass": two slanted streaks.
function gleam(ctx, style) {
  ctx.fillStyle = style;
  for (const [x, w] of [[70, 26], [112, 9]]) {
    ctx.beginPath();
    ctx.moveTo(x + 60, 0);
    ctx.lineTo(x + 60 + w, 0);
    ctx.lineTo(x - 60 + w, H);
    ctx.lineTo(x - 60, H);
    ctx.fill();
  }
}

// Old ice: thin over the sleeper's face, thick everywhere else.
export function sleeperFrost() {
  const { canvas, ctx } = sheet(), r = rng(211);
  const g = ctx.createRadialGradient(W / 2, 128, 20, W / 2, 150, 250);
  g.addColorStop(0, 'rgba(226,243,252,0.1)');
  g.addColorStop(0.3, 'rgba(226,243,252,0.2)');
  g.addColorStop(0.62, 'rgba(226,243,252,0.62)');
  g.addColorStop(1, 'rgba(236,248,255,0.92)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ferns(ctx, r, 26, 'rgba(255,255,255,0.4)');
  gleam(ctx, 'rgba(255,255,255,0.22)');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Frost {
  constructor({ mats, lid, doorway }) {
    this.lid = lid;
    this.doorway = doorway;
    this.rng = rng(5);
    // what the ice looks like, and how much of it there is
    const look = sheet(), full = sheet(), r = rng(337);
    look.ctx.fillStyle = '#a9c8da';
    look.ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) {
      look.ctx.globalAlpha = r.range(0.05, 0.16);
      look.ctx.drawImage(soft(64, [[0, 1], [1, 0]]), r.range(-40, W), r.range(-40, H), r.range(40, 130), r.range(40, 130));
    }
    look.ctx.globalAlpha = 1;
    ferns(look.ctx, rng(41), 34, 'rgba(255,255,255,0.75)');
    const g = full.ctx.createRadialGradient(W / 2, H * 0.36, 30, W / 2, H * 0.42, 260);
    g.addColorStop(0, '#c4c4c4');
    g.addColorStop(0.5, '#dedede');
    g.addColorStop(1, '#ffffff');
    full.ctx.fillStyle = g;
    full.ctx.fillRect(0, 0, W, H);
    ferns(full.ctx, rng(41), 34, 'rgba(255,255,255,0.8)');
    this.full = full.canvas;

    const live = sheet();
    this.ctx = live.ctx;
    this.density = new THREE.CanvasTexture(live.canvas);
    this.density.generateMipmaps = false;
    this.density.minFilter = THREE.LinearFilter;
    const map = new THREE.CanvasTexture(look.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.material = noGlow(new THREE.MeshBasicMaterial({ map, alphaMap: this.density, color: 0x9fb6c9, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.brush = soft(64, [[0, 0.95], [0.55, 0.85], [1, 0]]);
    this.thaw = soft(64, [[0, 0.5], [0.4, 0.3], [1, 0]]);
    this.left = new Float32Array(COLS * ROWS);
    this.glove = this._glove(mats);
    this.gone();
  }

  // The back of the surveyor's glove, palm against the ice, fingers up.
  _glove(mats) {
    const b = new Builder(), g = new THREE.Group();
    b.box(0.105, 0.1, 0.036, mats.suitWhite, 0, 0, 0);
    b.box(0.07, 0.06, 0.014, mats.rust, 0, 0.0, -0.024);
    for (let i = 0; i < 4; i++) {
      const x = -0.041 + i * 0.0273, len = [0.075, 0.095, 0.1, 0.085][i];
      b.cyl(0.0125, 0.0145, len, 8, mats.suitWhite, x * 1.12, 0.05 + len / 2, 0.004, { rotZ: -x * 1.6 });
    }
    b.cyl(0.0135, 0.017, 0.085, 8, mats.suitWhite, 0.075, 0.012, 0.006, { rotZ: -0.95 });
    b.cyl(0.058, 0.062, 0.035, 14, mats.shipTeal, 0, -0.07, -0.006, { rotX: 0.25 });
    b.cyl(0.056, 0.1, 0.8, 14, mats.suitWhite, 0, -0.455, -0.13, { rotX: 0.32 });
    b.finish(g);
    g.scale.setScalar(1.25);
    g.visible = false;
    return g;
  }

  reset() {
    this.ctx.globalAlpha = 1;
    this.ctx.drawImage(this.full, 0, 0);
    this.left.fill(1);
    this.rate = 0; // blots of thaw per second
    this.owed = 0;
    this.drips = [];
    this.last = null;
    this.idle = 9; // seconds since the last touch
    this.reach = 0; // 0: hand down, 1: hand on the glass
    this.icy = true;
    this.density.needsUpdate = true;
  }

  // Clear glass: a trace of gleam is all that stays.
  gone() {
    this.reset();
    this.ctx.fillStyle = '#0c0c0c';
    this.ctx.fillRect(0, 0, W, H);
    gleam(this.ctx, '#2c2c2c');
    this.left.fill(0);
    this.icy = false;
  }

  // How much of the glass in front of the face is clear, 0..1.
  get cleared() {
    let sum = 0;
    for (let y = 2; y < 9; y++) for (let x = 2; x < 8; x++) sum += this.left[y * COLS + x];
    return 1 - sum / 42;
  }

  _dab(image, x, y, r, strength) {
    this.ctx.drawImage(image, x - r, y - r, r * 2, r * 2);
    const x0 = Math.max(0, Math.floor((x - r) / CELL)), x1 = Math.min(COLS - 1, Math.floor((x + r) / CELL));
    const y0 = Math.max(0, Math.floor((y - r) / CELL)), y1 = Math.min(ROWS - 1, Math.floor((y + r) / CELL));
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const d = Math.hypot((cx + 0.5) * CELL - x, (cy + 0.5) * CELL - y) / r;
      if (d < 1) this.left[cy * COLS + cx] *= 1 - strength * (1 - d * d);
    }
  }

  // Wipes where a world-space ray meets the glass. Returns metres wiped, or
  // null when the ray misses.
  wipe(ray) {
    if (!this.icy) return null;
    const node = this.glove.parent;
    node.updateWorldMatrix(true, false);
    _ray.copy(ray).applyMatrix4(_m.copy(node.matrixWorld).invert());
    const { origin: o, direction: d } = _ray, a = d.x * d.x + d.z * d.z;
    if (a < 1e-6) return null;
    const half = (o.x * d.x + o.z * d.z) / a, c = (o.x * o.x + o.z * o.z - this.lid.r ** 2) / a;
    if (half * half < c) return null;
    const at = -half + Math.sqrt(half * half - c), x = o.x + d.x * at, y = o.y + d.y * at, z = o.z + d.z * at;
    const theta = Math.atan2(x, z), v = (y - this.lid.y0) / this.lid.h;
    if (at < 0 || Math.abs(theta) > this.doorway || v < 0 || v > 1) return null;
    const px = (theta / this.doorway + 1) / 2 * W, py = (1 - v) * H, r = BRUSH * PX;
    const from = this.idle < 0.2 && this.last ? this.last : { px, py };
    const run = Math.hypot(px - from.px, py - from.py), n = Math.max(1, Math.ceil(run / (r * 0.35)));
    if (run > 0.5 || this.idle >= 0.2) {
      for (let i = 1; i <= n; i++) this._dab(this.brush, from.px + (px - from.px) * i / n, from.py + (py - from.py) * i / n, r, 0.8);
      if (this.rng.chance(run / 160) && this.drips.length < 7) this.drips.push({ x: px + this.rng.range(-16, 16), y: py + r * 0.6, v: this.rng.range(30, 90), life: this.rng.range(0.7, 2.2) });
      this.density.needsUpdate = true;
    }
    this.last = { px, py };
    this.idle = 0;
    this.glove.position.set(Math.sin(theta) * (this.lid.r - 0.045), y, Math.cos(theta) * (this.lid.r - 0.045));
    this.glove.rotation.set(0, theta, -0.42, 'YXZ');
    return run / PX;
  }

  update(dt) {
    if (!this.icy) { this.glove.visible = false; return; }
    this.idle += dt;
    const up = this.idle < 0.7;
    this.reach = clamp(this.reach + (up ? dt / 0.16 : -dt / 0.4), 0, 1);
    this.glove.visible = this.reach > 0;
    // the hand slides down out of sight when it has nothing to do
    if (!up && this.glove.visible) this.glove.position.y -= dt * 2.4;
    this.owed += this.rate * dt;
    while (this.owed >= 1) {
      this.owed--;
      const r = this.rng, a = r.range(0, TAU), d = Math.sqrt(r.next()) * 150;
      this._dab(this.thaw, W / 2 + Math.cos(a) * d, H * 0.42 + Math.sin(a) * d * 1.1, r.range(34, 80), 0.22);
      this.density.needsUpdate = true;
    }
    for (const p of this.drips) {
      const steps = Math.ceil(p.v * dt / 2);
      for (let i = 0; i < steps; i++) this._dab(this.brush, p.x, p.y += p.v * dt / steps, 4, 0);
      p.life -= dt;
      this.density.needsUpdate = true;
    }
    this.drips = this.drips.filter((p) => p.life > 0 && p.y < H);
  }
}
const _m = new THREE.Matrix4(), _ray = new THREE.Ray();
