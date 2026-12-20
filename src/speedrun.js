import * as THREE from 'three';
import { ROOM, DOOR, AIRLOCK } from './room.js';
import { HALL } from './hallway.js';
import { POD } from './annex.js';
import { ORBIT, DECK, ZONES } from './starship.js';
import { PAD, LANDMARK_EXCLUSIONS, groundHeight } from './outside.js';
import { CRYSTAL_HZ } from './codex.js';
import { CALIBRATION_ROUNDS } from './toys.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

function yawPitchTo(fromPos, toPos) {
  const dx = toPos.x - fromPos.x;
  const dy = toPos.y - fromPos.y;
  const dz = toPos.z - fromPos.z;
  const horiz = Math.hypot(dx, dz) || 1e-6;
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.max(-1.42, Math.min(1.42, Math.atan2(dy, horiz)));
  return { yaw, pitch };
}

function getItemPos(item, out) {
  if (typeof item.pos === 'function') return out.copy(item.pos());
  return out.copy(item.pos);
}

// Create optional live on-screen speedrun HUD when running visibly in the browser.
function createOverlay() {
  const existing = document.getElementById('speedrunHud');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.id = 'speedrunHud';
  Object.assign(el.style, {
    position: 'fixed',
    right: '14px',
    bottom: '56px',
    width: '340px',
    maxHeight: '62vh',
    overflowY: 'auto',
    padding: '12px 14px',
    borderRadius: '10px',
    background: 'rgba(16, 13, 26, 0.88)',
    border: '1px solid rgba(127, 227, 200, 0.45)',
    color: '#ece7f2',
    font: '12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace',
    zIndex: '9999',
    boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
    pointerEvents: 'auto',
  });
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-weight:700;color:#8ef4ff">
    <span>SOLISTATION SPEEDRUN</span><span id="srSummary">RUNNING…</span>
  </div><div id="srList"></div>`;
  document.body.appendChild(el);
  return {
    el,
    summary: el.querySelector('#srSummary'),
    list: el.querySelector('#srList'),
    add(check) {
      const row = document.createElement('div');
      row.style.color = check.ok ? '#8ef4c8' : '#ff8a9e';
      row.style.marginBottom = '2px';
      row.textContent = `${check.ok ? '✓' : '✗'} ${check.name}${check.detail ? ` — ${check.detail}` : ''}`;
      this.list.appendChild(row);
      this.el.scrollTop = this.el.scrollHeight;
    },
    finish(passed, failed, ms) {
      this.summary.textContent = `${passed}/${passed + failed} PASS (${(ms / 1000).toFixed(1)}s)`;
      this.summary.style.color = failed ? '#ff8a9e' : '#8ef4c8';
    },
  };
}

/**
 * Full-world automated speedrun verifier.
 * Walks through every connected room/corridor/stairwell using real Controls collision,
 * tests every travel mode (transit pads, rover, shuttle flight + docking, fast travel,
 * outside view), and aims at & triggers every interactable in the game.
 */
// Every live and static screen must have clear space in front of it: cast short
// rays off a spread of points on each screen triangle and report any other
// visible geometry within `clearance` metres (props clipping through monitors,
// wall dressing hidden behind pipes, and so on).
function auditScreenClearance(scene, screens, mats, { clearance = 0.5, skip = [] } = {}) {
  const screenMats = new Map();
  for (const [key, v] of Object.entries(screens || {})) if (v?.material) screenMats.set(v.material, key);
  (mats?.screens || []).forEach((m, i) => { if (!screenMats.has(m)) screenMats.set(m, `static${i}`); });
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position) meshes.push(o); });
  // moving parts (sliding doors carry little signs) retract behind frames by design
  const skipped = new Set();
  for (const root of skip) root?.traverse?.((o) => skipped.add(o));
  const ray = new THREE.Raycaster();
  ray.layers.enableAll();
  ray.far = clearance;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), p = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const q = new THREE.Vector3(), back = new THREE.Vector3();
  // dense barycentric grid (~7 cm apart on a 1 m screen) so thin slabs cannot slip between samples
  const samples = [];
  const N = 12;
  for (let i = 0; i < N; i++) for (let j = 0; i + j < N - 1; j++) samples.push([(i + 0.33) / N, (j + 0.33) / N]);
  const boxes = new Map(meshes.map((o) => {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    return [o, o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)];
  }));
  const reach = new THREE.Box3();
  const solid = (hit, self) => hit.object !== self && hit.object.visible !== false && hit.object.material?.visible !== false
    && !(hit.object.material?.transparent && (hit.object.material.opacity ?? 1) < 0.25);
  const problems = [];
  let screenTris = 0;
  for (const m of meshes) {
    const mats_ = Array.isArray(m.material) ? m.material : [m.material];
    const { index, attributes: { position } } = m.geometry;
    const total = index ? index.count : position.count;
    const groups = m.geometry.groups.length ? m.geometry.groups : [{ start: 0, count: total, materialIndex: 0 }];
    for (const g of groups) {
      const key = screenMats.get(mats_[g.materialIndex ?? 0]);
      if (!key || skipped.has(m)) continue;
      for (let t = g.start; t < g.start + g.count; t += 3) {
        const vi = (k) => (index ? index.getX(t + k) : t + k);
        a.fromBufferAttribute(position, vi(0)).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(position, vi(1)).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(position, vi(2)).applyMatrix4(m.matrixWorld);
        n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).normalize();
        screenTris++;
        reach.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c).expandByScalar(clearance);
        const near = meshes.filter((o) => o !== m && boxes.get(o).intersectsBox(reach));
        if (!near.length) continue;
        for (const [u, v] of samples) {
          p.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v).addScaledVector(n, 0.004);
          // Look out from the screen, then back in from `clearance` away: a ray that starts
          // inside a prop poking through the screen only meets back faces, which are culled.
          ray.set(p, n);
          ray.far = clearance;
          let hit = ray.intersectObjects(near, false).find((h) => solid(h, m));
          if (!hit) {
            ray.set(q.copy(p).addScaledVector(n, clearance), back.copy(n).negate());
            ray.far = clearance - 0.002;
            hit = ray.intersectObjects(near, false).find((h) => solid(h, m));
            if (hit) hit = { ...hit, distance: clearance - hit.distance };
          }
          if (hit) {
            const at = hit.point.toArray().map((x) => x.toFixed(2)).join(', ');
            const col = hit.object.material?.color ? ` by #${hit.object.material.color.getHexString()}` : '';
            problems.push(`${key} facing (${n.toArray().map((x) => x.toFixed(1)).join(', ')}) blocked ${hit.distance.toFixed(2)} m out at (${at})${col}`);
            break;
          }
        }
      }
    }
  }
  return { screenTris, problems };
}

