import { COLUMNS, STEP, WIDTH } from './map';

/** What a level sets: the land the moles stand on, where on it, the sea around it and how hard it blows. */
export interface Land {
  /** The scenery on the TV. */
  look: 'hills' | 'islands' | 'canyon';
  /** How high the water stands when the match starts. */
  water: number;
  /** The strongest wind, over the hills' one. */
  gust: number;
  terrain(rng: () => number, moles: number): number[];
  /** The column the `i`th mole from the left stands on. */
  spot(rng: () => number, i: number, moles: number): number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const columnAt = (x: number) => Math.round(x / STEP);
/** The least two moles stand apart, in world units: a character and a little air. */
export const APART = 28;
/** Ground that is only seabed: under any water there is. */
const SEABED = 3;

/** Rolling hills from three sine waves. */
export function makeTerrain(rng: () => number): number[] {
  const waves = [
    { amp: 22, turns: 1 + rng() },
    { amp: 12, turns: 2.5 + rng() * 1.5 },
    { amp: 5, turns: 6 + rng() * 3 },
  ].map((w) => ({ ...w, phase: rng() * Math.PI * 2 }));
  return Array.from({ length: COLUMNS }, (_, i) =>
    round1(62 + waves.reduce((h, w) => h + w.amp * Math.sin((i / COLUMNS) * w.turns * Math.PI * 2 + w.phase), 0)),
  );
}

export const HILLS: Land = {
  look: 'hills',
  water: 10,
  gust: 1,
  terrain: makeTerrain,
  spot(rng, i, moles) {
    const margin = 8;
    const slot = (COLUMNS - 1 - margin * 2) / moles;
    // Each wanders within its own stretch, less in a full room, so two characters never stand in each other.
    const wander = Math.min(0.5, 1 - (APART + 1) / (slot * STEP));
    return Math.round(margin + slot * (i + 0.5) + (rng() - 0.5) * slot * wander);
  },
};

/** An island for each mole, or for two of them in a full room. Two moles have an empty one between them. */
const islandsFor = (moles: number) => (moles <= 4 ? Math.max(3, moles) : Math.ceil(moles / 2));
/** Half an island's width, down to the seabed. */
const shoreOf = (islands: number) => Math.min(42, (WIDTH / islands / 2) * 0.86);

export const ISLANDS: Land = {
  look: 'islands',
  water: 20,
  gust: 1.5,
  terrain(rng, moles) {
    const count = islandsFor(moles);
    const shore = shoreOf(count);
    const islands = Array.from({ length: count }, (_, k) => ({
      x: (WIDTH * (k + 0.5)) / count,
      // The empty one stands in the way of a flat shot.
      top: moles === 2 && k === 1 ? 78 + rng() * 8 : 50 + rng() * 14,
      phase: rng() * Math.PI * 2,
    }));
    return Array.from({ length: COLUMNS }, (_, i) => {
      const x = i * STEP;
      const { x: middle, top, phase } = islands[Math.min(count - 1, Math.floor((x / WIDTH) * count))]!;
      const out = Math.abs(x - middle) / shore;
      return round1(Math.max(SEABED, (top + 2.5 * Math.sin(x / 7 + phase)) * (1 - out ** 4)));
    });
  },
  spot(_rng, i, moles) {
    const count = islandsFor(moles);
    const at = (k: number) => (WIDTH * (k + 0.5)) / count;
    if (moles === 2) return columnAt(at(i * 2));
    if (moles <= 4) return columnAt(at(i));
    const island = Math.floor(i / 2);
    const alone = moles % 2 === 1 && i === moles - 1;
    return columnAt(at(island) + (alone ? 0 : (i % 2 ? 1 : -1) * shoreOf(count) * 0.47));
  },
};

/** The canyon from its left wall to the pillar in the middle: how far each ledge reaches, and how high it is. The right side is the same turned over. */
const LEDGES = [
  { to: 44, top: 94 },
  { to: 76, top: 78 },
  { to: 106, top: 62 },
  { to: 132, top: 47 },
  { to: 144, top: SEABED },
  { to: WIDTH / 2, top: 84 },
] as const;
/** The middles of the ledges a mole can stand on, from the left: four, the pillar, and four. */
const PERCHES = [24, 60, 91, 119, 160, 201, 229, 260, 296] as const;

export const CANYON: Land = {
  look: 'canyon',
  water: 14,
  gust: 2,
  terrain(rng) {
    const sides = [0, 1].map(() => LEDGES.map(({ top }) => (top === SEABED ? 0 : (rng() - 0.5) * 9)));
    const phase = rng() * Math.PI * 2;
    return Array.from({ length: COLUMNS }, (_, i) => {
      const x = i * STEP;
      const right = x > WIDTH / 2;
      const inward = right ? WIDTH - x : x;
      const k = LEDGES.findIndex(({ to }) => inward <= to);
      const { top } = LEDGES[k]!;
      if (top === SEABED) return SEABED;
      // The pillar is one rock, the same height all the way across.
      return round1(top + sides[right && k < LEDGES.length - 1 ? 1 : 0]![k]! + Math.sin(x / 5 + phase));
    });
  },
  spot(_rng, i, moles) {
    // Two or three stand nearer the gorge, or the wind could blow every shot back at them.
    const from = moles === 2 ? 2 : moles === 3 ? 1 : 0;
    return columnAt(PERCHES[from + Math.round((i * (PERCHES.length - 1 - 2 * from)) / (moles - 1))]!);
  },
};

export const LEVELS: Array<{ id: string; name: string; is: Land }> = [
  { id: 'hills', name: 'Hills', is: HILLS },
  { id: 'islands', name: 'Islands', is: ISLANDS },
  { id: 'canyon', name: 'Canyon', is: CANYON },
];
