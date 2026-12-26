// Interchangeable parts for the Serath foundry. Local +Z faces the player.
// All measurements are metres relative to the glove on the grip.
import * as THREE from 'three';
import { Builder } from './builder.js';

const flat = { rotX: Math.PI / 2, angle: 48 };
const unlined = { ink: false };
const sides = [-1, 1];

export function buildFrameModel(mats, frame) {
  const model = new THREE.Group(), b = new Builder();
  const steel = mats.shipHullDark, black = mats.screenBody, white = mats.suitWhite;
  const enamel = white.clone();
  enamel.color.set(frame.color).multiplyScalar(0.64);
  const light = new THREE.MeshBasicMaterial({ color: frame.color, fog: false });
  const tube = (r, d, mat, z, x = 0, y = 0.02) =>
    b.cyl(r, r, d, 12, mat, x, y, z, mat === light ? { ...flat, ...unlined } : flat);
  // Chamfered casing with narrow shoulders to catch the sun from either side.
  const shell = (w, h, d, mat, x, y, z) => {
    const g = new THREE.CylinderGeometry(1, 1, d, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2);
    g.scale(w * 0.54, h * 0.54, 1).translate(x, y, z);
    b.add(g, mat, { angle: 38 });
  };

  // Glove, trigger guard, underbarrel handrest and rear battery cover.
  b.box(0.042, 0.142, 0.053, black, 0, -0.092, 0.066, { rotX: -0.27 });
  b.box(0.053, 0.025, 0.07, steel, 0, -0.156, 0.085);
  b.box(0.022, 0.062, 0.016, steel, 0, -0.058, -0.042, { rotX: -0.2 });
  b.box(0.022, 0.012, 0.096, steel, 0, -0.086, 0.012);
  shell(0.11, 0.11, 0.33, black, 0, 0.013, -0.054);
  shell(0.093, 0.047, 0.15, steel, 0, -0.028, -0.17);
  shell(0.12, 0.092, 0.18, enamel, 0, 0.024, -0.015);
  shell(0.105, 0.11, 0.042, steel, 0, 0.017, 0.087);
  shell(0.088, 0.084, 0.018, black, 0, 0.018, 0.108);
  b.box(0.072, 0.014, 0.009, steel, 0, 0.027, 0.116, unlined);
  for (const s of sides) {
    // The rear cap is always in view when the weapon is shouldered.
    b.box(0.025, 0.006, 0.004, enamel, s * 0.011, 0.005, 0.118, { rotZ: s * 0.47, ink: false });
    b.box(0.009, 0.036, 0.008, enamel, s * 0.046, 0.017, 0.108);
    b.box(0.006, 0.006, 0.003, light, s * 0.043, 0.035, 0.113, unlined);
    b.box(0.009, 0.009, 0.12, steel, s * 0.025, 0.07, 0.004, unlined);
    // Ceramic cheek plates, louvre vents and inlaid running lights.
    b.box(0.012, 0.046, 0.135, white, s * 0.059, 0.017, -0.011);
    b.box(0.004, 0.006, 0.076, light, s * 0.064, 0.018, -0.019, unlined);
    b.cyl(0.011, 0.011, 0.012, 8, steel, s * 0.064, 0.018, 0.04, { rotZ: Math.PI / 2 });
    for (let j = 0; j < 4; j++) {
      b.box(0.01, 0.045, 0.013, steel, s * 0.055, 0.01, -0.115 - j * 0.023, { rotX: 0.33 });
    }
  }
  const muzzle = (z, x, radius) => {
    tube(radius, 0.055, steel, z + 0.0275, x);
    tube(radius * 1.06, 0.012, light, z + 0.039, x);
    tube(radius * 0.74, 0.008, black, z, x);
    tube(radius * 0.52, 0.008, light, z - 0.003, x);
    return z - 0.01;
  };

  let tip;
  switch (frame.id) {
    case 'rook':
      tube(0.038, 0.30, steel, -0.352);
      for (const z of [-0.257, -0.318, -0.379]) {
        tube(0.05, 0.032, enamel, z);
        tube(0.049, 0.012, light, z - 0.02);
      }
      b.box(0.073, 0.018, 0.265, white, 0, 0.071, -0.11);
      for (const s of sides) {
        b.box(0.012, 0.04, 0.032, black, s * 0.03, 0.097, -0.002);
        b.box(0.008, 0.008, 0.006, light, s * 0.03, 0.106, 0.015, unlined);
      }
      b.box(0.012, 0.02, 0.022, light, 0, 0.085, -0.232, unlined);
      tip = muzzle(-0.518, 0, 0.053);
      break;
    case 'finch':
      shell(0.185, 0.126, 0.198, enamel, 0, 0.02, -0.185);
      for (const s of sides) {
        b.box(0.026, 0.018, 0.113, black, s * 0.024, 0.07, 0);
        b.box(0.012, 0.006, 0.095, light, s * 0.024, 0.079, 0.007, unlined);
        tube(0.04, 0.24, black, -0.333, s * 0.047);
        tube(0.042, 0.062, white, -0.325, s * 0.047);
        tip = muzzle(-0.468, s * 0.047, 0.045);
        b.box(0.043, 0.024, 0.076, black, s * 0.033, 0.079, -0.137);
        for (let j = 0; j < 3; j++) {
          b.box(0.031, 0.004, 0.009, light, s * 0.033, 0.092, -0.115 - j * 0.02, unlined);
        }
      }
      for (let j = 0; j < 4; j++) shell(0.144, 0.048, 0.022, steel, 0, -0.038, -0.20 - j * 0.029);
      break;
    case 'ibis':
      tube(0.022, 0.53, light, -0.466);
      for (const s of sides) {
        b.box(0.023, 0.075, 0.52, white, s * 0.035, 0.018, -0.474);
        b.box(0.012, 0.046, 0.415, steel, s * 0.047, 0.018, -0.495, unlined);
        b.box(0.005, 0.01, 0.385, light, s * 0.054, 0.018, -0.495, unlined);
      }
      shell(0.113, 0.102, 0.052, steel, 0, 0.02, -0.597);
      b.box(0.039, 0.045, 0.105, steel, 0, 0.083, -0.105);
      tube(0.036, 0.255, white, -0.125, 0, 0.125);
      for (const z of [-0.25, 0.01]) tube(0.045, 0.052, black, z, 0, 0.125);
      tube(0.033, 0.004, light, 0.037, 0, 0.125);
      tube(0.029, 0.004, steel, 0.039, 0, 0.125);
      tube(0.009, 0.004, light, 0.041, 0, 0.125);
      tip = -0.738;
      break;
    case 'shrike':
      b.cyl(0.077, 0.077, 0.144, 12, steel, 0, 0.003, -0.137, { rotZ: Math.PI / 2 });
      for (const s of sides) {
        b.box(0.01, 0.07, 0.092, black, s * 0.041, 0.059, 0.01, { rotZ: -s * 0.46 });
        b.box(0.01, 0.007, 0.09, light, s * 0.055, 0.088, 0.012, unlined);
        for (const [x, r, mat] of [[0.074, 0.068, enamel], [0.08, 0.046, light], [0.087, 0.033, black]]) {
          b.cyl(r, r, 0.012, 12, mat, s * x, 0.003, -0.137, { rotZ: Math.PI / 2, ink: false });
        }
        b.box(0.014, 0.115, 0.067, white, s * 0.05, 0.077, -0.155, { rotZ: -s * 0.43, rotX: -0.56 });
        tube(0.031, 0.205, black, -0.293, s * 0.04);
        tube(0.036, 0.095, enamel, -0.278, s * 0.04);
        tip = muzzle(-0.43, s * 0.04, 0.037);
      }
      b.box(0.017, 0.068, 0.043, light, 0, 0.085, -0.131, { rotX: -0.58, ink: false });
      break;
    case 'afterglow':
      tube(0.028, 0.288, light, -0.363);
      b.add(new THREE.OctahedronGeometry(0.032).scale(0.76, 1, 2.4).translate(0, 0.081, -0.035), light);
      for (const [z, r, mat] of [[-0.256, 0.071, enamel], [-0.385, 0.109, white], [-0.39, 0.089, light]]) {
        b.add(new THREE.TorusGeometry(r, 0.009, 6, 24).translate(0, 0.02, z), mat, unlined);
      }
      for (let j = 0; j < 12; j++) {
        const a = j * Math.PI / 6;
        const matrix = new THREE.Matrix4().makeRotationZ(a).setPosition(0, 0.02, -0.385);
        const span = j === 3 || j === 9 ? 0.12 : 0.065;
        b.cyl(0.003, 0.029, span, 4, enamel, 0, 0.127, 0, { matrix, rotX: -0.6 });
        b.box(0.009, 0.064, 0.012, light, 0, 0.105, 0.017, { matrix, rotX: -0.6, ink: false });
      }
      for (const s of sides) {
        b.box(0.023, 0.037, 0.245, white, s * 0.077, 0.02, -0.282, { rotY: -s * 0.30 });
        b.box(0.028, 0.018, 0.19, enamel, s * 0.077, 0.02, -0.465, { rotY: s * 0.38 });
      }
      tip = -0.542;
      break;
  }
  b.finish(model, { frustumCulled: false });
  const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.008, 0.003).translate(0.032, 0, 0), light.clone());
  gauge.position.set(-0.032, 0.027, 0.122);
  gauge.layers.set(1);
  model.add(gauge);
  // Merge the eight rays of the muzzle flash into one additive draw.
  const sparks = new Builder();
  const spark = new THREE.MeshBasicMaterial({
    color: frame.color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  for (let i = 0; i < 8; i++) {
    const len = i % 2 ? 0.13 : 0.085;
    const shaft = new THREE.ConeGeometry(0.019, len, 4);
    shaft.translate(0, len * 0.5, 0).rotateX(-0.59).rotateZ(i * Math.PI / 4 + 0.21);
    sparks.add(shaft, spark, unlined);
  }
  sparks.add(new THREE.ConeGeometry(0.048, 0.22, 7).translate(0, 0.11, 0).rotateX(-Math.PI / 2), spark, unlined);
  const flare = sparks.finish(model, { layer: 1, frustumCulled: false });
  flare.position.set(0, 0.02, tip);
  flare.visible = false;
  model.visible = false;
  model.scale.setScalar(0.9);
  model.userData.tip = flare.position.clone().multiplyScalar(model.scale.x);
  model.userData.gauge = gauge;
  model.userData.flare = flare;
  return model;
}
