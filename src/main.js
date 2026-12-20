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
import { buildStarship, ORBIT, DECK, ZONES } from './starship.js';
import { Rover, Shuttle } from './vehicles.js';
import { ToonPost } from './post.js';
import { Controls } from './controls.js';
import { UI, DEFAULTS, loadSettings, saveSettings, clearSettings, showFaultOverlay } from './ui.js';
import { Sound } from './audio.js';
import { Codex, ZONE_TITLES, CREW_LOGS, CRYSTAL_HZ, CRYSTAL_TYPES } from './codex.js';
import { ScreenManager, createWorldScreens } from './screens.js';
import { Interactables } from './interact.js';
import { LivingWorld } from './life.js';
import { MissionManager } from './missions.js';
import { GravOrbSystem, RoverCircuit, HarmonicFinale, HarmonicSynth, EchoShardSystem, SignalBell } from './toys.js';
import { SkyRun } from './skyRun.js';
import { parseSkyRoute } from './flight.js';
import { Menu } from './menu.js';
import { GamepadInput } from './gamepad.js';
import { EvaSystem, HULL_NODE_IDS, TETHER_MAX } from './eva.js';

const canvas = document.getElementById('scene');
const settings = loadSettings();
// Values written to storage. The live sun (day cycle) and the auto-quality
// render scale are session-only and must never overwrite the player's choice.
const persisted = { sun: settings.sun, resolution: settings.resolution };
const isTouch = matchMedia('(pointer: coarse)').matches;
const params = new URLSearchParams(location.search);
const srMode = params.get('speedrun');
// An automated speedrun never touches the player's saved expedition, position or settings.
let speedrunActive = srMode === '1' || srMode === 'fast';
// Diagnostic ?debug=1 visits start in the bay and must not overwrite a player's saved position.
const debugNoSave = params.get('debug') === '1' && params.get('title') !== '1';
const autoQuality = params.get('autoquality') !== '0';
const renderScaleParam = clamp(parseFloat(params.get('renderscale')) || 1, 0.1, 1);
// rAF is suspended in hidden tabs, so boot would stall forever there; yield via
// a timer instead, and cap the visible-tab wait so a missed frame can't hang boot.
const nextFrame = () => new Promise((r) => {
  if (document.hidden) { setTimeout(r, 0); return; }
  let done = false;
  const finish = () => { if (!done) { done = true; r(); } };
  requestAnimationFrame(finish);
  setTimeout(finish, 50);
});
const SPACE_AT = 300;
const ABOARD_AT = 2000;
const SAVE_MAX_RADIUS = 1500; // saved surface positions farther from the origin are rejected
const FADE_DUR = 0.45;

let renderer, scene, camera, toon, mats, room, pod, ship, roverParts, outside, space, starship, orbitBackdrop, post, controls, ui, sound;
let codex, screenMgr, screens, interactables, life, missions, orbs, circuit, finale, synth, echoShards, bell;
let menu, gamepad, eva, skyRun;
let nextTask = null;
let firstEntry = false; // true until the expedition is first entered
let wasLocked = false;
let saveAcc = 0;
let saveClearedExternally = false; // another tab erased the expedition: see codex.onReload and build()'s storage listener
const SAVE_KEY = 'solistation-save-v1';
let roomGroup, hallGroup, propsGroup, stationLights;
let rover, shuttle, exhaust = [];
let fade = null, lastPad = null, lastDockReady = false;
let photoCount = 0;
let lastZoneId = null;
let stage = 'init';
let rafId = 0;
let faulted = false;
let contextLost = false;
let startupFinalized = false;
let speedrunCtx = null; // set in build(); finalizeStartup() may run later from webglcontextrestored
let dayPhase = 0;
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
  o.push({ x0: -33.6, x1: -26.4, z0: -2.8, z1: -1.2, y0: -4, y1: -1.4 });
  o.push({ x0: AIRLOCK.x0 - 0.6, x1: AIRLOCK.x1 + 0.6, z0: AIRLOCK.rampEnd - 1, z1: -hd + 0.4, vehicleOnly: true });
  o.push({ x0: -hw - 1.2, x1: -hw + 0.2, z0: HALL.z0 - 0.4, z1: HALL.z1 + 0.4, vehicleOnly: true });
  return o.map((item) => ({ y0: -20, y1: 60, ...item }));
}

function activePad() {
  if (!controls || controls.mode !== 'walk' || fade) return null;
  if (controls.pos.y > ABOARD_AT && starship) {
    if (Math.abs(controls.pos.y - ORBIT.y) < 1.2 && Math.hypot(controls.pos.x - starship.pad.x, controls.pos.z - starship.pad.z) <= starship.pad.r) return 'starship';
  } else if (Math.abs(controls.pos.y) < 1.0 && pod) {
    if (Math.hypot(controls.pos.x - pod.pad.x, controls.pos.z - pod.pad.z) <= pod.pad.r) return 'pod';
  }
  return null;
}

function setRealm(camY) {
  const aboard = camY > ABOARD_AT;
  const surfaceVis = camY < 540;
  roomGroup.visible = surfaceVis;
  hallGroup.visible = surfaceVis;
  propsGroup.visible = surfaceVis;
  stationLights.visible = surfaceVis;
  for (const dr of room.doors) dr.mesh.visible = surfaceVis;
  pod.holo.visible = surfaceVis;
  outside.group.visible = surfaceVis;
  roverParts.group.visible = surfaceVis;
  space.group.visible = !aboard;

  const shuttleHigh = ship.group.position.y > ABOARD_AT;
  ship.group.visible = controls?.mode === 'fly' || (aboard ? shuttleHigh : !shuttleHigh);

  orbitBackdrop.visible = camY > 180;
  starship.group.visible = camY > SPACE_AT;
  starship.interior.visible = aboard && controls?.mode !== 'outside' && controls?.mode !== 'fly' && controls?.mode !== 'eva';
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

function applyStationMood(mood) {
  if (!room?.bayLights) return;
  const presets = {
    standard: { color: 0xe3f1ff, power: 20, strip: 0xd8f6ff },
    amber: { color: 0xffcf8a, power: 18, strip: 0xffe4a8 },
    night: { color: 0xa488ff, power: 12, strip: 0x9988ff },
  };
  const p = presets[mood] || presets.standard;
  for (const l of room.bayLights) {
    l.color.setHex(p.color);
    l.intensity = p.power;
  }
  mats.light.color.setHex(p.strip);
  screenMgr?.markAllDirty();
}

function hintText() {
  if (!controls) return '';
  const m = controls.mode;
  if (gamepad?.active) {
    if (m === 'sit') return 'Command Chair · right stick to look · A or left stick to stand up';
    if (m === 'drive') return 'Left stick drive · RT boost · LB radar · RB headlights · X to get out';
    if (m === 'fly') {
      if (shuttle.autopilot) return shuttle.autopilot.kind === 'dock' ? 'Docking autopilot engaged · approaching Shearwater Flight Deck…' : 'Undocking autopilot engaged · clearing Flight Deck…';
      if (shuttle.landed) return shuttle.docked ? 'Docked aboard Shearwater · A to undock · Y to disembark' : 'A to lift off · Y to leave the pilot seat';
      if (shuttle.inDockCorridor()) return 'Shearwater Flight Deck corridor · press Y to engage docking autopilot';
      return 'Left stick thrust and turn · right stick pitch · A or RT climb · LT descend · LB scan · RB spotlight';
    }
    if (m === 'eva') return 'Left stick thrust · right stick look · A or RT up · LT down · RB helmet lamp · X calibrate node · LB ping · Y return to the airlock';
    if (m === 'outside') return 'Outside view · right stick to orbit · B to go back inside';
    if (m === 'walk') {
      const padZone = activePad();
      if (padZone === 'pod') return 'RB to transit to the Shearwater · View for the Field Survey Codex';
      if (padZone === 'starship') return 'RB to return to Kestrel Outpost · D-pad left for outside view';
      return 'Left stick move · right stick look · X interact · LB radar · Y cockpit · View codex · Menu pause';
    }
  }
  if (m === 'sit') return 'Command Chair · drag or move mouse to look · WASD or E to stand up';
  if (m === 'drive') return isTouch ? 'Left thumb to drive · right thumb to look · PING radar · EXIT to get out' : 'W/S drive · A/D steer · Shift boost · Q radar pulse · L headlights · E to get out';
  if (m === 'fly') {
    if (shuttle.autopilot) return shuttle.autopilot.kind === 'dock' ? 'Docking autopilot engaged · approaching Shearwater Flight Deck…' : 'Undocking autopilot engaged · clearing Flight Deck…';
    if (shuttle.landed) return isTouch ? 'UP to lift off · LEAVE to exit pilot seat' : (shuttle.docked ? 'Docked aboard Shearwater · Space to undock · F to disembark onto Flight Deck' : 'Space to lift off · F to leave the pilot seat');
    if (shuttle.inDockCorridor()) return 'Shearwater Flight Deck corridor · press F to engage docking autopilot';
    return isTouch
      ? 'Left thumb thrust · right thumb pitch · UP climb · DOWN descend · PING scan'
      : 'W/S thrust · A/D turn · mouse/↑↓ pitch · Space/Shift climb · X brake · V view';
  }
  if (m === 'eva') return isTouch ? 'Left thumb thrust · right thumb look · UP / DOWN · PING for sensor nodes' : 'WASD thrust · mouse look · Space/Shift up/down · L helmet lamp · E calibrate node · Q ping nodes · F return to the airlock';
  if (m === 'outside') return 'Outside view · drag to orbit · scroll to zoom · O to go back inside';
  if (m === 'cinematic') return 'Drifting through the bay · change the view mode to take control';
  if (m === 'gaze') return 'Drag to look out over the frontier · scroll to zoom';
  const pad = activePad();
  if (pad === 'pod') return 'T to transit to the Shearwater · K for Field Survey Codex';
  if (pad === 'starship') return 'T to return to Kestrel Outpost · O for outside view · explore Deck 01 & Deck 02';
  if (isTouch) return 'Left thumb walk · right thumb look · PING radar · ACTION to interact';
  if (controls.locked) return 'WASD move · E interact / board · Q radar · H synth · J missions · ? help · K codex · Esc release';
  if (controls.lockUnavailable) return 'Hold & drag to look · WASD move · E interact · Q radar · ? help · K codex';
  return 'Click to explore · WASD + mouse · E interact · Q radar · ? help · K codex';
}

function apply(key, value) {
  if (fade && key === 'mode') return;
  switch (key) {
    case 'mode':
      if (controls.mode === 'eva') endEva({ instant: true });
      if (controls.mode === 'drive' || controls.mode === 'fly') leaveVehicle();
      if (controls.mode === 'sit') controls.standUp();
      controls.setMode(value);
      break;
    case 'stationMood': applyStationMood(value); break;
    case 'dayCycle': break;
    case 'pace': controls.pace = value; break;
    case 'exposure': post.uniforms.uExposure.value = value; break;
    case 'sun': {
      persisted.sun = value;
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
    case 'glow': post.uniforms.uBloom.value = value; break;
    case 'vignette': post.uniforms.uVignette.value = value; break;
    case 'volume': sound.setVolume(value); break;
    case 'music': sound.setMusic(value); break;
    case 'muted': sound.setMuted(value); break;
    case 'fov': controls.fov = value; break;
    case 'resolution': persisted.resolution = value; resize(); break;
    case 'fps': ui.showFps(value); break;
    case 'sensitivity': controls.sensitivity = value; break;
    case 'invertY': controls.invertY = value; break;
    case 'headBob': controls.headBob = value; break;
  }
  ui.setHint(hintText());
  if (!speedrunActive) saveSettings({ ...settings, ...persisted });
}

function resize() {
  if (!renderer || !post || contextLost) return;
  const w = window.innerWidth, h = window.innerHeight;
  // A collapsed viewport (0 wide or tall) would make camera.aspect NaN or
  // Infinity; keep the last valid size until the window is restored.
  if (w < 1 || h < 1) return;
  const dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const scale = dpr * settings.resolution * renderScaleParam;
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
  if (!ship?.group?.visible) return false;
  const v = ship.group.worldToLocal(_cockpitPos.copy(controls.pos));
  return v.x > ship.cockpitLocal.x0 && v.x < ship.cockpitLocal.x1 && Math.abs(v.z) < 2.5 && Math.abs(v.y - 0.4) < 1.5;
}
function inShip() {
  if (!ship?.group?.visible) return false;
  const v = ship.group.worldToLocal(_cockpitPos.copy(controls.pos));
  return v.x > -8.2 && v.x < 8.7 && Math.abs(v.z) < 2.65 && Math.abs(v.y - 0.4) < 1.8;
}
function nearRover(maxDist = 5.5) {
  return Boolean(rover && controls && controls.pos.y < ABOARD_AT && controls.pos.distanceTo(rover.group.position) < maxDist);
}
function nearShipOutside(maxDist = 14) {
  if (!ship?.group?.visible || !controls || inShip()) return false;
  return Math.abs(controls.pos.y - ship.group.position.y) < 8
    && controls.pos.distanceTo(ship.group.position) < maxDist;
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
    spot.y = controls.floorAt(spot.x, spot.z, { vehicle: true, near: rover.group.position.y }) ?? rover.group.position.y;
    rover.speed = 0;
    rover.throttle = 0;
    controls.setMode('walk');
    controls.teleport(spot, yawFacing(rover.forward), 0);
  } else if (controls.mode === 'fly') {
    if (shuttle.autopilot) return;
    if (!shuttle.landed) { ui.flash('Land first: slow down and settle onto the pad or dock at the Shearwater'); return; }
    controls.setMode('walk');
    boardShip();
  }
  ui.setHint(hintText());
}

// The helmet lamp toggle is shared by the L key, the gamepad RB binding and the
// touch LAMP button, so the HUD flash and sound stay identical on every path.
function toggleHelmetLamp() {
  if (controls.mode !== 'eva') return false;
  const on = eva.toggleLamp();
  sound.play('chime', { gain: 0.5, pitch: on ? 1.2 : 0.8 });
  ui.flash(on ? 'Helmet lamp ON' : 'Helmet lamp OFF');
  return on;
}

function toggleVehicle(kind) {
  if (controls.mode === 'sit') { controls.standUp(); return; }
  if (controls.mode === 'drive') { leaveVehicle(); return; }
  if (controls.mode === 'fly') {
    if (kind === 'ship' && shuttle.inDockCorridor()) {
      shuttle.startDock();
      return;
    }
    leaveVehicle();
    return;
  }
  if (controls.mode !== 'walk') return;
  if (kind === 'rover') {
    if (nearRover(5.5)) enterRover();
    else if (inShip()) takeControls();
    else if (nearShipOutside(12)) {
      sound.play('door', { gain: 0.7 });
      boardShip();
      ui.flash('Aboard Ibis-7 · walk into the cockpit ahead and press E or F to pilot');
    } else {
      ui.flash('Walk up to the rover (east of the pad) or press ? for Mission Help');
    }
  } else if (kind === 'ship') {
    if (inShip()) takeControls();
    else if (nearShipOutside(15)) {
      sound.play('door', { gain: 0.7 });
      boardShip();
      ui.flash('Aboard Ibis-7 · press F or E to take pilot controls');
    } else {
      ui.flash('Walk up to the Ibis-7 Shuttle on the landing pad (or press ? for Help)');
    }
  }
}

function capturePhoto({ download = true } = {}) {
  if (!renderer || !post || faulted || contextLost) return null;
  try {
    post.render(simTime);
  } catch (err) {
    console.warn('Photo capture render failed', err);
    return null;
  }
  let url;
  try {
    url = canvas.toDataURL('image/png');
  } catch (err) {
    console.warn('Photo capture failed', err);
    return null;
  }
  if (typeof url !== 'string' || !url.startsWith('data:image/png')) return null;
  photoCount += 1;
  ui?.setPhotoCount?.(photoCount);
  sound?.play('shutter', { gain: 0.9 });
  let saved = false;
  if (download) {
    try {
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      a.href = url;
      a.download = `solistation-${stamp}.png`;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      saved = true;
    } catch {
      saved = false;
    }
  }
  ui?.showToast('PHOTO SAVED', saved ? 'Saved to your downloads folder' : 'Captured — download unavailable in this context', 'cyan');
  return url;
}

// Starcatch: while a shooting star is live, the reticle on its head offers the
// catch — the same key path whether or not the player is on the ground, aboard
// or in orbit. Checked before walk/fly fallback prompts since it is the one
// prompt that is about the world rather than the fixture in front of the player.
function starcatchTarget() {
  if (!life?.cosmicSky?.meteorActive?.()) return null;
  const head = life.cosmicSky.meteorHead(_starHead);
  const fwd = camera.getWorldDirection(_camFwd);
  const dir = _starDir.copy(head).sub(camera.position).normalize();
  if (fwd.angleTo(dir) > STARCATCH_CONE) return null;
  return { key: 'G', label: 'STARCATCH' };
}

function catchMeteor() {
  if (!controls || fade || ui?.hasOpenModal()) return false;
  if (!starcatchTarget()) {
    if (life?.cosmicSky?.meteorActive?.()) ui.flash('Starcatch needs the reticle on the comet head');
    return false;
  }
  const etch = life.cosmicSky.etchFromMeteor();
  if (!etch) return false;
  const res = codex.recordStarCatch();
  sound?.play('starCatch', { gain: 0.85 });
  const total = res.count;
  ui.showToast(
    'STAR CAUGHT',
    total <= 3
      ? `${total}/3 caught — ${total < 3 ? 'watch the sky and keep your eye on the next comet' : 'the sky is yours!'}`
      : `${total} comets caught this expedition`,
    'cyan',
  );
  return true;
}

const padKeys = (label) => (gamepad?.active ? label.replace('(OR E)', '(OR X)').replace('(OR F)', '(OR Y)').replace('SPACE TO UNDOCK', 'A TO UNDOCK').replace('F TO EXIT', 'Y TO EXIT') : label);

function fallbackPrompt() {
  if (!controls || fade || ui?.hasOpenModal()) return null;
  const starcatch = starcatchTarget();
  if (starcatch) return starcatch;
  if (controls.mode === 'walk') {
    if (inCockpit()) return { key: 'F', label: padKeys('PILOT IBIS-7 SHUTTLE (OR E)') };
    if (inShip()) return { key: 'F', label: 'TAKE IBIS-7 PILOT SEAT' };
    if (nearRover(5.0)) return { key: 'E', label: 'BOARD & DRIVE ROVER' };
    const pad = activePad();
    if (pad === 'pod') return { key: 'T', label: 'TRANSIT TO SHEARWATER' };
    if (pad === 'starship') return { key: 'T', label: 'RETURN TO KESTREL OUTPOST' };
    return null;
  }
  if (controls.mode === 'fly' && !shuttle.autopilot) {
    if (shuttle.inDockCorridor()) return { key: 'F', label: 'ENGAGE SHEARWATER DOCKING AUTOPILOT' };
    if (shuttle.landed && shuttle.docked) return { key: 'F', label: padKeys('DISEMBARK TO FLIGHT DECK · SPACE TO UNDOCK') };
    if (shuttle.landed) return { key: 'Space', label: padKeys('LIFT OFF · F TO EXIT PILOT SEAT') };
  }
  return null;
}

function triggerRadarPulse() {
  if (!controls || fade) return;
  const aboard = camera.position.y > ABOARD_AT;
  const isSpace = controls.mode === 'fly' && shuttle.space > 0.35;
  sound.play('radar', { gain: 0.9 });

  if (controls.mode === 'eva') {
    const next = eva.nearestOpenNode(controls.pos);
    interactables.triggerPulse(controls.pos, { space: true, pingTargets: next ? [{ x: next.node.world.x, y: next.node.world.y - 9, z: next.node.world.z }] : [] });
    ui.flash(next
      ? `Suit ping · ${next.node.name} sensor node ${Math.round(next.dist)} m · ${codex.hullNodes.size}/${HULL_NODE_IDS.length} aligned`
      : 'Suit ping · all hull sensor nodes aligned');
    return;
  }

  if (aboard && controls.mode !== 'fly') {
    interactables.triggerPulse(controls.pos, { space: false });
    ui.flash(`Deck scan: ${ZONE_TITLES[controls.zone]?.title || controls.zone}`);
    return;
  }

  if (isSpace) {
    interactables.triggerPulse(shuttle.group.position, { space: true });
    navPingedUntil = performance.now() + 2600;
    const from = shuttle.group.position;
    const lines = orbitalTargets().map((t) => `${t.name} ${Math.round(from.distanceTo(t.pos))} m, ${vertCue(t.pos.y - from.y)}`);
    ui.flash(`Orbital pulse · ${lines.join(' · ')} · follow the on-screen ◆ markers`);
    if (!codex.milestones.has('relay')) {
      ui.showToast('ORBITAL PULSE', `Relay KSO-R4 ${Math.round(from.distanceTo(space.relay.position))} m away — follow the pink ◆ marker, slow down within 100 m, then press E`, 'cyan');
    }
    return;
  }

  // On Serath: ping up to 6 nearest unscanned crystal clusters with temporary sky pillars!
  const origin = controls.mode === 'drive' ? rover.group.position : controls.pos;
  const unscanned = outside.crystals
    .filter((c) => !codex.crystals.has(c.index))
    .map((c) => ({ ...c, dist: Math.hypot(c.x - origin.x, c.z - origin.z) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 6);

  interactables.triggerPulse(origin, { space: false, pingTargets: unscanned });
  // Crystals within hearing answer the pulse with a resonant shimmer pitched to
  // their species frequency — the radar is a question; the crystals answer it.
  // Hearing range matches the crystal hum's 40 m, so a marked cluster is only
  // "heard" where it would also hum.
  for (let i = 0; i < unscanned.length; i++) {
    const c = unscanned[i];
    if (c.dist > 40) continue;
    sound.play('crystalPing', {
      at: { x: c.x, y: c.y + 2.2, z: c.z },
      freq: CRYSTAL_HZ[c.typeIndex % CRYSTAL_HZ.length],
      gain: clamp(0.62 - c.dist / 120, 0.2, 0.5),
      delay: i * 0.14,
    });
  }
  if (controls.mode === 'fly' && !shuttle.landed && !codex.milestones.has('relay')) {
    ui.flash(`Ground radar · climb above ${SPACE_AT + 100} m into the orbital belt, then press Q to locate Relay KSO-R4 (now at ${Math.round(shuttle.group.position.y)} m)`);
  } else if (unscanned.length) {
    ui.flash(`Radar pulse · ${unscanned.length} crystal signatures marked · nearest ${Math.round(unscanned[0].dist)} m`);
  } else {
    ui.flash('Radar pulse · all Serath crystal signatures catalogued!');
  }
}

function startFade(teleport) {
  if (fade) return;
  fade = { phase: 'out', t: 0, teleport };
  controls.frozen = true;
  controls.keys.clear();
}

const STARCATCH_ACTION = { label: 'STARCATCH', run: () => catchMeteor() };

export function actionFor() {
  if (!controls || fade) return null;
  if (controls.mode === 'sit') return { label: 'STAND', run: () => controls.standUp() };
  if (controls.mode === 'drive') {
    if (interactables?.active) return { label: interactables.active.action || 'SCAN', run: () => interactables.triggerActive() };
    if (starcatchTarget()) return STARCATCH_ACTION;
    return { label: 'EXIT', run: leaveVehicle };
  }
  if (controls.mode === 'fly') {
    if (shuttle.autopilot) return null;
    if (shuttle.inDockCorridor()) return { label: 'DOCK', run: () => shuttle.startDock() };
    if (interactables?.active) return { label: interactables.active.action || 'SCAN', run: () => interactables.triggerActive() };
    if (starcatchTarget()) return STARCATCH_ACTION;
    return shuttle.landed ? { label: 'LEAVE', run: leaveVehicle } : null;
  }
  if (controls.mode === 'outside') return { label: 'INSIDE', run: toggleOutsideView };
  if (controls.mode === 'eva') {
    if (interactables?.active) return { label: interactables.active.action || 'USE', run: () => interactables.triggerActive() };
    if (starcatchTarget()) return STARCATCH_ACTION;
    return { label: 'AIRLOCK', run: () => endEva() };
  }
  if (controls.mode !== 'walk') return null;
  if (interactables?.active) return { label: interactables.active.action || 'USE', run: () => interactables.triggerActive() };
  if (starcatchTarget()) return STARCATCH_ACTION;
  const pad = activePad();
  if (pad === 'pod') return { label: 'TRANSIT', run: () => goTo('starship') };
  if (pad === 'starship') return { label: 'TRANSIT', run: () => goTo('podPad') };
  if (nearRover(5.5)) return { label: 'ENTER', run: () => toggleVehicle('rover') };
  if (inCockpit() || inShip()) return { label: 'SEAT', run: () => toggleVehicle('ship') };
  return null;
}

function relock() {
  if (isTouch || gamepad?.active || (controls.mode !== 'walk' && controls.mode !== 'sit' && controls.mode !== 'eva' && controls.mode !== 'fly')) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch { /* the next click on the scene retries */ }
}

function setPaused(on) {
  if (!menu || menu.titleOpen || faulted || menu.pauseOpen === on) return;
  if (on && fade) return;
  if (on) {
    savePosition();
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }
  menu.showPause(on);
  if (!on) {
    canvas.focus();
    relock();
  }
}

// --- where you left off
function savePosition() {
  if (speedrunActive || debugNoSave || saveClearedExternally || !controls || fade || menu?.titleOpen || controls.mode !== 'walk' || !controls.grounded) return;
  if (controls.zone === 'cabin' || controls.zone === 'cockpit') return; // the shuttle is not where it was after a reload
  // A pagehide can beat another tab's storage events: read the codex now so a
  // new expedition started there (codex.onReload) stops this stale write.
  codex?.syncFromStorage();
  if (saveClearedExternally) return;
  try {
    const { x, y, z } = controls.pos;
    localStorage.setItem(SAVE_KEY, JSON.stringify({ x, y, z, yaw: controls.yaw, pitch: controls.pitch }));
  } catch { /* storage unavailable */ }
}

function loadPosition() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!d || ![d.x, d.y, d.z, d.yaw, d.pitch].every(Number.isFinite)) return null;
    const floor = controls.floorAt(d.x, d.z, { near: d.y });
    if (floor === null || Math.abs(floor - d.y) > 0.6) return null;
    if (floor <= ABOARD_AT && Math.hypot(d.x, d.z) > SAVE_MAX_RADIUS) return null;
    if (!controls.canStandAt(d.x, floor, d.z)) return null; // a moved vehicle or new landmark now sits here
    const zone = controls.regionAt(d.x, d.z, d.y)?.zone;
    if (!zone || zone === 'cabin' || zone === 'cockpit') return null;
    return { pos: new THREE.Vector3(d.x, floor, d.z), yaw: d.yaw, pitch: clamp(d.pitch, -1.45, 1.45) };
  } catch { return null; }
}

