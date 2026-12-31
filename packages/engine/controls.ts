import { z } from 'zod';
import type { Avatar } from './avatar';
import { MAX_STROKES, PENS, POINTS, type InkOp } from './ink';

/** A hold that builds up: full after `fullMs`. The game lets it go by itself after `mostMs`, and the phone shows it as let go. */
export interface Charge {
  fullMs: number;
  mostMs: number;
}

/** What a player can do on the phone. The game says what a control means; the engine draws it and carries its input. */
export type Control =
  | { kind: 'hold'; label: string; held: string; charge?: Charge }
  | { kind: 'tap'; label: string; careful?: boolean }
  | { kind: 'swipe'; label: string; ways: readonly SwipeDir[] }
  | ({ kind: 'mash'; label: string } & MashOptions)
  | ({ kind: 'shake'; label: string } & ShakeOptions)
  | ({ kind: 'blow'; label: string } & BlowOptions)
  | { kind: 'steer'; label: string; axis: SteerAxis; touch: string; thumbOnly?: boolean }
  | { kind: 'pick'; label: string; pictures?: boolean; share?: boolean }
  | { kind: 'peek'; label: string }
  | { kind: 'aim'; label: string }
  | { kind: 'fling'; label: string; flick: string }
  | ({ kind: 'write'; label: string } & WriteOptions)
  | { kind: 'draw'; label: string };

/** One of the things to choose from with a `pick`. */
export interface PickOption {
  id: string;
  label: string;
  /** Shows a player's character over the label. */
  avatar?: Avatar;
}

/** `x` steers left (-1) to right (1). `y` steers like a stick: down (-1) to up (1), which is the top of the phone tipped toward the player. */
export type SteerAxis = 'x' | 'y';

export interface MashOptions {
  /** More than a thumb makes in a second; anything past it is not counted. */
  perSecond?: number;
  /** A jolt of the phone counts as a touch too. */
  orShake?: boolean;
}

export interface BlowOptions {
  /** What a screen reader says instead of the label when the phone cannot hear: tapping counts too. */
  tap: string;
  /** What blowing as hard as the microphone can tell makes in a second. */
  full: number;
  /** What one tap makes. */
  perTap: number;
  /** More than the hardest blow makes in a second; anything past it is not counted. */
  perSecond: number;
}

export interface ShakeOptions {
  /** What a screen reader says instead of the label when the phone cannot feel motion: swiping and tapping count too. */
  swipe: string;
  /** More than the hardest shake makes in a second; anything past it is not counted. */
  perSecond: number;
  /** A bar of the phone's own total that starts over each time it reaches `full`, with a long buzz. The total itself is on the TV. */
  shows?: { full: number };
}

export interface WriteOptions {
  /** The longest text it takes. */
  max: number;
  /** The game also hears of the text as it is typed, with `done` false, so the TV can show it. */
  share?: boolean;
}

export type SwipeDir = 'left' | 'right' | 'up' | 'down';

/** Which way a drag points, in degrees from right (0) over up (90) to left (180), and how long it is. */
export interface Aim {
  angle: number;
  /** `MIN_POWER` to `MAX_POWER`. */
  power: number;
}
/** How hard a throw is, 0 to 1, and how far to the left (-1) or right (1). */
export interface Fling {
  power: number;
  aim: number;
}
export interface Written {
  text: string;
  /** Sent, and not still being typed. */
  done: boolean;
}
export const MIN_POWER = 10;
export const MAX_POWER = 100;

/** What a control sends: a hold its new state, a swipe its direction, a tap nothing more, a mash, a shake or a blow how much of it is new. */
export interface ControlValues {
  hold: boolean;
  tap: true;
  swipe: SwipeDir;
  mash: number;
  shake: number;
  blow: number;
  steer: number;
  pick: string;
  peek: true;
  aim: Aim & { fire: boolean };
  fling: Fling;
  write: Written;
  draw: InkOp;
}

/** On while a finger is down. On a phone with two controls `label` shows when it is up and `held` while it is down; alone it shows only the cue. With `charge`, a bar fills as it goes on. */
export const hold = (label: string, held: string, charge?: Charge) => ({ kind: 'hold', label, held, charge }) as const;
/** Once for every touch, the moment the finger lands. Beside a `swipe`, `careful` is for one that cannot be taken back: a swipe that falls short does nothing. */
export const tap = (label: string, options: { careful?: boolean } = {}) => ({ kind: 'tap', label, ...options }) as const;
/** Once for every stroke, with its direction. With a `tap` beside it the two share the whole phone, and the tap counts as the finger lifts. The phone draws a cue for each of `ways`. */
export const swipe = (label: string, ways: readonly SwipeDir[] = ['right']) => ({ kind: 'swipe', label, ways }) as const;

/** Touches counted as fast as they come. The phone shows only the cue: `label` is for screen readers. */
export const mash = (label: string, options: MashOptions = {}) => ({ kind: 'mash', label, ...options }) as const;
/** One to three for each jolt of the phone, by how hard it was. A tap counts one and a stroke two. */
export const shake = (label: string, options: ShakeOptions) => ({ kind: 'shake', label, ...options }) as const;

