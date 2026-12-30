import { z } from 'zod';

/** What a player can do on the phone. The game says what a control means; the engine draws it and carries its input. */
export type Control =
  | { kind: 'hold'; label: string; held: string }
  | { kind: 'tap'; label: string }
  | { kind: 'swipe'; label: string }
  | { kind: 'mash'; label: string }
  | ({ kind: 'shake'; label: string } & ShakeOptions);

export interface ShakeOptions {
  /** What the phone says instead of the label when it cannot feel motion: swiping and tapping count too. */
  swipe: string;
  /** More than the hardest shake makes in a second; anything past it is not counted. */
  perSecond: number;
  /** What the phone shows of its own total: the number in a unit, or a bar that starts over each time it is full. */
  shows: { unit: string } | { full: number };
}

export type SwipeDir = 'left' | 'right' | 'up' | 'down';

/** What a control sends: a hold its new state, a swipe its direction, a tap nothing more, a mash or a shake how much of it is new. */
export interface ControlValues {
  hold: boolean;
  tap: true;
  swipe: SwipeDir;
  mash: number;
  shake: number;
}

/** On while a finger is down. `label` shows when it is up, `held` while it is down. */
export const hold = (label: string, held: string) => ({ kind: 'hold', label, held }) as const;
/** Once for every touch, the moment the finger lands. */
export const tap = (label: string) => ({ kind: 'tap', label }) as const;
/** Once for every stroke, with its direction. */
export const swipe = (label: string) => ({ kind: 'swipe', label }) as const;

/** Touches counted as fast as they come. The phone shows only the cue: `label` is for screen readers. */
export const mash = (label: string) => ({ kind: 'mash', label }) as const;
/** One to three for each jolt of the phone, by how hard it was. A tap counts one and a stroke two. */
export const shake = (label: string, options: ShakeOptions) => ({ kind: 'shake', label, ...options }) as const;

export type Controls = Readonly<Record<string, Control>>;

/** A phone is played without looking at it, which stops working past two controls. */
export const MAX_CONTROLS = 2;

/** The message every engine game receives. `at` is the phone's clock and orders one phone's inputs. */
export interface ControlInput {
  control: string;
  value: boolean | SwipeDir | number;
  at: number;
}

/** The most of a mash or a shake one message carries. Phones send them in batches, so a slow link costs nothing. */
export const MAX_BATCH = { mash: 12, shake: 60 };

const batch = (max: number) => z.number().int().min(1).max(max);

const VALUES = {
  hold: z.boolean(),
  tap: z.literal(true),
  swipe: z.enum(['left', 'right', 'up', 'down']),
  mash: batch(MAX_BATCH.mash),
  shake: batch(MAX_BATCH.shake),
};

/** Accepts only the inputs these controls can send. */
export function controlInput(controls: Controls): z.ZodType<ControlInput> {
  const at = z.number().int().nonnegative();
  return z.union(
    Object.entries(controls).map(([name, { kind }]) => z.object({ control: z.literal(name), value: VALUES[kind], at })),
  );
}
