import { game, tap } from '@tapup/engine';

/** Rounds in a match; the team that takes more of them wins. */
export const ROUNDS = 3;
/** The beat of each round by the lagoon: it quickens as the match goes on. */
export const BEAT_MS = [720, 620, 540] as const;
/** Beats rung before the pulling starts, so everyone hears the tempo. */
export const COUNT_IN = 4;
/** A round nobody has won by now goes to whoever holds more rope. */
export const ROUND_MS = 30_000;
/** How long after time is up the round waits for taps still on their way from the phones. */
export const SETTLE_MS = 400;
/** How long the TV shows who took the round. */
const SHOW_MS = 3_500;
/** A tap this close to a beat is a perfect pull, this close a good one; anything else slips. */
export const PERFECT_MS = 70;
export const GOOD_MS = 150;
/** On the harder levels a tap has to be closer, or on a quick beat hardly any would slip. */
const CLOSE = { perfect: 55, good: 110 };

/** How long the volcano keeps a beat before it changes. */
export const SPELL_MS = 4_320;
/** The volcano's beats. Each fits a spell a whole number of times, so every change comes on a beat, of both the old tempo and the new. */
export const SPELL_BEATS = [720, 540, 432] as const;
/** How often the screens are told of the beat while it can change: a spell is a whole number of these, so they hear at once. */
const TOLD_MS = 90;
/** The phones hear no beat for this long before it changes: told of a new one in mid beat, they would ring that beat twice. */
export const HUSH_MS = 3 * TOLD_MS;
/** The first beat after the round starts, the same every time: the one the count-in rings. */
const FIRST_SPELL = 720;

/** What a level sets: how the beat goes, and how close to it a tap has to be. */
export interface Drum {
  /** The scenery on the TV. */
  look: 'lagoon' | 'frost' | 'volcano';
  /** The beat of each round, or one that changes every spell. */
  beats: readonly number[] | 'spells';
  /** How far from the beat a perfect and a good pull may be. */
  close: { perfect: number; good: number };
}

const LAGOON: Drum = { look: 'lagoon', beats: BEAT_MS, close: { perfect: PERFECT_MS, good: GOOD_MS } };

export const LEVELS: Array<{ id: string; name: string; is: Drum }> = [
  { id: 'lagoon', name: 'Lagoon', is: LAGOON },
  { id: 'frost', name: 'Winter Lake', is: { look: 'frost', beats: [560, 480, 420], close: CLOSE } },
  { id: 'volcano', name: 'Volcano', is: { look: 'volcano', beats: 'spells', close: CLOSE } },
];

/** A stretch of a round with one beat: when it starts, in ms since the round did, and how many beats came before it. */
export interface Spell {
  at: number;
  beat: number;
  beatMs: number;
}
/** Rope a whole team in step gains with one good pull; the rope runs from -1 (left wins) to 1 (right wins). */
const STEP = 0.06;
const PULL = { perfect: 2, good: 1, slip: -1 } as const;
/** A tap may be this old when it arrives and still count: phones judge their own timing, so lag costs nothing. */
const LAG_MS = 3_000;

export type Pull = keyof typeof PULL;
export type Team = 0 | 1;
export const TEAM = ['Sun', 'Moon'] as const;
export const WORD: Record<Pull, string> = { perfect: 'Perfect!', good: 'Good!', slip: 'Slip!' };

/** How a tap `off` ms away from its beat pulls. */
export const judge = (off: number, { perfect, good } = LAGOON.close): Pull =>
  Math.abs(off) <= perfect ? 'perfect' : Math.abs(off) <= good ? 'good' : 'slip';

/** The beat nearest to server time `t`, and how far from it `t` is. */
export function beatAt(t: number, startsAt: number, beatMs: number): { beat: number; off: number } {
  const beat = Math.round((t - startsAt) / beatMs);
  return { beat, off: Math.round(t - startsAt - beat * beatMs) };
}

/** The spell a round is in at `t`; one that keeps its beat is a single spell. */
export const spellAt = ({ beatMs, spells = [] }: { beatMs: number; spells?: Spell[] }, t: number): Spell =>
  [...spells].reverse().find(({ at }) => at <= t) ?? { at: 0, beat: 0, beatMs };

interface Rope {
  /** The level's scenery and how close a tap has to be; the lagoon's without them. */
  look?: Drum['look'];
  close?: Drum['close'];
  /** The beat the round starts on. */
  beatMs: number;
  /** For a round whose beat changes: every spell of it, the first one too. */
  spells?: Spell[];
  /** Where the knot is, from -1 to 1. A round is over once it gets to either end. */
  at: number;
  /** Rounds each team took before this one. */
  wins: number[];
  /** A team with nobody left on the rope let go of it. */
  forfeit?: true;
}

interface Puller {
  /** 0 pulls left, 1 pulls right. */
  team: Team;
  /** Their latest pull, for the screens to react to. */
  last: { beat: number; pull: Pull } | null;
}

const beatOf = ({ beats }: Drum, round: number) => (beats === 'spells' ? FIRST_SPELL : beats[Math.min(round, beats.length) - 1]!);

/** A round of spells, none with the beat of the one before it. */
function drawSpells(rng: () => number): Spell[] {
  const spells: Spell[] = [{ at: 0, beat: 0, beatMs: FIRST_SPELL }];
  for (let at = SPELL_MS; at < ROUND_MS; at += SPELL_MS) {
    const last = spells.at(-1)!;
    const others = SPELL_BEATS.filter((beatMs) => beatMs !== last.beatMs);
    spells.push({ at, beat: last.beat + SPELL_MS / last.beatMs, beatMs: others[Math.floor(rng() * others.length)]! });
  }
  return spells;
}

