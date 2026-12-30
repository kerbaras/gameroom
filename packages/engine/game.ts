import { defineGame, type Ctx, type GameDef } from './game-sdk';
import { controlInput, MAX_BATCH, MAX_CONTROLS, type Control, type ControlInput, type Controls, type ControlValues } from './controls';

/** How often the TV and the phones get a new view while the world moves. */
const VIEW_MS = 100;

/** The place a round is played in, and what each player is there. */
export interface World<Level, Body> {
  map: Level;
  /** By player id. */
  bodies: Record<string, Body>;
}

/** What the engine lets a game do on top of `Ctx`. */
export interface EngineCtx extends Ctx {
  /** Ms since the round started; negative during the countdown. */
  t: number;
  /** Ends play `ms` from now instead of when it was going to end. */
  finishIn(ms: number): void;
}

export interface WorldDef<Level, Body> {
  /** Makes the round's map, for a game that has one. Draw every random number from `rng`, so a seed always gives the same map. */
  map?(rng: () => number): Level;
  /** Puts player `index` of `count` into the world. */
  spawn(index: number, count: number): Body;
  /** A player left for good. Without it their body is taken out of the world. */
  leave?(world: World<Level, Body>, playerId: string, ctx: EngineCtx): void;
  /** For a world that moves by itself; without it only the players' controls change anything. */
  physics?: {
    stepMs: number;
    /** Moves the world from `t` to `t + stepMs`, in ms since the round started. */
    step(world: World<Level, Body>, t: number): void;
  };
}

export interface RoundDef<Level, Body> {
  /** The countdown before anything moves. */
  readyMs: number;
  playMs: number;
  /** The world keeps moving this long after play ends, before the results. */
  outroMs: number;
  score(body: Body, world: World<Level, Body>): number;
  /** Ends play as soon as this is true after a step or a leave, instead of at `playMs`. */
  over?(world: World<Level, Body>): boolean;
}

/** What the phone shows besides its controls. */
export interface PhoneText {
  /** The one big number or word. */
  big?: string;
  /** A short line under it. */
  note?: string;
  /** How full the bar under the controls' cue is, 0 to 1. */
  fill?: number;
  /** This player is done before the others: their controls switch off. */
  done?: boolean;
  /** Something to feel as well as read: a phone that can buzzes each time this turns true. iPhones cannot, so say it in `note` too. */
  buzz?: boolean;
}

export interface Clock {
  startsAt: number;
  /** When play ends and the phone's controls switch off. */
  finishAt: number;
  endsAt: number;
  /** Ms of the round simulated so far; a multiple of the physics step. */
  t: number;
}

/** The view of every phone whose game leaves its screen to the engine. */
export interface PhoneView extends PhoneText {
  startsAt: number;
  finishAt: number;
  /** Holds the server believes are down, and steers it believes are off centre. */
  held: string[];
  /** How much of each mash, shake and blow the server has counted. */
  made: Record<string, number>;
}

interface State<Level, Body> extends Clock {
  world: World<Level, Body>;
  /** By player, then control: whether a hold is down or a steer is off centre, and when its phone last changed it. */
  holds: Record<string, Record<string, { down: boolean; at: number }>>;
  /** By player, then control: how much of a mash, a shake or a blow has counted. */
  made: Record<string, Record<string, number>>;
}

type Handler<Level, Body> = (body: Body, value: never, world: World<Level, Body>, ctx: EngineCtx) => void;

interface Spec<Level, Body> {
  world: WorldDef<Level, Body>;
  round: RoundDef<Level, Body>;
  controls: Record<string, Control>;
  handlers: Record<string, Handler<Level, Body>>;
}

export interface GameInfo {
  id: string;
  name: string;
  blurb: string;
  /** Fewest and most players. */
  players: [min: number, max: number];
}

/**
 * Starts a game. Chain what it is made of and finish with `build`:
 *
 *   game({ id, name, blurb, players: [2, 8] })
 *     .world({ map, spawn, physics })
 *     .round({ readyMs, playMs, outroMs, score })
 *     .control('climb', hold('Hold to climb', 'Climbing'), (plane, held) => { plane.climbing = held; })
 *     .build({ tv, phone });
 *
 * The engine keeps time, steps the physics, orders late inputs and lets go of what a lost phone was holding.
 */
export const game = (info: GameInfo) => ({
  world: <Level, Body>(world: WorldDef<Level, Body>) => ({
    round: (round: RoundDef<Level, Body>) => new Builder<Level, Body>(info, { world, round, controls: {}, handlers: {} }),
  }),
});

class Builder<Level, Body> {
  constructor(
    private readonly info: GameInfo,
    private readonly spec: Spec<Level, Body>,
  ) {}

  /** Puts a control on the phone and says what it does to the body of the player who uses it. */
  control<C extends Control>(
    name: string,
    control: C,
    on: (body: Body, value: ControlValues[C['kind']], world: World<Level, Body>, ctx: EngineCtx) => void,
  ): Builder<Level, Body> {
    const { controls, handlers } = this.spec;
    if (name in controls) throw new Error(`${this.info.id}: two controls are named "${name}"`);
    if (Object.keys(controls).length === MAX_CONTROLS) {
      throw new Error(`${this.info.id}: a phone has at most ${MAX_CONTROLS} controls`);
    }
    return new Builder(this.info, {
      ...this.spec,
      controls: { ...controls, [name]: control },
      handlers: { ...handlers, [name]: on },
    });
  }