function titleSummary() {
  const sum = codex.summary();
  // the bay is logged the moment the expedition is entered, so it alone is not progress
  let hasPosition = false;
  try { hasPosition = Boolean(localStorage.getItem(SAVE_KEY)); } catch { /* ignore */ }
  if (sum.score <= 1 && !hasPosition) return null;
  const st = missions.evaluate();
  return {
    chapter: st.active.num,
    chapterTitle: st.active.title,
    rank: st.rank.title,
    score: sum.score,
    maxScore: sum.maxScore,
    complete: st.allDone,
  };
}

// The title and arcade render their own scene while the expedition stays frozen.
function openTitle({ initial = false } = {}) {
  if (fade || !menu) return;
  if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  if (!initial) savePosition();
  firstEntry = initial;
  ui.closeAllOverlays();
  sound.fadeWorld();
  controls.resetInput();
  skyRun ??= new SkyRun(renderer, sound, () => {
    settings.muted = !settings.muted;
    apply('muted', settings.muted);
    ui.sync();
  });
  menu.showTitle(titleSummary());
}

// KSO-R4 shows cyan once its black box is recovered and red SOS otherwise.
function setRelayRecovered(on) {
  const ru = space?.relay?.userData;
  if (!ru) return;
  if (on) ru.lampMat.color.setHex(0x8ef4ff);
  else ru.lampMat.color.copy(mats.redLamp.color);
  ru.beaconRing.material.color.setHex(on ? 0x8ef4ff : 0xff6a6a);
}

function resetExpedition() {
  ui.closeAllOverlays();
  codex.reset();
  missions.reset();
  finale?.reset();
  sound?.setFinale?.(false);
  starship?.setHarmonicDawn(false);
  if (!speedrunActive) try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
  circuit?.reset();
  echoShards?.reset();
  bell?.reset();
  setRelayRecovered(false);
  synth?.reset();
  orbs?.resetAll();
  life?.reset();
  eva?.setDone(codex.hullNodes);
  // The beacon, the spire, the lens and the Hollow Spire are persistent world
  // states: a fresh expedition disarms them all. The cavity is derived, but
  // it holds its one-shot ring and the pulse wake, so it resets too.
  outside?.beacon?.reset?.();
  outside?.spire?.reset?.();
  outside?.lens?.reset?.();
  outside?.cavity?.reset?.();
  outside?.hollow?.reset?.();
  // The Windvane is derived, not persistent — a fresh expedition only drops
  // its one-shot ring and the snap-to-wind snapshot.
  outside?.windvane?.reset?.();
  // The Driftstones are derived, not persistent — a fresh expedition only
  // drops their one-shot ring and the shimmer glow.
  outside?.drift?.reset?.();
  // The Dusk Gate is derived, not persistent — a fresh expedition only drops
  // its one-shot ring and the shimmer glow.
  outside?.gate?.reset?.();
  // The Wayside Shelter is derived, not persistent — a fresh expedition only
  // drops its one-shot ring and the lantern glow.
  outside?.shelter?.reset?.();
  // The Dry Well is derived, not persistent — a fresh expedition only drops
  // its one-shot ring and the dais rim veil.
  outside?.well?.reset?.();
  // The Pale Crag is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the quartz seam glow and the rim veil.
  outside?.crag?.reset?.();
  // The Amber Cairn is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the amber seam glow and the rim veil.
  outside?.cairn?.reset?.();
  // The Sundial is derived, not persistent — a fresh expedition only drops
  // its one-shot ring and the proximity glow. The gnomon re-derives itself
  // from the sun.
  outside?.dial?.reset?.();
  // The Gale Horn is derived, not persistent — a fresh expedition only drops
  // its one-shot ring and the lip glow. The gust settles on its own clock, so
  // a fresh expedition cancels any in-flight swell outright.
  life?.swellWind?.(0);
  outside?.horn?.reset?.();
  // The Windharp is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the rim veil and the reed glow. The reeds still hang.
  outside?.harp?.reset?.();
  // The Dust Bell is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the rim veil, the tap-stone glow and the exhale motes.
  // The basin still holds its shape.
  outside?.bell?.reset?.();
  // The Hearth is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the ember glow and the stoke burst. The fire bowl
  // still holds its shape.
  outside?.hearth?.reset?.();
  // The Sunstalk is derived, not persistent — a fresh expedition only
  // drops its one-shot ring, the rim veil and the pollen burst. The bloom
  // still holds its shape.
  outside?.sunstalk?.reset?.();
  // The Survey Kite is derived, not persistent — a fresh expedition only
  // drops its one-shot ring, the canopy lift, the halo and the tail burst.
  // The kite still holds its shape.
  outside?.kite?.reset?.();
  // The Starwell is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the prism shimmer, the halo and the look burst. The
  // well still holds its shape.
  outside?.starwell?.reset?.();
  // The Hourglass is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the halo, the sand shimmer and the read burst. The
  // instrument still holds its shape.
  outside?.hourglass?.reset?.();
  // The Sage Tree is derived, not persistent — a fresh expedition only drops
  // its one-shot ring, the halo, the canopy shimmer and the stir burst. The
  // tree still holds its shape.
  outside?.sagetree?.reset?.();
  // The Glowcap Ring is derived, not persistent — a fresh expedition only
  // drops its one-shot ring, the halo, the cap shimmer and the wake burst.
  // The ring still holds its shape.
  outside?.glowcap?.reset?.();
  // The Stillwater Lagoon is derived, not persistent — a fresh expedition only
  // drops its one-shot ripple, the rim veil and the glow. The pool still
  // holds its own breath.
  outside?.lagoon?.reset?.();
  // Vehicles must be put back where they parked at boot — a New expedition that
  // leaves the shuttle mid-air (or the rover on the far side of the apron with
  // its headlights on) is worse than a missing reset, not better.
  rover?.reset();
  shuttle?.reset();
  for (const e of exhaust) { e.visible = false; e.scale.setScalar(0.01); }
  ship?.setDeployed(shuttle?.gearOpen ?? 1);
  starship?.setDockOpen(false);
  photoCount = 0;
  ui?.setPhotoCount?.(0);
  ui?.clearToasts?.();
  lastPad = null;
  lastZoneId = null;
  refreshProgress();
}

// --- spacewalk
const EVA_BAY_SPOT = new THREE.Vector3(ORBIT.x + 8.6, ORBIT.y + DECK.lower, ORBIT.z + 2.7);
function beginEva() {
  if (fade || controls.mode !== 'walk') return;
  eva.setLamp(false);
  sound.play('dockDoor', { gain: 0.9 });
  ui.flash('Airlock cycling · suit sealed · tether clipped');
  startFade(() => {
    controls.setMode('eva');
    controls.teleport(eva.startPos, Math.PI, 0);
    codex.unlockMilestone('eva');
    ui.setHint(hintText());
  });
}
function endEva({ instant = false } = {}) {
  if (controls.mode !== 'eva') return;
  eva.setLamp(false);
  const back = () => {
    controls.setMode('walk');
    controls.teleport(EVA_BAY_SPOT, 0, 0);
    ui.setHint(hintText());
  };
  if (instant) { back(); return; }
  if (fade) return;
  sound.play('dockDoor', { gain: 0.9 });
  ui.flash('Airlock cycling · welcome back aboard');
  startFade(back);
}

function startExpedition(kind) {
  const initial = firstEntry;
  firstEntry = false;
  if (kind === 'new') resetExpedition();
  if (initial) {
    controls.setMode(settings.mode);
    if (settings.mode === 'walk') {
      const saved = kind === 'continue' ? loadPosition() : null;
      if (saved) controls.teleport(saved.pos, saved.yaw, saved.pitch);
      else controls.reset();
    }
  } else if (kind === 'new') {
    if (controls.mode === 'sit') controls.standUp();
    if (controls.mode === 'drive' || controls.mode === 'fly') controls.setMode('walk');
    if (controls.mode === 'outside') controls.setMode('walk');
    if (controls.mode === 'eva') endEva({ instant: true });
    // cinematic/gaze have no in-world exit, so a fresh run always starts on foot.
    if (controls.mode !== 'walk') controls.setMode('walk');
    if (settings.mode !== 'walk') { settings.mode = 'walk'; ui.sync(); }
    if (controls.pos.y > ABOARD_AT) { menu.hideTitle(); goTo('bay'); }
    else controls.reset();
  }
  menu.hideTitle();
  lastZoneId = null;
  canvas.focus();
  relock();
  ui.setHint(hintText());
}

// Direct jumps that sound like the transit beam (the Pod/Concourse pads and
// the mission "Transit to Shearwater" action) vs the fast travel panel and
// mission guides (hallway, pod, camp, bridge, engineering, hydroponics, flight
// deck, back-to-bay) — the two read as different kinds of jumps.
const TRANSIT_DESTS = new Set(['starship', 'podPad']);
const FAST_TRAVEL_DESTS = new Set(['bay', 'hall', 'pod', 'camp', 'bridge', 'engineering', 'hydroponics', 'flightDeck']);

