import { game, pick, write, type TablePhone } from '@tapup/engine';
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
  truth: boolean;
}

interface Table {
  questions: Question[];
  /** The question being played; -1 before the first. */
  round: number;
  order: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  lies: Record<string, string>;
  /** Players whose last attempt was the real answer: what they wrote, and how often that happened this round. */
  tooTrue: Record<string, { n: number; text: string }>;
  options: Option[];
  votes: Record<string, number>;
  /** Points each player won in the round being revealed. */
  gains: Record<string, number>;
  /** The TV has uncovered every answer of the round, so the phones may tell theirs. */
  uncovered: boolean;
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

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** Every different lie of the round and the truth, in a random order. */
function board(t: Table, rng: () => number): Option[] {
  const question = t.questions[t.round]!;
  const byKey = new Map<string, Option>();
  for (const id of t.order) {
    const lie = t.lies[id];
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

/** What a phone says once the TV has uncovered every answer. */
function resultFor(t: Table, playerId: string): TablePhone {
  const name = (id: string) => t.names[id] ?? '?';
  const vote = t.votes[playerId];
  const voted = vote === undefined ? undefined : t.options[vote]!;
  const mine = t.options.findIndex((option) => option.authors.includes(playerId));
  const fooled = mine < 0 ? [] : t.order.filter((id) => t.votes[id] === mine).map(name);
  return {
    big: !voted ? 'No vote' : voted.truth ? 'You found it!' : 'Fooled!',
    note: [
      voted && !voted.truth && `You fell for ${voted.authors.length ? `${list(voted.authors.map(name))}'s` : 'our'} lie`,
      fooled.length > 0 && `You fooled ${list(fooled)}!`,
    ].filter(Boolean).join('. ') || undefined,
  };
}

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
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      lies: {},
      tooTrue: {},
      options: [],
      votes: {},
      gains: {},
      uncovered: false,
    }),
    score: (t, playerId) => t.scores[playerId]!,
    leave(t, playerId) {
      t.order = t.order.filter((id) => id !== playerId);
      for (const record of [t.names, t.scores, t.lies, t.tooTrue, t.votes, t.gains]) delete record[playerId];
      // Their lie stays on the board as a decoy that pays nobody.
      for (const option of t.options) option.authors = option.authors.filter((id) => id !== playerId);
    },
  })
  .phases({
    write: {
      ms: WRITE_MS,
      controls: ['lie'],
      start: (t) => void Object.assign(t, { round: t.round + 1, lies: {}, tooTrue: {}, options: [], votes: {}, gains: {}, uncovered: false }),
      acts: (t) => without(t, t.lies),
      next: () => 'vote',
    },
    vote: {
      ms: VOTE_MS,
      controls: ['vote'],
      start: (t, { rng }) => void (t.options = board(t, rng)),
      acts: (t) => without(t, t.votes),
      next: () => 'reveal',
    },
    reveal: {
      ms: (t) => t.options.length * REVEAL_STEP_MS + REVEAL_HOLD_MS,
      start: pay,
      cues: (t) => [{ at: t.options.length * REVEAL_STEP_MS, run: (t) => void (t.uncovered = true) }],
      next: (t) => (t.round + 1 < t.questions.length ? 'write' : 'results'),
    },
  })
  .control('lie', write('Something believable', { max: LIE_MAX }), (t, playerId, { text, done }) => {
    const lie = clean(text);
    if (!done || !lie) return;
    const { a, also = [] } = t.questions[t.round]!;
    if ([a, ...also].some((truth) => answerKey(truth) === answerKey(lie))) {
      t.tooTrue[playerId] = { n: (t.tooTrue[playerId]?.n ?? 0) + 1, text };
      return;
    }
    t.lies[playerId] = lie;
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
      return t.uncovered ? resultFor(t, playerId) : { note: 'Watch the TV' };
    },
  });
