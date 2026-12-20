// Pure-node tests for the lazy ambient voices in src/audio.js and
// src/ambientVoices.js, against a minimal recording Web Audio mock: idle
// beds stay bounded, every table voice engages and reports telemetry, and a
// silent voice stops and disconnects its nodes.
import assert from 'node:assert/strict';

function param(value) {
  return {
    value,
    last: undefined,
    setTargetAtTime(v) { this.last = v; },
    setValueAtTime(v) { this.last = v; },
    linearRampToValueAtTime(v) { this.last = v; },
    exponentialRampToValueAtTime(v) { this.last = v; },
    cancelScheduledValues() {},
    get eff() { return this.last ?? this.value; },
  };
}

class MockCtx {
  constructor() {
    this.nodes = [];
    this.currentTime = 1;
    this.sampleRate = 8000;
    this.state = 'running';
    this.destination = this._node('dest');
    this.listener = this._node('listener', ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']);
  }
  _node(kind, params = []) {
    const n = {
      kind,
      out: [],
      connect(d) { this.out.push(d); return d?.kind ? d : undefined; },
      disconnect() { this.out = []; this.disconnected = true; },
    };
    for (const p of params) n[p] = param(0);
    this.nodes.push(n);
    return n;
  }
  _source(kind, params) {
    const n = this._node(kind, params);
    n.start = () => { n.started = true; };
    n.stop = () => { n.stopped = true; };
    return n;
  }
  resume() { return Promise.resolve(); }
  suspend() { return Promise.resolve(); }
  createGain() { const n = this._node('gain', ['gain']); n.gain.value = 1; return n; }
  createOscillator() { return this._source('osc', ['frequency', 'detune']); }
  createBufferSource() { return this._source('buf', ['playbackRate', 'detune']); }
  createBiquadFilter() { return this._node('filter', ['frequency', 'Q', 'gain']); }
  createPanner() { return this._node('panner', ['positionX', 'positionY', 'positionZ']); }
  createConvolver() { return this._node('conv'); }
  createDynamicsCompressor() { return this._node('comp', ['threshold', 'knee', 'ratio', 'attack', 'release']); }
  createBuffer(ch, len, sr) {
    const data = Array.from({ length: ch }, () => new Float32Array(len));
    return { duration: len / sr, length: len, getChannelData: (i) => data[i] };
  }
  live(kind) { return this.nodes.filter((n) => n.kind === kind && n.started && !n.stopped).length; }
}

globalThis.window = { AudioContext: MockCtx };
const { Sound } = await import('../src/audio.js');
const { SKY_SHIMMER_DEFS, LANDMARK_HUM_DEFS, AMBIENT_VOICE_DEFS } = await import('../src/ambientVoices.js');
const { CUES } = await import('../src/cues.js');

const camera = { position: { y: 2 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
const fresh = () => {
  const s = new Sound();
  s.unlock();
  return s;
};
const everything = (active) => {
  const o = {};
  for (const d of SKY_SHIMMER_DEFS) o[d.id] = { active, fade: 0.8 };
  for (const d of LANDMARK_HUM_DEFS) o[d.id] = { active, x: 1, y: 2, z: 3, dist: 6, swell: 0.5, res: 0.7 };
  return o;
};

// --- tables ----------------------------------------------------------------
{
  const ids = AMBIENT_VOICE_DEFS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length, 'voice ids are unique');
  const hums = AMBIENT_VOICE_DEFS.map((d) => d.hum);
  assert.equal(new Set(hums).size, hums.length, 'telemetry fields are unique');
  const s = new Sound();
  for (const d of AMBIENT_VOICE_DEFS) {
    assert.ok(d.hum in s, `${d.hum} is declared on Sound`);
    assert.ok(d.voices.length >= 2 && d.filter && d.level > 0, `${d.id} has a filter, voices and level`);
    if (d.kind === 'landmark') assert.ok(d.panner && d.range > 0, `${d.id} is spatial with a range`);
    else assert.ok(!d.panner, `${d.id} is pan-free`);
  }
}

// --- idle unlock builds only the static beds ---------------------------------
{
  const s = fresh();
  s.update({ zone: 'bay', camera });
  const stats = s.ambientStats();
  assert.deepEqual(stats.voices, [], 'no lazy voice is built in the bay');
  assert.ok(stats.oscillators <= 20, `idle oscillators bounded (${stats.oscillators})`);
  assert.ok(stats.panners <= 2, `idle panners bounded (${stats.panners})`);
  assert.equal(s.ctx.live('osc'), stats.oscillators, 'ambientStats matches the live oscillators');
  assert.equal(s.ctx.nodes.filter((n) => n.kind === 'panner').length, 0, 'no HRTF panner exists yet');
}

// --- every table voice engages, reports telemetry and retires ----------------
{
  const s = fresh();
  const idleOsc = s.ambientStats().oscillators;
  s.update({ zone: 'outdoors', camera, ...everything(true) });
  const stats = s.ambientStats();
  assert.equal(stats.voices.length, AMBIENT_VOICE_DEFS.length, 'every engaged voice is built');
  assert.equal(stats.panners, LANDMARK_HUM_DEFS.length, 'one HRTF panner per landmark hum');
  for (const d of SKY_SHIMMER_DEFS) {
    const h = s[d.hum];
    assert.ok(h && h.active && h.gain > 0 && h.gain < 0.05 && h.fade === 0.8, `${d.hum} engages (${JSON.stringify(h)})`);
  }
  for (const d of LANDMARK_HUM_DEFS) {
    const h = s[d.hum];
    assert.ok(h && h.active && h.gain > 0 && h.dist === 6, `${d.hum} engages (${JSON.stringify(h)})`);
  }
  assert.equal(s.cavityHum.res, 0.7, 'cavity reports its resonance');
  assert.equal(s.kiteHum.swell, 0.5, 'kite reports its swell');
  const built = s.ctx.nodes.filter((n) => n.kind === 'panner');

  s.update({ zone: 'outdoors', camera, ...everything(false) });
  for (const d of AMBIENT_VOICE_DEFS) assert.equal(s[d.hum], null, `${d.hum} clears when inactive`);
  assert.equal(s.ambientStats().voices.length, AMBIENT_VOICE_DEFS.length, 'voices linger through their fade');

  s.ctx.currentTime += 3;
  s.update({ zone: 'outdoors', camera });
  assert.deepEqual(s.ambientStats().voices, [], 'silent voices retire after the grace period');
  assert.equal(s.ctx.live('osc'), idleOsc, 'retired voices stop every oscillator');
  assert.ok(built.every((p) => p.disconnected), 'retired voices disconnect their panners');
}

// --- named params, `landmarks` and `sky` maps are equivalent ------------------
{
  const a = fresh();
  const b = fresh();
  a.update({ zone: 'outdoors', camera, horn: { active: true, dist: 10 }, frost: { active: true, fade: 0.5 } });
  b.update({ zone: 'outdoors', camera, landmarks: { horn: { active: true, dist: 10 } }, sky: { frost: { active: true, fade: 0.5 } } });
  assert.deepEqual(a.hornHum, b.hornHum, 'landmarks map drives the horn hum');
  assert.deepEqual(a.frostHum, b.frostHum, 'sky map drives the frost shimmer');
  assert.ok(a.hornHum && a.frostHum, 'both engage');
}

// --- fadeWorld fades live voices; they retire once the world stays quiet ------
{
  const s = fresh();
  s.update({ zone: 'outdoors', camera, gate: { active: true, dist: 4 } });
  const voice = s._voices.get('gate');
  s.fadeWorld();
  assert.equal(voice.bus.gain.eff, 0, 'fadeWorld fades the live voice');
  s.ctx.currentTime += 3;
  s.update({ zone: 'bay', camera });
  assert.ok(!s.ambientStats().voices.includes('gate'), 'faded voice retires');
}

// --- core drone and orbit hum are lazy too ------------------------------------
{
  const s = fresh();
  s.update({ zone: 'engineering', camera, aboard: true, coreMode: 'OVERDRIVE' });
  assert.ok(s.ambientStats().voices.includes('core'), 'core drone builds aboard');
  s.update({ zone: 'space', camera, spaceMix: 0.95 });
  assert.ok(s.ambientStats().voices.includes('orbit') && s.orbitHum, 'orbit hum builds in orbit');
}

// --- play() dispatches every cue through the CUES map -------------------------
{
  const names = Object.keys(CUES);
  assert.equal(names.length, 89, `all 89 cue names are mapped (${names.length})`);
  const s = fresh();
  for (const name of names) {
    for (const opts of [{}, { at: { x: 1, y: 0, z: 2 }, pitch: 1.1, freq: 440 }]) {
      const before = s.ctx.nodes.length;
      s.play(name, opts);
      assert.ok(s.ctx.nodes.length > before + (opts.at ? 1 : 0), `cue ${name} builds its nodes`);
    }
  }
  const before = s.ctx.nodes.length;
  s.play('no-such-cue', { at: { x: 0, y: 0, z: 0 } });
  const panner = s.ctx.nodes.at(-1);
  assert.equal(s.ctx.nodes.length, before + 1, 'an unknown cue builds only its panner');
  assert.ok(panner.kind === 'panner' && panner.disconnected, 'and disconnects it');
  s.play('toString');
  assert.equal(s.ctx.nodes.length, before + 1, 'inherited names are not cues');
}

console.log('audio: all ambient voice and cue tests passed');
