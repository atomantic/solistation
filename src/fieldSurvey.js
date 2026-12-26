// Local samples last for one flight. The decoded observation and cargo are
// expedition records, shared with the map and the other browser tabs.
import { SURVEYS } from './deepSpace.js';

export class FieldSurvey {
  constructor(field, pack) {
    this.field = field;
    this.pack = pack;
    this.reset();
  }

  reset() {
    this.sampled = false;
    this.full = false;
  }

  sample(rock) {
    if (!this.field.active || this.logged || this.sampled || !rock?.userData.ore || rock.userData.mine) return false;
    this.sampled = true;
    return true;
  }

  get logged() {
    return this.field.active && this.pack.codex.fieldSurveys.has(this.field.system.id);
  }

  // Pick a real vein that can still be broken. A cleared field replenishes.
  targets(from) {
    const { target, asteroids } = this.field;
    const points = [{ id: 'relic', name: target.name.toUpperCase(), pos: target.pos, kind: 'poi' }];
    if (!this.sampled && !this.logged) {
      let ore = null;
      for (const a of asteroids) {
        if (!a.userData.ore || a.userData.cracked || a.userData.mine) continue;
        if (!ore || from.distanceToSquared(a.position) < from.distanceToSquared(ore.position)) ore = a;
      }
      if (ore) points.unshift({ id: 'vein', name: 'SAMPLE', pos: ore.position, kind: 'crystal' });
    }
    return points;
  }

  get card() {
    if (!this.field.active) return null;
    return {
      name: this.field.system.name, count: this.pack.codex.fieldSurveys.size, total: Object.keys(SURVEYS).length,
      objective: this.logged ? 'Survey logged · Choose your next jump'
        : this.full ? 'Make room in the pack for survey cargo'
          : this.sampled ? `Approach ${this.field.target.name} within 85 m` : 'Break a crystal asteroid to take a sample',
    };
  }

  update(from) {
    const field = this.field;
    field.surveyed = this.logged;
    if (!this.sampled || field.surveyed || from.distanceTo(field.target.pos) > 85) return;
    if (this.full && !this.pack.canFit(field.target.reward)) return;
    if (this.pack.completeSurvey(field.system.id, field.target.reward)) {
      field.surveyed = true;
      return 'logged';
    }
    this.full = !this.logged;
    return this.full ? 'full' : 'synced';
  }
}
