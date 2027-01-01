import { applyInk, draw, game, pick, write, type Stroke } from '@tapup/engine';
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

/** The word or a near miss of it, alone or among other words, as in "the skull" or "a skul?": on the TV it would tell everyone. */
export function givesAway(guess: string, word: string): boolean {
  const said = guess.split(/[^\p{L}\p{M}]+/u).map(normalize);
  // Every run of words in a row, so "ice creams" is found for ICECREAM.
  const runs = said.flatMap((_, from) => said.slice(from).map((_, more) => said.slice(from, from + more + 1).join('')));
  return runs.some((run) => run === word || isClose(run, word));
}

/** Letters revealed while drawing: none for short words, so there is always something to guess. */
export const hintsFor = (word: string): number => Math.min(2, Math.floor(normalize(word).length / 3) - 1);

interface FeedItem {
  n: number;
  by: string;
  /** What they typed; null when it gives the word away. */
  text: string | null;
  kind: 'wrong' | 'close' | 'solved';
}

interface Table {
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
  choices: string[];
  word: string | null;
  /** When the drawing has to be done, in server epoch ms. */
  drawUntil: number;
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

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

const guessers = (t: Table): string[] => t.order.filter((id) => id !== t.drawer);
const solvers = (t: Table): string[] => guessers(t).filter((id) => id in t.gained);
/** Whether the drawer's turn is put off: their phone is `away` and another drawer still to come is here. */
const skipped = (t: Table, away: string[]): boolean => away.includes(t.drawer) && t.queue.some((id) => !away.includes(id));

/** The word with only its hints showing. */
function mask({ word, hintOrder, hints }: Table): string {
  const shown = new Set(hintOrder.slice(0, hints));
  return [...(word ?? '')].map((ch, i) => (ch === ' ' || shown.has(i) ? ch : '_')).join('');
}

export const sketchAndGuess = game({
  id: 'sketch-and-guess',
  name: 'Sketch and Guess',
  blurb: 'One phone draws a secret word on the TV. Everyone else races to guess it.',
  players: [2, 8],
})
  .table<Table>({
    deal(players, rng) {
      const order = players.map((p) => p.id);
      return {
        order,
        names: Object.fromEntries(players.map((p) => [p.id, p.name])),
        scores: Object.fromEntries(players.map((p) => [p.id, 0])),
        queue: Array.from({ length: lapsFor(players.length) }, () => order).flat(),
        deck: shuffle([...WORDS], rng),
        turn: 0,
        drawer: '',
        drawerName: '',
        choices: [],
        word: null,
        drawUntil: 0,
        hintOrder: [],
        hints: 0,
        strokes: [],
        gained: {},
        last: {},
        feed: [],
        feedSeq: 0,
      };
    },
    score: (t, id) => t.scores[id]!,
    leave(t, playerId, phase) {
      // Nobody drew in a turn whose drawer left before picking a word: the next one takes its number.
      if (phase === 'choose' && playerId === t.drawer) t.turn--;
      t.order = t.order.filter((id) => id !== playerId);
      t.queue = t.queue.filter((id) => id !== playerId);
      for (const record of [t.scores, t.names, t.gained, t.last]) delete record[playerId];
    },
  })
  .phases({
    choose: {
      ms: CHOOSE_MS,
      controls: ['word'],
      start(t, { rng, away }) {
        if (t.deck.length < CHOICES) t.deck = shuffle([...WORDS], rng);
        // A drawer whose phone is gone keeps their place in the queue for when they are back.
        const here = t.queue.findIndex((id) => !away.includes(id));
        const [drawer] = t.queue.splice(Math.max(here, 0), 1) as [string];
        Object.assign(t, {
          turn: t.turn + 1, drawer, drawerName: t.names[drawer]!, choices: t.deck.splice(0, CHOICES),
          word: null, hints: 0, strokes: [], gained: {}, last: {}, feed: [],
        } satisfies Partial<Table>);
      },
      acts: (t, players, away) => (t.word === null && !skipped(t, away) ? players.filter((id) => id === t.drawer) : []),
      end(t, { away, shown }) {
        if (!t.order.includes(t.drawer)) return;
        // Gone before a word was picked: the turn waits behind the next drawer who is here, and is not counted yet.
        if (t.word === null && skipped(t, away)) {
          t.queue.push(t.drawer);
          t.turn--;
        }
        else t.word ??= shown(t.drawer) ?? t.choices[0]!;
      },
      next: ({ word, queue }) => (word !== null ? 'draw' : queue.length ? 'choose' : 'results'),
    },
    draw: {
      ms: DRAW_MS,
      controls: ['ink', 'guess'],
      start(t, { now, rng }) {
        t.drawUntil = now() + DRAW_MS;
        t.hintOrder = shuffle([...t.word!].flatMap((ch, i) => (ch === ' ' ? [] : [i])), rng);
      },
      cues: ({ word }) => [1 / 2, 3 / 4].slice(0, hintsFor(word!)).map((at) => ({ at: DRAW_MS * at, run: (t) => void t.hints++ })),
      // Neither a drawer nor a guesser whose phone is gone is waited for.
      acts: (t, players, away) =>
        t.order.includes(t.drawer) && !away.includes(t.drawer) && guessers(t).some((id) => !(id in t.gained) && !away.includes(id))
          ? players.filter((id) => !(id in t.gained))
          : [],
      end(t) {
        if (!t.order.includes(t.drawer)) return;
        const points = drawerPoints(solvers(t).length, guessers(t).length);
        t.gained[t.drawer] = points;
        t.scores[t.drawer]! += points;
      },
      next: () => 'reveal',
    },
    reveal: { ms: REVEAL_MS, next: ({ queue }) => (queue.length ? 'choose' : 'results') },
  })
  .control('word', pick('Swipe up to draw it', { share: true }), (t, _, word) => {
    t.word = word;
  })
  .control('ink', draw('Draw here'), (t, playerId, op) => {
    if (playerId === t.drawer) applyInk(t.strokes, op);
  })
  .control('guess', write('Your guess', { max: GUESS_MAX }), (t, playerId, { text: typed, done }, { now, fx }) => {
    const text = typed.trim().replace(/\s+/g, ' ');
    if (playerId === t.drawer || !done || !text) return;
    const answer = normalize(t.word!);
    if (normalize(text) !== answer) {
      const close = givesAway(text, answer);
      t.last[playerId] = { text, close };
      t.feed.push({ n: ++t.feedSeq, by: playerId, text: close ? null : text, kind: close ? 'close' : 'wrong' });
    } else {
      const points = guessPoints(t.drawUntil - now());
      t.gained[playerId] = points;
      t.scores[playerId]! += points;
      delete t.last[playerId];
      t.feed.push({ n: ++t.feedSeq, by: playerId, text: null, kind: 'solved' });
      fx('all', 'solved', { playerId });
    }
    t.feed.splice(0, t.feed.length - FEED);
  })
  .build({
    tv: (t, { phase, deadline }) => ({
      phase,
      turn: t.turn,
      turnsLeft: t.queue.length,
      drawer: t.drawer,
      drawerName: t.drawerName,
      deadline,
      mask: phase === 'reveal' ? t.word! : mask(t),
      strokes: t.strokes,
      feed: t.feed,
      gained: t.gained,
      scores: t.scores,
    }),
    phone(t, playerId, { phase, since, deadline }) {
      const drawing = playerId === t.drawer;
      const gained = t.gained[playerId];
      const timer = { from: since, until: deadline };
      if (phase === 'reveal') return { note: 'Watch the TV' };
      if (phase === 'choose') {
        if (!drawing) return { note: `${t.drawerName} is picking a word` };
        return { note: 'Your turn to draw! Pick a word', buzz: true, timer, options: t.choices.map((word) => ({ id: word, label: word })) };
      }
      if (drawing) {
        return { use: ['ink'], big: t.word!, note: `${solvers(t).length} of ${guessers(t).length} got it`, timer, drawing: t.strokes };
      }
      if (gained !== undefined) return { use: [], note: 'You got it! Watch the TV' };
      const last = t.last[playerId];
      const verdict = last && (last.close ? `“${last.text}” is so close!` : `Not “${last.text}”. Keep going!`);
      return { use: ['guess'], note: verdict ?? `${t.drawerName} is drawing. Type what you see on the TV` };
    },
  });
