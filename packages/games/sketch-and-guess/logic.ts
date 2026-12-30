import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { COLORS, MAX_BATCH, MAX_STROKES, POINTS, applyInk, type Stroke } from './ink';
import { WORDS } from './words';

/** The drawer picks one of three words; the first is taken for them if they do not. */
export const CHOOSE_MS = 12_000;
export const DRAW_MS = 70_000;
/** The word and the turn's points stay up this long. */
export const REVEAL_MS = 6_000;
export const CHOICES = 3;
/** Guesses kept on the TV. */
const FEED = 6;
const GUESS_MAX = 40;

/** Everyone draws this many times: about six to eight turns a game. */
export const lapsFor = (players: number): number => (players <= 2 ? 3 : players <= 4 ? 2 : 1);

/** A correct guess is worth 50, plus up to 50 for the time left: scored in seconds, so lag barely matters. */
export const guessPoints = (msLeft: number): number =>
  50 + Math.round(50 * Math.max(0, Math.min(1, msLeft / DRAW_MS)));

/** The drawer earns up to 100, by the share of guessers who got it. */
export const drawerPoints = (solved: number, guessers: number): number =>
  guessers ? Math.round((100 * solved) / guessers) : 0;

/** Letters only, so "Ice-Cream!" and "icecream" are the same guess. */
export const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** One letter added, dropped or swapped for another. */
export function isClose(guess: string, word: string): boolean {
  if (word.length < 4 || Math.abs(guess.length - word.length) > 1) return false;
  const [short, long] = guess.length <= word.length ? [guess, word] : [word, guess];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  const skip = short.length === long.length ? 1 : 0;
  return short.slice(i + skip) === long.slice(i + 1);
}

/** Letters revealed while drawing: none for short words, so there is always something to guess. */
export const hintsFor = (word: string): number => Math.min(2, Math.floor(normalize(word).length / 3) - 1);

interface FeedItem {
  n: number;
  by: string;
  /** What they typed; null when it was right or close, which would give the word away. */
  text: string | null;
  kind: 'wrong' | 'close' | 'solved';
}

interface State {
  /** Player ids still in the game. */
  order: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  /** Who draws after the current drawer. */
  queue: string[];
  /** Words not offered yet, shuffled. */
  deck: string[];
  turn: number;
  drawer: string;
  drawerName: string;
  phase: 'choose' | 'draw' | 'reveal';
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
  choices: string[];
  word: string | null;
  /** Positions in the word, in the order hints reveal them. */
  hintOrder: number[];
  hints: number;
  strokes: Stroke[];
  /** Points each player earned this turn. */
  gained: Record<string, number>;
  /** Each guesser's latest wrong guess. */
  last: Record<string, { text: string; close: boolean }>;
  feed: FeedItem[];
  feedSeq: number;
}

function shuffle<T>(items: T[], ctx: Ctx): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

const guessers = (s: State): string[] => s.order.filter((id) => id !== s.drawer);

function mask(s: State): string {
  if (s.word === null) return '';
  if (s.phase === 'reveal') return s.word;
  const shown = new Set(s.hintOrder.slice(0, s.hints));
  return [...s.word].map((ch, i) => (ch === ' ' || shown.has(i) ? ch : '_')).join('');
}

function nextTurn(s: State, ctx: Ctx): void {
  const drawer = s.queue.shift();
  if (drawer === undefined) {
    ctx.end(s.scores);
    return;
  }
  if (s.deck.length < CHOICES) s.deck = shuffle([...WORDS], ctx);
  s.turn++;
  s.drawer = drawer;
  s.drawerName = s.names[drawer]!;
  s.phase = 'choose';
  s.deadline = ctx.setTimer('turn', CHOOSE_MS);
  s.choices = s.deck.splice(0, CHOICES);
  s.word = null;
  s.hintOrder = [];
  s.hints = 0;
  s.strokes = [];
  s.gained = {};
  s.last = {};
  s.feed = [];
}

function startDrawing(s: State, ctx: Ctx, choice: number): void {
  const word = s.choices[choice]!;
  s.word = word;
  s.choices = [];
  s.hintOrder = shuffle(
    [...word].flatMap((ch, i) => (ch === ' ' ? [] : [i])),
    ctx,
  );
  s.phase = 'draw';
  s.deadline = ctx.setTimer('turn', DRAW_MS);
  if (hintsFor(word) > 0) ctx.setTimer('hint', DRAW_MS / 2);
}

function endTurn(s: State, ctx: Ctx): void {
  ctx.clearTimer('hint');
  if (s.order.includes(s.drawer)) {
    const all = guessers(s);
    const points = drawerPoints(all.filter((id) => id in s.gained).length, all.length);
    s.gained[s.drawer] = points;
    s.scores[s.drawer]! += points;
  }
  s.phase = 'reveal';
  s.deadline = ctx.setTimer('turn', REVEAL_MS);
}

