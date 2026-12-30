import type { ReactNode } from 'react';
import { COMPANIONS, HEROES, SUBJECT_CELL, SUBJECT_COLUMNS, type Subject } from './kit';
import sheet from './assets/subjects.png';

/** mulberry32, so a card looks the same on every screen. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 300;
const H = 400;

/** Card units between the sprites of a trail, and how far from the hero's middle the trail ends. */
const TRAIL_STEP = 76;
const HERO_CLEARANCE = 100;
const SCALES: Record<string, number> = { ...HEROES, ...COMPANIONS };
const HERO_NAMES = Object.keys(HEROES) as (keyof typeof HEROES)[];
const COMPANION_NAMES = Object.keys(COMPANIONS) as (keyof typeof COMPANIONS)[];
const SUBJECTS: readonly Subject[] = [...HERO_NAMES, ...COMPANION_NAMES];
const SHEET_ROWS = Math.ceil(SUBJECTS.length / SUBJECT_COLUMNS);

/** "reefShark" as it is read out: "a reef shark". */
function spoken(name: Subject): string {
  const words = name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`;
}

/** One subject's cell of the sheet, centred on (`x`, `y`). */
function Sprite({ name, role, x, y, flip = false, opacity }: { name: Subject; role: 'hero' | 'companion' | 'trail'; x: number; y: number; flip?: boolean; opacity?: number }) {
  const at = SUBJECTS.indexOf(name);
  const size = SUBJECT_CELL * SCALES[name]!;
  return (
    <svg
      x={x - size / 2}
      y={y - size / 2}
      width={size}
      height={size}
      viewBox={`${(at % SUBJECT_COLUMNS) * SUBJECT_CELL} ${Math.floor(at / SUBJECT_COLUMNS) * SUBJECT_CELL} ${SUBJECT_CELL} ${SUBJECT_CELL}`}
      opacity={opacity}
      data-subject={role}
      data-name={name}
    >
      <image
        href={sheet}
        width={SUBJECT_COLUMNS * SUBJECT_CELL}
        height={SHEET_ROWS * SUBJECT_CELL}
        style={{ imageRendering: 'pixelated' }}
        transform={flip ? `translate(${(2 * (at % SUBJECT_COLUMNS) + 1) * SUBJECT_CELL} 0) scale(-1 1)` : undefined}
      />
    </svg>
  );
}

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)]!;
}

const between = (rng: () => number, lo: number, hi: number): number => lo + rng() * (hi - lo);
const hsl = (h: number, s: number, l: number, a = 1): string => `hsl(${Math.round(h % 360)} ${s}% ${l}% / ${a})`;

/** A wavy band from `y` down to the bottom edge. */
function band(rng: () => number, y: number, swing: number): string {
  const a = between(rng, -swing, swing);
  const b = between(rng, -swing, swing);
  return `M0 ${y + a} C${W * 0.3} ${y - swing - a} ${W * 0.6} ${y + swing + b} ${W} ${y + b} V${H} H0 Z`;
}

function ground(rng: () => number, hue: number, dark: boolean): ReactNode {
  const light = dark ? 26 : 52;
  const kind = Math.floor(rng() * 5);
  if (kind === 0) {
    return [0, 1, 2].map((i) => (
      <path key={i} d={band(rng, 270 + i * 42, 34)} fill={hsl(hue + i * 18, 48, light - i * 7)} />
    ));
  }
  if (kind === 1) {
    return [0, 1, 2, 3, 4].map((i) => (
      <path key={i} d={band(rng, 290 + i * 24, 10)} fill={hsl(hue + 180, 55, light + 14 - i * 6, 0.85)} />
    ));
  }
  if (kind === 2) {
    const steps = 5 + Math.floor(rng() * 3);
    const up = rng() < 0.5;
    return Array.from({ length: steps }, (_, i) => {
      const x = (W / steps) * (up ? i : steps - 1 - i);
      return <rect key={i} x={x} y={360 - i * 26} width={W / steps + 1} height={H} fill={hsl(hue, 30, light + 12 - i * 3)} />;
    });
  }
  if (kind === 3) {
    return (
      <>
        <ellipse cx={W / 2} cy={338} rx={between(rng, 95, 130)} ry={26} fill={hsl(hue + 40, 45, light)} />
        <path d={`M${W / 2 - 80} 344 L${W / 2} ${between(rng, 385, 400)} L${W / 2 + 80} 344 Z`} fill={hsl(hue + 40, 40, light - 12)} />
      </>
    );
  }
  return (
    <>
      <rect x={0} y={318} width={W} height={H - 318} fill={hsl(hue + 200, 28, light - 6)} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={i} d={`M${W / 2 + (i - 2.5) * 22} 318 L${W / 2 + (i - 2.5) * 110} ${H}`} stroke={hsl(hue + 200, 30, light + 12)} strokeWidth={3} />
      ))}
    </>
  );
}

function prop(rng: () => number, hue: number): ReactNode {
  const x = between(rng, 40, 260);
  const color = hsl(hue + 150, 70, 78, 0.9);
  const kind = Math.floor(rng() * 6);
  if (kind === 0) {
    return (
      <g stroke={color} strokeWidth={5} strokeLinecap="round">
        <path d={`M${x - 16} 120 V330 M${x + 16} 120 V330`} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path key={i} d={`M${x - 16} ${150 + i * 32} H${x + 16}`} />
        ))}
      </g>
    );
  }
  if (kind === 1) {
    return <path d={`M${x - 34} 330 V230 a34 34 0 0 1 68 0 V330 Z`} fill={hsl(hue + 150, 60, 14, 0.75)} stroke={color} strokeWidth={5} />;
  }
  if (kind === 2) {
    const peak = between(rng, 130, 200);
    return <path d={`M${x - 90} 340 L${x} ${peak} L${x + 90} 340 Z`} fill={hsl(hue + 100, 35, 40, 0.8)} />;
  }
  if (kind === 3) {
    const points = Array.from({ length: 70 }, (_, i) => {
      const t = i / 6;
      return `${x + Math.cos(t) * t * 5.5},${150 + Math.sin(t) * t * 5.5}`;
    });
    return <polyline points={points.join(' ')} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" />;
  }
  if (kind === 4) {
    return [0, 1, 2].map((i) => (
      <circle key={i} cx={x} cy={170} r={30 + i * 22} fill="none" stroke={color} strokeWidth={3} opacity={0.9 - i * 0.25} />
    ));
  }
  return (
    <path
      d={`M-10 ${between(rng, 120, 220)} C80 ${between(rng, 40, 140)} 200 ${between(rng, 220, 320)} 310 ${between(rng, 100, 200)}`}
      fill="none"
      stroke={color}
      strokeWidth={between(rng, 6, 16)}
      strokeLinecap="round"
      opacity={0.75}
    />
  );
}

/** The picture of one card: an abstract scene generated from the card's number. */
export function CardArt({ card }: { card: number }) {
  const rng = seeded(card);
  const hue = rng() * 360;
  const dark = rng() < 0.55;
  const id = `dd-${card}`;
  const orbX = between(rng, 50, 250);
  const orbY = between(rng, 55, 150);
  const orbR = between(rng, 24, 58);
  const crescent = rng() < 0.35;
  const top = hsl(hue, dark ? 55 : 70, dark ? 14 : 68);
  const specks = Array.from({ length: dark ? 22 : 6 }, () => [rng() * W, rng() * 250, between(rng, 1, 3.2)] as const);
  const groundArt = ground(rng, hue + 90, dark);
  const propArt = rng() < 0.75 ? prop(rng, hue) : null;
  const hero = pick(HERO_NAMES, rng);
  const heroX = between(rng, 95, 205);
  const heroY = between(rng, 225, 300);
  const heroFlipped = rng() < 0.5;
  const mate = pick(COMPANION_NAMES, rng);
  // The companion keeps to the far side of the hero, below the corner where a card's number sits.
  const mateX = heroX < W / 2 ? between(rng, 215, 255) : between(rng, 45, 85);
  const mateY = between(rng, 115, 175);
  const trail = rng() < 0.4 ? pick(COMPANION_NAMES, rng) : null;
  // A trail steps from the companion towards the hero, a sprite's width at a time, and stops short of the hero.
  const reach = Math.hypot(heroX - mateX, heroY - mateY);
  const trailSteps = Math.max(0, Math.min(3, Math.floor((reach - HERO_CLEARANCE) / TRAIL_STEP)));

  return (
    <svg className="dd-art" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Dream card with ${spoken(hero)} and ${spoken(mate)}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2={between(rng, -0.4, 0.4)} y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={hsl(hue + between(rng, 40, 150), 75, dark ? 46 : 84)} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id})`} />
      {specks.map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="#fff" opacity={dark ? 0.8 : 0.5} />
      ))}
      <circle cx={orbX} cy={orbY} r={orbR} fill={hsl(hue + 50, 90, dark ? 86 : 96)} />
      {crescent && <circle cx={orbX + orbR * 0.45} cy={orbY - orbR * 0.2} r={orbR * 0.9} fill={top} />}
      {groundArt}
      {propArt}
      {trail &&
        Array.from({ length: trailSteps }, (_, i) => {
          const along = ((i + 1) * TRAIL_STEP) / reach;
          return (
            <Sprite
              key={i}
              name={trail}
              role="trail"
              x={mateX + (heroX - mateX) * along}
              y={mateY + (heroY - mateY) * along}
              opacity={0.7 - i * 0.2}
            />
          );
        })}
      <Sprite name={mate} role="companion" x={mateX} y={mateY} />
      <Sprite name={hero} role="hero" x={heroX} y={heroY} flip={heroFlipped} />
    </svg>
  );
}

/** The back of a card lying face down on the TV. */
export function CardBack() {
  return (
    <svg className="dd-art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <rect width={W} height={H} fill="#20253f" />
      <rect x={18} y={18} width={W - 36} height={H - 36} rx={22} fill="none" stroke="#ffd93d" strokeWidth={5} opacity={0.7} />
      <circle cx={W / 2} cy={H / 2} r={62} fill="none" stroke="#ffd93d" strokeWidth={5} opacity={0.7} />
      <path d={`M${W / 2 + 22} ${H / 2 - 42} a46 46 0 1 0 0 84 a36 36 0 1 1 0 -84 Z`} fill="#ffd93d" />
    </svg>
  );
}
