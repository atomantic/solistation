import * as THREE from 'three';
import { HALL } from './hallway.js';
import { wallFrame, screen, decorateWall, transitPad } from './greebles.js';

// A round observation pod at the end of the hallway: wraparound windows on the
// far side, solid instrument walls near the entrance, a holo table in the middle.
const R = 6.5, H = 5.0, N = 12, T = 0.4;
export const POD = { R, H, N, cx: HALL.x0 - R - 0.2, cz: (HALL.z0 + HALL.z1) / 2 };

export function buildPod(scene, { builder: b, mats, rng: r, lights = scene, screens = null }) {
  const { cx, cz } = POD;
  const obstacles = [];
  const seg = (Math.PI * 2) / N;

  // floor and ceiling discs with radial seams and beams
  b.cyl(R + 0.3, R + 0.3, 0.12, N * 2, mats.floor, cx, -0.06, cz, { angle: 60 });
  b.cyl(R + 0.7, R + 0.7, 0.1, N * 2, mats.dark, cx, -0.2, cz, { ink: false });
  b.cyl(R + 0.3, R + 0.3, 0.12, N * 2, mats.ceiling, cx, H + 0.06, cz, { angle: 60 });
  b.cyl(R + 0.7, R + 0.7, 0.2, N * 2, mats.dark, cx, H + 0.3, cz, { ink: false });
  for (let i = 0; i < N; i++) {
    const a = i * seg + seg / 2;
    const mx = cx + Math.cos(a) * R * 0.5, mz = cz + Math.sin(a) * R * 0.5;
    b.box(R, 0.02, 0.06, mats.frame, mx, 0.005, mz, { rotY: -a, ink: false });
    b.box(R - 1.2, 0.22, 0.26, mats.frame, cx + Math.cos(a) * (R * 0.5 + 0.6), H - 0.11, cz + Math.sin(a) * (R * 0.5 + 0.6), { rotY: -a });
  }
  const ring = new THREE.TorusGeometry(R * 0.42, 0.12, 8, 48);
  ring.rotateX(Math.PI / 2); ring.translate(cx, H - 0.1, cz);
  b.add(ring, mats.light, { ink: false });
  const hub = new THREE.CylinderGeometry(1.1, 1.3, 0.3, 24);
  hub.translate(cx, H - 0.15, cz);
  b.add(hub, mats.panelDark, { angle: 60 });

  // wall ring: segment 0 faces +x and is the doorway from the hallway
  const chord = 2 * (R + T / 2) * Math.sin(seg / 2) + 0.14;
  const windowSeg = (i) => i >= 3 && i <= 9;
  for (let i = 0; i < N; i++) {
    const a = i * seg;
    const px = cx + Math.cos(a) * (R + T / 2), pz = cz + Math.sin(a) * (R + T / 2);
    const rotY = Math.PI / 2 - a; // local x along the tangent, local z radial
    const inner = wallFrame(new THREE.Vector3(cx + Math.cos(a) * R, 0, cz + Math.sin(a) * R), -Math.PI / 2 - a);
    if (i === 0) {
      const dw = HALL.z1 - HALL.z0 + 0.2, side = (chord - dw) / 2;
      b.box(chord, H - 2.9, T, mats.wall, px, (H + 2.9) / 2, pz, { rotY });
      b.box(side, 2.9, T, mats.wall, px + Math.sin(a) * (dw / 2 + side / 2), 1.45, pz - Math.cos(a) * (dw / 2 + side / 2), { rotY });
      b.box(side, 2.9, T, mats.wall, px - Math.sin(a) * (dw / 2 + side / 2), 1.45, pz + Math.cos(a) * (dw / 2 + side / 2), { rotY });
      continue;
    }
    if (windowSeg(i)) {
      b.box(chord, 1.0, T, mats.wall, px, 0.5, pz, { rotY });
      b.box(chord, H - 3.6, T, mats.wall, px, (H + 3.6) / 2, pz, { rotY });
      b.box(chord, 0.3, 0.6, mats.frame, 0, 3.72, 0.1, { matrix: inner });
      b.box(chord, 0.3, 0.6, mats.frame, 0, 0.88, 0.1, { matrix: inner });
      b.box(chord - 0.3, 0.14, 0.7, mats.ledge, 0, 1.05, 0.35, { matrix: inner });
      b.plane(chord, 2.6, mats.glass, 0, 2.3, 0.0, { matrix: inner });
      b.box(chord, 0.35, 0.08, mats.dark, 0, 0.175, 0.04, { matrix: inner });
    } else {
      b.box(chord, H, T, mats.wall, px, H / 2, pz, { rotY });
      b.box(chord, 0.35, 0.08, mats.dark, 0, 0.175, 0.04, { matrix: inner });
      b.box(chord, 0.3, 0.1, mats.panelDark, 0, H - 0.15, 0.05, { matrix: inner });
      const wall = { matrix: inner, uMin: -chord / 2 + 0.25, uMax: chord / 2 - 0.25, vMin: 0.5, vMax: H - 0.45, exclude: [] };
      screen(b, mats, r, wall, 0, 2.7, 1.3, 0.95, i % 3);
      wall.exclude.push([-0.8, 0.8, 2.1, 3.4]);
      decorateWall(b, mats, r, wall, { density: 0.8, cell: 1.0 });
    }
    // mullion posts at segment boundaries
    const ba = a + seg / 2;
    b.cyl(0.14, 0.14, H, 10, mats.frame, cx + Math.cos(ba) * (R + 0.05), H / 2, cz + Math.sin(ba) * (R + 0.05));
  }

  // benches under the windows
  for (const i of [4, 6, 8]) {
    const a = i * seg;
    const bx = cx + Math.cos(a) * (R - 0.6), bz = cz + Math.sin(a) * (R - 0.6);
    b.box(2.4, 0.45, 0.55, mats.ledge, bx, 0.225, bz, { rotY: Math.PI / 2 - a });
    b.box(2.5, 0.06, 0.65, mats.panelDark, bx, 0.48, bz, { rotY: Math.PI / 2 - a });
    obstacles.push({ x: bx, z: bz, r: 1.1, y0: -0.5, y1: H });
  }

  // holo table
  b.cyl(1.0, 1.2, 0.9, 20, mats.panelDark, cx, 0.45, cz, { angle: 60 });
  b.cyl(1.35, 1.35, 0.1, 24, mats.ledge, cx, 0.95, cz, { angle: 60 });
  b.cyl(1.15, 1.15, 0.03, 24, mats.light, cx, 1.02, cz, { ink: false, angle: 60 });
  obstacles.push({ x: cx, z: cz, r: 1.4, y0: -0.5, y1: H });

  const holo = new THREE.Group();
  const holoMat = new THREE.MeshBasicMaterial({ color: 0x8ff0d8, transparent: true, opacity: 0.45, depthWrite: false });
  const holoWire = new THREE.MeshBasicMaterial({ color: 0xc8fff2, wireframe: true, transparent: true, opacity: 0.5 });
  for (let i = 0; i < 9; i++) {
    const rad = r.range(0.12, 0.32), hh = r.range(0.15, 0.5);
    const g = new THREE.CylinderGeometry(rad * 0.7, rad, hh, 7, 1);
    const ang = r.range(0, Math.PI * 2), d = r.range(0.2, 0.85);
    const m = new THREE.Mesh(g, holoMat);
    m.position.set(Math.cos(ang) * d, hh / 2, Math.sin(ang) * d);
    const w = new THREE.Mesh(g, holoWire);
    w.position.copy(m.position);
    holo.add(m, w);
  }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32), new THREE.MeshBasicMaterial({ color: 0x7fe3c8, transparent: true, opacity: 0.18, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.01;
  holo.add(disc);
  holo.position.set(cx, 1.05, cz);
  holo.traverse((o) => o.layers.set(1));
  scene.add(holo);

  // transit pad on the solid-wall side, 3.6 m from centre, clear of holo table, benches, and doorway
  const padAngle = -Math.PI / 3;
  const px = cx + Math.cos(padAngle) * 3.6;
  const pz = cz + Math.sin(padAngle) * 3.6;
  const ped = transitPad(b, mats, px, pz, padAngle, {
    ringMat: mats.crystalCyan,
    accentMat: mats.panelDark,
    screenVariant: 2,
    screenMat: screens?.transit?.material || null,
  });
  obstacles.push({ x: ped.x, z: ped.z, r: 0.45, y0: -0.5, y1: H });

  for (const dx of [-2.6, 2.6]) {
    const l = new THREE.PointLight(0xe8f2ff, 14, 14, 2);
    l.position.set(cx + dx, H - 0.5, cz);
    lights.add(l);
  }
  const glow = new THREE.PointLight(0x7fe3c8, 4, 6, 2);
  glow.position.set(cx, 1.6, cz);
  lights.add(glow);

  return { obstacles, holo, allowed: { x: cx, z: cz, r: R - 0.55 }, pad: { x: px, z: pz, r: 1.5 } };
}
