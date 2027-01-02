import { defineGame, type Ctx, type GameDef, type Player } from './game-sdk';
import { controlInput, MAX_BATCH, MAX_CONTROLS, type Control, type ControlInput, type Controls, type Aim, type ControlValues, type PickOption } from './controls';
import type { Stroke } from './ink';
import { TableBuilder, type PhaseDef, type TableDef } from './table';
import { forLevel, leveled, type LevelDef, type PerLevel } from './levels';
import { AWAY_MS, awayOf, awayPlayer, awayTimer, goneWith } from './away';

/** How often the TV and the phones get a new view while the world moves. */
const VIEW_MS = 100;
/** How far back a phone may date what it sent, so what was done in time still counts when a slow link delivers it late. */
export const LATE_MS = 600;

/** The place a round is played in, and what each player is there. */
export interface World<Level, Body> {
  map: Level;
  /** By player id. */
  bodies: Record<string, Body>;
  /**
   * The players whose phone has been gone for `AWAY_MS`: they are still in the game and may be back, but nothing should
   * wait for them. Empty when every phone is gone. The engine keeps it.
   */
  away: string[];
}

/** What the engine lets a game do on top of `Ctx`. */
export interface EngineCtx extends Ctx {
  /** Ms since the round started; negative during the countdown. */
  t: number;
  /** When the phone made this input, on the same clock as `t` and at most `LATE_MS` before it, or the round's `lateMs`. */
  madeAt: number;
  /** Ends play `ms` from now instead of when it was going to end. */
  finishIn(ms: number): void;
}

export interface WorldDef<Level, Body> {
  /** Makes a round's map, for a game that has one. Draw every random number from `rng`, so a seed always gives the same map. `before` is the world of the round that ended. */
  map?(rng: () => number, players: number, round: number, before?: World<Level, Body>): Level;
  /** Puts player `index` of `count` into the world, at the start of each round. `before` is what they were as the last one ended. */
  spawn(index: number, count: number, map: Level, before: Body | undefined, player: Player): Body;
  /** A player left for good. Without it their body is taken out of the world. */
  leave?(world: World<Level, Body>, playerId: string, ctx: EngineCtx): void;
  /** A player's phone lost its connection. Holds are let go anyway; this is for what goes on without one. */
  away?(body: Body, world: World<Level, Body>, ctx: EngineCtx): void;
  /** Their phone is back. */
  back?(body: Body, world: World<Level, Body>): void;
  /** For a world that moves by itself; without it only the players' controls change anything. */
  physics?: {
    stepMs: number;
    /** How often the screens get a new view, for a world too quick for the usual 100 ms. */
    viewMs?: number;
    /** Moves the world from `t` to `t + stepMs`, in ms since the round started. */
    step(world: World<Level, Body>, t: number, rng: () => number): void;
  };
}

export interface RoundDef<Level, Body> {
  /** How many rounds are played, each in a new world; a player's scores add up. One without it. */
  count?: number;
  /** True once no further round can change who wins, checked as a round ends. */
  decided?(world: World<Level, Body>, scores: Record<string, number>): boolean;
  /** The countdown before anything moves. */
  readyMs: number | ((round: number) => number);
  /** How long play lasts, at most. */
  playMs: number | ((map: Level) => number);
  /** The world keeps moving this long after play ends, before the next round or the results. */
  outroMs: number;
  /** How far back a phone may date its input, when waiting longer than `LATE_MS` for one spoils nothing. */
  lateMs?: number;
  score(body: Body, world: World<Level, Body>): number;
  /**
   * What this round is worth in the results to a player who leaves during it, for a round whose score means nothing
   * until it is over: a race, a round a team takes. `t` is how many ms into the round they left. Their `score` without it.
   */
  kept?(body: Body, world: World<Level, Body>, t: number): number;
  /** The team a player is on, for a game played in teams: the results then place teams, not players. */
  team?(body: Body, world: World<Level, Body>): number;
  /** Sharing first place is a draw: the results then say so, where another game's would tell each of them they won. */
  draws?: boolean;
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
  /** Ms between the beats this player taps along to, the first as the round starts: the phone shows them and ticks, from the count-in on. */
  beatMs?: number;
  /** Which of the game's `seats` this player is in: their phone has that seat's controls and no others. */
  seat?: string;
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
  /** From 1. */
  round: number;
}

