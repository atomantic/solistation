// Real-time sun shadows. One directional shadow map follows the viewer across
// the surface, snapped to whole texels so edges hold still as you walk. It is
// redrawn a few times fewer than the screen, and frozen off the surface.
import * as THREE from 'three';

const RADIUS = 92;
const DISTANCE = 420;

export class SunShadow {
  constructor(renderer, sun, { size = 2048, every = 2 } = {}) {
    this.sun = sun;
    this.every = every;
    this.frame = 0;
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.focus = new THREE.Vector3();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    sun.castShadow = true;
    const s = sun.shadow;
    s.mapSize.set(size, size);
    s.autoUpdate = false;
    s.needsUpdate = true;
    s.bias = -0.0006;
    s.normalBias = 0.09;
    s.radius = 1.2;
    s.intensity = 0.68;
    const c = s.camera;
    c.left = c.bottom = -RADIUS;
    c.right = c.top = RADIUS;
    c.near = 1;
    c.far = DISTANCE * 2;
    c.updateProjectionMatrix();
  }

  setEnabled(on) {
    this.sun.castShadow = on;
    this.sun.shadow.needsUpdate = true;
  }

  // `dir` points at the sun. `strength` fades shadows out as it sets.
  update(focus, dir, { active = true, strength = 1 } = {}) {
    const { sun, right, up } = this;
    if (!sun.castShadow || !active) return;
    sun.shadow.intensity = 0.68 * strength;
    if (this.frame++ % this.every) return;
    right.set(dir.z, 0, -dir.x).normalize();
    up.crossVectors(dir, right).normalize();
    const texel = (RADIUS * 2) / sun.shadow.mapSize.x;
    const a = Math.round(focus.dot(right) / texel) * texel;
    const b = Math.round(focus.dot(up) / texel) * texel;
    this.focus.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(dir, focus.dot(dir));
    sun.target.position.copy(this.focus);
    sun.position.copy(this.focus).addScaledVector(dir, DISTANCE);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    sun.shadow.needsUpdate = true;
  }

  // Opaque lit surfaces under `root` cast and receive. Glows, glass and decals
  // use unlit or transparent materials and are left alone.
  static mark(root, { cast = true } = {}) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material?.isMeshToonMaterial) return;
      o.receiveShadow = true;
      o.castShadow = cast && !o.material.transparent && o.visible;
    });
  }
}
