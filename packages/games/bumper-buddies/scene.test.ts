import { describe, expect, it, vi } from 'vitest';

describe('where a dunked buddy swims', () => {
  it('is clear of the score chips above and of who won below, whichever way it left', async () => {
    vi.stubGlobal('Image', class {});
    const { FALL_MS, SWIM, afloat } = await import('./scene');
    for (const rim of [1, 0.7, 0.45]) {
      for (let turn = 0; turn < 360; turn += 3) {
        const [x, y] = [Math.cos((turn * Math.PI) / 180) * rim, Math.sin((turn * Math.PI) / 180) * rim];
        const [, sy] = afloat(x, y, rim, FALL_MS);
        expect(sy, `rim ${rim}, ${turn}°`).toBeGreaterThanOrEqual(SWIM.top);
        expect(sy, `rim ${rim}, ${turn}°`).toBeLessThanOrEqual(SWIM.bottom);
      }
    }
  });

  it('gets there in one smooth move', async () => {
    vi.stubGlobal('Image', class {});
    const { FALL_MS, afloat } = await import('./scene');
    for (let turn = 0; turn < 360; turn += 3) {
      const [x, y] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
      let [px, py] = afloat(x, y, 1, 0);
      for (let age = 16; age <= FALL_MS; age += 16) {
        const [sx, sy] = afloat(x, y, 1, age);
        expect(Math.hypot(sx - px, sy - py), `${turn}°, ${age} ms`).toBeLessThan(20);
        [px, py] = [sx, sy];
      }
    }
  });
});
