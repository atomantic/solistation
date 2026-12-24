import * as THREE from 'three';
import { clamp, damp, lerp } from './util.js';

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const key = (keys, ...codes) => codes.some((c) => keys.has(c));
const UP = new THREE.Vector3(0, 1, 0);

// The short way round from angle a to b.
function turn(a, b) {
  const d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  return d < -Math.PI ? d + Math.PI * 2 : d;
}
const lerpAngle = (a, b, t) => a + turn(a, b) * t;

const HANDS_ON = 0.35; // how far a stick goes over before it counts as steering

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
    // Remember where the rover was parked at boot so a fresh expedition can
    // put it back rather than leave it wherever the last lap left it.
    this.home = { x: this.x, z: this.z };
    this.heading = 0;
    this.speed = 0;
    this.throttle = 0;
    this.dodge = 0; // which way round an obstacle: 1 port, -1 starboard
    this.facing = null; // { pos }: where to steer for while nobody else does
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

  // Park the rover back in its home spot. Called by the New-expedition reset,
  // so it must restore everything visible: position, heading, speed, and
  // headlights — anything else left behind is a stale vehicle in the world.
  reset() {
    this.headlights = false;
    if (this.headlightGroup) this.headlightGroup.visible = false;
    this.x = this.home.x;
    this.z = this.home.z;
    this.heading = 0;
    this.speed = 0;
    this.throttle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.cam.reset();
    this.place();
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
    let steer = clamp((key(keys, 'KeyA', 'ArrowLeft') ? 1 : 0) - (key(keys, 'KeyD', 'ArrowRight') ? 1 : 0) - ax, -1, 1);
    const at = this.facing?.pos;
    if (at) {
      const dx = at.x - this.x, dz = at.z - this.z;
      if (Math.abs(steer) > HANDS_ON || throttle < 0 || Math.hypot(dx, dz) < 9) this.facing = null;
      else steer = clamp(turn(this.heading, Math.atan2(-dz, dx)) * 2, -1, 1);
    }
    const max = key(keys, 'ShiftLeft', 'ShiftRight') || input.boost ? 24 : 14;
    this.speed += throttle * (this.speed < 0 || throttle < 0 ? 7 : 10) * dt;
    this.speed = clamp(this.speed, -7, max);
    this.speed = damp(this.speed, 0, throttle ? 0.1 : 1.4, dt);
    this.heading += steer * 1.5 * Math.tanh(this.speed / 5) * dt;

    if (!this._advance(dt, steer)) this.speed *= -0.3;
    const f = this.forward;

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

  // Roll forward, or along whatever is in the way: a glancing hit on a boulder
  // turns the nose past it instead of stopping the rover dead. Returns false
  // when nothing within 75 degrees of the bow is open.
  _advance(dt, steer) {
    const run = this.speed * dt;
    if (!run) return true;
    const side = Math.sign(steer) || this.dodge || 1;
    for (const off of [0, 0.3, 0.6, 0.95, 1.3]) {
      for (const s of off ? [side, -side] : [1]) {
        const a = this.heading + s * off, d = run * Math.cos(off);
        const x = this.x + Math.cos(a) * d, z = this.z - Math.sin(a) * d;
        if (!this.world.free(x, z, 1.5, this.group)) continue;
        this.x = x;
        this.z = z;
        this.dodge = off ? s : 0; // keep going round the same way
        if (off) {
          this.heading += s * Math.min(off, 2.4 * dt);
          this.speed = damp(this.speed, 0, 3 * Math.sin(off), dt);
        }
        return true;
      }
    }
    this.dodge = 0;
    return false;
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
    this.facing = null; // { pos, halt }: what the nose turns to while nobody steers
    this.goal = null; // the same, for where the pilot is bound: set on touch and gamepads, see _pace
    this.gearOpen = 1;
    this.autopilot = null; // { kind: 'dock'|'undock', curve, t, dur, startYaw, endYaw, startPitch, startRoll }
    this.cockpit = false;
    this.thrust = 0;
    this.boostTimer = 0;
    this.cam = {
      pos: new THREE.Vector3(),
      look: new THREE.Vector3(),
      first: true,
      reset() { this.first = true; },
    };
    this.euler = new THREE.Euler();
    this.tmp = new THREE.Vector3();
    this._camUp = new THREE.Vector3();
    this._desiredCam = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._alignVel = new THREE.Vector3();
    this.space = 0;
    // Remember the boot position/orientation (the landing pad) so a fresh
    // expedition can put the shuttle back instead of leaving it mid-air.
    this.homePos = this.group.position.clone();
  }

  // Put the shuttle back on the pad, parked and idle: no drift, no thrust,
  // no docking, gear & ramp deployed, searchlight off. Called by the New-
  // expedition reset — leaving any of these behind leaves a stale vehicle
  // (frozen mid-air, docked on the wrong deck, or with a stale plume).
  reset() {
    this.landed = true;
    this.docked = false;
    this.autopilot = null;
    this.thrust = 0;
    this.boostTimer = 0;
    this.space = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.vel.set(0, 0, 0);
    this.gearOpen = 1;
    this.cockpit = false;
    this.spotlight = false;
    if (this.spotlightGroup) this.spotlightGroup.visible = false;
    this.cam.reset();
    this.group.position.copy(this.homePos);
    this.group.quaternion.identity();
    this.group.updateMatrixWorld(true);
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
    this.vel.addScaledVector(this.forward, 48);
  }

  inDockCorridor() {
    if (!this.docking || this.landed || this.docked || this.autopilot) return false;
    const d = this.group.position.distanceTo(this.docking.corridorCenter);
    return d < this.docking.corridorRadius && this.speed < 65;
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

  // How fast to go with the nose on where the pilot is bound. A thumb on glass
  // can't feather the throttle, and flat out the turning circle is wider than a ring.
  _pace(fwd) {
    const to = this.facing ?? this.goal;
    if (!to || this.boostTimer > 0) return Infinity;
    const way = this.tmp.subVectors(to.pos, this.group.position), d = way.length();
    if (way.dot(fwd) < d * 0.5) return Infinity;
    return Math.max(to.halt ? 3 : 36, (d - (to.halt || 0)) * 0.6);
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
      this.pitch = damp(this.pitch, 0, 6, dt);
      this.roll = damp(this.roll, 0, 6, dt);
      p.y = damp(p.y, floor, 8, dt);
      this.thrust = damp(this.thrust, 0, 4, dt);
      if (jump || key(keys, 'Space') || input.climb) {
        if (this.docked) {
          this.startUndock();
        } else {
          this.landed = false;
          this.vel.set(0, 14, 0);
          this.thrust = 1;
        }
      }
    } else {
      const floor = (this.world.floorAt(p.x, p.z, p.y) ?? -3) + 1.3;
      const ax = input.axis?.x || 0, ay = input.axis?.y || 0;
      const throttle = clamp((key(keys, 'KeyW') ? 1 : 0) - (key(keys, 'KeyS') ? 1 : 0) + ay, -1, 1);
      let yawIn = clamp((key(keys, 'KeyA', 'ArrowLeft') ? 1 : 0) - (key(keys, 'KeyD', 'ArrowRight') ? 1 : 0) - ax, -1, 1);
      const pitchIn = (key(keys, 'ArrowUp') ? 1 : 0) - (key(keys, 'ArrowDown') ? 1 : 0);
      const vIn = ((key(keys, 'Space') || input.climb) ? 1 : 0) - ((key(keys, 'ShiftLeft', 'ShiftRight', 'KeyC') || input.descend) ? 1 : 0);
      const braking = key(keys, 'KeyX');

      if (!this.facing?.pos) this.facing = null;
      else {
        const to = this.tmp.subVectors(this.facing.pos, p);
        if (Math.abs(yawIn) > HANDS_ON || pitchIn || Math.abs(lookDX) + Math.abs(lookDY) > 2 || to.length() < 30) this.facing = null;
        else {
          yawIn = 0;
          this.yaw = lerpAngle(this.yaw, Math.atan2(-to.z, to.x), 1 - Math.exp(-3 * dt));
          this.pitch = damp(this.pitch, clamp(Math.atan2(to.y, Math.hypot(to.x, to.z)), -1.2, 1.2), 3, dt);
        }
      }

      // Direct, silky-smooth mouse + keyboard steering (no framerate-dependent yaw sluggishness)
      const yawDelta = yawIn * 1.65 * dt - lookDX * 0.0024;
      this.yaw += yawDelta;
      this.pitch = clamp(this.pitch + pitchIn * 1.35 * dt - lookDY * 0.0022, -1.2, 1.2);
      // Gently auto-level pitch only when descending close to landing or hovering slowly
      if (vIn < 0 && (p.y - floor) < 8 && Math.abs(lookDY) < 0.5 && !pitchIn) {
        this.pitch = damp(this.pitch, 0, 3.2, dt);
      }
      const bankRate = yawIn * 1.4 - clamp(lookDX * 0.03, -1.6, 1.6);
      this.roll = damp(this.roll, clamp(-bankRate * 0.42, -0.65, 0.65), 6, dt);

      const fwd = this.forward;
      const pace = throttle > 0 ? this._pace(fwd) : Infinity;
      const accel = throttle * lerp(46, 120, this.space) * clamp((pace - this.speed) / 15, 0, 1);
      this.vel.addScaledVector(fwd, accel * dt);
      this.vel.y += vIn * lerp(34, 72, this.space) * dt;

      // Fly-by-wire inertial dampener: redirects sideways drift toward nose when thrusting
      if (throttle > 0.05) {
        const spd = this.vel.length();
        if (spd > 1) {
          this._alignVel.copy(fwd).multiplyScalar(spd);
          const align = 1 - Math.exp(-lerp(3.2, 2.2, this.space) * dt);
          this.vel.lerp(this._alignVel, align);
        }
      }

      if (braking) {
        this.vel.multiplyScalar(Math.exp(-5.5 * dt));
      } else {
        // Auto-hover & smooth cruise drag (never fights pitched climbs!)
        const drag = Math.abs(throttle) > 0.05
          ? lerp(0.55, 0.32, this.space)
          : lerp(1.8, 0.95, this.space);
        this.vel.multiplyScalar(Math.exp(-drag * dt));
        if (Math.abs(throttle) < 0.05 && !vIn) {
          this.vel.y = damp(this.vel.y, 0, lerp(3.4, 1.4, this.space), dt);
        }
      }

      const maxSpeed = lerp(95, 240, this.space) + (this.boostTimer > 0 ? 60 : 0);
      if (this.vel.length() > maxSpeed) this.vel.setLength(maxSpeed);
      if (this.speed > pace) this.vel.setLength(damp(this.speed, pace, 3, dt));
      this.thrust = damp(this.thrust, clamp(Math.abs(throttle) + Math.abs(vIn) * 0.6 + (this.boostTimer > 0 ? 0.6 : 0), 0, 1), 7, dt);
      p.addScaledVector(this.vel, dt);
      p.y = Math.min(p.y, this.maxAlt);

      // Forgiving touchdown (surface pad, terrain, or Flight Deck cradle)
      if (p.y <= floor) {
        p.y = floor;
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (this.vel.y < 0) this.vel.y = 0;
        if (hs < 16 && Math.abs(this.pitch) < 0.55) {
          this.landed = true;
          this.vel.set(0, 0, 0);
          if (this.docking && p.distanceTo(this.docking.cradlePos) < 14) {
            this.docked = true;
            this.onDockEvent?.('dockComplete');
          }
        } else {
          this.vel.x *= Math.exp(-4.5 * dt);
          this.vel.z *= Math.exp(-4.5 * dt);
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

    // Smoothly retract boarding ramp & landing gear when airborne, deploy when landed/docking
    const wantGear = (this.landed && !this.autopilot)
      || (this.autopilot?.kind === 'dock' && this.autopilot.t > 0.72)
      ? 1 : 0;
    const gearRate = wantGear ? 1.5 : 1.8;
    if (this.gearOpen < wantGear) this.gearOpen = Math.min(wantGear, this.gearOpen + gearRate * dt);
    else if (this.gearOpen > wantGear) this.gearOpen = Math.max(wantGear, this.gearOpen - gearRate * dt);

    this.euler.set(this.roll, this.yaw, this.pitch, 'YZX');
    this.group.quaternion.setFromEuler(this.euler);
    this.group.updateMatrixWorld(true);

    if (this.cockpit) {
      camera.position.copy(this.tmp.set(6.4, 3.3, 0)).applyMatrix4(this.group.matrixWorld);
      camera.quaternion.copy(this.group.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, -Math.PI / 2));
    } else {
      // True 3D flight chase camera: follows 3D nose pitch smoothly, never fights mouse steering
      const fwd = this.forward;
      this._camUp.set(0, 1, 0).applyQuaternion(this.group.quaternion).lerp(UP, 0.58).normalize();
      this._desiredCam.copy(p).addScaledVector(fwd, -26).addScaledVector(this._camUp, 6.8);
      this._desiredLook.copy(p).addScaledVector(fwd, 28).addScaledVector(this._camUp, 1.4);
      if (this.cam.first) {
        this.cam.pos.copy(this._desiredCam);
        this.cam.look.copy(this._desiredLook);
        this.cam.first = false;
      } else {
        const k = 1 - Math.exp(-7.5 * dt);
        this.cam.pos.lerp(this._desiredCam, k);
        this.cam.look.lerp(this._desiredLook, k);
      }
      camera.position.copy(this.cam.pos);
      camera.lookAt(this.cam.look);
    }
  }
}
