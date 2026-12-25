// Wardens: old survey sentries that still guard three Sungold vaults. They
// leave visitors alone until someone mines or shoots at their vault. Then they
// circle at range, light up and fire slow bolts that can be side-stepped.
import * as THREE from 'three';
import { mergeGeometries } from './builder.js';
import { clamp, damp } from './util.js';
import { VAULTS } from './gearSites.js';

export const WARDEN_HP = 90;
export const WARDEN_BOSS_HP = 260;
export const WARDEN_BOSS_SCALE = 1.75;
export const WARDEN_CRIT_MULT = 1.75;
const PER_VAULT = 3;
const LEASH = 68; // metres from the vault before they give up the chase
const RESPAWN = 300;
const BOLT_SPEED = 21;
const BOLT_DAMAGE = 14;
const EYE_FORWARD = 0.62;
const EYE_LIFT = 0.02;
const CALM = new THREE.Color(0x8ef4ff), WARY = new THREE.Color(0xffc864), HOSTILE = new THREE.Color(0xff4a4a), BOSS_EYE = new THREE.Color(0xffd24a);

// World-space centre of a Warden's glowing eye weakpoint.
export function eyePos(w, out = new THREE.Vector3()) {
  const yaw = w.yaw ?? 0;
  const sc = w.scale ?? 1;
  return out.set(w.pos.x + Math.sin(yaw) * EYE_FORWARD * sc, w.pos.y + EYE_LIFT * sc, w.pos.z + Math.cos(yaw) * EYE_FORWARD * sc);
}

function bodyGeometry() {
  const core = new THREE.OctahedronGeometry(0.62, 1);
  core.scale(1, 0.8, 1.15);
  const crest = new THREE.ConeGeometry(0.2, 0.9, 4).toNonIndexed();
  crest.rotateX(-0.9); crest.translate(0, 0.55, -0.45);
  return mergeGeometries([core, crest]);
}
function trimGeometry() {
  const parts = [new THREE.TorusGeometry(0.82, 0.07, 6, 20).rotateX(Math.PI / 2)];
  for (const s of [-1, 1]) {
    parts.push(new THREE.BoxGeometry(0.1, 0.5, 1.1).rotateZ(s * 0.5).translate(s * 1.0, -0.1, -0.1));
    parts.push(new THREE.CylinderGeometry(0.07, 0.09, 0.8, 6).rotateX(Math.PI / 2).translate(s * 0.55, -0.32, 0.6));
  }
  return mergeGeometries(parts);
}

