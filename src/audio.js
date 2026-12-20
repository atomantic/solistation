import { clamp, lerp, rng } from './util.js';
import {
  AMBIENT_VOICE_DEFS, CORE_VOICE, CRYSTAL_VOICE, ORBIT_VOICE, VOICE_GRACE_SEC,
  createAmbientVoice, retireAmbientVoice, setVoiceParam, tuneAmbientVoice,
} from './ambientVoices.js';

const STATION_ZONES = {
  bay: { freq: 340, buzz: 0.011, level: 0.55 },
  hallway: { freq: 620, buzz: 0.018, level: 0.62 },
  pod: { freq: 210, buzz: 0.005, level: 0.42 },
  airlock: { freq: 260, buzz: 0.008, level: 0.48 },
  concourse: { freq: 290, buzz: 0.009, level: 0.48 },
};

// Per-zone room acoustics: { dims: [w, h, d] in metres, absorption: 0..1 }.
// Zones omitted here (outdoors, space) stay dry.
export const ZONE_ACOUSTICS = {
  bay: { dims: [18, 5.2, 16], absorption: 0.12 },
  hallway: { dims: [16.6, 3.0, 2.4], absorption: 0.1 },
  pod: { dims: [11.5, 5.0, 11.5], absorption: 0.18 },
  airlock: { dims: [2.8, 5.4, 2.9], absorption: 0.2 },
  cabin: { dims: [11.8, 3.0, 5.2], absorption: 0.25 },
  cockpit: { dims: [5.4, 3.8, 5.2], absorption: 0.25 },
  concourse: { dims: [14, 4.6, 8], absorption: 0.14 },
};

// Frequencies of the 5 crystal channels (Rose Selenite -> Choir Spire), used to
// build the Overdrive chord-lock fanfare. Mirrors SYNTH_CHANNELS in toys.js.
const SYNTH_OVERDRIVE_HZ = [349.23, 412.0, 528.0, 659.25, 784.0];

export const FOOTSTEP_SURFACES = ['deck', 'grate', 'hull', 'dust', 'pad'];
const FOOTSTEP_VARIANTS = 7;
const DEFAULT_SAMPLE_RATE = 48000;
const FADE_SEC = 0.5;
const REVERB_FADE_SEC = 0.3;
const REVERB_WET_GAIN = 0.36;

// The Serath harmonic chord set used by the generative pad while Operation
// Harmonic Dawn is burning: the same crystal tones as the finale fanfare,
// re-armed as a slow 4-voice bed so the aurora feels audibly awake.
const FINALE_PAD_CHORDS = [
  [174.61, 261.63, 349.23, 412.0],
  [174.61, 261.63, 349.23, 528.0],
  [174.61, 261.63, 412.0, 528.0],
  [174.61, 261.63, 659.25, 784.0],
];

export function sabineRT60(dims, absorption) {
  const [w, h, d] = dims;
  const volume = w * h * d;
  const surface = 2 * (w * h + w * d + h * d);
  const alpha = clamp(absorption, 0.01, 1);
  return clamp((0.161 * volume) / (surface * alpha), 0.15, 2.2);
}

// Synthesize a decorrelated stereo room impulse response normalized to unit
// average-channel energy so loudness never jumps across doorways.
export function generateZoneIR(acoustics, sampleRate = DEFAULT_SAMPLE_RATE, seed = 1001) {
  const rt60 = sabineRT60(acoustics.dims, acoustics.absorption);
  const preDelay = Math.min(acoustics.dims[0], acoustics.dims[1], acoustics.dims[2]) / 343;
  const preSamples = Math.max(0, Math.round(preDelay * sampleRate));
  const tailSamples = Math.max(1, Math.round(rt60 * sampleRate));
  const totalLen = preSamples + tailSamples;

  const left = new Float32Array(totalLen);
  const right = new Float32Array(totalLen);
  const rL = rng(seed * 7 + 13);
  const rR = rng(seed * 13 + 97);

  const decayStep = Math.exp(-6.91 / tailSamples);
  const fadeInLen = Math.min(tailSamples, Math.max(1, Math.round(0.002 * sampleRate)));
  const fadeOutLen = Math.min(tailSamples, Math.max(1, Math.round(0.01 * sampleRate)));
  const fadeOutStart = tailSamples - fadeOutLen;

  let env = 1;
  let lpL = 0;
  let lpR = 0;
  let a = 0;
  let b = 1;
  let sumSq = 0;

  for (let i = 0; i < tailSamples; i++) {
    // Control-rate HF tilt update: cutoff drops over the tail so highs decay faster than lows.
    if ((i & 63) === 0) {
      const u = i / tailSamples;
      const fc = 9500 * Math.exp(-2.1 * u) + 850;
      a = Math.exp((-2 * Math.PI * fc) / sampleRate);
      b = 1 - a;
    }

    const wL = rL.next() * 2 - 1;
    const wR = rR.next() * 2 - 1;
    lpL = b * wL + a * lpL;
    lpR = b * wR + a * lpR;

    let fade = 1;
    if (i < fadeInLen) fade = i / fadeInLen;
    else if (i > fadeOutStart) fade = (tailSamples - i) / fadeOutLen;

    const sL = lpL * env * fade;
    const sR = lpR * env * fade;
    const idx = preSamples + i;
    left[idx] = sL;
    right[idx] = sR;
    sumSq += sL * sL + sR * sR;
    env *= decayStep;
  }

  const avgChEnergy = 0.5 * sumSq;
  if (avgChEnergy > 1e-12) {
    const scale = 1 / Math.sqrt(avgChEnergy);
    for (let i = preSamples; i < totalLen; i++) {
      left[i] *= scale;
      right[i] *= scale;
    }
  }

  return { left, right, sampleRate, rt60, preDelay };
}

// Synthesize one mono footstep ('step' or 'land') PCM buffer for a given floor surface.
export function generateFootstepSample(surface, kind, variant, sampleRate = DEFAULT_SAMPLE_RATE) {
  const isLand = kind === 'land';
  const dur = isLand ? 0.22 : 0.145;
  const len = Math.max(1, Math.round(dur * sampleRate));
  const out = new Float32Array(len);

  const sIdx = Math.max(0, FOOTSTEP_SURFACES.indexOf(surface));
  const seed = 3100 + sIdx * 131 + (isLand ? 53 : 7) + variant * 17;
  const r = rng(seed);

  // Two sub-impacts: heel + ball-of-foot (step), or staggered dual boot (land).
  const secondAt = Math.round((isLand ? r.range(0.011, 0.023) : r.range(0.032, 0.052)) * sampleRate);
  const secondGain = isLand ? r.range(0.65, 0.85) : r.range(0.45, 0.65);

  const pitchJit = r.range(0.92, 1.09);

  // Surface-specific modal & filter profile
  const profiles = {
    deck: {
      thudHz: 138 * pitchJit, thudDecay: isLand ? 0.052 : 0.036, thudGain: isLand ? 0.85 : 0.62,
      bpHz: 1650 * pitchJit, bpQ: 2.2, noiseDecay: isLand ? 0.04 : 0.026, noiseGain: 0.45,
      modes: [[510 * pitchJit, 0.038, 0.18], [860 * pitchJit, 0.028, 0.12]],
      grit: 0,
    },
    grate: {
      thudHz: 182 * pitchJit, thudDecay: isLand ? 0.038 : 0.024, thudGain: isLand ? 0.55 : 0.36,
      bpHz: 2650 * pitchJit, bpQ: 3.1, noiseDecay: isLand ? 0.055 : 0.036, noiseGain: 0.52,
      modes: [
        [430 * pitchJit, isLand ? 0.105 : 0.08, 0.28],
        [980 * pitchJit, isLand ? 0.085 : 0.065, 0.24],
        [1840 * pitchJit, isLand ? 0.065 : 0.05, 0.18],
        [3150 * pitchJit, 0.038, 0.11],
      ],
      grit: 0,
    },
    hull: {
      thudHz: 164 * pitchJit, thudDecay: isLand ? 0.072 : 0.054, thudGain: isLand ? 0.92 : 0.68,
      bpHz: 1250 * pitchJit, bpQ: 2.5, noiseDecay: isLand ? 0.042 : 0.028, noiseGain: 0.34,
      modes: [
        [580 * pitchJit, isLand ? 0.068 : 0.05, 0.22],
        [1340 * pitchJit, isLand ? 0.048 : 0.036, 0.14],
        [2350 * pitchJit, 0.028, 0.08],
      ],
      grit: 0,
    },
    dust: {
      thudHz: 92 * pitchJit, thudDecay: isLand ? 0.072 : 0.052, thudGain: isLand ? 0.92 : 0.68,
      bpHz: 340 * pitchJit, bpQ: 0.8, noiseDecay: isLand ? 0.075 : 0.052, noiseGain: 0.64,
      modes: [],
      grit: isLand ? 0.16 : 0.12,
    },
    pad: {
      thudHz: 196 * pitchJit, thudDecay: isLand ? 0.034 : 0.024, thudGain: isLand ? 0.82 : 0.58,
      bpHz: 1180 * pitchJit, bpQ: 1.4, noiseDecay: isLand ? 0.034 : 0.022, noiseGain: 0.56,
      modes: [[340 * pitchJit, 0.022, 0.1]],
      grit: 0.1,
    },
  };
  const cfg = profiles[surface] || profiles.deck;

  // 2-pole bandpass (constant-skirt-gain SVF) coefficients for main surface noise burst
  const fNorm = clamp(2 * Math.sin((Math.PI * Math.min(cfg.bpHz, sampleRate * 0.42)) / sampleRate), 0.001, 0.99);
  const dampQ = 1 / Math.max(0.5, cfg.bpQ);

  // Secondary mid-high SVF for soft granular dust/gravel crunch
  const gritF = clamp(2 * Math.sin((Math.PI * (1250 * pitchJit)) / sampleRate), 0.001, 0.99);

  const strike = (startIdx, gainScale, brightShift) => {
    let low = 0, band = 0;
    let gLow = 0, gBand = 0;
    const attackSamples = Math.max(1, Math.round((surface === 'dust' ? 0.0045 : 0.0014) * sampleRate));
    const thudStep = Math.exp(-1 / (cfg.thudDecay * sampleRate));
    const noiseStep = Math.exp(-1 / (cfg.noiseDecay * sampleRate));
    const gritStep = Math.exp(-1 / ((isLand ? 0.095 : 0.065) * sampleRate));
    let thudEnv = 1, noiseEnv = 1, gritEnv = 1;
    let thudPhase = 0;

    const modeState = cfg.modes.map(([freq, dec, amp]) => ({
      w: (2 * Math.PI * freq * brightShift) / sampleRate,
      phase: r.range(0, Math.PI * 2),
      step: Math.exp(-1 / (dec * sampleRate)),
      env: amp,
    }));

    const avail = len - startIdx;
    for (let i = 0; i < avail; i++) {
      const atk = i < attackSamples ? i / attackSamples : 1;
      const w = r.next() * 2 - 1;

      // SVF bandpass for shaped noise burst
      low += fNorm * band;
      const high = w - low - dampQ * band;
      band += fNorm * high;

      // Pitch-dropping body thud
      const thudFreq = cfg.thudHz * brightShift * (0.62 + 0.38 * thudEnv);
      thudPhase += (2 * Math.PI * thudFreq) / sampleRate;
      let s = Math.sin(thudPhase) * cfg.thudGain * thudEnv + band * cfg.noiseGain * noiseEnv;

      // Metallic ring modes
      for (let m = 0; m < modeState.length; m++) {
        const ms = modeState[m];
        ms.phase += ms.w;
        s += Math.sin(ms.phase) * ms.env;
        ms.env *= ms.step;
      }

      // Granular dust / gravel crunch
      if (cfg.grit > 0) {
        gLow += gritF * gBand;
        const gHigh = w - gLow - 0.55 * gBand;
        gBand += gritF * gHigh;
        const grain = r.next() > 0.72 ? 1.5 : 0.35;
        s += gBand * cfg.grit * gritEnv * grain;
        gritEnv *= gritStep;
      }

      out[startIdx + i] += s * atk * gainScale;
      thudEnv *= thudStep;
      noiseEnv *= noiseStep;
    }
  };

  strike(0, 1.0, 1.0);
  if (secondAt < len) strike(secondAt, secondGain, isLand ? 0.96 : 1.14);

  // Short tail fade-out and peak normalization
  const fadeOut = Math.min(len, Math.max(1, Math.round(0.005 * sampleRate)));
  for (let i = 0; i < fadeOut; i++) {
    out[len - 1 - i] *= i / fadeOut;
  }
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const targetPeak = isLand ? 0.9 : 0.78;
  if (peak > 1e-6) {
    const norm = targetPeak / peak;
    for (let i = 0; i < len; i++) out[i] *= norm;
  }

  return out;
}

// Shooting-star shimmer: two detuned glassy threads falling from ~E7 toward
// ~C6 over a soft bandpass-noise whoosh that dwindles as the comet drops — the
// "comet wake" that tells the player something tore across the sky. Distinct
// from the radar pulse (a low sine sweep down to the ground) and the fast-travel
// cut (a falling airy swipe with a low anchor) — this one is high, glassy and
// slow-breathing.
function playCometCue(ctx, now, { vol, pitch, connectOut, cleanup, noiseBuf }) {
  const nodes = [];
  const fall = [
    [2093.0, 1567.98, 0.30], // E7 → G6
    [1975.5, 1396.91, 0.22], // E6-ish detune → F6
  ];
  for (const [f0, f1, gain] of fall) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(f1 * pitch, now + 0.92);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0006, now);
    env.gain.linearRampToValueAtTime(gain * vol, now + 0.09);
    env.gain.exponentialRampToValueAtTime(0.0006, now + 1.05);
    osc.connect(env);
    connectOut(env);
    osc.start(now);
    osc.stop(now + 1.10);
    nodes.push(osc, env);
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'bandpass';
  filt.Q.value = 3.4;
  filt.frequency.setValueAtTime(2600 * pitch, now);
  filt.frequency.exponentialRampToValueAtTime(420 * pitch, now + 0.85);
  const nEnv = ctx.createGain();
  nEnv.gain.setValueAtTime(0.0005, now);
  nEnv.gain.linearRampToValueAtTime(0.20 * vol, now + 0.12);
  nEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.0);
  src.connect(filt).connect(nEnv);
  connectOut(nEnv);
  src.start(now, Math.random() * 2, 1.05);
  nodes.push(src, filt, nEnv);

  // The noise source runs the full 1.05 s envelope, so it drives the cleanup.
  src.onended = () => cleanup(nodes);
}

function makeNoiseBuffer(ctx, seconds, color, seed) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(1, len, rate);
  const data = buf.getChannelData(0);
  const r = rng(seed);

  if (color === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = r.next() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    for (let i = 0; i < len; i++) data[i] = r.next() * 2 - 1;
  }

  // Equal-power crossfade at the seam so the buffer loops without a click.
  const seam = Math.min(Math.floor(rate * 0.05), Math.floor(len / 4));
  for (let i = 0; i < seam; i++) {
    const t = i / seam;
    const a = Math.sin(t * Math.PI * 0.5);
    const b = Math.cos(t * Math.PI * 0.5);
    const tail = len - seam + i;
    data[i] = data[i] * a + data[tail] * b;
  }
  return buf;
}

// Runs `build` while tallying the oscillators and panners it creates on `ctx`.
function countCreated(ctx, counts, build) {
  const { createOscillator, createPanner } = ctx;
  ctx.createOscillator = (...a) => { counts.oscillators++; return createOscillator.apply(ctx, a); };
  ctx.createPanner = (...a) => { counts.panners++; return createPanner.apply(ctx, a); };
  try {
    return build();
  } finally {
    delete ctx.createOscillator;
    delete ctx.createPanner;
  }
}

function setNodePos(node, x, y, z, t) {
  if (node.positionX) {
    node.positionX.setValueAtTime(x, t);
    node.positionY.setValueAtTime(y, t);
    node.positionZ.setValueAtTime(z, t);
  } else if (typeof node.setPosition === 'function') {
    node.setPosition(x, y, z);
  }
}

