// Wardens: ancient First-Choir sentinel constructs guarding Serath's Sungold
// vaults. Multi-part articulated chassis with counter-rotating gyroscope rings,
// flared armor wing-petals, pre-fire laser telegraph beams, alternating twin
// muzzle plasma darts, death-shatter debris, and a dedicated multi-ring
// Sovereign Overlord boss with 3 orbiting Aegis armor shields.
import * as THREE from 'three';
import { mergeGeometries } from './builder.js';
import { clamp, damp } from './util.js';
import { VAULTS } from './gearSites.js';

export const WARDEN_HP = 90;
export const WARDEN_BOSS_HP = 260;
export const WARDEN_BOSS_SCALE = 1.75;
export const WARDEN_CRIT_MULT = 1.75;
const PER_VAULT = 3;
const LEASH = 68;
const RESPAWN = 300;
const BOLT_SPEED = 21;
const BOLT_DAMAGE = 14;
const EYE_FORWARD = 0.62;
const EYE_LIFT = 0.02;
const SHARD_MAX = 24;
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const CALM = new THREE.Color(0x8ef4ff);
const WARY = new THREE.Color(0xffc864);
const HOSTILE = new THREE.Color(0xff4a4a);
const BOSS_EYE = new THREE.Color(0xffd24a);
const FLASH_HOT = new THREE.Color(0xffffff);

// World-space centre of a Warden's glowing eye weakpoint.
export function eyePos(w, out = new THREE.Vector3()) {
  const yaw = w.yaw ?? 0;
  const sc = w.scale ?? 1;
  return out.set(w.pos.x + Math.sin(yaw) * EYE_FORWARD * sc, w.pos.y + EYE_LIFT * sc, w.pos.z + Math.cos(yaw) * EYE_FORWARD * sc);
}

function mergeClean(list) {
  const norm = list.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    x.deleteAttribute('uv');
    return x;
  });
  const out = mergeGeometries(norm);
  for (const g of list) g.dispose();
  for (const g of norm) if (!list.includes(g)) g.dispose();
  return out;
}

// Sculpted angular armored chassis with dorsal brow visor, recessed optics cavity, and ventral keel.
function bodyGeometry() {
  const core = new THREE.OctahedronGeometry(0.58, 1);
  core.scale(1.02, 0.78, 1.24);
  const brow = new THREE.BoxGeometry(0.92, 0.16, 0.72).rotateX(0.28).translate(0, 0.36, 0.24);
  const dorsalFin = new THREE.ConeGeometry(0.2, 1.05, 4).rotateX(-0.98).translate(0, 0.56, -0.42);
  const ventralKeel = new THREE.ConeGeometry(0.24, 0.72, 4).rotateX(Math.PI + 0.35).translate(0, -0.52, -0.15);
  const thruster = new THREE.CylinderGeometry(0.24, 0.32, 0.42, 8).rotateX(Math.PI / 2).translate(0, 0.02, -0.78);
  return mergeClean([core, brow, dorsalFin, ventralKeel, thruster]);
}

// Counter-rotating outer gyroscope stabilizer halo with 4 cardinal emitter lugs.
function gyroGeometry() {
  const parts = [new THREE.TorusGeometry(0.88, 0.055, 6, 24).rotateX(Math.PI / 2)];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const lug = new THREE.BoxGeometry(0.14, 0.16, 0.22).rotateY(a).translate(Math.sin(a) * 0.88, 0, Math.cos(a) * 0.88);
    parts.push(lug);
  }
  return mergeClean(parts);
}

// Articulated side wing-armor petal + underslung plasma barrel (mirrored cleanly per side).
function wingGeometry(side) {
  const plate = new THREE.BoxGeometry(0.12, 0.58, 1.18).rotateZ(side * 0.32).translate(side * 0.82, 0.05, -0.05);
  const tip = new THREE.ConeGeometry(0.14, 0.55, 4).rotateX(-Math.PI / 2).translate(side * 0.94, 0.16, -0.78);
  const barrel = new THREE.CylinderGeometry(0.065, 0.095, 0.88, 7).rotateX(Math.PI / 2).translate(side * 0.56, -0.28, 0.62);
  return mergeClean([plate, tip, barrel]);
}

// Dedicated Sovereign Overlord outer armillary crown & orbiting Aegis shield plates.
function bossCrownGeometry() {
  const r1 = new THREE.TorusGeometry(1.18, 0.07, 6, 28);
  const r2 = new THREE.TorusGeometry(1.18, 0.06, 6, 28).rotateY(Math.PI / 2);
  const spires = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    spires.push(new THREE.ConeGeometry(0.11, 0.48, 4).rotateZ(-a).translate(Math.sin(a) * 1.38, Math.cos(a) * 1.38, 0));
  }
  return mergeClean([r1, r2, ...spires]);
}

