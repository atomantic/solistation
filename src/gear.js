// The field kit in use: lockers and salvage pods to open, the three held tools
// (mining beam, blaster, grappling hook), what they do to the world, and the
// suit shield. The pack itself is src/inventory.js; Wardens are src/wardens.js.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { clamp, damp } from './util.js';
import { GEAR, ITEMS, UPGRADES } from './inventory.js';
import { computeSkillMods } from './skills.js';
import { CACHES, LOCKERS, VAULTS } from './gearSites.js';
import { WARDEN_CRIT_MULT, WARDEN_HP } from './wardens.js';

const BEAM_RANGE = 15;
const BEAM_RATE = 9; // units a second
export const BEAM_SWEET = 0.55; // heat threshold where the mining beam runs hot
const CHUNK = 5; // units that break off at once
const BOLT_SPEED = 120;
const BOLT_GAP = 0.18;
const HOOK_SPEED = 120;
const UP = new THREE.Vector3(0, 1, 0);
const COLORS = Object.fromEntries(Object.entries(ITEMS).map(([id, i]) => [id, new THREE.Color(i.color)]));
const BEAM_COOL = new THREE.Color(0xeaffff), BEAM_HOT = new THREE.Color(0xfff3b0);
const HALO_COOL = new THREE.Color(0x7ff0ff), HALO_HOT = new THREE.Color(0xffaa44);
const VAULT_CALM = new THREE.Color(0xd96858), VAULT_WARY = new THREE.Color(0xffc864);
const VAULT_HOSTILE = new THREE.Color(0xff3d4a), VAULT_CLEARED = new THREE.Color(0x7fffe0);
const glow = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, fog: false, ...extra });

// Mining speed bonus when feathering the beam in its thermal sweet spot.
export function beamHeatBonus(heat) {
  if (heat < BEAM_SWEET) return 1;
  return 1 + 0.5 * clamp((heat - BEAM_SWEET) / (1 - BEAM_SWEET), 0, 1);
}

// First-person tools, built pointing down -z with the grip at the origin.
function buildTools(mats) {
  const flat = { rotX: Math.PI / 2 };
  const model = (tip, make) => {
    const b = new Builder(), holder = new THREE.Group();
    b.box(0.045, 0.13, 0.06, mats.dark, 0, -0.1, 0.07, { rotX: 0.3 });
    make(b);
    b.finish(holder);
    holder.traverse((o) => { o.frustumCulled = false; });
    holder.visible = false;
    holder.scale.setScalar(0.85);
    holder.userData.tip = new THREE.Vector3(...tip);
    return holder;
  };
  return {
    multitool: model([0, 0.01, -0.4], (b) => {
      b.box(0.1, 0.1, 0.27, mats.suitWhite, 0, 0, -0.02);
      b.box(0.108, 0.03, 0.18, mats.shipTeal, 0, 0.045, -0.02);
      b.cyl(0.045, 0.055, 0.12, 10, mats.dark, 0, 0.01, -0.21, flat);
      for (const a of [0, 1, 2]) {
        const t = (a / 3) * Math.PI * 2 + 0.5;
        b.box(0.014, 0.014, 0.14, mats.hullDark, Math.cos(t) * 0.05, 0.01 + Math.sin(t) * 0.05, -0.31, { rotZ: t });
      }
      b.cyl(0.004, 0.024, 0.1, 6, mats.crystalCyan, 0, 0.01, -0.31, { rotX: -Math.PI / 2, ink: false });
      b.box(0.03, 0.02, 0.05, mats.crystalCyan, 0, 0.066, 0.05, { ink: false });
    }),
    blaster: model([0, 0.02, -0.46], (b) => {
      b.box(0.085, 0.1, 0.24, mats.shipHullDark, 0, 0, 0.0);
      b.box(0.09, 0.045, 0.2, mats.rust, 0, 0.04, -0.02);
      b.cyl(0.03, 0.036, 0.3, 10, mats.dark, 0, 0.02, -0.26, flat);
      for (const z of [-0.18, -0.24, -0.3]) b.cyl(0.043, 0.043, 0.02, 12, mats.engineGlow, 0, 0.02, z, { ...flat, ink: false });
      b.cyl(0.044, 0.034, 0.05, 10, mats.hullDark, 0, 0.02, -0.42, flat);
      b.box(0.02, 0.035, 0.07, mats.dark, 0, 0.08, 0.02);
    }),
    grapple: model([0, 0.01, -0.3], (b) => {
      b.cyl(0.055, 0.06, 0.26, 12, mats.shipTeal, 0, 0.01, -0.06, flat);
      b.cyl(0.064, 0.064, 0.03, 12, mats.dark, 0, 0.01, -0.19, flat);
      b.cyl(0.05, 0.05, 0.05, 12, mats.hullDark, 0.075, -0.02, 0.02, { rotZ: Math.PI / 2 });
      b.box(0.05, 0.03, 0.1, mats.suitWhite, 0, 0.07, -0.02);
    }),
  };
}

function buildHook(mats) {
  const b = new Builder(), g = new THREE.Group();
  b.cyl(0.018, 0.026, 0.12, 8, mats.hullDark, 0, 0, 0.02, { rotX: Math.PI / 2 });
  for (let i = 0; i < 3; i++) b.box(0.014, 0.07, 0.022, mats.hull, 0, 0.04, -0.03, { rotX: -0.7, matrix: new THREE.Matrix4().makeRotationZ((i / 3) * Math.PI * 2) });
  b.finish(g);
  g.traverse((o) => { o.frustumCulled = false; });
  return g;
}

