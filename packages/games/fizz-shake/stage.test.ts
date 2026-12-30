import { describe, expect, it } from 'vitest';
import { BOTTLE_FIZZ } from './logic';
import { plateChars, seatOf, track, type Seen } from './stage';

const START = 3_000;
const BELL = 28_000;
const round = { startsAt: START, endsAt: BELL };

describe('what the Fizz Shake TV knows', () => {
  it('takes a first view as old news: nothing in it just popped or grew', () => {
    expect(track({}, { p1: 85 }, 9_000).p1).toEqual({ fizz: 85, poppedAt: -Infinity, grewAt: -Infinity });
  });

  it('times a pop and any new fizz from the view that brought it', () => {
    let seen = track({}, { p1: 38 }, 4_000);
    seen = track(seen, { p1: 39 }, 4_100);
    expect(seen.p1).toEqual({ fizz: 39, poppedAt: -Infinity, grewAt: 4_100 });
    seen = track(seen, { p1: 41 }, 4_200);
    expect(seen.p1).toEqual({ fizz: 41, poppedAt: 4_200, grewAt: 4_200 });
    expect(track(seen, { p1: 41 }, 4_300)).toBe(seen);
  });
});

describe('how the Fizz Shake TV draws a player', () => {
  it('plays no pop for bottles that popped before it opened', () => {
    const fizz = 2 * BOTTLE_FIZZ + 5;
    const opened = track({}, { p1: fizz }, 10_000);
    expect(seatOf(fizz, opened.p1, { ...round, best: 2, t: 10_000 })).toMatchObject({ pops: 2, spent: false });
    const next = track(opened, { p1: 3 * BOTTLE_FIZZ }, 12_000);
    expect(seatOf(3 * BOTTLE_FIZZ, next.p1, { ...round, best: 3, t: 12_100 })).toMatchObject({ pops: 3, spent: true, action: 'cheer' });
  });

  it('keeps a slow tapper shaking between taps', () => {
    const tapped: Seen = { fizz: 5, poppedAt: -Infinity, grewAt: 10_000 };
    for (const t of [10_000, 10_500, 10_900]) expect(seatOf(5, tapped, { ...round, best: 0, t })).toMatchObject({ action: 'shake', pace: 'shaking' });
    expect(seatOf(5, tapped, { ...round, best: 0, t: 11_500 })).toMatchObject({ action: 'idle', pace: 'calm' });
  });

  it('waits a beat after the bell before anyone wins or loses, so a pop still on its way cannot turn a loser into a winner', () => {
    const still: Seen = { fizz: 0, poppedAt: -Infinity, grewAt: -Infinity };
    const [ahead, behind] = [3 * BOTTLE_FIZZ, 3 * BOTTLE_FIZZ - 1];
    expect(seatOf(ahead, still, { ...round, best: 3, t: BELL + 200 }).action).toBe('idle');
    expect(seatOf(behind, still, { ...round, best: 3, t: BELL + 200 }).action).toBe('idle');
    expect(seatOf(ahead, still, { ...round, best: 3, t: BELL + 700 }).action).toBe('win');
    expect(seatOf(behind, still, { ...round, best: 3, t: BELL + 700 }).action).toBe('lose');
  });

  it('still cheers a pop that lands just after the bell', () => {
    const late: Seen = { fizz: 3 * BOTTLE_FIZZ, poppedAt: BELL + 150, grewAt: BELL + 150 };
    expect(seatOf(3 * BOTTLE_FIZZ, late, { ...round, best: 3, t: BELL + 200 }).action).toBe('cheer');
  });
});


describe('a name plate', () => {
  it('counts the letters it has to fit, wide ones for more', () => {
    expect(plateChars('★ Bo')).toBeLessThan(plateChars('★ Valentina'));
    expect(plateChars('★ WWWWWW')).toBeGreaterThan(plateChars('★ Joaquin'));
    expect(plateChars('★ illill')).toBeLessThan(plateChars('★ Joaquin'));
  });
});

describe('a bottle that just popped', () => {
  const popped: Seen = { fizz: BOTTLE_FIZZ + 30, poppedAt: 10_000, grewAt: 10_300 };

  it('stays in hand and still while its player cheers, then the next one is shaken', () => {
    expect(seatOf(popped.fizz, popped, { ...round, best: 1, t: 10_300 })).toMatchObject({ action: 'cheer', pace: 'calm', spent: true });
    expect(seatOf(popped.fizz, popped, { ...round, best: 1, t: 10_900 })).toMatchObject({ action: 'shake', pace: 'wild', spent: false });
  });
});
