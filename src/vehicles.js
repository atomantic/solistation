import * as THREE from 'three';
import { clamp, damp, lerp } from './util.js';

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const key = (keys, ...codes) => codes.some((c) => keys.has(c));
const UP = new THREE.Vector3(0, 1, 0);

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// Shared third-person chase camera with a little mouse orbit that eases back.
export class ChaseCam {
  constructor() { this.pos = new THREE.Vector3(); this.first = true; this.orbit = 0; this.lift = 0; }
  reset() { this.first = true; this.orbit = 0; this.lift = 0; }
  update(camera, target, forward, dist, height, dt, lookDX, lookDY) {
    this.orbit = damp(this.orbit - lookDX * 0.004, 0, 1.2, dt);
    this.lift = clamp(damp(this.lift - lookDY * 0.003, 0, 1.2, dt), -0.6, 1.2);
    const f = forward.clone().setY(0).normalize().applyAxisAngle(UP, this.orbit);
    const desired = target.clone().addScaledVector(f, -dist).addScaledVector(UP, height + this.lift * dist * 0.5);
    if (this.first) { this.pos.copy(desired); this.first = false; }
    else this.pos.lerp(desired, 1 - Math.exp(-5 * dt));
    camera.position.copy(this.pos);
    camera.lookAt(target.x, target.y + 1.4, target.z);
  }
}

export class Rover {
  constructor(group, wheels, world, { headlightGroup = null } = {}) {
    this.group = group;
    this.wheels = wheels;
    this.world = world; // { floorAt(x, z, near?), free(x, z, margin, skipFrame) }
    this.headlightGroup = headlightGroup;
    this.headlights = false;
    this.x = group.position.x;
    this.z = group.position.z;
    this.heading = 0;
    this.speed = 0;
    this.throttle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.cam = new ChaseCam();
    this.euler = new THREE.Euler();
    this.place();
  }

  get forward() { return new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading)); }

  toggleHeadlights() {
    this.headlights = !this.headlights;
    if (this.headlightGroup) this.headlightGroup.visible = this.headlights;
    return this.headlights;
  }

  place() {
    const h = this.world.floorAt(this.x, this.z, this.group.position.y) ?? 0;
    this.group.position.set(this.x, h + 0.5, this.z);
    this.euler.set(this.roll, this.heading, this.pitch, 'YZX');
    this.group.quaternion.setFromEuler(this.euler);
    this.group.updateMatrixWorld(true);
  }

  update(dt, input, camera) {
    const { keys, lookDX, lookDY } = input;
    const ax = input.axis?.x || 0, ay = input.axis?.y || 0;
    const throttle = clamp((key(keys, 'KeyW', 'ArrowUp') ? 1 : 0) - (key(keys, 'KeyS', 'ArrowDown') ? 1 : 0) + ay, -1, 1);
    this.throttle = throttle;
    const steer = clamp((key(keys, 'KeyA', 'ArrowLeft') ? 1 : 0) - (key(keys, 'KeyD', 'ArrowRight') ? 1 : 0) - ax, -1, 1);
    const max = key(keys, 'ShiftLeft', 'ShiftRight') ? 24 : 14;
    this.speed += throttle * (this.speed < 0 || throttle < 0 ? 7 : 10) * dt;
    this.speed = clamp(this.speed, -7, max);
    this.speed = damp(this.speed, 0, throttle ? 0.1 : 1.4, dt);
    this.heading += steer * 1.5 * Math.tanh(this.speed / 5) * dt;

    const f = this.forward;
    const nx = this.x + f.x * this.speed * dt, nz = this.z + f.z * this.speed * dt;
    if (this.world.free(nx, nz, 1.5, this.group)) { this.x = nx; this.z = nz; }
    else this.speed *= -0.3;

    // fit the body to the ground under the wheels
    const fl = this.world.floorAt;
    const refY = this.group.position.y;
    const h = fl(this.x, this.z, refY) ?? 0;
    const hf = fl(this.x + f.x * 1.5, this.z + f.z * 1.5, refY) ?? h, hb = fl(this.x - f.x * 1.5, this.z - f.z * 1.5, refY) ?? h;
    const rx = -f.z, rz = f.x;
    const hr = fl(this.x + rx, this.z + rz, refY) ?? h, hl = fl(this.x - rx, this.z - rz, refY) ?? h;
    this.pitch = damp(this.pitch, Math.atan2(hf - hb, 3.0), 7, dt);
    this.roll = damp(this.roll, Math.atan2(hl - hr, 2.0), 7, dt);
    this.group.position.set(this.x, damp(this.group.position.y, h + 0.5, 10, dt), this.z);
    this.euler.set(this.roll, this.heading, this.pitch, 'YZX');
    this.group.quaternion.setFromEuler(this.euler);
    for (const w of this.wheels) w.rotation.z -= (this.speed * dt) / 0.5;
    this.group.updateMatrixWorld(true);

    this.cam.update(camera, this.group.position, f, 8.5, 3.2, dt, lookDX, lookDY);
  }

  exitSpot() {
    const f = this.forward;
    return new THREE.Vector3(this.x - f.z * 2.8, 0, this.z + f.x * 2.8); // starboard side
  }
}

