import * as THREE from 'three';
import { noise2 } from './util.js';

function rock(r, radius, detail, index) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g = g.toNonIndexed();
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise2(v.x * 0.9 / radius + index * 11.3, v.z * 0.9 / radius + v.y * 0.5 / radius + index * 7.1);
    v.multiplyScalar(1 + (n - 0.5) * 0.7);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.scale(r.range(0.7, 1.4), r.range(0.6, 1.2), r.range(0.7, 1.4));
  g.computeVertexNormals();
  return g;
}

// Asteroid belt above the planet, plus a derelict relay. Returns the asteroid
// meshes (each with userData.r for collisions and a slow spin).
export function buildSpace(scene, { mats, rng: r, floor = 480, ceiling = 1000 }) {
  const group = new THREE.Group();
  const asteroids = [];
  const add = (radius, detail, x, y, z, i) => {
    const m = new THREE.Mesh(rock(r, radius, detail, i), mats.rock);
    m.position.set(x, y, z);
    m.rotation.set(r.range(0, 6), r.range(0, 6), r.range(0, 6));
    m.userData.r = radius * 1.3;
    m.userData.spin = new THREE.Vector3(r.range(-0.1, 0.1), r.range(-0.1, 0.1), r.range(-0.1, 0.1));
    group.add(m);
    asteroids.push(m);
  };
  for (let i = 0; i < 70; i++) {
    const a = r.range(0, Math.PI * 2), d = r.range(80, 700);
    add(r.range(5, 22), 1, Math.cos(a) * d, r.range(floor, ceiling), Math.sin(a) * d, i);
  }
  for (let i = 0; i < 8; i++) {
    const a = r.range(0, Math.PI * 2), d = r.range(200, 650);
    add(r.range(40, 85), 2, Math.cos(a) * d, r.range(floor + 100, ceiling), Math.sin(a) * d, 100 + i);
  }
  // derelict relay: a drum with solar panels and a blinking lamp
  const relay = new THREE.Group();
  relay.add(new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 12, 12), mats.hullDark));
  for (const s of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 22), mats.screenBody);
    panel.position.set(s * 14, 0, 0);
    relay.add(panel);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 10, 8), mats.frame);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(s * 8, 0, 0);
    relay.add(arm);
  }
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mats.redLamp);
  lamp.position.y = 7;
  relay.add(lamp);
  relay.position.set(260, floor + 220, -340);
  relay.rotation.set(0.4, 0.3, 0.2);
  relay.userData.r = 18;
  relay.userData.spin = new THREE.Vector3(0.02, 0.05, 0);
  group.add(relay);
  asteroids.push(relay);
  scene.add(group);
  return { group, asteroids };
}

// Stars that live inside the sky rig so they follow the camera.
export function buildStars(rng) {
  const n = 2600;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rng.range(-1, 1), t = rng.range(0, Math.PI * 2), rr = Math.sqrt(1 - u * u) * 880;
    pos[i * 3] = Math.cos(t) * rr; pos[i * 3 + 1] = u * 880; pos[i * 3 + 2] = Math.sin(t) * rr;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xf2ecff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  stars.layers.set(1);
  stars.frustumCulled = false;
  return stars;
}
