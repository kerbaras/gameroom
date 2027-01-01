import { defineGame, type Ctx, type GameDef, type Player } from './game-sdk';
import { areasOf, controlInput, MAX_CONTROLS, type Aim, type Control, type ControlInput, type Controls, type ControlValues, type PickOption, type Written } from './controls';
import type { Stroke } from './ink';
import { forLevel, leveled, type LevelDef, type PerLevel } from './levels';
import { AWAY_MS, awayOf, awayPlayer, awayTimer, goneWith } from './away';
import { LATE_MS, type GameInfo, type HandDie, type PhoneText, type PhoneView, type Returned, type Secret, type Signal, type Timer } from './game';

/** What a game may ask of the engine. The clock and the results are the phases' business. */
export interface TableCtx extends Pick<Ctx, 'now' | 'rng' | 'fx'> {
  /** In a control: when the phone made this input, by its idea of the server's clock and at most the phase's `lateMs` ago. A phone whose clock runs ahead dates it later than now. */
  madeAt: number;
  /** Starts the phase's time over, for a player who goes on or takes over in the same phase. */
  again(): void;
  /** The id of the option a player has on show in this phase's `pick`, of those they can choose from now. Only a pick that shares tells, and only once the player has swiped to one. */
  shown(playerId: string): string | undefined;
  /**
   * The players whose phone has been gone for `AWAY_MS`: they are still in the game and may be back, but nothing should
   * wait for them. Empty when every phone is gone.
   */
  away: string[];
}

export interface TableDef<Table> {
  /** Sets the game up. Draw every random number from `rng`, so a seed always gives the same table. */
  deal(players: Player[], rng: () => number): Table;
  score(table: Table, playerId: string): number;
  /**
   * What a player who leaves now has in the results, for a score that means nothing until the game is over: the
   * lives left in a game won by the last one standing. Their `score` without it.
   */
  kept?(table: Table, playerId: string): number;
  /** Sharing first place is a draw: the results then say so, where another game's would tell each of them they won. */
  draws?: boolean;
  /** The game ends with fewer players left than this. Two without it. */
  fewest?: number;
  /** A player left for good: take them out of whatever the table still waits for. */
  leave?(table: Table, playerId: string, phase: string, ctx: TableCtx): void;
}

/** One step of the game: everyone answering, one player's turn, or something to watch on the TV. */
export interface PhaseDef<Table, Phase extends string> {
  /** The phase is over after this long, so a pocketed phone never stalls the room. */
  ms: number | ((table: Table, now: number) => number);
  /** How far back a phone may date its input, when waiting longer than `LATE_MS` for one spoils nothing. */
  lateMs?: number;
  /** The controls the phone has in this phase; none without it. */
  controls?: string[];
  /** What happens on the way without ending the phase, each so many ms after its start. Read once the phase has started. */
  cues?(table: Table): Cue<Table>[];
  /**
   * Who still has something to do, of the players in the game. Only their controls work, and the phase ends as soon as
   * there is nobody left. Without it nobody acts and the phase lasts its `ms`. `away` are those of `players` whose phone
   * is gone (see `TableCtx.away`): leave out the ones the phase can do without, and it is checked again as one goes or is back.
   */
  acts?(table: Table, players: string[], away: string[]): string[];
  /** Runs before the phase's `ms` is read. */
  start?(table: Table, ctx: TableCtx): void;
  end?(table: Table, ctx: TableCtx): void;
  /** What comes after it: a phase, this one included, or the results. */
  next(table: Table): Phase | 'results';
}

export interface Cue<Table> {
  at: number;
  run(table: Table): void;
}

export interface TableClock<Phase extends string = string> {
  phase: Phase;
  /** When the phase started and when it runs out. */
  since: number;
  deadline: number;
}