function goTo(dest) {
  if (fade) return;
  if (controls.mode === 'sit') controls.standUp();
  if (controls.mode === 'eva') endEva({ instant: true });
  const shipIsAboard = ship.group.position.y > ABOARD_AT;
  if ((dest === 'starship' || dest === 'bay') && (controls.mode === 'drive' || controls.mode === 'fly')) {
    if (controls.mode === 'fly' && !shuttle.landed) {
      ui.flash('Land or dock the shuttle first');
      return;
    }
    leaveVehicle();
  }
  if (controls.mode === 'fly' && !shuttle.landed && dest !== 'fly') { ui.flash('Land the shuttle first'); return; }
  if (controls.mode === 'drive') { rover.speed = 0; rover.throttle = 0; }

  const aboard = controls.pos.y > ABOARD_AT;
  const aboardDests = new Set(['starship', 'bridge', 'engineering', 'hydroponics', 'flightDeck']);
  const targetAboard = aboardDests.has(dest) || ((dest === 'ship' || dest === 'fly') && shipIsAboard);

  const teleport = () => {
    if (controls.mode === 'drive' || controls.mode === 'fly') controls.setMode('walk');
    settings.mode = 'walk';
    ui.sync();
    apply('mode', 'walk');
    const zc = (HALL.z0 + HALL.z1) / 2;
    if (dest === 'starship') controls.teleport(starship.arrival.pos, starship.arrival.yaw, -0.4);
    else if (dest === 'bridge') controls.teleport(new THREE.Vector3(ORBIT.x + 20.9, ORBIT.y, ORBIT.z), -Math.PI / 2, 0);
    else if (dest === 'engineering') controls.teleport(new THREE.Vector3(ORBIT.x - 8.2, ORBIT.y + DECK.lower, ORBIT.z), Math.PI / 2, 0.12);
    else if (dest === 'hydroponics') controls.teleport(new THREE.Vector3(ORBIT.x + 15.8, ORBIT.y + DECK.lower, ORBIT.z - 2.0), 0, 0);
    else if (dest === 'flightDeck') controls.teleport(new THREE.Vector3(ORBIT.x - 1.0, ORBIT.y + DECK.lower, ORBIT.z + 5.6), Math.PI, 0);
    else if (dest === 'camp') controls.teleport(new THREE.Vector3(outside.camp.x - 14, outside.camp.y + 0.2, outside.camp.z - 8), -Math.PI * 0.72, 0.08);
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

  // The cue fires at the start of the transition (with the fade), not at the
  // teleport itself, so it lands under the world fade instead of lagging it.
  if (TRANSIT_DESTS.has(dest)) sound?.play('transit', { gain: 0.8 });
  else if (FAST_TRAVEL_DESTS.has(dest)) sound?.play('fastTravel', { gain: 0.7 });

  if (aboard !== targetAboard) startFade(teleport);
  else teleport();
}

function getWaypoints() {
  const pts = [
    { id: 'outpost', label: 'KESTREL PAD', pos: new THREE.Vector3(PAD.x, PAD.top, PAD.z), kind: 'poi', realm: 'surface' },
    { id: 'camp', label: 'CAMP 04', pos: new THREE.Vector3(outside.camp.x, outside.camp.y, outside.camp.z), kind: 'poi', realm: 'surface' },
    { id: 'rover', label: 'ROVER', pos: rover.group.position, kind: 'poi', realm: 'surface' },
    { id: 'shuttle', label: 'IBIS-7', pos: ship.group.position, kind: 'poi', realm: 'both' },
    { id: 'relay', label: 'RELAY R4', pos: space.relay.position, kind: 'crystal', realm: 'space' },
    { id: 'shearwater', label: 'SHEARWATER', pos: starship.docking.corridorCenter, kind: 'poi', realm: 'space' },
  ];
  // Add nearest unscanned crystal cluster on Serath
  const ref = controls.mode === 'drive' ? rover.group.position : controls.pos;
  let best = null, bestD = Infinity;
  for (const c of outside.crystals) {
    if (codex.crystals.has(c.index)) continue;
    const d = Math.hypot(c.x - ref.x, c.z - ref.z);
    if (d < bestD) { bestD = d; best = c; }
  }
  if (best) {
    pts.push({ id: 'crystal', label: `CRYSTAL ${Math.round(bestD)}m`, pos: new THREE.Vector3(best.x, best.y, best.z), kind: 'crystal', realm: 'surface' });
  }
  return pts;
}

function renderHelpState() {
  if (!missions || !ui || !codex) return;
  const st = missions.evaluate();
  ui.renderHelp(st, {
    zone: controls?.zone || '',
    mode: controls?.mode || 'walk',
    aboard: Boolean(camera && camera.position.y > ABOARD_AT),
    shuttleDocked: Boolean(shuttle?.docked),
    codex,
  });
}

function refreshProgress() {
  if (!missions || !ui || !codex) return;
  const st = missions.checkProgress();
  nextTask = st.active.tasks.find(t => !t.done)?.id;
  ui.renderMission(st);
  ui.renderCodex(codex, controls ? getWaypoints() : [], (wpId) => {
    codex.pinnedWaypoint = codex.pinnedWaypoint === wpId ? null : wpId;
    refreshProgress();
  }, st);
  if (ui.helpModal && !ui.helpModal.hidden) renderHelpState();
}

function triggerHarmonicDawn({ showModal = true } = {}) {
  if (!finale || !starship || !codex) return;
  finale.ignite();
  starship.setHarmonicDawn(true);
  sound.setFinale?.(true);
  sound.play('finaleFanfare', { gain: 0.95 });
  interactables.triggerPulse(new THREE.Vector3(ORBIT.x + 24.0, ORBIT.y + 0.6, ORBIT.z), { space: true });
  interactables.triggerScanBeam(new THREE.Vector3(ORBIT.x + 24.0, ORBIT.y + 0.6, ORBIT.z), 0xf5d27a);
  codex.markFlag('finaleCompleted');
  codex.unlockMilestone('finale');
  screenMgr.markAllDirty();
  refreshProgress();
  ui.showToast('OPERATION HARMONIC DAWN', 'Serath’s planetary aurora is awake — look out any viewport!', 'amber');
  if (showModal) {
    ui.showFinale(missions.evaluate(), codex);
  }
}

function registerWorldInteractables() {
  const hw = ROOM.W / 2, hd = ROOM.D / 2;

  // 1. Bay Command Console -> Cycle Station Lighting Mood
  interactables.add({
    id: 'bayConsole',
    pos: new THREE.Vector3(hw - 0.85, 1.3, -5.0),
    radius: 1.2, maxDist: 4.0, realm: 'surface',
    label: 'CYCLE STATION LIGHTING MOOD', action: 'MOOD',
    onInteract: () => {
      const order = ['standard', 'amber', 'night'];
      const next = order[(order.indexOf(settings.stationMood) + 1) % order.length];
      settings.stationMood = next;
      ui.sync();
      apply('stationMood', next);
      sound.play('alert', { gain: 0.7 });
      ui.showToast('STATION LIGHTING', `Outpost shifted to ${next.toUpperCase()} mode`);
    },
  });

  // 2. Bay Sealed Bulkhead Hatch
  interactables.add({
    id: 'bayHatch',
    pos: new THREE.Vector3(0, 1.7, hd - 0.35),
    radius: 1.2, maxDist: 3.6, realm: 'surface',
    label: 'INSPECT SEALED BULKHEAD', action: 'KNOCK',
    onInteract: () => {
      sound.play('knock', { gain: 0.9 });
      ui.flash('Bulkhead sealed · Sub-level core storage pressurized');
    },
  });

  // 3. Observation Pod Interactive Holo Table (4 switchable 3D models!)
  interactables.add({
    id: 'podHolo',
    pos: new THREE.Vector3(POD.cx, 1.35, POD.cz),
    radius: 1.4, maxDist: 4.2, realm: 'surface',
    label: 'CYCLE HOLOGRAPHIC PROJECTION', action: 'HOLO',
    onInteract: () => {
      const name = life.podHolo.cycle();
      codex.markFlag('podHoloCycled');
      sound.play('holo', { gain: 0.75 });
      ui.showToast('HOLOGRAPHIC TABLE', `Displaying: ${name}`, 'cyan');
    },
  });

  // 4. Mining Camp 04 Deep-Core Extractor Toggle
  interactables.add({
    id: 'miningRig',
    pos: new THREE.Vector3(outside.camp.x, outside.camp.y + 2.4, outside.camp.z),
    radius: 3.4, maxDist: 16.0, realm: 'surface', modes: ['walk', 'drive'],
    label: 'TOGGLE DEEP-CORE EXTRACTOR', action: 'RIG',
    onInteract: () => {
      const active = life.toggleMining();
      sound.play('coreShift', { gain: 0.9, pitch: active ? 1.25 : 0.75 });
      if (active) codex.unlockMilestone('mining');
      screenMgr.markAllDirty();
      ui.showToast('MINING CAMP 04', active ? 'Deep-core laser extractor ONLINE · ore conveyor moving' : 'Deep-core extractor placed on STANDBY');
    },
  });

  // 5. All Serath Crystal Clusters (Interactive Field Sampling!)
  for (const c of outside.crystals) {
    interactables.add({
      id: `crystal-${c.index}`,
      pos: new THREE.Vector3(c.x, c.y + 1.4, c.z),
      radius: 2.2, maxDist: 11.5, realm: 'surface', modes: ['walk', 'drive'],
      get label() { return codex.crystals.has(c.index) ? 'RE-SCAN CRYSTAL RESONANCE' : 'SCAN CRYSTAL SPECIMEN'; },
      action: 'SCAN',
      onInteract: () => {
        const res = codex.scanCrystal(c.index, c.typeIndex);
        const pitch = 0.85 + (c.typeIndex % 5) * 0.12;
        sound.play('scan', { gain: 0.85, pitch });
        interactables.triggerScanBeam(new THREE.Vector3(c.x, c.y, c.z), c.isCyan ? 0x8ef4ff : 0xffa6e6);
        screenMgr.markAllDirty();
        if (!res.isNewType && !res.isNewCluster) {
          ui.flash(`Harmonic signature confirmed: ${res.type.name} (${res.type.band})`);
        }
      },
    });
  }

  // 5a. Signal Ridge beacon — the landmark on the road to Mining Camp 04.
  // Re-armed by the surveyor, not just looked at: the spire pulses its ring,
  // holds a lit signal pillar (and a soft hum) until a fresh expedition
  // disarms it, and the survey log records the re-arm.
  interactables.add({
    id: 'signalRidge',
    pos: new THREE.Vector3(outside.beacon.x, outside.beacon.y + 3.4, outside.beacon.z),
    radius: 3.2, maxDist: 10, realm: 'surface', modes: ['walk'],
    label: 'RE-ARM THE SIGNAL RIDGE BEACON', action: 'SIGNAL',
    onInteract: () => {
      sound.play('signal', { gain: 0.9 });
      outside.beacon.pulse();
      outside.beacon.hold(true);
      const isNew = codex.unlockMilestone('ridge');
      ui.flash(isNew
        ? 'Signal Ridge re-armed — the way to Mining Camp 04 is lit.'
        : 'Signal Ridge holds its steady pulse.');
    },
  });

  // 5b. Resonant Choir Spire — the rare triple-axis crystal landmark on the
  // plains beside the road. Resonated by the surveyor: three rings fire in the
  // chorus's voices, the spire holds a lit signal (and a soft hum), and the
  // survey log records the milestone and the species it reveals.
  interactables.add({
    id: 'choirSpire',
    pos: new THREE.Vector3(outside.spire.x, outside.spire.y + 3.4, outside.spire.z),
    radius: 3.4, maxDist: 10, realm: 'surface', modes: ['walk'],
    label: 'RESONATE THE CHOIR SPIRE', action: 'RESONATE',
    onInteract: () => {
      sound.play('choir', { gain: 0.9 });
      outside.spire.pulse();
      outside.spire.hold(true);
      const isNew = codex.unlockMilestone('spire');
      const species = codex.discoverSpecies(4);
      ui.flash(isNew
        ? 'Resonant Choir Spire struck — the full chorus sings beneath the mesa.'
        : species.isNewType
          ? 'Resonant Choir Spire revealed — Resonant Choir Spire crystal logged.'
          : 'The Choir Spire already hums — its hold is lit.');
    },
  });

  // 5c. Piezo Cavity — the hidden resonance landmark in the crystal field,
  // revealed by the relay black box. Listening drives the one-shot ring and
  // records the milestone; the twilight resonance itself is derived from the
  // sun, never stored.
  interactables.add({
    id: 'piezoCavity',
    pos: new THREE.Vector3(outside.cavity.x, outside.cavity.y + 2.55, outside.cavity.z),
    radius: 3.4, maxDist: 10, realm: 'surface', modes: ['walk'],
    label: 'LISTEN AT THE PIEZO CAVITY', action: 'LISTEN',
    onInteract: () => {
      sound.play('cavity', { gain: 0.85 });
      outside.cavity.pulse();
      const isNew = codex.unlockMilestone('cavity');
      ui.flash(isNew
        ? 'Listened at the Piezo Cavity — the deep mantle answers.'
        : 'The Piezo Cavity hums quietly — it holds no new signal.');
    },
  });

  // 5d. Meridian Lens — the survey post on the ridge east of the Signal Ridge
  // beacon. Aligning it rings the lens and answers every landmark in the field
  // with a one-shot pulse — the whole frontier answers a survey. It holds a
  // lit survey beam (and a thin bright hum) until a fresh expedition disarms it.
  interactables.add({
    id: 'meridianLens',
    pos: new THREE.Vector3(outside.lens.x, outside.lens.y + 5.4, outside.lens.z),
    radius: 3.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'SURVEY THE FRONTIER', action: 'SURVEY',
    onInteract: () => {
      sound.play('survey', { gain: 0.85 });
      outside.lens.pulse();
      outside.lens.hold(true);
      // The survey reaches every landmark — the beacon, the spire and the cavity
      // each answer with their own one-shot pulse, so the frontier reads as one
      // surveyed whole.
      outside.beacon?.pulse?.();
      outside.spire?.pulse?.();
      outside.cavity?.pulse?.();
      const isNew = codex.unlockMilestone('lens');
      ui.flash(isNew
        ? 'Meridian Lens aligned — the survey reaches the beacon, the spire and the cavity.'
        : 'The Meridian Lens holds its survey — the frontier answers.');
    },
  });

  // 5e. Windvane — the weather instrument on the Signal Ridge. The vane is
  // alive the whole time (derived from the air, never a stored hold) — the
  // player only logs the reading, which snaps the vane onto the bearing and
  // rings its one-shot signal. The milestone records the log.
  interactables.add({
    id: 'windvane',
    pos: new THREE.Vector3(outside.windvane.x, outside.windvane.y + 6.2, outside.windvane.z),
    radius: 3.2, maxDist: 10, realm: 'surface', modes: ['walk'],
    label: 'LOG THE WIND', action: 'LOG',
    onInteract: () => {
      sound.play('vane', { gain: 0.85 });
      outside.windvane.pulse();
      const isNew = codex.unlockMilestone('windwatch');
      ui.flash(isNew
        ? 'The Windvane settles on the reading — the ridge is logged.'
        : 'The Windvane settles on the same wind.');
    },
  });

  // 5f. Hollow Spire — the broken survey tower on the far western mesa rim,
  // awakened once by the surveyor. The spire pulses its ring, holds its cold
  // signal pillar (and a faint held hum), and the survey log records the
  // awakening — distinct from the Engineered Signal Ridge, which is live and
  // engineered, and the Piezo Cavity, which is derived and silent by default.
  interactables.add({
    id: 'hollowSpire',
    pos: new THREE.Vector3(outside.hollow.x, outside.hollow.y + 4.4, outside.hollow.z),
    radius: 3.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'AWAKEN THE HOLLOW SPIRE', action: 'AWAKEN',
    onInteract: () => {
      sound.play('hollow', { gain: 0.9 });
      outside.hollow.pulse();
      outside.hollow.hold(true);
      const isNew = codex.unlockMilestone('hollow');
      ui.flash(isNew
        ? 'The Hollow Spire wakes — the old signal burns again.'
        : 'The Hollow Spire holds its old signal.');
    },
  });

  // 5g. The Driftstones — a ring of nine basalt stones on the western plains
  // between the Stillwater Lagoon and the Hollow Spire, reading the dust drift.
  // A derived landmark: the circle shimmers with proximity, never a stored
  // hold — the player only rings it, once per approach, and the survey log
  // records the ring. Distinct from the hollow (a broken ruin) and the vane
  // (a single instrument): wider, quieter, and all wind.
  interactables.add({
    id: 'driftstones',
    pos: new THREE.Vector3(outside.drift.x, outside.drift.y + 4.6, outside.drift.z),
    radius: 3.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'RING THE DRIFTSTONES', action: 'RING',
    onInteract: () => {
      sound.play('driftstone', { gain: 0.85 });
      outside.drift.pulse();
      const isNew = codex.unlockMilestone('driftstones');
      ui.flash(isNew
        ? 'The Driftstones ring — the nine stones answer the drift.'
        : 'The Driftstones answer the same wind.');
    },
  });

  // 5h. The Dusk Gate — a standing-stone gate on the far western plains,
  // past the Driftstones, reading the dusk. A derived landmark, like the
  // Driftstones and the Windvane: the gate shimmers with proximity and opens
  // once on interaction — the survey log records the crossing, never a stored
  // hold. Distinct from the Driftstones (a ring of vertical stones) and the
  // Hollow Spire (a broken tower): a lone lintel over an open way.
  interactables.add({
    id: 'duskgate',
    pos: new THREE.Vector3(outside.gate.x, outside.gate.y + 5.0, outside.gate.z),
    radius: 2.6, maxDist: 12, realm: 'surface', modes: ['walk'],
    label: 'OPEN THE DUSK GATE', action: 'OPEN',
    onInteract: () => {
      sound.play('duskgate', { gain: 0.85 });
      outside.gate.pulse();
      const isNew = codex.unlockMilestone('duskgate');
      ui.flash(isNew
        ? 'The Dusk Gate opens — the western frontier passes through.'
        : 'The Dusk Gate passes the same dusk.');
    },
  });


  // 5i. The Wayside Shelter — a lean-to roadside rest on the eastern shoulder of
  // the road between the Signal Ridge beacon and the Choir Spire, reading the
  // road. A derived landmark, like the Dusk Gate and the Driftstones: the
  // lantern breathes with proximity, never a stored hold — the survey log
  // records the rest, never an armed state. Distinct from the beacon (a live
  // spire) and the Lens (an instrument): a small lived-in rest on the road.
  interactables.add({
    id: 'shelter',
    pos: new THREE.Vector3(outside.shelter.x, outside.shelter.y + 2.9, outside.shelter.z),
    radius: 2.6, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'REST AT THE WAYSIDE', action: 'REST',
    onInteract: () => {
      sound.play('shelter', { gain: 0.85 });
      outside.shelter.pulse();
      const isNew = codex.unlockMilestone('shelter');
      ui.flash(isNew
        ? 'The Wayside Shelter answers — the road rests a moment.'
        : 'The Wayside Shelter rests the same way.');
    },
  });

  // 5j. The Dry Well — a stone-lined surveyor's well in the lee of Mining Camp 04,
  // reading the camp. A derived landmark, like the Wayside Shelter and the
  // Driftstones: the well breathes cold with proximity, never a stored hold —
  // the survey log records the look, never an armed state. Distinct from the
  // Shelter (a warm lamp) and the Gate (a waymark): a cold, dry water source —
  // the camp's own forgotten well.
  interactables.add({
    id: 'well',
    pos: new THREE.Vector3(outside.well.x, outside.well.y + 2.6, outside.well.z),
    radius: 2.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'LOOK INTO THE WELL', action: 'LOOK',
    onInteract: () => {
      sound.play('well', { gain: 0.85 });
      outside.well.pulse();
      const isNew = codex.unlockMilestone('well');
      ui.flash(isNew
        ? 'The Dry Well answers — the camp\'s water source, gone dry.'
        : 'The Dry Well answers the same way.');
    },
  });

  // 5k. The Pale Crag — a leaning pale slab of rock on the eastern shoulder of
  // the road, reading the dust wind. A derived landmark, like the Wayside
  // Shelter and the Dry Well: the quartz seam breathes with proximity, never a
  // stored hold — the survey log records the read, never an armed state.
  // Distinct from the Choir Spire (a crystal fan) and the Dry Well (a cold
  // shaft): a single pale cliff face with a glassy rose seam, the frontier's
  // own geology.
  interactables.add({
    id: 'crag',
    pos: new THREE.Vector3(outside.crag.x, outside.crag.y + 2.9, outside.crag.z),
    radius: 2.6, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'READ THE PALE CRAG', action: 'READ',
    onInteract: () => {
      sound.play('crag', { gain: 0.85 });
      outside.crag.pulse();
      const isNew = codex.unlockMilestone('crag');
      ui.flash(isNew
        ? 'The Pale Crag answers — the thin quartz vein catches the light.'
        : 'The Pale Crag answers the same way.');
    },
  });

  // 5k2. The Amber Cairn — a leaning stack of flat basalt slabs on the eastern
  // shoulder of the road, between the Pale Crag and Mining Camp 04, reading
  // the road. A derived landmark, like the Wayside Shelter and the Pale Crag:
  // the amber seam breathes with proximity, never a stored hold — the survey
  // log records the read, never an armed state. Distinct from the Shelter (a
  // warm lamp), the Dry Well (a cold shaft) and the Pale Crag (a pale slab with
  // a rose seam): a dark cairn of stacked slabs with a single warm amber light,
  // the road's own landmark.
  interactables.add({
    id: 'cairn',
    pos: new THREE.Vector3(outside.cairn.x, outside.cairn.y + 2.2, outside.cairn.z),
    radius: 2.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'READ THE AMBER CAIRN', action: 'READ',
    onInteract: () => {
      sound.play('cairn', { gain: 0.85 });
      outside.cairn.pulse();
      const isNew = codex.unlockMilestone('cairn');
      ui.flash(isNew
        ? 'The Amber Cairn answers — the amber seam catches the light.'
        : 'The Amber Cairn answers the same way.');
    },
  });

  // 5k2. The Gale Horn — a weather-worn standing horn on the far western
  // plains, between the Driftstones and the Hollow Spire. A derived landmark,
  // like the Dry Well and the Pale Crag: the lip breathes with proximity,
  // never a stored hold — and the survey log records the ring once. Distinct
  // from the Windvane (a ridge weather instrument that reads the drift), the
  // Driftstones (a ring of nine stones) and the Dusk Gate (a standing-stone
  // waymark): a single standing horn that sends the gale out across the
  // plains — the frontier's own weather, summoned by the surveyor. Ringing
  // it sweeps the dust drift for a beat — the one landmark that blows the
  // wind itself.
  interactables.add({
    id: 'horn',
    pos: new THREE.Vector3(outside.horn.x, outside.horn.y + 6.85, outside.horn.z),
    radius: 2.6, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'RING THE GALE HORN', action: 'RING',
    onInteract: () => {
      sound.play('horn', { gain: 0.85 });
      outside.horn.pulse();
      life?.swellWind?.(3.5);
      const isNew = codex.unlockMilestone('horn');
      ui.flash(isNew
        ? 'The Gale Horn sounds — the frontier answers with a swell of wind.'
        : 'The Gale Horn sounds the same way.');
    },
  });

  // 5k3. The Windharp — a stand of tuned reeds on the far northwest rim. Like
  // the Gale Horn, a derived landmark, never a stored hold: the reeds breathe
  // with proximity, bow with the gale and the survey logs the play once.
  // Distinct from the horn (which blows the wind), the driftstones (nine
  // stones reading the circle) and the vane (a ridge weather instrument):
  // the one landmark the wind itself plays — a lyre of reeds that sings back
  // the gale across the rim. The reeds keep singing with the wind after the
  // ring, so the harp is the horn's answer, not its echo.
  interactables.add({
    id: 'harp',
    pos: new THREE.Vector3(outside.harp.x, outside.harp.y + 4.6, outside.harp.z),
    radius: 2.8, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'PLAY THE WINDHARP', action: 'PLAY',
    onInteract: () => {
      sound.play('harp', { gain: 0.85 });
      outside.harp.pulse();
      const isNew = codex.unlockMilestone('harp');
      ui.flash(isNew
        ? 'The Windharp sings — the reeds answer the gale.'
        : 'The Windharp sings the same way.');
    },
  });

  // 5k3a. The Dust Bell — a shallow deflation basin on the open western
  // plains, the one landmark the wind gathers. A sunken bowl of dark fine
  // sand ringed by small stones, with a single flat-topped tap stone at its
  // centre; a tap of the bore exhales the fine dust back out across the
  // plains. Derived, never stored: the rim and tap stone breathe with
  // proximity, the exhale is a transient of motes, and a fresh expedition
  // drops only the ring, the glow and the puff. Distinct from the horn (which
  // blows the wind), the harp (whose reeds the wind plays), the driftstones
  // (nine stones reading the circle) and the hollow (the broken tower): the
  // frontier's own breath, summoned by the surveyor.
  interactables.add({
    id: 'bell',
    pos: new THREE.Vector3(outside.bell.x, outside.bell.y + 1.3, outside.bell.z),
    radius: 2.9, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'TAP THE DUST BELL', action: 'TAP',
    onInteract: () => {
      sound.play('dustbell', { gain: 0.9 });
      outside.bell.pulse();
      const isNew = codex.unlockMilestone('dustbell');
      ui.flash(isNew
        ? 'The Dust Bell exhales — the basin clears its breath.'
        : 'The Dust Bell exhales the same way.');
    },
  });

  // 5k3b. The Hearth — a fire ring on the open western plains, the one
  // landmark the frontier never had: nothing burns. A ring of dark basalt
  // stones around a dark ember bed, with slim flame tongues that flicker on
  // the frame clock as you near and a one-shot ember burst when you stoke
  // the fire. Derived, never stored: the ember bed breathes with proximity,
  // the flame flickers on its own clock and a fresh expedition drops only the
  // ring, the glow and the burst. Distinct from the dust bell (a bowl of fine
  // dust that exhales), the driftstones (nine stones reading the circle), the
  // lagoon (a still pool) and the cavity (a deep crater that hums): a warm
  // fire, never a waymark or a shaft.
  interactables.add({
    id: 'hearth',
    pos: new THREE.Vector3(outside.hearth.x, outside.hearth.y + 1.05, outside.hearth.z),
    radius: 2.6, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'STOKE THE HEARTH', action: 'STOKE',
    onInteract: () => {
      sound.play('hearth', { gain: 0.9 });
      outside.hearth.pulse();
      const isNew = codex.unlockMilestone('hearth');
      ui.flash(isNew
        ? 'The Hearth catches — the fire holds the warmth of the frontier.'
        : 'The Hearth holds the same warmth.');
    },
  });

  // 5k3c. The Sunstalk — a living bloom on the open western plains, the one
  // landmark the frontier never had: nothing alive. A leaning stalk with a
  // seven-petal bloom that opens as you near and a one-shot pollen burst
  // when you pinch it. Derived, never stored: the bloom opens with
  // proximity on its own clock and a fresh expedition drops only the ring,
  // the veil and the burst. Distinct from the hearth (a fire), the lagoon
  // (water), the horn (wind) and the driftstones (stones reading the
  // circle): a plant, never a waymark, a shaft or a signal.
  interactables.add({
    id: 'sunstalk',
    pos: new THREE.Vector3(outside.sunstalk.x, outside.sunstalk.y + 2.15, outside.sunstalk.z),
    radius: 2.6, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'PINCH THE SUNSTALK', action: 'PINCH',
    onInteract: () => {
      sound.play('sunstalk', { gain: 0.9 });
      outside.sunstalk.pulse();
      const isNew = codex.unlockMilestone('sunstalk');
      ui.flash(isNew
        ? 'The Sunstalk opens — the pollen rises off the frontier.'
        : 'The Sunstalk opens the same way.');
    },
  });

  // 5k3c2. The Survey Kite — a tall wind-kite on a slim mast on the open
  // western plains, between the Dust Bell and the Hearth. The one landmark
  // the frontier never had: a flying thing. A wide delta canopy on a mast
  // with a five-link fluttering streamer tail that streams with the wind.
  // Derived, never stored: the canopy streams on its own clock, the hoist is
  // a one-shot lift and the survey logs it once. Distinct from the horn
  // (which blows the gale), the harp (reeds the wind plays), the vane (a
  // ridge weather instrument) and the hollow spire (a broken tower): the one
  // landmark the wind carries away — the frontier's own weather, held up.
  interactables.add({
    id: 'kite',
    pos: new THREE.Vector3(outside.kite.x, outside.kite.y + 4.55, outside.kite.z),
    radius: 2.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'HOIST THE KITE', action: 'HOIST',
    onInteract: () => {
      sound.play('kite', { gain: 0.85 });
      outside.kite.pulse();
      const isNew = codex.unlockMilestone('kite');
      ui.flash(isNew
        ? 'The Survey Kite lifts — the tail streams off the frontier.'
        : 'The Survey Kite lifts the same way.');
    },
  });

  // 5k3c3. The Starwell — a shallow stone basin on the open western plains,
  // out west of the road between the Hearth and the Hollow Spire. The one
  // landmark the frontier never had: a well that holds the night sky, a
  // glassy pool of frozen dusk rimmed with seven quartz prisms. Derived,
  // never stored: the prisms and the sky pool breathe with proximity, the
  // look fires once and the survey logs it once. Distinct from the Dry Well
  // (a cold, dry water source), the Lagoon (a mirror-still pool) and the
  // Piezo Cavity (a deep crater): a basin that holds the sky.
  interactables.add({
    id: 'starwell',
    pos: new THREE.Vector3(outside.starwell.x, outside.starwell.y + 0.95, outside.starwell.z),
    radius: 2.2, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'LOOK INTO THE STARWELL', action: 'LOOK',
    onInteract: () => {
      sound.play('starwell', { gain: 0.85 });
      outside.starwell.pulse();
      const isNew = codex.unlockMilestone('starwell');
      ui.flash(isNew
        ? 'The Starwell answers — the night sky holds still for the survey.'
        : 'The Starwell answers the same way.');
    },
  });

  // 5k3c4. The Hourglass — a tall glass measuring instrument on the open
  // western plains. The one landmark the frontier never had: a measure of the
  // hours, not of the sun. A flared double-bulb glass column on a dark basalt
  // dais, a dark bronze cap and base and a slim amber stream of sand draining
  // between the two chambers. Derived, never stored: the sand brightens with
  // proximity, the stream ticks on the frame clock, the read fires once and
  // the survey logs it once. Distinct from the Sundial on the Signal Ridge (a
  // dial face that reads the sun's bearing), the beacon (a signal spire), the
  // driftstones (stones reading the dust drift) and the Dry Well (a shaft to
  // a dry source): a clock, never a waymark or a named hold.
  interactables.add({
    id: 'hourglass',
    pos: new THREE.Vector3(outside.hourglass.x, outside.hourglass.y + 1.55, outside.hourglass.z),
    radius: 2.2, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'READ THE HOURGLASS', action: 'READ',
    onInteract: () => {
      sound.play('hourglass', { gain: 0.85 });
      outside.hourglass.pulse();
      const isNew = codex.unlockMilestone('hourglass');
      ui.flash(isNew
        ? 'The Hourglass answers — the hour rolls over for the survey.'
        : 'The Hourglass answers the same way.');
    },
  });

  // 5k3c5. The Sage Tree — a lone tall tree on the open western plains, the one
  // full living thing in the world. A thick dark trunk, a crown of seven
  // deep-sage foliage blobs, a soft mint halo and a faint mint rim veil.
  // Derived, never stored: the crown breathes with proximity, the stir fires
  // once and the survey logs it once. Distinct from the Sunstalk (a small
  // bloom), the kite (a thing the wind carries away), the horn and the harp
  // (sound), and the crystal fields (rooted stone): the one landmark the
  // frontier does not engineer, only rests against.
  interactables.add({
    id: 'sagetree',
    pos: new THREE.Vector3(outside.sagetree.x, outside.sagetree.y + 2.4, outside.sagetree.z),
    radius: 2.6, maxDist: 12, realm: 'surface', modes: ['walk'],
    label: 'STIR THE SAGE TREE', action: 'STIR',
    onInteract: () => {
      sound.play('sagetree', { gain: 0.85 });
      outside.sagetree.pulse();
      const isNew = codex.unlockMilestone('sagetree');
      ui.flash(isNew
        ? 'The Sage Tree answers — the crown breathes and the leaves flutter.'
        : 'The Sage Tree answers the same way.');
    },
  });

  // 5k3c6. The Glowcap Ring — a ring of pale-teal bioluminescent caps around
  // a dark stump on the open western plains, the one landmark the frontier
  // carries a night-light. A dark stump with a moss-cut top, ringed by eight
  // slim glowcap stems whose caps flare with proximity. Derived, never
  // stored: the caps breathe, the wake fires once and the survey logs it once.
  // Distinct from the Sunstalk (a small low bloom), the Sage Tree (a standing
  // crown), the Hearth (a warm fire ring), the Starwell (a basin holding the
  // sky) and the Dust Bell (a bowl of dust): the one landmark that answers
  // with a light of its own.
  interactables.add({
    id: 'glowcap',
    pos: new THREE.Vector3(outside.glowcap.x, outside.glowcap.y + 1.15, outside.glowcap.z),
    radius: 2.4, maxDist: 12, realm: 'surface', modes: ['walk'],
    label: 'WAKE THE GLOWCAPS', action: 'WAKE',
    onInteract: () => {
      sound.play('glowcap', { gain: 0.85 });
      outside.glowcap.pulse();
      const isNew = codex.unlockMilestone('glowcap');
      ui.flash(isNew
        ? 'The Glowcap Ring answers — the caps wake and the frontier takes its night-light.'
        : 'The Glowcap Ring answers the same way.');
    },
  });

  // 5k4. The Sundial — the third instrument on the Signal Ridge. A flared
  // dial face carrying a gnomon that tracks the sun live — the only landmark
  // that reads the sky itself. Derived, never armed: the instrument breathes
  // warm as the player nears, the survey logs the sun once, never a stored
  // hold. Distinct from the lens (a survey post) and the vane (a weather
  // instrument): a clock.
  interactables.add({
    id: 'dial',
    pos: new THREE.Vector3(outside.dial.x, outside.dial.y + 2.85, outside.dial.z),
    radius: 2.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'LOG THE SUN', action: 'LOG',
    onInteract: () => {
      sound.play('dial', { gain: 0.85 });
      outside.dial.pulse();
      const isNew = codex.unlockMilestone('dial');
      ui.flash(isNew
        ? 'The Sundial settles on the sun — the ridge keeps the time.'
        : 'The Sundial settles on the same sun.');
    },
  });

  // 5l. The Stillwater Lagoon — the western plains' own weather: a shallow
  // mirror-still pool with a shore cup. A derived landmark, like the Dry Well
  // and the Pale Crag: the rim veil breathes with proximity, never a stored
  // hold — the survey log records the sip, never an armed state. Distinct
  // from the Dry Well (a cold shaft) and the Pale Crag (a pale face): a
  // still body of water with a surveyor's drinking trough, the frontier's
  // own weather you can sip.
  interactables.add({
    id: 'lagoon',
    pos: new THREE.Vector3(outside.lagoon.cup.x, outside.lagoon.cup.y, outside.lagoon.cup.z),
    radius: 2.4, maxDist: 11, realm: 'surface', modes: ['walk'],
    label: 'SIP THE STILL WATER', action: 'SIP',
    onInteract: () => {
      sound.play('lagoon', { gain: 0.85 });
      outside.lagoon.pulse();
      const isNew = codex.unlockMilestone('lagoon');
      ui.flash(isNew
        ? 'The Stillwater Lagoon answers — the mirror holds the sky and the frontier drinks it in.'
        : 'The Stillwater Lagoon answers the same way.');
    },
  });

  // 6. Autonomous Drones (PIP-1, TERN-2, GULL-3)
  for (const d of life.drones) {
    interactables.add({
      id: `drone-${d.id}`,
      pos: () => d.worldPos,
      radius: 1.2, maxDist: 6.5, realm: d.realm,
      label: `GREET ${d.name} DRONE`, action: 'WAVE',
      onInteract: () => {
        life.greetDrone(d.id, controls.pos);
        sound.play('drone', { at: d.worldPos, gain: 0.9 });
        codex.unlockMilestone('drone');
        ui.flash(`${d.name} chirps happily and tilts its optical ring at you!`);
      },
    });
  }

  // 7. Derelict Relay KSO-R4 in the Asteroid Belt (scannable while flying!)
  interactables.add({
    id: 'derelictRelay',
    pos: () => space.relay.position,
    radius: 36, maxDist: 110, minDot: 0.45, realm: 'surface', modes: ['fly'],
    label: 'DOWNLOAD KSO-R4 BLACK-BOX TELEMETRY', action: 'LINK',
    onInteract: () => {
      sound.play('relay', { gain: 1.0 });
      setRelayRecovered(true);
      codex.unlockLog('relay');
      codex.unlockMilestone('relay');
      screenMgr.markAllDirty();
      ui.showToast('KSO-R4 SIGNAL RECOVERED', 'Black-box archive decoded — read full entry in Codex (K)');
    },
  });

  // 8. Shearwater Bridge Command Chair (Sit down!)
  interactables.add({
    id: 'commandChair',
    pos: new THREE.Vector3(ORBIT.x + 22.1, ORBIT.y + 1.1, ORBIT.z),
    radius: 1.0, maxDist: 3.4, realm: 'aboard', zone: 'bridge',
    label: 'TAKE COMMAND CHAIR', action: 'SIT',
    onInteract: () => {
      sound.play('chime', { gain: 0.55 });
      controls.sitAt(
        new THREE.Vector3(ORBIT.x + 22.25, ORBIT.y + 1.58, ORBIT.z),
        -Math.PI / 2,
        new THREE.Vector3(ORBIT.x + 21.1, ORBIT.y, ORBIT.z),
      );
      ui.setHint(hintText());
    },
  });

  // 9. Shearwater Bridge Astrogation Table (also triggers Grand Finale once Chapters 1–6 are complete!)
  interactables.add({
    id: 'astrogation',
    pos: new THREE.Vector3(ORBIT.x + 24.0, ORBIT.y + 1.25, ORBIT.z),
    radius: 1.2, maxDist: 3.6, realm: 'aboard', zone: 'bridge',
    get label() {
      const st = missions?.evaluate();
      if (st?.finaleReady) return 'INITIATE HARMONIC DAWN (GRAND FINALE)';
      if (codex?.finaleCompleted) return 'PULSE HARMONIC AURORA BEACON';
      return 'PULSE ORBITAL SURVEY PLOT';
    },
    get action() {
      const st = missions?.evaluate();
      if (st?.finaleReady) return 'IGNITE';
      if (codex?.finaleCompleted) return 'AURORA';
      return 'PLOT';
    },
    onInteract: () => {
      const st = missions?.evaluate();
      if (st?.finaleReady) {
        triggerHarmonicDawn({ showModal: true });
        return;
      }
      if (codex?.finaleCompleted) {
        triggerHarmonicDawn({ showModal: true });
        return;
      }
      sound.play('radar', { gain: 0.75 });
      interactables.triggerScanBeam(new THREE.Vector3(ORBIT.x + 24.0, ORBIT.y + 0.6, ORBIT.z), 0x8ef4ff);
      screenMgr.markAllDirty();
      const s = codex.summary();
      ui.showToast('ASTROGATION SUMMARY', `Serath survey ${s.crystals} clusters · ${s.gates}/6 belt gates · Ibis-7 ${shuttle.docked ? 'DOCKED' : 'SURFACE'}`, 'cyan');
    },
  });

  // 9b. Shearwater Bridge Ship Lighting / Alert Mode Console
  interactables.add({
    id: 'bridgeMood',
    pos: new THREE.Vector3(ORBIT.x + 20.6, ORBIT.y + 1.15, ORBIT.z - 2.55),
    radius: 1.0, maxDist: 3.4, realm: 'aboard', zone: 'bridge',
    label: 'CYCLE SHEARWATER LIGHTING MODE', action: 'LIGHTS',
    onInteract: () => {
      const mode = starship.cycleShipMood();
      sound.play('alert', { gain: 0.7, pitch: mode === 'ALERT' ? 0.85 : 1.15 });
      ui.showToast('SHEARWATER LIGHTING', `Deck lighting shifted to ${mode} mode`, mode === 'ALERT' ? 'amber' : 'cyan');
    },
  });

  // 10. Wardroom Galley: Coffee Machine & Food Printer
  interactables.add({
    id: 'coffeeStation',
    pos: new THREE.Vector3(ORBIT.x + 7.55, ORBIT.y + 1.15, ORBIT.z - 2.45),
    radius: 0.9, maxDist: 3.2, realm: 'aboard', zone: 'wardroom',
    label: 'BREW SERATH ROAST', action: 'BREW',
    onInteract: () => {
      life.spawnCoffee();
      sound.play('coffee', { gain: 0.85 });
      ui.showToast('WARDROOM GALLEY', 'Fresh steaming mug of Serath Roast poured on the counter');
    },
  });
  interactables.add({
    id: 'foodPrinter',
    pos: new THREE.Vector3(ORBIT.x + 7.55, ORBIT.y + 1.2, ORBIT.z - 3.85),
    radius: 0.9, maxDist: 3.2, realm: 'aboard', zone: 'wardroom',
    label: 'PRINT VIOLET-ALGAE RATION', action: 'PRINT',
    onInteract: () => {
      sound.play('print', { gain: 0.85 });
      ui.showToast('GALLEY PRINTER', 'Warm hydroponic violet-kale & citrus flatbread dispensed');
    },
  });

  // 11. Survey Lab Assay Scanner Arch
  interactables.add({
    id: 'assayArch',
    pos: new THREE.Vector3(ORBIT.x + 17.0, ORBIT.y + 1.25, ORBIT.z - 3.65),
    radius: 1.2, maxDist: 3.8, realm: 'aboard', zone: 'surveyLab',
    label: 'RUN HARMONIC CRYSTAL ASSAY', action: 'ASSAY',
    onInteract: () => {
      life.triggerAssay();
      sound.play('assay', { gain: 0.85 });
      codex.unlockMilestone('assay');
      screenMgr.markAllDirty();
      const sp = codex.lastCrystal;
      ui.showToast('CRYSTAL ASSAY COMPLETE', sp ? `${sp.name}: ${sp.band}` : 'Baseline Lilac Quartz verified · scan outdoor clusters for new spectra!');
    },
  });

  // 12. Medbay Overhead Bioscan Arch
  interactables.add({
    id: 'medBioscan',
    pos: new THREE.Vector3(ORBIT.x + 8.15, ORBIT.y + 1.2, ORBIT.z + 3.55),
    radius: 1.2, maxDist: 3.8, realm: 'aboard', zone: 'medbay',
    label: 'ACTIVATE MEDBAY BIOSCAN', action: 'SCAN',
    onInteract: () => {
      life.triggerBioscan();
      codex.markFlag('medScanned');
      sound.play('bioscan', { gain: 0.8 });
      screenMgr.markAllDirty();
      ui.showToast('MEDBAY BIOSCAN', 'Vitals nominal · 0.72 G acclimation 100% · radiation clear');
    },
  });

  // 13. Crew Cabins 1–4 Personal Log Terminals
  const cabinZones = ['cabin1', 'cabin2', 'cabin3', 'cabin4'];
  cabinZones.forEach((cid, i) => {
    const z = ZONES.find((x) => x.id === cid);
    interactables.add({
      id: `log-${cid}`,
      pos: new THREE.Vector3(ORBIT.x + z.bounds.x1 - 0.25, ORBIT.y + 1.32, ORBIT.z + z.bounds.z0 + 1.55),
      radius: 0.9, maxDist: 3.2, realm: 'aboard', zone: cid,
      label: `READ ${CREW_LOGS[cid].author.toUpperCase()} LOG`, action: 'READ',
      onInteract: () => {
        sound.play('chime', { gain: 0.8, pitch: 1.0 + i * 0.08 });
        const { entry } = codex.unlockLog(cid);
        ui.showToast(entry.title, `${entry.author}: "${entry.body.slice(0, 118)}…" (Full log in Codex, K)`);
      },
    });
  });

  // 14. Engineering Harmonic Drive Core Console (Deck 02)
  interactables.add({
    id: 'driveCoreConsole',
    pos: new THREE.Vector3(ORBIT.x - 9.4, ORBIT.y + DECK.lower + 1.15, ORBIT.z),
    radius: 1.2, maxDist: 3.8, realm: 'aboard', zone: 'engineering',
    label: 'MODULATE HARMONIC DRIVE CORE', action: 'CORE',
    onInteract: () => {
      const mode = starship.cycleCoreMode();
      const pitch = mode === 'OVERDRIVE' ? 1.4 : mode === 'STANDBY' ? 0.7 : 1.0;
      sound.play('coreShift', { gain: 0.95, pitch });
      codex.unlockMilestone('overdrive');
      screenMgr.markAllDirty();
      ui.showToast('HARMONIC DRIVE CORE', `Containment field shifted to ${mode}`);
    },
  });

  // 15. Hydroponics Botanical Mist System (Deck 02)
  interactables.add({
    id: 'hydroMist',
    pos: new THREE.Vector3(ORBIT.x + 13.72, ORBIT.y + DECK.lower + 1.15, ORBIT.z - 2.95),
    radius: 1.1, maxDist: 3.6, realm: 'aboard', zone: 'hydroponics',
    label: 'ACTIVATE BOTANICAL MIST', action: 'MIST',
    onInteract: () => {
      life.triggerHydroMist();
      codex.markFlag('hydroMisted');
      sound.play('mist', { gain: 0.8 });
      screenMgr.markAllDirty();
      ui.showToast('HYDROPONICS BAY', 'Nutrient mist sprayers engaged · humidity rising to 88%');
    },
  });

  // 16. EVA Bay Airlock Hatch (Deck 02)
  interactables.add({
    id: 'evaHatch',
    pos: new THREE.Vector3(ORBIT.x + 8.6, ORBIT.y + DECK.lower + 1.5, ORBIT.z + 3.7),
    radius: 1.1, maxDist: 3.4, realm: 'aboard', zone: 'evaBay',
    label: 'SUIT UP · BEGIN SPACEWALK', action: 'EVA',
    onInteract: () => {
      sound.play('knock', { gain: 0.8 });
      ui.showToast('EVA AIRLOCK', 'Exterior vacuum 0.00 kPa · suit charged · five hull sensor nodes await recalibration');
      beginEva();
    },
  });

  // 16b. Spacewalk: the exterior hatch and the five hull sensor nodes
  interactables.add({
    id: 'evaReturn',
    pos: eva.hatchWorld,
    radius: 1.8, maxDist: 7, modes: ['eva'],
    label: 'RE-ENTER AIRLOCK', action: 'AIRLOCK',
    onInteract: () => endEva(),
  });
  for (const node of eva.nodes) {
    interactables.add({
      id: `hullNode:${node.id}`,
      pos: node.world,
      radius: 1.5, maxDist: 6.5, modes: ['eva'],
      enabled: () => !node.done,
      label: `RECALIBRATE SENSOR · ${node.name.toUpperCase()}`, action: 'ALIGN',
      onInteract: () => {
        if (!codex.calibrateHullNode(node.id, node.name, HULL_NODE_IDS.length)) return;
        eva.setDone(codex.hullNodes);
        sound.play('scan', { gain: 0.85 });
        sound.play('chime', { gain: 0.6, pitch: 0.9 + codex.hullNodes.size * 0.08 });
        screenMgr.markAllDirty();
        if (codex.hullNodes.size >= HULL_NODE_IDS.length) {
          sound.play('goalScore', { gain: 0.9 });
          ui.showToast('HULL SURVEY COMPLETE', 'All five sensor nodes aligned · head back to the airlock', 'amber');
        }
      },
    });
  }

  // 17. Survey Lab Crystal Harmonic Synth Console (opens playable 5-crystal synth & tuner!)
  interactables.add({
    id: 'labSynth',
    pos: new THREE.Vector3(ORBIT.x + 19.45, ORBIT.y + 1.15, ORBIT.z - 2.05),
    radius: 1.0, maxDist: 3.4, realm: 'aboard', zone: 'surveyLab',
    label: 'OPEN CRYSTAL HARMONIC SYNTH', action: 'TUNE',
    onInteract: () => {
      sound.play('chime', { gain: 0.7, pitch: 1.2 });
      ui.toggleSynth(true);
    },
  });

  // 18. Playable Harmonic Grav-Orbs (Kestrel Bay, Shearwater Concourse & Mining Camp 04)
  for (const orb of orbs.orbs) {
    interactables.add({
      id: orb.id,
      pos: () => orb.worldPos,
      radius: 0.9, maxDist: 4.5, realm: orb.realm, zone: orb.realm === 'aboard' ? orb.zone : undefined,
      label: 'LAUNCH HARMONIC GRAV-ORB', action: 'KICK',
      onInteract: () => {
        camera.getWorldDirection(_camFwd);
        orbs.kick(orb.id, _camFwd, 9.6);
      },
    });
  }

  // 18c. Serath Signal Bell (Hangar Bay — strikes the next unrung species first)
  interactables.add({
    id: 'signalBell',
    pos: () => bell.worldPos,
    radius: 1.25, maxDist: 3.6, realm: 'aboard', zone: 'hangar',
    label: 'RING THE SERATH SIGNAL BELL', action: 'RING',
    onInteract: () => {
      // Next unrung species first, then melody on re-ring (the codex tracks
      // the five species, not the order or count).
      const missing = [0, 1, 2, 3, 4].filter((i) => !codex.resonance.has(i));
      const species = missing.length ? missing[0] : codex.bellStrikes % 5;
      const res = codex.recordBellRing(species);
      sound?.play('bell', { gain: 0.95, freq: CRYSTAL_HZ[species] });
      bell.ring(species);
      bell.setRungs(codex.resonance);
      screenMgr.markAllDirty();
      ui.showToast(
        res.isNew ? 'SIGNAL BELL — NEW SPECIES!' : 'SIGNAL BELL',
        `${CRYSTAL_TYPES[species].name.toUpperCase()} · ${res.count}/5 species · ${res.strikes} strike${res.strikes === 1 ? '' : 's'}${res.count >= 5 ? ' · CARILLON ✦' : ''}`,
        res.isNew ? 'cyan' : 'amber',
      );
    },
  });

  // 19. Surface Rover Boarding (Apron & Serath frontier)
  const _roverPos = new THREE.Vector3();
  interactables.add({
    id: 'roverBoard',
    pos: () => rover.group.localToWorld(_roverPos.set(0.4, 1.55, 0)),
    radius: 2.8, maxDist: 6.5, minDot: 0.72, realm: 'surface', modes: ['walk'],
    key: 'E',
    label: 'BOARD & DRIVE ROVER', action: 'ENTER',
    onInteract: () => enterRover(),
  });

  // 20. Ibis-7 Shuttle Boarding Hatch (exterior starboard ramp / doorway)
  const _hatchPos = new THREE.Vector3();
  interactables.add({
    id: 'shuttleHatch',
    pos: () => ship.group.localToWorld(_hatchPos.set(1.3, 1.35, 3.6)),
    radius: 3.4, maxDist: 9.0, minDot: 0.65, modes: ['walk'],
    enabled: () => Boolean(ship?.group?.visible && controls && !inShip() && Math.abs(controls.pos.y - ship.group.position.y) < 10),
    key: 'E',
    label: 'BOARD IBIS-7 SHUTTLE', action: 'BOARD',
    onInteract: () => {
      sound.play('door', { gain: 0.7 });
      boardShip();
      ui.flash('Aboard Ibis-7 · walk into the cockpit ahead and press E or F to pilot');
    },
  });

  // 21. Ibis-7 Shuttle Cockpit Pilot Controls (inside cabin / cockpit)
  const _pilotPos = new THREE.Vector3();
  interactables.add({
    id: 'shuttlePilot',
    pos: () => ship.group.localToWorld(_pilotPos.set(7.1, 1.45, 0)),
    radius: 2.5, maxDist: 6.0, minDot: 0.65, modes: ['walk'],
    enabled: () => Boolean(ship?.group?.visible && controls && inShip() && Math.abs(controls.pos.y - ship.group.position.y) < 10),
    key: 'E',
    get label() { return gamepad?.active ? 'PILOT IBIS-7 SHUTTLE (OR Y)' : 'PILOT IBIS-7 SHUTTLE (OR F)'; }, action: 'SEAT',
    onInteract: () => takeControls(),
  });
}

async function build() {
  codex = new Codex();
  codex.persist = !speedrunActive;
  missions = new MissionManager(codex, {
    onChapterComplete: (ch) => {
      sound?.play('chapterComplete', { gain: 0.85 });
      ui?.showToast(`CHAPTER ${ch.num} COMPLETE`, `${ch.title} — next objective updated`, 'amber');
    },
    onFinaleReady: () => {
      ui?.showToast('FINALE UNLOCKED', 'Head to the Shearwater Bridge Astrogation Table to initiate Harmonic Dawn!', 'amber');
    },
  });
  ui = new UI(settings, {
    onChange: (k, v) => { userSet.add(k); apply(k, v); },
    onGo: goTo,
    onOutside: toggleOutsideView,
    onScanPulse: triggerRadarPulse,
    onHintExpire: () => ui.setHint(hintText()),
    onModalChange: (open) => {
      if (controls && !fade) {
        controls.frozen = open;
        if (open) controls.resetInput();
      }
    },
    onReplayFinale: () => {
      ui.toggleFinale(false);
      triggerHarmonicDawn({ showModal: false });
    },
    onCodexToggle: (open) => {
      if (open) refreshProgress();
    },
    onHelpOpen: () => renderHelpState(),
    onPinWaypoint: (wpId) => {
      codex.pinnedWaypoint = wpId;
      refreshProgress();
      const wp = controls ? getWaypoints().find((w) => w.id === wpId) : null;
      ui.showToast('WAYPOINT PINNED', `Follow ◆ ${wp?.label || wpId.toUpperCase()} on your top compass`, 'amber');
    },
    onJump: () => {
      if (controls.mode === 'drive') leaveVehicle();
      else controls.jump();
    },
    onLamp: () => toggleHelmetLamp(),
    onClimb: (on) => { if (controls) controls.touchClimb = on; },
    onDescend: (on) => { if (controls) controls.touchDescend = on; },
    onHurry: (on) => { if (controls) controls.hurry = on; },
    onResetPos: () => goTo('bay'),
    onCapture: () => capturePhoto(),
    onResetAll: () => {
      if (fade) return;
      Object.assign(settings, DEFAULTS);
      persisted.sun = DEFAULTS.sun;
      persisted.resolution = DEFAULTS.resolution;
      clearSettings();
      resetExpedition();
      userSet.clear();
      ui.sync();
      if (controls.mode === 'drive' || controls.mode === 'fly') controls.setMode('walk');
      if (controls.mode === 'sit') controls.standUp();
      for (const k of Object.keys(DEFAULTS)) apply(k, settings[k]);
      if (controls.pos.y > ABOARD_AT) goTo('bay');
      else controls.reset();
    },
  });

  menu = new Menu({
    onStart: startExpedition,
    onResume: () => setPaused(false),
    onSettings: () => { menu.showPause(false); ui.togglePanel(true); },
    onCodex: () => { menu.showPause(false); ui.setCodexTab('missions'); ui.toggleCodex(true); },
    onBay: () => { menu.showPause(false); canvas.focus(); goTo('bay'); },
    onTitle: () => { menu.showPause(false); openTitle(); },
    onChange: () => ui._notifyModal(),
  });

  codex.onNotify = (kicker, body) => {
    const isMilestone = kicker.includes('MILESTONE');
    // Milestone toasts are surveys' biggest rewards — give them their own fanfare
    // rather than falling back to silence (chapters get chapterComplete separately).
    if (isMilestone) sound?.play('milestone', { gain: 0.85 });
    ui.showToast(kicker, body, isMilestone ? 'amber' : 'default');
  };
  codex.onChange = () => refreshProgress();
  // Another tab rewrote or erased the codex (Codex.reload ran): adopt its
  // chapters silently, re-sync the world's mirrors of the codex and refresh the
  // title's Continue summary; onChange then refreshes the HUD and Codex panel.
  // An erase means a new expedition began elsewhere: removing an already absent
  // SAVE_KEY fires no storage event, so stop saving this tab's stale spot here too.
  codex.onReload = ({ erased }) => {
    if (erased && !speedrunActive) saveClearedExternally = true;
    missions.syncFromCodex();
    eva?.setDone(codex.hullNodes);
    bell?.setRungs(codex.resonance);
    screenMgr?.markAllDirty();
    if (menu?.titleOpen) menu.updateTitleSave(titleSummary());
  };

  progress(0.05, 'Warming up the renderer…');
  await nextFrame();
  if (faulted) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: params.get('nomsaa') !== '1', powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd3c2ec, 180, 820);
  camera = new THREE.PerspectiveCamera(settings.fov, 1, parseFloat(params.get('near')) || 0.1, 2600);
  camera.layers.enable(1);

  progress(0.14, 'Mixing violet pigments & live displays…');
  await nextFrame();
  if (faulted) return;
  toon = new Toon({ stock: params.get('stocktoon') === '1' });
  mats = createMaterials(toon);
  screenMgr = new ScreenManager({ maxRedrawsPerSec: 4 });
  screens = createWorldScreens(screenMgr, ZONES);

  progress(0.24, 'Assembling the observation bay…');
  await nextFrame();
  if (faulted) return;
  stationLights = new THREE.Group();
  scene.add(stationLights);
  const rb = new Builder();
  room = buildRoom(scene, { builder: rb, mats, rng: rng(1337), lights: stationLights, screens });
  roomGroup = rb.finish(scene);

  progress(0.35, 'Running the hallway and pod…');
  await nextFrame();
  if (faulted) return;
  const hb = new Builder();
  buildHallway(scene, { builder: hb, mats, rng: rng(99), lights: stationLights });
  pod = buildPod(scene, { builder: hb, mats, rng: rng(777), lights: stationLights, screens });
  hallGroup = hb.finish(scene);

  progress(0.46, 'Fuelling the Ibis-7 shuttle and rover…');
  await nextFrame();
  if (faulted) return;
  ship = buildShip(scene, { builder: new Builder(), mats, rng: rng(2024), screens }, new THREE.Vector3(PAD.x, PAD.top + 1.3, PAD.z));
  roverParts = buildRover(scene, mats, new THREE.Vector3(8, -2.25, -22));
  const exhaustGeo = new THREE.ConeGeometry(0.7, 4, 10);
  exhaustGeo.rotateZ(Math.PI / 2);
  for (const z of [-1.7, 1.7]) {
    const e = new THREE.Mesh(exhaustGeo, new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.78, fog: false }));
    e.position.set(-12.6, 1.8, z);
    e.layers.set(1);
    ship.group.add(e);
    exhaust.push(e);
  }

  progress(0.58, 'Raising the mesas and crystal fields…');
  await nextFrame();
  if (faulted) return;
  const props = new Builder();
  outside = buildOutside(scene, { mats, rng: rng(4242), props });
  propsGroup = props.finish(scene);
  outside.skyRig.add(buildStars(rng(55)));

  progress(0.68, 'Scattering the asteroid belt…');
  await nextFrame();
  if (faulted) return;
  space = buildSpace(scene, { mats, rng: rng(9001), floor: SPACE_AT + 180, ceiling: SPACE_AT + 700 });

  progress(0.78, 'Constructing the two-deck Shearwater…');
  await nextFrame();
  if (faulted) return;
  starship = buildStarship(scene, { mats, rng: rng(4040), screens }, ORBIT);
  orbitBackdrop = buildOrbitBackdrop(rng(73));
  outside.skyRig.add(orbitBackdrop);

  progress(0.86, 'Waking drones, toys & cosmic atmosphere…');
  await nextFrame();
  if (faulted) return;
  interactables = new Interactables(scene);
  life = new LivingWorld(scene, { mats, outside, pod, starship, skyRig: outside.skyRig, rng: rng(8080) });
  orbs = new GravOrbSystem(scene, starship.interior, {
    mats,
    // Mining Camp 04's clear apron region — an extra Striker toy outside the station.
    camp: { x: outside.camp.x, y: outside.camp.y, z: outside.camp.z },
    groundHeight,
    onBounce: (o, vol) => sound?.play('orbBounce', { at: o.worldPos, gain: 0.55 * vol, pitch: 0.9 + Math.random() * 0.25 }),
    onScore: (orb, streak, golden) => {
      const res = codex.recordOrbGoal(streak, golden);
      // A golden bonus window — the break in the chain earned a triple-point
      // goal. Its own fanfare and toast, in place of the goal/cascade/dynasty
      // rewards (and it is a distinct record, not a long streak).
      if (golden) {
        sound?.play('solar', { gain: 0.95, pitch: 1 + Math.min(Math.max(0, streak - 1) * 0.03, 0.25) });
        ui.showToast('GOLDEN GOAL!', `Triple-point bonus · Score ${res.score} · Best ${res.best} · Golden ×${codex.goldenGoals}${res.isBest ? ' · NEW BEST!' : ''}`, 'amber');
        return;
      }
      // A long streak earns its own distinct cascade fanfare (brighter the longer
      // the chain) in place of the quick goalScore arpeggio.
      if (streak >= 6) {
        sound?.play('dynasty', { gain: 0.95, pitch: 1 + Math.min((streak - 6) * 0.05, 0.35) });
        ui.showToast(`GRAV-ORB DYNASTY ×${streak}!`, `Score ${res.score} · Personal Best: ${res.best} · Best Streak: ×${res.bestStreak}`, 'cyan');
      } else if (streak >= 3) {
        sound?.play('streak', { gain: 0.9, pitch: 1 + Math.min((streak - 3) * 0.06, 0.4) });
        ui.showToast(`GRAV-ORB STREAK ×${streak}!`, `Score ${res.score} · Personal Best: ${res.best} · Best Streak: ×${res.bestStreak}`, 'cyan');
      } else if (res.isBest) {
        // A plain goal that sets a new best score — the orb's own record moment,
        // in place of the quick goalScore arpeggio.
        sound?.play('orbBest', { gain: 0.9, pitch: 1 + Math.min((streak - 1) * 0.05, 0.35) });
        const streakBit = streak >= 2 ? ` · Streak ×${streak}` : '';
        ui.showToast('NEW GRAV-ORB RECORD!', `Score ${res.score} · Personal Best: ${res.best}${streakBit}${res.bestStreak > 1 ? ` · Best Streak: ×${res.bestStreak}` : ''}`, 'cyan');
      } else {
        sound?.play('goalScore', { gain: 0.9, pitch: 1 + Math.min((streak - 1) * 0.05, 0.35) });
        const streakBit = streak >= 2 ? ` · Streak ×${streak}` : '';
        ui.showToast('GRAV-ORB GOAL!', `Score ${res.score} · Personal Best: ${res.best}${streakBit}${res.bestStreak > 1 ? ` · Best Streak: ×${res.bestStreak}` : ''}`, 'amber');
      }
    },
  });
  circuit = new RoverCircuit(scene, groundHeight, {
    onGate: (idx, total, isStart) => {
      sound?.play('gate', { gain: 0.75, pitch: 0.9 + idx * 0.1 });
      if (isStart) ui.showToast('ROVER CIRCUIT STARTED', `Race through all ${total} glowing apron gates!`, 'cyan');
    },
    onLapComplete: (sec) => {
      const res = codex.recordRoverLap(sec);
      circuit.bestSec = res.best;
      // A medal ceremony — the first lap to earn a tier — is the headliner:
      // it replaces the record fanfare and is its own toast. Ordinary record
      // laps keep the sparkling new-record fanfare; a plain completed lap keeps
      // the quick goal cue.
      if (res.isNewMedal && res.medal) {
        sound?.play('medal', { gain: 0.95, pitch: res.medal.id === 'gold' ? 1.25 : res.medal.id === 'silver' ? 1.1 : 1.0 });
        ui.showToast(
          `NEW CIRCUIT MEDAL — ${res.medal.label}!`,
          `Lap time ${sec.toFixed(2)}s · Best: ${res.best.toFixed(2)}s`,
          'cyan',
        );
        return;
      }
      const medalBit = res.medal ? ` · ${res.medal.label}` : '';
      if (res.isBest) sound?.play('newRecord', { gain: 0.9 });
      else sound?.play('goalScore', { gain: 0.95 });
      ui.showToast(
        res.isBest ? 'NEW ROVER CIRCUIT RECORD!' : 'ROVER CIRCUIT COMPLETE',
        `Lap time ${sec.toFixed(2)}s · Best: ${res.best.toFixed(2)}s${medalBit}`,
        'amber',
      );
    },
  });
  // Carry the persisted best lap into the circuit, so the HUD shows the target
  // time and its medal before the first lap of an expedition is ever run.
  circuit.bestSec = codex.roverBestSec ?? null;
  echoShards = new EchoShardSystem(scene, {
    onCollect: (shard) => {
      const res = codex.recordEchoShard(shard.id);
      if (!res.isNew) return;
      sound?.play('shard', { gain: 0.9, freq: CRYSTAL_HZ[shard.speciesIdx % CRYSTAL_HZ.length] });
      ui.showToast(
        'ECHO SHARD RECOVERED',
        `${CRYSTAL_TYPES[shard.speciesIdx % CRYSTAL_TYPES.length].name} · ${res.count}/5 recovered${res.count === 5 ? ' · BELT SWEPT CLEAN!' : ''}`,
        'cyan',
      );
    },
  });
  // Serath Signal Bell — interactive glass bell in the Hangar Bay (Deck 02).
  bell = new SignalBell(starship.interior, { origin: ORBIT, mats });

  finale = new HarmonicFinale(scene, outside.skyRig);

  progress(0.91, 'Inking the outlines…');
  await nextFrame();
  if (faulted) return;
  post = new ToonPost(renderer, scene, camera, { samples: params.get('nomsaa') === '1' ? 0 : 4, stencil: params.get('depth') === '24' });

  progress(0.95, 'Tuning the acoustics…');
  await nextFrame();
  if (faulted) return;
  sound = new Sound();
  sound.registerZones(ZONES);
  sound.prepare();
  synth = new HarmonicSynth({
    sound,
    codex,
    onCalibrated: () => {
      screenMgr.markAllDirty();
      refreshProgress();
      ui.showToast('CHOIR CALIBRATION COMPLETE', 'Harmonic Array locked at 100% — Serath resonance ready!', 'amber');
    },
    onState: (ev) => ui.updateSynthUI(ev),
  });
  ui.bindSynth(synth);
  if (codex.finaleCompleted) {
    finale.ignite();
    starship.setHarmonicDawn(true);
    sound.setFinale?.(true);
  }

  const hw = ROOM.W / 2, hd = ROOM.D / 2;
  controls = new Controls(camera, canvas, {
    allowed: [
      ...starship.allowed,
      ...ship.allowed,
      ...room.outdoor.allowed.map((r) => ({ ...r, indoor: true })),
      { x: PAD.x, z: PAD.z, r: PAD.r - 0.3, y: PAD.top, zone: 'outdoors', surface: 'pad' },
      { x0: -hw + 0.45, x1: hw - 0.45, z0: -hd + 0.45, z1: hd - 0.45, y: 0, indoor: true, zone: 'bay', surface: 'deck' },
      { x0: HALL.x0 - 0.8, x1: -hw + 0.9, z0: HALL.z0 + 0.4, z1: HALL.z1 - 0.4, y: 0, indoor: true, zone: 'hallway', surface: 'deck' },
      { ...pod.allowed, y: 0, indoor: true, zone: 'pod', surface: 'deck' },
      { x0: -73, x1: 41, z0: -45, z1: 29, y: -2.75, zone: 'outdoors', surface: 'dust' },
      { x: outside.camp.x, z: outside.camp.z, r: 22, y: (x, z) => groundHeight(x, z), zone: 'miningCamp', surface: 'pad' },
      { all: true, y: (x, z) => groundHeight(x, z), zone: 'outdoors', surface: 'dust' },
    ],
    obstacles: [...room.obstacles, ...pod.obstacles, ...ship.obstacles, ...starship.obstacles, roverParts.obstacle, ...room.outdoor.obstacles, ...stationExterior(hw, hd), ...outside.blockers, ...(bell ? [bell.obstacle] : [])],
    start: { pos: new THREE.Vector3(0, 0, 5.5), yaw: 0, pitch: 0 },
    gaze: { pos: new THREE.Vector3(0, 0, -5.4), yaw: 0, pitch: 0.02 },
    cinematic: CINEMATIC,
    spaceAt: SPACE_AT,
    outsideCenter: starship.center,
  });
  eva = new EvaSystem(starship, { mats, origin: ORBIT, hatchLocal: { x: 8.6, y: DECK.lower + 1.5, z: 4.55 }, scene });
  eva.setDone(codex.hullNodes);
  // Restore the rest of the persisted world state: recovered echo shards, the
  // signal bell tally, the held landmarks and the recovered relay beacon.
  echoShards.setCollected(codex.echoShards);
  bell.setRungs(codex.resonance);
  if (codex.milestones.has('ridge')) outside.beacon?.hold?.(true);
  if (codex.milestones.has('spire')) outside.spire?.hold?.(true);
  if (codex.milestones.has('lens')) outside.lens?.hold?.(true);
  if (codex.milestones.has('hollow')) outside.hollow?.hold?.(true);
  if (codex.logs.has('relay')) setRelayRecovered(true);
  controls.eva = eva;
  controls.onStateChange = () => {
    ui.setHint(hintText());
    ui.setMode(controls.mode);
  };
  controls.onJoystick = (kind, x, y, dx, dy) => ui.joystickEvent(kind, x, y, dx, dy);
  controls.onStep = (surface, kind, opts) => sound.playFootstep(surface, kind, opts);

  const world = {
    floorAt: (x, z, near) => controls.floorAt(x, z, { vehicle: true, near }),
    free: (x, z, m, skip) => controls.free(x, z, m, skip),
  };
  rover = new Rover(roverParts.group, roverParts.wheels, world, { headlightGroup: roverParts.headlights });
  shuttle = new Shuttle(ship.group, world, {
    asteroids: space.asteroids,
    bumpers: starship.bumpers,
    docking: starship.docking,
    spaceAt: SPACE_AT,
    maxAlt: ORBIT.y + 450,
    spotlightGroup: ship.spotlight,
    onDockEvent: (ev) => {
      if (ev === 'dockStart') {
        starship.setDockOpen(true);
        sound.play('dock', { gain: 0.9 });
        ui.flash('Docking autopilot engaged · lowering mag-field barrier…');
      } else if (ev === 'dockComplete') {
        starship.setDockOpen(false);
        sound.play('landing', { gain: 1.0 });
        codex.unlockMilestone('dock');
        screenMgr.markAllDirty();
        ui.showToast('DOCKED · SHEARWATER FLIGHT DECK', 'Press F to disembark and walk aboard Deck 02!');
      } else if (ev === 'undockStart') {
        starship.setDockOpen(true);
        sound.play('dock', { gain: 0.85 });
        sound.play('liftoff', { gain: 0.9 });
      } else if (ev === 'undockComplete') {
        starship.setDockOpen(false);
        ui.flash('Cleared Flight Deck · full flight controls restored');
      }
      ui.setHint(hintText());
    },
  });

  registerWorldInteractables();

  gamepad = new GamepadInput({
    controls,
    menu,
    ui,
    onPause: setPaused,
    arcade: (...args) => {
      if (!menu.titleOpen || skyRun.mode === 'title') return false;
      skyRun.gamepad(...args);
      return true;
    },
    onActive: (on) => {
      ui.padPrompts = on;
      document.body.classList.toggle('pad-active', on);
      ui.setHint(hintText());
    },
  });

  // Esc pauses. With the mouse captured the browser swallows Esc and only
  // releases the pointer, so losing the capture pauses too.
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat || faulted || contextLost || !menu || menu.titleOpen) return;
    if (menu.pauseOpen) { setPaused(false); return; }
    if (ui.hasOpenModal() || controls.mode === 'outside' || fade) return;
    if (ui.photoMode) { ui.togglePhotoMode(false); return; }
    if (!ui.panel.hidden) { ui.togglePanel(false); return; }
    setPaused(true);
  }, true);
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (wasLocked && !locked && stage === 'running' && !fade && !ui.hasOpenModal()
      && (controls.mode === 'walk' || controls.mode === 'sit' || controls.mode === 'eva' || controls.mode === 'fly')) {
      if (ui.photoMode) ui.togglePhotoMode(false);
      else setPaused(true);
    }
    wasLocked = locked;
  });
  document.getElementById('pauseBtn')?.addEventListener('click', () => {
    if (ui.hasOpenModal() || fade) return;
    setPaused(true);
  });
  // Another tab erased the saved spot (New expedition / Reset all): do not write
  // this tab's stale coordinates back on hide or close. Input here clears it.
  window.addEventListener('storage', (e) => {
    if (speedrunActive || (e.key !== SAVE_KEY && e.key !== null)) return;
    if (e.newValue === null) saveClearedExternally = true;
    if (menu?.titleOpen) menu.updateTitleSave(titleSummary());
  });
  const resumeSaving = () => { saveClearedExternally = false; };
  window.addEventListener('keydown', resumeSaving, true);
  window.addEventListener('pointerdown', resumeSaving, true);
  window.addEventListener('pagehide', savePosition);
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePosition(); });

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
    if (ui.hasOpenModal()) return;
    if (e.code === 'KeyE' && !e.repeat) {
      if (controls.mode === 'sit') { controls.standUp(); return; }
      if (interactables.active) { interactables.triggerActive(); return; }
      toggleVehicle('rover');
    }
    if (e.code === 'KeyG' && !e.repeat) catchMeteor();
    if (e.code === 'KeyF' && !e.repeat) {
      if (controls.mode === 'eva') endEva();
      else toggleVehicle('ship');
    }
    if (e.code === 'KeyQ' && !e.repeat) triggerRadarPulse();
    if (e.code === 'KeyL' && !e.repeat) {
      if (controls.mode === 'drive') {
        const on = rover.toggleHeadlights();
        sound.play('chime', { gain: 0.5, pitch: on ? 1.2 : 0.8 });
        ui.flash(on ? 'Rover headlights ON' : 'Rover headlights OFF');
      } else if (controls.mode === 'fly') {
        const on = shuttle.toggleSpotlight();
        sound.play('chime', { gain: 0.5, pitch: on ? 1.2 : 0.8 });
        ui.flash(on ? 'Ibis-7 spotlight ON' : 'Ibis-7 spotlight OFF');
      } else if (controls.mode === 'eva') {
        toggleHelmetLamp();
      }
    }
    if (e.code === 'KeyV' && controls.mode === 'fly' && !e.repeat) { shuttle.cockpit = !shuttle.cockpit; shuttle.cam.reset(); }
    if (e.code === 'KeyO' && !e.repeat) toggleOutsideView();
    if (e.code === 'Escape' && !e.repeat && controls.mode === 'outside') toggleOutsideView();
    if (e.code === 'KeyT' && !e.repeat) {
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
  refreshProgress();
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  // Precompile aboard, orbital flight and surface light configs against ToonPost's
  // render targets (not the canvas) so cached programs match live frames.
  camera.position.copy(starship.arrival.pos);
  camera.rotation.set(-0.4, starship.arrival.yaw, 0, 'YXZ');
  camera.updateMatrixWorld(true);
  outside.skyRig.position.copy(camera.position);
  outside.setSpace(1);
  setRealm(camera.position.y);
  post.compile();

  // Precompile orbital flight with shuttle visible at y = 2400
  const savedShipVis = ship.group.visible;
  ship.group.visible = true;
  camera.position.set(0, 2400, 60);
  camera.lookAt(0, ORBIT.y, 0);
  camera.updateMatrixWorld(true);
  post.compile();
  ship.group.visible = savedShipVis;

  outside.setSpace(0);
  controls.update(0);
  outside.skyRig.position.copy(camera.position);
  setRealm(camera.position.y);
  post.compile();
  renderer.setRenderTarget(null);

  speedrunCtx = () => ({
    scene, mats, screens,
    controls, camera, starship, room, pod, ship, rover, shuttle, sound,
    outside, space, orbitBackdrop, interactables, life, codex, ui, settings, groundHeight,
    missions, orbs, circuit, finale, synth, echoShards, bell, eva, beginEva, endEva, triggerHarmonicDawn,
    goTo, actionFor, triggerRadarPulse, toggleOutsideView, leaveVehicle,
    capturePhoto, getPhotoCount: () => photoCount,
    resetExpedition,
    setRealm,
    tickWorld: (dt) => {
      simTime += dt;
      stepSimulation(dt, dt, simTime);
    },
    isFading: () => Boolean(fade),
    stopLoop: () => stopLoop(),
    restartLoop: () => scheduleLoop(),
  });

  if (params.get('debug') === '1') {
    window.__lilac = {
      get skyRun() { return skyRun; }, controls, renderer, scene, camera, settings, mats, toon, post, outside, space, orbitBackdrop, THREE,
      rover, shuttle, ship, starship, pod, sound, codex, screens, interactables, life,
      missions, orbs, circuit, finale, synth, echoShards, bell, ui, menu, gamepad, eva, setPaused, openTitle, beginEva, endEva,
      goTo, actionFor, triggerRadarPulse, toggleOutsideView, leaveVehicle, triggerHarmonicDawn,
      capturePhoto, getPhotoCount: () => photoCount, resetExpedition,
      runSpeedrun: async (opts = {}) => {
        const was = speedrunActive;
        speedrunActive = true;
        codex.persist = false;
        try {
          const m = await import('./speedrun.js');
          return await m.runSpeedrun(speedrunCtx(), opts);
        } finally {
          speedrunActive = was;
          codex.persist = !was;
        }
      },
    };
  }
  progress(1, 'Ready');
  await nextFrame();
  if (faulted) return;
  stage = 'running';
  last = performance.now();
  simTime = last / 1000;
  // Open the title (and any #/sky route) before the first frame: with the title
  // up, loop() renders Sky Run instead of stepping the expedition, so a cold
  // load never logs the bay zone or writes the codex before the player starts.
  if (wantsInitialTitle() && !contextLost) openInitialTitle();
  loop(last);
  if (!faulted && !contextLost) finalizeStartup();
}

