// Distinct Serath Surface Biomes & Signature No Man's Sky Landmarks:
//   1. Bioluminescent Fungal Grove (Western Basin) — curved organic stalks, radial gill ribs, cap speckles, baby clusters & spores
//   2. Crashed Freighter `KSS Albatross` (Eastern Rim) — beveled prow, Command Bridge, torn mid-hull girder breach, smoke/spark plumes & impact debris
//   3. First Choir Basalt Canyon & Monumental Resonant Arches (Northern Frontier) — stepped keystones, dais plazas, glowing rune conduits & spinning rings
//   4. Procedural Alien Bulb-Flora scattered across the valleys for rich mid-scale horizon depth!
// Built from instanced/merged Three.js primitives with zero external dependencies.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { rng } from './util.js';

export const BIOME_SITES = {
  fungal: { x: -96, z: -96, name: 'Bioluminescent Fungal Grove' },
  freighter: { x: 112, z: -116, name: 'KSS Albatross Wreck' },
  arches: [
    { x: -30, z: -194, yaw: 0.25, scale: 1.12 },
    { x: 54, z: -162, yaw: -0.42, scale: 0.96 },
    { x: -72, z: -168, yaw: 0.68, scale: 0.88 },
  ],
};

// Gently curved organic fungal stalk geometry with flared root buttress & upper annulus ring (0..1 along +y)
function buildCurvedStalkGeo() {
  const segs = 10, sides = 10;
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const flare = Math.exp(-t * 6.5) * 0.42;
    const ring = Math.exp(-(((t - 0.72) / 0.05) ** 2)) * 0.16;
    const rad = (0.52 - t * 0.24) + flare + ring;
    const bendX = Math.sin(t * Math.PI * 0.85) * 0.22;
    const bendZ = Math.sin(t * Math.PI * 1.15) * 0.1;
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      pos.push(bendX + Math.cos(a) * rad, t, bendZ + Math.sin(a) * rad);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + ((j + 1) % sides);
      idx.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 12 radial glowing gill ribs + translucent rim halo under each fungal umbrella (replaces blinding solid cyan disk!)
function buildRadialGillsGeo() {
  const b = new Builder();
  const dummy = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rib = new THREE.BoxGeometry(0.05, 0.08, 0.86);
    rib.translate(0, -0.04, 0.46);
    rib.rotateY(a);
    b.add(rib, dummy, { ink: false });
  }
  const rim = new THREE.TorusGeometry(0.88, 0.045, 5, 18);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, -0.02, 0);
  b.add(rim, dummy, { ink: false });
  const grp = b.finish(new THREE.Group());
  const mesh = grp.children.find((c) => c.isMesh);
  return mesh.geometry;
}

// Glowing dorsal bioluminescent speckles dotted across each mushroom cap
function buildCapSpotsGeo() {
  const b = new Builder();
  const dummy = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 7; i++) {
    const a = i * 2.39996;
    const rad = i === 0 ? 0.14 : 0.36 + (i % 3) * 0.18;
    const h = Math.sqrt(Math.max(0.05, 1 - rad * rad)) * 0.48 + 0.015;
    const dot = new THREE.SphereGeometry(0.085 - (i % 2) * 0.02, 6, 5);
    dot.scale(1, 0.45, 1);
    dot.translate(Math.cos(a) * rad, h, Math.sin(a) * rad);
    b.add(dot, dummy, { ink: false });
  }
  const grp = b.finish(new THREE.Group());
  return grp.children.find((c) => c.isMesh).geometry;
}

