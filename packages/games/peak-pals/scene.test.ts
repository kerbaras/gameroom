// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { slide } from './scene';

describe('a pal on the stage', () => {
  it('slides to where the server put it over 70 ms, from wherever it had got to', () => {
    const spot = slide(2, 5);
    expect(spot.at(1000)).toEqual([2, 5]);
    spot.send(3, 5, 1000);
    expect(spot.at(1035)).toEqual([2.5, 5]);
    // Sent on half way there: it goes on from the middle, not from where it started.
    spot.send(3.5, 6, 1035);
    expect(spot.at(1035)).toEqual([2.5, 5]);
    expect(spot.at(1070)).toEqual([3, 5.5]);
    expect(spot.at(2000)).toEqual([3.5, 6]);
  });

  it('is there at once when it was put back from the water', () => {
    const spot = slide(20, 11);
    spot.send(2, 5, 1000, true);
    expect(spot.at(1000)).toEqual([2, 5]);
  });

  it('keeps sliding when the same spot is sent again', () => {
    const spot = slide(0, 0);
    spot.send(1, 0, 1000);
    spot.send(1, 0, 1035);
    expect(spot.at(1035)).toEqual([0.5, 0]);
  });
});