// Automated runs and debug sessions go straight into the world; ?title=1 forces the title.
function wantsInitialTitle() {
  const wantTitle = params.get('title');
  return wantTitle === '1' || (wantTitle !== '0' && !srMode && params.get('debug') !== '1');
}

function openInitialTitle() {
  openTitle({ initial: true });
  skyRun?.route();
}

// One-shot post-build setup; deferred to webglcontextrestored if the context was lost mid-build.
function finalizeStartup() {
  if (startupFinalized) return;
  startupFinalized = true;
  ui.finishLoading();
  // A context lost mid-build skipped the early title in build(): open it now,
  // before the loop restored alongside this call draws its first frame.
  const showTitle = wantsInitialTitle();
  if (showTitle && !menu.titleOpen) openInitialTitle();
  if (!menu.titleOpen) canvas.focus(); // the title focuses its own first button
  if (srMode === '1' || srMode === 'fast') {
    import('./speedrun.js').then((m) => m.runSpeedrun(speedrunCtx(), { fast: srMode === 'fast', overlay: true }));
  }
  if (params.get('title') === '0' && !srMode && params.get('debug') !== '1' && controls.mode === 'walk') {
    // Skipping the title must not discard the saved spot: restore it as Continue would.
    const saved = loadPosition();
    if (saved) controls.teleport(saved.pos, saved.yaw, saved.pitch);
  }
  if (showTitle) {
    // Arcade links (#/sky, #/sky/<course>) and Back/Forward drive Sky Run.
    // A Sky Run address opens the title from the expedition too.
    const followRoute = () => {
      if (!menu.titleOpen) {
        if (parseSkyRoute(location.hash) === null) return;
        if (menu.pauseOpen) menu.showPause(false);
        openTitle();
      }
      if (menu.titleOpen) skyRun.route();
    };
    addEventListener('popstate', followRoute);
    addEventListener('hashchange', followRoute);
  }
  registerServiceWorker();
}

