import { clamp, lerp, rng } from './util.js';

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
      this._nodes = this._buildGraph(ctx, master, this._noise, prepared.irs);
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

    // --- Engineering Harmonic Drive Core spatial drone (audible aboard near core)
    const coreBus = ctx.createGain();
    coreBus.gain.value = 0;
    coreBus.connect(master);
    const coreFilter = ctx.createBiquadFilter();
    coreFilter.type = 'lowpass';
    coreFilter.frequency.value = 260;
    coreFilter.connect(coreBus);
    const coreOsc1 = ctx.createOscillator();
    coreOsc1.type = 'sine';
    coreOsc1.frequency.value = 65.4;
    const coreOsc2 = ctx.createOscillator();
    coreOsc2.type = 'triangle';
    coreOsc2.frequency.value = 130.8;
    const coreOsc2Gain = ctx.createGain();
    coreOsc2Gain.gain.value = 0.35;
    coreOsc1.connect(coreFilter);
    coreOsc2.connect(coreOsc2Gain).connect(coreFilter);
    coreOsc1.start();
    coreOsc2.start();

    // --- Serath crystal resonance hum: quiet spatial hum for nearby clusters.
    // A sine body + triangle sub through a shimmering lowpass, panned toward
    // the nearest cluster, so the world's oldest crystals audibly answer for
    // the player as they walk the plains.
    const crystalPanner = ctx.createPanner();
    crystalPanner.panningModel = 'HRTF';
    crystalPanner.distanceModel = 'inverse';
    crystalPanner.refDistance = 2.2;
    crystalPanner.maxDistance = 45;
    crystalPanner.rolloffFactor = 1.2;
    const crystalBus = ctx.createGain();
    crystalBus.gain.value = 0;
    crystalBus.connect(crystalPanner);
    crystalPanner.connect(master);
    if (this._reverbSend) crystalBus.connect(this._reverbSend);

    const crystalFilter = ctx.createBiquadFilter();
    crystalFilter.type = 'lowpass';
    crystalFilter.frequency.value = 1050;
    crystalFilter.Q.value = 1.4;
    crystalFilter.connect(crystalBus);

    const crystalBody = ctx.createOscillator();
    crystalBody.type = 'sine';
    crystalBody.frequency.value = 412;
    const crystalBodyGain = ctx.createGain();
    crystalBodyGain.gain.value = 0.7;
    crystalBody.connect(crystalBodyGain).connect(crystalFilter);
    crystalBody.start();

    const crystalSub = ctx.createOscillator();
    crystalSub.type = 'triangle';
    crystalSub.frequency.value = 206;
    const crystalSubGain = ctx.createGain();
    crystalSubGain.gain.value = 0.26;
    crystalSub.connect(crystalSubGain).connect(crystalFilter);
    crystalSub.start();

    // Slow shimmer on the filter so the hum reads as light on crystal facets.
    const crystalShimmer = ctx.createOscillator();
    crystalShimmer.type = 'sine';
    crystalShimmer.frequency.value = 0.33;
    const crystalShimmerGain = ctx.createGain();
    crystalShimmerGain.gain.value = 240;
    crystalShimmer.connect(crystalShimmerGain).connect(crystalFilter.frequency);
    crystalShimmer.start();

    // --- Mining Camp 04 extractor hum: a low mechanical drone with a slow crackle,
    // panned toward the rig so the world's deepest machine audibly breathes while
    // it runs. Active only while the extractor is online (see update()) — the
    // camp reads as a live industrial site, not a silent rock field.
    const miningPanner = ctx.createPanner();
    miningPanner.panningModel = 'HRTF';
    miningPanner.distanceModel = 'inverse';
    miningPanner.refDistance = 2.6;
    miningPanner.maxDistance = 60;
    miningPanner.rolloffFactor = 1.1;
    const miningBus = ctx.createGain();
    miningBus.gain.value = 0;
    miningBus.connect(miningPanner);
    miningPanner.connect(master);

    const miningFilter = ctx.createBiquadFilter();
    miningFilter.type = 'lowpass';
    miningFilter.frequency.value = 240;
    miningFilter.Q.value = 0.9;
    miningFilter.connect(miningBus);

    // Detuned saws give the grind a slightly beating, industrial body.
    const miningBody1 = ctx.createOscillator();
    miningBody1.type = 'sawtooth';
    miningBody1.frequency.value = 39;
    const miningBody2 = ctx.createOscillator();
    miningBody2.type = 'sawtooth';
    miningBody2.frequency.value = 39;
    miningBody2.detune.value = 14;
    const miningBodyGain = ctx.createGain();
    miningBodyGain.gain.value = 0.075;
    miningBody1.connect(miningBodyGain);
    miningBody2.connect(miningBodyGain);
    miningBodyGain.connect(miningFilter);
    miningBody1.start();
    miningBody2.start();

    // A low triangle sub grounds the grind.
    const miningSub = ctx.createOscillator();
    miningSub.type = 'triangle';
    miningSub.frequency.value = 19.5;
    const miningSubGain = ctx.createGain();
    miningSubGain.gain.value = 0.05;
    miningSub.connect(miningSubGain);
    miningSubGain.connect(miningFilter);
    miningSub.start();

    // Slow bandpassed crackle — the ore bed's rough edges — with an LFO on the
    // filter so the hum ebbs and swells like a running machine, not a static tone.
    const miningCrackle = this._loopNoise(ctx, noise.pink, 1.4);
    const miningCrackleFilter = ctx.createBiquadFilter();
    miningCrackleFilter.type = 'bandpass';
    miningCrackleFilter.frequency.value = 620;
    miningCrackleFilter.Q.value = 2.6;
    const miningCrackleGain = ctx.createGain();
    miningCrackleGain.gain.value = 0.05;
    miningCrackle.connect(miningCrackleFilter).connect(miningCrackleGain);
    miningCrackleGain.connect(miningBus);
    const miningCrackleLfo = ctx.createOscillator();
    miningCrackleLfo.type = 'sine';
    miningCrackleLfo.frequency.value = 0.9;
    const miningCrackleLfoGain = ctx.createGain();
    miningCrackleLfoGain.gain.value = 240;
    miningCrackleLfo.connect(miningCrackleLfoGain).connect(miningCrackleFilter.frequency);
    miningCrackleLfo.start();

    // --- Signal Ridge beacon hum: a held low-warm signal, distinct from the
    // crystal hum (sine body + triangle sub) and the mining grind (detuned
    // saws). Engages only while the beacon holds its signal — after a re-arm —
    // and fades with distance, so the road to the camp reads as lit from
    // afar. Panned toward the spire so it reads as the world's landmark.
    const beaconPanner = ctx.createPanner();
    beaconPanner.panningModel = 'HRTF';
    beaconPanner.distanceModel = 'inverse';
    beaconPanner.refDistance = 2.4;
    beaconPanner.maxDistance = 55;
    beaconPanner.rolloffFactor = 1.1;
    const beaconBus = ctx.createGain();
    beaconBus.gain.value = 0;
    beaconBus.connect(beaconPanner);
    beaconPanner.connect(master);
    if (this._reverbSend) beaconBus.connect(this._reverbSend);

    const beaconFilter = ctx.createBiquadFilter();
    beaconFilter.type = 'lowpass';
    beaconFilter.frequency.value = 520;
    beaconFilter.Q.value = 1.2;
    beaconFilter.connect(beaconBus);

    const beaconBody = ctx.createOscillator();
    beaconBody.type = 'sine';
    beaconBody.frequency.value = 174;
    const beaconBodyGain = ctx.createGain();
    beaconBodyGain.gain.value = 0.55;
    beaconBody.connect(beaconBodyGain).connect(beaconFilter);
    beaconBody.start();

    const beaconSub = ctx.createOscillator();
    beaconSub.type = 'triangle';
    beaconSub.frequency.value = 87;
    const beaconSubGain = ctx.createGain();
    beaconSubGain.gain.value = 0.24;
    beaconSub.connect(beaconSubGain).connect(beaconFilter);
    beaconSub.start();

    // Slow LFO on the filter so the held signal ebbs and swells like a
    // beacon breathing on station, not a static tone.
    const beaconLfo = ctx.createOscillator();
    beaconLfo.type = 'sine';
    beaconLfo.frequency.value = 0.21;
    const beaconLfoGain = ctx.createGain();
    beaconLfoGain.gain.value = 130;
    beaconLfo.connect(beaconLfoGain).connect(beaconFilter.frequency);
    beaconLfo.start();

    // --- Hollow Spire hum: a cold, low, steady drone — a derelict, not a
    // waymark. Three voices (a low body, a warped fifth anchor and a triangle
    // sub) through a slow breathing lowpass, engaged only while the broken
    // tower holds its signal after the awakening, fading with distance like
    // the beacon but quieter and colder.
    const hollowPanner = ctx.createPanner();
    hollowPanner.panningModel = 'HRTF';
    hollowPanner.distanceModel = 'inverse';
    hollowPanner.refDistance = 2.4;
    hollowPanner.maxDistance = 50;
    hollowPanner.rolloffFactor = 1.1;
    const hollowBus = ctx.createGain();
    hollowBus.gain.value = 0;
    hollowBus.connect(hollowPanner);
    hollowPanner.connect(master);
    if (this._reverbSend) hollowBus.connect(this._reverbSend);

    const hollowFilter = ctx.createBiquadFilter();
    hollowFilter.type = 'lowpass';
    hollowFilter.frequency.value = 340;
    hollowFilter.Q.value = 1.1;
    hollowFilter.connect(hollowBus);

    const hollowBody = ctx.createOscillator();
    hollowBody.type = 'sine';
    hollowBody.frequency.value = 96;
    const hollowBodyGain = ctx.createGain();
    hollowBodyGain.gain.value = 0.5;
    hollowBody.connect(hollowBodyGain).connect(hollowFilter);
    hollowBody.start();

    const hollowMid = ctx.createOscillator();
    hollowMid.type = 'sine';
    hollowMid.frequency.value = 144;
    hollowMid.detune.value = 6;
    const hollowMidGain = ctx.createGain();
    hollowMidGain.gain.value = 0.22;
    hollowMid.connect(hollowMidGain).connect(hollowFilter);
    hollowMid.start();

    const hollowSub = ctx.createOscillator();
    hollowSub.type = 'triangle';
    hollowSub.frequency.value = 48;
    const hollowSubGain = ctx.createGain();
    hollowSubGain.gain.value = 0.24;
    hollowSub.connect(hollowSubGain).connect(hollowFilter);
    hollowSub.start();

    // Slow LFO on the filter so the held drone ebbs and swells rather than
    // holding a static line.
    const hollowLfo = ctx.createOscillator();
    hollowLfo.type = 'sine';
    hollowLfo.frequency.value = 0.09;
    const hollowLfoGain = ctx.createGain();
    hollowLfoGain.gain.value = 55;
    hollowLfo.connect(hollowLfoGain).connect(hollowFilter.frequency);
    hollowLfo.start();

    // --- Resonant Choir Spire hum: a held, slightly richer body for the rare
    // landmark — three voices (sine body, open mid, triangle sub) breathing
    // through a slow filter LFO, so the chord reads as held rather than a
    // static tone. Engages only while the spire holds its lit state — after a
    // resonance — and fades with distance, like the beacon's held signal.
    const choirPanner = ctx.createPanner();
    choirPanner.panningModel = 'HRTF';
    choirPanner.distanceModel = 'inverse';
    choirPanner.refDistance = 3.2;
    choirPanner.maxDistance = 70;
    choirPanner.rolloffFactor = 1.1;
    const choirBus = ctx.createGain();
    choirBus.gain.value = 0;
    choirBus.connect(choirPanner);
    choirPanner.connect(master);
    if (this._reverbSend) choirBus.connect(this._reverbSend);

    const choirFilter = ctx.createBiquadFilter();
    choirFilter.type = 'lowpass';
    choirFilter.frequency.value = 640;
    choirFilter.Q.value = 1.4;
    choirFilter.connect(choirBus);

    const choirBody = ctx.createOscillator();
    choirBody.type = 'sine';
    choirBody.frequency.value = 130;
    const choirBodyGain = ctx.createGain();
    choirBodyGain.gain.value = 0.42;
    choirBody.connect(choirBodyGain).connect(choirFilter);
    choirBody.start();

    const choirMid = ctx.createOscillator();
    choirMid.type = 'sine';
    choirMid.frequency.value = 195.4;
    choirMid.detune.value = 7;
    const choirMidGain = ctx.createGain();
    choirMidGain.gain.value = 0.22;
    choirMid.connect(choirMidGain).connect(choirFilter);
    choirMid.start();

    const choirSub = ctx.createOscillator();
    choirSub.type = 'triangle';
    choirSub.frequency.value = 65;
    const choirSubGain = ctx.createGain();
    choirSubGain.gain.value = 0.26;
    choirSub.connect(choirSubGain).connect(choirFilter);
    choirSub.start();

    // Slow LFO on the filter so the held chord ebbs and swells like a spire
    // singing on station, not a static tone.
    const choirLfo = ctx.createOscillator();
    choirLfo.type = 'sine';
    choirLfo.frequency.value = 0.16;
    const choirLfoGain = ctx.createGain();
    choirLfoGain.gain.value = 170;
    choirLfo.connect(choirLfoGain).connect(choirFilter.frequency);
    choirLfo.start();

    // --- Meridian Lens hum: a thin, bright held lantern hum for the survey
    // post — a clear body, a fifth anchor and a triangle sub through a slow
    // breathing filter, brighter than the beacon's warm low and the spire's
    // rich chord — so the survey post reads as a lighter, brighter instrument
    // than the waymark and the crystal spire. Engages only while the lens holds
    // its survey and fades with distance, like the beacon's held signal.
    const lensPanner = ctx.createPanner();
    lensPanner.panningModel = 'HRTF';
    lensPanner.distanceModel = 'inverse';
    lensPanner.refDistance = 2.8;
    lensPanner.maxDistance = 60;
    lensPanner.rolloffFactor = 1.1;
    const lensBus = ctx.createGain();
    lensBus.gain.value = 0;
    lensBus.connect(lensPanner);
    lensPanner.connect(master);
    if (this._reverbSend) lensBus.connect(this._reverbSend);

    const lensFilter = ctx.createBiquadFilter();
    lensFilter.type = 'lowpass';
    lensFilter.frequency.value = 780;
    lensFilter.Q.value = 1.2;
    lensFilter.connect(lensBus);

    const lensBody = ctx.createOscillator();
    lensBody.type = 'sine';
    lensBody.frequency.value = 196;
    const lensBodyGain = ctx.createGain();
    lensBodyGain.gain.value = 0.42;
    lensBody.connect(lensBodyGain).connect(lensFilter);
    lensBody.start();

    const lensMid = ctx.createOscillator();
    lensMid.type = 'sine';
    lensMid.frequency.value = 294;
    lensMid.detune.value = 5;
    const lensMidGain = ctx.createGain();
    lensMidGain.gain.value = 0.2;
    lensMid.connect(lensMidGain).connect(lensFilter);
    lensMid.start();

    const lensSub = ctx.createOscillator();
    lensSub.type = 'triangle';
    lensSub.frequency.value = 98;
    const lensSubGain = ctx.createGain();
    lensSubGain.gain.value = 0.2;
    lensSub.connect(lensSubGain).connect(lensFilter);
    lensSub.start();

    // Slow LFO on the filter so the survey lantern breathes rather than holding a static tone.
    const lensLfo = ctx.createOscillator();
    lensLfo.type = 'sine';
    lensLfo.frequency.value = 0.19;
    const lensLfoGain = ctx.createGain();
    lensLfoGain.gain.value = 110;
    lensLfo.connect(lensLfoGain).connect(lensFilter.frequency);
    lensLfo.start();

    // --- Lantern Dwarf shimmer: the faint ember glimmer of the dwarf planet
    // in the western sky — a clear amber body with a fifth anchor through a
    // slow breathing lowpass, glimmering faintly through the dusk. A derived
    // state from the sun, like the cavity's twilight resonance, but far wider
    // than any landmark's proximity — the whole west horizon answers the dusk.
    // Deliberately pan-free: a sky landmark, no distance, no proximity gate.
    const lanternBus = ctx.createGain();
    lanternBus.gain.value = 0;
    lanternBus.connect(master);
    if (this._reverbSend) lanternBus.connect(this._reverbSend);

    const lanternFilter = ctx.createBiquadFilter();
    lanternFilter.type = 'lowpass';
    lanternFilter.frequency.value = 1650;
    lanternFilter.Q.value = 1.1;
    lanternFilter.connect(lanternBus);

    const lanternBody = ctx.createOscillator();
    lanternBody.type = 'sine';
    lanternBody.frequency.value = 523.25;
    const lanternBodyGain = ctx.createGain();
    lanternBodyGain.gain.value = 0.22;
    lanternBody.connect(lanternBodyGain).connect(lanternFilter);
    lanternBody.start();

    const lanternMid = ctx.createOscillator();
    lanternMid.type = 'sine';
    lanternMid.frequency.value = 783.99;
    lanternMid.detune.value = 6;
    const lanternMidGain = ctx.createGain();
    lanternMidGain.gain.value = 0.16;
    lanternMid.connect(lanternMidGain).connect(lanternFilter);
    lanternMid.start();

    const lanternSub = ctx.createOscillator();
    lanternSub.type = 'triangle';
    lanternSub.frequency.value = 261.63;
    const lanternSubGain = ctx.createGain();
    lanternSubGain.gain.value = 0.12;
    lanternSub.connect(lanternSubGain).connect(lanternFilter);
    lanternSub.start();

    // Slow LFO on the filter so the ember glimmer breathes rather than holds a steady line.
    const lanternLfo = ctx.createOscillator();
    lanternLfo.type = 'sine';
    lanternLfo.frequency.value = 0.11;
    const lanternLfoGain = ctx.createGain();
    lanternLfoGain.gain.value = 220;
    lanternLfo.connect(lanternLfoGain).connect(lanternFilter.frequency);
    lanternLfo.start();

    // --- Ember Comet glimmer: the slow ember breath of the comet crossing
    // the high sky — a long-voiced low body with a soft anchored mid, through a
    // slow breathing lowpass. Derived from the arc, like the Lantern Dwarf, but
    // wider and older: a far world, not a landmark. Deliberately pan-free.
    const cometBus = ctx.createGain();
    cometBus.gain.value = 0;
    cometBus.connect(master);
    if (this._reverbSend) cometBus.connect(this._reverbSend);

    const cometFilter = ctx.createBiquadFilter();
    cometFilter.type = 'lowpass';
    cometFilter.frequency.value = 1250;
    cometFilter.Q.value = 1.0;
    cometFilter.connect(cometBus);

    const cometBody = ctx.createOscillator();
    cometBody.type = 'sine';
    cometBody.frequency.value = 392.0;
    const cometBodyGain = ctx.createGain();
    cometBodyGain.gain.value = 0.16;
    cometBody.connect(cometBodyGain).connect(cometFilter);
    cometBody.start();

    const cometMid = ctx.createOscillator();
    cometMid.type = 'triangle';
    cometMid.frequency.value = 587.33;
    cometMid.detune.value = 5;
    const cometMidGain = ctx.createGain();
    cometMidGain.gain.value = 0.10;
    cometMid.connect(cometMidGain).connect(cometFilter);
    cometMid.start();

    // Slow LFO on the filter so the ember breath breathes rather than holds a steady line.
    const cometLfo = ctx.createOscillator();
    cometLfo.type = 'sine';
    cometLfo.frequency.value = 0.07;
    const cometLfoGain = ctx.createGain();
    cometLfoGain.gain.value = 260;
    cometLfo.connect(cometLfoGain).connect(cometFilter.frequency);
    cometLfo.start();

    // --- Frostmere shimmer: a faint cold breath of the frost world in the low
    // eastern sky — a pale body with a soft octave anchor and a triangle sub
    // through a slow breathing lowpass, glimmering faintly as the dusk deepens.
    // Derived from the sun, like the Lantern Dwarf's glimmer, but colder: a
    // world of ice, not embers. Deliberately pan-free — a sky landmark, no
    // distance, no proximity gate.
    const frostBus = ctx.createGain();
    frostBus.gain.value = 0;
    frostBus.connect(master);
    if (this._reverbSend) frostBus.connect(this._reverbSend);

    const frostFilter = ctx.createBiquadFilter();
    frostFilter.type = 'lowpass';
    frostFilter.frequency.value = 2400;
    frostFilter.Q.value = 0.85;
    frostFilter.connect(frostBus);

    const frostBody = ctx.createOscillator();
    frostBody.type = 'sine';
    frostBody.frequency.value = 1046.5;
    const frostBodyGain = ctx.createGain();
    frostBodyGain.gain.value = 0.16;
    frostBody.connect(frostBodyGain).connect(frostFilter);
    frostBody.start();

    const frostMid = ctx.createOscillator();
    frostMid.type = 'sine';
    frostMid.frequency.value = 1568.0;
    frostMid.detune.value = 5;
    const frostMidGain = ctx.createGain();
    frostMidGain.gain.value = 0.10;
    frostMid.connect(frostMidGain).connect(frostFilter);
    frostMid.start();

    const frostSub = ctx.createOscillator();
    frostSub.type = 'triangle';
    frostSub.frequency.value = 329.63;
    const frostSubGain = ctx.createGain();
    frostSubGain.gain.value = 0.10;
    frostSub.connect(frostSubGain).connect(frostFilter);
    frostSub.start();

    // Slow LFO on the filter so the shimmer breathes rather than holds a steady line.
    const frostLfo = ctx.createOscillator();
    frostLfo.type = 'sine';
    frostLfo.frequency.value = 0.085;
    const frostLfoGain = ctx.createGain();
    frostLfoGain.gain.value = 320;
    frostLfo.connect(frostLfoGain).connect(frostFilter.frequency);
    frostLfo.start();

    // --- Saltmere shimmer: a low, wide pale breath of the wide salt world in the
    // low sky — a root body with a soft fifth anchor and a triangle sub through a
    // slow breathing lowpass. Derived from the sun, like the Frostmere's shimmer,
    // but lower and wider: a vast still pan, not a cold ice face. No panner — a
    // sky landmark, ahead of the frontier.
    const saltBus = ctx.createGain();
    saltBus.gain.value = 0;
    saltBus.connect(master);
    if (this._reverbSend) saltBus.connect(this._reverbSend);

    const saltFilter = ctx.createBiquadFilter();
    saltFilter.type = 'lowpass';
    saltFilter.frequency.value = 560;
    saltFilter.Q.value = 0.85;
    saltFilter.connect(saltBus);

    const saltBody = ctx.createOscillator();
    saltBody.type = 'sine';
    saltBody.frequency.value = 174.61;
    const saltBodyGain = ctx.createGain();
    saltBodyGain.gain.value = 0.20;
    saltBody.connect(saltBodyGain).connect(saltFilter);
    saltBody.start();

    const saltMid = ctx.createOscillator();
    saltMid.type = 'sine';
    saltMid.frequency.value = 261.63;
    saltMid.detune.value = 4;
    const saltMidGain = ctx.createGain();
    saltMidGain.gain.value = 0.13;
    saltMid.connect(saltMidGain).connect(saltFilter);
    saltMid.start();

    const saltSub = ctx.createOscillator();
    saltSub.type = 'triangle';
    saltSub.frequency.value = 87.31;
    const saltSubGain = ctx.createGain();
    saltSubGain.gain.value = 0.12;
    saltSub.connect(saltSubGain).connect(saltFilter);
    saltSub.start();

    // Slow LFO on the filter so the pan breathes rather than holding a steady line.
    const saltLfo = ctx.createOscillator();
    saltLfo.type = 'sine';
    saltLfo.frequency.value = 0.065;
    const saltLfoGain = ctx.createGain();
    saltLfoGain.gain.value = 95;
    saltLfo.connect(saltLfoGain).connect(saltFilter.frequency);
    saltLfo.start();

    // --- Dunemere shimmer: a low, warm dry breath of the arid pan in the low
    // center sky — a root body with a soft fifth anchor and a triangle sub
    // through a slow breathing lowpass. Derived from the sun, like the Saltmere's
    // shimmer, but warmer and drier: a desert pan, not a salt pan. No panner —
    // a sky landmark, ahead of the frontier.
    const duneBus = ctx.createGain();
    duneBus.gain.value = 0;
    duneBus.connect(master);
    if (this._reverbSend) duneBus.connect(this._reverbSend);

    const duneFilter = ctx.createBiquadFilter();
    duneFilter.type = 'lowpass';
    duneFilter.frequency.value = 420;
    duneFilter.Q.value = 0.9;
    duneFilter.connect(duneBus);

    const duneBody = ctx.createOscillator();
    duneBody.type = 'sine';
    duneBody.frequency.value = 146.83;
    const duneBodyGain = ctx.createGain();
    duneBodyGain.gain.value = 0.20;
    duneBody.connect(duneBodyGain).connect(duneFilter);
    duneBody.start();

    const duneMid = ctx.createOscillator();
    duneMid.type = 'sine';
    duneMid.frequency.value = 220.0;
    duneMid.detune.value = 4;
    const duneMidGain = ctx.createGain();
    duneMidGain.gain.value = 0.12;
    duneMid.connect(duneMidGain).connect(duneFilter);
    duneMid.start();

    const duneSub = ctx.createOscillator();
    duneSub.type = 'triangle';
    duneSub.frequency.value = 73.41;
    const duneSubGain = ctx.createGain();
    duneSubGain.gain.value = 0.11;
    duneSub.connect(duneSubGain).connect(duneFilter);
    duneSub.start();

    // Slow LFO on the filter so the pan breathes rather than holding a steady line.
    const duneLfo = ctx.createOscillator();
    duneLfo.type = 'sine';
    duneLfo.frequency.value = 0.057;
    const duneLfoGain = ctx.createGain();
    duneLfoGain.gain.value = 78;
    duneLfo.connect(duneLfoGain).connect(duneFilter.frequency);
    duneLfo.start();

    // --- Riftmere shimmer: a slow, deep ember breath of the dark rift world in
    // the eastern low sky — a root body with a soft open fifth and a triangle
    // sub through a slow breathing lowpass, pulsing like a fissure breathing
    // through a husk. Derived from the sun, like the Dunemere's shimmer, but
    // deeper and slower: a hollow husk lit from within, not a desert pan. No
    // panner — a sky landmark, ahead of the frontier.
    const riftBus = ctx.createGain();
    riftBus.gain.value = 0;
    riftBus.connect(master);
    if (this._reverbSend) riftBus.connect(this._reverbSend);

    const riftFilter = ctx.createBiquadFilter();
    riftFilter.type = 'lowpass';
    riftFilter.frequency.value = 340;
    riftFilter.Q.value = 0.85;
    riftFilter.connect(riftBus);

    const riftBody = ctx.createOscillator();
    riftBody.type = 'sine';
    riftBody.frequency.value = 92.5;
    const riftBodyGain = ctx.createGain();
    riftBodyGain.gain.value = 0.22;
    riftBody.connect(riftBodyGain).connect(riftFilter);
    riftBody.start();

    const riftMid = ctx.createOscillator();
    riftMid.type = 'sine';
    riftMid.frequency.value = 138.6;
    riftMid.detune.value = 5;
    const riftMidGain = ctx.createGain();
    riftMidGain.gain.value = 0.13;
    riftMid.connect(riftMidGain).connect(riftFilter);
    riftMid.start();

    const riftSub = ctx.createOscillator();
    riftSub.type = 'triangle';
    riftSub.frequency.value = 46.25;
    const riftSubGain = ctx.createGain();
    riftSubGain.gain.value = 0.12;
    riftSub.connect(riftSubGain).connect(riftFilter);
    riftSub.start();

    // Slow LFO on the filter so the husk breathes rather than holds a steady line.
    const riftLfo = ctx.createOscillator();
    riftLfo.type = 'sine';
    riftLfo.frequency.value = 0.11;
    const riftLfoGain = ctx.createGain();
    riftLfoGain.gain.value = 110;
    riftLfo.connect(riftLfoGain).connect(riftFilter.frequency);
    riftLfo.start();

    // --- Tidemere shimmer: a slow lapping breath of the calm teal tide world in the
    // far eastern sky — a deep root body with a soft fifth anchor and a triangle
    // sub through a slow breathing lowpass. Derived from the sun, like the Riftmere's
    // shimmer, but a sea rather than a husk: a wide teal tide pan, not a dark rift.
    // No panner — a sky landmark, no distance, no proximity gate.
    const tideBus = ctx.createGain();
    tideBus.gain.value = 0;
    tideBus.connect(master);
    if (this._reverbSend) tideBus.connect(this._reverbSend);

    const tideFilter = ctx.createBiquadFilter();
    tideFilter.type = 'lowpass';
    tideFilter.frequency.value = 380;
    tideFilter.Q.value = 0.85;
    tideFilter.connect(tideBus);

    const tideBody = ctx.createOscillator();
    tideBody.type = 'sine';
    tideBody.frequency.value = 65.41;
    const tideBodyGain = ctx.createGain();
    tideBodyGain.gain.value = 0.22;
    tideBody.connect(tideBodyGain).connect(tideFilter);
    tideBody.start();

    const tideMid = ctx.createOscillator();
    tideMid.type = 'sine';
    tideMid.frequency.value = 98.0;
    tideMid.detune.value = 5;
    const tideMidGain = ctx.createGain();
    tideMidGain.gain.value = 0.13;
    tideMid.connect(tideMidGain).connect(tideFilter);
    tideMid.start();

    const tideSub = ctx.createOscillator();
    tideSub.type = 'triangle';
    tideSub.frequency.value = 32.7;
    const tideSubGain = ctx.createGain();
    tideSubGain.gain.value = 0.12;
    tideSub.connect(tideSubGain).connect(tideFilter);
    tideSub.start();

    // Slow LFO on the filter so the tide breathes rather than holds a steady line.
    const tideLfo = ctx.createOscillator();
    tideLfo.type = 'sine';
    tideLfo.frequency.value = 0.07;
    const tideLfoGain = ctx.createGain();
    tideLfoGain.gain.value = 95;
    tideLfo.connect(tideLfoGain).connect(tideFilter.frequency);
    tideLfo.start();

    // --- Shardmere shimmer: a thin, cool glass breath of the faceted crystal world
    // in the northwestern sky — a bright body with a soft high anchor through a slow
    // breathing lowpass, derived from the sun like the Riftmere's, but a glass
    // rather than a husk: crisper, higher, a little more alive. No panner — a sky
    // landmark, no distance, no proximity gate.
    const shardBus = ctx.createGain();
    shardBus.gain.value = 0;
    shardBus.connect(master);
    if (this._reverbSend) shardBus.connect(this._reverbSend);

    const shardFilter = ctx.createBiquadFilter();
    shardFilter.type = 'lowpass';
    shardFilter.frequency.value = 960;
    shardFilter.Q.value = 0.85;
    shardFilter.connect(shardBus);

    const shardBody = ctx.createOscillator();
    shardBody.type = 'sine';
    shardBody.frequency.value = 392.0;
    const shardBodyGain = ctx.createGain();
    shardBodyGain.gain.value = 0.20;
    shardBody.connect(shardBodyGain).connect(shardFilter);
    shardBody.start();

    const shardMid = ctx.createOscillator();
    shardMid.type = 'triangle';
    shardMid.frequency.value = 587.33;
    shardMid.detune.value = 5;
    const shardMidGain = ctx.createGain();
    shardMidGain.gain.value = 0.11;
    shardMid.connect(shardMidGain).connect(shardFilter);
    shardMid.start();

    const shardSub = ctx.createOscillator();
    shardSub.type = 'sine';
    shardSub.frequency.value = 196.0;
    const shardSubGain = ctx.createGain();
    shardSubGain.gain.value = 0.09;
    shardSub.connect(shardSubGain).connect(shardFilter);
    shardSub.start();

    // Slow LFO on the filter so the glass breathes rather than holds a line.
    const shardLfo = ctx.createOscillator();
    shardLfo.type = 'sine';
    shardLfo.frequency.value = 0.11;
    const shardLfoGain = ctx.createGain();
    shardLfoGain.gain.value = 80;
    shardLfo.connect(shardLfoGain).connect(shardFilter.frequency);
    shardLfo.start();

    // --- Umbral Moon shimmer: a thin, warm-lit rim glow of the dark moonlet
    // orbiting the Indigo Giant — a low root body with a soft fifth anchor and
    // a triangle sub through a slow breathing lowpass, derived from the sun,
    // like the Tidemere's shimmer, but a silhouette rather than a pan: quiet,
    // thin and close to the ground. No panner — a sky landmark, no distance,
    // no proximity gate.
    const umbralBus = ctx.createGain();
    umbralBus.gain.value = 0;
    umbralBus.connect(master);
    if (this._reverbSend) umbralBus.connect(this._reverbSend);

    const umbralFilter = ctx.createBiquadFilter();
    umbralFilter.type = 'lowpass';
    umbralFilter.frequency.value = 300;
    umbralFilter.Q.value = 0.9;
    umbralFilter.connect(umbralBus);

    const umbralBody = ctx.createOscillator();
    umbralBody.type = 'sine';
    umbralBody.frequency.value = 110.0;
    const umbralBodyGain = ctx.createGain();
    umbralBodyGain.gain.value = 0.20;
    umbralBody.connect(umbralBodyGain).connect(umbralFilter);
    umbralBody.start();

    const umbralMid = ctx.createOscillator();
    umbralMid.type = 'sine';
    umbralMid.frequency.value = 164.81;
    umbralMid.detune.value = 6;
    const umbralMidGain = ctx.createGain();
    umbralMidGain.gain.value = 0.12;
    umbralMid.connect(umbralMidGain).connect(umbralFilter);
    umbralMid.start();

    const umbralSub = ctx.createOscillator();
    umbralSub.type = 'triangle';
    umbralSub.frequency.value = 55.0;
    const umbralSubGain = ctx.createGain();
    umbralSubGain.gain.value = 0.11;
    umbralSub.connect(umbralSubGain).connect(umbralFilter);
    umbralSub.start();

    // Slow LFO on the filter so the rim glow breathes rather than holds a steady line.
    const umbralLfo = ctx.createOscillator();
    umbralLfo.type = 'sine';
    umbralLfo.frequency.value = 0.075;
    const umbralLfoGain = ctx.createGain();
    umbralLfoGain.gain.value = 85;
    umbralLfo.connect(umbralLfoGain).connect(umbralFilter.frequency);
    umbralLfo.start();

    // --- Ringmere bell shimmer: a high, bright bell of the ringed pearl world
    // in the far western sky — a brisk body with a soft high anchor through a
    // tight breathing lowpass, derived from the sun, like the Shardmere's
    // glass, but a bell rather than a pan: brighter, brighter-rimmed and a
    // little rounder, the ring catching the light. No panner — a sky
    // landmark, no distance, no proximity gate.
    const ringmereBus = ctx.createGain();
    ringmereBus.gain.value = 0;
    ringmereBus.connect(master);
    if (this._reverbSend) ringmereBus.connect(this._reverbSend);

    const ringmereFilter = ctx.createBiquadFilter();
    ringmereFilter.type = 'lowpass';
    ringmereFilter.frequency.value = 1400;
    ringmereFilter.Q.value = 0.95;
    ringmereFilter.connect(ringmereBus);

    const ringmereBody = ctx.createOscillator();
    ringmereBody.type = 'sine';
    ringmereBody.frequency.value = 493.88;
    const ringmereBodyGain = ctx.createGain();
    ringmereBodyGain.gain.value = 0.19;
    ringmereBody.connect(ringmereBodyGain).connect(ringmereFilter);
    ringmereBody.start();

    const ringmereMid = ctx.createOscillator();
    ringmereMid.type = 'sine';
    ringmereMid.frequency.value = 739.99;
    ringmereMid.detune.value = 4;
    const ringmereMidGain = ctx.createGain();
    ringmereMidGain.gain.value = 0.12;
    ringmereMid.connect(ringmereMidGain).connect(ringmereFilter);
    ringmereMid.start();

    const ringmereSub = ctx.createOscillator();
    ringmereSub.type = 'triangle';
    ringmereSub.frequency.value = 246.94;
    const ringmereSubGain = ctx.createGain();
    ringmereSubGain.gain.value = 0.10;
    ringmereSub.connect(ringmereSubGain).connect(ringmereFilter);
    ringmereSub.start();

    // Slow LFO on the filter so the bell breathes rather than holds a steady line.
    const ringmereLfo = ctx.createOscillator();
    ringmereLfo.type = 'sine';
    ringmereLfo.frequency.value = 0.09;
    const ringmereLfoGain = ctx.createGain();
    ringmereLfoGain.gain.value = 120;
    ringmereLfo.connect(ringmereLfoGain).connect(ringmereFilter.frequency);
    ringmereLfo.start();

    // --- Vigil beacon pulse: a slow, steady heartbeat of the dark beacon
    // world in the high eastern sky — a low root body with a soft fifth anchor
    // and a triangle sub through a slow breathing lowpass, derived from the
    // sun, like the Umbral Moon's glimmer, but a pulse rather than a shimmer:
    // the beacon breathes on its own slow rhythm, not just the filter. No
    // panner — a sky landmark, no distance, no proximity gate.
    const vigilBus = ctx.createGain();
    vigilBus.gain.value = 0;
    vigilBus.connect(master);
    if (this._reverbSend) vigilBus.connect(this._reverbSend);

    const vigilFilter = ctx.createBiquadFilter();
    vigilFilter.type = 'lowpass';
    vigilFilter.frequency.value = 320;
    vigilFilter.Q.value = 0.85;
    vigilFilter.connect(vigilBus);

    const vigilBody = ctx.createOscillator();
    vigilBody.type = 'sine';
    vigilBody.frequency.value = 98.0;
    const vigilBodyGain = ctx.createGain();
    vigilBodyGain.gain.value = 0.20;
    vigilBody.connect(vigilBodyGain).connect(vigilFilter);
    vigilBody.start();

    const vigilMid = ctx.createOscillator();
    vigilMid.type = 'sine';
    vigilMid.frequency.value = 146.83;
    vigilMid.detune.value = 6;
    const vigilMidGain = ctx.createGain();
    vigilMidGain.gain.value = 0.11;
    vigilMid.connect(vigilMidGain).connect(vigilFilter);
    vigilMid.start();

    const vigilSub = ctx.createOscillator();
    vigilSub.type = 'triangle';
    vigilSub.frequency.value = 49.0;
    const vigilSubGain = ctx.createGain();
    vigilSubGain.gain.value = 0.10;
    vigilSub.connect(vigilSubGain).connect(vigilFilter);
    vigilSub.start();

    // Slow LFO on the filter so the pulse breathes rather than holds a steady line.
    const vigilLfo = ctx.createOscillator();
    vigilLfo.type = 'sine';
    vigilLfo.frequency.value = 0.06;
    const vigilLfoGain = ctx.createGain();
    vigilLfoGain.gain.value = 85;
    vigilLfo.connect(vigilLfoGain).connect(vigilFilter.frequency);
    vigilLfo.start();

    // --- Aurora veil shimmer: a high, airy wash of teal light breathing across
    // the high sky — a brisk body with a soft high anchor and a triangle sub
    // through a slow breathing lowpass, derived from the sun, like the
    // Shardmere's glass but wide and soft: the whole high sky reads the
    // curtain, not just one horizon. No panner — a sky landmark, no distance,
    // no proximity gate.
    const auroraBus = ctx.createGain();
    auroraBus.gain.value = 0;
    auroraBus.connect(master);
    if (this._reverbSend) auroraBus.connect(this._reverbSend);

    const auroraFilter = ctx.createBiquadFilter();
    auroraFilter.type = 'lowpass';
    auroraFilter.frequency.value = 1750;
    auroraFilter.Q.value = 0.88;
    auroraFilter.connect(auroraBus);

    const auroraBody = ctx.createOscillator();
    auroraBody.type = 'sine';
    auroraBody.frequency.value = 466.16;
    const auroraBodyGain = ctx.createGain();
    auroraBodyGain.gain.value = 0.16;
    auroraBody.connect(auroraBodyGain).connect(auroraFilter);
    auroraBody.start();

    const auroraMid = ctx.createOscillator();
    auroraMid.type = 'sine';
    auroraMid.frequency.value = 698.46;
    auroraMid.detune.value = 4;
    const auroraMidGain = ctx.createGain();
    auroraMidGain.gain.value = 0.10;
    auroraMid.connect(auroraMidGain).connect(auroraFilter);
    auroraMid.start();

    const auroraSub = ctx.createOscillator();
    auroraSub.type = 'triangle';
    auroraSub.frequency.value = 233.08;
    const auroraSubGain = ctx.createGain();
    auroraSubGain.gain.value = 0.09;
    auroraSub.connect(auroraSubGain).connect(auroraFilter);
    auroraSub.start();

    // Slow LFO on the filter so the veil breathes rather than holds a steady line.
    const auroraLfo = ctx.createOscillator();
    auroraLfo.type = 'sine';
    auroraLfo.frequency.value = 0.085;
    const auroraLfoGain = ctx.createGain();
    auroraLfoGain.gain.value = 130;
    auroraLfo.connect(auroraLfoGain).connect(auroraFilter.frequency);
    auroraLfo.start();

    // --- Stormmere gust: a low, rough wind drone of the storm world hanging
    // high in the western sky — a low root body with a sad fifth anchor and a
    // triangle sub through a slow breathing lowpass, the line gusting rather
    // than holding a steady beat, like the Vigil's pulse but rougher and
    // lower. Derived from the sun, like every other sky landmark. No panner —
    // a sky landmark, no distance, no proximity gate.
    const stormmereBus = ctx.createGain();
    stormmereBus.gain.value = 0;
    stormmereBus.connect(master);
    if (this._reverbSend) stormmereBus.connect(this._reverbSend);

    const stormFilter = ctx.createBiquadFilter();
    stormFilter.type = 'lowpass';
    stormFilter.frequency.value = 170;
    stormFilter.Q.value = 1.05;
    stormFilter.connect(stormmereBus);

    const stormBody = ctx.createOscillator();
    stormBody.type = 'sine';
    stormBody.frequency.value = 55.0;
    const stormBodyGain = ctx.createGain();
    stormBodyGain.gain.value = 0.22;
    stormBody.connect(stormBodyGain).connect(stormFilter);
    stormBody.start();

    const stormMid = ctx.createOscillator();
    stormMid.type = 'sine';
    stormMid.frequency.value = 82.41;
    stormMid.detune.value = 6;
    const stormMidGain = ctx.createGain();
    stormMidGain.gain.value = 0.12;
    stormMid.connect(stormMidGain).connect(stormFilter);
    stormMid.start();

    const stormSub = ctx.createOscillator();
    stormSub.type = 'triangle';
    stormSub.frequency.value = 27.5;
    const stormSubGain = ctx.createGain();
    stormSubGain.gain.value = 0.10;
    stormSub.connect(stormSubGain).connect(stormFilter);
    stormSub.start();

    // Slow LFO on the filter so the gust breathes rather than holds a steady line.
    const stormLfo = ctx.createOscillator();
    stormLfo.type = 'sine';
    stormLfo.frequency.value = 0.055;
    const stormLfoGain = ctx.createGain();
    stormLfoGain.gain.value = 65;
    stormLfo.connect(stormLfoGain).connect(stormFilter.frequency);
    stormLfo.start();

    // --- Windvane hum: a thin, high whistle — the vane reading the wind that
    // carries the dust across the plains. Two voices (a bright body and a
    // soft octave anchor) through a slow breathing filter, distance-attenuated
    // like the lens's held lantern — but always on: the vane is instrumented,
    // not armed, so the whole ridge reads the air while you are near it.
    const vanePanner = ctx.createPanner();
    vanePanner.panningModel = 'HRTF';
    vanePanner.distanceModel = 'inverse';
    vanePanner.refDistance = 2.6;
    vanePanner.maxDistance = 72;
    vanePanner.rolloffFactor = 1.1;
    const vaneBus = ctx.createGain();
    vaneBus.gain.value = 0;
    vaneBus.connect(vanePanner);
    vanePanner.connect(master);
    if (this._reverbSend) vaneBus.connect(this._reverbSend);

    const vaneFilter = ctx.createBiquadFilter();
    vaneFilter.type = 'lowpass';
    vaneFilter.frequency.value = 1750;
    vaneFilter.Q.value = 1.05;
    vaneFilter.connect(vaneBus);

    const vaneBody = ctx.createOscillator();
    vaneBody.type = 'sine';
    vaneBody.frequency.value = 1180;
    const vaneBodyGain = ctx.createGain();
    vaneBodyGain.gain.value = 0.34;
    vaneBody.connect(vaneBodyGain).connect(vaneFilter);
    vaneBody.start();

    const vaneMid = ctx.createOscillator();
    vaneMid.type = 'sine';
    vaneMid.frequency.value = 1770;
    vaneMid.detune.value = 7;
    const vaneMidGain = ctx.createGain();
    vaneMidGain.gain.value = 0.15;
    vaneMid.connect(vaneMidGain).connect(vaneFilter);
    vaneMid.start();

    // Slow LFO on the filter so the whistle breathes rather than holds a steady line.
    const vaneLfo = ctx.createOscillator();
    vaneLfo.type = 'sine';
    vaneLfo.frequency.value = 0.16;
    const vaneLfoGain = ctx.createGain();
    vaneLfoGain.gain.value = 260;
    vaneLfo.connect(vaneLfoGain).connect(vaneFilter.frequency);
    vaneLfo.start();

    // --- Stillwater Lagoon hum: a faint lapping shimmer over the still water —
    // a quiet low body, a soft fifth anchor and a high lap shimmer through a
    // slow breathing filter, distance-attenuated like the vane and the cavity.
    // Always on while the player is near the pool (derived, never a hold), so
    // the western plains read as a live wetland from the road.
    const lagoonPanner = ctx.createPanner();
    lagoonPanner.panningModel = 'HRTF';
    lagoonPanner.distanceModel = 'inverse';
    lagoonPanner.refDistance = 2.6;
    lagoonPanner.maxDistance = 72;
    lagoonPanner.rolloffFactor = 1.1;
    const lagoonBus = ctx.createGain();
    lagoonBus.gain.value = 0;
    lagoonBus.connect(lagoonPanner);
    lagoonPanner.connect(master);
    if (this._reverbSend) lagoonBus.connect(this._reverbSend);

    const lagoonFilter = ctx.createBiquadFilter();
    lagoonFilter.type = 'lowpass';
    lagoonFilter.frequency.value = 520;
    lagoonFilter.Q.value = 1.0;
    lagoonFilter.connect(lagoonBus);

    const lagoonBody = ctx.createOscillator();
    lagoonBody.type = 'sine';
    lagoonBody.frequency.value = 98;
    const lagoonBodyGain = ctx.createGain();
    lagoonBodyGain.gain.value = 0.36;
    lagoonBody.connect(lagoonBodyGain).connect(lagoonFilter);
    lagoonBody.start();

    const lagoonMid = ctx.createOscillator();
    lagoonMid.type = 'sine';
    lagoonMid.frequency.value = 196;
    lagoonMid.detune.value = 5;
    const lagoonMidGain = ctx.createGain();
    lagoonMidGain.gain.value = 0.17;
    lagoonMid.connect(lagoonMidGain).connect(lagoonFilter);
    lagoonMid.start();

    // The "lap": a soft high shimmer that rises and falls on a slow beat — the
    // sound of water moving rather than a still tone.
    const lagoonLap = ctx.createOscillator();
    lagoonLap.type = 'sine';
    lagoonLap.frequency.value = 660;
    const lagoonLapGain = ctx.createGain();
    lagoonLapGain.gain.value = 0.09;
    lagoonLap.connect(lagoonLapGain).connect(lagoonFilter);
    lagoonLap.start();

    // Slow LFO on the filter so the ripple breathes rather than holds a tone.
    const lagoonLfo = ctx.createOscillator();
    lagoonLfo.type = 'sine';
    lagoonLfo.frequency.value = 0.13;
    const lagoonLfoGain = ctx.createGain();
    lagoonLfoGain.gain.value = 130;
    lagoonLfo.connect(lagoonLfoGain).connect(lagoonFilter.frequency);
    lagoonLfo.start();

    // --- Driftstones hum: a soft chime shimmer from the nine standing stones —
    // a gentle low body, a mid anchor and a high bright edge through a slow
    // breathing filter, distance-attenuated like the vane and the lagoon — but
    // chord-ish rather than a single thin whistle: the stones read the drift
    // together. Always on while the player is near the circle (derived, never
    // a stored hold), so the western plains read as an instrument of air.
    const driftPanner = ctx.createPanner();
    driftPanner.panningModel = 'HRTF';
    driftPanner.distanceModel = 'inverse';
    driftPanner.refDistance = 2.8;
    driftPanner.maxDistance = 70;
    driftPanner.rolloffFactor = 1.1;
    const driftBus = ctx.createGain();
    driftBus.gain.value = 0;
    driftBus.connect(driftPanner);
    driftPanner.connect(master);
    if (this._reverbSend) driftBus.connect(this._reverbSend);

    const driftFilter = ctx.createBiquadFilter();
    driftFilter.type = 'lowpass';
    driftFilter.frequency.value = 1250;
    driftFilter.Q.value = 1.0;
    driftFilter.connect(driftBus);

    const driftBody = ctx.createOscillator();
    driftBody.type = 'sine';
    driftBody.frequency.value = 523.25;
    const driftBodyGain = ctx.createGain();
    driftBodyGain.gain.value = 0.30;
    driftBody.connect(driftBodyGain).connect(driftFilter);
    driftBody.start();

    const driftMid = ctx.createOscillator();
    driftMid.type = 'sine';
    driftMid.frequency.value = 784.0;
    driftMid.detune.value = 6;
    const driftMidGain = ctx.createGain();
    driftMidGain.gain.value = 0.17;
    driftMid.connect(driftMidGain).connect(driftFilter);
    driftMid.start();

    const driftTop = ctx.createOscillator();
    driftTop.type = 'triangle';
    driftTop.frequency.value = 1174.66;
    driftTop.detune.value = -8;
    const driftTopGain = ctx.createGain();
    driftTopGain.gain.value = 0.10;
    driftTop.connect(driftTopGain).connect(driftFilter);
    driftTop.start();

    // Slow LFO on the filter so the chime shimmer breathes rather than holds a tone.
    const driftLfo = ctx.createOscillator();
    driftLfo.type = 'sine';
    driftLfo.frequency.value = 0.17;
    const driftLfoGain = ctx.createGain();
    driftLfoGain.gain.value = 210;
    driftLfo.connect(driftLfoGain).connect(driftFilter.frequency);
    driftLfo.start();

    // --- Dusk Gate hum: a low, warm triad from the standing stones — a warm
    // low body, a mid anchor and a triangle edge through a slow breathing
    // lowpass, distance-attenuated like the driftstones and the lagoon, but
    // warmer and lower: the gate reads the dusk, not the wind. Always on while
    // the player is near (derived, never a stored hold).
    const gatePanner = ctx.createPanner();
    gatePanner.panningModel = 'HRTF';
    gatePanner.distanceModel = 'inverse';
    gatePanner.refDistance = 2.8;
    gatePanner.maxDistance = 64;
    gatePanner.rolloffFactor = 1.1;
    const gateBus = ctx.createGain();
    gateBus.gain.value = 0;
    gateBus.connect(gatePanner);
    gatePanner.connect(master);
    if (this._reverbSend) gateBus.connect(this._reverbSend);

    const gateFilter = ctx.createBiquadFilter();
    gateFilter.type = 'lowpass';
    gateFilter.frequency.value = 520;
    gateFilter.Q.value = 1.1;
    gateFilter.connect(gateBus);

    const gateBody = ctx.createOscillator();
    gateBody.type = 'sine';
    gateBody.frequency.value = 130.81; // C3
    const gateBodyGain = ctx.createGain();
    gateBodyGain.gain.value = 0.28;
    gateBody.connect(gateBodyGain).connect(gateFilter);
    gateBody.start();

    const gateMid = ctx.createOscillator();
    gateMid.type = 'sine';
    gateMid.frequency.value = 196.0; // G3
    gateMid.detune.value = 5;
    const gateMidGain = ctx.createGain();
    gateMidGain.gain.value = 0.17;
    gateMid.connect(gateMidGain).connect(gateFilter);
    gateMid.start();

    const gateTop = ctx.createOscillator();
    gateTop.type = 'triangle';
    gateTop.frequency.value = 261.63; // C4
    gateTop.detune.value = -7;
    const gateTopGain = ctx.createGain();
    gateTopGain.gain.value = 0.09;
    gateTop.connect(gateTopGain).connect(gateFilter);
    gateTop.start();

    // Slow LFO on the filter so the shimmer breathes rather than holds a tone.
    const gateLfo = ctx.createOscillator();
    gateLfo.type = 'sine';
    gateLfo.frequency.value = 0.11;
    const gateLfoGain = ctx.createGain();
    gateLfoGain.gain.value = 90;
    gateLfo.connect(gateLfoGain).connect(gateFilter.frequency);
    gateLfo.start();

    // --- Wayside Shelter hum: a small warm lamp glow from the lantern on the
    // roadside rest — a low warm body, a mid anchor and a tight breathing
    // lowpass, distance-attenuated like the gate and the driftstones, but
    // smaller and warmer: the rest reads the road, not the dusk. Always on
    // while the player is near (derived, never a stored hold).
    const shelterPanner = ctx.createPanner();
    shelterPanner.panningModel = 'HRTF';
    shelterPanner.distanceModel = 'inverse';
    shelterPanner.refDistance = 2.2;
    shelterPanner.maxDistance = 52;
    shelterPanner.rolloffFactor = 1.2;
    const shelterBus = ctx.createGain();
    shelterBus.gain.value = 0;
    shelterBus.connect(shelterPanner);
    shelterPanner.connect(master);
    if (this._reverbSend) shelterBus.connect(this._reverbSend);

    const shelterFilter = ctx.createBiquadFilter();
    shelterFilter.type = 'lowpass';
    shelterFilter.frequency.value = 340;
    shelterFilter.Q.value = 1.2;
    shelterFilter.connect(shelterBus);

    const shelterBody = ctx.createOscillator();
    shelterBody.type = 'sine';
    shelterBody.frequency.value = 110.0; // A2
    const shelterBodyGain = ctx.createGain();
    shelterBodyGain.gain.value = 0.30;
    shelterBody.connect(shelterBodyGain).connect(shelterFilter);
    shelterBody.start();

    const shelterMid = ctx.createOscillator();
    shelterMid.type = 'triangle';
    shelterMid.frequency.value = 220.0; // A3
    shelterMid.detune.value = 6;
    const shelterMidGain = ctx.createGain();
    shelterMidGain.gain.value = 0.11;
    shelterMid.connect(shelterMidGain).connect(shelterFilter);
    shelterMid.start();

    // Slow LFO on the filter so the lamp breathes rather than holds a tone.
    const shelterLfo = ctx.createOscillator();
    shelterLfo.type = 'sine';
    shelterLfo.frequency.value = 0.13;
    const shelterLfoGain = ctx.createGain();
    shelterLfoGain.gain.value = 70;
    shelterLfo.connect(shelterLfoGain).connect(shelterFilter.frequency);
    shelterLfo.start();

    // --- Dry Well hum: a cold hollow drone for the forgotten well at the camp —
    // a low body and a soft fifth-ish mid through a slow breathing lowpass,
    // distance-attenuated like the shelter lamp and the gate triad, but colder
    // and hollower: a water source that has gone dry, not a lit waymark. Always
    // on while the player is near (derived, never a stored hold).
    const wellPanner = ctx.createPanner();
    wellPanner.panningModel = 'HRTF';
    wellPanner.distanceModel = 'inverse';
    wellPanner.refDistance = 2.6;
    wellPanner.maxDistance = 48;
    wellPanner.rolloffFactor = 1.15;
    const wellBus = ctx.createGain();
    wellBus.gain.value = 0;
    wellBus.connect(wellPanner);
    wellPanner.connect(master);
    if (this._reverbSend) wellBus.connect(this._reverbSend);

    const wellFilter = ctx.createBiquadFilter();
    wellFilter.type = 'lowpass';
    wellFilter.frequency.value = 260;
    wellFilter.Q.value = 1.3;
    wellFilter.connect(wellBus);

    const wellBody = ctx.createOscillator();
    wellBody.type = 'sine';
    wellBody.frequency.value = 65.41; // C2
    const wellBodyGain = ctx.createGain();
    wellBodyGain.gain.value = 0.42;
    wellBody.connect(wellBodyGain).connect(wellFilter);
    wellBody.start();

    const wellMid = ctx.createOscillator();
    wellMid.type = 'triangle';
    wellMid.frequency.value = 98.0; // G2
    wellMid.detune.value = -6;
    const wellMidGain = ctx.createGain();
    wellMidGain.gain.value = 0.14;
    wellMid.connect(wellMidGain).connect(wellFilter);
    wellMid.start();

    // Slow LFO on the filter so the well breathes rather than holds a tone.
    const wellLfo = ctx.createOscillator();
    wellLfo.type = 'sine';
    wellLfo.frequency.value = 0.09;
    const wellLfoGain = ctx.createGain();
    wellLfoGain.gain.value = 55;
    wellLfo.connect(wellLfoGain).connect(wellFilter.frequency);
    wellLfo.start();

    // --- Gale Horn hum: a wide airy swell for the standing horn on the
    // western rim — a low warm body, a soft wide mid and a slow breathing
    // lowpass, distance-attenuated like the vane but rounder and dustier, the
    // same rule the shelter lamp follows. Always on while the player is near —
    // derived, never a stored hold.
    const hornPanner = ctx.createPanner();
    hornPanner.panningModel = 'HRTF';
    hornPanner.distanceModel = 'inverse';
    hornPanner.refDistance = 2.6;
    hornPanner.maxDistance = 52;
    hornPanner.rolloffFactor = 1.1;
    const hornBus = ctx.createGain();
    hornBus.gain.value = 0;
    hornBus.connect(hornPanner);
    hornPanner.connect(master);
    if (this._reverbSend) hornBus.connect(this._reverbSend);

    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 520;
    hornFilter.Q.value = 1.05;
    hornFilter.connect(hornBus);

    const hornBody = ctx.createOscillator();
    hornBody.type = 'sine';
    hornBody.frequency.value = 131.0; // C3
    const hornBodyGain = ctx.createGain();
    hornBodyGain.gain.value = 0.30;
    hornBody.connect(hornBodyGain).connect(hornFilter);
    hornBody.start();

    const hornMid = ctx.createOscillator();
    hornMid.type = 'sine';
    hornMid.frequency.value = 196.0; // G3
    hornMid.detune.value = 5;
    const hornMidGain = ctx.createGain();
    hornMidGain.gain.value = 0.13;
    hornMid.connect(hornMidGain).connect(hornFilter);
    hornMid.start();

    // Slow LFO on the filter so the horn breathes rather than holds a tone.
    const hornLfo = ctx.createOscillator();
    hornLfo.type = 'sine';
    hornLfo.frequency.value = 0.11;
    const hornLfoGain = ctx.createGain();
    hornLfoGain.gain.value = 60;
    hornLfo.connect(hornLfoGain).connect(hornFilter.frequency);
    hornLfo.start();

    // --- Windharp hum: a soft stacked-reed drone for the lyre on the far
    // northwest rim — a triangular body and a sine mid through a slow
    // breathing bandpass, distance-attenuated like the horn but cooler and
    // less dusty. The reeds bow and hum louder as the gale sweeps the rim, so
    // the hum swells with the wind itself — the one landmark that is played
    // by the gale, not just by the player. Always on while the player is near
    // — derived, never a stored hold.
    const harpPanner = ctx.createPanner();
    harpPanner.panningModel = 'HRTF';
    harpPanner.distanceModel = 'inverse';
    harpPanner.refDistance = 2.6;
    harpPanner.maxDistance = 52;
    harpPanner.rolloffFactor = 1.1;
    const harpBus = ctx.createGain();
    harpBus.gain.value = 0;
    harpBus.connect(harpPanner);
    harpPanner.connect(master);
    if (this._reverbSend) harpBus.connect(this._reverbSend);

    const harpFilter = ctx.createBiquadFilter();
    harpFilter.type = 'bandpass';
    harpFilter.frequency.value = 1180;
    harpFilter.Q.value = 1.15;
    harpFilter.connect(harpBus);

    const harpBody = ctx.createOscillator();
    harpBody.type = 'triangle';
    harpBody.frequency.value = 261.63; // C4
    const harpBodyGain = ctx.createGain();
    harpBodyGain.gain.value = 0.28;
    harpBody.connect(harpBodyGain).connect(harpFilter);
    harpBody.start();

    const harpMid = ctx.createOscillator();
    harpMid.type = 'sine';
    harpMid.frequency.value = 329.63; // E4
    harpMid.detune.value = 5;
    const harpMidGain = ctx.createGain();
    harpMidGain.gain.value = 0.13;
    harpMid.connect(harpMidGain).connect(harpFilter);
    harpMid.start();

    // Slow LFO on the filter so the reeds breathe rather than hold a tone.
    const harpLfo = ctx.createOscillator();
    harpLfo.type = 'sine';
    harpLfo.frequency.value = 0.09;
    const harpLfoGain = ctx.createGain();
    harpLfoGain.gain.value = 140;
    harpLfo.connect(harpLfoGain).connect(harpFilter.frequency);
    harpLfo.start();

    // --- Dust Bell hum: a low dusty drone for the basin on the open western
    // plains — a low body and a soft triangle anchor through a slow breathing
    // lowpass, distance-attenuated like the well but warmer and dustier: a
    // breath held in the air rather than a cold shaft. Always on while the
    // player is near — derived, never a stored hold.
    const bellPanner = ctx.createPanner();
    bellPanner.panningModel = 'HRTF';
    bellPanner.distanceModel = 'inverse';
    bellPanner.refDistance = 2.8;
    bellPanner.maxDistance = 52;
    bellPanner.rolloffFactor = 1.12;
    const bellBus = ctx.createGain();
    bellBus.gain.value = 0;
    bellBus.connect(bellPanner);
    bellPanner.connect(master);
    if (this._reverbSend) bellBus.connect(this._reverbSend);

    const bellFilter = ctx.createBiquadFilter();
    bellFilter.type = 'lowpass';
    bellFilter.frequency.value = 420;
    bellFilter.Q.value = 0.95;
    bellFilter.connect(bellBus);

    const bellBody = ctx.createOscillator();
    bellBody.type = 'sine';
    bellBody.frequency.value = 98.0; // G2
    const bellBodyGain = ctx.createGain();
    bellBodyGain.gain.value = 0.30;
    bellBody.connect(bellBodyGain).connect(bellFilter);
    bellBody.start();

    const bellMid = ctx.createOscillator();
    bellMid.type = 'triangle';
    bellMid.frequency.value = 164.81; // E3
    bellMid.detune.value = 4;
    const bellMidGain = ctx.createGain();
    bellMidGain.gain.value = 0.12;
    bellMid.connect(bellMidGain).connect(bellFilter);
    bellMid.start();

    // Slow LFO on the filter so the basin breathes rather than holds a tone.
    const bellLfo = ctx.createOscillator();
    bellLfo.type = 'sine';
    bellLfo.frequency.value = 0.07;
    const bellLfoGain = ctx.createGain();
    bellLfoGain.gain.value = 70;
    bellLfo.connect(bellLfoGain).connect(bellFilter.frequency);
    bellLfo.start();

    // --- Hearth hum: a low warm drone for the fire ring on the open western
    // plains — a warm body and a soft fifth-ish mid through a slow breathing
    // lowpass, distance-attenuated like the bell and the well but warmer: a
    // campfire held in the air, not a held signal. Always on while the player
    // is near — derived, never stored.
    const hearthPanner = ctx.createPanner();
    hearthPanner.panningModel = 'HRTF';
    hearthPanner.distanceModel = 'inverse';
    hearthPanner.refDistance = 2.7;
    hearthPanner.maxDistance = 52;
    hearthPanner.rolloffFactor = 1.12;
    const hearthBus = ctx.createGain();
    hearthBus.gain.value = 0;
    hearthBus.connect(hearthPanner);
    hearthPanner.connect(master);
    if (this._reverbSend) hearthBus.connect(this._reverbSend);

    const hearthFilter = ctx.createBiquadFilter();
    hearthFilter.type = 'lowpass';
    hearthFilter.frequency.value = 460;
    hearthFilter.Q.value = 1.05;
    hearthFilter.connect(hearthBus);

    const hearthBody = ctx.createOscillator();
    hearthBody.type = 'sine';
    hearthBody.frequency.value = 87.31; // F2
    const hearthBodyGain = ctx.createGain();
    hearthBodyGain.gain.value = 0.34;
    hearthBody.connect(hearthBodyGain).connect(hearthFilter);
    hearthBody.start();

    const hearthMid = ctx.createOscillator();
    hearthMid.type = 'triangle';
    hearthMid.frequency.value = 130.81; // C3
    hearthMid.detune.value = 4;
    const hearthMidGain = ctx.createGain();
    hearthMidGain.gain.value = 0.14;
    hearthMid.connect(hearthMidGain).connect(hearthFilter);
    hearthMid.start();

    // Slow LFO on the filter so the fire breathes rather than holds a tone.
    const hearthLfo = ctx.createOscillator();
    hearthLfo.type = 'sine';
    hearthLfo.frequency.value = 0.21;
    const hearthLfoGain = ctx.createGain();
    hearthLfoGain.gain.value = 62;
    hearthLfo.connect(hearthLfoGain).connect(hearthFilter.frequency);
    hearthLfo.start();

    // --- Sunstalk hum: a soft high shimmer for the bloom on the open western
    // plains — a light body and a high anchor through a slow breathing
    // lowpass, distance-attenuated like the bell and the hearth but lighter:
    // a living warmth held in the air, never a held signal. Always on while
    // the player is near — derived, never stored.
    const sunstalkPanner = ctx.createPanner();
    sunstalkPanner.panningModel = 'HRTF';
    sunstalkPanner.distanceModel = 'inverse';
    sunstalkPanner.refDistance = 2.6;
    sunstalkPanner.maxDistance = 52;
    sunstalkPanner.rolloffFactor = 1.08;
    const sunstalkBus = ctx.createGain();
    sunstalkBus.gain.value = 0;
    sunstalkBus.connect(sunstalkPanner);
    sunstalkPanner.connect(master);
    if (this._reverbSend) sunstalkBus.connect(this._reverbSend);

    const sunstalkFilter = ctx.createBiquadFilter();
    sunstalkFilter.type = 'lowpass';
    sunstalkFilter.frequency.value = 780;
    sunstalkFilter.Q.value = 0.95;
    sunstalkFilter.connect(sunstalkBus);

    const sunstalkBody = ctx.createOscillator();
    sunstalkBody.type = 'sine';
    sunstalkBody.frequency.value = 349.23; // F4
    const sunstalkBodyGain = ctx.createGain();
    sunstalkBodyGain.gain.value = 0.22;
    sunstalkBody.connect(sunstalkBodyGain).connect(sunstalkFilter);
    sunstalkBody.start();

    const sunstalkMid = ctx.createOscillator();
    sunstalkMid.type = 'triangle';
    sunstalkMid.frequency.value = 523.25; // C5
    sunstalkMid.detune.value = -3;
    const sunstalkMidGain = ctx.createGain();
    sunstalkMidGain.gain.value = 0.10;
    sunstalkMid.connect(sunstalkMidGain).connect(sunstalkFilter);
    sunstalkMid.start();

    // Slow LFO on the filter so the bloom breathes rather than holds a tone.
    const sunstalkLfo = ctx.createOscillator();
    sunstalkLfo.type = 'sine';
    sunstalkLfo.frequency.value = 0.31;
    const sunstalkLfoGain = ctx.createGain();
    sunstalkLfoGain.gain.value = 92;
    sunstalkLfo.connect(sunstalkLfoGain).connect(sunstalkFilter.frequency);
    sunstalkLfo.start();

    // --- Survey Kite hum: a soft rising whistle for the kite on the open
    // western plains — a bright body and a high anchor through a slow
    // breathing bandpass, distance-attenuated like the vane but brighter
    // and glassier: a breeze carried up and away, never a held signal.
    // Swells a touch as the wind drift rises, like the harp reeds — the one
    // landmark that is carried by the gale, not just read by it. Always on
    // while the player is near — derived, never a stored hold.
    const kitePanner = ctx.createPanner();
    kitePanner.panningModel = 'HRTF';
    kitePanner.distanceModel = 'inverse';
    kitePanner.refDistance = 2.7;
    kitePanner.maxDistance = 52;
    kitePanner.rolloffFactor = 1.12;
    const kiteBus = ctx.createGain();
    kiteBus.gain.value = 0;
    kiteBus.connect(kitePanner);
    kitePanner.connect(master);
    if (this._reverbSend) kiteBus.connect(this._reverbSend);

    const kiteFilter = ctx.createBiquadFilter();
    kiteFilter.type = 'bandpass';
    kiteFilter.frequency.value = 1560;
    kiteFilter.Q.value = 1.05;
    kiteFilter.connect(kiteBus);

    const kiteBody = ctx.createOscillator();
    kiteBody.type = 'sine';
    kiteBody.frequency.value = 1174.66; // D6
    const kiteBodyGain = ctx.createGain();
    kiteBodyGain.gain.value = 0.20;
    kiteBody.connect(kiteBodyGain).connect(kiteFilter);
    kiteBody.start();

    const kiteMid = ctx.createOscillator();
    kiteMid.type = 'triangle';
    kiteMid.frequency.value = 1568.0; // G6
    kiteMid.detune.value = -4;
    const kiteMidGain = ctx.createGain();
    kiteMidGain.gain.value = 0.085;
    kiteMid.connect(kiteMidGain).connect(kiteFilter);
    kiteMid.start();

    // A slow LFO breathes the bandpass so the whistle glides rather than holds.
    const kiteLfo = ctx.createOscillator();
    kiteLfo.type = 'sine';
    kiteLfo.frequency.value = 0.34;
    const kiteLfoGain = ctx.createGain();
    kiteLfoGain.gain.value = 180;
    kiteLfo.connect(kiteLfoGain).connect(kiteFilter.frequency);
    kiteLfo.start();

    // --- Starwell hum: a soft high starlight shimmer for the celestial
    // basin on the open western plains — a slim bright body with a soft glassy
    // anchor through a slow breathing lowpass, distance-attenuated like the
    // vane but colder and lighter, a quiet sky held in the open ground rather
    // than a warm lamp or a brass horn. Swells a touch as the player leans in,
    // never a held signal. Always on while the player is near — derived, never
    // a stored hold.
    const starwellPanner = ctx.createPanner();
    starwellPanner.panningModel = 'HRTF';
    starwellPanner.distanceModel = 'inverse';
    starwellPanner.refDistance = 2.7;
    starwellPanner.maxDistance = 52;
    starwellPanner.rolloffFactor = 1.12;
    const starwellBus = ctx.createGain();
    starwellBus.gain.value = 0;
    starwellBus.connect(starwellPanner);
    starwellPanner.connect(master);
    if (this._reverbSend) starwellBus.connect(this._reverbSend);

    const starwellFilter = ctx.createBiquadFilter();
    starwellFilter.type = 'lowpass';
    starwellFilter.frequency.value = 1080;
    starwellFilter.Q.value = 0.85;
    starwellFilter.connect(starwellBus);

    const starwellBody = ctx.createOscillator();
    starwellBody.type = 'sine';
    starwellBody.frequency.value = 1318.51; // E6
    const starwellBodyGain = ctx.createGain();
    starwellBodyGain.gain.value = 0.17;
    starwellBody.connect(starwellBodyGain).connect(starwellFilter);
    starwellBody.start();

    const starwellMid = ctx.createOscillator();
    starwellMid.type = 'triangle';
    starwellMid.frequency.value = 1975.5; // A6
    starwellMid.detune.value = -4;
    const starwellMidGain = ctx.createGain();
    starwellMidGain.gain.value = 0.075;
    starwellMid.connect(starwellMidGain).connect(starwellFilter);
    starwellMid.start();

    // A slow LFO breathes the lowpass so the shimmer glides rather than holds.
    const starwellLfo = ctx.createOscillator();
    starwellLfo.type = 'sine';
    starwellLfo.frequency.value = 0.11;
    const starwellLfoGain = ctx.createGain();
    starwellLfoGain.gain.value = 150;
    starwellLfo.connect(starwellLfoGain).connect(starwellFilter.frequency);
    starwellLfo.start();

    // --- Hourglass hum: a warm low instrument shimmer for the measuring
    // instrument on the open western plains — a slim warm body with a soft
    // woody anchor through a slow breathing lowpass, distance-attenuated like
    // the kite whistle but warmer and lower, an instrument reading the dusk
    // rather than a held signal. Always on while the player is near — derived,
    // never a stored hold.
    const hourPanner = ctx.createPanner();
    hourPanner.panningModel = 'HRTF';
    hourPanner.distanceModel = 'inverse';
    hourPanner.refDistance = 2.8;
    hourPanner.maxDistance = 52;
    hourPanner.rolloffFactor = 1.15;
    const hourBus = ctx.createGain();
    hourBus.gain.value = 0;
    hourBus.connect(hourPanner);
    hourPanner.connect(master);
    if (this._reverbSend) hourBus.connect(this._reverbSend);

    const hourFilter = ctx.createBiquadFilter();
    hourFilter.type = 'lowpass';
    hourFilter.frequency.value = 720;
    hourFilter.Q.value = 0.9;
    hourFilter.connect(hourBus);

    const hourBody = ctx.createOscillator();
    hourBody.type = 'sine';
    hourBody.frequency.value = 659.25; // E5
    const hourBodyGain = ctx.createGain();
    hourBodyGain.gain.value = 0.19;
    hourBody.connect(hourBodyGain).connect(hourFilter);
    hourBody.start();

    const hourMid = ctx.createOscillator();
    hourMid.type = 'triangle';
    hourMid.frequency.value = 987.77; // B5
    hourMid.detune.value = 3;
    const hourMidGain = ctx.createGain();
    hourMidGain.gain.value = 0.085;
    hourMid.connect(hourMidGain).connect(hourFilter);
    hourMid.start();

    // A slow LFO breathes the lowpass so the instrument glide rather than holds.
    const hourLfo = ctx.createOscillator();
    hourLfo.type = 'sine';
    hourLfo.frequency.value = 0.13;
    const hourLfoGain = ctx.createGain();
    hourLfoGain.gain.value = 110;
    hourLfo.connect(hourLfoGain).connect(hourFilter.frequency);
    hourLfo.start();

    // --- Sage Tree hum: a soft woody shimmer for the lone tall tree on the
    // open western plains — a low warm bark body with a soft high airy anchor
    // through a slow breathing lowpass, distance-attenuated like the sunstalk
    // but deeper and ever-breathing, the frontier's own held quiet. Always on
    // while the player is near — derived, never a stored hold.
    const sagePanner = ctx.createPanner();
    sagePanner.panningModel = 'HRTF';
    sagePanner.distanceModel = 'inverse';
    sagePanner.refDistance = 2.8;
    sagePanner.maxDistance = 52;
    sagePanner.rolloffFactor = 1.15;
    const sageBus = ctx.createGain();
    sageBus.gain.value = 0;
    sageBus.connect(sagePanner);
    sagePanner.connect(master);
    if (this._reverbSend) sageBus.connect(this._reverbSend);

    const sageFilter = ctx.createBiquadFilter();
    sageFilter.type = 'lowpass';
    sageFilter.frequency.value = 640;
    sageFilter.Q.value = 0.9;
    sageFilter.connect(sageBus);

    const sageBody = ctx.createOscillator();
    sageBody.type = 'sine';
    sageBody.frequency.value = 196.0; // G3
    const sageBodyGain = ctx.createGain();
    sageBodyGain.gain.value = 0.20;
    sageBody.connect(sageBodyGain).connect(sageFilter);
    sageBody.start();

    const sageMid = ctx.createOscillator();
    sageMid.type = 'triangle';
    sageMid.frequency.value = 392.0; // G4
    sageMid.detune.value = 4;
    const sageMidGain = ctx.createGain();
    sageMidGain.gain.value = 0.085;
    sageMid.connect(sageMidGain).connect(sageFilter);
    sageMid.start();

    // A slow LFO breathes the lowpass so the tree sways rather than holds.
    const sageLfo = ctx.createOscillator();
    sageLfo.type = 'sine';
    sageLfo.frequency.value = 0.09;
    const sageLfoGain = ctx.createGain();
    sageLfoGain.gain.value = 90;
    sageLfo.connect(sageLfoGain).connect(sageFilter.frequency);
    sageLfo.start();

    // --- Pale Crag hum: a soft glassy rose shimmer for the slab on the eastern
    // shoulder of the road — a thin bright body with a soft high anchor through
    // a slow breathing lowpass, distance-attenuated like the shelter lamp and
    // the well drone but lighter, a dust-rose voice rather than a cold hollow one.
    // Always on while the player is near — derived, never a stored hold.
    const cragPanner = ctx.createPanner();
    cragPanner.panningModel = 'HRTF';
    cragPanner.distanceModel = 'inverse';
    cragPanner.refDistance = 2.8;
    cragPanner.maxDistance = 52;
    cragPanner.rolloffFactor = 1.15;
    const cragBus = ctx.createGain();
    cragBus.gain.value = 0;
    cragBus.connect(cragPanner);
    cragPanner.connect(master);
    if (this._reverbSend) cragBus.connect(this._reverbSend);

    const cragFilter = ctx.createBiquadFilter();
    cragFilter.type = 'lowpass';
    cragFilter.frequency.value = 980;
    cragFilter.Q.value = 0.85;
    cragFilter.connect(cragBus);

    const cragBody = ctx.createOscillator();
    cragBody.type = 'sine';
    cragBody.frequency.value = 392.0; // G4
    const cragBodyGain = ctx.createGain();
    cragBodyGain.gain.value = 0.30;
    cragBody.connect(cragBodyGain).connect(cragFilter);
    cragBody.start();

    const cragMid = ctx.createOscillator();
    cragMid.type = 'triangle';
    cragMid.frequency.value = 587.33; // D5
    cragMid.detune.value = 5;
    const cragMidGain = ctx.createGain();
    cragMidGain.gain.value = 0.11;
    cragMid.connect(cragMidGain).connect(cragFilter);
    cragMid.start();

    // Slow LFO on the filter so the crag breathes rather than holds a tone.
    const cragLfo = ctx.createOscillator();
    cragLfo.type = 'sine';
    cragLfo.frequency.value = 0.11;
    const cragLfoGain = ctx.createGain();
    cragLfoGain.gain.value = 130;
    cragLfo.connect(cragLfoGain).connect(cragFilter.frequency);
    cragLfo.start();

    // --- Amber Cairn hum: a warm glassy chime shimmer for the stacked slabs
    // on the eastern shoulder of the road — a bright body with a soft anchor
    // through a slow breathing lowpass, distance-attenuated like the crag's
    // but a warmer, looser voice: the cairn reads the road, not the dusk.
    // Always on while the player is near — derived, never a stored hold.
    const cairnPanner = ctx.createPanner();
    cairnPanner.panningModel = 'HRTF';
    cairnPanner.distanceModel = 'inverse';
    cairnPanner.refDistance = 2.8;
    cairnPanner.maxDistance = 52;
    cairnPanner.rolloffFactor = 1.15;
    const cairnBus = ctx.createGain();
    cairnBus.gain.value = 0;
    cairnBus.connect(cairnPanner);
    cairnPanner.connect(master);
    if (this._reverbSend) cairnBus.connect(this._reverbSend);

    const cairnFilter = ctx.createBiquadFilter();
    cairnFilter.type = 'lowpass';
    cairnFilter.frequency.value = 740;
    cairnFilter.Q.value = 0.9;
    cairnFilter.connect(cairnBus);

    const cairnBody = ctx.createOscillator();
    cairnBody.type = 'sine';
    cairnBody.frequency.value = 659.25; // E5
    const cairnBodyGain = ctx.createGain();
    cairnBodyGain.gain.value = 0.26;
    cairnBody.connect(cairnBodyGain).connect(cairnFilter);
    cairnBody.start();

    const cairnMid = ctx.createOscillator();
    cairnMid.type = 'triangle';
    cairnMid.frequency.value = 987.77; // B5
    cairnMid.detune.value = 4;
    const cairnMidGain = ctx.createGain();
    cairnMidGain.gain.value = 0.10;
    cairnMid.connect(cairnMidGain).connect(cairnFilter);
    cairnMid.start();

    // Slow LFO on the filter so the cairn breathes rather than holds a tone.
    const cairnLfo = ctx.createOscillator();
    cairnLfo.type = 'sine';
    cairnLfo.frequency.value = 0.09;
    const cairnLfoGain = ctx.createGain();
    cairnLfoGain.gain.value = 95;
    cairnLfo.connect(cairnLfoGain).connect(cairnFilter.frequency);
    cairnLfo.start();

    // --- Sundial hum: a thin, steady instrument shimmer for the dial on the
    // Signal Ridge — a low body and a soft triangle anchor through a tight
    // breathing lowpass, like a clock ticking faintly through the air rather
    // than a drone. Distance-attenuated from the dial and faded by spaceMix,
    // so the ridge reads as a clock for the whole approach. Always on while
    // the player is near — derived, never a stored hold.
    const dialPanner = ctx.createPanner();
    dialPanner.panningModel = 'HRTF';
    dialPanner.distanceModel = 'inverse';
    dialPanner.refDistance = 2.7;
    dialPanner.maxDistance = 52;
    dialPanner.rolloffFactor = 1.12;
    const dialBus = ctx.createGain();
    dialBus.gain.value = 0;
    dialBus.connect(dialPanner);
    dialPanner.connect(master);
    if (this._reverbSend) dialBus.connect(this._reverbSend);

    const dialFilter = ctx.createBiquadFilter();
    dialFilter.type = 'lowpass';
    dialFilter.frequency.value = 560;
    dialFilter.Q.value = 0.85;
    dialFilter.connect(dialBus);

    const dialBody = ctx.createOscillator();
    dialBody.type = 'sine';
    dialBody.frequency.value = 196.0; // G3
    const dialBodyGain = ctx.createGain();
    dialBodyGain.gain.value = 0.30;
    dialBody.connect(dialBodyGain).connect(dialFilter);
    dialBody.start();

    const dialMid = ctx.createOscillator();
    dialMid.type = 'triangle';
    dialMid.frequency.value = 293.66; // D4
    dialMid.detune.value = 4;
    const dialMidGain = ctx.createGain();
    dialMidGain.gain.value = 0.11;
    dialMid.connect(dialMidGain).connect(dialFilter);
    dialMid.start();

    // Slow LFO on the filter so the dial breathes rather than holds a tone.
    const dialLfo = ctx.createOscillator();
    dialLfo.type = 'sine';
    dialLfo.frequency.value = 0.13;
    const dialLfoGain = ctx.createGain();
    dialLfoGain.gain.value = 90;
    dialLfo.connect(dialLfoGain).connect(dialFilter.frequency);
    dialLfo.start();

    // --- Piezo Cavity hum: a deep breathing drone for the twilight landmark —
    // three voices (a low body, a mid anchor, a triangle sub) through a slow
    // filter breathing, like a tuning fork struck by the dusk. Engages only
    // while the cavity resonates (low sun) and fades with distance, like the
    // beacon and spire hums.
    const cavityPanner = ctx.createPanner();
    cavityPanner.panningModel = 'HRTF';
    cavityPanner.distanceModel = 'inverse';
    cavityPanner.refDistance = 3.4;
    cavityPanner.maxDistance = 62;
    cavityPanner.rolloffFactor = 1.1;
    const cavityBus = ctx.createGain();
    cavityBus.gain.value = 0;
    cavityBus.connect(cavityPanner);
    cavityPanner.connect(master);
    if (this._reverbSend) cavityBus.connect(this._reverbSend);

    const cavityFilter = ctx.createBiquadFilter();
    cavityFilter.type = 'lowpass';
    cavityFilter.frequency.value = 420;
    cavityFilter.Q.value = 1.2;
    cavityFilter.connect(cavityBus);

    const cavityBody = ctx.createOscillator();
    cavityBody.type = 'sine';
    cavityBody.frequency.value = 82.4;
    const cavityBodyGain = ctx.createGain();
    cavityBodyGain.gain.value = 0.44;
    cavityBody.connect(cavityBodyGain).connect(cavityFilter);
    cavityBody.start();

    const cavityMid = ctx.createOscillator();
    cavityMid.type = 'sine';
    cavityMid.frequency.value = 123.5;
    cavityMid.detune.value = 9;
    const cavityMidGain = ctx.createGain();
    cavityMidGain.gain.value = 0.24;
    cavityMid.connect(cavityMidGain).connect(cavityFilter);
    cavityMid.start();

    const cavitySub = ctx.createOscillator();
    cavitySub.type = 'triangle';
    cavitySub.frequency.value = 41.2;
    const cavitySubGain = ctx.createGain();
    cavitySubGain.gain.value = 0.22;
    cavitySub.connect(cavitySubGain).connect(cavityFilter);
    cavitySub.start();

    // Slow LFO on the filter so the drone ebbs and swells like the landmark
    // breathing rather than holding a steady tone.
    const cavityLfo = ctx.createOscillator();
    cavityLfo.type = 'sine';
    cavityLfo.frequency.value = 0.14;
    const cavityLfoGain = ctx.createGain();
    cavityLfoGain.gain.value = 95;
    cavityLfo.connect(cavityLfoGain).connect(cavityFilter.frequency);
    cavityLfo.start();

    // --- Orbital ambience: a low breathing star-drone for deep orbit. A
    // faint, distant relay ping is fired from update() on a timer — a far
    // station answering in the dark, never a local bell. Distinct from the
    // cabin hum (an interior) and the wind bed (the atmosphere): this is the
    // sound of the dark itself. Fades in with spaceMix and back out on descent.
    const orbitBus = ctx.createGain();
    orbitBus.gain.value = 0;
    orbitBus.connect(master);
    const orbitFilter = ctx.createBiquadFilter();
    orbitFilter.type = 'lowpass';
    orbitFilter.frequency.value = 96;
    orbitFilter.Q.value = 0.9;
    orbitFilter.connect(orbitBus);

    const orbitBody = ctx.createOscillator();
    orbitBody.type = 'sine';
    orbitBody.frequency.value = 46;
    const orbitBodyGain = ctx.createGain();
    orbitBodyGain.gain.value = 0.42;
    orbitBody.connect(orbitBodyGain).connect(orbitFilter);
    orbitBody.start();

    const orbitSub = ctx.createOscillator();
    orbitSub.type = 'triangle';
    orbitSub.frequency.value = 23;
    const orbitSubGain = ctx.createGain();
    orbitSubGain.gain.value = 0.16;
    orbitSub.connect(orbitSubGain).connect(orbitFilter);
    orbitSub.start();

    const orbitHigh = ctx.createOscillator();
    orbitHigh.type = 'sine';
    orbitHigh.frequency.value = 92;
    orbitHigh.detune.value = 12;
    const orbitHighGain = ctx.createGain();
    orbitHighGain.gain.value = 0.12;
    orbitHigh.connect(orbitHighGain).connect(orbitFilter);
    orbitHigh.start();

    // Slow LFO on the filter so the drone breathes rather than holding a tone.
    const orbitLfo = ctx.createOscillator();
    orbitLfo.type = 'sine';
    orbitLfo.frequency.value = 0.07;
    const orbitLfoGain = ctx.createGain();
    orbitLfoGain.gain.value = 34;
    orbitLfo.connect(orbitLfoGain).connect(orbitFilter.frequency);
    orbitLfo.start();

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
      coreBus, coreFilter, coreOsc1, coreOsc2,
      crystalPanner, crystalBus, crystalFilter, crystalBody, crystalSub,
      miningPanner, miningBus, miningFilter, miningBody1, miningCrackleFilter,
      beaconPanner, beaconBus, beaconFilter, beaconBody, beaconSub,
      hollowPanner, hollowBus, hollowFilter, hollowBody, hollowMid, hollowSub,
      choirPanner, choirBus, choirFilter, choirBody, choirMid, choirSub,
      cavityPanner, cavityBus, cavityFilter, cavityBody, cavityMid, cavitySub,
      lanternBus, lanternFilter, lanternBody, lanternMid, lanternSub,
      frostBus, frostFilter, frostBody, frostMid, frostSub,
      saltBus, saltFilter, saltBody, saltMid, saltSub,
      duneBus, duneFilter, duneBody, duneMid, duneSub,
      riftBus, riftFilter, riftBody, riftMid, riftSub,
      tideBus, tideFilter, tideBody, tideMid, tideSub,
      shardBus, shardFilter, shardBody, shardMid, shardSub,
      umbralBus, umbralFilter, umbralBody, umbralMid, umbralSub,
      ringmereBus, ringmereFilter, ringmereBody, ringmereMid, ringmereSub,
      vigilBus, vigilFilter, vigilBody, vigilMid, vigilSub,
      auroraBus, auroraFilter, auroraBody, auroraMid, auroraSub,
      stormmereBus, stormFilter, stormBody, stormMid, stormSub,
      cometBus, cometFilter, cometBody, cometMid,
      vanePanner, vaneBus, vaneFilter, vaneBody, vaneMid,
      lagoonPanner, lagoonBus, lagoonFilter, lagoonBody, lagoonMid, lagoonLap,
      driftPanner, driftBus, driftFilter, driftBody, driftMid, driftTop,
      gatePanner, gateBus, gateFilter, gateBody, gateMid, gateTop,
      shelterPanner, shelterBus, shelterFilter, shelterBody, shelterMid,
      wellPanner, wellBus, wellFilter, wellBody, wellMid,
      cragPanner, cragBus, cragFilter, cragBody, cragMid,
      cairnPanner, cairnBus, cairnFilter, cairnBody, cairnMid,
      dialPanner, dialBus, dialFilter, dialBody, dialMid,
      hornPanner, hornBus, hornFilter, hornBody, hornMid,
      harpPanner, harpBus, harpFilter, harpBody, harpMid,
      hearthPanner, hearthBus, hearthFilter, hearthBody, hearthMid,
      sunstalkPanner, sunstalkBus, sunstalkFilter, sunstalkBody, sunstalkMid,
      kitePanner, kiteBus, kiteFilter, kiteBody, kiteMid,
      starwellPanner, starwellBus, starwellFilter, starwellBody, starwellMid,
      hourPanner, hourBus, hourFilter, hourBody, hourMid,
      sagePanner, sageBus, sageFilter, sageBody, sageMid,
      bellPanner, bellBus, bellFilter, bellBody, bellMid,
      lensPanner, lensBus, lensFilter, lensBody, lensMid, lensSub,
      orbitBus,
      musicBus, musicFilter, padVoices,
    };
  }

  // The expedition loop stops on the title and during Sky Run. Fade its
  // continuous beds until the next world update restores their levels.
  fadeWorld() {
    if (!this._nodes || !this.ctx) return;
    for (const [name, node] of Object.entries(this._nodes)) {
      if (name.endsWith('Bus') && node.gain) node.gain.setTargetAtTime(0, this.ctx.currentTime, .08);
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

  update({ zone = 'bay', camera, rover, shuttle, spaceMix = 0, coreMode = 'CRUISE', aboard = false, evaThrust = 0, crystal = null, mining = null, beacon = null, spire = null, cavity = null, lens = null, lantern = null, vane = null, lagoon = null, comet = null, frost = null, salt = null, dune = null, rift = null, tide = null, shard = null, umbral = null, ringmere = null, vigil = null, aurora = null, stormmere = null, hollow = null, drift = null, gate = null, shelter = null, well = null, crag = null, cairn = null, dial = null, horn = null, harp = null, bell = null, hearth = null, sunstalk = null, kite = null, starwell = null, hourglass = null, sagetree = null } = {}) {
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

    // --- Engineering Harmonic Drive Core resonant drone
    if (n.coreBus) {
      const coreZoneGain = !aboard ? 0 : (zone === 'engineering' ? 0.24 : zone === 'concourse' || zone === 'hangar' ? 0.09 : 0.015);
      const modeFreq = coreMode === 'OVERDRIVE' ? 82.4 : coreMode === 'STANDBY' ? 55.0 : 65.4;
      const modeMult = coreMode === 'OVERDRIVE' ? 1.35 : coreMode === 'STANDBY' ? 0.55 : 1.0;
      n.coreOsc1.frequency.setTargetAtTime(modeFreq, now, 0.35);
      n.coreOsc2.frequency.setTargetAtTime(modeFreq * 2.0, now, 0.35);
      n.coreFilter.frequency.setTargetAtTime(coreMode === 'OVERDRIVE' ? 520 : 240, now, 0.35);
      n.coreBus.gain.setTargetAtTime(coreZoneGain * modeMult, now, 0.25);
    }

    // --- Serath crystal resonance hum: quiet spatial hum for the nearest cluster
    if (n.crystalBus) {
      if (crystal) {
        const d = Number.isFinite(crystal.dist) ? crystal.dist : 0;
        const closeness = clamp(1 - d / 40, 0, 1);
        const scanned = Boolean(crystal.scanned);
        const target = closeness * (scanned ? 0.42 : 1) * 0.11;
        const freq = Number.isFinite(crystal.freq) ? crystal.freq : 412;
        setNodePos(n.crystalPanner, crystal.x ?? 0, crystal.y ?? 0, crystal.z ?? 0, now);
        n.crystalBody.frequency.setTargetAtTime(freq, now, 0.12);
        n.crystalSub.frequency.setTargetAtTime(freq * 0.5, now, 0.12);
        n.crystalBus.gain.setTargetAtTime(target, now, 0.1);
        this.crystalHum = { freq: Math.round(freq), gain: target, scanned, dist: d };
      } else {
        n.crystalBus.gain.setTargetAtTime(0, now, 0.1);
        this.crystalHum = null;
      }
    }

    // --- Mining Camp 04 extractor hum: low grind + crackle while the rig runs.
    // Distance-attenuated from the camp centre (like the crystal hum) and faded
    // by spaceMix so it never intrudes over an orbiting flight.
    if (n.miningBus) {
      const miningActive = mining?.active === true && !this.disabled;
      const d = Number.isFinite(mining?.dist) ? mining.dist : Infinity;
      const closeness = clamp(1 - d / 46, 0, 1);
      const target = miningActive ? closeness * 0.5 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.001) {
        setNodePos(n.miningPanner, mining?.x ?? 0, mining?.y ?? 0, mining?.z ?? 0, now);
        n.miningBody1.frequency.setTargetAtTime(37 + closeness * 7, now, 0.3);
        n.miningFilter.frequency.setTargetAtTime(225 + closeness * 85, now, 0.3);
        n.miningCrackleFilter.frequency.setTargetAtTime(560 + closeness * 190, now, 0.3);
      }
      n.miningBus.gain.setTargetAtTime(target, now, 0.12);
      this.miningHum = target > 0.001 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Signal Ridge beacon hum: low, warm, held — the spire breathe on
    // station once re-armed. Distance-attenuated from the spire (like the
    // crystal and mining hums) and faded by spaceMix so it never intrudes
    // over an orbiting flight.
    if (n.beaconBus) {
      const beaconActive = beacon?.active === true && !this.disabled;
      const d = Number.isFinite(beacon?.dist) ? beacon.dist : Infinity;
      const closeness = clamp(1 - d / 55, 0, 1);
      const target = beaconActive ? closeness * 0.30 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.001) {
        setNodePos(n.beaconPanner, beacon?.x ?? 0, beacon?.y ?? 0, beacon?.z ?? 0, now);
        n.beaconBody.frequency.setTargetAtTime(174 + closeness * 9, now, 0.3);
        n.beaconSub.frequency.setTargetAtTime(87, now, 0.3);
        n.beaconFilter.frequency.setTargetAtTime(520 + closeness * 170, now, 0.3);
      }
      n.beaconBus.gain.setTargetAtTime(target, now, 0.12);
      this.beaconHum = target > 0.001 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Hollow Spire hum: a cold steady drone that engages only while the
    // broken tower holds its signal after the awakening, fades with distance
    // and is never heard over an orbiting flight — a derelict, not a waymark.
    if (n.hollowBus) {
      const hollowActive = hollow?.active === true && !this.disabled;
      const d = Number.isFinite(hollow?.dist) ? hollow.dist : Infinity;
      const closeness = clamp(1 - d / 50, 0, 1);
      const target = hollowActive ? closeness * 0.20 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.001) {
        setNodePos(n.hollowPanner, hollow?.x ?? 0, hollow?.y ?? 0, hollow?.z ?? 0, now);
        n.hollowBody.frequency.setTargetAtTime(96 + closeness * 8, now, 0.3);
        n.hollowMid.frequency.setTargetAtTime(144 + closeness * 12, now, 0.3);
        n.hollowFilter.frequency.setTargetAtTime(340 + closeness * 160, now, 0.3);
      }
      n.hollowBus.gain.setTargetAtTime(target, now, 0.12);
      this.hollowHum = target > 0.001 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Resonant Choir Spire hum: a held, slightly richer chord — three
    // voices through a breathing filter. Engages only while the spire holds its
    // lit state — after a resonance — and fades with distance, like the
    // beacon's held signal, but brighter, so the landmark reads as lit from
    // afar. Panned toward the spire so it reads as the world's landmark.
    if (n.choirBus) {
      const spireActive = spire?.active === true && !this.disabled;
      const d = Number.isFinite(spire?.dist) ? spire.dist : Infinity;
      const closeness = clamp(1 - d / 70, 0, 1);
      const target = spireActive ? closeness * 0.24 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.001) {
        setNodePos(n.choirPanner, spire?.x ?? 0, spire?.y ?? 0, spire?.z ?? 0, now);
        n.choirBody.frequency.setTargetAtTime(130 + closeness * 8, now, 0.3);
        n.choirMid.frequency.setTargetAtTime(195.4 + closeness * 11, now, 0.3);
        n.choirSub.frequency.setTargetAtTime(65, now, 0.3);
        n.choirFilter.frequency.setTargetAtTime(640 + closeness * 240, now, 0.3);
      }
      n.choirBus.gain.setTargetAtTime(target, now, 0.12);
      this.spireHum = target > 0.001 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Meridian Lens hum: a thin, bright held lantern for the survey post —
    // three voices (a clear body, a fifth anchor and a triangle sub) through a
    // slow breathing filter. Engages only while the lens holds its survey and
    // fades with distance, like the beacon's and the spire's held signals.
    if (n.lensBus) {
      const lensActive = lens?.active === true && !this.disabled;
      const d = Number.isFinite(lens?.dist) ? lens.dist : Infinity;
      const closeness = clamp(1 - d / 60, 0, 1);
      const target = lensActive ? closeness * 0.24 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.001) {
        setNodePos(n.lensPanner, lens?.x ?? 0, lens?.y ?? 0, lens?.z ?? 0, now);
        n.lensBody.frequency.setTargetAtTime(196 + closeness * 10, now, 0.3);
        n.lensMid.frequency.setTargetAtTime(294 + closeness * 14, now, 0.3);
        n.lensFilter.frequency.setTargetAtTime(780 + closeness * 240, now, 0.3);
      }
      n.lensBus.gain.setTargetAtTime(target, now, 0.12);
      this.lensHum = target > 0.001 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Piezo Cavity hum: a deep breathing drone that engages only while the
    // cavity resonates (low sun). Distance-attenuated from the crater and faded
    // by spaceMix, like the beacon and spire hums.
    if (n.cavityBus) {
      const cavityActive = cavity?.active === true && !this.disabled;
      const d = Number.isFinite(cavity?.dist) ? cavity.dist : Infinity;
      const res = clamp(Number.isFinite(cavity?.res) ? cavity.res : 0, 0, 1);
      const closeness = clamp(1 - d / 60, 0, 1);
      const target = cavityActive ? closeness * res * 0.26 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.001) {
        setNodePos(n.cavityPanner, cavity?.x ?? 0, cavity?.y ?? 0, cavity?.z ?? 0, now);
        n.cavityBody.frequency.setTargetAtTime(82.4 + closeness * 7, now, 0.3);
        n.cavityMid.frequency.setTargetAtTime(123.5 + closeness * 9, now, 0.3);
        n.cavityFilter.frequency.setTargetAtTime(420 + closeness * 160, now, 0.3);
      }
      n.cavityBus.gain.setTargetAtTime(target, now, 0.12);
      this.cavityHum = target > 0.001 ? { gain: target, dist: d, active: true, res } : null;
    }

    // --- Lantern Dwarf glimmer: a faint high ember shimmer that rises with
    // the dusk and fades as the sun climbs — a derived state from the sun,
    // like the cavity's resonance, but not distance-attenuated: the dwarf is
    // a sky landmark, always ahead and always faint.
    if (n.lanternBus) {
      const lanternActive = lantern?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(lantern?.fade) ? lantern.fade : 0, 0, 1);
      const target = lanternActive ? fade * 0.035 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.lanternFilter.frequency.setTargetAtTime(1500 + fade * 320, now, 0.4);
        n.lanternBody.frequency.setTargetAtTime(523.25 + fade * 8, now, 0.4);
      }
      n.lanternBus.gain.setTargetAtTime(target, now, 0.22);
      this.lanternHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Frostmere shimmer: a faint cold breath of the frost world in the low
    // eastern sky, rising with the dusk and fading as the sun climbs back — a
    // derived state from the sun, like the Lantern Dwarf's glimmer, but colder:
    // a world of ice, not embers. Not distance-attenuated: a sky landmark,
    // no proximity gate, ahead of the whole frontier.
    if (n.frostBus) {
      const frostActive = frost?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(frost?.fade) ? frost.fade : 0, 0, 1);
      const target = frostActive ? fade * 0.030 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.frostFilter.frequency.setTargetAtTime(2400 + fade * 380, now, 0.4);
        n.frostBody.frequency.setTargetAtTime(1046.5 + fade * 12, now, 0.4);
        n.frostMid.frequency.setTargetAtTime(1568.0 + fade * 18, now, 0.4);
      }
      n.frostBus.gain.setTargetAtTime(target, now, 0.22);
      this.frostHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Saltmere shimmer: a low, wide pale breath of the wide salt world in the
    // low sky, rising with the dusk and fading as the sun climbs back — a derived
    // state from the sun, like the Frostmere's shimmer, but lower and wider: a
    // vast still pan, not a cold ice face. Not distance-attenuated: a sky landmark,
    // no proximity gate, ahead of the frontier.
    if (n.saltBus) {
      const saltActive = salt?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(salt?.fade) ? salt.fade : 0, 0, 1);
      const target = saltActive ? fade * 0.026 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.saltFilter.frequency.setTargetAtTime(560 + fade * 130, now, 0.4);
        n.saltBody.frequency.setTargetAtTime(174.61 + fade * 5, now, 0.4);
        n.saltMid.frequency.setTargetAtTime(261.63 + fade * 7, now, 0.4);
      }
      n.saltBus.gain.setTargetAtTime(target, now, 0.22);
      this.saltHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Dunemere shimmer: a low, warm dry breath of the arid pan in the low
    // center sky, rising with the dusk and fading as the sun climbs back — a
    // derived state from the sun, like the Saltmere's shimmer, but warmer and
    // drier: a desert pan, not a salt pan. Not distance-attenuated: a sky
    // landmark, no proximity gate, ahead of the frontier.
    if (n.duneBus) {
      const duneActive = dune?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(dune?.fade) ? dune.fade : 0, 0, 1);
      const target = duneActive ? fade * 0.024 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.duneFilter.frequency.setTargetAtTime(420 + fade * 110, now, 0.4);
        n.duneBody.frequency.setTargetAtTime(146.83 + fade * 4, now, 0.4);
        n.duneMid.frequency.setTargetAtTime(220.0 + fade * 6, now, 0.4);
      }
      n.duneBus.gain.setTargetAtTime(target, now, 0.22);
      this.duneHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Riftmere shimmer: a slow, deep ember breath of the dark rift world in
    // the eastern low sky, rising with the dusk and fading as the sun climbs
    // back — a derived state from the sun, like the Dunemere's shimmer, but
    // deeper and slower: a hollow husk lit from within, not a desert pan. Not
    // distance-attenuated: a sky landmark, no proximity gate, ahead of the
    // frontier.
    if (n.riftBus) {
      const riftActive = rift?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(rift?.fade) ? rift.fade : 0, 0, 1);
      const target = riftActive ? fade * 0.022 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.riftFilter.frequency.setTargetAtTime(340 + fade * 120, now, 0.4);
        n.riftBody.frequency.setTargetAtTime(92.5 + fade * 3, now, 0.4);
        n.riftMid.frequency.setTargetAtTime(138.6 + fade * 5, now, 0.4);
      }
      n.riftBus.gain.setTargetAtTime(target, now, 0.22);
      this.riftHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Tidemere shimmer: a slow lapping breath of the calm teal tide world in
    // the far eastern sky, rising with the dusk and fading as the sun climbs back —
    // a derived state from the sun, like the Riftmere's shimmer, but a sea rather
    // than a husk. Not distance-attenuated: a sky landmark, no proximity gate,
    // ahead of the whole frontier.
    if (n.tideBus) {
      const tideActive = tide?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(tide?.fade) ? tide.fade : 0, 0, 1);
      const target = tideActive ? fade * 0.024 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.tideFilter.frequency.setTargetAtTime(380 + fade * 110, now, 0.4);
        n.tideBody.frequency.setTargetAtTime(65.41 + fade * 4, now, 0.4);
        n.tideMid.frequency.setTargetAtTime(98.0 + fade * 6, now, 0.4);
      }
      n.tideBus.gain.setTargetAtTime(target, now, 0.22);
      this.tideHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Shardmere shimmer: a thin, cool glass breath of the faceted crystal
    // world in the northwestern sky, rising with the dusk and fading as the sun
    // climbs back — a derived state from the sun, like the Riftmere's, but a
    // glass glint rather than a hollow husk. Not distance-attenuated: a sky
    // landmark, no proximity gate, above the whole western approach.
    if (n.shardBus) {
      const shardActive = shard?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(shard?.fade) ? shard.fade : 0, 0, 1);
      const target = shardActive ? fade * 0.028 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.shardFilter.frequency.setTargetAtTime(960 + fade * 260, now, 0.4);
        n.shardBody.frequency.setTargetAtTime(392.0 + fade * 36, now, 0.4);
        n.shardMid.frequency.setTargetAtTime(587.33 + fade * 52, now, 0.4);
      }
      n.shardBus.gain.setTargetAtTime(target, now, 0.22);
      this.shardHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Umbral Moon shimmer: a thin, warm-lit rim glow of the dark moonlet
    // orbiting the Indigo Giant, rising with the dusk and fading as the sun
    // climbs back — a derived state from the sun, like the Tidemere's shimmer,
    // but a silhouette rather than a pan: quiet and thin. Not distance-attenuated:
    // a sky landmark, no proximity gate, high above the whole frontier.
    if (n.umbralBus) {
      const umbralActive = umbral?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(umbral?.fade) ? umbral.fade : 0, 0, 1);
      const target = umbralActive ? fade * 0.020 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.umbralFilter.frequency.setTargetAtTime(300 + fade * 100, now, 0.4);
        n.umbralBody.frequency.setTargetAtTime(110.0 + fade * 4, now, 0.4);
        n.umbralMid.frequency.setTargetAtTime(164.81 + fade * 7, now, 0.4);
      }
      n.umbralBus.gain.setTargetAtTime(target, now, 0.22);
      this.umbralHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Ringmere bell shimmer: a high, bright bell of the ringed pearl world
    // in the far western sky, rising with the dusk and fading as the sun climbs
    // back — a derived state from the sun, like the Shardmere's glass, but a
    // bell rather than a pan: brighter and rounder. Not distance-attenuated:
    // a sky landmark, no proximity gate, above the whole western frontier.
    if (n.ringmereBus) {
      const ringmereActive = ringmere?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(ringmere?.fade) ? ringmere.fade : 0, 0, 1);
      const target = ringmereActive ? fade * 0.026 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.ringmereFilter.frequency.setTargetAtTime(1400 + fade * 380, now, 0.4);
        n.ringmereBody.frequency.setTargetAtTime(493.88 + fade * 8, now, 0.4);
        n.ringmereMid.frequency.setTargetAtTime(739.99 + fade * 12, now, 0.4);
      }
      n.ringmereBus.gain.setTargetAtTime(target, now, 0.22);
      this.ringmereHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Vigil beacon pulse: a slow, steady heartbeat of the dark beacon
    // world in the high eastern sky — derived from the sun, like the Umbral
    // Moon's glimmer, but a pulse rather than a shimmer: the line breathes at
    // the beacon's own slow rhythm. Not distance-attenuated: a sky landmark,
    // no proximity gate, above the whole eastern frontier.
    if (n.vigilBus) {
      const vigilActive = vigil?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(vigil?.fade) ? vigil.fade : 0, 0, 1);
      const pulse = 0.62 + 0.38 * Math.sin(now * 0.62);
      const target = vigilActive ? fade * 0.024 * pulse * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.vigilFilter.frequency.setTargetAtTime(320 + fade * 110 + 40 * pulse, now, 0.4);
        n.vigilBody.frequency.setTargetAtTime(98.0 + fade * 5, now, 0.4);
        n.vigilMid.frequency.setTargetAtTime(146.83 + fade * 6, now, 0.4);
      }
      n.vigilBus.gain.setTargetAtTime(target, now, 0.22);
      this.vigilHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Aurora veil shimmer: a high, airy wash of teal light breathing across
    // the high sky, rising with the dusk and fading as the sun climbs back — a
    // derived state from the sun, like the Shardmere's glass, but a veil rather
    // than a pan: softer, wider, slower. Not distance-attenuated: a sky
    // landmark, no proximity gate, above the whole frontier.
    if (n.auroraBus) {
      const auroraActive = aurora?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(aurora?.fade) ? aurora.fade : 0, 0, 1);
      const target = auroraActive ? fade * 0.024 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.auroraFilter.frequency.setTargetAtTime(1750 + fade * 320, now, 0.4);
        n.auroraBody.frequency.setTargetAtTime(466.16 + fade * 14, now, 0.4);
        n.auroraMid.frequency.setTargetAtTime(698.46 + fade * 22, now, 0.4);
      }
      n.auroraBus.gain.setTargetAtTime(target, now, 0.22);
      this.auroraHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Stormmere gust: a low, rough wind drone of the storm world hanging
    // high in the western sky — the one body in the sky with weather, so the
    // line gusts rather than holding a steady pulse. Derived from the sun,
    // like the Vigil, but rougher and lower. Not distance-attenuated: a sky
    // landmark, no proximity gate, above the whole western frontier.
    if (n.stormmereBus) {
      const stormActive = stormmere?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(stormmere?.fade) ? stormmere.fade : 0, 0, 1);
      const gust = 0.62 + 0.28 * Math.sin(now * 0.36) + 0.10 * Math.sin(now * 0.79 + 1.4);
      const target = stormActive ? fade * 0.026 * gust * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.stormFilter.frequency.setTargetAtTime(160 + fade * 90 + 36 * gust, now, 0.4);
        n.stormBody.frequency.setTargetAtTime(55.0 + fade * 3.5, now, 0.4);
        n.stormMid.frequency.setTargetAtTime(82.41 + fade * 5, now, 0.4);
      }
      n.stormmereBus.gain.setTargetAtTime(target, now, 0.22);
      this.stormmereHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Ember Comet glimmer: the ember breath of the comet crossing the high
    // sky. A derived state from the arc, like the Lantern Dwarf, but wider:
    // the whole frontier reads the ember through the dusk, no proximity gate.
    if (n.cometBus) {
      const cometActive = comet?.active === true && !this.disabled;
      const fade = clamp(Number.isFinite(comet?.fade) ? comet.fade : 0, 0, 1);
      const target = cometActive ? fade * 0.030 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        n.cometFilter.frequency.setTargetAtTime(1100 + fade * 420, now, 0.4);
        n.cometBody.frequency.setTargetAtTime(392 + fade * 9, now, 0.4);
        n.cometMid.frequency.setTargetAtTime(587.33 + fade * 14, now, 0.4);
      }
      n.cometBus.gain.setTargetAtTime(target, now, 0.3);
      this.cometHum = target > 0.0005 ? { gain: target, fade, active: true } : null;
    }

    // --- Windvane hum: a thin high whistle — the instrument reading the wind
    // that sweeps the plains. Always on while the vane is near (derived, never
    // a stored hold), faded with distance and spaceMix like the lens's held
    // lantern, but quieter and brighter: an instrument, not a waymark.
    if (n.vaneBus) {
      const vaneActive = vane?.active === true && !this.disabled;
      const d = Number.isFinite(vane?.dist) ? vane.dist : Infinity;
      const closeness = clamp(1 - d / 70, 0, 1);
      const target = vaneActive ? closeness * 0.05 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.vanePanner, vane?.x ?? 0, vane?.y ?? 0, vane?.z ?? 0, now);
        n.vaneBody.frequency.setTargetAtTime(1180 + closeness * 160, now, 0.3);
        n.vaneMid.frequency.setTargetAtTime(1770 + closeness * 240, now, 0.3);
        n.vaneFilter.frequency.setTargetAtTime(1700 + closeness * 320, now, 0.3);
      }
      n.vaneBus.gain.setTargetAtTime(target, now, 0.12);
      this.vaneHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Stillwater Lagoon hum: a faint lapping shimmer over the still water
    // in the western plains. Distance-attenuated from the pool (like the vane)
    // and faded by spaceMix, so the lagoon never intrudes over an orbiting flight.
    if (n.lagoonBus) {
      const lagoonActive = lagoon?.active === true && !this.disabled;
      const d = Number.isFinite(lagoon?.dist) ? lagoon.dist : Infinity;
      const closeness = clamp(1 - d / 70, 0, 1);
      const target = lagoonActive ? closeness * 0.11 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.lagoonPanner, lagoon?.x ?? 0, lagoon?.y ?? 0, lagoon?.z ?? 0, now);
        n.lagoonBody.frequency.setTargetAtTime(96 + closeness * 6, now, 0.3);
        n.lagoonMid.frequency.setTargetAtTime(196 + closeness * 10, now, 0.3);
        n.lagoonLap.frequency.setTargetAtTime(640 + closeness * 90, now, 0.3);
        n.lagoonFilter.frequency.setTargetAtTime(500 + closeness * 160, now, 0.3);
      }
      n.lagoonBus.gain.setTargetAtTime(target, now, 0.12);
      this.lagoonHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Driftstones hum: a soft chime shimmer from the nine standing stones in
    // the western plains. Distance-attenuated from the circle (like the vane and
    // the lagoon) and faded by spaceMix, so the stones never intrude over an
    // orbiting flight. Always on while the player is near — derived, never stored.
    if (n.driftBus) {
      const driftActive = drift?.active === true && !this.disabled;
      const d = Number.isFinite(drift?.dist) ? drift.dist : Infinity;
      const closeness = clamp(1 - d / 70, 0, 1);
      const target = driftActive ? closeness * 0.075 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.driftPanner, drift?.x ?? 0, drift?.y ?? 0, drift?.z ?? 0, now);
        n.driftBody.frequency.setTargetAtTime(523.25 + closeness * 26, now, 0.3);
        n.driftMid.frequency.setTargetAtTime(784.0 + closeness * 36, now, 0.3);
        n.driftTop.frequency.setTargetAtTime(1174.66 + closeness * 110, now, 0.3);
        n.driftFilter.frequency.setTargetAtTime(1250 + closeness * 380, now, 0.3);
      }
      n.driftBus.gain.setTargetAtTime(target, now, 0.12);
      this.driftHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Dusk Gate hum: a low warm triad from the standing stones. Distance-
    // attenuated from the gate (like the vane and the lagoon) and faded by
    // spaceMix, so the gate never intrudes over an orbiting flight. Always on
    // while the player is near — derived, never stored.
    if (n.gateBus) {
      const gateActive = gate?.active === true && !this.disabled;
      const d = Number.isFinite(gate?.dist) ? gate.dist : Infinity;
      const closeness = clamp(1 - d / 64, 0, 1);
      const target = gateActive ? closeness * 0.085 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.gatePanner, gate?.x ?? 0, gate?.y ?? 0, gate?.z ?? 0, now);
        n.gateBody.frequency.setTargetAtTime(130.81 + closeness * 11, now, 0.3);
        n.gateMid.frequency.setTargetAtTime(196.0 + closeness * 14, now, 0.3);
        n.gateTop.frequency.setTargetAtTime(261.63 + closeness * 22, now, 0.3);
        n.gateFilter.frequency.setTargetAtTime(520 + closeness * 170, now, 0.3);
      }
      n.gateBus.gain.setTargetAtTime(target, now, 0.12);
      this.gateHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Wayside Shelter hum: a small warm lamp glow from the lantern on the
    // roadside rest. Distance-attenuated from the rest (like the gate) and
    // faded by spaceMix, so the rest never intrudes over an orbiting flight.
    // Always on while the player is near — derived, never stored.
    if (n.shelterBus) {
      const shelterActive = shelter?.active === true && !this.disabled;
      const d = Number.isFinite(shelter?.dist) ? shelter.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = shelterActive ? closeness * 0.075 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.shelterPanner, shelter?.x ?? 0, shelter?.y ?? 0, shelter?.z ?? 0, now);
        n.shelterBody.frequency.setTargetAtTime(110.0 + closeness * 9, now, 0.3);
        n.shelterMid.frequency.setTargetAtTime(220.0 + closeness * 18, now, 0.3);
        n.shelterFilter.frequency.setTargetAtTime(340 + closeness * 140, now, 0.3);
      }
      n.shelterBus.gain.setTargetAtTime(target, now, 0.12);
      this.shelterHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Dry Well hum: a cold hollow drone for the forgotten well at the camp.
    // Distance-attenuated from the well (like the shelter lamp) and faded by
    // spaceMix, so the well never intrudes over an orbiting flight. Always on
    // while the player is near — derived, never stored.
    if (n.wellBus) {
      const wellActive = well?.active === true && !this.disabled;
      const d = Number.isFinite(well?.dist) ? well.dist : Infinity;
      const closeness = clamp(1 - d / 48, 0, 1);
      const target = wellActive ? closeness * 0.085 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.wellPanner, well?.x ?? 0, well?.y ?? 0, well?.z ?? 0, now);
        n.wellBody.frequency.setTargetAtTime(65.41 + closeness * 5, now, 0.3);
        n.wellMid.frequency.setTargetAtTime(98.0 + closeness * 9, now, 0.3);
        n.wellFilter.frequency.setTargetAtTime(260 + closeness * 80, now, 0.3);
      }
      n.wellBus.gain.setTargetAtTime(target, now, 0.12);
      this.wellHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Pale Crag hum: a soft glassy rose shimmer for the slab on the eastern
    // shoulder of the road. Distance-attenuated from the crag (like the shelter
    // lamp) and faded by spaceMix, so the crag never intrudes over an orbiting
    // flight. Always on while the player is near — derived, never stored.
    if (n.cragBus) {
      const cragActive = crag?.active === true && !this.disabled;
      const d = Number.isFinite(crag?.dist) ? crag.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = cragActive ? closeness * 0.055 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.cragPanner, crag?.x ?? 0, crag?.y ?? 0, crag?.z ?? 0, now);
        n.cragBody.frequency.setTargetAtTime(392.0 + closeness * 32, now, 0.3);
        n.cragMid.frequency.setTargetAtTime(587.33 + closeness * 48, now, 0.3);
        n.cragFilter.frequency.setTargetAtTime(980 + closeness * 340, now, 0.3);
      }
      n.cragBus.gain.setTargetAtTime(target, now, 0.12);
      this.cragHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Amber Cairn hum: a warm glassy chime shimmer for the stacked slabs
    // on the eastern shoulder of the road. Distance-attenuated from the cairn
    // (like the crag) and faded by spaceMix, so the cairn never intrudes over an
    // orbiting flight. Always on while the player is near — derived, never stored.
    if (n.cairnBus) {
      const cairnActive = cairn?.active === true && !this.disabled;
      const d = Number.isFinite(cairn?.dist) ? cairn.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = cairnActive ? closeness * 0.055 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.cairnPanner, cairn?.x ?? 0, cairn?.y ?? 0, cairn?.z ?? 0, now);
        n.cairnBody.frequency.setTargetAtTime(659.25 + closeness * 40, now, 0.3);
        n.cairnMid.frequency.setTargetAtTime(987.77 + closeness * 60, now, 0.3);
        n.cairnFilter.frequency.setTargetAtTime(740 + closeness * 320, now, 0.3);
      }
      n.cairnBus.gain.setTargetAtTime(target, now, 0.12);
      this.cairnHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Sundial hum: a thin, steady instrument shimmer for the dial on the
    // Signal Ridge. Distance-attenuated from the dial and faded by spaceMix, so
    // the ridge reads as a clock for the whole approach. Always on while the
    // player is near — derived, never stored.
    if (n.dialBus) {
      const dialActive = dial?.active === true && !this.disabled;
      const d = Number.isFinite(dial?.dist) ? dial.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = dialActive ? closeness * 0.052 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.dialPanner, dial?.x ?? 0, dial?.y ?? 0, dial?.z ?? 0, now);
        n.dialBody.frequency.setTargetAtTime(196.0 + closeness * 24, now, 0.3);
        n.dialMid.frequency.setTargetAtTime(293.66 + closeness * 36, now, 0.3);
        n.dialFilter.frequency.setTargetAtTime(560 + closeness * 260, now, 0.3);
      }
      n.dialBus.gain.setTargetAtTime(target, now, 0.12);
      this.dialHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Gale Horn hum: a wide airy swell for the standing horn on the far
    // western plains. Distance-attenuated from the horn (like the vane and the
    // dial) and faded by spaceMix, so the horn never intrudes over an orbiting
    // flight. Always on while the player is near — derived, never stored.
    if (n.hornBus) {
      const hornActive = horn?.active === true && !this.disabled;
      const d = Number.isFinite(horn?.dist) ? horn.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = hornActive ? closeness * 0.075 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.hornPanner, horn?.x ?? 0, horn?.y ?? 0, horn?.z ?? 0, now);
        n.hornBody.frequency.setTargetAtTime(131.0 + closeness * 18, now, 0.3);
        n.hornMid.frequency.setTargetAtTime(196.0 + closeness * 24, now, 0.3);
        n.hornFilter.frequency.setTargetAtTime(520 + closeness * 220, now, 0.3);
      }
      n.hornBus.gain.setTargetAtTime(target, now, 0.12);
      this.hornHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Windharp hum: a soft stacked-reed drone for the lyre on the far
    // northwest rim. Distance-attenuated from the harp (like the horn) and
    // faded by spaceMix, so the harp never intrudes over an orbiting flight.
    // The reeds bow and sing louder as the Gale Horn's gust sweeps the rim, so
    // the hum swells with the wind itself — the one landmark that is played
    // by the gale. Always on while the player is near — derived, never stored.
    if (n.harpBus) {
      const harpActive = harp?.active === true && !this.disabled;
      const d = Number.isFinite(harp?.dist) ? harp.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const swell = clamp(harp?.swell ?? 0, 0, 1.5);
      const target = harpActive ? closeness * 0.06 * (1 - clamp(spaceMix, 0, 1)) * (1 + Math.min(swell, 1) * 0.85) : 0;
      if (target > 0.0005) {
        setNodePos(n.harpPanner, harp?.x ?? 0, harp?.y ?? 0, harp?.z ?? 0, now);
        n.harpBody.frequency.setTargetAtTime(261.63 + closeness * 26 + Math.min(swell, 1) * 38, now, 0.3);
        n.harpMid.frequency.setTargetAtTime(329.63 + closeness * 40 + Math.min(swell, 1) * 54, now, 0.3);
        n.harpFilter.frequency.setTargetAtTime(1180 + closeness * 420 + Math.min(swell, 1) * 380, now, 0.3);
      }
      n.harpBus.gain.setTargetAtTime(target, now, 0.12);
      this.harpHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Dust Bell hum: a low dusty drone for the basin on the open western
    // plains. Distance-attenuated from the basin (like the well and the crag)
    // and faded by spaceMix, so the basin never intrudes over an orbiting
    // flight. Always on while the player is near — derived, never stored.
    if (n.bellBus) {
      const bellActive = bell?.active === true && !this.disabled;
      const d = Number.isFinite(bell?.dist) ? bell.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = bellActive ? closeness * 0.052 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.bellPanner, bell?.x ?? 0, bell?.y ?? 0, bell?.z ?? 0, now);
        n.bellBody.frequency.setTargetAtTime(98.0 + closeness * 22, now, 0.3);
        n.bellMid.frequency.setTargetAtTime(164.81 + closeness * 46, now, 0.3);
        n.bellFilter.frequency.setTargetAtTime(420 + closeness * 190, now, 0.3);
      }
      n.bellBus.gain.setTargetAtTime(target, now, 0.12);
      this.bellHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Hearth hum: a low warm drone for the fire ring on the open western
    // plains. Distance-attenuated from the hearth (like the bell and the
    // well) and faded by spaceMix, so the fire never intrudes over an
    // orbiting flight. Always on while the player is near — derived, never
    // stored.
    if (n.hearthBus) {
      const hearthActive = hearth?.active === true && !this.disabled;
      const d = Number.isFinite(hearth?.dist) ? hearth.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = hearthActive ? closeness * 0.055 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.hearthPanner, hearth?.x ?? 0, hearth?.y ?? 0, hearth?.z ?? 0, now);
        n.hearthBody.frequency.setTargetAtTime(87.31 + closeness * 20, now, 0.3);
        n.hearthMid.frequency.setTargetAtTime(130.81 + closeness * 30, now, 0.3);
        n.hearthFilter.frequency.setTargetAtTime(460 + closeness * 210, now, 0.3);
      }
      n.hearthBus.gain.setTargetAtTime(target, now, 0.12);
      this.hearthHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Sunstalk hum: a soft high shimmer for the bloom on the open western
    // plains. Distance-attenuated from the stalk (like the bell and the
    // hearth) and faded by spaceMix, so the bloom never intrudes over an
    // orbiting flight. Always on while the player is near — derived, never
    // stored.
    if (n.sunstalkBus) {
      const sunstalkActive = sunstalk?.active === true && !this.disabled;
      const d = Number.isFinite(sunstalk?.dist) ? sunstalk.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = sunstalkActive ? closeness * 0.055 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.sunstalkPanner, sunstalk?.x ?? 0, sunstalk?.y ?? 0, sunstalk?.z ?? 0, now);
        n.sunstalkBody.frequency.setTargetAtTime(349.23 + closeness * 24, now, 0.3);
        n.sunstalkMid.frequency.setTargetAtTime(523.25 + closeness * 40, now, 0.3);
        n.sunstalkFilter.frequency.setTargetAtTime(780 + closeness * 320, now, 0.3);
      }
      n.sunstalkBus.gain.setTargetAtTime(target, now, 0.12);
      this.sunstalkHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Survey Kite hum: a soft rising whistle for the kite on the open
    // western plains. Distance-attenuated from the mast (like the vane) and
    // faded by spaceMix, so the kite never intrudes over an orbiting flight.
    // Swells a touch as the wind drift rises, so the whistle lifts with the
    // gale. Always on while the player is near — derived, never stored.
    if (n.kiteBus) {
      const kiteActive = kite?.active === true && !this.disabled;
      const d = Number.isFinite(kite?.dist) ? kite.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const swell = clamp(kite?.swell ?? 0, 0, 1.5);
      const target = kiteActive ? closeness * (0.042 + Math.min(swell, 1) * 0.028) * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.kitePanner, kite?.x ?? 0, kite?.y ?? 0, kite?.z ?? 0, now);
        n.kiteBody.frequency.setTargetAtTime(1174.66 + closeness * 60 + Math.min(swell, 1) * 90, now, 0.30);
        n.kiteMid.frequency.setTargetAtTime(1568.0 + closeness * 72, now, 0.30);
        n.kiteFilter.frequency.setTargetAtTime(1560 + closeness * 520 + Math.min(swell, 1) * 380, now, 0.30);
      }
      n.kiteBus.gain.setTargetAtTime(target, now, 0.12);
      this.kiteHum = target > 0.0005 ? { gain: target, dist: d, active: true, swell: swell } : null;
    }

    // --- Starwell hum: a soft high starlight shimmer for the celestial
    // basin on the open western plains. Distance-attenuated from the well
    // (like the kite) and faded by spaceMix, so the well never intrudes over
    // an orbiting flight. Always on while the player is near — derived, never
    // stored.
    if (n.starwellBus) {
      const starwellActive = starwell?.active === true && !this.disabled;
      const d = Number.isFinite(starwell?.dist) ? starwell.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = starwellActive ? closeness * 0.062 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.starwellPanner, starwell?.x ?? 0, starwell?.y ?? 0, starwell?.z ?? 0, now);
        n.starwellBody.frequency.setTargetAtTime(1318.51 + closeness * 58, now, 0.30);
        n.starwellMid.frequency.setTargetAtTime(1975.5 + closeness * 74, now, 0.30);
        n.starwellFilter.frequency.setTargetAtTime(1080 + closeness * 380, now, 0.30);
      }
      n.starwellBus.gain.setTargetAtTime(target, now, 0.12);
      this.starwellHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Hourglass hum: a warm low instrument shimmer for the measuring
    // instrument on the open western plains. Distance-attenuated from the
    // instrument (like the kite) and faded by spaceMix, so the glass never
    // intrudes over an orbiting flight. Always on while the player is near —
    // derived, never stored.
    if (n.hourBus) {
      const hourActive = hourglass?.active === true && !this.disabled;
      const d = Number.isFinite(hourglass?.dist) ? hourglass.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = hourActive ? closeness * 0.058 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.hourPanner, hourglass?.x ?? 0, hourglass?.y ?? 0, hourglass?.z ?? 0, now);
        n.hourBody.frequency.setTargetAtTime(659.25 + closeness * 52, now, 0.30);
        n.hourMid.frequency.setTargetAtTime(987.77 + closeness * 62, now, 0.30);
        n.hourFilter.frequency.setTargetAtTime(720 + closeness * 380, now, 0.30);
      }
      n.hourBus.gain.setTargetAtTime(target, now, 0.12);
      this.hourglassHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Sage Tree hum: a soft woody shimmer for the lone tall tree on the
    // open western plains. Distance-attenuated from the crown and faded by
    // spaceMix, so the tree never intrudes over an orbiting flight. Always on
    // while the player is near — derived, never stored.
    if (n.sageBus) {
      const sageActive = sagetree?.active === true && !this.disabled;
      const d = Number.isFinite(sagetree?.dist) ? sagetree.dist : Infinity;
      const closeness = clamp(1 - d / 52, 0, 1);
      const target = sageActive ? closeness * 0.055 * (1 - clamp(spaceMix, 0, 1)) : 0;
      if (target > 0.0005) {
        setNodePos(n.sagePanner, sagetree?.x ?? 0, sagetree?.y ?? 0, sagetree?.z ?? 0, now);
        n.sageBody.frequency.setTargetAtTime(196.0 + closeness * 38, now, 0.30);
        n.sageMid.frequency.setTargetAtTime(392.0 + closeness * 52, now, 0.30);
        n.sageFilter.frequency.setTargetAtTime(640 + closeness * 300, now, 0.30);
      }
      n.sageBus.gain.setTargetAtTime(target, now, 0.12);
      this.sagetreeHum = target > 0.0005 ? { gain: target, dist: d, active: true } : null;
    }

    // --- Orbital ambience: a low breathing star-drone that fades in with
    // depth into Serath's orbit, plus sparse distant relay pings like a far
    // survey station answering in the dark. Unlike the cabin hum (an interior)
    // and the wind bed (the atmosphere), this is the sound of deep space. It
    // plays at full weight in the open outside view, but thins to a quiet
    // presence in the cockpit — the vacuum read as a thin presence beyond the
    // canopy, never a doubling of the interior hum.
    if (n.orbitBus) {
      const orbitalness = clamp((spaceMix - 0.42) / 0.5, 0, 1);
      const ease = orbitalness * orbitalness * (3 - 2 * orbitalness);
      const flyingCockpit = Boolean(shuttle && !shuttle.landed && shuttle.cockpit);
      const target = ease * (flyingCockpit ? 0.14 : 0.34);
      n.orbitBus.gain.setTargetAtTime(target, now, 0.22);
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
