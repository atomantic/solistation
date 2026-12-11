// "Slipstream" — 120 bpm, one eight-bar loop. Schedule in short phrases so
// retry and pause don't leave a song's worth of live oscillators behind.
import { rng } from './util.js';

const chords = [
  [38, 57, 60, 64, 65], [34, 53, 57, 60, 62],
  [41, 57, 60, 64, 67], [36, 55, 60, 62, 64],
  [38, 57, 60, 64, 65], [34, 53, 57, 60, 62],
  [33, 52, 55, 60, 64], [36, 55, 60, 62, 64],
];
const hz = note => 440 * 2 ** ((note - 69) / 12);

export function instrument(ctx, bus) {
  const r = rng(544);
  const hiss = ctx.createBuffer(1, Math.floor(ctx.sampleRate * .35), ctx.sampleRate);
  const samples = hiss.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = r.range(-1, 1);

  function voice(source, time, duration, gain, attack, pan) {
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(gain, time + attack);
    env.gain.exponentialRampToValueAtTime(.0001, time + duration);
    const stereo = ctx.createStereoPanner();
    stereo.pan.value = pan;
    source.connect(env).connect(stereo).connect(bus);
    source.start(time);
    source.stop(time + duration);
  }
  function tone(time, pitch, length, gain, type = 'sine', pan = 0, attack = .005, end = 0) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(pitch, time);
    if (end) osc.frequency.exponentialRampToValueAtTime(end, time + .07);
    voice(osc, time, length, gain, attack, pan);
  }
  function noise(time, length, gain, rate = 1) {
    const src = ctx.createBufferSource();
    src.buffer = hiss;
    src.loop = true;
    src.playbackRate.value = rate;
    voice(src, time, length, gain, .002, 0);
  }

  function beat(time, index) {
    const bar = Math.floor(index / 4) % chords.length;
    const chord = chords[bar];
    const step = index % 4;
    // Kick pitch sweep, snare and offbeat hats.
    tone(time, 155, .57, .65, 'sine', 0, .002, 48);
    if (step % 2) {
      noise(time, .33, .22);
      tone(time, 210, .19, .19, 'triangle', 0, .002, 134);
    }
    noise(time + .25, .14, .066);
    noise(time + .376, .051, .039);
    for (const offset of [.09, .25, .375]) {
      const f = hz(chord[0] + (offset > .3 && step === 3 ? 12 : 0));
      tone(time + offset, f, .43, .22, 'triangle');
      tone(time + offset, 2 * f, .19, .08);
    }
    for (const note of chord.slice(1)) {
      tone(time, hz(note), .91, .043, 'triangle', -.52, .14);
      tone(time, hz(note) * 1.004, .91, .04, 'triangle', .52, .14);
    }
    // Glass arpeggio with a dotted-eighth stereo echo.
    for (let i = 0; i < 4; i++) {
      const n = [1, 3, 2, 4, 3, 2, 4, 2][(step % 2) * 4 + i];
      const f = hz(chord[n] + (bar >= 4 || i === 0 ? 12 : 0));
      const t = time + i / 8;
      tone(t, f, .49, i ? .062 : .108, 'triangle', i % 2 ? .35 : -.35);
      tone(t + .375, f, .58, .03, 'sine', i % 2 ? -.65 : .65);
    }
  }
  return { beat, tone, noise };
}

export class FlightScore {
  constructor(sound) { this.sound = sound; }

  update(on) {
    const { ctx, master, musicEnabled, muted } = this.sound;
    if (!on || !ctx || ctx.state !== 'running' || !musicEnabled || muted) {
      if (this.bus) {
        this.bus.gain.setTargetAtTime(0, ctx.currentTime, .03);
        this.bus = null;
        this.synth = null;
      }
      return;
    }
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = .35;
      this.bus.connect(master);
      this.synth = instrument(ctx, this.bus);
      this.next = ctx.currentTime + .03;
      this.index = 0;
    }
    if (this.next < ctx.currentTime + .15) {
      this.next = Math.max(this.next, ctx.currentTime);
      this.synth.beat(this.next, this.index++);
      this.next += .5;
    }
  }
}
