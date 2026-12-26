// The Bellwether keeps watch in the gap beyond Vespera and Halcyon. The three
// spinning relays feed its shield and take turns firing on approach. Their
// world-space targets come from the same transform that animates the rig.
import * as THREE from 'three';
import { Builder } from './builder.js';

const RELAYS = 3;
const ORBIT = 56;
const RAIL_LOCK = 0.5;
const RAIL_FLASH = 0.23;
const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const axial = { rotX: Math.PI / 2 };
const lit = { ink: false };
const glow = (color, extra) => new THREE.MeshBasicMaterial({ color, fog: false, ...extra });

// A signal bell turned into a gun. Its mouth (+Z) tracks the pilot. The
// scalloped cowling, foil and rearward spines merge to one draw per material.
function buildHull(mesh, mats, lamp) {
  const shell = mats?.shipHullDark || glow(0x514763);
  const black = mats?.screenBody || glow(0x261f39);
  const red = mats?.rust || glow(0x973439);
  const gold = glow(0xffbe61);
  const b = new Builder();
  b.cyl(20, 12, 46, 12, shell, 0, 0, -24, axial);
  b.cyl(16, 11, 10, 12, black, 0, 0, -49, axial);
  b.cyl(10, 9, 1.2, 12, lamp, 0, 0, -54, { ...axial, ...lit });
  b.cyl(28, 18, 14, 12, black, 0, 0, -4, axial);
  b.cyl(23, 28, 7, 12, red, 0, 0, 6, axial);
  b.cyl(20, 18, 2, 12, shell, 0, 0, 10, axial);
  b.cyl(16, 18, 4, 12, black, 0, 0, 11, axial);
  b.cyl(11, 12, 2, 12, lamp, 0, 0, 13, { ...axial, ...lit });
  b.cyl(9.5, 10, 2, 12, black, 0, 0, 14, axial);
  b.cyl(2, 7, 8, 8, lamp, 0, 0, 18, { ...axial, ...lit });
  for (let i = 0; i < 6; i++) {
    const matrix = new THREE.Matrix4().makeRotationZ((i + 0.5) * TAU / 6);
    const long = i % 2 === 0;
    b.box(8, 9, 44, black, 0, 17, -22, { matrix, rotX: -0.13 });
    for (let j = 0; j < 5; j++) b.box(7, 0.85, 1.5, gold, 0, 19.6 + j * 0.42, -36 + j * 3.4, { matrix, ...lit });
    b.box(9, 14, 20, shell, 0, 26, -5, { matrix, rotX: -0.4 });
    b.box(6, 4, 13, red, 0, 30, 6, { matrix, rotX: -0.4 });
    b.box(1.7, 2, 14, gold, 0, 30, 8, { matrix, rotX: -0.4, ...lit });
    // A split skirt of swept fins, each with a striped navigation lamp.
    const h = long ? 37 : 22;
    b.box(4, h, 13, black, 0, 34, -14, { matrix, rotX: -0.9 });
    b.box(5, h, 8, red, 0, 36, -10, { matrix, rotX: -0.9 });
    b.box(3.6, h, 1.4, lamp, 0, 38.6, -7, { matrix, rotX: -0.9, ...lit });
    if (long) {
      b.box(3, 7, 25, shell, 0, 46, -29, { matrix, rotX: -0.18 });
      b.box(3.3, 6, 1.8, gold, 0, 47.6, -38, { matrix, rotX: -0.18, ...lit });
    }
  }
  b.finish(mesh);
}

function buildRelay() {
  const group = new THREE.Group();
  const b = new Builder();
  const rim = glow(0xff4164), jewel = glow(0xffe490);
  const plate = new THREE.MeshToonMaterial({ color: 0x312845 });
  b.add(new THREE.TorusGeometry(9, 1, 5, 8), rim, lit);
  b.add(new THREE.OctahedronGeometry(6), jewel, lit);
  for (let i = 0; i < 4; i++) {
    const matrix = new THREE.Matrix4().makeRotationZ(i * TAU / 4);
    b.box(5, 4, 9, plate, 0, 10, 0, { matrix, rotX: -0.25 });
    b.box(3, 4, 2, rim, 0, 11, 4, { matrix, ...lit });
  }
  // Shield tether, hidden with this relay. Make the socket face the core.
  b.box(ORBIT - 32, 0.65, 0.65, rim, -ORBIT / 2 - 5, 0, 0, lit);
  b.finish(group);
  return group;
}

