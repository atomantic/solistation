// The animals of Serath. Three species share the plains, and each carries one
// third of the song that calls the Leviathan (src/leviathan.js):
//   Striders   a herd of stilt-legged giants. Every foot is planted in the
//              world and the legs are solved to reach it, so they never slide.
//   Skyrays    a flock that streams along a wandering loop in the sky.
//   Glimmers   small meadow hoppers. They bolt from anyone in a hurry and come
//              to look at anyone who stands still.
// Each species is a handful of instanced draws however many animals it has.
import * as THREE from 'three';
import { mergeGeometries } from './builder.js';
import { rng, clamp, damp, lerp, noise2 } from './util.js';

export const SONGS = [
  { id: 'strider', name: 'Strider', part: 'the low call', hint: 'The giants walk the plains north-west of the outpost. Get within 45 m.' },
  { id: 'skyray', name: 'Skyray', part: 'the melody', hint: 'The flock loops over the plains. Look up, or jet closer.' },
  { id: 'glimmer', name: 'Glimmer', part: 'the rhythm', hint: 'They hide in the meadows and flee from running feet. Walk, then stand still.' },
];

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler();

const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// Bakes a colour per vertex from its position, then drops uv so parts merge.
export function paint(g, colorAt) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  const p = g.attributes.position, out = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    colorAt(c, p.getX(i), p.getY(i), p.getZ(i));
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

export function merge(list) {
  const g = mergeGeometries(list);
  for (const x of list) x.dispose();
  return g;
}

// A swept tube: `at(t)` gives { x, y, z, w, h } along the sweep. Rings stand in the
// plane across x, so it suits anything longer than it is tall.
export function tube(at, rings, sides) {
  const pos = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const k = at(i / rings);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      pos.push(k.x, k.y + Math.sin(a) * k.h, k.z + Math.cos(a) * k.w);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + ((j + 1) % sides), c = a + sides, d = b + sides;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function instanced(group, geometry, material, count, { shadow = true, layer = 0 } = {}) {
  const m = new THREE.InstancedMesh(geometry, material, count);
  m.frustumCulled = false;
  m.castShadow = m.receiveShadow = shadow;
  m.layers.set(layer);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < count; i++) m.setMatrixAt(i, ZERO);
  group.add(m);
  return m;
}

// A unit limb (radius 1 at the root, height 1 along +y) laid from p to q.
function setLimb(mesh, i, p, q, r) {
  _c.subVectors(q, p);
  const len = _c.length() || 0.001;
  _q.setFromUnitVectors(UP, _c.divideScalar(len));
  mesh.setMatrixAt(i, _m.compose(p, _q, _s.set(r, len, r)));
}

// ---------------------------------------------------------------- Striders

const HIP = 11.2;   // hip height of an adult
const THIGH = 6.6, SHIN = 6.9;
const HIPS = [[2.3, 1.15], [2.3, -1.15], [-2.5, 1.05], [-2.5, -1.05]];
const HERD = [ // scale, place behind the leader, place to its side
  { s: 1.12, back: 0, side: 0 }, { s: 0.95, back: 17, side: 11 }, { s: 1.0, back: 24, side: -13 },
  { s: 0.48, back: 13, side: -3 }, { s: 0.4, back: 25, side: 3 },
];
// The herd's round, out across the western plains and back past the ridge road.
const ROUND = [[-34, -112], [-96, -78], [-166, -88], [-206, -152], [-150, -214], [-78, -246], [-4, -222], [34, -168]];