// Offline play: once the world has loaded, hand the worker the list of files it took.
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || params.get('nosw') === '1' || params.get('debug') === '1') return;
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then((reg) => {
    const urls = [location.href.split('#')[0], ...performance.getEntriesByType('resource').map((e) => e.name)];
    reg.active?.postMessage({ precache: [...new Set(urls.filter((u) => u.startsWith(location.origin)))] });
  }).catch(() => { /* offline support is optional */ });
}

let lastLanded = true;
let last = performance.now(), simTime = last / 1000, fpsAcc = 0, fpsFrames = 0, qualityAcc = 0, qualityFrames = 0, qualityChecks = 0, hudAcc = 0;
const motePos = [];
const darkSky = new THREE.Color(0x0b0914);
const fogColor = new THREE.Color();
const _camFwd = new THREE.Vector3();
const _navV = new THREE.Vector3();
const _starHead = new THREE.Vector3();
const _starDir = new THREE.Vector3();
const STARCATCH_CONE = 0.23; // ~13 deg — a reticle near the comet head catches it
let navPingedUntil = 0;

// Orbital targets the pilot can steer toward: the relay until its telemetry is
// recovered, the Shearwater dock, and any pinned space waypoint.
function orbitalTargets() {
  const out = [];
  if (!codex.milestones.has('relay')) out.push({ id: 'relay', name: 'RELAY KSO-R4', pos: space.relay.position, kind: 'crystal' });
  const openShard = echoShards?.nextOpen();
  if (openShard) out.push({ id: 'echo', name: 'ECHO SHARD', pos: openShard.pos, kind: 'crystal' });
  out.push({ id: 'shearwater', name: 'SHEARWATER DOCK', pos: starship.docking.corridorCenter, kind: 'poi' });
  return out;
}

