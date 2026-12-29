import { afterEach, describe, expect, it, vi } from 'vitest';
import { swipeDir, watchTilt } from './gestures';

describe('swipeDir', () => {
  it('reads a stroke along one axis once it is long enough', () => {
    expect(swipeDir(40, 0)).toBe('right');
    expect(swipeDir(-40, 6)).toBe('left');
    expect(swipeDir(5, -40)).toBe('up');
    expect(swipeDir(0, 40)).toBe('down');
    expect(swipeDir(20, 0)).toBeNull();
  });

  it('allows the slant of a thumb that nobody is watching: up to 38 degrees off straight', () => {
    expect(swipeDir(-20, -60)).toBe('up');
    expect(swipeDir(60, 28)).toBe('right');
    expect(swipeDir(40, -60)).toBe('up');
    expect(swipeDir(-100, -75)).toBe('left');
  });

  it('reads no direction into a diagonal', () => {
    expect(swipeDir(-25, -30)).toBeNull();
    expect(swipeDir(-70, -60)).toBeNull();
    expect(swipeDir(50, 50)).toBeNull();
  });
});

describe('watchTilt', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** The phone's sensors, read while the browser has turned the page by `angle` degrees. */
  function phone(angle: number) {
    vi.stubGlobal('screen', { orientation: { angle } });
    const sensors = new EventTarget();
    const seen: { x: number; y: number }[] = [];
    const stop = watchTilt((tilt) => seen.push(tilt), sensors as unknown as Window);
    // beta: degrees the phone's top edge is raised. gamma: degrees its right edge is dropped.
    const read = (beta: number, gamma: number) => {
      sensors.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta, gamma }));
      return seen.at(-1)!;
    };
    return { read, seen, stop };
  }

  it('steers right when an upright phone drops its right edge', () => {
    const { read } = phone(0);
    read(40, 0);
    expect(read(40, 35)).toEqual({ x: 1, y: 0 });
    expect(read(40, -35)).toEqual({ x: -1, y: 0 });
    expect(read(75, 0)).toEqual({ x: 0, y: 1 });
  });

  // Top edge to the player's left: the edge now on the right is the phone's bottom edge.
  it('steers right when a phone on its left side drops the edge now on the right', () => {
    const { read } = phone(90);
    read(0, -40);
    expect(read(35, -40)).toEqual({ x: 1, y: 0 });
    expect(read(-35, -40)).toEqual({ x: -1, y: 0 });
    expect(read(0, -75)).toEqual({ x: 0, y: 1 });
  });

  // Top edge to the player's right: the edge now on the right is the phone's top edge.
  it('steers right when a phone on its right side drops the edge now on the right', () => {
    const { read } = phone(270);
    read(0, 40);
    expect(read(-35, 40)).toEqual({ x: 1, y: 0 });
    expect(read(35, 40)).toEqual({ x: -1, y: 0 });
    expect(read(0, 75)).toEqual({ x: 0, y: 1 });
  });

  it('steers right when an upside down phone drops the edge now on the right', () => {
    const { read } = phone(180);
    read(-40, 0);
    expect(read(-40, -35)).toEqual({ x: 1, y: 0 });
    expect(read(-75, 0)).toEqual({ x: 0, y: 1 });
  });

  it('reads the turn from the older window.orientation where screen.orientation is missing', () => {
    vi.stubGlobal('window', { orientation: -90 });
    const { read } = phone(0);
    vi.stubGlobal('screen', {});
    read(0, 40);
    expect(read(-35, 40)).toEqual({ x: 1, y: 0 });
  });

  it('takes a new resting pose when the phone is turned mid game', () => {
    const { read } = phone(0);
    read(40, 0);
    vi.stubGlobal('screen', { orientation: { angle: 90 } });
    expect(read(0, -40)).toEqual({ x: 0, y: 0 });
    expect(read(35, -40)).toEqual({ x: 1, y: 0 });
  });

  it('stops listening', () => {
    const { read, seen, stop } = phone(0);
    read(40, 0);
    stop();
    read(40, 35);
    expect(seen).toHaveLength(1);
  });
});