function striderGeometry() {
  const back = new THREE.Color(0x574694), flank = new THREE.Color(0x9a7cc6), belly = new THREE.Color(0xf3d9ea), band = new THREE.Color(0x3d3170);
  const skin = (lo, hi) => (c, x, y, z) => {
    const v = clamp((y - lo) / (hi - lo), 0, 1);
    c.copy(belly).lerp(flank, clamp(v * 2.4, 0, 1)).lerp(back, clamp(v * 2 - 0.9, 0, 1));
    if (Math.sin(x * 2.6 + noise2(x + 9, z + 4) * 2.5) > 0.5 && v > 0.4) c.lerp(band, 0.55);
  };
  const trunk = tube((t) => {
    const x = lerp(-4.4, 4.0, t), f = Math.pow(Math.sin(Math.PI * clamp(t * 0.9 + 0.06, 0, 1)), 0.7);
    return { x, y: Math.sin(t * Math.PI) * 0.7, z: 0, w: 0.2 + f * 1.45, h: 0.2 + f * 1.55 };
  }, 14, 12);
  const tail = tube((t) => ({ x: -4.2 - t * 5.2, y: 0.1 - t * 1.2 + t * t * 2.6, z: 0, w: lerp(0.42, 0.05, t), h: lerp(0.42, 0.05, t) }), 8, 6);
  const parts = [paint(trunk, skin(-1.5, 2.3)), paint(tail, skin(-1.6, 1.6))];
  const sail = new THREE.Color(0xff9fce), sailRoot = new THREE.Color(0x7a4fa4);
  for (let i = 0; i < 7; i++) {
    const x = 2.7 - i * 0.92, h = 1.5 + Math.sin((i / 6) * Math.PI) * 1.7;
    const f = new THREE.ConeGeometry(0.5, h, 4);
    f.scale(1.1, 1, 0.16); f.rotateZ(0.5); f.translate(x - 0.3, 1.95 + h * 0.4, 0);
    parts.push(paint(f, (c, _x, y) => c.copy(sailRoot).lerp(sail, clamp((y - 2) / 2, 0, 1))));
  }
  const body = merge(parts);

  // neck and head pivot at the shoulder
  const neckAt = (t) => ({ x: t * 3.4 + Math.sin(t * Math.PI) * 0.9, y: t * 4.4, z: 0, w: lerp(0.72, 0.36, t), h: lerp(0.95, 0.42, t) });
  const skull = tube((t) => ({ x: 3.0 + t * 3.0, y: 4.55 - t * 0.55, z: 0, w: 0.14 + Math.sin(Math.PI * Math.pow(t * 0.92 + 0.05, 0.7)) * 0.5, h: 0.12 + Math.sin(Math.PI * Math.pow(t * 0.92 + 0.05, 0.6)) * 0.46 }), 8, 10);
  const horns = [1, -1].map((sd) => {
    const g = tube((t) => ({ x: 3.6 - t * 1.9, y: 4.8 + t * 1.6 - t * t * 0.4, z: sd * (0.28 + t * 0.95), w: lerp(0.16, 0.02, t), h: lerp(0.16, 0.02, t) }), 6, 5);
    return paint(g, (c) => c.set(0xf6e6ee));
  });
  const neck = merge([paint(tube(neckAt, 10, 8), skin(-1.4, 5.2)), paint(skull, skin(3.6, 5.0)), ...horns]);

  const lamps = [];
  for (let i = 0; i < 6; i++) for (const sd of [1, -1]) {
    const g = new THREE.IcosahedronGeometry(0.2 - Math.abs(i - 2.5) * 0.02, 0);
    const x = 2.8 - i * 1.15, f = Math.pow(Math.sin(Math.PI * clamp(((x + 4.4) / 8.4) * 0.9 + 0.06, 0, 1)), 0.7);
    g.translate(x, 0.55, sd * (0.18 + f * 1.45)); lamps.push(g);
  }
  const eyes = [1, -1].map((sd) => { const g = new THREE.IcosahedronGeometry(0.13, 0); g.translate(4.05, 4.6, sd * 0.5); return g; });
  return { body, neck, lamps: merge(lamps), eyes: merge(eyes) };
}

class Herd {
  constructor(parent, { toon, ground, mesas }) {
    this.ground = ground;
    this.mesas = mesas;
    const g = striderGeometry();
    const skin = toon.make({ color: 0xffffff, vertexColors: true });
    this.glow = new THREE.MeshBasicMaterial({ color: 0x8ff0da });
    const n = HERD.length;
    this.body = instanced(parent, g.body, skin, n);
    this.neck = instanced(parent, g.neck, skin, n);
    this.lamps = instanced(parent, g.lamps, this.glow, n, { shadow: false });
    this.eyes = instanced(parent, g.eyes, this.glow, n, { shadow: false });
    const legSkin = (c, _x, y) => c.set(0x6f58a8).lerp(new THREE.Color(0xe9cfe6), clamp(y, 0, 1) * 0.55);
    const limb = (rt) => { const c = new THREE.CylinderGeometry(rt, 1, 1, 7); c.translate(0, 0.5, 0); return paint(c, legSkin); };
    this.thigh = instanced(parent, limb(0.55), skin, n * 4);
    this.shin = instanced(parent, limb(0.5), skin, n * 4);
    const hoof = new THREE.CylinderGeometry(0.3, 0.62, 0.5, 8); hoof.translate(0, 0.25, 0);
    this.hoof = instanced(parent, paint(hoof, (c) => c.set(0x3b2f63)), skin, n * 4);
    this.members = HERD.map((h, i) => ({
      ...h, i, pos: new THREE.Vector3(), yaw: 0, speed: 0, head: 0, look: 0, call: 0, phase: i * 1.7,
      feet: HIPS.map(() => ({ at: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 })),
    }));
    this.onStep = null;
    this.reset();
  }

