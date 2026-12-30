import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { QUESTIONS, type Question } from './questions';

export const ROUNDS = 4;
/** Long enough to type a lie with one thumb; the round moves on early once everyone has sent one. */
export const WRITE_MS = 60_000;
export const VOTE_MS = 30_000;
/** The TV uncovers one answer per step, the truth last, then holds the round's points. */
export const REVEAL_STEP_MS = 2_500;
export const REVEAL_HOLD_MS = 6_000;
export const TRUTH_POINTS = 1000;
export const FOOL_POINTS = 500;
export const LIE_MAX = 40;
/** With fewer answers than this on the board, house lies fill it up. */
export const MIN_OPTIONS = 3;
const MAX_PLAYERS = 8;

type Phase = 'write' | 'vote' | 'reveal';

interface Option {
  text: string;
  /** Players who wrote it: several when they wrote the same lie, none for the truth and house lies. */
  authors: string[];
  truth: boolean;
}

interface State {
  questions: Question[];
  round: number;
  phase: Phase;
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
  /** When the current reveal began, in server epoch ms. */
  revealAt: number;
  order: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  lies: Record<string, string>;
  /** Players whose last attempt was the real answer. */
  tooTrue: Record<string, true>;
  options: Option[];
  votes: Record<string, number>;
  /** Points each player won in the round being revealed. */
  gains: Record<string, number>;
}

/** How an answer is shown: capitals hide who types neatly and who does not. */
export const clean = (text: string): string => tidy(text).toUpperCase();

/** One spelling per answer: composed accents, single spaces. Capitals can lengthen a text ("ß"), so length is checked on this. */
const tidy = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Two answers with the same key are the same answer: "a unicorn!" and "Unicorn". */
export function answerKey(text: string): string {
  const shown = clean(text);
  const bare = shown.replace(/^(AN?|THE) /, '').replace(/[^\p{L}\p{N}]/gu, '');
  return bare || shown;
}

function shuffle<T>(items: T[], ctx: Ctx): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function startWrite(s: State, ctx: Ctx): void {
  s.phase = 'write';
  s.lies = {};
  s.tooTrue = {};
  s.options = [];
  s.votes = {};
  s.gains = {};
  s.deadline = ctx.setTimer('write', WRITE_MS);
}

function startVote(s: State, ctx: Ctx): void {
  ctx.clearTimer('write');
  const question = s.questions[s.round]!;
  const byKey = new Map<string, Option>();
  for (const id of s.order) {
    const lie = s.lies[id];
    if (lie === undefined) continue;
    const same = byKey.get(answerKey(lie));
    if (same) same.authors.push(id);
    else byKey.set(answerKey(lie), { text: lie, authors: [id], truth: false });
  }
  byKey.set(answerKey(question.a), { text: clean(question.a), authors: [], truth: true });
  for (const fake of question.fakes) {
    if (byKey.size >= MIN_OPTIONS) break;
    if (!byKey.has(answerKey(fake))) byKey.set(answerKey(fake), { text: clean(fake), authors: [], truth: false });
  }
  s.options = shuffle([...byKey.values()], ctx);
  s.phase = 'vote';
  s.deadline = ctx.setTimer('vote', VOTE_MS);
}

function startReveal(s: State, ctx: Ctx): void {
  ctx.clearTimer('vote');
  s.gains = Object.fromEntries(s.order.map((id) => [id, 0]));
  for (const [voter, pick] of Object.entries(s.votes)) {
    const option = s.options[pick]!;
    if (option.truth) s.gains[voter]! += TRUTH_POINTS;
    else for (const author of option.authors) s.gains[author]! += FOOL_POINTS;
  }
  for (const id of s.order) s.scores[id]! += s.gains[id]!;
  s.phase = 'reveal';
  s.revealAt = ctx.now();
  s.deadline = ctx.setTimer('reveal', s.options.length * REVEAL_STEP_MS + REVEAL_HOLD_MS);
}

/** Moves on as soon as nobody is left to wait for. */
function advanceIfReady(s: State, ctx: Ctx): void {
  if (s.phase === 'write' && s.order.every((id) => id in s.lies)) startVote(s, ctx);
  else if (s.phase === 'vote' && s.order.every((id) => id in s.votes)) startReveal(s, ctx);
}

const waitingOn = (s: State): string[] =>
  s.phase === 'reveal' ? [] : s.order.filter((id) => !(id in (s.phase === 'write' ? s.lies : s.votes)));

