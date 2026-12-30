import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { QUESTIONS } from './questions';

export const ROUNDS = 12;
const READY_MS = 4_000;
/** The question is on the TV alone for this long, so everyone reads it before the first choice is shouted. */
export const READ_MS = 2_800;
/** A choice stays up at least this long before the next one, or the throw: time to shout it. */
export const SHOUT_MS = 800;
/** How far in the past a phone may say it acted, and how long the game waits for what is still on its way. */
export const LAG_MS = 450;
export const REVEAL_MS = 5_000;
const DONE_MS = 3_500;
/** A potato burns this long in all, only while somebody is shouting. */
const FUSE_MIN_MS = 16_000;
const FUSE_MAX_MS = 34_000;
/** Whoever catches a nearly spent potato still has this long, enough for a quick shouter to get rid of it. */
export const FUSE_LEFT_MIN_MS = 8_000;
export const BOOM_POINTS = 2;

/** The three choices sit on three swipes. This is also the order they are shouted in. */
export const DIRS = ['left', 'up', 'right'] as const;
export type Dir = (typeof DIRS)[number];
/** How hot the potato looks: 0 warm, 1 steaming, 2 about to blow. */
export type Heat = 0 | 1 | 2;
type Phase = 'ready' | 'read' | 'shout' | 'toss' | 'swell' | 'reveal' | 'done';

interface Answer {
  dir: Dir;
  at: number;
  /** The answer this one changed, which counts again if the change turns out to be too late. */
  was?: Answer;
}

interface Result {
  /** How the question ended: the holder threw it, it blew up, or the holder left or lost their connection. */
  how: 'thrown' | 'boom' | 'lost';
  holder: string;
  /** Points won or lost on this question. */
  gains: Record<string, number>;
}

