import { game, pick, write } from '@tapup/engine';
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

interface Option {
  text: string;
  /** Players who wrote it: several when they wrote the same lie, none for the truth and house lies. */
  authors: string[];
  /** The names of those who wrote it and have left since: it stays theirs on the TV, and pays nobody. */
  gone?: string[];
  truth: boolean;
}

interface Table {
  questions: Question[];
  /** The question being played; -1 before the first. */
  round: number;
  order: string[];
  scores: Record<string, number>;
  lies: Record<string, string>;
  /**
   * What each player has typed and not sent: it becomes their lie if the writing time runs out on it.
   * `drafts`, `names` and an option's `gone` are missing from a game saved before they existed and resumed since.
   */
  drafts?: Record<string, string>;
  /** Every player's name as the game began, to credit a lie whose author has left. */
  names?: Record<string, string>;
  /** Players whose last attempt was the real answer: what they wrote, and how often that happened this round. */
  tooTrue: Record<string, { n: number; text: string }>;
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

/** A lie needs something to read in it: a letter, a digit or a sign. */
const READABLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
/** Letters and signs that draw nothing: the Braille blank and the Hangul fillers. */
const BLANKS = /[\u2800\u115F\u1160\u3164\uFFA0]/g;
/** What an answer comes down to when it is compared with the truth: "emu" and "emus" are one answer. */
const gist = (text: string): string => answerKey(text).replace(/(?<=..)S$/, '');
const isTruth = ({ a, also = [] }: Question, text: string): boolean => [a, ...also].some((truth) => gist(truth) === gist(text));

/** The lie a text makes on the board, if it makes one: it must be readable, and must not be the real answer. */
function lieFrom(question: Question, text: string): string | null {
  const lie = clean(text);
  return READABLE.test(lie.replace(BLANKS, '')) && !isTruth(question, lie) ? lie : null;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** Every different lie of the round and the truth, in a random order. */
function board(t: Table, rng: () => number): Option[] {
  const question = t.questions[t.round]!;
  const byKey = new Map<string, Option>();
  for (const id of t.order) {
    const lie = t.lies[id];
    if (lie === undefined) continue;
    const same = byKey.get(answerKey(lie));
    if (same) same.authors.push(id);
    else byKey.set(answerKey(lie), { text: lie, authors: [id], gone: [], truth: false });
  }
  byKey.set(answerKey(question.a), { text: clean(question.a), authors: [], gone: [], truth: true });
  for (const fake of question.fakes) {
    if (byKey.size >= MIN_OPTIONS) break;
    if (!byKey.has(answerKey(fake))) byKey.set(answerKey(fake), { text: clean(fake), authors: [], gone: [], truth: false });
  }
  return shuffle([...byKey.values()], rng);
}

function pay(t: Table): void {
  t.gains = Object.fromEntries(t.order.map((id) => [id, 0]));
  for (const [voter, vote] of Object.entries(t.votes)) {
    const option = t.options[vote]!;
    if (option.truth) t.gains[voter]! += TRUTH_POINTS;
    else for (const author of option.authors) t.gains[author]! += FOOL_POINTS;
  }
  for (const id of t.order) t.scores[id]! += t.gains[id]!;
}

const without = (t: Table, done: Record<string, unknown>) => t.order.filter((id) => !(id in done));

export const bluffIt = game({
  id: 'bluff-it',
  name: 'Bluff It',
  blurb: 'Invent a fake answer, then spot the real one. Score for the truth and for every player you fool.',
  players: [3, 8],
})
  .table<Table>({
    deal: (players, rng) => ({
      questions: shuffle([...QUESTIONS], rng).slice(0, ROUNDS),
      round: -1,
      order: players.map((p) => p.id),
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      lies: {},
      drafts: {},
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      tooTrue: {},
      options: [],
      votes: {},
      gains: {},
    }),
    score: (t, playerId) => t.scores[playerId]!,
    leave(t, playerId) {
      t.order = t.order.filter((id) => id !== playerId);
      for (const record of [t.scores, t.lies, t.drafts ?? {}, t.tooTrue, t.votes, t.gains]) delete record[playerId];
      // Their lie stays on the board under their name, as a decoy that pays nobody.
      for (const option of t.options) {
        if (!option.authors.includes(playerId)) continue;
        option.authors = option.authors.filter((id) => id !== playerId);
        const name = t.names?.[playerId];
        if (name) (option.gone ??= []).push(name);
      }
    },
  })
  .phases({
    write: {
      ms: WRITE_MS,
      controls: ['lie'],
      start: (t) => void Object.assign(t, { round: t.round + 1, lies: {}, drafts: {}, tooTrue: {}, options: [], votes: {}, gains: {} }),
      acts: (t, _, away) => without(t, t.lies).filter((id) => !away.includes(id)),
      // Time ran out on whoever was still typing: what they had is their lie.
      end(t) {
        for (const id of without(t, t.lies)) {
          const lie = lieFrom(t.questions[t.round]!, t.drafts?.[id] ?? '');
          if (lie) t.lies[id] = lie;
        }
      },
      next: () => 'vote',
    },
    vote: {
      ms: VOTE_MS,
      controls: ['vote'],
      start: (t, { rng }) => void (t.options = board(t, rng)),
      acts: (t, _, away) => without(t, t.votes).filter((id) => !away.includes(id)),
      next: () => 'reveal',
    },
    reveal: {
      ms: (t) => t.options.length * REVEAL_STEP_MS + REVEAL_HOLD_MS,
      start: pay,
      next: (t) => (t.round + 1 < t.questions.length ? 'write' : 'results'),
    },
  })
  .control('lie', write('Something believable', { max: LIE_MAX, share: true }), (t, playerId, { text, done }) => {
    const drafts = (t.drafts ??= {});
    if (!done) return void (drafts[playerId] = text);
    delete drafts[playerId];
    const question = t.questions[t.round]!;
    const lie = lieFrom(question, text);
    if (lie) t.lies[playerId] = lie;
    else if (isTruth(question, text)) t.tooTrue[playerId] = { n: (t.tooTrue[playerId]?.n ?? 0) + 1, text };
  })
  .control('vote', pick('This one is true'), (t, playerId, id) => void (t.votes[playerId] = Number(id)))
  .build({
    tv(t, { phase, since, deadline }) {
      const revealing = phase === 'reveal';
      return {
        phase,
        round: t.round + 1,
        rounds: t.questions.length,
        question: t.questions[t.round]!.q,
        deadline,
        revealAt: since,
        waitingOn: revealing ? [] : without(t, phase === 'write' ? t.lies : t.votes),
        options: t.options.map((o, i) => ({
          text: o.text,
          // Who wrote what, who fell for it and which one is true stay secret until the reveal.
          truth: revealing && o.truth,
          authors: revealing ? o.authors : [],
          gone: revealing ? (o.gone ?? []) : [],
          voters: revealing ? t.order.filter((id) => t.votes[id] === i) : [],
        })),
        scores: t.scores,
        gains: revealing ? t.gains : {},
      };
    },
    phone(t, playerId, { phase }) {
      if (phase === 'write') {
        const lie = t.lies[playerId];
        if (lie !== undefined) return { use: [], big: 'Your lie is in', note: lie };
        const back = t.tooTrue[playerId];
        return { note: back ? 'That is the real answer! Write a lie instead' : 'Fill the blank on the TV with a lie', back };
      }
      if (phase === 'vote') {
        const vote = t.votes[playerId];
        return {
          note: vote === undefined ? 'Swipe through the answers. Which one is true?' : 'Locked in',
          options: t.options.flatMap((o, i) => (o.authors.includes(playerId) ? [] : [{ id: `${i}`, label: o.text }])),
          chosen: vote === undefined ? undefined : `${vote}`,
        };
      }
      return { note: 'Watch the TV' };
    },
  });
