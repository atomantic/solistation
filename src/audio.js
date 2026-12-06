import { clamp, lerp, rng } from './util.js';

const STATION_ZONES = {
  bay: { freq: 340, buzz: 0.011, level: 0.55 },
  hallway: { freq: 620, buzz: 0.018, level: 0.62 },
  pod: { freq: 210, buzz: 0.005, level: 0.42 },
  airlock: { freq: 260, buzz: 0.008, level: 0.48 },
};

const FADE_SEC = 0.5;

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
    this.unlocked = false;
    this.disabled = false;
    this._warned = false;
    this._lastTime = 0;
    this._lastLanded = null;
    this._bedMix = { station: 0, wind: 0, cabin: 0 };
    this._noise = null;
    this._nodes = null;

    if (typeof document !== 'undefined') {
      this._onVisibility = () => this._syncContextState();
      document.addEventListener('visibilitychange', this._onVisibility);
    }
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
      this._noise = {
        white: makeNoiseBuffer(ctx, 4, 'white', 505),
        pink: makeNoiseBuffer(ctx, 4, 'pink', 909),
      };
      this._nodes = this._buildGraph(ctx, master, this._noise);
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

  _buildGraph(ctx, master, noise) {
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

    return {
      stationBus, stationFilter, stBuzzGain,
      windBus, windFilter,
      cabinBus,
      roverBus, roverFilter, roverOsc1, roverOsc2, roverNoiseFilter,
      thrusterBus, thrusterLP, thrusterHP,
    };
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

  update({ zone = 'bay', camera, rover, shuttle, spaceMix = 0 } = {}) {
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
    const flying = Boolean(shuttle && !shuttle.landed && (zone === 'cockpit' || zone === 'space'));
    const targets = {
      station: inStation ? 1 : 0,
      wind: zone === 'outdoors' ? 1 : (flying ? (shuttle.cockpit ? 0.35 : 0.85) : 0),
      cabin: inCabin ? 1 : 0,
    };

    const step = dt / FADE_SEC;
    for (const key of ['station', 'wind', 'cabin']) {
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
  }

  play(name, { at, gain = 1 } = {}) {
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
      dest = panner;
    }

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

      src.connect(filt).connect(env).connect(dest);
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
      osc.connect(oEnv).connect(dest);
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
      src.connect(filt).connect(nEnv).connect(dest);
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
      osc.connect(oEnv).connect(dest);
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
      src.connect(filt).connect(nEnv).connect(dest);
      src.start(now, 1.1, 0.24);

      osc.onended = () => cleanup([osc, oEnv, src, filt, nEnv]);
    } else if (panner) {
      panner.disconnect();
    }
  }
}
