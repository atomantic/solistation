// Serath dynamic frontier wonders:
// 1) Prism Thermal Geysers — 5 crystalline updraft vents that launch the player's
//    Exo-Suit skyward, refilling jetpack fuel & dash charges for mesa traversal
//    and Borderlands-style aerial Kinetic Ground Slams.
// 2) Obsidian Monolith — a towering floating Atlas-inspired relic ringed by
//    orbiting basalt rune pillars that unleashes a planetary resonance pulse.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { clamp } from './util.js';

export const GEYSER_SITES = [
  { id: 'geyser-apron', name: 'Apron Rim Vent', x: -28, z: -76 },
  { id: 'geyser-camp', name: 'Camp 04 Thermal Vent', x: 54, z: -172 },
  { id: 'geyser-west', name: 'Western Mesa Vent', x: -132, z: -138 },
  { id: 'geyser-vault', name: 'Eastern Vault Updraft', x: 148, z: -142 },
  { id: 'geyser-north', name: 'Northern Rim Geyser', x: 44, z: -268 },
];

export const MONOLITH_SITE = { id: 'monolith', name: 'Obsidian Monolith', x: 112, z: -238, r: 4.5 };

// Exclusions keep mesas and sage clear without shifting saved crystal indices (scatter: 0).
export const FRONTIER_EXCLUSIONS = [
  ...GEYSER_SITES.map((g) => ({ name: g.id, x: g.x, z: g.z, r: 3.2, mesa: 18, scatter: 0, sage: 10 })),
  { name: MONOLITH_SITE.id, x: MONOLITH_SITE.x, z: MONOLITH_SITE.z, r: MONOLITH_SITE.r, mesa: 24, scatter: 0, sage: 16 },
];

const PLUME_PER_GEYSER = 14;
const COL_GEYSER_CYAN = new THREE.Color(0x8ef4ff);
const COL_GEYSER_LILAC = new THREE.Color(0xdca6ff);
const COL_MONO_IDLE = new THREE.Color(0xd888ff);
const COL_MONO_AWAKE = new THREE.Color(0x8ef4ff);
const COL_MONO_GOLD = new THREE.Color(0xffd97a);

export class FrontierWonders {
  constructor(scene, { mats, ground }) {
    this.group = new THREE.Group();
    this.obstacles = [];
    this.geysers = [];
    this.awakened = false;
    this._waveAge = -1;
    this._launchCooldown = 0;

    const b = new Builder();

    // --- 5 Prism Thermal Geysers
    const ringGeo = new THREE.TorusGeometry(1.75, 0.08, 6, 24);
    ringGeo.rotateX(Math.PI / 2);
    const coreGeo = new THREE.CircleGeometry(1.45, 20);
    coreGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < GEYSER_SITES.length; i++) {
      const s = GEYSER_SITES[i];
      const y = ground(s.x, s.z);
      // Crystalline crater rim built from angled rock wedges
      b.cyl(2.15, 2.75, 0.55, 10, mats.rock, s.x, y + 0.16, s.z);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + i * 0.4;
        const rx = s.x + Math.cos(a) * 2.1;
        const rz = s.z + Math.sin(a) * 2.1;
        b.cyl(0.08, 0.34, 1.35 + (k % 2) * 0.45, 5, k % 2 === 0 ? mats.crystalCyan : mats.crystal, rx, y + 0.65, rz, {
          rotZ: Math.cos(a) * 0.25,
          rotX: Math.sin(a) * 0.25,
        });
      }
      const coreMat = new THREE.MeshBasicMaterial({ color: 0x8ef4ff, transparent: true, opacity: 0.72, depthWrite: false, fog: false });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.set(s.x, y + 0.46, s.z);
      core.layers.set(1);

      const ringMat = new THREE.MeshBasicMaterial({ color: 0x8ef4ff, transparent: true, opacity: 0.55, depthWrite: false, fog: false });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(s.x, y + 0.8, s.z);
      ring.layers.set(1);

