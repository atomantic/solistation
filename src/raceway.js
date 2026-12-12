import * as THREE from 'three';
import { rng, lerp } from './util.js';
import { Builder } from './builder.js';

const solid = color => new THREE.MeshBasicMaterial({ color });
const tau = 2 * Math.PI;

function makeGate() {
  const b = new Builder();
  const steel = solid(0x312153), trim = solid(0xfdf1df);
  const lit = solid(0x71ffff);
  const arc = (r, thickness, start, span, material) => {
    b.add(new THREE.TorusGeometry(r, thickness, 6, Math.ceil(span * 14), span).rotateZ(start), material, { ink: false });
  };
  arc(1.04, .053, 0, tau, steel);
  arc(.99, .036, 0, tau, lit);
  arc(.95, .009, 0, tau, trim);
  for (let j = 0; j < 8; j++) {
    const a = tau * j / 8;
    arc(1.095, .022, a + .11, .56, trim);
    arc(1.16, .032, a - .18, .36, lit);
    b.box(.23, .13, .25, steel, 1.07 * Math.cos(a), 1.07 * Math.sin(a), 0, { rotZ: a, ink: false });
    b.box(.14, .055, .28, trim, 1.06 * Math.cos(a), 1.06 * Math.sin(a), 0, { rotZ: a, ink: false });
    arc(.35, .008, a + .14, .47, lit);
  }
  const ring = b.finish(new THREE.Group());
  return { ring, lit };
}

// Build the canyon in short sections so the renderer can cull past and
// distant spires. The open centre lane spans the full steering envelope.
function spires(seed, palette) {
  const r = rng(seed);
  const b = new Builder();
  const rock = new THREE.MeshLambertMaterial({ color: palette.rock, flatShading: true });
  const cap = new THREE.MeshLambertMaterial({ color: palette.cap, flatShading: true });
  const dark = solid(palette.dark), light = solid(palette.light), crystal = solid(palette.crystal);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 15; i++) {
      const radius = r.range(6, 30), x = (r.range(42, 117) + radius) * side;
      const y = r.range(-38, 39), z = r.range(-320, 0);
      for (let j = 0; j < 6; j++) {
        const px = x + r.range(-radius, radius) * .64;
        const pz = z + r.range(-radius, radius);
        const h = y - r.range(0, 16), size = radius * r.range(.27, .58);
        b.cyl(size, size * 1.4, 180, 6, rock, px, h - 90, pz, { ink: false });
        b.cyl(size * .97, size, 1.5, 6, cap, px, h, pz, { ink: false });
        if (j < 3) b.cyl(0, 2.2, 15, 5, crystal, px, h + 7, pz, { rotZ: r.range(-.3, .3), ink: false });
      }
    }
    for (let i = 0; i < 8; i++) {
      const x = side * 36, z = -40 * i, y = r.range(-26, 12);
      b.cyl(1, 2, 164, 6, dark, x, y - 82, z, { ink: false });
      for (let k = 0; k < 3; k++) b.cyl(1.3, 1.3, .66, 6, light, x, y - 2 * k, z, { ink: false });
      b.cyl(.11, .11, 8, 6, dark, x, y + 4, z, { ink: false });
      b.box(.6, .6, .6, light, x, y + 8, z, { ink: false });
    }
  }
  const water = solid(palette.water);
  b.box(320, 1, 320, water, 0, -50, -160, { ink: false });
  for (let j = 0; j < 200; j++) {
    b.box(r.range(1, 13), .1, r.range(.2, .8), j % 5 ? rock : cap, r.range(-80, 80), -49.46, -r.next() * 320, { ink: false });
  }
  const group = b.finish(new THREE.Group());
  group.children.forEach(mesh => { mesh.frustumCulled = true; });
  return group;
}

export class Raceway {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.blocks = [];
    this.rings = Array.from({ length: 5 }, makeGate);
    this.rings.forEach(({ ring }) => this.root.add(ring));
    this.dots = new THREE.InstancedMesh(new THREE.OctahedronGeometry(.53), solid(0xfffacf), 48);
    this.dots.frustumCulled = false;
    this.root.add(this.dots);
    this.matrix = new THREE.Matrix4();
    this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(.034, .034, 1), solid(0xffebc7), 130);
    this.streaks.frustumCulled = false;
    this.root.add(this.streaks);
    const r = rng(345);
    this.dust = Array.from({ length: 130 }, () => [r.range(-37, 37), r.range(-23, 23), r.range(0, 115)]);
  }

  // The canyon is rebuilt per course — same silhouettes, own materials and
  // own seeded spire arrangement — so no two courses read as the same stretch
  // of track. Old blocks and materials are disposed; the streak material is
  // swapped in place.
  setCourse(index, canyon) {
    for (const block of this.blocks) {
      this.root.remove(block);
      block.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    }
    const offset = index * 137;
    this.blocks = [121, 485, 872].map(seed => spires(seed + offset, canyon));
    this.root.add(...this.blocks);
    this.streaks.material.dispose();
    this.streaks.material = solid(canyon.streak);
    this.courseIndex = index;
  }

  update(run) {
    const { gates, d, next, course } = run;
    this.blocks.forEach((block, i) => {
      block.position.z = d - i * 320 - 960 * Math.floor((d - i * 320 + 540) / 960);
    });
    let n = 0;
    this.rings.forEach(({ ring, lit }, i) => {
      const index = next + i - 1;
      const gate = gates[index];
      ring.visible = !!gate && gate.d - d > -26;
      if (!ring.visible) return;
      ring.position.set(gate.x, gate.y, d - gate.d);
      ring.scale.setScalar(course.radius);
      ring.rotation.z = run.elapsed * .28 + index;
      lit.color.setHex(i === 0 ? (run.chain ? 0x96ffaf : 0xff4141) : i === 1 ? 0x61ffff : 0xffb056);
      const prev = gates[index - 1] || { x: 0, y: 0, d: 0 };
      for (let j = 1; j < 12; j++) {
        const t = j / 12;
        const z = d - lerp(prev.d, gate.d, t);
        if (z > -4) continue;
        this.dots.setMatrixAt(n++, this.matrix.makeTranslation(lerp(prev.x, gate.x, t), lerp(prev.y, gate.y, t), z));
      }
    });
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    const length = run.boosting ? 8 : 1.3;
    this.dust.forEach(([x, y, z], i) => {
      this.streaks.setMatrixAt(i, this.matrix.makeScale(1, 1, length).setPosition(x, y, (z + d) % 115 - 97));
    });
    this.streaks.instanceMatrix.needsUpdate = true;
  }
}
