import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { EASY, HARD } from './prompts';

/** The first fuse. Each lap around the table burns `FUSE_STEP_MS` faster, down to `FUSE_MIN_MS`. */
export const FUSE_START_MS = 15_000;
export const FUSE_STEP_MS = 1_000;
export const FUSE_MIN_MS = 8_000;
/** A word that reaches the server this long after the fuse shown on the screens still counts: slow links do not explode. */
export const GRACE_MS = 1_500;
/** The explosion stays on the screens this long before the next turn. */
export const BOOM_MS = 2_500;
/** The winner stays on the TV this long before the results. */
export const DONE_MS = 3_500;
/** Laps played on easy letters before the harder ones join. */
export const EASY_LAPS = 2;
/** Added to the last player standing, on top of a point per word. */
export const WIN_BONUS = 3;
export const MIN_WORD = 3;
export const MAX_WORD = 30;

/** Fewer lives in a big room, so a game stays around five minutes. */
export const livesFor = (players: number): number => (players <= 4 ? 3 : 2);
export const fuseFor = (lap: number): number => Math.max(FUSE_MIN_MS, FUSE_START_MS - FUSE_STEP_MS * lap);

/** What a phone keyboard sends, reduced to the letters: "Trains " is "trains". */
export const clean = (text: string): string => text.toLowerCase().replace(/[^a-z]/g, '');

let dictionary: ReadonlySet<string> | null = null;
let loading: Promise<void> | undefined;
/**
 * Loads the dictionary. It is a dynamic import so that the 1.7 MB word list stays out of the bundle phones download
 * (the client imports every game's logic for the menu). The server starts loading it when the first game starts.
 */
export const loadWords = (): Promise<void> =>
  (loading ??= import('./words').then((m) => {
    dictionary = m.WORDS;
  }));

export type Reason = 'short' | 'missing' | 'unknown' | 'used';

interface State {
  /** Player ids in turn order, including players who are out. */
  order: string[];
  names: Record<string, string>;
  lives: Record<string, number>;
  /** Words landed, by player id. */
  words: Record<string, number>;
  maxLives: number;
  /** Index in `order` of the player holding the bomb. */
  turn: number;
  /** Counts turns, so a word sent for an earlier turn is never judged against a later one. */
  turnNo: number;
  lap: number;
  phase: 'turn' | 'boom' | 'done';
  prompt: string;
  fuseMs: number;
  /** When the fuse on the screens runs out (the server waits `GRACE_MS` longer), or when a later phase ends. */
  deadline: number;
  /** What the player holding the bomb has typed so far, for the TV. */
  typing: string;
  /** The last word turned down this turn; `n` counts them so the screens can react to a repeat. */
  reject: { word: string; reason: Reason; n: number } | null;
  /** The last word that landed. */
  last: { playerId: string; word: string } | null;
  /** Who the bomb last went off on. */
  boom: { playerId: string; out: boolean } | null;
  winner: string | null;
  used: Set<string>;
  asked: Set<string>;
}

const alive = (s: State): string[] => s.order.filter((id) => s.lives[id]! > 0);

function pickPrompt(s: State, ctx: Ctx): string {
  const pool = s.lap < EASY_LAPS ? EASY : [...EASY, ...HARD];
  const fresh = pool.filter((p) => !s.asked.has(p));
  const from = fresh.length > 0 ? fresh : pool;
  const prompt = from[Math.floor(ctx.rng() * from.length)]!;
  s.asked.add(prompt);
  return prompt;
}

/** Hands the bomb to the next player still in, after the seat at `s.turn`. */
function nextTurn(s: State, ctx: Ctx): void {
  let seat = s.turn;
  do seat = (seat + 1) % s.order.length;
  while (s.lives[s.order[seat]!]! <= 0);
  if (seat <= s.turn) s.lap++;
  s.turn = seat;
  s.turnNo++;
  s.phase = 'turn';
  s.prompt = pickPrompt(s, ctx);
  s.typing = '';
  s.reject = null;
  s.fuseMs = fuseFor(s.lap);
  s.deadline = ctx.setTimer('fuse', s.fuseMs + GRACE_MS) - GRACE_MS;
}

function finish(s: State, ctx: Ctx): void {
  ctx.clearTimer('fuse');
  ctx.clearTimer('next');
  const left = alive(s);
  s.winner = left.length === 1 ? left[0]! : null;
  s.phase = 'done';
  s.typing = '';
  s.reject = null;
  s.deadline = ctx.setTimer('end', DONE_MS);
}

function scores(s: State): Record<string, number> {
  return Object.fromEntries(s.order.map((id) => [id, s.words[id]! + (id === s.winner ? WIN_BONUS : 0)]));
}

