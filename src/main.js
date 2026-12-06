import * as THREE from 'three';
import { rng, damp, lerp, clamp } from './util.js';
import { Toon, Builder } from './builder.js';
import { createMaterials } from './materials.js';
import { buildRoom, ROOM, AIRLOCK } from './room.js';
import { buildHallway, HALL } from './hallway.js';
import { buildPod, POD } from './annex.js';
import { buildShip } from './ship.js';
import { buildRover } from './rover.js';
import { buildOutside, groundHeight, PAD } from './outside.js';
import { buildSpace, buildStars, buildOrbitBackdrop } from './space.js';
import { buildStarship, ORBIT, ZONES } from './starship.js';
import { Rover, Shuttle } from './vehicles.js';
import { ToonPost } from './post.js';
import { Controls } from './controls.js';
import { UI, DEFAULTS, loadSettings, saveSettings, clearSettings, showFaultOverlay } from './ui.js';
import { Sound } from './audio.js';

const canvas = document.getElementById('scene');
const settings = loadSettings();
const isTouch = matchMedia('(pointer: coarse)').matches;
const params = new URLSearchParams(location.search);
const autoQuality = params.get('autoquality') !== '0';
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const SPACE_AT = 300;
const ABOARD_AT = 2000;
const FADE_DUR = 0.45;

let renderer, scene, camera, toon, mats, room, pod, ship, roverParts, outside, space, starship, orbitBackdrop, post, controls, ui, sound;
let roomGroup, hallGroup, propsGroup, stationLights;
let rover, shuttle, exhaust = [];
let fade = null, lastPad = null;
let stage = 'init';
let rafId = 0;
let faulted = false;
let contextLost = false;
const userSet = new Set();

function progress(p, label) {
  stage = label;
  ui.setProgress(p, label);
}

