import * as THREE from 'three';
import { Builder } from './builder.js';

// Six-wheel surface rover. Local +x is forward. Wheels are separate meshes so
// they can spin; everything else is merged.
export function buildRover(scene, mats, at) {
  const b = new Builder();
  b.box(3.6, 0.5, 1.9, mats.hull, 0, 0.95, 0);
  b.box(3.0, 0.12, 2.3, mats.hullDark, 0, 0.65, 0);
  // cab
  b.box(1.4, 1.05, 1.7, mats.rust, 1.0, 1.72, 0);
  b.box(0.5, 0.7, 1.5, mats.screenBody, 1.72, 1.75, 0);
  b.plane(1.3, 0.6, mats.canopy, 1.98, 1.75, 0, { rotY: Math.PI / 2 });
  for (const z of [-0.85, 0.85]) b.plane(1.1, 0.6, mats.canopy, 1.0, 1.8, z, { rotY: z > 0 ? 0 : Math.PI });
  b.box(1.5, 0.08, 1.8, mats.hullDark, 1.0, 2.29, 0);
  // cargo bed with roll bars
  b.box(1.6, 0.6, 1.8, mats.hullDark, -0.9, 1.5, 0);
  b.box(1.4, 0.4, 1.5, mats.rust, -0.9, 1.55, 0, { ink: false });
  for (const z of [-0.8, 0.8]) b.cyl(0.05, 0.05, 1.1, 8, mats.frame, -0.3, 2.3, z, { ink: false });
  b.cyl(0.05, 0.05, 1.7, 8, mats.frame, -0.3, 2.85, 0, { rotX: Math.PI / 2, ink: false });
  // lights
  for (const z of [-0.65, 0.65]) b.box(0.08, 0.22, 0.3, mats.lightWarm, 1.82, 1.1, z, { ink: false });
  for (const z of [-0.7, 0.7]) b.box(0.06, 0.18, 0.3, mats.redLamp, -1.83, 1.05, z, { ink: false });
  // antenna and dish
  b.cyl(0.03, 0.03, 1.6, 6, mats.frame, -1.4, 2.6, -0.6, { ink: false });
  b.box(0.3, 0.3, 0.06, mats.redLamp, -1.4, 3.4, -0.6, { ink: false });
  const dish = new THREE.SphereGeometry(0.35, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.6);
  dish.rotateX(-Math.PI / 2 + 0.7); dish.translate(0.1, 2.5, 0.5);
  b.add(dish, mats.hullDark, { angle: 60 });
  // suspension arms
  for (const x of [-1.25, 0, 1.25]) for (const z of [-1.0, 1.0]) b.box(0.3, 0.14, 0.5, mats.frame, x, 0.7, z * 0.85, { ink: false });
  const group = b.finish(scene);

  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.42, 14);
  wheelGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.46, 8);
  hubGeo.rotateX(Math.PI / 2);
  const inkMat = new THREE.LineBasicMaterial({ color: 0x241c2e });
  for (const x of [-1.25, 0, 1.25]) for (const z of [-1.15, 1.15]) {
    const w = new THREE.Mesh(wheelGeo, mats.dark);
    w.add(new THREE.Mesh(hubGeo, mats.frame));
    const ink = new THREE.LineSegments(new THREE.EdgesGeometry(wheelGeo, 40), inkMat);
    ink.layers.set(1);
    w.add(ink);
    w.position.set(x, 0, z);
    group.add(w);
    wheels.push(w);
  }
  // Toggleable volumetric twin headlight beams + warm pool (L key while driving)
  const headlights = new THREE.Group();
  const beamGeo = new THREE.ConeGeometry(2.4, 14, 12, 1, true);
  beamGeo.rotateZ(Math.PI / 2);
  beamGeo.translate(7.0, 0, 0);
  for (const z of [-0.65, 0.65]) {
    const beam = new THREE.Mesh(beamGeo, mats.beam);
    beam.position.set(1.85, 1.0, z);
    beam.rotation.z = -0.1;
    beam.layers.set(1);
    headlights.add(beam);
  }
  const headLight = new THREE.PointLight(0xfff1d2, 26, 26, 1.8);
  headLight.position.set(5.5, 1.4, 0);
  headlights.add(headLight);
  headlights.visible = false;
  group.add(headlights);

  group.position.copy(at);
  const obstacle = { x0: -2.1, x1: 2.1, z0: -1.5, z1: 1.5, y0: -0.8, y1: 3.0, frame: group };
  return { group, wheels, obstacle, headlights };
}
