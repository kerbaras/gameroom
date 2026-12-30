import { describe, expect, it } from 'vitest';
import { bandDb, blowStrength, roomDb } from './mic';

const HZ_PER_BIN = 48_000 / 2048;
const spectrum = (dbAt: (hz: number) => number) => Float32Array.from({ length: 1024 }, (_, bin) => dbAt(bin * HZ_PER_BIN));

describe('hearing a blow', () => {
  it('measures the low rumble a breath makes and nothing above it', () => {
    expect(bandDb(spectrum((hz) => (hz < 700 ? -30 : -90)), HZ_PER_BIN)).toBeCloseTo(-30);
    expect(bandDb(spectrum((hz) => (hz < 700 ? -90 : -20)), HZ_PER_BIN)).toBeCloseTo(-90);
    expect(bandDb(spectrum(() => -Infinity), HZ_PER_BIN)).toBe(-100);
  });

  it('hears a voice, which is a few loud pitches, as much quieter than a breath as loud', () => {
    const breath = bandDb(spectrum(() => -30), HZ_PER_BIN);
    const voice = bandDb(spectrum((hz) => (Math.abs((hz % 200) - 100) > 80 ? -30 : -75)), HZ_PER_BIN);
    expect(breath - voice).toBeGreaterThan(25);
  });

  it('counts a blow only well over the noise of the room, up to full strength', () => {
    expect(blowStrength(-60, -62)).toBe(0);
    expect(blowStrength(-50, -62)).toBe(0);
    expect(blowStrength(-41, -62)).toBeCloseTo(0.5);
    expect(blowStrength(-20, -62)).toBe(1);
  });

  it('follows the room down at once and up slowly, so a long blow stays a blow', () => {
    let room = -40;
    for (let ms = 0; ms < 1_000; ms += 16) room = roomDb(room, -65, 16);
    expect(room).toBeLessThan(-63);
    for (let ms = 0; ms < 4_000; ms += 16) room = roomDb(room, -25, 16);
    expect(blowStrength(-25, room)).toBe(1);
  });

  it('does not take the silence a microphone starts with for the room', () => {
    // What the phone reads as it comes on: nothing, then the room filling in.
    const heard = [-100, -100, -97, -93, -91, -90];
    let room = -100;
    for (let ms = 0; ms < 6_000; ms += 16) room = roomDb(room, heard[ms / 16] ?? -90, 16, ms);
    expect(room).toBeCloseTo(-90, 0);
    // A gentle blow, 19 dB over the room, is still a gentle one.
    expect(blowStrength(-71, room)).toBeLessThan(0.5);
  });
});
