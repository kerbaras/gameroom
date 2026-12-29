import { describe, expect, it } from 'vitest';
import { swipeDir } from './gestures';

describe('swipeDir', () => {
  it('reads a stroke along one axis once it is long enough', () => {
    expect(swipeDir(40, 0)).toBe('right');
    expect(swipeDir(-40, 6)).toBe('left');
    expect(swipeDir(5, -40)).toBe('up');
    expect(swipeDir(0, 40)).toBe('down');
    expect(swipeDir(20, 0)).toBeNull();
  });

  it('allows the lean of a thumb: up to half as far sideways as along', () => {
    expect(swipeDir(-20, -60)).toBe('up');
    expect(swipeDir(60, 28)).toBe('right');
  });

  it('reads no direction into a diagonal', () => {
    expect(swipeDir(-25, -30)).toBeNull();
    expect(swipeDir(40, -60)).toBeNull();
    expect(swipeDir(-70, -60)).toBeNull();
    expect(swipeDir(50, 50)).toBeNull();
  });
});
