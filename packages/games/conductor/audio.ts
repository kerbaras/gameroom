import type { Instrument } from './song';

/**
 * The band's sound, synthesised in the browser: no samples to ship. Every voice is scheduled ahead on the audio
 * clock, so a note sounds exactly on its beat however busy the page is.
 */

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export class Band {
  readonly ctx: AudioContext;
  private readonly out: GainNode;
  private noise: AudioBuffer | null = null;

  constructor() {
    this.ctx = new AudioContext();
    const squash = this.ctx.createDynamicsCompressor();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.8;
    this.out.connect(squash).connect(this.ctx.destination);
  }

  /** A browser keeps a page silent until somebody has touched it. */
  get muted(): boolean {
    return this.ctx.state !== 'running';
  }

  /** Audio-clock time for a moment `ms` from now. */
  at(ms: number): number {
    return this.ctx.currentTime + Math.max(0, ms) / 1000;
  }

  close(): void {
    void this.ctx.close();
  }

  private env(when: number, peak: number, attack: number, decay: number): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    gain.connect(this.out);
    return gain;
  }

  private tone(type: OscillatorType, freq: number, when: number, length: number, to: AudioNode, vibrato = 0): OscillatorNode {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    if (vibrato) {
      const wobble = this.ctx.createOscillator();
      const depth = this.ctx.createGain();
      wobble.frequency.value = 5.5;
      depth.gain.value = freq * vibrato;
      wobble.connect(depth).connect(osc.frequency);
      wobble.start(when);
      wobble.stop(when + length);
    }
    osc.connect(to);
    osc.start(when);
    osc.stop(when + length);
    return osc;
  }

  private lowpass(freq: number, to: AudioNode): BiquadFilterNode {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    filter.connect(to);
    return filter;
  }

  private hiss(when: number, length: number, to: AudioNode): void {
    if (!this.noise) {
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      // A fixed sequence: noise does not need to be random, only rough.
      let seed = 22_222;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 16_807) % 2_147_483_647;
        data[i] = (seed / 2_147_483_647) * 2 - 1;
      }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.connect(to);
    src.start(when);
    src.stop(when + length);
  }

  /** One note of a player's instrument. */
  note(instrument: Instrument, midi: number, when: number): void {
    const f = hz(midi);
    switch (instrument) {
      case 'keys': {
        const gain = this.env(when, 0.32, 0.005, 0.5);
        this.tone('triangle', f, when, 0.6, gain);
        this.tone('sine', f * 2, when, 0.6, gain);
        break;
      }
      case 'guitar': {
        const gain = this.env(when, 0.26, 0.004, 0.4);
        const filter = this.lowpass(2_400, gain);
        filter.frequency.setValueAtTime(3_600, when);
        filter.frequency.exponentialRampToValueAtTime(700, when + 0.35);
        this.tone('sawtooth', f, when, 0.5, filter);
        break;
      }
      case 'bass': {
        const gain = this.env(when, 0.5, 0.006, 0.38);
        this.tone('triangle', f, when, 0.5, this.lowpass(700, gain));
        this.tone('sine', f, when, 0.5, gain);
        break;
      }
      case 'trumpet': {
        const gain = this.env(when, 0.2, 0.03, 0.3);
        const filter = this.lowpass(1_800, gain);
        filter.frequency.setValueAtTime(900, when);
        filter.frequency.linearRampToValueAtTime(2_600, when + 0.06);
        this.tone('sawtooth', f, when, 0.4, filter);
        this.tone('square', f, when, 0.4, filter);
        break;
      }
      case 'sax': {
        const gain = this.env(when, 0.24, 0.025, 0.34);
        this.tone('sawtooth', f, when, 0.45, this.lowpass(1_300, gain), 0.006);
        this.tone('square', f / 2, when, 0.45, this.lowpass(900, gain));
        break;
      }
      case 'violin': {
        const gain = this.env(when, 0.2, 0.05, 0.42);
        this.tone('sawtooth', f, when, 0.55, this.lowpass(3_000, gain), 0.008);
        break;
      }
      case 'drums': {
        // Even notes are the snare, odd ones a tom: the part alternates between them.
        if (midi % 2 === 0) {
          const crack = this.ctx.createBiquadFilter();
          crack.type = 'highpass';
          crack.frequency.value = 1_400;
          crack.connect(this.env(when, 0.5, 0.002, 0.16));
          this.hiss(when, 0.2, crack);
          this.tone('triangle', 190, when, 0.12, this.env(when, 0.4, 0.002, 0.09));
        } else {
          const osc = this.tone('sine', 220, when, 0.3, this.env(when, 0.6, 0.003, 0.24));
          osc.frequency.exponentialRampToValueAtTime(110, when + 0.2);
        }
        break;
      }
      case 'cowbell': {
        const ring = this.ctx.createBiquadFilter();
        ring.type = 'bandpass';
        ring.frequency.value = 800;
        ring.connect(this.env(when, 0.5, 0.002, 0.26));
        this.tone('square', 540, when, 0.3, ring);
        this.tone('square', 800, when, 0.3, ring);
        break;
      }
    }
  }

  kick(when: number): void {
    const osc = this.tone('sine', 140, when, 0.25, this.env(when, 0.7, 0.003, 0.2));
    osc.frequency.exponentialRampToValueAtTime(45, when + 0.16);
  }

  hat(when: number, loud = false): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7_000;
    filter.connect(this.env(when, loud ? 0.16 : 0.08, 0.002, 0.05));
    this.hiss(when, 0.08, filter);
  }

  /** The count-in: a stick click, higher on the last one. */
  click(when: number, last = false): void {
    this.tone('square', last ? 1_500 : 1_000, when, 0.06, this.env(when, 0.25, 0.002, 0.045));
  }

  /** A soft chord held for a bar under the band. */
  pad(notes: number[], when: number, length: number): void {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(0.045, when + 0.08);
    gain.gain.setValueAtTime(0.045, when + length - 0.12);
    gain.gain.linearRampToValueAtTime(0.0001, when + length);
    gain.connect(this.out);
    for (const note of notes) this.tone('triangle', hz(note - 12), when, length, gain);
  }

  /** The phone's own answer to a tap: a short tick, so a thumb feels it landed. */
  tick(good: boolean): void {
    const when = this.ctx.currentTime;
    this.tone(good ? 'triangle' : 'square', good ? 1_300 : 160, when, 0.06, this.env(when, good ? 0.3 : 0.12, 0.002, 0.045));
  }
}
