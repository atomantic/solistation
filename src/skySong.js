// The music of a ride on the Leviathan: a slow chord bed and a rising harp line
// over the crystal scale, played note by note through the ordinary cue path.
const BEAT = 0.44;
const CHORDS = [ // bass, then the harp's five notes
  [87.31, 349.23, 440.0, 523.25, 659.25, 783.99],
  [65.41, 329.63, 392.0, 523.25, 587.33, 783.99],
  [73.42, 293.66, 440.0, 523.25, 698.46, 880.0],
  [98.0, 392.0, 493.88, 587.33, 783.99, 987.77],
];
const LINE = [0, 2, 1, 3, 2, 4, 3, 1, 0, 2, 4, 3, 1, 3, 2, -1];

export class SkySong {
  constructor(play) { this.play = play; this.stop(); }

  stop() { this.beat = 0; this.wait = 1.2; this.level = 0; }

  // `level` is 0 when she is away, about half as she circles and 1 on her back.
  update(dt, level) {
    this.level += (level - this.level) * Math.min(1, dt * 0.6);
    if (level === 0) { if (this.level < 0.03) this.stop(); return; }
    if ((this.wait -= dt) > 0) return;
    this.wait += BEAT;
    const n = this.beat++, bar = CHORDS[Math.floor(n / 16) % CHORDS.length], k = LINE[n % 16];
    if (n % 16 === 0) {
      for (const f of [bar[0], bar[1] / 2, bar[3] / 2, bar[2]]) this.play('songPad', { freq: f, gain: 0.55 * this.level });
    }
    // The harp waits until she is ridden, then climbs an octave every other pass.
    if (k >= 0 && this.level > 0.6) this.play('songNote', { freq: bar[1 + k] * (Math.floor(n / 32) % 2 && k > 2 ? 2 : 1), gain: 0.5 * this.level * (n % 4 ? 0.7 : 1) });
  }
}
