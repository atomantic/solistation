// The four people asleep under the station. Simple ink-and-toon figures built
// from a handful of joints, so one function can pose them asleep in a pod or on
// their feet in the bay.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { SunShadow } from './sunShadow.js';

// `at` is where each stands in the bay once they are up: x, z and which way they face.
export const CREW = [
  { id: 'okafor', name: 'OKAFOR', job: 'COMMANDER', skin: 0x84543f, hair: 0x2d2333, accent: 0xf2b05e, style: 'crop', tall: 1.03, pose: 'behind', voice: 0.86, at: [2.1, -5.5, 2.6] },
  { id: 'vane', name: 'VANE', job: 'GEOLOGIST', skin: 0xf1cfbd, hair: 0xc9c1d6, accent: 0xdb84c4, style: 'bun', tall: 0.96, pose: 'mug', voice: 1.22, at: [4.1, -5.0, -1.2] },
  { id: 'lindqvist', name: 'LINDQVIST', job: 'ENGINEER', skin: 0xf4d6c2, hair: 0xe0a860, accent: 0x49b2aa, style: 'beanie', tall: 1.06, pose: 'folded', voice: 0.95, at: [6.9, 0.4, -1.3] },
  { id: 'tenzin', name: 'TENZIN', job: 'PILOT', skin: 0xd9a581, hair: 0x352b3d, accent: 0xe2614f, style: 'swept', tall: 0.98, pose: 'hips', voice: 1.1, at: [-6.0, 4.9, 2.2] },
];

// Elbow then hand for the figure's left arm (+x); the right arm mirrors it
// unless the pose names its own.
const POSES = {
  sleep: { l: [[0.25, 1.12, 0.04], [-0.05, 1.12, 0.17]], r: [[-0.25, 1.1, 0.04], [0.06, 1.04, 0.15]] },
  folded: { l: [[0.27, 1.13, 0.08], [-0.1, 1.17, 0.2]], r: [[-0.27, 1.11, 0.08], [0.11, 1.1, 0.19]] },
  behind: { l: [[0.29, 1.13, -0.09], [0.05, 0.98, -0.17]] },
  hips: { l: [[0.38, 1.14, -0.05], [0.19, 0.98, 0.05]] },
  mug: { l: [[0.26, 1.12, 0.04], [0.1, 1.2, 0.24]], r: [[-0.27, 1.12, 0.0], [-0.26, 0.86, 0.06]] },
};

function limb(b, mat, from, to, r0, r1) {
  const a = new THREE.Vector3(...from), c = new THREE.Vector3(...to);
  const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(c), 9);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize()));
  g.translate((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2);
  b.add(g, mat, { angle: 50 });
}
function ball(b, mat, r, x, y, z, sx = 1, sy = 1, sz = 1, opts = {}) {
  const g = new THREE.SphereGeometry(r, 14, 10);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  b.add(g, mat, { ink: false, ...opts });
}

// A figure at the origin facing +z. `head` turns on its own (see lookAt()).
export function crewFigure(mats, toon, who, { pose = who.pose, asleep = false } = {}) {
  const suit = mats.suitWhite, dark = mats.shipHullDark;
  const accent = toon.make({ color: who.accent }), skin = toon.make({ color: who.skin }), hair = toon.make({ color: who.hair });
  const b = new Builder();
  for (const s of [-1, 1]) {
    b.box(0.13, 0.11, 0.27, dark, s * 0.1, 0.055, 0.035);
    limb(b, suit, [s * 0.1, 0.1, 0], [s * 0.095, 0.5, 0.015], 0.066, 0.078);
    limb(b, suit, [s * 0.095, 0.5, 0.015], [s * 0.085, 0.93, 0], 0.078, 0.095);
    b.box(0.13, 0.15, 0.05, accent, s * 0.097, 0.52, 0.075, { ink: false });
  }
  b.box(0.35, 0.16, 0.22, suit, 0, 0.95, 0);
  b.box(0.36, 0.05, 0.23, dark, 0, 1.03, 0);
  const torso = new THREE.CylinderGeometry(0.205, 0.165, 0.42, 12);
  torso.scale(1, 1, 0.66);
  torso.translate(0, 1.25, 0);
  b.add(torso, suit, { angle: 50 });
  b.box(0.17, 0.12, 0.05, accent, 0.0, 1.32, 0.13);
  b.cyl(0.085, 0.1, 0.06, 12, accent, 0, 1.485, 0);
  const p = POSES[asleep ? 'sleep' : pose] ?? POSES.folded;
  for (const s of [-1, 1]) {
    const [elbow, hand] = s > 0 ? p.l : p.r ?? p.l.map(([x, y, z]) => [-x, y, z]);
    ball(b, accent, 0.078, s * 0.215, 1.4, 0);
    limb(b, suit, [s * 0.225, 1.4, 0], elbow, 0.064, 0.056);
    limb(b, suit, elbow, hand, 0.056, 0.045);
    ball(b, dark, 0.05, ...hand);
  }
  if (!asleep && pose === 'mug') {
    const [x, y, z] = POSES.mug.l[1];
    b.cyl(0.042, 0.038, 0.09, 10, accent, x, y + 0.05, z + 0.05);
  }
  const group = b.finish(new THREE.Group());

  const h = new Builder();
  h.cyl(0.05, 0.055, 0.09, 10, skin, 0, 0.02, 0, { ink: false });
  ball(h, skin, 0.115, 0, 0.15, 0, 0.94, 1.12, 1, { ink: true, angle: 80 });
  h.box(0.014, 0.034, 0.012, skin, 0, 0.138, 0.114, { ink: false });
  for (const s of [-1, 1]) {
    if (asleep) h.box(0.042, 0.007, 0.01, dark, s * 0.042, 0.15, 0.11, { ink: false });
    else ball(h, dark, 0.013, s * 0.042, 0.16, 0.105, 0.9, 1.5, 0.7);
    h.box(0.045, 0.009, 0.012, hair, s * 0.043, 0.195, 0.105, { ink: false });
    ball(h, skin, 0.026, s * 0.108, 0.145, 0, 0.6, 1, 1);
  }
  const lip = toon.make({ color: new THREE.Color(who.skin).multiplyScalar(0.72).getHex() });
  h.box(0.038, 0.006, 0.008, lip, 0, 0.092, 0.107, { ink: false });
  const cap = new THREE.SphereGeometry(0.126, 14, 8, 0, Math.PI * 2, 0, Math.PI * (who.style === 'beanie' ? 0.44 : 0.5));
  cap.scale(0.97, 1.12, 1.03);
  cap.rotateX(who.style === 'beanie' ? -0.12 : -0.42);
  cap.translate(0, 0.165, -0.008);
  h.add(cap, who.style === 'beanie' ? accent : hair, { angle: 80 });
  if (who.style === 'bun') ball(h, hair, 0.055, 0, 0.26, -0.09, 1, 1, 1, { ink: true, angle: 80 });
  if (who.style === 'beanie') h.cyl(0.128, 0.128, 0.035, 14, dark, 0, 0.2, 0);
  if (who.style === 'swept') ball(h, hair, 0.075, 0.025, 0.262, 0.045, 1.35, 0.6, 1.05, { ink: true, angle: 80 });
  const head = h.finish(new THREE.Group());
  head.position.y = 1.5;
  if (asleep) head.rotation.x = 0.16;
  // Subtle blinking eyelid bar (hidden except during periodic 120ms blinks)
  let blinkMesh = null;
  if (!asleep) {
    blinkMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.014, 0.012), skin);
    blinkMesh.position.set(0, 0.16, 0.112);
    blinkMesh.visible = false;
    head.add(blinkMesh);
  }
  group.add(head);
  group.scale.setScalar(who.tall);
  group.userData = { who, head, blinkMesh, yaw: 0, talkNod: 0 };
  return group;
}