function setListenerOrientation(listener, fx, fy, fz, ux, uy, uz, t) {
  if (listener.forwardX) {
    listener.forwardX.setValueAtTime(fx, t);
    listener.forwardY.setValueAtTime(fy, t);
    listener.forwardZ.setValueAtTime(fz, t);
    listener.upX.setValueAtTime(ux, t);
    listener.upY.setValueAtTime(uy, t);
    listener.upZ.setValueAtTime(uz, t);
  } else if (typeof listener.setOrientation === 'function') {
    listener.setOrientation(fx, fy, fz, ux, uy, uz);
  }
}

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.volume = 0.6;
    this.muted = false;
    this.musicEnabled = true;
    this.unlocked = false;
    this.disabled = false;
    this._warned = false;
    this._lastTime = 0;
    this._lastLanded = null;
    this._bedMix = { station: 0, wind: 0, cabin: 0, suit: 0 };
    this._musicStep = 0;
    this._musicNextAt = 0;
    this._noise = null;
    this._nodes = null;
    this._voices = new Map(); // id -> live lazy ambient voice (see ambientVoices.js)
    this._bedCounts = { oscillators: 0, panners: 0 }; // static beds built at unlock
    this._prepared = null;
    this._reverbSend = null;
    this._reverbZones = null;
    this._footsteps = null;
    this._lastFootVariant = {};
    this.crystalHum = null; // { freq, gain, scanned, dist } from the last update()
    this.miningHum = null; // { gain, dist, active } from the last update()
    this.beaconHum = null; // { gain, dist, active } from the last update()
    this.spireHum = null; // { gain, dist, active } from the last update()
    this.cavityHum = null; // { gain, dist, active, res } from the last update()
    this.lensHum = null; // { gain, dist, active } from the last update()
    this.lanternHum = null; // { gain, fade, active } from the last update()
    this.frostHum = null; // { gain, fade, active } from the last update()
    this.saltHum = null; // { gain, fade, active } from the last update()
    this.duneHum = null; // { gain, fade, active } from the last update()
    this.riftHum = null; // { gain, fade, active } from the last update()
    this.tideHum = null; // { gain, fade, active } from the last update()
    this.shardHum = null; // { gain, fade, active } from the last update()
    this.umbralHum = null; // { gain, fade, active } from the last update()
    this.ringmereHum = null; // { gain, fade, active } from the last update()
    this.vigilHum = null; // { gain, fade, active } from the last update()
    this.auroraHum = null; // { gain, fade, active } from the last update()
    this.stormmereHum = null; // { gain, fade, active } from the last update()
    this.hollowHum = null; // { gain, dist, active } from the last update()
    this.vaneHum = null; // { gain, dist, active } from the last update()
    this.lagoonHum = null; // { gain, dist, active } from the last update()
    this.driftHum = null; // { gain, dist, active } from the last update()
    this.gateHum = null; // { gain, dist, active } from the last update()
    this.shelterHum = null; // { gain, dist, active } from the last update()
    this.wellHum = null; // { gain, dist, active } from the last update()
    this.cragHum = null; // { gain, dist, active } from the last update()
    this.cairnHum = null; // { gain, dist, active } from the last update()
    this.dialHum = null; // { gain, dist, active } from the last update()
    this.hornHum = null; // { gain, dist, active } from the last update()
    this.harpHum = null; // { gain, dist, active } from the last update()
    this.bellHum = null; // { gain, dist, active } from the last update()
    this.hearthHum = null; // { gain, dist, active } from the last update()
    this.sunstalkHum = null; // { gain, dist, active } from the last update()
    this.kiteHum = null; // { gain, dist, active, swell } from the last update()
    this.starwellHum = null; // { gain, dist, active } from the last update()
    this.hourglassHum = null; // { gain, dist, active } from the last update()
    this.sagetreeHum = null; // { gain, dist, active } from the last update()
    this.cometHum = null; // { gain, fade, active } from the last update()
    this.orbitHum = null; // { gain, spaceMix } from the last update()
    this._orbitPingTimer = 4.5; // seconds until the next sparse relay ping
    this.finaleActive = false; // Operation Harmonic Dawn is burning
    this.finalePad = null; // [hz, ...] of the last finale pad chord, or null

    if (typeof document !== 'undefined') {
      this._onVisibility = () => this._syncContextState();
      document.addEventListener('visibilitychange', this._onVisibility);
    }
  }

  // Register additional room zones (e.g. Shearwater compartments from ZONES)
  // so their ambient hum and Sabine reverb IRs are synthesized during prepare().
  registerZones(zones = []) {
    for (const z of zones) {
      if (!z?.id) continue;
      if (!(z.id in STATION_ZONES)) {
        STATION_ZONES[z.id] = { freq: 290, buzz: 0.009, level: 0.48 };
      }
      if (z.acoustics && !(z.id in ZONE_ACOUSTICS)) {
        ZONE_ACOUSTICS[z.id] = z.acoustics;
      }
    }
  }

  // Synthesize zone IRs and footstep PCM banks ahead of AudioContext unlock
  // so loading handles the CPU work with zero autoplay side effects.
  prepare(sampleRate = DEFAULT_SAMPLE_RATE) {
    if (this._prepared && this._prepared.sampleRate === sampleRate) return this._prepared;
    const irs = {};
    let idx = 1;
    for (const [zone, acoustics] of Object.entries(ZONE_ACOUSTICS)) {
      irs[zone] = generateZoneIR(acoustics, sampleRate, 1000 + idx * 37);
      idx++;
    }
    const footsteps = {};
    for (const surface of FOOTSTEP_SURFACES) {
      footsteps[surface] = { step: [], land: [] };
      for (let v = 0; v < FOOTSTEP_VARIANTS; v++) {
        footsteps[surface].step.push(generateFootstepSample(surface, 'step', v, sampleRate));
        footsteps[surface].land.push(generateFootstepSample(surface, 'land', v, sampleRate));
      }
    }
    this._prepared = { sampleRate, irs, footsteps };
    return this._prepared;
  }

  _fail(err) {
    this.disabled = true;
    if (!this._warned) {
      this._warned = true;
      console.warn('Sound disabled (Web Audio unavailable):', err);
    }
  }

  _init() {
    if (this.ctx || this.disabled) return Boolean(this.ctx);
    const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!Ctx) {
      this._fail(new Error('AudioContext not supported'));
      return false;
    }
    try {
      const ctx = new Ctx({ latencyHint: 'interactive' });
      const master = ctx.createGain();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.master = master;
      this.compressor = compressor;
      const prepared = this.prepare(ctx.sampleRate);
      this._noise = {
        white: makeNoiseBuffer(ctx, 4, 'white', 505),
        pink: makeNoiseBuffer(ctx, 4, 'pink', 909),
      };
      this._footsteps = this._uploadFootsteps(ctx, prepared.footsteps);
      this._nodes = countCreated(ctx, this._bedCounts, () => this._buildGraph(ctx, master, this._noise, prepared.irs));
      return true;
    } catch (err) {
      this._fail(err);
      return false;
    }
  }

  _loopNoise(ctx, buffer, offset = 0) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(0, offset % buffer.duration);
    return src;
  }

  _uploadFootsteps(ctx, rawFootsteps) {
    const bank = {};
    for (const surface of FOOTSTEP_SURFACES) {
      bank[surface] = { step: [], land: [] };
      for (const kind of ['step', 'land']) {
        for (const pcm of rawFootsteps[surface][kind]) {
          const buf = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
          buf.getChannelData(0).set(pcm);
          bank[surface][kind].push(buf);
        }
      }
    }
    return bank;
  }

  _buildGraph(ctx, master, noise, rawIRs) {
    // --- Station room tone (bay / hallway / pod / airlock)
    const stationBus = ctx.createGain();
    stationBus.gain.value = 0;
    stationBus.connect(master);

    const stationFilter = ctx.createBiquadFilter();
    stationFilter.type = 'lowpass';
    stationFilter.frequency.value = STATION_ZONES.bay.freq;
    stationFilter.Q.value = 0.7;
    stationFilter.connect(stationBus);

    const stNoise = this._loopNoise(ctx, noise.pink, 0.2);
    const stNoiseGain = ctx.createGain();
    stNoiseGain.gain.value = 0.2;
    stNoise.connect(stNoiseGain).connect(stationFilter);

    const stHum1 = ctx.createOscillator();
    stHum1.type = 'sine';
    stHum1.frequency.value = 58;
    const stHum1Gain = ctx.createGain();
    stHum1Gain.gain.value = 0.048;
    stHum1.connect(stHum1Gain).connect(stationFilter);
    stHum1.start();

    const stHum2 = ctx.createOscillator();
    stHum2.type = 'triangle';
    stHum2.frequency.value = 116;
    const stHum2Gain = ctx.createGain();
    stHum2Gain.gain.value = 0.015;
    stHum2.connect(stHum2Gain).connect(stationFilter);
    stHum2.start();

    const stBuzz = ctx.createOscillator();
    stBuzz.type = 'sawtooth';
    stBuzz.frequency.value = 120;
    const stBuzzFilter = ctx.createBiquadFilter();
    stBuzzFilter.type = 'bandpass';
    stBuzzFilter.frequency.value = 360;
    stBuzzFilter.Q.value = 3.0;
    const stBuzzGain = ctx.createGain();
    stBuzzGain.gain.value = STATION_ZONES.bay.buzz;
    stBuzz.connect(stBuzzFilter).connect(stBuzzGain).connect(stationBus);
    stBuzz.start();

    const stLfo = ctx.createOscillator();
    stLfo.type = 'sine';
    stLfo.frequency.value = 0.11;
    const stLfoGain = ctx.createGain();
    stLfoGain.gain.value = 30;
    stLfo.connect(stLfoGain).connect(stationFilter.frequency);
    stLfo.start();

    // --- Serath wind (outdoors)
    const windBus = ctx.createGain();
    windBus.gain.value = 0;
    windBus.connect(master);

    const windNoise = this._loopNoise(ctx, noise.pink, 1.3);
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 280;
    windFilter.Q.value = 1.6;
    const windGustGain = ctx.createGain();
    windGustGain.gain.value = 0.42;
    windNoise.connect(windFilter).connect(windGustGain).connect(windBus);

    const windLfoF = ctx.createOscillator();
    windLfoF.type = 'sine';
    windLfoF.frequency.value = 0.13;
    const windLfoFGain = ctx.createGain();
    windLfoFGain.gain.value = 110;
    windLfoF.connect(windLfoFGain).connect(windFilter.frequency);
    windLfoF.start();

    const windLfoG = ctx.createOscillator();
    windLfoG.type = 'sine';
    windLfoG.frequency.value = 0.19;
    const windLfoGGain = ctx.createGain();
    windLfoGGain.gain.value = 0.14;
    windLfoG.connect(windLfoGGain).connect(windGustGain.gain);
    windLfoG.start();

    const windHighNoise = this._loopNoise(ctx, noise.white, 0.7);
    const windHighFilter = ctx.createBiquadFilter();
    windHighFilter.type = 'bandpass';
    windHighFilter.frequency.value = 820;
    windHighFilter.Q.value = 2.8;
    const windHighGain = ctx.createGain();
    windHighGain.gain.value = 0.055;
    windHighNoise.connect(windHighFilter).connect(windHighGain).connect(windBus);

    const windHighLfo = ctx.createOscillator();
    windHighLfo.type = 'sine';
    windHighLfo.frequency.value = 0.085;
    const windHighLfoGain = ctx.createGain();
    windHighLfoGain.gain.value = 180;
    windHighLfo.connect(windHighLfoGain).connect(windHighFilter.frequency);
    windHighLfo.start();

    // --- Shuttle cabin hum (cabin / cockpit / space)
    const cabinBus = ctx.createGain();
    cabinBus.gain.value = 0;
    cabinBus.connect(master);

    const cabinFilter = ctx.createBiquadFilter();
    cabinFilter.type = 'lowpass';
    cabinFilter.frequency.value = 260;
    cabinFilter.Q.value = 0.9;
    cabinFilter.connect(cabinBus);

    const cabNoise = this._loopNoise(ctx, noise.pink, 2.4);
    const cabNoiseGain = ctx.createGain();
    cabNoiseGain.gain.value = 0.15;
    cabNoise.connect(cabNoiseGain).connect(cabinFilter);

    const cabOsc1 = ctx.createOscillator();
    cabOsc1.type = 'sine';
    cabOsc1.frequency.value = 74;
    const cabOsc1Gain = ctx.createGain();
    cabOsc1Gain.gain.value = 0.042;
    cabOsc1.connect(cabOsc1Gain).connect(cabinFilter);
    cabOsc1.start();

    const cabOsc2 = ctx.createOscillator();
    cabOsc2.type = 'triangle';
    cabOsc2.frequency.value = 148;
    const cabOsc2Gain = ctx.createGain();
    cabOsc2Gain.gain.value = 0.014;
    cabOsc2.connect(cabOsc2Gain).connect(cabinFilter);
    cabOsc2.start();

    const cabLfo = ctx.createOscillator();
    cabLfo.type = 'sine';
    cabLfo.frequency.value = 0.23;
    const cabLfoGain = ctx.createGain();
    cabLfoGain.gain.value = 24;
    cabLfo.connect(cabLfoGain).connect(cabinFilter.frequency);
    cabLfo.start();

    // --- Rover motor (two detuned saw oscillators + filtered noise)
    const roverBus = ctx.createGain();
    roverBus.gain.value = 0;
    roverBus.connect(master);

    const roverFilter = ctx.createBiquadFilter();
    roverFilter.type = 'lowpass';
    roverFilter.frequency.value = 240;
    roverFilter.Q.value = 1.4;
    roverFilter.connect(roverBus);

    const roverOscGain = ctx.createGain();
    roverOscGain.gain.value = 0.14;
    roverOscGain.connect(roverFilter);

    const roverOsc1 = ctx.createOscillator();
    roverOsc1.type = 'sawtooth';
    roverOsc1.frequency.value = 44;
    roverOsc1.connect(roverOscGain);
    roverOsc1.start();

    const roverOsc2 = ctx.createOscillator();
    roverOsc2.type = 'sawtooth';
    roverOsc2.frequency.value = 44;
    roverOsc2.detune.value = 14;
    roverOsc2.connect(roverOscGain);
    roverOsc2.start();

    const roverNoise = this._loopNoise(ctx, noise.pink, 0.9);
    const roverNoiseFilter = ctx.createBiquadFilter();
    roverNoiseFilter.type = 'bandpass';
    roverNoiseFilter.frequency.value = 300;
    roverNoiseFilter.Q.value = 1.2;
    const roverNoiseGain = ctx.createGain();
    roverNoiseGain.gain.value = 0.12;
    roverNoise.connect(roverNoiseFilter).connect(roverNoiseGain).connect(roverBus);

    // --- Shuttle thruster roar (filtered noise + high-pass that thins in space)
    const thrusterBus = ctx.createGain();
    thrusterBus.gain.value = 0;
    thrusterBus.connect(master);

    const thrusterHP = ctx.createBiquadFilter();
    thrusterHP.type = 'highpass';
    thrusterHP.frequency.value = 40;
    thrusterHP.Q.value = 0.8;
    thrusterHP.connect(thrusterBus);

    const thrusterLP = ctx.createBiquadFilter();
    thrusterLP.type = 'lowpass';
    thrusterLP.frequency.value = 360;
    thrusterLP.Q.value = 1.0;
    thrusterLP.connect(thrusterHP);

    const thrustPink = this._loopNoise(ctx, noise.pink, 1.8);
    const thrustPinkGain = ctx.createGain();
    thrustPinkGain.gain.value = 0.7;
    thrustPink.connect(thrustPinkGain).connect(thrusterLP);

    const thrustWhite = this._loopNoise(ctx, noise.white, 2.9);
    const thrustWhiteGain = ctx.createGain();
    thrustWhiteGain.gain.value = 0.25;
    thrustWhite.connect(thrustWhiteGain).connect(thrusterLP);

    // --- EVA thruster pack (low rumble + filtered hiss; fades in with thrust)
    const evaBus = ctx.createGain();
    evaBus.gain.value = 0;
    evaBus.connect(master);

    const evaFilter = ctx.createBiquadFilter();
    evaFilter.type = 'bandpass';
    evaFilter.frequency.value = 760;
    evaFilter.Q.value = 0.9;
    evaFilter.connect(evaBus);

    const evaNoise = this._loopNoise(ctx, noise.pink, 3.1);
    const evaNoiseGain = ctx.createGain();
    evaNoiseGain.gain.value = 0.55;
    evaNoise.connect(evaNoiseGain).connect(evaFilter);

    const evaHiss = this._loopNoise(ctx, noise.white, 3.6);
    const evaHissFilter = ctx.createBiquadFilter();
    evaHissFilter.type = 'highpass';
    evaHissFilter.frequency.value = 1400;
    const evaHissGain = ctx.createGain();
    evaHissGain.gain.value = 0.12;
    evaHiss.connect(evaHissFilter).connect(evaHissGain).connect(evaBus);

    const evaRumble = ctx.createOscillator();
    evaRumble.type = 'sine';
    evaRumble.frequency.value = 52;
    const evaRumbleGain = ctx.createGain();
    evaRumbleGain.gain.value = 0.028;
    evaRumble.connect(evaRumbleGain).connect(evaBus);
    evaRumble.start();

    // --- EVA suit interior: a quiet, warm "inside the suit" bed (filtered noise
    // + low hum + a slow filter sway). Replaces the space-flight cabin hum in the
    // spacewalk so the suit reads as isolated from the open vacuum.
    const suitBus = ctx.createGain();
    suitBus.gain.value = 0;
    suitBus.connect(master);
    const suitFilter = ctx.createBiquadFilter();
    suitFilter.type = 'lowpass';
    suitFilter.frequency.value = 170;
    suitFilter.Q.value = 0.8;
    suitFilter.connect(suitBus);
    const suitNoise = this._loopNoise(ctx, noise.pink, 2.9);
    const suitNoiseGain = ctx.createGain();
    suitNoiseGain.gain.value = 0.16;
    suitNoise.connect(suitNoiseGain).connect(suitFilter);
    const suitHum = ctx.createOscillator();
    suitHum.type = 'sine';
    suitHum.frequency.value = 46;
    const suitHumGain = ctx.createGain();
    suitHumGain.gain.value = 0.045;
    suitHum.connect(suitHumGain).connect(suitFilter);
    suitHum.start();
    const suitLfo = ctx.createOscillator();
    suitLfo.type = 'sine';
    suitLfo.frequency.value = 0.17;
    const suitLfoGain = ctx.createGain();
    suitLfoGain.gain.value = 36;
    suitLfo.connect(suitLfoGain).connect(suitFilter.frequency);
    suitLfo.start();

    // --- Per-zone convolution reverb (footsteps, doors, one-shots only; ambient beds stay dry)
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 1;
    const reverbZones = {};
    for (const [zone, ir] of Object.entries(rawIRs)) {
      const irBuf = ctx.createBuffer(2, ir.left.length, ctx.sampleRate);
      irBuf.getChannelData(0).set(ir.left);
      irBuf.getChannelData(1).set(ir.right);

      const send = ctx.createGain();
      send.gain.value = 0;
      const conv = ctx.createConvolver();
      // Equivalent to ConvolverNode({ disableNormalization: true }): preserve our equal-energy IR scaling.
      conv.normalize = false;
      conv.buffer = irBuf;

      reverbSend.connect(send);
      send.connect(conv);
      conv.connect(master);
      reverbZones[zone] = { send, conv, mix: 0 };
    }
    this._reverbSend = reverbSend;
    this._reverbZones = reverbZones;

    // Core drone, crystal, orbit, sky shimmers and landmark hums are lazy
    // ambient voices (src/ambientVoices.js): update() builds each one only
    // while it is audible and retires it once silent.

    // --- Generative Space-Ambient Pad Synthesizer (subtle, adaptive, toggleable)
    const musicBus = ctx.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(master);
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 620;
    musicFilter.Q.value = 0.7;
    musicFilter.connect(musicBus);

    const padVoices = [220, 277.18, 329.63, 440].map((hz, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.value = hz;
      o.detune.value = (i - 1.5) * 4.5;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.28 : 0.16;
      o.connect(g).connect(musicFilter);
      o.start();
      return o;
    });
    const musicLfo = ctx.createOscillator();
    musicLfo.type = 'sine';
    musicLfo.frequency.value = 0.06;
    const musicLfoGain = ctx.createGain();
    musicLfoGain.gain.value = 210;
    musicLfo.connect(musicLfoGain).connect(musicFilter.frequency);
    musicLfo.start();

    return {
      stationBus, stationFilter, stBuzzGain,
      windBus, windFilter,
      cabinBus,
      suitBus, suitFilter,
      roverBus, roverFilter, roverOsc1, roverOsc2, roverNoiseFilter,
      thrusterBus, thrusterLP, thrusterHP,
      evaBus, evaFilter, evaHissFilter, evaRumble,
      musicBus, musicFilter, padVoices,
    };
  }

  // The expedition loop stops on the title and during Sky Run. Fade its
  // continuous beds until the next world update restores their levels.
  // Builds a lazy ambient voice while its target is audible, retunes it via
  // `tune`, and retires it (stops and disconnects every node) once it has sat
  // silent past its grace period. Returns whether the voice is audible.
  _driveVoice(def, target, now, tune) {
    let v = this._voices.get(def.id);
    if (target > def.threshold) {
      if (!v) {
        v = createAmbientVoice(this.ctx, def, { out: this.master, reverb: this._reverbSend, noise: this._noise });
        this._voices.set(def.id, v);
      }
      v.silentSince = null;
      tune?.(v);
      v.bus.gain.setTargetAtTime(target, now, def.gainTc); // always glide: a jump would click
      v.fresh = false;
      return true;
    }
    if (v) {
      v.bus.gain.setTargetAtTime(0, now, def.gainTc);
      if (v.silentSince === null) v.silentSince = now;
      else if (now - v.silentSince >= Math.max(VOICE_GRACE_SEC, def.gainTc * 6)) {
        retireAmbientVoice(v);
        this._voices.delete(def.id);
      }
    }
    return false;
  }

  // Live Web Audio sources: the static beds plus whichever lazy voices are
  // currently built. Used by the playthrough to bound idle DSP.
  ambientStats() {
    let oscillators = this._bedCounts.oscillators;
    let panners = this._bedCounts.panners;
    for (const v of this._voices.values()) {
      oscillators += v.oscillators;
      if (v.panner) panners++;
    }
    return { oscillators, panners, voices: [...this._voices.keys()] };
  }

  fadeWorld() {
    if (!this._nodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [name, node] of Object.entries(this._nodes)) {
      if (name.endsWith('Bus') && node.gain) node.gain.setTargetAtTime(0, now, .08);
    }
    // Lazy ambient voices fade too; once silent past their grace the next
    // update() retires them.
    for (const v of this._voices.values()) {
      v.bus.gain.setTargetAtTime(0, now, .08);
      if (v.silentSince === null) v.silentSince = now;
    }
  }

  _syncContextState() {
    if (!this.ctx || this.disabled) return;
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (this.muted || hidden || !this.unlocked) {
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  unlock() {
    if (this.disabled) return;
    if (!this._init()) return;
    this.unlocked = true;
    this._syncContextState();
  }

  setVolume(v) {
    this.volume = clamp(Number(v) || 0, 0, 1);
    if (this.ctx && this.master && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.02);
    this._syncContextState();
  }

  setMusic(on) {
    this.musicEnabled = Boolean(on);
  }

  // Arm/disarm the Harmonic Dawn pad reshape. The chord snaps on the very next
  // update() (the breathing timer is zeroed), so the aurora is audibly awake
  // the moment it ignites.
  setFinale(active) {
    this.finaleActive = Boolean(active);
    this._musicStep = 0;
    if (this.finaleActive) this._musicNextAt = 0;
    else this.finalePad = null;
  }

  _updateListener(camera, now) {
    if (!camera || !this.ctx) return;
    const m = camera.matrixWorld?.elements;
    if (!m) return;
    const listener = this.ctx.listener;
    setNodePos(listener, m[12], m[13], m[14], now);
    let fx = -m[8], fy = -m[9], fz = -m[10];
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    let ux = m[4], uy = m[5], uz = m[6];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    setListenerOrientation(listener, fx, fy, fz, ux, uy, uz, now);
  }

  update(opts = {}) {
    const { zone = 'bay', camera, rover, shuttle, spaceMix = 0, coreMode = 'CRUISE', aboard = false, evaThrust = 0, crystal = null } = opts;
    if (this.disabled || !this.ctx || !this.unlocked || !this._nodes) return;
    if (this.ctx.state !== 'running') {
      if (shuttle) this._lastLanded = shuttle.landed;
      return;
    }

    const now = this.ctx.currentTime;
    const dt = this._lastTime ? clamp(now - this._lastTime, 0, 0.1) : 1 / 60;
    this._lastTime = now;
    const n = this._nodes;

    this._updateListener(camera, now);

    // --- Ambient bed selection & equal-power crossfade (~0.5 s)
    const inStation = zone in STATION_ZONES;
    const inCabin = zone === 'cabin' || zone === 'cockpit' || zone === 'space';
    const inSuit = zone === 'eva';
    const flying = Boolean(shuttle && !shuttle.landed && (zone === 'cockpit' || zone === 'space'));
    const targets = {
      station: inStation ? 1 : 0,
      wind: zone === 'outdoors' || zone === 'miningCamp' ? 1 : (flying ? (shuttle.cockpit ? 0.35 : 0.85) : 0),
      cabin: inCabin ? 1 : 0,
      suit: inSuit ? 1 : 0,
    };

    const step = dt / FADE_SEC;
    for (const key of ['station', 'wind', 'cabin', 'suit']) {
      const target = targets[key];
      const cur = this._bedMix[key];
      this._bedMix[key] = cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
    }

    const stCfg = STATION_ZONES[zone] || STATION_ZONES.bay;
    const stGain = Math.sin(this._bedMix.station * Math.PI * 0.5) * stCfg.level;
    n.stationBus.gain.setTargetAtTime(stGain, now, 0.03);
    n.stationFilter.frequency.setTargetAtTime(stCfg.freq, now, 0.18);
    n.stBuzzGain.gain.setTargetAtTime(stCfg.buzz, now, 0.18);

    const alt = Math.max(0, camera?.position?.y ?? 0);
    const altBoost = 1 + clamp(alt / 200, 0, 1) * 0.7;
    const atmo = clamp(1 - spaceMix, 0, 1);
    const windGain = Math.sin(this._bedMix.wind * Math.PI * 0.5) * 0.65 * altBoost * atmo;
    n.windBus.gain.setTargetAtTime(windGain, now, 0.04);
    n.windFilter.frequency.setTargetAtTime(260 + clamp(alt / 250, 0, 1) * 180, now, 0.15);

    const cabinLevel = zone === 'space' ? 0.48 : 0.55;
    const cabinGain = Math.sin(this._bedMix.cabin * Math.PI * 0.5) * cabinLevel;
    n.cabinBus.gain.setTargetAtTime(cabinGain, now, 0.03);

    // --- Suit interior bed: quiet and warm, replacing the space-flight cabin hum
    const suitGain = Math.sin(this._bedMix.suit * Math.PI * 0.5) * 0.34;
    n.suitBus?.gain.setTargetAtTime(suitGain, now, 0.04);

    // --- Per-zone reverb send crossfade (~0.3 s); outdoors & space fade all sends to 0 (dry)
    if (this._reverbZones) {
      const rStep = dt / REVERB_FADE_SEC;
      for (const [zName, rz] of Object.entries(this._reverbZones)) {
        const target = zName === zone ? 1 : 0;
        if (rz.mix !== target) {
          rz.mix = rz.mix < target ? Math.min(target, rz.mix + rStep) : Math.max(target, rz.mix - rStep);
          const wet = Math.sin(rz.mix * Math.PI * 0.5) * REVERB_WET_GAIN;
          rz.send.gain.setTargetAtTime(wet, now, 0.02);
        }
      }
    }

    // --- Rover motor
    const speed = rover ? Math.abs(rover.speed) : 0;
    const throttle = rover ? Math.abs(rover.throttle || 0) : 0;
    const parked = speed < 0.08 && throttle < 0.01;
    const rFreq = 44 + speed * 4.2;
    n.roverOsc1.frequency.setTargetAtTime(rFreq, now, 0.04);
    n.roverOsc2.frequency.setTargetAtTime(rFreq, now, 0.04);
    n.roverFilter.frequency.setTargetAtTime(220 + speed * 45 + throttle * 140, now, 0.05);
    n.roverNoiseFilter.frequency.setTargetAtTime(280 + speed * 28, now, 0.05);
    const rGain = parked ? 0 : clamp(0.12 + speed * 0.016 + throttle * 0.18, 0, 0.55);
    n.roverBus.gain.setTargetAtTime(rGain, now, 0.05);

    // --- Shuttle thruster + lift-off / landing cues
    if (shuttle) {
      const thrust = clamp(shuttle.thrust, 0, 1);
      const sp = clamp(shuttle.space, 0, 1);
      const landed = Boolean(shuttle.landed);
      n.thrusterLP.frequency.setTargetAtTime(240 + thrust * 1100, now, 0.05);
      n.thrusterHP.frequency.setTargetAtTime(lerp(40, 420, sp), now, 0.08);
      const tGain = (landed && thrust < 0.01)
        ? 0
        : (landed ? thrust * 0.48 : 0.05 + thrust * 0.45) * lerp(1, 0.65, sp);
      n.thrusterBus.gain.setTargetAtTime(tGain, now, 0.04);

      if (this._lastLanded !== null && this._lastLanded !== landed) {
        this.play(landed ? 'landing' : 'liftoff');
      }
      this._lastLanded = landed;
    }

    // --- EVA thruster pack: propulsion hiss + rumble fade in with thrust
    if (n.evaBus) {
      const t = clamp(evaThrust, 0, 1);
      const eGain = t <= 0.02 ? 0 : 0.035 + t * 0.33;
      n.evaBus.gain.setTargetAtTime(eGain, now, 0.07);
      n.evaFilter.frequency.setTargetAtTime(620 + t * 620, now, 0.09);
      n.evaHissFilter.frequency.setTargetAtTime(1200 + t * 900, now, 0.09);
      n.evaRumble.frequency.setTargetAtTime(46 + t * 22, now, 0.1);
    }

    // --- Engineering Harmonic Drive Core resonant drone (aboard only)
    {
      const coreZoneGain = !aboard ? 0 : (zone === 'engineering' ? 0.24 : zone === 'concourse' || zone === 'hangar' ? 0.09 : 0.015);
      const modeFreq = coreMode === 'OVERDRIVE' ? 82.4 : coreMode === 'STANDBY' ? 55.0 : 65.4;
      const modeMult = coreMode === 'OVERDRIVE' ? 1.35 : coreMode === 'STANDBY' ? 0.55 : 1.0;
      this._driveVoice(CORE_VOICE, coreZoneGain * modeMult, now, (v) => {
        setVoiceParam(v, v.oscs[0].frequency, modeFreq, now, 0.35);
        setVoiceParam(v, v.oscs[1].frequency, modeFreq * 2.0, now, 0.35);
        setVoiceParam(v, v.filter.frequency, coreMode === 'OVERDRIVE' ? 520 : 240, now, 0.35);
      });
    }

    // --- Serath crystal resonance hum: quiet spatial hum for the nearest
    // cluster, pitched to it and dimmed once scanned.
    if (crystal) {
      const d = Number.isFinite(crystal.dist) ? crystal.dist : 0;
      const closeness = clamp(1 - d / 40, 0, 1);
      const scanned = Boolean(crystal.scanned);
      const target = closeness * (scanned ? 0.42 : 1) * 0.11;
      const freq = Number.isFinite(crystal.freq) ? crystal.freq : 412;
      this._driveVoice(CRYSTAL_VOICE, target, now, (v) => {
        setNodePos(v.panner, crystal.x ?? 0, crystal.y ?? 0, crystal.z ?? 0, now);
        setVoiceParam(v, v.oscs[0].frequency, freq, now, 0.12);
        setVoiceParam(v, v.oscs[1].frequency, freq * 0.5, now, 0.12);
      });
      this.crystalHum = { freq: Math.round(freq), gain: target, scanned, dist: d };
    } else {
      this._driveVoice(CRYSTAL_VOICE, 0, now);
      this.crystalHum = null;
    }

    // --- Sky-body shimmers and landmark hums, driven from their tables.
    const air = 1 - clamp(spaceMix, 0, 1);
    for (const def of AMBIENT_VOICE_DEFS) {
      const input = opts[def.key] ?? (def.kind === 'sky' ? opts.sky : opts.landmarks)?.[def.key] ?? null;
      const live = input?.active === true && !this.disabled;
      const x = def.kind === 'sky'
        ? clamp(Number.isFinite(input?.fade) ? input.fade : 0, 0, 1)
        : clamp(1 - (Number.isFinite(input?.dist) ? input.dist : Infinity) / def.range, 0, 1);
      const m = def.mod ? def.mod(input, now) : 0;
      const target = live ? x * def.level * (def.scale ? def.scale(m) : 1) * air : 0;
      const audible = this._driveVoice(def, target, now, (v) => {
        if (v.panner) setNodePos(v.panner, input?.x ?? 0, input?.y ?? 0, input?.z ?? 0, now);
        tuneAmbientVoice(v, x, m, now);
      });
      this[def.hum] = audible
        ? {
          gain: target,
          ...(def.kind === 'sky' ? { fade: x } : { dist: Number.isFinite(input?.dist) ? input.dist : Infinity }),
          active: true,
          ...def.report?.(input, m),
        }
        : null;
    }

    // --- Orbital ambience: a low breathing star-drone that fades in with
    // depth into Serath's orbit, plus sparse distant relay pings like a far
    // survey station answering in the dark. Unlike the cabin hum (an interior)
    // and the wind bed (the atmosphere), this is the sound of deep space. It
    // plays at full weight in the open outside view, but thins to a quiet
    // presence in the cockpit — the vacuum read as a thin presence beyond the
    // canopy, never a doubling of the interior hum.
    {
      const orbitalness = clamp((spaceMix - 0.42) / 0.5, 0, 1);
      const ease = orbitalness * orbitalness * (3 - 2 * orbitalness);
      const flyingCockpit = Boolean(shuttle && !shuttle.landed && shuttle.cockpit);
      const target = ease * (flyingCockpit ? 0.14 : 0.34);
      this._driveVoice(ORBIT_VOICE, target, now);
      this.orbitHum = target > 0.004 ? { gain: target, spaceMix: clamp(spaceMix, 0, 1) } : null;

      // Sparse distant relay ping: one soft glass bell every ~7–15 s while deep
      // in orbit, low and far, so the belt reads as an inhabited frontier.
      this._orbitPingTimer -= dt;
      if (this._orbitPingTimer <= 0) {
        if (orbitalness > 0.6 && !this.muted && !this.disabled && this.unlocked && this.ctx.state === 'running') {
          const scale = [659.25, 783.99, 987.77, 1174.66];
          const hz = scale[Math.floor(Math.random() * scale.length)];
          this.play('orbitPing', { gain: 0.30, freq: hz });
        }
        this._orbitPingTimer = 7 + Math.random() * 8;
      }
    }

    // --- Generative Space-Ambient Synth Pad (slow pentatonic harmonic breathing)
    if (n.musicBus) {
      const wantMusic = this.musicEnabled ? (this.finaleActive ? 0.09 : 0.075) : 0;
      n.musicBus.gain.setTargetAtTime(wantMusic, now, 0.8);
      if (this.musicEnabled && now >= this._musicNextAt) {
        // The finale keeps a tighter breathing rhythm (~6.5 s vs ~9.5 s) so the
        // aurora reads as a live spectacle, not a set piece.
        this._musicNextAt = now + (this.finaleActive ? 6.5 : 9.5);
        const chords = this.finaleActive
          ? FINALE_PAD_CHORDS
          : spaceMix > 0.5
            ? [[146.83, 220.0, 293.66, 440.0], [164.81, 246.94, 329.63, 493.88], [130.81, 196.0, 293.66, 392.0], [146.83, 220.0, 329.63, 493.88]]
            : aboard
              ? [[130.81, 196.0, 246.94, 329.63], [146.83, 220.0, 261.63, 392.0], [110.0, 164.81, 246.94, 329.63], [130.81, 196.0, 293.66, 392.0]]
              : [[174.61, 220.0, 261.63, 392.0], [146.83, 220.0, 293.66, 349.23], [130.81, 196.0, 261.63, 329.63], [164.81, 220.0, 293.66, 392.0]];
        const ch = chords[this._musicStep];
        this._musicStep = (this._musicStep + 1) % 4;
        n.padVoices.forEach((osc, idx) => osc.frequency.setTargetAtTime(ch[idx], now, 2.2));
        this.finalePad = this.finaleActive ? ch.map((hz) => Math.round(hz)) : null;
      } else if (!this.finaleActive) {
        this.finalePad = null;
      }
    }
  }

  play(name, { at, gain = 1, pitch = 1, freq = null, delay = 0 } = {}) {
    if (this.disabled || !this.ctx || !this.unlocked || this.muted || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vol = clamp(gain, 0, 2);

    let dest = this.master;
    let panner = null;
    if (at && typeof at.x === 'number') {
      panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 2.2;
      panner.maxDistance = 45;
      panner.rolloffFactor = 1.2;
      setNodePos(panner, at.x, at.y, at.z, now);
      panner.connect(this.master);
      if (this._reverbSend) panner.connect(this._reverbSend);
      dest = panner;
    }

    const connectOut = (node) => {
      node.connect(dest);
      if (!panner && this._reverbSend) node.connect(this._reverbSend);
    };

    const cleanup = (nodes) => {
      for (const nd of nodes) {
        try { nd.disconnect(); } catch { /* ignore */ }
      }
      if (panner) {
        try { panner.disconnect(); } catch { /* ignore */ }
      }
    };

    if (name === 'door') {
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.2;
      filt.frequency.setValueAtTime(260, now);
      filt.frequency.exponentialRampToValueAtTime(920, now + 0.16);
      filt.frequency.exponentialRampToValueAtTime(320, now + 0.48);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.42 * vol, now + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.5);

      src.connect(filt).connect(env);
      connectOut(env);
      src.onended = () => cleanup([src, filt, env]);
      src.start(now, Math.random() * 2, 0.52);
    } else if (name === 'liftoff') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(112, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.48);
      const oEnv = ctx.createGain();
      oEnv.gain.setValueAtTime(0.001, now);
      oEnv.gain.linearRampToValueAtTime(0.55 * vol, now + 0.025);
      oEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.52);
      osc.connect(oEnv);
      connectOut(oEnv);
      osc.start(now);
      osc.stop(now + 0.54);

      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(240, now);
      filt.frequency.exponentialRampToValueAtTime(75, now + 0.46);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.001, now);
      nEnv.gain.linearRampToValueAtTime(0.32 * vol, now + 0.03);
      nEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, 0.4, 0.5);

      osc.onended = () => cleanup([osc, oEnv, src, filt, nEnv]);
    } else if (name === 'landing') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(86, now);
      osc.frequency.exponentialRampToValueAtTime(26, now + 0.24);
      const oEnv = ctx.createGain();
      oEnv.gain.setValueAtTime(0.001, now);
      oEnv.gain.linearRampToValueAtTime(0.52 * vol, now + 0.012);
      oEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
      osc.connect(oEnv);
      connectOut(oEnv);
      osc.start(now);
      osc.stop(now + 0.3);

      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 130;
      filt.Q.value = 1.4;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.001, now);
      nEnv.gain.linearRampToValueAtTime(0.36 * vol, now + 0.01);
      nEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, 1.1, 0.24);

      osc.onended = () => cleanup([osc, oEnv, src, filt, nEnv]);
    } else if (name === 'dock') {
      // Autopilot engage: a soft ascending two-tone chime over a low rumble,
      // clearly distinct from the generic dock-door swoosh and from liftoff.
      const seq = [[440, 0], [554.37, 0.09], [659.25, 0.18]];
      const nodes = [];
      seq.forEach(([hz, delay], idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0005, st);
        env.gain.linearRampToValueAtTime(0.17 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.5);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.52);
        nodes.push(osc, env);
        if (idx === seq.length - 1) osc.onended = () => cleanup(nodes);
      });
      const rum = ctx.createOscillator();
      rum.type = 'triangle';
      rum.frequency.setValueAtTime(82, now);
      rum.frequency.exponentialRampToValueAtTime(56, now + 0.5);
      const rEnv = ctx.createGain();
      rEnv.gain.setValueAtTime(0.0008, now);
      rEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.05);
      rEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.62);
      rum.connect(rEnv);
      connectOut(rEnv);
      rum.start(now);
      rum.stop(now + 0.64);
      rum.onended = () => cleanup([rum, rEnv]);
    } else if (name === 'shutter') {
      // Photo-mode capture: a tight mechanical click (band-limited noise) with
      // a small reflective ping behind it — the soft "clack" of a shutter.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(2350, now);
      filt.Q.value = 4.5;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0008, now);
      nEnv.gain.linearRampToValueAtTime(0.36 * vol, now + 0.007);
      nEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.085);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, Math.random() * 2, 0.1);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480 * pitch, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(920 * pitch, now + 0.15);
      const oEnv = ctx.createGain();
      oEnv.gain.setValueAtTime(0.0006, now + 0.05);
      oEnv.gain.linearRampToValueAtTime(0.1 * vol, now + 0.062);
      oEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.21);
      osc.connect(oEnv);
      connectOut(oEnv);
      osc.start(now + 0.05);
      osc.stop(now + 0.23);
      osc.onended = () => cleanup([src, filt, nEnv, osc, oEnv]);
    } else if (name === 'scan' || name === 'gate') {
      const notes = name === 'gate' ? [392, 587.33, 784, 1174.66] : [330, 440, 554.37, 659.25];
      const nodes = [];
      notes.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        const st = now + i * 0.065;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0005, st);
        env.gain.linearRampToValueAtTime(0.16 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0005, st + 0.52);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.55);
        nodes.push(osc, env);
        if (i === notes.length - 1) osc.onended = () => cleanup(nodes);
      });
    } else if (name === 'chime' || name === 'alert' || name === 'coreShift') {
      const osc = ctx.createOscillator();
      osc.type = name === 'coreShift' ? 'sawtooth' : 'triangle';
      const f0 = name === 'coreShift' ? 110 * pitch : name === 'alert' ? 440 : 620 * pitch;
      const f1 = name === 'coreShift' ? 220 * pitch : name === 'alert' ? 554.37 : 880 * pitch;
      const dur = name === 'coreShift' ? 0.55 : 0.24;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + dur * 0.7);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = name === 'coreShift' ? 520 : 2400;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.22 * vol, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      osc.onended = () => cleanup([osc, filt, env]);
    } else if (name === 'flip') {
      // Reversal field flip: two glassy partials sliding against each other
      // to make the half-cycle reversal legible as a sound, then settling.
      const gates = [[620, 880], [880, 620]];
      const [f0, f1] = gates[Math.floor(Math.random() * gates.length)];
      const dur = 0.3;
      for (const [f, hzMul] of [[f0, .5], [f1, 2]]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(f * hzMul * pitch, now + dur * .8);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0008, now);
        env.gain.linearRampToValueAtTime(0.12 * vol, now + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
        osc.connect(env);
        connectOut(env);
        osc.start(now);
        osc.stop(now + dur + 0.02);
        osc.onended = () => cleanup([osc, env]);
      }
    } else if (name === 'sink') {
      // Downdraft: a deep air-mass rumble — a heavy sine sagging downward
      // through a low-pass filter, like the air giving way under the kite.
      const dur = 0.9;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(96 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(56 * pitch, now + dur * 0.8);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 380;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.15 * vol, now + 0.12);
      env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      osc.onended = () => cleanup([osc, filt, env]);
    } else if (name === 'echo') {
      // Echo: a taut glass pluck with the same line replayed a beat later,
      // quieter and slightly detuned — the stored command coming back out of
      // the field, like a tape's second pass over the same line.
      const dur = 0.24;
      for (const [delay, vel, detune] of [[0, .2, 1], [0.19, .1, .985]]) {
        const st = now + delay;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1046 * detune * pitch, st);
        osc.frequency.exponentialRampToValueAtTime(1568 * detune * pitch, st + dur * 0.7);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0008, st);
        env.gain.linearRampToValueAtTime(vel * vol, st + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0006, st + dur);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + dur + 0.02);
        osc.onended = () => cleanup([osc, env]);
      }
    } else if (name === 'glide') {
      // Glide: a soft, weightless swell — a glass tone that rises slowly and
      // hangs rather than striking, like the kite settling into a long, easy
      // slide instead of driving it hard.
      const dur = 0.7;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(990 * pitch, now + dur * .55);
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 1400;
      filt.Q.value = 1.4;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.11 * vol, now + 0.18);
      env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      osc.onended = () => cleanup([osc, filt, env]);
    } else if (name === 'static') {
      // Static: a crackling field-buzz — several short bursts of high-passed
      // noise over a thin sawtooth tone sagging downward, like static caught
      // on a band. Distinct from 'sink' (a deep air-mass rumble), 'flip'
      // (two glass partials) and 'echo' (a pluck replayed): this one is a
      // swarm of short crackles riding one thin, low-energy tone.
      const nodes = [];
      const dur = 0.6;
      for (let i = 0; i < 6; i++) {
        const st = now + i * 0.085;
        const src = ctx.createBufferSource();
        src.buffer = this._noise.white;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.Q.value = 5;
        filt.frequency.setValueAtTime(2400 + (i % 3) * 900, st);
        const nEnv = ctx.createGain();
        nEnv.gain.setValueAtTime(0.0008, st);
        nEnv.gain.linearRampToValueAtTime(0.1 * vol, st + 0.012);
        nEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.075);
        src.connect(filt).connect(nEnv);
        connectOut(nEnv);
        src.start(st, Math.random() * 3, 0.08);
        src.stop(st + 0.09);
        nodes.push(src, filt, nEnv);
      }
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1900 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(1420 * pitch, now + dur);
      const toneEnv = ctx.createGain();
      toneEnv.gain.setValueAtTime(0.0006, now);
      toneEnv.gain.linearRampToValueAtTime(0.045 * vol, now + 0.05);
      toneEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(toneEnv);
      connectOut(toneEnv);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      osc.onended = () => cleanup([...nodes, osc, toneEnv]);
    } else if (name === 'fray') {
      // Fray: a thin taut string fraying — a sine line sagging a fifth while
      // a faint bandpass shimmer ticks underneath, like a thread under
      // tension finally giving. Distinct from 'glide' (a soft weightless
      // swell) and 'static' (a swarm of crackles): this one is a single tight
      // tone with a faint fiber-like shimmer, the sound of a window pinching.
      const dur = 0.55;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(392 * pitch, now + dur * 0.85);
      const vib = ctx.createOscillator();
      vib.type = 'sine';
      vib.frequency.value = 11;
      const vibGain = ctx.createGain();
      vibGain.gain.value = 55 * pitch;
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 1400;
      filt.Q.value = 2.2;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.12 * vol, now + 0.06);
      env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      vib.start(now);
      osc.stop(now + dur + 0.02);
      vib.stop(now + dur + 0.02);
      osc.onended = () => cleanup([osc, vib, vibGain, filt, env]);
    } else if (name === 'tether') {
      // Tether: a slack harness snapping taut — a low heavy sine sagging
      // gently while a slow spring wobble kicks underneath, like a mooring
      // line taking the load. Distinct from 'fray' (a thin line sagging a
      // fifth) and 'glide' (a soft weightless swell): this one is a deep,
      // elastic twang with a small plucked attack, the sound of a line drawn
      // tight around the kite.
      const dur = 0.62;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(168 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(118 * pitch, now + dur * 0.8);
      const vib = ctx.createOscillator();
      vib.type = 'sine';
      vib.frequency.value = 5.4;
      const vibGain = ctx.createGain();
      vibGain.gain.value = 14 * pitch;
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 520;
      filt.Q.value = 0.9;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.15 * vol, now + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      vib.start(now);
      osc.stop(now + dur + 0.02);
      vib.stop(now + dur + 0.02);
      const tick = ctx.createOscillator();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(392 * pitch, now);
      tick.frequency.exponentialRampToValueAtTime(262 * pitch, now + 0.09);
      const tickEnv = ctx.createGain();
      tickEnv.gain.setValueAtTime(0.0006, now);
      tickEnv.gain.linearRampToValueAtTime(0.06 * vol, now + 0.008);
      tickEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.16);
      tick.connect(tickEnv);
      connectOut(tickEnv);
      tick.start(now);
      tick.stop(now + 0.18);
      osc.onended = () => cleanup([osc, vib, vibGain, filt, env, tick, tickEnv]);
    } else if (name === 'thermal') {
      // Thermal: a rising warm current — a stack of three low-energy tones
      // climbing in a warm arc while a faint bandpass shimmer trails beneath,
      // like warm air lifting the kite and carrying it up the lane. Distinct
      // from 'sink' (a deep sag), 'glide' (a single soft weightless swell)
      // and 'tether' (a deep elastic twang): this one rises and swells, it
      // never sinks.
      const dur = 0.9;
      const freqs = [392, 523.25, 659.25];
      const nodes = [];
      freqs.forEach((f, i) => {
        const st = now + i * 0.055;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * pitch, st);
        osc.frequency.exponentialRampToValueAtTime(f * 1.35 * pitch, st + dur * 0.72);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime((0.085 - i * 0.011) * vol, st + 0.11);
        env.gain.exponentialRampToValueAtTime(0.0006, st + dur);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + dur + 0.02);
        nodes.push(osc, env);
      });
      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(1046 * pitch, now);
      shimmer.frequency.exponentialRampToValueAtTime(1568 * pitch, now + dur * 0.7);
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 2400;
      filt.Q.value = 1.8;
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0006, now);
      sEnv.gain.linearRampToValueAtTime(0.032 * vol, now + 0.22);
      sEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      shimmer.connect(filt).connect(sEnv);
      connectOut(sEnv);
      shimmer.start(now);
      shimmer.stop(now + dur + 0.02);
      shimmer.onended = () => cleanup([...nodes, shimmer, filt, sEnv]);
    } else if (name === 'drain') {
      // Drain: a tank running down — a low sine line stepping down in three
      // detuning stages while a thin shimmer thins beneath, distinct from
      // 'fray' (one taut sag) and 'sink' (a single deep plunge): this one
      // descends in steps, the sound of a charge band emptying toward the finish.
      const dur = 0.9;
      const nodes = [];
      const steps = [[330, 0.32], [262, 0.27], [196, 0.24]];
      steps.forEach(([f, span], i) => {
        const st = now + i * 0.09;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * pitch, st);
        osc.frequency.exponentialRampToValueAtTime(f * .78 * pitch, st + span);
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.value = 900;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime((0.11 - i * 0.014) * vol, st + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0006, st + span + 0.18);
        osc.connect(filt).connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + span + 0.2);
        nodes.push(osc, filt, env);
      });
      // A thinning shimmer beneath the steps, fading with the tank.
      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(523 * pitch, now);
      shimmer.frequency.exponentialRampToValueAtTime(392 * pitch, now + dur * 0.75);
      const filt2 = ctx.createBiquadFilter();
      filt2.type = 'bandpass';
      filt2.frequency.value = 1700;
      filt2.Q.value = 2.0;
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0006, now);
      sEnv.gain.linearRampToValueAtTime(0.028 * vol, now + 0.16);
      sEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      shimmer.connect(filt2).connect(sEnv);
      connectOut(sEnv);
      shimmer.start(now);
      shimmer.stop(now + dur + 0.02);
      shimmer.onended = () => cleanup([...nodes, shimmer, filt2, sEnv]);
    } else if (name === 'heat') {
      // Heat: the chain clicking into place — a warm sawtooth line climbing
      // in four bright steps while a soft bandpass shimmer swells beneath,
      // like a ladder of light cells lighting up one rung at a time. Distinct
      // from 'thermal' (a smooth warm arc of sines) and 'drain' (a descending
      // step-tone): this one climbs in steps and never crests, the sound of a
      // streak building.
      const dur = 0.9;
      const nodes = [];
      const steps = [[330, 0.30], [415.5, 0.28], [494, 0.27], [622, 0.24]];
      steps.forEach(([f, span], i) => {
        const st = now + i * 0.075;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f * pitch, st);
        osc.frequency.exponentialRampToValueAtTime(f * 1.32 * pitch, st + span);
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.value = 1450;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime((0.075 + i * 0.011) * vol, st + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0006, st + span + 0.18);
        osc.connect(filt).connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + span + 0.2);
        nodes.push(osc, filt, env);
      });
      // A soft shimmer swelling beneath the steps, brighter as the chain climbs.
      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(1046 * pitch, now);
      shimmer.frequency.exponentialRampToValueAtTime(1318 * pitch, now + dur * 0.75);
      const filt2 = ctx.createBiquadFilter();
      filt2.type = 'bandpass';
      filt2.frequency.value = 2200;
      filt2.Q.value = 2.2;
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0006, now);
      sEnv.gain.linearRampToValueAtTime(0.034 * vol, now + 0.2);
      sEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      shimmer.connect(filt2).connect(sEnv);
      connectOut(sEnv);
      shimmer.start(now);
      shimmer.stop(now + dur + 0.02);
      shimmer.onended = () => cleanup([...nodes, shimmer, filt2, sEnv]);
    } else if (name === 'crescendo') {
      // Crescendo: an accelerando of bright ticks — short sawtooth blips
      // climbing in pitch as they shorten, the tempo itself building toward
      // the finish, with a soft triangle riser swelling beneath. Distinct
      // from 'heat' (a warm sawtooth line climbing in four steady steps) and
      // 'thermal' (a smooth warm arc of sines): this one races — the pace
      // builds the whole time, the sound of the course accelerating.
      const dur = 0.62;
      const nodes = [];
      const steps = [[523.25, 0.10, 0.13], [587.33, 0.085, 0.145], [659.25, 0.072, 0.16], [783.99, 0.062, 0.175], [987.77, 0.054, 0.19], [1174.66, 0.047, 0.205], [1396.91, 0.041, 0.22]];
      let tickAt = now;
      steps.forEach(([f, span, gain], i) => {
        const st = tickAt;
        tickAt += span;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f * pitch, st);
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.value = 1700 + i * 240;
        filt.Q.value = 2.2;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(gain * vol, st + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0006, st + span + 0.04);
        osc.connect(filt).connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + span + 0.05);
        nodes.push(osc, filt, env);
      });
      const riser = ctx.createOscillator();
      riser.type = 'triangle';
      riser.frequency.setValueAtTime(392 * pitch, now);
      riser.frequency.exponentialRampToValueAtTime(784 * pitch, now + dur);
      const riserEnv = ctx.createGain();
      riserEnv.gain.setValueAtTime(0.0006, now);
      riserEnv.gain.linearRampToValueAtTime(0.026 * vol, now + 0.28);
      riserEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      riser.connect(riserEnv);
      connectOut(riserEnv);
      riser.start(now);
      riser.stop(now + dur + 0.02);
      riser.onended = () => cleanup([...nodes, riser, riserEnv]);
    } else if (name === 'swell') {
      // Swell: a slow rolling crest — a deep sine whose pitch rides a
      // quarter arc up and down, like a wave cresting and falling, with a
      // soft octave shimmer falling in behind it. Distinct from 'sink' (a
      // single sag), 'thermal' (a rising arc) and 'glide' (a weightless
      // swell that hangs): this one rises and falls — the crest passes
      // through, then the swell eases back.
      const dur = 1.05;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(104 * pitch, now);
      osc.frequency.linearRampToValueAtTime(156 * pitch, now + dur * .42);
      osc.frequency.linearRampToValueAtTime(104 * pitch, now + dur * .92);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 420;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.12 * vol, now + dur * .38);
      env.gain.linearRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      // A soft shimmer of high partials swelling with the crest and falling
      // behind it, like light breaking over the crest of the wave.
      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(1046 * pitch, now + dur * .18);
      shimmer.frequency.linearRampToValueAtTime(1568 * pitch, now + dur * .55);
      shimmer.frequency.linearRampToValueAtTime(1046 * pitch, now + dur);
      const filt2 = ctx.createBiquadFilter();
      filt2.type = 'bandpass';
      filt2.frequency.value = 1500;
      filt2.Q.value = 1.6;
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0006, now + dur * .15);
      sEnv.gain.linearRampToValueAtTime(0.035 * vol, now + dur * .5);
      sEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      shimmer.connect(filt2).connect(sEnv);
      connectOut(sEnv);
      shimmer.start(now + dur * .15);
      shimmer.stop(now + dur + 0.02);
      shimmer.onended = () => cleanup([osc, filt, env, shimmer, filt2, sEnv]);
    } else if (name === 'gyre') {
      // Gyre: a slow turning — a low glass hum whose pitch sweeps a full
      // ratchet-arc with a soft thin spin-shimmer riding in behind it, so the
      // turning field reads as a spool of thread rather than anything else.
      // Distinct from 'flip' (two glassy partials sliding) and 'glide'
      // (a soft weightless rise that hangs): this one winds — the field
      // itself turns, like an arbor on a thread.
      const dur = 0.95;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(196 * pitch, now);
      osc.frequency.linearRampToValueAtTime(294 * pitch, now + dur * .45);
      osc.frequency.linearRampToValueAtTime(196 * pitch, now + dur * .92);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 520;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.11 * vol, now + dur * .4);
      env.gain.linearRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      // A thin spin arc — a bandpassed triangle sweeping upward over the
      // same arc, like a hairline of light being wound onto the spool.
      const spin = ctx.createOscillator();
      spin.type = 'triangle';
      spin.frequency.setValueAtTime(1175 * pitch, now + dur * .12);
      spin.frequency.linearRampToValueAtTime(1760 * pitch, now + dur * .62);
      const spinFilt = ctx.createBiquadFilter();
      spinFilt.type = 'bandpass';
      spinFilt.frequency.value = 2600;
      spinFilt.Q.value = 2.2;
      const spinEnv = ctx.createGain();
      spinEnv.gain.setValueAtTime(0.0006, now + dur * .12);
      spinEnv.gain.linearRampToValueAtTime(0.032 * vol, now + dur * .5);
      spinEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      spin.connect(spinFilt).connect(spinEnv);
      connectOut(spinEnv);
      spin.start(now + dur * .12);
      spin.stop(now + dur + 0.02);
      spin.onended = () => cleanup([osc, filt, env, spin, spinFilt, spinEnv]);
    } else if (name === 'stall') {
      // Stall: a wing losing lift — a low warm tone sagging down through a
      // low-pass filter, hanging dead at the bottom and then airing itself
      // back out into a thin release-breath, so the drop and the recovery
      // read as one gesture. Distinct from 'sink' (a single sag that never
      // hangs and never recovers) and 'thermal' (a smooth warm rise, never
      // a drop): this one sags, hangs, and remembers.
      const dur = 1.05;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(196 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(82 * pitch, now + dur * .42);
      osc.frequency.setValueAtTime(82 * pitch, now + dur * .6);
      osc.frequency.linearRampToValueAtTime(246 * pitch, now + dur * .97);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 520;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.12 * vol, now + dur * .38);
      env.gain.setValueAtTime(0.12 * vol, now + dur * .58);
      env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(filt).connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      // A thin release-breath off the sag — a bandpassed triangle rising
      // out of the stall like a sigh getting air back.
      const breath = ctx.createOscillator();
      breath.type = 'triangle';
      breath.frequency.setValueAtTime(660 * pitch, now + dur * .6);
      breath.frequency.linearRampToValueAtTime(1100 * pitch, now + dur * .95);
      const breathFilt = ctx.createBiquadFilter();
      breathFilt.type = 'bandpass';
      breathFilt.frequency.value = 2100;
      breathFilt.Q.value = 2.2;
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0006, now + dur * .58);
      breathEnv.gain.linearRampToValueAtTime(0.03 * vol, now + dur * .8);
      breathEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      breath.connect(breathFilt).connect(breathEnv);
      connectOut(breathEnv);
      breath.start(now + dur * .58);
      breath.stop(now + dur + 0.02);
      breath.onended = () => cleanup([osc, filt, env, breath, breathFilt, breathEnv]);
    } else if (name === 'snag') {
      // Snag: the line catching and ripping free — a bright, hard snap at
      // the first yank, a taut low vibration dying off fast underneath,
      // then a thin airy rip of the line tearing away. Distinct from 'fray'
      // (a thin string sagging a fifth, no snap) and 'tether' (a deep
      // elastic twang that tightens): this one starts with the catch and
      // then lets go, so the whole gesture reads as the line giving.
      const dur = 0.72;
      // The snap — a fast, brief, high attack.
      const snap = ctx.createOscillator();
      snap.type = 'sawtooth';
      snap.frequency.setValueAtTime(2200 * pitch, now);
      snap.frequency.exponentialRampToValueAtTime(1100 * pitch, now + dur * .28);
      const snapFilt = ctx.createBiquadFilter();
      snapFilt.type = 'bandpass';
      snapFilt.frequency.value = 1800;
      snapFilt.Q.value = 2.4;
      const snapEnv = ctx.createGain();
      snapEnv.gain.setValueAtTime(0.0007, now);
      snapEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.012);
      snapEnv.gain.exponentialRampToValueAtTime(0.0005, now + dur * .34);
      snap.connect(snapFilt).connect(snapEnv);
      connectOut(snapEnv);
      snap.start(now);
      snap.stop(now + dur * .36);
      // The taut line — a low triangle vibrating and dying away, like a
      // string going tight and then quiet.
      const taut = ctx.createOscillator();
      taut.type = 'triangle';
      taut.frequency.setValueAtTime(108 * pitch, now + 0.02);
      taut.frequency.exponentialRampToValueAtTime(72 * pitch, now + dur * .7);
      const tautFilt = ctx.createBiquadFilter();
      tautFilt.type = 'lowpass';
      tautFilt.frequency.value = 520;
      const tautEnv = ctx.createGain();
      tautEnv.gain.setValueAtTime(0.0006, now);
      tautEnv.gain.linearRampToValueAtTime(0.10 * vol, now + 0.05);
      tautEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      taut.connect(tautFilt).connect(tautEnv);
      connectOut(tautEnv);
      taut.start(now + 0.02);
      taut.stop(now + dur + 0.02);
      // The rip — a thin bandpass flutter trailing off the line as it tears
      // away, the snag letting go.
      const rip = ctx.createOscillator();
      rip.type = 'triangle';
      rip.frequency.setValueAtTime(1568 * pitch, now + dur * .55);
      rip.frequency.exponentialRampToValueAtTime(660 * pitch, now + dur * .95);
      const ripFilt = ctx.createBiquadFilter();
      ripFilt.type = 'bandpass';
      ripFilt.frequency.value = 2400;
      ripFilt.Q.value = 2.0;
      const ripEnv = ctx.createGain();
      ripEnv.gain.setValueAtTime(0.0006, now + dur * .52);
      ripEnv.gain.linearRampToValueAtTime(0.024 * vol, now + dur * .72);
      ripEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      rip.connect(ripFilt).connect(ripEnv);
      connectOut(ripEnv);
      rip.start(now + dur * .52);
      rip.stop(now + dur + 0.02);
      rip.onended = () => cleanup([snap, snapFilt, snapEnv, taut, tautFilt, tautEnv, rip, ripFilt, ripEnv]);
    } else if (name === 'knot') {
      // Knot: the line tangles and slips free — a low, straining creak
      // that the line holds for a beat, then a thin pluck of the knot
      // letting go. Distinct from 'stall' (a warm tone sagging to a
      // hang and back), 'snag' (a bright snap) and 'fray' (a thin string
      // sagging a fifth): this one is a deep strain-and-release, the kite
      // dragging like a dead weight and then snapping back.
      const dur = 1.0;
      // The catch — a deep sawtooth straining under the knot, wobbled
      // slowly, low-passed, like a line under lashing tension.
      const catch_ = ctx.createOscillator();
      catch_.type = 'sawtooth';
      catch_.frequency.setValueAtTime(72 * pitch, now);
      catch_.frequency.linearRampToValueAtTime(96 * pitch, now + dur * .3);
      catch_.frequency.linearRampToValueAtTime(52 * pitch, now + dur * .72);
      const catchFilt = ctx.createBiquadFilter();
      catchFilt.type = 'lowpass';
      catchFilt.frequency.value = 420;
      const catchEnv = ctx.createGain();
      catchEnv.gain.setValueAtTime(0.0007, now);
      catchEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.05);
      catchEnv.gain.exponentialRampToValueAtTime(0.0005, now + dur * .78);
      catch_.connect(catchFilt).connect(catchEnv);
      connectOut(catchEnv);
      catch_.start(now);
      catch_.stop(now + dur * .8);
      // The slip — a thin high pluck of the knot letting go, a feathery
      // rise-and-let-go, like a line springing back off a snag.
      const slip = ctx.createOscillator();
      slip.type = 'triangle';
      slip.frequency.setValueAtTime(1180 * pitch, now + dur * .56);
      slip.frequency.exponentialRampToValueAtTime(520 * pitch, now + dur * .88);
      const slipFilt = ctx.createBiquadFilter();
      slipFilt.type = 'bandpass';
      slipFilt.frequency.value = 2200;
      slipFilt.Q.value = 2.4;
      const slipEnv = ctx.createGain();
      slipEnv.gain.setValueAtTime(0.0006, now + dur * .52);
      slipEnv.gain.linearRampToValueAtTime(0.09 * vol, now + dur * .66);
      slipEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      slip.connect(slipFilt).connect(slipEnv);
      connectOut(slipEnv);
      slip.start(now + dur * .52);
      slip.stop(now + dur + 0.02);
      slip.onended = () => cleanup([catch_, catchFilt, catchEnv, slip, slipFilt, slipEnv]);
    } else if (name === 'spark') {
      // Spark: the flare igniting — a fast, bright zap of sawtooth sweeping
      // up like a spark thrown outward, scattering a few thin high-passed
      // crackles over a soft triangle shimmer that blooms and fades, like
      // a flare bursting and going out. Distinct from 'heat' (a warm
      // sawtooth line climbing in four steady steps), 'crescendo' (an
      // accelerando of ticks) and 'static' (a swarm of crackles sagging
      // under a thin sawtooth): this one snaps up fast and dies in a
      // flare, never a steady ladder or an accelerando.
      const dur = 0.62;
      const nodes = [];
      // The zap — a sawtooth sweeping up fast, low-passed, like a spark
      // bursting outward.
      const zap = ctx.createOscillator();
      zap.type = 'sawtooth';
      zap.frequency.setValueAtTime(340 * pitch, now);
      zap.frequency.exponentialRampToValueAtTime(1250 * pitch, now + dur * .22);
      zap.frequency.exponentialRampToValueAtTime(390 * pitch, now + dur * .62);
      const zapFilt = ctx.createBiquadFilter();
      zapFilt.type = 'lowpass';
      zapFilt.frequency.value = 2100;
      const zapEnv = ctx.createGain();
      zapEnv.gain.setValueAtTime(0.0006, now);
      zapEnv.gain.linearRampToValueAtTime(0.12 * vol, now + 0.035);
      zapEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur * .58);
      zap.connect(zapFilt).connect(zapEnv);
      connectOut(zapEnv);
      zap.start(now);
      zap.stop(now + dur * .6);
      nodes.push(zap, zapFilt, zapEnv);
      // The crackle — three short high-passed noise flicks scattering
      // over the zap, like sparks flinging off the flare.
      for (let i = 0; i < 3; i++) {
        const st = now + i * 0.052;
        const src = ctx.createBufferSource();
        src.buffer = this._noise.white;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(3200 + (i % 2) * 1100, st);
        filt.Q.value = 4.2;
        const nEnv = ctx.createGain();
        nEnv.gain.setValueAtTime(0.0006, st);
        nEnv.gain.linearRampToValueAtTime(0.065 * vol, st + 0.01);
        nEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.055);
        src.connect(filt).connect(nEnv);
        connectOut(nEnv);
        src.start(st, Math.random() * 3, 0.06);
        src.stop(st + 0.065);
        nodes.push(src, filt, nEnv);
      }
      // The bloom — a soft triangle shimmer that swells beneath the zap
      // and fades, like the heat of a flare dying out.
      const bloom = ctx.createOscillator();
      bloom.type = 'triangle';
      bloom.frequency.setValueAtTime(1180 * pitch, now);
      bloom.frequency.exponentialRampToValueAtTime(680 * pitch, now + dur * .78);
      const bloomFilt = ctx.createBiquadFilter();
      bloomFilt.type = 'bandpass';
      bloomFilt.frequency.value = 2400;
      bloomFilt.Q.value = 1.9;
      const bloomEnv = ctx.createGain();
      bloomEnv.gain.setValueAtTime(0.0006, now);
      bloomEnv.gain.linearRampToValueAtTime(0.05 * vol, now + dur * .18);
      bloomEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      bloom.connect(bloomFilt).connect(bloomEnv);
      connectOut(bloomEnv);
      bloom.start(now);
      bloom.stop(now + dur + 0.02);
      bloom.onended = () => cleanup([...nodes, bloom, bloomFilt, bloomEnv]);
    } else if (name === 'dive') {
      // Dive: the kite leaving the cruise — a long, low sweep down through the
      // air, like a wing dropping into a fall, with a faint thin line-whistle
      // galloping along the trail behind it. Distinct from 'sink' (a single
      // sag that never falls far and never whistles) and 'thermal' (a warm
      // rise, never a fall): this one falls, and keeps falling — the kite
      // dropping out of the cruise and the pace settling into the drop.
      const dur = 0.78;
      // The fall — a sawtooth sweeping down fast, low-passed, like the kite
      // dropping off the cruise line.
      const fall = ctx.createOscillator();
      fall.type = 'sawtooth';
      fall.frequency.setValueAtTime(430 * pitch, now);
      fall.frequency.exponentialRampToValueAtTime(96 * pitch, now + dur * .78);
      const fallFilt = ctx.createBiquadFilter();
      fallFilt.type = 'lowpass';
      fallFilt.frequency.value = 1150;
      const fallEnv = ctx.createGain();
      fallEnv.gain.setValueAtTime(0.0006, now);
      fallEnv.gain.linearRampToValueAtTime(0.09 * vol, now + dur * .3);
      fallEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      fall.connect(fallFilt).connect(fallEnv);
      connectOut(fallEnv);
      fall.start(now);
      fall.stop(now + dur + 0.02);
      // The whistle — a thin bandpassed triangle galloping behind the fall,
      // like the line chirping in the dive.
      const whistle = ctx.createOscillator();
      whistle.type = 'triangle';
      whistle.frequency.setValueAtTime(2380 * pitch, now);
      whistle.frequency.exponentialRampToValueAtTime(1270 * pitch, now + dur * .85);
      const whistleFilt = ctx.createBiquadFilter();
      whistleFilt.type = 'bandpass';
      whistleFilt.frequency.value = 3300;
      whistleFilt.Q.value = 3.0;
      const whistleEnv = ctx.createGain();
      whistleEnv.gain.setValueAtTime(0.0006, now);
      whistleEnv.gain.linearRampToValueAtTime(0.034 * vol, now + dur * .22);
      whistleEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      whistle.connect(whistleFilt).connect(whistleEnv);
      connectOut(whistleEnv);
      whistle.start(now);
      whistle.stop(now + dur + 0.02);
      whistle.onended = () => cleanup([fall, fallFilt, fallEnv, whistle, whistleFilt, whistleEnv]);
    } else if (name === 'weight') {
      // Weight: the kite digging into the wind — a heavy thud with a low
      // groan behind it, like a laden line settling on the windlass.
      // Distinct from 'stall' (a hard drop and a sharp recover), 'dive' (a
      // long fall that keeps falling) and 'knot' (a tangled rattle): this one
      // is heavy and still — a slow thud the line drags after it, never a
      // flutter, never a lift.
      const dur = 0.66;
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(150 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(68 * pitch, now + dur * .7);
      const thudFilt = ctx.createBiquadFilter();
      thudFilt.type = 'lowpass';
      thudFilt.frequency.value = 520;
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.0006, now);
      thudEnv.gain.linearRampToValueAtTime(0.11 * vol, now + dur * .28);
      thudEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      thud.connect(thudFilt).connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + dur + 0.02);
      // The groan — a thin triangle creaking down the line, like rope paying
      // out under load, faint enough to never overpower the thud.
      const groan = ctx.createOscillator();
      groan.type = 'triangle';
      groan.frequency.setValueAtTime(420 * pitch, now + .05);
      groan.frequency.exponentialRampToValueAtTime(140 * pitch, now + dur * .85);
      const groanFilt = ctx.createBiquadFilter();
      groanFilt.type = 'bandpass';
      groanFilt.frequency.value = 900;
      groanFilt.Q.value = 1.7;
      const groanEnv = ctx.createGain();
      groanEnv.gain.setValueAtTime(0.0006, now + .05);
      groanEnv.gain.linearRampToValueAtTime(0.045 * vol, now + dur * .34);
      groanEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      groan.connect(groanFilt).connect(groanEnv);
      connectOut(groanEnv);
      groan.start(now + .05);
      groan.stop(now + dur + 0.02);
      groan.onended = () => cleanup([thud, thudFilt, thudEnv, groan, groanFilt, groanEnv]);
    } else if (name === 'latch') {
      // Latch: the line catching at the gate — a sharp metallic click of
      // the latch jaws clamping, then a faint feathered release of the
      // air off the catch, the ratchet working through its catch.
      // Distinct from 'knot' (a deep sawtooth straining under the line),
      // 'snag' (a bright snap with a spin-out) and 'stall' (a warm tone
      // sagging to a hold and back): this one is bright and short — a
      // quick click of the jaws and a soft let-go, never a long rattle.
      const dur = 0.5;
      const nodes = [];
      // The click — a short high-passed noise flick at the tips, like the
      // jaws clamping home.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.white;
      const clickFilt = ctx.createBiquadFilter();
      clickFilt.type = 'bandpass';
      clickFilt.frequency.setValueAtTime(2700 * pitch, now);
      clickFilt.Q.value = 3.6;
      const clickEnv = ctx.createGain();
      clickEnv.gain.setValueAtTime(0.0006, now);
      clickEnv.gain.linearRampToValueAtTime(0.085 * vol, now + 0.012);
      clickEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.075);
      src.connect(clickFilt).connect(clickEnv);
      connectOut(clickEnv);
      src.start(now, Math.random() * 3, 0.09);
      src.stop(now + 0.095);
      nodes.push(src, clickFilt, clickEnv);
      // The jaw — a short triangle tick falling home, like the latch
      // dropping the catch.
      const jaw = ctx.createOscillator();
      jaw.type = 'triangle';
      jaw.frequency.setValueAtTime(760 * pitch, now);
      jaw.frequency.exponentialRampToValueAtTime(1420 * pitch, now + 0.032);
      const jawEnv = ctx.createGain();
      jawEnv.gain.setValueAtTime(0.0006, now);
      jawEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.02);
      jawEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.115);
      jaw.connect(jawEnv);
      connectOut(jawEnv);
      jaw.start(now);
      jaw.stop(now + 0.125);
      nodes.push(jaw, jawEnv);
      // The release — a thin feathery rise of the air slipping off the
      // latch, like the ratchet letting the catch go.
      const rel = ctx.createOscillator();
      rel.type = 'sine';
      rel.frequency.setValueAtTime(1180 * pitch, now + 0.07);
      rel.frequency.exponentialRampToValueAtTime(620 * pitch, now + dur);
      const relFilt = ctx.createBiquadFilter();
      relFilt.type = 'bandpass';
      relFilt.frequency.value = 1900;
      relFilt.Q.value = 2.1;
      const relEnv = ctx.createGain();
      relEnv.gain.setValueAtTime(0.0006, now + 0.07);
      relEnv.gain.linearRampToValueAtTime(0.042 * vol, now + 0.15);
      relEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      rel.connect(relFilt).connect(relEnv);
      connectOut(relEnv);
      rel.start(now + 0.07);
      rel.stop(now + dur + 0.02);
      rel.onended = () => cleanup([...nodes, rel, relFilt, relEnv]);
    } else if (name === 'beat') {
      // Beat: the wind shove on a hard beat — a band-passed noise burst
      // swelling hard off a low body, like the gust itself arriving and
      // then dying. Distinct from 'static' (a blur of short-period
      // crackles), 'stall' (a warm tone sagging under itself) and 'latch'
      // (a sharp click): this is one hard lateral shove with no click and
      // no sag, so the beat lands as a rhythm rather than a buzz.
      const dur = 0.62;
      const nodes = [];
      // The gust — band-passed white noise swelling hard and then dying.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.white;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(320 * pitch, now);
      filt.frequency.exponentialRampToValueAtTime(190 * pitch, now + dur * .8);
      filt.Q.value = 1.2;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0006, now);
      env.gain.linearRampToValueAtTime(0.11 * vol, now + dur * .22);
      env.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      src.connect(filt).connect(env);
      connectOut(env);
      src.start(now, Math.random() * 3, 1.4);
      src.stop(now + dur + 0.02);
      nodes.push(src, filt, env);
      // The body — a low triangle riding under the shove, the gust's own
      // weight on the plane, dying as the gust lets go.
      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(74 * pitch, now);
      body.frequency.exponentialRampToValueAtTime(52 * pitch, now + dur);
      const bodyFilt = ctx.createBiquadFilter();
      bodyFilt.type = 'lowpass';
      bodyFilt.frequency.value = 240;
      const bodyEnv = ctx.createGain();
      bodyEnv.gain.setValueAtTime(0.0006, now);
      bodyEnv.gain.linearRampToValueAtTime(0.06 * vol, now + dur * .18);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      body.connect(bodyFilt).connect(bodyEnv);
      connectOut(bodyEnv);
      body.start(now);
      body.stop(now + dur + 0.02);
      body.onended = () => cleanup([...nodes, body, bodyFilt, bodyEnv]);
    } else if (name === 'spring') {
      // Spring: the elastic harness — a short pitched pluck with a fast
      // downward pitch slip and a bright shimmer — the spring releasing.
      // Distinct from 'snag' (a tearing noise burst), 'latch' (a sharp
      // click) and 'beat' (a hard lateral shove): this is a soft twang,
      // never a tear, never a click, never a shove — a spring note riding
      // the line, so the flick reads as the ring rather than as a bang.
      const dur = 0.46;
      const nodes = [];
      // The pluck — a sine that drops as the spring lets go, the ring itself.
      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(196 * pitch, now);
      body.frequency.exponentialRampToValueAtTime(94 * pitch, now + dur * .72);
      const bodyFilt = ctx.createBiquadFilter();
      bodyFilt.type = 'lowpass';
      bodyFilt.frequency.value = 720;
      const bodyEnv = ctx.createGain();
      bodyEnv.gain.setValueAtTime(0.0006, now);
      bodyEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.02);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      body.connect(bodyFilt).connect(bodyEnv);
      connectOut(bodyEnv);
      body.start(now);
      body.stop(now + dur + 0.02);
      nodes.push(body, bodyFilt, bodyEnv);
      // The shimmer — a bright overtone riding the ring down, the spring's
      // own decay heard on the line rather than the pace.
      const pad = ctx.createOscillator();
      pad.type = 'triangle';
      pad.frequency.setValueAtTime(470 * pitch, now);
      const padFilt = ctx.createBiquadFilter();
      padFilt.type = 'bandpass';
      padFilt.frequency.value = 660;
      padFilt.Q.value = 2.4;
      const padEnv = ctx.createGain();
      padEnv.gain.setValueAtTime(0.0006, now);
      padEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.03);
      padEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur * .55);
      pad.connect(padFilt).connect(padEnv);
      connectOut(padEnv);
      pad.start(now);
      pad.stop(now + dur * .58 + 0.02);
      body.onended = () => cleanup([...nodes, pad, padFilt, padEnv]);
    } else if (name === 'siphon') {
      // Siphon: the line is a siphon — the charge ripped from the kite.
      // A low whistle sliding down the line, a fine rattle ticking beneath —
      // the harness draining. Distinct from 'drain' (three descending sine
      // stages with a thinning shimmer) and 'fray' (one taut sag): this one
      // slides in a single whistle with a buzz underneath, a siphon drawing
      // through a line, never a ladder of steps, never a taut sag.
      const dur = 0.46;
      const nodes = [];
      // The draw — a sawtooth whistle sliding down the line.
      const body = ctx.createOscillator();
      body.type = 'sawtooth';
      body.frequency.setValueAtTime(540 * pitch, now);
      body.frequency.exponentialRampToValueAtTime(168 * pitch, now + dur * .8);
      const bodyFilt = ctx.createBiquadFilter();
      bodyFilt.type = 'lowpass';
      bodyFilt.frequency.value = 760;
      const bodyEnv = ctx.createGain();
      bodyEnv.gain.setValueAtTime(0.0006, now);
      bodyEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.03);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      body.connect(bodyFilt).connect(bodyEnv);
      connectOut(bodyEnv);
      body.start(now);
      body.stop(now + dur + 0.02);
      nodes.push(body, bodyFilt, bodyEnv);
      // The rattle — a low buzz ticking beneath the whistle, the drain's
      // own engine, steady and thin, never a step, never a shimmer.
      const rattle = ctx.createOscillator();
      rattle.type = 'square';
      rattle.frequency.setValueAtTime(92 * pitch, now);
      rattle.frequency.exponentialRampToValueAtTime(46 * pitch, now + dur * .75);
      const rattleFilt = ctx.createBiquadFilter();
      rattleFilt.type = 'bandpass';
      rattleFilt.frequency.value = 135;
      rattleFilt.Q.value = 3.0;
      const rattleEnv = ctx.createGain();
      rattleEnv.gain.setValueAtTime(0.0006, now);
      rattleEnv.gain.linearRampToValueAtTime(0.045 * vol, now + 0.04);
      rattleEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur * .82);
      rattle.connect(rattleFilt).connect(rattleEnv);
      connectOut(rattleEnv);
      rattle.start(now);
      rattle.stop(now + dur + 0.02);
      rattle.onended = () => cleanup([...nodes, rattle, rattleFilt, rattleEnv]);
    } else if (name === 'bloom') {
      // Bloom: the ring opening with the streak — a soft warm swell with a
      // bright shimmer, petals opening. Distinct from 'spark' (a flare
      // bursting) and 'heat' (a warm sawtooth line climbing in steps):
      // this is a slow opening breath, never a burst, never a ladder, so the
      // perfect pass reads as the window opening rather than a bang.
      const dur = 0.5;
      const nodes = [];
      // The swell — a warm sine swelling in, the window opening.
      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(220 * pitch, now);
      body.frequency.exponentialRampToValueAtTime(330 * pitch, now + dur * .6);
      const bodyFilt = ctx.createBiquadFilter();
      bodyFilt.type = 'lowpass';
      bodyFilt.frequency.value = 720;
      const bodyEnv = ctx.createGain();
      bodyEnv.gain.setValueAtTime(0.0006, now);
      bodyEnv.gain.linearRampToValueAtTime(0.1 * vol, now + dur * .28);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      body.connect(bodyFilt).connect(bodyEnv);
      connectOut(bodyEnv);
      body.start(now);
      body.stop(now + dur + 0.02);
      nodes.push(body, bodyFilt, bodyEnv);
      // The shimmer — a bright triangle riding the opening, the window's
      // own new light.
      const pad = ctx.createOscillator();
      pad.type = 'triangle';
      pad.frequency.setValueAtTime(660 * pitch, now);
      pad.frequency.exponentialRampToValueAtTime(990 * pitch, now + dur * .5);
      const padFilt = ctx.createBiquadFilter();
      padFilt.type = 'bandpass';
      padFilt.frequency.value = 1180;
      padFilt.Q.value = 2.6;
      const padEnv = ctx.createGain();
      padEnv.gain.setValueAtTime(0.0006, now);
      padEnv.gain.linearRampToValueAtTime(0.048 * vol, now + dur * .32);
      padEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      pad.connect(padFilt).connect(padEnv);
      connectOut(padEnv);
      pad.start(now);
      pad.stop(now + dur + 0.02);
      body.onended = () => cleanup([...nodes, pad, padFilt, padEnv]);
    } else if (name === 'ledger') {
      // Ledger: the clock is the streak — a soft register stamp, the banked
      // seconds taking the credit. Distinct from 'spark' (a flare burst),
      // 'bloom' (a slow opening breath) and 'heat' (a warm sawtooth line):
      // this is a sharp, short tick — the register taking the credit — never
      // a burst, never a breath, never a ladder.
      const dur = 0.34;
      const nodes = [];
      // The stamp — a short rising square chirp, the register taking the hit.
      const tick = ctx.createOscillator();
      tick.type = 'square';
      tick.frequency.setValueAtTime(880 * pitch, now);
      tick.frequency.exponentialRampToValueAtTime(1320 * pitch, now + dur * .4);
      const tickFilt = ctx.createBiquadFilter();
      tickFilt.type = 'bandpass';
      tickFilt.frequency.value = 1180;
      tickFilt.Q.value = 2.2;
      const tickEnv = ctx.createGain();
      tickEnv.gain.setValueAtTime(0.0006, now);
      tickEnv.gain.linearRampToValueAtTime(0.075 * vol, now + 0.012);
      tickEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur * .72);
      tick.connect(tickFilt).connect(tickEnv);
      connectOut(tickEnv);
      tick.start(now);
      tick.stop(now + dur + 0.02);
      nodes.push(tick, tickFilt, tickEnv);
      // The tape — a quiet low sine riding up under the stamp, the credit
      // settling in the time sheet.
      const tape = ctx.createOscillator();
      tape.type = 'sine';
      tape.frequency.setValueAtTime(220 * pitch, now);
      tape.frequency.exponentialRampToValueAtTime(440 * pitch, now + dur * .8);
      const tapeEnv = ctx.createGain();
      tapeEnv.gain.setValueAtTime(0.0006, now);
      tapeEnv.gain.linearRampToValueAtTime(0.05 * vol, now + dur * .4);
      tapeEnv.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      tape.connect(tapeEnv);
      connectOut(tapeEnv);
      tape.start(now);
      tape.stop(now + dur + 0.02);
      tick.onended = () => cleanup([...nodes, tape, tapeEnv]);
    } else if (name === 'drone') {
      const phrases = [[720, 960, 1180], [880, 660, 1040], [580, 820, 980, 1320]];
      const seq = phrases[Math.floor(Math.random() * phrases.length)];
      const nodes = [];
      seq.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const st = now + i * 0.075;
        osc.frequency.setValueAtTime(hz, st);
        osc.frequency.exponentialRampToValueAtTime(hz * 1.18, st + 0.06);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, st);
        env.gain.linearRampToValueAtTime(0.18 * vol, st + 0.01);
        env.gain.exponentialRampToValueAtTime(0.0008, st + 0.075);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.085);
        nodes.push(osc, env);
        if (i === seq.length - 1) osc.onended = () => cleanup(nodes);
      });
    } else if (name === 'radar') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.6);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.28 * vol, now + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);
      osc.connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + 0.76);
      osc.onended = () => cleanup([osc, env]);
    } else if (name === 'coffee' || name === 'bioscan' || name === 'assay' || name === 'dockDoor') {
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      const dur = name === 'dockDoor' ? 1.1 : 0.85;
      filt.Q.value = name === 'coffee' ? 1.8 : 4.2;
      filt.frequency.setValueAtTime(name === 'dockDoor' ? 150 : name === 'coffee' ? 2400 : 420, now);
      filt.frequency.exponentialRampToValueAtTime(name === 'dockDoor' ? 420 : name === 'coffee' ? 1600 : 1480, now + dur * 0.6);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.28 * vol, now + 0.08);
      env.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      src.connect(filt).connect(env);
      connectOut(env);
      src.onended = () => cleanup([src, filt, env]);
      src.start(now, Math.random() * 2, dur + 0.05);
    } else if (name === 'knock') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.14);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.42 * vol, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      osc.connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + 0.18);
      osc.onended = () => cleanup([osc, env]);
    } else if (name === 'relay') {
      const seq = [440, 523.25, 659.25, 523.25, 783.99];
      const nodes = [];
      seq.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const st = now + i * 0.14;
        osc.frequency.setValueAtTime(hz, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, st);
        env.gain.linearRampToValueAtTime(0.2 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0008, st + 0.36);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.4);
        nodes.push(osc, env);
        if (i === seq.length - 1) osc.onended = () => cleanup(nodes);
      });
    } else if (name === 'signal') {
      // Signal Ridge beacon re-arm: a low warm "clunk" as the spire locks in,
      // then a rising servo sweep and a glass ping — a deliberate landmark cue,
      // distinct from the generic survey chime and from the relay chirp.
      const nodes = [];
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(150 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(64 * pitch, now + 0.16);
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.001, now);
      thudEnv.gain.linearRampToValueAtTime(0.34 * vol, now + 0.008);
      thudEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
      thud.connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + 0.22);
      nodes.push(thud, thudEnv);

      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.4;
      filt.frequency.setValueAtTime(420 * pitch, now);
      filt.frequency.exponentialRampToValueAtTime(2400 * pitch, now + 0.3);
      const sweepEnv = ctx.createGain();
      sweepEnv.gain.setValueAtTime(0.0008, now);
      sweepEnv.gain.linearRampToValueAtTime(0.1 * vol, now + 0.1);
      sweepEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.36);
      src.connect(filt).connect(sweepEnv);
      connectOut(sweepEnv);
      src.start(now, Math.random() * 2, 0.38);
      nodes.push(src, filt, sweepEnv);

      const st = now + 0.3;
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1174.66 * pitch, st);
      const pingEnv = ctx.createGain();
      pingEnv.gain.setValueAtTime(0.0005, st);
      pingEnv.gain.linearRampToValueAtTime(0.14 * vol, st + 0.02);
      pingEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.75);
      ping.connect(pingEnv);
      connectOut(pingEnv);
      ping.start(st);
      ping.stop(st + 0.78);
      nodes.push(ping, pingEnv);
      ping.onended = () => cleanup(nodes);
    } else if (name === 'choir') {
      // Resonant Choir Spire: the full 5-species harmonic chord struck as one
      // toll — a slow-attack pad in the species frequencies (412 / 528 / 349.23 /
      // 659.25 / 784 Hz) with a faint glass tail, distinct from the beacon's
      // clunk/sweep/ping and the relay's chirp.
      const nodes = [];
      const species = [412.0, 528.0, 349.23, 659.25, 784.0];
      species.forEach((hz, i) => {
        const st = now + i * 0.055;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 2) * 5, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.34 * vol / Math.sqrt(species.length), st + 0.24);
        env.gain.exponentialRampToValueAtTime(0.0007, st + 2.0 + i * 0.08);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 2.3);
        nodes.push(osc, env);
        if (i === species.length - 1) osc.onended = () => cleanup(nodes);
      });
    } else if (name === 'cavity') {
      // Piezo Cavity listen: a low deep anchor (slow attack, deep mantle), a
      // rising piezo sweep, and a glass ping an octave over the spire's top —
      // a deliberate "the landmark answers" cue, distinct from the beacon's
      // clunk/sweep/ping and the spire's five-species toll.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'triangle';
      anchor.frequency.setValueAtTime(98 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0006, now);
      anchorEnv.gain.linearRampToValueAtTime(0.34 * vol, now + 0.1);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0007, now + 1.5);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.55);
      nodes.push(anchor, anchorEnv);

      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 3.1;
      filt.frequency.setValueAtTime(300 * pitch, now + 0.05);
      filt.frequency.exponentialRampToValueAtTime(1450 * pitch, now + 0.62);
      const sweepEnv = ctx.createGain();
      sweepEnv.gain.setValueAtTime(0.0006, now + 0.05);
      sweepEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.28);
      sweepEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.68);
      src.connect(filt).connect(sweepEnv);
      connectOut(sweepEnv);
      src.start(now + 0.05, Math.random() * 2, 0.66);
      nodes.push(src, filt, sweepEnv);

      const st = now + 0.42;
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1318.5 * pitch, st);
      const pingEnv = ctx.createGain();
      pingEnv.gain.setValueAtTime(0.0005, st);
      pingEnv.gain.linearRampToValueAtTime(0.12 * vol, st + 0.02);
      pingEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.85);
      ping.connect(pingEnv);
      connectOut(pingEnv);
      ping.start(st);
      ping.stop(st + 0.88);
      nodes.push(ping, pingEnv);
      ping.onended = () => cleanup(nodes);
    } else if (name === 'survey') {
      // Meridian Lens survey: a low warm "thunk" as the instrument settles,
      // then a thin bright glass chime, then a slow low anchor — a deliberate
      // "the survey is live" cue, distinct from the beacon's clunk/sweep/ping
      // and the spire's five-species toll. Kept bright and thin so the ridge
      // reads as an instrument rather than a waymark.
      const nodes = [];
      const settle = ctx.createOscillator();
      settle.type = 'triangle';
      settle.frequency.setValueAtTime(132 * pitch, now);
      settle.frequency.exponentialRampToValueAtTime(74 * pitch, now + 0.12);
      const settleEnv = ctx.createGain();
      settleEnv.gain.setValueAtTime(0.001, now);
      settleEnv.gain.linearRampToValueAtTime(0.26 * vol, now + 0.01);
      settleEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.22);
      settle.connect(settleEnv);
      connectOut(settleEnv);
      settle.start(now);
      settle.stop(now + 0.24);
      nodes.push(settle, settleEnv);

      const st = now + 0.12;
      const chime = ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(1567.98 * pitch, st);
      chime.frequency.setValueAtTime(2093.0 * pitch, st + 0.05);
      const chimeEnv = ctx.createGain();
      chimeEnv.gain.setValueAtTime(0.0004, st);
      chimeEnv.gain.linearRampToValueAtTime(0.16 * vol, st + 0.02);
      chimeEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.5);
      chime.connect(chimeEnv);
      connectOut(chimeEnv);
      chime.start(st);
      chime.stop(st + 0.54);
      nodes.push(chime, chimeEnv);

      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(392 * pitch, now + 0.18);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0005, now + 0.18);
      anchorEnv.gain.linearRampToValueAtTime(0.14 * vol, now + 0.3);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.95);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now + 0.18);
      anchor.stop(now + 1.0);
      nodes.push(anchor, anchorEnv);
      anchor.onended = () => cleanup(nodes);
    } else if (name === 'vane') {
      // Windvane wind reading: a soft low notch as the vane settles, then a
      // thin silver whistle climbing the pitch with a faint catch at the top —
      // a deliberate "the wind is logged" cue, distinct from the lens's survey
      // (heavier settle + glass chime) and the cavity's piezo sweep. Thin and
      // high so the ridge reads as a wind instrument, not a waymark.
      const nodes = [];
      const settle = ctx.createOscillator();
      settle.type = 'triangle';
      settle.frequency.setValueAtTime(185 * pitch, now);
      settle.frequency.exponentialRampToValueAtTime(124 * pitch, now + 0.1);
      const settleEnv = ctx.createGain();
      settleEnv.gain.setValueAtTime(0.001, now);
      settleEnv.gain.linearRampToValueAtTime(0.2 * vol, now + 0.012);
      settleEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.2);
      settle.connect(settleEnv);
      connectOut(settleEnv);
      settle.start(now);
      settle.stop(now + 0.22);
      nodes.push(settle, settleEnv);

      const st = now + 0.1;
      const whistle = ctx.createOscillator();
      whistle.type = 'sine';
      whistle.frequency.setValueAtTime(1318.5 * pitch, st);
      whistle.frequency.exponentialRampToValueAtTime(1760 * pitch, st + 0.1);
      const whistleEnv = ctx.createGain();
      whistleEnv.gain.setValueAtTime(0.0004, st);
      whistleEnv.gain.linearRampToValueAtTime(0.14 * vol, st + 0.03);
      whistleEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.46);
      whistle.connect(whistleEnv);
      connectOut(whistleEnv);
      whistle.start(st);
      whistle.stop(st + 0.5);
      nodes.push(whistle, whistleEnv);

      // A faint catch under the whistle — the anemometer's feather settling.
      const catch_ = ctx.createOscillator();
      catch_.type = 'sine';
      catch_.frequency.setValueAtTime(2217 * pitch, st + 0.03);
      const catchEnv = ctx.createGain();
      catchEnv.gain.setValueAtTime(0.0003, st + 0.03);
      catchEnv.gain.linearRampToValueAtTime(0.055 * vol, st + 0.07);
      catchEnv.gain.exponentialRampToValueAtTime(0.0005, st + 0.34);
      catch_.connect(catchEnv);
      connectOut(catchEnv);
      catch_.start(st + 0.03);
      catch_.stop(st + 0.38);
      nodes.push(catch_, catchEnv);

      whistle.onended = () => cleanup(nodes);
    } else if (name === 'driftstone') {
      // Driftstones ring: a soft warm notch as the stones catch the air, then a
      // three-note chime ladder (a fifth and octave) with a slow settle and a
      // faint breath shimmer at the top — a deliberate "the circle answers"
      // cue, distinct from the vane's thin whistle, the hollow's thud-ratchet
      // and the lens's survey chime. Wider and gentler than every instrument cue.
      const nodes = [];
      const settle = ctx.createOscillator();
      settle.type = 'triangle';
      settle.frequency.setValueAtTime(156 * pitch, now);
      settle.frequency.exponentialRampToValueAtTime(104 * pitch, now + 0.1);
      const settleEnv = ctx.createGain();
      settleEnv.gain.setValueAtTime(0.001, now);
      settleEnv.gain.linearRampToValueAtTime(0.22 * vol, now + 0.012);
      settleEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.2);
      settle.connect(settleEnv);
      connectOut(settleEnv);
      settle.start(now);
      settle.stop(now + 0.22);
      nodes.push(settle, settleEnv);

      // The chime ladder — three soft triangle partials climbing a fifth and
      // octave, each slow-attacking and slow-decaying, like a hand lifting a
      // hanging chime against the wind.
      const ladder = [523.25, 659.25, 784.0];
      ladder.forEach((hz, i) => {
        const st = now + 0.06 + i * 0.09;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 1) * 7, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.24 * vol / Math.sqrt(ladder.length), st + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 1.0 + i * 0.14);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.35);
        nodes.push(osc, env);
        if (i === ladder.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint breath shimmer at the ladder's top — the stones settling back
      // into the air rather than ringing a bell.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.1;
      filt.frequency.setValueAtTime(1180 * pitch, now + 0.12);
      filt.frequency.exponentialRampToValueAtTime(880 * pitch, now + 0.42);
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0005, now + 0.12);
      breathEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.24);
      breathEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.46);
      src.connect(filt).connect(breathEnv);
      connectOut(breathEnv);
      src.start(now + 0.12, Math.random() * 2, 0.34);
      nodes.push(src, filt, breathEnv);
    } else if (name === 'duskgate') {
      // Dusk Gate opening: a low warm notch as the lintel settles into the
      // dusk, a two-note ladder (a fifth, then the octave) with a slow settle
      // and a faint low breath shimmer — a deliberate "the way is open" cue,
      // distinct from the driftstones' three-note ladder (warmer and lower)
      // and the hollow's thud-and-ratchet (no ratchet — the gate opens softly).
      const nodes = [];
      const notch = ctx.createOscillator();
      notch.type = 'triangle';
      notch.frequency.setValueAtTime(98 * pitch, now);
      notch.frequency.exponentialRampToValueAtTime(65 * pitch, now + 0.13);
      const notchEnv = ctx.createGain();
      notchEnv.gain.setValueAtTime(0.001, now);
      notchEnv.gain.linearRampToValueAtTime(0.26 * vol, now + 0.012);
      notchEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.24);
      notch.connect(notchEnv);
      connectOut(notchEnv);
      notch.start(now);
      notch.stop(now + 0.26);
      nodes.push(notch, notchEnv);

      // The two-note ladder — two soft triangle partials climbing a fifth and
      // octave, each slow-attacking and slow-decaying, like a hand lifting
      // the dusk through the arch.
      const ladder = [261.63, 392.0];
      ladder.forEach((hz, i) => {
        const st = now + 0.07 + i * 0.12;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 0.5) * 9, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.24 * vol / Math.sqrt(ladder.length), st + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 1.05 + i * 0.18);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.45);
        nodes.push(osc, env);
        if (i === ladder.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint warm breath shimmer at the ladder's top — the dusk settling
      // through the arch rather than ringing a bell.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.3;
      filt.frequency.setValueAtTime(760 * pitch, now + 0.12);
      filt.frequency.exponentialRampToValueAtTime(540 * pitch, now + 0.46);
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0005, now + 0.12);
      breathEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.26);
      breathEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.5);
      src.connect(filt).connect(breathEnv);
      connectOut(breathEnv);
      src.start(now + 0.12, Math.random() * 2, 0.36);
      nodes.push(src, filt, breathEnv);
    } else if (name === 'shelter') {
      // Wayside Shelter rest: a soft wood settle as the lamp catches, a faint
      // ceramic tick as the basin settles, a low two-note ladder (a fifth, then
      // the octave) and a faint breath shimmer — a deliberate "the road rests a
      // moment" cue, distinct from the vane's thin whistle, the hollow's
      // thud-ratchet and the lens's survey chime. Warmer and quieter than every
      // ridge instrument.
      const nodes = [];
      const settle = ctx.createOscillator();
      settle.type = 'triangle';
      settle.frequency.setValueAtTime(138 * pitch, now);
      settle.frequency.exponentialRampToValueAtTime(92 * pitch, now + 0.1);
      const settleEnv = ctx.createGain();
      settleEnv.gain.setValueAtTime(0.001, now);
      settleEnv.gain.linearRampToValueAtTime(0.22 * vol, now + 0.012);
      settleEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.2);
      settle.connect(settleEnv);
      connectOut(settleEnv);
      settle.start(now);
      settle.stop(now + 0.22);
      nodes.push(settle, settleEnv);

      // A soft ceramic tick — the kettle settling back — like a hand resting
      // on the basin rim.
      const tick = ctx.createOscillator();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(668 * pitch, now + 0.12);
      const tickEnv = ctx.createGain();
      tickEnv.gain.setValueAtTime(0.0006, now + 0.12);
      tickEnv.gain.linearRampToValueAtTime(0.12 * vol, now + 0.135);
      tickEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.24);
      tick.connect(tickEnv);
      connectOut(tickEnv);
      tick.start(now + 0.12);
      tick.stop(now + 0.26);
      nodes.push(tick, tickEnv);

      // The two-note ladder — soft sines climbing a fifth and octave, like a
      // lamp being lit in a room that is otherwise quiet.
      const ladder = [174.61, 261.63];
      ladder.forEach((hz, i) => {
        const st = now + 0.16 + i * 0.14;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 0.5) * 6, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.26 * vol / Math.sqrt(ladder.length), st + 0.06);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 1.0 + i * 0.16);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.3);
        nodes.push(osc, env);
        if (i === ladder.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint warm breath shimmer at the ladder's top — the road settling
      // rather than ringing a bell.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.2;
      filt.frequency.setValueAtTime(640 * pitch, now + 0.2);
      filt.frequency.exponentialRampToValueAtTime(460 * pitch, now + 0.5);
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0005, now + 0.2);
      breathEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.32);
      breathEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.55);
      src.connect(filt).connect(breathEnv);
      connectOut(breathEnv);
      src.start(now + 0.2, Math.random() * 2, 0.36);
      nodes.push(src, filt, breathEnv);
    } else if (name === 'well') {
      // Dry Well look: a deep dry thud as the rope settles over the mouth, a
      // soft rope-creak, a low two-note ladder and a faint glass echo up through
      // the shaft — a deliberate "the well answers" cue, distinct from the
      // shelter's warm lamp rest, the hollow's ratchet and the gate's notch.
      const nodes = [];
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(74 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(41 * pitch, now + 0.18);
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.001, now);
      thudEnv.gain.linearRampToValueAtTime(0.30 * vol, now + 0.012);
      thudEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.26);
      thud.connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + 0.28);
      nodes.push(thud, thudEnv);

      // A soft rope-creak — a dry wooden settle over the mouth.
      const creak = ctx.createOscillator();
      creak.type = 'triangle';
      creak.frequency.setValueAtTime(118 * pitch, now + 0.10);
      creak.frequency.exponentialRampToValueAtTime(72 * pitch, now + 0.24);
      const creakEnv = ctx.createGain();
      creakEnv.gain.setValueAtTime(0.0008, now + 0.10);
      creakEnv.gain.linearRampToValueAtTime(0.16 * vol, now + 0.13);
      creakEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.28);
      creak.connect(creakEnv);
      connectOut(creakEnv);
      creak.start(now + 0.10);
      creak.stop(now + 0.30);
      nodes.push(creak, creakEnv);

      // A low two-note ladder — E3 then B3, a fifth — like a rope being drawn up.
      const ladder = [164.81, 246.94];
      ladder.forEach((hz, i) => {
        const st = now + 0.16 + i * 0.14;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 0.5) * 5, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.24 * vol / Math.sqrt(ladder.length), st + 0.06);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.95 + i * 0.14);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.24);
        nodes.push(osc, env);
        if (i === ladder.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint glass echo up through the shaft — the well answering.
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(880 * pitch, now + 0.30);
      const pingEnv = ctx.createGain();
      pingEnv.gain.setValueAtTime(0.0005, now + 0.30);
      pingEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.32);
      pingEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.62);
      ping.connect(pingEnv);
      connectOut(pingEnv);
      ping.start(now + 0.30);
      ping.stop(now + 0.64);
      nodes.push(ping, pingEnv);
    } else if (name === 'hollow') {
      // Hollow Spire awakening: a low warm thud as the broken mechanism locks
      // in, a two-click ratchet as the dead rotor spools, a slow low sweep and
      // a cold glass ping — a deliberate "the ruin wakes" cue, distinct from
      // the beacon's clunk/sweep/ping, the lens's settle/chime and the vane's
      // whistle. Duller and colder than every engineered landmark.
      const nodes = [];
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(96 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(54 * pitch, now + 0.2);
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.001, now);
      thudEnv.gain.linearRampToValueAtTime(0.3 * vol, now + 0.01);
      thudEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.26);
      thud.connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + 0.28);
      nodes.push(thud, thudEnv);

      // A two-click ratchet — the broken mechanism catching, not a smooth sweep.
      for (let i = 0; i < 2; i++) {
        const st = now + 0.06 + i * 0.11;
        const src = ctx.createBufferSource();
        src.buffer = this._noise.pink;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.Q.value = 3.4;
        filt.frequency.value = 520 * pitch;
        const clickEnv = ctx.createGain();
        clickEnv.gain.setValueAtTime(0.0006, st);
        clickEnv.gain.linearRampToValueAtTime(0.16 * vol, st + 0.01);
        clickEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.07);
        src.connect(filt).connect(clickEnv);
        connectOut(clickEnv);
        src.start(st, Math.random() * 2, 0.09);
        nodes.push(src, filt, clickEnv);
      }

      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.8;
      filt.frequency.setValueAtTime(240 * pitch, now + 0.1);
      filt.frequency.exponentialRampToValueAtTime(760 * pitch, now + 0.42);
      const sweepEnv = ctx.createGain();
      sweepEnv.gain.setValueAtTime(0.0006, now + 0.1);
      sweepEnv.gain.linearRampToValueAtTime(0.07 * vol, now + 0.26);
      sweepEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.46);
      src.connect(filt).connect(sweepEnv);
      connectOut(sweepEnv);
      src.start(now + 0.1, Math.random() * 2, 0.44);
      nodes.push(src, filt, sweepEnv);

      const st = now + 0.36;
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1760 * pitch, st);
      ping.frequency.exponentialRampToValueAtTime(1567.98 * pitch, st + 0.3);
      const pingEnv = ctx.createGain();
      pingEnv.gain.setValueAtTime(0.0005, st);
      pingEnv.gain.linearRampToValueAtTime(0.13 * vol, st + 0.02);
      pingEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.72);
      ping.connect(pingEnv);
      connectOut(pingEnv);
      ping.start(st);
      ping.stop(st + 0.76);
      nodes.push(ping, pingEnv);
      ping.onended = () => cleanup(nodes);
    } else if (name === 'crag') {
      // Pale Crag read: a soft glassy chime as the quartz seam catches the
      // light — a bright body and a soft fifth anchor through a slow breath, a
      // deliberate "the stone answers" cue, distinct from the well's dry thud,
      // the shelter's warm lamp, the lens's settle chime and the hollow's ratchet.
      const nodes = [];
      const chime = ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(784 * pitch, now);
      chime.frequency.exponentialRampToValueAtTime(880 * pitch, now + 0.30);
      const chimeEnv = ctx.createGain();
      chimeEnv.gain.setValueAtTime(0.0006, now);
      chimeEnv.gain.linearRampToValueAtTime(0.20 * vol, now + 0.025);
      chimeEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.85);
      chime.connect(chimeEnv);
      connectOut(chimeEnv);
      chime.start(now);
      chime.stop(now + 0.88);
      nodes.push(chime, chimeEnv);

      // A soft fifth anchor beneath — the stone settling, not a singer.
      const anchor = ctx.createOscillator();
      anchor.type = 'triangle';
      anchor.frequency.setValueAtTime(587.33 * pitch, now + 0.10);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0006, now + 0.10);
      anchorEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.17);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.05);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now + 0.10);
      anchor.stop(now + 1.1);
      nodes.push(anchor, anchorEnv);
      anchor.onended = () => cleanup(nodes);

      // A faint dusk breath up through the seam — a soft, slow swell.
      const breath = ctx.createOscillator();
      breath.type = 'sine';
      breath.frequency.setValueAtTime(1174.66 * pitch, now + 0.16);
      breath.frequency.exponentialRampToValueAtTime(1318.51 * pitch, now + 0.42);
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0005, now + 0.16);
      breathEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.22);
      breathEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.55);
      breath.connect(breathEnv);
      connectOut(breathEnv);
      breath.start(now + 0.16);
      breath.stop(now + 0.58);
      nodes.push(breath, breathEnv);
    } else if (name === 'horn') {
      // Gale Horn ring: a low warm brass breath rising through a bandpass, a
      // soft mid-glass bell at the lip and a low rolling rumble — a deliberate
      // "the horn sounds" cue, distinct from the beacon's clunk/sweep/ping,
      // the spire's chorus, the lens's settle chime, the well's dry thud and
      // the hollow's cold ratchet.
      const nodes = [];
      const breath = ctx.createOscillator();
      breath.type = 'triangle';
      breath.frequency.setValueAtTime(130.81 * pitch, now);
      breath.frequency.exponentialRampToValueAtTime(196.0 * pitch, now + 0.34);
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.001, now);
      breathEnv.gain.linearRampToValueAtTime(0.20 * vol, now + 0.05);
      breathEnv.gain.exponentialRampToValueAtTime(0.0007, now + 1.05);
      breath.connect(breathEnv);
      connectOut(breathEnv);
      breath.start(now);
      breath.stop(now + 1.08);
      nodes.push(breath, breathEnv);

      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 1.9;
      filt.frequency.setValueAtTime(300 * pitch, now);
      filt.frequency.exponentialRampToValueAtTime(840 * pitch, now + 0.38);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0006, now);
      nEnv.gain.linearRampToValueAtTime(0.10 * vol, now + 0.09);
      nEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.62);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, Math.random() * 2, 0.66);
      nodes.push(src, filt, nEnv);

      const bell = ctx.createOscillator();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(659.25 * pitch, now + 0.12); // E5
      const bellEnv = ctx.createGain();
      bellEnv.gain.setValueAtTime(0.0005, now + 0.12);
      bellEnv.gain.linearRampToValueAtTime(0.14 * vol, now + 0.16);
      bellEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.24);
      bell.connect(bellEnv);
      connectOut(bellEnv);
      bell.start(now + 0.12);
      bell.stop(now + 1.26);
      nodes.push(bell, bellEnv);

      const rumble = ctx.createOscillator();
      rumble.type = 'sine';
      rumble.frequency.setValueAtTime(65.41 * pitch, now); // C2
      const rumbleEnv = ctx.createGain();
      rumbleEnv.gain.setValueAtTime(0.001, now);
      rumbleEnv.gain.linearRampToValueAtTime(0.10 * vol, now + 0.06);
      rumbleEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.78);
      rumble.connect(rumbleEnv);
      connectOut(rumbleEnv);
      rumble.start(now);
      rumble.stop(now + 0.82);
      nodes.push(rumble, rumbleEnv);
      bell.onended = () => cleanup(nodes);
    } else if (name === 'harp') {
      // Windharp play: a glassy cascade of six rising reed tones — the
      // six-note scale of the harp — with a low woody strike anchoring the
      // bottom and a faint slow swell beneath, distinct from the cairn's
      // three-note cascade, the dial's wood tick and the horn's brass breath.
      const nodes = [];
      const notes = [329.63, 392.0, 493.88, 659.25, 783.99, 987.77]; // E4 G4 B4 E5 G5 B5
      notes.forEach((hz, i) => {
        const st = now + i * 0.07;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 2.5) * 3.5, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.20 * vol / Math.sqrt(notes.length), st + 0.03);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 1.25 + i * 0.12);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.5);
        nodes.push(osc, env);
        if (i === notes.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A low woody strike anchoring the bottom of the scale — the harp being
      // struck, not a bell tolling.
      const anchor = ctx.createOscillator();
      anchor.type = 'triangle';
      anchor.frequency.setValueAtTime(196.0 * pitch, now); // G3
      anchor.frequency.exponentialRampToValueAtTime(98.0 * pitch, now + 0.16);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0006, now);
      anchorEnv.gain.linearRampToValueAtTime(0.22 * vol, now + 0.015);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.42);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 0.45);
      nodes.push(anchor, anchorEnv);

      // A faint slow swell beneath the last note — the reeds breathing in.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(329.63 * pitch, now + 0.30);
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.30);
      swellEnv.gain.linearRampToValueAtTime(0.08 * vol, now + 0.38);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 1.05);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.30);
      swell.stop(now + 1.10);
      nodes.push(swell, swellEnv);

    } else if (name === 'kite') {
      // Survey Kite hoist: a papery lift-off whoosh as the canopy rises, a
      // bright three-note whistle cascade travelling up the streamer tail,
      // and a faint slow breath beneath — a distinct "the kite rises" cue,
      // separate from the horn's brass breath, the harp's six-note cascade
      // and the sunstalk's papery mint chime.
      const nodes = [];
      // A wide rising papery sweep — the kite lifting off the mast.
      const whooshSrc = ctx.createBufferSource();
      whooshSrc.buffer = this._noise.pink;
      const whooshFilter = ctx.createBiquadFilter();
      whooshFilter.type = 'bandpass';
      whooshFilter.Q.value = 1.15;
      whooshFilter.frequency.setValueAtTime(420 * pitch, now);
      whooshFilter.frequency.exponentialRampToValueAtTime(2400 * pitch, now + 0.34);
      whooshFilter.frequency.exponentialRampToValueAtTime(640 * pitch, now + 0.80);
      const whooshEnv = ctx.createGain();
      whooshEnv.gain.setValueAtTime(0.0005, now);
      whooshEnv.gain.linearRampToValueAtTime(0.16 * vol, now + 0.16);
      whooshEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.85);
      whooshSrc.connect(whooshFilter).connect(whooshEnv);
      connectOut(whooshEnv);
      whooshSrc.start(now);
      whooshSrc.stop(now + 0.90);
      nodes.push(whooshSrc, whooshFilter, whooshEnv);

      // A bright three-note whistle cascade travelling up the tail — E6,
      // A6 and E7 — glassy fins riding the last third of the sweep.
      const notes = [1318.5, 1760.0, 2637.0]; // E6 A6 E7
      notes.forEach((hz, i) => {
        const st = now + 0.10 + i * 0.09;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.frequency.exponentialRampToValueAtTime(hz * 1.5 * pitch, st + 0.22);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.20 * vol / Math.sqrt(notes.length), st + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.55 + i * 0.10);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.75);
        nodes.push(osc, env);
        if (i === notes.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint slow swell beneath the last note — the tail settling in.
      const settle = ctx.createOscillator();
      settle.type = 'sine';
      settle.frequency.setValueAtTime(659.25 * pitch, now + 0.34); // E5
      const settleEnv = ctx.createGain();
      settleEnv.gain.setValueAtTime(0.0005, now + 0.34);
      settleEnv.gain.linearRampToValueAtTime(0.07 * vol, now + 0.44);
      settleEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.95);
      settle.connect(settleEnv);
      connectOut(settleEnv);
      settle.start(now + 0.34);
      settle.stop(now + 1.0);
      nodes.push(settle, settleEnv);

    } else if (name === 'starwell') {
      // Starwell look: a faint airy sweep as the pool shivers, a three-note
      // shimmer cascade rising past the rim, and a slow quiet swell beneath —
      // a deliberate "the well answers" cue, distinct from the kite's papery
      // whistle, the well's dry rope-creak and the lagoon's glug.
      const nodes = [];
      // A faint airy sweep — a breath of cold night air rolling out of the mouth.
      const sweepSrc = ctx.createBufferSource();
      sweepSrc.buffer = this._noise.pink;
      const sweepFilter = ctx.createBiquadFilter();
      sweepFilter.type = 'bandpass';
      sweepFilter.Q.value = 1.35;
      sweepFilter.frequency.setValueAtTime(900 * pitch, now);
      sweepFilter.frequency.exponentialRampToValueAtTime(2100 * pitch, now + 0.30);
      sweepFilter.frequency.exponentialRampToValueAtTime(820 * pitch, now + 0.72);
      const sweepEnv = ctx.createGain();
      sweepEnv.gain.setValueAtTime(0.0005, now);
      sweepEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.14);
      sweepEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.78);
      sweepSrc.connect(sweepFilter).connect(sweepEnv);
      connectOut(sweepEnv);
      sweepSrc.start(now, Math.random(), 0.85);
      nodes.push(sweepSrc, sweepFilter, sweepEnv);

      // A three-note shimmer cascade past the rim — E6, G6, B6, glassy fins
      // riding the last third of the sweep.
      const notes = [1318.5, 1568.0, 1975.5]; // E6 G6 B6
      notes.forEach((hz, i) => {
        const st = now + 0.10 + i * 0.10;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.frequency.exponentialRampToValueAtTime(hz * 1.5 * pitch, st + 0.24);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.17 * vol / Math.sqrt(notes.length), st + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.62 + i * 0.10);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.82);
        nodes.push(osc, env);
        if (i === notes.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint slow swell beneath the last note — the sky holding still.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(659.25 * pitch, now + 0.34); // E5
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.34);
      swellEnv.gain.linearRampToValueAtTime(0.055 * vol, now + 0.44);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.98);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.34);
      swell.stop(now + 1.0);
      nodes.push(swell, swellEnv);

    } else if (name === 'hourglass') {
      // Hourglass read: a warm woody chime as the sand jumps, a fine glassy
      // cascade rising through the glass and a low slow breath beneath — a
      // deliberate "the instrument answers" cue, distinct from the kite's
      // papery whistle, the starwell's starlight shimmer and the well's dry
      // rope-creak.
      const nodes = [];
      const now2 = now;
      // A warm woody chime — a slim bronze mallet tapping the waist.
      const bronze = ctx.createOscillator();
      bronze.type = 'triangle';
      bronze.frequency.setValueAtTime(392 * pitch, now2); // G4
      bronze.frequency.exponentialRampToValueAtTime(196 * pitch, now2 + 0.20);
      const bronzeEnv = ctx.createGain();
      bronzeEnv.gain.setValueAtTime(0.001, now2);
      bronzeEnv.gain.linearRampToValueAtTime(0.22 * vol, now2 + 0.04);
      bronzeEnv.gain.exponentialRampToValueAtTime(0.0006, now2 + 0.55);
      bronze.connect(bronzeEnv);
      connectOut(bronzeEnv);
      bronze.start(now2);
      bronze.stop(now2 + 0.60);
      nodes.push(bronze, bronzeEnv);

      // A fine glassy tick cascade — the sand jumping chamber to chamber.
      const ticks = [1318.5, 1568.0, 1975.5]; // E6 G6 B6
      ticks.forEach((hz, i) => {
        const st = now2 + 0.10 + i * 0.09;
        const tick = ctx.createOscillator();
        tick.type = 'sine';
        tick.frequency.setValueAtTime(hz * pitch, st);
        tick.frequency.exponentialRampToValueAtTime(hz * 1.4 * pitch, st + 0.20);
        const tickEnv = ctx.createGain();
        tickEnv.gain.setValueAtTime(0.0006, st);
        tickEnv.gain.linearRampToValueAtTime(0.13 * vol / Math.sqrt(ticks.length), st + 0.05);
        tickEnv.gain.exponentialRampToValueAtTime(0.0006, st + 0.48 + i * 0.06);
        tick.connect(tickEnv);
        connectOut(tickEnv);
        tick.start(st);
        tick.stop(st + 0.60);
        nodes.push(tick, tickEnv);
        if (i === ticks.length - 1) tick.onended = () => cleanup(nodes);
      });

      // A low slow breath beneath the last tick — the hour rolling on.
      const breath = ctx.createOscillator();
      breath.type = 'sine';
      breath.frequency.setValueAtTime(261.63 * pitch, now2 + 0.30); // C4
      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0005, now2 + 0.30);
      breathEnv.gain.linearRampToValueAtTime(0.055 * vol, now2 + 0.42);
      breathEnv.gain.exponentialRampToValueAtTime(0.0005, now2 + 0.94);
      breath.connect(breathEnv);
      connectOut(breathEnv);
      breath.start(now2 + 0.30);
      breath.stop(now2 + 0.98);
      nodes.push(breath, breathEnv);

    } else if (name === 'sagetree') {
      // Sage Tree stir: a soft woody thunk through the bark, a papery leaf
      // sweep as the crown shivers, a warm three-note wood cascade rising off
      // the crown and a faint slow breath beneath — the sound of a living tree,
      // distinct from the sunstalk's mint chime, the kite's papery whoosh and
      // the starwell's starlight shimmer.
      const nodes = [];
      // A soft woody thunk at the base — the bark answering the touch.
      const thunk = ctx.createOscillator();
      thunk.type = 'triangle';
      thunk.frequency.setValueAtTime(140 * pitch, now); // low F
      thunk.frequency.exponentialRampToValueAtTime(62 * pitch, now + 0.22);
      const thunkEnv = ctx.createGain();
      thunkEnv.gain.setValueAtTime(0.001, now);
      thunkEnv.gain.linearRampToValueAtTime(0.24 * vol, now + 0.02);
      thunkEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.38);
      thunk.connect(thunkEnv);
      connectOut(thunkEnv);
      thunk.start(now);
      thunk.stop(now + 0.42);
      nodes.push(thunk, thunkEnv);

      // A papery leaf sweep as the crown shivers — a broad band passing
      // over the crown like leaves flexing in the wind.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(1350 * pitch, now);
      bp.frequency.exponentialRampToValueAtTime(420 * pitch, now + 0.42);
      const sweepEnv = ctx.createGain();
      sweepEnv.gain.setValueAtTime(0.0006, now);
      sweepEnv.gain.linearRampToValueAtTime(0.16 * vol, now + 0.05);
      sweepEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.46);
      src.connect(bp).connect(sweepEnv);
      connectOut(sweepEnv);
      src.start(now, Math.random(), 0.48);
      nodes.push(src, bp, sweepEnv);

      // A warm wood cascade — three rising tones, like branches answering
      // the stir, detuned a breath off each other.
      const notes = [392.0, 493.88, 587.33]; // G4 B4 D5
      notes.forEach((freq, i) => {
        const st = now + 0.06 + i * 0.09;
        const tone = ctx.createOscillator();
        tone.type = 'sine';
        tone.frequency.setValueAtTime(freq * pitch, st);
        tone.detune.value = (i - 1) * 5;
        const toneEnv = ctx.createGain();
        toneEnv.gain.setValueAtTime(0.0005, st);
        toneEnv.gain.linearRampToValueAtTime((0.19 - i * 0.03) * vol, st + 0.06);
        toneEnv.gain.exponentialRampToValueAtTime(0.0005, st + 0.86 + i * 0.08);
        tone.connect(toneEnv);
        connectOut(toneEnv);
        tone.start(st);
        tone.stop(st + 1.02);
        nodes.push(tone, toneEnv);
        if (i === notes.length - 1) tone.onended = () => cleanup(nodes);
      });

      // A faint slow breath beneath the last note — the crown breathing in.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(196.0 * pitch, now + 0.10); // G3
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.10);
      swellEnv.gain.linearRampToValueAtTime(0.075 * vol, now + 0.26);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 1.12);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.10);
      swell.stop(now + 1.16);
      nodes.push(swell, swellEnv);

    } else if (name === 'dustbell') {
      // Dust Bell tap: a low woody thud as the stone rings, a wide dry dust
      // whoosh rolling out off the basin and a faint dry low resonance — a
      // deliberate "the basin exhales" cue, distinct from the horn's brass
      // breath, the harp's six-note cascade and the well's rope-creak.
      const nodes = [];
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(128 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(58 * pitch, now + 0.20);
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.001, now);
      thudEnv.gain.linearRampToValueAtTime(0.30 * vol, now + 0.014);
      thudEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.30);
      thud.connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + 0.32);
      nodes.push(thud, thudEnv);

      // A wide descending dust whoosh — the fine dust rolling outward off the
      // basin, the one cue in the world that exhales.
      const whooshSrc = ctx.createBufferSource();
      whooshSrc.buffer = this._noise.pink;
      const whooshFilter = ctx.createBiquadFilter();
      whooshFilter.type = 'bandpass';
      whooshFilter.Q.value = 1.1;
      whooshFilter.frequency.setValueAtTime(880 * pitch, now);
      whooshFilter.frequency.exponentialRampToValueAtTime(240 * pitch, now + 0.75);
      const whooshEnv = ctx.createGain();
      whooshEnv.gain.setValueAtTime(0.001, now);
      whooshEnv.gain.linearRampToValueAtTime(0.26 * vol, now + 0.12);
      whooshEnv.gain.exponentialRampToValueAtTime(0.0007, now + 1.05);
      whooshSrc.connect(whooshFilter).connect(whooshEnv);
      connectOut(whooshEnv);
      whooshSrc.start(now, Math.random(), 1.1);
      nodes.push(whooshSrc, whooshFilter, whooshEnv);

      // A faint dry low resonance — the basin itself ringing once, dull and
      // dusty, beneath the whoosh.
      const ring = ctx.createOscillator();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(98.0 * pitch, now);
      const ringEnv = ctx.createGain();
      ringEnv.gain.setValueAtTime(0.0006, now);
      ringEnv.gain.linearRampToValueAtTime(0.16 * vol, now + 0.05);
      ringEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.95);
      ring.connect(ringEnv);
      connectOut(ringEnv);
      ring.start(now);
      ring.stop(now + 1.0);
      nodes.push(ring, ringEnv);

      whooshSrc.onended = () => cleanup(nodes);

    } else if (name === 'hearth') {
      // Hearth stoke: a low warm thud as the log takes the strike, a
      // stuttering crackle rolling off the fire and a faint warm swell
      // beneath — the sound of a campfire held, distinct from the dustbell's
      // wide dust whoosh, the shelter's lamp breath and the lagoon's glug.
      const nodes = [];
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(96 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(44 * pitch, now + 0.24);
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.001, now);
      thudEnv.gain.linearRampToValueAtTime(0.28 * vol, now + 0.018);
      thudEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.34);
      thud.connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + 0.36);
      nodes.push(thud, thudEnv);

      // A stuttering crackle — four short noise ticks at irregular intervals,
      // each one softer than the last, the fire answering in pieces.
      const tickTimes = [0.02, 0.11, 0.23, 0.37];
      tickTimes.forEach((dt, i) => {
        const src = ctx.createBufferSource();
        src.buffer = this._noise.pink;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 3.2;
        bp.frequency.setValueAtTime(1150 * pitch, now + dt);
        bp.frequency.exponentialRampToValueAtTime(520 * pitch, now + dt + 0.09);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, now + dt);
        env.gain.linearRampToValueAtTime((0.22 - i * 0.04) * vol, now + dt + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0006, now + dt + 0.11);
        src.connect(bp).connect(env);
        connectOut(env);
        src.start(now + dt, Math.random(), 0.12);
        nodes.push(src, bp, env);
        if (i === tickTimes.length - 1) src.onended = () => cleanup(nodes);
      });

      // A faint warm swell beneath the last tick — the fire breathing in.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(261.63 * pitch, now + 0.12);
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.12);
      swellEnv.gain.linearRampToValueAtTime(0.085 * vol, now + 0.22);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 1.05);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.12);
      swell.stop(now + 1.10);
      nodes.push(swell, swellEnv);

    } else if (name === 'sunstalk') {
      // Sunstalk pinch: a soft papery sweep as the petals wake, a soft
      // clustered chime as the bloom opens — three mint tones riding close
      // together rather than rising, a held warm breath beneath — the sound
      // of a living flower, distinct from the cairn's amber cascade, the
      // hearth's crackle and the crag's glass.
      const nodes = [];
      // The papery sweep — a broad noise band passing over the bloom as the
      // petals wake, like a leaf flexing in the wind.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.9;
      bp.frequency.setValueAtTime(1500 * pitch, now);
      bp.frequency.exponentialRampToValueAtTime(560 * pitch, now + 0.26);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0006, now);
      env.gain.linearRampToValueAtTime(0.20 * vol, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0006, now + 0.30);
      src.connect(bp).connect(env);
      connectOut(env);
      src.start(now, Math.random(), 0.32);
      nodes.push(src, bp, env);

      // The bloom cascade — three mint tones riding close together, like a
      // chord rather than a ladder, detuned a breath off each other.
      const notes = [659.25 * pitch, 783.99 * pitch, 987.77 * pitch]; // E5, G5, B5
      notes.forEach((freq, i) => {
        const tone = ctx.createOscillator();
        tone.type = 'sine';
        tone.frequency.setValueAtTime(freq, now + 0.03 + i * 0.05);
        tone.detune.value = (i - 1) * 4;
        const toneEnv = ctx.createGain();
        toneEnv.gain.setValueAtTime(0.0005, now + 0.03 + i * 0.05);
        toneEnv.gain.linearRampToValueAtTime((0.17 - i * 0.03) * vol, now + 0.08 + i * 0.05);
        toneEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.92);
        tone.connect(toneEnv);
        connectOut(toneEnv);
        tone.start(now + 0.03 + i * 0.05);
        tone.stop(now + 0.98);
        nodes.push(tone, toneEnv);
      });

      // A faint warm breath beneath the chime — the bloom breathing in.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(261.63 * pitch, now + 0.08);
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.08);
      swellEnv.gain.linearRampToValueAtTime(0.075 * vol, now + 0.20);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 1.05);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.08);
      swell.stop(now + 1.10);
      swell.onended = () => cleanup(nodes);
      nodes.push(swell, swellEnv);

    } else if (name === 'cairn') {
      // Amber Cairn read: a small amber cascade as the seam catches the light —
      // three rising struck glass tones like a reed comb, with a faint slow swell
      // beneath — a deliberate "the cairn answers" cue, distinct from the crag's
      // single chime, the well's dry thud and the shelter's warm lamp.
      const nodes = [];
      const notes = [523.25, 659.25, 783.99]; // C5 E5 G5 — a simple up-wedge
      notes.forEach((hz, i) => {
        const st = now + i * 0.09;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime((i - 1) * 4, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.22 * vol / Math.sqrt(notes.length), st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.85 + i * 0.10);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.05);
        nodes.push(osc, env);
        if (i === notes.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint slow swell beneath the last note — the seam breathing.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(392.0 * pitch, now + 0.18);
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.18);
      swellEnv.gain.linearRampToValueAtTime(0.09 * vol, now + 0.24);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.72);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.18);
      swell.stop(now + 0.75);
      nodes.push(swell, swellEnv);
    } else if (name === 'dial') {
      // Sundial log: a wood tick (the gnomon settling onto the bearing) with a
      // small glass chime and a faint swell beneath — the sound of the dial
      // reading the sun, distinct from the well's dry thud, the vane's whistle
      // and the cairn's amber cascade.
      const nodes = [];
      // The tick: a short, low knock.
      const knock = ctx.createOscillator();
      knock.type = 'triangle';
      knock.frequency.setValueAtTime(392.0 * pitch, now);
      knock.frequency.exponentialRampToValueAtTime(196.0 * pitch, now + 0.09);
      const knockEnv = ctx.createGain();
      knockEnv.gain.setValueAtTime(0.0006, now);
      knockEnv.gain.linearRampToValueAtTime(0.22 * vol, now + 0.008);
      knockEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.12);
      knock.connect(knockEnv);
      connectOut(knockEnv);
      knock.start(now);
      knock.stop(now + 0.14);
      nodes.push(knock, knockEnv);

      // A small glass chime — a two-note rise, like the dial settling in.
      const notes = [659.25, 987.77]; // E5 B5
      notes.forEach((hz, i) => {
        const st = now + 0.10 + i * 0.12;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz * pitch, st);
        osc.detune.setValueAtTime(i * 4, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.16 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.72);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.76);
        nodes.push(osc, env);
        if (i === notes.length - 1) osc.onended = () => cleanup(nodes);
      });

      // A faint warm swell beneath — the ridge reading the sky.
      const swell = ctx.createOscillator();
      swell.type = 'sine';
      swell.frequency.setValueAtTime(293.66 * pitch, now + 0.20);
      const swellEnv = ctx.createGain();
      swellEnv.gain.setValueAtTime(0.0005, now + 0.20);
      swellEnv.gain.linearRampToValueAtTime(0.08 * vol, now + 0.26);
      swellEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.68);
      swell.connect(swellEnv);
      connectOut(swellEnv);
      swell.start(now + 0.20);
      swell.stop(now + 0.70);
      nodes.push(swell, swellEnv);
    } else if (name === 'lagoon') {
      // Sip the Stillwater Lagoon: a soft stone-rim settle as the cup dips, a
      // low glassy glug, a slow rising lap shimmer and a faint high drip — a
      // deliberate "the mirror answers" cue, distinct from the well's dry thud,
      // the dial's knock and the cairn's amber cascade.
      const nodes = [];
      // The rim settle: a low soft thud as the cup meets the still water.
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(112 * pitch, now);
      thud.frequency.exponentialRampToValueAtTime(62 * pitch, now + 0.14);
      const thudEnv = ctx.createGain();
      thudEnv.gain.setValueAtTime(0.001, now);
      thudEnv.gain.linearRampToValueAtTime(0.20 * vol, now + 0.010);
      thudEnv.gain.exponentialRampToValueAtTime(0.0007, now + 0.22);
      thud.connect(thudEnv);
      connectOut(thudEnv);
      thud.start(now);
      thud.stop(now + 0.24);
      nodes.push(thud, thudEnv);

      // The glug: a soft low sine sliding half a step, like the cup tipping.
      const glug = ctx.createOscillator();
      glug.type = 'sine';
      glug.frequency.setValueAtTime(352 * pitch, now + 0.12);
      glug.frequency.exponentialRampToValueAtTime(268 * pitch, now + 0.34);
      const glugEnv = ctx.createGain();
      glugEnv.gain.setValueAtTime(0.0006, now + 0.12);
      glugEnv.gain.linearRampToValueAtTime(0.22 * vol, now + 0.17);
      glugEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.44);
      glug.connect(glugEnv);
      connectOut(glugEnv);
      glug.start(now + 0.12);
      glug.stop(now + 0.46);
      nodes.push(glug, glugEnv);

      // The rising lap: a slow glass-ish harmonic climbing over the cup — the
      // water answering.
      const lap = ctx.createOscillator();
      lap.type = 'sine';
      lap.frequency.setValueAtTime(660 * pitch, now + 0.22);
      lap.frequency.exponentialRampToValueAtTime(990 * pitch, now + 0.78);
      const lapEnv = ctx.createGain();
      lapEnv.gain.setValueAtTime(0.0005, now + 0.22);
      lapEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.42);
      lapEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.98);
      lap.connect(lapEnv);
      connectOut(lapEnv);
      lap.start(now + 0.22);
      lap.stop(now + 1.02);
      nodes.push(lap, lapEnv);

      // A faint high drip: one bright droplet echoing off the trough.
      const drip = ctx.createOscillator();
      drip.type = 'sine';
      drip.frequency.setValueAtTime(1560 * pitch, now + 0.46);
      drip.frequency.exponentialRampToValueAtTime(1182 * pitch, now + 0.58);
      const dripEnv = ctx.createGain();
      dripEnv.gain.setValueAtTime(0.0005, now + 0.46);
      dripEnv.gain.linearRampToValueAtTime(0.05 * vol, now + 0.48);
      dripEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.68);
      drip.connect(dripEnv);
      connectOut(dripEnv);
      drip.start(now + 0.46);
      drip.stop(now + 0.70);
      nodes.push(drip, dripEnv);

      drip.onended = () => cleanup(nodes);
    } else if (name === 'orbBounce') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(110 * pitch, now + 0.14);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.28 * vol, now + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);
      osc.connect(env);
      connectOut(env);
      osc.start(now);
      osc.stop(now + 0.16);
      osc.onended = () => cleanup([osc, env]);
    } else if (name === 'goalScore' || name === 'chapterComplete') {
      const seq = name === 'chapterComplete'
        ? [349.23, 440, 523.25, 659.25, 783.99]
        : [523.25, 659.25, 783.99, 1046.5];
      const nodes = [];
      seq.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        const st = now + i * (name === 'chapterComplete' ? 0.095 : 0.055);
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0008, st);
        env.gain.linearRampToValueAtTime(0.2 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.65);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.68);
        nodes.push(osc, env);
        if (i === seq.length - 1) osc.onended = () => cleanup(nodes);
      });
    } else if (name === 'milestone') {
      // Survey milestone fanfare: a low warm anchor, a gently rising arpeggio,
      // and a shimmering top octave — a deliberate "reward earned" motif, kept
      // distinct from the faster chapter-complete run and the quick goalScore
      // arpeggio. The anchor is the last node to stop, so cleanup waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(196 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.05);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.45);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.5);
      nodes.push(anchor, anchorEnv);

      const triad = [[392, 0.05], [523.25, 0.13], [659.25, 0.21]];
      triad.forEach(([hz, delay]) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.22 * vol, st + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.55);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.58);
        nodes.push(osc, env);
      });

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.30;
      shimmer.frequency.setValueAtTime(783.99 * pitch, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.11 * vol, shimmerAt + 0.18);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 1.1);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 1.15);
      nodes.push(shimmer, shimmerEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'newRecord') {
      // Personal-best fanfare: a sparkling four-note ascent built on a tight low
      // anchor, distinct from the slower milestone fanfare (a lower anchor, a
      // gentler arpeggio) and the quick goalScore run (a bright four-note arpeggio
      // with no anchor). The anchor is the last node to stop, so cleanup waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'triangle';
      anchor.frequency.setValueAtTime(164.81 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.12 * vol, now + 0.04);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.15);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.2);
      nodes.push(anchor, anchorEnv);

      const seq = [[392, 0.05], [523.25, 0.16], [659.25, 0.27], [987.77, 0.38]];
      seq.forEach(([hz, delay], i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.20 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.75);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.8);
        nodes.push(osc, env);
      });

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.42;
      shimmer.frequency.setValueAtTime(1174.66 * pitch, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.08 * vol, shimmerAt + 0.14);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 0.95);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 1.0);
      nodes.push(shimmer, shimmerEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'orbBest') {
      // Grav-Orb personal-best fanfare: a quick crystal-chime run over a soft
      // sine anchor — the orb's own record moment, distinct from the circuit's
      // newRecord (a tighter triangle ascent) and the plain goalScore run.
      // The anchor is the last node to stop, so cleanup waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(130.81 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.12 * vol, now + 0.05);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.3);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.35);
      nodes.push(anchor, anchorEnv);

      // Pentatonic run with a rising shimmer, brighter the further up it climbs.
      const seq = [[523.25, 0.05], [659.25, 0.13], [783.99, 0.21], [1046.5, 0.29], [1318.51, 0.37]];
      seq.forEach(([hz, delay], i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.18 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.95);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 1.0);
        nodes.push(osc, env);
      });

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.44;
      shimmer.frequency.setValueAtTime(2093.0 * pitch, shimmerAt);
      shimmer.frequency.exponentialRampToValueAtTime(1567.98 * pitch, shimmerAt + 0.5);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.075 * vol, shimmerAt + 0.12);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 0.85);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 0.9);
      nodes.push(shimmer, shimmerEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'medal') {
      // Circuit medal stamp: a low warm anchor under a triple-ting ascent (three
      // quick, bell-like notes instead of a rising arpeggio) with a wide sparkle —
      // a ceremony motif distinct from the four-note newRecord ascent (tighter
      // anchor, no triple-ting), the five-note solar golden flourish (warm brassy
      // anchor, longer decay) and the milestone anchor + gentle arpeggio.
      // The anchor is the last node to stop, so cleanup waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(146.83 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.05);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.25);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.3);
      nodes.push(anchor, anchorEnv);

      const seq = [[1046.5, 0.05], [1318.51, 0.13], [1567.98, 0.21]];
      seq.forEach(([hz, delay], i) => {
        const osc = ctx.createOscillator();
        osc.type = i === 2 ? 'sine' : 'triangle';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.21 * vol, st + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.55);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.6);
        nodes.push(osc, env);
      });

      const sparkle = ctx.createOscillator();
      sparkle.type = 'sine';
      const sparkleAt = now + 0.32;
      sparkle.frequency.setValueAtTime(2093 * pitch, sparkleAt);
      const sparkleEnv = ctx.createGain();
      sparkleEnv.gain.setValueAtTime(0.0006, sparkleAt);
      sparkleEnv.gain.linearRampToValueAtTime(0.09 * vol, sparkleAt + 0.05);
      sparkleEnv.gain.exponentialRampToValueAtTime(0.0006, sparkleAt + 0.85);
      sparkle.connect(sparkleEnv);
      connectOut(sparkleEnv);
      sparkle.start(sparkleAt);
      sparkle.stop(sparkleAt + 0.9);
      nodes.push(sparkle, sparkleEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'streak') {
      // Grav-Orb streak cascade: a rising pentatonic run that snaps in like a
      // chain of goals clicked into place — quick 5-note ascent on a low warm
      // anchor, with a sparkling top octave held above it. Pitch escalates with
      // the streak length so a long chain lands brighter than a short one.
      // Distinct from the bright goalScore run (no anchor, 4 notes), the
      // milestone anchor + gentle arpeggio and the newRecord sparkling ascent.
      // The anchor is the last node to stop, so cleanup waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(130.81 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.04);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.05);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.1);
      nodes.push(anchor, anchorEnv);

      const seq = [[523.25, 0.05], [587.33, 0.10], [698.46, 0.15], [783.99, 0.20], [1046.5, 0.25]];
      seq.forEach(([hz, delay], i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.19 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.5);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.54);
        nodes.push(osc, env);
      });

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.32;
      shimmer.frequency.setValueAtTime(1567.98 * pitch, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.085 * vol, shimmerAt + 0.12);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 0.88);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 0.92);
      nodes.push(shimmer, shimmerEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'dynasty') {
      // Grav-Orb dynasty escalation (6+ streak): a grander seven-note cascade than
      // the 3-5-streak build — a deeper warm anchor, a wider pentatonic ascent,
      // and two shimmers (octave apart) held above it. Pitch escalates with the
      // streak length so a longer chain lands brighter. Distinct from the streak
      // cascade (5 notes, one shimmer) and the overdrive chord-lock (5 crystal
      // frets in scramble order) — this is the capstone flourish for a long chain.
      // The anchor is the last node to stop, so cleanup waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(110 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.05);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.4);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.45);
      nodes.push(anchor, anchorEnv);

      const seq = [[523.25, 0.05], [587.33, 0.10], [659.25, 0.15], [783.99, 0.20], [880.0, 0.25], [1046.5, 0.30], [1174.66, 0.35]];
      seq.forEach(([hz, delay], i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.20 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.55);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.60);
        nodes.push(osc, env);
      });

      const shimmerLow = ctx.createOscillator();
      shimmerLow.type = 'sine';
      const shimmerLowAt = now + 0.38;
      shimmerLow.frequency.setValueAtTime(1567.98 * pitch, shimmerLowAt);
      const shimmerLowEnv = ctx.createGain();
      shimmerLowEnv.gain.setValueAtTime(0.0006, shimmerLowAt);
      shimmerLowEnv.gain.linearRampToValueAtTime(0.10 * vol, shimmerLowAt + 0.14);
      shimmerLowEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerLowAt + 1.05);
      shimmerLow.connect(shimmerLowEnv);
      connectOut(shimmerLowEnv);
      shimmerLow.start(shimmerLowAt);
      shimmerLow.stop(shimmerLowAt + 1.10);
      nodes.push(shimmerLow, shimmerLowEnv);

      const shimmerHigh = ctx.createOscillator();
      shimmerHigh.type = 'sine';
      const shimmerHighAt = now + 0.44;
      shimmerHigh.frequency.setValueAtTime(3135.96 * pitch, shimmerHighAt); // E7 — a true octave above the first shimmer
      const shimmerHighEnv = ctx.createGain();
      shimmerHighEnv.gain.setValueAtTime(0.0005, shimmerHighAt);
      shimmerHighEnv.gain.linearRampToValueAtTime(0.055 * vol, shimmerHighAt + 0.12);
      shimmerHighEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerHighAt + 0.85);
      shimmerHigh.connect(shimmerHighEnv);
      connectOut(shimmerHighEnv);
      shimmerHigh.start(shimmerHighAt);
      shimmerHigh.stop(shimmerHighAt + 0.90);
      nodes.push(shimmerHigh, shimmerHighEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'solar') {
      // Golden Grav-Orb fanfare: a warm, brassy anchor under a bright five-note
      // octave-climbing ascent (C5 E5 G5 C6 E6 — a genuine rise through the
      // major heptatonic, not the pentatonic streak cascade) with one wide
      // shimmer above and a small sparkle at the top. Distinct from dynasty
      // (deeper anchor, 7-note pentatonic) and newRecord (tighter anchor, 4
      // notes) — the golden goal is a triumphant triple-point reward, not a
      // longer streak. The anchor is the last node to stop, so cleanup waits.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'triangle';
      anchor.frequency.setValueAtTime(176 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.13 * vol, now + 0.05);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.3);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.35);
      nodes.push(anchor, anchorEnv);

      const seq = [[523.25, 0.05], [659.25, 0.11], [783.99, 0.17], [1046.5, 0.23], [1318.51, 0.30]];
      seq.forEach(([hz, delay], i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        const st = now + delay;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.21 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.62);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.67);
        nodes.push(osc, env);
      });

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.38;
      shimmer.frequency.setValueAtTime(2093.0 * pitch, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.10 * vol, shimmerAt + 0.16);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 1.05);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 1.10);
      nodes.push(shimmer, shimmerEnv);

      const sparkle = ctx.createOscillator();
      sparkle.type = 'sine';
      const sparkleAt = now + 0.46;
      sparkle.frequency.setValueAtTime(2637.0 * pitch, sparkleAt);
      const sparkleEnv = ctx.createGain();
      sparkleEnv.gain.setValueAtTime(0.0005, sparkleAt);
      sparkleEnv.gain.linearRampToValueAtTime(0.06 * vol, sparkleAt + 0.10);
      sparkleEnv.gain.exponentialRampToValueAtTime(0.0006, sparkleAt + 0.72);
      sparkle.connect(sparkleEnv);
      connectOut(sparkleEnv);
      sparkle.start(sparkleAt);
      sparkle.stop(sparkleAt + 0.77);
      nodes.push(sparkle, sparkleEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'overdrive') {
      // Overdrive chord-lock fanfare: a low power anchor, a five-note ascent
      // (the 5 crystal channels in the Overdrive scramble order) and a
      // shimmering top octave. Distinct from milestone (slower anchor + gentle
      // arpeggio) and newRecord (sparkling ascent, tighter anchor) — this one
      // lands harder and longer, like the synth's final Overdrive round
      // seizing the array. The anchor is the last node to stop, so cleanup
      // waits for it.
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'triangle';
      anchor.frequency.setValueAtTime(98 * pitch, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0008, now);
      anchorEnv.gain.linearRampToValueAtTime(0.16 * vol, now + 0.05);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.6);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.65);
      nodes.push(anchor, anchorEnv);

      // The Overdrive scramble order (3, 1, 4, 2, 0) — the same order the final
      // calibration round demands — mapped onto the 5 crystal frequencies.
      const scramble = [3, 1, 4, 2, 0];
      scramble.forEach((chIdx, i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        const st = now + 0.04 + i * 0.085;
        osc.frequency.setValueAtTime(SYNTH_OVERDRIVE_HZ[chIdx] * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.2 * vol, st + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.46);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.5);
        nodes.push(osc, env);
      });

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.46;
      shimmer.frequency.setValueAtTime(1567.98 * pitch, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.09 * vol, shimmerAt + 0.12);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 1.1);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 1.15);
      nodes.push(shimmer, shimmerEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'crystalPing') {
      // Crystal lattice answer to the radar pulse: the marked cluster's species
      // frequency as a struck-lattice shimmer — fundamental, a high harmonic, and
      // a slightly detuned overtone, with a gentle wobble on the fundamental so
      // it reads as a living vibrator rather than a pure tone. Panned to the
      // cluster, never to a centre speaker, so the pulse genuinely locates it.
      const t0 = now + (Number.isFinite(delay) ? Math.max(0, delay) : 0);
      const species = clamp(Number.isFinite(freq) && freq > 0 ? freq : 412, 40, 2000) * pitch;
      const nodes = [];
      const voices = [
        { mult: 1.0, type: 'sine', gain: 0.20, decay: 0.9 },
        { mult: 2.76, type: 'sine', gain: 0.05, decay: 0.42 },
        { mult: 1.006, type: 'triangle', gain: 0.05, decay: 1.15 },
      ];
      let foundOsc = null;
      let lastOsc = null;
      for (const v of voices) {
        const osc = ctx.createOscillator();
        osc.type = v.type;
        osc.frequency.setValueAtTime(species * v.mult, t0);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0005, t0);
        env.gain.linearRampToValueAtTime(v.gain * vol, t0 + 0.03);
        env.gain.exponentialRampToValueAtTime(0.0006, t0 + v.decay);
        osc.connect(env);
        connectOut(env);
        osc.start(t0);
        osc.stop(t0 + v.decay + 0.05);
        nodes.push(osc, env);
        if (!foundOsc) foundOsc = osc;
        lastOsc = osc;
      }
      // Gentle wobble on the fundamental so the ping never sounds like a tone.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.6;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = species * 0.006;
      lfo.connect(lfoGain);
      lfoGain.connect(foundOsc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + 1.2);
      nodes.push(lfo, lfoGain);

      // The detuned triangle is the longest voice, so it anchors cleanup.
      lastOsc.onended = () => cleanup(nodes);
    } else if (name === 'shard') {
      // Echo Shard recovery: a single bright glass-bell strike on the shard's own
      // species frequency — a struck octave over the fundamental and a short
      // upward shimmer — so a stack of shards reads as a cascade of distinct
      // pitches rather than one arpeggio. Distinct from crystalPing (a low hum
      // with wobble), crystal-chime record cues and the chime/alert pair.
      const species = clamp(Number.isFinite(freq) && freq > 0 ? freq : 659.25, 40, 2000) * pitch;
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(species, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0006, now);
      anchorEnv.gain.linearRampToValueAtTime(0.24 * vol, now + 0.025);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 1.15);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.2);
      nodes.push(anchor, anchorEnv);

      const bell = ctx.createOscillator();
      bell.type = 'sine';
      const bellAt = now + 0.02;
      bell.frequency.setValueAtTime(species * 2.0, bellAt);
      const bellEnv = ctx.createGain();
      bellEnv.gain.setValueAtTime(0.0006, bellAt);
      bellEnv.gain.linearRampToValueAtTime(0.15 * vol, bellAt + 0.012);
      bellEnv.gain.exponentialRampToValueAtTime(0.0006, bellAt + 0.72);
      bell.connect(bellEnv);
      connectOut(bellEnv);
      bell.start(bellAt);
      bell.stop(bellAt + 0.76);
      nodes.push(bell, bellEnv);

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.12;
      shimmer.frequency.setValueAtTime(species * 3.01, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0005, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.075 * vol, shimmerAt + 0.1);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 0.85);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 0.9);
      nodes.push(shimmer, shimmerEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'bell') {
      // Signal Bell strike: a deep glass gong, not a bright ping — a slowly
      // attacking fundamental with a long decay, a low 2.76x "gong" partial and
      // a soft struck-rim noise transient, so the bell reads as a real bell and
      // stays distinct from the echo shard's bright octave glass-bell and from
      // the short chime/alert pair.
      const species = clamp(Number.isFinite(freq) && freq > 0 ? freq : 528.0, 40, 2000) * pitch;
      const nodes = [];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(species, now);
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0005, now);
      anchorEnv.gain.linearRampToValueAtTime(0.20 * vol, now + 0.03);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0005, now + 1.9);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 1.95);
      const partial = ctx.createOscillator();
      partial.type = 'sine';
      const partialAt = now + 0.02;
      partial.frequency.setValueAtTime(species * 2.76, partialAt);
      const partialEnv = ctx.createGain();
      partialEnv.gain.setValueAtTime(0.0005, partialAt);
      partialEnv.gain.linearRampToValueAtTime(0.085 * vol, partialAt + 0.014);
      partialEnv.gain.exponentialRampToValueAtTime(0.0005, partialAt + 0.62);
      partial.connect(partialEnv);
      connectOut(partialEnv);
      partial.start(partialAt);
      partial.stop(partialAt + 0.68);

      const rim = ctx.createOscillator();
      rim.type = 'triangle';
      const rimAt = now + 0.01;
      rim.frequency.setValueAtTime(species * 4.05, rimAt);
      const rimEnv = ctx.createGain();
      rimEnv.gain.setValueAtTime(0.0006, rimAt);
      rimEnv.gain.linearRampToValueAtTime(0.06 * vol, rimAt + 0.008);
      rimEnv.gain.exponentialRampToValueAtTime(0.0006, rimAt + 0.34);
      rim.connect(rimEnv);
      connectOut(rimEnv);
      rim.start(rimAt);
      rim.stop(rimAt + 0.36);

      const transientSrc = ctx.createBufferSource();
      transientSrc.buffer = this._noise.pink;
      const transientFilt = ctx.createBiquadFilter();
      transientFilt.type = 'bandpass';
      transientFilt.Q.value = 4.0;
      transientFilt.frequency.setValueAtTime(species * 3.2, now);
      const transientEnv = ctx.createGain();
      transientEnv.gain.setValueAtTime(0.0006, now);
      transientEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.006);
      transientEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.12);
      transientSrc.connect(transientFilt).connect(transientEnv);
      connectOut(transientEnv);
      transientSrc.onended = () => cleanup([transientSrc, transientFilt, transientEnv]);
      transientSrc.start(now, Math.random() * 2, 0.14);
      nodes.push(anchor, anchorEnv, partial, partialEnv, rim, rimEnv);

      anchor.onended = () => cleanup(nodes);
    } else if (name === 'orbitPing') {
      // Orbital relay ping: a low, distant survey-station chirp — one soft
      // glass bell with a gentle downward drift and a faint high partial, so
      // it reads as a far station answering in the dark, never a local bell.
      // Distinct from the bell (a deep gong, no drift), the shard (a bright
      // octave strike) and the comet (a falling shimmer).
      const species = clamp(Number.isFinite(freq) && freq > 0 ? freq : 880, 40, 2000) * pitch;
      const t0 = now;
      const nodes = [];
      const bell = ctx.createOscillator();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(species, t0);
      bell.frequency.exponentialRampToValueAtTime(species * 0.985, t0 + 1.6);
      const bellEnv = ctx.createGain();
      bellEnv.gain.setValueAtTime(0.0005, t0);
      bellEnv.gain.linearRampToValueAtTime(0.11 * vol, t0 + 0.05);
      bellEnv.gain.exponentialRampToValueAtTime(0.0004, t0 + 2.2);
      bell.connect(bellEnv);
      connectOut(bellEnv);
      bell.start(t0);
      bell.stop(t0 + 2.3);
      nodes.push(bell, bellEnv);
      const partial = ctx.createOscillator();
      partial.type = 'sine';
      partial.frequency.setValueAtTime(species * 2.01, t0 + 0.03);
      const partialEnv = ctx.createGain();
      partialEnv.gain.setValueAtTime(0.0005, t0 + 0.03);
      partialEnv.gain.linearRampToValueAtTime(0.045 * vol, t0 + 0.1);
      partialEnv.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.9);
      partial.connect(partialEnv);
      connectOut(partialEnv);
      partial.start(t0 + 0.03);
      partial.stop(t0 + 0.95);
      nodes.push(partial, partialEnv);
      bell.onended = () => cleanup(nodes);
    } else if (name === 'comet') {
      // Shooting star: a falling glass shimmer over a soft whoosh — the same cue
      // the sky plays when a meteor crosses the sky, so the sky moves like something
      // quietly tearing the night open.
      playCometCue(ctx, now, { vol, pitch, connectOut, cleanup, noiseBuf: this._noise.pink });
    } else if (name === 'starCatch') {
      // Starcatch: a falling star caught at the reticle — a bright glass arpeggio
      // climbing from C6, then a glassy downward glide that dwindles like the
      // comet settling into its etched constellation. Distinct from the quick
      // goalScore run (a bare 4-note arpeggio) and from the comet wake (a falling
      // glass shimmer) — this one rises, then breathes out.
      const nodes = [];
      const ascent = [1046.5, 1318.5, 1567.98, 2093.0]; // C6 E6 G6 C7
      ascent.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        const st = now + i * 0.07;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0006, st);
        env.gain.linearRampToValueAtTime(0.19 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.7);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.72);
        nodes.push(osc, env);
      });
      const tail = ctx.createOscillator();
      tail.type = 'sine';
      const tailAt = now + 0.26;
      tail.frequency.setValueAtTime(2637.0 * pitch, tailAt);
      tail.frequency.exponentialRampToValueAtTime(1046.5 * pitch, tailAt + 0.9);
      const tailEnv = ctx.createGain();
      tailEnv.gain.setValueAtTime(0.0005, tailAt);
      tailEnv.gain.linearRampToValueAtTime(0.09 * vol, tailAt + 0.12);
      tailEnv.gain.exponentialRampToValueAtTime(0.0006, tailAt + 1.0);
      tail.connect(tailEnv);
      connectOut(tailEnv);
      tail.start(tailAt);
      tail.stop(tailAt + 1.05);
      nodes.push(tail, tailEnv);

      tail.onended = () => cleanup(nodes);
    } else if (name === 'finaleFanfare') {
      // Shimmering 5-crystal Serath harmonic chord swell
      const chord = [174.61, 261.63, 349.23, 412, 528, 659.25, 784];
      const nodes = [];
      chord.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = i < 2 ? 'triangle' : 'sine';
        const st = now + i * 0.12;
        osc.frequency.setValueAtTime(hz, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0005, st);
        env.gain.linearRampToValueAtTime(0.14 * vol, st + 0.35);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 3.2);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 3.3);
        nodes.push(osc, env);
        if (i === chord.length - 1) osc.onended = () => cleanup(nodes);
      });
    } else if (name === 'transit') {
      // Transit pad jump: a short rising airy whoosh with a two-note warm
      // chime — a soft "beam" cue distinct from the door swoosh, liftoff and
      // the docking chime. Quiet enough to sit under the world fade it accompanies.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 1.7;
      filt.frequency.setValueAtTime(340, now);
      filt.frequency.exponentialRampToValueAtTime(1900, now + 0.3);
      filt.frequency.exponentialRampToValueAtTime(520, now + 0.6);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0008, now);
      nEnv.gain.linearRampToValueAtTime(0.24 * vol, now + 0.09);
      nEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.64);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, Math.random() * 2, 0.66);

      const nodes = [src, filt, nEnv];
      [[523.25, 0.07], [783.99, 0.19]].forEach(([hz, d]) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const st = now + d;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0005, st);
        env.gain.linearRampToValueAtTime(0.12 * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0006, st + 0.4);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.42);
        nodes.push(osc, env);
      });
      src.onended = () => cleanup(nodes);
    } else if (name === 'fastTravel') {
      // Fast travel: a short falling "cut" — the same airy pink-noise family as
      // the transit whoosh but sweeping DOWN into the far side (a portal
      // pass-through), over a low warm anchor and one faint high shimmer. Distinct
      // from the rising transit cue and quiet enough to sit under the fade it
      // accompanies.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 1.9;
      filt.frequency.setValueAtTime(1650, now);
      filt.frequency.exponentialRampToValueAtTime(380, now + 0.38);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0008, now);
      nEnv.gain.linearRampToValueAtTime(0.17 * vol, now + 0.05);
      nEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.44);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, Math.random() * 2, 0.46);

      const nodes = [src, filt, nEnv];
      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(293.66 * pitch, now); // D4
      const anchorEnv = ctx.createGain();
      anchorEnv.gain.setValueAtTime(0.0006, now);
      anchorEnv.gain.linearRampToValueAtTime(0.11 * vol, now + 0.02);
      anchorEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.32);
      anchor.connect(anchorEnv);
      connectOut(anchorEnv);
      anchor.start(now);
      anchor.stop(now + 0.34);
      nodes.push(anchor, anchorEnv);

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.14;
      shimmer.frequency.setValueAtTime(587.33 * pitch, shimmerAt); // D5
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0006, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.06 * vol, shimmerAt + 0.03);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0006, shimmerAt + 0.32);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 0.34);
      nodes.push(shimmer, shimmerEnv);

      src.onended = () => cleanup(nodes);
    } else if (name === 'mist') {
      // Botanical mist sprayers: a soft, low, airy hiss that swells slowly —
      // a hazy humidity cue, distinct from the crisp transit whoosh and the
      // coffee pour. Two faint droplet plinks ride above it.
      const src = ctx.createBufferSource();
      src.buffer = this._noise.pink;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.Q.value = 0.9;
      filt.frequency.setValueAtTime(420, now);
      filt.frequency.exponentialRampToValueAtTime(1500, now + 0.32);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0008, now);
      nEnv.gain.linearRampToValueAtTime(0.16 * vol, now + 0.14);
      nEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.72);
      src.connect(filt).connect(nEnv);
      connectOut(nEnv);
      src.start(now, Math.random() * 2, 0.74);

      const nodes = [src, filt, nEnv];
      [[1318.52, 0.10, 0.05], [1567.98, 0.30, 0.04]].forEach(([hz, d, g]) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const st = now + d;
        osc.frequency.setValueAtTime(hz * pitch, st);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0004, st);
        env.gain.linearRampToValueAtTime(g * vol, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0005, st + 0.28);
        osc.connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.30);
        nodes.push(osc, env);
      });
      src.onended = () => cleanup(nodes);
    } else if (name === 'print') {
      // Ration/meal printer: a short servo tick, a paper feed nudge, then a
      // soft completion beep — the mechanical rhythm of a unit warming up,
      // distinct from the coffee pour and the generic chime.
      const nodes = [];
      let lastOsc = null;
      const ticks = [
        { f: 440, at: 0.0, gain: 0.10 },
        { f: 660, at: 0.13, gain: 0.12 },
        { f: 554, at: 0.27, gain: 0.09 },
      ];
      for (const tk of ticks) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        const st = now + tk.at;
        osc.frequency.setValueAtTime(tk.f * pitch, st);
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.value = 2400 * pitch;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0004, st);
        env.gain.linearRampToValueAtTime(tk.gain * vol, st + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0005, st + 0.10);
        osc.connect(filt).connect(env);
        connectOut(env);
        osc.start(st);
        osc.stop(st + 0.12);
        nodes.push(osc, filt, env);
        lastOsc = osc;
      }
      lastOsc.onended = () => cleanup(nodes);
    } else if (name === 'holo') {
      // Holographic projector retune: a crisp rising zap over a soft shimmer
      // with a slow wobble — a "light refraction" feel, distinct from the
      // chime and the crystal ping.
      const nodes = [];
      const zap = ctx.createOscillator();
      zap.type = 'triangle';
      zap.frequency.setValueAtTime(320 * pitch, now);
      zap.frequency.exponentialRampToValueAtTime(880 * pitch, now + 0.16);
      const zapEnv = ctx.createGain();
      zapEnv.gain.setValueAtTime(0.0006, now);
      zapEnv.gain.linearRampToValueAtTime(0.14 * vol, now + 0.03);
      zapEnv.gain.exponentialRampToValueAtTime(0.0006, now + 0.26);
      zap.connect(zapEnv);
      connectOut(zapEnv);
      zap.start(now);
      zap.stop(now + 0.28);
      nodes.push(zap, zapEnv);

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      const shimmerAt = now + 0.08;
      shimmer.frequency.setValueAtTime(1760 * pitch, shimmerAt);
      const shimmerEnv = ctx.createGain();
      shimmerEnv.gain.setValueAtTime(0.0004, shimmerAt);
      shimmerEnv.gain.linearRampToValueAtTime(0.07 * vol, shimmerAt + 0.06);
      shimmerEnv.gain.exponentialRampToValueAtTime(0.0005, shimmerAt + 0.55);
      shimmer.connect(shimmerEnv);
      connectOut(shimmerEnv);
      shimmer.start(shimmerAt);
      shimmer.stop(shimmerAt + 0.58);
      nodes.push(shimmer, shimmerEnv);

      const wobble = ctx.createOscillator();
      wobble.frequency.value = 7.5;
      const wobbleGain = ctx.createGain();
      wobbleGain.gain.value = 28 * pitch;
      wobble.connect(wobbleGain);
      wobbleGain.connect(shimmer.frequency);
      wobble.start(now);
      wobble.stop(now + 0.6);
      nodes.push(wobble, wobbleGain);

      shimmer.onended = () => cleanup(nodes);
    } else if (panner) {
      panner.disconnect();
    }
  }

  playNote(hz, { gain = 0.55, dur = 0.85, type = 'sine' } = {}) {
    if (this.disabled || !this.ctx || !this.unlocked || this.muted || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, now);
    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(hz * 2, now);
    const otGain = ctx.createGain();
    otGain.gain.value = 0.18;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0008, now);
    env.gain.linearRampToValueAtTime(0.24 * gain, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0006, now + dur);

    osc.connect(env);
    overtone.connect(otGain).connect(env);
    env.connect(this.master);
    if (this._reverbSend) env.connect(this._reverbSend);
    osc.start(now);
    overtone.start(now);
    osc.stop(now + dur + 0.04);
    overtone.stop(now + dur + 0.04);
    osc.onended = () => {
      for (const nd of [osc, overtone, otGain, env]) {
        try { nd.disconnect(); } catch { /* ignore */ }
      }
    };
  }

  playFootstep(surface = 'deck', kind = 'step', { hurry = false, impact = 4.4 } = {}) {
    if (this.disabled || !this.ctx || !this.unlocked || this.muted || this.ctx.state !== 'running') return;
    if (!this._footsteps) return;
    const bank = this._footsteps[surface] || this._footsteps.deck;
    const list = kind === 'land' ? bank.land : bank.step;
    if (!list || !list.length) return;

    const key = `${surface}:${kind}`;
    let idx = Math.floor(Math.random() * list.length);
    if (list.length > 1 && idx === this._lastFootVariant[key]) {
      idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    }
    this._lastFootVariant[key] = idx;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = list[idx];
    const pitchRand = 0.93 + Math.random() * 0.14;
    src.playbackRate.value = pitchRand * (hurry ? 1.07 : 1.0);

    // Brightness shaping: hurry and hard landings lift upper harmonics.
    const tone = ctx.createBiquadFilter();
    tone.type = 'highshelf';
    tone.frequency.value = 1500;
    const impactScale = kind === 'land' ? clamp(impact / 5.5, 0.35, 1.35) : 1;
    tone.gain.value = kind === 'land'
      ? lerp(-2.5, 4.0, clamp((impactScale - 0.35) / 1.0, 0, 1))
      : (hurry ? 4.5 : -1.5);

    const env = ctx.createGain();
    const baseGain = kind === 'land' ? 0.36 * impactScale : (hurry ? 0.28 : 0.2);
    env.gain.value = baseGain * (0.88 + Math.random() * 0.24);

    src.connect(tone).connect(env);
    env.connect(this.master);
    if (this._reverbSend) env.connect(this._reverbSend);
    src.onended = () => {
      try { src.disconnect(); } catch { /* ignore */ }
      try { tone.disconnect(); } catch { /* ignore */ }
      try { env.disconnect(); } catch { /* ignore */ }
    };
    src.start(now);
  }
}
