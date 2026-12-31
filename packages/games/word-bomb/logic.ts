import { game, write } from '@tapup/engine';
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
 * (the client imports every game's logic for the menu). The server starts loading it when the first game starts, or
 * with the first word of a game it resumed.
 */
export const loadWords = (): Promise<void> =>
  (loading ??= import('./words').then((m) => {
    dictionary = m.WORDS;
  }));

export type Reason = 'short' | 'missing' | 'unknown' | 'used' | 'again';
export const WHY: Record<Reason, string> = {
  short: 'Too short',
  missing: 'The letters are missing',
  unknown: 'Not in the dictionary',
  used: 'Already played',
  again: 'Send it again',
};

interface Table {
  /** Player ids in turn order, including players who are out. */
  order: string[];
  names: Record<string, string>;
  lives: Record<string, number>;
  /** Words landed, by player id. */
  words: Record<string, number>;
  maxLives: number;
  /** Index in `order` of the player holding the bomb. */
  turn: number;
  /** The bomb goes on without going off: its holder landed a word or left, or nobody is left to pass it to. */
  passed: boolean;
  lap: number;
  prompt: string;
  /** What the player holding the bomb has typed so far, for the TV. */
  typing: string;
  /** The last word turned down this turn, and the `text` it was typed as; `n` counts them so the screens can react to a repeat. */
  reject: { word: string; text: string; reason: Reason; n: number } | null;
  /** The last word that landed. */
  last: { playerId: string; word: string } | null;
  /** Who the bomb last went off on. */
  boom: { playerId: string; out: boolean } | null;
  used: Set<string>;
  asked: Set<string>;
}

const alive = (t: Table): string[] => t.order.filter((id) => t.lives[id]! > 0);
const winnerOf = (t: Table): string | null => {
  const [first, ...others] = alive(t);
  return first !== undefined && !others.length ? first : null;
};

function pickPrompt(t: Table, rng: () => number): string {
  const pool = t.lap < EASY_LAPS ? EASY : [...EASY, ...HARD];
  const fresh = pool.filter((p) => !t.asked.has(p));
  const from = fresh.length > 0 ? fresh : pool;
  const prompt = from[Math.floor(rng() * from.length)]!;
  t.asked.add(prompt);
  return prompt;
}

/** Who the bomb skips: the players whose phone is `away`, unless nobody still in is here to take it. */
const skipped = (t: Table, away: string[]): string[] => (alive(t).some((id) => !away.includes(id)) ? away : []);

/** Hands the bomb to the next player still in that it does not skip, after the seat at `turn`. */
function pass(t: Table, rng: () => number, away: string[]): void {
  const skip = skipped(t, away);
  const takes = (id: string) => t.lives[id]! > 0 && !skip.includes(id);
  let seat = t.turn;
  do seat = (seat + 1) % t.order.length;
  while (!takes(t.order[seat]!));
  if (seat <= t.turn) t.lap++;
  Object.assign(t, { turn: seat, passed: false, prompt: pickPrompt(t, rng), typing: '', reject: null });
}

function judge(t: Table, word: string): Reason | null {
  if (!dictionary) {
    void loadWords();
    return 'again';
  }
  if (word.length < MIN_WORD) return 'short';
  if (!word.includes(t.prompt)) return 'missing';
  if (!dictionary.has(word)) return 'unknown';
  if (t.used.has(word)) return 'used';
  return null;
}

export const wordBomb = game({
  id: 'word-bomb',
  name: 'Word Bomb',
  blurb: 'Type a word with the letters on the TV before the bomb goes off. Last one standing wins.',
  players: [2, 8],
})
  .table<Table>({
    deal(players) {
      void loadWords();
      const each = <T>(value: (name: string) => T) => Object.fromEntries(players.map((p) => [p.id, value(p.name)]));
      const maxLives = livesFor(players.length);
      return {
        order: players.map((p) => p.id),
        names: each((name) => name),
        lives: each(() => maxLives),
        words: each(() => 0),
        maxLives,
        turn: -1,
        passed: false,
        lap: 0,
        prompt: '',
        typing: '',
        reject: null,
        last: null,
        boom: null,
        used: new Set(),
        asked: new Set(),
      };
    },
    score: (t, id) => t.words[id]! + (id === winnerOf(t) ? WIN_BONUS : 0),
    // The last player left still gets to see that they won.
    fewest: 1,
    leave(t, playerId) {
      const seat = t.order.indexOf(playerId);
      if (seat === t.turn) t.passed = true;
      t.order.splice(seat, 1);
      for (const record of [t.names, t.lives, t.words]) delete record[playerId];
      if (t.boom?.playerId === playerId) t.boom = null;
      if (t.last?.playerId === playerId) t.last = null;
      // The seat before the one that left: the next turn then goes to whoever moved into it.
      if (seat <= t.turn) t.turn--;
      if (alive(t).length < 2) t.passed = true;
    },
  })
  .phases({
    turn: {
      ms: (t) => fuseFor(t.lap) + GRACE_MS,
      controls: ['word'],
      start: (t, { rng, away }) => pass(t, rng, away),
      // A holder whose phone is gone is not waited for.
      acts: (t, _, away) => (t.passed || skipped(t, away).includes(t.order[t.turn]!) ? [] : [t.order[t.turn]!]),
      end(t, { away }) {
        t.typing = '';
        t.reject = null;
        const playerId = t.order[t.turn]!;
        // The bomb moves on from a phone that is gone without going off: its player keeps their lives for when they are back.
        if (skipped(t, away).includes(playerId)) t.passed = true;
        if (t.passed) return;
        t.lives[playerId]! -= 1;
        t.boom = { playerId, out: t.lives[playerId] === 0 };
      },
      next: (t) => (alive(t).length < 2 ? 'done' : t.passed ? 'turn' : 'boom'),
    },
    boom: { ms: BOOM_MS, controls: ['word'], next: (t) => (alive(t).length < 2 ? 'done' : 'turn') },
    done: { ms: DONE_MS, next: () => 'results' },
  })
  .control('word', write('Type a word', { max: MAX_WORD, share: true }), (t, playerId, { text, done }) => {
    const word = clean(text).slice(0, MAX_WORD);
    if (!done) {
      t.typing = word;
      return;
    }
    t.typing = '';
    const reason = judge(t, word);
    if (reason) {
      t.reject = { word, text, reason, n: (t.reject?.n ?? 0) + 1 };
      return;
    }
    t.used.add(word);
    t.words[playerId]! += 1;
    t.last = { playerId, word };
    t.passed = true;
  })
  .build({
    tv: (t, { phase, since, deadline }) => ({
      phase,
      prompt: t.prompt,
      turn: phase === 'turn' ? t.order[t.turn]! : null,
      fuseMs: fuseFor(t.lap),
      /** When the fuse on the screens runs out (the server waits `GRACE_MS` longer), or when a later phase ends. */
      deadline: phase === 'turn' ? since + fuseFor(t.lap) : deadline,
      reject: t.reject && { word: t.reject.word, reason: t.reject.reason, n: t.reject.n },
      last: t.last,
      boom: phase === 'turn' ? null : t.boom,
      winner: phase === 'done' ? winnerOf(t) : null,
      maxLives: t.maxLives,
      typing: t.typing,
      players: t.order.map((id) => ({ id, lives: t.lives[id]!, words: t.words[id]! })),
    }),
    phone(t, playerId, { phase }) {
      if (phase === 'done') return { note: 'Watch the TV' };
      const use = t.lives[playerId] === 0 ? [] : undefined;
      if (phase === 'boom') return { use, note: 'Watch the TV' };
      if (t.order[t.turn] !== playerId) return { use, note: `${t.names[t.order[t.turn]!]} has the bomb` };
      return {
        big: t.prompt.toUpperCase(),
        note: t.reject ? `${WHY[t.reject.reason]}${t.reject.word && `: ${t.reject.word}`}` : 'Your turn! Type a word with these letters',
        buzz: true,
        back: t.reject ? { n: t.reject.n, text: t.reject.text } : undefined,
      };
    },
  });
