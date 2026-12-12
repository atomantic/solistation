import * as THREE from 'three';
import { FlightScore } from './flightScore.js';
import { paintSky } from './sky.js';
import { makeKite } from './kite.js';

import { COURSES, COURSE_LOOK, Flight, flightMedal, formatTime, SAMPLE_RATE } from './flight.js';
import { Raceway } from './raceway.js';
import { clamp, lerp } from './util.js';

const $ = id => document.getElementById(id);

export class SkyRun {
  constructor(renderer, sound, toggleSound) {
    this.renderer = renderer;
    this.sound = sound;
    this.score = new FlightScore(sound);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, 1, .2, 900);
    this.camera.layers.enable(1);
    this.sky = this.scene.background = paintSky();
    this.scene.add(new THREE.HemisphereLight(0xffeeee, 0x9982ff, 1.64));
    const sun = new THREE.DirectionalLight(0xffedc8, 2.45);
    sun.position.set(-4, 7, 1);
    const rim = new THREE.DirectionalLight(0xff8b66, 3.2);
    rim.position.set(3, 2, -5);
    this.scene.add(sun, rim);
    const { craft, jets } = makeKite();
    this.craft = craft;
    this.jets = jets;
    this.scene.add(craft);
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.time = 0;
    this.target = new THREE.Vector3();
    this.ghost = craft.clone();
    const hologram = new THREE.MeshBasicMaterial({ color: 0x73ffff, transparent: true, opacity: .28, depthWrite: false });
    this.ghost.traverse(child => {
      if (child.isLine) child.visible = false;
      else if (child.isMesh) child.material = hologram;
    });
    this.ghost.scale.setScalar(.65);
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.mode = 'title';
    this.bind(toggleSound);
  }

  bind(toggleSound) {
    this.keys = new Set();
    this.panel = $('flight').querySelector('.race-menu');
    this.hud = $('flight').querySelector('.telemetry');
    this.best = COURSES.map((_, i) => {
      try {
        const data = JSON.parse(localStorage.getItem('solistation-kite-v1-' + i));
        if (data?.time > 0 && Number.isFinite(data.time) && Array.isArray(data.samples)
          && data.samples.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) return data;
      } catch { /* storage unavailable */ }
      return null;
    });
    COURSES.forEach((course, i) => {
      const btn = document.createElement('button');
      btn.className = 'launch' + (i ? '' : ' accent');
      btn.onclick = () => this.start(i);
      $('courses').append(btn);
    });
    $('titleRun').onclick = () => this.show('select');
    $('exitRun').onclick = () => this.show('title');
    $('routes').onclick = () => this.show('select');
    $('raceSound').onclick = () => {
      toggleSound();
      this.syncSound();
    };
    $('hold').onclick = () => this.pause();
    $('resumeRun').onclick = () => this.show('race');
    $('retry').onclick = () => this.start(this.index);

    window.addEventListener('keydown', e => {
      if (this.mode === 'title') return;
      if (e.code === 'KeyM' && !e.repeat) {
        $('raceSound').click();
      } else if (e.code === 'Escape' && !e.repeat) {
        if (this.mode === 'race') this.pause();
        else this.show(this.mode === 'paused' ? 'race' : 'title');
      } else if (this.mode === 'race') {
        e.preventDefault();
        this.keys.add(e.code);
        if (e.code === 'KeyR' && !e.repeat) this.start(this.index);
      } else if (e.code.startsWith('Arrow')) {
        e.preventDefault();
        this.focusStep(['ArrowUp','ArrowLeft'].includes(e.code) ? -1 : 1);
      }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.pause());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    const flight = $('flight');
    flight.addEventListener('pointerdown', e => {
      if (this.mode !== 'race' || e.target === $('hold')) return;
      flight.setPointerCapture(e.pointerId);
      if (e.target === $('burn')) this.burn = e.pointerId;
      else this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    });
    flight.addEventListener('pointermove', e => {
      if (e.pointerId !== this.drag?.id) return;
      this.drag.dx = clamp((e.clientX - this.drag.x) / 46, -1, 1);
      this.drag.dy = clamp((this.drag.y - e.clientY) / 46, -1, 1);
    });
    flight.addEventListener('lostpointercapture', e => {
      if (e.pointerId === this.drag?.id) this.drag = null;
      if (e.pointerId === this.burn) this.burn = null;
    });
  }

  syncSound() {
    $('raceSound').textContent = this.sound.muted ? 'Sound off' : 'Sound on';
    $('raceSound').setAttribute('aria-pressed', String(!this.sound.muted));
  }

  focusStep(dir) {
    const buttons = [...this.panel.querySelectorAll('button')].filter(b => b.offsetParent);
    const index = buttons.indexOf(document.activeElement);
    buttons[(index + buttons.length + dir) % buttons.length]?.focus();
  }

  gamepad(x, y, boost, pressed, step) {
    this.pad = { x, y, boost };
    if (this.mode === 'race') {
      if (pressed(9)) this.pause();
    } else if (pressed(1)) this.show(this.mode === 'paused' ? 'race' : 'title');
    else if (step) this.focusStep(step);
    else if (pressed(0) && this.panel.contains(document.activeElement)) document.activeElement.click();
  }

  pause() {
    if (this.mode === 'race') this.show('paused');
  }

  show(mode) {
    this.mode = mode;
    if (mode !== 'race') this.score.update(false);
    this.keys.clear();
    this.drag = this.burn = this.pad = null;
    const title = mode === 'title', select = mode === 'select', paused = mode === 'paused';
    document.body.classList.toggle('racing', !title);
    $('flight').hidden = title;
    this.hud.hidden = mode !== 'race';
    this.panel.hidden = !this.hud.hidden;
    if (title || select) {
      this.run = null;
      if (this.track) this.track.root.visible = false;
      this.ghost.visible = false;
      this.scene.fog = null;
      this.tintSky(0);
      this.camera.rotation.set(0, 0, 0);
      this.camera.fov = 46;
    }
    if (title) { $('titleRun').focus(); return; }
    if (!this.panel.hidden) {
      this.syncSound();
      $('courses').hidden = !select;
      $('medalReport').hidden = select;
      $('resumeRun').hidden = !paused;
      $('retry').hidden = $('routes').hidden = select;
      $('retry').textContent = paused ? 'Restart' : 'Fly again';
      $('retry').classList.toggle('accent', mode === 'finish');
      $('raceTitle').textContent = select ? 'Sky Run' : paused ? 'Paused' : 'Finish';
      if (select) {
        const input = matchMedia('(pointer: coarse)').matches ? 'Drag to steer. Hold BOOST to accelerate.'
          : 'Steer with WASD or arrows and boost with Space. On gamepad, use the left stick and A.';
        $('summary').textContent = input + ' Hit inner rings to refuel faster. Each miss adds 3 seconds to the clock.';
        COURSES.forEach((c, i) => {
          const best = this.best[i];
          const btn = $('courses').children[i];
          const label = document.createElement('span');
          const medal = flightMedal(c, best?.time);
          label.textContent = best ? (medal ? medal.name.toUpperCase() + ' · ' : '') + formatTime(best.time)
            : c.points.length + ' GATES';
          btn.replaceChildren(c.name, label);
        });
      } else this.showReport();
      document.activeElement.blur();
      this.focusStep(1);
    } else document.activeElement.blur();
  }

  showReport() {
    const r = this.run;
    const best = this.best[this.index];
    const headline = document.createElement('b');
    headline.textContent = r.course.name + ' · ' + formatTime(r.time);
    if (r.finished) headline.textContent += this.record ? ' · Personal best' : ' · Best ' + formatTime(best.time);
    $('summary').replaceChildren(headline, r.hits + '/' + r.gates.length + ' gates cleared · ' + r.perfect + ' perfect · +' + r.penalty + 's');
    if (r.missed.length) {
      const misses = document.createElement('div');
      misses.textContent = (r.missed.length === 1 ? 'Missed gate ' : 'Missed gates ') + r.missed.join(', ');
      $('summary').append(misses);
    }

    const time = r.projectedTime;
    const medal = flightMedal(r.course, time);
    const { medals } = r.course;
    $('targets').replaceChildren(...medals.map(target => {
      const cell = document.createElement('div');
      cell.dataset.medal = target.name;
      cell.classList.toggle('active', target === medal);
      const limit = document.createElement('b');
      limit.textContent = target.limit + 's';
      cell.append(target.name, limit);
      return cell;
    }));
    const note = $('medalNote');
    if (!r.finished) {
      note.textContent = time == null ? 'Cross the first gate to see your pace.'
        : 'Projected finish ' + formatTime(time) + (medal ? ' · ' + medal.name + ' pace' : ' · Outside medals');
      return;
    }
    note.textContent = medal ? medal.name + ' earned' : 'No medal';
    const next = medal ? medals[medals.indexOf(medal) - 1] : medals.at(-1);
    if (next) {
      const gap = Math.round(time * 1000) - next.limit * 1000;
      note.textContent += ' · ' + (gap / 1000).toFixed(3) + 's to ' + next.name;
    }
  }

  tintSky(index) {
    if (this.tint === index) return;
    this.tint = index;
    if (this.scene.background !== this.sky) this.scene.background.dispose();
    const filter = COURSE_LOOK[index]?.tint;
    if (!index || !filter) {
      this.scene.background = this.sky;
      return;
    }
    const image = this.sky.image;
    const copy = document.createElement('canvas');
    copy.width = image.width;
    copy.height = image.height;
    const ctx = copy.getContext('2d');
    ctx.filter = filter;
    ctx.drawImage(image, 0, 0);
    this.scene.background = new THREE.CanvasTexture(copy);
    this.scene.background.colorSpace = THREE.SRGBColorSpace;
  }

  start(index) {
    this.track ??= new Raceway(this.scene);
    const look = COURSE_LOOK[index] ?? COURSE_LOOK[0];
    this.track.setCourse(index, look.canyon);
    this.track.root.visible = true;
    this.tintSky(index);
    this.scene.fog = new THREE.Fog(look.fog ?? 0xffab99, 52, 362);
    this.run = new Flight(index);
    this.index = index;
    this.countdown = 2.4;
    this.feedback = 0;
    this.remainder = 0;
    this.show('race');
    $('route').textContent = this.run.course.name.toUpperCase();
    this.updatePace();
    this.sound.play('chime');
  }

  updatePace() {
    const r = this.run;
    const medal = flightMedal(r.course, r.projectedTime);
    const pace = $('medalPace');
    const label = !r.next ? 'Gold ≤ ' + r.course.medals[0].limit + 's' : medal ? medal.name + ' pace' : 'Off pace';
    if (pace.textContent === label) return;
    pace.textContent = label;
    pace.dataset.medal = medal?.name ?? '';
  }

  advance(dt) {
    const r = this.run;
    this.score.update(this.countdown <= 0);
    this.feedback -= dt;
    if (this.countdown > 0) {
      this.countdown -= dt;
      $('cue').textContent = this.countdown > 0 ? Math.ceil(this.countdown / .8) : 'GO';
      this.feedback = .52;
      return;
    }
    const key = (...codes) => codes.some(code => this.keys.has(code)) ? 1 : 0;
    const x = this.drag?.dx || this.pad?.x || key('ArrowRight','KeyD') - key('ArrowLeft','KeyA');
    const y = this.drag?.dy || this.pad?.y || key('ArrowUp','KeyW') - key('ArrowDown','KeyS');
    const boost = Boolean(this.burn != null || this.pad?.boost || key('Space','ShiftLeft','ShiftRight'));
    this.remainder += dt;
    while (this.remainder >= 1 / 120 && !r.finished) {
      this.remainder -= 1 / 120;
      const result = r.step(1 / 120, x, y, boost);
      if (!result) continue;
      $('cue').textContent = result === 'miss' ? 'MISS  +3s' : result === 'perfect' ? 'PERFECT' : 'CLEAR';
      if (r.chain > 1) $('cue').textContent += '  ×' + r.chain;
      this.feedback = .7;
      this.sound.play(result === 'miss' ? 'alert' : result === 'perfect' ? 'gate' : 'chime');
    }
    if (this.feedback <= 0) $('cue').textContent = '';
    this.updatePace();
    if (r.finished) {
      this.record = !this.best[this.index] || r.time < this.best[this.index].time;
      if (this.record) {
        const data = { time: r.time, samples: r.samples };
        this.best[this.index] = data;
        try { localStorage.setItem('solistation-kite-v1-' + this.index, JSON.stringify(data)); } catch { /* session only */ }
      }
      this.show('finish');
      this.sound.play('chapterComplete');
    }
  }

  fly(dt) {
    if (this.mode === 'race') this.advance(dt);
    const { run: r, craft, jets, camera, ghost } = this;
    this.track.update(r);
    craft.scale.setScalar(.65);
    craft.position.set(r.x, r.y, 0);
    craft.rotation.set(r.vy * .012, -r.vx * .008, -r.vx * .021, 'YXZ');
    jets.scale.z = (r.boosting ? 2.2 : .95) + .065 * Math.sin(r.elapsed * 34);
    const samples = this.best[this.index]?.samples;
    const frame = r.elapsed * SAMPLE_RATE, i = Math.floor(frame);
    ghost.visible = false;
    if (samples?.[i + 1] && !r.finished) {
      const [x, y, d] = samples[i].map((a, j) => lerp(a, samples[i + 1][j], frame - i));
      ghost.position.set(x, y, r.d - d);
      ghost.visible = ghost.position.distanceTo(craft.position) > 3;
    }
    const zoom = Math.min(1, camera.aspect / 1.25);
    camera.position.set(r.x * .9, r.y * .9 + 4.9 / zoom, 16 / zoom);
    camera.rotation.set(-.074, 0, this.reduced.matches ? 0 : -r.vx * .002);
    camera.fov = 59 + (this.reduced.matches ? 0 : 12 * (r.speed / r.course.speed - 1));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const gate = r.gates[r.next];
    if (gate) {
      const v = this.target.set(gate.x, gate.y, r.d - gate.d).project(camera);
      const arrow = $('bearing');
      arrow.hidden = Math.abs(v.x) < .88 && Math.abs(v.y) < .8;
      if (!arrow.hidden) {
        arrow.style.left = clamp(50 + v.x * 50, 7, 93) + '%';
        arrow.style.top = clamp(50 - v.y * 50, 14, 86) + '%';
        arrow.style.transform = 'translate(-50%, -50%) rotate(' + Math.atan2(-v.y, v.x * camera.aspect) + 'rad)';
      }
    }
    $('clock').textContent = formatTime(r.time);
    $('gates').textContent = r.hits + ' / ' + r.gates.length;
    $('nextGate').textContent = r.finished ? '' : 'NEXT ' + (r.next + 1);
    $('velocity').textContent = Math.round(r.speed);
    $('fuel').style.transform = 'scaleX(' + r.charge + ')';
  }

  render(dt) {
    const { scene, camera, renderer } = this;
    const aspect = innerWidth / innerHeight;
    camera.aspect = aspect;
    const sky = scene.background;
    const u = Math.min(1, aspect * sky.image.height / sky.image.width);
    const v = Math.min(1, sky.image.width / sky.image.height / aspect);
    sky.repeat.set(u, v);
    sky.offset.set((1 - u) * (aspect < 1 ? .74 : .5), (1 - v) * .5);
    if (this.run) {
      sky.offset.x -= this.run.x * Math.min(.0006, (1 - u) / 60);
      this.fly(dt);
    }
    else this.preview(dt, aspect);
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }

  preview(dt, aspect) {
    const { camera, craft } = this;
    this.time += this.reduced.matches ? 0 : dt;
    const t = this.time;
    const portrait = aspect < 1;
    camera.position.set(0, 0, 26);
    const height = 2 * 26 * Math.tan(camera.fov * Math.PI / 360);
    craft.scale.setScalar(height * Math.min(aspect * (portrait ? .067 : .037), .087));
    craft.position.set(portrait ? 0 : height * aspect * .195, height * (portrait ? .16 : -.046) + .24 * Math.sin(t * 1.3), 0);
    craft.rotation.set(-.24 + .05 * Math.sin(t), 2.24 + .10 * Math.cos(.47 * t), .5 + .12 * Math.sin(t * .72), 'YXZ');
    this.jets.scale.z = 1.35 + .045 * Math.sin(t * 21);
    camera.updateProjectionMatrix();
  }
}
