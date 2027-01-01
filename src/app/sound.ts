import type { Sound as TableSound } from '../scene/stage.ts';

export type Cue = TableSound | 'win' | 'blackjack' | 'lose' | 'push';

/** Every sound is synthesized here: short, dry and quiet, with a hint of room. */
export class Sounds {
  enabled = true;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private room!: GainNode;
  private noise!: AudioBuffer;
  private level = 0.7;
  private readonly lastPlayed = new Map<Cue, number>();

  set volume(v: number) {
    this.level = v;
    if (this.ctx) this.out.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.02);
  }

  /** Browsers only allow audio after the first tap or key press. */
  unlock(): void {
    if (!this.ctx) {
      if (!('AudioContext' in globalThis)) return;
      const ctx = (this.ctx = new AudioContext());
      this.out = ctx.createGain();
      this.out.gain.value = this.level ** 2;
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -12;
      limit.ratio.value = 6;
      this.out.connect(limit).connect(ctx.destination);

      const rate = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, rate, rate);
      const n = this.noise.getChannelData(0);
      for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

      const tail = ctx.createBuffer(2, rate * 0.55, rate);
      for (let c = 0; c < 2; c++) {
        const d = tail.getChannelData(c);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 5;
      }
      const verb = ctx.createConvolver();
      verb.buffer = tail;
      this.room = ctx.createGain();
      this.room.gain.value = 0.16;
      this.room.connect(verb).connect(this.out);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  play(cue: Cue): void {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running' || this.level === 0) return;
    const t = ctx.currentTime;
    // Skipped animation fires many cues at once; one is enough.
    if (t - (this.lastPlayed.get(cue) ?? -1) < 0.045) return;
    this.lastPlayed.set(cue, t);
    const vary = 0.94 + Math.random() * 0.12;
    switch (cue) {
      case 'card':
        this.hiss(t, 0.11, 2300 * vary, 1.1, 0.2, 0.045);
        this.hiss(t + 0.07, 0.035, 900 * vary, 0.8, 0.22, 0.002);
        return;
      case 'flip':
        this.hiss(t, 0.05, 3000 * vary, 1.4, 0.14, 0.02);
        this.hiss(t + 0.19, 0.045, 1200 * vary, 0.9, 0.26, 0.002);
        return;
      case 'chip':
        this.clink(t, vary, 0.11);
        return;
      case 'chips':
        for (let i = 0; i < 4; i++) this.clink(t + i * 0.042 + Math.random() * 0.014, 0.9 + Math.random() * 0.22, 0.085 - i * 0.012);
        return;
      case 'shuffle':
        for (let i = 0; i < 26; i++) this.hiss(t + i * 0.021, 0.022, (1700 + 40 * i) * vary, 1.2, 0.07 + 0.05 * Math.sin((i / 25) * Math.PI), 0.001);
        for (let i = 0; i < 3; i++) this.hiss(t + 0.72 + i * 0.12, 0.05, 700, 0.7, 0.2, 0.002);
        return;
      case 'tap':
        this.note(t, 128 * vary, 0.09, 0.2, 'sine');
        this.hiss(t, 0.02, 500, 0.7, 0.13, 0.001);
        return;
      case 'win':
        this.bell(t, 392, 0.1);
        this.bell(t + 0.1, 587.3, 0.1);
        return;
      case 'blackjack':
        [392, 493.9, 587.3, 784].forEach((f, i) => this.bell(t + i * 0.085, f, 0.1));
        return;
      case 'lose':
        this.bell(t, 220, 0.075);
        return;
      case 'push':
        this.bell(t, 329.6, 0.06);
        return;
    }
  }

  private send(node: AudioNode): void {
    node.connect(this.out);
    node.connect(this.room);
  }

  private hiss(at: number, length: number, freq: number, q: number, gain: number, attack: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = freq;
    band.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(band).connect(g);
    this.send(g);
    src.start(at, Math.random() * 0.8);
    src.stop(at + length + 0.02);
  }

  private note(at: number, freq: number, length: number, gain: number, type: OscillatorType): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(g);
    this.send(g);
    o.start(at);
    o.stop(at + length + 0.02);
  }

  /** Clay chips: three inharmonic partials that die almost at once. */
  private clink(at: number, pitch: number, gain: number): void {
    this.note(at, 2380 * pitch, 0.055, gain, 'sine');
    this.note(at, 3710 * pitch, 0.038, gain * 0.55, 'sine');
    this.note(at, 5290 * pitch, 0.022, gain * 0.3, 'sine');
    this.hiss(at, 0.012, 4200, 0.8, gain * 0.9, 0.001);
  }

  private bell(at: number, freq: number, gain: number): void {
    this.note(at, freq, 0.75, gain, 'sine');
    this.note(at, freq * 2, 0.35, gain * 0.28, 'sine');
    this.note(at, freq * 3.98, 0.12, gain * 0.12, 'sine');
  }
}