export class Wardens {
  constructor(scene, { mats, surfaceAt, on }) {
    this.surfaceAt = surfaceAt;
    this.on = on; // { alert(vault), warn(vault), shot(pos), hit(damage, pos), down(warden), cleared(vault) }
    this.sites = VAULTS.map((v) => ({ id: v.id, name: v.name || v.id, boss: Boolean(v.boss), home: new THREE.Vector3(v.x, surfaceAt(v.x, v.z), v.z), hostile: false, warned: false, cleared: false, cool: 0 }));
    this.members = [];
    for (const site of this.sites) {
      for (let i = 0; i < PER_VAULT; i++) {
        const isBoss = site.boss && i === 0;
        const maxHp = isBoss ? WARDEN_BOSS_HP : WARDEN_HP;
        const w = {
          site, i, boss: isBoss, name: isBoss ? 'WARDEN OVERLORD' : 'WARDEN',
          scale: isBoss ? WARDEN_BOSS_SCALE : 1,
          pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0,
          hp: maxHp, maxHp, dead: 0, flash: 0, stagger: 0, charge: 0, wait: 1.4 + i * 0.8,
        };
        this._park(w);
        this.members.push(w);
      }
    }
    const n = this.members.length;
    const make = (geo, mat, layer) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.layers.set(layer);
      m.frustumCulled = false; // one bound cannot follow far-apart sites
      return m;
    };
    this.body = make(bodyGeometry(), mats.shipHullDark, 0);
    this.trim = make(trimGeometry(), mats.rust, 0);
    this.eye = make(new THREE.SphereGeometry(0.26, 10, 8).scale(1.2, 0.7, 0.6).translate(0, 0.02, 0.62), new THREE.MeshBasicMaterial({ color: 0xffffff }), 1);
    for (let i = 0; i < n; i++) this.eye.setColorAt(i, this.members[i].boss ? BOSS_EYE : CALM);
    this.bolts = Array.from({ length: 28 }, () => ({ life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), dmg: BOLT_DAMAGE }));
    this.boltMesh = make(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff6a5a }), 1);
    this.boltMesh.count = 0;
    this.meshes = new THREE.Group();
    this.meshes.add(this.body, this.trim, this.eye, this.boltMesh);
    scene.add(this.meshes);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._s = new THREE.Vector3(); this._v = new THREE.Vector3(); this._eye = new THREE.Vector3(); this._c = new THREE.Color();
  }

  _park(w) {
    const a = (w.i / PER_VAULT) * Math.PI * 2;
    const lift = w.boss ? 5.2 : 3.4;
    w.pos.set(w.site.home.x + Math.cos(a) * 6, w.site.home.y + lift, w.site.home.z + Math.sin(a) * 6);
    w.vel.set(0, 0, 0);
    w.hp = w.maxHp ?? WARDEN_HP;
    w.dead = w.flash = w.stagger = w.charge = 0;
  }

  get activeBoss() {
    return this.members.find((w) => w.boss && !w.dead && (w.site.hostile || w.site.warned)) || null;
  }

  // Wakes every Warden at a vault. False when there is nobody left to wake.
  provoke(id) {
    const site = this.sites.find((s) => s.id === id);
    if (!site || !this.members.some((w) => w.site === site && !w.dead)) return false;
    site.cool = 0;
    if (site.hostile) return true;
    site.hostile = true;
    this.on.alert?.(site);
    return true;
  }

  get fighting() { return this.sites.some((s) => s.hostile); }

  // The nearest Warden a ray meets within `range`; `slack` widens it by an angle.
  // Returns `{ warden, t, crit }` where `t` is the earliest ray-sphere entry
  // distance along `dir`. An eye critical requires striking the front eye
  // surface before or at the body surface (`tEye <= tBody`) within `range`,
  // while charging shots always count as critical interrupts. Every Warden's
  // contact is computed independently of `bestT` and ties break stably by id.
  hit(origin, dir, range, slack = 0) {
    let best = null, bestT = range, bestCrit = false;
    const eye = this._eye ?? (this._eye = new THREE.Vector3());
    for (const w of this.members) {
      if (w.dead) continue;
      let tEye = Infinity, tBody = Infinity;
      const yaw = w.yaw ?? 0;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const sc = w.scale ?? 1;
      if (dir.x * fx + dir.z * fz < 0) {
        eyePos(w, eye);
        this._v.subVectors(eye, origin);
        const eAlong = this._v.dot(dir);
        const eyeR = 0.42 * sc + Math.max(0, eAlong) * slack * 0.45;
        const perp2 = Math.max(0, this._v.lengthSq() - eAlong * eAlong);
        if (perp2 < eyeR * eyeR) {
          const half = Math.sqrt(eyeR * eyeR - perp2);
          if (eAlong + half >= 0) {
            const hit = Math.max(0, eAlong - half);
            if (hit < range) tEye = hit;
          }
        }
      }
      this._v.subVectors(w.pos, origin);
      const along = this._v.dot(dir);
      const bodyR = 0.95 * sc + Math.max(0, along) * slack;
      const perp2 = Math.max(0, this._v.lengthSq() - along * along);
      if (perp2 < bodyR * bodyR) {
        const half = Math.sqrt(bodyR * bodyR - perp2);
        if (along + half >= 0) {
          const hit = Math.max(0, along - half);
          if (hit < range) tBody = hit;
        }
      }
      const t = Math.min(tEye, tBody);
      const wSite = w.site?.id ?? '', bSite = best?.site?.id ?? '';
      const earlier = t < bestT || (t === bestT && best !== null && (wSite < bSite || (wSite === bSite && (w.i ?? 0) < (best.i ?? 0))));
      if (earlier) {
        bestT = t;
        best = w;
        bestCrit = (tEye < range && tEye <= tBody) || (w.charge ?? 0) > 0.25;
      }
    }
    return best ? { warden: best, t: bestT, crit: bestCrit } : null;
  }

  // Nearest living Warden within `maxDist` of `exclude` (for chain arcs).
  nearestLiving(exclude, maxDist = 18) {
    let best = null, bestD = maxDist;
    for (const w of this.members) {
      if (w === exclude || w.dead) continue;
      const d = w.pos.distanceTo(exclude.pos);
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }

  damage(w, n, { crit = false } = {}) {
    if (w.dead) return;
    this.provoke(w.site.id);
    w.hp -= n;
    w.flash = crit ? 0.18 : 0.12;
    if (crit) {
      w.stagger = 0.28;
      if (w.charge > 0.15) { w.charge = 0; w.wait = Math.max(w.wait, 1.35); }
    }
    if (w.hp > 0) return;
    w.dead = 0.001;
    this.on.down?.(w);
    if (this.members.every((o) => o.site !== w.site || o.dead)) {
      w.site.hostile = false;
      w.site.cleared = true;
      this.on.cleared?.(w.site);
    }
  }

  // `target` is the player's feet; `exposed` is false indoors, in a vehicle or while frozen.
  update(dt, t, { target, exposed, visible }) {
    this.meshes.visible = visible;
    if (!visible) { for (const b of this.bolts) b.life = 0; return; }
    for (const s of this.sites) {
      const away = Math.hypot(target.x - s.home.x, target.z - s.home.z);
      if (s.hostile) {
        s.cool = exposed && away < LEASH ? 0 : s.cool + dt;
        if (s.cool > 3) { s.hostile = false; for (const w of this.members) if (w.site === s && !w.dead) w.hp = w.maxHp ?? WARDEN_HP; }
      } else if (exposed && !s.cleared && away < 15 && !s.warned) {
        s.warned = true;
        this.on.warn?.(s);
      } else if (away > 40) s.warned = false;
    }
    for (const w of this.members) this._step(w, dt, t, target, exposed);
    this._stepBolts(dt, target, exposed);
    this._draw(t, target);
  }

  _step(w, dt, t, target, exposed) {
    const s = w.site;
    if (w.dead) {
      w.dead += dt;
      if (w.dead > RESPAWN && Math.hypot(target.x - s.home.x, target.z - s.home.z) > 140) { this._park(w); s.cleared = false; }
      return;
    }
    w.flash = Math.max(0, w.flash - dt);
    w.stagger = Math.max(0, w.stagger - dt);
    const fight = s.hostile && exposed, phase = (w.i / PER_VAULT) * Math.PI * 2;
    const goal = this._v;
    if (fight) {
      const a = phase + t * 0.42 + Math.sin(t * 0.7 + w.i * 2) * 0.5, r = 12 + w.i * 2;
      goal.set(target.x + Math.cos(a) * r, target.y + 4 + w.i * 0.9 + Math.sin(t * 1.7 + w.i) * 0.8, target.z + Math.sin(a) * r);
    } else {
      const a = phase + t * 0.22;
      goal.set(s.home.x + Math.cos(a) * 6, s.home.y + 3.4 + Math.sin(t * 0.9 + w.i * 2) * 0.35, s.home.z + Math.sin(a) * 6);
    }
    goal.sub(w.pos);
    const far = goal.length();
    goal.multiplyScalar(Math.min(fight ? 13 : 7, far * 1.6) / Math.max(far, 1e-3));
    w.vel.x = damp(w.vel.x, goal.x, 3, dt); w.vel.y = damp(w.vel.y, goal.y, 3, dt); w.vel.z = damp(w.vel.z, goal.z, 3, dt);
    w.pos.addScaledVector(w.vel, dt);
    w.pos.y = Math.max(w.pos.y, this.surfaceAt(w.pos.x, w.pos.z) + 1.7);
    const look = fight || s.warned;
    const yaw = look ? Math.atan2(target.x - w.pos.x, target.z - w.pos.z) : Math.atan2(w.vel.x, w.vel.z);
    w.yaw += Math.atan2(Math.sin(yaw - w.yaw), Math.cos(yaw - w.yaw)) * Math.min(1, dt * 6);
    if (!fight) { w.charge = 0; return; }
    w.wait -= dt;
    w.charge = clamp(1 - w.wait / 0.55, 0, 1); // the eye swells before every shot
    if (w.wait > 0) return;
    w.wait = w.boss ? 1.8 + Math.random() * 0.9 : 2.1 + Math.random() * 1.3;
    if (Math.hypot(target.x - w.pos.x, target.z - w.pos.z) > (w.boss ? 46 : 34) || !this._sees(w.pos, target)) return;
    const base = new THREE.Vector3(target.x - w.pos.x, target.y + 1.1 - w.pos.y, target.z - w.pos.z).normalize();
    const angles = w.boss ? [-0.14, 0, 0.14] : [0];
    let fired = false;
    for (const ang of angles) {
      const b = this.bolts.find((o) => o.life <= 0);
      if (!b) break;
      b.life = 3.2;
      b.dmg = w.boss ? 18 : BOLT_DAMAGE;
      b.pos.copy(w.pos);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      b.vel.set(base.x * ca - base.z * sa, base.y, base.x * sa + base.z * ca).setLength(w.boss ? BOLT_SPEED * 1.15 : BOLT_SPEED);
      fired = true;
    }
    if (fired) this.on.shot?.(w.pos, w.boss);
  }

  _sees(from, to) {
    for (let k = 1; k < 8; k++) {
      const u = k / 8, x = from.x + (to.x - from.x) * u, z = from.z + (to.z - from.z) * u;
      if (this.surfaceAt(x, z) > from.y + (to.y + 1.2 - from.y) * u) return false;
    }
    return true;
  }

  _stepBolts(dt, target, exposed) {
    let n = 0;
    for (const b of this.bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      if (this.surfaceAt(b.pos.x, b.pos.z) > b.pos.y) { b.life = 0; continue; }
      if (exposed && Math.hypot(b.pos.x - target.x, b.pos.z - target.z) < 0.75 && b.pos.y > target.y - 0.2 && b.pos.y < target.y + 2.1) {
        b.life = 0;
        this.on.hit?.(b.dmg ?? BOLT_DAMAGE, b.pos);
        continue;
      }
      this.boltMesh.setMatrixAt(n++, this._m.makeTranslation(b.pos));
    }
    this.boltMesh.count = n;
    this.boltMesh.instanceMatrix.needsUpdate = true;
  }

  _draw(t) {
    this.members.forEach((w, i) => {
      const sc = (w.scale ?? 1) * (w.flash > 0 ? 1.16 : 1);
      const recoil = w.stagger > 0 ? -w.stagger * 1.4 : 0;
      this._e.set(clamp(w.vel.length() * 0.02, 0, 0.3) + recoil, w.yaw, Math.sin(t * 1.3 + i) * 0.08);
      this._m.compose(w.pos, this._q.setFromEuler(this._e), this._s.setScalar(w.dead ? 0 : sc));
      this.body.setMatrixAt(i, this._m);
      this.trim.setMatrixAt(i, this._m);
      this._m.compose(w.pos, this._q, this._s.setScalar(w.dead ? 0 : sc * (1 + w.charge * 0.16)));
      this.eye.setMatrixAt(i, this._m);
      const eyeBase = w.site.hostile ? HOSTILE : w.site.warned ? WARY : (w.boss ? BOSS_EYE : CALM);
      this.eye.setColorAt(i, this._c.copy(eyeBase).multiplyScalar(1 + w.charge * 0.8));
    });
    for (const m of [this.body, this.trim, this.eye]) m.instanceMatrix.needsUpdate = true;
    this.eye.instanceColor.needsUpdate = true;
  }

  // Stand down without being beaten, as after an emergency recall.
  calm() {
    for (const s of this.sites) { s.hostile = s.warned = false; s.cool = 0; }
    for (const w of this.members) if (!w.dead) this._park(w);
    for (const b of this.bolts) b.life = 0;
  }

  reset() {
    for (const s of this.sites) s.cleared = false;
    for (const w of this.members) this._park(w);
    this.calm();
  }
  get pristine() { return !this.fighting && this.members.every((w) => !w.dead && w.hp === (w.maxHp ?? WARDEN_HP)) && this.sites.every((s) => !s.cleared); }
}
