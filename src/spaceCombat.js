// Orbital space combat: Rogue Sentinel Raider squadrons patrolling Vespera
// Shard and Cryo-Comet Halcyon, Ibis-7 Deflector Shield, barrel-roll bolt
// deflection, and explosive cel-shaded salvage bursts. Pure Three.js so Node
// unit tests can exercise the full dogfight loop without a DOM.
import * as THREE from 'three';

export const RAIDER_HP = 4;
export const ACE_HP = 10;
export const SHIELD_MAX = 100;
export const HULL_MAX = 60;
const ENEMY_BOLT_MAX = 28;
const ENEMY_BOLT_SPEED = 270;
const ENEMY_BOLT_LIFE = 1.65;
const ENGAGE_RANGE = 250;
const SHUTTLE_HIT_RADIUS = 11.5;
const RAIDER_HIT_RADIUS = 11.0;
const REWARD = { sungold: 12, core: 1 };
const ACE_REWARD = { sungold: 25, core: 2 };
const UP = new THREE.Vector3(0, 1, 0);
const FLARE_COLOR = new THREE.Color(0xff5e78);

function segSphereHit(p0, dir, len, center, radius) {
  const ocx = p0.x - center.x;
  const ocy = p0.y - center.y;
  const ocz = p0.z - center.z;
  const b = ocx * dir.x + ocy * dir.y + ocz * dir.z;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
  if (c <= 0) return 0;
  if (b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= len ? t : -1;
}

function buildRaiderMesh(mats, isAce = false) {
  const g = new THREE.Group();
  const hullMat = mats?.hullDark || new THREE.MeshBasicMaterial({ color: 0x2a2338 });
  const trimMat = isAce
    ? (mats?.gold || new THREE.MeshBasicMaterial({ color: 0xffc857 }))
    : (mats?.rust || new THREE.MeshBasicMaterial({ color: 0xc94f5d }));
  const eyeMat = new THREE.MeshBasicMaterial({ color: isAce ? 0xffc94d : 0xff4c6b, fog: false });
  const thrustMat = new THREE.MeshBasicMaterial({ color: isAce ? 0xff4c6b : 0xffb259, fog: false });

  // Angular stealth fuselage (nose along +z for easy lookAt alignment)
  const bodyGeo = new THREE.ConeGeometry(isAce ? 3.8 : 2.8, isAce ? 13.0 : 9.5, 4);
  bodyGeo.rotateX(Math.PI / 2);
  bodyGeo.rotateZ(Math.PI / 4);
  const body = new THREE.Mesh(bodyGeo, hullMat);
  g.add(body);

  // Swept interceptor wings (twin chevron delta for Ace Commander)
  const wingGeo = new THREE.BoxGeometry(isAce ? 17.5 : 11.6, 0.48, isAce ? 4.4 : 3.2);
  const wing = new THREE.Mesh(wingGeo, trimMat);
  wing.position.set(0, -0.1, -1.2);
  g.add(wing);

  if (isAce) {
    const canard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.36, 2.2), hullMat);
    canard.position.set(0, 0.3, 2.8);
    g.add(canard);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.26, 6, 16), eyeMat);
    crown.position.set(0, 0.9, 0.6);
    crown.rotation.x = Math.PI / 2;
    crown.layers.set(1);
    g.add(crown);
  }

  // Wingtip energy fins
  const finGeo = new THREE.BoxGeometry(0.46, isAce ? 3.2 : 2.2, isAce ? 4.8 : 3.6);
  const finX = isAce ? 8.8 : 5.8;
  for (const sx of [-finX, finX]) {
    const fin = new THREE.Mesh(finGeo, hullMat);
    fin.position.set(sx, 0.45, -1.4);
    fin.rotation.z = sx > 0 ? -0.24 : 0.24;
    g.add(fin);
  }

  // Glowing optic core + rear thruster ring (layer 1 for bloom)
  const eye = new THREE.Mesh(new THREE.OctahedronGeometry(isAce ? 1.55 : 1.15, 0), eyeMat);
  eye.position.set(0, 0.65, isAce ? 3.4 : 2.4);
  eye.layers.set(1);
  g.add(eye);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(isAce ? 2.25 : 1.65, 0.25, 6, 16), thrustMat);
  ring.position.set(0, 0, isAce ? -6.2 : -4.6);
  ring.layers.set(1);
  g.add(ring);

  return g;
}