  reset() {
    this.leg = 1;
    this.rest = 0;
    this.graze = 0;
    const [x0, z0] = ROUND[0], [x1, z1] = ROUND[1];
    const yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (const m of this.members) {
      m.yaw = yaw;
      m.pos.set(x0 - Math.cos(yaw) * m.back - Math.sin(yaw) * m.side, 0, z0 + Math.sin(yaw) * m.back - Math.cos(yaw) * m.side);
      m.speed = 0; m.call = 0;
      m.pos.y = this.ground(m.pos.x, m.pos.z) + HIP * m.s;
      m.feet.forEach((f, k) => { this._home(m, k, 0, f.at); f.t = 1; });
    }
  }

  // Where foot k wants to be: under its hip, led by the walk.
  _home(m, k, lead, out) {
    const [hx, hz] = HIPS[k], c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    const x = (hx + lead) * m.s, z = hz * 1.7 * m.s;
    out.set(m.pos.x + c * x + s * z, 0, m.pos.z - s * x + c * z);
    out.y = this.ground(out.x, out.z);
    return out;
  }

  call(member = this.members[0]) { member.call = 3.2; }

  update(dt, t, { viewer, night, calm = false }) {
    const [lead] = this.members;
    const [gx, gz] = ROUND[this.leg];
    const left = Math.hypot(gx - lead.pos.x, gz - lead.pos.z);
    if (left < 14 && this.rest <= 0) { this.leg = (this.leg + 1) % ROUND.length; this.rest = 16; }
    this.rest = Math.max(0, this.rest - dt);
    this.graze = damp(this.graze, this.rest > 2 && !calm ? 1 : 0, 0.8, dt);
    for (const m of this.members) {
      let tx = gx, tz = gz, want = this.rest > 0 || calm ? 0 : 2.5;
      if (m !== lead) {
        const c = Math.cos(lead.yaw), s = Math.sin(lead.yaw);
        tx = lead.pos.x - c * m.back - s * m.side;
        tz = lead.pos.z + s * m.back - c * m.side;
        const lag = (tx - m.pos.x) * Math.cos(m.yaw) - (tz - m.pos.z) * Math.sin(m.yaw);
        want = calm ? 0 : clamp(lead.speed + lag * 0.16, 0, 4.2);
        if (Math.hypot(tx - m.pos.x, tz - m.pos.z) < 3) { tx = m.pos.x + c * 20; tz = m.pos.z - s * 20; }
      }
      let dx = tx - m.pos.x, dz = tz - m.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      for (const b of this.mesas) {
        const ox = m.pos.x - b.x, oz = m.pos.z - b.z, d = Math.hypot(ox, oz), room = b.r + 13;
        if (d > room) continue;
        const k = (1 - (d - b.r) / 13) * 1.8;
        // push away and slide around, whichever way is already closer
        const side = Math.sign(dx * oz - dz * ox) || 1;
        dx += (ox / d) * k + (-oz / d) * -side * k * 0.7;
        dz += (oz / d) * k + (ox / d) * -side * k * 0.7;
      }
      m.speed = damp(m.speed, want, 0.7, dt);
      if (m.speed > 0.05) m.yaw += clamp(angleTo(m.yaw, Math.atan2(-dz, dx)), -0.34 * dt, 0.34 * dt);
      const c = Math.cos(m.yaw), s = Math.sin(m.yaw);
      m.pos.x += c * m.speed * dt;
      m.pos.z -= s * m.speed * dt;
      for (const b of this.mesas) { // never into the rock itself, whatever the herd wants
        const ox = m.pos.x - b.x, oz = m.pos.z - b.z, d = Math.hypot(ox, oz) || 1, room = b.r + 4 * m.s;
        if (d < room) { const k = Math.min(room / d, 1 + (4 * dt) / d); m.pos.x = b.x + ox * k; m.pos.z = b.z + oz * k; }
      }

      // feet: diagonal pairs take turns, and a foot only lifts once it is left behind
      const reach = 2.1 * m.s;
      let ground = 0;
      const busy = [m.feet[0].t < 1 || m.feet[3].t < 1, m.feet[1].t < 1 || m.feet[2].t < 1];
      m.feet.forEach((f, k) => {
        const pair = k === 0 || k === 3 ? 0 : 1;
        if (f.t >= 1) {
          this._home(m, k, (m.speed / m.s) * 0.5, _a);
          if (!busy[1 - pair] && Math.hypot(_a.x - f.at.x, _a.z - f.at.z) > (m.speed > 0.3 ? reach : reach * 0.6)) {
            f.t = 0; f.from.copy(f.at); busy[pair] = true;
          }
        } else {
          f.t = Math.min(1, f.t + dt / (0.85 * Math.sqrt(m.s)));
          this._home(m, k, (m.speed / m.s) * 0.95, f.to);
          const e = f.t * f.t * (3 - 2 * f.t);
          f.at.lerpVectors(f.from, f.to, e);
          f.at.y += Math.sin(Math.PI * Math.pow(f.t, 0.8)) * 2.3 * m.s;
          if (f.t >= 1) { f.at.copy(f.to); this.onStep?.(f.at, m.s); }
        }
        ground += (f.t >= 1 ? f.at.y : f.to.y) / 4;
      });
      const sway = Math.sin(t * 1.1 + m.phase) * 0.14 * m.s;
      m.pos.y = damp(m.pos.y, ground + HIP * m.s + sway, 3, dt);

      // the head follows the viewer when they are close, grazes at rest and lifts to call
      m.call = Math.max(0, m.call - dt);
      const vx = viewer.x - m.pos.x, vz = viewer.z - m.pos.z;
      const near = Math.hypot(vx, vz) < 55 && this.graze < 0.4;
      const look = near ? clamp(angleTo(m.yaw, Math.atan2(-vz, vx)), -0.9, 0.9) : Math.sin(t * 0.23 + m.phase) * 0.35;
      m.look = damp(m.look, look, 1.2, dt);
      const nod = m.call > 0 ? 0.55 * Math.min(1, m.call) : near ? -0.55 : -1.55 * this.graze + Math.sin(t * 0.9 + m.phase) * 0.07;
      m.head = damp(m.head, nod, 1.8, dt);
      this._pose(m);
    }
    for (const x of [this.body, this.neck, this.lamps, this.eyes, this.thigh, this.shin, this.hoof]) x.instanceMatrix.needsUpdate = true;
    const pulse = 0.75 + 0.25 * Math.sin(t * 1.4);
    this.glow.color.setHex(0x8ff0da).multiplyScalar(lerp(0.55, 1.05 * pulse, night));
  }