export interface TablePhone extends Pick<PhoneText, 'big' | 'note' | 'buzz'> {
  /** Which of the phase's controls this player has; all of them without it. */
  use?: string[];
  /** Draws a bar that runs out, for a player who draws and so looks at the phone instead of the TV. */
  timer?: Timer;
  /** The last text of a `write` that the game turned down, for its player to change. */
  back?: Returned;
  /** What this player has drawn so far with a `draw`. */
  drawing?: Stroke[];
  /** Drawn as a die after `big`. */
  die?: number;
  /** The dice only this player sees. */
  hand?: HandDie[];
  /** What a `peek` shows this player. */
  secret?: Secret;
  /** For a phase that waits for a moment: when it comes and what the phone says then. */
  signal?: Signal;
  /** What this player can choose from with a `pick`, the first one on show. The engine takes no other answer. A player with nothing to do can only look through them. */
  options?: PickOption[];
  /** What the game's `ahead` needs to work out this phone's next screen by itself. Only this player gets it. */
  ahead?: unknown;
  /** The id of what they chose. */
  chosen?: string;
  /** Where the arrow keys of an `aim` go on from. */
  aim?: Aim;
}

interface State<Table, Phase extends string> extends TableClock<Phase> {
  table: Table;
  /** Who is still in the game, in seat order. */
  players: string[];
  /** Goes up with every phase. An input carrying another number was meant for a phase that is over. */
  turn: number;
  /** By player: when their phone last sent a text or a part of one. */
  wrote: Record<string, number>;
  /** By player: when they made the last input the game has dealt with, taken or not. */
  heard: Record<string, number>;
  /** By player: the option their pick has on show in this phase, for a pick that shares. Missing in a game saved before picks could share, until its next phase. */
  shown?: Record<string, string>;
  /** Whose phone has been gone for `AWAY_MS`. A game saved before games were told has none. */
  gone?: string[];
}

type Handler<Table> = (table: Table, playerId: string, value: never, ctx: TableCtx) => void;

interface Views<Table, Phase extends string, TvV> {
  /** Public. Nothing secret goes in here. */
  tv(table: Table, clock: TableClock<Phase>): TvV;
  /** Private to one player. */
  phone(table: Table, playerId: string, clock: TableClock<Phase>): TablePhone;
  /** Private to one player: what the game's `Scene` draws on their phone. */
  scene?(table: Table, playerId: string, clock: TableClock<Phase>): unknown;
  /** The game's `GameUi` has an `ahead`, which works from what `phone` returns as `ahead`. */
  ahead?: true;
}

interface Spec<Table, Phase extends string, Is> {
  table: PerLevel<Is, TableDef<Table>>;
  phases: PerLevel<Is, Record<Phase, PhaseDef<Table, Phase>>>;
  levels?: LevelDef<Is>[];
  controls: Record<string, Control>;
  handlers: Record<string, Handler<Table>>;
}

/** What a phone keeps while its player has nothing to do: a secret or options to look at, and a field whose keyboard would close with it. */
const STAYS = new Set<Control['kind']>(['peek', 'write', 'pick']);

/** A game played in phases around one table: turns, quizzes, votes. Started by `game(info).table(…)`. */
export class TableBuilder<Table, Phase extends string, Is = undefined> {
  constructor(
    private readonly info: GameInfo,
    private readonly spec: Spec<Table, Phase, Is>,
  ) {}

  /** Declares a control and says what it does. It runs only for a player who `acts` in a phase that has the control. */
  control<C extends Control>(
    name: string,
    control: C,
    on: (table: Table, playerId: string, value: ControlValues[C['kind']], ctx: TableCtx) => void,
  ): TableBuilder<Table, Phase, Is> {
    const { controls, handlers } = this.spec;
    if (name in controls) throw new Error(`${this.info.id}: two controls are named "${name}"`);
    return new TableBuilder(this.info, {
      ...this.spec,
      controls: { ...controls, [name]: control },
      handlers: { ...handlers, [name]: on },
    });
  }

  build<TvV>(views: Views<Table, Phase, TvV>) {
    return leveled(this.info.id, this.spec.levels, (level) => this.make(views, level));
  }