function effect(parent, geometry, color, opacity) {
  const m = new THREE.Mesh(geometry, glow(color, {
    transparent: true, opacity, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, depthWrite: false,
  }));
  m.layers.set(1);
  parent.add(m);
  return m;
}

export class Bellwether {
  constructor(parent, mats) {
    this.id = 'bellwether';
    this.name = 'The Bellwether';
    this.isFlagship = true;
    this.pos = new THREE.Vector3(0, 1480, -780);
    this.vel = new THREE.Vector3();
    this.maxHp = 90;
    this.hitRadius = 21;

    this.mesh = new THREE.Group();
    this.mesh.position.copy(this.pos);
    this.mesh.userData.r = 74;
    parent.add(this.mesh);
    this.lamp = glow(0xff4875);
    buildHull(this.mesh, mats, this.lamp);
    this.shield = effect(this.mesh, new THREE.IcosahedronGeometry(33, 1), 0xf5539a, 0.12);
    this.shield.material.wireframe = true;
    this.crown = effect(this.mesh, new THREE.TorusGeometry(32, 0.45, 5, 48), 0xff4a83, 0.75);
    this.crown.position.z = 10;
    const pod = buildRelay();
    this.relays = Array.from({ length: RELAYS }, (_, i) => {
      const mesh = i ? pod.clone() : pod;
      this.mesh.add(mesh);
      return {
        id: 'relay-' + (i + 1), name: 'Shield relay ' + (i + 1), isRelay: true,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), mesh,
        maxHp: 15, hitRadius: 10,
      };
    });