function vertCue(dy) {
  if (Math.abs(dy) < 25) return 'level';
  return `${Math.round(Math.abs(dy))} m ${dy > 0 ? 'above' : 'below'}`;
}

// Guide through doorways, not straight through the walls. Explicit pins win
// over the chapter route. Hide the guide once an interaction takes focus.
const westDoor = new THREE.Vector3(HALL.x1, 1.6, POD.cz);
const airlock = new THREE.Vector3((AIRLOCK.x0 + AIRLOCK.x1) / 2, 1.6, AIRLOCK.zOut);
const table = new THREE.Vector3(POD.cx, 1.8, POD.cz);
function surfaceGuide() {
  const { zone, mode, pos } = controls;
  if (!['walk', 'drive'].includes(mode) || pos.y > SPACE_AT || interactables.active) return null;
  const pin = codex.pinnedWaypoint;
  if (!pin && ui.missionCard.hidden) return null;
  const outsideBay = zone === 'hallway' || zone === 'pod';
  const indoors = outsideBay || zone === 'bay' || zone === 'airlock';
  const bay = { id: 'bay', name: 'OBSERVATION BAY', pos: westDoor };
  const task = nextTask;
  if (!pin && task === 't_drone') {
    if (outsideBay) return bay;
    const drone = life.drones.find(d => d.id === (indoors ? 'pip' : 'tern'));
    return { id: drone.id, name: drone.name, pos: drone.worldPos };
  }
  if (!pin && task === 't_holo') {
    if (!indoors) return { id: 'entry', name: 'RETURN TO BAY', pos: airlock };
    if (zone === 'bay' || zone === 'airlock') return { id: 'west', name: 'WEST HALL', pos: westDoor };
    return { id: 'table', name: 'HOLO TABLE', pos: table };
  }
  const id = pin || ({ t_out: 'outpost', t_mining: 'camp', t_well: 'camp', t_crystals: 'crystal', t_liftoff: 'shuttle' })[task];
  if (!id || id === 'shearwater' || id === 'relay') return null;
  if (outsideBay) return bay;
  if (indoors) return { id: 'exit', name: 'NORTH AIRLOCK', pos: airlock };
  if (mode === 'drive' && id === 'rover') return null;
  const wp = getWaypoints().find(w => w.id === id);
  if (!wp || wp.pos.y > SPACE_AT) return null;
  return { id, name: id === 'crystal' ? 'CRYSTAL' : wp.label, pos: wp.pos };
}

function updateNavMarkers(now) {
  if (fade || ui.hasOpenModal() || ui.photoMode || shuttle.autopilot) {
    ui.updateNavMarkers([]);
    return;
  }
  const orbital = controls.mode === 'fly' && shuttle.space > 0.35;
  const target = orbital ? null : surfaceGuide();
  if (!orbital && !target) { ui.updateNavMarkers([]); return; }
  const w = window.innerWidth, h = window.innerHeight;
  const from = orbital ? shuttle.group.position : controls.pos;
  const markers = [];
  for (const t of orbital ? orbitalTargets() : [target]) {
    const dist = from.distanceTo(t.pos);
    if (t.id === 'shearwater' && shuttle.inDockCorridor()) continue;
    if (!orbital && dist < 2) continue;
    const v = _navV.copy(t.pos).applyMatrix4(camera.matrixWorldInverse);
    const behind = v.z >= 0;
    v.z = Math.min(-.01, -Math.abs(v.z));
    v.applyMatrix4(camera.projectionMatrix);
    let nx = v.x, ny = v.y;
    if (behind && Math.abs(nx) < .1) nx = nx < 0 ? -.1 : .1;
    const margin = 0.88;
    const edge = behind || Math.abs(nx) > margin || Math.abs(ny) > margin;
    if (edge) {
      const k = margin / Math.max(Math.abs(nx), Math.abs(ny), 1e-4);
      nx *= k; ny *= k;
    }
    const x = (nx * 0.5 + 0.5) * w, y = (-ny * 0.5 + 0.5) * h;
    const pinned = codex.pinnedWaypoint === t.id;
    markers.push({
      id: t.id,
      x, y,
      edge,
      angle: Math.atan2(x - w / 2, -(y - h / 2)),
      kind: pinned ? 'pinned' : orbital ? t.kind : 'guide',
      pinged: now < navPingedUntil,
      label: `${t.name} · ${Math.round(dist)} m` + (orbital ? ` · ${vertCue(t.pos.y - from.y)}` : ''),
    });
  }
  ui.updateNavMarkers(markers);
}

