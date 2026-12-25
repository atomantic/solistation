import * as THREE from 'three';
import { wallFrame, decorateWall, screen } from './greebles.js';

// A squat industrial lander parked on the pad: off-white hull, rust-red canopy
// frame, cargo pods, twin masts, and a walkable cabin and cockpit inside.
// Built in local space with the nose along +x and starboard along +z, then the
// whole group is translated to `at`.

function taperBox(w, h, d, t) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getX(i) > 0) { p.setY(i, p.getY(i) * t); p.setZ(i, p.getZ(i) * t); }
  }
  g.computeVertexNormals();
  return g;
}

export function buildShip(scene, { builder: b, mats, rng: r, screens = null }, at) {
  const obstacles = [];
  const allowed = [];
  const sMat = (key, fallback) => (screens?.[key]?.material) || fallback;

  // --- hull shell (hollow)
  b.box(11.6, 0.4, 5.2, mats.hullDark, -2.8, 0.2, 0);
  b.box(11.6, 0.4, 5.2, mats.hull, -2.8, 3.4, 0);
  b.box(1.6, 0.4, 0.5, mats.hullDark, 1.3, 0.2, 2.8); // hatch threshold
  b.box(12, 3.6, 0.4, mats.hull, -3, 1.8, -2.8);
  // starboard side has the hatch opening at x 0.5..2.1
  b.box(9.5, 3.6, 0.4, mats.hull, -4.25, 1.8, 2.8);
  b.box(0.9, 3.6, 0.4, mats.hull, 2.55, 1.8, 2.8);
  b.box(1.6, 1.1, 0.4, mats.hull, 1.3, 3.05, 2.8);
  b.box(0.4, 3.6, 6, mats.hull, -8.8, 1.8, 0);
  // cockpit section: low walls and no roof, the canopy sits on top
  b.box(5.6, 0.4, 5.2, mats.hullDark, 5.8, 0.2, 0);
  b.box(6, 2.2, 0.4, mats.hull, 6, 1.1, -2.8);
  b.box(6, 2.2, 0.4, mats.hull, 6, 1.1, 2.8);
  b.box(0.4, 2.2, 6, mats.hull, 8.8, 1.1, 0);
  b.box(0.4, 1.2, 6, mats.hull, 3.0, 4.0, 0); // rear canopy wall above the hull roof line
  // nose
  b.add(taperBox(5, 2.6, 6, 0.42).translate(11.5, 1.3, 0), mats.hull);
  b.box(2.2, 0.3, 3.2, mats.rust, 10.2, 2.75, 0);
  b.box(0.5, 0.2, 2.2, mats.redLamp, 13.6, 1.5, 0, { ink: false });

  // --- canopy (rust frame, tinted panes)
  const cy0 = 2.2, cy1 = 4.4;
  for (const x of [3.1, 5.9, 8.9]) for (const z of [-2.9, 2.9]) b.box(0.22, cy1 - cy0, 0.22, mats.rust, x, (cy0 + cy1) / 2, z);
  for (const z of [-2.9, 2.9]) {
    b.box(6.2, 0.2, 0.26, mats.rust, 6, cy0 + 0.1, z);
    b.box(6.2, 0.22, 0.26, mats.rust, 6, cy1 - 0.1, z);
    b.plane(5.8, cy1 - cy0 - 0.4, mats.canopy, 6, (cy0 + cy1) / 2, z, { rotY: z > 0 ? 0 : Math.PI });
  }
  b.box(0.22, 0.2, 6, mats.rust, 8.9, cy0 + 0.1, 0);
  b.box(0.22, 0.22, 6, mats.rust, 8.9, cy1 - 0.1, 0);
  b.box(0.22, cy1 - cy0, 0.22, mats.rust, 8.9, (cy0 + cy1) / 2, 0);
  b.plane(5.6, cy1 - cy0 - 0.4, mats.canopy, 8.9, (cy0 + cy1) / 2, 0, { rotY: Math.PI / 2 });
  b.box(6.4, 0.3, 6.4, mats.rust, 6, cy1 + 0.15, 0);
  b.box(4.6, 0.12, 4.6, mats.hullDark, 6, cy1 + 0.36, 0);

  // --- engines, pods, masts, roof gear
  for (const z of [-1.7, 1.7]) {
    b.cyl(1.15, 1.0, 1.8, 14, mats.hullDark, -9.9, 1.8, z, { rotZ: Math.PI / 2 });
    b.cyl(0.8, 0.8, 0.1, 14, mats.engineGlow, -10.85, 1.8, z, { rotZ: Math.PI / 2, ink: false });
    b.box(0.6, 0.5, 2.4, mats.rust, -9.2, 3.3, z);
  }
  for (const x of [-7, -4, -1]) {
    b.box(2.4, 2.4, 1.2, mats.hull, x, 1.7, 3.5);
    b.box(2.0, 0.12, 0.08, mats.rust, x, 2.6, 4.12, { ink: false });
    b.box(0.5, 0.3, 0.04, mats.rust, x - 0.6, 1.2, 4.12, { ink: false });
    b.box(0.2, 0.2, 0.05, mats.redLamp, x + 0.8, 1.2, 4.13, { ink: false });
  }
  for (const [x, z] of [[-6.5, -1.6], [-1.5, 1.6]]) {
    b.cyl(0.16, 0.2, 6, 10, mats.hull, x, 6.6, z);
    b.box(0.5, 0.6, 0.5, mats.hullDark, x, 9.7, z);
    b.box(0.08, 1.2, 0.08, mats.frame, x, 10.6, z, { ink: false });
    b.cyl(0.3, 0.3, 0.3, 10, mats.rust, x, 3.75, z);
  }
  b.box(2.2, 1.0, 1.6, mats.hullDark, 0.8, 4.1, -1.2);
  b.box(1.6, 0.4, 1.0, mats.rust, -4.5, 3.8, 0.4);
  b.box(3.2, 0.3, 0.5, mats.hull, -3, 3.75, -2.2);
  for (let i = 0; i < 5; i++) b.box(0.5, 0.25, 0.9, mats.panelDark, -6.5 + i * 0.7, 3.72, 1.6);
  const dish = new THREE.SphereGeometry(0.8, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6);
  dish.rotateX(-Math.PI / 2 + 0.5); dish.translate(2.2, 4.0, 1.9);
  b.add(dish, mats.hullDark, { angle: 60 });

  // --- hull dressing
  const starboard = { matrix: wallFrame(new THREE.Vector3(0, 0, 3.0), 0), uMin: -8.6, uMax: 2.6, vMin: 0.4, vMax: 3.3, exclude: [[-8.6, 0.4, 0.4, 3.0], [0.3, 2.3, 0.4, 3.0]] };
  const port = { matrix: wallFrame(new THREE.Vector3(0, 0, -3.0), Math.PI), uMin: -2.6, uMax: 8.6, vMin: 0.4, vMax: 3.3, exclude: [] };
  decorateWall(b, mats, r, starboard, { density: 0.7, cell: 0.9 });
  decorateWall(b, mats, r, port, { density: 0.7, cell: 0.9 });
  b.box(9.0, 0.22, 0.06, mats.rust, -4.3, 0.75, 3.03, { ink: false });
  b.box(0.5, 0.22, 0.06, mats.rust, 2.5, 0.75, 3.03, { ink: false });
  b.box(11.5, 0.22, 0.06, mats.rust, -3, 0.75, -3.03, { ink: false });

  // --- hatch frame (starboard, facing the station); ramp & rails are articulated below
  b.box(0.3, 3.0, 0.5, mats.frame, 0.5, 1.5, 2.9);
  b.box(0.3, 3.0, 0.5, mats.frame, 2.1, 1.5, 2.9);
  b.box(2.2, 0.3, 0.5, mats.frame, 1.3, 2.55, 2.9);
  b.box(0.6, 0.06, 0.06, mats.lightWarm, 1.3, 2.4, 3.1, { ink: false });
  // walkable: the hatch threshold and the ramp down to the pad
  allowed.push({ x0: 0.5, x1: 2.1, z0: 2.2, z1: 3.0, y: 0.4, zone: 'cabin', surface: 'hull' });
  allowed.push({ x0: 0.5, x1: 2.1, z0: 3.0, z1: 6.9, y: (x, z) => 0.4 - 1.7 * Math.min(1, Math.max(0, (z - 2.8) / 4)), zone: 'outdoors', surface: 'grate' });
  // hull exterior as thin strips so the inside stays free
  obstacles.push({ x0: -11.5, x1: 14.8, z0: -3.7, z1: -2.55, y0: -2.0, y1: 4.6 });
  obstacles.push({ x0: -11.5, x1: 0.3, z0: 2.55, z1: 4.5, y0: -2.0, y1: 4.6 });
  obstacles.push({ x0: 2.3, x1: 14.8, z0: 2.55, z1: 3.7, y0: -2.0, y1: 4.6 });
  obstacles.push({ x0: -11.5, x1: -8.6, z0: -3.7, z1: 3.7, y0: -2.0, y1: 4.6 });
  obstacles.push({ x0: 8.9, x1: 14.8, z0: -3.7, z1: 3.7, y0: -2.0, y1: 4.6 });

  // --- wings with thruster pods, tail fin, nav lights
  for (const side of [-1, 1]) {
    const wing = taperBox(5.2, 0.32, 4.2, 0.45);
    wing.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    wing.translate(6.3, 1.9, side * 5.1);
    b.add(wing, mats.hull);
    b.box(2.6, 0.12, 0.5, mats.rust, 6.3, 2.08, side * 4.2, { ink: false });
    b.cyl(0.75, 0.6, 1.5, 12, mats.hullDark, 6.3, 1.2, side * 6.4);
    b.cyl(0.5, 0.5, 0.08, 12, mats.engineGlow, 6.3, 0.42, side * 6.4, { ink: false });
    b.box(0.2, 0.2, 0.2, side > 0 ? mats.greenLamp : mats.redLamp, 6.3, 1.9, side * 7.5, { ink: false });
  }
  const fin = taperBox(3.0, 0.25, 2.6, 0.35);
  fin.rotateZ(Math.PI / 2); fin.translate(-7.2, 4.9, 0);
  b.add(fin, mats.rust);
  b.box(0.3, 0.3, 0.3, mats.light, -6.4, 6.2, 0, { ink: false });
  b.box(6.0, 0.22, 0.9, mats.hullDark, -3.5, 3.72, 0);

  // --- landing legs are articulated below so they retract cleanly in flight

  // --- interior
  const inPort = { matrix: wallFrame(new THREE.Vector3(0, 0, -2.6), 0), uMin: -8.4, uMax: 2.6, vMin: 0.7, vMax: 3.1, exclude: [[-7.5, -4.5, 0.4, 2.4]] };
  const inStar = { matrix: wallFrame(new THREE.Vector3(0, 0, 2.6), Math.PI), uMin: -2.6, uMax: 8.4, vMin: 0.7, vMax: 3.1, exclude: [[-2.4, -0.2, 0.4, 2.9]] };
  screen(b, mats, r, inPort, 0.5, 2.1, 1.1, 0.8, 1);
  inPort.exclude.push([-0.2, 1.2, 1.6, 2.6]);
  decorateWall(b, mats, r, inPort, { density: 0.55, cell: 0.9 });
  decorateWall(b, mats, r, inStar, { density: 0.55, cell: 0.9 });
  // floor strips and kick plates
  for (const z of [-2.45, 2.45]) b.box(17, 0.02, 0.07, mats.light, 0, 0.41, z, { ink: false });
  b.box(11.6, 0.3, 0.08, mats.dark, -3, 0.55, -2.56);
  // bunks on the port wall
  for (const y of [0.95, 1.95]) {
    b.box(2.6, 0.22, 0.9, mats.ledge, -6, y, -2.1);
    b.box(2.6, 0.08, 0.9, mats.panelDark, -6, y + 0.15, -2.1);
  }
  b.box(0.1, 2.2, 0.9, mats.frame, -7.35, 1.5, -2.1);
  obstacles.push({ x0: -7.4, x1: -4.6, z0: -2.6, z1: -1.6, y0: 0.2, y1: 3.2 });
  // lockers at the rear
  for (let i = 0; i < 4; i++) b.box(0.5, 2.2, 1.0, mats.panelDark, -8.3, 1.5, -1.8 + i * 1.2);
  obstacles.push({ x0: -8.6, x1: -8.0, z0: -2.6, z1: 2.6, y0: 0.2, y1: 3.2 });
  // galley table
  b.box(1.4, 0.08, 0.9, mats.ledge, -2.5, 1.2, 1.9);
  b.box(0.12, 0.8, 0.12, mats.frame, -2.5, 0.8, 1.9);
  obstacles.push({ x0: -3.2, x1: -1.8, z0: 1.4, z1: 2.6, y0: 0.2, y1: 3.2 });
  // cockpit console and seats
  b.box(1.1, 0.9, 5.0, mats.panelDark, 8.1, 0.85, 0);
  b.box(1.3, 0.08, 5.2, mats.ledge, 8.1, 1.32, 0);
  const cockpitScreens = [
    sMat('bayVehicles', mats.screens[0]),
    sMat('bridgeOrbit', mats.screens[1]),
    sMat('bridgeShuttle', mats.screens[2]),
  ];
  for (let i = 0; i < 3; i++) {
    b.box(0.1, 0.55, 1.1, mats.screenBody, 7.55, 1.75, -1.5 + i * 1.5);
    b.plane(1.0, 0.45, cockpitScreens[i], 7.49, 1.75, -1.5 + i * 1.5, { rotY: -Math.PI / 2 });
  }
  obstacles.push({ x0: 7.4, x1: 8.8, z0: -2.6, z1: 2.6, y0: 0.2, y1: 3.2 });
  for (const z of [-1.1, 1.1]) {
    b.box(0.7, 0.12, 0.7, mats.rust, 6.3, 0.95, z);
    b.box(0.2, 0.6, 0.7, mats.rust, 5.95, 1.35, z);
    b.cyl(0.08, 0.1, 0.5, 8, mats.frame, 6.3, 0.65, z);
    obstacles.push({ x: 6.3, z, r: 0.35, y0: 0.2, y1: 3.2 });
  }
  allowed.unshift(
    { x0: -7.9, x1: 3.2, z0: -2.3, z1: 2.3, y: 0.4, zone: 'cabin', surface: 'hull' },
    { x0: 3.2, x1: 8.5, z0: -2.3, z1: 2.3, y: 0.4, zone: 'cockpit', surface: 'hull' },
  );

  const group = b.finish(scene);
  group.position.copy(at);
  group.updateMatrixWorld(true);

  // --- articulated telescoping boarding ramp & folding handrails (retracts flush to seal hatch in flight!)
  const inkMat = new THREE.LineBasicMaterial({ color: 0x241c2e });
  const addInked = (parent, geo, mat, x, y, z, angle = 40) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    const ink = new THREE.LineSegments(new THREE.EdgesGeometry(geo, angle), inkMat);
    ink.layers.set(1);
    m.add(ink);
    parent.add(m);
    return m;
  };

  const rampPivot = new THREE.Group();
  rampPivot.position.set(1.3, 0.4, 2.8);
  // Inner section (matches the 2.15m hatch opening height when swung up to -PI/2)
  addInked(rampPivot, new THREE.BoxGeometry(1.7, 0.18, 2.15), mats.hullDark, 0, -0.09, 1.075);
  // Outer telescoping extension slides neatly inside inner section before hinge closes
  const rampOuter = new THREE.Group();
  addInked(rampOuter, new THREE.BoxGeometry(1.54, 0.14, 2.25), mats.hullDark, 0, -0.1, 1.125);
  rampOuter.position.set(0, 0, 2.1);
  rampPivot.add(rampOuter);
  // Folding handrails
  const rails = new THREE.Group();
  for (const sx of [-0.86, 0.86]) {
    addInked(rails, new THREE.BoxGeometry(0.06, 0.85, 4.25), mats.frame, sx, 0.42, 2.15);
  }
  rampPivot.add(rails);
  group.add(rampPivot);

  // --- retractable landing gear struts
  const gearGroup = new THREE.Group();
  const legGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.3, 8);
  const footGeo = new THREE.CylinderGeometry(0.6, 0.7, 0.16, 10);
  for (const [x, z] of [[-7, -2.4], [-7, 2.4], [7, -2.4], [7, 2.4]]) {
    addInked(gearGroup, legGeo, mats.hullDark, x, -0.65, z, 55);
    addInked(gearGroup, footGeo, mats.hullDark, x, -1.3, z, 60);
  }
  group.add(gearGroup);

  let deployed = 1;
  const setDeployed = (v) => {
    deployed = Math.max(0, Math.min(1, v));
    // Two-phase mechanical sequence:
    // 1.0 -> 0.5: retract outer ramp extension + fold handrails
    // 0.5 -> 0.0: swing inner ramp up flush into the starboard hatch doorway
    const ext = Math.max(0, Math.min(1, (deployed - 0.45) / 0.55));
    const swing = Math.max(0, Math.min(1, deployed / 0.55));
    const smoothSwing = swing * swing * (3 - 2 * swing);
    const smoothExt = ext * ext * (3 - 2 * ext);
    rampOuter.position.z = 0.02 + smoothExt * 2.08;
    rampOuter.visible = smoothExt > 0.04;
    rails.scale.y = Math.max(0.01, smoothExt);
    rails.visible = smoothExt > 0.05;
    rampPivot.rotation.x = -Math.PI / 2 + smoothSwing * (Math.PI / 2 + 0.4);

    // Retract landing legs smoothly into the lower hull
    const gearSmooth = deployed * deployed * (3 - 2 * deployed);
    gearGroup.position.y = (1 - gearSmooth) * 1.35;
    gearGroup.visible = gearSmooth > 0.06;
  };
  setDeployed(1);

  // interior lights ride with the ship
  for (const x of [-4, 6]) {
    const l = new THREE.PointLight(0xffe9d2, 10, 11, 2);
    l.position.set(x, 3.0, 0);
    group.add(l);
  }

  // Toggleable nose searchlight beam (L key in flight)
  const spotlight = new THREE.Group();
  const sBeamGeo = new THREE.ConeGeometry(7.5, 42, 16, 1, true);
  sBeamGeo.rotateZ(Math.PI / 2);
  sBeamGeo.translate(21, 0, 0);
  const sBeam = new THREE.Mesh(sBeamGeo, mats.beam);
  sBeam.position.set(13.8, 1.3, 0);
  sBeam.layers.set(1);
  spotlight.add(sBeam);
  spotlight.visible = false;
  group.add(spotlight);

  // Dual-core rear ion thruster plumes (amber cruise -> cyan pulse boost -> gold gate surge)
  const plumeOuterGeo = new THREE.ConeGeometry(0.76, 4.4, 12);
  plumeOuterGeo.rotateZ(Math.PI / 2);
  plumeOuterGeo.translate(-2.2, 0, 0);
  const plumeCoreGeo = new THREE.ConeGeometry(0.36, 3.0, 10);
  plumeCoreGeo.rotateZ(Math.PI / 2);
  plumeCoreGeo.translate(-1.5, 0, 0);
  const plumeOuterMat = new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.78, fog: false, depthWrite: false });
  const plumeCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff4d8, transparent: true, opacity: 0.92, fog: false, depthWrite: false });
  const PLUME_CRUISE = new THREE.Color(0xffb070);
  const PLUME_BOOST = new THREE.Color(0x7ef6ff);
  const PLUME_SURGE = new THREE.Color(0xffd27a);
  const exhaustPlumes = [];
  for (const z of [-1.7, 1.7]) {
    const pGroup = new THREE.Group();
    pGroup.position.set(-10.85, 1.8, z);
    const outer = new THREE.Mesh(plumeOuterGeo, plumeOuterMat);
    const core = new THREE.Mesh(plumeCoreGeo, plumeCoreMat);
    outer.layers.set(1);
    core.layers.set(1);
    pGroup.add(outer, core);
    pGroup.visible = false;
    group.add(pGroup);
    exhaustPlumes.push(pGroup);
  }

  // High-speed slipstream / warp streaks in ship-local space (works in both chase & cockpit views)
  const STREAK_COUNT = 32;
  const streakGeo = new THREE.BoxGeometry(1, 0.055, 0.055);
  const streakMat = new THREE.MeshBasicMaterial({ color: 0xbff6ff, transparent: true, opacity: 0.22, fog: false, depthWrite: false });
  const speedLines = new THREE.InstancedMesh(streakGeo, streakMat, STREAK_COUNT);
  speedLines.layers.set(1);
  speedLines.frustumCulled = false;
  speedLines.visible = false;
  speedLines.count = 0;
  group.add(speedLines);
  const streaks = Array.from({ length: STREAK_COUNT }, (_, i) => {
    const a = (i / STREAK_COUNT) * Math.PI * 2 + (i % 5) * 0.27;
    const rad = 9.5 + (i % 7) * 2.8;
    return {
      x: ((i * 19.7) % 70) - 24,
      y: Math.sin(a) * rad + 2.2,
      z: Math.cos(a) * rad,
      len: 3.5 + (i % 4) * 1.4,
      spd: 0.85 + (i % 5) * 0.12,
    };
  });
  const _sm = new THREE.Matrix4();
  const _sc = new THREE.Color();

  const resetFlightFx = () => {
    for (const p of exhaustPlumes) { p.visible = false; p.scale.setScalar(0.01); }
    speedLines.visible = false;
    speedLines.count = 0;
  };

  const updateFlightFx = (dt, t, { thrust = 0, boosting = false, surge = false, speed = 0, space = 0, landed = false } = {}) => {
    const hot = boosting || surge;
    _sc.copy(surge ? PLUME_SURGE : boosting ? PLUME_BOOST : PLUME_CRUISE);
    plumeOuterMat.color.copy(_sc);
    for (const p of exhaustPlumes) {
      const flicker = 0.82 + 0.24 * Math.sin(t * 42 + p.position.z);
      const len = thrust * (hot ? 1.55 : 1.0) * flicker;
      const rad = thrust * (hot ? 1.05 : 0.82) * flicker;
      p.scale.set(Math.max(0.01, len), Math.max(0.01, rad), Math.max(0.01, rad));
      p.visible = !landed && thrust > 0.05;
    }
    const streakMix = landed ? 0 : Math.max(hot ? 0.85 : 0, Math.min(1, (speed - 62) / 140));
    if (streakMix <= 0.02) {
      speedLines.visible = false;
      speedLines.count = 0;
      return;
    }
    speedLines.visible = true;
    speedLines.count = STREAK_COUNT;
    streakMat.opacity = Math.min(0.42, 0.12 + streakMix * 0.28);
    streakMat.color.setHex(surge ? 0xffe49c : space > 0.45 ? 0xd9c2ff : 0xbff6ff);
    const flow = (55 + speed * 0.9 + (hot ? 75 : 0)) * dt;
    const lenScale = 0.7 + streakMix * 1.9;
    for (let i = 0; i < STREAK_COUNT; i++) {
      const st = streaks[i];
      st.x -= flow * st.spd;
      if (st.x < -30) st.x += 72;
      _sm.makeScale(st.len * lenScale, 1, 1).setPosition(st.x, st.y, st.z);
      speedLines.setMatrixAt(i, _sm);
    }
    speedLines.instanceMatrix.needsUpdate = true;
  };

  // regions stay in ship-local coordinates and are resolved through the group's frame
  const framed = (r) => ({ ...r, frame: group });
  return {
    group,
    spotlight,
    rampPivot,
    gearGroup,
    exhaustPlumes,
    plumeOuterMat,
    speedLines,
    updateFlightFx,
    resetFlightFx,
    get deployed() { return deployed; },
    setDeployed,
    allowed: allowed.map(framed),
    obstacles: obstacles.map(framed),
    boardLocal: new THREE.Vector3(3.0, 0.4, 0),
    cockpitLocal: { x0: 3.2, x1: 8.5 },
  };
}