  _pose(m) {
    const { i, s } = m;
    const roll = Math.sin(m.phase + m.pos.x * 0.4) * 0.02;
    _q2.setFromEuler(_e.set(roll, m.yaw, 0, 'YXZ'));
    _s.setScalar(s);
    this.body.setMatrixAt(i, _m.compose(m.pos, _q2, _s));
    this.lamps.setMatrixAt(i, _m);
    _a.set(3.3, 0.7, 0).multiplyScalar(s).applyQuaternion(_q2).add(m.pos);
    _q.setFromEuler(_e.set(0, m.yaw + m.look, m.head, 'YXZ'));
    this.neck.setMatrixAt(i, _m.compose(_a, _q, _s.setScalar(s)));
    this.eyes.setMatrixAt(i, _m);
    const c = Math.cos(m.yaw), sn = Math.sin(m.yaw);
    for (let k = 0; k < 4; k++) {
      const [hx, hz] = HIPS[k], f = m.feet[k], n = i * 4 + k;
      const hip = _a.set(hx, 0.1, hz).multiplyScalar(s).applyQuaternion(_q2).add(m.pos);
      const a = THIGH * s, b = SHIN * s;
      const ankle = _b.copy(f.at); ankle.y += 0.4 * s;
      const reach = Math.min(hip.distanceTo(ankle), (a + b) * 0.995);
      const along = (a * a - b * b + reach * reach) / (2 * reach);
      const out = Math.sqrt(Math.max(0, a * a - along * along));
      const dir = _c.subVectors(ankle, hip).normalize();
      // knees point away from the middle of the body, and outwards
      const fwd = k < 2 ? 0.8 : -1, side = Math.sign(hz) * 0.75;
      const pole = _s.set(c * fwd + sn * side, 0.15, -sn * fwd + c * side);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const knee = new THREE.Vector3().copy(hip).addScaledVector(dir, along).addScaledVector(pole, out);
      setLimb(this.thigh, n, hip, knee, 0.52 * s);
      setLimb(this.shin, n, knee, _b, 0.3 * s);
      this.hoof.setMatrixAt(n, _m.compose(f.at, _q2, _s.setScalar(s)));
    }
  }
}