function hasWebGL2() {
  try {
    if (renderer?.capabilities) return Boolean(renderer.capabilities.isWebGL2);
    if (typeof WebGL2RenderingContext === 'undefined') return false;
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function formatDiagnostics(err) {
  const dpr = window.devicePixelRatio || 1;
  const lines = [
    `stage: ${stage}`,
    `viewport: ${window.innerWidth}x${window.innerHeight} @ ${dpr}x (render scale ${settings.resolution.toFixed(2)})`,
    `webgl2: ${hasWebGL2() ? 'yes' : 'no'}`,
    `userAgent: ${navigator.userAgent}`,
  ];
  if (err) {
    const isObj = typeof err === 'object';
    const name = isObj && err.name ? String(err.name) : 'Error';
    const message = isObj && err.message ? String(err.message) : String(err);
    const header = `${name}: ${message}`;
    const stack = isObj && err.stack ? String(err.stack) : '';
    lines.push('');
    if (stack && stack.startsWith(header)) lines.push(stack);
    else {
      lines.push(header);
      if (stack) lines.push(stack);
    }
  }
  return lines.join('\n');
}

function showFault(title, err, message) {
  const detail = formatDiagnostics(err);
  if (ui) ui.fault(title, detail, message);
  else showFaultOverlay(title, detail, message);
}

function scheduleLoop() {
  if (rafId || faulted || contextLost) return;
  rafId = requestAnimationFrame(loop);
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

const CINEMATIC = [
  [3, 0, 6, 0.25, 0.04],
  [0.5, 0, 1.5, 0.0, 0.0],
  [-2.5, 0, -4.5, -0.5, 0.08],
  [-6.5, 0, -2, -1.3, 0.0],
  [-6, 0, 4, -2.3, 0.06],
  [-1, 0, 6.5, -3.2, 0.02],
  [5, 0, 4.5, -4.4, 0.04],
  [6.5, 0, -3, -5.3, 0.06],
  [3, 0, 6, 0.25 - Math.PI * 2, 0.04],
];

// Thin strips around the station's outer walls and the outlying props, so the
// insides stay free while the apron walk is blocked by the buildings.
function stationExterior(hw, hd) {
  const o = [];
  o.push({ x0: -hw - 1.2, x1: AIRLOCK.x0, z0: -hd - 1.4, z1: -hd + 0.2 });
  o.push({ x0: AIRLOCK.x1, x1: hw + 1.2, z0: -hd - 1.4, z1: -hd + 0.2 });
  o.push({ x0: -hw - 1.2, x1: hw + 1.2, z0: hd - 0.2, z1: hd + 1.4 });
  o.push({ x0: hw - 0.2, x1: hw + 1.2, z0: -hd - 1.4, z1: hd + 1.4 });
  o.push({ x0: -hw - 1.2, x1: -hw + 0.2, z0: -hd - 1.4, z1: HALL.z0 - 0.4 });
  o.push({ x0: -hw - 1.2, x1: -hw + 0.2, z0: HALL.z1 + 0.4, z1: hd + 1.4 });
  o.push({ x0: HALL.x0 - 0.8, x1: -hw + 0.2, z0: HALL.z0 - 0.9, z1: HALL.z0 - 0.1 });
  o.push({ x0: HALL.x0 - 0.8, x1: -hw + 0.2, z0: HALL.z1 + 0.1, z1: HALL.z1 + 0.9 });
  o.push({ x: POD.cx, z: POD.cz, rIn: POD.R + 0.1, rOut: POD.R + 1.5, except: { x0: HALL.x0 - 2.5, x1: HALL.x0 + 2.8, z0: HALL.z0 - 0.2, z1: HALL.z1 + 0.2 } });
  for (const [x, z, r] of [[-22, -22, 5.3], [20, -26, 4.4], [-46, 12, 6.0], [17, -13, 1.6], [20, -11, 1.6], [23, -13, 1.6], [-12.5, -13, 0.4], [11, -14.5, 0.4], [-40, -12, 0.4], [12, -16, 1.2]]) o.push({ x, z, r });
  o.push({ x0: -33.6, x1: -26.4, z0: -2.8, z1: -1.2 });
  // vehicles may not drive through the doors or up the airlock ramp
  o.push({ x0: AIRLOCK.x0 - 0.6, x1: AIRLOCK.x1 + 0.6, z0: AIRLOCK.rampEnd - 1, z1: -hd + 0.4, vehicleOnly: true });
  o.push({ x0: -hw - 1.2, x1: -hw + 0.2, z0: HALL.z0 - 0.4, z1: HALL.z1 + 0.4, vehicleOnly: true });
  return o;
}

function activePad() {
  if (!controls || controls.mode !== 'walk' || fade) return null;
  if (controls.pos.y > ABOARD_AT && starship) {
    if (Math.hypot(controls.pos.x - starship.pad.x, controls.pos.z - starship.pad.z) <= starship.pad.r) return 'starship';
  } else if (Math.abs(controls.pos.y) < 1.0 && pod) {
    if (Math.hypot(controls.pos.x - pod.pad.x, controls.pos.z - pod.pad.z) <= pod.pad.r) return 'pod';
  }
  return null;
}

function setRealm(camY) {
  const aboard = camY > ABOARD_AT;
  const surfaceVis = !aboard;
  roomGroup.visible = surfaceVis;
  hallGroup.visible = surfaceVis;
  propsGroup.visible = surfaceVis;
  stationLights.visible = surfaceVis;
  for (const dr of room.doors) dr.mesh.visible = surfaceVis;
  pod.holo.visible = surfaceVis;
  outside.group.visible = surfaceVis;
  roverParts.group.visible = surfaceVis;
  ship.group.visible = surfaceVis;
  space.group.visible = surfaceVis;

  orbitBackdrop.visible = aboard;
  starship.group.visible = camY > SPACE_AT;
  starship.interior.visible = aboard && controls?.mode !== 'outside';
}

function toggleOutsideView() {
  if (!controls || fade) return;
  if (controls.mode === 'outside') {
    controls.setMode('walk');
    ui.setHint(hintText());
    return;
  }
  if (camera.position.y > ABOARD_AT && controls.mode === 'walk') {
    controls.setMode('outside');
    ui.setHint(hintText());
  }
}

function hintText() {
  if (!controls) return '';
  const m = controls.mode;
  if (m === 'drive') return isTouch ? 'Left thumb to drive · right thumb to look · JUMP or EXIT to get out' : 'W/S drive · A/D steer · Shift boost · drag to look around · E to get out';
  if (m === 'fly') {
    if (shuttle.landed) return isTouch ? 'JUMP to lift off · LEAVE to exit the pilot seat' : 'Space to lift off · F to leave the pilot seat';
    return isTouch ? 'Left thumb to thrust and turn · right thumb to pitch · hold JUMP up · hold DOWN to descend' : 'W/S thrust · mouse pitches and turns · A/D turn · Space up · Shift down · V view · slow down and touch the ground to land';
  }
  if (m === 'outside') return 'Outside view · drag to orbit · scroll to zoom · O to go back inside';
  if (m === 'cinematic') return 'Drifting through the bay · change the view mode to take control';
  if (m === 'gaze') return 'Drag to look out over the frontier · scroll to zoom';
  const pad = activePad();
  if (pad === 'pod') return 'T to transit to the Shearwater';
  if (pad === 'starship') return 'T to return to Kestrel Outpost';
  if (isTouch) return 'Left thumb to walk · right thumb to look · JUMP to hop · HURRY to run';
  if (controls.locked) return 'WASD to move · Space to jump · Shift to hurry · E near the rover to drive · F in the cockpit to fly · Esc to release the mouse';
  if (controls.lockUnavailable) return 'Mouse capture unavailable · hold and drag to look · WASD to move · click to retry';
  return 'Click the scene to explore · WASD + mouse · Esc to release';
}

function apply(key, value) {
  if (fade && key === 'mode') return;
  switch (key) {
    case 'mode':
      if (controls.mode === 'drive' || controls.mode === 'fly') leaveVehicle();
      controls.setMode(value);
      break;
    case 'pace': controls.pace = value; break;
    case 'exposure': post.uniforms.uExposure.value = value; break;
    case 'sun': {
      const horizon = outside.setSun(value);
      scene.fog.color.copy(horizon);
      post.clearScene.copy(horizon);
      if (orbitBackdrop) orbitBackdrop.userData.uSunDir.value.copy(outside.sun.position).normalize();
      break;
    }
    case 'outline': post.uniforms.uOutline.value = value; break;
    case 'lineWeight': post.uniforms.uThickness.value = value; break;
    case 'steps': toon.setSteps(value); break;
    case 'halftone': toon.uniforms.uHalftone.value = value; break;
    case 'grain': post.uniforms.uGrain.value = value; break;
    case 'volume': sound.setVolume(value); break;
    case 'muted': sound.setMuted(value); break;
    case 'fov': controls.fov = value; break;
    case 'resolution': resize(); break;
    case 'fps': ui.showFps(value); break;
  }
  ui.setHint(hintText());
  saveSettings(settings);
}

function resize() {
  if (!renderer || !post || contextLost) return;
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const scale = dpr * settings.resolution;
  post.setSize(Math.round(w * scale), Math.round(h * scale));
  toon.uniforms.uDotScale.value = 5.5 * scale;
}

// --- vehicles
const yawFacing = (f) => Math.atan2(-f.x, -f.z);

function boardShip() {
  const p = ship.group.localToWorld(ship.boardLocal.clone());
  controls.teleport(p, yawFacing(shuttle.forward), 0);
}
const _cockpitPos = new THREE.Vector3();
function inCockpit() {
  const v = ship.group.worldToLocal(_cockpitPos.copy(controls.pos));
  return v.x > ship.cockpitLocal.x0 && v.x < ship.cockpitLocal.x1 && Math.abs(v.z) < 2.5 && Math.abs(v.y - 0.4) < 1.5;
}
function takeControls() {
  settings.mode = 'walk'; ui.sync();
  controls.setMode('fly', shuttle);
  ui.setHint(hintText());
}
function enterRover() {
  settings.mode = 'walk'; ui.sync();
  controls.setMode('drive', rover);
  ui.setHint(hintText());
}
function leaveVehicle() {
  if (controls.mode === 'drive') {
    const spot = rover.exitSpot();
    spot.y = controls.floorAt(spot.x, spot.z, { vehicle: true }) ?? rover.group.position.y;
    rover.speed = 0;
    rover.throttle = 0;
    controls.setMode('walk');
    controls.teleport(spot, yawFacing(rover.forward), 0);
  } else if (controls.mode === 'fly') {
    if (!shuttle.landed) { ui.flash('Land first: slow down and settle onto the ground'); return; }
    controls.setMode('walk');
    boardShip();
  }
  ui.setHint(hintText());
}
function toggleVehicle(kind) {
  if (controls.mode === 'drive' || controls.mode === 'fly') { leaveVehicle(); return; }
  if (controls.mode !== 'walk') return;
  if (kind === 'rover') {
    const d = controls.pos.distanceTo(rover.group.position);
    if (d < 5) enterRover(); else ui.flash('Walk up to the rover first (it is parked on the apron)');
  } else if (kind === 'ship') {
    if (inCockpit()) takeControls(); else ui.flash('Take a seat in the cockpit first');
  }
}

function startFade(teleport) {
  if (fade) return;
  fade = { phase: 'out', t: 0, teleport };
  controls.frozen = true;
  controls.keys.clear();
}

export function actionFor() {
  if (!controls || fade) return null;
  if (controls.mode === 'drive') return { label: 'EXIT', run: leaveVehicle };
  if (controls.mode === 'fly') return shuttle.landed ? { label: 'LEAVE', run: leaveVehicle } : null;
  if (controls.mode === 'outside') return { label: 'INSIDE', run: toggleOutsideView };
  if (controls.mode !== 'walk') return null;
  const pad = activePad();
  if (pad === 'pod') return { label: 'TRANSIT', run: () => goTo('starship') };
  if (pad === 'starship') return { label: 'TRANSIT', run: () => goTo('podPad') };
  if (controls.pos.distanceTo(rover.group.position) < 5) return { label: 'ENTER', run: () => toggleVehicle('rover') };
  if (inCockpit()) return { label: 'SEAT', run: () => toggleVehicle('ship') };
  return null;
}

function goTo(dest) {
  if (fade) return;
  if ((dest === 'starship' || dest === 'bay') && (controls.mode === 'drive' || controls.mode === 'fly')) {
    ui.flash(controls.mode === 'drive' ? 'Leave the rover first' : 'Land and leave the pilot seat first');
    return;
  }
  if (controls.mode === 'fly' && !shuttle.landed && dest !== 'fly') { ui.flash('Land the shuttle first'); return; }
  if (controls.mode === 'drive') { rover.speed = 0; rover.throttle = 0; }

  const aboard = controls.pos.y > ABOARD_AT;
  const targetAboard = dest === 'starship';
  const teleport = () => {
    if (controls.mode === 'drive' || controls.mode === 'fly') controls.setMode('walk');
    settings.mode = 'walk';
    ui.sync();
    apply('mode', 'walk');
    const zc = (HALL.z0 + HALL.z1) / 2;
    if (dest === 'starship') controls.teleport(starship.arrival.pos, starship.arrival.yaw, -0.55);
    else if (dest === 'hall') controls.teleport(new THREE.Vector3(-ROOM.W / 2 - 1.6, 0, zc), Math.PI / 2, 0);
    else if (dest === 'pod') controls.teleport(new THREE.Vector3(POD.cx + 3.2, 0, POD.cz), Math.PI / 2, 0.05);
    else if (dest === 'podPad') controls.teleport(new THREE.Vector3(pod.pad.x, 0, pod.pad.z), Math.atan2(pod.pad.x - POD.cx, pod.pad.z - POD.cz), 0);
    else if (dest === 'ship') boardShip();
    else if (dest === 'fly') { boardShip(); takeControls(); }
    else if (dest === 'rover') enterRover();
    else controls.reset();
    lastPad = activePad();
    ui.setHint(hintText());
  };

  if (aboard !== targetAboard) startFade(teleport);
  else teleport();
}

async function build() {
  ui = new UI(settings, {
    onChange: (k, v) => { userSet.add(k); apply(k, v); },
    onGo: goTo,
    onOutside: toggleOutsideView,
    onHintExpire: () => ui.setHint(hintText()),
    onJump: () => {
      if (controls.mode === 'drive') leaveVehicle();
      else controls.jump();
    },
    onClimb: (on) => { if (controls) controls.touchClimb = on; },
    onDescend: (on) => { if (controls) controls.touchDescend = on; },
    onHurry: (on) => { if (controls) controls.hurry = on; },
    onResetPos: () => goTo('bay'),
    onResetAll: () => {
      if (fade) return;
      Object.assign(settings, DEFAULTS);
      clearSettings();
      userSet.clear();
      ui.sync();
      if (controls.mode === 'drive' || controls.mode === 'fly') controls.setMode('walk');
      for (const k of Object.keys(DEFAULTS)) apply(k, settings[k]);
      if (controls.pos.y > ABOARD_AT) goTo('bay');
      else controls.reset();
    },
  });

  progress(0.05, 'Warming up the renderer…');
  await nextFrame();
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd3c2ec, 180, 820);
  camera = new THREE.PerspectiveCamera(settings.fov, 1, parseFloat(params.get('near')) || 0.1, 2600);
  camera.layers.enable(1);

  progress(0.14, 'Mixing violet pigments…');
  await nextFrame();
  toon = new Toon({ stock: params.get('stocktoon') === '1' });
  mats = createMaterials(toon);

  progress(0.26, 'Assembling the observation bay…');
  await nextFrame();
  stationLights = new THREE.Group();
  scene.add(stationLights);
  const rb = new Builder();
  room = buildRoom(scene, { builder: rb, mats, rng: rng(1337), lights: stationLights });
  roomGroup = rb.finish(scene);

  progress(0.38, 'Running the hallway and pod…');
  await nextFrame();
  const hb = new Builder();
  buildHallway(scene, { builder: hb, mats, rng: rng(99), lights: stationLights });
  pod = buildPod(scene, { builder: hb, mats, rng: rng(777), lights: stationLights });
  hallGroup = hb.finish(scene);

  progress(0.5, 'Fuelling the shuttle and the rover…');
  await nextFrame();
  ship = buildShip(scene, { builder: new Builder(), mats, rng: rng(2024) }, new THREE.Vector3(PAD.x, PAD.top + 1.3, PAD.z));
  roverParts = buildRover(scene, mats, new THREE.Vector3(8, -2.25, -22));
  const exhaustGeo = new THREE.ConeGeometry(0.7, 4, 10);
  exhaustGeo.rotateZ(Math.PI / 2);
  for (const z of [-1.7, 1.7]) {
    const e = new THREE.Mesh(exhaustGeo, new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.75, fog: false }));
    e.position.set(-12.6, 1.8, z);
    e.layers.set(1);
    ship.group.add(e);
    exhaust.push(e);
  }

  progress(0.64, 'Raising the mesas and laying the road…');
  await nextFrame();
  const props = new Builder();
  outside = buildOutside(scene, { mats, rng: rng(4242), props });
  propsGroup = props.finish(scene);
  outside.skyRig.add(buildStars(rng(55)));

  progress(0.76, 'Scattering the asteroid belt…');
  await nextFrame();
  space = buildSpace(scene, { mats, rng: rng(9001), floor: SPACE_AT + 180, ceiling: SPACE_AT + 700 });

  progress(0.84, "Plotting the Shearwater's orbit…");
  await nextFrame();
  starship = buildStarship(scene, { mats, rng: rng(4040) }, ORBIT);
  orbitBackdrop = buildOrbitBackdrop(rng(73));
  outside.skyRig.add(orbitBackdrop);

  progress(0.9, 'Inking the outlines…');
  await nextFrame();
  post = new ToonPost(renderer, scene, camera, { samples: params.get('nomsaa') === '1' ? 0 : 4, stencil: params.get('depth') === '24' });

  progress(0.95, 'Tuning the acoustics…');
  await nextFrame();
  sound = new Sound();
  sound.registerZones(ZONES);
  sound.prepare();

  const hw = ROOM.W / 2, hd = ROOM.D / 2;
  controls = new Controls(camera, canvas, {
    // order matters: specific regions first, the open terrain last
    allowed: [
      ...starship.allowed,
      ...ship.allowed,
      ...room.outdoor.allowed.map((r) => ({ ...r, indoor: true })),
      { x: PAD.x, z: PAD.z, r: PAD.r - 0.3, y: PAD.top, zone: 'outdoors', surface: 'pad' },
      { x0: -hw + 0.45, x1: hw - 0.45, z0: -hd + 0.45, z1: hd - 0.45, y: 0, indoor: true, zone: 'bay', surface: 'deck' },
      { x0: HALL.x0 - 0.8, x1: -hw + 0.9, z0: HALL.z0 + 0.4, z1: HALL.z1 - 0.4, y: 0, indoor: true, zone: 'hallway', surface: 'deck' },
      { ...pod.allowed, y: 0, indoor: true, zone: 'pod', surface: 'deck' },
      { x0: -73, x1: 41, z0: -45, z1: 29, y: -2.75, zone: 'outdoors', surface: 'dust' },
      { all: true, y: (x, z) => groundHeight(x, z), zone: 'outdoors', surface: 'dust' },
    ],
    obstacles: [...room.obstacles, ...pod.obstacles, ...ship.obstacles, ...starship.obstacles, roverParts.obstacle, ...room.outdoor.obstacles, ...stationExterior(hw, hd), ...outside.blockers],
    start: { pos: new THREE.Vector3(0, 0, 5.5), yaw: 0, pitch: 0 },
    gaze: { pos: new THREE.Vector3(0, 0, -5.4), yaw: 0, pitch: 0.02 },
    cinematic: CINEMATIC,
    spaceAt: SPACE_AT,
    outsideCenter: starship.center,
  });
  controls.onStateChange = () => {
    ui.setHint(hintText());
    ui.setMode(controls.mode);
  };
  controls.onJoystick = (kind, x, y, dx, dy) => ui.joystickEvent(kind, x, y, dx, dy);
  controls.onStep = (surface, kind, opts) => sound.playFootstep(surface, kind, opts);

  const world = {
    floorAt: (x, z) => controls.floorAt(x, z, { vehicle: true }),
    free: (x, z, m, skip) => controls.free(x, z, m, skip),
  };
  rover = new Rover(roverParts.group, roverParts.wheels, world);
  shuttle = new Shuttle(ship.group, world, { asteroids: space.asteroids, spaceAt: SPACE_AT });
  const unlockSound = () => {
    sound.unlock();
    if (sound.unlocked || sound.disabled) {
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    }
  };
  window.addEventListener('pointerdown', unlockSound);
  window.addEventListener('keydown', unlockSound);

  window.addEventListener('keydown', (e) => {
    if (faulted || contextLost) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || fade) return;
    if (e.code === 'KeyE') toggleVehicle('rover');
    if (e.code === 'KeyF') toggleVehicle('ship');
    if (e.code === 'KeyV' && controls.mode === 'fly') { shuttle.cockpit = !shuttle.cockpit; shuttle.cam.reset(); }
    if (e.code === 'KeyO' && !e.repeat) toggleOutsideView();
    if (e.code === 'Escape' && !e.repeat && controls.mode === 'outside') toggleOutsideView();
    if (e.code === 'KeyT') {
      if (controls.mode === 'drive' || controls.mode === 'fly') {
        ui.flash(controls.mode === 'drive' ? 'Leave the rover first' : 'Land and leave the pilot seat first');
        return;
      }
      const pad = activePad();
      if (pad === 'pod') goTo('starship');
      else if (pad === 'starship') goTo('podPad');
    }
  });

  for (const k of Object.keys(DEFAULTS)) apply(k, settings[k]);
  ui.setMode(controls.mode);
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  // precompile the aboard light configuration so the first transit has no shader hitch
  camera.position.copy(starship.arrival.pos);
  camera.rotation.set(-0.55, starship.arrival.yaw, 0, 'YXZ');
  camera.updateMatrixWorld(true);
  outside.skyRig.position.copy(camera.position);
  outside.setSpace(1);
  setRealm(camera.position.y);
  renderer.compile(scene, camera);
  outside.setSpace(0);
  controls.update(0);
  outside.skyRig.position.copy(camera.position);
  setRealm(camera.position.y);

  if (params.get('debug') === '1') window.__lilac = { controls, renderer, scene, settings, mats, toon, post, outside, THREE, rover, shuttle, ship, starship, pod, sound, goTo, actionFor };
  progress(1, 'Ready');
  await nextFrame();
  stage = 'running';
  last = performance.now();
  loop(last);
  if (!faulted && !contextLost) {
    ui.finishLoading();
    canvas.focus();
  }
}

