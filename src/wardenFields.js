// Projected attacks of the First Choir. Both effects follow the terrain. Each
// strip is one reusable mesh and updates only while an attack is in progress.
import * as THREE from 'three';
import { clamp } from './util.js';

export const STRIKE_RADIUS = 2.8;
const NOVA_SPEED = 15;
const NOVA_RADIUS = 26;
const WINDUP = 0.48;
const HEIGHT_LIMIT = 2;
const SEGMENTS = 64;

// Four cross-sections form a swept skirt, a hot front and a trailing spark
// crest. The same profile can rise vertically for an Anchor's plasma column.
function ribbon(parent) {
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(SEGMENTS * 4 * 3), 3);
  position.setUsage(THREE.DynamicDrawUsage);
  const colors = [], indices = [], rays = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a = i * Math.PI * 2 / SEGMENTS;
    rays.push({ x: Math.cos(a), z: Math.sin(a) });
    colors.push(1, 0.03, 0.08, 0.04, 1, 0.12, 0.1, 0.88, 1, 0.86, 0.45, 0.98, 1, 0.32, 0.03, 0);
    for (let k = 0; k < 3; k++) {
      const a = i * 4 + k, b = ((i + 1) % SEGMENTS) * 4 + k;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const material = new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, vertexColors: true, side: THREE.DoubleSide,
  });
  material.forceSinglePass = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = mesh.frustumCulled = false;
  mesh.layers.set(1);
  parent.add(mesh);
  return {
    mesh,
    draw(origin, surfaceAt, radius, width, height, opacity, t) {
      mesh.visible = true;
      mesh.material.opacity = opacity;
      const inset = Math.min(width, radius);
      for (let i = 0; i < SEGMENTS; i++) {
        const { x, z } = rays[i];
        const px = origin.x + x * radius, pz = origin.z + z * radius;
        // Keep the wave on its original plateau. Sampling the top of a
        // neighboring mesa would stretch this strip into a wall of light.
        const ground = surfaceAt(px, pz);
        const y = Math.abs(ground - origin.y) < HEIGHT_LIMIT ? ground : origin.y;
        const spark = i % 4 === 0 ? 1 + 0.45 * Math.sin(i + 16 * t) : 0.35;
        position.setXYZ(4 * i, px - inset * x, y + 0.08, pz - inset * z);
        position.setXYZ(4 * i + 1, px - 0.13 * x, y + 0.1, pz - 0.13 * z);
        position.setXYZ(4 * i + 2, px, y + 0.22, pz);
        position.setXYZ(4 * i + 3, px, y + 0.22 + height * spark, pz);
      }
      position.needsUpdate = true;
    },
  };
}

// A shrinking inner ring counts down to a column strike. The outer rim never
// moves after lock, so a dash out of it always works.
export class AnchorField {
  constructor(parent) {
    this.outer = ribbon(parent);
    this.inner = ribbon(parent);
  }

  draw(w, surfaceAt, t) {
    const blast = w.recoilKick;
    if (w.dead || !w.site.hostile || (!w.locked && !blast)) {
      this.outer.mesh.visible = this.inner.mesh.visible = false;
      return;
    }
    const fade = blast || 1;
    this.outer.draw(w.aim, surfaceAt, STRIKE_RADIUS, 1.3, blast ? 4 * blast : 0.32, fade, t);
    const radius = STRIKE_RADIUS * (blast ? 0.7 : clamp(w.wait / w.role.lock, 0.1, 1));
    this.inner.draw(w.aim, surfaceAt, radius, 0.3, blast ? 5 * blast : 0.12, fade, t);
  }
}

// The Overlord's wave starts under its chassis, not under the player's feet.
// Only the advancing lip hurts, once. An ordinary suit jump clears it.
export class SolarNova {
  constructor(parent, surfaceAt) {
    this.surfaceAt = surfaceAt;
    this.ring = ribbon(parent);
    this.origin = new THREE.Vector3();
    this.stop();
  }

  stop() {
    this.active = false;
    this.ring.mesh.visible = false;
  }

  launch(w) {
    this.active = true;
    this.spent = false;
    this.time = -WINDUP;
    this.origin.set(w.pos.x, this.surfaceAt(w.pos.x, w.pos.z), w.pos.z);
  }

  step(dt, target) {
    if (!this.active || dt <= 0) return false;
    const prev = this.time * NOVA_SPEED;
    this.time += dt;
    const radius = this.time * NOVA_SPEED;
    const dist = Math.hypot(target.x - this.origin.x, target.z - this.origin.z);
    const crossing = !this.spent && radius >= 0 && dist <= NOVA_RADIUS && dist >= prev - 0.25 && dist <= radius + 0.25;
    if (radius >= NOVA_RADIUS) this.stop();
    else {
      const windup = radius < 0;
      const r = windup ? 0.5 - this.time * 7 : Math.max(0.5, radius);
      const fade = windup ? 0.65 : Math.min(1, (NOVA_RADIUS - radius) / 2);
      this.ring.draw(this.origin, this.surfaceAt, r, 1.55, windup ? 1.2 : 0.45, fade, this.time);
    }
    if (!crossing) return false;
    this.spent = true;
    const ground = this.surfaceAt(target.x, target.z);
    return target.y - ground < 0.33 && Math.abs(ground - this.origin.y) < HEIGHT_LIMIT;
  }
}