function aegisPlateGeometry() {
  // Curved faceted hexagonal shield chevron angled to guard the Overlord's flanks
  const center = new THREE.BoxGeometry(0.9, 1.35, 0.12);
  const wingL = new THREE.BoxGeometry(0.45, 1.15, 0.1).rotateY(0.36).translate(-0.62, 0, -0.08);
  const wingR = new THREE.BoxGeometry(0.45, 1.15, 0.1).rotateY(-0.36).translate(0.62, 0, -0.08);
  const rib = new THREE.BoxGeometry(1.15, 0.12, 0.18).translate(0, 0, 0.04);
  return mergeClean([center, wingL, wingR, rib]);
}

export class Wardens {
  constructor(scene, { mats, surfaceAt, on }) {
    this.surfaceAt = surfaceAt;
    this.on = on;
    this.sites = VAULTS.map((v) => ({
      id: v.id,
      name: v.name || v.id,
      boss: Boolean(v.boss),
      home: new THREE.Vector3(v.x, surfaceAt(v.x, v.z), v.z),
      hostile: false,
      warned: false,
      cleared: false,
      cool: 0,
    }));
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
          gyroAngle: i * 1.2, barrelSide: 1, recoilKick: 0,
        };
        this._park(w);
        this.members.push(w);
      }
    }
    const n = this.members.length;
    const make = (geo, mat, layer, count = n) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.layers.set(layer);
      m.frustumCulled = false;
      return m;
    };
    this.body = make(bodyGeometry(), mats.shipHullDark, 0);
    this.trim = make(gyroGeometry(), mats.rust, 0);
    this.wingL = make(wingGeometry(-1), mats.rust, 0);
    this.wingR = make(wingGeometry(1), mats.rust, 0);
    this.eye = make(new THREE.SphereGeometry(0.25, 10, 8).scale(1.22, 0.72, 0.62).translate(0, 0.02, 0.62), new THREE.MeshBasicMaterial({ color: 0xffffff }), 1);
    for (let i = 0; i < n; i++) this.eye.setColorAt(i, this.members[i].boss ? BOSS_EYE : CALM);

    // Pre-fire laser telegraph beams (layer 1, thin glowing aiming sightlines during charge)
    const teleGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 5);
    teleGeo.translate(0, 0.5, 0);
    this.telegraphMat = new THREE.MeshBasicMaterial({ color: 0xff5a66, transparent: true, opacity: 0.72, depthWrite: false });
    this.telegraph = make(teleGeo, this.telegraphMat, 1, n);
    this.telegraph.count = 0;

    // Dedicated Sovereign Overlord dual-armillary crown + 3 orbiting physical Aegis shields
    const bossCount = this.members.filter((w) => w.boss).length;
    this.bossCrown = bossCount ? make(bossCrownGeometry(), mats.rust, 0, bossCount) : null;
    this.bossShields = bossCount ? make(aegisPlateGeometry(), mats.shipHullDark, 0, bossCount * 3) : null;

    // Elongated glowing plasma darts
    this.bolts = Array.from({ length: 28 }, () => ({ life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), dmg: BOLT_DAMAGE }));
    const boltGeo = new THREE.CapsuleGeometry(0.14, 0.65, 4, 6);
    this.boltMesh = make(boltGeo, new THREE.MeshBasicMaterial({ color: 0xff6a5a }), 1, 28);
    this.boltMesh.count = 0;

    // Tumbling metallic/plasma death-shatter debris shards
    this._shardIdx = 0;
    this._shards = Array.from({ length: SHARD_MAX }, () => ({
      life: 0, maxLife: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Vector3(), spin: new THREE.Vector3(), size: 0.3,
    }));
    this.shardMesh = make(new THREE.OctahedronGeometry(0.35, 0), mats.rust, 0, SHARD_MAX);
    this.shardMesh.count = 0;

    this.meshes = new THREE.Group();
    this.meshes.add(this.body, this.trim, this.wingL, this.wingR, this.eye, this.telegraph, this.boltMesh, this.shardMesh);
    if (this.bossCrown) this.meshes.add(this.bossCrown, this.bossShields);
    scene.add(this.meshes);

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._q3 = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._e2 = new THREE.Euler(0, 0, 0, 'YXZ');
    this._s = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._eye = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  _park(w) {
    const a = (w.i / PER_VAULT) * Math.PI * 2;
    const lift = w.boss ? 5.2 : 3.4;
    w.pos.set(w.site.home.x + Math.cos(a) * 6, w.site.home.y + lift, w.site.home.z + Math.sin(a) * 6);
    w.vel.set(0, 0, 0);
    w.hp = w.maxHp ?? WARDEN_HP;
    w.dead = w.flash = w.stagger = w.charge = w.recoilKick = 0;
  }

  _spawnShatter(pos, count, scale = 1) {
    for (let i = 0; i < count; i++) {
      const sh = this._shards[this._shardIdx++ % SHARD_MAX];
      const a = Math.random() * Math.PI * 2;
      const spd = (4.5 + Math.random() * 6.5) * scale;
      sh.pos.copy(pos);
      sh.vel.set(Math.cos(a) * spd, 3.5 + Math.random() * 5.5, Math.sin(a) * spd);
      sh.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      sh.spin.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
      sh.size = (0.55 + Math.random() * 0.75) * scale;
      sh.life = sh.maxLife = 1.15 + Math.random() * 0.45;
    }
  }

  get activeBoss() {
    return this.members.find((w) => w.boss && !w.dead && (w.site.hostile || w.site.warned)) || null;
  }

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
    const prevPct = w.hp / (w.maxHp ?? WARDEN_HP);
    w.hp -= n;
    const nextPct = w.hp / (w.maxHp ?? WARDEN_HP);
    w.flash = crit ? 0.18 : 0.12;
    // Shatter an orbiting Aegis shield plate when Overlord crosses 66% or 33% HP!
    if (w.boss && ((prevPct > 0.66 && nextPct <= 0.66) || (prevPct > 0.33 && nextPct <= 0.33))) {
      this._spawnShatter(w.pos, 6, 1.35);
    }
    if (crit) {
      w.stagger = 0.28;
      if (w.charge > 0.15) { w.charge = 0; w.wait = Math.max(w.wait, 1.35); }
    }
    if (w.hp > 0) return;
    w.dead = 0.001;
    this._spawnShatter(w.pos, w.boss ? 12 : 6, w.boss ? 1.5 : 1);
    this.on.down?.(w);
    if (this.members.every((o) => o.site !== w.site || o.dead)) {
      w.site.hostile = false;
      w.site.cleared = true;
      this.on.cleared?.(w.site);
    }
  }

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
    this._stepShards(dt);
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
    w.recoilKick = Math.max(0, w.recoilKick - dt * 4.5);
    const fight = s.hostile && exposed, phase = (w.i / PER_VAULT) * Math.PI * 2;
    w.gyroAngle = (w.gyroAngle + dt * (fight ? 2.4 + w.charge * 6.5 : 0.9)) % (Math.PI * 2);

    const goal = this._v;
    if (fight) {
      const a = phase + t * 0.42 + Math.sin(t * 0.7 + w.i * 2) * 0.5, r = (w.boss ? 16 : 12) + w.i * 2;
      goal.set(target.x + Math.cos(a) * r, target.y + (w.boss ? 5.2 : 4) + w.i * 0.9 + Math.sin(t * 1.7 + w.i) * 0.8, target.z + Math.sin(a) * r);
    } else {
      const a = phase + t * 0.22;
      goal.set(s.home.x + Math.cos(a) * 6, s.home.y + (w.boss ? 5.2 : 3.4) + Math.sin(t * 0.9 + w.i * 2) * 0.35, s.home.z + Math.sin(a) * 6);
    }
    goal.sub(w.pos);
    const far = goal.length();
    goal.multiplyScalar(Math.min(fight ? 13 : 7, far * 1.6) / Math.max(far, 1e-3));
    w.vel.x = damp(w.vel.x, goal.x, 3, dt); w.vel.y = damp(w.vel.y, goal.y, 3, dt); w.vel.z = damp(w.vel.z, goal.z, 3, dt);
    w.pos.addScaledVector(w.vel, dt);
    w.pos.y = Math.max(w.pos.y, this.surfaceAt(w.pos.x, w.pos.z) + (w.boss ? 2.6 : 1.7));
    const look = fight || s.warned;
    const yaw = look ? Math.atan2(target.x - w.pos.x, target.z - w.pos.z) : Math.atan2(w.vel.x, w.vel.z);
    w.yaw += Math.atan2(Math.sin(yaw - w.yaw), Math.cos(yaw - w.yaw)) * Math.min(1, dt * 6);
    if (!fight) { w.charge = 0; return; }
    w.wait -= dt;
    w.charge = clamp(1 - w.wait / 0.55, 0, 1);
    if (w.wait > 0) return;
    w.wait = w.boss ? 1.8 + Math.random() * 0.9 : 2.1 + Math.random() * 1.3;
    if (Math.hypot(target.x - w.pos.x, target.z - w.pos.z) > (w.boss ? 46 : 34) || !this._sees(w.pos, target)) return;

    // Spawn plasma darts from alternating gun barrel muzzles!
    const sc = w.scale ?? 1;
    w.barrelSide = -w.barrelSide;
    w.recoilKick = 1;
    const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw);
    const rx = fz, rz = -fx;
    const muzzle = this._v2.set(
      w.pos.x + fx * 0.95 * sc + rx * w.barrelSide * 0.56 * sc,
      w.pos.y - 0.28 * sc,
      w.pos.z + fz * 0.95 * sc + rz * w.barrelSide * 0.56 * sc,
    );
    const base = this._dir.set(target.x - muzzle.x, target.y + 1.1 - muzzle.y, target.z - muzzle.z).normalize();
    const angles = w.boss ? [-0.14, 0, 0.14] : [0];
    let fired = false;
    for (const ang of angles) {
      const b = this.bolts.find((o) => o.life <= 0);
      if (!b) break;
      b.life = 3.2;
      b.dmg = w.boss ? 18 : BOLT_DAMAGE;
      b.pos.copy(muzzle);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      b.vel.set(base.x * ca - base.z * sa, base.y, base.x * sa + base.z * ca).setLength(w.boss ? BOLT_SPEED * 1.15 : BOLT_SPEED);
      fired = true;
    }
    if (fired) this.on.shot?.(muzzle, w.boss);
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
      this._dir.copy(b.vel).normalize();
      this._q.setFromUnitVectors(UP, this._dir);
      this.boltMesh.setMatrixAt(n++, this._m.compose(b.pos, this._q, this._s.set(1, 1, 1)));
    }
    this.boltMesh.count = n;
    this.boltMesh.instanceMatrix.needsUpdate = true;
  }

  _stepShards(dt) {
    let any = false;
    for (let i = 0; i < SHARD_MAX; i++) {
      const sh = this._shards[i];
      if (sh.life > 0) {
        any = true;
        sh.life = Math.max(0, sh.life - dt);
        sh.vel.y -= 14 * dt;
        sh.pos.addScaledVector(sh.vel, dt);
        const floor = this.surfaceAt(sh.pos.x, sh.pos.z) + 0.12;
        if (sh.pos.y < floor) { sh.pos.y = floor; sh.vel.y *= -0.35; sh.vel.x *= 0.7; sh.vel.z *= 0.7; }
        sh.rot.addScaledVector(sh.spin, dt);
        const sc = sh.size * clamp((sh.life / sh.maxLife) * 2.2, 0, 1);
        this._q.setFromEuler(this._e.set(sh.rot.x, sh.rot.y, sh.rot.z));
        this.shardMesh.setMatrixAt(i, this._m.compose(sh.pos, this._q, this._s.setScalar(sc)));
      } else {
        this.shardMesh.setMatrixAt(i, ZERO);
      }
    }
    this.shardMesh.count = any ? SHARD_MAX : 0;
    if (any) this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  _draw(t, target) {
    let teleN = 0;
    let bossIdx = 0;
    this.members.forEach((w, i) => {
      const sc = w.dead ? 0 : (w.scale ?? 1);
      const recoil = w.stagger > 0 ? -w.stagger * 1.4 : -w.recoilKick * 0.22;
      const damageWobble = !w.dead && w.hp < (w.maxHp ?? WARDEN_HP) * 0.5 ? Math.sin(t * 24 + i) * 0.08 : 0;
      this._e.set(clamp(w.vel.length() * 0.02, 0, 0.3) + recoil, w.yaw, Math.sin(t * 1.3 + i) * 0.08 + damageWobble);
      this._q.setFromEuler(this._e);
      this._m.compose(w.pos, this._q, this._s.setScalar(sc));
      this.body.setMatrixAt(i, this._m);

      // Counter-rotating outer gyroscope halo
      this._q2.copy(this._q).multiply(this._q3.setFromAxisAngle(UP, w.gyroAngle));
      this.trim.setMatrixAt(i, this._m.compose(w.pos, this._q2, this._s.setScalar(sc)));

      // Articulated side armor wings: sleek when calm, flared open when hostile/charging
      const flare = w.site.hostile ? 0.34 + w.charge * 0.28 : w.site.warned ? 0.16 : -0.14;
      this._q2.copy(this._q).multiply(this._q3.setFromEuler(this._e2.set(0, 0, -flare)));
      this.wingL.setMatrixAt(i, this._m.compose(w.pos, this._q2, this._s.setScalar(sc)));
      this._q2.copy(this._q).multiply(this._q3.setFromEuler(this._e2.set(0, 0, flare)));
      this.wingR.setMatrixAt(i, this._m.compose(w.pos, this._q2, this._s.setScalar(sc)));

      // Dilating luminous eye (flashes white-hot on hit!)
      this._m.compose(w.pos, this._q, this._s.setScalar(sc * (1 + w.charge * 0.22)));
      this.eye.setMatrixAt(i, this._m);
      const eyeBase = w.flash > 0 ? FLASH_HOT : (w.site.hostile ? HOSTILE : w.site.warned ? WARY : (w.boss ? BOSS_EYE : CALM));
      this.eye.setColorAt(i, this._c.copy(eyeBase).multiplyScalar(w.flash > 0 ? 1.8 : 1 + w.charge * 0.9));

      // Pre-fire laser telegraph beam for the final 0.45s of charge
      if (!w.dead && w.site.hostile && w.charge > 0.22 && target) {
        eyePos(w, this._eye);
        this._dir.set(target.x - this._eye.x, target.y + 1.15 - this._eye.y, target.z - this._eye.z);
        const len = Math.min(48, this._dir.length());
        if (len > 1) {
          this._dir.divideScalar(len);
          this._q2.setFromUnitVectors(UP, this._dir);
          this.telegraph.setMatrixAt(teleN++, this._m.compose(this._eye, this._q2, this._s.set(w.boss ? 1.6 : 1, len, w.boss ? 1.6 : 1)));
        }
      }

      // Sovereign Overlord dual-armillary crown + 3 orbiting physical Aegis shields
      if (w.boss && this.bossCrown && this.bossShields) {
        const bSc = w.dead ? 0 : sc;
        this._q2.setFromEuler(this._e.set(t * 0.75, w.yaw - t * 1.15, t * 0.45));
        this.bossCrown.setMatrixAt(bossIdx, this._m.compose(w.pos, this._q2, this._s.setScalar(bSc)));
        const hpPct = w.hp / (w.maxHp ?? WARDEN_BOSS_HP);
        const shieldsLeft = w.dead ? 0 : hpPct > 0.66 ? 3 : hpPct > 0.33 ? 2 : 1;
        for (let k = 0; k < 3; k++) {
          const idx = bossIdx * 3 + k;
          if (k >= shieldsLeft) {
            this.bossShields.setMatrixAt(idx, ZERO);
          } else {
            const ang = t * 1.4 + (k / 3) * Math.PI * 2;
            const orbitR = 2.05 * sc;
            this._v.set(w.pos.x + Math.sin(ang) * orbitR, w.pos.y + Math.sin(t * 2.5 + k * 2) * 0.25, w.pos.z + Math.cos(ang) * orbitR);
            this._q2.setFromEuler(this._e.set(0.18, ang, 0));
            this.bossShields.setMatrixAt(idx, this._m.compose(this._v, this._q2, this._s.setScalar(sc * 0.72)));
          }
        }
        bossIdx++;
      }
    });
    this.telegraph.count = teleN;
    for (const m of [this.body, this.trim, this.wingL, this.wingR, this.eye, this.telegraph]) m.instanceMatrix.needsUpdate = true;
    this.eye.instanceColor.needsUpdate = true;
    if (this.bossCrown) {
      this.bossCrown.instanceMatrix.needsUpdate = true;
      this.bossShields.instanceMatrix.needsUpdate = true;
    }
  }

  calm() {
    for (const s of this.sites) { s.hostile = s.warned = false; s.cool = 0; }
    for (const w of this.members) if (!w.dead) this._park(w);
    for (const b of this.bolts) b.life = 0;
  }

  reset() {
    for (const s of this.sites) s.cleared = false;
    for (const w of this.members) this._park(w);
    for (const sh of this._shards) sh.life = 0;
    this.shardMesh.count = 0;
    this.calm();
  }
  get pristine() { return !this.fighting && this.members.every((w) => !w.dead && w.hp === (w.maxHp ?? WARDEN_HP)) && this.sites.every((s) => !s.cleared); }
}
