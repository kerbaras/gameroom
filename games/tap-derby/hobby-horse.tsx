/** The side of the square the horse is drawn in: the avatar's own, so one unit is one avatar pixel. */
const VIEW = 44;

const INK = '#1b0d3c';
const COLORS: Record<string, string> = {
  C: '#fff6e0', // coat
  D: '#ecd3ae', // coat in shade
  P: '#ffb2a6', // muzzle
  M: '#8a4a2b', // mane
  B: 'var(--player)', // bridle
  W: '#ffffff', // eye shine
  K: INK,
  S: '#ffd95a', // stick
};

/** The head, looking right; its top-left corner sits at HEAD_AT, in front of the rider's leading hand. */
const HEAD = [
  '.....MM.....CC',
  '....MMMM...CCC',
  '...MMMMCCCCCCC',
  '..MMMMCCCCCCCCC',
  '..MMMCCCCCCCCCC',
  '.MMMMCCCCCKKCCC',
  '.MMMCCCCCCKWCCCB',
  '.MMMCCCCCCKKCCCBPP',
  '.MMMCCCCCCCCCCCBPPP',
  '..MMCCCCCCCCCCCBPKP',
  '..MMDCCCCCCCCCCBPPP',
  '...MDDCCCBBBBBBBPP',
  '...MDDDCCC',
  '....DDDDDD',
  '....DDDDD',
];
const HEAD_AT = { x: 37, y: 19 };
/** The stick runs from under the head down to the ground behind the rider. */
const STICK = { fromX: 42, fromY: 33, toY: 43 };

type Cells = Map<string, string>;

function stick(): Cells {
  const cells: Cells = new Map();
  for (let y = STICK.fromY; y <= STICK.toY; y++) {
    const x = STICK.fromX - (y - STICK.fromY);
    for (const dx of [0, 1, 2]) cells.set(`${x + dx},${y}`, 'S');
  }
  return cells;
}

function head(): Cells {
  const cells: Cells = new Map();
  HEAD.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c !== '.') cells.set(`${HEAD_AT.x + x},${HEAD_AT.y + y}`, c);
    }),
  );
  return cells;
}

/** The cells with a one-pixel ink outline, as one SVG path per colour. */
function paths(cells: Cells): Array<{ fill: string; d: string }> {
  for (const key of [...cells.keys()]) {
    const [x, y] = key.split(',').map(Number) as [number, number];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const beside = `${x + dx},${y + dy}`;
      if (!cells.has(beside)) cells.set(beside, 'K');
    }
  }
  const byColor = new Map<string, string>();
  for (const [key, c] of cells) {
    const [x, y] = key.split(',');
    byColor.set(c, `${byColor.get(c) ?? ''}M${x} ${y}h1v1h-1Z`);
  }
  return Array.from(byColor, ([c, d]) => ({ fill: COLORS[c]!, d }));
}

const PARTS = { stick: paths(stick()), head: paths(head()) };

/**
 * One half of a hobby horse in the avatars' pixel style, sized to lie exactly over an `AvatarSprite` of the same
 * box: draw the stick under the rider and the head over them. The bridle is `--player`.
 */
export function HobbyHorse({ part, className }: { part: keyof typeof PARTS; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${VIEW} ${VIEW}`} shapeRendering="crispEdges" aria-hidden="true">
      {PARTS[part].map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
}
