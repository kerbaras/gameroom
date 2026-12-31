import type { Bumper, Setup, Spot } from './physics';

/** A rack from rows of pins: how far down the lane each row stands, and how far from the middle its pins do. */
const rack = (...rows: Array<[x: number, ...across: number[]]>): Spot[] =>
  rows.flatMap(([x, ...across]) => across.flatMap((y) => (y === 0 ? [{ x, y }] : [{ x, y: -y }, { x, y }])));

/** The trick racks, one a frame. Each has ten pins, so a frame is scored as ever: a steep diagonal through the big split is a strike too. */
export const RACKS: Array<{ name: string; rack: Spot[] }> = [
  { name: 'The Diamond', rack: rack([4.05, 0], [4.27, 0.145], [4.49, 0.145, 0.42], [4.71, 0.145], [4.93, 0]) },
  { name: 'The Wall', rack: rack([4.25, 0, 0.2, 0.4], [4.5, 0, 0.2, 0.4]) },
  { name: 'The Ring', rack: rack([4.14, 0], [4.209, 0.212], [4.389, 0.342], [4.611, 0.342], [4.791, 0.212], [4.86, 0]) },
  { name: 'The Tramlines', rack: rack([4.1, 0.17], [4.3, 0.17], [4.5, 0.17], [4.7, 0.17], [4.9, 0.17]) },
  { name: 'The Big Split', rack: rack([4.1, 0.25], [4.32, 0.16, 0.36], [4.54, 0.16, 0.36]) },
];

/** Two posts that cross the lane in opposite directions: they meet in the middle, then leave the straight way to the pins open. */
export const BUMPERS: Bumper[] = [
  { x: 1.7, start: 0 },
  { x: 2.8, start: 0.5 },
];

export type Alleys = 'racks' | 'bumpers';

/** How the lane is set for a frame; a plain one for the level played without a name here. */
export const setupOf = (level: Alleys | undefined, frame: number): Setup =>
  level === 'racks' ? { rack: RACKS[frame]!.rack } : level === 'bumpers' ? { bumpers: BUMPERS } : {};
