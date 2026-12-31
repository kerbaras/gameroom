/** The world is a grid of tiles, `COLS` wide and `ROWS` tall; one tile is one unit of distance. */
export const COLS = 24;
export const ROWS = 13;

/**
 * `#` ground, `~` water, `G` gate (solid until a plate is pressed), `P` plate, `K` key, `D` door,
 * `o` coin, `C` crate, `S` where the first player starts (the rest line up to its right).
 */
export interface Level {
  name: string;
  /** What the TV says while the level opens. */
  hint: string;
  map: string[];
}

/** Every level of every chapter, bottom of the mountain to the top. */
export const LEVELS: Level[] = [
  {
    name: 'Leg Up',
    hint: 'The key is too high for one. Stand on a friend!',
    map: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '..........oKo...........',
      '.........#####..........',
      '................ooo.....',
      'S....................D..',
      '########################',
      '########################',
    ],
  },
  {
    name: 'Hold the Gate',
    hint: 'A plate opens the gate. Someone has to stay behind... for now.',
    map: [
      '..............#.........',
      '..............#.........',
      '..............#.........',
      '..............#.........',
      '..............#.........',
      '..............#.........',
      '..............#.........',
      '..............#.........',
      '.........oo...#.....K...',
      '..............G....##...',
      'S..........P..G.P..##.D.',
      '#########..#############',
      '#########~~#############',
    ],
  },
  {
    name: 'Heave!',
    hint: 'The crate is heavy. Push it together, then climb.',
    map: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '...................o....',
      '.................K.o..D.',
      '................########',
      '............ooo.########',
      '..S........C....########',
      '..######################',
      '~~######################',
    ],
  },
  {
    name: 'Last Pitch',
    hint: 'Everything at once. Nobody summits alone.',
    map: [
      '.............#..........',
      '.............#..........',
      '.............#..........',
      '.............#..........',
      '.............#..........',
      '.............#..........',
      '.............#..........',
      '...o.P.o.....#..........',
      '...#####.....#....o.....',
      '.............G..........',
      'S............G.K..P..D..',
      '########################',
      '########################',
    ],
  },
  {
    name: 'Dead Weight',
    hint: 'Park the crate on the plate. Then someone needs a leg up.',
    map: [
      '...............#........',
      '...............#........',
      '...............#........',
      '...............#........',
      '...............#........',
      '...............#........',
      '...............#..oKo...',
      '...............#..###...',
      '...............G........',
      '......ooo......G......D.',
      '..S.......C.P###########',
      '..######################',
      '~~######################',
    ],
  },
  {
    name: 'Stepping Stones',
    hint: 'Mind the water. The key waits past the last stone.',
    map: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '....................oK..',
      '....................##..',
      '........oo..oo..oo......',
      'S.....................D.',
      '########..##..##..######',
      '########~~##~~##~~######',
    ],
  },
  {
    name: 'Tall Order',
    hint: 'The crate, then a friend, then jump. Bring the key back down.',
    map: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '....................oKo.',
      '....................####',
      '....................####',
      '.....ooo............####',
      '..S.......C.....D...####',
      '..######################',
      '~~######################',
    ],
  },
  {
    name: 'Cliffhanger',
    hint: 'Hold the gate, heave the crate, climb out together.',
    map: [
      '.........#..............',
      '.........#..............',
      '.........#..............',
      '.........#..............',
      '.........#..............',
      '.........#..............',
      '.........#...........o..',
      '.........#.........oK.D.',
      '.........#.........#####',
      '.........G.oo......#####',
      'S....P...G....P.C..#####',
      '###########..###########',
      '###########~~###########',
    ],
  },
  {
    name: 'Icefall',
    hint: 'Hold the plate on the stone while a friend leaps past.',
    map: [
      '.................#......',
      '.................#......',
      '.................#......',
      '.................#......',
      '.................#......',
      '.................#......',
      '.................#......',
      '.................#......',
      '.................#...K..',
      '.........oo...oo.G......',
      'S..........P.....G.P..D.',
      '#########..###..########',
      '#########~~###~~########',
    ],
  },
  {
    name: 'Trapdoor',
    hint: 'Boost a friend up top. They open the hatch for you.',
    map: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '............ooo.........',
      '...........P...D......K.',
      '..........########GG####',
      '........................',
      'S..................#....',
      '########################',
      '########################',
    ],
  },
  {
    name: 'Brink',
    hint: 'Crate, friend, jump. Stop the crate short of the ledge!',
    map: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '.............oKo........',
      '.............###........',
      '........................',
      '..................ooo...',
      '..S.......C...........D.',
      '..################...###',
      '~~################~~~###',
    ],
  },
  {
    name: 'Top of the World',
    hint: 'Everything you know. Nobody summits alone.',
    map: [
      '.........#..........#...',
      '.........#..........#...',
      '.........#..........#...',
      '.........#..........#...',
      '.........#..........#...',
      '.........#..........#...',
      '.........#..........#...',
      '.....o.P.#..........#...',
      '.....#####..........G...',
      '.........G.oo.......GKD.',
      'S........G....P.C.P#####',
      '###########..###########',
      '###########~~###########',
    ],
  },
];

/** A chapter is a run of levels climbed in a row: the host picks which one the room climbs. */
export interface Chapter {
  /** Index into `LEVELS` of its first level. */
  from: number;
  count: number;
}
export const CHAPTERS: Array<{ id: string; name: string; is: Chapter }> = [
  { id: 'foothills', name: 'Foothills', is: { from: 0, count: 4 } },
  { id: 'cliffs', name: 'Cliffs', is: { from: 4, count: 4 } },
  { id: 'summit', name: 'Summit', is: { from: 8, count: 4 } },
];
/** The chapter a level belongs to. */
export const chapterOf = (level: number): Chapter => CHAPTERS.find(({ is }) => level >= is.from && level < is.from + is.count)!.is;

export interface Parsed {
  solid: boolean[][];
  gates: Array<[x: number, y: number]>;
  plates: Array<[x: number, y: number]>;
  water: Array<[x: number, y: number]>;
  coins: Array<[x: number, y: number]>;
  key: [x: number, y: number];
  door: [x: number, y: number];
  crate: [x: number, y: number] | null;
  spawn: [x: number, y: number];
}

function parse(level: Level): Parsed {
  const out: Parsed = { solid: [], gates: [], plates: [], water: [], coins: [], key: [0, 0], door: [0, 0], crate: null, spawn: [0, 0] };
  level.map.forEach((row, y) => {
    out.solid.push([...row].map((c) => c === '#'));
    [...row].forEach((c, x) => {
      if (c === 'G') out.gates.push([x, y]);
      else if (c === 'P') out.plates.push([x, y]);
      else if (c === '~') out.water.push([x, y]);
      else if (c === 'o') out.coins.push([x, y]);
      else if (c === 'K') out.key = [x, y];
      else if (c === 'D') out.door = [x, y];
      else if (c === 'C') out.crate = [x, y];
      else if (c === 'S') out.spawn = [x, y];
    });
  });
  return out;
}

export const PARSED: Parsed[] = LEVELS.map(parse);