// ----------------------------------------------------------------- Skyrays

const RAYS = 20;

function rayGeometry() {
  const top = new THREE.Color(0x3f6fb4), edge = new THREE.Color(0x9ff2e4), under = new THREE.Color(0xfbe4f1);
  const body = tube((t) => ({ x: 1.5 - t * 3.2, y: 0, z: 0, w: 0.04 + Math.sin(Math.PI * Math.pow(t, 0.62)) * 0.56, h: 0.03 + Math.sin(Math.PI * Math.pow(t, 0.55)) * 0.3 }), 9, 8);
  const tail = tube((t) => ({ x: -1.5 - t * 3.4, y: 0, z: 0, w: lerp(0.09, 0.012, t), h: lerp(0.09, 0.012, t) }), 3, 4);
  const paintRay = (c, _x, y, z) => c.copy(y < -0.02 ? under : top).lerp(edge, clamp(Math.abs(z) / 3 - 0.1, 0, 1));
  // a wing is a thin swept wedge hinged on z = 0, reaching along +z
  const pos = [];
  const span = 6, chord = (u) => [lerp(1.0, -1.15, u ** 1.4), lerp(-1.3, -1.5, u)];
  const P = (u, v, side) => { const [f, b] = chord(u); return [lerp(f, b, v), side * 0.13 * Math.sin(Math.PI * v) * (1 - u) + u * u * 0.25, 0.25 + u * 3.1]; };
  for (let i = 0; i < span; i++) for (let j = 0; j < 3; j++) for (const sd of [1, -1]) {
    const q = [P(i / span, j / 3, sd), P((i + 1) / span, j / 3, sd), P(i / span, (j + 1) / 3, sd), P((i + 1) / span, (j + 1) / 3, sd)];
    const tri = sd > 0 ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2];
    for (const k of tri) pos.push(...q[k]);
  }
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wing.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  wing.computeVertexNormals();
  return { body: merge([paint(body, paintRay), paint(tail, paintRay)]), wing: paint(wing, paintRay) };
}

