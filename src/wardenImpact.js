// Hit reactions stay on the rendered armor. The patrol path, aim and weak
// point still belong to the simulation, even under a sustained barrage.
import * as THREE from 'three';
import { clamp } from './util.js';

const FORWARD = new THREE.Vector3(0, 0, 1);
export const CRIT_GOLD = new THREE.Color(0xffdb72);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WING_LIFE = 1.35;

export class WardenImpact {
  constructor() {
    this.dir = new THREE.Vector3();
    this.offset = new THREE.Vector3();
    this.wings = [-1, 1].map((side) => ({
      side, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      rotation: new THREE.Quaternion(), scale: new THREE.Vector3(),
      pivot: new THREE.Matrix4().makeTranslation(-0.8 * side, 0, 0),
    }));
    this.reset();
  }

  reset() {
    this.age = Infinity;
    this.duration = this.kick = this.side = 0;
  }

  strike(w, damage, crit, dir, point) {
    // A beam ticks every frame. Also keep a scattergun's outer pellets
    // from replacing an eye strike in the same volley.
    if (w.hp && !crit && (damage < 1 || this.age < 0.055)) return;
    this.age = this.kick = 0;
    this.crit = crit;
    this.duration = !w.hp ? 0.35 : crit ? 0.28 : 0.19;
    this.strength = (crit ? 1 : clamp(damage / 32, 0.4, 0.8)) / w.scale;
    if (dir && dir.lengthSq()) this.dir.copy(dir).normalize();
    else this.dir.set(-Math.sin(w.yaw), 0, -Math.cos(w.yaw));
    if (point) this.offset.subVectors(point, w.pos);
    else this.offset.copy(this.dir).negate();
    this.side = clamp((Math.cos(w.yaw) * this.offset.x - Math.sin(w.yaw) * this.offset.z) / w.scale, -1, 1);
    // Clamp assisted hits back to the hull and put the ripple on its surface.
    this.offset.projectOnPlane(this.dir).clampLength(0, w.scale * 0.64);
    this.offset.addScaledVector(this.dir, -0.95 * w.scale);
  }

  step(dt, dead, surfaceAt) {
    if (this.age === Infinity) return;
    this.age += dt;
    if (!dead) {
      // Short compression, small elastic rebound, then rest.
      const u = this.age / this.duration;
      if (u >= 1) return this.reset();
      this.kick = Math.sin(u * 7) * (1 - u) ** 2 * 1.65 * this.strength;
    } else if (this.age < WING_LIFE) {
      for (const p of this.wings) {
        p.vel.y -= 17 * dt;
        p.pos.addScaledVector(p.vel, dt);
        const floor = surfaceAt(p.pos.x, p.pos.z) + 0.3;
        if (p.pos.y < floor) {
          p.pos.y = floor;
          p.vel.y = Math.abs(p.vel.y) * 0.36;
          p.vel.x *= 0.68;
          p.vel.z *= 0.68;
        }
      }
    } else this.reset();
  }
}

// A fragment of the vault's broken astrolabe. The ends taper away and a
// bright lozenge marks the crest. Leave the reticle and the eye unobscured.
function crest() {
  const vertices = [], colors = [], indices = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i - 5) * 0.12, c = Math.cos(a), s = Math.sin(a);
    const taper = Math.sin(i * Math.PI / 10);
    vertices.push(s, c - 1, 0, s, c - 1 - 0.1 * taper, 0);
    colors.push(1, 1, 1, taper, 1, 1, 1, 0);
    const j = i * 2;
    if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
  }
  const n = vertices.length / 3;
  vertices.push(0, 0.16, 0, -0.052, 0, 0, 0, -0.1, 0, 0.052, 0, 0);
  colors.push(1, 1, 1, 0.5, 1, 1, 1, 1, 1, 1, 1, 0.75, 1, 1, 1, 1);
  indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

// One layer-1 draw call for all active hits. Detached wings stay in their
// original instanced meshes so a full patrol can break up at once.
export class ArmorEffects {
  constructor(parent, left, right) {
    this.left = left;
    this.right = right;
    const mat = new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide, vertexColors: true, depthWrite: false, transparent: true,
    });
    mat.forceSinglePass = true;
    this.waves = new THREE.InstancedMesh(crest(), mat, left.count * 6);
    this.waves.layers.set(1);
    this.waves.frustumCulled = false;
    this.waves.count = 0;
    parent.add(this.waves);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._normal = new THREE.Quaternion();
    this._pos = new THREE.Vector3();
    this._scale = new THREE.Vector3();
  }

  detach(w, index) {
    // Reuse the two rendered wing instances. The authored geometry pivots
    // around the chassis, so move each pivot to its plate before tumbling.
    const matrix = this._m;
    for (const p of w.impact.wings) {
      (p.side < 0 ? this.left : this.right).getMatrixAt(index, matrix);
      matrix.decompose(p.pos, p.rotation, p.scale);
      p.pos.set(0.8 * p.side, 0, 0).applyMatrix4(matrix);
      p.vel.set(4.5 * p.side, 4 + p.side, -1.2).applyQuaternion(p.rotation)
        .addScaledVector(w.impact.dir, 4).addScaledVector(w.vel, 0.3);
    }
  }

  _drawWings(hit, index) {
    const t = hit.age;
    for (const p of hit.wings) {
      const mesh = p.side < 0 ? this.left : this.right;
      if (t >= WING_LIFE) {
        mesh.setMatrixAt(index, ZERO);
        continue;
      }
      this._q.setFromEuler(this._e.set(6 * t, -3 * t * p.side, -8 * t * p.side)).premultiply(p.rotation);
      this._scale.copy(p.scale).multiplyScalar(Math.min(1, (WING_LIFE - t) * 2.4));
      mesh.setMatrixAt(index, this._m.compose(p.pos, this._q, this._scale).multiply(p.pivot));
    }
  }

  draw(members, clearColor) {
    let n = 0;
    for (let index = 0; index < members.length; index++) {
      const w = members[index], hit = w.impact;
      if (w.dead) this._drawWings(hit, index);
      if (hit.age >= hit.duration) continue;
      const life = 1 - hit.age / hit.duration;
      const radius = w.scale * (0.25 + (1 - life * life) * (w.dead ? 2.6 : hit.crit ? 1.38 : 0.88));
      const count = w.dead || hit.crit ? 6 : 3;
      this._normal.setFromUnitVectors(FORWARD, hit.dir);
      for (let i = 0; i < count; i++) {
        const echo = i >= 3;
        const angle = i * Math.PI * 2 / 3 + (echo ? Math.PI / 3 - life : life);
        this._q.setFromAxisAngle(FORWARD, angle).premultiply(this._normal);
        this._pos.set(0, radius * (echo ? 0.72 : 1), 0).applyQuaternion(this._q).add(w.pos);
        if (!w.dead) this._pos.add(hit.offset);
        this._scale.set(radius * Math.sqrt(life), w.scale * life, 1);
        this.waves.setMatrixAt(n, this._m.compose(this._pos, this._q, this._scale));
        this.waves.setColorAt(n++, w.dead ? clearColor : hit.crit ? CRIT_GOLD : w.color);
      }
    }
    this.waves.count = n;
    if (n) {
      this.waves.instanceMatrix.needsUpdate = true;
      this.waves.instanceColor.needsUpdate = true;
    }
  }
}