function stepSimulation(dt, fadeDt, t) {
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
        controls.frozen = ui.hasOpenModal();
      }
    }
  }

  // Living day/night cycle if enabled
  if (settings.dayCycle) {
    dayPhase += dt * 0.055;
    const sunVal = 0.04 + 0.88 * (0.5 + 0.5 * Math.sin(dayPhase));
    settings.sun = Math.round(sunVal * 100) / 100;
    outside.setSun(sunVal);
    if (orbitBackdrop) orbitBackdrop.userData.uSunDir.value.copy(outside.sun.position).normalize();
  }

  controls.update(dt);
  const aboard = camera.position.y > ABOARD_AT;
  setRealm(camera.position.y);

  // Zone transitions & Codex discovery tracking
  if (controls.zone !== lastZoneId && !fade) {
    lastZoneId = controls.zone;
    codex.visitZone(controls.zone);
    const zt = ZONE_TITLES[controls.zone];
    if (zt) ui.setZoneBanner(zt.title, zt.sub);
  }

  // Flight milestones
  if (controls.mode === 'fly' && !shuttle.landed) {
    codex.unlockMilestone('liftoff');
    if (shuttle.group.position.y > SPACE_AT + 120) codex.unlockMilestone('orbit');
  }

  // Animated lamps, strobes, nozzles
  const pulse = 0.65 + 0.35 * Math.sin(t * 2.5);
  mats.redLamp.color.setRGB(1, 0.25 + 0.2 * pulse, 0.25 + 0.2 * pulse);
  mats.greenLamp.color.setRGB(0.3 + 0.2 * pulse, 1, 0.45);
  const strobePhase = (t % 1.6) / 1.6;
  const strobeOn = strobePhase < 0.08 || (strobePhase > 0.14 && strobePhase < 0.2);
  mats.strobeLamp.color.setRGB(strobeOn ? 1 : 0.14, strobeOn ? 1 : 0.15, strobeOn ? 1 : 0.2);
  const engPulse = 0.8 + 0.2 * Math.sin(t * 1.4);
  mats.engineGlow.color.setRGB(engPulse, 0.66 * engPulse, 0.39 * engPulse);

  // Automatic sliding doors (station & Shearwater Deck 01 + Deck 02!)
  const activeDoors = aboard ? starship.doors : room.doors;
  for (const dr of activeDoors) {
    const sameStorey = Math.abs(controls.pos.y - dr.center.y) < 2.2;
    const d = sameStorey ? Math.hypot(controls.pos.x - dr.center.x, controls.pos.z - dr.center.z) : Infinity;
    const wantOpen = d < 3.2;
    if (dr.open !== undefined && dr.open !== wantOpen) sound.play('door', { at: dr.worldPos || dr.mesh.position, gain: 0.7 });
    dr.open = wantOpen;
    dr.mesh.position.y = damp(dr.mesh.position.y, dr.baseY + (wantOpen ? dr.slide : 0), 6, dt);
  }

  // Update shuttle boarding ramp, landing gear & exhaust plumes in BOTH surface and orbital flight!
  ship.setDeployed(shuttle.gearOpen);
  for (const e of exhaust) {
    const s = shuttle.thrust * (0.8 + 0.25 * Math.sin(t * 40 + e.position.z));
    e.scale.set(Math.max(0.01, s), Math.max(0.01, s * 0.8), Math.max(0.01, s * 0.8));
    e.visible = s > 0.05;
  }

  // Update Shearwater (active whenever visible above SPACE_AT so chevrons/core animate on approach!)
  if (starship.group.visible) {
    starship.setDockChevronsVisible(controls.mode === 'fly' && !shuttle.docked);
    starship.update(dt, controls.pos, controls.zone, t);
  }

  if (orbitBackdrop.visible && orbitBackdrop.userData.planet) {
    orbitBackdrop.userData.planet.rotation.y += dt * 0.008;
  }
  if (!aboard) {
    if (outside.group.visible) {
      pod.holo.rotation.y = t * 0.25;
      pod.holo.position.y = 1.05 + Math.sin(t * 1.3) * 0.03;
      // Kestrel Bay's window dust only reads near the bay; skip the 360-vertex
      // trig loop and GPU upload anywhere else.
      const nearBay = Math.abs(controls.pos.x) < 24 && controls.pos.z > -26 && controls.pos.z < 20;
      outside.motes.visible = nearBay;
      if (nearBay) {
        const mp = outside.motes.geometry.attributes.position;
        if (!motePos.length) for (let i = 0; i < mp.count; i++) motePos.push(mp.getX(i), mp.getY(i), mp.getZ(i));
        for (let i = 0; i < mp.count; i++) {
          const ox = motePos[i * 3], oy = motePos[i * 3 + 1], oz = motePos[i * 3 + 2];
          mp.setXYZ(i, ox + Math.sin(t * 0.3 + i) * 0.25, oy + Math.sin(t * 0.5 + i * 1.7) * 0.18, oz + Math.cos(t * 0.27 + i * 0.6) * 0.25);
        }
        mp.needsUpdate = true;
      }
    }
    for (const a of space.asteroids) { a.rotation.x += a.userData.spin.x * dt; a.rotation.y += a.userData.spin.y * dt; a.rotation.z += a.userData.spin.z * dt; }

    // Derelict relay KSO-R4: the lamp blinks and the beacon ring breathes. A
    // frozen SOS reads as a crash, not a derelict — and the screens list R4 as
    // SOS until its black-box is recovered (the lamp then turns cyan and still
    // blinks, so the beacon keeps reading as a live signal).
    if (space.relay) {
      const ru = space.relay.userData;
      const rPulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      if (ru.lampMat) ru.lampMat.opacity = 0.25 + 0.75 * Math.pow(rPulse, 2.5);
      if (ru.beaconRing) {
        ru.beaconRing.material.opacity = 0.14 + rPulse * 0.3;
        ru.beaconRing.scale.setScalar(1 + rPulse * 0.35);
      }
    }
  }

  // Sky, twilight stars, and seamless curved planet transition into space
  outside.skyRig.position.copy(camera.position);
  const spaceMix = clamp((camera.position.y - SPACE_AT) / 250, 0, 1);
  const sm = spaceMix * spaceMix * (3 - 2 * spaceMix);
  outside.setSpace(sm);
  outside.setSurfaceFade(clamp((camera.position.y - 260) / 260, 0, 1));
  orbitBackdrop.userData.setOrbitView?.(
    clamp((camera.position.y - 180) / 240, 0, 1),
    clamp((camera.position.y - 240) / 1260, 0, 1),
  );
  const twilightStars = clamp((0.24 - settings.sun) / 0.22, 0, 1) * 0.72;
  outside.skyRig.children.forEach((c) => { if (c.isPoints) c.material.opacity = Math.max(sm, twilightStars); });

  fogColor.copy(outside.horizon).lerp(darkSky, sm);
  scene.fog.color.copy(fogColor);
  post.clearScene.copy(fogColor);
  scene.fog.near = lerp(180, 1200, sm);
  scene.fog.far = lerp(820, 4200, sm);

  // Living world update (drones, cosmic sky, mining rig, sparks, dust, orbital gates!)
  life.update(dt, t, {
    aboard,
    spaceMix: sm,
    sunHeight: settings.sun,
    rover,
    shuttle,
    visibleZones: starship.visibleZones,
    playerPos: controls.pos,
    groundY: groundHeight(controls.pos.x, controls.pos.z),
    surface: !aboard && (controls.zone === 'outdoors' || controls.zone === 'miningCamp'),
    zone: controls.zone,
    onGatePass: (gate) => {
      shuttle.boost();
      sound.play('gate', { gain: 0.9, pitch: 0.92 + gate.index * 0.08 });
      codex.passGate(gate.index);
      screenMgr.markAllDirty();
    },
    // Shooting-star wake: a soft falling glass shimmer when the sky fires a
    // meteor. Sealed Shearwater interiors get no cue — the sky is not visible
    // from inside the ship.
    onMeteor: () => {
      if (aboard) return;
      sound?.play('comet', { gain: 0.5 });
    },
  });

  const wasTaut = eva.taut;
  eva.update(dt, t, { active: controls.mode === 'eva', camera });
  if (controls.mode === 'eva' && !wasTaut && eva.taut) {
    sound.play('alert', { gain: 0.4, pitch: 0.9 });
  }

  // Playable toys & Grand Finale spectacle
  orbs.update(dt, t, { aboard, playerPos: controls.pos, playerVel: controls.vel, visibleZones: starship.visibleZones, paused: controls.frozen });
  circuit.update(dt, t, { aboard, mode: controls.mode, rover, paused: controls.frozen });
  echoShards.update(dt, t, { shuttle, aboard, spaceMix: sm });
  bell?.update(dt, t);
  // Surface landmarks are invisible (and unreachable) while aboard in orbit.
  if (outside.group.visible) {
    outside.beacon?.update?.(dt);
    outside.spire?.update?.(dt);
    outside.lens?.update?.(dt);
    outside.cavity?.update?.(dt, settings.sun);
    outside.windvane?.update?.(dt);
    // The Stillwater Lagoon breathes with proximity — the same derived contract
    // as the other landmarks: never stored, never reset — the rim veil at the
    // shore cup breathes toward the player.
    let lagoonShimmer = 0;
    if (outside?.lagoon?.dais && controls?.pos) {
      const d = Math.hypot(outside.lagoon.dais.x - controls.pos.x, outside.lagoon.dais.z - controls.pos.z);
      lagoonShimmer = clamp(1 - d / 34, 0, 1);
    }
    outside.lagoon?.update?.(dt, t, lagoonShimmer);
    outside.hollow?.update?.(dt);
    // The Driftstones shimmer with proximity — a derived state from the circle's
    // distance, like the vane and the lagoon: never stored, never reset.
    let driftShimmer = 0;
    if (outside?.drift && controls?.pos) {
      const d = Math.hypot(outside.drift.x - controls.pos.x, outside.drift.z - controls.pos.z);
      driftShimmer = clamp(1 - d / 70, 0, 1);
    }
    outside.drift?.update?.(dt, driftShimmer);
    // The Dusk Gate shimmers with proximity — the same derived contract as the
    // Driftstones: never stored, never reset.
    let gateShimmer = 0;
    if (outside?.gate && controls?.pos) {
      const d = Math.hypot(outside.gate.x - controls.pos.x, outside.gate.z - controls.pos.z);
      gateShimmer = clamp(1 - d / 64, 0, 1);
    }
    outside.gate?.update?.(dt, gateShimmer);
    // The Wayside Shelter shimmers with proximity — the same derived contract as
    // the Dusk Gate: never stored, never reset.
    let shelterShimmer = 0;
    if (outside?.shelter && controls?.pos) {
      const d = Math.hypot(outside.shelter.x - controls.pos.x, outside.shelter.z - controls.pos.z);
      shelterShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.shelter?.update?.(dt, shelterShimmer);
    // The Dry Well shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset.
    let wellShimmer = 0;
    if (outside?.well && controls?.pos) {
      const d = Math.hypot(outside.well.x - controls.pos.x, outside.well.z - controls.pos.z);
      wellShimmer = clamp(1 - d / 48, 0, 1);
    }
    outside.well?.update?.(dt, wellShimmer);
    // The Pale Crag shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset.
    let cragShimmer = 0;
    if (outside?.crag && controls?.pos) {
      const d = Math.hypot(outside.crag.x - controls.pos.x, outside.crag.z - controls.pos.z);
      cragShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.crag?.update?.(dt, cragShimmer);
    // The Amber Cairn shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset.
    let cairnShimmer = 0;
    if (outside?.cairn && controls?.pos) {
      const d = Math.hypot(outside.cairn.x - controls.pos.x, outside.cairn.z - controls.pos.z);
      cairnShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.cairn?.update?.(dt, cairnShimmer);
    // The Sundial shimmers with proximity — the same derived contract as the
    // roadside landmarks: never stored, never reset — and its gnomon tracks the
    // sun through the same call.
    let dialShimmer = 0;
    if (outside?.dial && controls?.pos) {
      const d = Math.hypot(outside.dial.x - controls.pos.x, outside.dial.z - controls.pos.z);
      dialShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.dial?.update?.(dt, dialShimmer, settings.sun);
    // The Gale Horn shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset.
    let hornShimmer = 0;
    if (outside?.horn && controls?.pos) {
      const d = Math.hypot(outside.horn.x - controls.pos.x, outside.horn.z - controls.pos.z);
      hornShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.horn?.update?.(dt, hornShimmer);
    // The Windharp shimmers with proximity, and bows and brightens with the
    // Gale Horn's gust — the reeds are played by the wind itself, not only by
    // the player. The same derived contract as the other roadside landmarks:
    // never stored, never reset.
    let harpShimmer = 0;
    if (outside?.harp && controls?.pos) {
      const d = Math.hypot(outside.harp.x - controls.pos.x, outside.harp.z - controls.pos.z);
      harpShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.harp?.update?.(dt, harpShimmer, life?.windSwellT ?? 0);
    // The Dust Bell shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset.
    let bellShimmer = 0;
    if (outside?.bell && controls?.pos) {
      const d = Math.hypot(outside.bell.x - controls.pos.x, outside.bell.z - controls.pos.z);
      bellShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.bell?.update?.(dt, bellShimmer);
    // The Hearth shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset. The flame flickers
    // on its own clock and the motes burst only on a stoke.
    let hearthShimmer = 0;
    if (outside?.hearth && controls?.pos) {
      const d = Math.hypot(outside.hearth.x - controls.pos.x, outside.hearth.z - controls.pos.z);
      hearthShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.hearth?.update?.(dt, hearthShimmer);
    // The Sunstalk shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset. The bloom opens
    // with the proximity, the pollen rises only on a pinch.
    let sunstalkShimmer = 0;
    if (outside?.sunstalk && controls?.pos) {
      const d = Math.hypot(outside.sunstalk.x - controls.pos.x, outside.sunstalk.z - controls.pos.z);
      sunstalkShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.sunstalk?.update?.(dt, sunstalkShimmer);
    // The Survey Kite shimmers with proximity — the same derived contract as
    // the other roadside landmarks: never stored, never reset. The canopy
    // streams on its own clock, the tail flutters with the gale, and the
    // hoist lift is a transient.
    let kiteShimmer = 0;
    if (outside?.kite && controls?.pos) {
      const d = Math.hypot(outside.kite.x - controls.pos.x, outside.kite.z - controls.pos.z);
      kiteShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.kite?.update?.(dt, kiteShimmer, life?.windSwellT ?? 0);
    // The Starwell shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset. The quartz prisms
    // breathe, the sky pool shimmers, and the look is a transient.
    let starwellShimmer = 0;
    if (outside?.starwell && controls?.pos) {
      const d = Math.hypot(outside.starwell.x - controls.pos.x, outside.starwell.z - controls.pos.z);
      starwellShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.starwell?.update?.(dt, starwellShimmer);
    // The Hourglass shimmers with proximity — the same derived contract as the
    // other roadside landmarks: never stored, never reset. The sand brightens,
    // the stream ticks on a slow clock, and the read is a transient.
    let hourglassShimmer = 0;
    if (outside?.hourglass && controls?.pos) {
      const d = Math.hypot(outside.hourglass.x - controls.pos.x, outside.hourglass.z - controls.pos.z);
      hourglassShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.hourglass?.update?.(dt, hourglassShimmer);
    // The Sage Tree breathes with proximity — the same derived contract: never
    // stored, never reset. The crown brightens as you near, sways on its own
    // clock, and the stir is a transient.
    let sagetreeShimmer = 0;
    if (outside?.sagetree && controls?.pos) {
      const d = Math.hypot(outside.sagetree.x - controls.pos.x, outside.sagetree.z - controls.pos.z);
      sagetreeShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.sagetree?.update?.(dt, sagetreeShimmer);
    // The Glowcap Ring breathes with proximity — the same derived contract:
    // never stored, never reset. The caps brighten as you near, and the wake
    // is a transient.
    let glowcapShimmer = 0;
    if (outside?.glowcap && controls?.pos) {
      const d = Math.hypot(outside.glowcap.x - controls.pos.x, outside.glowcap.z - controls.pos.z);
      glowcapShimmer = clamp(1 - d / 52, 0, 1);
    }
    outside.glowcap?.update?.(dt, glowcapShimmer);
  }
  finale.update(dt, t);

  // Gaze interactables & center reticle prompt
  camera.updateMatrixWorld();
  const activeTarget = interactables.update(dt, t, camera, {
    mode: controls.mode,
    aboard,
    visibleZones: starship.visibleZones,
  });
  ui.setInteractPrompt(activeTarget || fallbackPrompt());
  return { aboard, sm };
}

function loop(now) {
  rafId = 0;
  if (faulted || contextLost) return;
  try {
    const rawDt = Math.max(0, (now - last) / 1000);
    const dt = Math.min(0.05, rawDt);
    const fadeDt = Math.min(0.1, rawDt);
    last = now;
    gamepad.update(dt);
    if (menu.titleOpen) {
      renderer.info.reset();
      skyRun.render(dt);
      scheduleLoop();
      return;
    }
    simTime += dt;
    const t = simTime;
    const { aboard, sm } = stepSimulation(dt, fadeDt, t);
    saveAcc += dt;
    if (saveAcc > 3) { saveAcc = 0; savePosition(); }

    // Live throttled canvas displays (<= 4 uploads/sec total, visibility-gated!)
    screenMgr.update(t, {
      aboard,
      zone: controls.zone,
      visibleZones: starship.visibleZones,
      shuttle,
      rover,
      sun: settings.sun,
      stationMood: settings.stationMood,
      coreMode: starship.coreMode,
      miningActive: life.miningActive,
      mistActive: life.mistTimer > 0,
      assayActive: life.assayTimer > 0,
      bioscanActive: life.bioscanTimer > 0,
      crystalsScanned: codex.crystals.size,
      lastCrystal: codex.lastCrystal,
      gatesPassed: codex.gates.size,
      relayRecovered: codex.logs.has('relay'),
    });

    camera.updateMatrixWorld();
    // Nearest Serath crystal cluster drives a quiet spatial resonance hum (and
    // its distance gates the level). Scanned clusters hum as a lower shimmer.
    let crystalHum = null;
    if (!aboard) {
      let best = null;
      let bestD = Infinity;
      for (const c of outside.crystals) {
        const d = Math.hypot(c.x - controls.pos.x, c.z - controls.pos.z);
        if (d < bestD) { bestD = d; best = c; }
      }
      if (best && bestD <= 40) {
        crystalHum = {
          x: best.x,
          y: best.y + 2,
          z: best.z,
          freq: CRYSTAL_HZ[best.typeIndex % CRYSTAL_HZ.length],
          scanned: codex.crystals.has(best.index),
          dist: bestD,
        };
      }
    }
    // The Mining Camp 04 extractor breathes while it runs: a low grind that
    // fades as you walk away, so the world's deepest machine is audible from
    // the road before you reach the rig. No hum over an orbiting flight.
    let miningHum = null;
    if (!aboard && life.miningActive) {
      const d = Math.hypot(outside.camp.x - controls.pos.x, outside.camp.z - controls.pos.z);
      if (d <= 46) {
        miningHum = { x: outside.camp.x, y: outside.camp.y + 2, z: outside.camp.z, active: true, dist: d };
      }
    }
    // The Signal Ridge beacon holds its signal after re-arm — a soft steady
    // hum that fades as you walk off, so the road is lit and audible for the
    // whole approach to the camp. No hum over an orbiting flight.
    let beaconHum = null;
    if (!aboard && outside.beacon?.isHeld?.()) {
      const d = Math.hypot(outside.beacon.x - controls.pos.x, outside.beacon.z - controls.pos.z);
      if (d <= 55) {
        beaconHum = { x: outside.beacon.x, y: outside.beacon.y + 4, z: outside.beacon.z, active: true, dist: d };
      }
    }
    // The Choir Spire holds its chord after resonance — a richer, warmer hum
    // that fades as you walk off, so the landmark reads as lit from the road.
    let spireHum = null;
    if (!aboard && outside.spire?.isHeld?.()) {
      const d = Math.hypot(outside.spire.x - controls.pos.x, outside.spire.z - controls.pos.z);
      if (d <= 70) {
        spireHum = { x: outside.spire.x, y: outside.spire.y + 4, z: outside.spire.z, active: true, dist: d };
      }
    }
    // The Meridian Lens holds its survey — a thin bright lantern hum that
    // fades as you walk off, so the ridge reads as an active survey post for
    // the whole approach to the camp. No hum over an orbiting flight.
    let lensHum = null;
    if (!aboard && outside.lens?.isHeld?.()) {
      const d = Math.hypot(outside.lens.x - controls.pos.x, outside.lens.z - controls.pos.z);
      if (d <= 60) {
        lensHum = { x: outside.lens.x, y: outside.lens.y + 6, z: outside.lens.z, active: true, dist: d };
      }
    }
    // The Piezo Cavity resonates when the sun sits low — a deep breathing drone
    // that fades as you walk off, so the landmark reads as alive from the road
    // at dusk. The resonance itself is derived from the sun, so there is no
    // stored hold — the hum follows the same rule the world itself plays by.
    let cavityHum = null;
    if (!aboard && outside.cavity?.isResonating?.()) {
      const d = Math.hypot(outside.cavity.x - controls.pos.x, outside.cavity.z - controls.pos.z);
      if (d <= 60) {
        cavityHum = { x: outside.cavity.x, y: outside.cavity.y + 2, z: outside.cavity.z, active: true, dist: d, res: outside.cavity.resonance };
      }
    }
    // The Lantern Dwarf — a faint ember glimmer in the western sky that rises
    // with the dusk and fades as the sun climbs, so the west horizon reads as
    // lit before the sun sets. A derived state from the sun, like the cavity —
    // no stored hold, and no proximity gate: the dwarf is a sky landmark,
    // ahead of the whole frontier. Not heard while aboard or over an orbiting flight.
    let lanternHum = null;
    if (!aboard && life?.cosmicSky?.lantern && settings.sun < 0.34) {
      const fade = clamp((0.34 - settings.sun) / 0.24, 0, 1);
      lanternHum = { active: true, fade };
    }
    // The Ember Comet — a slow ember world crossing the high sky, reading
    // brighter as the dusk deepens. A derived state from the arc, like the
    // Lantern Dwarf — no stored hold, and no proximity gate: the whole sky
    // reads the ember. Not heard while aboard.
    let cometHum = null;
    if (!aboard && life?.cosmicSky?.comet && settings.sun < 0.62) {
      const cs = life.cosmicSky.cometState?.();
      if (cs?.active && cs.fade > 0.05) {
        cometHum = { active: true, fade: cs.fade };
      }
    }
    // The Frostmere — a pale frost world in the low eastern sky, reading
    // colder and brighter as the dusk deepens, so the east horizon answers the
    // low sun. A derived state from the sun, like the Lantern Dwarf — no stored
    // hold, and no proximity gate: a sky landmark ahead of the whole frontier.
    // Not heard while aboard.
    let frostHum = null;
    if (!aboard && life?.cosmicSky?.frostmere && settings.sun < 0.40) {
      const fade = clamp((0.40 - settings.sun) / 0.28, 0, 1);
      frostHum = { active: true, fade };
    }
    // The Saltmere — a wide pale salt world hanging low in the sky over the
    // outpost side of the frontier, reading brighter as the dusk deepens, so the
    // low sky answers the low sun. A derived state from the sun, like the
    // Frostmere — no stored hold, and no proximity gate: a sky landmark. Not
    // heard while aboard.
    let saltHum = null;
    if (!aboard && life?.cosmicSky?.saltmere && settings.sun < 0.36) {
      const fade = clamp((0.36 - settings.sun) / 0.26, 0, 1);
      saltHum = { active: true, fade };
    }
    // The Dunemere — a wide ochre pan hanging low in the center sky over the
    // mesas, reading warmer and brighter as the dusk deepens, so the low sky
    // over the road answers the low sun. A derived state from the sun, like the
    // Saltmere — no stored hold, and no proximity gate: a sky landmark. Not
    // heard while aboard.
    let duneHum = null;
    if (!aboard && life?.cosmicSky?.dunemere && settings.sun < 0.38) {
      const fade = clamp((0.38 - settings.sun) / 0.28, 0, 1);
      duneHum = { active: true, fade };
    }
    // The Riftmere — a wide, dark rift world hanging low in the eastern low
    // sky over the mesas, reading deeper and brighter as the dusk deepens, so
    // the eastern sky answers the low sun. A derived state from the sun, like
    // the Dunemere — no stored hold, and no proximity gate: a sky landmark. Not
    // heard while aboard.
    let riftHum = null;
    if (!aboard && life?.cosmicSky?.riftmere && settings.sun < 0.40) {
      const fade = clamp((0.40 - settings.sun) / 0.30, 0, 1);
      riftHum = { active: true, fade };
    }
    // The Tidemere — a wide, calm teal tide world hanging low in the far
    // eastern sky beneath the Giant, reading brighter as the dusk deepens, so
    // the eastern sky answers the low sun. A derived state from the sun, like
    // the Riftmere — no stored hold, and no proximity gate: a sky landmark. Not
    // heard while aboard.
    let tideHum = null;
    if (!aboard && life?.cosmicSky?.tidemere && settings.sun < 0.42) {
      const fade = clamp((0.42 - settings.sun) / 0.30, 0, 1);
      tideHum = { active: true, fade };
    }
    // The Shardmere — a faceted crystal world hanging in the northwestern sky
    // above the western plains, reading brighter as the dusk deepens, so the
    // western sky answers the low sun. A derived state from the sun, like the
    // Tidemere — no stored hold, and no proximity gate: a sky landmark. Not
    // heard while aboard.
    let shardHum = null;
    if (!aboard && life?.cosmicSky?.shardmere && settings.sun < 0.40) {
      const fade = clamp((0.40 - settings.sun) / 0.28, 0, 1);
      shardHum = { active: true, fade };
    }
    // The Umbral Moon — a small dark moonlet orbiting the Indigo Giant, reading
    // brighter as the rim catches the light as the dusk deepens, so the orbit
    // reads as lit from beyond the horizon. A derived state from the sun, like
    // the Tidemere — no stored hold, and no proximity gate: a sky landmark. Not
    // heard while aboard.
    let umbralHum = null;
    if (!aboard && life?.cosmicSky?.moonlet && settings.sun < 0.44) {
      const fade = clamp((0.44 - settings.sun) / 0.30, 0, 1);
      umbralHum = { active: true, fade };
    }
    // The Ringmere — a small bright ringed pearl world hanging low in the far
    // western sky, reading brighter as the dusk deepens, so the west horizon
    // answers the low sun. A derived state from the sun, like the Shardmere —
    // no stored hold, and no proximity gate: a sky landmark ahead of the whole
    // frontier. Not heard while aboard.
    let ringmereHum = null;
    if (!aboard && life?.cosmicSky?.ringmere && settings.sun < 0.40) {
      const fade = clamp((0.40 - settings.sun) / 0.28, 0, 1);
      ringmereHum = { active: true, fade };
    }
    // The Vigil — a dark beacon world high in the eastern sky, reading brighter
    // as the dusk deepens, so the eastern high sky answers the low sun. A
    // derived state from the sun, like the Umbral Moon — no stored hold, and no
    // proximity gate: a sky landmark. Not heard while aboard.
    let vigilHum = null;
    if (!aboard && life?.cosmicSky?.vigil && settings.sun < 0.46) {
      const fade = clamp((0.46 - settings.sun) / 0.34, 0, 1);
      vigilHum = { active: true, fade };
    }
    // The Aurora — a living veil of teal light draped across the high sky,
    // reading brighter as the dusk deepens, so the whole high sky answers the
    // low sun like the pans but wider. A derived state from the sun, like the
    // Vigil — no stored hold, and no proximity gate: a sky landmark ahead of
    // the whole frontier. Not heard while aboard.
    let auroraHum = null;
    if (!aboard && life?.cosmicSky?.aurora && settings.sun < 0.50) {
      const fade = clamp((0.50 - settings.sun) / 0.32, 0, 1);
      auroraHum = { active: true, fade };
    }
    // The Stormmere — a turbulent storm world hanging high in the western
    // sky, reading thicker as the dusk deepens, so the western high sky
    // answers the low sun like the pans but rougher. A derived state from the
    // sun, like the Vigil — no stored hold, and no proximity gate: a sky
    // landmark ahead of the whole western frontier. Not heard while aboard.
    let stormmereHum = null;
    if (!aboard && life?.cosmicSky?.stormmere && settings.sun < 0.42) {
      const fade = clamp((0.42 - settings.sun) / 0.30, 0, 1);
      stormmereHum = { active: true, fade };
    }
    // The Windvane — a thin high whistle from the vane on the Signal Ridge,
    // always on while the player is near it (derived, never a stored hold):
    // the ridge reads the air that sweeps the plains. No hum over an orbiting flight.
    let vaneHum = null;
    if (!aboard && outside?.windvane) {
      const d = Math.hypot(outside.windvane.x - controls.pos.x, outside.windvane.z - controls.pos.z);
      if (d <= 70) {
        vaneHum = { x: outside.windvane.x, y: outside.windvane.y + 8.9, z: outside.windvane.z, active: true, dist: d };
      }
    }
    // The Stillwater Lagoon — a faint lapping shimmer over the still water in
    // the western plains, always on while the player is near it (derived, never
    // a stored hold). No hum over an orbiting flight.
    let lagoonHum = null;
    if (!aboard && outside?.lagoon) {
      const d = Math.hypot(outside.lagoon.x - controls.pos.x, outside.lagoon.z - controls.pos.z);
      if (d <= 70) {
        lagoonHum = { x: outside.lagoon.x, y: outside.lagoon.y + 1.4, z: outside.lagoon.z, active: true, dist: d };
      }
    }
    // The Hollow Spire holds its signal after the awakening — a cold, steady
    // drone that fades as you walk off, so the western rim reads as a live
    // ruin for the whole approach. No hum over an orbiting flight.
    let hollowHum = null;
    if (!aboard && outside.hollow?.isHeld?.()) {
      const d = Math.hypot(outside.hollow.x - controls.pos.x, outside.hollow.z - controls.pos.z);
      if (d <= 50) {
        hollowHum = { x: outside.hollow.x, y: outside.hollow.y + 4, z: outside.hollow.z, active: true, dist: d };
      }
    }
    // The Driftstones shimmer while the player is near the circle — a soft
    // chime shimmer that fades as you walk off, so the western plains read as
    // an instrument of air for the whole approach. No hum over an orbiting flight.
    let driftHum = null;
    if (!aboard && outside?.drift) {
      const d = Math.hypot(outside.drift.x - controls.pos.x, outside.drift.z - controls.pos.z);
      if (d <= 70) {
        driftHum = { x: outside.drift.x, y: outside.drift.y + 2.6, z: outside.drift.z, active: true, dist: d };
      }
    }
    // The Dusk Gate hums while the player is near the way — a low warm triad
    // that fades as you walk off, so the western plains read as a passage for
    // the whole approach. No hum over an orbiting flight.
    let gateHum = null;
    if (!aboard && outside?.gate) {
      const d = Math.hypot(outside.gate.x - controls.pos.x, outside.gate.z - controls.pos.z);
      if (d <= 64) {
        gateHum = { x: outside.gate.x, y: outside.gate.y + 2.4, z: outside.gate.z, active: true, dist: d };
      }
    }
    // The Wayside Shelter hums while the player is near the rest — a small
    // warm lamp glow that fades as you walk off, so the road reads as a rest
    // for the whole approach. No hum over an orbiting flight.
    let shelterHum = null;
    if (!aboard && outside?.shelter) {
      const d = Math.hypot(outside.shelter.x - controls.pos.x, outside.shelter.z - controls.pos.z);
      if (d <= 52) {
        shelterHum = { x: outside.shelter.x, y: outside.shelter.y + 2.3, z: outside.shelter.z, active: true, dist: d };
      }
    }
    // The Dry Well hums while the player is near the camp — a cold hollow
    // drone that fades as you walk away, so the camp's own forgotten well reads
    // as a place for the whole approach. No hum over an orbiting flight.
    let wellHum = null;
    if (!aboard && outside?.well) {
      const d = Math.hypot(outside.well.x - controls.pos.x, outside.well.z - controls.pos.z);
      if (d <= 48) {
        wellHum = { x: outside.well.x, y: outside.well.y + 2.6, z: outside.well.z, active: true, dist: d };
      }
    }
    // The Pale Crag hums while the player is near the eastern shoulder of the
    // road — a soft glassy rose shimmer that fades as you walk off, so the
    // eastern plains read as a geology for the whole approach. No hum over an
    // orbiting flight.
    let cragHum = null;
    if (!aboard && outside?.crag) {
      const d = Math.hypot(outside.crag.x - controls.pos.x, outside.crag.z - controls.pos.z);
      if (d <= 52) {
        cragHum = { x: outside.crag.x, y: outside.crag.y + 2.4, z: outside.crag.z, active: true, dist: d };
      }
    }
    // The Amber Cairn hums while the player is near the eastern shoulder — a
    // warm glassy chime shimmer that fades as you walk off, so the road reads
    // as a lit landmark for the whole approach. No hum over an orbiting flight.
    let cairnHum = null;
    if (!aboard && outside?.cairn) {
      const d = Math.hypot(outside.cairn.x - controls.pos.x, outside.cairn.z - controls.pos.z);
      if (d <= 52) {
        cairnHum = { x: outside.cairn.x, y: outside.cairn.y + 2.2, z: outside.cairn.z, active: true, dist: d };
      }
    }
    // The Sundial hums while the player is near the Signal Ridge — a thin,
    // steady instrument shimmer that fades as you walk off, so the ridge reads
    // as a clock for the whole approach. No hum over an orbiting flight.
    let dialHum = null;
    if (!aboard && outside?.dial) {
      const d = Math.hypot(outside.dial.x - controls.pos.x, outside.dial.z - controls.pos.z);
      if (d <= 52) {
        dialHum = { x: outside.dial.x, y: outside.dial.y + 2.9, z: outside.dial.z, active: true, dist: d };
      }
    }
    // The Gale Horn hums while the player is near the western plains — a wide
    // airy swell that fades as you walk off, so the plains read as a wind for
    // the whole approach. No hum over an orbiting flight.
    let hornHum = null;
    if (!aboard && outside?.horn) {
      const d = Math.hypot(outside.horn.x - controls.pos.x, outside.horn.z - controls.pos.z);
      if (d <= 52) {
        hornHum = { x: outside.horn.x, y: outside.horn.y + 2.4, z: outside.horn.z, active: true, dist: d };
      }
    }
    // The Windharp hums while the player is near the far northwest rim — a
    // soft stacked-reed drone that swells as the Gale Horn's gust sweeps the
    // plains, so the reeds sing with the wind itself. No hum over an orbiting
    // flight.
    let harpHum = null;
    if (!aboard && outside?.harp) {
      const d = Math.hypot(outside.harp.x - controls.pos.x, outside.harp.z - controls.pos.z);
      if (d <= 52) {
        harpHum = { x: outside.harp.x, y: outside.harp.y + 2.4, z: outside.harp.z, active: true, dist: d, swell: life?.windSwellT ?? 0 };
      }
    }
    // The Dust Bell hums while the player is near the open western plains —
    // a low dusty drone that breathes with the rim and tap stone, so the
    // basin reads as a breath held in the air. No hum over an orbiting
    // flight.
    let bellHum = null;
    if (!aboard && outside?.bell) {
      const d = Math.hypot(outside.bell.x - controls.pos.x, outside.bell.z - controls.pos.z);
      if (d <= 52) {
        bellHum = { x: outside.bell.x, y: outside.bell.y + 1.3, z: outside.bell.z, active: true, dist: d };
      }
    }
    // The Hearth hums while the player is near the open western plains — a
    // low warm drone that breathes with the ember bed and the flame, so the
    // campfire reads as warmth held in the air. No hum over an orbiting
    // flight.
    let hearthHum = null;
    if (!aboard && outside?.hearth) {
      const d = Math.hypot(outside.hearth.x - controls.pos.x, outside.hearth.z - controls.pos.z);
      if (d <= 52) {
        hearthHum = { x: outside.hearth.x, y: outside.hearth.y + 1.05, z: outside.hearth.z, active: true, dist: d };
      }
    }
    // The Sunstalk hums while the player is near the open western plains —
    // a soft high shimmer that breathes with the bloom, so the plant reads
    // as a living warmth held in the air. No hum over an orbiting flight.
    let sunstalkHum = null;
    if (!aboard && outside?.sunstalk) {
      const d = Math.hypot(outside.sunstalk.x - controls.pos.x, outside.sunstalk.z - controls.pos.z);
      if (d <= 52) {
        sunstalkHum = { x: outside.sunstalk.x, y: outside.sunstalk.y + 2.1, z: outside.sunstalk.z, active: true, dist: d };
      }
    }
    // The Survey Kite hums while the player is near the open western
    // plains — a soft rising whistle that swells with the gale, so the kite
    // reads as a living weather instrument. No hum over an orbiting flight.
    let kiteHum = null;
    if (!aboard && outside?.kite) {
      const d = Math.hypot(outside.kite.x - controls.pos.x, outside.kite.z - controls.pos.z);
      if (d <= 52) {
        kiteHum = { x: outside.kite.x, y: outside.kite.y + 4.62, z: outside.kite.z, active: true, dist: d, swell: life?.windSwellT ?? 0 };
      }
    }
    // The Starwell hums while the player is near the open western plains —
    // a soft high starlight shimmer, so the well reads as a quiet sky held
    // in the open ground. No hum over an orbiting flight.
    let starwellHum = null;
    if (!aboard && outside?.starwell) {
      const d = Math.hypot(outside.starwell.x - controls.pos.x, outside.starwell.z - controls.pos.z);
      if (d <= 52) {
        starwellHum = { x: outside.starwell.x, y: outside.starwell.y + 0.85, z: outside.starwell.z, active: true, dist: d };
      }
    }
    // The Hourglass hums while the player is near the open western plains —
    // a warm low instrument shimmer, so the glass reads as an instrument
    // reading the hours. No hum over an orbiting flight.
    let hourglassHum = null;
    if (!aboard && outside?.hourglass) {
      const d = Math.hypot(outside.hourglass.x - controls.pos.x, outside.hourglass.z - controls.pos.z);
      if (d <= 52) {
        hourglassHum = { x: outside.hourglass.x, y: outside.hourglass.y + 1.55, z: outside.hourglass.z, active: true, dist: d };
      }
    }
    // The Sage Tree hums while the player is near the open western plains —
    // a soft woody shimmer, so the tree reads as a held quiet living thing.
    // No hum over an orbiting flight.
    let sagetreeHum = null;
    if (!aboard && outside?.sagetree) {
      const d = Math.hypot(outside.sagetree.x - controls.pos.x, outside.sagetree.z - controls.pos.z);
      if (d <= 52) {
        sagetreeHum = { x: outside.sagetree.x, y: outside.sagetree.y + 5.4, z: outside.sagetree.z, active: true, dist: d };
      }
    }
    // The Glowcap Ring hums while the player is near the open western plains —
    // a soft high-gentle shimmer, so the ring reads as the frontier's own
    // night-light. No hum over an orbiting flight.
    let glowcapHum = null;
    if (!aboard && outside?.glowcap) {
      const d = Math.hypot(outside.glowcap.x - controls.pos.x, outside.glowcap.z - controls.pos.z);
      if (d <= 52) {
        glowcapHum = { x: outside.glowcap.x, y: outside.glowcap.y + 1.15, z: outside.glowcap.z, active: true, dist: d };
      }
    }
    sound.update({
      zone: controls.zone,
      camera,
      rover,
      shuttle,
      spaceMix: sm,
      coreMode: starship.coreMode,
      aboard,
      evaThrust: controls.mode === 'eva' ? (controls.evaThrust || 0) : 0,
      crystal: crystalHum,
      mining: miningHum,
      beacon: beaconHum,
      spire: spireHum,
      lens: lensHum,
      cavity: cavityHum,
      lantern: lanternHum,
      vane: vaneHum,
      lagoon: lagoonHum,
      comet: cometHum,
      frost: frostHum,
      salt: saltHum,
      dune: duneHum,
      rift: riftHum,
      tide: tideHum,
      shard: shardHum,
      umbral: umbralHum,
      ringmere: ringmereHum,
      vigil: vigilHum,
      aurora: auroraHum,
      stormmere: stormmereHum,
      hollow: hollowHum,
      drift: driftHum,
      gate: gateHum,
      shelter: shelterHum,
      well: wellHum,
      crag: cragHum,
      cairn: cairnHum,
      dial: dialHum,
      horn: hornHum,
      harp: harpHum,
      bell: bellHum,
      hearth: hearthHum,
      sunstalk: sunstalkHum,
      kite: kiteHum,
      starwell: starwellHum,
      hourglass: hourglassHum,
      sagetree: sagetreeHum,
      glowcap: glowcapHum,
    });

    renderer.info.reset();
    post.render(t);
    ui.drawSynthWave(dt);

    // HUD, Compass & contextual prompts
    hudAcc += dt;
    ui.setAction(actionFor());
    ui.setOutsideState(aboard && !fade && (controls.mode === 'walk' || controls.mode === 'outside'), controls.mode === 'outside');

    const pad = activePad();
    if (controls.mode === 'walk' && pad !== lastPad) { lastPad = pad; ui.setHint(hintText()); }
    if (controls.mode === 'fly') {
      const dockReady = shuttle.inDockCorridor();
      if (shuttle.landed !== lastLanded || dockReady !== lastDockReady) {
        lastLanded = shuttle.landed;
        lastDockReady = dockReady;
        ui.setHint(hintText());
      }
    }

    updateNavMarkers(performance.now());

    if (hudAcc > 0.14) {
      hudAcc = 0;
      // Compass (outdoors, driving, or flying)
      const showCompass = controls.mode === 'drive' || controls.mode === 'fly'
        || (controls.mode === 'walk' && !aboard && (controls.zone === 'outdoors' || controls.zone === 'miningCamp'));
      if (showCompass) {
        camera.getWorldDirection(_camFwd);
        const heading = Math.atan2(_camFwd.x, -_camFwd.z);
        const wps = getWaypoints().filter((w) => {
          if (controls.mode === 'fly' && shuttle.space > 0.35) return w.realm === 'space' || w.id === codex.pinnedWaypoint;
          return w.realm !== 'space' || w.id === codex.pinnedWaypoint;
        }).map((w) => ({
          label: w.label,
          kind: codex.pinnedWaypoint === w.id ? 'pinned' : w.kind,
          bearing: Math.atan2(w.pos.x - camera.position.x, -(w.pos.z - camera.position.z)),
        }));
        ui.updateCompass(true, heading, wps);
      } else {
        ui.updateCompass(false, 0);
      }

      if (controls.mode === 'fly') {
        const tag = shuttle.autopilot
          ? (shuttle.autopilot.kind === 'dock' ? ' · DOCKING' : ' · UNDOCKING')
          : shuttle.docked
            ? ' · DOCKED'
            : shuttle.inDockCorridor()
              ? ' · [F] DOCK READY'
              : shuttle.landed
                ? ' · LANDED'
                : sm > 0.5 ? ' · ORBIT' : '';
        const echoRemaining = echoShards ? echoShards.shards.filter((s) => !s.collected).length : 0;
        const echoTag = echoRemaining > 0 ? ` · ECHO ${5 - echoRemaining}/5` : '';
        ui.setHud(`ALT ${Math.max(0, shuttle.altitude).toFixed(0)} m · SPD ${shuttle.speed.toFixed(0)} m/s${tag}${echoTag}`);
      } else if (controls.mode === 'drive') {
        const circuitTag = circuit.statusText ? ` · ${circuit.statusText}` : '';
        ui.setHud(`ROVER · ${Math.abs(rover.speed).toFixed(0)} m/s · ${rover.headlights ? 'LIGHTS ON' : '[L] LIGHTS'} · [Q] RADAR${circuitTag}`);
      } else if (controls.mode === 'eva') {
        const next = eva.nearestOpenNode(controls.pos);
        const tether = `${Math.round(eva.tetherLength || 0)}/${TETHER_MAX} m${eva.taut ? ' TAUT' : ''}`;
        ui.setLampState(eva.lampOn);
        ui.setHud(`EVA · TETHER ${tether} · ${controls.vel.length().toFixed(1)} m/s · NODES ${codex.hullNodes.size}/${HULL_NODE_IDS.length} · LAMP ${eva.lampOn ? 'ON' : '[L] OFF'}${next ? ` · NEXT ${next.node.name.toUpperCase()} ${Math.round(next.dist)} m` : ' · ALL ALIGNED'}`);
      } else {
        ui.setHud('');
      }
    }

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
        // Session-only: bypass apply() so the saved render scale is untouched.
        settings.resolution = Math.max(0.5, Math.round((settings.resolution - 0.15) * 100) / 100);
        ui.sync();
        resize();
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
    finalizeStartup();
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
