/** The taps that carry a runner the whole track: ten a second for the round, more than most thumbs keep up. */
export const FULL_TRACK = 150;

/**
 * How far along the track a runner stands, 0 to 1. Every tap is the same step, so a runner only ever moves forward;
 * a leader who out-taps the track stays at its end, and only then do the others stand as their share of the leader.
 */
export const along = (taps: number, most: number): number => taps / Math.max(most, FULL_TRACK);
