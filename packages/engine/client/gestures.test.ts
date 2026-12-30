import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHAKE_MIN, strokesOf, swipeDir, watchShake, watchTilt } from './gestures';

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

describe('strokesOf', () => {
  /** How many strokes a finger that lands on the first of `path` and visits the rest makes. */
  const count = (path: [number, number][]) => {
    const stroke = strokesOf(...path[0]!);
    return path.slice(1).filter(([x, y]) => stroke(x, y)).length;
  };
  /** A finger rubbing up and down `px`, `strokes` times, reported every 10 px. */
  const rub = (strokes: number, px: number) => {
    const path: [number, number][] = [[100, 300]];
    for (let i = 0; i < strokes; i++) {
      for (let at = 10; at <= px; at += 10) path.push([100, 300 - (i % 2 ? px - at : at)]);
    }
    return path;
  };

  it('counts one stroke for a finger that moves a swipe\'s length one way, diagonal included', () => {
    expect(count([[0, 0], [20, 0]])).toBe(0);
    expect(count([[0, 0], [20, 0], [40, 0], [90, 0], [200, 0]])).toBe(1);
    expect(count([[0, 0], [22, 22]])).toBe(1);
  });

  it('counts every stroke of a finger that rubs back and forth without lifting', () => {
    expect(count(rub(12, 80))).toBe(12);
    expect(count(rub(5, 40))).toBe(5);
    // A thumb that lands in the middle of its rub never gets a swipe's length from where it landed.
    expect(count([[0, 0], [20, 0], [-20, 0], [20, 0], [-20, 0]])).toBe(3);
    expect(count([[0, 0], [10, 0], [20, 0], [10, 0], [0, 0], [-10, 0], [-20, 0], [-10, 0], [0, 0], [10, 0], [20, 0]])).toBe(2);
  });

  it('counts no stroke for a finger that trembles on its way', () => {
    expect(count([[0, 0], [50, 0], [44, 3], [52, 0], [47, 0], [90, 0]])).toBe(1);
    expect(count([[0, 0], [10, 0], [0, 0], [10, 0], [0, 0]])).toBe(0);
  });
});

describe('watchShake', () => {
  /** The jolts felt in two seconds of a phone swinging `swing` m/s² each way `perSecond` times a second, read `hz` times a second. */
  const jolts = (hz: number, perSecond: number, swing = 15) => {
    const sensors = new EventTarget();
    const felt: number[] = [];
    const stop = watchShake((force) => felt.push(force), sensors as unknown as Window);
    for (let at = 0; at <= 2000; at += 1000 / hz) {
      const event = Object.assign(new Event('devicemotion'), { accelerationIncludingGravity: { x: swing * Math.sin((2 * Math.PI * perSecond * at) / 1000), y: 0, z: 9.8 } });
      Object.defineProperty(event, 'timeStamp', { value: at });
      sensors.dispatchEvent(event);
    }
    stop();
    return felt;
  };

  /** What Fizz Shake makes of the jolts: one to three fizz each, by how hard. */
  const fizz = (felt: number[]) => felt.reduce((sum, force) => sum + Math.max(1, Math.min(3, Math.floor(force / SHAKE_MIN))), 0);

  it('feels the same shake whatever the sensor\'s rate', () => {
    for (const perSecond of [2.5, 4, 6]) {
      const counts = [30, 60, 100].map((hz) => fizz(jolts(hz, perSecond)));
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(25);
      expect(Math.max(...counts) / Math.min(...counts)).toBeLessThan(1.2);
      // Ten readings a second miss the hardest moments of a swing, never the swing.
      expect(fizz(jolts(10, perSecond))).toBeGreaterThanOrEqual(Math.max(...counts) / 2.5);
    }
  });

  it('feels a shake as hard as it is, at any rate', () => {
    for (const hz of [30, 60, 100]) {
      expect(Math.max(...jolts(hz, 4))).toBeGreaterThan(27);
      expect(Math.max(...jolts(hz, 4))).toBeLessThanOrEqual(30);
    }
  });

  it('feels nothing in a phone that is still, carried or only tipped over slowly', () => {
    expect(jolts(60, 4, 0)).toEqual([]);
    expect(jolts(60, 4, 3)).toEqual([]);
    expect(jolts(60, 0.2, 9.8)).toEqual([]);
  });

  it('counts ten jolts a second at most', () => {
    for (const hz of [10, 60, 100]) expect(jolts(hz, 8, 40).length).toBeLessThanOrEqual(21);
  });
});