interface State {
  phase: Phase;
  /** When the current phase ends, for the phases that end by themselves. */
  until: number;
  round: number;
  seats: string[];
  /** Seated, but their phone is away: they are not waited for, and get the potato only if nobody else can. */
  away: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  /** How often each player has held the potato, so it goes around. */
  holds: Record<string, number>;
  /** Questions still to ask, as indexes into `QUESTIONS`; the next one is last. */
  deck: number[];
  question: string;
  /** Secret: on the holder's phone while they shout, on the TV once it is over. */
  choices: string[];
  /** Secret until the reveal. */
  answer: Dir;
  holder: string;
  /** How many choices the holder has been shown. A choice can be answered from then on. */
  shown: number;
  shownAt: number;
  /** The holder acted before `SHOUT_MS` was over; done as soon as it is. */
  queued: 'next' | 'throw' | null;
  answers: Record<string, Answer>;
  /** When the holder let go or the fuse ran out: answers made later do not count. */
  closedAt: number;
  /** Secret: what is left to burn when the current question's shouting starts, and out of how much. */
  fuseLeft: number;
  fuseTotal: number;
  /** When the fuse runs out, while it burns. */
  blowAt: number;
  heat: Heat;
  result: Result | null;
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function newFuse(s: State, ctx: Ctx): void {
  s.fuseTotal = Math.round(FUSE_MIN_MS + ctx.rng() * (FUSE_MAX_MS - FUSE_MIN_MS));
  s.fuseLeft = s.fuseTotal;
}

const HEAT_AT = [0.55, 0.25];
/** How hot a potato looks with this much of its fuse left. */
const heatOf = (left: number, total: number): Heat => (left <= total * HEAT_AT[1]! ? 2 : left <= total * HEAT_AT[0]! ? 1 : 0);

function askNext(s: State, ctx: Ctx): void {
  const [question, right, ...wrong] = QUESTIONS[s.deck.pop()!]!;
  s.round++;
  s.phase = 'read';
  s.question = question;
  s.choices = shuffled([right, ...wrong], ctx.rng);
  s.answer = DIRS[s.choices.indexOf(right)]!;
  s.shown = 0;
  s.queued = null;
  s.answers = {};
  s.result = null;
  s.holds[s.holder] = (s.holds[s.holder] ?? 0) + 1;
  s.fuseLeft = Math.max(s.fuseLeft, FUSE_LEFT_MIN_MS);
  s.heat = heatOf(s.fuseLeft, s.fuseTotal);
  s.until = ctx.setTimer('shout', READ_MS);
}

function show(s: State, ctx: Ctx): void {
  s.shown++;
  s.shownAt = ctx.now();
  s.queued = null;
  ctx.setTimer('shouted', SHOUT_MS);
}

function light(s: State, ctx: Ctx): void {
  s.blowAt = ctx.setTimer('fuse', s.fuseLeft);
  HEAT_AT.forEach((share, i) => {
    const wait = s.fuseLeft - s.fuseTotal * share;
    if (wait > 0) ctx.setTimer(`heat${i + 1}`, wait);
  });
}

function putOut(ctx: Ctx): void {
  for (const timer of ['fuse', 'heat1', 'heat2', 'shouted']) ctx.clearTimer(timer);
}

function toss(s: State, ctx: Ctx, at: number): void {
  putOut(ctx);
  ctx.clearTimer('blow');
  s.phase = 'toss';
  s.queued = null;
  s.closedAt = at;
  // The throw may have been on its way while later answers came in.
  for (const id of Object.keys(s.answers)) {
    let answer = s.answers[id];
    while (answer && answer.at > at) answer = answer.was;
    if (answer) s.answers[id] = answer;
    else delete s.answers[id];
  }
  s.fuseLeft = Math.max(0, s.blowAt - at);
  // The potato hangs in the air while answers made before the throw are still on their way.
  s.until = ctx.setTimer('judge', LAG_MS);
}

/**
 * Who the potato lands on: somebody who got it wrong, else somebody who did not answer, else (all right) anyone.
 * Among those, whoever has held it least, then whoever answered last.
 */
export function catcher(s: Pick<State, 'seats' | 'away' | 'holder' | 'answers' | 'answer' | 'holds'>): string {
  const seated = s.seats.filter((id) => id !== s.holder);
  const here = seated.filter((id) => !s.away.includes(id));
  const others = here.length ? here : seated;
  const wrong = others.filter((id) => s.answers[id] && s.answers[id].dir !== s.answer);
  const silent = others.filter((id) => !s.answers[id]);
  const pool = wrong.length ? wrong : silent.length ? silent : others;
  return [...pool].sort((a, b) => (s.holds[a] ?? 0) - (s.holds[b] ?? 0) || (s.answers[b]?.at ?? 0) - (s.answers[a]?.at ?? 0))[0]!;
}

function judge(s: State, ctx: Ctx, how: Result['how']): void {
  putOut(ctx);
  const holder = s.holder;
  const others = s.seats.filter((id) => id !== holder);
  const right = others.filter((id) => s.answers[id]?.dir === s.answer);
  const gains: Record<string, number> = Object.fromEntries(right.map((id) => [id, 1]));
  const heard = others.filter((id) => s.answers[id] || !s.away.includes(id));
  // The holder is paid for being understood: that is why they shout clearly, and do not lie.
  if (how === 'thrown' && right.length > 0 && right.length * 2 >= heard.length) gains[holder] = 1;
  if (how === 'boom') gains[holder] = -Math.min(BOOM_POINTS, s.scores[holder] ?? 0);
  for (const [id, gain] of Object.entries(gains)) if (id in s.scores) s.scores[id]! += gain;

  const next = catcher(s);
  s.result = { how, holder, gains };
  s.phase = 'reveal';
  s.holder = next;
  if (how === 'boom') {
    newFuse(s, ctx);
    s.heat = 0;
  }
  s.until = ctx.setTimer('next', REVEAL_MS);
}

function finish(s: State, ctx: Ctx): void {
  putOut(ctx);
  for (const timer of ['shout', 'blow', 'judge', 'next']) ctx.clearTimer(timer);
  s.phase = 'done';
  s.until = ctx.setTimer('end', DONE_MS);
}

function act(s: State, ctx: Ctx, what: 'next' | 'throw', at: number): void {
  if (s.shown < DIRS.length) show(s, ctx);
  else if (what === 'throw') toss(s, ctx, at);
}

/** The holder is gone, for good or for now: somebody else takes the potato. */
function replaceHolder(s: State, ctx: Ctx): void {
  if (s.phase === 'ready' || s.phase === 'read' || s.phase === 'reveal') {
    s.holder = catcher({ ...s, answers: {} });
    // `askNext` counts the hold of whoever has it by then; the question on the TV has been counted already.
    if (s.phase === 'read') s.holds[s.holder] = (s.holds[s.holder] ?? 0) + 1;
    return;
  }
  // They had begun to shout: the question is over, and what was answered counts.
  for (const timer of ['blow', 'judge']) ctx.clearTimer(timer);
  if (s.phase === 'shout') s.fuseLeft = Math.max(0, s.blowAt - ctx.now());
  judge(s, ctx, 'lost');
}

export const hotPotatoQuiz = defineGame({
  id: 'hot-potato-quiz',
  name: 'Hot Potato Quiz',
  blurb: 'One phone has the answers. Shout them out, then throw the potato before it blows.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.discriminatedUnion('act', [
    /** The holder: on to the next choice. `shown` is the count they acted on, so a repeat does not skip one. */
    z.object({ act: z.literal('next'), round: z.number().int(), shown: z.number().int(), at: z.number() }),
    z.object({ act: z.literal('throw'), round: z.number().int(), shown: z.number().int(), at: z.number() }),
    /** Everyone else. The last swipe counts. */
    z.object({ act: z.literal('answer'), round: z.number().int(), dir: z.enum(DIRS), at: z.number() }),
  ]),

