// Living planetary weather on Serath: Clear twilight, Ion Squalls, and full
// Crystal Storms with slanted glowing ion streaks, distant 3D lightning arcs,
// and No Man's Sky-inspired supercharged jetpack & mining bonuses.
import * as THREE from 'three';
import { clamp, damp } from './util.js';

export const WEATHER_MODES = ['auto', 'clear', 'squall', 'storm'];
const STREAK_COUNT = 160;
const BOLT_SEGS = 9;
const COL_CYAN = new THREE.Color(0x8ef4ff);
const COL_VIOLET = new THREE.Color(0xe2a8ff);
const COL_GOLD = new THREE.Color(0xffe08a);

export class SerathWeather {
  constructor(scene) {
    this.scene = scene;
    this.mode = 'auto'; // 'auto' | 'clear' | 'squall' | 'storm'
    this.state = 'clear'; // 'clear' | 'squall' | 'storm'
    this.intensity = 0; // 0 = clear, 0.5 = squall, 1 = full crystal storm
    this.flash = 0; // 0..1 brief lightning flash
    this._cycleT = 0;
    this._boltCool = 5;
    this._boltAge = 0;
    this._announced = 'clear';

    this.group = new THREE.Group();
    this.group.frustumCulled = false;

    // Pooled slanted glowing ion-rain streaks surrounding the camera
    const streakGeo = new THREE.BoxGeometry(0.032, 1.35, 0.032);
    const streakMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.72, depthWrite: false, fog: false,
    });
    this.streaks = new THREE.InstancedMesh(streakGeo, streakMat, STREAK_COUNT);
    this.streaks.layers.set(1);
    this.streaks.frustumCulled = false;
    this.streaks.count = 0;
    this._drops = Array.from({ length: STREAK_COUNT }, (_, i) => ({
      ox: ((i * 73.1) % 36) - 18,
      oy: ((i * 19.7) % 18) - 2,
      oz: ((i * 41.3) % 36) - 18,
      spd: 14 + (i % 7) * 2.4,
      len: 0.7 + (i % 5) * 0.22,
    }));
    for (let i = 0; i < STREAK_COUNT; i++) {
      this.streaks.setColorAt(i, i % 5 === 0 ? COL_GOLD : i % 2 === 0 ? COL_CYAN : COL_VIOLET);
    }
    if (this.streaks.instanceColor) this.streaks.instanceColor.needsUpdate = true;

    // Distant procedural 3D ion lightning bolt
    const boltPos = new Float32Array((BOLT_SEGS + 1) * 3);
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(boltPos, 3));
    this.boltMat = new THREE.LineBasicMaterial({ color: 0xbef6ff, transparent: true, opacity: 0, fog: false });
    this.bolt = new THREE.Line(boltGeo, this.boltMat);
    this.bolt.layers.set(1);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;

    this.group.add(this.streaks, this.bolt);
    scene?.add(this.group);

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.24, 0, -0.34));
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  setMode(mode) {
    if (!WEATHER_MODES.includes(mode)) return;
    this.mode = mode;
  }

  // Gameplay multipliers active during Ion Squalls & Crystal Storms
  get jetpackMul() { return 1 + this.intensity * 0.55; }
  get miningMul() { return 1 + this.intensity * 0.5; }
  get dashMul() { return 1 + this.intensity * 0.35; }
  get label() {
    if (this.intensity >= 0.72) return 'CRYSTAL STORM';
    if (this.intensity >= 0.25) return 'ION SQUALL';
    return 'CLEAR';
  }

  _spawnBolt(anchor, t) {
    const angle = (t * 2.7 + this._cycleT) % (Math.PI * 2);
    const dist = 65 + ((t * 31) % 60);
    const bx = anchor.x + Math.cos(angle) * dist;
    const bz = anchor.z + Math.sin(angle) * dist;
    const topY = anchor.y + 88;
    const botY = anchor.y - 4;
    const attr = this.bolt.geometry.attributes.position;
    for (let i = 0; i <= BOLT_SEGS; i++) {
      const u = i / BOLT_SEGS;
      const jitter = i === 0 || i === BOLT_SEGS ? 0 : Math.sin(i * 4.3 + t * 17) * 5.2;
      const jitterZ = i === 0 || i === BOLT_SEGS ? 0 : Math.cos(i * 3.7 + t * 13) * 5.2;
      attr.setXYZ(i, bx + jitter, topY + (botY - topY) * u, bz + jitterZ);
    }
    attr.needsUpdate = true;
    this._boltAge = 0.28;
    this.flash = 1;
    this.bolt.visible = true;
    this.boltMat.opacity = 1;
  }

  update(dt, t, { visible = true, outdoors = false, anchor = null, onEvent = null } = {}) {
    this.group.visible = visible;
    if (dt > 0) this._cycleT += dt;

    // Determine target intensity from mode or natural 180s weather cycle
    let target = 0;
    if (this.mode === 'clear') {
      target = 0;
    } else if (this.mode === 'squall') {
      target = 0.52;
    } else if (this.mode === 'storm') {
      target = 1.0;
    } else {
      // Auto cycle: clear for 75s, Ion Squall 75..110s, Crystal Storm 110..150s, calm 150..180s
      const phase = this._cycleT % 180;
      if (phase >= 110 && phase < 150) target = 1.0;
      else if (phase >= 75 && phase < 110) target = 0.52;
      else target = 0;
    }

    this.intensity = dt > 0 ? damp(this.intensity, target, 0.9, dt) : target;
    if (this.intensity < 0.01 && target === 0) this.intensity = 0;
    this.state = this.intensity >= 0.72 ? 'storm' : this.intensity >= 0.25 ? 'squall' : 'clear';

    if (outdoors && this.state !== this._announced) {
      const prev = this._announced;
      this._announced = this.state;
      if (this.state !== 'clear') onEvent?.('state', { state: this.state, prev });
    } else if (!outdoors && this.state === 'clear') {
      this._announced = 'clear';
    }

    // Lightning flash decay & periodic bolts during squalls / storms
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4.5);
    if (this._boltAge > 0) {
      this._boltAge = Math.max(0, this._boltAge - dt);
      this.boltMat.opacity = clamp(this._boltAge / 0.28, 0, 1);
      if (this._boltAge <= 0) this.bolt.visible = false;
    }

    if (visible && outdoors && anchor && this.intensity >= 0.35) {
      this._boltCool -= dt * (0.6 + this.intensity);
      if (this._boltCool <= 0) {
        this._boltCool = 4.2 + ((t * 1.7) % 3.5);
        this._spawnBolt(anchor, t);
        onEvent?.('thunder', { intensity: this.intensity });
      }
    }

    // Animate slanted ion-rain streaks around the player when outdoors
    const activeCount = visible && outdoors && anchor && this.intensity > 0.08
      ? Math.min(STREAK_COUNT, Math.round(STREAK_COUNT * this.intensity))
      : 0;
    this.streaks.count = activeCount;
    if (activeCount > 0 && anchor) {
      const wrap = 36;
      const hWrap = 18;
      for (let i = 0; i < activeCount; i++) {
        const d = this._drops[i];
        d.oy -= d.spd * (0.7 + this.intensity * 0.6) * dt;
        d.ox += 6.2 * this.intensity * dt;
        if (d.oy < -2) d.oy += hWrap;
        if (d.ox > wrap / 2) d.ox -= wrap;
        this._p.set(anchor.x + d.ox, anchor.y + d.oy, anchor.z + d.oz);
        this._m.compose(this._p, this._q, this._s.set(1, d.len * (0.7 + this.intensity * 0.6), 1));
        this.streaks.setMatrixAt(i, this._m);
      }
      this.streaks.instanceMatrix.needsUpdate = true;
    }
  }

  reset() {
    this.state = 'clear';
    this.intensity = 0;
    this.flash = 0;
    this._cycleT = 0;
    this._boltCool = 5;
    this._boltAge = 0;
    this._announced = 'clear';
    this.bolt.visible = false;
    this.streaks.count = 0;
  }
}