export async function runSpeedrun(ctx, { fast = true, overlay = false } = {}) {
  const {
    scene, mats, screens,
    controls, camera, starship, room, pod, ship, rover, shuttle, sound,
    outside, space, interactables, life, codex, ui,
    missions, orbs, circuit, finale, synth, echoShards, bell, eva,
    goTo, actionFor, triggerRadarPulse, toggleOutsideView, leaveVehicle,
    capturePhoto, getPhotoCount,
    setRealm, tickWorld, isFading, resetExpedition, stopLoop, restartLoop,
  } = ctx;

  const hud = overlay ? createOverlay() : null;
  const started = performance.now();
  const checks = [];
  const interactedIds = new Set();
  const visitedZones = new Set();

  function record(name, ok, detail = '') {
    const entry = { name, ok: Boolean(ok), detail };
    checks.push(entry);
    if (hud) hud.add(entry);
    return entry.ok;
  }

  // Spin the real AudioContext up and wait for it to reach 'running' before the
  // audio checks drive the genuine update()/play() paths: the browser resumes
  // the context asynchronously, so an immediate drive races the resume and
  // intermittently reports a dead pad/hum. Bounded, so a headless machine that
  // never resumes fails the check with its own detail instead of hanging.
  async function ensureAudioRunning() {
    sound?.unlock?.();
    for (let i = 0; i < 150 && sound?.ctx?.state !== 'running'; i++) await nextFrame();
  }

  // Advance simulation + doors + starship culling + interactables by dt.
  function simStep(dt) {
    tickWorld(dt);
  }

  // In fast mode the fade is stepped by hand, so it is bounded by step count and
  // not by the clock: a software-rendered CI frame can take over a second.
  async function waitFadeClear(maxMs = 6000) {
    const t0 = performance.now();
    let steps = 0;
    while (isFading()) {
      if (fast) simStep(0.05);
      await nextFrame();
      steps++;
      if (fast ? steps > 200 : performance.now() - t0 > maxMs) throw new Error('Fade did not clear in time');
    }
    simStep(0.02);
    await nextFrame();
  }

  // Real physical walking along a sequence of [x, z] waypoints using Controls + KeyW!
  // Never bypasses Controls._free — any invisible wall or floor gap causes a stall failure.
  async function walkRoute(name, waypoints, { expectZone = null, tol = 0.55, maxStepsPerLeg = 450 } = {}) {
    if (controls.mode !== 'walk') controls.setMode('walk');
    controls.resetInput();
    controls.hurry = true;

    const dt = 0.04;
    let totalDist = 0;

    for (let i = 0; i < waypoints.length; i++) {
      const [tx, tz] = waypoints[i];
      let stalled = 0;
      let reached = false;
      let prevX = controls.pos.x;
      let prevZ = controls.pos.z;

      for (let step = 0; step < maxStepsPerLeg; step++) {
        const dx = tx - controls.pos.x;
        const dz = tz - controls.pos.z;
        const dist = Math.hypot(dx, dz);
        visitedZones.add(controls.zone);

        if (dist <= tol) {
          reached = true;
          break;
        }

        // Aim directly toward waypoint and hold W
        controls.yaw = Math.atan2(-dx, -dz);
        controls.pitch = 0;
        controls.keys.add('KeyW');
        simStep(dt);

        const moved = Math.hypot(controls.pos.x - prevX, controls.pos.z - prevZ);
        totalDist += moved;
        prevX = controls.pos.x;
        prevZ = controls.pos.z;

        if (moved < 0.005) {
          stalled++;
          if (stalled >= 18) break;
        } else {
          stalled = 0;
        }

        if (!fast && step % 2 === 0) await nextFrame();
      }

      controls.keys.delete('KeyW');
      if (!reached) {
        controls.hurry = false;
        controls.vel.set(0, 0, 0);
        const p = controls.pos;
        record(
          name,
          false,
          `blocked at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) in zone "${controls.zone}" heading to (${tx.toFixed(2)}, ${tz.toFixed(2)})`,
        );
        return false;
      }
    }

    controls.hurry = false;
    controls.vel.set(0, 0, 0);
    simStep(0.02);
    visitedZones.add(controls.zone);
    await nextFrame();

    if (expectZone && controls.zone !== expectZone) {
      record(name, false, `reached end but zone="${controls.zone}" (expected "${expectZone}")`);
      return false;
    }
    record(name, true, `${totalDist.toFixed(1)}m · zone=${controls.zone}`);
    return true;
  }

  // Aim the live camera at a registered interactable, verify Interactables selects it, and trigger it.
  // `expectCue` additionally asserts the real sound.play() path fires that cue.
  async function interactWith(id, { verify = null, label = null, expectCue = null } = {}) {
    const name = label || `Interact: ${id}`;
    const item = interactables.items.find((it) => it.id === id);
    if (!item) {
      record(name, false, 'interactable not registered');
      return false;
    }
    const target = getItemPos(item, new THREE.Vector3());
    const eye = camera.position.clone();
    const { yaw, pitch } = yawPitchTo(eye, target);

    if (controls.mode === 'walk') {
      controls.yaw = yaw;
      controls.pitch = pitch;
      simStep(0.016);
    } else {
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      interactables.update(0.016, performance.now() / 1000, camera, {
        mode: controls.mode,
        aboard: camera.position.y > 2000,
        visibleZones: starship.visibleZones,
      });
    }

    const active = interactables.active;
    if (!active || active.id !== id) {
      const dist = eye.distanceTo(target);
      record(
        name,
        false,
        `not targeted (active=${active ? active.id : 'none'}, dist=${dist.toFixed(2)}m, maxDist=${item.maxDist ?? 4.2}m, mode=${controls.mode}, zone=${controls.zone})`,
      );
      return false;
    }

    let cueFailure = null;
    let triggered = false;
    if (expectCue && sound && typeof sound.play === 'function') {
      const played = [];
      let pristine = false;
      try {
        await ensureAudioRunning();
        const orig = sound.play;
        sound.play = (n, o) => { played.push(n); return orig.call(sound, n, o); };
        pristine = true;
        triggered = interactables.triggerActive();
        if (!played.includes(expectCue)) {
          cueFailure = `cue ${expectCue} not played (played: ${played.join(', ') || 'none'})`;
        }
      } finally {
        if (pristine) delete sound.play;
      }
    } else {
      triggered = interactables.triggerActive();
    }
    simStep(0.02);
    await nextFrame();

    if (cueFailure) {
      record(name, false, cueFailure);
      return false;
    }
    if (!triggered) {
      record(name, false, 'triggerActive returned false');
      return false;
    }
    if (verify) {
      const res = verify();
      if (res !== true) {
        record(name, false, typeof res === 'string' ? res : 'post-interaction verification failed');
        return false;
      }
    }
    interactedIds.add(id);
    record(name, true, active.action || 'OK');
    return true;
  }

  // Walk close enough to a dynamic moving target (like a drone) inside the current zone and interact.
  async function greetDrone(droneId) {
    const d = life.drones.find((x) => x.id === droneId);
    if (!d) {
      record(`Interact: drone-${droneId}`, false, 'drone missing');
      return false;
    }
    // Stand 2.0m away on an open spot (prefer current side toward drone)
    const target = d.worldPos.clone();
    const dx = target.x - controls.pos.x;
    const dz = target.z - controls.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 4.8) {
      const ratio = (dist - 2.2) / dist;
      await walkRoute(`Approach ${d.name}`, [[controls.pos.x + dx * ratio, controls.pos.z + dz * ratio]], { tol: 0.9 });
    }
    return interactWith(`drone-${droneId}`, {
      verify: () => d.greetT > 0 || 'drone did not react',
    });
  }

  try {
    // =========================================================================
    // 0. STRUCTURAL INVARIANTS (Catch unbounded cross-realm obstacles immediately)
    // =========================================================================
    const unbounded = controls.obstacles.filter((o) => o.y0 === undefined || o.y1 === undefined);
    record(
      'Invariant: all obstacles have vertical (y0/y1) bounds',
      unbounded.length === 0,
      unbounded.length ? `${unbounded.length} obstacle(s) missing y0/y1` : `${controls.obstacles.length} bounded obstacles`,
    );

    // The Indigo Giant hangs in the camera-following sky rig (not surfaceVista,
    // which fades out in orbit), so it reads identically from Serath, the belt
    // and orbit. A regression here would only be caught by a human staring at
    // the sky — assert the wiring instead.
    const giant = life?.cosmicSky?.giant;
    record(
      'World: Indigo Giant hangs in the sky rig',
      Boolean(giant)
        && giant.group.visible
        && giant.group.parent === outside.skyRig
        && Boolean(giant.mesh && giant.mesh.visible && giant.mesh.parent === giant.group)
        && Boolean(giant.ring && giant.ring.visible),
      giant ? `group@(${giant.group.position.x.toFixed(0)}, ${giant.group.position.y.toFixed(1)}, ${giant.group.position.z.toFixed(0)}) r=${giant.radius.toFixed(0)}` : 'missing',
    );

    // The Lantern Dwarf hangs in the same camera-following sky rig — a faint
    // ember beacon in the western sky, distinct in size and hue from the twin
    // moon and the Indigo Giant. A regression here would only be caught by a
    // human staring at the sky — assert the wiring instead.
    const lantern = life?.cosmicSky?.lantern;
    record(
      'World: Lantern Dwarf hangs in the sky rig',
      Boolean(lantern)
        && lantern.group.visible
        && lantern.group.parent === outside.skyRig
        && Boolean(lantern.mesh && lantern.mesh.visible && lantern.mesh.parent === lantern.group)
        && lantern.radius < 40,
      lantern ? `group@(${lantern.group.position.x.toFixed(0)}, ${lantern.group.position.y.toFixed(1)}, ${lantern.group.position.z.toFixed(0)}) r=${lantern.radius.toFixed(0)}` : 'missing',
    );

    // Audio: sky shimmers and landmark hums are lazy voices. With nothing in
    // range only the static beds run; an engaged hum builds its own nodes,
    // and once silent past its grace it stops and disconnects them.
    try {
      await ensureAudioRunning();
      const idleUpdate = (extra = {}) => sound?.update?.({ zone: 'bay', camera, spaceMix: 0, ...extra });
      // Retirement runs on the audio clock, so bound the wait by audio time
      // (plus a frame cap), not by wall-clock render speed.
      const settle = async (done) => {
        const t0 = sound?.ctx?.currentTime ?? 0;
        for (let i = 0; i < 900 && (sound?.ctx?.currentTime ?? Infinity) - t0 < 3; i++) {
          idleUpdate();
          if (done()) return true;
          await nextFrame();
        }
        idleUpdate();
        return done();
      };
      const idleOk = await settle(() => (sound?.ambientStats?.().voices.length ?? 1) === 0);
      const idle = sound?.ambientStats?.();
      record(
        'Audio: idle ambient voices stay unbuilt',
        Boolean(idleOk && idle && idle.oscillators <= 20 && idle.panners <= 2),
        idle ? `oscillators=${idle.oscillators} · panners=${idle.panners} · voices=${idle.voices.join(',') || 'none'}` : 'no stats',
      );
      idleUpdate({ landmarks: { gate: { x: 0, y: 2, z: 0, active: true, dist: 8 } } });
      const engaged = sound?.ambientStats?.();
      record(
        'Audio: engaged landmark hum builds its voice',
        Boolean(engaged?.voices.includes('gate') && engaged.panners === idle.panners + 1 && sound?.gateHum),
        engaged ? `voices=${engaged.voices.join(',')} · panners=${engaged.panners}` : 'no stats',
      );
      const retired = await settle(() => !sound?.ambientStats?.().voices.includes('gate'));
      record(
        'Audio: silent landmark hum retires its voice',
        retired && !sound?.gateHum,
        retired ? 'stopped and disconnected' : `voices=${sound?.ambientStats?.().voices.join(',')}`,
      );
    } catch (err) {
      record('Audio: ambient voice lifecycle never throws', false, String(err?.message || err));
    }

    // Audio: the Lantern Dwarf's ember glimmer engages through the real
    // sound.update path at dusk and fades as the sun climbs back — a derived
    // state from the sun, like the cavity's resonance, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        lantern: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.lanternHum;
      record(
        'Audio: Lantern Dwarf glimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.04),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'glimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        lantern: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Lantern Dwarf glimmer fades as the sun climbs',
        !sound?.lanternHum,
        sound?.lanternHum ? 'glimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Lantern Dwarf glimmer never throws', false, String(err?.message || err));
    }

    // The Frostmere hangs in the same camera-following sky rig — a pale frost
    // world in the low eastern sky, distinct in size and hue from the twin
    // moon, the Indigo Giant and the Lantern Dwarf. A regression here would
    // only be caught by a human staring at the sky — assert the wiring instead.
    const frost = life?.cosmicSky?.frostmere;
    record(
      'World: Frostmere hangs in the sky rig',
      Boolean(frost)
        && frost.group.visible
        && frost.group.parent === outside.skyRig
        && Boolean(frost.mesh && frost.mesh.visible && frost.mesh.parent === frost.group)
        && frost.radius < 30,
      frost ? `group@(${frost.group.position.x.toFixed(0)}, ${frost.group.position.y.toFixed(1)}, ${frost.group.position.z.toFixed(0)}) r=${frost.radius.toFixed(0)}` : 'missing',
    );

    // Audio: the Frostmere's cold shimmer engages through the real sound.update
    // path at dusk and fades as the sun climbs back — a derived state from the
    // sun, like the Lantern Dwarf's glimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        frost: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.frostHum;
      record(
        'Audio: Frostmere cold shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.035),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        frost: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Frostmere cold shimmer fades as the sun climbs',
        !sound?.frostHum,
        sound?.frostHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Frostmere cold shimmer never throws', false, String(err?.message || err));
    }

    // The Saltmere hangs in the same camera-following sky rig — a wide, pale
    // salt world in the low sky, distinct in size and hue from the twin moon,
    // the Indigo Giant, the Lantern Dwarf and the Frostmere. A regression here
    // would only be caught by a human staring at the sky — assert the wiring.
    const salt = life?.cosmicSky?.saltmere;
    record(
      'World: Saltmere hangs in the sky rig',
      Boolean(salt)
        && salt.group.visible
        && salt.group.parent === outside.skyRig
        && Boolean(salt.mesh && salt.mesh.visible && salt.mesh.parent === salt.group)
        && salt.radius < 40,
      salt ? `group@(${salt.group.position.x.toFixed(0)}, ${salt.group.position.y.toFixed(1)}, ${salt.group.position.z.toFixed(0)}) r=${salt.radius.toFixed(0)}` : 'missing',
    );

    // Audio: the Saltmere's wide shimmer engages through the real sound.update
    // path at dusk and fades as the sun climbs back — a derived state from the
    // sun, like the Frostmere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        salt: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.saltHum;
      record(
        'Audio: Saltmere wide shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.032),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        salt: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Saltmere wide shimmer fades as the sun climbs',
        !sound?.saltHum,
        sound?.saltHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Saltmere wide shimmer never throws', false, String(err?.message || err));
    }

    // The Dunemere hangs in the same camera-following sky rig — a wide, ochre
    // pan in the low center sky, distinct in size and hue from the twin moon,
    // the Indigo Giant, the Lantern Dwarf, the Frostmere and the Saltmere. A
    // regression here would only be caught by a human staring at the sky —
    // assert the wiring instead.
    const dune = life?.cosmicSky?.dunemere;
    record(
      'World: Dunemere hangs in the sky rig',
      Boolean(dune)
        && dune.group.visible
        && dune.group.parent === outside.skyRig
        && Boolean(dune.mesh && dune.mesh.visible && dune.mesh.parent === dune.group)
        && dune.radius < 40,
      dune ? `group@(${dune.group.position.x.toFixed(0)}, ${dune.group.position.y.toFixed(1)}, ${dune.group.position.z.toFixed(0)}) r=${dune.radius.toFixed(0)}` : 'missing',
    );

    // Audio: the Dunemere's warm dry shimmer engages through the real
    // sound.update path at dusk and fades as the sun climbs back — a derived
    // state from the sun, like the Saltmere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        dune: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.duneHum;
      record(
        'Audio: Dunemere warm shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        dune: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Dunemere warm shimmer fades as the sun climbs',
        !sound?.duneHum,
        sound?.duneHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Dunemere warm shimmer never throws', false, String(err?.message || err));
    }

    // The Riftmere hangs in the same camera-following sky rig — a wide, dark
    // rift world in the eastern low sky, distinct in size and hue from the twin
    // moon, the Indigo Giant, the Lantern Dwarf, the Frostmere, the Saltmere
    // and the Dunemere. A regression here would only be caught by a human
    // staring at the sky — assert the wiring instead.
    const rift = life?.cosmicSky?.riftmere;
    record(
      'World: Riftmere hangs in the sky rig',
      Boolean(rift)
        && rift.group.visible
        && rift.group.parent === outside.skyRig
        && Boolean(rift.mesh && rift.mesh.visible && rift.mesh.parent === rift.group)
        && rift.radius < 40,
      rift ? `group@(${rift.group.position.x.toFixed(0)}, ${rift.group.position.y.toFixed(1)}, ${rift.group.position.z.toFixed(0)}) r=${rift.radius.toFixed(0)}` : 'missing',
    );

    // Audio: the Riftmere's deep ember shimmer engages through the real
    // sound.update path at dusk and fades as the sun climbs back — a derived
    // state from the sun, like the Dunemere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        rift: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.riftHum;
      record(
        'Audio: Riftmere ember shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        rift: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Riftmere ember shimmer fades as the sun climbs',
        !sound?.riftHum,
        sound?.riftHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Riftmere ember shimmer never throws', false, String(err?.message || err));
    }

    // The Tidemere hangs in the same camera-following sky rig — a wide, calm
    // teal tide world in the far eastern sky, distinct in size and hue from the
    // twin moon, the Indigo Giant, the Lantern Dwarf, the Frostmere, the Saltmere,
    // the Dunemere and the Riftmere. A regression here would only be caught by a
    // human staring at the sky — assert the wiring instead.
    const tide = life?.cosmicSky?.tidemere;
    record(
      'World: Tidemere hangs in the sky rig',
      Boolean(tide)
        && tide.group.visible
        && tide.group.parent === outside.skyRig
        && Boolean(tide.mesh && tide.mesh.visible && tide.mesh.parent === tide.group)
        && tide.radius < 40,
      tide ? `group@(${tide.group.position.x.toFixed(0)}, ${tide.group.position.y.toFixed(1)}, ${tide.group.position.z.toFixed(0)}) r=${tide.radius.toFixed(0)}` : 'missing',
    );

    // Audio: the Tidemere's lapping shimmer engages through the real
    // sound.update path at dusk and fades as the sun climbs back — a derived
    // state from the sun, like the Riftmere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        tide: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.tideHum;
      record(
        'Audio: Tidemere lapping shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        tide: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Tidemere lapping shimmer fades as the sun climbs',
        !sound?.tideHum,
        sound?.tideHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Tidemere lapping shimmer never throws', false, String(err?.message || err));
    }

    // The Shardmere hangs in the same camera-following sky rig — a faceted
    // crystal world in the northwestern sky with a bright meridian seam,
    // distinct in size, hue and faceting from the twin moon, the Indigo Giant,
    // the Lantern Dwarf, the Frostmere, the Saltmere, the Dunemere, the Riftmere
    // and the Tidemere. A regression here would only be caught by a human
    // staring at the sky — assert the wiring instead.
    const shard = life?.cosmicSky?.shardmere;
    record(
      'World: Shardmere hangs in the sky rig',
      Boolean(shard)
        && shard.group.visible
        && shard.group.parent === outside.skyRig
        && Boolean(shard.mesh && shard.mesh.visible && shard.mesh.parent === shard.group)
        && shard.radius < 40,
      shard ? `group@(${shard.group.position.x.toFixed(0)}, ${shard.group.position.y.toFixed(1)}, ${shard.group.position.z.toFixed(0)}) r=${shard.radius.toFixed(0)}` : 'missing',
    );

    // Audio: the Shardmere's cool glass shimmer engages through the real
    // sound.update path at dusk and fades as the sun climbs back — a derived
    // state from the sun, like the Tidemere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        shard: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.shardHum;
      record(
        'Audio: Shardmere glass shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.035),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        shard: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Shardmere glass shimmer fades as the sun climbs',
        !sound?.shardHum,
        sound?.shardHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Shardmere glass shimmer never throws', false, String(err?.message || err));
    }

    // The Umbral Moon is a small dark moonlet orbiting the Indigo Giant —
    // smaller than every landmark in the sky and the only body that actually
    // orbits the Giant. A regression here would only be caught by a human
    // staring at the sky — assert the wiring, the orbit and the animation.
    const moonlet = life?.cosmicSky?.moonlet;
    if (!moonlet) {
      record('World: Umbral Moon orbits the Indigo Giant', false, 'moonlet missing');
    } else {
      const giant = life?.cosmicSky?.giant;
      const orbitA = moonlet.group.position.clone();
      simStep(0.2); // live frame advances the orbit
      const orbitB = moonlet.group.position.clone();
      record(
        'World: Umbral Moon orbits the Indigo Giant',
        Boolean(moonlet.group?.visible)
          && moonlet.group.parent === giant?.group
          && Boolean(moonlet.mesh && moonlet.mesh.visible && moonlet.mesh.parent === moonlet.group)
          && moonlet.radius < 24
          && orbitB.distanceTo(orbitA) > 0.5,
        `group@(${moonlet.group.position.x.toFixed(1)}, ${moonlet.group.position.y.toFixed(1)}, ${moonlet.group.position.z.toFixed(1)}) r=${moonlet.radius.toFixed(0)} Δ=${orbitB.distanceTo(orbitA).toFixed(2)}`,
      );
    }

    // Audio: the Umbral Moon's rim glimmer engages through the real
    // sound.update path at dusk and fades as the sun climbs back — a derived
    // state from the sun, like the Tidemere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        umbral: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.umbralHum;
      record(
        'Audio: Umbral Moon rim glimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'glimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        umbral: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Umbral Moon rim glimmer fades as the sun climbs',
        !sound?.umbralHum,
        sound?.umbralHum ? 'glimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Umbral Moon rim glimmer never throws', false, String(err?.message || err));
    }

    // The Vigil is a small dark beacon world in the high eastern sky with a
    // warm light sweeping slowly around the body — the one active, moving
    // light in the whole sky, distinct in size and hue from every other
    // landmark in the sky. A regression here would only be caught by a human
    // staring at the sky — assert the wiring and the live drift.
    const vigil = life?.cosmicSky?.vigil;
    if (!vigil) {
      record('World: Vigil sweeps the high eastern sky', false, 'vigil missing');
    } else {
      const driftA = vigil.group.position.y;
      const haloA = vigil.halo?.position?.clone?.();
      simStep(0.5); // live frame advances the drift and the shader clock
      const driftB = vigil.group.position.y;
      const haloB = vigil.halo?.position?.clone?.();
      const haloAfter = vigil.haloMat?.opacity ?? 0;
      record(
        'World: Vigil sweeps the high eastern sky',
        Boolean(vigil.group?.visible)
          && vigil.group.parent === outside.skyRig
          && Boolean(vigil.mesh && vigil.mesh.visible && vigil.mesh.parent === vigil.group)
          && Boolean(vigil.halo && vigil.halo.visible && vigil.halo.parent === vigil.group)
          && Boolean(haloA && haloB && haloB.distanceTo(haloA) > 0.5)
          && haloB?.y !== undefined && Math.abs(haloB.y) < 0.5
          && haloAfter > 0.05
          && vigil.radius < 26
          && driftB !== driftA,
        `group@(${vigil.group.position.x.toFixed(0)}, ${vigil.group.position.y.toFixed(1)}, ${vigil.group.position.z.toFixed(0)}) r=${vigil.radius.toFixed(0)} Δ=${(driftB - driftA).toFixed(3)} halo=${haloAfter.toFixed(2)} haloΔ=${haloA && haloB ? haloB.distanceTo(haloA).toFixed(1) : '?'}`,
      );
    }

    // Audio: the Vigil's heartbeat pulse engages through the real sound.update
    // path at dusk and fades as the sun climbs back — a derived state from the
    // sun, like the Umbral Moon's glimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        vigil: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.vigilHum;
      record(
        'Audio: Vigil beacon pulse engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'pulse did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        vigil: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Vigil beacon pulse fades as the sun climbs',
        !sound?.vigilHum,
        sound?.vigilHum ? 'pulse stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Vigil beacon pulse never throws', false, String(err?.message || err));
    }

    // The Aurora is a living veil of teal light draped across the high sky —
    // the one sky landmark that is not a body: a wide plane carrying a
    // slow-drifting fbm shader, brightest deep in the dusk, never stored,
    // never interactive. A regression here would only be caught by a human
    // staring at the sky — assert the wiring, the live clock and the dusk-derived opacity.
    const aurora = life?.cosmicSky?.aurora;
    if (!aurora) {
      record('World: Aurora veils the high sky', false, 'aurora missing');
    } else {
      const u0 = aurora.uniforms?.uTime?.value ?? 0;
      const o0 = aurora.uniforms?.uOpacity?.value ?? 0;
      const y0 = aurora.mesh?.position?.y ?? 0;
      simStep(0.5); // live frame advances the clock and the drift
      const u1 = aurora.uniforms?.uTime?.value ?? 0;
      const o1 = aurora.uniforms?.uOpacity?.value ?? 0;
      const y1 = aurora.mesh?.position?.y ?? 0;
      record(
        'World: Aurora veils the high sky',
        Boolean(aurora.mesh?.visible)
          && aurora.group?.parent === outside.skyRig
          && aurora.mesh?.parent === aurora.group
          && u1 > u0
          && o0 > 0 && o1 > 0
          && y1 !== y0,
        `group@(${aurora.mesh.position.x.toFixed(0)}, ${aurora.mesh.position.y.toFixed(1)}, ${aurora.mesh.position.z.toFixed(0)}) clock=${(u1 - u0).toFixed(2)}s veil=${o1.toFixed(2)} Δy=${(y1 - y0).toFixed(2)}`,
      );
    }

    // Audio: the Aurora's veil shimmer engages through the real sound.update
    // path at dusk and fades as the sun climbs back — a derived state from
    // the sun, like the Vigil's heartbeat, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        aurora: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.auroraHum;
      record(
        'Audio: Aurora veil shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'veil shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        aurora: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Aurora veil shimmer fades as the sun climbs',
        !sound?.auroraHum,
        sound?.auroraHum ? 'veil shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Aurora veil shimmer never throws', false, String(err?.message || err));
    }

    // The Stormmere is the one body in the sky with weather — a turbulent
    // storm world hanging high in the western sky above the outpost, distinct
    // in silhouette from every smooth pan: fbm-warped bands and a compact
    // dark storm-eye spot with spiral arms. A regression here would only be
    // caught by a human staring at the sky — assert the wiring, the live
    // drift and the shader clock instead.
    const stormmere = life?.cosmicSky?.stormmere;
    if (!stormmere) {
      record('World: Stormmere hangs above the western sky', false, 'stormmere missing');
    } else {
      const driftA = stormmere.group.position.y;
      const u0 = stormmere.uniforms?.uTime?.value ?? 0;
      simStep(0.5); // live frame advances the drift and the shader clock
      const driftB = stormmere.group.position.y;
      const u1 = stormmere.uniforms?.uTime?.value ?? 0;
      record(
        'World: Stormmere hangs above the western sky',
        Boolean(stormmere.group?.visible)
          && stormmere.group.parent === outside.skyRig
          && Boolean(stormmere.mesh && stormmere.mesh.visible && stormmere.mesh.parent === stormmere.group)
          && u1 > u0
          && stormmere.radius > 40 && stormmere.radius < 52
          && driftB !== driftA,
        `group@(${stormmere.group.position.x.toFixed(0)}, ${stormmere.group.position.y.toFixed(1)}, ${stormmere.group.position.z.toFixed(0)}) r=${stormmere.radius.toFixed(0)} Δ=${(driftB - driftA).toFixed(3)}`,
      );
    }

    // Audio: the Stormmere's gust drone engages through the real sound.update
    // path at dusk and fades as the sun climbs back — a derived state from
    // the sun, like the Vigil's pulse but rougher, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        stormmere: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.stormmereHum;
      record(
        'Audio: Stormmere gust drone engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'gust drone did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        stormmere: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Stormmere gust drone fades as the sun climbs',
        !sound?.stormmereHum,
        sound?.stormmereHum ? 'gust drone stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Stormmere gust drone never throws', false, String(err?.message || err));
    }

    // The Ringmere hangs in the same camera-following sky rig — a small,
    // bright ringed pearl world hanging low in the far western sky beyond the
    // Lantern Dwarf, the one body in the sky with a broad flat ring band.
    // A regression here would only be caught by a human staring at the sky —
    // assert the wiring, the live drift and the ring instead.
    const ringmere = life?.cosmicSky?.ringmere;
    if (!ringmere) {
      record('World: Ringmere hangs in the sky rig', false, 'ringmere missing');
    } else {
      const driftA = ringmere.group.position.y;
      simStep(0.2); // live frame advances the drift
      const driftB = ringmere.group.position.y;
      record(
        'World: Ringmere hangs in the sky rig',
        Boolean(ringmere.group?.visible)
          && ringmere.group.parent === outside.skyRig
          && Boolean(ringmere.mesh && ringmere.mesh.visible && ringmere.mesh.parent === ringmere.group)
          && Boolean(ringmere.ring && ringmere.ring.visible && ringmere.ring.parent === ringmere.group)
          && ringmere.radius < 24
          && driftB !== driftA,
        `group@(${ringmere.group.position.x.toFixed(0)}, ${ringmere.group.position.y.toFixed(1)}, ${ringmere.group.position.z.toFixed(0)}) r=${ringmere.radius.toFixed(0)} Δ=${(driftB - driftA).toFixed(3)}`,
      );
    }

    // Audio: the Ringmere's bell shimmer engages through the real sound.update
    // path at dusk and fades as the sun climbs back — a derived state from the
    // sun, like the Shardmere's shimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        ringmere: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.ringmereHum;
      record(
        'Audio: Ringmere bell shimmer engages at dusk',
        Boolean(after && after.gain > 0 && after.gain <= 0.03),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        ringmere: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Ringmere bell shimmer fades as the sun climbs',
        !sound?.ringmereHum,
        sound?.ringmereHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Ringmere bell shimmer never throws', false, String(err?.message || err));
    }

    // The Ember Comet is a slow-burning ember world crossing the high sky —
    // not the 1.1-second shooting star, not a milestone, not catchable. A
    // regression here would only be caught by a human staring at the sky, so
    // the wiring, the live clock and the arc are asserted directly.
    const comet = life?.cosmicSky?.comet;
    if (!comet) {
      record('World: Ember Comet arcs across the sky rig', false, 'comet missing');
    } else {
      life.cosmicSky.triggerComet?.();
      simStep(0.02); // first live frame — the tail clock stamps itself
      const u0 = comet.uniforms?.uTime?.value ?? 0;
      simStep(0.05);
      const u1 = comet.uniforms?.uTime?.value ?? 0;
      const cs = life.cosmicSky.cometState?.();
      record(
        'World: Ember Comet arcs across the sky rig',
        Boolean(comet.group?.visible)
          && comet.group.parent === outside.skyRig
          && Boolean(comet.head && comet.tail && comet.core)
          && Boolean(cs?.active)
          && u1 > u0,
        `group@(${comet.group.position.x.toFixed(0)}, ${comet.group.position.y.toFixed(1)}, ${comet.group.position.z.toFixed(0)}) fade=${cs?.fade?.toFixed(2)} clock=${(u1 - u0).toFixed(2)}s`,
      );
      // The comet is derived, never a stored hold: retire it so the rest of
      // the run is unaffected.
      life.cosmicSky.resetComet?.();
    }

    // Audio: the Ember Comet's ember glimmer engages through the real
    // sound.update path and fades when the comet is unreadable — a derived
    // state from the arc, like the Lantern Dwarf's glimmer, never a stored hold.
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        comet: { active: true, fade: 1 },
        spaceMix: 0,
      });
      const after = sound?.cometHum;
      record(
        'Audio: Ember Comet glimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.035),
        after ? `gain=${after.gain.toFixed(3)} · fade=${after.fade?.toFixed(2)}` : 'glimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        comet: { active: false, fade: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Ember Comet glimmer fades when unreadable',
        !sound?.cometHum,
        sound?.cometHum ? 'glimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Ember Comet glimmer never throws', false, String(err?.message || err));
    }

    // The Stillwater Lagoon hangs in the open western plains, not in the sky rig:
    // a shallow pool with a glossy skin that shimmers over time. A regression
    // here would only be caught by a walk out to the frontier — assert the wiring
    // and the shader clock instead.
    const lagoon = outside?.lagoon;
    if (!lagoon) {
      record('World: Stillwater Lagoon holds still water', false, 'lagoon missing');
    } else {
      const t0 = lagoon.uniforms?.uTime?.value ?? 0;
      simStep(0.05);
      const t1 = lagoon.uniforms?.uTime?.value ?? 0;
      record(
        'World: Stillwater Lagoon holds still water',
        Boolean(lagoon.water?.visible)
          && lagoon.water.parent === outside.group
          && lagoon.radius > 6 && lagoon.radius < 13
          && t1 > t0,
        `group@(${lagoon.x.toFixed(0)}, ${lagoon.y.toFixed(1)}, ${lagoon.z.toFixed(0)}) r=${lagoon.radius.toFixed(1)} lap=${(t1 - t0).toFixed(2)}s`,
      );
      record(
        'World: Stillwater Lagoon shore cup hangs',
        Boolean(lagoon.dais)
          && Boolean(lagoon.daisGroup?.parent === outside.group)
          && Boolean(lagoon.trough && lagoon.post)
          && Boolean(lagoon.ring && lagoon.ring.parent === outside.group && !lagoon.ring.visible)
          && lagoon.dais.r > 0.9 && lagoon.dais.r < 2.2,
        lagoon.dais
          ? `dais@(${lagoon.dais.x.toFixed(0)}, ${lagoon.dais.y.toFixed(1)}, ${lagoon.dais.z.toFixed(0)}) r=${lagoon.dais.r.toFixed(1)}`
          : 'shore cup missing',
      );
    }

    // The Hollow Spire is a broken survey tower on the far western mesa rim —
    // a derelict ruin, not an engineered waymark. A regression would be caught
    // by a human walking out to the far plains — assert the wiring instead.
    const hollow = outside?.hollow;
    if (!hollow) {
      record('World: Hollow Spire hangs on the western rim', false, 'hollow spire missing');
    } else {
      record(
        'World: Hollow Spire hangs on the western rim',
        Boolean(hollow.group?.visible && hollow.group.parent === outside.group)
          && Boolean(hollow.ring && hollow.ring.parent === outside.group && !hollow.ring.visible)
          && Boolean(hollow.beam && hollow.beam.parent === outside.group && !hollow.beam.visible)
          && Boolean(hollow.collar && hollow.collar.parent === outside.group && !hollow.collar.visible)
          && !hollow.isHeld()
          && hollow.radius >= 2.5,
        `group@(${hollow.x.toFixed(0)}, ${hollow.y.toFixed(1)}, ${hollow.z.toFixed(0)}) r=${hollow.radius.toFixed(1)} held=${hollow.isHeld()}`,
      );
    }

    // The Driftstones are a ring of nine basalt stones on the western plains
    // between the Lagoon and the Hollow Spire — a derived, never-armed landmark.
    // A regression would be caught by a human walking out to the far plains —
    // assert the wiring instead.
    const drift = outside?.drift;
    if (!drift) {
      record('World: Driftstones hang in the western plains', false, 'driftstones missing');
    } else {
      record(
        'World: Driftstones hang in the western plains',
        Boolean(drift.group?.visible && drift.group.parent === outside.group)
          && Boolean(drift.ring && drift.ring.parent === outside.group && !drift.ring.visible)
          && drift.radius >= 2.5,
        `group@(${drift.x.toFixed(0)}, ${drift.y.toFixed(1)}, ${drift.z.toFixed(0)}) r=${drift.radius.toFixed(1)}`,
      );
    }

    // The Dusk Gate is a standing-stone waymark on the far western plains,
    // past the Driftstones — a derived, never-armed landmark. A regression
    // would be caught by a human walking out to the far west — assert the
    // wiring instead.
    const gate = outside?.gate;
    if (!gate) {
      record('World: Dusk Gate hangs on the far western plains', false, 'dusk gate missing');
    } else {
      record(
        'World: Dusk Gate hangs on the far western plains',
        Boolean(gate.group?.visible && gate.group.parent === outside.group)
          && Boolean(gate.ring && gate.ring.parent === outside.group && !gate.ring.visible)
          && gate.radius >= 2.5,
        `group@(${gate.x.toFixed(0)}, ${gate.y.toFixed(1)}, ${gate.z.toFixed(0)}) r=${gate.radius.toFixed(1)}`,
      );
    }

    // Audio: the Dusk Gate's warm triad engages through the real
    // sound.update path while the player is near the way and fades when the
    // way is gone — a soft low shimmer, distinct from the driftstones' chime.
    const gateAudio = outside?.gate;
    if (!gateAudio) {
      record('Audio: Dusk Gate warm triad engages', false, 'dusk gate missing');
      record('Audio: Dusk Gate warm triad never throws', false, 'dusk gate missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        gate: { x: gateAudio.x, y: gateAudio.y + 2.4, z: gateAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.gateHum;
      record(
        'Audio: Dusk Gate warm triad engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.11),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'triad did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        gate: { x: gateAudio.x, y: gateAudio.y + 2.4, z: gateAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Dusk Gate warm triad fades when unreadable',
        !sound?.gateHum,
        sound?.gateHum ? 'triad stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Dusk Gate warm triad never throws', false, String(err?.message || err));
    }

    // The Wayside Shelter is a lean-to roadside rest on the eastern shoulder
    // of the road — a derived, never-armed landmark. A regression would be
    // caught by a human walking out to the road — assert the wiring instead.
    const shelter = outside?.shelter;
    if (!shelter) {
      record('World: Wayside Shelter hangs on the roadside', false, 'wayside shelter missing');
    } else {
      record(
        'World: Wayside Shelter hangs on the roadside',
        Boolean(shelter.group?.visible && shelter.group.parent === outside.group)
          && Boolean(shelter.ring && shelter.ring.parent === outside.group && !shelter.ring.visible)
          && shelter.radius >= 2.5,
        `group@(${shelter.x.toFixed(0)}, ${shelter.y.toFixed(1)}, ${shelter.z.toFixed(0)}) r=${shelter.radius.toFixed(1)}`,
      );
    }

    // Audio: the Wayside Shelter's lantern glow engages through the real
    // sound.update path while the player is near the rest and fades when the
    // rest is gone — a small warm lamp voice, distinct from the dusk gate's
    // triad and the hollow's drone.
    const shelterAudio = outside?.shelter;
    if (!shelterAudio) {
      record('Audio: Wayside Shelter glow engages', false, 'wayside shelter missing');
      record('Audio: Wayside Shelter glow never throws', false, 'wayside shelter missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        shelter: { x: shelterAudio.x, y: shelterAudio.y + 2.3, z: shelterAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.shelterHum;
      record(
        'Audio: Wayside Shelter glow engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.09),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'glow did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        shelter: { x: shelterAudio.x, y: shelterAudio.y + 2.3, z: shelterAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Wayside Shelter glow fades when unreadable',
        !sound?.shelterHum,
        sound?.shelterHum ? 'glow stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Wayside Shelter glow never throws', false, String(err?.message || err));
    }

    // The Dry Well is a stone-lined surveyor's well in the lee of Mining Camp 04 —
    // a derived, never-armed landmark. A regression would be caught by a human
    // walking out to the camp — assert the wiring instead.
    const well = outside?.well;
    if (!well) {
      record('World: Dry Well hangs at the camp', false, 'dry well missing');
    } else {
      record(
        'World: Dry Well hangs at the camp',
        Boolean(well.group?.visible && well.group.parent === outside.group)
          && Boolean(well.ring && well.ring.parent === outside.group && !well.ring.visible)
          && well.radius >= 2.4,
        `group@(${well.x.toFixed(0)}, ${well.y.toFixed(1)}, ${well.z.toFixed(0)}) r=${well.radius.toFixed(1)}`,
      );
    }

    // Audio: the Dry Well's hollow drone engages through the real sound.update
    // path while the player is near the well and fades when the well is quiet —
    // the same contract as the shelter and gate hums, but a deeper cold voice.
    const wellAudio = outside?.well;
    if (!wellAudio) {
      record('Audio: Dry Well drone engages', false, 'dry well missing');
      record('Audio: Dry Well drone never throws', false, 'dry well missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        well: { x: wellAudio.x, y: wellAudio.y + 2.6, z: wellAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.wellHum;
      record(
        'Audio: Dry Well drone engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.09),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'drone did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        well: { x: wellAudio.x, y: wellAudio.y + 2.6, z: wellAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Dry Well drone fades when unreadable',
        !sound?.wellHum,
        sound?.wellHum ? 'drone stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Dry Well drone never throws', false, String(err?.message || err));
    }

    // The Pale Crag is a leaning pale slab of rock on the eastern shoulder of
    // the road — a derived, never-armed landmark. A regression would be caught
    // by a human walking the road — assert the wiring instead.
    const crag = outside?.crag;
    if (!crag) {
      record('World: Pale Crag hangs on the eastern shoulder', false, 'pale crag missing');
    } else {
      record(
        'World: Pale Crag hangs on the eastern shoulder',
        Boolean(crag.group?.visible && crag.group.parent === outside.group)
          && Boolean(crag.ring && crag.ring.parent === outside.group && !crag.ring.visible)
          && crag.radius >= 2.4,
        `group@(${crag.x.toFixed(0)}, ${crag.y.toFixed(1)}, ${crag.z.toFixed(0)}) r=${crag.radius.toFixed(1)}`,
      );
    }

    // Audio: the Pale Crag's glassy rose shimmer engages through the real
    // sound.update path while the player is near the slab and fades when the
    // crag is quiet — the same contract as the shelter lantern and well drone,
    // but a lighter rose voice.
    const cragAudio = outside?.crag;
    if (!cragAudio) {
      record('Audio: Pale Crag shimmer engages', false, 'pale crag missing');
      record('Audio: Pale Crag shimmer never throws', false, 'pale crag missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        crag: { x: cragAudio.x, y: cragAudio.y + 2.4, z: cragAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.cragHum;
      record(
        'Audio: Pale Crag shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.07),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        crag: { x: cragAudio.x, y: cragAudio.y + 2.4, z: cragAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Pale Crag shimmer fades when unreadable',
        !sound?.cragHum,
        sound?.cragHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Pale Crag shimmer never throws', false, String(err?.message || err));
    }

    // The Amber Cairn is a leaning stack of flat basalt slabs on the eastern
    // shoulder of the road — a derived, never-armed landmark. A regression would
    // be caught by a human walking the road — assert the wiring instead.
    const cairn = outside?.cairn;
    if (!cairn) {
      record('World: Amber Cairn hangs on the eastern shoulder', false, 'amber cairn missing');
    } else {
      record(
        'World: Amber Cairn hangs on the eastern shoulder',
        Boolean(cairn.group?.visible && cairn.group.parent === outside.group)
          && Boolean(cairn.ring && cairn.ring.parent === outside.group && !cairn.ring.visible)
          && cairn.radius >= 2.4,
        `group@(${cairn.x.toFixed(0)}, ${cairn.y.toFixed(1)}, ${cairn.z.toFixed(0)}) r=${cairn.radius.toFixed(1)}`,
      );
    }

    // Audio: the Amber Cairn's warm glassy shimmer engages through the real
    // sound.update path while the player is near the cairn and fades when the
    // cairn is quiet — the same contract as the crag, a warmer voice.
    const cairnAudio = outside?.cairn;
    if (!cairnAudio) {
      record('Audio: Amber Cairn chime shimmer engages', false, 'amber cairn missing');
      record('Audio: Amber Cairn chime shimmer never throws', false, 'amber cairn missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        cairn: { x: cairnAudio.x, y: cairnAudio.y + 2.2, z: cairnAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.cairnHum;
      record(
        'Audio: Amber Cairn chime shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.07),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        cairn: { x: cairnAudio.x, y: cairnAudio.y + 2.2, z: cairnAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Amber Cairn chime shimmer fades when unreadable',
        !sound?.cairnHum,
        sound?.cairnHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Amber Cairn chime shimmer never throws', false, String(err?.message || err));
    }

    // No mesa may bury a surface landmark or wall off its approach: every
    // mesa's collision footprint keeps an 8 m walkable ring clear around each
    // landmark's dais, and a walker can stand on most of that ring. The
    // interaction checks below teleport straight to each landmark, so without
    // this a mesa spawning on top of one (as one once did on the Gale Horn)
    // would pass CI while the landmark stayed out of reach on foot.
    {
      const APPROACH = 8;
      const mesas = (outside?.blockers || []).filter((b) => b.mesa);
      const buried = [];
      const walledOff = [];
      for (const l of LANDMARK_EXCLUSIONS) {
        for (const b of mesas) {
          const gap = Math.hypot(b.x - l.x, b.z - l.z) - b.r - l.r;
          if (gap < APPROACH) buried.push(`${l.name} ${gap.toFixed(1)}m from mesa@(${b.x.toFixed(0)}, ${b.z.toFixed(0)})`);
        }
        let open = 0;
        const N = 16;
        for (let k = 0; k < N; k++) {
          const a = (k / N) * Math.PI * 2;
          const x = l.x + Math.cos(a) * (l.r + 4), z = l.z + Math.sin(a) * (l.r + 4);
          if (controls.canStandAt(x, groundHeight(x, z), z)) open++;
        }
        if (open < N * 0.75) walledOff.push(`${l.name} ${open}/${N}`);
      }
      record(
        'World: no mesa buries a surface landmark',
        mesas.length > 0 && buried.length === 0,
        buried.length ? buried.join('; ') : `${mesas.length} mesas clear of ${LANDMARK_EXCLUSIONS.length} landmarks`,
      );
      record(
        'World: every surface landmark is approachable on foot',
        walledOff.length === 0,
        walledOff.length ? walledOff.join('; ') : `${LANDMARK_EXCLUSIONS.length} landmarks open`,
      );
    }

    // The Gale Horn is a weather-worn standing horn on the far western
    // plains — a derived, never-armed landmark. A regression would only be
    // caught by a human walking the plains — assert the wiring instead.
    const horn = outside?.horn;
    if (!horn) {
      record('World: Gale Horn hangs on the western plains', false, 'gale horn missing');
    } else {
      record(
        'World: Gale Horn hangs on the western plains',
        Boolean(horn.group?.visible && horn.group.parent === outside.group)
          && Boolean(horn.ring && horn.ring.parent === outside.group && !horn.ring.visible)
          && horn.radius >= 2.4
          && Boolean(horn.lip),
        `group@(${horn.x.toFixed(0)}, ${horn.y.toFixed(1)}, ${horn.z.toFixed(0)}) r=${horn.radius.toFixed(1)}`,
      );
    }

    // Audio: the Gale Horn's wide airy swell engages through the real
    // sound.update path while the player is near the horn and fades when the
    // horn is quiet — the same contract as the dial, a low warmer voice.
    const hornAudio = outside?.horn;
    if (!hornAudio) {
      record('Audio: Gale Horn swell engages', false, 'gale horn missing');
      record('Audio: Gale Horn swell never throws', false, 'gale horn missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        horn: { x: hornAudio.x, y: hornAudio.y + 2.4, z: hornAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.hornHum;
      record(
        'Audio: Gale Horn swell engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.09),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'swell did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        horn: { x: hornAudio.x, y: hornAudio.y + 2.4, z: hornAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Gale Horn swell fades when quiet',
        !sound?.hornHum,
        sound?.hornHum ? 'swell stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Gale Horn swell never throws', false, String(err?.message || err));
    }

    // The Windharp is the far rim's own instrument — a derived, never-armed
    // landmark. The reeds must bow and glow as the player nears and as the
    // gale sweeps the rim; a regression here would only be caught by a human
    // standing at the rim — assert the wiring and the swell through the real
    // update paths instead.
    const harp = outside?.harp;
    if (!harp) {
      record('World: Windharp hangs on the far northwest rim', false, 'windharp missing');
    } else {
      record(
        'World: Windharp hangs on the far northwest rim',
        Boolean(harp.group?.visible && harp.group.parent === outside.group)
          && Boolean(harp.ring && harp.ring.parent === outside.group && !harp.ring.visible)
          && harp.radius >= 2.4
          && Array.isArray(harp.reeds) && harp.reeds.length === 6
          && harp.reeds.every((r) => r && r.mesh && r.mat && r.mat.emissive),
        `group@(${harp.x.toFixed(0)}, ${harp.y.toFixed(1)}, ${harp.z.toFixed(0)}) r=${harp.radius.toFixed(1)}`,
      );
      record(
        'World: Windharp reeds hold a cool six-note scale',
        harp.reeds.every((r) => Number.isInteger(r.color) && r.color !== 0x000000),
        harp.reeds.map((r) => `#${r.color.toString(16).padStart(6, '0')}`).join(' '),
      );
    }

    // Audio: the Windharp's stacked-reed drone engages through the real
    // sound.update path while the player is near the harp, fades when the
    // harp is quiet, and — the one landmark the wind plays — swells louder
    // when the Gale Horn's gust sweeps the rim.
    const harpAudio = outside?.harp;
    if (!harpAudio) {
      record('Audio: Windharp hum engages', false, 'windharp missing');
      record('Audio: Windharp hum never throws', false, 'windharp missing');
      record('Audio: Windharp swells with the gale', false, 'windharp missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        harp: { x: harpAudio.x, y: harpAudio.y + 2.4, z: harpAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.harpHum;
      record(
        'Audio: Windharp hum engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.10),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        harp: { x: harpAudio.x, y: harpAudio.y + 2.4, z: harpAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Windharp hum fades when quiet',
        !sound?.harpHum,
        sound?.harpHum ? 'hum stayed engaged' : 'faded out',
      );
      // The gale's own swell: the reeds sing louder as the gust sweeps the rim.
      sound?.update?.({
        zone: 'outdoors',
        camera,
        harp: { x: harpAudio.x, y: harpAudio.y + 2.4, z: harpAudio.z, active: true, dist: 8, swell: 1.5 },
        spaceMix: 0,
      });
      const swelled = sound?.harpHum;
      sound?.update?.({
        zone: 'outdoors',
        camera,
        harp: { x: harpAudio.x, y: harpAudio.y + 2.4, z: harpAudio.z, active: true, dist: 8, swell: 0 },
        spaceMix: 0,
      });
      const calm = sound?.harpHum;
      record(
        'Audio: Windharp swells with the gale',
        Boolean(swelled && calm && swelled.gain > calm.gain * 1.3),
        swelled && calm ? `swelled=${swelled.gain.toFixed(3)} · calm=${calm.gain.toFixed(3)}` : 'no swell gain',
      );
    } catch (err) {
      record('Audio: Windharp hum never throws', false, String(err?.message || err));
    }

    // The Dust Bell is the western plains' own breath — a derived, never-armed
    // landmark. The rim, the tap stone and the exhale motes must exist and
    // behave as built; a regression here would only be caught by a human
    // standing at the basin — assert the wiring and the exhale instead.
    const dustBell = outside?.bell;
    if (!dustBell) {
      record('World: Dust Bell hangs on the western plains', false, 'dust bell missing');
    } else {
      record(
        'World: Dust Bell hangs on the western plains',
        Boolean(dustBell.group?.visible && dustBell.group.parent === outside.group)
          && Boolean(dustBell.ring && dustBell.ring.parent === outside.group && !dustBell.ring.visible)
          && dustBell.radius >= 4.0
          && Boolean(dustBell.tap && dustBell.tap.parent === dustBell.group)
          && Array.isArray(dustBell.motes) && dustBell.motes.length === 14
          && dustBell.motes.every((m) => m && m.visible === false && m.material),
        `group@(${dustBell.x.toFixed(0)}, ${dustBell.y.toFixed(1)}, ${dustBell.z.toFixed(0)}) r=${dustBell.radius.toFixed(1)}`,
      );
    }

    // Audio: the Dust Bell's low dusty drone engages through the real
    // sound.update path while the player is near the basin and fades when it
    // is quiet — the same contract as the well and the crag.
    const dustBellAudio = outside?.bell;
    if (!dustBellAudio) {
      record('Audio: Dust Bell hum engages', false, 'dust bell missing');
      record('Audio: Dust Bell hum never throws', false, 'dust bell missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        bell: { x: dustBellAudio.x, y: dustBellAudio.y + 1.3, z: dustBellAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.bellHum;
      record(
        'Audio: Dust Bell hum engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.06),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        bell: { x: dustBellAudio.x, y: dustBellAudio.y + 1.3, z: dustBellAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Dust Bell hum fades when quiet',
        !sound?.bellHum,
        sound?.bellHum ? 'hum stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Dust Bell hum never throws', false, String(err?.message || err));
    }

    // The Hearth is the frontier's own warmth — a derived, never-armed
    // landmark. The rim, the ember bed, the flame tongues and the stoke-burst
    // embers must exist and behave as built; a regression here would only be
    // caught by a human standing at the ring — assert the wiring instead.
    const hearth = outside?.hearth;
    if (!hearth) {
      record('World: Hearth hangs on the western plains', false, 'hearth missing');
    } else {
      record(
        'World: Hearth hangs on the western plains',
        Boolean(hearth.group?.visible && hearth.group.parent === outside.group)
          && Boolean(hearth.ring && hearth.ring.parent === outside.group && !hearth.ring.visible)
          && hearth.radius >= 2.2
          && Boolean(hearth.bowl && hearth.bowl.parent === hearth.group)
          && Array.isArray(hearth.tongues) && hearth.tongues.length === 3
          && Array.isArray(hearth.motes) && hearth.motes.length === 12
          && hearth.motes.every((m) => m && m.visible === false && m.material),
        `group@(${hearth.x.toFixed(0)}, ${hearth.y.toFixed(1)}, ${hearth.z.toFixed(0)}) r=${hearth.radius.toFixed(1)}`,
      );
    }

    // Audio: the Hearth's low warm drone engages through the real sound.update
    // path while the player is near the ring and fades when it is quiet — the
    // same contract as the well and the crag.
    const hearthAudio = outside?.hearth;
    if (!hearthAudio) {
      record('Audio: Hearth hum engages', false, 'hearth missing');
      record('Audio: Hearth hum never throws', false, 'hearth missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        hearth: { x: hearthAudio.x, y: hearthAudio.y + 1.05, z: hearthAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.hearthHum;
      record(
        'Audio: Hearth hum engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.06),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        hearth: { x: hearthAudio.x, y: hearthAudio.y + 1.05, z: hearthAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Hearth hum fades when quiet',
        !sound?.hearthHum,
        sound?.hearthHum ? 'hum stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Hearth hum never throws', false, String(err?.message || err));
    }

    // The Sunstalk is the frontier's own living thing — a derived, never-armed
    // landmark. The stalk, the seven petals, the bloom heart and the pinch-burst
    // pollen must exist and behave as built; a regression here would only be
    // caught by a human standing at the bloom — assert the wiring instead.
    const sunstalk = outside?.sunstalk;
    if (!sunstalk) {
      record('World: Sunstalk hangs on the western plains', false, 'sunstalk missing');
    } else {
      record(
        'World: Sunstalk hangs on the western plains',
        Boolean(sunstalk.group?.visible && sunstalk.group.parent === outside.group)
          && Boolean(sunstalk.ring && sunstalk.ring.parent === outside.group && !sunstalk.ring.visible)
          && sunstalk.radius >= 2.2
          && Boolean(sunstalk.stalk && sunstalk.stalk.parent === sunstalk.group)
          && Boolean(sunstalk.bloom && sunstalk.bloom.parent === sunstalk.group)
          && Array.isArray(sunstalk.petals) && sunstalk.petals.length === 7
          && sunstalk.petals.every((p) => p && p.parent)
          && Array.isArray(sunstalk.motes) && sunstalk.motes.length === 12
          && sunstalk.motes.every((m) => m && m.visible === false && m.material),
        `group@(${sunstalk.x.toFixed(0)}, ${sunstalk.y.toFixed(1)}, ${sunstalk.z.toFixed(0)}) r=${sunstalk.radius.toFixed(1)}`,
      );
    }

    // Audio: the Sunstalk's soft high shimmer engages through the real
    // sound.update path while the player is near the bloom and fades when it
    // is quiet — the same contract as the hearth and the bell.
    const sunstalkAudio = outside?.sunstalk;
    if (!sunstalkAudio) {
      record('Audio: Sunstalk hum engages', false, 'sunstalk missing');
      record('Audio: Sunstalk hum never throws', false, 'sunstalk missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        sunstalk: { x: sunstalkAudio.x, y: sunstalkAudio.y + 2.1, z: sunstalkAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.sunstalkHum;
      record(
        'Audio: Sunstalk hum engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.06),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        sunstalk: { x: sunstalkAudio.x, y: sunstalkAudio.y + 2.1, z: sunstalkAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Sunstalk hum fades when quiet',
        !sound?.sunstalkHum,
        sound?.sunstalkHum ? 'hum stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Sunstalk hum never throws', false, String(err?.message || err));
    }

    // The Survey Kite is the frontier's own flying thing — a derived, never-armed
    // landmark. The mast, the canopy, the strap and the five-link tail must
    // exist and behave as built; a regression here would only be caught by a
    // human standing beside it — assert the wiring instead.
    const kite = outside?.kite;
    if (!kite) {
      record('World: Survey Kite hangs on the western plains', false, 'kite missing');
    } else {
      record(
        'World: Survey Kite hangs on the western plains',
        Boolean(kite.group?.visible && kite.group.parent === outside.group)
          && Boolean(kite.ring && kite.ring.parent === outside.group && !kite.ring.visible)
          && kite.radius >= 2.2
          && Boolean(kite.mast && kite.mast.parent === kite.group)
          && Boolean(kite.canopy && kite.canopyGroup?.parent === kite.group)
          && Boolean(kite.canopy?.parent === kite.canopyGroup)
          && Boolean(kite.halo && kite.halo.parent === kite.group)
          && Array.isArray(kite.tail) && kite.tail.length === 5
          && kite.tail.every((t) => t && t.group && t.link && t.mat),
        `group@(${kite.x.toFixed(0)}, ${kite.y.toFixed(1)}, ${kite.z.toFixed(0)}) r=${kite.radius.toFixed(1)}`,
      );
    }

    // Audio: the Survey Kite's soft rising whistle engages through the real
    // sound.update path while the player is near the mast and fades when it
    // is quiet — the same contract as the hearth and the bell.
    const kiteAudio = outside?.kite;
    if (!kiteAudio) {
      record('Audio: Survey Kite whistle engages', false, 'kite missing');
      record('Audio: Survey Kite whistle never throws', false, 'kite missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        kite: { x: kiteAudio.x, y: kiteAudio.y + 4.62, z: kiteAudio.z, active: true, dist: 8, swell: 0 },
        spaceMix: 0,
      });
      const after = sound?.kiteHum;
      record(
        'Audio: Survey Kite whistle engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.075),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'whistle did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        kite: { x: kiteAudio.x, y: kiteAudio.y + 4.62, z: kiteAudio.z, active: false, dist: 8, swell: 0 },
        spaceMix: 0,
      });
      record(
        'Audio: Survey Kite whistle fades when quiet',
        !sound?.kiteHum,
        sound?.kiteHum ? 'whistle stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Survey Kite whistle never throws', false, String(err?.message || err));
    }

    // The Starwell is the frontier's own sky — a derived, never-armed
    // landmark. The basin hull, the rim, the quartz prisms, the sky pool
    // and the rim veil must exist and behave as built; a regression here
    // would only be caught by a human looking into the well — assert the
    // wiring instead.
    const starwell = outside?.starwell;
    if (!starwell) {
      record('World: Starwell hangs on the western plains', false, 'starwell missing');
    } else {
      record(
        'World: Starwell hangs on the western plains',
        Boolean(starwell.group?.visible && starwell.group.parent === outside.group)
          && Boolean(starwell.ring && starwell.ring.parent === outside.group && !starwell.ring.visible)
          && starwell.radius >= 2.2
          && Boolean(starwell.shaft && starwell.shaft.parent === starwell.group)
          && Boolean(starwell.sky && starwell.sky.parent === starwell.group)
          && Array.isArray(starwell.stars) && starwell.stars.length >= 20
          && starwell.stars.every((s) => s && s.sprite && s.mat)
          && Boolean(starwell.rim && starwell.rim.parent === starwell.group)
          && Boolean(starwell.rimVeil && starwell.rimVeil.parent === starwell.group)
          && Array.isArray(starwell.prisms) && starwell.prisms.length === 7
          && starwell.prisms.every((p) => p && p.mesh && p.mat)
          && Array.isArray(starwell.motes) && starwell.motes.length === 10,
        `group@(${starwell.x.toFixed(0)}, ${starwell.y.toFixed(1)}, ${starwell.z.toFixed(0)}) r=${starwell.radius.toFixed(1)}`,
      );
    }

    // The Hourglass is the frontier's own measure of the hours — a derived,
    // never-armed instrument. The double glass bulbs, the bronze collar, the
    // sand chambers, the stream, the halo and the rim veil must exist and
    // behave as built; a regression here would only be caught by a human
    // looking at the glass — assert the wiring instead.
    const hourglass = outside?.hourglass;
    if (!hourglass) {
      record('World: Hourglass hangs on the western plains', false, 'hourglass missing');
    } else {
      record(
        'World: Hourglass hangs on the western plains',
        Boolean(hourglass.group?.visible && hourglass.group.parent === outside.group)
          && Boolean(hourglass.ring && hourglass.ring.parent === outside.group && !hourglass.ring.visible)
          && hourglass.radius >= 2.2
          && Boolean(hourglass.lowerBulb && hourglass.lowerBulb.parent === hourglass.group)
          && Boolean(hourglass.upperBulb && hourglass.upperBulb.parent === hourglass.group)
          && Boolean(hourglass.waist && hourglass.waist.parent === hourglass.group)
          && Boolean(hourglass.collar && hourglass.collar.parent === hourglass.group)
          && Boolean(hourglass.sandLower && hourglass.sandLower.parent === hourglass.group)
          && Boolean(hourglass.sandUpper && hourglass.sandUpper.parent === hourglass.group)
          && Boolean(hourglass.stream && hourglass.stream.parent === hourglass.group)
          && Boolean(hourglass.halo && hourglass.halo.parent === hourglass.group)
          && Boolean(hourglass.rimVeil && hourglass.rimVeil.parent === hourglass.group)
          && Array.isArray(hourglass.motes) && hourglass.motes.length === 10,
        `group@(${hourglass.x.toFixed(0)}, ${hourglass.y.toFixed(1)}, ${hourglass.z.toFixed(0)}) r=${hourglass.radius.toFixed(1)}`,
      );
    }

    // Audio: the Hourglass's warm instrument shimmer engages through the
    // real sound.update path while the player is near the instrument and
    // fades when it is quiet — the same contract as the kite and the dial.
    const hourglassAudio = outside?.hourglass;
    if (!hourglassAudio) {
      record('Audio: Hourglass shimmer engages', false, 'hourglass missing');
      record('Audio: Hourglass shimmer never throws', false, 'hourglass missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        hourglass: { x: hourglassAudio.x, y: hourglassAudio.y + 1.55, z: hourglassAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.hourglassHum;
      record(
        'Audio: Hourglass shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.058),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        hourglass: { x: hourglassAudio.x, y: hourglassAudio.y + 1.55, z: hourglassAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Hourglass shimmer fades when quiet',
        !sound?.hourglassHum,
        sound?.hourglassHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Hourglass shimmer never throws', false, String(err?.message || err));
    }

    // The Sage Tree is the frontier's one living thing — a derived, never-armed
    // landmark. The trunk, the crown blobs, the halo and the rim veil must
    // exist and behave as built; a regression here would only be caught by a
    // human looking at the canopy — assert the wiring instead.
    const sagetree = outside?.sagetree;
    if (!sagetree) {
      record('World: Sage Tree hangs on the western plains', false, 'sagetree missing');
    } else {
      record(
        'World: Sage Tree hangs on the western plains',
        Boolean(sagetree.group?.visible && sagetree.group.parent === outside.group)
          && Boolean(sagetree.ring && sagetree.ring.parent === outside.group && !sagetree.ring.visible)
          && sagetree.radius >= 3.0
          && Boolean(sagetree.trunk && sagetree.trunk.parent === sagetree.group)
          && Boolean(sagetree.canopy && sagetree.canopy.parent === sagetree.group)
          && Array.isArray(sagetree.blobs) && sagetree.blobs.length === 7
          && sagetree.blobs.every((b) => b && b.parent === sagetree.canopy)
          && Boolean(sagetree.halo && sagetree.halo.parent === sagetree.group)
          && Boolean(sagetree.rimVeil && sagetree.rimVeil.parent === sagetree.group)
          && Array.isArray(sagetree.motes) && sagetree.motes.length === 12,
        `group@(${sagetree.x.toFixed(0)}, ${sagetree.y.toFixed(1)}, ${sagetree.z.toFixed(0)}) r=${sagetree.radius.toFixed(1)}`,
      );
    }

    // Audio: the Sage Tree's soft woody shimmer engages through the real
    // sound.update path while the player is near the tree and fades when it
    // is quiet — the same contract as the sunstalk and the hourglass.
    const sagetreeAudio = outside?.sagetree;
    if (!sagetreeAudio) {
      record('Audio: Sage Tree shimmer engages', false, 'sagetree missing');
      record('Audio: Sage Tree shimmer never throws', false, 'sagetree missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        sagetree: { x: sagetreeAudio.x, y: sagetreeAudio.y + 5.4, z: sagetreeAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.sagetreeHum;
      record(
        'Audio: Sage Tree shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.055),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        sagetree: { x: sagetreeAudio.x, y: sagetreeAudio.y + 5.4, z: sagetreeAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Sage Tree shimmer fades when quiet',
        !sound?.sagetreeHum,
        sound?.sagetreeHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Sage Tree shimmer never throws', false, String(err?.message || err));
    }

    // The Glowcap Ring is the frontier's own night-light — a derived,
    // never-armed landmark. The stump, the eight caps, the halo and the rim
    // veil must exist and behave as built; a regression here would only be
    // caught by a human looking at the ring — assert the wiring instead.
    const glowcap = outside?.glowcap;
    if (!glowcap) {
      record('World: Glowcap Ring hangs on the western plains', false, 'glowcap missing');
    } else {
      record(
        'World: Glowcap Ring hangs on the western plains',
        Boolean(glowcap.group?.visible && glowcap.group.parent === outside.group)
          && Boolean(glowcap.ring && glowcap.ring.parent === outside.group && !glowcap.ring.visible)
          && glowcap.radius >= 2.4
          && Boolean(glowcap.stump && glowcap.stump.parent === glowcap.group)
          && Array.isArray(glowcap.caps) && glowcap.caps.length === 8
          && glowcap.caps.every((c) => c && c.parent === glowcap.group)
          && Array.isArray(glowcap.capsMats) && glowcap.capsMats.length === 8
          && glowcap.capsMats.every((m) => m && typeof m.emissive?.setHex === 'function')
          && Boolean(glowcap.halo && glowcap.halo.parent === glowcap.group)
          && Boolean(glowcap.rimVeil && glowcap.rimVeil.parent === glowcap.group)
          && Array.isArray(glowcap.motes) && glowcap.motes.length === 12,
        `group@(${glowcap.x.toFixed(0)}, ${glowcap.y.toFixed(1)}, ${glowcap.z.toFixed(0)}) r=${glowcap.radius.toFixed(1)}`,
      );
    }

    // Audio: the Glowcap Ring's soft high-gentle shimmer engages through the
    // real sound.update path while the player is near the ring and fades when
    // it is quiet — the same contract as the starwell and the sage tree.
    const glowcapAudio = outside?.glowcap;
    if (!glowcapAudio) {
      record('Audio: Glowcap Ring shimmer engages', false, 'glowcap missing');
      record('Audio: Glowcap Ring shimmer never throws', false, 'glowcap missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        glowcap: { x: glowcapAudio.x, y: glowcapAudio.y + 1.15, z: glowcapAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.glowcapHum;
      record(
        'Audio: Glowcap Ring shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.055),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        glowcap: { x: glowcapAudio.x, y: glowcapAudio.y + 1.15, z: glowcapAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Glowcap Ring shimmer fades when quiet',
        !sound?.glowcapHum,
        sound?.glowcapHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Glowcap Ring shimmer never throws', false, String(err?.message || err));
    }

    // Audio: the Starwell's soft high shimmer engages through the real
    // sound.update path while the player is near the well and fades when it
    // is quiet — the same contract as the kite and the dial.
    const starwellAudio = outside?.starwell;
    if (!starwellAudio) {
      record('Audio: Starwell shimmer engages', false, 'starwell missing');
      record('Audio: Starwell shimmer never throws', false, 'starwell missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        starwell: { x: starwellAudio.x, y: starwellAudio.y + 0.85, z: starwellAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.starwellHum;
      record(
        'Audio: Starwell shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.07),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        starwell: { x: starwellAudio.x, y: starwellAudio.y + 0.85, z: starwellAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Starwell shimmer fades when quiet',
        !sound?.starwellHum,
        sound?.starwellHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Starwell shimmer never throws', false, String(err?.message || err));
    }

    // The Sundial — the third instrument on the Signal Ridge, a derived,
    // never-armed landmark. A regression here would only be caught by a human
    // staring at the ridge — assert the wiring instead.
    const dial = outside?.dial;
    if (!dial) {
      record('World: Sundial hangs on the Signal Ridge', false, 'sundial missing');
    } else {
      record(
        'World: Sundial hangs on the Signal Ridge',
        Boolean(dial.group?.visible && dial.group.parent === outside.group)
          && Boolean(dial.ring && dial.ring.parent === outside.group && !dial.ring.visible)
          && dial.radius >= 2.4
          && Boolean(dial.gnomon && dial.gnomon.parent === dial.group)
          && Boolean(dial.shadow?.parent === dial.gnomon),
        `group@(${dial.x.toFixed(0)}, ${dial.y.toFixed(1)}, ${dial.z.toFixed(0)}) r=${dial.radius.toFixed(1)}`,
      );
    }

    // Audio: the Sundial's steady instrument shimmer engages through the real
    // sound.update path while the player is near the dial and fades when the
    // dial is quiet — the same contract as the other roadside landmarks.
    const dialAudio = outside?.dial;
    if (!dialAudio) {
      record('Audio: Sundial shimmer engages', false, 'sundial missing');
      record('Audio: Sundial shimmer never throws', false, 'sundial missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        dial: { x: dialAudio.x, y: dialAudio.y + 2.9, z: dialAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.dialHum;
      record(
        'Audio: Sundial shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.07),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        dial: { x: dialAudio.x, y: dialAudio.y + 2.9, z: dialAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Sundial shimmer fades when unreadable',
        !sound?.dialHum,
        sound?.dialHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Sundial shimmer never throws', false, String(err?.message || err));
    }

    // Audio: the Hollow Spire's cold drone engages through the real
    // sound.update path while it holds its signal — a derived contract, never
    // a stored hold tone. Broken coordinates must fail the check, not throw.
    const hollowAudio = outside?.hollow;
    if (!hollowAudio) {
      record('Audio: Hollow Spire drone engages while held', false, 'hollow spire missing');
      record('Audio: Hollow Spire drone never throws', false, 'hollow spire missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        hollow: { x: hollowAudio.x, y: hollowAudio.y + 4, z: hollowAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.hollowHum;
      record(
        'Audio: Hollow Spire drone engages while held',
        Boolean(after && after.gain > 0 && after.gain <= 0.22),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'drone did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        hollow: { x: hollowAudio.x, y: hollowAudio.y + 4, z: hollowAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Hollow Spire drone fades when unreadable',
        !sound?.hollowHum,
        sound?.hollowHum ? 'drone stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Hollow Spire drone never throws', false, String(err?.message || err));
    }

    // Audio: the lagoon's lapping shimmer engages through the real sound.update
    // path while the player is near the pool and fades when the pool is gone —
    // the same contract as the vane's whistle, but a softer, water-side voice.
    const lg = outside?.lagoon;
    if (!lg) {
      record('Audio: Stillwater Lagoon lapping shimmer engages', false, 'lagoon missing');
      record('Audio: Stillwater Lagoon lapping shimmer never throws', false, 'lagoon missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        lagoon: { x: lg.x, y: lg.y + 1.4, z: lg.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.lagoonHum;
      record(
        'Audio: Stillwater Lagoon lapping shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.12),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        lagoon: { x: lg.x, y: lg.y + 1.4, z: lg.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Stillwater Lagoon lapping shimmer fades when unreadable',
        !sound?.lagoonHum,
        sound?.lagoonHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Stillwater Lagoon lapping shimmer never throws', false, String(err?.message || err));
    }

    // Audio: the Driftstones' chime shimmer engages through the real
    // sound.update path while the player is near the circle and fades when the
    // circle is gone — a soft chord voice, distinct from the vane's thin whistle.
    const driftAudio = outside?.drift;
    if (!driftAudio) {
      record('Audio: Driftstones chime shimmer engages', false, 'driftstones missing');
      record('Audio: Driftstones chime shimmer never throws', false, 'driftstones missing');
    } else try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        drift: { x: driftAudio.x, y: driftAudio.y + 2.6, z: driftAudio.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.driftHum;
      record(
        'Audio: Driftstones chime shimmer engages',
        Boolean(after && after.gain > 0 && after.gain <= 0.09),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
      );
      sound?.update?.({
        zone: 'outdoors',
        camera,
        drift: { x: driftAudio.x, y: driftAudio.y + 2.6, z: driftAudio.z, active: false, dist: 8 },
        spaceMix: 0,
      });
      record(
        'Audio: Driftstones chime shimmer fades when unreadable',
        !sound?.driftHum,
        sound?.driftHum ? 'shimmer stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: Driftstones chime shimmer never throws', false, String(err?.message || err));
    }

    // Reset codex, missions, finale, toys and life-support state through the
    // real New-Expedition path (the same one the menu and "Reset All" call).
    if (typeof resetExpedition === 'function') resetExpedition();
    else {
      codex.reset();
      missions?.reset();
      finale?.reset();
      sound?.setFinale?.(false);
      starship?.setHarmonicDawn(false);
    }
    goTo('bay');
    await waitFadeClear();

    // Verify HUD layout has zero bounding-box overlaps on desktop viewport
    const hudOverlapCheck = () => {
      const ids = ['missionCard', 'hint', 'compass', 'keys', 'hud'];
      const rects = [];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el || el.hidden) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push({ id, r });
      }
      const clashes = [];
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i].r, b = rects[j].r;
          const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          if (overlap) clashes.push(`${rects[i].id}↔${rects[j].id}`);
        }
      }
      return clashes;
    };
    const bayClashes = hudOverlapCheck();
    record('UI: zero HUD overlaps in Bay', bayClashes.length === 0, bayClashes.length ? bayClashes.join(', ') : 'clean layout');

    // Verify Mission Help modal renders contextual next-goal hints cleanly
    ui.toggleHelp(true);
    await nextFrame();
    record('UI: Mission Help modal renders next-goal hint', !ui.helpModal.hidden && ui.helpBody.innerHTML.includes('NEXT GOAL'), 'contextual hints active');
    ui.toggleHelp(false);
    await nextFrame();

    // Keyboard access (#164): without pointer lock Tab is native focus
    // navigation and never toggles the Codex; K toggles it, Escape closes it.
    {
      const key = (code) => {
        const ev = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
        document.body.dispatchEvent(ev);
        return ev.defaultPrevented;
      };
      const isOpen = () => !ui.codexModal.hidden;
      const tabClosedPrevented = key('Tab');
      const tabClosedOpen = isOpen();
      key('KeyK');
      const kOpens = isOpen();
      const tabOpenPrevented = key('Tab');
      const tabKeepsOpen = isOpen();
      key('KeyK');
      const kCloses = !isOpen();
      key('KeyK');
      key('Escape');
      const escCloses = !isOpen();
      record(
        'UI: Tab navigates focus, K toggles the Codex, Escape closes it',
        !document.pointerLockElement && !tabClosedPrevented && !tabClosedOpen && kOpens
          && !tabOpenPrevented && tabKeepsOpen && kCloses && escCloses,
        `tabPrevented=${tabClosedPrevented}/${tabOpenPrevented} tabOpened=${tabClosedOpen} k=${kOpens}/${kCloses} tabKeeps=${tabKeepsOpen} esc=${escCloses}`,
      );
      if (isOpen()) ui.toggleCodex(false);
      await nextFrame();
    }

    // Test Grav-Orb toy in Kestrel Bay (launch + goal scoring!)
    const bayOrb = orbs?.orbs.find((o) => o.id === 'orb-bay');
    if (bayOrb) {
      orbs.resetOrb('orb-bay');
      simStep(0.05);
      await walkRoute('Walk: Bay -> Grav-Orb toy', [[bayOrb.home.x + 1.5, bayOrb.home.z + 1.2]], { expectZone: 'bay', tol: 0.7 });
      await interactWith('orb-bay', { verify: () => bayOrb.vel.length() > 3 || 'orb did not launch' });
      // Aim a clean shot into the floating holo-hoop to verify goal scoring
      bayOrb.group.position.copy(bayOrb.hoop).add(new THREE.Vector3(0.4, 0, 0.4));
      bayOrb.vel.set(-4.5, 0.6, -4.5);
      for (let i = 0; i < 8; i++) simStep(0.03);
      record('Toy: Grav-Orb scores through holo-hoop', codex.orbBest >= 1 && codex.milestones.has('orb'), `best=${codex.orbBest}`);
      record('Toy: Grav-Orb streak recorded for a scored hoop', codex.orbBestStreak >= 1 && bayOrb.streak >= 1, `streak=${bayOrb.streak} best=${codex.orbBestStreak}`);

      // Chain two more goals (scoreCooldown bypassed, the same way the circuit
      // test zeroes the gate cooldown) so the streak reaches 3 — the threshold
      // where the quick goalScore arpeggio is replaced by the distinct streak cascade.
      const streakSpy = [];
      let pristineStreak = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const origStreak = sound.play;
          sound.play = (name, opts) => { streakSpy.push(typeof name === 'string' ? name : String(name)); return origStreak.call(sound, name, opts); };
          pristineStreak = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        const bayScoreBefore = codex.orbScore;
        for (let goal = 0; goal < 2; goal++) {
          bayOrb.scoreCooldown = 0;
          bayOrb.calmT = 0;
          bayOrb.group.position.copy(bayOrb.hoop).add(new THREE.Vector3(0.4, 0, 0.4));
          bayOrb.vel.set(-4.5, 0.6, -4.5);
          for (let i = 0; i < 8; i++) simStep(0.03);
        }
        record(
          'Toy: Grav-Orb chains a 3-goal streak',
          bayOrb.streak >= 3 && codex.orbBestStreak >= 3 && codex.orbScore >= bayScoreBefore + 2,
          `streak=${bayOrb.streak} best=${codex.orbBestStreak}`,
        );
        record(
          'Audio: streak cascade fanfare fires on the 3-goal streak',
          streakSpy.includes('streak'),
          streakSpy.includes('streak') ? '' : `played=[${streakSpy.join(', ')}]`,
        );
        record(
          'Audio: record-breaking plain goal keeps the orbBest fanfare',
          streakSpy.includes('orbBest') && streakSpy.filter((n) => n === 'streak').length === 1,
          streakSpy.includes('orbBest') ? '' : `played=[${streakSpy.join(', ')}]`,
        );
      } finally {
        if (pristineStreak) delete sound.play;
      }

      // Let the orb settle for long enough that the streak lapses and the counter resets.
      bayOrb.vel.set(0, 0, 0);
      for (let i = 0; i < 160; i++) simStep(0.05);
      record('Toy: Grav-Orb streak lapses once the orb settles', bayOrb.streak === 0, `streak after settling=${bayOrb.streak}`);

      // Escalate to a Dynasty: chain six goals (test zeroes the gate cooldown, the
      // same way the 3-goal streak test does) so the streak reaches 6 — the threshold
      // where the quick streak cascade is replaced by the distinct dynasty fanfare.
      const dynastySpy = [];
      let pristineDynasty = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const origPlay = sound.play;
          sound.play = (name, opts) => { dynastySpy.push(typeof name === 'string' ? name : String(name)); return origPlay.call(sound, name, opts); };
          pristineDynasty = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        for (let goal = 0; goal < 6; goal++) {
          bayOrb.scoreCooldown = 0;
          bayOrb.calmT = 0;
          bayOrb.group.position.copy(bayOrb.hoop).add(new THREE.Vector3(0.4, 0, 0.4));
          bayOrb.vel.set(-4.5, 0.6, -4.5);
          for (let i = 0; i < 8; i++) simStep(0.03);
        }
        record(
          'Toy: Grav-Orb chains a 6-goal streak to the dynasty threshold',
          bayOrb.streak >= 6 && codex.orbBestStreak >= 6,
          `streak=${bayOrb.streak} best=${codex.orbBestStreak}`,
        );
        record(
          'Audio: dynasty fanfare fires on the 6-goal streak',
          dynastySpy.includes('dynasty'),
          dynastySpy.includes('dynasty') ? '' : `played=[${dynastySpy.join(', ')}]`,
        );
        record(
          'Audio: plain record goal (orbBest) before the cascade and the dynasty',
          dynastySpy.filter((n) => n === 'orbBest').length === 1
            && dynastySpy.filter((n) => n === 'streak').length === 3
            && dynastySpy.filter((n) => n === 'dynasty').length === 1,
          `played=[${dynastySpy.join(', ')}]`,
        );
      } finally {
        if (pristineDynasty) delete sound.play;
      }

      // Leave the orb settled and calm for the rest of the run — the following
      // walk section traverses the same bay. The settle lapses the streak, which
      // opens the golden bonus window for the next goal.
      bayOrb.vel.set(0, 0, 0);
      for (let i = 0; i < 160; i++) simStep(0.05);

      // Golden bonus window: the broken chain opened a 12 s golden window on
      // the hoop. The next goal through it scores triple points and earns the
      // distinct solar fanfare — and the window closes afterward.
      const goldenSpy = [];
      let pristineGolden = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const origGolden = sound.play;
          sound.play = (name, opts) => { goldenSpy.push(typeof name === 'string' ? name : String(name)); return origGolden.call(sound, name, opts); };
          pristineGolden = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        const goldenBefore = codex.goldenGoals;
        const goldenScoreBefore = codex.orbScore;
        record('Toy: Golden bonus window opens after a broken streak', bayOrb.goldenT > 0, `goldenT=${bayOrb.goldenT.toFixed(2)}`);
        bayOrb.scoreCooldown = 0;
        bayOrb.calmT = 0;
        bayOrb.group.position.copy(bayOrb.hoop).add(new THREE.Vector3(0.4, 0, 0.4));
        bayOrb.vel.set(-4.5, 0.6, -4.5);
        for (let i = 0; i < 8; i++) simStep(0.03);
        record(
          'Toy: a golden goal scores triple points',
          codex.goldenGoals === goldenBefore + 1 && codex.orbScore >= goldenScoreBefore + 3,
          `golden=${codex.goldenGoals} score=${codex.orbScore} (before ${goldenScoreBefore})`,
        );
        record(
          'Audio: golden bonus fanfare fires on a golden goal',
          goldenSpy.includes('solar'),
          goldenSpy.includes('solar') ? '' : `played=[${goldenSpy.join(', ')}]`,
        );
        record('Toy: golden window closes after a golden goal', bayOrb.goldenT === 0, `goldenT=${bayOrb.goldenT}`);
      } finally {
        if (pristineGolden) delete sound.play;
      }

      // Leave the orb settled and calm for the walk section. Keep the bonus
      // window closed — the settle would otherwise open a fresh one.
      bayOrb.streak = 0;
      bayOrb.vel.set(0, 0, 0);
      for (let i = 0; i < 160; i++) simStep(0.05);
    } else {
      record('Toy: Bay Grav-Orb present', false, 'bayOrb missing from speedrun context');
    }

    // =========================================================================
    // 1. KESTREL OUTPOST (SURFACE) — WALKING & INTERACTIONS
    // =========================================================================
    const hw = ROOM.W / 2;
    const hd = ROOM.D / 2;
    const hallZ = (DOOR.z0 + DOOR.z1) / 2;
    const airX = (AIRLOCK.x0 + AIRLOCK.x1) / 2;

    // Observation Bay interactables
    await walkRoute('Walk: Bay start -> Sealed Bulkhead', [[0, hd - 2.0]], { expectZone: 'bay' });
    await interactWith('bayHatch');

    await walkRoute('Walk: Bay -> Command Console', [[hw - 2.4, -5.0]], { expectZone: 'bay' });
    const moodBefore = ctx.settings.stationMood;
    await interactWith('bayConsole', { verify: () => ctx.settings.stationMood !== moodBefore || 'lighting mood did not cycle' });

    await walkRoute('Walk: Bay -> PIP-1 Drone', [[-2.5, 1.5]], { expectZone: 'bay', tol: 1.8 });
    await greetDrone('pip');

    // Bay -> Hallway -> Observation Pod
    await walkRoute(
      'Walk: Bay -> West Hallway -> Observation Pod',
      [
        [-hw + 1.2, hallZ],
        [-hw - 1.5, hallZ],
        [HALL.x0 - 0.5, hallZ],
        [POD.cx + 3.0, POD.cz],
      ],
      { expectZone: 'pod' },
    );

    // Pod Holo Table
    await walkRoute('Walk: Pod -> Holo Table', [[POD.cx + 2.2, POD.cz]], { expectZone: 'pod' });
    const holoBefore = life.podHolo.name;
    await interactWith('podHolo', { expectCue: 'holo', verify: () => life.podHolo.name !== holoBefore || 'holo mode did not change' });

    // Pod Transit Pad (step right onto pad center & verify walking off works too)
    await walkRoute('Walk: Pod -> Orbital Transit Pad', [[pod.pad.x, pod.pad.z]], { expectZone: 'pod', tol: 0.25 });
    controls.yaw = Math.PI / 2;
    controls.pitch = 0;
    simStep(0.02);
    const podAct = actionFor();
    record('Action: Pod Transit Pad ready', podAct?.label === 'TRANSIT', podAct ? podAct.label : 'none');

    // Pod -> Hallway -> Bay -> Airlock -> Ramp -> Apron
    await walkRoute(
      'Walk: Pod -> Hallway -> Bay -> Airlock -> Ramp -> Apron',
      [
        [POD.cx + 3.0, POD.cz],
        [HALL.x0 - 0.5, hallZ],
        [-hw + 1.2, hallZ],
        [airX, -hd + 1.5],
        [airX, AIRLOCK.zIn - 1.2],
        [airX, AIRLOCK.zOut - 0.8],
        [airX, AIRLOCK.rampEnd - 2.0],
      ],
      { expectZone: 'outdoors' },
    );
    record('Elevation: descended airlock ramp to apron', controls.pos.y < -2.0, `y=${controls.pos.y.toFixed(2)}`);

    // TERN-2 Scout Drone on Apron (wait until it orbits over the clear apron in front of the airlock ramp)
    const tern = life.drones.find((x) => x.id === 'tern');
    if (tern) {
      for (let i = 0; i < 800 && !(tern.worldPos.z > -18 && tern.worldPos.x < 4 && tern.worldPos.x > -14); i++) simStep(0.05);
      await walkRoute('Walk: Apron -> TERN-2 Drone', [[tern.worldPos.x, tern.worldPos.z + 2.0]], { expectZone: 'outdoors', tol: 2.5 });
    }
    await greetDrone('tern');

    // Board Ibis-7 Shuttle on foot via its ramp!
    const rampBottomX = PAD.x + 1.3;
    const rampBottomZ = PAD.z + 6.4;
    await walkRoute(
      'Walk: Apron -> Ibis-7 Ramp -> Cabin -> Cockpit',
      [
        [rampBottomX, rampBottomZ + 2.0],
        [rampBottomX, rampBottomZ],
        [rampBottomX, PAD.z + 2.6],
        [rampBottomX, PAD.z],
        [PAD.x + 4.8, PAD.z],
      ],
      { expectZone: 'cockpit', tol: 0.6 },
    );
    const seatAct = actionFor();
    record('Action: Ibis-7 Cockpit seat ready', seatAct?.label === 'SEAT', seatAct ? seatAct.label : 'none');
    await interactWith('shuttlePilot', {
      verify: () => controls.mode === 'fly' || 'shuttlePilot did not enter fly mode',
    });
    leaveVehicle();
    simStep(0.05);

    // Walk back down the shuttle ramp to the apron, test boarding hatch, then walk to Rover
    await walkRoute(
      'Walk: Ibis-7 Cabin -> Ramp -> Apron',
      [
        [rampBottomX, PAD.z],
        [rampBottomX, PAD.z + 2.6],
        [rampBottomX, rampBottomZ + 1.2],
      ],
      { expectZone: 'outdoors', tol: 0.9 },
    );
    await interactWith('shuttleHatch', {
      verify: () => controls.zone === 'cabin' || 'shuttleHatch did not board cabin',
    });
    await walkRoute(
      'Walk: Ibis-7 Cabin -> Ramp -> Rover',
      [
        [rampBottomX, PAD.z],
        [rampBottomX, PAD.z + 2.6],
        [rampBottomX, rampBottomZ + 1.5],
        [rover.x - 2.8, rover.z],
      ],
      { expectZone: 'outdoors', tol: 1.2 },
    );

    // Board Rover via gaze interactable, drive it, toggle headlights, exit
    const roverAct = actionFor();
    record('Action: Rover enter ready', roverAct?.label === 'ENTER', roverAct ? roverAct.label : 'none');
    await interactWith('roverBoard', {
      verify: () => controls.mode === 'drive' || 'roverBoard did not enter drive mode',
    });
    record('Vehicle: entered Rover drive mode', controls.mode === 'drive', `mode=${controls.mode}`);
    const rx0 = rover.x;
    const rz0 = rover.z;
    controls.keys.add('KeyW');
    for (let i = 0; i < 25; i++) simStep(0.04);
    controls.keys.delete('KeyW');
    const roverMoved = Math.hypot(rover.x - rx0, rover.z - rz0);
    record('Vehicle: Rover drives freely on apron', roverMoved > 2.0, `moved ${roverMoved.toFixed(1)}m`);
    const hlOn = rover.toggleHeadlights();
    record('Vehicle: Rover headlights toggle', hlOn === true, 'ON');
    rover.toggleHeadlights();

    // Test Serath Rover Circuit (drive through all 5 glowing apron gates!)
    if (circuit) {
      // Spy on the real play path so the record/medal fanfares can be asserted.
      const played = [];
      let pristinePlay = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (name, opts) => { played.push(typeof name === 'string' ? name : String(name)); return orig.call(sound, name, opts); };
          pristinePlay = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        // Seed a gold-tier best first, so the HUD status line can be checked for
        // the BEST + MEDAL readout mid-lap — and the record lap earns the (new)
        // gold medal, the headliner of the medal ceremony.
        codex.roverBestSec = 12.0;
        circuit.bestSec = 12.0;
        for (const g of circuit.gates) {
          rover.x = g.pos.x;
          rover.z = g.pos.z;
          rover.speed = 12;
          rover.place();
          circuit.cooldown = 0;
          simStep(0.05);
        }
        // After the 5-gate run, the lap is running (waiting on the finish gate) —
        // the status line must carry the seeded best time AND its medal.
        const midLap = circuit.active ? circuit.statusText : null;
        record(
          'Toy: Rover Circuit HUD shows the best lap mid-lap',
          Boolean(midLap && /BEST/.test(midLap) && midLap.includes('12.00')),
          midLap ?? 'lap did not start',
        );
        record(
          'Toy: Rover Circuit HUD shows the best medal mid-lap',
          Boolean(midLap && /GOLD/.test(midLap)),
          midLap ?? 'lap did not start',
        );
        // The live pace readout: a fresh lap is on pace for gold, and the pace
        // drops (then disappears) as the lap burns toward bronze and past it.
        record(
          'Toy: Rover Circuit HUD shows the projected medal pace mid-lap',
          Boolean(midLap && /GOLD PACE/.test(midLap)),
          midLap ?? 'lap did not start',
        );
        const savedElapsed = circuit.elapsed;
        circuit.elapsed = 25;
        const bronzeLap = circuit.statusText;
        record(
          'Toy: Rover Circuit pace drops to bronze when the lap runs long',
          Boolean(bronzeLap && /BRONZE PACE/.test(bronzeLap)),
          bronzeLap ?? 'lap did not start',
        );
        circuit.elapsed = 60;
        const noMedalLap = circuit.statusText;
        record(
          'Toy: Rover Circuit hides the pace once no medal is reachable',
          Boolean(noMedalLap && !/PACE/.test(noMedalLap)),
          noMedalLap ?? 'lap did not start',
        );
        // The next gate pulses in the projected medal's color, so the pace is
        // visible on the track itself — gold while on pace, dim off the lap.
        const savedNext = circuit.nextIndex;
        circuit.nextIndex = 1;
        circuit.elapsed = 10;
        circuit.update(0.05, 1.0, { aboard: false, mode: 'drive', rover });
        record(
          'Toy: Rover Circuit next gate pulses in the projected medal color',
          circuit.gates[1].mat.color.getHex() === 0xffd700,
          `color=${circuit.gates[1].mat.color.getHex()}`,
        );
        record(
          'Toy: Rover Circuit off-lap gates stay dim',
          circuit.gates[2].mat.color.getHex() === 0x62b8aa,
          `color=${circuit.gates[2].mat.color.getHex()}`,
        );
        circuit.nextIndex = savedNext;
        circuit.elapsed = savedElapsed;
        // Cross Start/Finish gate 0 to finish the lap — a record lap AND the
        // first gold-medal ceremony, so the medal fanfare fires instead of newRecord.
        rover.x = circuit.gates[0].pos.x;
        rover.z = circuit.gates[0].pos.z;
        rover.speed = 14;
        rover.place();
        circuit.cooldown = 0;
        simStep(0.05);
        record('Toy: Rover Circuit full 5-gate lap recorded', codex.roverBestSec !== null && codex.milestones.has('circuit'), `best=${codex.roverBestSec}s`);
        record(
          'Toy: Rover Circuit stamps the lap medal and persists it',
          codex.circuitMedals.has('gold') && codex.circuitMedals.size === 1,
          `medals=[${[...codex.circuitMedals].join(', ')}]`,
        );
        record(
          'Audio: circuit medal fanfare fires on the first-tier medal',
          played.includes('medal') && !played.includes('newRecord'),
          played.includes('medal') ? '' : `played=[${played.join(', ')}]`,
        );
        // A second record lap with no new medal (gold already earned) keeps the
        // sparkling record fanfare instead of the medal stamp.
        codex.roverBestSec = 0.99;
        circuit.bestSec = 0.99;
        for (const g of circuit.gates) {
          rover.x = g.pos.x;
          rover.z = g.pos.z;
          rover.speed = 12;
          rover.place();
          circuit.cooldown = 0;
          simStep(0.05);
        }
        rover.x = circuit.gates[0].pos.x;
        rover.z = circuit.gates[0].pos.z;
        rover.speed = 14;
        rover.place();
        circuit.cooldown = 0;
        simStep(0.05);
        record(
          'Audio: plain record lap without a new medal keeps the newRecord fanfare',
          played.includes('newRecord'),
          played.includes('newRecord') ? '' : `played=[${played.join(', ')}]`,
        );
        record(
          'Toy: Rover Circuit medal fires only once per tier',
          played.filter((n) => n === 'medal').length === 1,
          `medal=${played.filter((n) => n === 'medal').length} newRecord=${played.filter((n) => n === 'newRecord').length}`,
        );
        record(
          'Toy: Rover Circuit carries the persisted best into the circuit',
          circuit.bestSec === codex.roverBestSec && circuit.bestSec !== null,
          `circuit=${circuit.bestSec}s codex=${codex.roverBestSec}s`,
        );
      } finally {
        if (pristinePlay) delete sound.play;
      }
    } else {
      record('Circuit: section present', false, 'circuit missing from speedrun context');
    }

    leaveVehicle();
    simStep(0.05);
    record('Vehicle: exited Rover cleanly', controls.mode === 'walk', `mode=${controls.mode}`);

    // Mining Camp 04 & Crystal Cluster Sampling + Radar Pulse
    goTo('camp');
    await waitFadeClear();
    await walkRoute(
      'Walk: Mining Camp 04 -> Deep-Core Rig',
      [[outside.camp.x - 6.5, outside.camp.z - 4.0]],
      { expectZone: 'miningCamp', tol: 1.2 },
    );
    await interactWith('miningRig', {
      verify: () => (life.miningActive && codex.milestones.has('mining')) || 'mining rig did not activate',
    });

    // Audio: the extractor hum engages while the rig runs (through the real
    // sound.update path) and fades the moment the rig goes back to standby.
    try {
      await ensureAudioRunning();
      const camp = outside.camp;
      sound?.update?.({
        zone: 'outdoors',
        camera,
        mining: { x: camp.x, y: camp.y + 2, z: camp.z, active: true, dist: 8 },
        spaceMix: 0,
      });
      const after = sound?.miningHum;
      record(
        'Audio: mining extractor hum engages while the rig runs',
        Boolean(after && after.gain > 0 && after.gain <= 0.5),
        after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
      );
      sound?.update?.({ zone: 'outdoors', camera, mining: null, spaceMix: 0 });
      record(
        'Audio: mining extractor hum fades with the rig on standby',
        !sound?.miningHum,
        sound?.miningHum ? 'hum stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: mining extractor hum never throws', false, String(err?.message || err));
    }

    // Audio: Serath wind is present at the camp — zone 'miningCamp' is not
    // 'outdoors' to the audio bed, so it used to read as a silent rock field.
    // The bed is driven by the live game loop, which races the poll on slow
    // software renderers — so the loop is paused, the real update() path is
    // driven with the same zone the game loop passes, and the crossfade must
    // climb past halfway. The loop is restored in a finally block.
    try {
      await ensureAudioRunning();
      let loopStopped = false;
      try {
        stopLoop?.();
        loopStopped = true;
        // Simulate a fresh entry into the camp — the bed starts clean, so the
        // assertion actually proves zone 'miningCamp' lights the wind rather
        // than trusting an already-climbing bed left by the walk.
        if (sound?._bedMix) sound._bedMix.wind = 0;
        let wind = 0;
        for (let i = 0; i < 150; i++) {
          sound?.update?.({ zone: 'miningCamp', camera, spaceMix: 0 });
          wind = Math.sin((sound?._bedMix?.wind ?? 0) * Math.PI * 0.5);
          if (wind >= 0.5) break;
          await nextFrame();
        }
        record(
          'Audio: Serath wind engages at Mining Camp 04',
          wind >= 0.5,
          `windGain=${wind.toFixed(3)}`,
        );
      } finally {
        if (loopStopped) restartLoop?.();
      }
    } catch (err) {
      record('Audio: Serath wind engages at Mining Camp 04', false, String(err?.message || err));
    }

    // World: Serath Wind Drift — the ambient dust streams across the open
    // frontier. Snapshot the mote positions, advance, and require the motes to
    // have moved (a live drift, not a frozen particle burst) and the layer to
    // be faded in with real opacity.
    try {
      const dustFront = life?.dustFront;
      if (!dustFront) {
        record('World: Serath Wind Drift streams across the open frontier', false, 'dust layer missing');
      } else {
        const snapshot = dustFront.geometry.attributes.position.array.slice();
        simStep(0.05);
        await nextFrame();
        const live = dustFront.geometry.attributes.position.array;
        // Require the x drift specifically — the gentle vertical bob alone
        // must not satisfy the guard (a frozen drift behind a living bob is
        // what the guard exists to catch).
        let moved = false;
        for (let i = 0; i < live.length; i += 3) if (Math.abs(live[i] - snapshot[i]) > 1e-6) { moved = true; break; }
        record(
          'World: Serath Wind Drift streams across the open frontier',
          dustFront.visible && (life?.dustFrontOpacity ?? 0) > 0.12 && moved,
          `opacity=${(life?.dustFrontOpacity ?? 0).toFixed(2)} visible=${dustFront.visible} moved=${moved}`,
        );
      }
    } catch (err) {
      record('World: Serath Wind Drift streams across the open frontier', false, String(err?.message || err));
    }

    // World: VESK-4 Camp Scout Drone — the mining rig's own escort patrols the
    // camp apron. Snapshot its position, advance, and require it to have moved
    // (a live patrol, not a frozen hover); a second check walks up and greets
    // it through the real pitch path.
    try {
      const vesk = life?.drones.find((x) => x.id === 'vesk');
      if (!vesk) {
        record('World: VESK-4 camp scout drone patrols the apron', false, 'drone missing');
      } else {
        const before = vesk.worldPos.clone();
        simStep(0.05);
        await nextFrame();
        const live = vesk.worldPos;
        // Require horizontal movement specifically — the gentle vertical bob
        // alone must not satisfy the guard (a frozen patrol behind a living
        // bob is what the guard exists to catch). Orbital speed is bounded
        // below at ~0.44 m/s, so this window is safe from a frame-phase lull.
        const moved = Math.hypot(live.x - before.x, live.z - before.z) > 1e-4;
        record(
          'World: VESK-4 camp scout drone patrols the apron',
          moved && vesk.mesh.visible,
          `moved=${moved} pos=(${live.x.toFixed(1)}, ${live.y.toFixed(1)}, ${live.z.toFixed(1)})`,
        );
        await greetDrone('vesk');
        // Teleport back to the rig — the grav-orb below needs the player in
        // the camp's clear west/south apron, not stranded beside the drone.
        controls.teleport(
          new THREE.Vector3(outside.camp.x - 6.5, ctx.groundHeight ? ctx.groundHeight(outside.camp.x - 6.5, outside.camp.z - 4.0) : outside.camp.y, outside.camp.z - 4.0),
          -Math.PI / 2, 0,
        );
        simStep(0.05);
      }
    } catch (err) {
      record('World: VESK-4 camp scout drone patrols the apron', false, String(err?.message || err));
    }

    // Mining Camp 04 Grav-Orb toy (launch + hoop goal — the same Striker test the
    // bay and concourse orbs get, against the camp's own clear apron bounds)
    const campOrb = orbs?.orbs.find((o) => o.id === 'orb-camp');
    if (campOrb) {
      orbs.resetOrb('orb-camp');
      simStep(0.05);
      await interactWith('orb-camp', { verify: () => campOrb.vel.length() > 3 || 'camp orb did not launch' });
      // Aim a clean shot into the floating holo-hoop to verify goal scoring
      const campScoreBefore = codex.orbScore;
      campOrb.group.position.copy(campOrb.hoop).add(new THREE.Vector3(0.4, 0, 0.4));
      campOrb.vel.set(-4.5, 0.6, -4.5);
      for (let i = 0; i < 8; i++) simStep(0.03);
      record('Toy: Camp Grav-Orb scores through holo-hoop', codex.orbScore > campScoreBefore && campOrb.streak >= 1, `score=${campScoreBefore}->${codex.orbScore} streak=${campOrb.streak}`);
      // The camp hoop must clear the camp equipment and sit above the terrain
      record(
        'Toy: Camp Grav-Orb hoop sits clear of the rig and above the ground',
        Math.hypot(campOrb.hoop.x - outside.camp.x, campOrb.hoop.z - outside.camp.z) > 3.2 && campOrb.hoop.y > outside.camp.y + 0.5 && campOrb.hoop.y - outside.camp.y < 3.4,
        `hoop at (${campOrb.hoop.x.toFixed(1)}, ${campOrb.hoop.y.toFixed(1)}, ${campOrb.hoop.z.toFixed(1)}) target camp (${outside.camp.x.toFixed(1)}, ${outside.camp.z.toFixed(1)})`,
      );
      // Re-home the orb so the return walk and the pristine-reset assertion see it still.
      orbs.resetOrb('orb-camp');
      simStep(0.05);
    } else {
      record('Toy: Camp Grav-Orb present', false, 'campOrb missing from speedrun context');
    }

    // Scan 3 distinct Serath crystal species & trigger Radar Pulse (completes Chapter 2!)
    triggerRadarPulse();
    record('Scanner: Radar pulse triggered on Serath', Boolean(interactables.pulse), 'pulse active');

    // Audio: marked crystals within hearing answer the pulse. Teleport next to
    // the first unscanned cluster (the same seam the species loop uses), then
    // spy on the real play() path and assert the wiring fires the cue at the
    // cluster's own species frequency.
    const sparkle = outside.crystals.find((c) => !codex.crystals.has(c.index));
    if (sparkle && controls?.teleport) {
      const sparkleY = ctx.groundHeight ? ctx.groundHeight(sparkle.x - 4.2, sparkle.z) : sparkle.y;
      controls.teleport(new THREE.Vector3(sparkle.x - 4.2, sparkleY, sparkle.z), -Math.PI / 2, 0);
      simStep(0.05);
      const played = [];
      let pristine = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (name, opts) => { played.push({ name, opts }); return orig.call(sound, name, opts); };
          pristine = true;
          triggerRadarPulse();
          const pings = played.filter((p) => p.name === 'crystalPing');
          const expectedFreq = CRYSTAL_HZ[sparkle.typeIndex % CRYSTAL_HZ.length];
          const freqOk = pings.some((p) => Math.abs(p.opts.freq - expectedFreq) < 0.5);
          record(
            'Audio: crystals answer the radar pulse',
            pings.length >= 1 && freqOk,
            pings.length >= 1 ? `${pings.length} ping(s) · nearest ${Math.round(pings[0].opts.freq)} Hz` : 'no pings fired',
          );
        } else {
          record('Audio: crystals answer the radar pulse', false, 'sound unavailable');
        }
      } catch (err) {
        record('Audio: crystals answer the radar pulse', false, String(err?.message || err));
      } finally {
        if (pristine) delete sound.play;
      }
    }
    const seenTypes = new Set();
    for (const c of outside.crystals) {
      if (seenTypes.has(c.typeIndex)) continue;
      seenTypes.add(c.typeIndex);
      const standY = ctx.groundHeight ? ctx.groundHeight(c.x - 4.2, c.z) : c.y;
      controls.teleport(new THREE.Vector3(c.x - 4.2, standY, c.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith(`crystal-${c.index}`, {
        label: `Interact: Serath Crystal Species #${seenTypes.size}`,
        verify: () => codex.crystalTypes.size >= seenTypes.size || 'codex species count did not increment',
      });
      if (seenTypes.size >= 3) break;
    }

    // Audio: the crystal resonance hum must engage near a cluster (through the
    // real sound.update path) and fade to nothing once no cluster is nearby.
    const humCrystal = outside.crystals[0];
    try {
      await ensureAudioRunning();
      sound?.update?.({
        zone: 'outdoors',
        camera,
        crystal: {
          x: humCrystal.x,
          y: humCrystal.y + 2,
          z: humCrystal.z,
          freq: CRYSTAL_HZ[humCrystal.typeIndex % CRYSTAL_HZ.length],
          scanned: codex.crystals.has(humCrystal.index),
          dist: 6,
        },
      });
      const after = sound?.crystalHum;
      record(
        'Audio: crystal resonance hum engages near a cluster',
        Boolean(after && after.gain > 0 && after.gain <= 0.12),
        after ? `gain=${after.gain.toFixed(3)} · freq=${after.freq} Hz · scanned=${after.scanned}` : 'hum did not engage',
      );
      sound?.update?.({ zone: 'outdoors', camera, crystal: null });
      record(
        'Audio: crystal resonance hum fades with no nearby cluster',
        !sound?.crystalHum,
        sound?.crystalHum ? 'hum stayed engaged' : 'faded out',
      );
      // Audio: milestone toasts must fire the milestone fanfare through the real
      // codex → onNotify → sound path (no codex state mutation).
      const played = [];
      let pristine = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (name, opts) => { played.push(name); return orig.call(sound, name, opts); };
          pristine = true;
          codex.onNotify('SURVEY MILESTONE', 'Test Milestone');
          record(
            'Audio: milestone fanfare fires via the codex onNotify path',
            played.includes('milestone'),
            played.includes('milestone') ? '' : `played=[${played.join(', ')}]`,
          );
        } else {
          record('Audio: milestone fanfare fires via the codex onNotify path', false, 'sound unavailable');
        }
      } catch (err) {
        record('Audio: milestone fanfare never throws', false, String(err?.message || err));
      } finally {
        if (pristine) delete sound.play;
      }
    } catch (err) {
      record('Audio: crystal resonance hum never throws', false, String(err?.message || err));
    }

    // Signal Ridge beacon — the landmark on the road: re-arm it and confirm the
    // survey milestone records and the ring fires, the same interaction a
    // player does in the world. The beacon now holds a lit signal after re-arm:
    // a persistent additive pillar and a soft spatial hum that fades with
    // distance, both through the real paths — the world's waymark stays lit
    // for the whole approach to the camp instead of flashing once.
    if (outside?.beacon) {
      record('World: Signal Ridge beacon is dark before re-arm', !outside.beacon.isHeld() && !outside.beacon.beam?.visible && !outside.beacon.ring?.visible, '');
      const standX = outside.beacon.x + 4.4;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.beacon.z) : outside.beacon.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.beacon.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('signalRidge', {
        label: 'Interact: Signal Ridge beacon',
        expectCue: 'signal',
        verify: () => codex.milestones.has('ridge') || 'Signal Ridge milestone not recorded',
      });
      record('World: Signal Ridge beacon rings on re-arm', outside.beacon.ring?.visible === true, '');
      record('World: Signal Ridge beacon holds its signal after re-arm', outside.beacon.isHeld() === true, '');
      // The held beam fades in over ~1.4 s — let the frame loop run past the fade.
      for (let i = 0; i < 40; i++) simStep(0.05);
      record('World: Signal Ridge beacon beam is visibly held', outside.beacon.beam?.visible === true, outside.beacon.beam?.visible ? `opacity=${outside.beacon.beam.material.opacity.toFixed(3)}` : 'beam stayed dark');

      // Audio: the held hum engages through the real sound.update path and
      // fades with the hold — the same contract as the mining hum.
      try {
        await ensureAudioRunning();
        const b = outside.beacon;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          beacon: { x: b.x, y: b.y + 4, z: b.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.beaconHum;
        record(
          'Audio: Signal Ridge beacon hum engages while the beacon holds',
          Boolean(after && after.gain > 0 && after.gain <= 0.3),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          beacon: { x: b.x, y: b.y + 4, z: b.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Signal Ridge beacon hum fades when the beacon is disarmed',
          !sound?.beaconHum,
          sound?.beaconHum ? 'hum stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Signal Ridge beacon hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the beacon held — sim one
      // real frame so the hum plumbing (isHeld -> sound.update) runs with the
      // player standing next to the spire. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.beacon.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.beacon.x + 30, outside.beacon.z) : outside.beacon.y, outside.beacon.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // Resonant Choir Spire — the rare triple-axis crystal landmark: resonate it
    // and confirm the milestone records, the chord rings fire and the spire
    // holds its lit state — the same interaction a surveyor does in the world.
    // The species the spire reveals still counts as a discovery (it is the
    // rarest species, hard to find), so the chapter-2 task advances too.
    if (outside?.spire) {
      record('World: Choir Spire is dark before resonance', !outside.spire.isHeld() && !outside.spire.beam?.visible && !outside.spire.pulseRings?.some((m) => m.visible), '');
      const standX = outside.spire.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.spire.z) : outside.spire.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.spire.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('choirSpire', {
        label: 'Interact: Resonant Choir Spire',
        expectCue: 'choir',
        verify: () => codex.milestones.has('spire') || 'Choir Spire milestone not recorded',
      });
      record('World: Choir Spire fires its chord rings', outside.spire.pulseRings?.some((m) => m.visible) === true, '');
      record('World: Choir Spire holds its lit state after resonance', outside.spire.isHeld() === true, '');
      record('World: Choir Spire reveals the singing-spire species', codex.crystalTypes.has('singing-spire'), '');
      // The held beam fades in over ~1.8 s — let the frame loop run past the fade.
      for (let i = 0; i < 40; i++) simStep(0.05);
      record('World: Choir Spire beam is visibly held', outside.spire.beam?.visible === true, outside.spire.beam?.visible ? `opacity=${outside.spire.beam.material.opacity.toFixed(3)}` : 'beam stayed dark');

      // Audio: the held hum engages through the real sound.update path and
      // fades with the hold — the same contract as the mining and beacon hums.
      try {
        await ensureAudioRunning();
        const sp = outside.spire;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          spire: { x: sp.x, y: sp.y + 4, z: sp.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.spireHum;
        record(
          'Audio: Choir Spire hum engages while the spire holds',
          Boolean(after && after.gain > 0 && after.gain <= 0.24),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          spire: { x: sp.x, y: sp.y + 4, z: sp.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Choir Spire hum fades when the spire is disarmed',
          !sound?.spireHum,
          sound?.spireHum ? 'hum stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Choir Spire hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the spire held — sim one
      // real frame so the hum plumbing (isHeld -> sound.update) runs with the
      // player standing next to the spire. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.spire.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.spire.x + 30, outside.spire.z) : outside.spire.y, outside.spire.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // Piezo Cavity — the hidden twilight landmark: quiet at noon, resonating
    // at low sun, rings on listen and records the milestone. The sun is set
    // directly — the same value the world itself reads — so the resonance is
    // exercised deterministically; it is restored before the pristine check.
    if (outside?.cavity) {
      record('World: Piezo Cavity is silent at noon', !outside.cavity.isResonating() && outside.cavity.resonance === 0 && !outside.cavity.ring?.visible && !outside.cavity.beam?.visible && !outside.cavity.pool?.visible, '');
      const sunBefore = ctx.settings?.sun ?? 0.3;
      ctx.settings.sun = 0.08;
      for (let i = 0; i < 45; i++) simStep(0.05);
      record('World: Piezo Cavity resonates at low sun', outside.cavity.resonance > 0.5 && outside.cavity.isResonating(), `res=${outside.cavity.resonance.toFixed(2)}`);
      record('World: Piezo Cavity shows its shimmer while resonating', outside.cavity.beam?.visible === true && outside.cavity.pool?.visible === true && (outside.cavity.crystalMat?.opacity ?? 0) > 0.66, `opacity=${outside.cavity.crystalMat?.opacity?.toFixed(2)}`);
      ctx.settings.sun = sunBefore;

      const standX = outside.cavity.x + 5.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.cavity.z) : outside.cavity.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.cavity.z), Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('piezoCavity', {
        label: 'Interact: Piezo Cavity',
        expectCue: 'cavity',
        verify: () => codex.milestones.has('cavity') || 'Piezo Cavity milestone not recorded',
      });
      record('World: Piezo Cavity rings on listen', outside.cavity.ring?.visible === true, '');
      // Let the ring rise and fade — the same one-shot pulse the listen fires.
      for (let i = 0; i < 45; i++) simStep(0.05);
      record('World: Piezo Cavity ring fades after the pulse', !outside.cavity.ring?.visible, '');

      // Audio: the held hum engages through the real sound.update path and
      // fades when the cavity is quiet — the same contract as the beacon.
      try {
        await ensureAudioRunning();
        const c = outside.cavity;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          cavity: { x: c.x, y: c.y + 2, z: c.z, active: true, dist: 8, res: 1 },
          spaceMix: 0,
        });
        const after = sound?.cavityHum;
        record(
          'Audio: Piezo Cavity hum engages while the cavity resonates',
          Boolean(after && after.gain > 0 && after.gain <= 0.3),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          cavity: { x: c.x, y: c.y + 2, z: c.z, active: false, dist: 8, res: 1 },
          spaceMix: 0,
        });
        record(
          'Audio: Piezo Cavity hum fades when the cavity is quiet',
          !sound?.cavityHum,
          sound?.cavityHum ? 'hum stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Piezo Cavity hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running — sim one real frame so the hum
      // plumbing (isResonating -> sound.update) runs with the player nearby.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.cavity.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.cavity.x + 30, outside.cavity.z) : outside.cavity.y, outside.cavity.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // Meridian Lens — the survey post on the ridge: dark before the survey,
    // rings the lens and every landmark on the frontier when aligned, and holds
    // a lit survey beam afterwards — the same interaction a surveyor does in
    // the world. The survey reaches the beacon, the spire and the cavity with
    // one action, so the whole frontier answers the survey.
    if (outside?.lens) {
      record('World: Meridian Lens is dark before the survey', !outside.lens.isHeld() && !outside.lens.ring?.visible && !outside.lens.beam?.visible && !outside.lens.daisRing?.visible, '');
      const standX = outside.lens.x + 4.4;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.lens.z) : outside.lens.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.lens.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('meridianLens', {
        label: 'Interact: Meridian Lens',
        expectCue: 'survey',
        verify: () => codex.milestones.has('lens') || 'Meridian Lens milestone not recorded',
      });
      record('World: Meridian Lens rings on survey', outside.lens.ring?.visible === true, '');
      record('World: Meridian Lens holds its survey after aligning', outside.lens.isHeld() === true, '');
      record('World: the survey reaches the beacon', outside.beacon?.ring?.visible === true, '');
      record('World: the survey reaches the Choir Spire', outside.spire?.pulseRings?.some((m) => m.visible) === true, '');
      record('World: the survey reaches the Piezo Cavity', outside.cavity?.ring?.visible === true, '');
      // Let the lens fade in and the landmark rings rise and fade.
      for (let i = 0; i < 70; i++) simStep(0.05);
      record('World: Meridian Lens beam is visibly held', outside.lens.beam?.visible === true, outside.lens.beam?.visible ? `opacity=${outside.lens.beam.material.opacity.toFixed(3)}` : 'beam stayed dark');
      record('World: Meridian Lens dais ring lights with the hold', outside.lens.daisRing?.visible === true, '');
      record('World: the survey rings fade after the pulse', !outside.beacon?.ring?.visible && !outside.spire?.pulseRings?.some((m) => m.visible) && !outside.cavity?.ring?.visible, 'survey rings did not clear');

      // Audio: the held hum engages through the real sound.update path and
      // fades with the hold — the same contract as the beacon and the spire.
      try {
        await ensureAudioRunning();
        const ln = outside.lens;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          lens: { x: ln.x, y: ln.y + 6, z: ln.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.lensHum;
        record(
          'Audio: Meridian Lens hum engages while the lens holds',
          Boolean(after && after.gain > 0 && after.gain <= 0.3),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          lens: { x: ln.x, y: ln.y + 6, z: ln.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Meridian Lens hum fades when the lens is disarmed',
          !sound?.lensHum,
          sound?.lensHum ? 'hum stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Meridian Lens hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the lens held — sim one
      // real frame so the hum plumbing (isHeld -> sound.update) runs with the
      // player standing next to the lens. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.lens.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.lens.x + 30, outside.lens.z) : outside.lens.y, outside.lens.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // Windvane — the weather instrument on the Signal Ridge: always alive
    // (derived, never a stored hold), snapping onto the wind bearing when a
    // reading is logged. No hold means there is nothing to reset but the ring
    // and the snap snapshot — the same one-shot pattern as the cavity.
    if (outside?.windvane) {
      record('World: Windvane is idle before the reading', !outside.windvane.ring?.visible && !outside.windvane.snapping(), '');
      const standX = outside.windvane.x + 4.2;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.windvane.z) : outside.windvane.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.windvane.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('windvane', {
        label: 'Interact: Windvane',
        expectCue: 'vane',
        verify: () => codex.milestones.has('windwatch') || 'Windvane milestone not recorded',
      });
      record('World: Windvane fires its ring on the reading', outside.windvane.ring?.visible === true, '');
      record('World: Windvane snaps onto the wind bearing', outside.windvane.snapping() === true, '');
      // Let the ring rise and fade — the same one-shot pulse the cavity rings.
      for (let i = 0; i < 40; i++) simStep(0.05);
      record('World: Windvane ring fades after the reading', !outside.windvane.ring?.visible, '');
      record('World: Windvane resumes its idle wobble', !outside.windvane.snapping(), '');

      // Audio: the vane's whistle engages through the real sound.update path
      // while the player is near the ridge and fades when the vane is gone —
      // the same contract as the beacon's held hum, but always-on (derived).
      try {
        await ensureAudioRunning();
        const w = outside.windvane;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          vane: { x: w.x, y: w.y + 8.9, z: w.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.vaneHum;
        record(
          'Audio: Windvane whistle engages near the ridge',
          Boolean(after && after.gain > 0 && after.gain <= 0.06),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'whistle did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          vane: { x: w.x, y: w.y + 8.9, z: w.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Windvane whistle fades when the vane is unreadable',
          !sound?.vaneHum,
          sound?.vaneHum ? 'whistle stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Windvane whistle never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running — sim one real frame so the hum
      // plumbing (derived from position -> sound.update) runs with the player
      // standing next to the vane. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.windvane.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.windvane.x + 30, outside.windvane.z) : outside.windvane.y, outside.windvane.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // Hollow Spire — the broken survey tower on the far western mesa rim: a
    // derelict ruin, distinct from the Engineered Signal Ridge (a live
    // waymark) and the Piezo Cavity (a derived twilight landmark). Awakening
    // it rings the ring, holds the cold signal pillar and records the milestone.
    if (outside?.hollow) {
      record('World: Hollow Spire is broken and dark before awakening', !outside.hollow.isHeld() && !outside.hollow.ring?.visible && !outside.hollow.beam?.visible && !outside.hollow.collar?.visible, '');
      const standX = outside.hollow.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.hollow.z) : outside.hollow.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.hollow.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('hollowSpire', {
        label: 'Interact: Hollow Spire',
        expectCue: 'hollow',
        verify: () => codex.milestones.has('hollow') || 'Hollow Spire milestone not recorded',
      });
      record('World: Hollow Spire rings on awakening', outside.hollow.ring?.visible === true, '');
      record('World: Hollow Spire holds its signal after awakening', outside.hollow.isHeld() === true, '');
      // The held beam fades in over ~1.4 s — let the frame loop run past the fade.
      for (let i = 0; i < 40; i++) simStep(0.05);
      record('World: Hollow Spire beam is visibly held', outside.hollow.beam?.visible === true, outside.hollow.beam?.visible ? `opacity=${outside.hollow.beam.material.opacity.toFixed(3)}` : 'beam stayed dark');
      record('World: Hollow Spire collar lights with the hold', outside.hollow.collar?.visible === true, outside.hollow.collar?.visible ? `color=${outside.hollow.collar.material.color.getHexString()}` : 'collar stayed dark');

      // Audio: the held drone engages through the real sound.update path and
      // fades with the hold — the same contract as the beacon, but colder.
      try {
        await ensureAudioRunning();
        const h = outside.hollow;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          hollow: { x: h.x, y: h.y + 4, z: h.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.hollowHum;
        record(
          'Audio: Hollow Spire drone engages while the spire holds',
          Boolean(after && after.gain > 0 && after.gain <= 0.22),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'drone did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          hollow: { x: h.x, y: h.y + 4, z: h.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Hollow Spire drone fades when the spire is disarmed',
          !sound?.hollowHum,
          sound?.hollowHum ? 'drone stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Hollow Spire drone never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the hollow held — sim one
      // real frame so the hum plumbing (isHeld -> sound.update) runs with the
      // player standing next to the spire. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.hollow.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.hollow.x + 30, outside.hollow.z) : outside.hollow.y, outside.hollow.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // The Driftstones — a ring of nine basalt stones on the western plains,
    // distinct from the Hollow Spire (a broken ruin) and the Windvane (a single
    // instrument): a wind-worn circle that rings once on interaction. A derived
    // landmark — the stones shimmer with proximity, never a stored hold — and a
    // fresh expedition drops only the one-shot ring and the glow.
    if (outside?.drift) {
      record('World: Driftstones are dark before ringing', !outside.drift.ring?.visible, '');
      const standX = outside.drift.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.drift.z) : outside.drift.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.drift.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('driftstones', {
        label: 'Interact: Driftstones',
        expectCue: 'driftstone',
        verify: () => codex.milestones.has('driftstones') || 'Driftstones milestone not recorded',
      });
      record('World: Driftstones ring on awakening', outside.drift.ring?.visible === true, '');

      // Audio: the chime shimmer engages through the real sound.update path and
      // fades when the circle is unreadable — the same contract as the vane, but
      // a soft chord voice.
      try {
        await ensureAudioRunning();
        const d = outside.drift;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          drift: { x: d.x, y: d.y + 2.6, z: d.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.driftHum;
        record(
          'Audio: Driftstones chime engages while the circle reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.09),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'chime did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          drift: { x: d.x, y: d.y + 2.6, z: d.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Driftstones chime fades when the circle is quiet',
          !sound?.driftHum,
          sound?.driftHum ? 'chime stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Driftstones chime never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the circle near — sim one
      // real frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the stones. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.drift.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.drift.x + 30, outside.drift.z) : outside.drift.y, outside.drift.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // The Stillwater Lagoon — a mirror-still pool on the western plains with a
    // shore cup, distinct from the Hollow Spire (a broken ruin) and the
    // Driftstones (a ring of stones): a still body of water with a surveyor's
    // drinking trough. A derived landmark — the rim veil breathes with
    // proximity, never a stored hold — and a fresh expedition drops only the
    // one-shot ripple and the veil.
    if (outside?.lagoon) {
      record('World: Stillwater Lagoon is dark before sipping', !outside.lagoon.ring?.visible, '');
      const cup = outside.lagoon.cup;
      const standX = cup.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, cup.z) : cup.y;
      controls.teleport(new THREE.Vector3(standX, standY, cup.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('lagoon', {
        label: 'Interact: Stillwater Lagoon',
        expectCue: 'lagoon',
        verify: () => codex.milestones.has('lagoon') || 'Stillwater Lagoon milestone not recorded',
      });
      record('World: Stillwater Lagoon rings the sip', outside.lagoon.ring?.visible === true, '');

      // The real drive loop is still running with the lagoon near — sim one
      // real frame so the veil plumbing (proximity -> lagoon.update) runs with
      // the player standing next to the shore cup. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(cup.x + 30, ctx.groundHeight ? ctx.groundHeight(cup.x + 30, cup.z) : cup.y, cup.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // The Dusk Gate — a standing-stone gate on the far western plains,
    // distinct from the Hollow Spire (a broken tower) and the Driftstones (a
    // ring of stones): a lone lintel over an open way. A derived landmark — the
    // gate shimmers with proximity, never a stored hold — and a fresh
    // expedition drops only the one-shot ring and the glow.
    if (outside?.gate) {
      record('World: Dusk Gate is dark before ringing', !outside.gate.ring?.visible, '');
      const standX = outside.gate.x + 4.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.gate.z) : outside.gate.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.gate.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('duskgate', {
        label: 'Interact: Dusk Gate',
        expectCue: 'duskgate',
        verify: () => codex.milestones.has('duskgate') || 'Dusk Gate milestone not recorded',
      });
      record('World: Dusk Gate rings on opening', outside.gate.ring?.visible === true, '');

      // Audio: the warm triad engages through the real sound.update path and
      // fades when the way is quiet — the same contract as the driftstones, but
      // a low warm voice.
      try {
        await ensureAudioRunning();
        const g = outside.gate;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          gate: { x: g.x, y: g.y + 2.4, z: g.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.gateHum;
        record(
          'Audio: Dusk Gate triad engages while the way reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.11),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'triad did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          gate: { x: g.x, y: g.y + 2.4, z: g.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Dusk Gate triad fades when the way is quiet',
          !sound?.gateHum,
          sound?.gateHum ? 'triad stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Dusk Gate triad never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the gate near — sim one
      // real frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the way. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.gate.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.gate.x + 30, outside.gate.z) : outside.gate.y, outside.gate.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // The Wayside Shelter — a lean-to roadside rest on the eastern shoulder of
    // the road between the Signal Ridge beacon and the Choir Spire, distinct
    // from the beacon (a live spire) and the Meridian Lens (an instrument): a
    // small lived-in rest on the road. A derived landmark — the lantern breathes
    // with proximity, never a stored hold — and a fresh expedition drops only
    // the one-shot ring and the glow.
    if (outside?.shelter) {
      record('World: Wayside Shelter is dark before resting', !outside.shelter.ring?.visible, '');
      const standX = outside.shelter.x + 4.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.shelter.z) : outside.shelter.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.shelter.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('shelter', {
        label: 'Interact: Wayside Shelter',
        expectCue: 'shelter',
        verify: () => codex.milestones.has('shelter') || 'Wayside Shelter milestone not recorded',
      });
      record('World: Wayside Shelter rings the rest', outside.shelter.ring?.visible === true, '');

      // Audio: the lantern glow engages through the real sound.update path and
      // fades when the rest is quiet — the same contract as the Dusk Gate, but
      // a small warm lamp voice.
      try {
        await ensureAudioRunning();
        const sh = outside.shelter;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          shelter: { x: sh.x, y: sh.y + 2.3, z: sh.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.shelterHum;
        record(
          'Audio: Wayside Shelter glow engages while the rest reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.09),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'glow did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          shelter: { x: sh.x, y: sh.y + 2.3, z: sh.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Wayside Shelter glow fades when the rest is quiet',
          !sound?.shelterHum,
          sound?.shelterHum ? 'glow stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Wayside Shelter glow never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the rest near — sim one
      // real frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the rest. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the road so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.shelter.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.shelter.x + 30, outside.shelter.z) : outside.shelter.y, outside.shelter.z), -Math.PI / 2, 0);
      simStep(0.05);
    }


    // The Dry Well — a stone-lined surveyor's well in the lee of Mining Camp 04,
    // distinct from the Shelter (a warm lamp) and the Gate (a waymark): a cold,
    // dry water source. A derived landmark — the dais rim breathes with proximity,
    // never a stored hold — and a fresh expedition drops only the one-shot ring
    // and the veil.
    if (outside?.well) {
      record('World: Dry Well is dark before looking', !outside.well.ring?.visible, '');
      const standX = outside.well.x + 4.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.well.z) : outside.well.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.well.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('well', {
        label: 'Interact: Dry Well',
        expectCue: 'well',
        verify: () => codex.milestones.has('well') || 'Dry Well milestone not recorded',
      });
      record('World: Dry Well rings the look', outside.well.ring?.visible === true, '');

      // Audio: the hollow drone engages through the real sound.update path and
      // fades when the well is quiet — the same contract as the Wayside Shelter,
      // but a colder hollow voice.
      try {
        await ensureAudioRunning();
        const w = outside.well;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          well: { x: w.x, y: w.y + 2.6, z: w.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.wellHum;
        record(
          'Audio: Dry Well drone engages while the well reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.09),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'drone did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          well: { x: w.x, y: w.y + 2.6, z: w.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Dry Well drone fades when the well is quiet',
          !sound?.wellHum,
          sound?.wellHum ? 'drone stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Dry Well drone never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the well near — sim one real
      // frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the well. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the camp so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.well.x + 30, ctx.groundHeight ? ctx.groundHeight(outside.well.x + 30, outside.well.z) : outside.well.y, outside.well.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // The Pale Crag — a leaning pale slab of rock on the eastern shoulder of the
    // road, distinct from the Shelter (a warm lamp) and the Dry Well (a cold
    // shaft): a single pale cliff face with a glassy rose seam. A derived
    // landmark — the seam breathes with proximity, never a stored hold — and a
    // fresh expedition drops only the one-shot ring, the seam glow and the veil.
    if (outside?.crag) {
      record('World: Pale Crag is dark before reading', !outside.crag.ring?.visible, '');
      const standX = outside.crag.x + 4.2;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.crag.z) : outside.crag.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.crag.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('crag', {
        label: 'Interact: Pale Crag',
        expectCue: 'crag',
        verify: () => codex.milestones.has('crag') || 'Pale Crag milestone not recorded',
      });
      record('World: Pale Crag rings the read', outside.crag.ring?.visible === true, '');

      // Audio: the rose shimmer engages through the real sound.update path and
      // fades when the crag is quiet — the same contract as the shelter and
      // well hums, but a lighter rose voice.
      try {
        await ensureAudioRunning();
        const c = outside.crag;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          crag: { x: c.x, y: c.y + 2.4, z: c.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.cragHum;
        record(
          'Audio: Pale Crag shimmer engages while the crag reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.07),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          crag: { x: c.x, y: c.y + 2.4, z: c.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Pale Crag shimmer fades when the crag is quiet',
          !sound?.cragHum,
          sound?.cragHum ? 'shimmer stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Pale Crag shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the crag near — sim one real
      // frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the crag. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the road so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.crag.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.crag.x + 34, outside.crag.z) : outside.crag.y, outside.crag.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ════════════════════════════════════════════════════════════════════════=
    // A2. AMBER CAIRN — derived roadside landmark, read-once, never armed
    // ════════════════════════════════════════════════════════════════════════=
    // The Amber Cairn is a leaning stack of flat basalt slabs on the eastern
    // shoulder of the road, distinct from the Shelter (a warm lamp) and the
    // Dry Well (a cold shaft): a dark cairn with a single amber light. A derived
    // landmark — the seam breathes with proximity, never a stored hold — and a
    // fresh expedition only drops the one-shot ring, the seam glow and the veil.
    if (outside?.cairn) {
      record('World: Amber Cairn is dark before reading', !outside.cairn.ring?.visible, '');
      const standX = outside.cairn.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.cairn.z) : outside.cairn.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.cairn.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('cairn', {
        label: 'Interact: Amber Cairn',
        expectCue: 'cairn',
        verify: () => codex.milestones.has('cairn') || 'Amber Cairn milestone not recorded',
      });
      record('World: Amber Cairn rings the read', outside.cairn.ring?.visible === true, '');

      // Audio: the amber shimmer engages through the real sound.update path and
      // fades when the cairn is quiet — the same contract as the crag, a
      // warmer voice.
      try {
        await ensureAudioRunning();
        const c = outside.cairn;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          cairn: { x: c.x, y: c.y + 2.2, z: c.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.cairnHum;
        record(
          'Audio: Amber Cairn chime shimmer engages while the cairn reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.07),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          cairn: { x: c.x, y: c.y + 2.2, z: c.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Amber Cairn chime shimmer fades when the cairn is quiet',
          !sound?.cairnHum,
          sound?.cairnHum ? 'shimmer stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Amber Cairn chime shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the cairn near — sim one real
      // frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the cairn. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the road so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.cairn.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.cairn.x + 34, outside.cairn.z) : outside.cairn.y, outside.cairn.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2b. THE GALE HORN — derived landmark that blows the wind, ring-once
    // ────────────────────────────────────────────────────────────────────────
    // The Gale Horn is a weather-worn standing horn on the far western plains,
    // distinct from the Driftstones (a ring of nine stones), the Dusk Gate
    // (a standing-stone waymark) and the Hollow Spire (a derelict tower): one
    // horn that sends the gale out across the plains — the one landmark that
    // blows the wind itself. A derived landmark — the lip breathes with
    // proximity, never a stored hold — and a fresh expedition only drops the
    // one-shot ring and the lip glow, the gust settles on its own clock.
    if (outside?.horn) {
      record('World: Gale Horn is dark before ringing', !outside.horn.ring?.visible, '');
      const standX = outside.horn.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.horn.z) : outside.horn.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.horn.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('horn', {
        label: 'Interact: Gale Horn',
        expectCue: 'horn',
        verify: () => codex.milestones.has('horn') || 'Gale Horn milestone not recorded',
      });
      record('World: Gale Horn rings the gale', outside.horn.ring?.visible === true, '');
      // The gust: the dust drift swells for a beat off the lip — the one
      // landmark that blows the wind itself. A held-down gust through the
      // real life.update path is the behavioral contract.
      record('World: Gale Horn swells the wind drift', (life?.windSwellT ?? 0) > 0, life?.windSwellT ? `swell=${life.windSwellT.toFixed(1)}s` : 'no swell');

      // Audio: the airy swell engages through the real sound.update path and
      // fades when the horn is quiet — the same contract as the dial, a low
      // warmer voice.
      try {
        await ensureAudioRunning();
        const h = outside.horn;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          horn: { x: h.x, y: h.y + 2.4, z: h.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.hornHum;
        record(
          'Audio: Gale Horn swell engages while the horn reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.09),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'swell did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          horn: { x: h.x, y: h.y + 2.4, z: h.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Gale Horn swell fades when the horn is quiet',
          !sound?.hornHum,
          sound?.hornHum ? 'swell stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Gale Horn swell never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the horn near — sim one real
      // frame so the hum plumbing (proximity -> sound.update) and the wind
      // swell (the gust) run in the same loop. A crash here fails the run.
      simStep(0.05);
      // The gust must settle on its own clock — a fresh expedition cancels
      // any in-flight swell, but the swell itself is transient and self-
      // expiring. Await the settle so the pristine-reset assertion sees the
      // drift quiet without anyone calling reset early.
      const settleFrom = life?.windSwellT ?? 0;
      if (settleFrom > 0) {
        let tries = 0;
        while ((life?.windSwellT ?? 0) > 0.001 && tries < 240) { simStep(1 / 60); tries++; }
        record('World: Gale Horn gust settles', (life?.windSwellT ?? 0) <= 0.001, `tries=${tries}`);
      }
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.horn.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.horn.x + 34, outside.horn.z) : outside.horn.y, outside.horn.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2c. THE WINDHARP — the landmark the wind plays, play-once
    // ────────────────────────────────────────────────────────────────────────
    // The Windharp is a stand of tuned reeds on the far northwest rim: two
    // leaning basalt arms carrying a crossbar, and six slim emissive reeds that
    // bow and hum as the gale sweeps past — the one landmark the wind itself
    // plays, distinct from the Gale Horn (which blows the wind), the Driftstones
    // (nine stones reading the circle) and the Windvane (a ridge weather
    // instrument). A derived landmark — the reeds breathe with proximity and
    // bow with the gale, never stored, never reset by the player.
    if (outside?.harp) {
      record('World: Windharp is dark before playing', !outside.harp.ring?.visible, '');
      const standX = outside.harp.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.harp.z) : outside.harp.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.harp.z), 0, 0);
      simStep(0.05);
      await interactWith('harp', {
        label: 'Interact: Windharp',
        expectCue: 'harp',
        verify: () => codex.milestones.has('harp') || 'Windharp milestone not recorded',
      });
      record('World: Windharp rings the reeds', outside.harp.ring?.visible === true, '');
      // The reeds sing: a fresh gust must bow and brighten them through the
      // real update path — the one landmark the wind plays itself.
      const beforeBow = outside.harp.reeds?.[0]?.mesh?.rotation.x ?? 0;
      life?.swellWind?.(3.5);
      simStep(1 / 60);
      for (let i = 0; i < 30; i++) { simStep(1 / 60); }
      const bowed = outside.harp.reeds?.[0]?.mesh?.rotation.x ?? 0;
      const veilOn = outside.harp.rimMat?.opacity ?? 0;
      record(
        'World: Windharp bows and sings with the gale',
        Math.abs(bowed) > Math.abs(beforeBow) + 0.1 && veilOn > 0.12,
        `bow=${bowed.toFixed(3)} veil=${veilOn.toFixed(3)}`,
      );
      // Audio: the stacked-reed hum engages with the gale — the one landmark
      // that sings louder as the wind sweeps the rim.
      try {
        await ensureAudioRunning();
        const h = outside.harp;
        const swell = life?.windSwellT ?? 0;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          harp: { x: h.x, y: h.y + 2.4, z: h.z, active: true, dist: 8, swell },
          spaceMix: 0,
        });
        const after = sound?.harpHum;
        record(
          'Audio: Windharp hum swells with the gale',
          Boolean(after && after.gain > 0),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
      } catch (err) {
        record('Audio: Windharp hum never throws', false, String(err?.message || err));
      }
      // The gust must settle on its own clock — a fresh expedition cancels any
      // in-flight swell, but the swell itself is transient and self-expiring.
      // Await the settle so the pristine-reset assertion sees the rim quiet.
      const settleFrom = life?.windSwellT ?? 0;
      if (settleFrom > 0) {
        let tries = 0;
        while ((life?.windSwellT ?? 0) > 0.001 && tries < 240) { simStep(1 / 60); tries++; }
        record('World: Windharp gust settles', (life?.windSwellT ?? 0) <= 0.001, `tries=${tries}`);
      }
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.harp.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.harp.x + 34, outside.harp.z) : outside.harp.y, outside.harp.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2d. THE DUST BELL — derived landmark that exhales, tap-once
    // ────────────────────────────────────────────────────────────────────────
    // The Dust Bell is a shallow deflation basin on the open western plains:
    // a sunken bowl of dark fine sand ringed by small stones, with a single
    // flat-topped tap stone at its centre. The one landmark the wind gathers —
    // a tap of the bore exhales the fine dust back out across the plains. A
    // derived landmark — the rim and tap stone breathe with proximity, never
    // a stored hold — and a fresh expedition only drops the ring, the glow
    // and the puff.
    if (outside?.bell) {
      record('World: Dust Bell is dark before tapping', !outside.bell.ring?.visible && !outside.bell.motes?.some((m) => m.visible), '');
      const standX = outside.bell.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.bell.z) : outside.bell.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.bell.z), 0, 0);
      simStep(0.05);
      await interactWith('bell', {
        label: 'Interact: Dust Bell',
        expectCue: 'dustbell',
        verify: () => codex.milestones.has('dustbell') || 'Dust Bell milestone not recorded',
      });
      record('World: Dust Bell rings on a tap', outside.bell.ring?.visible === true, '');
      record(
        'World: Dust Bell exhales the fine dust',
        outside.bell.motes?.some((m) => m.visible) ?? false,
        `visible=${outside.bell.motes?.filter((m) => m.visible).length ?? 0}/${outside.bell.motes?.length ?? 0}`,
      );
      // The exhale must settle on its own clock — the motes rise, drift and
      // settle without any reset call, so the pristine-reset assertion sees
      // the basin quiet without anyone calling reset early.
      let tries = 0;
      while (outside.bell.motes?.some((m) => m.visible) && tries < 200) { simStep(1 / 60); tries++; }
      record('World: Dust Bell exhale settles', !outside.bell.motes?.some((m) => m.visible), `tries=${tries}`);
      // Audio: the low dusty drone engages through the real sound.update path
      // with the player standing next to the basin.
      try {
        await ensureAudioRunning();
        const d = outside.bell;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          bell: { x: d.x, y: d.y + 1.3, z: d.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.bellHum;
        record(
          'Audio: Dust Bell hum engages while the basin reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.06),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
      } catch (err) {
        record('Audio: Dust Bell hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the basin near — sim one
      // real frame so the hum plumbing and the mote animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.bell.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.bell.x + 34, outside.bell.z) : outside.bell.y, outside.bell.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2e. THE HEARTH — the frontier's own warmth, derived landmark, stoke-once
    // ────────────────────────────────────────────────────────────────────────
    // The Hearth is a cold fire ring on the open western plains: a ring of
    // dark basalt stones around a dark ember bed, with slim emissive flame
    // tongues that flicker on the frame clock as you near and a one-shot
    // ember burst when you stoke the fire. It is the one landmark the
    // frontier never had — nothing burns. A derived landmark: the bed and the
    // tongues breathe with proximity, never stored, never reset by the player.
    if (outside?.hearth) {
      record('World: Hearth is dark before stoking', !outside.hearth.ring?.visible && !outside.hearth.motes?.some((m) => m.visible), '');
      const standX = outside.hearth.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.hearth.z) : outside.hearth.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.hearth.z), 0, 0);
      simStep(0.05);
      await interactWith('hearth', {
        label: 'Interact: Hearth',
        expectCue: 'hearth',
        verify: () => codex.milestones.has('hearth') || 'Hearth milestone not recorded',
      });
      record('World: Hearth rings the fire', outside.hearth.ring?.visible === true, '');
      record(
        'World: Hearth stokes the embers',
        outside.hearth.motes?.some((m) => m.visible) ?? false,
        `visible=${outside.hearth.motes?.filter((m) => m.visible).length ?? 0}/${outside.hearth.motes?.length ?? 0}`,
      );
      // The burst must settle on its own clock — the embers rise, drift and
      // settle without any reset call, so the pristine-reset assertion sees
      // the ring quiet without anyone calling reset early.
      let tries = 0;
      while (outside.hearth.motes?.some((m) => m.visible) && tries < 200) { simStep(1 / 60); tries++; }
      record('World: Hearth stoke settles', !outside.hearth.motes?.some((m) => m.visible), `tries=${tries}`);
      // Audio: the low warm drone engages through the real sound.update path
      // with the player standing next to the ring.
      try {
        await ensureAudioRunning();
        const h = outside.hearth;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          hearth: { x: h.x, y: h.y + 1.05, z: h.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.hearthHum;
        record(
          'Audio: Hearth hum engages while the ring reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.06),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
      } catch (err) {
        record('Audio: Hearth hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the ring near — sim one
      // real frame so the hum plumbing and the ember animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.hearth.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.hearth.x + 34, outside.hearth.z) : outside.hearth.y, outside.hearth.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2f. THE SUNSTALK — the frontier's only living thing, derived landmark, pinch-once
    // ────────────────────────────────────────────────────────────────────────
    // The Sunstalk is a living bloom on the open western plains: a leaning
    // stalk with a seven-petal bloom that opens as you near and a one-shot
    // pollen burst when you pinch it. It is the one landmark the frontier
    // never had — nothing alive. A derived landmark: the bloom opens with
    // proximity on its own clock, the pollen rises only on a pinch, never
    // reset by the player.
    if (outside?.sunstalk) {
      record('World: Sunstalk is pinched closed before the pinch', !outside.sunstalk.ring?.visible && !outside.sunstalk.motes?.some((m) => m.visible), '');
      const standX = outside.sunstalk.x + 4.6;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.sunstalk.z) : outside.sunstalk.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.sunstalk.z), 0, 0);
      simStep(0.05);
      await interactWith('sunstalk', {
        label: 'Interact: Sunstalk',
        expectCue: 'sunstalk',
        verify: () => codex.milestones.has('sunstalk') || 'Sunstalk milestone not recorded',
      });
      record('World: Sunstalk rings the bloom', outside.sunstalk.ring?.visible === true, '');
      record(
        'World: Sunstalk bursts the pollen',
        outside.sunstalk.motes?.some((m) => m.visible) ?? false,
        `visible=${outside.sunstalk.motes?.filter((m) => m.visible).length ?? 0}/${outside.sunstalk.motes?.length ?? 0}`,
      );
      // The burst must settle on its own clock — the motes rise, drift and
      // settle without any reset call, so the pristine-reset assertion sees
      // the ring quiet without anyone calling reset early.
      let tries = 0;
      while (outside.sunstalk.motes?.some((m) => m.visible) && tries < 200) { simStep(1 / 60); tries++; }
      record('World: Sunstalk pinch settles', !outside.sunstalk.motes?.some((m) => m.visible), `tries=${tries}`);
      // Audio: the soft high shimmer engages through the real sound.update
      // path with the player standing next to the bloom.
      try {
        await ensureAudioRunning();
        const st = outside.sunstalk;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          sunstalk: { x: st.x, y: st.y + 2.1, z: st.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.sunstalkHum;
        record(
          'Audio: Sunstalk hum engages while the bloom reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.06),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'hum did not engage',
        );
      } catch (err) {
        record('Audio: Sunstalk hum never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the bloom near — sim one
      // real frame so the hum plumbing and the pollen animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.sunstalk.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.sunstalk.x + 34, outside.sunstalk.z) : outside.sunstalk.y, outside.sunstalk.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2g. THE SURVEY KITE — a tall wind-kite, hoist-once, tail-settling
    // ────────────────────────────────────────────────────────────────────────
    // The Survey Kite is a derived, never-armed landmark: the canopy streams
    // with the wind on its own clock, the hoist fires once and the ring drops
    // with the lift. A regression here would only be caught by a human
    // standing beside the kite — assert the wiring, the real gaze-path
    // interact trigger, the lift, the tail settle and the reset.
    if (outside?.kite) {
      record('World: Survey Kite is at rest before the hoist', !outside.kite.ring?.visible, '');
      const standX = outside.kite.x + 4.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.kite.z) : outside.kite.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.kite.z), 0, 0);
      simStep(0.05);
      await interactWith('kite', {
        label: 'Interact: Survey Kite',
        expectCue: 'kite',
        verify: () => codex.milestones.has('kite') || 'Survey Kite milestone not recorded',
      });
      record('World: Survey Kite rings the mast', outside.kite.ring?.visible === true, '');
      record(
        'World: Survey Kite lifts the canopy',
        (outside.kite.canopyGroup?.position?.y ?? 0) > 4.78,
        `canopyY=${outside.kite.canopyGroup?.position?.y?.toFixed(2)}`,
      );
      // The hoist must settle on its own clock — the canopy returns and the
      // tail settles without any reset call, so the pristine-reset assertion
      // sees the kite at rest.
      let tries = 0;
      while ((outside.kite.ring?.visible || (outside.kite.canopyGroup?.position?.y ?? 0) > 4.78) && tries < 220) {
        simStep(1 / 60); tries++;
      }
      record('World: Survey Kite hoist settles', !outside.kite.ring?.visible && (outside.kite.canopyGroup?.position?.y ?? 0) <= 4.79, `tries=${tries}`);
      // Audio: the whistle engages through the real sound.update path with the
      // player standing next to the kite.
      try {
        await ensureAudioRunning();
        const k = outside.kite;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          kite: { x: k.x, y: k.y + 4.62, z: k.z, active: true, dist: 8, swell: 0 },
          spaceMix: 0,
        });
        const after = sound?.kiteHum;
        record(
          'Audio: Survey Kite whistle engages while the kite reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.075),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'whistle did not engage',
        );
      } catch (err) {
        record('Audio: Survey Kite whistle never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the kite near — sim one real
      // frame so the hum plumbing and the lift animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.kite.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.kite.x + 34, outside.kite.z) : outside.kite.y, outside.kite.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2h. THE STARWELL — a celestial basin, look-once, stars-settling
    // ────────────────────────────────────────────────────────────────────────
    // The Starwell is a derived, never-armed landmark: the quartz prisms and
    // the sky pool breathe on their own clock, the look fires once and the
    // burst settles. A regression here would only be caught by a human
    // looking into the well — assert the wiring, the real gaze-path
    // interact trigger, the burst, the settle and the reset.
    if (outside?.starwell) {
      record('World: Starwell is at rest before the look', !outside.starwell.ring?.visible, '');
      const standX = outside.starwell.x + 4.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.starwell.z) : outside.starwell.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.starwell.z), 0, 0);
      simStep(0.05);
      await interactWith('starwell', {
        label: 'Interact: Starwell',
        expectCue: 'starwell',
        verify: () => codex.milestones.has('starwell') || 'Starwell milestone not recorded',
      });
      record('World: Starwell rings the basin', outside.starwell.ring?.visible === true, '');
      record(
        'World: Starwell bursts the sky',
        outside.starwell.motes?.some((m) => m.visible) === true,
        `motes=${outside.starwell.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      // The look must settle on its own clock — the ring drops and the motes
      // settle without any reset call, so the pristine-reset assertion sees
      // the well at rest.
      let tries = 0;
      while ((outside.starwell.ring?.visible || outside.starwell.motes?.some((m) => m.visible)) && tries < 260) {
        simStep(1 / 60); tries++;
      }
      record(
        'World: Starwell look settles',
        !outside.starwell.ring?.visible && !outside.starwell.motes?.some((m) => m.visible),
        `tries=${tries}`,
      );
      // The reset must tear the well back down — force a live burst, then
      // reset and require the ring, the motes and the veil to all be back at rest.
      outside.starwell.pulse();
      simStep(0.03);
      record(
        'World: Starwell burst is live before the reset',
        outside.starwell.motes?.some((m) => m.visible) === true,
        `motes=${outside.starwell.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      outside.starwell.reset();
      record(
        'World: Starwell resets dark and quiet',
        !outside.starwell.ring?.visible
          && !outside.starwell.motes?.some((m) => m.visible)
          && (outside.starwell.rimVeilMat?.opacity ?? 0.12) === 0.12
          && Math.abs((outside.starwell.haloMat?.opacity ?? 0.10) - 0.10) < 0.001,
        'well not back at rest after reset',
      );
      // Audio: the shimmer engages through the real sound.update path with
      // the player standing next to the well.
      try {
        await ensureAudioRunning();
        const w = outside.starwell;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          starwell: { x: w.x, y: w.y + 0.85, z: w.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.starwellHum;
        record(
          'Audio: Starwell shimmer engages while the well reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.07),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
      } catch (err) {
        record('Audio: Starwell shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the well near — sim one real
      // frame so the hum plumbing and the burst animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.starwell.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.starwell.x + 34, outside.starwell.z) : outside.starwell.y, outside.starwell.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2i. THE HOURGLASS — derived measuring instrument, read-once, ticks-on
    // ────────────────────────────────────────────────────────────────────────
    // The Hourglass is a derived, never-armed instrument: the sand brightens
    // with proximity, the stream ticks on the frame clock, and the read fires
    // once. A regression here would only be caught by a human looking at the
    // glass — assert the wiring, the real gaze-path interact trigger, the
    // burst, the settle and the reset.
    if (outside?.hourglass) {
      record('World: Hourglass is at rest before the read', !outside.hourglass.ring?.visible, '');
      const standX = outside.hourglass.x + 4.8;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.hourglass.z) : outside.hourglass.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.hourglass.z), 0, 0);
      simStep(0.05);
      await interactWith('hourglass', {
        label: 'Interact: Hourglass',
        expectCue: 'hourglass',
        verify: () => codex.milestones.has('hourglass') || 'Hourglass milestone not recorded',
      });
      record('World: Hourglass rings the glass', outside.hourglass.ring?.visible === true, '');
      record(
        'World: Hourglass bursts the sand',
        outside.hourglass.motes?.some((m) => m.visible) === true,
        `motes=${outside.hourglass.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      // The read must settle on its own clock — the ring drops and the motes
      // settle without any reset call, so the pristine-reset assertion sees
      // the instrument at rest.
      let tries = 0;
      while ((outside.hourglass.ring?.visible || outside.hourglass.motes?.some((m) => m.visible)) && tries < 260) {
        simStep(1 / 60); tries++;
      }
      record(
        'World: Hourglass read settles',
        !outside.hourglass.ring?.visible && !outside.hourglass.motes?.some((m) => m.visible),
        `tries=${tries}`,
      );
      // The reset must tear the instrument back down — force a live burst,
      // then reset and require the ring, the motes and the halo to all be
      // back at rest.
      outside.hourglass.pulse();
      simStep(0.03);
      record(
        'World: Hourglass burst is live before the reset',
        outside.hourglass.motes?.some((m) => m.visible) === true,
        `motes=${outside.hourglass.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      outside.hourglass.reset();
      record(
        'World: Hourglass resets dark and quiet',
        !outside.hourglass.ring?.visible
          && !outside.hourglass.motes?.some((m) => m.visible)
          && (outside.hourglass.rimVeilMat?.opacity ?? 0.12) === 0.12
          && Math.abs((outside.hourglass.haloMat?.opacity ?? 0.10) - 0.10) < 0.001,
        'instrument not back at rest after reset',
      );
      // Audio: the shimmer engages through the real sound.update path with
      // the player standing next to the instrument.
      try {
        await ensureAudioRunning();
        const h = outside.hourglass;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          hourglass: { x: h.x, y: h.y + 1.55, z: h.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.hourglassHum;
        record(
          'Audio: Hourglass shimmer engages while the instrument reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.058),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
      } catch (err) {
        record('Audio: Hourglass shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the instrument near — sim
      // one real frame so the hum plumbing and the read animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.hourglass.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.hourglass.x + 34, outside.hourglass.z) : outside.hourglass.y, outside.hourglass.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2k. THE SAGE TREE — derived living landmark, read-once, sways-on-clock
    // ────────────────────────────────────────────────────────────────────────
    // The Sage Tree is a derived, never-armed landmark: the crown breathes
    // with proximity and sways on its own clock, the stir fires once and the
    // survey logs it once. A regression here would only be caught by a human
    // looking at the canopy — assert the wiring, the real gaze-path interact
    // trigger, the burst, the settle and the reset.
    if (outside?.sagetree) {
      record('World: Sage Tree is at rest before the stir', !outside.sagetree.ring?.visible, '');
      const standX = outside.sagetree.x + 5.4;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.sagetree.z) : outside.sagetree.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.sagetree.z), 0, 0);
      simStep(0.05);
      await interactWith('sagetree', {
        label: 'Interact: Sage Tree',
        expectCue: 'sagetree',
        verify: () => codex.milestones.has('sagetree') || 'Sage Tree milestone not recorded',
      });
      record('World: Sage Tree rings the crown', outside.sagetree.ring?.visible === true, '');
      record(
        'World: Sage Tree bursts the leaves',
        outside.sagetree.motes?.some((m) => m.visible) === true,
        `motes=${outside.sagetree.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      // The stir must settle on its own clock — the ring drops and the motes
      // settle without any reset call, so the pristine-reset assertion sees
      // the tree at rest.
      let tries = 0;
      while ((outside.sagetree.ring?.visible || outside.sagetree.motes?.some((m) => m.visible)) && tries < 260) {
        simStep(1 / 60); tries++;
      }
      record(
        'World: Sage Tree stir settles',
        !outside.sagetree.ring?.visible && !outside.sagetree.motes?.some((m) => m.visible),
        `tries=${tries}`,
      );
      // The reset must tear the tree back down — force a live burst,
      // then reset and require the ring, the motes and the halo to all be
      // back at rest.
      outside.sagetree.pulse();
      simStep(0.03);
      record(
        'World: Sage Tree burst is live before the reset',
        outside.sagetree.motes?.some((m) => m.visible) === true,
        `motes=${outside.sagetree.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      outside.sagetree.reset();
      record(
        'World: Sage Tree resets dark and quiet',
        !outside.sagetree.ring?.visible
          && !outside.sagetree.motes?.some((m) => m.visible)
          && (outside.sagetree.rimVeilMat?.opacity ?? 0.12) === 0.12
          && Math.abs((outside.sagetree.haloMat?.opacity ?? 0.08) - 0.08) < 0.001,
        'tree not back at rest after reset',
      );
      // Audio: the shimmer engages through the real sound.update path with
      // the player standing next to the tree.
      try {
        await ensureAudioRunning();
        const h = outside.sagetree;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          sagetree: { x: h.x, y: h.y + 5.4, z: h.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.sagetreeHum;
        record(
          'Audio: Sage Tree shimmer engages while the tree reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.055),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
      } catch (err) {
        record('Audio: Sage Tree shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the tree near — sim
      // one real frame so the hum plumbing and the stir animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.sagetree.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.sagetree.x + 34, outside.sagetree.z) : outside.sagetree.y, outside.sagetree.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A2m. THE GLOWCAP RING — derived night-light, ring-on-wake, settle-on-clock
    // ────────────────────────────────────────────────────────────────────────
    // The Glowcap Ring is a derived, never-armed landmark: the caps flare
    // with proximity, the wake fires once and the survey logs it once. A
    // regression here would only be caught by a human looking at the ring —
    // assert the wiring, the real gaze-path interact trigger, the burst, the
    // settle and the reset.
    if (outside?.glowcap) {
      record('World: Glowcap Ring is at rest before the wake', !outside.glowcap.ring?.visible, '');
      const standX = outside.glowcap.x + 5.4;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.glowcap.z) : outside.glowcap.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.glowcap.z), 0, 0);
      simStep(0.05);
      await interactWith('glowcap', {
        label: 'Interact: Glowcap Ring',
        expectCue: 'glowcap',
        verify: () => codex.milestones.has('glowcap') || 'Glowcap Ring milestone not recorded',
      });
      record('World: Glowcap Ring rings the caps', outside.glowcap.ring?.visible === true, '');
      record(
        'World: Glowcap Ring bursts the spore motes',
        outside.glowcap.motes?.some((m) => m.visible) === true,
        `motes=${outside.glowcap.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      // The wake must settle on its own clock — the ring drops and the motes
      // settle without any reset call, so the pristine-reset assertion sees
      // the ring at rest.
      let tries = 0;
      while ((outside.glowcap.ring?.visible || outside.glowcap.motes?.some((m) => m.visible)) && tries < 260) {
        simStep(1 / 60); tries++;
      }
      record(
        'World: Glowcap Ring wake settles',
        !outside.glowcap.ring?.visible && !outside.glowcap.motes?.some((m) => m.visible),
        `tries=${tries}`,
      );
      // The reset must tear the ring back down — force a live burst,
      // then reset and require the ring, the motes and the halo to all be
      // back at rest.
      outside.glowcap.pulse();
      simStep(0.03);
      record(
        'World: Glowcap Ring burst is live before the reset',
        outside.glowcap.motes?.some((m) => m.visible) === true,
        `motes=${outside.glowcap.motes?.filter((m) => m.visible).length ?? 0}`,
      );
      outside.glowcap.reset();
      record(
        'World: Glowcap Ring resets dim and quiet',
        !outside.glowcap.ring?.visible
          && !outside.glowcap.motes?.some((m) => m.visible)
          && (outside.glowcap.rimVeilMat?.opacity ?? 0.12) === 0.12
          && Math.abs((outside.glowcap.haloMat?.opacity ?? 0.10) - 0.10) < 0.001,
        'ring not back at rest after reset',
      );
      // Audio: the shimmer engages through the real sound.update path with
      // the player standing next to the ring.
      try {
        await ensureAudioRunning();
        const h = outside.glowcap;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          glowcap: { x: h.x, y: h.y + 1.15, z: h.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.glowcapHum;
        record(
          'Audio: Glowcap Ring shimmer engages while the ring reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.055),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
      } catch (err) {
        record('Audio: Glowcap Ring shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the ring near — sim
      // one real frame so the hum plumbing and the wake animation run together.
      simStep(0.05);
      // Teleport back off the plains so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.glowcap.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.glowcap.x + 34, outside.glowcap.z) : outside.glowcap.y, outside.glowcap.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ────────────────────────────────────────────────────────────────────────
    // A3. THE SUNDIAL — derived instrument, sun-tracking, read-once, never armed
    // ────────────────────────────────────────────────────────────────────────
    // The Sundial is the third instrument on the Signal Ridge: a flared dial
    // face carrying a gnomon that tracks the sun live. The gnomon and shadow
    // wedge are driven by the live sky, so the dial sweeps with the sun every
    // day — assert the tracking contract and the sun itself, then restore it.
    if (outside?.dial) {
      record('World: Sundial is dark before logging', !outside.dial.ring?.visible, '');

      const sunBefore = ctx.settings?.sun ?? 0.3;
      const yawBefore = outside.dial.gnomon.rotation.y;
      // Deep noon — a very different azimuth and a full-intensity light — and
      // require the gnomon to track it and the shadow to stay sharp.
      ctx.settings.sun = 0.92;
      if (outside.setSun) outside.setSun(0.92);
      for (let i = 0; i < 60; i++) simStep(0.05);
      const yawAfter = outside.dial.gnomon.rotation.y;
      const shadowOpacity = outside.dial.shadow?.material?.opacity ?? 0;
      record(
        'World: Sundial gnomon tracks the sun',
        Math.abs(yawAfter - yawBefore) > 0.15,
        `Δyaw=${Math.abs(yawAfter - yawBefore).toFixed(2)}`,
      );
      record(
        'World: Sundial shadow is sharp at noon',
        shadowOpacity > 0.4,
        `opacity=${shadowOpacity.toFixed(2)}`,
      );
      // Restore the sky and let the gnomon settle back onto the real sun.
      ctx.settings.sun = sunBefore;
      if (outside.setSun) outside.setSun(sunBefore);
      for (let i = 0; i < 30; i++) simStep(0.05);

      const standX = outside.dial.x + 4.4;
      const standY = ctx.groundHeight ? ctx.groundHeight(standX, outside.dial.z) : outside.dial.y;
      controls.teleport(new THREE.Vector3(standX, standY, outside.dial.z), -Math.PI / 2, 0);
      simStep(0.05);
      await interactWith('dial', {
        label: 'Interact: Sundial',
        expectCue: 'dial',
        verify: () => codex.milestones.has('dial') || 'Sundial milestone not recorded',
      });
      record('World: Sundial rings the log', outside.dial.ring?.visible === true, '');

      // Audio: the steady instrument shimmer engages through the real
      // sound.update path and fades when the dial is quiet — the same
      // contract as the other roadside landmarks.
      try {
        await ensureAudioRunning();
        const d = outside.dial;
        sound?.update?.({
          zone: 'outdoors',
          camera,
          dial: { x: d.x, y: d.y + 2.9, z: d.z, active: true, dist: 8 },
          spaceMix: 0,
        });
        const after = sound?.dialHum;
        record(
          'Audio: Sundial shimmer engages while the dial reads',
          Boolean(after && after.gain > 0 && after.gain <= 0.06),
          after ? `gain=${after.gain.toFixed(3)} · dist=${after.dist}` : 'shimmer did not engage',
        );
        sound?.update?.({
          zone: 'outdoors',
          camera,
          dial: { x: d.x, y: d.y + 2.9, z: d.z, active: false, dist: 8 },
          spaceMix: 0,
        });
        record(
          'Audio: Sundial shimmer fades when the dial is quiet',
          !sound?.dialHum,
          sound?.dialHum ? 'shimmer stayed engaged' : 'faded out',
        );
      } catch (err) {
        record('Audio: Sundial shimmer never throws', false, String(err?.message || err));
      }
      // The real drive loop is still running with the dial near — sim one real
      // frame so the hum plumbing (proximity -> sound.update) runs with the
      // player standing next to the dial. A crash here fails the run.
      simStep(0.05);
      // Teleport back off the road so the pristine-reset assertion is unaffected.
      controls.teleport(new THREE.Vector3(outside.dial.x + 34, ctx.groundHeight ? ctx.groundHeight(outside.dial.x + 34, outside.dial.z) : outside.dial.y, outside.dial.z), -Math.PI / 2, 0);
      simStep(0.05);
    }

    // ════════════════════════════════════════════════════════════════════════=
    // 2. SHEARWATER DECK 01 & DECK 02 — COMPLETE WALKTHROUGH (NO TELEPORTS!)
    // =========================================================================
    goTo('podPad');
    await waitFadeClear();
    controls.yaw = Math.PI / 2;
    controls.pitch = 0;
    simStep(0.02);
    const transitAct = actionFor();
    record('Transit: Pod -> Shearwater triggered via pad', transitAct?.label === 'TRANSIT', transitAct ? transitAct.label : 'none');

    // Audio: the transit cue must fire through the real pad-action path — the
    // exact thing a player triggers when they press E on the Pod pad. The
    // action starts the realm fade too, so the goTo() below is a no-op and the
    // shared waitFadeClear() waits for the action's own transition.
    const transitPlayed = [];
    let transitPristine = false;
    try {
      await ensureAudioRunning();
      if (sound && typeof sound.play === 'function') {
        const orig = sound.play;
        sound.play = (name, opts) => { transitPlayed.push(name); return orig.call(sound, name, opts); };
        transitPristine = true;
        transitAct?.run?.();
        record(
          'Audio: transit cue fires via the real pad action',
          transitPlayed.includes('transit'),
          transitPlayed.includes('transit') ? '' : `played=[${transitPlayed.join(', ')}]`,
        );
      } else {
        record('Audio: transit cue fires via the real pad action', false, 'sound unavailable');
      }
    } catch (err) {
      record('Audio: transit cue fires via the real pad action', false, String(err?.message || err));
    } finally {
      if (transitPristine) delete sound.play;
    }

    goTo('starship');
    await waitFadeClear();
    record('Arrival: aboard Shearwater Concourse', controls.zone === 'concourse' && controls.pos.y > 2990, `zone=${controls.zone}, y=${controls.pos.y.toFixed(1)}`);

    // Concourse transit pad + Grav-Orb + GULL-3 drone
    await walkRoute('Walk: Concourse -> Transit Pad', [[starship.pad.x + 0.5, starship.pad.z]], { expectZone: 'concourse', tol: 0.45 });
    const shipPadAct = actionFor();
    record('Action: Concourse Transit Pad ready', shipPadAct?.label === 'TRANSIT', shipPadAct ? shipPadAct.label : 'none');

    const shipOrb = orbs?.orbs.find((o) => o.id === 'orb-concourse');
    if (shipOrb) {
      orbs.resetOrb('orb-concourse');
      simStep(0.05);
      await walkRoute('Walk: Concourse -> Grav-Orb toy', [[shipOrb.home.x - 1.4, shipOrb.home.z + 1.0]], { expectZone: 'concourse', tol: 0.7 });
      await interactWith('orb-concourse', { verify: () => shipOrb.vel.length() > 3 || 'concourse orb did not launch' });
    } else {
      record('Toy: Concourse Grav-Orb present', false, 'shipOrb missing from speedrun context');
    }

    await walkRoute('Walk: Concourse -> GULL-3 Drone', [[3.5, 0]], { expectZone: 'concourse', tol: 1.5 });
    await greetDrone('gull');

    // Concourse -> Main Spine (Aft) — THE HALLWAY THAT WAS BLOCKED!
    await walkRoute(
      'Walk: Concourse -> Main Spine (Aft) full length',
      [[6.2, 0], [7.8, 0], [10.3, 0], [12.6, 0]],
      { expectZone: 'spineAft' },
    );

    // Main Spine (Aft) -> Wardroom & Galley
    await walkRoute(
      'Walk: Main Spine (Aft) -> Wardroom & Galley',
      [[10.3, 0], [10.3, -1.7], [8.6, -2.2]],
      { expectZone: 'wardroom' },
    );
    await interactWith('coffeeStation', { verify: () => life.coffeeMug.visible || 'coffee mug did not spawn' });
    // Leave the Wardroom for the Medbay (not adjacent, so zone culling hides the
    // mug) and come back: the brewed mug must reappear, not vanish for the rest
    // of the expedition.
    await walkRoute(
      'Walk: Wardroom -> Medbay',
      [[10.3, -1.7], [10.3, 0], [8.6, 0], [8.6, 2.1]],
      { expectZone: 'medbay', tol: 0.35 },
    );
    if (life.coffeeMug.visible) throw new Error('coffee mug should be culled while in the Medbay');
    await walkRoute(
      'Walk: Medbay -> Wardroom',
      [[8.6, 0], [10.3, 0], [10.3, -1.7], [8.6, -2.2]],
      { expectZone: 'wardroom', tol: 0.35 },
    );
    if (!life.coffeeMug.visible) throw new Error('coffee mug did not reappear after returning to the Wardroom');
    await walkRoute('Walk: Wardroom -> Food Printer', [[8.6, -3.7]], { expectZone: 'wardroom' });
    await interactWith('foodPrinter', { expectCue: 'print' });

    // Wardroom -> Main Spine (Aft) -> Medbay
    await walkRoute(
      'Walk: Wardroom -> Main Spine (Aft) -> Medbay',
      [[8.6, -2.0], [10.3, -1.7], [10.3, 0], [8.6, 0], [8.6, 2.1]],
      { expectZone: 'medbay', tol: 0.35 },
    );
    await interactWith('medBioscan', { verify: () => life.bioscanTimer > 0 || 'bioscan did not trigger' });

    // Medbay -> Main Spine (Aft) -> Main Spine (Forward)
    await walkRoute(
      'Walk: Medbay -> Main Spine (Aft) -> Main Spine (Forward)',
      [[8.6, 0], [13.0, 0], [15.5, 0], [17.0, 0]],
      { expectZone: 'spineFore' },
    );

    // Main Spine (Forward) -> Survey Lab (Assay Arch + Crystal Harmonic Synth!)
    await walkRoute(
      'Walk: Main Spine (Forward) -> Survey Lab',
      [[16.7, 0], [16.7, -2.3]],
      { expectZone: 'surveyLab' },
    );
    await interactWith('assayArch', {
      verify: () => (life.assayTimer > 0 && codex.milestones.has('assay')) || 'assay did not complete',
    });
    await walkRoute('Walk: Survey Lab -> Crystal Synth Console', [[18.2, -2.1]], { expectZone: 'surveyLab' });
    await interactWith('labSynth', {
      verify: () => (ui.synthModal && !ui.synthModal.hidden) || 'synth modal did not open',
    });
    if (synth) {
      // Spy on the real play path so the Overdrive chord-lock fanfare can be asserted.
      const played = [];
      let pristinePlay = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (name, opts) => { played.push(typeof name === 'string' ? name : String(name)); return orig.call(sound, name, opts); };
          pristinePlay = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        // Complete all calibration rounds (1-4) through the real synth pressPad state machine!
        for (let r = 0; r < CALIBRATION_ROUNDS.length; r++) {
          synth.round = r;
          synth.inputSeq = [];
          synth.mode = 'listening';
          for (const padIdx of CALIBRATION_ROUNDS[r]) synth.pressPad(padIdx);
        }
        synth.stop();
        ui.toggleSynth(false);
        simStep(0.05);
        record('Toy: Crystal Synth 4-round Choir Calibration locked', codex.synthCalibrated && codex.milestones.has('synth'), '100% locked');
        record(
          'Audio: Overdrive chord-lock fanfare fires on the final round',
          played.includes('overdrive'),
          played.includes('overdrive') ? '' : `played=[${played.join(', ')}]`,
        );
      } finally {
        if (pristinePlay) delete sound.play;
      }
    } else {
      record('Synth: section present', false, 'synth missing from speedrun context');
    }

    // Survey Lab -> Main Spine (Forward) -> Crew Quarters -> Cabins 1–4
    await walkRoute(
      'Walk: Survey Lab -> Main Spine (Forward) -> Crew Quarters',
      [[16.7, 0], [15.0, 0], [15.0, 1.9]],
      { expectZone: 'quarters', tol: 0.3 },
    );

    const cabins = [
      { id: 'cabin1', doorX: 13.68 },
      { id: 'cabin2', doorX: 15.57 },
      { id: 'cabin3', doorX: 17.48 },
      { id: 'cabin4', doorX: 19.38 },
    ];
    for (const c of cabins) {
      await walkRoute(
        `Walk: Quarters -> ${c.id}`,
        [[c.doorX, 1.9], [c.doorX, 3.6]],
        { expectZone: c.id, tol: 0.45 },
      );
      await interactWith(`log-${c.id}`, {
        verify: () => codex.logs.has(c.id) || `crew log ${c.id} not unlocked`,
      });
      await walkRoute(
        `Walk: ${c.id} -> Quarters`,
        [[c.doorX, 1.9]],
        { expectZone: 'quarters', tol: 0.45 },
      );
    }

    // Quarters -> Main Spine (Forward) -> Bridge
    await walkRoute(
      'Walk: Crew Quarters -> Main Spine (Forward) -> Bridge',
      [[15.0, 1.9], [15.0, 0], [19.4, 0], [21.1, 0]],
      { expectZone: 'bridge' },
    );
    await interactWith('commandChair', { verify: () => controls.mode === 'sit' || 'did not enter sit mode' });
    controls.standUp();
    simStep(0.05);
    record('Action: stood up from Command Chair', controls.mode === 'walk', `mode=${controls.mode}`);

    await walkRoute('Walk: Bridge -> Lighting Console', [[21.4, -1.6]], { expectZone: 'bridge' });
    const mood0 = starship.shipMood;
    await interactWith('bridgeMood', { verify: () => starship.shipMood !== mood0 || 'ship lighting did not cycle' });

    await walkRoute('Walk: Bridge -> Astrogation Table', [[22.4, -1.1], [23.4, -1.2]], { expectZone: 'bridge' });
    await interactWith('astrogation');

    // Bridge -> Main Spine (Fore & Aft) -> L-Shaped Stairwell DOWN to Deck 02!
    await walkRoute(
      'Walk: Bridge -> Main Spine -> Stairwell DOWN -> Deck 02 Landing',
      [
        [21.1, 0],
        [19.2, 0],
        [14.2, 0],
        [11.3, 0],
        [11.3, 1.8],
        [11.3, 4.45],
        [15.5, 4.45],
        [15.5, 2.2],
      ],
      { expectZone: 'stairLower', tol: 0.55 },
    );
    record(
      'Elevation: descended stairwell to Deck 02',
      Math.abs(controls.pos.y - (ORBIT.y + DECK.lower)) < 0.3,
      `y=${controls.pos.y.toFixed(2)}`,
    );

    // Deck 02: Stairwell Landing -> Lower Spine -> Hydroponics
    await walkRoute(
      'Walk: Deck 02 Landing -> Lower Spine -> Hydroponics',
      [[15.5, 0], [15.9, 0], [15.9, -2.2], [14.9, -2.6]],
      { expectZone: 'hydroponics' },
    );
    await interactWith('hydroMist', { expectCue: 'mist', verify: () => life.mistTimer > 0 || 'botanical mist did not trigger' });

    // Hydroponics -> Lower Spine -> Cargo Hold
    await walkRoute(
      'Walk: Hydroponics -> Lower Spine -> Cargo Hold',
      [[15.9, -2.0], [15.9, 0], [9.7, 0], [9.7, -2.2]],
      { expectZone: 'cargoHold' },
    );

    // Cargo Hold -> Lower Spine -> Life Support & EVA Bay
    await walkRoute(
      'Walk: Cargo Hold -> Lower Spine -> Life Support & EVA',
      [[9.7, 0], [8.6, 0], [8.6, 2.5]],
      { expectZone: 'evaBay' },
    );
    await interactWith('evaHatch');

    // Spacewalk: cycle the airlock, recalibrate all five hull sensor nodes, test the
    // hull collision and the tether, then come back in through the exterior hatch.
    await waitFadeClear();
    record('EVA: airlock cycled to a tethered spacewalk', controls.mode === 'eva' && controls.zone === 'eva', `mode=${controls.mode} zone=${controls.zone}`);
    record('EVA: ship interior hidden, exterior shown', starship.group.visible && !starship.interior.visible, `interior=${starship.interior.visible}`);
    const evaHold = (code, steps) => {
      controls.keys.add(code);
      for (let i = 0; i < steps; i++) simStep(0.033);
      controls.keys.delete(code);
    };
    // thrust: W away from the hatch must actually move the suit
    const evaZ0 = controls.pos.z;
    evaHold('KeyW', 60);
    record('EVA: thruster pack moves the suit', controls.pos.z > evaZ0 + 2, `drifted ${(controls.pos.z - evaZ0).toFixed(1)}m`);
    // Audio: the thruster-pack sound path must never throw, even before the
    // AudioContext is unlocked (headless runs never gesture).
    let audioSmoke = null;
    try {
      sound?.update?.({ zone: 'space', camera, evaThrust: 1 });
      audioSmoke = true;
    } catch (err) {
      audioSmoke = String(err?.message || err);
    }
    record('Audio: EVA thruster-pack update path', audioSmoke === true, audioSmoke === true ? '' : audioSmoke);
    // Audio: the suit-interior bed (used while aboard the spacewalk) must never throw either.
    let audioSuit = null;
    try {
      sound?.update?.({ zone: 'eva', camera, evaThrust: 0.75 });
      audioSuit = true;
    } catch (err) {
      audioSuit = String(err?.message || err);
    }
    record('Audio: EVA suit-interior update path', audioSuit === true, audioSuit === true ? '' : audioSuit);
    // Helmet lamp: L toggles it, and it tracks the camera every frame.
    const lampOn = eva.setLamp(true);
    simStep(0.016);
    const lampFollows = eva.lampGroup.visible && eva.lampGroup.position.distanceTo(camera.position) < 0.05;
    record('EVA: helmet lamp toggles and tracks the camera', lampOn === true && lampFollows,
      lampFollows ? '' : `lamp at ${eva.lampGroup.position.distanceTo(camera.position).toFixed(2)}m from camera`);
    eva.setLamp(false);
    // Touch parity: the LAMP button is the same toggle on touch devices — firing it
    // through the button's real pointer handler must flip the lamp like the L key.
    const lampBtnEl = document.getElementById('lampBtn');
    let touchLamp = null;
    try {
      eva.setLamp(false);
      lampBtnEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
      const onAfterFirst = eva.lampOn;
      lampBtnEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2 }));
      touchLamp = onAfterFirst === true && eva.lampOn === false;
    } catch (err) {
      touchLamp = String(err?.message || err);
    }
    record('EVA: touch LAMP button toggles the helmet lamp', touchLamp === true, touchLamp === true ? '' : touchLamp);
    eva.setLamp(false);
    // collision: turn around and ram the hull; the ray test must stop the suit outside it
    controls.vel.set(0, 0, 0);
    controls.yaw = 0;
    controls.pitch = 0;
    evaHold('KeyW', 400);
    const hullGap = controls.pos.z - (eva.hatchWorld.z - 0.2);
    record('EVA: hull collision stops the suit at the surface', hullGap > 0.3 && hullGap < 3, `gap=${hullGap.toFixed(2)}m`);
    for (const node of eva.nodes) {
      controls.pos.copy(node.world).addScaledVector(node.normal, 3);
      controls.vel.set(0, 0, 0);
      simStep(0.016);
      await interactWith(`hullNode:${node.id}`, { verify: () => codex.hullNodes.has(node.id) || 'node not recorded' });
    }
    record(
      'EVA: all 5 hull sensor nodes recalibrated',
      codex.hullNodes.size === eva.nodes.length && codex.milestones.has('hullSurvey'),
      `${codex.hullNodes.size}/${eva.nodes.length} nodes`,
    );
    // Campaign: the spacewalk is a Chapter 4 objective, so the milestone must
    // satisfy the campaign task even when the run walks straight into the finale.
    const ch4 = missions?.evaluate()?.chapters.find((c) => c.id === 'ch4');
    const evaTask = ch4?.tasks.find((t) => t.id === 't_eva');
    record(
      'Campaign: Chapter 4 spacewalk objective satisfied',
      Boolean(evaTask?.done),
      evaTask ? `${ch4.doneCount}/${ch4.totalCount} tasks · ${evaTask.label}` : 'chapter missing',
    );
    // tether: thrust straight out until the line goes taut
    controls.pos.copy(eva.startPos);
    controls.vel.set(0, 0, 0);
    controls.yaw = Math.PI;
    controls.pitch = 0;
    evaHold('KeyW', 900);
    const tetherLen = controls.pos.distanceTo(eva.anchor);
    record('EVA: tether holds at its full length', tetherLen > 100 && tetherLen <= 120.5, `${tetherLen.toFixed(1)}m`);
    controls.pos.copy(eva.startPos);
    controls.vel.set(0, 0, 0);
    simStep(0.016);
    await interactWith('evaReturn');
    await waitFadeClear();
    record('EVA: re-entered the airlock into Life Support & EVA', controls.mode === 'walk' && controls.zone === 'evaBay', `mode=${controls.mode} zone=${controls.zone}`);

    // EVA Bay -> Lower Spine -> Hangar Bay -> Engineering (Drive Core)
    await walkRoute(
      'Walk: EVA Bay -> Lower Spine -> Hangar Bay',
      [[8.6, 0], [6.2, 0], [0, 0]],
      { expectZone: 'hangar' },
    );

    // Signal Bell — walk to the stand in the Hangar Bay and strike all five species.
    if (bell) {
      const bellWorld = bell.worldPos;
      const walkedBell = await walkRoute(
        'Walk: Hangar Bay -> Signal Bell',
        [[bellWorld.x - 0.4, bellWorld.z + 1.0]],
        { expectZone: 'hangar', tol: 0.7 },
      );
      if (walkedBell) {
        for (let k = 0; k < 5; k++) {
          await interactWith('signalBell', {
            expectCue: 'bell',
            verify: () => codex.resonance.size === Math.min(k + 1, 5) || `resonance is ${codex.resonance.size}/5 after strike ${k + 1}`,
          });
        }
        record(
          'Signal Bell: Carillon milestone unlocked at 5/5 species',
          codex.milestones.has('carillon'),
          `species=${codex.resonance.size} strikes=${codex.bellStrikes} milestones=${codex.milestones.size}`,
        );
        record(
          'Signal Bell: tracker dots lit & strikes recorded',
          bell.full && bell.strikes === 5 && codex.resonance.size === 5,
          `full=${bell.full} strikes=${bell.strikes}`,
        );
      }
    } else {
      record('Signal bell: section present', false, 'bell missing from speedrun context');
    }

    await walkRoute(
      'Walk: Hangar Bay -> Engineering (Drive Core)',
      [[-6.2, 0], [-8.0, 0]],
      { expectZone: 'engineering' },
    );
    const coreBefore = starship.coreMode;
    await interactWith('driveCoreConsole', {
      verify: () => (starship.coreMode !== coreBefore && codex.milestones.has('overdrive')) || 'core mode did not shift',
    });

    // Engineering -> Hangar -> Orbital Flight Deck (walk all the way out to cradle!)
    await walkRoute(
      'Walk: Engineering -> Hangar -> Orbital Flight Deck cradle',
      [[-6.2, 0], [-1.0, 0], [-1.0, 3.8], [-1.0, 14.0]],
      { expectZone: 'flightDeck' },
    );

    // Walk back UP the Stairwell (Deck 02 -> Deck 01 round trip!)
    await walkRoute(
      'Walk: Flight Deck -> Hangar -> Lower Spine -> Stairwell UP -> Main Spine',
      [
        [-1.0, 3.8],
        [-1.0, 0],
        [7.0, 0],
        [15.5, 0],
        [15.5, 2.2],
        [15.5, 4.45],
        [11.3, 4.45],
        [11.3, 1.8],
        [11.3, 0],
      ],
      { expectZone: 'spineAft', tol: 0.55 },
    );
    record(
      'Elevation: ascended stairwell back to Deck 01',
      Math.abs(controls.pos.y - ORBIT.y) < 0.3,
      `y=${controls.pos.y.toFixed(2)}`,
    );

    // Outside orbital view toggle
    toggleOutsideView();
    simStep(0.05);
    record('View: Outside orbital view entered', controls.mode === 'outside', `mode=${controls.mode}`);
    toggleOutsideView();
    simStep(0.05);
    record('View: Returned inside from Outside view', controls.mode === 'walk', `mode=${controls.mode}`);

    // Transit return trip: Shearwater Concourse -> Kestrel Pod Pad -> walk freely off pad into hallway!
    goTo('podPad');
    await waitFadeClear();
    await walkRoute(
      'Transit Return: Pod Pad -> walk across Pod -> Hallway',
      [[POD.cx + 2.6, POD.cz], [HALL.x0 - 0.5, hallZ], [HALL.x0 + 3.0, hallZ]],
      { expectZone: 'hallway' },
    );

    // =========================================================================
    // 3. SPACE FLIGHT, RELAY KSO-R4, ORBITAL GATE, & FLIGHT DECK DOCKING
    // =========================================================================
    goTo('fly');
    await waitFadeClear();
    record('Vehicle: entered Ibis-7 flight mode', controls.mode === 'fly', `mode=${controls.mode}`);

    // Lift off
    controls.jumpQueued = true;
    controls.keys.add('Space');
    for (let i = 0; i < 20; i++) simStep(0.05);
    controls.keys.delete('Space');
    record('Flight: Ibis-7 lifted off cleanly', !shuttle.landed && ship.group.position.y > 2, `y=${ship.group.position.y.toFixed(1)}`);
    record('Flight: boarding ramp & landing gear retracted', ship.deployed < 0.05 && !ship.gearGroup.visible, `deployed=${ship.deployed.toFixed(2)}`);

    const spotOn = shuttle.toggleSpotlight();
    record('Flight: Ibis-7 spotlight toggle', spotOn === true, 'ON');
    shuttle.toggleSpotlight();

    // Fly through 3 Orbital Telemetry Gates (completes Chapter 3 gate objective!)
    for (let gi = 0; gi < 3; gi++) {
      const g = life.orbitalGates.gates[gi];
      ship.group.position.copy(g.pos);
      shuttle.vel.set(0, 20, 0);
      simStep(0.05);
    }
    record('Flight: 3 Orbital Telemetry Gates boost & log codex', codex.gates.size >= 3, `gates=${codex.gates.size}/6`);

    // Belt Echo Shards: fly within scoop range of all five holographic shards —
    // the side hunt the telemetry gates do not cover. Each recovery plays the
    // shard's species bell cue and is logged in the codex.
    if (echoShards) {
      const playedShards = [];
      let pristineShard = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (n, opts) => { playedShards.push(typeof n === 'string' ? n : String(n)); return orig.call(sound, n, opts); };
          pristineShard = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        const shardsBefore = codex.echoShards.size;
        for (const shard of echoShards.shards) {
          ship.group.position.copy(shard.pos);
          shuttle.vel.set(0, 0, 0);
          simStep(0.05);
        }
        record(
          'Belt: all 5 Echo Shards recovered',
          codex.echoShards.size === shardsBefore + 5 && echoShards.collectedCount === 5 && echoShards.nextOpen() === null,
          `shards=${codex.echoShards.size}/5`,
        );
        record(
          'Audio: shard fanfare fires once per shard via the real collect path',
          playedShards.filter((n) => n === 'shard').length === 5,
          `shard=${playedShards.filter((n) => n === 'shard').length}`,
        );
        record(
          'Belt: Echo Hunter milestone unlocked at 5/5',
          codex.milestones.has('echo'),
          `milestones=${codex.milestones.size}`,
        );
      } finally {
        if (pristineShard) delete sound.play;
      }
    } else {
      record('Echo shards: section present', false, 'echoShards missing from speedrun context');
    }

    // Shooting star: the cosmic sky fires a meteor through the same timer/fire
    // path the live loop takes, and the comet wake must play through the real
    // sound dispatch path.
    if (life?.cosmicSky) {
      const playedComets = [];
      let pristineComet = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (n, opts) => { playedComets.push(typeof n === 'string' ? n : String(n)); return orig.call(sound, n, opts); };
          pristineComet = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        life.cosmicSky.triggerMeteor();
        const fired = playedComets.filter((n) => n === 'comet').length;
        record('Audio: comet wake fires when a shooting star crosses the sky', fired === 1, `comet=${fired}`);
      } finally {
        if (pristineComet) delete sound.play;
      }
    } else {
      record('Cosmic sky: etch section present', false, 'life.cosmicSky missing from speedrun context');
    }

    // Starcatch: the reticle on a live comet head offers the catch, and the
    // catch must record the codex catch, etch the sky and fire the catch cue
    // through the real key handler. Catches 1–3 also earn the Skywatcher.
    if (life?.cosmicSky) {
      const playedCatches = [];
      let pristineCatch = false;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (n, opts) => { playedCatches.push(typeof n === 'string' ? n : String(n)); return orig.call(sound, n, opts); };
          pristineCatch = true;
        }
      } catch { /* leave the pristine path alone */ }
      try {
        const etchesBefore = life.cosmicSky.etchCount();
        for (let k = 0; k < 3; k++) {
          life.cosmicSky.triggerMeteor();
          const head = life.cosmicSky.meteorHead(new THREE.Vector3());
          const { yaw, pitch } = yawPitchTo(camera.position, head);
          camera.rotation.order = 'YXZ';
          camera.rotation.set(pitch, yaw, 0);
          camera.updateMatrixWorld(true);
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', bubbles: true, cancelable: true }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyG', bubbles: true, cancelable: true }));
          simStep(0.02);
          await nextFrame();
        }
        const catchesFired = playedCatches.filter((n) => n === 'starCatch').length;
        record(
          'Starcatch: 3 comets caught via the real key handler',
          codex.starCatches.size === 3 && life.cosmicSky.etchCount() === etchesBefore + 3,
          `catches=${codex.starCatches.size} etches=${life.cosmicSky.etchCount() - etchesBefore}`,
        );
        record(
          'Audio: starcatch fanfare fires once per catch',
          catchesFired === 3,
          `starCatch=${catchesFired}`,
        );
        record(
          'Starcatch: Skywatcher milestone unlocked at 3/3',
          codex.milestones.has('skywatch'),
          `milestones=${codex.milestones.size}`,
        );
      } finally {
        if (pristineCatch) delete sound.play;
      }
    } else {
      record('Cosmic sky: section present', false, 'life.cosmicSky missing from speedrun context');
    }

    // Approach & scan Derelict Relay KSO-R4
    const relayPos = space.relay.position.clone();
    ship.group.position.set(relayPos.x - 45, relayPos.y, relayPos.z);
    shuttle.vel.set(0, 0, 0);
    shuttle.yaw = 0;
    shuttle.pitch = 0;
    ship.group.updateMatrixWorld(true);
    shuttle.cam.reset();
    simStep(0.05);
    triggerRadarPulse();
    const pulseHint = ui.hint?.textContent || '';
    record('Space: orbital pulse reports Relay KSO-R4 range & altitude', /RELAY KSO-R4 \d+ m, (level|\d+ m (above|below))/.test(pulseHint), pulseHint.slice(0, 70));
    record('Space: spherical Serath backdrop active & flat ground hidden', !outside.group.visible && Boolean(ctx.orbitBackdrop?.visible), `y=${ship.group.position.y.toFixed(0)}`);

    // World: the derelict relay blinks — the lamp breathes and the beacon ring
    // pulses. A frozen SOS would read as a crash, not a derelict, so the
    // guard requires the live opacity/scale to actually range. The window is
    // a full blink period (~2.62 s, not a single step): a net change over a
    // short window cancels out at any phase of the sine (peak or trough),
    // which is exactly what a frozen lamp would also show — so judge the
    // range across the whole period instead, which ranges by a wide margin
    // at every phase.
    try {
      const relay = space?.relay;
      if (!relay) {
        record('World: derelict relay lamp blinks and beacon ring pulses', false, 'relay missing');
      } else {
        const lamp = relay.userData.lampMat;
        const ring = relay.userData.beaconRing;
        let opMin = Infinity, opMax = -Infinity, sMin = Infinity, sMax = -Infinity;
        for (let i = 0; i < 60; i++) {
          simStep(0.05);
          const o = lamp ? lamp.opacity : 0;
          const s = ring ? ring.scale.x : 1;
          if (o < opMin) opMin = o;
          if (o > opMax) opMax = o;
          if (s < sMin) sMin = s;
          if (s > sMax) sMax = s;
        }
        await nextFrame();
        const opSpan = opMax - opMin;
        const ringSpan = sMax - sMin;
        record(
          'World: derelict relay lamp blinks and beacon ring pulses',
          Boolean(lamp && ring) && opSpan > 2e-3 && ringSpan > 2e-3,
          `opSpan=${opSpan.toFixed(3)} ringSpan=${ringSpan.toFixed(3)}`,
        );
      }
    } catch (err) {
      record('World: derelict relay lamp blinks and beacon ring pulses', false, String(err?.message || err));
    }

    // Audio: deep orbit engages the orbital ambience bed (a low breathing
    // star-drone) through the real update() path, and it fades cleanly back
    // out on the surface. The ping itself is sparse and time-based, so the
    // test asserts the bed's state contract rather than the ping schedule.
    try {
      await ensureAudioRunning();
      sound?.update?.({ zone: 'space', camera, spaceMix: 1 });
      const after = sound?.orbitHum;
      record(
        'Audio: orbital ambience engages in deep orbit',
        Boolean(after && after.gain > 0 && after.gain <= 0.34),
        after ? `gain=${after.gain.toFixed(3)}` : 'orbital bed stayed silent',
      );
      sound?.update?.({ zone: 'outdoors', camera, spaceMix: 0 });
      record(
        'Audio: orbital ambience fades on the surface',
        !sound?.orbitHum,
        sound?.orbitHum ? 'orbital bed stayed engaged' : 'faded out',
      );
    } catch (err) {
      record('Audio: orbital ambience never throws', false, String(err?.message || err));
    }
    await interactWith('derelictRelay', {
      verify: () => (codex.logs.has('relay') && codex.milestones.has('relay')) || 'relay telemetry not decoded',
    });

    // Approach Shearwater Flight Deck corridor & run docking autopilot
    ship.group.position.copy(starship.docking.corridorCenter);
    shuttle.vel.set(0, 0, 0);
    shuttle.yaw = Math.PI;
    ship.group.updateMatrixWorld(true);
    simStep(0.05);
    record('Docking: in Shearwater dock corridor', shuttle.inDockCorridor(), `dist=${ship.group.position.distanceTo(starship.docking.corridorCenter).toFixed(1)}m`);
    // Audio: the docking-autopilot engage cue must fire through the real
    // startDock → onDockEvent → sound.play path when the context runs.
    let dockCue = null;
    try {
      await ensureAudioRunning();
      const played = [];
      let pristine = false;
      try {
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (n, o) => { played.push(n); return orig.call(sound, n, o); };
          pristine = true;
        }
        shuttle.startDock();
      } finally {
        if (pristine) delete sound.play;
      }
      dockCue = played.includes('dock') ? 'synthesized' : `cue missing: ${played.join(', ') || 'none'}`;
    } catch (err) {
      dockCue = String(err?.message || err);
    }
    record('Audio: docking autopilot cue path', dockCue === 'synthesized', dockCue === 'synthesized' ? 'synthesized' : dockCue);
    for (let i = 0; i < 120 && !shuttle.docked; i++) {
      simStep(0.05);
      if (!fast && i % 2 === 0) await nextFrame();
    }
    await nextFrame();
    record('Docking: autopilot docked aboard Flight Deck', shuttle.docked && codex.milestones.has('dock'), `docked=${shuttle.docked}`);

    // Disembark docked shuttle and walk onto Flight Deck & into Hangar!
    for (let i = 0; i < 20; i++) simStep(0.05);
    record('Docking: boarding ramp & gear deployed on Flight Deck', ship.deployed > 0.95 && ship.gearGroup.visible, `deployed=${ship.deployed.toFixed(2)}`);
    leaveVehicle();
    simStep(0.05);
    record('Docking: disembarked inside docked Ibis-7', controls.mode === 'walk' && controls.pos.y > 2990, `zone=${controls.zone}`);
    // Shuttle docked at (-1, 2996.8, 14) with yaw=PI -> starboard (+local z) points toward -world z (toward Hangar!)
    // Local hatch x=1.3 -> world x = -1 - 1.3 = -2.3; local ramp z=2.8..6.9 -> world z = 14 - 2.8..14 - 6.9 = 11.2..7.1
    await walkRoute(
      'Walk: Docked Ibis-7 Cabin -> Ramp -> Flight Deck -> Hangar',
      [
        [-2.3, 14.0],
        [-2.3, 11.4],
        [-2.3, 6.8],
        [-1.0, 3.8],
        [-1.0, 1.5],
      ],
      { expectZone: 'hangar', tol: 0.7 },
    );

    // Cross-realm regression check: with shuttle DOCKED in orbit, surface at (-1, 14) must stay unobstructed!
    goTo('bay');
    await waitFadeClear();
    controls.teleport(new THREE.Vector3(-1, -2.75, 11), Math.PI, 0);
    simStep(0.05);
    await walkRoute(
      'Regression: surface apron unobstructed beneath docked shuttle',
      [[-1, 17]],
      { expectZone: 'outdoors' },
    );

    // =========================================================================
    // 4. GRAND FINALE: OPERATION HARMONIC DAWN + UI MODALS CHECK
    // =========================================================================
    if (missions) {
      // Campaign: the Frontier Survey chapter is the pre-finale objective —
      // the surveyor logs five of the twenty-three frontier landmark milestones,
      // so the task must be satisfied before the finale is ready.
      const ch6 = missions?.evaluate()?.chapters.find((c) => c.id === 'ch6');
      const surveyTask = ch6?.tasks.find((t) => t.id === 't_survey');
      record(
        'Campaign: Chapter 6 Frontier Survey objective satisfied',
        Boolean(surveyTask?.done),
        surveyTask ? `${ch6.doneCount}/${ch6.totalCount} tasks · ${surveyTask.label} (${surveyTask.progress})` : 'chapter missing',
      );
      const preState = missions.checkProgress();
      record(
        'Campaign: Chapters 1–6 complete & Finale unlocked',
        preState.finaleReady,
        `${preState.completedCount}/${preState.totalChapters} chapters · finaleReady=${preState.finaleReady}`,
      );
      goTo('bridge');
      await waitFadeClear();
      await walkRoute('Walk: Bridge -> Astrogation Finale Ignition', [[20.9, -1.3], [23.4, -1.2]], { expectZone: 'bridge' });
      await interactWith('astrogation', {
        label: 'Finale: Initiate Operation Harmonic Dawn',
        verify: () => (finale?.active && codex.finaleCompleted && ui.finaleModal && !ui.finaleModal.hidden) || 'finale did not ignite',
      });
      const postState = missions.evaluate();
      record(
        'Campaign: 7/7 Chapters Complete & Aurora Active',
        postState.allDone && finale?.active,
        `rank=${postState.rank.tier} (${postState.rank.title})`,
      );

      // Audio: the Harmonic Dawn finale must reshape the generative ambient pad
      // to the Serath harmonic chord set (through the real sound.update path).
      try {
        await ensureAudioRunning();
        sound?.update?.({ zone: 'space', camera, spaceMix: 0.85, aboard: true, evaThrust: 0, crystal: null });
        const chord = sound?.finalePad;
        const tones = new Set([175, 262, 349, 412, 528, 659, 784]);
        record(
          'Audio: Harmonic Dawn reshapes the ambient pad',
          sound?.finaleActive === true && Array.isArray(chord) && chord.length === 4 && chord.every((hz) => tones.has(hz)) && chord[0] === 175,
          Array.isArray(chord) ? `chord=[${chord.join(', ')}]` : 'pad reshape did not fire',
        );
      } catch (err) {
        record('Audio: Harmonic Dawn reshapes the ambient pad', false, String(err?.message || err));
      }
      ui.toggleFinale(false);
      simStep(0.05);
    } else {
      record('Missions: section present', false, 'missions missing from speedrun context');
    }

    // Verify all 4 Codex tabs render cleanly without errors
    ui.toggleCodex(true);
    const tabMarkers = {
      missions: 'Operation Harmonic Dawn',
      zones: 'Pin Compass Waypoint',
      archive: 'Crew Logs',
      toys: 'Playable World Toys',
    };
    const tabMissing = [];
    for (const [tab, marker] of Object.entries(tabMarkers)) {
      ui.setCodexTab(tab);
      await nextFrame();
      if (!ui.codexBody.innerHTML.includes(marker)) tabMissing.push(`${tab}: missing "${marker}"`);
    }
    record('UI: all 4 Codex tabs render cleanly', tabMissing.length === 0, tabMissing.length ? tabMissing.join('; ') : 'missions/zones/archive/toys');
    ui.toggleCodex(false);

    // Verify Mission Help modal also renders post-completion state cleanly
    ui.toggleHelp(true);
    await nextFrame();
    record('UI: Mission Help post-campaign state renders cleanly', !ui.helpModal.hidden && ui.helpBody.innerHTML.includes('All 7 Campaign Chapters Finished'), 'post-campaign hints');
    ui.toggleHelp(false);

    // Verify zero HUD overlap outdoors (with Compass active!)
    goTo('camp');
    await waitFadeClear();
    simStep(0.2);
    const outdoorClashes = hudOverlapCheck();
    record('UI: zero HUD overlaps outdoors with Compass', outdoorClashes.length === 0, outdoorClashes.length ? outdoorClashes.join(', ') : 'clean layout');

    // Photo Mode: Enter captures the current view as a PNG (downloaded on real
    // devices, returned as a data URL so the run can verify the pipeline).
    if (typeof capturePhoto === 'function' && getPhotoCount) {
      ui.togglePhotoMode(true);
      await nextFrame();
      const photosBefore = getPhotoCount();
      // Spy on the real capturePhoto path and assert the shutter cue fires.
      const played = [];
      let pristine = false;
      let captured = null;
      try {
        await ensureAudioRunning();
        if (sound && typeof sound.play === 'function') {
          const orig = sound.play;
          sound.play = (n, o) => { played.push(n); return orig.call(sound, n, o); };
          pristine = true;
        }
        captured = capturePhoto({ download: false });
      } finally {
        if (pristine) delete sound.play;
      }
      const photosAfter = getPhotoCount();
      ui.togglePhotoMode(false);
      await nextFrame();
      record(
        'Photo Mode: Enter captures a PNG snapshot of the current view',
        typeof captured === 'string' && captured.startsWith('data:image/png') && captured.length > 200 && photosAfter === photosBefore + 1 && ui.photoMode === false,
        `photos=${photosBefore}->${photosAfter}`,
      );
      record(
        'Audio: photo shutter cue fires via the real capturePhoto path',
        played.includes('shutter'),
        played.includes('shutter') ? '' : `played=[${played.join(', ')}]`,
      );
    } else {
      record('Photo: capture path present', false, 'capturePhoto/getPhotoCount missing from speedrun context');
    }

    // New expedition must fully tear down toy/life state — the exact path the
    // menu's "New expedition" and the panel's "Reset All" use. The mid-run state
    // is deliberately dirty (everything was exercised above), so a pristine
    // post-reset state proves the path actually did all of this:
    if (typeof resetExpedition === 'function') {
      const pristineState = () => ({
        zones: codex.zones.size === 0,
        milestones: codex.milestones.size === 0,
        roverBestSec: codex.roverBestSec === null,
        circuitMedals: codex.circuitMedals.size === 0,
        orbBest: codex.orbBest === 0,
        orbBestStreak: codex.orbBestStreak === 0,
        synthCalibrated: !codex.synthCalibrated,
        hullNodes: codex.hullNodes.size === 0,
        finale: !finale?.active,
        finaleActive: !sound?.finaleActive,
        harmonicDawn: !starship?.harmonicDawn,
        coffeeMug: !life?.coffeeMug.visible,
        mining: !life?.miningActive && !life?.miningRig.laser.visible,
        podHolo: life?.podHolo?.name === 'SERATH MESA TOPOGRAPHY',
        circuit: !circuit?.active && circuit?.nextIndex === 0 && circuit?.elapsed === 0 && circuit?.bestSec === null,
        synth: synth?.mode === 'free' && synth?.round === 0 && synth?.inputSeq.length === 0,
        orbs: orbs?.orbs.every((o) => o.group.position.distanceTo(o.home) <= 0.01 && o.scoreCooldown === 0 && !o.burstMesh.visible),
        echoShards: codex.echoShards.size === 0 && (echoShards?.collectedCount === 0) && echoShards.shards.every((s) => s.group.visible),
        starcatch: codex.starCatches.size === 0 && (life?.cosmicSky?.etchCount() ?? 0) === 0,
        signalBell: codex.resonance.size === 0 && (bell?.pristine ?? false),
        // The Signal Ridge beacon is a persistent world state — a fresh
        // expedition must disarm it completely.
        signalRidge: outside?.beacon ? (!outside.beacon.isHeld() && !outside.beacon.ring?.visible && !outside.beacon.beam?.visible) : true,
        // The Choir Spire is a persistent world state too — a fresh expedition must disarm it.
        spire: outside?.spire ? (!outside.spire.isHeld() && !outside.spire.beam?.visible && !outside.spire.pulseRings?.some((m) => m.visible)) : true,
        // The Piezo Cavity is a derived world state — a fresh expedition must leave it dark and faint.
        cavity: outside?.cavity ? (!outside.cavity.ring?.visible && !outside.cavity.beam?.visible && !outside.cavity.pool?.visible && outside.cavity.resonance < 0.001) : true,
        // The Meridian Lens is a persistent world state too — a fresh expedition must disarm it.
        lens: outside?.lens ? (!outside.lens.isHeld() && !outside.lens.ring?.visible && !outside.lens.beam?.visible && !outside.lens.daisRing?.visible) : true,
        // The Windvane is derived — a fresh expedition must leave it idle.
        windvane: outside?.windvane ? (!outside.windvane.ring?.visible && !outside.windvane.snapping()) : true,
        // The Hollow Spire is a persistent world state — a fresh expedition must disarm it.
        hollow: outside?.hollow ? (!outside.hollow.isHeld() && !outside.hollow.ring?.visible && !outside.hollow.beam?.visible && !outside.hollow.collar?.visible) : true,
        // The Driftstones are a derived world state — a fresh expedition must
        // leave the circle dark and quiet.
        driftstones: outside?.drift ? (!outside.drift.ring?.visible) : true,
        // The Dusk Gate is a derived world state — a fresh expedition must
        // leave the way dark and quiet.
        duskgate: outside?.gate ? (!outside.gate.ring?.visible) : true,
        // The Wayside Shelter is a derived world state — a fresh expedition must
        // leave the rest dark and quiet.
        shelter: outside?.shelter ? (!outside.shelter.ring?.visible) : true,
        // The Dry Well is a derived world state — a fresh expedition must leave
        // the well dark and quiet.
        well: outside?.well ? (!outside.well.ring?.visible) : true,
        // The Pale Crag is a derived world state — a fresh expedition must leave
        // the crag dark and quiet.
        crag: outside?.crag ? (!outside.crag.ring?.visible) : true,
        // The Amber Cairn is a derived world state — a fresh expedition must
        // leave the cairn dark and quiet.
        cairn: outside?.cairn ? (!outside.cairn.ring?.visible) : true,
        // The Gale Horn is a derived world state — a fresh expedition must
        // leave the horn dark and quiet, the lip dim, and any in-flight gust
        // cancelled.
        horn: outside?.horn ? (!outside.horn.ring?.visible && (outside.horn.rimMat?.opacity ?? 0.12) === 0.12) : true,
        // The Windharp is a derived world state — a fresh expedition must
        // leave the reeds at rest: ring dark, veil dim, glow gone.
        harp: outside?.harp ? (!outside.harp.ring?.visible && (outside.harp.rimMat?.opacity ?? 0.12) === 0.12) : true,
        // The Dust Bell is a derived world state — a fresh expedition must
        // leave the ring dark, the rim veil dim and the exhale settled.
        dustBell: outside?.bell ? (!outside.bell.ring?.visible && (outside.bell.rimMat?.opacity ?? 0.12) === 0.12 && !outside.bell.motes?.some((m) => m.visible)) : true,
        // The Hearth is a derived world state — a fresh expedition must
        // leave the ring dark, the rim veil dim and the stoke burst settled.
        hearth: outside?.hearth ? (!outside.hearth.ring?.visible && (outside.hearth.rimMat?.opacity ?? 0.12) === 0.12 && !outside.hearth.motes?.some((m) => m.visible)) : true,
        // The Sunstalk is a derived world state — a fresh expedition must
        // leave the ring dark, the veil dim and the pollen burst settled.
        sunstalk: outside?.sunstalk ? (!outside.sunstalk.ring?.visible && (outside.sunstalk.rimMat?.opacity ?? 0.12) === 0.12 && !outside.sunstalk.motes?.some((m) => m.visible)) : true,
        // The Survey Kite is a derived world state — a fresh expedition
        // must leave the ring dark, the halo dim and the lift settled.
        kite: outside?.kite ? (!outside.kite.ring?.visible && (outside.kite.haloMat?.opacity ?? 0.10) === 0.10 && Math.abs((outside.kite.canopyGroup?.position?.y ?? 0) - 4.78) < 0.001) : true,
        // The Starwell is a derived world state — a fresh expedition must
        // leave the ring dark, the halo dim and the look burst settled.
        starwell: outside?.starwell ? (!outside.starwell.ring?.visible && (outside.starwell.haloMat?.opacity ?? 0.10) === 0.10 && !outside.starwell.motes?.some((m) => m.visible)) : true,
        // The Hourglass is a derived world state — a fresh expedition must
        // leave the ring dark, the halo dim and the read burst settled.
        hourglass: outside?.hourglass ? (!outside.hourglass.ring?.visible && (outside.hourglass.haloMat?.opacity ?? 0.10) === 0.10 && !outside.hourglass.motes?.some((m) => m.visible)) : true,
        // The Sage Tree is a derived world state — a fresh expedition must
        // leave the ring dark, the halo dim and the stir burst settled.
        sagetree: outside?.sagetree ? (!outside.sagetree.ring?.visible && (outside.sagetree.haloMat?.opacity ?? 0.08) === 0.08 && !outside.sagetree.motes?.some((m) => m.visible)) : true,
        // The Glowcap Ring is a derived world state — a fresh expedition must
        // leave the ring dark, the halo dim and the wake burst settled.
        glowcap: outside?.glowcap ? (!outside.glowcap.ring?.visible && (outside.glowcap.haloMat?.opacity ?? 0.10) === 0.10 && !outside.glowcap.motes?.some((m) => m.visible)) : true,
        // The Stillwater Lagoon is a derived world state — a fresh expedition
        // must leave the ripple dark and quiet, the veil dim.
        lagoon: outside?.lagoon ? (!outside.lagoon.ring?.visible && (outside.lagoon.rimVeilMat?.opacity ?? 0.12) === 0.12) : true,
        // The Serath Wind Drift must be fully faded and hidden on a fresh
        // expedition — no mote drifting over the world before the player steps out.
        windDrift: life ? (!life.dustFront?.visible && (life.dustFrontOpacity ?? 0) === 0) : true,
        // Vehicles must be parked in their boot spots with no leftover state.
        roverParked: rover && Math.hypot(rover.x - rover.home.x, rover.z - rover.home.z) < 0.01 && rover.speed === 0 && rover.throttle === 0 && !rover.headlights && !(rover.headlightGroup && rover.headlightGroup.visible) && rover.pitch === 0 && rover.roll === 0,
        shuttleParked: shuttle && shuttle.landed && !shuttle.docked && !shuttle.autopilot && shuttle.thrust === 0 && shuttle.boostTimer === 0 && shuttle.gearOpen === 1 && !shuttle.cockpit && !shuttle.spotlight && !(shuttle.spotlightGroup && shuttle.spotlightGroup.visible) && shuttle.group.position.distanceTo(shuttle.homePos) < 0.01,
        rampDeployed: ship && Math.abs(ship.deployed - 1) < 0.001,
        // The finale must not leave the ship glowing or overdriven.
        coreBaseline: starship && starship.coreMode === 'CRUISE',
        moodBaseline: starship && starship.shipMood === 'STANDARD',
        // The photo ledger must be fresh — the speedrun just captured photos.
        photoReset: typeof getPhotoCount === 'function' ? getPhotoCount() === 0 : false,
        photoChip: ui?.photoCount?.textContent === '0 PHOTOS',
      });
      const before = pristineState();
      const hadDirtyState = Object.values(before).some((ok) => !ok);
      resetExpedition();
      const after = pristineState();
      const failed = Object.entries(after).filter(([, ok]) => !ok).map(([key]) => key);
      record(
        'Reset: New expedition tears down pristine state',
        failed.length === 0 && hadDirtyState,
        failed.length ? `post-reset: ${failed.join(', ')}` : hadDirtyState ? 'torn down: codex/finale/toys/life' : 'already pristine (nothing to reset!)',
      );
    }

    // =========================================================================
    // 5. FAST TRAVEL COVERAGE
    // =========================================================================
    const fastTravels = [
      ['starship', 'concourse'],
      ['bridge', 'bridge'],
      ['engineering', 'engineering'],
      ['hydroponics', 'hydroponics'],
      ['flightDeck', 'flightDeck'],
      ['hall', 'hallway'],
      ['pod', 'pod'],
      ['bay', 'bay'],
    ];
    for (const [dest, expectedZone] of fastTravels) {
      goTo(dest);
      await waitFadeClear();
      record(`Fast Travel: ${dest}`, controls.zone === expectedZone, `zone=${controls.zone}`);
    }

    // Audio: the fast-travel cue must fire through the real goTo() path — the
    // same path the Fast Travel panel and mission guides trigger — not just
    // when the transit pad action is used. The jump is same-realm (bay ->
    // camp), so there is no fade to wait for; the cue is observed in-flight.
    let fastTravelCue = null;
    let fastTravelPristine = false;
    try {
      await ensureAudioRunning();
      if (sound && typeof sound.play === 'function') {
        const played = [];
        const orig = sound.play;
        sound.play = (name, opts) => { played.push(name); return orig.call(sound, name, opts); };
        fastTravelPristine = true;
        goTo('camp');
        fastTravelCue = played.includes('fastTravel') ? 'synthesized' : `not-played:${played.join(',') || 'none'}`;
      } else {
        fastTravelCue = 'sound unavailable';
      }
    } catch (err) {
      fastTravelCue = String(err?.message || err);
    } finally {
      if (fastTravelPristine) delete sound.play;
    }
    record(
      'Audio: fast travel cue fires via the real goTo path',
      fastTravelCue === 'synthesized',
      fastTravelCue === 'synthesized' ? '' : fastTravelCue,
    );
    // Restore the same end state the fast-travel loop left us in before the
    // coverage assertions run (no fade: bay and camp are both on the surface).
    goTo('bay');
    await waitFadeClear();

    // =========================================================================
    // 5. COVERAGE ASSERTIONS (Every zone & every unique interactable covered!)
    // =========================================================================
    const allStarshipZoneIds = ZONES.map((z) => z.id);
    const missedZones = allStarshipZoneIds.filter((id) => !visitedZones.has(id));
    record(
      'Coverage: all 21 Shearwater zones physically walked',
      missedZones.length === 0,
      missedZones.length ? `missed: ${missedZones.join(', ')}` : `${allStarshipZoneIds.length}/${allStarshipZoneIds.length} zones`,
    );

    const uniqueInteractables = interactables.items
      .map((it) => it.id)
      .filter((id) => !id.startsWith('crystal-'));
    const missedInteractables = uniqueInteractables.filter((id) => !interactedIds.has(id));
    const doorMeshes = [...(room?.doors || []), ...(starship?.doors || [])].map((d) => d.mesh || d.group || d);
    const clearance = auditScreenClearance(scene, screens, mats, { skip: doorMeshes });
    record(
      'Render: no geometry clipping in front of any screen',
      clearance.screenTris > 0 && clearance.problems.length === 0,
      clearance.problems.length ? `${clearance.problems.length} blocked: ${clearance.problems.slice(0, 40).join(' · ')}` : `${clearance.screenTris} screen triangles clear`,
    );
    record(
      'Coverage: all unique world interactables triggered',
      missedInteractables.length === 0,
      missedInteractables.length ? `missed: ${missedInteractables.join(', ')}` : `${uniqueInteractables.length}/${uniqueInteractables.length} + crystal`,
    );
  } catch (err) {
    record('Unhandled speedrun exception', false, err?.stack || String(err));
  } finally {
    controls.resetInput();
    controls.hurry = false;
  }

  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;
  const elapsedMs = Math.round(performance.now() - started);
  if (hud) hud.finish(passed, failed, elapsedMs);

  const report = { ok: failed === 0, passed, failed, total: checks.length, elapsedMs, checks };
  window.__speedrunReport = report;
  return report;
}