export class SpaceCombat {
  constructor(scene, { space, mats = null, pack = null, onEvent = null, onHarvest = null } = {}) {
    this.scene = scene;
    this.space = space;
    this.pack = pack;
    this.onEvent = onEvent;
    this.onHarvest = onHarvest;

    this.group = new THREE.Group();
    this.scene?.add(this.group);

    this.shield = SHIELD_MAX;
    this.maxShield = SHIELD_MAX;
    this.hull = HULL_MAX;
    this.maxHull = HULL_MAX;
    this.shieldDelay = 0;
    this.kills = 0;
    this.engaged = false;
    this.raiders = [];

    const anchors = [];
    if (space?.vespera?.pos) {
      anchors.push(
        { name: 'Vespera Raider Alpha', anchor: space.vespera.pos, radius: 132, speed: 0.42, phase: 0.2, yAmp: 22 },
        { name: 'Vespera Raider Beta', anchor: space.vespera.pos, radius: 148, speed: 0.37, phase: 2.3, yAmp: 28 },
        { name: 'Vespera Raider Gamma', anchor: space.vespera.pos, radius: 122, speed: 0.46, phase: 4.4, yAmp: 18 },
        { name: 'Vespera Sovereign Ace', anchor: space.vespera.pos, radius: 162, speed: 0.48, phase: 5.5, yAmp: 34, isAce: true },
      );
    }
    if (space?.halcyon?.pos) {
      anchors.push(
        { name: 'Halcyon Interceptor 01', anchor: space.halcyon.pos, radius: 128, speed: 0.44, phase: 0.8, yAmp: 24 },
        { name: 'Halcyon Interceptor 02', anchor: space.halcyon.pos, radius: 144, speed: 0.39, phase: 3.9, yAmp: 20 },
      );
    }

    for (let i = 0; i < anchors.length; i++) {
      const cfg = anchors[i];
      const isAce = Boolean(cfg.isAce);
      const mesh = buildRaiderMesh(mats, isAce);
      this.group.add(mesh);
      const pos = new THREE.Vector3(
        cfg.anchor.x + Math.cos(cfg.phase) * cfg.radius,
        cfg.anchor.y + Math.sin(cfg.phase * 1.5) * cfg.yAmp,
        cfg.anchor.z + Math.sin(cfg.phase) * cfg.radius,
      );
      mesh.position.copy(pos);
      const maxHp = isAce ? ACE_HP : RAIDER_HP;
      this.raiders.push({
        id: `raider-${i + 1}`,
        name: cfg.name,
        isAce,
        mesh,
        anchor: cfg.anchor.clone(),
        radius: cfg.radius,
        speed: cfg.speed,
        phase: cfg.phase,
        yAmp: cfg.yAmp,
        pos,
        vel: new THREE.Vector3(),
        hp: maxHp,
        maxHp,
        hitRadius: isAce ? RAIDER_HIT_RADIUS * 1.35 : RAIDER_HIT_RADIUS,
        alive: true,
        hitFlash: 0,
        fireCool: 1.2 + (i % 3) * 0.45,
        respawnTimer: 0,
      });
    }

    // Instanced crimson plasma bolts fired by Raiders
    this._boltIdx = 0;
    this._bolts = Array.from({ length: ENEMY_BOLT_MAX }, () => ({
      life: 0,
      pos: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      raider: null,
    }));
    const boltGeo = new THREE.CylinderGeometry(0.32, 0.32, 6.2, 6);
    const boltMat = new THREE.MeshBasicMaterial({ color: 0xff5470, fog: false });
    this.boltMesh = new THREE.InstancedMesh(boltGeo, boltMat, ENEMY_BOLT_MAX);
    this.boltMesh.layers.set(1);
    this.boltMesh.frustumCulled = false;
    this.boltMesh.count = 0;
    this.group.add(this.boltMesh);

    // Instanced explosion shockwave rings
    this._ringIdx = 0;
    this._rings = Array.from({ length: 6 }, () => ({
      life: 0,
      maxLife: 0.65,
      pos: new THREE.Vector3(),
    }));
    const ringGeo = new THREE.RingGeometry(0.7, 1.0, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false,
    });
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, 6);
    this.ringMesh.layers.set(1);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.count = 0;
    for (let i = 0; i < 6; i++) this.ringMesh.setColorAt(i, FLARE_COLOR);
    this.group.add(this.ringMesh);

    this._v = new THREE.Vector3();
    this._w = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
  }

  setShipSpec(spec) {
    const prevS = this.maxShield || SHIELD_MAX;
    const prevH = this.maxHull || HULL_MAX;
    const nextS = spec?.mods?.shieldMax ?? SHIELD_MAX;
    const nextH = spec?.mods?.hullMax ?? HULL_MAX;
    const ratioS = prevS > 0 ? this.shield / prevS : 1;
    const ratioH = prevH > 0 ? this.hull / prevH : 1;
    this.maxShield = nextS;
    this.maxHull = nextH;
    this.shield = Math.min(nextS, Math.round(nextS * ratioS));
    this.hull = Math.min(nextH, Math.round(nextH * ratioH));
  }

  _spawnRing(pos) {
    const rg = this._rings[this._ringIdx++ % this._rings.length];
    rg.pos.copy(pos);
    rg.life = rg.maxLife = 0.65;
  }

  // Applies damage from Ibis-7 Pulse Cannon bolts to a Raider.
  hitRaider(raider, damage = 1) {
    if (!raider || !raider.alive) return false;
    raider.hitFlash = 0.22;
    raider.hp = Math.max(0, raider.hp - damage);
    if (raider.hp > 0) {
      this.onEvent?.('raiderHit', { raider, hp: raider.hp, maxHp: raider.maxHp });
      return true;
    }
    raider.alive = false;
    raider.mesh.visible = false;
    raider.respawnTimer = 45;
    this.kills += 1;
    this._spawnRing(raider.pos);

    const deposited = {};
    const table = raider.isAce ? ACE_REWARD : REWARD;
    for (const [item, qty] of Object.entries(table)) {
      const took = this.pack ? this.pack.add(item, qty) : qty;
      if (took > 0) deposited[item] = took;
    }
    this.onHarvest?.(deposited, raider);
    this.onEvent?.('raiderDown', { raider, isAce: Boolean(raider.isAce), kills: this.kills, deposited });
    return true;
  }

  _fireBolt(raider, targetPos, targetVel) {
    const dist = raider.pos.distanceTo(targetPos);
    const leadT = Math.min(0.45, dist / ENEMY_BOLT_SPEED) * 0.55;
    this._w.copy(targetPos);
    if (targetVel) this._w.addScaledVector(targetVel, leadT);
    const offsets = raider.isAce ? [-4.2, 4.2] : [0];
    for (const off of offsets) {
      const b = this._bolts[this._boltIdx++ % ENEMY_BOLT_MAX];
      b.pos.copy(raider.pos);
      if (off !== 0) {
        this._v.subVectors(this._w, b.pos).cross(UP).normalize();
        b.pos.addScaledVector(this._v, off);
      }
      b.dir.subVectors(this._w, b.pos).normalize();
      b.life = ENEMY_BOLT_LIFE;
      b.raider = raider;
    }
    this.onEvent?.('raiderFire', { raider, pos: raider.pos });
  }

  update(dt, { active = false, shuttle = null, camera = null } = {}) {
    if (dt <= 0) return;

    // Recharge shuttle deflector shield smoothly out of fire, then nanorepair hull
    if (this.shieldDelay > 0) {
      this.shieldDelay = Math.max(0, this.shieldDelay - dt);
    } else if (this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + dt * 14);
    } else if (this.hull < this.maxHull) {
      this.hull = Math.min(this.maxHull, this.hull + dt * 5);
    }

    const shipPos = active && shuttle ? shuttle.group.position : null;
    const shipVel = active && shuttle ? shuttle.vel : null;
    let anyEngaged = false;

    for (const r of this.raiders) {
      if (!r.alive) {
        r.respawnTimer -= dt;
        if (r.respawnTimer <= 0 && (!shipPos || shipPos.distanceTo(r.anchor) > ENGAGE_RANGE * 1.4)) {
          r.alive = true;
          r.hp = r.maxHp;
          r.mesh.visible = true;
        }
        continue;
      }

      const prevX = r.pos.x, prevY = r.pos.y, prevZ = r.pos.z;
      r.phase += r.speed * dt;
      const distToShip = shipPos ? r.pos.distanceTo(shipPos) : Infinity;
      const engage = Boolean(shipPos && distToShip < ENGAGE_RANGE);
      if (engage) anyEngaged = true;

      if (engage) {
        // Swooping combat orbit around the shuttle while staying near anchor
        const tx = shipPos.x + Math.cos(r.phase * 1.35) * 92;
        const ty = shipPos.y + Math.sin(r.phase * 1.8) * 34 + 12;
        const tz = shipPos.z + Math.sin(r.phase * 1.35) * 92;
        const k = 1 - Math.exp(-1.5 * dt);
        r.pos.x += (tx - r.pos.x) * k;
        r.pos.y += (ty - r.pos.y) * k;
        r.pos.z += (tz - r.pos.z) * k;
        r.fireCool -= dt;
        if (r.fireCool <= 0 && distToShip > 28) {
          r.fireCool = 1.75 + Math.random() * 0.65;
          this._fireBolt(r, shipPos, shipVel);
        }
      } else {
        const tx = r.anchor.x + Math.cos(r.phase) * r.radius;
        const ty = r.anchor.y + Math.sin(r.phase * 1.5) * r.yAmp;
        const tz = r.anchor.z + Math.sin(r.phase) * r.radius;
        const k = 1 - Math.exp(-2.2 * dt);
        r.pos.x += (tx - r.pos.x) * k;
        r.pos.y += (ty - r.pos.y) * k;
        r.pos.z += (tz - r.pos.z) * k;
      }

      r.vel.set((r.pos.x - prevX) / dt, (r.pos.y - prevY) / dt, (r.pos.z - prevZ) / dt);
      r.mesh.position.copy(r.pos);
      if (r.vel.lengthSq() > 1) {
        this._w.copy(r.pos).add(r.vel);
        r.mesh.lookAt(this._w);
      }

      if (r.hitFlash > 0) {
        r.hitFlash = Math.max(0, r.hitFlash - dt);
        const sc = r.hitFlash > 0 ? 1 + Math.sin((r.hitFlash / 0.22) * Math.PI) * 0.16 : 1;
        r.mesh.scale.setScalar(sc);
      }
    }
    this.engaged = anyEngaged;

    // Advance enemy plasma bolts & check hits / barrel-roll evades against the shuttle
    let anyBolt = false;
    const step = ENEMY_BOLT_SPEED * dt;
    for (let i = 0; i < ENEMY_BOLT_MAX; i++) {
      const b = this._bolts[i];
      if (b.life > 0) {
        let hit = false;
        if (shipPos) {
          const tHit = segSphereHit(b.pos, b.dir, step, shipPos, SHUTTLE_HIT_RADIUS);
          if (tHit >= 0) {
            hit = true;
            b.life = 0;
            if (shuttle.rollTimer > 0) {
              // Barrel roll evades and supercharges pulse boost!
              shuttle.boostFuel = Math.min(1, (shuttle.boostFuel ?? 0) + 0.25);
              this.onEvent?.('rollEvade', { raider: b.raider, pos: shipPos });
            } else {
              const dmg = b.raider?.isAce ? 20 : 16;
              this.shieldDelay = 3.6;
              if (this.shield > 0) {
                const overflow = Math.max(0, dmg - this.shield);
                this.shield = Math.max(0, this.shield - dmg);
                if (overflow > 0) this.hull = Math.max(0, this.hull - overflow);
                if (this.shield <= 0) {
                  this._spawnRing(shipPos);
                  this.onEvent?.('shieldBreak', { shield: this.shield, maxShield: this.maxShield, hull: this.hull, maxHull: this.maxHull });
                } else {
                  this.onEvent?.('shieldHit', { shield: this.shield, maxShield: this.maxShield, hull: this.hull, maxHull: this.maxHull, damage: dmg });
                }
              } else {
                this.hull = Math.max(0, this.hull - dmg);
                if (this.hull <= 0) {
                  this.hull = Math.round(this.maxHull * 0.75);
                  this.shield = Math.round(this.maxShield * 0.6);
                  this._spawnRing(shipPos);
                  for (const ob of this._bolts) ob.life = 0;
                  this.onEvent?.('hullBreach', { shield: this.shield, maxShield: this.maxShield, hull: this.hull, maxHull: this.maxHull });
                } else {
                  this.onEvent?.('hullHit', { shield: this.shield, maxShield: this.maxShield, hull: this.hull, maxHull: this.maxHull, damage: dmg });
                }
              }
            }
          }
        }
        if (!hit) {
          b.pos.addScaledVector(b.dir, step);
          b.life = Math.max(0, b.life - dt);
        }
      }
      if (b.life > 0) {
        anyBolt = true;
        this._q.setFromUnitVectors(UP, b.dir);
        this._m.compose(b.pos, this._q, this._s.set(1, 1, 1));
      } else {
        this._m.makeScale(0, 0, 0);
      }
      this.boltMesh.setMatrixAt(i, this._m);
    }
    this.boltMesh.count = anyBolt ? ENEMY_BOLT_MAX : 0;
    if (anyBolt) this.boltMesh.instanceMatrix.needsUpdate = true;

    // Expanding explosion rings
    let anyRing = false;
    const faceQuat = camera ? camera.quaternion : this._q.identity();
    for (let i = 0; i < this._rings.length; i++) {
      const rg = this._rings[i];
      if (rg.life > 0) {
        anyRing = true;
        rg.life = Math.max(0, rg.life - dt);
        const u = 1 - rg.life / rg.maxLife;
        const sc = 12 * (0.4 + u * 2.8);
        this._m.compose(rg.pos, faceQuat, this._s.set(sc, sc, sc));
      } else {
        this._m.makeScale(0, 0, 0);
      }
      this.ringMesh.setMatrixAt(i, this._m);
    }
    this.ringMesh.count = anyRing ? this._rings.length : 0;
    if (anyRing) this.ringMesh.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this.shield = this.maxShield;
    this.hull = this.maxHull;
    this.shieldDelay = 0;
    this.kills = 0;
    this.engaged = false;
    for (const r of this.raiders) {
      r.alive = true;
      r.hp = r.maxHp;
      r.hitFlash = 0;
      r.respawnTimer = 0;
      r.mesh.visible = true;
      r.mesh.scale.setScalar(1);
      r.pos.set(
        r.anchor.x + Math.cos(r.phase) * r.radius,
        r.anchor.y + Math.sin(r.phase * 1.5) * r.yAmp,
        r.anchor.z + Math.sin(r.phase) * r.radius,
      );
      r.mesh.position.copy(r.pos);
    }
    for (const b of this._bolts) b.life = 0;
    for (const rg of this._rings) rg.life = 0;
    this.boltMesh.count = 0;
    this.ringMesh.count = 0;
  }
}