/** Breath on the microphone, by how hard it is. The phone asks for the microphone at the first tap; without it, tapping counts. */
export const blow = (label: string, options: BlowOptions) => ({ kind: 'blow', label, ...options }) as const;

/** From -1 to 1 by leaning the phone, or by holding one half of it: `touch` is what the phone says when it cannot feel a lean. */
export const steer = (axis: SteerAxis, label: string, touch: string) => ({ kind: 'steer', axis, label, touch }) as const;
/** -1, 0 or 1 by holding one half of the phone, for walking: a steer that never listens to a lean. */
export const walk = (axis: SteerAxis, label: string) => ({ kind: 'steer', axis, label, touch: label, thumbOnly: true }) as const;

/** One of the `options` that `phone` returns: swiping sideways goes round them, and up chooses. For a game with a table. With `pictures`, the game's own `Option` draws each. With `share`, the game hears which one a player has on show: `shown` in a `TableCtx`. */
export const pick = (label: string, options: { pictures?: boolean; share?: boolean } = {}) => ({ kind: 'pick', label, ...options }) as const;
/** Shows the `secret` that `phone` returns for as long as a finger is down, also to a player with nothing to do. For a game with a table. */
export const peek = (label: string) => ({ kind: 'peek', label }) as const;

/** Drag to aim and let go to fire. The game hears of the aim as it moves, with `fire` false, so the TV can show it. For a game with a table. */
export const aim = (label: string) => ({ kind: 'aim', label }) as const;

/** Hold a thumb down, swing the phone and let go. `flick` names it on a phone that cannot feel a swing; a flick up works on any. */
export const fling = (label: string, flick: string) => ({ kind: 'fling', label, flick }) as const;

/** A line of text from the phone's keyboard. For a game with a table. */
export const write = (label: string, options: WriteOptions) => ({ kind: 'write', label, ...options }) as const;

/** A sheet of paper with pens to draw with. For a game with a table, which keeps the strokes with `applyInk`. */
export const draw = (label: string) => ({ kind: 'draw', label }) as const;

export type Controls = Readonly<Record<string, Control>>;

/** A phone is played without looking at it, which stops working past two controls. */
export const MAX_CONTROLS = 2;

/** How many places to touch these controls take: a stroke and a tap cannot be mistaken for each other, so a swipe shares its own. */
export const areasOf = (controls: Control[]): number => {
  const has = (kind: Control['kind']) => controls.some((control) => control.kind === kind);
  return controls.length - (has('swipe') && has('tap') ? 1 : 0);
};

/** The message every engine game receives. `at` is the phone's clock and orders one phone's inputs. */
export interface ControlInput {
  control: string;
  /** The `id` of the option for a pick. */
  value: boolean | string | number | (Aim & { fire: boolean }) | Fling | Written | InkOp;
  at: number;
  /** The phase it was made in, for a game with a table. */
  turn?: number;
  /** For a pick that shares: the option was swiped to, not chosen. */
  shown?: true;
}

/** The most of a mash, a shake or a blow one message carries. Phones send them in batches, so a slow link costs nothing. */
export const MAX_BATCH = { mash: 12, shake: 60, blow: 40 };

const batch = (max: number) => z.number().int().min(1).max(max);

const VALUES = {
  hold: z.boolean(),
  tap: z.literal(true),
  swipe: z.enum(['left', 'right', 'up', 'down']),
  mash: batch(MAX_BATCH.mash),
  shake: batch(MAX_BATCH.shake),
  blow: batch(MAX_BATCH.blow),
  steer: z.number().min(-1).max(1),
  pick: z.string().min(1).max(64),
  peek: z.literal(true),
  aim: z.object({ angle: z.number().int().min(0).max(180), power: z.number().int().min(MIN_POWER).max(MAX_POWER), fire: z.boolean() }),
  fling: z.object({ power: z.number().min(0).max(1), aim: z.number().min(-1).max(1) }),
  write: z.object({ text: z.string(), done: z.boolean() }),
  draw: z.union([
    z.object({ trim: z.number().int().min(0).max(MAX_STROKES) }),
    z.object({
      ink: z.object({
        stroke: z.number().int().min(0).max(MAX_STROKES),
        at: z.number().int().min(0),
        color: z.number().int().min(0).max(PENS.length - 1),
        p: z.string().regex(POINTS),
      }),
    }),
  ]),
};

/** Accepts only the inputs these controls can send. */
export function controlInput(controls: Controls): z.ZodType<ControlInput> {
  const at = z.number().int().nonnegative();
  return z.union(
    Object.entries(controls).map(([name, control]) => z.object({
      control: z.literal(name),
      value: control.kind === 'write' ? VALUES.write.extend({ text: z.string().max(control.max) }) : VALUES[control.kind],
      at,
      turn: z.number().int().optional(),
      // Dropped from any other control, it would leave a choice behind.
      shown: control.kind === 'pick' && control.share ? z.literal(true).optional() : z.undefined().optional(),
    })),
  );
}