  build<TvV>(views: {
    tv(world: World<Level, Body>, clock: Clock): TvV;
    phone?(body: Body, world: World<Level, Body>, clock: Clock): PhoneText;
  }): GameDef<State<Level, Body>, ControlInput, TvV, PhoneView> & { controls: Controls } {
    const { id, name, blurb, players: [minPlayers, maxPlayers] } = this.info;
    const { world: worldDef, round, controls, handlers } = this.spec;
    const { physics } = worldDef;
    if (!Object.keys(controls).length) throw new Error(`${id}: a game needs a control`);

    const engineCtx = (s: State<Level, Body>, ctx: Ctx): EngineCtx => ({
      ...ctx,
      t: ctx.now() - s.startsAt,
      finishIn(ms) {
        s.finishAt = ctx.now() + ms;
        s.endsAt = ctx.setTimer('end', ms + round.outroMs);
      },
    });
    const finishIfOver = (s: State<Level, Body>, ctx: Ctx) => {
      if (ctx.now() < s.finishAt && round.over?.(s.world)) engineCtx(s, ctx).finishIn(0);
    };
    const advance = (s: State<Level, Body>, ctx: Ctx) => {
      if (!physics) return;
      const { stepMs, step } = physics;
      const until = Math.min(ctx.now(), s.endsAt) - s.startsAt;
      for (; s.t + stepMs <= until; s.t += stepMs) step(s.world, s.t);
      finishIfOver(s, ctx);
    };
    const apply = (s: State<Level, Body>, ctx: Ctx, playerId: string, control: string, value: unknown) => {
      const body = s.world.bodies[playerId];
      if (body) handlers[control]!(body, value as never, s.world, engineCtx(s, ctx));
    };
    /** How much of a batch counts: none before the start, and never more than a person could have made by now. */
    const counted = (s: State<Level, Body>, ctx: Ctx, playerId: string, name: string, batch: number) => {
      const control = controls[name]!;
      // A batch that arrives after the finish was made before it: the controls are off by then.
      const elapsed = Math.min(ctx.now(), s.finishAt) - s.startsAt;
      if (elapsed < 0) return 0;
      if (!('perSecond' in control) || control.perSecond === undefined) return batch;
      const most = Math.floor((elapsed / 1000) * control.perSecond) + MAX_BATCH[control.kind];
      return Math.max(0, Math.min(batch, most - (s.made[playerId]![name] ?? 0)));
    };

    const def = defineGame<State<Level, Body>, ControlInput, TvV, PhoneView>({
      id,
      name,
      blurb,
      minPlayers,
      maxPlayers,
      input: controlInput(controls),

      init(ctx, players) {
        const startsAt = ctx.now() + round.readyMs;
        if (physics) ctx.setTimer('view', round.readyMs + VIEW_MS);
        return {
          startsAt,
          finishAt: startsAt + round.playMs,
          endsAt: ctx.setTimer('end', round.readyMs + round.playMs + round.outroMs),
          t: 0,
          world: {
            map: worldDef.map?.(ctx.rng) as Level,
            bodies: Object.fromEntries(players.map((p, i) => [p.id, worldDef.spawn(i, players.length)])),
          },
          holds: Object.fromEntries(players.map((p) => [p.id, {}])),
          made: Object.fromEntries(players.map((p) => [p.id, {}])),
        };
      },

      onInput(s, ctx, playerId, { control, value, at }) {
        const holds = s.holds[playerId];
        if (!holds) return;
        const { kind } = controls[control]!;
        if (kind === 'hold' || kind === 'steer') {
          // Inputs can overtake each other on the way, so a press must not undo the release that followed it.
          if (at <= (holds[control]?.at ?? -1)) return;
          holds[control] = { down: !!value, at };
        } else if (typeof value === 'number') {
          value = counted(s, ctx, playerId, control, value);
          if (!value) return;
          const made = s.made[playerId]!;
          made[control] = (made[control] ?? 0) + value;
        }
        advance(s, ctx);
        apply(s, ctx, playerId, control, value);
      },

      onTimer(s, ctx, timer) {
        advance(s, ctx);
        if (timer === 'view') ctx.setTimer('view', VIEW_MS);
        else ctx.end(Object.fromEntries(Object.entries(s.world.bodies).map(([p, body]) => [p, round.score(body, s.world)])));
      },

      onConnection(s, ctx, playerId, connected) {
        if (connected) return;
        advance(s, ctx);
        // A phone that is gone can never send the release.
        for (const [control, held] of Object.entries(s.holds[playerId] ?? {})) {
          if (!held.down) continue;
          held.down = false;
          apply(s, ctx, playerId, control, controls[control]!.kind === 'steer' ? 0 : false);
        }
      },

      onLeave(s, ctx, playerId) {
        if (worldDef.leave) worldDef.leave(s.world, playerId, engineCtx(s, ctx));
        else delete s.world.bodies[playerId];
        delete s.holds[playerId];
        delete s.made[playerId];
        finishIfOver(s, ctx);
      },

      tvView: ({ world, startsAt, finishAt, endsAt, t }) => views.tv(world, { startsAt, finishAt, endsAt, t }),
      padView({ world, holds, made, startsAt, finishAt, endsAt, t }, playerId) {
        const body = world.bodies[playerId];
        const held = Object.entries(holds[playerId] ?? {}).flatMap(([control, { down }]) => (down ? [control] : []));
        return { startsAt, finishAt, held, made: made[playerId] ?? {}, ...(body && views.phone?.(body, world, { startsAt, finishAt, endsAt, t })) };
      },
    });
    return { ...def, controls };
  }
}