/** The view of every phone whose game leaves its screen to the engine. */
export interface PhoneView extends PhoneText {
  /** The controls of this player's seat, for a game with `seats`; all of them without it. */
  use?: string[];
  startsAt: number;
  finishAt: number;
  /** Holds the server believes are down, and steers it believes are off centre. */
  held: string[];
  /** How much of each mash, shake and blow the server has counted, and how many flings have reached it. */
  made: Record<string, number>;
  /** Another round follows this one. */
  more: boolean;
  /** For a game with a table: which phase this is, what there is to `pick` from, and what the player picked. */
  turn?: number;
  /** When this phone made the last input this view has in it. */
  heard?: number;
  /** What the game's `ahead` works from. */
  ahead?: unknown;
  options?: PickOption[];
  chosen?: string;
  aim?: Aim;
  die?: number;
  hand?: HandDie[];
  secret?: Secret;
  signal?: Signal;
  timer?: Timer;
  back?: Returned;
  drawing?: Stroke[];
  /** What the game's `Scene` draws on this phone. */
  scene?: unknown;
}

/** A moment every phone shows by itself, on the server's clock, so a slow link makes nobody see it late. */
export interface Signal {
  at: number;
  /** The controls switch off after this. */
  until: number;
  /** What takes the note's place at the signal, and once it is too late. */
  note: string;
  missed: string;
}

/** Time running out, for a phone its player looks at instead of the TV. */
export interface Timer {
  from: number;
  until: number;
}

/** A text the game would not take, handed back to be changed. */
export interface Returned {
  /** Another number for every text, so the same one can come back twice. */
  n: number;
  text: string;
}

/** What a `peek` shows. */
export interface Secret {
  /** The one word that matters. */
  word: string;
  /** Short lines above and below it. */
  over?: string;
  under?: string;
}

export interface HandDie {
  face: number;
  /** Picked out from the others. */
  lit?: boolean;
}

interface State<Level, Body> extends Clock {
  world: World<Level, Body>;
  /** Everyone who started, by player id. */
  cast: Record<string, Player>;
  /** By player, then control: whether a hold is down or a steer is off centre, and when its phone last changed it. */
  holds: Record<string, Record<string, { down: boolean; at: number }>>;
  /** By player, then control: how much of a mash, a shake or a blow has counted. */
  made: Record<string, Record<string, number>>;
  /** By player, for a game with `seats`: the seat they are in, the one before it, and the ms of the round at which they moved, if they have. */
  seats: Record<string, { seat?: string; before?: string; since?: number }>;
  /** By player: what the rounds before this one scored. */
  banked: Record<string, number>;
  /** Whose phone has been gone for `AWAY_MS`. A game saved before games were told has none. */
  gone?: string[];
}

type Handler<Level, Body> = (body: Body, value: never, world: World<Level, Body>, ctx: EngineCtx) => void;

interface Spec<Level, Body, Is> {
  world: PerLevel<Is, WorldDef<Level, Body>>;
  round: PerLevel<Is, RoundDef<Level, Body>>;
  levels?: LevelDef<Is>[];
  controls: Record<string, Control>;
  handlers: Record<string, Handler<Level, Body>>;
  seats?: Record<string, string[]>;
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
 *
 * A game of turns, answers or votes has a table and phases in place of a world and rounds:
 *
 *   game({ … })
 *     .table({ deal, score, leave })
 *     .phases({ vote: { ms, controls: ['vote'], acts, next }, reveal: { ms, next } })
 *     .control('vote', pick('Swipe up to vote'), (table, playerId, choice) => { table.votes[playerId] = choice; })
 *     .build({ tv, phone });
 *
 * A game with levels names them first, and makes its world and round, or its table and phases, from the picked one:
 *
 *   game({ … })
 *     .levels([{ id: 'breeze', name: 'Breeze', is: { gates: 18 } }, { id: 'storm', name: 'Storm', is: { gates: 26 } }])
 *     .world((level) => ({ map: (rng) => buildCourse(rng, level), spawn, physics }))
 *     .round((level) => ({ readyMs, playMs: runMs(level), outroMs, score }))
 */
const parts = <Is>(info: GameInfo, levels?: LevelDef<Is>[]) => ({
  world: <Level, Body>(world: PerLevel<Is, WorldDef<Level, Body>>) => ({
    round: (round: PerLevel<Is, RoundDef<Level, Body>>) => new Builder<Level, Body, Is>(info, { world, round, levels, controls: {}, handlers: {} }),
  }),
  table: <Table>(table: PerLevel<Is, TableDef<Table>>) => ({
    /** The first one opens the game. */
    phases: <Phase extends string>(phases: PerLevel<Is, Record<Phase, PhaseDef<Table, NoInfer<Phase>>>>) =>
      new TableBuilder<Table, Phase, Is>(info, { table, phases, levels, controls: {}, handlers: {} }),
  }),
});

export const game = (info: GameInfo) => ({
  ...parts<undefined>(info),
  /**
   * For a game that can be played more than one way. The host picks a level on the TV and the game is made from what
   * it `is`; the first is the one a room gets without picking. The controls are the same on every level.
   */
  levels: <Is>(levels: LevelDef<Is>[]) => parts(info, levels),
});

interface Views<Level, Body, TvV> {
  /** `scores` are by player id, this round's included. */
  tv(world: World<Level, Body>, clock: Clock, scores: Record<string, number>): TvV;
  phone?(body: Body, world: World<Level, Body>, clock: Clock): PhoneText;
  /** For a picture only this player may see: what the `Scene` in the game's `GameUi` draws on their phone, and nothing while there is none. */
  scene?(body: Body, world: World<Level, Body>, clock: Clock): unknown;
}

class Builder<Level, Body, Is> {
  constructor(
    private readonly info: GameInfo,
    private readonly spec: Spec<Level, Body, Is>,
  ) {}

