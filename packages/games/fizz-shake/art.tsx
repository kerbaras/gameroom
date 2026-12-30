/**
 * The scenery is cut from the Sunset Club sprite kit and the bottle is drawn here in the kit's pixels and colours, so
 * it can fizz up (see CREDITS).
 */
import type { CSSProperties } from 'react';

const INK = '#211238';
const IVORY = '#fff5d8';
const GLASS = '#b3ecff';
const RIM = '#2999ff';

/** Soda flavours, one after another: the drink and the darker shade at its bottom. */
export const FLAVOURS = [
  ['#ff4171', '#c4245f'],
  ['#ff923a', '#e2601c'],
  ['#3ffab8', '#138d73'],
  ['#52dcff', '#318cdd'],
  ['#9c84ff', '#6d4acc'],
] as const;

/** The bottle, a character a pixel: `#` outline, `c`/`C` the cap and its shine, `r` glass rim, `o` what it holds. */
const BOTTLE = [
  '....########....',
  '...#CCCCCCCC#...',
  '...#cccccccc#...',
  '....########....',
  '.....#roor#.....',
  '.....#roor#.....',
  '.....#roor#.....',
  '.....#roor#.....',
  '....#rooooor#...',
  '...#rooooooor#..',
  '..#roooooooooor#',
  ...Array.from({ length: 21 }, () => '.#roooooooooor#.'),
  '.#rrrrrrrrrrrr#.',
  '..############..',
].map((row) => row.padEnd(16, '.').slice(0, 16));
BOTTLE[8] = '....#roooor#....';
BOTTLE[9] = '...#roooooor#...';
BOTTLE[10] = '..#roooooooor#..';

export const BOTTLE_W = 16;
export const BOTTLE_H = BOTTLE.length;
/** Rows of the bottle's inside: the drink stands at `DRINK_TOP` and the foam climbs from there to the mouth. */
const MOUTH = 4;
const DRINK_TOP = 14;
const DEEP_TOP = 27;
const LABEL = { x: 4, y: 17, w: 8, h: 7 };
const BUBBLES = [
  [4, 30],
  [10, 28],
  [7, 26],
  [11, 31],
] as const;

/** One path of pixel runs for every pixel `pick` gives the same colour. */
function runs(pick: (x: number, y: number) => string | null): Array<{ fill: string; d: string }> {
  const byColor = new Map<string, string>();
  for (let y = 0; y < BOTTLE_H; y++) {
    for (let x = 0; x < BOTTLE_W; ) {
      const color = pick(x, y);
      let end = x + 1;
      while (end < BOTTLE_W && pick(end, y) === color) end++;
      if (color) byColor.set(color, `${byColor.get(color) ?? ''}M${x} ${y}h${end - x}v1H${x}Z`);
      x = end;
    }
  }
  return Array.from(byColor, ([fill, d]) => ({ fill, d }));
}

/**
 * A soda bottle with the player's cap on, or `open` once it has popped. `pressure` is how close it is to popping,
 * 0 to 1: the foam climbs the neck a pixel at a time.
 */
export function Bottle({ pressure, flavour, open = false }: { pressure: number; flavour: number; open?: boolean }) {
  const [drink, deep] = FLAVOURS[flavour % FLAVOURS.length]!;
  const p = Math.max(0, Math.min(1, pressure));
  const foamTop = DRINK_TOP - Math.round(p * (DRINK_TOP - MOUTH));
  const art = runs((x, y) => {
    const at = BOTTLE[y]![x]!;
    if (at === '.' || (open && y < MOUTH)) return null;
    if (at === '#') return INK;
    if (at === 'c') return 'var(--player)';
    if (at === 'C') return IVORY;
    if (at === 'r') return RIM;
    if (x >= LABEL.x && x < LABEL.x + LABEL.w && y >= LABEL.y && y < LABEL.y + LABEL.h) {
      return y === LABEL.y + 3 ? drink : IVORY;
    }
    // The foam's top edge is every other pixel, so it reads as froth.
    if (y < foamTop || (y === foamTop && foamTop < DRINK_TOP && x % 2 === 0)) return GLASS;
    if (y < DRINK_TOP) return IVORY;
    if (x === 3 && y < DRINK_TOP + 5) return '#ffffff';
    return y < DEEP_TOP ? drink : deep;
  });
  return (
    <svg className="fz__bottle-art" viewBox={`0 0 ${BOTTLE_W} ${BOTTLE_H}`} shapeRendering="crispEdges" aria-hidden="true">
      {art.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
      <g fill="#ffffff">
        {BUBBLES.map(([x, y]) => (
          <rect key={`${x}.${y}`} className="fz__bubble" x={x} y={y} width="1" height="1" />
        ))}
      </g>
    </svg>
  );
}

/** The cap a pop sends flying. Mount it with a new key for each pop so it flies once. */
export function FlyingCap() {
  return (
    <svg className="fz__cap" viewBox="0 0 10 4" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={INK} d="M1 0h8v1H1ZM0 1h10v2H0ZM1 3h8v1H1Z" />
      <path fill={IVORY} d="M1 1h8v1H1Z" />
      <path fill="var(--player)" d="M1 2h8v1H1Z" />
    </svg>
  );
}

/** `art/fixtures.png`: a row of eight frames for each, in cells of 80 × 96 kit pixels that stand on (40, 80). */
const FIXTURES = ['palm', 'lamp', 'lantern', 'bush', 'flower'] as const;
type Fixture = (typeof FIXTURES)[number];

/** Where each fixture stands along the back of the bar, in kit pixels from the left of a 640 wide screen. */
const SET: Array<{ fixture: Fixture; x: number; flip?: boolean }> = [
  { fixture: 'palm', x: 54 },
  { fixture: 'bush', x: 100 },
  { fixture: 'lamp', x: 150 },
  { fixture: 'flower', x: 214 },
  { fixture: 'flower', x: 426 },
  { fixture: 'lamp', x: 490, flip: true },
  { fixture: 'bush', x: 540, flip: true },
  { fixture: 'palm', x: 586, flip: true },
];

/** The boardwalk behind the players: the kit's sunset, a gull over the water, and palms, lamps and planters on the deck. */
export function Scenery() {
  return (
    <div className="fz__scenery" aria-hidden="true">
      <span className="fz__gull" />
      {SET.map(({ fixture, x, flip }) => (
        <span
          key={x}
          className="fz__fixture"
          data-fixture={fixture}
          data-flip={flip || undefined}
          style={{ '--x': x, '--row': FIXTURES.indexOf(fixture) } as CSSProperties}
        />
      ))}
    </div>
  );
}