function shared(s: State) {
  return {
    phase: s.phase,
    round: s.round + 1,
    rounds: s.questions.length,
    question: s.questions[s.round]!.q,
    deadline: s.deadline,
  };
}

export const bluffIt = defineGame({
  id: 'bluff-it',
  name: 'Bluff It',
  blurb: 'Invent a fake answer, then spot the real one. Score for the truth and for every player you fool.',
  minPlayers: 3,
  maxPlayers: MAX_PLAYERS,
  input: z.union([
    z.object({ lie: z.string().transform(tidy).pipe(z.string().min(1).max(LIE_MAX)).transform(clean) }),
    z.object({ vote: z.number().int().min(0).max(MAX_PLAYERS) }),
  ]),

  init(ctx, players): State {
    const s: State = {
      questions: shuffle([...QUESTIONS], ctx).slice(0, ROUNDS),
      round: 0,
      phase: 'write',
      deadline: 0,
      revealAt: 0,
      order: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      lies: {},
      tooTrue: {},
      options: [],
      votes: {},
      gains: {},
    };
    startWrite(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if ('lie' in input) {
      if (s.phase !== 'write' || playerId in s.lies) return;
      const { a, also = [] } = s.questions[s.round]!;
      if ([a, ...also].some((truth) => answerKey(truth) === answerKey(input.lie))) {
        s.tooTrue[playerId] = true;
        return;
      }
      delete s.tooTrue[playerId];
      s.lies[playerId] = input.lie;
    } else {
      if (s.phase !== 'vote' || playerId in s.votes) return;
      const option = s.options[input.vote];
      if (!option || option.authors.includes(playerId)) return;
      s.votes[playerId] = input.vote;
    }
    advanceIfReady(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'write') startVote(s, ctx);
    else if (name === 'vote') startReveal(s, ctx);
    else if (name === 'reveal') {
      if (s.round + 1 >= s.questions.length) ctx.end(s.scores);
      else {
        s.round++;
        startWrite(s, ctx);
      }
    }
  },

  scores: (s) => s.scores,

  onLeave(s, ctx, playerId) {
    const seat = s.order.indexOf(playerId);
    if (seat < 0) return;
    s.order.splice(seat, 1);
    for (const record of [s.names, s.scores, s.lies, s.tooTrue, s.votes, s.gains]) delete record[playerId];
    // Their lie stays on the board as a decoy that pays nobody.
    for (const option of s.options) option.authors = option.authors.filter((id) => id !== playerId);
    if (s.order.length < 2) ctx.end(s.scores);
    else advanceIfReady(s, ctx);
  },

  tvView(s) {
    const revealing = s.phase === 'reveal';
    return {
      ...shared(s),
      revealAt: s.revealAt,
      waitingOn: waitingOn(s),
      options: s.options.map((o, i) => ({
        text: o.text,
        // Who wrote what, who fell for it and which one is true stay secret until the reveal.
        truth: revealing && o.truth,
        authors: revealing ? o.authors : [],
        voters: revealing ? s.order.filter((id) => s.votes[id] === i) : [],
      })),
      scores: s.scores,
      gains: revealing ? s.gains : {},
    };
  },

  padView(s, playerId) {
    const pick = s.votes[playerId];
    const picked = pick === undefined ? undefined : s.options[pick];
    const mine = s.options.findIndex((o) => o.authors.includes(playerId));
    const name = (id: string) => s.names[id] ?? '?';
    return {
      ...shared(s),
      score: s.scores[playerId] ?? 0,
      waiting: waitingOn(s).length,
      lie: s.lies[playerId] ?? null,
      tooTrue: playerId in s.tooTrue,
      options: s.phase === 'write' ? [] : s.options.flatMap((o, i) => (i === mine ? [] : [{ id: i, text: o.text }])),
      vote: pick ?? null,
      result:
        s.phase !== 'reveal'
          ? null
          : {
              /** The phone keeps quiet until the TV has uncovered every answer. */
              showAt: s.revealAt + s.options.length * REVEAL_STEP_MS,
              truth: s.options.find((o) => o.truth)!.text,
              gained: s.gains[playerId] ?? 0,
              foundTruth: picked?.truth ?? false,
              /** Whose lie this player picked: names, empty for a house lie, null if they did not fall for one. */
              fellFor: picked && !picked.truth ? picked.authors.map(name) : null,
              fooled: mine < 0 ? [] : s.order.filter((id) => s.votes[id] === mine).map(name),
            },
    };
  },
});
