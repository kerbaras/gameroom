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

export interface WorldDef<Level, Body> {
  /** Makes the round's map, for a game that has one. Draw every random number from `rng`, so a seed always gives the same map. */
  map?(rng: () => number): Level;
  /** Puts player `index` of `count` into the world. */
  spawn(index: number, count: number): Body;
  /** For a world that moves by itself; without it only the players' controls change anything. */
  physics?: {
    stepMs: number;
    /** Moves the world from `t` to `t + stepMs`, in ms since the round started. */
    step(world: World<Level, Body>, t: number): void;
  };
}

export interface RoundDef<Body> {
  /** The countdown before anything moves. */
  readyMs: number;
  playMs: number;
  /** The world keeps moving this long after play ends, before the results. */
  outroMs: number;
  score(body: Body): number;
}

/** What the phone shows besides its controls. */
export interface PhoneText {
  /** The one big number or word. */
  big?: string;
  /** A short line under it. */
  note?: string;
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
  /** Holds the server believes are down. */
  held: string[];
  /** How much of each mash and shake the server has counted. */
  made: Record<string, number>;
}

interface State<Level, Body> extends Clock {
  world: World<Level, Body>;
  /** By player, then control: whether a hold is down, and when its phone last changed it. */
  holds: Record<string, Record<string, { down: boolean; at: number }>>;
  /** By player, then control: how much of a mash or a shake has counted. */
  made: Record<string, Record<string, number>>;
}

type Handler<Level, Body> = (body: Body, value: never, world: World<Level, Body>, ctx: Ctx) => void;

interface Spec<Level, Body> {
  world: WorldDef<Level, Body>;
  round: RoundDef<Body>;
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
    round: (round: RoundDef<Body>) => new Builder<Level, Body>(info, { world, round, controls: {}, handlers: {} }),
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
    on: (body: Body, value: ControlValues[C['kind']], world: World<Level, Body>, ctx: Ctx) => void,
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
    phone?(body: Body): PhoneText;
  }): GameDef<State<Level, Body>, ControlInput, TvV, PhoneView> & { controls: Controls } {
    const { id, name, blurb, players: [minPlayers, maxPlayers] } = this.info;
    const { world: worldDef, round, controls, handlers } = this.spec;
    const { physics } = worldDef;
    if (!Object.keys(controls).length) throw new Error(`${id}: a game needs a control`);

    const advance = (s: State<Level, Body>, now: number) => {
      if (!physics) return;
      const { stepMs, step } = physics;
      const until = Math.min(now, s.endsAt) - s.startsAt;
      for (; s.t + stepMs <= until; s.t += stepMs) step(s.world, s.t);
    };
    const apply = (s: State<Level, Body>, ctx: Ctx, playerId: string, control: string, value: unknown) => {
      const body = s.world.bodies[playerId];
      if (body) handlers[control]!(body, value as never, s.world, ctx);
    };
    /** How much of a batch counts: none before the start, and never more than a person could have made by now. */
    const counted = (s: State<Level, Body>, ctx: Ctx, playerId: string, name: string, batch: number) => {
      const control = controls[name]!;
      // A batch that arrives after the finish was made before it: the controls are off by then.
      const elapsed = Math.min(ctx.now(), s.finishAt) - s.startsAt;
      if (elapsed < 0) return 0;
      if (control.kind !== 'shake') return batch;
      const most = Math.floor((elapsed / 1000) * control.perSecond) + MAX_BATCH.shake;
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
        if (typeof value === 'boolean' && controls[control]!.kind === 'hold') {
          // Inputs can overtake each other on the way, so a press must not undo the release that followed it.
          if (at <= (holds[control]?.at ?? -1)) return;
          holds[control] = { down: value, at };
        }
        if (typeof value === 'number') {
          value = counted(s, ctx, playerId, control, value);
          if (!value) return;
          const made = s.made[playerId]!;
          made[control] = (made[control] ?? 0) + value;
        }
        advance(s, ctx.now());
        apply(s, ctx, playerId, control, value);
      },

      onTimer(s, ctx, timer) {
        advance(s, ctx.now());
        if (timer === 'view') ctx.setTimer('view', VIEW_MS);
        else ctx.end(Object.fromEntries(Object.entries(s.world.bodies).map(([p, body]) => [p, round.score(body)])));
      },

      onConnection(s, ctx, playerId, connected) {
        if (connected) return;
        advance(s, ctx.now());
        // A phone that is gone can never send the release.
        for (const [control, held] of Object.entries(s.holds[playerId] ?? {})) {
          if (!held.down) continue;
          held.down = false;
          apply(s, ctx, playerId, control, false);
        }
      },

      onLeave(s, _ctx, playerId) {
        delete s.world.bodies[playerId];
        delete s.holds[playerId];
        delete s.made[playerId];
      },

      tvView: ({ world, startsAt, finishAt, endsAt, t }) => views.tv(world, { startsAt, finishAt, endsAt, t }),
      padView({ world, holds, made, startsAt, finishAt }, playerId) {
        const body = world.bodies[playerId];
        const held = Object.entries(holds[playerId] ?? {}).flatMap(([control, { down }]) => (down ? [control] : []));
        return { startsAt, finishAt, held, made: made[playerId] ?? {}, ...(body && views.phone?.(body)) };
      },
    });
    return { ...def, controls };
  }
}