const sizeOf = (pullers: Record<string, Puller>, team: Team) => Object.values(pullers).filter((p) => p.team === team).length;
/** The team holding more rope; null when it is level. */
export const ahead = (rope: number): Team | null => (rope === 0 ? null : rope < 0 ? 0 : 1);
/** What the round is worth to a team: 1 for taking it, and the rest of the match when the other team let go, so no one who left ranks above those who stayed. */
const worth = ({ at, wins, forfeit }: Rope, team: Team) => (ahead(at) !== team ? 0 : forfeit ? ROUNDS - wins[team]! : 1);

/** The round is won: the knot is over a line, or time ran out and the rope has come to rest. */
const settled = ({ at }: Rope, t: number) => Math.abs(at) === 1 || t >= ROUND_MS + SETTLE_MS;

export const tugOfWar = game({
  id: 'tug-of-war',
  name: 'Tug of War',
  blurb: 'Two teams, one rope. Tap on the beat to pull; off the beat you slip.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world<Rope, Puller>((drum) => ({
    map: (rng, _players, round, before) => ({
      ...(drum === LAGOON ? {} : { look: drum.look, close: drum.close }),
      ...(drum.beats === 'spells' ? { spells: drawSpells(rng) } : {}),
      beatMs: beatOf(drum, round),
      at: 0,
      wins: [0, 1].map((team) => (before ? before.map.wins[team]! + (ahead(before.map.at) === team ? 1 : 0) : 0)),
    }),
    spawn: (index, _count, _rope, before) => ({ team: before?.team ?? ((index % 2) as Team), last: null }),
    leave({ map, bodies }, playerId, { t, finishIn }) {
      delete bodies[playerId];
      const gone = ([0, 1] as const).find((team) => !sizeOf(bodies, team));
      if (gone === undefined) return;
      const over = settled(map, t);
      // A team with nobody left on the rope has let go, even of a round it had just won: the match ends here.
      map.at = gone === 0 ? 1 : -1;
      map.forfeit = true;
      if (!over) finishIn(0);
    },
    // Nothing moves by itself; this only tells the phones of a new beat the moment it comes.
    physics: drum.beats === 'spells' ? { stepMs: TOLD_MS, viewMs: TOLD_MS, step: () => {} } : undefined,
  }))
  .round((drum) => ({
    count: ROUNDS,
    readyMs: (round) => COUNT_IN * beatOf(drum, round),
    playMs: ROUND_MS,
    outroMs: SETTLE_MS + SHOW_MS,
    lateMs: LAG_MS,
    // Teammates win or lose together: everyone scores the rounds their team took.
    score: ({ team }, { map }) => worth(map, team),
    // Whoever leaves keeps the rounds their team took, but not one still being pulled, however far ahead they were.
    kept: ({ team }, { map }, t) => (settled(map, t) ? worth(map, team) : 0),
    // The results place Team Sun and Team Moon, not their players, and a match nobody took more of is a draw.
    team: ({ team }) => team,
    draws: true,
    decided: ({ bodies }, scores) => Math.max(...Object.values(scores)) > ROUNDS / 2 || !sizeOf(bodies, 0) || !sizeOf(bodies, 1),
  }))
  .control('pull', tap('Tap on the beat'), (p, _, { map, bodies }, { t, madeAt, finishIn }) => {
    if (Math.abs(map.at) === 1 || madeAt >= ROUND_MS || t >= ROUND_MS + SETTLE_MS) return;
    // Too old to tell which beat it was for.
    if (madeAt <= t - LAG_MS) return;
    const spell = spellAt(map, madeAt);
    const { beat: into, off } = beatAt(madeAt, spell.at, spell.beatMs);
    const beat = spell.beat + into;
    // The count-in takes only a clean pull on the opening beat, tapped a touch early.
    if (madeAt < 0 && (beat !== 0 || judge(off, map.close) === 'slip')) return;
    const before = p.last?.beat ?? -1;
    if (beat < before) return;
    // One pull a beat: a second tap on the same beat is mashing, and slips.
    const pull = beat === before ? 'slip' : judge(off, map.close);
    p.last = { beat, pull };
    // A team's pull is shared out over its members, so two against one is a fair fight.
    const gain = (PULL[pull] * STEP) / sizeOf(bodies, p.team);
    // Kept to whole millionths, so equal pulls from teams of different sizes cancel exactly.
    map.at = Math.round(Math.max(-1, Math.min(1, map.at + (p.team === 0 ? -gain : gain))) * 1e6) / 1e6;
    if (Math.abs(map.at) === 1) finishIn(0);
  })
  .build({
    tv: ({ map, bodies }, { round, startsAt, finishAt }) => {
      const pullers = Object.entries(bodies);
      return {
        round,
        startsAt,
        look: map.look ?? 'lagoon',
        beatMs: map.beatMs,
        spells: map.spells,
        endsAt: finishAt,
        rope: map.at,
        wins: map.wins,
        teams: Object.fromEntries(pullers.map(([id, p]) => [id, p.team])),
        last: Object.fromEntries(pullers.map(([id, p]) => [id, p.last])),
      };
    },
    phone: ({ team, last }, { map }, { t }) => ({
      big: last ? WORD[last.pull] : undefined,
      note: `Team ${TEAM[team]}`,
      // How much of the rope their team holds.
      fill: ((team === 0 ? -map.at : map.at) + 1) / 2,
      beatMs: map.spells?.some(({ at }) => t < at && t >= at - HUSH_MS) ? undefined : spellAt(map, t).beatMs,
    }),
  });
