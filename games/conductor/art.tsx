import { memo } from 'react';
import type { Instrument } from './song';

/** Original pixel art for Conductor, drawn in code: one letter per pixel. `p` is the player's own colour. */
const INK: Record<string, string> = {
  '#': '#1b0d3c',
  w: '#ffffff',
  y: '#ffdf4d',
  o: '#ff9b3d',
  r: '#ff5468',
  b: '#b06a34',
  d: '#6b3a1c',
  g: '#c9b9ff',
  p: 'currentColor',
};

const MAPS = {
  keys: [
    '................',
    '................',
    '................',
    '.##############.',
    '.#pppppppppppp#.',
    '.#wwwwwwwwwwww#.',
    '.#w#w#ww#w#w#w#.',
    '.#w#w#ww#w#w#w#.',
    '.#wwwwwwwwwwww#.',
    '.##############.',
    '...#........#...',
    '....#......#....',
    '.....#....#.....',
    '......#..#......',
    '.....#.##.#.....',
    '...##......##...',
  ],
  guitar: [
    '......####......',
    '......#yy#......',
    '......####......',
    '......#bb#......',
    '......#bb#......',
    '......#bb#......',
    '.....##bb##.....',
    '....#rrbbrr#....',
    '....#rrbbrr#....',
    '.....#r##r#.....',
    '....#rr##rr#....',
    '...#rrrrrrrr#...',
    '...#rrrwwrrr#...',
    '...#rrrrrrrr#...',
    '....#rrrrrr#....',
    '.....######.....',
  ],
  bass: [
    '.......##.......',
    '......#dd#......',
    '.......#d#......',
    '.......#d#......',
    '.......#d#......',
    '.....###d###....',
    '....#bbbdbbb#...',
    '....#bbbdbbb#...',
    '.....#bbdbb#....',
    '....#bbbdbbb#...',
    '...#bbbbdbbbb#..',
    '...#bb#bdb#bb#..',
    '...#bbbbwbbbb#..',
    '....#bbbbbbb#...',
    '.....###d###....',
    '.......###......',
  ],
  trumpet: [
    '................',
    '................',
    '................',
    '.............##.',
    '.....#.#.#..#yy#',
    '....#y#y#y#.#yy#',
    '.############yy#',
    '#yyyyyyyyyyyyyy#',
    '.############yy#',
    '....#yyyyyy#.#y#',
    '....#y####y#.#y#',
    '....#yyyyyy#..#.',
    '.....######.....',
    '................',
    '................',
    '................',
  ],
  sax: [
    '..........##....',
    '.........#yy#...',
    '.........#y##...',
    '.........#y#....',
    '.........#y#....',
    '........#yy#....',
    '........#yw#....',
    '.......#yyy#....',
    '.......#ywy#....',
    '..##...#yyy#....',
    '.#yy#..#ywy#....',
    '#yyyy#.#yyy#....',
    '#yyyy##yyyy#....',
    '#yyyyyyyyy#.....',
    '.#yyyyyyy#......',
    '..#######.......',
  ],
  violin: [
    '.......##.....#.',
    '......#dd#...#w#',
    '.......#d#...#w#',
    '.......#d#...#w#',
    '.....###d###.#w#',
    '....#ooodooo##w#',
    '....#ooodooo##w#',
    '.....#oodoo#.#w#',
    '....#ooodooo##w#',
    '...#oooodoooo#w#',
    '...#oo#odo#oo#w#',
    '...#oooowoooo#w#',
    '....#ooooooo##w#',
    '.....#######.#w#',
    '.............#b#',
    '..............#.',
  ],
  drums: [
    '................',
    '.######.........',
    '#yyyyyy#........',
    '.######...#..#..',
    '...#.......##...',
    '...#..########..',
    '...#.#wwwwwwww#.',
    '...#.##########.',
    '...#.#p#pp#pp#p#',
    '...#.#pp#pp#pp##',
    '...#.#p#pp#pp#p#',
    '...#.##########.',
    '...#..#......#..',
    '...#..#......#..',
    '..###.#......#..',
    '.#####.......#..',
  ],
  cowbell: [
    '................',
    '................',
    '......####......',
    '.....#gggg#.....',
    '.....#g##g#.....',
    '....########....',
    '....#yyyyyy#....',
    '...#yywyyyyy#...',
    '...#ywyyyyyy#...',
    '..#yywyyyyyyy#..',
    '..#ywyyyyyyyy#..',
    '.#yywyyyyyyyyy#.',
    '.#yyyyyyyyyyyy#.',
    '.##############.',
    '................',
    '................',
  ],
  star: [
    '....#....',
    '...#y#...',
    '####y####',
    '#yyywyyy#',
    '.#yyyyy#.',
    '..#yyy#..',
    '.#yy#yy#.',
    '.#y#.#y#.',
    '.##...##.',
  ],
} satisfies Record<Instrument | 'star', string[]>;

export type Art = keyof typeof MAPS;

/** One path per colour: each run of same-coloured pixels in a row is one rectangle. */
const PATHS = Object.fromEntries(
  Object.entries(MAPS).map(([name, rows]) => {
    const byInk = new Map<string, string>();
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; ) {
        const ch = row[x]!;
        let end = x + 1;
        while (row[end] === ch) end++;
        if (ch !== '.') byInk.set(ch, `${byInk.get(ch) ?? ''}M${x} ${y}h${end - x}v1h${x - end}z`);
        x = end;
      }
    });
    return [name, { size: rows.length, paths: [...byInk].map(([ch, d]) => ({ fill: INK[ch]!, d })) }];
  }),
) as Record<Art, { size: number; paths: Array<{ fill: string; d: string }> }>;

/** A piece of the game's pixel art; size it in CSS, and set `color` for the parts in the player's colour. */
export const Pixels = memo(function Pixels({ art, className }: { art: Art; className?: string }) {
  const { size, paths } = PATHS[art];
  return (
    <svg className={className} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" aria-hidden>
      {paths.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
});
