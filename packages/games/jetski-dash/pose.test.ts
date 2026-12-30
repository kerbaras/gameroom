import { describe, expect, it } from 'vitest';
import { clips, duration, frameAt } from '@tapup/engine/avatar';
import { SPIN_MS, type Rider } from './logic';
import { riderPose } from './pose';

const rider = (over: Partial<Rider> = {}): Rider => ({ x: 0.5, aside: 0, v: 0, steer: 0, heard: 0, d: 5_000, next: 0, spinUntil: -1, hits: 0, ...over });

describe('how a rider is posed', () => {
  it('plays the hit from its first frame at the moment of the hit, whatever the clock says', () => {
    for (const now of [0, 1_234, 98_765, 1_700_000_000_000]) {
      const hit = rider({ spinUntil: 10_000 + SPIN_MS });
      const frames = [0, 60, 150, 250, 350].map((since) => riderPose(hit, 10_000 + since, now, null).pose);
      expect(frames).toEqual([0, 60, 150, 250, 350].map((since) => frameAt(clips.hit, since)));
      expect(frames[0]).toBe(0);
      expect(new Set(frames).size).toBeGreaterThan(3);
    }
  });

  it('fits the whole spin inside the hit clip', () => {
    expect(duration(clips.hit)).toBeGreaterThanOrEqual(SPIN_MS);
    expect(riderPose(rider({ spinUntil: 400 }), 399, 0, null).action).toBe('hit');
    expect(riderPose(rider({ spinUntil: 400 }), 400, 0, null).action).toBe('walkBack');
  });

  it('only whoever won waves over the line; the rest turn round and stand', () => {
    const final = { a: 1453.2, b: 1453.2, c: 1440 };
    const over = rider({ d: 60_000 });
    expect(riderPose(over, 50_000, 0, { final, id: 'a', runMs: 50_000 })).toMatchObject({ action: 'win', turn: 'front' });
    expect(riderPose(over, 50_000, 0, { final, id: 'b', runMs: 50_000 })).toMatchObject({ action: 'win', turn: 'front' });
    expect(riderPose(over, 50_000, 0, { final, id: 'c', runMs: 50_000 })).toMatchObject({ action: 'idle', turn: 'front' });
    // Still short of the line, a rider rides on.
    expect(riderPose(rider({ d: 49_000 }), 50_000, 0, { final, id: 'c', runMs: 50_000 })).toMatchObject({ action: 'walkBack', turn: 'back' });
  });
});