export class Shuttle {
  constructor(group, world, { asteroids = [], bumpers = [], docking = null, spaceAt = 300, maxAlt = 3450, spotlightGroup = null, onDockEvent = null } = {}) {
    this.group = group;
    this.world = world;
    this.asteroids = asteroids;
    this.bumpers = bumpers;
    this.docking = docking;
    this.spaceAt = spaceAt;
    this.maxAlt = maxAlt;
    this.spotlightGroup = spotlightGroup;
    this.onDockEvent = onDockEvent;
    this.spotlight = false;
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.landed = true;
    this.docked = false;
    this.autopilot = null; // { kind: 'dock'|'undock', curve, t, dur, startYaw, endYaw, startPitch, startRoll }
    this.cockpit = false;
    this.thrust = 0;
    this.boostTimer = 0;
    this.cam = new ChaseCam();
    this.euler = new THREE.Euler();
    this.tmp = new THREE.Vector3();
    this.space = 0;
  }

  get forward() { return new THREE.Vector3(1, 0, 0).applyQuaternion(this.group.quaternion); }
  get altitude() {
    if (this.docked) return 0;
    const p = this.group.position;
    return p.y - (this.world.floorAt(p.x, p.z, p.y) ?? -3);
  }
  get speed() { return this.vel.length(); }

  toggleSpotlight() {
    this.spotlight = !this.spotlight;
    if (this.spotlightGroup) this.spotlightGroup.visible = this.spotlight;
    return this.spotlight;
  }

  boost() {
    this.boostTimer = 1.4;
    this.vel.addScaledVector(this.forward, 42);
  }

  inDockCorridor() {
    if (!this.docking || this.landed || this.docked || this.autopilot) return false;
    const d = this.group.position.distanceTo(this.docking.corridorCenter);
    return d < this.docking.corridorRadius && this.speed < 34;
  }

  startDock() {
    if (!this.docking || this.autopilot || this.docked) return false;
    const pts = [this.group.position.clone(), ...this.docking.approachPoints.map((v) => v.clone())];
    this.autopilot = {
      kind: 'dock',
      curve: new THREE.CatmullRomCurve3(pts, false, 'centripetal'),
      t: 0,
      dur: 4.2,
      startYaw: this.yaw,
      endYaw: this.docking.cradleYaw,
      startPitch: this.pitch,
      startRoll: this.roll,
    };
    this.vel.set(0, 0, 0);
    this.onDockEvent?.('dockStart');
    return true;
  }

  startUndock() {
    if (!this.docking || this.autopilot) return false;
    const pts = this.docking.undockPoints.map((v) => v.clone());
    this.landed = false;
    this.docked = false;
    this.autopilot = {
      kind: 'undock',
      curve: new THREE.CatmullRomCurve3(pts, false, 'centripetal'),
      t: 0,
      dur: 3.4,
      startYaw: this.yaw,
      endYaw: this.docking.cradleYaw,
      startPitch: 0,
      startRoll: 0,
    };
    this.onDockEvent?.('undockStart');
    return true;
  }

  update(dt, input, camera) {
    const { keys, lookDX, lookDY, jump } = input;
    const p = this.group.position;
    this.space = smooth(this.spaceAt, this.spaceAt + 250, p.y);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);

