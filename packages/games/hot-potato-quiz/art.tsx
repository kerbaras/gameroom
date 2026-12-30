import type { Heat } from './logic';

type Paint = (x: number, y: number) => string | null;

/** Pixel art from a rule: one path per colour, one sub-path per run of pixels. */
function raster(width: number, height: number, paint: Paint): Array<{ fill: string; d: string }> {
  const byColor = new Map<string, string>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; ) {
      const color = paint(x, y);
      let end = x + 1;
      while (end < width && paint(end, y) === color) end++;
      if (color) byColor.set(color, `${byColor.get(color) ?? ''}M${x} ${y}h${end - x}v1H${x}Z`);
      x = end;
    }
  }
  return Array.from(byColor, ([fill, d]) => ({ fill, d }));
}

const INK = '#1b0d3c';
const W = 32;
const H = 24;
const oval = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
  ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1;
/** Two ovals of different sizes make the lump. */
const lump = (x: number, y: number, inset: number) =>
  oval(x, y, 12, 13, 11 - inset, 10 - inset) || oval(x, y, 20.5, 12, 10.5 - inset, 8.5 - inset);

const EYES = [[5, 9], [6, 9], [26, 8], [27, 8], [24, 16], [25, 16], [8, 18], [9, 18]];

/** The colours are CSS variables, so its heat is set by the stylesheet. */
const BODY = raster(W, H, (x, y) => {
  if (!lump(x, y, 0)) return null;
  if (!lump(x, y, 1)) return INK;
  if (EYES.some(([ex, ey]) => ex === x && ey === y)) return 'var(--hpq-spud-shade)';
  if (!lump(x + 1, y + 2, 1.6)) return 'var(--hpq-spud-shade)';
  if (!lump(x - 1, y - 2, 1.6)) return 'var(--hpq-spud-light)';
  return 'var(--hpq-spud)';
});

/** A face per heat: smug, worried, screaming. `o` white, `#` ink, `r` mouth red. */
const FACES: Record<Heat, string[]> = {
  0: ['##    ##', 'o#    o#', '        ', ' #    # ', '  ####  '],
  1: ['ooo  ooo', 'o#o  o#o', 'ooo  ooo', '        ', ' # ## # ', '# #  # #'],
  2: ['ooo  ooo', 'o#o  o#o', 'ooo  ooo', '  ####  ', ' #rrrr# ', ' #rrrr# ', '  ####  '],
};
const FACE = ([0, 1, 2] as const).map((heat) =>
  raster(8, 7, (x, y) => ({ o: '#fff', '#': INK, r: '#ff5468' })[FACES[heat][y]?.[x] ?? ' '] ?? null),
);

const paths = (art: ReturnType<typeof raster>) => art.map(({ fill, d }) => <path key={fill} fill={fill} d={d} />);

/** The hot potato: a lumpy pixel potato whose face loses its nerve as it heats up. */
export function Potato({ heat, className }: { heat: Heat; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden>
      {paths(BODY)}
      <g transform="translate(12 8)">{paths(FACE[heat]!)}</g>
    </svg>
  );
}