export class Gear {
  // on: { recall(), progress(), milestone(key), opened(cache, isNewGear) }
  constructor(scene, { mats, camera, controls, pack, deposits, wardens, worldEvents = null, player = null, outside, solids, ground, sound, hud, flash, on }) {
    Object.assign(this, { scene, camera, controls, pack, deposits, wardens, worldEvents, player, outside, solids, ground, sound, hud, flash, on });
    this.tool = null; // what the player chose to hold
    this.allowed = this.paused = false;
    this.heat = 0;
    this.jammed = false;
    this.shield = this.shieldMax = 100;
    this.sinceHit = 99;
    this._owed = 0; this._cool = 0; this._hum = 0; this._was = false; this._kick = 0; this._draw = 0; this._aimT = 0; this._fullT = 0; this._arcT = 0; this._lanceT = 0; this._lanceCool = 0; this._wasAds = false; this._overclockT = 0;
    this.aim = null; // { deposit | warden | reach }
    this.hook = { state: 'idle', at: new THREE.Vector3(), to: new THREE.Vector3(), dir: new THREE.Vector3(), out: 0, miss: false, warden: null };

    this.models = buildTools(mats);
    this.hand = new THREE.Group();
    this.hand.add(...Object.values(this.models));
    // Mount sculpted 1st-person Exo-Suit gloved hands & forearms so tools never float in mid-air!
    if (this.player?.fpArms) this.hand.add(this.player.fpArms);
    this.claw = buildHook(mats);
    this.claw.visible = false;
    const line = new THREE.CylinderGeometry(1, 1, 1, 7, 1, true);
    const strand = (mat) => { const m = new THREE.Mesh(line, mat); m.layers.set(1); m.frustumCulled = m.visible = false; return m; };
    this.beam = strand(glow(0xeaffff));
    this.halo = strand(glow(0x7ff0ff, { transparent: true, opacity: 0.35, depthWrite: false }));
    this.arc = strand(glow(0x8ef4ff, { transparent: true, opacity: 0.9, depthWrite: false }));
    this.lanceBeam = strand(glow(0xfff2b0, { transparent: true, opacity: 0.95, depthWrite: false }));
    this.lanceHalo = strand(glow(0x8ef4ff, { transparent: true, opacity: 0.5, depthWrite: false }));
    this.rope = strand(glow(0x241c2e));
    this.spot = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), glow(0xeaffff));
    this.spot.layers.set(1); this.spot.visible = false;

    this.bolts = Array.from({ length: 16 }, () => ({ life: 0, pos: new THREE.Vector3(), dir: new THREE.Vector3() }));
    this.boltMesh = this._instances(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 6), glow(0xffb45a), this.bolts.length);
    this.bits = Array.from({ length: 140 }, () => ({ life: 0, span: 1, size: 0.1, home: false, pos: new THREE.Vector3(), vel: new THREE.Vector3() }));
    this.bitMesh = this._instances(new THREE.OctahedronGeometry(1, 0), glow(0xffffff), this.bits.length);
    this.bits.forEach((_, i) => this.bitMesh.setColorAt(i, COLORS.ferrite));
    this._bit = 0;
    scene.add(this.hand, this.claw, this.beam, this.halo, this.arc, this.lanceBeam, this.lanceHalo, this.rope, this.spot, this.boltMesh, this.bitMesh);

    this._ray = new THREE.Raycaster();
    this._dir = new THREE.Vector3(); this._tip = new THREE.Vector3(); this._at = new THREE.Vector3(); this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
    this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._s = new THREE.Vector3(); this._c = new THREE.Color();

    this._buildCaches(mats);
    pack.onChange = () => this.refresh();
    this.refresh();
  }

  _instances(geo, mat, n) {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.layers.set(1);
    m.frustumCulled = false;
    m.count = 0;
    this.scene.add(m);
    return m;
  }

  // In hand and allowed to fire right now.
  get ready() { return this.allowed && Boolean(this.tool) && !this.paused; }

  surfaceAt(x, z) { return Math.max(this.ground(x, z), this.outside.mesaTop(x, z) ?? -Infinity); }

  // --- lockers and salvage pods
  _buildCaches(mats) {
    const b = new Builder();
    this.obstacles = [];
    this.caches = CACHES.map((c) => {
      const y = c.id === 'multitool' ? -2.75 : this.ground(c.x, c.z);
      const locker = Boolean(c.gear), w = locker ? 1.7 : 1.2, h = locker ? 0.8 : 0.6, d = locker ? 1 : 0.9;
      const matrix = new THREE.Matrix4().makeRotationY(c.yaw).setPosition(c.x, y, c.z);
      const box = (bw, bh, bd, mat, bx, by, bz, opts) => b.box(bw, bh, bd, mat, bx, by, bz, { matrix, ...opts });
      box(w + 0.2, 0.3, d + 0.2, mats.dark, 0, 0, 0);
      box(w, h, d, locker ? mats.hull : mats.hullDark, 0, h / 2 + 0.1, 0);
      box(w + 0.02, 0.14, d + 0.02, locker ? mats.shipTeal : mats.rust, 0, h * 0.45, 0, { ink: false });
      box(w - 0.24, 0.02, d - 0.24, mats.screenBody, 0, h + 0.11, 0, { ink: false }); // the dark inside, seen once the lid is up
      this.obstacles.push({ x: c.x, z: c.z, r: w * 0.55, y0: y - 1, y1: y + h + 0.5 });
      return { ...c, y, w, h, d, open: 0, isOpen: false };
    });
    const vaultLampMatrices = [];
    for (const v of VAULTS) {
      const y = this.ground(v.x, v.z);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4, x = v.x + Math.cos(a) * 5, z = v.z + Math.sin(a) * 5, gy = this.ground(x, z);
        b.box(0.9, 3.8, 0.7, mats.shipHullDark, x, gy + 1.7, z, { rotY: -a, rotZ: 0.12 });
        b.box(1.3, 0.5, 1.1, mats.dark, x, gy + 0.1, z, { rotY: -a });
        vaultLampMatrices.push(new THREE.Matrix4().makeRotationY(-a).setPosition(x - Math.cos(a) * 0.5, gy + 1.9, z - Math.sin(a) * 0.5));
        this.obstacles.push({ x, z, r: 0.75, y0: gy - 1, y1: gy + 3.8 });
      }
      const ring = new THREE.TorusGeometry(5, 0.12, 5, 40).rotateX(Math.PI / 2).translate(v.x, y + 0.12, v.z);
      b.add(ring, mats.frame, { ink: false });
    }
    this.sites = b.finish(this.scene);
    const n = this.caches.length;
    this.lids = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0.5), mats.wall2, n);
    this.lids.frustumCulled = false;
    this.lamps = this._instances(new THREE.BoxGeometry(0.34, 0.09, 0.06), glow(0xffffff), n);
    this.pillars = this._instances(new THREE.CylinderGeometry(0.07, 0.34, 1, 8, 1, true).translate(0, 0.5, 0), glow(0x8ef4ff, { transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }), n);
    this.vaultLamps = this._instances(new THREE.BoxGeometry(0.12, 2.3, 0.1), glow(0xffffff), vaultLampMatrices.length);
    this.lamps.count = this.pillars.count = n;
    this.vaultLamps.count = vaultLampMatrices.length;
    vaultLampMatrices.forEach((m, i) => { this.vaultLamps.setMatrixAt(i, m); this.vaultLamps.setColorAt(i, VAULT_CALM); });
    this.vaultLamps.instanceMatrix.needsUpdate = true;
    this.caches.forEach((_, i) => this.lamps.setColorAt(i, COLORS.beryl));
    this.sites.add(this.lids, this.lamps, this.pillars, this.vaultLamps);
    this._drawCaches(0, true);
    this._drawVaultLamps(0);
  }

  _drawCaches(dt, force = false) {
    this.caches.forEach((c, i) => {
      const want = c.isOpen ? 1 : 0;
      if (!force && c.open === want) return;
      c.open = force ? want : clamp(c.open + (want ? dt : -dt) * 2.2, 0, 1);
      const root = this._m.makeRotationY(c.yaw).setPosition(c.x, c.y, c.z);
      const swing = c.open * c.open * (3 - 2 * c.open);
      const lid = new THREE.Matrix4().makeRotationX(-swing * 1.9).setPosition(0, c.h + 0.1, -c.d / 2).premultiply(root).scale(this._s.set(c.w, 0.14, c.d));
      this.lids.setMatrixAt(i, lid);
      this.lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, c.h * 0.8, c.d / 2 + 0.03).premultiply(root));
      this.lamps.setColorAt(i, c.isOpen ? COLORS.ferrite : c.gear ? COLORS.beryl : COLORS.sungold);
      this.pillars.setMatrixAt(i, new THREE.Matrix4().makeScale(1, (c.gear ? 16 : 5) * (1 - swing), 1).setPosition(c.x, c.y + c.h, c.z));
      for (const m of [this.lids, this.lamps, this.pillars]) m.instanceMatrix.needsUpdate = true;
      this.lamps.instanceColor.needsUpdate = true;
    });
  }

  openCache(id) {
    const c = this.caches.find((o) => o.id === id);
    if (!c || c.isOpen) return false;
    const fresh = Boolean(c.gear) && !this.pack.has(c.gear);
    const give = c.gear && !fresh ? { ...c.give, ferrite: 30, beryl: 20 } : c.give;
    if (Object.entries(give).some(([item, n]) => this.pack.room(item) < n)) { this.flash('No room in your pack. Drop something first.'); return false; }
    if (!this.pack.open(id)) return false;
    if (fresh) this.pack.grant(c.gear);
    this._at.set(c.x, c.y + c.h + 0.3, c.z);
    for (const [item, n] of Object.entries(give)) { this._gain(item, n); this._burst(this._at, COLORS[item], 5, true); }
    this.sound.play('cacheOpen', { gain: 0.9 });
    if (fresh && GEAR[c.gear].tool) this.select(c.gear);
    if (['multitool', 'blaster', 'grapple', 'jetpack'].every((g) => this.pack.has(g))) this.on.milestone('outfitted');
    this.on.opened(c, fresh);
    return true;
  }

  // The next locker still holding something this player does not have.
  get nextLocker() { return this.caches.find((c) => c.gear && !c.isOpen && !this.pack.has(c.gear)) ?? null; }

  nearestCache(from, range) {
    let best = null, d = range;
    for (const c of this.caches) { const k = Math.hypot(c.x - from.x, c.z - from.z); if (!c.isOpen && k < d) { d = k; best = c; } }
    return best;
  }

  wardenDown(w) {
    if (w.boss) {
      this._burst(w.pos, COLORS.sungold, 26, true);
      this._burst(w.pos, COLORS.core, 22);
      this.sound.play('bossDown', { at: w.pos, ref: 30, gain: 1 });
      this.on?.haptic?.(0.9, 1.0, 320);
      this._gain('core', 3);
      this._gain('sungold', 45);
      this._gain('beryl', 25);
      this.on?.style?.('OVERLORD FELLED', '+3 CORE · +45 GOLD', 'crimson');
      this.on.milestone('overlord');
      return;
    }
    this._burst(w.pos, COLORS.core, 16);
    this._burst(w.pos, COLORS.ferrite, 6, true);
    this.sound.play('wardenDown', { at: w.pos, ref: 20, gain: 1 });
    if (this.skillMods?.siphonShield) this.shield = Math.min(this.shieldMax, this.shield + this.skillMods.siphonShield);
    this._gain('core', 1);
    this._gain('ferrite', 5);
  }

  // --- state that follows the pack & character evolution skill tree
  refresh() {
    const { pack, controls } = this;
    const sk = computeSkillMods(pack.codex);
    this.skillMods = sk;
    controls.jetBurn = (pack.built('tanks') ? 6.4 : 3.6) * sk.jetMul;
    controls.jetPower = (pack.built('nozzles') ? 1.3 : 1) * (sk.jetMul > 1 ? 1.12 : 1);
    const phase = pack.built('phase');
    const prevMax = controls.dashMax ?? 2;
    controls.dashMax = phase ? 3 : 2;
    if (controls.dashMax > prevMax) controls.dashCharges = Math.min(controls.dashMax, (controls.dashCharges ?? 2) + (controls.dashMax - prevMax));
    else if (controls.dashCharges > controls.dashMax) controls.dashCharges = controls.dashMax;
    controls.dashRecharge = (phase ? 0.95 : pack.built('tanks') ? 1.15 : 1.65) * sk.dashCdMul;
    controls.exoPower = (pack.built('nozzles') ? 1.22 : 1) * (phase ? 1.08 : 1) * sk.speedMul;
    this.beamRate = BEAM_RATE * (pack.built('lens') ? 1.8 : 1) * sk.miningSpeedMul;
    this.boltDamage = Math.round((pack.built('coil') ? 34 : 20) * sk.blasterDmgMul);
    this.lanceUpgraded = pack.built('lance');
    this.hookRange = (pack.built('cable') ? 80 : 45) + sk.grappleRangeBonus;
    const max = (pack.built('weave') ? 175 : 100) + sk.shieldBonus;
    if (max !== this.shieldMax) { this.shield += Math.max(0, max - this.shieldMax); this.shieldMax = max; this.shield = Math.min(max, this.shield); }
    for (const c of this.caches) c.isOpen = pack.codex.caches.has(c.id);
    if (this.tool && !pack.has(this.tool)) this.tool = null;
    this.hud.refresh();
  }

  _drawVaultLamps(t) {
    if (!this.vaultLamps || !this.wardens?.sites) return;
    const pulse = 0.85 + 0.35 * Math.sin(t * 10);
    this.wardens.sites.forEach((site, vi) => {
      if (site.cleared) this._c.copy(VAULT_CLEARED);
      else if (site.hostile) this._c.copy(VAULT_HOSTILE).multiplyScalar(pulse);
      else if (site.warned) this._c.copy(VAULT_WARY);
      else this._c.copy(VAULT_CALM);
      for (let k = 0; k < 3; k++) this.vaultLamps.setColorAt(vi * 3 + k, this._c);
    });
    this.vaultLamps.instanceColor.needsUpdate = true;
  }

  build(id) {
    if (!this.pack.build(id)) return false;
    this.sound.play('craft', { gain: 0.9 });
    if (Object.keys(UPGRADES).every((u) => this.pack.built(u))) this.on.milestone('tinkerer');
    return true;
  }

  select(id) {
    if (id && !this.pack.has(id)) {
      const c = LOCKERS.find((l) => l.gear === id);
      this.flash(c ? `${GEAR[id].name} not found yet. Its locker is marked on the survey map.` : 'Not found yet');
      return;
    }
    this._letGo();
    this.tool = this.tool === id ? null : id;
    this._draw = 0;
    this.hud.refresh();
    this.sound.play('toolReady', { gain: 0.6, pitch: this.tool ? 1 + GEAR[this.tool].tool * 0.12 : 0.7 });
    if (this.tool && !this.allowed) this.flash(`${GEAR[this.tool].name} ready. It stays holstered until you are outside.`);
  }

  // Steps through the empty hand and every tool found.
  cycle(dir = 1) {
    const all = [null, ...this.pack.tools];
    if (all.length < 2) { this.flash('No tools yet. Look for the locker by the airlock ramp.'); return; }
    const next = all[(all.indexOf(this.tool) + dir + all.length) % all.length];
    if (next) this.select(next);
    else if (this.tool) this.select(this.tool);
  }

  // Active Thermal Vent (R while hot or jammed): dumps heat immediately and
  // triggers a 3.5s Overclock Surge (+40% damage & mining rate).
  thermalVent() {
    if (!this.ready || (this.tool !== 'blaster' && this.tool !== 'multitool')) return false;
    if (this.heat < 0.42 && !this.jammed) return false;
    const wasJammed = this.jammed;
    this.heat = 0;
    this.jammed = false;
    this._overclockT = 3.5;
    this._kick = 0.55;
    this._burst(this._tip, COLORS.beryl, 12);
    this.sound.play('exoDash', { gain: 0.72, pitch: wasJammed ? 1.15 : 1.32 });
    this.on?.haptic?.(0.35, 0.55, 110);
    this.on?.style?.('THERMAL VENT', 'OVERCLOCK 3.5s · +40% PWR', 'cyan');
    return true;
  }

  // Harmonic Shatter AoE detonation when a Resonant-Primed Warden is struck by
  // a Plasma Lance or Blaster Eye Crit.
  _shatter(warden) {
    if (!warden || (warden.primed ?? 0) <= 0) return false;
    warden.primed = 0;
    const radius = 14.5;
    let hits = 0;
    if (this.wardens?.members) {
      for (const other of this.wardens.members) {
        if (other.dead) continue;
        const d = other.pos.distanceTo(warden.pos);
        if (d > radius) continue;
        const dmg = Math.round((other === warden ? 42 : 34) * (this._overclockT > 0 ? 1.4 : 1));
        this.wardens.damage(other, dmg, { crit: true });
        this.hud?.damagePop?.(dmg, { arc: true });
        hits++;
      }
    }
    this._burst(warden.pos, COLORS.beryl, 20);
    this._burst(warden.pos, COLORS.sungold, 12);
    this.sound.play('arcChain', { at: warden.pos, ref: 24, gain: 0.95, pitch: 1.18 });
    this.on?.haptic?.(0.65, 0.85, 170);
    this.on?.style?.('HARMONIC SHATTER', hits > 1 ? `${hits} WARDENS DETONATED` : '+42 RESONANT BLAST', 'cyan');
    return true;
  }

  // --- every frame. `allowed`: on foot and in the open; `assist`: thumbs, not a mouse.
  update(dt, t, { allowed, visible, paused, assist }) {
    const { controls, camera } = this;
    this.allowed = allowed;
    this.sites.visible = this.deposits.group.visible = visible;
    this._drawCaches(dt);
    this.paused = paused;
    if (paused) dt = 0;
    if (!allowed) { this._letGo(); controls.triggerTouch = false; } // the FIRE button has gone from under the thumb
    camera.updateMatrixWorld();
    camera.getWorldDirection(this._dir);
    if (assist && this.tool === 'blaster') {
      const lock = this.wardens.hit(camera.position, this._dir, 60, 0.09);
      if (lock) this._dir.subVectors(lock.warden.pos, camera.position).normalize();
    }
    this._draw = Math.min(1, this._draw + dt * 4);
    this._kick = damp(this._kick, 0, 11, dt);
    this._placeHand(t, allowed && Boolean(this.tool));

    const pull = this.ready && controls.trigger, pressed = pull && !this._was;
    this._was = pull;
    const adsOn = this.ready && Boolean(controls.ads || controls.adsMouse);
    if (adsOn && !this._wasAds) this.sound.play('visorZoom', { gain: 0.45 });
    this._wasAds = adsOn;
    this._cool -= dt; this._lanceCool -= dt; this._fullT -= dt;
    if (this._overclockT > 0) this._overclockT = Math.max(0, this._overclockT - dt);
    if (this.wardens?.members) {
      for (const w of this.wardens.members) {
        if (w.primed > 0) w.primed = Math.max(0, w.primed - dt);
      }
    }
    this.beam.visible = this.halo.visible = this.spot.visible = false;
    let working = false;
    if (this.ready && this._draw > 0.6) {
      if (this.tool === 'multitool') working = pull && this._mine(dt, t);
      else if (this.tool === 'blaster') working = pull && (adsOn ? this._fireLance() : this._shoot());
      else if (pressed) this._throwHook();
    }
    this._stepHook(dt, pull);
    if (!working) this.heat = Math.max(0, this.heat - dt / 2.4);
    if (this.jammed && this.heat < 0.3) this.jammed = false;
    if (this._arcT > 0) {
      this._arcT = Math.max(0, this._arcT - dt);
      this.arc.visible = this._arcT > 0;
      this.arc.material.opacity = (this._arcT / 0.22) * 0.9;
    }
    if (this._lanceT > 0) {
      this._lanceT = Math.max(0, this._lanceT - dt);
      const showL = this._lanceT > 0;
      this.lanceBeam.visible = this.lanceHalo.visible = showL;
      const u = this._lanceT / 0.24;
      this.lanceBeam.material.opacity = u * 0.95;
      this.lanceHalo.material.opacity = u * 0.5;
    }
    this._stepBolts(dt);
    if (visible) this._drawVaultLamps(t);
    this._stepBits(dt);
    this.deposits.update(dt, controls.pos);
    this._findAim(dt);

    this.sinceHit += dt;
    if (this.sinceHit > 5) this.shield = Math.min(this.shieldMax, this.shield + dt * 24);
    const sweet = this.ready && this.tool === 'multitool' && !this.jammed && this.heat >= BEAM_SWEET;
    const canVent = this.ready && (this.tool === 'blaster' || this.tool === 'multitool') && (this.heat >= 0.42 || this.jammed);
    const visorActive = Boolean(controls.ads || controls.adsMouse) && allowed;
    this.hud.update({
      tool: this.tool, ready: this.ready, heat: this.heat, jammed: this.jammed, sweet,
      canVent, overclock: this._overclockT > 0 ? this._overclockT / 3.5 : 0,
      visor: adsOn || visorActive, lanceReady: adsOn && this.tool === 'blaster' && !this.jammed && this._lanceCool <= 0,
      visorScan: this.visorScan || null,
      shield: this.shield / this.shieldMax, aim: this.aim, allowed, busy: controls.tether !== null,
      boss: allowed ? this.wardens?.activeBoss ?? null : null,
    });
  }

  _placeHand(t, show) {
    const { camera, controls, hand, player } = this;
    for (const [id, m] of Object.entries(this.models)) m.visible = show && id === this.tool;
    this.claw.visible = show && this.tool === 'grapple';

    // In 3rd-person view, attach the active tool straight into the character's articulated right hand!
    if (show && controls.thirdPerson && player?.armR?.handSocket) {
      player.root.updateMatrixWorld(true);
      player.armR.handSocket.getWorldPosition(hand.position);
      player.armR.handSocket.getWorldQuaternion(hand.quaternion);
      hand.scale.setScalar(1.18);
      hand.updateMatrixWorld(true);
    } else {
      hand.scale.setScalar(1);
      const half = Math.tan((camera.fov * Math.PI) / 360) * 0.6;
      const rise = (1 - this._draw) * -0.25, bob = controls.moving ? Math.sin(controls.bobPhase) * 0.008 : Math.sin(t * 1.4) * 0.003;
      this._v.set(Math.min(0.27, half * camera.aspect * 0.62), -half * 0.62 + rise + bob, -0.6 + this._kick * 0.09);
      hand.position.copy(this._v).applyMatrix4(camera.matrixWorld);
      hand.quaternion.copy(camera.quaternion).multiply(this._q.setFromEuler(new THREE.Euler(0.05 + this._kick * 0.12 + rise * 1.5, 0.07, 0)));
      hand.updateMatrixWorld(true);
    }

    this._tip.set(0, 0, -0.35);
    if (this.tool) this._tip.copy(this.models[this.tool].userData.tip);
    hand.localToWorld(this._tip);
    if (this.hook.state === 'idle') {
      this.claw.position.copy(this._tip);
      this.claw.quaternion.copy(hand.quaternion);
      this.claw.scale.setScalar(1);
    }
  }

  _strand(mesh, from, to, r) {
    this._w.subVectors(to, from);
    const len = this._w.length();
    if (len < 1e-3) return;
    mesh.position.copy(from).addScaledVector(this._w, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, this._w.divideScalar(len));
    mesh.scale.set(r, len, r);
    mesh.visible = true;
  }

  // How far a ray runs before it crosses the ground or a mesa.
  _raySurface(o, d, range, step = 0.75) {
    const hit = (s) => this.surfaceAt(o.x + d.x * s, o.z + d.z * s) > o.y + d.y * s;
    if (hit(0)) return 0;
    let lo = 0;
    while (lo < range) {
      const hi = Math.min(range, lo + step);
      if (hit(hi)) {
        let a = lo, b = hi;
        for (let i = 0; i < 8; i++) {
          const mid = (a + b) * 0.5;
          if (hit(mid)) b = mid; else a = mid;
        }
        return b;
      }
      lo = hi;
    }
    return Infinity;
  }

  // How far the view ray runs before it meets the ground or a mesa.
  _reach(range, step = 0.75) { return this._raySurface(this.camera.position, this._dir, range, step); }

  // Shared unobstructed target selection for aim telemetry and the mining beam.
  // Compensates cleanly for 3rd-person camera pullback so beam reach matches 1st-person!
  _targetOnRay(tool) {
    const tp = this.controls?.thirdPerson ? (this.controls._tpDist || 0) : 0;
    const maxRange = (tool === 'blaster' ? 75 : BEAM_RANGE) + tp;
    const wall = Math.min(maxRange, this._reach(maxRange, tool === 'blaster' ? 1.5 : 0.75));
    const foe = this.wardens.hit(this.camera.position, this._dir, wall);
    const depRange = foe ? foe.t : (tool === 'multitool' ? wall + 1 : wall);
    const dep = this.deposits.hit(this.camera.position, this._dir, depRange, this._at);
    return { wall, foe: dep ? null : foe, dep };
  }

  _findAim(dt) {
    this._aimT -= dt;
    if (this._aimT > 0) return;
    this._aimT = 0.1;
    this.aim = null;
    if (!this.ready) return;
    if (this.tool === 'grapple') {
      const dist = this._reach(this.hookRange, 1.5);
      this.aim = { reach: dist < Infinity, dist: dist < Infinity ? Math.round(dist) : null };
    } else if (this.tool === 'blaster' || this.tool === 'multitool') {
      const { foe, dep } = this._targetOnRay(this.tool);
      if (dep) {
        if (this.tool === 'multitool') this.aim = { deposit: dep, item: dep.item, share: this.deposits.share(dep), hot: this.heat >= BEAM_SWEET && !this.jammed, dist: Math.round(this.camera.position.distanceTo(this._at)) };
      } else if (foe) {
        const w = foe.warden;
        this.aim = {
          warden: w,
          name: w.name || 'WARDEN',
          boss: Boolean(w.boss),
          primed: (w.primed ?? 0) > 0,
          hp: Math.max(1, Math.ceil(w.hp)),
          maxHp: w.maxHp ?? WARDEN_HP,
          dist: Math.round(foe.t),
          charging: (w.charge ?? 0) > 0.25,
          state: w.site.hostile ? 'hostile' : w.site.warned ? 'wary' : 'calm',
        };
      }
    }
  }

  // --- mining beam
  _mine(dt, t) {
    if (this.jammed) return false;
    this.heat += dt / 6.5;
    if (this.heat >= 1) { this.jammed = true; this.sound.play('overheat', { gain: 0.8 }); this.flash('Overheated. Let it cool.'); return true; }
    const eye = this.camera.position;
    const { wall, foe, dep } = this._targetOnRay('multitool');
    if (!dep) this._at.copy(this._dir).multiplyScalar(foe ? foe.t : wall).add(eye);
    const lit = foe || dep || wall < BEAM_RANGE;
    const hot = clamp((this.heat - BEAM_SWEET) / (1 - BEAM_SWEET), 0, 1);
    this.beam.material.color.lerpColors(BEAM_COOL, BEAM_HOT, hot);
    this.halo.material.color.lerpColors(HALO_COOL, HALO_HOT, hot);
    this.spot.material.color.lerpColors(BEAM_COOL, BEAM_HOT, hot);
    this._strand(this.beam, this._tip, this._at, 0.018 + hot * 0.006 + Math.sin(t * 60) * 0.005);
    this._strand(this.halo, this._tip, this._at, 0.055 + hot * 0.018 + Math.sin(t * 43) * 0.014);
    this.spot.visible = Boolean(lit);
    this.spot.position.copy(this._at);
    this.spot.rotation.set(t * 9, t * 7, 0);
    this.spot.scale.setScalar(0.7 + hot * 0.3 + Math.sin(t * 50) * 0.25);
    this._kick = Math.max(this._kick, 0.14 + hot * 0.06 + Math.sin(t * 70) * 0.05);
    this._hum -= dt;
    if (this._hum <= 0) { this._hum = 0.16; this.sound.play('mineBeam', { gain: 0.5, pitch: 0.9 + this.heat * 0.5 }); }
    if (lit && Math.random() < dt * (30 + hot * 20)) this._burst(this._at, dep ? COLORS[dep.item] : hot > 0 ? COLORS.sungold : COLORS.beryl, 1);
    if (foe) {
      const oc = this._overclockT > 0 ? 1.4 : 1;
      this.wardens.damage(foe.warden, 11 * beamHeatBonus(this.heat) * oc * dt);
      const wasPrimed = (foe.warden.primed ?? 0) > 0;
      foe.warden.primed = 6.0;
      if (!wasPrimed) {
        this._burst(foe.warden.pos, COLORS.beryl, 8);
        this.on?.style?.('RESONANT PRIME', 'HIT WITH LANCE / CRIT TO SHATTER', 'cyan');
      }
    }
    if (!dep && this.worldEvents?.hitGeodeRay) {
      const geoHit = this.worldEvents.hitGeodeRay(eye, this._dir, Math.min(BEAM_RANGE, wall));
      if (geoHit) {
        this._at.copy(geoHit.pos);
        if (Math.random() < dt * 16) this._burst(this._at, COLORS.sungold, 2);
        this.worldEvents.damageGeode(geoHit.geode, 28 * beamHeatBonus(this.heat) * (this._overclockT > 0 ? 1.4 : 1) * dt, this.pack, (it, q) => this.hud.gain(it, q));
        return true;
      }
    }
    if (!dep) return true;
    if (dep.vault) this.wardens.provoke(dep.vault);
    if (this.pack.room(dep.item) < CHUNK) {
      if (this._fullT <= 0) { this._fullT = 4; this.flash('Pack full. Open it to drop or build something.'); }
      return true;
    }
    this._owed += this.beamRate * (this.stormMiningMul || 1) * (this._overclockT > 0 ? 1.4 : 1) * beamHeatBonus(this.heat) * dt;
    if (this._owed >= CHUNK) {
      this._owed -= CHUNK;
      this._chip(dep, CHUNK, hot > 0);
      if ((this.stormMiningMul || 1) >= 1.2) this.on.milestone('stormrider');
    }
    return true;
  }

  _chip(dep, n, hot = false) {
    const got = this.deposits.take(dep, n);
    if (got <= 0) return;
    this._gain(dep.item, got);
    this._burst(this._at, COLORS[dep.item], 3, true);
    this.sound.play('mineChip', { gain: 0.6, pitch: (hot ? 1.02 : 0.85) + Math.random() * 0.4 });
    this.on.milestone('prospector');
    if (dep.left <= 0) { this._burst(this._v.set(dep.x, dep.y + dep.lift * 0.5, dep.z), COLORS[dep.item], 14); this.sound.play('mineBreak', { gain: 0.8 }); }
  }

  _gain(item, n) {
    const took = this.pack.add(item, n);
    if (took) this.hud.gain(item, took);
    return took;
  }

  // --- blaster Charged Plasma Lance alt-fire (Aim L2/RMB + Fire R2/LMB)
  _fireLance() {
    if (this.jammed || this._lanceCool > 0) return !this.jammed && this.heat > 0;
    const upgraded = Boolean(this.lanceUpgraded || this.pack?.built?.('lance'));
    this._lanceCool = upgraded ? 0.62 : 0.9;
    this._cool = 0.28;
    this.heat = Math.min(1, this.heat + (upgraded ? 0.22 : 0.3));
    if (this.heat >= 1) { this.jammed = true; this.sound.play('overheat', { gain: 0.8 }); }

    const range = 95;
    const eye = this.camera.position;
    const wall = Math.min(range, this._reach(range, 1.2));
    const foe = this.wardens.hit(eye, this._dir, wall);
    const dep = this.deposits.hit(eye, this._dir, foe ? foe.t : wall, this._at);
    const endDist = dep ? eye.distanceTo(this._at) : foe ? foe.t : wall;
    const endPt = dep ? this._at.clone() : this._v.copy(this._dir).multiplyScalar(Math.max(4, endDist)).add(eye).clone();

    if (this.lanceBeam && this.lanceHalo) {
      this._strand(this.lanceBeam, this._tip, endPt, upgraded ? 0.045 : 0.032);
      this._strand(this.lanceHalo, this._tip, endPt, upgraded ? 0.12 : 0.085);
      this.lanceBeam.material.opacity = 0.95;
      this.lanceHalo.material.opacity = 0.5;
      this._lanceT = 0.24;
    }

    const mult = (upgraded ? 2.8 : 2.0) * (this._overclockT > 0 ? 1.4 : 1);
    const geoHit = !dep && !foe ? this.worldEvents?.hitGeodeRay?.(eye, this._dir, wall) : null;
    if (geoHit) {
      this._burst(geoHit.pos, COLORS.sungold, 16);
      this.worldEvents.damageGeode(geoHit.geode, 75, this.pack, (it, q) => this.hud.gain(it, q));
    } else if (dep) {
      if (dep.vault) this.wardens.provoke(dep.vault);
      const take = Math.min(upgraded ? 12 : 8, this.pack.room(dep.item));
      if (take > 0) this._chip(dep, take, true);
      this._burst(endPt, COLORS[dep.item], 12);
    } else if (foe) {
      const crit = Boolean(foe.crit);
      const dmg = Math.round(this.boltDamage * mult * (crit ? WARDEN_CRIT_MULT : 1));
      this.wardens.damage(foe.warden, dmg, { crit: true });
      this._burst(endPt, COLORS.sungold, 14);
      this.hud?.hitMark?.(true);
      this.hud?.damagePop?.(dmg, { crit: true });
      this.on?.style?.(crit ? 'LANCE EYE CRIT' : 'PLASMA LANCE', `${dmg} DMG`, crit ? 'amber' : 'cyan');
      this._shatter(foe.warden);
      if (upgraded || this.pack?.built?.('capacitor')) {
        this.shield = Math.min(this.shieldMax, this.shield + 20);
        const next = this.wardens.nearestLiving?.(foe.warden, 22);
        if (next) {
          const arcDmg = Math.round(this.boltDamage * 1.15);
          this.wardens.damage(next, arcDmg, { crit: true });
          this.hud?.damagePop?.(arcDmg, { arc: true });
          if (this.arc && this._w) {
            this._strand(this.arc, foe.warden.pos, next.pos, 0.055);
            this.arc.material.opacity = 0.95;
            this._arcT = 0.24;
          }
          this._burst(next.pos, COLORS.beryl, 10);
          this.sound.play('arcChain', { at: next.pos, ref: 20, gain: 0.85 });
        }
      }
    } else {
      this._burst(endPt, COLORS.beryl, 8);
    }

    this._kick = 1.45;
    this.sound.play('plasmaLance', { gain: 0.9, pitch: upgraded ? 1.08 : 0.96 });
    this.on?.haptic?.(0.75, 0.9, 175);
    return true;
  }

  // --- blaster
  _shoot() {
    if (this.jammed || this._cool > 0) return !this.jammed && this.heat > 0;
    const b = this.bolts.find((o) => o.life <= 0);
    if (!b) return true;
    this._cool = BOLT_GAP;
    this.heat += 0.055;
    if (this.heat >= 1) { this.jammed = true; this.sound.play('overheat', { gain: 0.8 }); }
    // From the muzzle to whatever the reticle is on.
    const eye = this.camera.position, foe = this.wardens.hit(eye, this._dir, 90);
    const far = foe ? foe.t : Math.min(70, this._reach(70, 1.5));
    b.life = 1.1;
    b.pos.copy(this._tip);
    b.dir.copy(this._dir).multiplyScalar(Math.max(4, far)).add(eye);
    if (foe) b.dir.addScaledVector(foe.warden.vel, far / BOLT_SPEED); // it flies on while the bolt does
    b.dir.sub(b.pos).normalize();
    this._kick = 1;
    this.sound.play('blaster', { gain: 0.6, pitch: 0.94 + Math.random() * 0.12 });
    this.on?.haptic?.(0.18, 0.35, 55);
    return true;
  }

  _stepBolts(dt) {
    let n = 0;
    for (const b of this.bolts) {
      if (b.life <= 0) continue;
      const step = BOLT_SPEED * dt;
      const groundHit = this._raySurface(b.pos, b.dir, step, 0.4);
      const travel = Math.min(step, groundHit);
      const foe = this.wardens.hit(b.pos, b.dir, travel);
      const dep = this.deposits.hit(b.pos, b.dir, foe ? foe.t : travel, this._at);
      const geoHit = !dep && !foe ? this.worldEvents?.hitGeodeRay?.(b.pos, b.dir, travel) : null;
      if (geoHit) {
        this._burst(geoHit.pos, COLORS.sungold, 8);
        this.sound.play('boltHit', { at: geoHit.pos, ref: 16, gain: 0.7 });
        this.worldEvents.damageGeode(geoHit.geode, this.boltDamage * (this._overclockT > 0 ? 1.4 : 1), this.pack, (it, q) => this.hud.gain(it, q));
      } else if (dep) {
        if (dep.vault) this.wardens.provoke(dep.vault);
        if (this.pack.room(dep.item) >= 2) this._chip(dep, 2); // rough work: a pick, not a drill
      } else if (foe) {
        this._at.copy(b.dir).multiplyScalar(foe.t).add(b.pos);
        const crit = Boolean(foe.crit);
        const oc = this._overclockT > 0 ? 1.4 : 1;
        const dmg = Math.round((crit ? this.boltDamage * WARDEN_CRIT_MULT : this.boltDamage) * oc);
        this.wardens.damage(foe.warden, dmg, { crit });
        this._burst(this._at, crit ? COLORS.sungold : COLORS.core, crit ? 10 : 6);
        this.sound.play(crit ? 'boltCrit' : 'boltHit', { gain: crit ? 0.9 : 0.8, pitch: crit ? 1 : 1.3 });
        this.on?.haptic?.(crit ? 0.55 : 0.2, crit ? 0.75 : 0.35, crit ? 120 : 65);
        this.hud.hitMark(crit);
        this.hud?.damagePop?.(dmg, { crit });
        if (crit) {
          this.on?.style?.('EYE CRIT!', `×${WARDEN_CRIT_MULT} DMG`, 'amber');
          this._shatter(foe.warden);
        }
        if (crit && this.pack?.built('capacitor')) {
          this.shield = Math.min(this.shieldMax, this.shield + 18);
          const next = this.wardens.nearestLiving?.(foe.warden, 18);
          if (next) {
            const arcDmg = Math.round(this.boltDamage * 0.75);
            this.wardens.damage(next, arcDmg);
            this.hud?.damagePop?.(arcDmg, { arc: true });
            if (this.arc && this._w) {
              this._strand(this.arc, foe.warden.pos, next.pos, 0.045);
              this.arc.material.opacity = 0.9;
              this._arcT = 0.22;
            }
            this._burst(next.pos, COLORS.beryl, 8);
            this.sound.play('arcChain', { at: next.pos, ref: 18, gain: 0.8 });
          }
        }
      } else if (groundHit <= step) {
        b.pos.addScaledVector(b.dir, groundHit);
        this._burst(b.pos, COLORS.sungold, 5);
        this.sound.play('boltHit', { at: b.pos, ref: 12, gain: 0.5 });
      } else {
        b.pos.addScaledVector(b.dir, step);
        b.life -= dt;
        this.boltMesh.setMatrixAt(n++, this._m.compose(b.pos, this._q.setFromUnitVectors(UP, b.dir), this._s.set(1, 1, 1)));
        continue;
      }
      b.life = 0;
    }
    this.boltMesh.count = n;
    this.boltMesh.instanceMatrix.needsUpdate = true;
  }

  // --- grappling hook (terrain traversal + Grapple-Combat Warden yank / Overlord reel)
  _throwHook() {
    const h = this.hook;
    if (h.state !== 'idle') return;
    const tp = this.controls?.thirdPerson ? (this.controls._tpDist || 0) : 0;
    const range = this.hookRange + tp;
    const eye = this.camera.position;
    h.warden = null;
    // Check living Wardens first so Grapple-Combat feels crisp and responsive!
    const foe = this.wardens?.hit?.(eye, this._dir, range, 0.14);
    if (foe && !foe.warden.dead) {
      h.warden = foe.warden;
      h.miss = false;
      h.to.copy(foe.warden.pos);
      h.dir.copy(this._dir);
      h.state = 'out';
      h.out = 0;
      this._kick = 1;
      this.sound.play('hookFire', { gain: 0.85, pitch: 1.12 });
      return;
    }
    this._ray.set(eye, this._dir);
    this._ray.near = 0.8 + tp;
    this._ray.far = range;
    // One real raycast per throw, against what is drawn, so anything solid holds.
    const hit = this._ray.intersectObjects(this.solids, true).find((i) => i.object.isMesh && !i.object.material.transparent);
    h.miss = !hit;
    if (hit) h.to.copy(hit.point); else h.to.copy(this._dir).multiplyScalar(range).add(eye);
    h.dir.copy(this._dir);
    h.state = 'out';
    h.out = 0;
    this._kick = 1;
    this.sound.play('hookFire', { gain: 0.8 });
  }

  _stepHook(dt, held) {
    const h = this.hook, { controls } = this;
    this.rope.visible = false;
    if (h.state === 'idle') return;
    if (h.state === 'out') {
      const far = this._tip.distanceTo(h.to);
      h.out += HOOK_SPEED * dt;
      if (h.out >= far) {
        if (h.miss || (!held && !h.warden)) { h.state = 'back'; h.out = far; if (h.miss) this.flash(`Nothing to hook within ${this.hookRange} m`); } else this._latch();
      }
      h.at.copy(h.to).sub(this._tip).setLength(Math.min(h.out, far)).add(this._tip);
    } else if (h.state === 'back') {
      h.out -= HOOK_SPEED * 1.4 * dt;
      if (h.out <= 0.5) { h.state = 'idle'; return; }
      h.at.copy(h.to).sub(this._tip).setLength(h.out).add(this._tip);
    } else {
      h.at.copy(h.to);
      if (controls.tether && !held) { controls.tether = null; controls.vy += 2.5; h.state = 'back'; h.out = this._tip.distanceTo(h.to); } // let go: keep the speed
      else if (!controls.tether) {
        h.state = 'back'; h.out = this._tip.distanceTo(h.to);
        const p = controls.pos;
        if (this.surfaceAt(p.x, p.z) > this.ground(p.x, p.z) + 6 && p.y > this.ground(p.x, p.z) + 5) this.on.milestone('skyhook');
      }
    }
    this.claw.position.copy(h.at);
    this.claw.quaternion.setFromUnitVectors(this._v.set(0, 0, -1), h.dir);
    this.claw.scale.setScalar(1 + clamp(this._tip.distanceTo(h.at) / 6, 0, 3.5)); // stays readable at range
    this._strand(this.rope, this._tip, h.at, 0.006 + this._tip.distanceTo(h.at) * 0.0004);
  }

  _latch() {
    const h = this.hook;
    // Grapple-Combat latch onto a Warden or the Warden Overlord
    if (h.warden && !h.warden.dead) {
      const w = h.warden;
      h.warden = null;
      if (w.boss) {
        // Reel the player up toward the Overlord for an aerial Kinetic Slam / Plasma Lance!
        this.controls.tether = { x: w.pos.x, y: w.pos.y + 1.5, z: w.pos.z, climbTo: w.pos.y + 4.0 };
        h.state = 'reel';
        w.primed = 6.0;
        this._burst(w.pos, COLORS.beryl, 12);
        this.sound.play('hookLatch', { gain: 0.95, pitch: 1.15 });
        this.on?.style?.('OVERLORD REEL', 'AERIAL SLAM + PRIMED', 'amber');
        return;
      }
      // Normal Warden: yank it toward the player, deal 18 impact dmg, and Resonant-Prime it!
      const pullDir = this._v.subVectors(this.controls.pos, w.pos).setY(0);
      const dist = pullDir.length();
      if (dist > 4.5) {
        pullDir.normalize();
        const pull = Math.min(dist - 4.2, 11);
        w.pos.x += pullDir.x * pull;
        w.pos.z += pullDir.z * pull;
        w.vel.addScaledVector(pullDir, 12);
      }
      w.primed = 6.0;
      this.wardens.damage(w, 18, { crit: false });
      this.hud?.hitMark?.(false);
      this.hud?.damagePop?.(18, { crit: false });
      this._burst(w.pos, COLORS.beryl, 12);
      this.sound.play('hookLatch', { gain: 0.95, pitch: 1.25 });
      this.on?.haptic?.(0.5, 0.7, 130);
      this.on?.style?.('GRAPPLE YANK', 'WARDEN PRIMED · SHATTER READY', 'cyan');
      h.state = 'back';
      h.out = this._tip.distanceTo(w.pos);
      return;
    }
    const { x, y, z } = h.to, flat = Math.hypot(h.dir.x, h.dir.z) || 1;
    // Aim a step inside the rock, so the reel ends on the summit and not on its rim.
    const inX = x + (h.dir.x / flat) * 1.6, inZ = z + (h.dir.z / flat) * 1.6;
    const top = Math.max(this.outside.mesaTop(x, z) ?? -Infinity, this.outside.mesaTop(inX, inZ) ?? -Infinity);
    const rock = top > this.ground(x, z) + 2 && top > y - 1;
    this.controls.tether = rock ? { x: inX, y, z: inZ, climbTo: Math.min(top + 1.4, y + 14) } : { x, y, z, climbTo: y + 1.5 };
    h.state = 'reel';
    this._burst(h.to, COLORS.ferrite, 8);
    this.sound.play('hookLatch', { gain: 0.9 });
  }

  _letGo() {
    this.controls.tether = null;
    this.hook.state = 'idle';
    this.hook.warden = null;
    this.rope.visible = false;
  }

  // Kinetic Ground Slam impact: shockwave staggers/damages nearby Wardens and
  // fractures nearby mineral deposits into homing ore shards.
  kineticSlam(pos, power = 1) {
    const p = clamp(power, 0.5, 2);
    const wardenRadius = 9.5 + p * 2.5;
    const depositRadius = 7.5 + p * 1.5;
    const dmg = Math.round(32 * p);
    const chunk = Math.max(4, Math.round(6 * p));
    let wardensHit = 0;
    let depositsHit = 0;

    if (this.wardens?.members) {
      for (const w of this.wardens.members) {
        if (w.dead) continue;
        const hd = Math.hypot(w.pos.x - pos.x, w.pos.z - pos.z);
        if (hd > wardenRadius || Math.abs(w.pos.y - pos.y) > 6.5) continue;
        const falloff = 1 - 0.35 * (hd / wardenRadius);
        const slamDmg = Math.max(12, Math.round(dmg * falloff));
        this.wardens.damage(w, slamDmg, { crit: true });
        w.primed = 6.0;
        this.hud?.damagePop?.(slamDmg, { crit: true });
        this._burst(w.pos, COLORS.sungold, 10);
        wardensHit++;
      }
      if (wardensHit > 0 && this.pack?.built('capacitor')) {
        this.shield = Math.min(this.shieldMax, this.shield + 15);
      }
    }

    if (this.worldEvents?.shatterNear) {
      const geoCount = this.worldEvents.shatterNear(pos, wardenRadius, dmg * 1.5, this.pack, (it, q) => this.hud.gain(it, q));
      if (geoCount > 0) depositsHit += geoCount;
    }

    if (this.deposits?.list) {
      for (const d of this.deposits.list) {
        if (d.left <= 0) continue;
        const hd = Math.hypot(d.x - pos.x, d.z - pos.z);
        if (hd > depositRadius + d.r || Math.abs(d.y - pos.y) > 4.5) continue;
        if (d.vault) this.wardens?.provoke?.(d.vault);
        this._at.set(d.x, d.y + d.lift * d.size, d.z);
        const take = Math.min(chunk, this.pack.room(d.item));
        if (take > 0) {
          this._chip(d, take);
          depositsHit++;
        }
      }
    }

    if (wardensHit > 0 || depositsHit > 0) {
      this.hud?.hitMark?.(wardensHit > 0);
      this.sound?.play?.('exoSlamHit', { gain: 0.85 });
    }
    return { wardensHit, depositsHit, wardenRadius, depositRadius };
  }

  // --- suit shield
  hurt(n) {
    this.shield -= n;
    this.sinceHit = 0;
    this.sound.play('shieldHit', { gain: 0.9 });
    this.on?.haptic?.(0.7, 0.5, 160);
    this.hud.hurt();
    if (this.shield > 0) return;
    this.shield = this.shieldMax;
    this._letGo();
    this.wardens.calm();
    this.on.recall();
  }

  // --- sparks, and the chips that fly to the pack
  _burst(at, color, n, home = false) {
    for (let k = 0; k < n; k++) {
      const i = this._bit++ % this.bits.length, b = this.bits[i];
      b.span = b.life = home ? 1.1 : 0.35 + Math.random() * 0.4;
      b.home = home;
      b.size = home ? 0.1 + Math.random() * 0.06 : 0.03 + Math.random() * 0.06;
      b.pos.copy(at);
      b.vel.set(Math.random() - 0.5, Math.random() * 0.8 + 0.1, Math.random() - 0.5).multiplyScalar(home ? 6 : 9);
      this.bitMesh.setColorAt(i, color);
    }
    this.bitMesh.instanceColor.needsUpdate = true;
  }

  _stepBits(dt) {
    const p = this.controls.pos, eye = this.camera.position;
    let any = false;
    this.bits.forEach((b, i) => {
      if (b.life > 0) {
        any = true;
        b.life -= dt;
        if (b.home && b.life < 0.75) {
          this._v.set(p.x - b.pos.x, p.y + 1.1 - b.pos.y, p.z - b.pos.z);
          const d = this._v.length();
          if (d < 0.7) b.life = 0;
          b.vel.lerp(this._v.multiplyScalar(26 / Math.max(d, 0.1)), 1 - Math.exp(-9 * dt));
        } else b.vel.y -= 12 * dt;
        b.pos.addScaledVector(b.vel, dt);
      }
      this.bitMesh.setMatrixAt(i, this._m.makeScale(1, 1, 1).scale(this._s.setScalar(b.life > 0 ? b.size * Math.min(1, b.life * 5, b.pos.distanceTo(eye) / 3) : 0)).setPosition(b.pos));
    });
    this.bitMesh.count = any ? this.bits.length : 0;
    this.bitMesh.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this._letGo();
    this.tool = null;
    this.heat = 0;
    this.jammed = false;
    this._arcT = 0;
    this._lanceT = 0;
    this._lanceCool = 0;
    this._overclockT = 0;
    this._wasAds = false;
    if (this.arc) this.arc.visible = false;
    if (this.lanceBeam) this.lanceBeam.visible = false;
    if (this.lanceHalo) this.lanceHalo.visible = false;
    this.shield = this.shieldMax;
    this.deposits.reset();
    this.wardens.reset();
    for (const b of [...this.bolts, ...this.bits]) b.life = 0;
    this.refresh();
    this._drawCaches(0, true);
    this._drawVaultLamps(0);
  }
}