// The four of them, up and about in the bay. They stay hidden until the
// campaign is over.
export class Crew {
  constructor(scene, { mats, toon }) {
    this.group = new THREE.Group();
    this.group.visible = this.up = false;
    this.members = CREW.map((who) => {
      const figure = crewFigure(mats, toon, who), [x, z, yaw] = who.at;
      figure.position.set(x, 0, z);
      figure.rotation.y = yaw;
      this.group.add(figure);
      return { who, figure, yaw, said: 0, turn: 0, face: new THREE.Vector3(x, 1.55 * who.tall, z) };
    });
    SunShadow.mark(this.group);
    this.obstacles = CREW.map(({ at: [x, z] }) => ({ x, z, r: 0.34, y0: -99, y1: -98 }));
    scene.add(this.group);
  }

  // Up, or not yet. Only people who are there get in the way.
  setUp(on) {
    this.up = on;
    for (const m of this.members) m.said = 0;
    for (const o of this.obstacles) { o.y0 = on ? 0 : -99; o.y1 = on ? 2 : -98; }
  }

  // The next thing `id` has to say, turning to whoever asked.
  talk(id, lines) {
    const m = this.members.find((c) => c.who.id === id);
    m.turn = 9;
    m.figure.userData.talkNod = 1;
    return { who: m.who, face: m.face, line: lines[m.said++ % lines.length] };
  }

  get strangers() { return this.members.filter((m) => !m.said); }

  update(t, dt, eye) {
    for (const m of this.members) {
      const { rotation, position } = m.figure;
      m.turn -= dt;
      const want = m.turn > 0 && position.distanceTo(eye) < 5 ? Math.atan2(eye.x - position.x, eye.z - position.z) : m.yaw;
      rotation.y += Math.atan2(Math.sin(want - rotation.y), Math.cos(want - rotation.y)) * (1 - Math.exp(-3 * dt));
      poseCrew(m.figure, t, dt, eye);
    }
  }
}

const _p = new THREE.Vector3();
// Natural head tracking, periodic eye blinks, and subtle torso breathing (without stretching boots!).
export function poseCrew(figure, t, dt, target) {
  const { head, blinkMesh } = figure.userData;
  figure.updateWorldMatrix(true, false);
  _p.copy(target);
  figure.worldToLocal(_p);
  const near = Math.hypot(_p.x, _p.z) < 5;
  const want = near ? Math.max(-1.15, Math.min(1.15, Math.atan2(_p.x, _p.z))) : Math.sin(t * 0.23 + figure.id) * 0.3;
  figure.userData.yaw += (want - figure.userData.yaw) * (1 - Math.exp(-4 * dt));
  figure.userData.talkNod = Math.max(0, (figure.userData.talkNod || 0) - dt * 1.8);
  head.rotation.y = figure.userData.yaw;
  head.rotation.x = Math.sin(t * 0.9 + figure.id) * 0.025 + Math.sin(figure.userData.talkNod * Math.PI * 2) * 0.06;
  head.position.y = 1.5 + Math.sin(t * 1.5 + figure.id) * 0.008;
  if (blinkMesh) {
    const cycle = (t + (figure.id * 1.37) % 4.2) % 4.4;
    blinkMesh.visible = cycle > 4.26;
  }
}
