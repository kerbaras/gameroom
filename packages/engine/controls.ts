import { z } from 'zod';

/** What a player can do on the phone. The game says what a control means; the engine draws it and carries its input. */
export type Control =
  | { kind: 'hold'; label: string; held: string }
  | { kind: 'tap'; label: string }
  | { kind: 'swipe'; label: string };

export type SwipeDir = 'left' | 'right' | 'up' | 'down';

/** What a control sends: a hold its new state, a swipe its direction, a tap nothing more. */
export interface ControlValues {
  hold: boolean;
  tap: true;
  swipe: SwipeDir;
}

/** On while a finger is down. `label` shows when it is up, `held` while it is down. */
export const hold = (label: string, held: string) => ({ kind: 'hold', label, held }) as const;
/** Once for every touch, the moment the finger lands. */
export const tap = (label: string) => ({ kind: 'tap', label }) as const;
/** Once for every stroke, with its direction. */
export const swipe = (label: string) => ({ kind: 'swipe', label }) as const;

export type Controls = Readonly<Record<string, Control>>;

/** A phone is played without looking at it, which stops working past two controls. */
export const MAX_CONTROLS = 2;

/** The message every engine game receives. `at` is the phone's clock and orders one phone's inputs. */
export interface ControlInput {
  control: string;
  value: boolean | SwipeDir;
  at: number;
}

const VALUES = {
  hold: z.boolean(),
  tap: z.literal(true),
  swipe: z.enum(['left', 'right', 'up', 'down']),
};

/** Accepts only the inputs these controls can send. */
export function controlInput(controls: Controls): z.ZodType<ControlInput> {
  const at = z.number().int().nonnegative();
  return z.union(
    Object.entries(controls).map(([name, { kind }]) => z.object({ control: z.literal(name), value: VALUES[kind], at })),
  );
}
