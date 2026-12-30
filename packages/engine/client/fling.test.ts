import { describe, expect, it } from 'vitest';
import { readFlick, readSwing } from './fling';

describe('fling', () => {
  const swing = (dps: number, twist = 0) =>
    Array.from({ length: 20 }, (_, i) => ({ t: 1_000 + i * 16, pitch: dps, roll: twist, yaw: 0 }));

  it('reads a harder swing as a faster ball, and no swing as no throw', () => {
    const soft = readSwing(swing(250), 1_320)!;
    const hard = readSwing(swing(700), 1_320)!;
    expect(hard.power).toBeGreaterThan(soft.power);
    expect(readSwing(swing(1_500), 1_320)!.power).toBe(1);
    expect(readSwing(swing(40), 1_320)).toBeNull();
    expect(readSwing([], 1_320)).toBeNull();
    // A swing that ended long before the release is not this throw.
    expect(readSwing(swing(700), 5_000)).toBeNull();
  });

  it('reads a twist of the wrist as aim, one way or the other', () => {
    expect(readSwing(swing(500), 1_320)!.aim).toBe(0);
    expect(readSwing(swing(500, 120), 1_320)!.aim).toBeGreaterThan(0);
    expect(readSwing(swing(500, -120), 1_320)!.aim).toBeCloseTo(-readSwing(swing(500, 120), 1_320)!.aim);
  });

  it('reads a flick up the screen: faster is harder, slanted is aimed', () => {
    const flick = (ms: number, dx = 0) => [
      { t: 0, x: 200, y: 600 },
      { t: ms / 2, x: 200 + dx / 2, y: 450 },
      { t: ms, x: 200 + dx, y: 300 },
    ];
    expect(readFlick(flick(80), 800)!.power).toBeGreaterThan(readFlick(flick(400), 800)!.power);
    expect(readFlick(flick(100), 800)!.aim).toBe(0);
    expect(readFlick(flick(100, 60), 800)!.aim).toBeGreaterThan(0);
    expect(readFlick(flick(100, -60), 800)!.aim).toBeLessThan(0);
    // A tap, or a drag down, is not a throw.
    expect(readFlick([{ t: 0, x: 200, y: 600 }, { t: 50, x: 200, y: 590 }], 800)).toBeNull();
    expect(readFlick([{ t: 0, x: 200, y: 300 }, { t: 50, x: 200, y: 600 }], 800)).toBeNull();
  });
});
