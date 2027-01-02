import { describe, expect, it } from 'vitest';
import { strokeCoversFill } from './paint-order';

const BLUE = [0, 0, 255, 255];
const RED = [255, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];

describe('reading the painted sample', () => {
  it('finds the stroke over the fill when no pixel has the fill colour', () => {
    expect(strokeCoversFill(new Uint8ClampedArray([...BLUE, ...CLEAR, ...BLUE]))).toBe(true);
  });

  it('finds the fill on top when some of it shows', () => {
    expect(strokeCoversFill(new Uint8ClampedArray([...BLUE, ...RED, ...BLUE]))).toBe(false);
  });
});