    if (this.autopilot) {
      const ap = this.autopilot;
      ap.t += dt / ap.dur;
      const u = clamp(ap.t, 0, 1);
      const ease = u * u * (3 - 2 * u);
      const prev = this.tmp.copy(p);
      ap.curve.getPointAt(ease, p);
      if (dt > 0.0001) this.vel.subVectors(p, prev).divideScalar(dt);
      this.yaw = lerpAngle(ap.startYaw, ap.endYaw, ease);
      this.pitch = lerp(ap.startPitch, 0, ease);
      this.roll = lerp(ap.startRoll, 0, ease);
      this.thrust = 0.45 + 0.35 * Math.sin(u * Math.PI);

      if (u >= 1) {
        const kind = ap.kind;
        this.autopilot = null;
        if (kind === 'dock') {
          p.copy(this.docking.cradlePos);
          this.yaw = this.docking.cradleYaw;
          this.pitch = 0;
          this.roll = 0;
          this.vel.set(0, 0, 0);
          this.landed = true;
          this.docked = true;
          this.thrust = 0;
          this.onDockEvent?.('dockComplete');
        } else {
          this.vel.set(0, 2, 12);
          this.onDockEvent?.('undockComplete');
        }
      }
    } else if (this.landed) {
      const floor = this.docked && this.docking
        ? this.docking.cradlePos.y
        : (this.world.floorAt(p.x, p.z, p.y) ?? -3) + 1.3;
      this.pitch = damp(this.pitch, 0, 5, dt);
      this.roll = damp(this.roll, 0, 5, dt);
      p.y = damp(p.y, floor, 8, dt);
      this.thrust = damp(this.thrust, 0, 4, dt);
      if (jump) {
        if (this.docked) {
          this.startUndock();
        } else {
          this.landed = false;
          this.vel.set(0, 5, 0);
          this.thrust = 1;
        }
      }
    } else {
      const floor = (this.world.floorAt(p.x, p.z, p.y) ?? -3) + 1.3;
      const ax = input.axis?.x || 0, ay = input.axis?.y || 0;
      const throttle = clamp((key(keys, 'KeyW', 'ArrowUp') ? 1 : 0) - (key(keys, 'KeyS', 'ArrowDown') ? 1 : 0) + ay, -1, 1);
      const yawIn = clamp((key(keys, 'KeyA', 'ArrowLeft') ? 1 : 0) - (key(keys, 'KeyD', 'ArrowRight') ? 1 : 0) - ax, -1, 1);
      const vIn = ((key(keys, 'Space') || input.climb) ? 1 : 0) - ((key(keys, 'ShiftLeft', 'ShiftRight') || input.descend) ? 1 : 0);
      const yawRate = yawIn * 1.1 - lookDX * 0.25;
      this.yaw += yawRate * dt;
      this.pitch = clamp(this.pitch - lookDY * 0.0022, -0.95, 0.95);
      if (Math.abs(lookDY) < 0.5) this.pitch = damp(this.pitch, 0, 0.35, dt);
      this.roll = damp(this.roll, clamp(-yawRate * 0.55, -0.8, 0.8), 4, dt);

      const fwd = this.forward;
      const accel = throttle * lerp(22, 68, this.space);
      this.vel.addScaledVector(fwd, accel * dt);
      this.vel.y += vIn * lerp(18, 36, this.space) * dt;
      this.vel.y -= 5.5 * (1 - this.space) * dt;
      if (!vIn) this.vel.y = damp(this.vel.y, 0, 1.8 * (1 - this.space) + 0.2, dt);
      const drag = lerp(0.42, 0.06, this.space);
      this.vel.multiplyScalar(Math.exp(-drag * dt));
      const maxSpeed = lerp(75, 210, this.space) + (this.boostTimer > 0 ? 55 : 0);
      if (this.vel.length() > maxSpeed) this.vel.setLength(maxSpeed);
      this.thrust = damp(this.thrust, clamp(Math.abs(throttle) + Math.abs(vIn) * 0.6 + (this.boostTimer > 0 ? 0.6 : 0), 0, 1), 6, dt);
      p.addScaledVector(this.vel, dt);
      p.y = Math.min(p.y, this.maxAlt);

      // touching down (surface or flight deck cradle)
      if (p.y <= floor) {
        p.y = floor;
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (this.vel.y < 0) this.vel.y = 0;
        if (hs < 7 && Math.abs(this.pitch) < 0.35) {
          this.landed = true;
          this.vel.set(0, 0, 0);
          if (this.docking && p.distanceTo(this.docking.cradlePos) < 14) {
            this.docked = true;
            this.onDockEvent?.('dockComplete');
          }
        } else {
          this.vel.x *= Math.exp(-3 * dt);
          this.vel.z *= Math.exp(-3 * dt);
        }
      }

      // solid collisions: asteroids + Shearwater exterior hull bumpers
      const solids = p.y > 1600 ? this.bumpers : this.asteroids;
      for (const a of solids) {
        const d = this.tmp.subVectors(p, a.position).length();
        const min = a.userData.r + 7;
        if (d < min && d > 0.001) {
          this.tmp.normalize();
          p.addScaledVector(this.tmp, min - d);
          const vn = this.vel.dot(this.tmp);
          if (vn < 0) this.vel.addScaledVector(this.tmp, -vn * 1.4);
        }
      }
    }

    this.euler.set(this.roll, this.yaw, this.pitch, 'YZX');
    this.group.quaternion.setFromEuler(this.euler);
    this.group.updateMatrixWorld(true);

    if (this.cockpit) {
      camera.position.copy(this.tmp.set(6.4, 3.3, 0)).applyMatrix4(this.group.matrixWorld);
      camera.quaternion.copy(this.group.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, -Math.PI / 2));
    } else {
      this.cam.update(camera, p, this.forward, 30, 9, dt, lookDX, lookDY);
    }
  }
}