function guess(s: State, ctx: Ctx, playerId: string, typed: string): void {
  const text = typed.trim().replace(/\s+/g, ' ');
  const letters = normalize(text);
  const answer = normalize(s.word!);
  if (!letters) return;

  if (letters !== answer) {
    const close = isClose(letters, answer);
    s.last[playerId] = { text, close };
    s.feed.push({ n: ++s.feedSeq, by: playerId, text: close ? null : text, kind: close ? 'close' : 'wrong' });
  } else {
    const points = guessPoints(s.deadline - ctx.now());
    s.gained[playerId] = points;
    s.scores[playerId]! += points;
    delete s.last[playerId];
    s.feed.push({ n: ++s.feedSeq, by: playerId, text: null, kind: 'solved' });
    ctx.fx('all', 'solved', { playerId });
  }
  s.feed.splice(0, s.feed.length - FEED);
  if (guessers(s).every((id) => id in s.gained)) endTurn(s, ctx);
}

const Input = z.union([
  z.object({ pick: z.number().int().min(0).max(CHOICES - 1) }),
  z.object({ guess: z.string().min(1).max(GUESS_MAX), turn: z.number().int() }),
  z.object({ trim: z.number().int().min(0).max(MAX_STROKES) }),
  z.object({
    ink: z.object({
      stroke: z.number().int().min(0).max(MAX_STROKES),
      at: z.number().int().min(0),
      color: z.number().int().min(0).max(COLORS.length - 1),
      p: z.string().regex(POINTS),
    }),
  }),
]);

export const sketchAndGuess = defineGame({
  id: 'sketch-and-guess',
  name: 'Sketch and Guess',
  blurb: 'One phone draws a secret word on the TV. Everyone else races to guess it.',
  minPlayers: 2,
  maxPlayers: 8,
  input: Input,

  init(ctx, players): State {
    const order = players.map((p) => p.id);
    const s: State = {
      order,
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      queue: Array.from({ length: lapsFor(players.length) }, () => order).flat(),
      deck: shuffle([...WORDS], ctx),
      turn: 0,
      drawer: '',
      drawerName: '',
      phase: 'choose',
      deadline: 0,
      choices: [],
      word: null,
      hintOrder: [],
      hints: 0,
      strokes: [],
      gained: {},
      last: {},
      feed: [],
      feedSeq: 0,
    };
    nextTurn(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if ('guess' in input) {
      // The turn number drops a guess that was still on its way when the turn changed.
      if (s.phase !== 'draw' || input.turn !== s.turn || playerId === s.drawer || playerId in s.gained) return;
      guess(s, ctx, playerId, input.guess);
    } else if (playerId !== s.drawer) {
      return;
    } else if ('pick' in input) {
      if (s.phase === 'choose') startDrawing(s, ctx, input.pick);
    } else if (s.phase === 'draw') {
      applyInk(s.strokes, input);
    }
  },

  onTimer(s, ctx, name) {
    if (name === 'hint') {
      if (++s.hints < hintsFor(s.word!)) ctx.setTimer('hint', DRAW_MS / 4);
    } else if (s.phase === 'choose') {
      startDrawing(s, ctx, 0);
    } else if (s.phase === 'draw') {
      endTurn(s, ctx);
    } else {
      nextTurn(s, ctx);
    }
  },

  scores: (s) => s.scores,

  onLeave(s, ctx, playerId) {
    if (!s.order.includes(playerId)) return;
    s.order = s.order.filter((id) => id !== playerId);
    s.queue = s.queue.filter((id) => id !== playerId);
    delete s.scores[playerId];
    delete s.names[playerId];
    delete s.gained[playerId];
    delete s.last[playerId];
    if (s.order.length < 2) {
      ctx.end(s.scores);
    } else if (playerId === s.drawer) {
      if (s.phase === 'choose') nextTurn(s, ctx);
      else if (s.phase === 'draw') endTurn(s, ctx);
    } else if (s.phase === 'draw' && guessers(s).every((id) => id in s.gained)) {
      endTurn(s, ctx);
    }
  },

  tvView: (s) => ({
    phase: s.phase,
    turn: s.turn,
    turnsLeft: s.queue.length,
    drawer: s.drawer,
    drawerName: s.drawerName,
    deadline: s.deadline,
    mask: mask(s),
    strokes: s.strokes,
    feed: s.feed,
    gained: s.gained,
    scores: s.scores,
  }),

  padView(s, playerId) {
    const drawing = playerId === s.drawer;
    const all = guessers(s);
    return {
      phase: s.phase,
      turn: s.turn,
      deadline: s.deadline,
      drawing,
      drawerName: s.drawerName,
      choices: drawing ? s.choices : [],
      /** The secret: only for the drawer, for a guesser who got it, and for everyone once the turn is over. */
      word: drawing || s.phase === 'reveal' || playerId in s.gained ? s.word : null,
      mask: mask(s),
      /** The drawer's phone redraws from this after a reload and resends whatever is missing from it. */
      strokes: drawing ? s.strokes : [],
      solved: all.filter((id) => id in s.gained).length,
      guessers: all.length,
      last: s.last[playerId] ?? null,
      gained: s.gained[playerId] ?? null,
      score: s.scores[playerId] ?? 0,
    };
  },
});
