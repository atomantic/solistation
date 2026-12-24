// The finale, seen from outside the Shearwater: the beam reaches down to Serath
// and the view follows it back up to the lights behind the ship. It runs on the
// game clock, like the opening, and rides on the outside view, so the player can
// look round, or go back in before it is over.
import { clamp, lerp } from './util.js';

const SEC = 14;
// The first and last place of the camera: yaw and pitch round the ship, metres away.
const FROM = [0.15, 0.62, 58], TO = [1.05, -0.08, 104];

const ease = (u) => u * u * (3 - 2 * u);
const path = (t) => { const u = ease(clamp(t / SEC, 0, 1)); return FROM.map((a, i) => lerp(a, TO[i], u)); };

export class Dawn {
  // `on` has fade(fn), open() once the view is outside, and done() when it is over.
  constructor({ controls, finale, on }) {
    Object.assign(this, { controls, finale, on });
    this.t = -1;
  }

  get running() { return this.t >= 0; }

  start() { if (!this.running) this.on.fade(() => this._open()); }

  _open() {
    const { controls } = this;
    controls.setMode('outside');
    [controls.outsideYaw, controls.outsidePitch, controls.outsideDist] = FROM;
    this.finale.progress = 0; // the lights come up while they are watched
    this.t = 0;
    document.body.classList.add('cinema');
    this.on.open();
  }

  update(dt) {
    if (!this.running || dt <= 0) return;
    const { controls } = this;
    if (controls.mode !== 'outside') { this.stop(); return; } // back in already
    const [yaw, pitch, dist] = path(this.t), [yaw1, pitch1, dist1] = path(this.t += dt);
    // on top of wherever the player has turned it
    controls.outsideYaw += yaw1 - yaw;
    controls.outsidePitch += pitch1 - pitch;
    controls.outsideDist *= dist1 / dist;
    controls.outsideIdle = 0;
    if (this.t >= SEC) this.on.fade(() => this.stop());
  }

  // Back inside, now. A fast travel ends it this way too.
  stop() {
    if (!this.running) return;
    this.t = -1;
    document.body.classList.remove('cinema');
    if (this.controls.mode === 'outside') this.controls.setMode('walk');
    this.on.done();
  }
}