    // Telegraph the gun with concentric rings contracting toward the muzzle.
    // The sight line stops following the player at the lock tone, so flying
    // across the line and rolling through it are both valid counters.
    this.sights = [0, 1, 2].map(() => effect(this.mesh, new THREE.TorusGeometry(1, 0.025, 4, 40), 0xff8954, 0.75));
    this.rail = effect(parent, new THREE.CylinderGeometry(1, 1, 1, 8), 0xff4a83, 0.6);
    this._look = new THREE.Matrix4();
    this._rotation = new THREE.Quaternion();
    this._axis = new THREE.Vector3();
    this._ray = new THREE.Vector3();
    this.reset();
  }

  get status() {
    if (!this.engaged) return '';
    if (this.locked) return 'ROLL NOW';
    return this.shielded ? 'RELAYS · ' + this.remaining : 'CORE · ' + Math.ceil(this.hp);
  }

  reset() {
    this.hp = this.maxHp;
    this.alive = this.mesh.visible = true;
    this.shielded = this.shield.visible = true;
    this.mesh.quaternion.identity();
    this.remaining = RELAYS;
    this.rotation = this.hitFlash = this.respawnTimer = this.gunner = 0;
    for (const r of this.relays) {
      r.alive = r.mesh.visible = true;
      r.hp = r.maxHp;
      r.hitFlash = 0;
      r.mesh.scale.setScalar(1);
    }
    this.disengage();
    this._pose(0);
  }

  disengage() {
    this.engaged = false;
    this.jam();
    this.reload = 4.6;
    this.fireCool = 1.4;
  }

  jam() {
    this.locked = this.rail.visible = false;
    for (const s of this.sights) s.visible = false;
    this.flash = 0;
    this.reload = Math.max(3, this.reload || 0);
    this.fireCool = 3;
  }

  // All weapon types target the relays first. The core becomes a collision
  // target only after the last relay falls. Distant stray shots cannot aggro.
  canHit(target) {
    return this.engaged && target.alive && (target !== this || !this.shielded);
  }

  breakRelay(r, combat) {
    this.remaining--;
    if (!this.remaining) {
      this.shielded = this.shield.visible = false;
      this.reload = 2.8;
      this.locked = this.rail.visible = false;
      for (const s of this.sights) s.visible = false;
      combat.cue('SHIELD COLLAPSE', 'FIRE ON THE GOLDEN CORE', 'amber');
    } else {
      combat.cue('RELAY SEVERED', this.remaining === 1 ? 'FINAL RELAY' : '2 RELAYS LEFT', 'cyan');
    }
    combat._spawnRing(r.pos);
  }

  _pose(dt) {
    this.rotation += dt * 0.23;
    this.shield.rotation.y = this.rotation * 1.5;
    const hit = this.hitFlash > 0;
    if (hit) this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.lamp.color.setHex(hit ? 0xffffff : this.shielded ? 0xff4875 : 0xffcb45);
    this.crown.material.color.copy(this.lamp.color);
    this.crown.scale.setScalar(this.shielded ? 1 : 0.65 + 0.03 * Math.sin(this.rotation * 35));
    for (let i = 0; i < this.relays.length; i++) {
      const r = this.relays[i];
      if (!r.alive) continue;
      const a = this.rotation + i * TAU / RELAYS;
      r.mesh.rotation.z = a;
      r.mesh.position.set(ORBIT * Math.cos(a), ORBIT * Math.sin(a), 12);
      if (r.hitFlash > 0) {
        r.hitFlash = Math.max(0, r.hitFlash - dt);
        r.mesh.scale.setScalar(1 + r.hitFlash);
      }
      r.vel.copy(r.pos);
      r.pos.copy(r.mesh.position).applyQuaternion(this.mesh.quaternion).add(this.pos);
      if (dt > 0) r.vel.subVectors(r.pos, r.vel).divideScalar(dt);
      else r.vel.set(0, 0, 0);
    }
  }

  _aimLine(shipPos) {
    this._ray.subVectors(shipPos, this.pos).normalize();
    this.rail.position.copy(this.pos).addScaledVector(this._ray, 270);
    this.rail.quaternion.setFromUnitVectors(UP, this._ray);
    this.rail.material.color.setHex(0xff466f);
    this.rail.material.opacity = 0.6;
    this.rail.scale.set(0.55, 540, 0.55);
  }

  update(dt, shuttle, combat) {
    const shipPos = shuttle?.group.position;
    const d = shipPos ? this.pos.distanceTo(shipPos) : Infinity;
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0 && d > 600) this.reset();
      return;
    }

    if (d < 650) {
      this._look.lookAt(shipPos, this.pos, UP);
      this._rotation.setFromRotationMatrix(this._look);
      if (!this.locked) this.mesh.quaternion.rotateTowards(this._rotation, dt * 2);
    }
    this._pose(dt);
    if (d > (this.engaged ? 430 : 380)) {
      if (this.engaged) this.disengage();
      return;
    }
    if (!this.engaged) {
      this.engaged = true;
      combat.cue('THE BELLWETHER', this.shielded ? 'BREAK THE SPINNING RELAYS' : 'HIT THE CORE', 'crimson');
    }

    if (this.shielded && (this.fireCool -= dt) <= 0) {
      this.fireCool = 1.8;
      do this.gunner = (this.gunner + 1) % RELAYS;
      while (!this.relays[this.gunner].alive);
      combat._fireBolt(this.relays[this.gunner], shipPos, shuttle.vel);
    }

    this.flash = Math.max(0, this.flash - dt);
    this.reload -= dt;
    const charging = this.reload <= 1.5;
    if (!charging && !this.flash) this.rail.visible = false;
    for (let i = 0; i < this.sights.length; i++) {
      const s = this.sights[i];
      s.visible = charging;
      if (charging) {
        const f = Math.max(0, this.reload) / 1.5;
        s.position.z = 24 + (i + 1) * 13 * f;
        s.scale.setScalar(4 + (15 + i * 5) * f);
      }
    }
    if (charging && !this.locked) {
      this._aimLine(shipPos);
      this.rail.visible = true;
      if (this.reload <= RAIL_LOCK) {
        this.locked = true;
        combat.onEvent?.('railCharge', { pos: this.pos });
      }
    }
    if (this.reload <= 0) {
      this.reload = this.shielded ? 4.6 : this.hp <= this.maxHp / 2 ? 2.6 : 3.4;
      this.locked = false;
      this.flash = RAIL_FLASH;
      this.rail.material.color.setHex(0xfff298);
      this.rail.material.opacity = 0.95;
      this.rail.scale.set(3.6, 540, 3.6);
      combat.onEvent?.('raiderFire', { raider: this, pos: this.pos });
      const side = this._axis.subVectors(shipPos, this.pos);
      // The roll itself kicks the shuttle sideways by as much as 24 m
      // between lock and impact. Credit a timing counter in that path.
      const evadeRadius = shuttle.rollTimer > 0 ? 42 : 18;
      if (side.dot(this._ray) > 0 && side.cross(this._ray).length() < evadeRadius) {
        combat.incoming(shuttle, this, 46);
      } else {
        combat.cue('RAIL EVADED', 'CLEAR OF THE BEAM', 'cyan');
      }
    }
  }
}
