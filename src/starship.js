import * as THREE from 'three';
import { Builder } from './builder.js';
import { wallFrame, decorateWall, screen, pipeH, transitPad } from './greebles.js';

export const ORBIT = { x: 0, y: 3000, z: 0 };

// Minimal first slice of the Shearwater in orbit: a closed 24 x 12 x 6 m hull
// section enclosing a 14 x 8 m arrival concourse with an angled viewport over
// Serath, a transit pad, benches, wall dressing, ceiling strips, and a sealed
// main-deck bulkhead door.
export function buildStarship(scene, { mats, rng: r }, at = ORBIT) {
  const ax = at.x ?? ORBIT.x;
  const ay = at.y ?? ORBIT.y;
  const az = at.z ?? ORBIT.z;

  const W = 14, D = 8, H = 4.6;
  const hw = W / 2, hd = D / 2;
  const vpDz = 1.4;
  const tilt = Math.atan2(vpDz, H);
  const slant = Math.hypot(vpDz, H);
  const vpZ = -hd - vpDz / 2;
  const vpY = H / 2;

  const b = new Builder();

  // --- exterior hull shell (~24 x 12 x 6 m), visible from the belt as a silhouette
  // under-deck belly stops at z = -hd so it never obstructs looking down through the viewport
  b.box(24, 0.74, 10.4, mats.shipHullDark, 0, -0.43, 1.2);
  b.box(20, 0.16, 4.0, mats.shipTeal, 0, -0.84, 1.4, { ink: false });
  // flanking hull blocks (left and right of the 14 m concourse)
  b.box(5.0, H + 0.12, 11.8, mats.shipHull, -hw - 2.5, H / 2, 0.5);
  b.box(5.0, H + 0.12, 11.8, mats.shipHull, hw + 2.5, H / 2, 0.5);
  // aft hull behind the concourse back wall
  b.box(W, H + 0.12, 2.4, mats.shipHull, 0, H / 2, hd + 1.2);
  // roof deck spanning the full 24 x 12 m footprint
  b.box(24, 0.54, 12.0, mats.shipHull, 0, H + 0.33, 0.4);
  // exterior dorsal spine, teal trim bands, and aft engine nacelles
  b.box(18, 0.34, 2.8, mats.shipHullDark, 0, H + 0.77, 1.4);
  b.box(16, 0.08, 0.36, mats.shipTeal, 0, H + 0.96, 1.4, { ink: false });
  for (const sx of [-1, 1]) {
    b.box(0.08, 0.24, 10.6, mats.shipTeal, sx * 12.02, 2.3, 0.5, { ink: false });
    b.box(2.2, 1.4, 0.8, mats.shipHullDark, sx * 8.5, 2.2, 6.7);
    b.box(1.4, 0.7, 0.08, mats.shipTeal, sx * 8.5, 2.2, 7.12, { ink: false });
  }
  b.box(12.0, 0.22, 0.08, mats.shipTeal, 0, 2.4, 6.42, { ink: false });

  // concourse floor plates and ceiling shell
  for (let x = -hw + 1; x < hw; x += 2) {
    for (let z = -hd + 1; z < hd; z += 2) {
      b.box(1.94, 0.06, 1.94, mats.floor, x, -0.03, z);
    }
  }
  b.box(W, 0.06, D + vpDz, mats.ceiling, 0, H + 0.03, -vpDz / 2);
  for (const x of [-4.5, -1.5, 1.5, 4.5]) b.box(0.24, 0.2, D + vpDz - 0.2, mats.frame, x, H - 0.1, -vpDz / 2);
  b.box(W, 0.18, 0.26, mats.frame, 0, H - 0.09, 0.2);

  // --- angled full-height viewport wall overlooking Serath
  // bottom sill sits flush with the deck (top y = 0) and mullions skip x = 0 for an unobstructed center bay
  b.box(W + 0.2, 0.1, 0.28, mats.frame, 0, -0.05, -hd);
  b.box(W + 0.2, 0.24, 0.35, mats.frame, 0, H - 0.08, -hd - vpDz);
  for (const x of [-hw, -2.8, 2.8, hw]) {
    b.box(0.22, slant, 0.3, mats.frame, x, vpY, vpZ, { rotX: -tilt });
  }
  b.box(W, 0.14, 0.24, mats.frame, 0, 3.8, -hd - vpDz * (3.8 / H), { rotX: -tilt });
  b.plane(W, slant, mats.glass, 0, vpY, vpZ, { rotX: -tilt });

  const group = b.finish(scene);
  group.position.set(ax, ay, az);
  group.updateMatrixWorld(true);

  // --- interior furnishings, wall dressing, pad, sealed door, and lights (visible only while aboard)
  const ib = new Builder();
  const obstacles = [];

  // slim viewport safety railing (kept low and near the glass so Serath stays clear below)
  const rz = -hd + 0.15;
  for (let x = -6.5; x <= 6.5; x += 2.6) ib.cyl(0.025, 0.025, 0.78, 8, mats.frame, x, 0.39, rz);
  ib.cyl(0.028, 0.028, 13.2, 8, mats.frame, 0, 0.78, rz, { rotZ: Math.PI / 2 });

  // kick plates, cornices, and floor-edge guide strips
  const trim = (len, x, z, rotY) => {
    const m = wallFrame(new THREE.Vector3(x, 0, z), rotY);
    ib.box(len, 0.32, 0.08, mats.dark, 0, 0.16, 0.04, { matrix: m });
    ib.box(len, 0.26, 0.1, mats.shipHullDark, 0, H - 0.13, 0.05, { matrix: m });
  };
  trim(W, 0, hd, Math.PI);
  trim(D, -hw, 0, Math.PI / 2);
  trim(D, hw, 0, -Math.PI / 2);
  ib.box(W - 0.6, 0.02, 0.07, mats.shipTeal, 0, 0.01, hd - 0.14, { ink: false });
  ib.box(0.07, 0.02, D - 0.6, mats.shipTeal, -hw + 0.14, 0.01, 0, { ink: false });
  ib.box(0.07, 0.02, D - 0.6, mats.shipTeal, hw - 0.14, 0.01, 0, { ink: false });

  // ceiling light strips
  for (const x of [-4.5, 0, 4.5]) {
    for (const z of [-1.8, 1.8]) {
      ib.box(2.4, 0.1, 0.48, mats.panelDark, x, H - 0.05, z);
      ib.box(2.1, 0.05, 0.26, mats.cabinLight, x, H - 0.11, z, { ink: false });
    }
  }

  // wall dressing via decorateWall
  const left = { matrix: wallFrame(new THREE.Vector3(-hw, 0, 0), Math.PI / 2), uMin: -hd + 0.3, uMax: hd - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [] };
  const right = { matrix: wallFrame(new THREE.Vector3(hw, 0, 0), -Math.PI / 2), uMin: -hd + 0.3, uMax: hd - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [[-1.6, 2.8, 0, 3.6]] };
  const back = { matrix: wallFrame(new THREE.Vector3(0, 0, hd), Math.PI), uMin: -hw + 0.3, uMax: hw - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [[-5.2, 1.4, 0, 1.2], [-3.2, -1.2, 1.9, 3.3]] };
  pipeH(ib, mats, r, back, 0, H - 0.65, 11);
  back.exclude.push([-6.5, 6.5, H - 0.9, H - 0.4]);
  screen(ib, mats, r, back, -2.2, 2.6, 1.3, 0.9, 2);
  decorateWall(ib, mats, r, left, { density: 0.75, cell: 1.1 });
  decorateWall(ib, mats, r, right, { density: 0.7, cell: 1.1 });
  decorateWall(ib, mats, r, back, { density: 0.72, cell: 1.1 });

  // sealed bulkhead door at the +X end, marked for the main deck (phase 3)
  const dm = wallFrame(new THREE.Vector3(hw, 0, 0), -Math.PI / 2);
  ib.box(2.6, 0.35, 0.35, mats.frame, 0, 2.95, 0.15, { matrix: dm });
  ib.box(0.28, 3.0, 0.35, mats.frame, -1.18, 1.5, 0.15, { matrix: dm });
  ib.box(0.28, 3.0, 0.35, mats.frame, 1.18, 1.5, 0.15, { matrix: dm });
  ib.box(2.08, 2.78, 0.16, mats.door, 0, 1.4, 0.08, { matrix: dm });
  ib.box(0.08, 2.7, 0.06, mats.shipTeal, 0, 1.4, 0.18, { matrix: dm, ink: false });
  ib.box(1.9, 0.12, 0.04, mats.stripes, 0, 0.42, 0.18, { matrix: dm, ink: false });
  ib.box(0.5, 0.08, 0.06, mats.redLamp, 0, 3.22, 0.16, { matrix: dm, ink: false });
  screen(ib, mats, r, right, 2.0, 2.1, 1.0, 0.75, 1);

  // benches along the back wall
  for (const bx of [0.2, 3.6]) {
    ib.box(2.4, 0.42, 0.58, mats.shipHullDark, bx, 0.21, hd - 0.65);
    ib.box(2.5, 0.08, 0.68, mats.shipTeal, bx, 0.46, hd - 0.65);
    obstacles.push({ x0: ax + bx - 1.3, x1: ax + bx + 1.3, z0: az + hd - 1.05, z1: az + hd, y0: ay, y1: ay + 1.2 });
  }

  // transit pad: glowing 1.2 m ring and pedestal console on the west side of the concourse
  const padLocal = { x: -3.8, z: 1.4 };
  const ped = transitPad(ib, mats, padLocal.x, padLocal.z, Math.PI, {
    ringMat: mats.crystalCyan,
    accentMat: mats.shipHullDark,
    screenVariant: 0,
  });
  obstacles.push({ x: ax + ped.x, z: az + ped.z, r: 0.45, y0: ay, y1: ay + 2.0 });

  const interior = ib.finish(group);
  // at most 2 PointLights, parented to interior so light count stays constant outside orbit
  for (const x of [-3.5, 3.5]) {
    const l = new THREE.PointLight(0xfff0dd, 18, 18, 2);
    l.position.set(x, H - 0.45, 0);
    interior.add(l);
  }

  return {
    group,
    interior,
    allowed: [
      { x0: ax - hw + 0.4, x1: ax + hw - 0.4, z0: az - hd + 0.4, z1: az + hd - 0.4, y: ay, indoor: true, zone: 'concourse', surface: 'deck' },
    ],
    obstacles,
    doors: [],
    arrival: { pos: new THREE.Vector3(ax, ay, az - 3.48), yaw: 0 },
    pad: { x: ax + padLocal.x, z: az + padLocal.z, r: 1.5 },
  };
}
