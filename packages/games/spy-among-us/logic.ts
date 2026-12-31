import { game, peek, pick, tap, type TableCtx } from '@tapup/engine';
import type { Avatar } from '@tapup/engine/avatar';
import { TOPICS } from './words';

export const ROUNDS = 3;
/** A spy needs a crowd to hide in. */
export const MIN_PLAYERS = 3;
/** Every phase times out, so a pocketed phone never stalls the room. */
export const DEAL_MS = 15_000;
export const CLUE_MS = 25_000;
export const VOTE_MS = 30_000;
export const GUESS_MS = 15_000;
export const REVEAL_MS = 10_000;
/** How many words a caught spy picks from. */
export const GUESS_OPTIONS = 4;
/** Points: a crew member who voted for the spy, a spy nobody caught, a caught spy who names the word. */
export const POINTS = { spotted: 2, escaped: 4, stolen: 2 } as const;

interface Seat {
  id: string;
  name: string;
  color: string;
  avatar: Avatar;
}

interface Table {
  /** The players still in the game, in seat order. */
  players: Seat[];
  /** Indexes into TOPICS, one per round. */
  deck: number[];
  round: number;
  /** Secret until the reveal. */
  word: string;
  /** Secret until the vote is counted. */
  spy: string;
  /** Who has looked at their card. */
  seen: string[];
  /** The order the clues are said in, and how far along it the room is. */
  order: string[];
  turn: number;
  /** Voter id to the id of the player they suspect. Secret until the vote is counted. */
  votes: Record<string, string>;
  /** Set when the vote is counted: whether the spy alone got the most votes. */
  caught: boolean;
  /** The words a caught spy picks from, and the one they picked. */
  options: string[];
  guess: string | null;
  /** What each player won this round, set at the reveal. */
  gains: Record<string, number>;
  scores: Record<string, number>;
  /** The speaker is done. */
  said: boolean;
  /** The spy left: the round is dealt again. */
  redeal: boolean;
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const topicOf = (table: Table) => TOPICS[table.deck[table.round - 1]!]!;
const nameOf = (table: Table, id: string | undefined) => table.players.find((p) => p.id === id)?.name ?? 'Someone';

/** Deals a fresh word and spy. The spy is never the same player twice running. */
function dealRound(table: Table, { rng }: TableCtx): void {
  const any = <T,>(items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
  if (table.redeal) table.redeal = false;
  else table.round += 1;
  const { words } = topicOf(table);
  const others = table.players.filter((p) => p.id !== table.spy);
  table.word = any(words);
  table.spy = any(others.length ? others : table.players).id;
  const first = Math.floor(rng() * table.players.length);
  table.order = table.players.map((_, i) => table.players[(first + i) % table.players.length]!.id);
  table.options = shuffled([table.word, ...shuffled(words.filter((w) => w !== table.word), rng).slice(0, GUESS_OPTIONS - 1)], rng);
  table.seen = [];
  table.turn = 0;
  table.votes = {};
  table.caught = false;
  table.guess = null;
  table.gains = {};
}

function countVotes(table: Table): void {
  const counts: Record<string, number> = {};
  for (const id of Object.values(table.votes)) counts[id] = (counts[id] ?? 0) + 1;
  const mine = counts[table.spy] ?? 0;
  table.caught = mine > 0 && Object.entries(counts).every(([id, n]) => id === table.spy || n < mine);
}

function score(table: Table): void {
  const { players, votes, spy, caught, guess, word, scores } = table;
  table.gains = Object.fromEntries(players.map((p) => [p.id, 0]));
  for (const [voter, id] of Object.entries(votes)) if (id === spy && voter !== spy) table.gains[voter] = POINTS.spotted;
  if (!caught) table.gains[spy] = POINTS.escaped;
  else if (guess === word) table.gains[spy] = POINTS.stolen;
  for (const [id, n] of Object.entries(table.gains)) scores[id] = (scores[id] ?? 0) + n;
}

export const spyAmongUs = game({
  id: 'spy-among-us',
  name: 'Spy Among Us',
  blurb: 'Everyone knows the secret word but one. Say a clue out loud, then vote out the spy.',
  players: [MIN_PLAYERS, 8],
})
  .table({
    deal: (players, rng): Table => ({
      players: players.map(({ id, name, color, avatar }) => ({ id, name, color, avatar })),
      deck: shuffled(TOPICS.map((_, i) => i), rng).slice(0, ROUNDS),
      round: 0,
      word: '',
      spy: '',
      seen: [],
      order: [],
      turn: 0,
      votes: {},
      caught: false,
      options: [],
      guess: null,
      gains: {},
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      said: false,
      redeal: false,
    }),
    score: ({ scores }, playerId) => scores[playerId] ?? 0,
    fewest: MIN_PLAYERS,
    leave(table, playerId, phase, ctx) {
      table.players = table.players.filter((p) => p.id !== playerId);
      delete table.scores[playerId];
      if (phase === 'reveal') return;
      // A round with no spy left has nothing to find.
      if (playerId === table.spy) {
        table.redeal = true;
        return;
      }
      const seat = table.order.indexOf(playerId);
      table.order.splice(seat, 1);
      if (phase === 'clues' && seat === table.turn) ctx.again();
      else if (seat < table.turn) table.turn -= 1;
      // Votes for the player who left are handed back, so those voters can pick again.
      delete table.votes[playerId];
      for (const [voter, id] of Object.entries(table.votes)) if (id === playerId) delete table.votes[voter];
    },
  })
  .phases({
    deal: {
      ms: DEAL_MS,
      controls: ['card'],
      acts: ({ redeal, seen }, players, away) => (redeal ? [] : players.filter((id) => !seen.includes(id) && !away.includes(id))),
      start: dealRound,
      next: ({ redeal }) => (redeal ? 'deal' : 'clues'),
    },
    /** One player's clue. */
    clues: {
      ms: CLUE_MS,
      controls: ['card', 'said'],
      acts: ({ redeal, said, order, turn }, _, away) => (redeal || said ? [] : order.slice(turn, turn + 1).filter((id) => !away.includes(id))),
      start(table) {
        table.said = false;
      },
      end(table, { away }) {
        const { order, turn, said } = table;
        // A speaker whose phone is gone says their clue after those who are here, if they are back by then.
        if (!said && away.includes(order[turn]!) && order.slice(turn + 1).some((id) => !away.includes(id))) order.push(...order.splice(turn, 1));
        else table.turn += 1;
      },
      next: ({ redeal, order, turn }) => (redeal ? 'deal' : turn < order.length ? 'clues' : 'vote'),
    },
    vote: {
      ms: VOTE_MS,
      controls: ['vote'],
      acts: ({ redeal, votes }, players, away) => (redeal ? [] : players.filter((id) => !(id in votes) && !away.includes(id))),
      end: countVotes,
      next: ({ redeal, caught }) => (redeal ? 'deal' : caught ? 'guess' : 'reveal'),
    },
    guess: {
      ms: GUESS_MS,
      controls: ['guess'],
      acts: ({ redeal, guess, spy }, _, away) => (redeal || guess !== null || away.includes(spy) ? [] : [spy]),
      next: ({ redeal }) => (redeal ? 'deal' : 'reveal'),
    },
    reveal: { ms: REVEAL_MS, start: score, next: ({ round }) => (round < ROUNDS ? 'deal' : 'results') },
  })
  .control('card', peek('Hold to peek'), ({ seen }, playerId) => {
    if (!seen.includes(playerId)) seen.push(playerId);
  })
  .control('said', tap('I said my clue'), (table) => {
    table.said = true;
  })
  .control('vote', pick('Swipe up to accuse'), ({ votes }, playerId, suspect) => {
    votes[playerId] = suspect;
  })
  .control('guess', pick('Swipe up to guess'), (table, _, word) => {
    table.guess = word;
  })
  .build({
    /** Never carries the word, the spy or a vote before the room is meant to see it. */
    tv(table, { phase, deadline }) {
      const open = phase === 'reveal';
      return {
        phase,
        round: table.round,
        rounds: ROUNDS,
        topic: topicOf(table).name,
        deadline,
        players: table.players.map((p) => ({
          ...p,
          seen: table.seen.includes(p.id),
          spoke: phase !== 'deal' && (phase !== 'clues' || table.order.indexOf(p.id) < table.turn),
          voted: p.id in table.votes,
          score: table.scores[p.id] ?? 0,
          gain: open ? (table.gains[p.id] ?? 0) : 0,
        })),
        speaker: phase === 'clues' ? (table.order[table.turn] ?? null) : null,
        /** Known once the vote is counted against them, or at the reveal. */
        spy: open || phase === 'guess' ? table.spy : null,
        caught: open || phase === 'guess' ? table.caught : null,
        options: phase === 'guess' || (open && table.caught) ? table.options : [],
        guess: open ? table.guess : null,
        word: open ? table.word : null,
        votes: open ? table.votes : null,
      };
    },
    phone(table, playerId, { phase }) {
      const spy = playerId === table.spy;
      if (phase === 'deal' || phase === 'clues') {
        const topic = `Topic: ${topicOf(table).name}`;
        const secret = spy ? { over: 'You are the', word: 'SPY', under: `${topic}. Blend in!` } : { over: 'The secret word is', word: table.word, under: topic };
        const speaker = table.order[table.turn];
        if (phase === 'deal') return { secret, note: table.seen.includes(playerId) ? 'Waiting for the others to peek' : 'Peek at your card' };
        if (speaker === playerId) return { secret, note: 'Your turn! Say one clue out loud', buzz: true };
        return { secret, note: `${nameOf(table, speaker)} is giving a clue. Listen` };
      }
      if (phase === 'vote') {
        return {
          note: 'Who is the spy?',
          options: table.players.filter((p) => p.id !== playerId).map(({ id, name, avatar }) => ({ id, label: name, avatar })),
          chosen: table.votes[playerId],
        };
      }
      if (phase === 'guess') {
        if (spy) return { note: 'Caught! What was the word?', options: table.options.map((word) => ({ id: word, label: word })) };
        return { note: `${nameOf(table, table.spy)} is the spy! They get one guess at the word` };
      }
      const gain = table.gains[playerId] ?? 0;
      const accused = table.votes[playerId];
      const why = spy ? (!table.caught ? 'Nobody caught you' : gain ? 'You named the word' : 'They caught you')
        : gain ? 'You spotted the spy'
        : accused === undefined ? 'You did not vote'
        : `You accused ${nameOf(table, accused)}`;
      return { big: `+${gain}`, note: why };
    },
  });