function judge(s: State, word: string): Reason | null {
  if (word.length < MIN_WORD) return 'short';
  if (!word.includes(s.prompt)) return 'missing';
  if (!dictionary!.has(word)) return 'unknown';
  if (s.used.has(word)) return 'used';
  return null;
}

function publicView(s: State) {
  return {
    phase: s.phase,
    prompt: s.prompt,
    turn: s.phase === 'turn' ? s.order[s.turn]! : null,
    turnNo: s.turnNo,
    fuseMs: s.fuseMs,
    deadline: s.deadline,
    reject: s.reject,
    last: s.last,
    boom: s.phase === 'turn' ? null : s.boom,
    winner: s.winner,
    maxLives: s.maxLives,
  };
}

export const wordBomb = defineGame({
  id: 'word-bomb',
  name: 'Word Bomb',
  blurb: 'Type a word with the letters on the TV before the bomb goes off. Last one standing wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.union([
    z.object({ turn: z.number().int(), word: z.string().max(MAX_WORD * 2) }),
    z.object({ turn: z.number().int(), typing: z.string().max(MAX_WORD * 2) }),
  ]),

  init(ctx, players): State {
    void loadWords();
    const s: State = {
      order: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      lives: Object.fromEntries(players.map((p) => [p.id, livesFor(players.length)])),
      words: Object.fromEntries(players.map((p) => [p.id, 0])),
      maxLives: livesFor(players.length),
      turn: -1,
      turnNo: 0,
      lap: 0,
      phase: 'turn',
      prompt: '',
      fuseMs: 0,
      deadline: 0,
      typing: '',
      reject: null,
      last: null,
      boom: null,
      winner: null,
      used: new Set(),
      asked: new Set(),
    };
    nextTurn(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if (s.phase !== 'turn' || s.order[s.turn] !== playerId || input.turn !== s.turnNo) return;
    if ('typing' in input) {
      s.typing = clean(input.typing).slice(0, MAX_WORD);
      return;
    }
    // The phone sends its word again until the turn moves on, so nothing is lost while the dictionary loads.
    if (!dictionary) return;

    const word = clean(input.word).slice(0, MAX_WORD);
    const reason = judge(s, word);
    s.typing = '';
    if (reason) {
      s.reject = { word, reason, n: (s.reject?.n ?? 0) + 1 };
      ctx.fx('all', 'reject', { playerId, reason });
      return;
    }
    s.used.add(word);
    s.words[playerId]! += 1;
    s.last = { playerId, word };
    ctx.fx('all', 'word', { playerId });
    nextTurn(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'end') ctx.end(scores(s));
    else if (name === 'next') nextTurn(s, ctx);
    else if (name === 'fuse') {
      const playerId = s.order[s.turn]!;
      s.lives[playerId]! -= 1;
      s.boom = { playerId, out: s.lives[playerId] === 0 };
      s.typing = '';
      s.reject = null;
      ctx.fx('all', 'boom', { playerId });
      if (alive(s).length < 2) return finish(s, ctx);
      s.phase = 'boom';
      s.deadline = ctx.setTimer('next', BOOM_MS);
    }
  },

  onLeave(s, ctx, playerId) {
    const seat = s.order.indexOf(playerId);
    if (seat < 0) return;
    const hadBomb = s.phase === 'turn' && seat === s.turn;
    s.order.splice(seat, 1);
    delete s.names[playerId];
    delete s.lives[playerId];
    delete s.words[playerId];
    if (s.boom?.playerId === playerId) s.boom = null;
    if (s.last?.playerId === playerId) s.last = null;
    if (s.phase === 'done') return;
    // The seat before the one that left: the next turn then goes to whoever moved into it.
    if (seat <= s.turn) s.turn--;
    if (alive(s).length < 2) finish(s, ctx);
    else if (hadBomb) nextTurn(s, ctx);
  },

  tvView(s) {
    return {
      ...publicView(s),
      typing: s.typing,
      players: s.order.map((id) => ({ id, lives: s.lives[id]!, words: s.words[id]! })),
    };
  },

  padView(s, playerId) {
    const view = publicView(s);
    const holder = view.turn ?? view.boom?.playerId ?? null;
    return {
      ...view,
      myTurn: view.turn === playerId,
      // Only the player holding the bomb needs to know why a word was turned down.
      reject: view.turn === playerId ? view.reject : null,
      holderName: holder === null ? null : (s.names[holder] ?? null),
      lastName: view.last ? (s.names[view.last.playerId] ?? null) : null,
      winnerName: view.winner === null ? null : (s.names[view.winner] ?? null),
      won: view.winner === playerId,
      boomMine: view.boom?.playerId === playerId,
      lives: s.lives[playerId] ?? 0,
      words: s.words[playerId] ?? 0,
    };
  },
});
