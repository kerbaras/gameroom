import { describe, expect, it } from 'vitest';
import { paceOf, type Pace, type Sample } from './pace';

/** Plays gains of `grams` every `every` ms for `ms`, seen on every TV frame, and returns the pace of each frame. */
function paces(grams: number, every: number, ms: number): Pace[] {
  const seen: Sample[] = [];
  const drawn: Pace[] = [];
  for (let t = 0; t < ms; t += 16) {
    seen.push({ t, butter: { p1: Math.floor(t / every) * grams } });
    drawn.push(paceOf(seen.filter((s) => t - s.t <= 700), 'p1', drawn.at(-1) ?? 'calm'));
  }
  return drawn;
}
const switches = (drawn: Pace[]) => drawn.filter((pace, i) => i > 0 && pace !== drawn[i - 1]).length;

describe('the pace a churn is drawn at', () => {
  it('settles for someone who shakes steadily near the wild rate', () => {
    // Jolts of 3 g, five and four times a second: 15 and 13 g/s, on either side of the line.
    for (const every of [200, 230]) expect(switches(paces(3, every, 18_000))).toBeLessThanOrEqual(3);
  });

  it('goes wild for a hard shake and not for tapping', () => {
    expect(paces(3, 100, 3_000).at(-1)).toBe('wild');
    expect(paces(1, 150, 3_000)).not.toContain('wild');
  });

  it('stops soon after the hand does, but not between two batches of a slow link', () => {
    const tap = paces(1, 1_000, 1_990).filter((pace) => pace !== 'calm').length * 16;
    expect(tap).toBeGreaterThan(300);
    expect(tap).toBeLessThan(450);
    expect(paces(1, 350, 5_000).slice(30)).not.toContain('calm');
  });
});