class Flock {
  constructor(parent, { toon }) {
    const g = rayGeometry();
    const skin = toon.make({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, emissive: 0x3aa79b, emissiveIntensity: 0 });
    this.skin = skin;
    this.body = instanced(parent, g.body, skin, RAYS);
    this.wings = instanced(parent, g.wing, skin, RAYS * 2);
    const r = rng(612);
    this.members = Array.from({ length: RAYS }, (_, i) => ({
      i, lag: i * 0.42 + r.range(0, 0.3), side: r.range(-9, 9), lift: r.range(-4, 4), size: i === 0 ? 1.35 : r.range(0.72, 1.12), beat: r.range(0, 6),
      pos: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), bank: 0,
    }));
    this.escort = 0; // 0 roams on its own loop, 1 flies with the Leviathan
    this.anchor = new THREE.Vector3();
    this.anchorYaw = 0;
    this.reset();
  }

  reset() { this.time = 40; this.escort = 0; this.fresh = true; }

  _roam(t, out) {
    const cx = -70 + 105 * Math.sin(t * 0.021), cz = -128 + 82 * Math.cos(t * 0.0263);
    const a = t * 0.17;
    return out.set(cx + Math.cos(a) * 52, 26 + 8 * Math.sin(t * 0.11), cz + Math.sin(a) * 38);
  }

  update(dt, t, { night, leader = null }) {
    this.time += dt;
    this.escort = clamp(this.escort + (leader ? dt : -dt) * 0.16, 0, 1);
    if (leader) { this.anchor.copy(leader.pos); this.anchorYaw = leader.yaw; }
    const e = this.escort * this.escort * (3 - 2 * this.escort);
    for (const m of this.members) {
      const T = this.time - m.lag;
      this._roam(T, _a);
      this._roam(T + 0.4, _b).sub(_a).normalize();
      _a.x += -_b.z * m.side; _a.z += _b.x * m.side; _a.y += m.lift + Math.sin(T * 0.7 + m.beat) * 1.4;
      if (e > 0) {
        // two loose ranks beside the giant's head, weaving across each other
        const row = Math.floor(m.i / 2), sd = m.i % 2 ? 1 : -1;
        const f = 34 - row * 11 + Math.sin(t * 0.3 + m.beat) * 6, w = sd * (30 + row * 3.4 + Math.sin(t * 0.42 + m.beat * 2) * 7);
        const c = Math.cos(this.anchorYaw), s = Math.sin(this.anchorYaw);
        _c.set(this.anchor.x + c * f + s * w, this.anchor.y + 7 + Math.sin(t * 0.5 + m.beat) * 6, this.anchor.z - s * f + c * w);
        _a.lerp(_c, e);
      }
      if (this.fresh) m.pos.copy(_a);
      _c.copy(m.pos);
      m.pos.lerp(_a, 1 - Math.exp(-2.6 * dt));
      _b.subVectors(m.pos, _c);
      if (_b.lengthSq() > 1e-6) {
        _b.normalize();
        const turn = m.dir.x * _b.z - m.dir.z * _b.x;
        m.bank = damp(m.bank, clamp((turn / Math.max(dt, 0.001)) * 1.1, -0.9, 0.9), 2.5, dt);
        m.dir.lerp(_b, 1 - Math.exp(-5 * dt)).normalize();
      }
      const yaw = Math.atan2(-m.dir.z, m.dir.x), pitch = Math.asin(clamp(m.dir.y, -1, 1));
      _q2.setFromEuler(_e.set(m.bank, yaw, pitch, 'YZX'));
      const size = m.size * 1.25;
      this.body.setMatrixAt(m.i, _m.compose(m.pos, _q2, _s.setScalar(size)));
      const glide = clamp(Math.sin(t * 0.5 + m.beat) + 0.6, 0.12, 1);
      const flap = Math.sin(t * 3.1 + m.beat * 2) * 0.62 * glide + 0.1;
      for (const sd of [0, 1]) {
        _q.setFromEuler(_e.set(-flap, 0, 0));
        _s.set(size, size, size);
        // the far wing is the near one turned over, so it keeps its winding
        if (sd) { _q.setFromEuler(_e.set(flap, 0, 0)); _s.z = -size; }
        this.wings.setMatrixAt(m.i * 2 + sd, _m.compose(m.pos, _q.premultiply(_q2), _s));
      }
    }
    this.fresh = false;
    this.body.instanceMatrix.needsUpdate = this.wings.instanceMatrix.needsUpdate = true;
    this.skin.emissiveIntensity = lerp(0.05, 0.75, night);
  }
}

// ---------------------------------------------------------------- Glimmers

const GLIMMERS = 14;

function glimmerGeometry() {
  const cream = new THREE.Color(0xfff0e6), rose = new THREE.Color(0xf59ac2), dark = new THREE.Color(0x4a3a78);
  const body = new THREE.SphereGeometry(0.3, 12, 9); body.scale(1.15, 0.95, 1);
  const parts = [paint(body, (c, x, y) => { c.copy(cream).lerp(rose, clamp(y * 3 + 0.05, 0, 0.9)); if (y > 0.05 && Math.sin(x * 26) > 0.35) c.lerp(dark, 0.4); })];
  for (const sd of [1, -1]) {
    const ear = tube((t) => ({ x: 0.1 - t * 0.32, y: 0.2 + t * 0.52, z: sd * (0.1 + t * 0.16), w: 0.07 * Math.sin(Math.PI * (t * 0.85 + 0.12)) + 0.012, h: 0.03 }), 5, 5);
    parts.push(paint(ear, (c, _x, y) => c.copy(rose).lerp(cream, clamp(y - 0.2, 0, 1))));
    const eye = new THREE.SphereGeometry(0.055, 6, 5); eye.translate(0.285, 0.07, sd * 0.13);
    parts.push(paint(eye, (c) => c.set(0x1d1626)));
    for (const x of [0.16, -0.16]) { const foot = new THREE.SphereGeometry(0.085, 6, 5); foot.scale(1.4, 0.7, 1); foot.translate(x, -0.27, sd * 0.16); parts.push(paint(foot, (c) => c.copy(dark))); }
  }
  const lights = [1, -1].map((sd) => { const g = new THREE.IcosahedronGeometry(0.075, 1); g.translate(-0.24, 0.76, sd * 0.27); return g; });
  const tail = new THREE.IcosahedronGeometry(0.1, 1); tail.translate(-0.4, 0.05, 0);
  return { body: merge(parts), lights: merge([...lights, tail]) };
}