  private make<TvV>(views: Views<Table, Phase, TvV>, level: Is): GameDef<State<Table, Phase>, ControlInput, TvV, PhoneView> & { controls: Controls } {
    const { id, name, blurb, players: [minPlayers, maxPlayers] } = this.info;
    const { controls, handlers } = this.spec;
    const tableDef = forLevel(this.spec.table, level);
    const phases = forLevel(this.spec.phases, level);
    if (!Object.keys(controls).length) throw new Error(`${id}: a game needs a control`);
    for (const [phase, { controls: names = [] }] of Object.entries<PhaseDef<Table, Phase>>(phases)) {
      for (const control of names) if (!(control in controls)) throw new Error(`${id}: ${phase} has no control named "${control}"`);
      if (areasOf(names.map((name) => controls[name]!)) > MAX_CONTROLS) throw new Error(`${id}: a phone has at most ${MAX_CONTROLS} controls`);
    }
    type S = State<Table, Phase>;

    const clockOf = ({ phase, since, deadline }: S): TableClock<Phase> => ({ phase, since, deadline });
    const scoresBy = (score: TableDef<Table>['score']) => (s: S) => Object.fromEntries(s.players.map((p) => [p, score(s.table, p)]));
    const scoresOf = scoresBy(tableDef.score);
    const awayIn = (s: S) => awayOf(s.gone ?? [], s.players);
    const acting = (s: S) => phases[s.phase].acts?.(s.table, s.players, awayIn(s));
    /** Whose phone is gone for good, for a game saved before that was kept: whoever is away as it goes on. */
    const goneIn = (s: S, ctx: Ctx) => (s.gone ??= s.players.filter((p) => !ctx.connected(p)));

    const cuesOf = (s: S) => phases[s.phase].cues?.(s.table) ?? [];

    const begin = (s: S, ctx: Ctx) => {
      s.since = ctx.now();
      const { ms } = phases[s.phase];
      s.deadline = ctx.setTimer('phase', typeof ms === 'number' ? ms : ms(s.table, s.since));
      cuesOf(s).forEach(({ at }, i) => ctx.setTimer(`cue ${i}`, at));
    };
    const tableCtx = (s: S, ctx: Ctx, at = ctx.now()): TableCtx => ({
      now: ctx.now,
      rng: ctx.rng,
      fx: ctx.fx,
      madeAt: Math.max(at, ctx.now() - (phases[s.phase].lateMs ?? LATE_MS)),
      again: () => begin(s, ctx),
      shown: (playerId) => optionsOf(s, playerId)?.find((option) => option.id === s.shown?.[playerId])?.id,
      away: awayIn(s),
    });
    const optionsOf = (s: S, playerId: string) => views.phone(s.table, playerId, clockOf(s)).options;

    const enter = (s: S, ctx: Ctx, phase: Phase) => {
      s.phase = phase;
      s.turn += 1;
      s.shown = {};
      phases[phase].start?.(s.table, tableCtx(s, ctx));
      begin(s, ctx);
      finishIfDone(s, ctx);
    };
    const finish = (s: S, ctx: Ctx) => {
      ctx.clearTimer('phase');
      cuesOf(s).forEach((_, i) => ctx.clearTimer(`cue ${i}`));
      phases[s.phase].end?.(s.table, tableCtx(s, ctx));
      const next = phases[s.phase].next(s.table);
      if (next === 'results') ctx.end(scoresOf(s));
      else enter(s, ctx, next);
    };
    const finishIfDone = (s: S, ctx: Ctx) => {
      if (acting(s)?.length === 0) finish(s, ctx);
    };

    const def = defineGame<S, ControlInput, TvV, PhoneView>({
      id,
      name,
      blurb,
      minPlayers,
      maxPlayers,
      input: controlInput(controls),

      init(ctx, players) {
        const phase = Object.keys(phases)[0] as Phase;
        const s: S = { table: tableDef.deal(players, ctx.rng), players: players.map((p) => p.id), phase, turn: 0, since: 0, deadline: 0, wrote: {}, heard: {}, shown: {}, gone: [] };
        // A phone that is gone as the game starts gets as long to be back as one that goes later.
        for (const p of players) if (!p.connected) ctx.setTimer(awayTimer(p.id), AWAY_MS);
        enter(s, ctx, phase);
        return s;
      },

      onInput(s, ctx, playerId, { control, value, turn, at, shown }) {
        goneIn(s, ctx);
        if (turn !== s.turn || !phases[s.phase].controls?.includes(control) || !acting(s)?.includes(playerId)) return;
        s.heard[playerId] = Math.max(at, s.heard[playerId] ?? 0);
        if (controls[control]!.kind === 'pick') {
          if (!optionsOf(s, playerId)?.some((option) => option.id === value)) return;
          if (shown) return void ((s.shown ??= {})[playerId] = value as string);
        }
        if (controls[control]!.kind === 'write') {
          // Inputs can overtake each other: what was being typed says nothing once a later text is in.
          const { [playerId]: last = 0 } = s.wrote;
          if (!(value as Written).done && at < last) return;
          s.wrote[playerId] = Math.max(at, last);
        }
        handlers[control]!(s.table, playerId, value as never, tableCtx(s, ctx, at));
        finishIfDone(s, ctx);
      },

      onTimer(s, ctx, timer) {
        goneIn(s, ctx);
        const gone = awayPlayer(timer);
        if (gone !== undefined) {
          if (!s.players.includes(gone) || ctx.connected(gone)) return;
          s.gone = goneWith(goneIn(s, ctx), gone, s.players, ctx.connected);
          finishIfDone(s, ctx);
        } else if (timer === 'phase') finish(s, ctx);
        else cuesOf(s)[Number(timer.slice('cue '.length))]?.run(s.table);
      },

      onConnection(s, ctx, playerId, connected) {
        if (!s.players.includes(playerId)) return;
        const gone = goneIn(s, ctx);
        if (connected) {
          ctx.clearTimer(awayTimer(playerId));
          s.gone = gone.filter((p) => p !== playerId);
        } else if (!gone.includes(playerId)) ctx.setTimer(awayTimer(playerId), AWAY_MS);
        // Who the phase waits for can change either way: with one phone back, the others may be away again.
        finishIfDone(s, ctx);
      },

      onLeave(s, ctx, playerId) {
        if (!s.players.includes(playerId)) return;
        s.players = s.players.filter((p) => p !== playerId);
        ctx.clearTimer(awayTimer(playerId));
        s.gone = goneIn(s, ctx).filter((p) => p !== playerId);
        tableDef.leave?.(s.table, playerId, s.phase, tableCtx(s, ctx));
        if (s.players.length < (tableDef.fewest ?? Math.min(2, minPlayers))) ctx.end(scoresOf(s));
        else finishIfDone(s, ctx);
      },

      scores: scoresBy(tableDef.kept ?? tableDef.score),
      outlast: !!tableDef.kept,
      draws: tableDef.draws,
      tvView: (s) => views.tv(s.table, clockOf(s)),
      padView: (s, playerId) => {
        const phone = views.phone(s.table, playerId, clockOf(s));
        const acts = !!acting(s)?.includes(playerId);
        const { use, ...rest } = phone;
        const names = (phases[s.phase].controls ?? []).filter((name) => use?.includes(name) ?? true);
        return {
          // Always on: a phase says for itself whose controls work.
          startsAt: 0,
          finishAt: Number.MAX_SAFE_INTEGER,
          held: [],
          made: {},
          more: false,
          turn: s.turn,
          heard: s.heard[playerId],
          // A phone with nothing to do has only its note to show, besides what stays.
          use: acts || phone.chosen !== undefined ? names : names.filter((name) => STAYS.has(controls[name]!.kind) && (controls[name]!.kind !== 'pick' || !!phone.options?.length)),
          done: !acts,
          ...rest,
          scene: views.scene?.(s.table, playerId, clockOf(s)),
        };
      },
    });
    return { ...def, controls, ahead: views.ahead, scene: !!views.scene || Object.values(controls).some((control) => control.kind === 'pick' && control.pictures) };
  }
}