      this.group.add(core, ring);
      this.geysers.push({ ...s, y, core, coreMat, ring, ringMat, phase: i * 1.3 });
    }

    // Instanced rising thermal crystal-steam particles shared across all geysers
    const totalPlumes = GEYSER_SITES.length * PLUME_PER_GEYSER;
    this.plumeMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, depthWrite: false, fog: false }),
      totalPlumes,
    );
    this.plumeMesh.layers.set(1);
    this.plumeMesh.frustumCulled = false;
    for (let i = 0; i < totalPlumes; i++) {
      this.plumeMesh.setColorAt(i, i % 3 === 0 ? COL_GEYSER_LILAC : COL_GEYSER_CYAN);
    }
    if (this.plumeMesh.instanceColor) this.plumeMesh.instanceColor.needsUpdate = true;
    this.group.add(this.plumeMesh);

    // --- Obsidian Atlas Monolith
    const mx = MONOLITH_SITE.x, mz = MONOLITH_SITE.z, my = ground(mx, mz);
    this.monolithPos = new THREE.Vector3(mx, my + 4.4, mz);
    // Stepped obsidian dais
    b.cyl(4.4, 5.1, 0.45, 8, mats.dark, mx, my + 0.15, mz);
    b.cyl(3.2, 3.6, 0.35, 8, mats.shipHullDark, mx, my + 0.55, mz);
    this.obstacles.push({ x: mx, z: mz, r: 2.3, y0: my - 1, y1: my + 14 });

    // Levitating faceted obsidian octahedron + glowing core band
    this.monolithRoot = new THREE.Group();
    this.monolithRoot.position.set(mx, my + 5.0, mz);

    const obGeo = new THREE.OctahedronGeometry(2.1, 0);
    obGeo.scale(0.75, 2.05, 0.75);
    const obMesh = new THREE.Mesh(obGeo, mats.shipHullDark);
    obMesh.layers.set(0);
    const obInk = new THREE.LineSegments(new THREE.EdgesGeometry(obGeo), new THREE.LineBasicMaterial({ color: 0x241c2e }));
    obInk.layers.set(1);
    obMesh.add(obInk);

    this.monolithCoreMat = new THREE.MeshBasicMaterial({ color: COL_MONO_IDLE, fog: false });
    const coreBand = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), this.monolithCoreMat);
    coreBand.scale.set(0.95, 1.35, 0.95);
    coreBand.layers.set(1);

    this.monolithHaloMat = new THREE.MeshBasicMaterial({ color: COL_MONO_IDLE, transparent: true, opacity: 0.72, depthWrite: false, fog: false });
    this.monolithHalo = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.11, 8, 40), this.monolithHaloMat);
    this.monolithHalo.layers.set(1);

    this.monolithInnerHalo = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.08, 8, 32), this.monolithHaloMat);
    this.monolithInnerHalo.rotation.x = Math.PI / 2.4;
    this.monolithInnerHalo.layers.set(1);

    this.monolithRoot.add(obMesh, coreBand, this.monolithHalo, this.monolithInnerHalo);

    // 3 Orbiting rune pillars around the monolith
    this.runeOrbit = new THREE.Group();
    this.runeOrbit.position.set(mx, my + 3.2, mz);
    const runeGeo = new THREE.BoxGeometry(0.42, 2.2, 0.42);
    const runeTrimGeo = new THREE.BoxGeometry(0.46, 0.16, 0.46);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const p = new THREE.Mesh(runeGeo, mats.rock);
      p.position.set(Math.cos(a) * 4.4, (i - 1) * 0.45, Math.sin(a) * 4.4);
      p.rotation.y = -a;
      p.layers.set(0);
      const trim = new THREE.Mesh(runeTrimGeo, this.monolithCoreMat);
      trim.layers.set(1);
      p.add(trim);
      this.runeOrbit.add(p);
    }

    // Expanding ground wave ring on Monolith awakening
    const waveGeo = new THREE.RingGeometry(0.84, 1.0, 48);
    waveGeo.rotateX(-Math.PI / 2);
    this.waveMat = new THREE.MeshBasicMaterial({
      color: COL_MONO_AWAKE, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false,
    });
    this.waveRing = new THREE.Mesh(waveGeo, this.waveMat);
    this.waveRing.position.set(mx, my + 0.82, mz);
    this.waveRing.layers.set(1);
    this.waveRing.visible = false;

    // Distant horizon spire beam so explorers can spot the Obsidian Monolith across the plains
    this.monolithBeamMat = new THREE.MeshBasicMaterial({
      color: COL_MONO_IDLE, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.monolithBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.72, 46, 8, 1, true), this.monolithBeamMat);
    this.monolithBeam.position.set(mx, my + 24, mz);
    this.monolithBeam.layers.set(1);

    this.group.add(this.monolithRoot, this.runeOrbit, this.waveRing, this.monolithBeam);
    b.finish(this.group);
    scene?.add(this.group);

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._v = new THREE.Vector3();
  }

  awaken() {
    const first = !this.awakened;
    this.awakened = true;
    this._waveAge = 0;
    this.waveRing.visible = true;
    this.waveRing.scale.setScalar(1);
    this.monolithCoreMat.color.copy(COL_MONO_AWAKE);
    this.monolithHaloMat.color.copy(COL_MONO_GOLD);
    this.monolithBeamMat.color.copy(COL_MONO_AWAKE);
    this.monolithBeamMat.opacity = 0.24;
    return first;
  }

  reset() {
    this.awakened = false;
    this._waveAge = -1;
    this._launchCooldown = 0;
    this.waveRing.visible = false;
    this.monolithCoreMat.color.copy(COL_MONO_IDLE);
    this.monolithHaloMat.color.copy(COL_MONO_IDLE);
    this.monolithBeamMat.color.copy(COL_MONO_IDLE);
    this.monolithBeamMat.opacity = 0.14;
  }

  update(dt, t, { visible = true, controls = null, onLaunch = null } = {}) {
    this.group.visible = visible;
    if (!visible) return;
    if (this._launchCooldown > 0) this._launchCooldown = Math.max(0, this._launchCooldown - dt);

    // Animate geyser cores, rising energy rings & steam plumes
    let idx = 0;
    for (const g of this.geysers) {
      const cycle = (t * 0.9 + g.phase) % 1;
      g.ring.position.y = g.y + 0.55 + cycle * 9.5;
      g.ring.scale.setScalar(0.85 + cycle * 0.65);
      g.ringMat.opacity = (1 - cycle) * 0.65;
      g.coreMat.opacity = 0.58 + 0.22 * Math.sin(t * 4.2 + g.phase);

      for (let k = 0; k < PLUME_PER_GEYSER; k++) {
        const u = (t * 0.68 + g.phase + k / PLUME_PER_GEYSER) % 1;
        const swirl = t * 1.9 + k * 2.1 + g.phase;
        const rad = 0.35 + u * 1.15;
        this._v.set(
          g.x + Math.cos(swirl) * rad,
          g.y + 0.55 + u * 13.5,
          g.z + Math.sin(swirl) * rad,
        );
        const sc = (0.45 + Math.sin(u * Math.PI) * 1.05) * (1 - u * 0.35);
        this._m.compose(this._v, this._q, this._s.set(sc, sc * 1.8, sc));
        this.plumeMesh.setMatrixAt(idx++, this._m);
      }

      // Check player Exo-Suit thermal updraft launch!
      if (controls && controls.mode === 'walk' && controls.exoAllowed && this._launchCooldown <= 0) {
        const dx = controls.pos.x - g.x;
        const dz = controls.pos.z - g.z;
        const dy = controls.pos.y - g.y;
        if (dx * dx + dz * dz <= 2.65 * 2.65 && dy >= -0.6 && dy <= 5.5) {
          this._launchCooldown = 0.85;
          controls.vy = 19.5 * (controls.jetPower || 1);
          controls.grounded = false;
          controls.sliding = false;
          controls.slamming = false;
          controls.jetFlight = true;
          controls.jetArm = 0;
          controls.jetFuel = 1;
          controls.dashCharges = controls.dashMax;
          controls.fovKick = Math.max(controls.fovKick || 0, 9.5);
          onLaunch?.(g);
        }
      }
    }
    this.plumeMesh.instanceMatrix.needsUpdate = true;

    // Animate Obsidian Monolith & orbiting rune pillars
    const spin = this.awakened ? 1.5 : 0.45;
    this.monolithRoot.position.y = this.monolithPos.y + 0.6 + Math.sin(t * 1.4) * 0.42;
    this.monolithRoot.rotation.y = t * spin * 0.45;
    this.monolithHalo.rotation.x = Math.PI / 2 + Math.sin(t * 0.8) * 0.35;
    this.monolithHalo.rotation.y = t * spin;
    this.monolithInnerHalo.rotation.z = -t * spin * 1.3;
    this.runeOrbit.rotation.y = -t * (this.awakened ? 0.72 : 0.24);

    if (this._waveAge >= 0) {
      this._waveAge += dt;
      const u = clamp(this._waveAge / 1.4, 0, 1);
      const ease = 1 - Math.pow(1 - u, 2.5);
      this.waveRing.scale.setScalar(1 + ease * 42);
      this.waveMat.opacity = (1 - u) * 0.75;
      if (u >= 1) {
        this._waveAge = -1;
        this.waveRing.visible = false;
      }
    }
  }
}