class Warren {
  constructor(parent, { toon, ground, field }) {
    this.ground = ground;
    this.field = field;
    const g = glimmerGeometry();
    this.body = instanced(parent, g.body, toon.make({ color: 0xffffff, vertexColors: true }), GLIMMERS);
    this.glow = new THREE.MeshBasicMaterial({ color: 0xffe58a });
    this.lights = instanced(parent, g.lights, this.glow, GLIMMERS, { shadow: false });
    this.rand = rng(977);
    this.home = new THREE.Vector2();
    this.members = Array.from({ length: GLIMMERS }, (_, i) => ({
      i, pos: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), yaw: 0, hop: 1, len: 0.3, wait: 0, size: this.rand.range(0.8, 1.25), shy: 0,
    }));
    this.onHop = null;
    this.reset();
  }

  reset() {
    this.still = 0;
    this._settle(-44, -66);
  }

  // Moves the warren to the thickest meadow near (x, z).
  _settle(x, z) {
    const r = this.rand;
    let best = -1, bx = x, bz = z;
    for (let k = 0; k < 40; k++) {
      const a = r.range(0, Math.PI * 2), d = r.range(0, 26), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const v = this.field.density(px, pz);
      if (v > best) { best = v; bx = px; bz = pz; }
    }
    if (best < 0.35) return false;
    this.home.set(bx, bz);
    for (const m of this.members) {
      const a = m.i * 2.4, d = 1 + 1.9 * Math.sqrt(m.i); // a sunflower spiral, so nobody overlaps
      m.pos.set(bx + Math.cos(a) * d, 0, bz + Math.sin(a) * d);
      m.pos.y = this.ground(m.pos.x, m.pos.z);
      m.from.copy(m.pos); m.to.copy(m.pos); m.hop = 1; m.wait = r.range(0, 3); m.yaw = r.range(0, 6); m.shy = 0;
    }
    return true;
  }

  update(dt, t, { viewer, speed, facing, night, outdoors }) {
    const r = this.rand;
    this.still = speed < 0.4 ? this.still + dt : 0;
    // Left far behind, they turn up again in a meadow ahead, out of plain sight.
    if (outdoors && Math.hypot(viewer.x - this.home.x, viewer.z - this.home.y) > 105) {
      const a = facing + r.range(-0.9, 0.9), d = r.range(58, 78);
      this._settle(viewer.x - Math.sin(a) * d, viewer.z - Math.cos(a) * d);
    }
    for (const m of this.members) {
      const dx = m.pos.x - viewer.x, dz = m.pos.z - viewer.z, d = Math.hypot(dx, dz) || 1;
      if (d < 11 && speed > 3.9) m.shy = 2.4;
      m.shy = Math.max(0, m.shy - dt);
      if (m.hop < 1) {
        m.hop = Math.min(1, m.hop + dt / m.len);
        m.pos.lerpVectors(m.from, m.to, m.hop);
        m.pos.y += Math.sin(Math.PI * m.hop) * (m.shy > 0 ? 0.9 : 0.42);
        if (m.hop >= 1) { m.wait = m.shy > 0 ? 0.03 : r.range(0.15, 2.6); this.onHop?.(m.pos, d); }
      } else if ((m.wait -= dt) <= 0) {
        let a = r.range(0, Math.PI * 2), hop = r.range(0.5, 1.3);
        const curious = this.still > 1.6 && d < 20 && m.shy <= 0;
        if (m.shy > 0) { a = Math.atan2(-dz, dx) + r.range(-0.5, 0.5); hop = 2.4; }
        else if (curious) { a = Math.atan2(dz, -dx) + r.range(-0.4, 0.4); hop = d > 2.2 + (m.i % 4) * 0.7 ? Math.min(1.2, d - 1.6) : 0; }
        else if (Math.hypot(m.pos.x - this.home.x, m.pos.z - this.home.y) > 10) a = Math.atan2(-(this.home.y - m.pos.z), this.home.x - m.pos.x);
        m.yaw = a;
        m.wait = curious ? r.range(0.5, 1.4) : 0.3;
        const x = m.pos.x + Math.cos(a) * hop, z = m.pos.z - Math.sin(a) * hop;
        const crowded = this.members.some((o) => o !== m && Math.hypot(o.to.x - x, o.to.z - z) < 0.75 * (o.size + m.size) * 0.72);
        if (hop > 0 && !crowded && this.field.density(x, z) > 0.04) {
          m.from.copy(m.pos); m.from.y = this.ground(m.pos.x, m.pos.z);
          m.to.set(x, this.ground(x, z), z); m.hop = 0; m.len = m.shy > 0 ? 0.3 : 0.36;
        }
      }
      const air = m.hop < 1 ? Math.sin(Math.PI * m.hop) : 0;
      const breathe = 1 + Math.sin(t * 5 + m.i) * 0.025 + air * 0.16;
      _q.setFromEuler(_e.set(0, m.yaw, m.hop < 1 ? (0.5 - m.hop) * 0.7 : 0, 'YXZ'));
      _a.copy(m.pos); _a.y += 0.3 * m.size;
      _s.set(m.size / Math.sqrt(breathe), m.size * breathe, m.size / Math.sqrt(breathe));
      this.body.setMatrixAt(m.i, _m.compose(_a, _q, _s));
      this.lights.setMatrixAt(m.i, _m);
    }
    this.body.instanceMatrix.needsUpdate = this.lights.instanceMatrix.needsUpdate = true;
    this.glow.color.setHex(0xffe58a).multiplyScalar(lerp(0.7, 1.1, night));
  }
}

