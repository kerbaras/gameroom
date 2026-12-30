import { describe, expect, it } from 'vitest';
import { clipFor, setOff, standing, TRAVEL_MS, whereIs } from './motion';

const A = { x: 100, y: 200 };
const B = { x: 170, y: 200 };
const C = { x: 240, y: 200 };

describe('thin ice on the TV', () => {
  it('travels a hop from the tile left to the tile landed on, instead of appearing there', () => {
    const s = standing({ n: 0, kind: 'none', dir: 'down' }, A, 1_000);
    setOff(s, { n: 1, kind: 'hop', dir: 'right' }, B, 5_000);
    expect(whereIs(s, 5_000)).toMatchObject({ ...A, done: 0 });
    const half = whereIs(s, 5_000 + TRAVEL_MS.hop / 2);
    expect(half.x).toBeGreaterThan(A.x);
    expect(half.x).toBeLessThan(B.x);
    expect(whereIs(s, 5_000 + TRAVEL_MS.hop)).toMatchObject({ ...B, done: 1 });
  });

  it('starts a shove that comes mid-hop from where the skater is in the air', () => {
    const s = standing({ n: 0, kind: 'none', dir: 'down' }, A, 1_000);
    setOff(s, { n: 1, kind: 'hop', dir: 'right' }, B, 5_000);
    const mid = whereIs(s, 5_100);
    setOff(s, { n: 2, kind: 'shoved', dir: 'right' }, C, 5_100);
    expect(whereIs(s, 5_100)).toMatchObject({ x: mid.x, y: mid.y, done: 0 });
  });

  it('does not let a skater shoved in on the last blow cheer on the way to the water', () => {
    const flying = { waiting: false, over: true, stomping: false, doomed: false, moving: true, kind: 'shoved', dir: 'left', shaky: false } as const;
    expect(clipFor({ ...flying, fell: true })).toBe('hit');
    expect(clipFor({ ...flying, fell: false, moving: false })).toBe('win');
  });
});