let lastLanded = true;
let last = performance.now(), fpsAcc = 0, fpsFrames = 0, qualityAcc = 0, qualityFrames = 0, qualityChecks = 0, hudAcc = 0;
const motePos = [];
const darkSky = new THREE.Color(0x0b0914);
const fogColor = new THREE.Color();

function loop(now) {
  rafId = 0;
  if (faulted || contextLost) return;
  try {
    const rawDt = Math.max(0, (now - last) / 1000);
    const dt = Math.min(0.05, rawDt);
    const fadeDt = Math.min(0.1, rawDt);
    last = now;
    const t = now / 1000;

    if (fade) {
      if (fade.phase === 'hold') {
        fade.phase = 'in';
        fade.t = 0;
      }
      if (fade.phase === 'out') {
        fade.t += fadeDt;
        const p = Math.min(1, fade.t / FADE_DUR);
        post.uniforms.uFade.value = p;
        if (p >= 1) {
          fade.teleport();
          fade.phase = 'hold';
        }
      } else if (fade.phase === 'in') {
        fade.t += fadeDt;
        const p = Math.min(1, fade.t / FADE_DUR);
        post.uniforms.uFade.value = 1 - p;
        if (p >= 1) {
          post.uniforms.uFade.value = 0;
          fade = null;
          controls.frozen = false;
        }
      }
    }

    controls.update(dt);
    const aboard = camera.position.y > ABOARD_AT;
    setRealm(camera.position.y);

    // lamps, strobes, and drive nozzles animate in both realms
    const pulse = 0.65 + 0.35 * Math.sin(t * 2.5);
    mats.redLamp.color.setRGB(1, 0.25 + 0.2 * pulse, 0.25 + 0.2 * pulse);
    mats.greenLamp.color.setRGB(0.3 + 0.2 * pulse, 1, 0.45);
    const strobePhase = (t % 1.6) / 1.6;
    const strobeOn = strobePhase < 0.08 || (strobePhase > 0.14 && strobePhase < 0.2);
    mats.strobeLamp.color.setRGB(strobeOn ? 1 : 0.14, strobeOn ? 1 : 0.15, strobeOn ? 1 : 0.2);
    const engPulse = 0.8 + 0.2 * Math.sin(t * 1.4);
    mats.engineGlow.color.setRGB(engPulse, 0.66 * engPulse, 0.39 * engPulse);

    // doors slide up as you approach (station and Shearwater alike)
    const activeDoors = aboard ? starship.doors : room.doors;
    for (const dr of activeDoors) {
      const sameStorey = Math.abs(controls.pos.y - dr.center.y) < 2.2;
      const d = sameStorey ? Math.hypot(controls.pos.x - dr.center.x, controls.pos.z - dr.center.z) : Infinity;
      const wantOpen = d < 3.2;
      if (dr.open !== undefined && dr.open !== wantOpen) sound.play('door', { at: dr.worldPos || dr.mesh.position, gain: 0.7 });
      dr.open = wantOpen;
      dr.mesh.position.y = damp(dr.mesh.position.y, dr.baseY + (wantOpen ? dr.slide : 0), 6, dt);
    }

    if (aboard) {
      starship.update(dt, controls.pos, controls.zone);
    } else {
      // hologram, dust, exhaust, asteroids
      pod.holo.rotation.y = t * 0.25;
      pod.holo.position.y = 1.05 + Math.sin(t * 1.3) * 0.03;
      const mp = outside.motes.geometry.attributes.position;
      if (!motePos.length) for (let i = 0; i < mp.count; i++) motePos.push(mp.getX(i), mp.getY(i), mp.getZ(i));
      for (let i = 0; i < mp.count; i++) {
        const ox = motePos[i * 3], oy = motePos[i * 3 + 1], oz = motePos[i * 3 + 2];
        mp.setXYZ(i, ox + Math.sin(t * 0.3 + i) * 0.25, oy + Math.sin(t * 0.5 + i * 1.7) * 0.18, oz + Math.cos(t * 0.27 + i * 0.6) * 0.25);
      }
      mp.needsUpdate = true;
      for (const e of exhaust) { const s = shuttle.thrust * (0.8 + 0.25 * Math.sin(t * 40 + e.position.z)); e.scale.set(Math.max(0.01, s), Math.max(0.01, s * 0.8), Math.max(0.01, s * 0.8)); e.visible = s > 0.05; }
      for (const a of space.asteroids) { a.rotation.x += a.userData.spin.x * dt; a.rotation.y += a.userData.spin.y * dt; a.rotation.z += a.userData.spin.z * dt; }
    }

    // the sky follows the camera; above the atmosphere it turns to stars
    outside.skyRig.position.copy(camera.position);
    const spaceMix = clamp((camera.position.y - SPACE_AT) / 250, 0, 1);
    const sm = spaceMix * spaceMix * (3 - 2 * spaceMix);
    outside.setSpace(sm);
    outside.skyRig.children.forEach((c) => { if (c.isPoints) c.material.opacity = sm; });
    fogColor.copy(outside.horizon).lerp(darkSky, sm);
    scene.fog.color.copy(fogColor);
    post.clearScene.copy(fogColor);
    scene.fog.near = lerp(180, 1200, sm);
    scene.fog.far = lerp(820, 4000, sm);

    camera.updateMatrixWorld();
    sound.update({ zone: controls.zone, camera, rover, shuttle, spaceMix: sm });

    renderer.info.reset();
    post.render(t);

    hudAcc += dt;
    ui.setAction(actionFor());
    ui.setOutsideState(aboard && !fade && (controls.mode === 'walk' || controls.mode === 'outside'), controls.mode === 'outside');
    const pad = activePad();
    if (controls.mode === 'walk' && pad !== lastPad) { lastPad = pad; ui.setHint(hintText()); }
    if (controls.mode === 'fly' && shuttle.landed !== lastLanded) { lastLanded = shuttle.landed; ui.setHint(hintText()); }
    if (controls.mode === 'fly' && hudAcc > 0.2) {
      hudAcc = 0;
      ui.setHud(`ALT ${Math.max(0, shuttle.altitude).toFixed(0)} m · SPD ${shuttle.speed.toFixed(0)} m/s${shuttle.landed ? ' · LANDED' : sm > 0.5 ? ' · ORBIT' : ''}`);
    } else if (controls.mode !== 'fly') ui.setHud('');

    fpsAcc += dt; fpsFrames++;
    if (fpsAcc >= 0.5) {
      if (settings.fps) ui.setFps(fpsFrames / fpsAcc, renderer.info.render.calls);
      qualityAcc += fpsAcc; qualityFrames += fpsFrames;
      fpsAcc = 0; fpsFrames = 0;
    }
    if (autoQuality && qualityAcc >= 3 && qualityChecks < 3) {
      const fps = qualityFrames / qualityAcc;
      qualityAcc = 0; qualityFrames = 0; qualityChecks++;
      if (fps < 40 && !userSet.has('resolution') && settings.resolution > 0.55) {
        settings.resolution = Math.round((settings.resolution - 0.15) * 100) / 100;
        ui.sync();
        apply('resolution', settings.resolution);
        ui.flash(`Render scale lowered to ${settings.resolution.toFixed(2)} to keep things smooth`);
      }
    }
  } catch (err) {
    faulted = true;
    stopLoop();
    console.error(err);
    showFault(
      'The scene stopped after an error',
      err,
      'Rendering stopped unexpectedly. Reload the page to restart.',
    );
    return;
  }
  scheduleLoop();
}

canvas?.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  contextLost = true;
  stopLoop();
  if (faulted) return;
  showFault(
    'The graphics device was lost',
    new Error(e.statusMessage || 'WebGL context lost'),
    'Your browser or GPU reset the graphics context. Waiting to restore, or reload the page.',
  );
});

canvas?.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  if (faulted) return;
  ui?.clearFault();
  if (stage === 'running') {
    resize();
    last = performance.now();
    scheduleLoop();
  }
});

function handleStartupFault(err) {
  console.error(err);
  if (stage === 'running' || faulted) return;
  faulted = true;
  stopLoop();
  showFault(
    'SoliStation could not start',
    err,
    'SoliStation hit a problem while loading. Reload to try again.',
  );
}

window.addEventListener('error', (e) => {
  handleStartupFault(e.error || new Error(e.message || 'Unknown error'));
});
window.addEventListener('unhandledrejection', (e) => {
  handleStartupFault(e.reason instanceof Error ? e.reason : new Error(e.reason?.message || String(e.reason)));
});

build().catch((err) => {
  handleStartupFault(err);
});