export class SerathBiomes {
  constructor(scene, { mats, ground = () => 0, isClear = null } = {}) {
    this.ground = ground;
    this.group = new THREE.Group();
    this.obstacles = [];
    this.scanTargets = [];
    this._archRings = [];
    this._spores = [];
    this._smoke = [];
    this._wreckLooted = false;

    const r = rng(7741);
    const darkMat = mats?.hullDark || new THREE.MeshBasicMaterial({ color: 0x262038 });
    const hullMat = mats?.hull || new THREE.MeshBasicMaterial({ color: 0xd9d2e6 });
    const rustMat = mats?.rust || new THREE.MeshBasicMaterial({ color: 0xc2545d });
    const archMat = mats?.mesa || new THREE.MeshBasicMaterial({ color: 0x5c4a7d });
    const ringGlowMat = new THREE.MeshBasicMaterial({ color: 0x8ef4ff, fog: false });
    const goldRingMat = new THREE.MeshBasicMaterial({ color: 0xffd268, fog: false });

    // --- 1. BIOLUMINESCENT FUNGAL GROVE (18 giant curved mushrooms + 36 baby cluster mushrooms + radial gills + speckles + spores!)
    const stalkGeo = buildCurvedStalkGeo();
    const capGeo = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
    capGeo.scale(1.0, 0.48, 1.0);
    const gillRibGeo = buildRadialGillsGeo();
    const gillVeilGeo = new THREE.CircleGeometry(0.88, 16);
    gillVeilGeo.rotateX(Math.PI / 2);
    const spotGeo = buildCapSpotsGeo();

    const stalkMat = mats?.hull || new THREE.MeshBasicMaterial({ color: 0xded4ec });
    const capMat = mats?.crystalPink || new THREE.MeshBasicMaterial({ color: 0xc26ad4 });
    const gillRibMat = new THREE.MeshBasicMaterial({ color: 0x7ef6ff, fog: false });
    const gillVeilMat = new THREE.MeshBasicMaterial({ color: 0x4fd6d0, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide });
    const spotMat = new THREE.MeshBasicMaterial({ color: 0x9efcf0, fog: false });

    const fungN = 18;
    const totalFung = fungN * 3; // 18 giant + 36 clustered baby mushrooms around bases!
    const stalks = new THREE.InstancedMesh(stalkGeo, stalkMat, totalFung);
    const caps = new THREE.InstancedMesh(capGeo, capMat, totalFung);
    const gillRibs = new THREE.InstancedMesh(gillRibGeo, gillRibMat, fungN);
    const gillVeils = new THREE.InstancedMesh(gillVeilGeo, gillVeilMat, fungN);
    const spots = new THREE.InstancedMesh(spotGeo, spotMat, totalFung);
    gillRibs.layers.set(1);
    gillVeils.layers.set(1);
    spots.layers.set(1);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const e = new THREE.Euler();
    let idxAll = 0;

    for (let i = 0; i < fungN; i++) {
      const ang = (i / fungN) * Math.PI * 2 + r.range(-0.22, 0.22);
      const dist = i === 0 ? 0 : 7 + Math.sqrt(i) * 6.8 + r.range(-2.5, 2.5);
      const x = BIOME_SITES.fungal.x + Math.cos(ang) * dist;
      const z = BIOME_SITES.fungal.z + Math.sin(ang) * dist;
      const y = ground(x, z);
      const h = i < 3 ? r.range(8.5, 11.5) : r.range(4.2, 7.8);
      const rad = h * r.range(0.36, 0.52);
      const rotY = r.range(0, 6.28);
      const tiltX = r.range(-0.12, 0.12), tiltZ = r.range(-0.12, 0.12);
      q.setFromEuler(e.set(tiltX, rotY, tiltZ));

      const base = new THREE.Vector3(x, y - 0.25, z);
      m.compose(base, q, s.set(rad * 0.36, h, rad * 0.36));
      stalks.setMatrixAt(idxAll, m);

      // Top of curved stalk bends +0.085*radX along local x
      const topPos = new THREE.Vector3(0.1 * rad * 0.36, h * 0.98, 0).applyQuaternion(q).add(base);
      m.compose(topPos, q, s.set(rad, rad, rad));
      caps.setMatrixAt(idxAll, m);
      spots.setMatrixAt(idxAll, m);
      gillRibs.setMatrixAt(i, m);
      gillVeils.setMatrixAt(i, m);
      idxAll++;
      this.obstacles.push({ x, z, r: rad * 0.28, y0: y - 1, y1: y + h * 0.9, low: true });

      // 2 clustered baby mushrooms sprouting organically around each giant's roots
      for (let bIdx = 0; bIdx < 2; bIdx++) {
        const ba = rotY + bIdx * 2.6 + r.range(-0.5, 0.5);
        const bd = rad * 0.34 + r.range(0.55, 1.35);
        const bx = x + Math.cos(ba) * bd;
        const bz = z + Math.sin(ba) * bd;
        const by = ground(bx, bz);
        const bh = r.range(1.1, 2.3);
        const brad = bh * r.range(0.45, 0.62);
        q.setFromEuler(e.set(r.range(-0.22, 0.22), ba, r.range(-0.22, 0.22)));
        const bBase = new THREE.Vector3(bx, by - 0.1, bz);
        m.compose(bBase, q, s.set(brad * 0.42, bh, brad * 0.42));
        stalks.setMatrixAt(idxAll, m);
        const bTop = new THREE.Vector3(0, bh * 0.96, 0).applyQuaternion(q).add(bBase);
        m.compose(bTop, q, s.set(brad, brad, brad));
        caps.setMatrixAt(idxAll, m);
        spots.setMatrixAt(idxAll, m);
        idxAll++;
      }
    }
    for (const im of [stalks, caps, gillRibs, gillVeils, spots]) {
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      this.group.add(im);
    }
    const fy = ground(BIOME_SITES.fungal.x, BIOME_SITES.fungal.z);
    this.scanTargets.push({ id: 'fungal', pos: new THREE.Vector3(BIOME_SITES.fungal.x, fy + 6.5, BIOME_SITES.fungal.z), range: 95 });

    // Floating bioluminescent spore motes rising through the Fungal Grove
    const sporeGeo = new THREE.OctahedronGeometry(0.14, 0);
    this.sporeMesh = new THREE.InstancedMesh(sporeGeo, new THREE.MeshBasicMaterial({ color: 0x9efcf0, transparent: true, opacity: 0.78 }), 36);
    this.sporeMesh.layers.set(1);
    this.sporeMesh.frustumCulled = false;
    for (let i = 0; i < 36; i++) {
      this._spores.push({
        x: BIOME_SITES.fungal.x + r.range(-26, 26),
        z: BIOME_SITES.fungal.z + r.range(-26, 26),
        baseY: fy,
        phase: r.range(0, 6.28),
        speed: r.range(0.35, 0.85),
      });
    }
    this.group.add(this.sporeMesh);

    // --- 2. CRASHED FREIGHTER `KSS ALBATROSS` (Sculpted prow, Command Bridge, torn girder breach, smoke/sparks & debris!)
    const fx = BIOME_SITES.freighter.x, fz = BIOME_SITES.freighter.z;
    const fGround = ground(fx, fz);
    const wreck = new THREE.Group();
    wreck.position.set(fx, fGround, fz);
    wreck.rotation.y = -0.55;

    const wb = new Builder();
    // Jagged scorched impact furrow & crater rocks
    const trench = new THREE.CylinderGeometry(16, 20, 1.2, 14);
    trench.scale(1.55, 1, 0.68);
    trench.translate(0, 0.15, 0);
    wb.add(trench, darkMat, { angle: 55 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.25;
      const rx = Math.cos(a) * (16 + (i % 2) * 4.5);
      const rz = Math.sin(a) * (9 + (i % 3) * 2.5);
      const rock = new THREE.DodecahedronGeometry(1.4 + (i % 3) * 0.6, 0);
      rock.scale(1.4, 0.65, 1.1);
      rock.translate(rx, 0.45, rz);
      wb.add(rock, darkMat, { angle: 50 });
    }

    // Aft Broken Fuselage Section (tilted skyward at 22 deg, armored ribs & terraced Command Bridge!)
    wb.box(17, 5.2, 8.0, hullMat, -7.5, 4.6, 0, { rotZ: 0.34 });
    wb.box(15.5, 1.3, 6.2, darkMat, -7.8, 7.6, 0, { rotZ: 0.34 });
    // Terraced Command Bridge tower rising above aft deck
    wb.box(6.2, 3.4, 4.8, hullMat, -8.5, 9.6, 0, { rotZ: 0.34 });
    wb.box(6.6, 0.7, 5.1, rustMat, -8.9, 11.4, 0, { rotZ: 0.34 });
    for (let k = -2; k <= 1; k++) {
      wb.box(0.85, 5.9, 8.7, darkMat, -7.5 + k * 3.8, 4.6 + k * 1.3, 0, { rotZ: 0.34 });
    }
    // Swept dorsal stabilizer fin
    const fin = new THREE.BoxGeometry(7.2, 6.2, 0.75);
    fin.rotateZ(0.58);
    fin.translate(-15.0, 9.6, 0);
    wb.add(fin, rustMat, { angle: 55 });

    // Segmented Twin Armored Engine Nacelles with intake cowlings
    for (const sz of [-5.2, 5.2]) {
      wb.cyl(2.1, 2.45, 9.8, 10, darkMat, -13.5, 6.5, sz, { rotZ: Math.PI / 2 + 0.34 });
      wb.cyl(2.55, 2.55, 1.8, 10, rustMat, -10.5, 5.5, sz, { rotZ: Math.PI / 2 + 0.34 });
      wb.box(5.2, 1.4, 2.8, hullMat, -12.5, 6.2, sz * 0.6, { rotZ: 0.34 });
    }

    // Ragged Mid-Hull Breach Gap: bent dark structural I-beam girders connecting the snapped bow!
    for (const [gx, gy, gz, rz] of [[1.5, 2.2, -2.6, 0.14], [1.8, 3.1, 0.4, -0.18], [2.2, 1.7, 2.8, 0.26], [3.0, 2.6, -1.2, -0.32]]) {
      wb.box(7.4, 0.45, 0.45, darkMat, gx, gy, gz, { rotZ: rz, rotY: 0.15 });
    }

    // Snapped Forward Prow Half (angled beveled starship nose buried into the plains!)
    wb.box(10.5, 4.4, 6.8, hullMat, 9.8, 2.1, 0.8, { rotZ: -0.22, rotY: 0.18 });
    const prow = new THREE.ConeGeometry(4.4, 8.6, 4);
    prow.rotateZ(-Math.PI / 2 - 0.22);
    prow.rotateY(0.18);
    prow.scale(1, 0.62, 1.05);
    prow.translate(17.8, 1.1, -0.5);
    wb.add(prow, rustMat, { angle: 50 });

    // Scattered scorched hull plates & cargo debris along impact zone
    for (const [dx, dy, dz, ry, rz] of [[6.5, 0.4, -7.8, 0.6, 0.25], [-4.5, 0.5, 8.2, -0.4, -0.3], [14.5, 0.6, 6.4, 1.1, 0.18], [-16, 0.5, -9.5, 0.9, -0.2]]) {
      wb.box(3.4, 0.35, 2.2, rustMat, dx, dy, dz, { rotY: ry, rotZ: rz });
    }
    wb.finish(wreck);

    // Cracked glowing Command Bridge viewport strip + breached plasma core + engine rings (layer 1)
    const bridgeWin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 3.8), new THREE.MeshBasicMaterial({ color: 0xffc966, fog: false }));
    bridgeWin.position.set(-5.3, 9.2, 0);
    bridgeWin.rotation.z = 0.34;
    bridgeWin.layers.set(1);
    const breachGlow = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 0), new THREE.MeshBasicMaterial({ color: 0x7ef6ff, transparent: true, opacity: 0.85, fog: false }));
    breachGlow.position.set(1.8, 2.1, 0.2);
    breachGlow.layers.set(1);
    wreck.add(bridgeWin, breachGlow);
    this.wreckBreach = breachGlow;

    const coreMat = new THREE.MeshBasicMaterial({ color: 0x7ef6ff, fog: false });
    for (const sz of [-5.2, 5.2]) {
      const em = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.24, 6, 18), coreMat);
      em.position.set(-18.0, 8.0, sz);
      em.rotation.y = Math.PI / 2;
      em.layers.set(1);
      wreck.add(em);
    }
    this.wreckStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.48, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4d66, fog: false }));
    this.wreckStrobe.position.set(-14.2, 13.4, 0);
    this.wreckStrobe.layers.set(1);
    wreck.add(this.wreckStrobe);

    // Rising dark-violet crash smoke + orange spark plume drifting skyward from the ruptured nacelle!
    const smokeGeo = new THREE.DodecahedronGeometry(1.1, 0);
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, new THREE.MeshBasicMaterial({ color: 0x3b2d4d, transparent: true, opacity: 0.42, depthWrite: false }), 16);
    this.smokeMesh.layers.set(1);
    this.smokeMesh.frustumCulled = false;
    for (let i = 0; i < 16; i++) {
      this._smoke.push({ phase: i / 16, driftX: r.range(-1.8, 1.8), driftZ: r.range(-1.8, 1.8), rot: r.range(0, 6.28) });
    }
    wreck.add(this.smokeMesh);

    // Salvage Cargo Pod tucked in the breach
    this.wreckPodMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, fog: false });
    this.wreckPodRing = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.1, 6, 20), this.wreckPodMat);
    this.wreckPodRing.rotation.x = Math.PI / 2;
    this.wreckPodRing.position.set(4.5, 0.9, 5.4);
    this.wreckPodRing.layers.set(1);
    wreck.add(this.wreckPodRing);
    this.group.add(wreck);

    this.wreckSalvagePos = new THREE.Vector3(4.5, 1.4, 5.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.55).add(new THREE.Vector3(fx, fGround, fz));
    this.obstacles.push({ x: fx, z: fz, r: 10.5, y0: fGround - 1, y1: fGround + 13 });
    this.scanTargets.push({ id: 'freighter', pos: new THREE.Vector3(fx, fGround + 5.5, fz), range: 115 });

    // --- 3. MONUMENTAL FIRST CHOIR ANCIENT RESONANT STONE ARCHES (Stepped keystones, dais plazas & glowing rune conduits!)
    for (const a of BIOME_SITES.arches) {
      const ay = ground(a.x, a.z);
      const ag = new THREE.Group();
      ag.position.set(a.x, ay, a.z);
      ag.rotation.y = a.yaw;
      ag.scale.setScalar(a.scale);

      const ab = new Builder();
      // Circular carved stone dais plaza
      ab.cyl(7.6, 8.4, 0.45, 12, darkMat, 0, 0.2, 0);
      ab.cyl(6.2, 6.6, 0.25, 12, archMat, 0, 0.48, 0);
      // Tapered hexagonal pillars with angled stone buttress feet
      for (const sx of [-5.2, 5.2]) {
        ab.cyl(0.95, 1.5, 14.5, 6, archMat, sx, 7.25, 0, { rotZ: sx > 0 ? 0.1 : -0.1 });
        ab.cyl(1.55, 1.95, 2.4, 6, darkMat, sx, 1.2, 0);
        ab.box(1.9, 3.8, 2.4, darkMat, sx * 1.24, 1.8, 0, { rotZ: sx > 0 ? 0.34 : -0.34 });
      }
      // Stepped beveled trapezoidal keystone arch crown (replaces raw flat pink plank!)
      ab.box(13.2, 1.6, 2.4, archMat, 0, 14.2, 0);
      ab.box(10.4, 1.4, 2.7, darkMat, 0, 15.5, 0);
      const keystone = new THREE.CylinderGeometry(1.4, 2.6, 2.2, 4);
      keystone.rotateY(Math.PI / 4);
      keystone.scale(1.4, 1, 0.85);
      keystone.translate(0, 16.9, 0);
      ab.add(keystone, archMat, { angle: 50 });
      // Flanking hexagonal basalt columns
      for (const [bx, bz, bh] of [[-8.6, 1.8, 6.2], [-9.8, -1.6, 4.4], [8.5, -1.5, 7.1], [9.9, 1.9, 4.8]]) {
        ab.cyl(0.75, 0.92, bh, 6, darkMat, bx, bh * 0.5, bz);
      }
      ab.finish(ag);

      // Vertical recessed glowing cyan First Choir rune conduits running up the inner pillars!
      for (const sx of [-4.25, 4.25]) {
        const conduit = new THREE.Mesh(new THREE.BoxGeometry(0.18, 11.2, 0.22), ringGlowMat);
        conduit.position.set(sx, 7.4, 0);
        conduit.rotation.z = sx > 0 ? 0.1 : -0.1;
        conduit.layers.set(1);
        ag.add(conduit);
      }
      // Floating spinning First Choir harmonic rings suspended inside the arch!
      const outerR = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.14, 6, 28), ringGlowMat);
      outerR.position.set(0, 8.6, 0);
      outerR.layers.set(1);
      const innerR = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.1, 6, 24), goldRingMat);
      innerR.position.set(0, 8.6, 0);
      innerR.layers.set(1);
      ag.add(outerR, innerR);
      this._archRings.push({ outer: outerR, inner: innerR, phase: a.yaw * 3 });
      this.group.add(ag);

      this.obstacles.push({ x: a.x - Math.cos(a.yaw) * 5.2 * a.scale, z: a.z + Math.sin(a.yaw) * 5.2 * a.scale, r: 1.7 * a.scale, y0: ay - 1, y1: ay + 16 });
      this.obstacles.push({ x: a.x + Math.cos(a.yaw) * 5.2 * a.scale, z: a.z - Math.sin(a.yaw) * 5.2 * a.scale, r: 1.7 * a.scale, y0: ay - 1, y1: ay + 16 });
      this.scanTargets.push({ id: 'arch', pos: new THREE.Vector3(a.x, ay + 8.6 * a.scale, a.z), range: 110 });
    }

    // --- 4. SCATTERED ALIEN BULB-TREES ACROSS SERATH VALLEYS (34 instanced trees -> 2 draw calls!)
    const treeN = 34;
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.34, 1, 7);
    trunkGeo.translate(0, 0.5, 0);
    const bulbGeo = new THREE.IcosahedronGeometry(1, 1);
    bulbGeo.scale(1.15, 0.72, 1.15);
    const treeTrunks = new THREE.InstancedMesh(trunkGeo, darkMat, treeN);
    const treeBulbs = new THREE.InstancedMesh(bulbGeo, mats?.shipTeal || new THREE.MeshBasicMaterial({ color: 0x52b8a8 }), treeN);
    let placed = 0;
    for (let attempt = 0; attempt < 220 && placed < treeN; attempt++) {
      const tx = r.range(-230, 210);
      const tz = r.range(-240, 35);
      if (Math.hypot(tx, tz) < 58) continue;
      if (Math.hypot(tx - BIOME_SITES.fungal.x, tz - BIOME_SITES.fungal.z) < 34) continue;
      if (Math.hypot(tx - fx, tz - fz) < 28) continue;
      if (isClear && !isClear(tx, tz)) continue;
      const ty = ground(tx, tz);
      const th = r.range(3.2, 6.8);
      const rad = th * r.range(0.32, 0.44);
      q.setFromEuler(e.set(r.range(-0.12, 0.12), r.range(0, 6.28), r.range(-0.12, 0.12)));
      m.compose(new THREE.Vector3(tx, ty - 0.15, tz), q, s.set(rad * 0.4, th, rad * 0.4));
      treeTrunks.setMatrixAt(placed, m);
      const crown = new THREE.Vector3(0, th, 0).applyQuaternion(q).add(new THREE.Vector3(tx, ty - 0.15, tz));
      m.compose(crown, q, s.set(rad, rad, rad));
      treeBulbs.setMatrixAt(placed, m);
      placed++;
    }
    treeTrunks.count = placed;
    treeBulbs.count = placed;
    treeTrunks.instanceMatrix.needsUpdate = true;
    treeBulbs.instanceMatrix.needsUpdate = true;
    treeTrunks.frustumCulled = false;
    treeBulbs.frustumCulled = false;
    this.group.add(treeTrunks, treeBulbs);

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._v = new THREE.Vector3();
    scene?.add(this.group);
  }

  claimWreckSalvage() {
    if (this._wreckLooted) return false;
    this._wreckLooted = true;
    this.wreckPodMat.color.setHex(0x7ef6ff);
    return true;
  }

  reset() {
    this._wreckLooted = false;
    this.wreckPodMat.color.setHex(0xffd24a);
  }

  update(dt, t, visible = true) {
    this.group.visible = visible;
    if (!visible) return;

    // Spin First Choir Arch harmonic rings
    for (const ar of this._archRings) {
      ar.outer.rotation.y = t * 0.45 + ar.phase;
      ar.outer.rotation.x = Math.sin(t * 0.35 + ar.phase) * 0.22;
      ar.inner.rotation.y = -t * 0.85 - ar.phase;
      ar.inner.rotation.z = t * 0.52;
    }

    // Pulse crashed freighter distress strobe, breached plasma core & rising smoke plume
    if (this.wreckStrobe) {
      const blink = ((t * 1.4) % 1) < 0.22;
      this.wreckStrobe.scale.setScalar(blink ? 1.35 : 0.45);
    }
    if (this.wreckBreach) {
      this.wreckBreach.scale.setScalar(0.85 + 0.25 * Math.sin(t * 7.5));
      this.wreckBreach.rotation.y = t * 1.8;
    }
    if (this.wreckPodRing) {
      this.wreckPodRing.rotation.z = t * 1.6;
      this.wreckPodRing.scale.setScalar(1 + Math.sin(t * 3.2) * 0.12);
    }
    if (this.smokeMesh) {
      for (let i = 0; i < this._smoke.length; i++) {
        const sm = this._smoke[i];
        const u = (t * 0.18 + sm.phase) % 1;
        const sc = (0.7 + u * 2.8) * Math.sin(u * Math.PI);
        this._v.set(-14.5 + sm.driftX * u * 3.2 + u * 4.5, 7.2 + u * 16.5, sm.driftZ * u * 3.2);
        this._m.compose(this._v, this._q, this._s.setScalar(Math.max(0.01, sc)));
        this.smokeMesh.setMatrixAt(i, this._m);
      }
      this.smokeMesh.instanceMatrix.needsUpdate = true;
    }

    // Drift glowing spores up through the Bioluminescent Fungal Grove
    for (let i = 0; i < this._spores.length; i++) {
      const sp = this._spores[i];
      const u = ((t * sp.speed * 0.22 + sp.phase) % 1);
      const y = sp.baseY + 0.8 + u * 11.5;
      const x = sp.x + Math.sin(t * 0.8 + sp.phase) * 1.2;
      const z = sp.z + Math.cos(t * 0.7 + sp.phase * 1.3) * 1.2;
      const sc = Math.sin(u * Math.PI) * 1.2;
      this._m.compose(this._v.set(x, y, z), this._q, this._s.setScalar(sc));
      this.sporeMesh.setMatrixAt(i, this._m);
    }
    this.sporeMesh.instanceMatrix.needsUpdate = true;
  }
}
