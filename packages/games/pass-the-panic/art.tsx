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
const within = (x: number, y: number, cx: number, cy: number, r: number) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 < r * r;
const rows = (art: string[], x: number, y: number) => art[y]?.[x] ?? ' ';

/** The bomb's body: colours are CSS variables, so its heat is set by the stylesheet. */
const BODY = raster(28, 30, (x, y) => {
  // The cap and the fuse stub.
  if (x >= 11 && x <= 16 && y >= 3 && y <= 6) return x === 11 || x === 16 || y === 3 ? INK : 'var(--ptp-cap)';
  if (y <= 3 && y >= 1 && x >= 13 && x <= 14) return 'var(--ptp-rope)';
  if (!within(x, y, 14, 17, 12)) return null;
  if (!within(x, y, 14, 17, 11)) return INK;
  if (within(x, y, 9.5, 11.5, 2.2)) return '#fff';
  if (!within(x, y, 12.5, 15.5, 10.2)) return 'var(--ptp-bomb-shade)';
  if (within(x, y, 10.5, 13, 5.2) && !within(x, y, 12, 14.5, 5.4)) return 'var(--ptp-bomb-light)';
  return 'var(--ptp-bomb)';
});

/** A face per heat: calm, worried, screaming. `o` white, `#` ink, `r` mouth red. */
const FACES: Record<Heat, string[]> = {
  0: ['oo    oo', 'o#    o#', '        ', '        ', ' ###### '],
  1: ['ooo  ooo', 'o#o  o#o', 'ooo  ooo', '        ', ' # ## # ', '# #  # #'],
  2: ['ooo  ooo', 'o#o  o#o', 'ooo  ooo', '  ####  ', ' #rrrr# ', ' #rrrr# ', '  ####  '],
};
const FACE = Object.fromEntries(
  ([0, 1, 2] as const).map((heat) => [
    heat,
    raster(8, 7, (x, y) => ({ o: '#fff', '#': INK, r: '#ff5468' })[rows(FACES[heat], x, y)] ?? null),
  ]),
) as Record<Heat, ReturnType<typeof raster>>;

const SPARK = raster(9, 9, (x, y) => {
  const dx = Math.abs(x - 4);
  const dy = Math.abs(y - 4);
  if (dx + dy <= 1) return '#fff';
  if (dx === 0 || dy === 0 || (dx === dy && dx <= 2)) return dx + dy <= 3 ? '#ffdf4d' : '#ff9a3d';
  return null;
});

const paths = (art: ReturnType<typeof raster>) => art.map(({ fill, d }) => <path key={fill} fill={fill} d={d} />);

/** The bomb: a round pixel bomb with a face that loses its nerve as it heats up, and a spark on its fuse. */
export function Bomb({ heat, className }: { heat: Heat; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 28 30" shapeRendering="crispEdges" aria-hidden>
      {paths(BODY)}
      <g transform="translate(11 14)">{paths(FACE[heat])}</g>
      <g className="ptp-spark" transform="translate(9.5 -4)">
        {paths(SPARK)}
      </g>
    </svg>
  );
}

/** How far the blast reaches at this angle: eight ragged points. */
const reach = (x: number, y: number) => {
  const angle = Math.atan2(y + 0.5 - 24, x + 0.5 - 24);
  return 0.62 + 0.38 * Math.abs(Math.cos(angle * 4)) ** 1.6;
};
const BLAST = raster(48, 48, (x, y) => {
  const far = Math.hypot(x + 0.5 - 24, y + 0.5 - 24) / reach(x, y);
  if (far < 7) return '#fff';
  if (far < 12) return '#ffdf4d';
  if (far < 18) return '#ff9a3d';
  if (far < 21.5) return '#ff5468';
  return far < 21.5 + 1.6 / reach(x, y) ? INK : null;
});

export function Blast({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" shapeRendering="crispEdges" aria-hidden>
      {paths(BLAST)}
    </svg>
  );
}

/** The deflection bubble, on the avatar's own 44-pixel grid. */
const BUBBLE = raster(44, 44, (x, y) => {
  if (!within(x, y, 22, 22, 22)) return null;
  if (!within(x, y, 22, 22, 21)) return INK;
  if (!within(x, y, 22, 22, 19)) return '#7edcff';
  if (within(x, y, 13, 12, 3) || (within(x, y, 22, 22, 17) && !within(x, y, 23.5, 23.5, 17))) return '#fff';
  return 'rgb(126 220 255 / 0.3)';
});

export function Bubble({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 44 44" shapeRendering="crispEdges" aria-hidden>
      {paths(BUBBLE)}
    </svg>
  );
}

const BADGE_ART = [' ####### ', '#ooooooo#', '#ollllll#', '#olllllb#', '#ollllbb#', ' #lllbb# ', ' #llbbb# ', '  #bbb#  ', '   ###   '];
const BADGE = raster(9, 9, (x, y) => ({ '#': INK, o: '#fff', l: 'var(--ptp-badge)', b: 'var(--ptp-badge-shade)' })[rows(BADGE_ART, x, y)] ?? null);

/** The small shield beside a name: lit while that player still has this round's deflection. */
export function Badge({ className, ready }: { className?: string; ready: boolean }) {
  return (
    <svg className={className} data-ready={ready} viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden>
      {paths(BADGE)}
    </svg>
  );
}

const ARROW_ART = ['    ##     ', '   #o#     ', '  #oo######', ' #oooooooo#', '#ooooooooo#', ' #oooooooo#', '  #oo######', '   #o#     ', '    ##     '];
const ARROW = raster(11, 9, (x, y) => ({ '#': INK, o: 'currentColor' })[rows(ARROW_ART, x, y)] ?? null);

/** The way a swipe sends the bomb. */
export function Arrow({ dir, on }: { dir: 'left' | 'right'; on?: boolean }) {
  return (
    <svg className="ptp-arrow" data-dir={dir} data-on={on} viewBox="0 0 11 9" shapeRendering="crispEdges" aria-hidden>
      <g transform={dir === 'right' ? 'matrix(-1 0 0 1 11 0)' : undefined}>{paths(ARROW)}</g>
    </svg>
  );
}