  /** Puts a control on the phone and says what it does to the body of the player who uses it. */
  control<C extends Control>(
    name: string,
    control: C,
    on: (body: Body, value: ControlValues[C['kind']], world: World<Level, Body>, ctx: EngineCtx) => void,
  ): Builder<Level, Body, Is> {
    const { controls, handlers } = this.spec;
    if (name in controls) throw new Error(`${this.info.id}: two controls are named "${name}"`);
    return new Builder(this.info, {
      ...this.spec,
      controls: { ...controls, [name]: control },
      handlers: { ...handlers, [name]: on },
    });
  }

  /** For a game where players do different jobs: the controls on the phone in each. `phone` says who is in which seat. */
  seats(seats: Record<string, string[]>): Builder<Level, Body, Is> {
    return new Builder(this.info, { ...this.spec, seats });
  }

  build<TvV>(views: Views<Level, Body, TvV>) {
    return leveled(this.info.id, this.spec.levels, (level) => this.make(views, level));
  }

  private make<TvV>(views: Views<Level, Body, TvV>, level: Is): GameDef<State<Level, Body>, ControlInput, TvV, PhoneView> & { controls: Controls } {
    const { id, name, blurb, players: [minPlayers, maxPlayers] } = this.info;
    const { controls, handlers, seats } = this.spec;
    const worldDef = forLevel(this.spec.world, level);
    const round = forLevel(this.spec.round, level);
    const { physics } = worldDef;
    if (!Object.keys(controls).length) throw new Error(`${id}: a game needs a control`);
    for (const names of Object.values(seats ?? { all: Object.keys(controls) })) {
      if (names.length > MAX_CONTROLS) throw new Error(`${id}: a phone has at most ${MAX_CONTROLS} controls`);
      for (const name of names) if (!(name in controls)) throw new Error(`${id}: a seat has no control named "${name}"`);
    }

    const rounds = round.count ?? 1;
    const viewMs = physics?.viewMs ?? VIEW_MS;
    const clockOf = ({ startsAt, finishAt, endsAt, t, round }: State<Level, Body>): Clock => ({ startsAt, finishAt, endsAt, t, round });
    const scoresOf = ({ world, banked }: State<Level, Body>, score = round.score) =>
      Object.fromEntries(Object.entries(world.bodies).map(([p, body]) => [p, (banked[p] ?? 0) + score(body, world)]));
    const more = (s: State<Level, Body>) =>
      s.round < rounds && Object.keys(s.holds).length >= minPlayers && !round.decided?.(s.world, scoresOf(s));

    const startRound = (ctx: Ctx, cast: Record<string, Player>, players: string[], number: number, last?: State<Level, Body>): State<Level, Body> => {
      const gone = last?.gone ?? [];
      const readyMs = typeof round.readyMs === 'number' ? round.readyMs : round.readyMs(number);
      const startsAt = ctx.now() + readyMs;
      if (physics) ctx.setTimer('view', readyMs + viewMs);
      const map = worldDef.map?.(ctx.rng, players.length, number, last?.world) as Level;
      const playMs = typeof round.playMs === 'number' ? round.playMs : round.playMs(map);
      return {
        startsAt,
        finishAt: startsAt + playMs,
        endsAt: ctx.setTimer('end', readyMs + playMs + round.outroMs),
        t: 0,
        round: number,
        world: {
          map,
          bodies: Object.fromEntries(players.map((p, i) => [p, worldDef.spawn(i, players.length, map, last?.world.bodies[p], cast[p]!)])),
          away: awayOf(gone, players),
        },
        cast,
        holds: Object.fromEntries(players.map((p) => [p, {}])),
        made: Object.fromEntries(players.map((p) => [p, {}])),
        seats: {},
        banked: last ? scoresOf(last) : {},
        gone,
      };
    };
    /** Whose phone is gone for good, for a game saved before that was kept: whoever is away as it goes on. */
    const goneIn = (s: State<Level, Body>, ctx: Ctx) => (s.gone ??= Object.keys(s.holds).filter((p) => !ctx.connected(p)));
    /** Tells the world who it no longer waits for. */
    const mark = (s: State<Level, Body>, ctx: Ctx, gone: string[]) => {
      s.gone = gone;
      s.world.away = awayOf(gone, Object.keys(s.holds));
      finishIfOver(s, ctx);
    };
    /** The world of a game saved before worlds were told who is away. */
    const worldOf = ({ world }: State<Level, Body>): World<Level, Body> => (world.away ? world : { ...world, away: [] });

    const engineCtx = (s: State<Level, Body>, ctx: Ctx, at = ctx.now()): EngineCtx => ({
      ...ctx,
      t: ctx.now() - s.startsAt,
      madeAt: Math.max(at, ctx.now() - (round.lateMs ?? LATE_MS)) - s.startsAt,
      finishIn(ms) {
        s.finishAt = ctx.now() + ms;
        s.endsAt = ctx.setTimer('end', ms + round.outroMs);
      },
    });
    const finishIfOver = (s: State<Level, Body>, ctx: Ctx) => {
      if (ctx.now() < s.finishAt && round.over?.(s.world)) engineCtx(s, ctx).finishIn(0);
    };
    /** A game saved before worlds were told who is away learns it as it goes on. */
    const tell = (s: State<Level, Body>, ctx: Ctx) => void (s.world.away ??= awayOf(goneIn(s, ctx), Object.keys(s.holds)));
    const advance = (s: State<Level, Body>, ctx: Ctx) => {
      tell(s, ctx);
      if (!physics) return;
      const { stepMs, step } = physics;
      const until = Math.min(ctx.now(), s.endsAt) - s.startsAt;
      for (; s.t + stepMs <= until; s.t += stepMs) step(s.world, s.t, ctx.rng);
      reseat(s, ctx);
      finishIfOver(s, ctx);
    };
    /** Notes who has changed seats, and lets go of what they held in the one they left. */
    const reseat = (s: State<Level, Body>, ctx: Ctx) => {
      if (!seats) return;
      for (const player of Object.keys(s.holds)) {
        const { seat } = textOf(s, player) ?? {};
        const was = s.seats[player];
        if (was && was.seat === seat) continue;
        s.seats[player] = { seat, before: was?.seat, since: was && s.t };
        letGo(s, ctx, player, controlsOf(seat));
      }
    };
    const controlsOf = (seat = '') => seats?.[seat] ?? [];
    /** Undoes what a player was holding, but for the controls they keep: the release can no longer come. */
    const letGo = (s: State<Level, Body>, ctx: Ctx, playerId: string, keep: string[] = []) => {
      for (const [control, held] of Object.entries(s.holds[playerId] ?? {})) {
        if (!held.down || keep.includes(control)) continue;
        held.down = false;
        apply(s, ctx, playerId, control, controls[control]!.kind === 'steer' ? 0 : false);
      }
    };
    const apply = (s: State<Level, Body>, ctx: Ctx, playerId: string, control: string, value: unknown, at?: number) => {
      const body = s.world.bodies[playerId];
      if (body) handlers[control]!(body, value as never, s.world, engineCtx(s, ctx, at));
    };
    const textOf = (s: State<Level, Body>, playerId: string): PhoneText | undefined => {
      const body = s.world.bodies[playerId];
      return body && views.phone?.(body, worldOf(s), clockOf(s));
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
        // A phone that is gone as the game starts gets as long to be back as one that goes later.
        for (const p of players) if (!p.connected) ctx.setTimer(awayTimer(p.id), AWAY_MS);
        return startRound(ctx, Object.fromEntries(players.map((p) => [p.id, p])), players.map((p) => p.id), 1);
      },

      onInput(s, ctx, playerId, { control, value, at }) {
        const holds = s.holds[playerId];
        if (!holds) return;
        advance(s, ctx);
        reseat(s, ctx);
        const { kind } = controls[control]!;
        // A fling is counted as it arrives, thrown or not: its phone offers no other until it has an answer.
        if (kind === 'fling') s.made[playerId]![control] = (s.made[playerId]![control] ?? 0) + 1;
        const { seat, before, since } = s.seats[playerId] ?? {};
        // What counts is the seat the player was in when they made it, not when it got here.
        if (seats && !controlsOf(since !== undefined && at - s.startsAt < since ? before : seat).includes(control)) return;
        /** Made before they moved to a seat without this control: it counts up to the move, and no longer. */
        const left = !!seats && !controlsOf(seat).includes(control);
        // A phone's idea of the server's clock is only nearly right; ahead of it would be the future.
        const when = Math.min(at, ctx.now());
        if (kind === 'hold' || kind === 'steer') {
          // Inputs can overtake each other on the way, so a press must not undo the release that followed it.
          if (at <= (holds[control]?.at ?? -1)) return;
          holds[control] = { down: !!value && !left, at };
        } else if (typeof value === 'number') {
          value = counted(s, ctx, playerId, control, value);
          if (!value) return;
          const made = s.made[playerId]!;
          made[control] = (made[control] ?? 0) + value;
        }
        apply(s, ctx, playerId, control, value, when);
        if (left && value && (kind === 'hold' || kind === 'steer')) apply(s, ctx, playerId, control, kind === 'steer' ? 0 : false, s.startsAt + since!);
      },

      onTimer(s, ctx, timer) {
        advance(s, ctx);
        const gone = awayPlayer(timer);
        if (gone !== undefined) {
          if (gone in s.holds && !ctx.connected(gone)) mark(s, ctx, goneWith(goneIn(s, ctx), gone, Object.keys(s.holds), ctx.connected));
        } else if (timer === 'view') ctx.setTimer('view', viewMs);
        else if (more(s)) Object.assign(s, startRound(ctx, s.cast, Object.keys(s.holds), s.round + 1, s));
        else ctx.end(scoresOf(s));
      },

      onConnection(s, ctx, playerId, connected) {
        // A page that loads again reads the clock afresh, so a time its last one put in the future must not mute it.
        for (const held of Object.values(s.holds[playerId] ?? {})) held.at = Math.min(held.at, ctx.now());
        const body = s.world.bodies[playerId];
        if (connected) {
          ctx.clearTimer(awayTimer(playerId));
          mark(s, ctx, goneIn(s, ctx).filter((p) => p !== playerId));
          if (body) worldDef.back?.(body, s.world);
          return;
        }
        advance(s, ctx);
        if (!goneIn(s, ctx).includes(playerId)) ctx.setTimer(awayTimer(playerId), AWAY_MS);
        letGo(s, ctx, playerId);
        if (body) worldDef.away?.(body, s.world, engineCtx(s, ctx));
      },

      onLeave(s, ctx, playerId) {
        tell(s, ctx);
        if (worldDef.leave) worldDef.leave(s.world, playerId, engineCtx(s, ctx));
        else delete s.world.bodies[playerId];
        delete s.holds[playerId];
        delete s.made[playerId];
        ctx.clearTimer(awayTimer(playerId));
        mark(s, ctx, goneIn(s, ctx).filter((p) => p !== playerId));
      },

      scores: (s, ctx) => scoresOf(s, round.kept && ((body, world) => round.kept!(body, world, ctx.now() - s.startsAt))),
      outlast: !!round.kept,
      draws: round.draws,
      teams: round.team && (({ world }) => Object.fromEntries(Object.entries(world.bodies).map(([p, body]) => [p, round.team!(body, world)]))),
      tvView: (s) => views.tv(worldOf(s), clockOf(s), scoresOf(s)),
      padView(s, playerId) {
        const { holds, made, startsAt, finishAt } = s;
        const text = textOf(s, playerId);
        const body = s.world.bodies[playerId];
        const held = Object.entries(holds[playerId] ?? {}).flatMap(([control, { down }]) => (down ? [control] : []));
        return { startsAt, finishAt, held, made: made[playerId] ?? {}, more: more(s), ...text, scene: body && views.scene?.(body, worldOf(s), clockOf(s)), use: text?.seat === undefined ? undefined : seats?.[text.seat] };
      },
    });
    return { ...def, controls, scene: !!views.scene };
  }
}