// ------------------------------------------------------------------- Fauna

export class Fauna {
  // `on` hooks: step(pos, size) as a strider's foot lands, call(species, pos).
  constructor(scene, { toon, ground, field, mesas, on = {} }) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.herd = new Herd(this.group, { toon, ground, mesas });
    this.flock = new Flock(this.group, { toon });
    this.warren = new Warren(this.group, { toon, ground, field });
    this.herd.onStep = (p, s) => on.step?.(p, s);
    this.on = on;
    this._spot = { strider: new THREE.Vector3(), skyray: new THREE.Vector3(), glimmer: new THREE.Vector3() };
    this._called = 9;
  }

  reset() {
    this.herd.reset(); this.flock.reset(); this.warren.reset();
    this._called = 9;
  }

  // The animal a person looking along `dir` from `eye` most likely means.
  spot(species, eye, dir) {
    const list = species === 'strider' ? this.herd.members : species === 'skyray' ? this.flock.members : this.warren.members;
    let best = null, score = Infinity;
    for (const m of list) {
      _a.subVectors(m.pos, eye);
      const d = _a.length();
      // Skyrays are aimed at from far off: one under the reticle must beat a nearer one beside it.
      const s = (1 - _a.dot(dir) / d) * 60 + d * (species === 'skyray' ? 0.09 : 1);
      if (s < score) { score = s; best = m; }
    }
    const out = this._spot[species].copy(best.pos);
    if (species === 'glimmer') out.y += 0.35;
    return out;
  }

  // The recorded animal answers.
  answer(species) {
    if (species !== 'strider') return;
    for (const m of this.herd.members) this.herd.call(m);
  }

  update(dt, t, ctx) {
    this.group.visible = ctx.visible;
    if (!ctx.visible) return;
    this.herd.update(dt, t, ctx);
    this.flock.update(dt, t, ctx);
    this.warren.update(dt, t, ctx);
    // Now and then one of them calls on its own.
    if ((this._called -= dt) <= 0) {
      this._called = 9 + (Math.sin(t * 12.9898) * 0.5 + 0.5) * 12;
      const species = SONGS[Math.floor(t) % 3].id;
      const m = species === 'strider' ? this.herd.members[Math.floor(t * 7) % HERD.length] : species === 'skyray' ? this.flock.members[0] : this.warren.members[0];
      if (species === 'strider') this.herd.call(m);
      this.on.call?.(species, m.pos);
    }
  }
}