  init(ctx, players): State {
    const seats = players.map((p) => p.id);
    const s: State = {
      phase: 'ready',
      until: ctx.setTimer('next', READY_MS),
      round: 0,
      seats,
      away: seats.filter((id) => !ctx.connected(id)),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      scores: Object.fromEntries(seats.map((id) => [id, 0])),
      holds: {},
      deck: shuffled([...QUESTIONS.keys()], ctx.rng).slice(0, ROUNDS),
      question: '',
      choices: [],
      answer: 'left',
      holder: seats[Math.floor(ctx.rng() * seats.length)]!,
      shown: 0,
      shownAt: 0,
      queued: null,
      answers: {},
      closedAt: 0,
      fuseLeft: 0,
      fuseTotal: 0,
      blowAt: 0,
      heat: 0,
      result: null,
    };
    newFuse(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if (input.round !== s.round || !s.seats.includes(playerId)) return;
    const now = ctx.now();
    // Never later than now, and never further back than a slow link explains.
    const at = Math.min(now, Math.max(input.at, now - LAG_MS));

    if (input.act === 'answer') {
      if (playerId === s.holder) return;
      const open = s.phase === 'shout' || ((s.phase === 'toss' || s.phase === 'swell') && at <= s.closedAt);
      // Nobody can pick a choice that has not been shouted yet.
      if (!open || DIRS.indexOf(input.dir) >= s.shown) return;
      if (s.answers[playerId]?.dir !== input.dir) s.answers[playerId] = { dir: input.dir, at, was: s.answers[playerId] };
      return;
    }

    if (playerId !== s.holder || input.shown !== s.shown) return;
    if (s.phase === 'swell') {
      // The fuse is out. Only a throw made before that, by a holder who was free to throw, still goes.
      if (input.act === 'throw' && s.shown === DIRS.length && at <= s.blowAt && s.shownAt + SHOUT_MS <= at) toss(s, ctx, at);
    } else if (s.phase === 'shout') {
      const free = s.shownAt + SHOUT_MS;
      if (now < free) {
        if (s.shown < DIRS.length || input.act === 'throw') s.queued = input.act;
      } else act(s, ctx, input.act, Math.max(at, free)); // An early swipe goes when it would have gone from the queue.
    }
  },

  onTimer(s, ctx, name) {
    switch (name) {
      case 'next':
        if (s.deck.length === 0) finish(s, ctx);
        else askNext(s, ctx);
        return;
      case 'shout':
        s.phase = 'shout';
        show(s, ctx);
        light(s, ctx);
        return;
      case 'shouted':
        if (s.queued) act(s, ctx, s.queued, ctx.now());
        return;
      case 'heat1':
        s.heat = 1;
        return;
      case 'heat2':
        s.heat = 2;
        return;
      case 'fuse':
        // A throw still queued came too late: the last choice was not out long enough when the fuse ended.
        putOut(ctx);
        s.queued = null;
        s.phase = 'swell';
        s.closedAt = s.blowAt;
        s.until = ctx.setTimer('blow', LAG_MS);
        return;
      case 'blow':
        judge(s, ctx, 'boom');
        return;
      case 'judge':
        judge(s, ctx, 'thrown');
        return;
      case 'end':
        ctx.end(s.scores);
        return;
    }
  },

  onLeave(s, ctx, playerId) {
    const wasHolder = s.holder === playerId;
    if (s.seats.length <= 1 || !s.seats.includes(playerId)) return;
    s.seats = s.seats.filter((id) => id !== playerId);
    s.away = s.away.filter((id) => id !== playerId);
    delete s.scores[playerId];
    delete s.holds[playerId];
    delete s.answers[playerId];
    if (s.phase === 'done') return;
    if (s.seats.length < 2) return finish(s, ctx);
    if (wasHolder) replaceHolder(s, ctx);
  },

  onConnection(s, ctx, playerId, connected) {
    s.away = s.away.filter((id) => id !== playerId);
    if (connected) return;
    s.away.push(playerId);
    const othersHere = s.seats.some((id) => id !== playerId && !s.away.includes(id));
    // A potato already thrown lands as it would have.
    if (s.holder === playerId && othersHere && s.phase !== 'toss' && s.phase !== 'done') replaceHolder(s, ctx);
  },

  tvView: (s) => {
    const over = s.phase === 'reveal';
    return {
      phase: s.phase,
      until: s.until,
      round: s.round,
      rounds: ROUNDS,
      seats: s.seats,
      scores: s.scores,
      question: s.question,
      holder: s.phase === 'done' ? null : s.holder,
      shown: s.shown,
      /** Who has answered; what they answered stays secret until the reveal. */
      answered: s.seats.filter((id) => s.answers[id]),
      heat: s.heat,
      reveal:
        over && s.result
          ? { ...s.result, holderName: s.names[s.result.holder] ?? '', choices: s.choices, answer: s.answer, picks: Object.fromEntries(Object.entries(s.answers).map(([id, a]) => [id, a.dir])) }
          : null,
    };
  },

  padView: (s, playerId) => {
    const holding = s.phase !== 'done' && s.holder === playerId;
    const others = s.seats.filter((id) => id !== s.holder);
    return {
      phase: s.phase,
      round: s.round,
      holding,
      /** The choices this player has to shout, as far as they have come; empty on every other phone. */
      choices: holding && s.phase !== 'reveal' ? s.choices.slice(0, s.shown) : [],
      shown: s.shown,
      queued: holding ? s.queued : null,
      /** Everyone has answered, so there is nothing left to wait for. */
      allIn: holding && others.every((id) => s.answers[id] || s.away.includes(id)),
      pick: s.answers[playerId]?.dir ?? null,
      heat: s.heat,
      holderName: s.names[s.holder] ?? null,
      result:
        s.phase === 'reveal' && s.result
          ? {
              answer: s.answer,
              gain: s.result.gains[playerId] ?? 0,
              /** This player held the potato on this question, and this is how that ended. */
              held: s.result.holder === playerId ? s.result.how : null,
            }
          : null,
      score: s.scores[playerId] ?? 0,
    };
  },
});
