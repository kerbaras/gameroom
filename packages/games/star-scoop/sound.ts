import type { Kind } from './logic';

/** Each kind's sound as notes: the wave, the pitch it starts and ends on (Hz), when it starts and how long it rings (s). */
const NOTES: Record<Kind, ReadonlyArray<readonly [wave: OscillatorType, from: number, to: number, at: number, length: number]>> = {
  star: [
    ['triangle', 1319, 1319, 0, 0.09],
    ['triangle', 1976, 1976, 0.07, 0.16],
  ],
  gold: [
    ['triangle', 1047, 1047, 0, 0.09],
    ['triangle', 1568, 1568, 0.07, 0.09],
    ['triangle', 2093, 2093, 0.14, 0.24],
  ],
  rock: [
    ['sawtooth', 140, 45, 0, 0.26],
    ['square', 90, 40, 0, 0.14],
  ],
};

let audio: AudioContext | null = null;

/** The sound of a ship touching a star, a gem or a rock, synthesised: no samples to ship. Silent where the browser holds audio back. */
export function playCatch(kind: Kind): void {
  try {
    const ctx = (audio ??= new AudioContext());
    if (ctx.state !== 'running') return void ctx.resume();
    for (const [wave, from, to, at, length] of NOTES[kind]) {
      const start = ctx.currentTime + at;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(to, start + length);
      gain.gain.setValueAtTime(kind === 'rock' ? 0.3 : 0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + length + 0.02);
    }
  } catch {
    // No audio on this screen: the effect and the points still show the catch.
  }
}
