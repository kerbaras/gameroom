import { BOUNDS, SKY_W } from './logic';

/** How far apart two ships are drawn at least, so that one right behind the other still shows its crew. */
export const SHIP_GAP = 0.64;
/** How far up or down to draw each ship from where it is: only ships in the same place are moved, and never down into the crew strip. */
export function nudges(ships: Array<{ x: number; y: number }>): number[] {
  const [a, b] = ships;
  if (!a || !b) return ships.map(() => 0);
  const beside = Math.max(0, 1 - Math.abs(a.x - b.x) / 3.2);
  const push = Math.max(0, SHIP_GAP * beside - Math.abs(a.y - b.y)) / 2;
  const up = push + Math.max(0, Math.max(a.y, b.y) + push - BOUNDS.y1);
  const down = 2 * push - up;
  return push === 0 ? [0, 0] : a.y <= b.y ? [-up, down] : [down, -up];
}

/** Where the points of a flash are written: over it, but always whole on the TV. */
export const pointsAt = (x: number, y: number, k: number) => ({
  x: Math.min(SKY_W - 0.7, Math.max(0.7, x)),
  y: Math.max(0.6, y - 0.5 - k * 0.6),
});

/** Where the words can go, by the middle of each place in sky units, and how far above a ship's middle its crew and hull are centred. */
const PLACES = { high: 2, low: 5.8, middle: 4.5 };
const CREW_UP = 0.25;
/** The place furthest from every ship, so the words cover no crew. */
export function wordsAt(ships: Array<{ y: number }>): keyof typeof PLACES {
  const clear = (y: number) => Math.min(...ships.map((ship) => Math.abs(ship.y - CREW_UP - y)));
  return (Object.keys(PLACES) as Array<keyof typeof PLACES>).reduce((best, place) => (clear(PLACES[place]) > clear(PLACES[best]) ? place : best));
}
